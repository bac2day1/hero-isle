// Smart Bot AI: tactical combat helpers (shared by all AI teammates) + Team Commander (macro strategy for bots-only games).
// Pure logic (zero Three.js, zero DOM) — optional visual callbacks (onSealTick, onSealStart) are passed by the client.
import { DIRS, canStep, isWalkable, hexDist, flood, RES } from '../sim/world-gen.js';
import { scoutTarget, scoutHint } from '../sim/scout-hint.js';
import { postUpCost } from '../sim/progression.js';
import { SEAL_SECONDS, advanceChannel, startChannel, brokeChannel } from '../sim/portal-channel.js';

const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
const ang = (dx, dz) => Math.atan2(dx, dz);
const METALS = ['copper', 'iron', 'silver', 'gold'];

// ------------------------------------------------------------------ host autonomy controls for hero bots
const AUTO_KEY = 'hi_bot_autonomy';
export const AUTONOMY_PRESETS = {
  full: { label: 'Full Autonomy', harvest: true, build: true, helpers: true, craft: true, hunt: true },
  guard: { label: 'Base Guard', harvest: true, build: true, helpers: true, craft: true, hunt: false },
  nobuild: { label: 'No Build', harvest: true, build: false, helpers: true, craft: true, hunt: true },
  harvest: { label: 'Gatherers', harvest: true, build: false, helpers: false, craft: false, hunt: false },
  follow: { label: 'Escort Only', harvest: false, build: false, helpers: false, craft: false, hunt: false },
  combat: { label: 'Combat Only', harvest: false, build: false, helpers: false, craft: false, hunt: false },
};
const loadAutonomy = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(AUTO_KEY) || 'null');
    if (raw && typeof raw === 'object') return { ...AUTONOMY_PRESETS.full, ...raw };
  } catch (e) { /* private mode */ }
  return { ...AUTONOMY_PRESETS.full };
};
export const autonomy = loadAutonomy();
// A run order, independent of the chosen autonomy preset. Resuming restores the original permissions.
export const botBudget = { frozen: false };
export const botMaySpend = (category) => !botBudget.frozen && autonomy[category];
export const saveAutonomy = () => { try { localStorage.setItem(AUTO_KEY, JSON.stringify({ harvest: autonomy.harvest, build: autonomy.build, helpers: autonomy.helpers, craft: autonomy.craft, hunt: autonomy.hunt })); } catch (e) { /* ignore */ } };
export const setAutonomyPreset = (id) => { const p = AUTONOMY_PRESETS[id]; if (!p) return; Object.assign(autonomy, { harvest: p.harvest, build: p.build, helpers: p.helpers, craft: p.craft, hunt: p.hunt }); saveAutonomy(); };

// ------------------------------------------------------------------ tactical combat helpers (all AI heroes)

// Detects any active enemy slam telegraph threatening (x, z)
export const findSlamDanger = (x, z, live) => {
  let worst = null, bestU = 0;
  for (const m of live) {
    if (m.state !== 'slam' || !m.slamPos || !m.d.slam) continue;
    const sx = m.slamPos[0], sz = m.slamPos[1], r = m.d.slam.r + 1.15;
    const d = dist(x, z, sx, sz);
    if (d < r) {
      const u = (r - d) / r;
      if (u > bestU) { bestU = u; worst = { sx, sz, r, d, m, urgency: u }; }
    }
  }
  return worst;
};

// Detects an incoming enemy projectile heading straight at (x, z) and returns a sidestep vector
export const findBoltDodge = (x, z, shots) => {
  if (!shots || !shots.length) return null;
  for (const s of shots) {
    if (s.mine) continue;
    const spd = Math.hypot(s.vx, s.vz); if (spd < 1) continue;
    const dx = x - s.x, dz = z - s.z;
    const ahead = (dx * s.vx + dz * s.vz) / spd;
    if (ahead < -0.2 || ahead > spd * 0.55) continue;
    const px = s.x + (s.vx / spd) * ahead, pz = s.z + (s.vz / spd) * ahead;
    const lat = dist(x, z, px, pz);
    if (lat < 0.95) {
      // step perpendicular away from the bolt line
      const nx = -s.vz / spd, nz = s.vx / spd;
      const side = (dx * nx + dz * nz) >= 0 ? 1 : -1;
      return [nx * side, nz * side];
    }
  }
  return null;
};

// Evaluates 12 radial directions to find the safest walkable escape/kite vector (away from mobs & slams, toward base/towers)
export const bestEscapeDir = (x, z, dangerX, dangerZ, live, base, roomAt, stepDist = 2.6, awakeM) => {
  let best = null, bestScore = -1e9;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, ux = Math.sin(a), uz = Math.cos(a);
    let clear = 0;
    for (let s = 0.6; s <= stepDist; s += 0.65) {
      if (roomAt(x + ux * s, z + uz * s, x, z)) clear = s; else break;
    }
    if (clear < 0.9) continue;
    const nx = x + ux * clear, nz = z + uz * clear;
    let sc = clear * 2.0 + dist(nx, nz, dangerX, dangerZ) * 1.4;
    // penalize moving closer to any awake enemy or inside a slam circle
    for (const m of live) {
      if (awakeM && !awakeM(m)) continue;
      if (m.state === 'slam' && m.slamPos && m.d.slam) {
        const sd = dist(nx, nz, m.slamPos[0], m.slamPos[1]);
        if (sd < m.d.slam.r + 1.1) sc -= 30;
      }
      const md = dist(nx, nz, m.x, m.z) - m.rad;
      if (md < 4.5) sc -= (4.5 - md) * 2.2;
    }
    // gently prefer retreating toward the Command Post / tower kill-zone
    if (base) {
      const bd0 = dist(x, z, base.x, base.z), bd1 = dist(nx, nz, base.x, base.z);
      sc += (bd0 - bd1) * 0.6;
    }
    if (sc > bestScore) { bestScore = sc; best = [ux, uz, clear]; }
  }
  return best;
};

// Bodies (hero entities) currently on an economy job, refreshed by pickSmartTarget every target tick. findNearbyGem uses it so a
// gatherer does not wander off after every XP gem on the battlefield (with 1,000s of kills that alone stalled the economy).
const econBodies = new WeakSet();
// Threat-weighted target selection: protects the Command Post, snipes mages, peels for squishies, finishes low-HP foes, honors squad focus-fire
export const pickSmartTarget = (P, l, live, structs, players, hub, leash, melee, posOf, awakeM, maxHubD = 32, focusMob = null) => {
  const post = structs[0], B = P.brain;
  // a bot on an economy job (walking to a node, harvesting, carrying, fetching a pile) only defends itself: with a crowd around the
  // base it would otherwise "fight" forever and never deliver (the post-T2 stall: stock frozen for minutes with gather orders out)
  const econJob = !!(B && (B.work || B.carry || B.task === 'harvest' || B.task === 'pile' || B.task === 'deliver'));
  // scouts sent for a resource only defend themselves too: they keep walking toward the fog edge instead of joining every fight
  if (econJob || B?.task === 'scout') leash = Math.min(leash, 3.5);
  // scouts also skip the XP-gem detours (a scout sent for silver spent minutes sweeping gems), but still fight at full leash
  if (econJob || B?.task === 'scout') econBodies.add(l); else econBodies.delete(l);
  let best = null, bestSc = -1e9;
  for (const m of live) {
    if (!awakeM(m)) continue;
    const d = dist(m.x, m.z, l.x, l.z) - m.rad;
    if (d > leash) continue;
    if (hub && dist(m.x, m.z, hub.x, hub.z) > maxHubD && !B.huntGoal) continue;
    let sc = -d * 1.15;
    if (focusMob && m === focusMob) sc += 5.5; // coordinated squad focus-fire
    if (post && dist(m.x, m.z, post.x, post.z) < 4.5 + post.rad) sc += 11;
    else if (structs.some((s) => s !== post && dist(m.x, m.z, s.x, s.z) < 3.4 + s.rad)) sc += 5.5;
    if (m.d.ranged) sc += melee ? 2.2 : 5.5;
    if (m.d.elite) sc += 4.5;
    if (m.hp / Math.max(1, m.max) < 0.35) sc += 3.5;
    if (melee) {
      // tanks peel enemies chasing fragile ranged teammates
      for (const Q of players) {
        if (Q === P || Q.H.dead || !Q.H.kit || Q.H.kit.basic.range < 4) continue;
        const qe = posOf(Q); if (qe && dist(m.x, m.z, qe.x, qe.z) < 3.5) { sc += 5.0; break; }
      }
    }
    if (m === B.foe) sc += 2.2; // hysteresis prevents target jitter
    if (sc > bestSc) { bestSc = sc; best = m; }
  }
  return best;
};

// Danger-aware check: should a scout disengage from a scary Mini-Boss, Boss Golem, or high-tier camp when alone/under-leveled?
export const isTooScary = (P, l, live, players, posOf, awakeM) => {
  const lvl = P.H.lvl || 1;
  let alliesNear = 0;
  for (const Q of players) {
    if (Q === P || Q.H.dead) continue;
    const qe = posOf(Q); if (qe && dist(l.x, l.z, qe.x, qe.z) < 12) alliesNear++;
  }
  for (const m of live) {
    if (!awakeM(m)) continue;
    const d = dist(m.x, m.z, l.x, l.z);
    if (d > 9) continue;
    if (m.d.boss && (alliesNear < 2 || lvl < 7)) return m;
    if (m.kind === 'mini' && (alliesNear < 1 || lvl < 4)) return m;
    if (m.kind === 'camp' && (m.tierMul || 1) >= 1.35 && alliesNear === 0 && lvl < 4) return m;
  }
  return null;
};

// ------------------------------------------------------------------ Bot Skill / Micro Tiers (human-like reflexes)
const SKILL_KEY = 'hi_bot_skill';
export const BOT_SKILLS = {
  rookie:   { label: 'Rookie',   think: 0.85, dodge: 0.55, retarget: 0.70, tactical: 0.55 },
  tactical: { label: 'Tactical', think: 0.42, dodge: 0.85, retarget: 0.35, tactical: 0.85 },
  veteran:  { label: 'Veteran',  think: 0.26, dodge: 0.95, retarget: 0.22, tactical: 0.96 },
  pro:      { label: 'Pro',      think: 0.16, dodge: 1.00, retarget: 0.14, tactical: 1.00 },
};
let botSkillId = (() => { try { const v = localStorage.getItem(SKILL_KEY); return BOT_SKILLS[v] ? v : 'tactical'; } catch { return 'tactical'; } })();
export const getBotSkill = () => BOT_SKILLS[botSkillId] || BOT_SKILLS.tactical;
export const getBotSkillId = () => botSkillId;
export const setBotSkill = (id) => { if (!BOT_SKILLS[id]) return; botSkillId = id; try { localStorage.setItem(SKILL_KEY, id); } catch {} };

// Hero role strengths: bots pick tasks that match their class/kit just like human teammates
const HERO_STRENGTH = {
  'Knight.glb':       { tank: 10, support: 4, scout: 2, carry: 4 },
  'Paladin.glb':      { tank: 9,  support: 10, scout: 3, carry: 5 },
  'Barbarian.glb':    { tank: 9,  support: 2, scout: 4, carry: 7 },
  'Ranger.glb':       { tank: 2,  support: 3, scout: 10, carry: 7 },
  'Rogue_Hooded.glb': { tank: 3,  support: 2, scout: 9, carry: 7 },
  'Ninja.glb':        { tank: 3,  support: 2, scout: 9, carry: 7 },
  'Marksman.glb':     { tank: 1,  support: 2, scout: 6, carry: 10 },
  'Mage.glb':         { tank: 1,  support: 3, scout: 4, carry: 10 },
  'MagicalGirl.glb':  { tank: 1,  support: 3, scout: 5, carry: 10 },
  'Necromancer.glb':  { tank: 2,  support: 3, scout: 4, carry: 10 },
  'Witch.glb':        { tank: 2,  support: 7, scout: 4, carry: 9 },
  'Druid.glb':        { tank: 6,  support: 10, scout: 5, carry: 6 },
  'Vampire.glb':      { tank: 7,  support: 4, scout: 5, carry: 8 },
};
export const heroStrengthOf = (file) => HERO_STRENGTH[file] || { tank: 5, support: 5, scout: 5, carry: 5 };

// Honest fog-of-war frontier finder: picks the nearest walkable explored hex that borders unexplored fog
// so bots explore like real human scouts without ever cheating on hidden map contents!
export const findFogFrontier = (W, fromX, fromZ, isKnown, claimed = [], spread = [], reach = null) => {
  if (!W?.tiles) return null;
  let best = null, bestSc = 1e9;
  for (let i = 0; i < W.tiles.length; i += 2) {
    const t = W.tiles[i];
    if (!isWalkable(t) || !isKnown(t.x, t.z) || (reach?.size && !reach.has(t.q + ',' + t.r))) continue;
    let touchesFog = false;
    for (let k = 0; k < 6; k++) {
      const n = W.map.get((t.q + DIRS[k][0]) + ',' + (t.r + DIRS[k][1]));
      if (n && canStep(t, n, k) && !isKnown(n.x, n.z)) { touchesFog = true; break; }
    }
    if (!touchesFog) continue;
    if (claimed.some((c) => dist(c.x, c.z, t.x, t.z) < 12)) continue;
    let d = dist(fromX, fromZ, t.x, t.z);
    for (const p of spread) d += Math.max(0, 12 - dist(p.x, p.z, t.x, t.z)) * 2;
    if (d < bestSc) { bestSc = d; best = t; }
  }
  return best;
};

// A gatherer that has not delivered for 45 s on the same kind (stuck on a detour, mining beside a mob lane and dropping every load)
// gives that deposit up for 60 s, so the bot brain (which skips blacklisted nodes) re-picks another known deposit of the same kind.
// Called every planning tick for every hero on a gather order; B.lastDel is stamped by the bot brain on each delivery.
export const GATHER_STALL_SEC = 45;
export const watchGatherer = (P, now, kind) => {
  const B = P?.brain; if (!B || !Number.isFinite(now)) return false;
  let w = B.gWatch; if (!w || w.kind !== kind || now - w.seen > 3) w = B.gWatch = { kind, since: now, seen: now };
  w.seen = now; if ((B.lastDel ?? -1e9) > w.since) w.since = B.lastDel;
  if (B.carry || B.work || now - w.since < GATHER_STALL_SEC) return false;
  if (B.node && B.bl?.set) B.bl.set(B.node, now + 60);
  B.node = null; B.nav = null; w.since = now; return true;
};

// Team Hivemind Coordinator (used in solo/co-op with humans so AI bots work as one cohesive team):
// Reads what humans are already handling comfortably, respects fog-of-war honesty, matches hero strengths,
// reinforces the weakest-DPS flanks, and guarantees no living bot ever sits idle.
// scoutOk: after construction, hold lanes until the Command Post has stood 120 s; holdSpot(P) -> { x, z, label }
// is where an idle bot holds its lane instead (meadow edge of an assault lane).
// needKinds: what the next goal is short of (goalNeeds), so gatherers fetch the Save goal's missing kinds instead of the nearest node
export const planCoopHivemind = ({ players, live, structs, nodes, chests, W, posOf, awakeM, isKnown, squadMode = 'auto', roleOf = () => 'auto', scoutOk = true, holdSpot = null, openingSite = null, needKinds = [], now = NaN, permissions = autonomy }) => {
  const orders = new Map();
  const known = isKnown || (() => true);
  const humans = players.filter((p) => !p.ai && !p.H.dead);
  const ais = players.filter((p) => p.ai && !p.H.dead);
  if (!ais.length) return orders;

  const post = structs[0] || null;
  const stance = (p) => roleOf(p) === 'auto' ? squadMode : roleOf(p);
  const humanSpots = humans.map(posOf).filter(Boolean);
  const heading = (p) => p.moveAngle ?? p.ry;
  const spread = post ? [] : humanSpots.map((p) => p.moving
    ? { x: p.x + 5 * Math.sin(heading(p)), z: p.z + 5 * Math.cos(heading(p)) } : p);
  const humanLooting = (ch) => humanSpots.some((p) => {
    const dx = ch.x - p.x, dz = ch.z - p.z, d = Math.hypot(dx, dz);
    return d < 3.5 || (p.moving && d < 10 && dx * Math.sin(heading(p)) + dz * Math.cos(heading(p)) > 0.8 * d);
  });
  const used = new Set();
  const claimedNodes = new Set();
  // A sleeping Raid Boss is for the humans to pull: bots never scout, gather or loot inside its arena (frontiers near it count as claimed)
  const bossKeepOut = live.filter((m) => m.d?.boss && m.state === 'idle').map((m) => ({ x: m.x, z: m.z }));
  const inBossArena = (x, z) => bossKeepOut.some((b) => dist(b.x, b.z, x, z) < 11);
  const claimedFrontiers = [...bossKeepOut];

  // Helper: check if a healthy human is already handling a spot comfortably (so bots don't crowd them!)
  const humanHandling = (x, z, threatCount = 0) => humans.some((h) => {
    const e = posOf(h); if (!e) return false;
    return dist(e.x, e.z, x, z) < 9.5 && h.H.hp > h.H.max * 0.5 && threatCount <= 4;
  });

  // 1. Cluster visible threats around structures & flanks; compute DPS deficit (reinforce weakest DPS first!)
  const flanks = [];
  for (const s of structs) {
    let n = 0, hpSum = 0, sx = 0, sz = 0;
    for (const m of live) {
      if (!awakeM(m) || m.lair || !known(m.x, m.z)) continue;
      if (dist(m.x, m.z, s.x, s.z) < 13) { n++; hpSum += m.hp; sx += m.x; sz += m.z; }
    }
    if (!n) continue;
    const cx = sx / n, cz = sz / n;
    // Measure how much human DPS is already covering this flank
    let humanDpsHere = 0;
    for (const h of humans) {
      const e = posOf(h);
      if (e && dist(e.x, e.z, cx, cz) < 11) humanDpsHere += (h.H.dmg || 1) * 18 * (h.H.hp / Math.max(1, h.H.max));
    }
    if (humanHandling(cx, cz, n) && humanDpsHere > hpSum * 0.35) continue; // human has it under control!
    flanks.push({ x: cx, z: cz, s, n, deficit: hpSum - humanDpsHere + (s === post ? 180 : 0) });
  }
  // Also check humans who are genuinely overwhelmed (>4 mobs or <50% HP) so bots rush to peel!
  for (const h of humans) {
    const e = posOf(h); if (!e) continue;
    let n = 0, hpSum = 0, elite = false;
    for (const m of live) if (awakeM(m) && (!post || !m.lair) && known(m.x, m.z) && dist(m.x, m.z, e.x, e.z) < 10) { n++; hpSum += m.hp; elite ||= !!m.d?.elite; }
    if (n >= 5 || (!post && elite) || (n >= (post ? 2 : 1) && h.H.hp < h.H.max * 0.5)) {
      flanks.push({ x: e.x, z: e.z, s: null, n, deficit: hpSum + (h.H.hp < h.H.max * 0.45 ? 350 : 120) });
    }
  }
  flanks.sort((a, b) => b.deficit - a.deficit);

  const pickBestBot = (scoreFn) => {
    let best = null, bs = -1e9;
    for (const P of ais) {
      if (used.has(P)) continue;
      const sc = scoreFn(P);
      if (sc <= -1e5) continue; // vetoed by the bot's stance (e.g. With Me bots never get pulled away to flanks or nodes)
      if (sc > bs) { bs = sc; best = P; }
    }
    return best;
  };

  // Assign bots to reinforce weakest-DPS flanks first (Tanks & Carries & Supports prioritized!)
  for (const fl of flanks) {
    const need = Math.min(3, Math.max(1, Math.ceil(fl.n / 4)));
    for (let k = 0; k < need; k++) {
      const P = pickBestBot((q) => {
        const eff = roleOf(q) !== 'auto' ? roleOf(q) : squadMode;
        if (eff === 'gather' || eff === 'rally') return -1e6;
        const st = heroStrengthOf(q.ent?.file || q.file);
        const e = posOf(q);
        const d = e ? dist(e.x, e.z, fl.x, fl.z) : 10;
        return (k === 0 ? st.tank * 3 : st.carry * 2.5 + st.support * 2) - d * (post ? 0.4 : 2) - (!post && (q.brain?.work || q.brain?.carry) ? 20 : 0);
      });
      if (!P) break;
      used.add(P);
      orders.set(P, { kind: 'defend', label: fl.s ? 'Reinforcing weakest flank' : 'Peeling for teammate', x: fl.x, z: fl.z, urgent: !fl.s });
    }
  }

  // A landing site can receive loads, but before placement there is nowhere to deliver.
  if (permissions.harvest && (post || openingSite) && nodes?.length) {
    const knownNodes = nodes.filter((e) => e.node && !e.node.spent && e.node.amount > 0 && (post || needKinds.includes(e.node.kind)) && known(e.t.x, e.t.z) && !inBossArena(e.t.x, e.t.z) && !humans.some((h) => { const p = posOf(h); return p && dist(p.x, p.z, e.t.x, e.t.z) < 4.5; }));
    const wantGatherers = Math.max(1, Math.min(Math.ceil(ais.length / 2), knownNodes.length));
    let assignedG = 0;
    while (assignedG < wantGatherers) {
      const P = pickBestBot((q) => {
        const eff = roleOf(q) !== 'auto' ? roleOf(q) : squadMode;
        if (eff === 'defend' || eff === 'rally') return -1e6;
        const st = heroStrengthOf(q.ent?.file);
        const e = posOf(q);
        const trip = openingSite && !post && e ? dist(e.x, e.z, openingSite.x, openingSite.z) : 0;
        return (eff === 'gather' ? 30 : 0) + st.scout * 3.5 - trip;
      });
      if (!P) break;
      const pe = posOf(P) || { x: 0, z: 0 };
      const wantK = needKinds.filter((k) => knownNodes.some((nd) => nd.node.kind === k && !claimedNodes.has(nd)));
      const prefK = wantK.length ? wantK[assignedG % wantK.length] : null;
      const banned = (nd) => (P.brain?.bl?.get?.(nd) || 0) > now;
      const pickNode = (kind) => {
        let bestN = null, bd = 1e9;
        for (const nd of knownNodes) {
          if (claimedNodes.has(nd) || banned(nd)) continue;
          if (kind && nd.node.kind !== kind) continue;
          const d = dist(pe.x, pe.z, nd.t.x, nd.t.z) + (post ? dist(post.x, post.z, nd.t.x, nd.t.z) * 0.5 : 0);
          if (d < bd) { bd = d; bestN = nd; }
        }
        return bestN;
      };
      let bestN = pickNode(prefK);
      // no delivery from this gatherer for 45 s: its deposit is dropped for a minute, another known one of the same kind is picked
      if (bestN && watchGatherer(P, now, bestN.node.kind)) bestN = pickNode(bestN.node.kind) || pickNode(prefK) || bestN;
      if (!bestN) break;
      claimedNodes.add(bestN); used.add(P); assignedG++;
      orders.set(P, { kind: 'gather', pref: bestN.node.kind, label: `Gathering ${bestN.node.kind}`, x: bestN.t.x, z: bestN.t.z, node: bestN });
    }
  }

  // Match the closest free looter/chest pair first, not the first chest in map generation order.
  if (permissions.hunt && chests?.length) {
    const pairs = [];
    for (const ch of chests) {
      if (ch.opened || ch.fell || !known(ch.x, ch.z) || inBossArena(ch.x, ch.z) || humanLooting(ch)) continue;
      for (const P of ais) {
        if (used.has(P) || P.brain?.work || P.brain?.carry || !['auto', 'focus'].includes(stance(P))) continue;
        const e = posOf(P);
        if (e) pairs.push({ P, ch, cost: dist(e.x, e.z, ch.x, ch.z) });
      }
    }
    const taken = new Set();
    for (const { P, ch } of pairs.sort((a, b) => a.cost - b.cost)) {
      if (used.has(P) || taken.has(ch)) continue;
      used.add(P); taken.add(ch); spread.push(ch);
      orders.set(P, { kind: 'chest', label: 'Claiming chest', x: ch.x, z: ch.z, target: ch });
    }
  }
  // Remaining bots explore different fog edges or reinforce the base perimeter.
  for (const P of ais) {
    if (used.has(P)) continue;
    const eff = roleOf(P) !== 'auto' ? roleOf(P) : squadMode;
    const pe = posOf(P) || { x: 0, z: 0 };
    if (eff === 'rally' && humans[0]) {
      const he = posOf(humans[0]);
      orders.set(P, { kind: 'escort', label: 'Escorting you', x: he.x, z: he.z });
      continue;
    }
    if (eff === 'defend' && (post || openingSite)) {
      const base = post || openingSite;
      orders.set(P, { kind: 'defend', label: 'Holding perimeter', x: base.x, z: base.z });
      continue;
    }
    const hs = holdSpot?.(P);
    if (hs && (!scoutOk || hs.prefer)) { orders.set(P, { kind: 'anchor', label: hs.label || 'Holding lane', x: hs.x, z: hs.z }); continue; }
    // Before the Command Post is built, bots always fan out to scout fog, chests & deposits (even under Base Guard / Gatherers)
    // unless explicitly ordered to Escort Only or With Me.
    const openScout = !post && (permissions.hunt || permissions.harvest || permissions.build) && eff !== 'rally' && eff !== 'defend';
    const canScout = (permissions.hunt && (!post || scoutOk) && (post || ['auto', 'focus'].includes(eff))) || openScout;
    const frontier = canScout ? findFogFrontier(W, pe.x, pe.z, known, claimedFrontiers, spread, P.flow?.d) : null;
    if (frontier) {
      if (post) claimedFrontiers.push(frontier); else spread.push(frontier);
      orders.set(P, { kind: 'scout', label: 'Exploring fog frontier', x: frontier.x, z: frontier.z });
    } else if (post) {
      const a = (P.slot || 1) * 2.1;
      orders.set(P, { kind: 'patrol', label: 'Sweeping perimeter', x: post.x + Math.cos(a) * 8, z: post.z + Math.sin(a) * 8 });
    } else if (openScout) {
      // Even on frame 1 before fog settles (or when fog is off), fan out across the home meadow instead of standing still at spawn
      const origin = openingSite || humanSpots[0] || pe;
      const idx = ais.indexOf(P), a = (idx / Math.max(1, ais.length)) * 6.2832 + 0.4;
      const tx = origin.x + Math.cos(a) * 11, tz = origin.z + Math.sin(a) * 11;
      spread.push({ x: tx, z: tz });
      orders.set(P, { kind: 'scout', label: 'Scouting meadow', x: tx, z: tz });
    } else if (humanSpots.length) {
      const h = humanSpots.reduce((a, b) => dist(a.x, a.z, pe.x, pe.z) <= dist(b.x, b.z, pe.x, pe.z) ? a : b);
      orders.set(P, { kind: 'escort', label: 'Covering teammate', x: h.x, z: h.z });
    }
  }
  return orders;
};

// Shared player-issued group bot controls (applies to AI teammates in human solo & co-op runs).
// ids & keys are stable (saved state + key bindings); array order is the on-screen order. label = 1-2 plain words, desc = exactly what the bots do.
export const SQUAD_MODES = [
  { id: 'auto',   key: 'F1', ico: '⚔️', label: 'Auto',      ack: 'On it!',     tip: 'Bots decide for themselves',        desc: 'Bots split up on their own: defend the base, build, gather and hunt.' },
  { id: 'rally',  key: 'F5', ico: '🤝', label: 'With Me',   ack: 'With you!',  tip: 'The whole squad backs you up',      desc: 'The whole squad sticks with you, fights whatever you fight, and follows you into camps, mini-bosses and the raid boss.' },
  { id: 'focus',  key: 'F2', ico: '🎯', label: 'My Target', ack: 'Target!',    tip: 'Everyone hits what you mark',       desc: 'Select an enemy. Bot heroes break off other jobs and focus your marked target.' },
  { id: 'defend', key: 'F3', ico: '🛡️', label: 'Defend',    ack: 'Defending!', tip: 'Guard the Command Post',            desc: 'Fall back and guard the Command Post and walls.' },
  { id: 'gather', key: 'F4', ico: '🪓', label: 'Gather',    ack: 'Gathering!', tip: 'Harvest and build',                 desc: 'Harvest resources and finish building sites.' },
];
export const HERO_ROLES = ['auto', 'defend', 'gather', 'rally'];
export const squadCmd = { mode: 'auto', roles: new WeakMap(), listeners: [] };
export const setSquadMode = (mode) => {
  if (!SQUAD_MODES.some((m) => m.id === mode)) return;
  squadCmd.mode = mode;
  for (const fn of squadCmd.listeners) fn(mode);
};
export const getHeroRole = (P) => squadCmd.roles.get(P) || 'auto';
export const cycleHeroRole = (P) => {
  const cur = getHeroRole(P), nxt = HERO_ROLES[(HERO_ROLES.indexOf(cur) + 1) % HERO_ROLES.length];
  squadCmd.roles.set(P, nxt);
  for (const fn of squadCmd.listeners) fn(squadCmd.mode, P, nxt);
  return nxt;
};

// Smart active ability triggers that human auto-cast leaves manual (Roll Back, Blink, clutch Rally Cry / Shield Bash / Support Heals / Novas)
export const tryTacticalAbilities = (P, l, H, live, base, roomAt, cast, danger, awakeM, players = [], structs = []) => {
  if (H.dead || H.dash || H.lock > 0 || !H.kit) return false;
  const cls = H.kit.name;
  let closeMobs = 0, midMobs = 0, nearElites = 0, avgX = 0, avgZ = 0;
  for (const m of live) {
    if (!awakeM(m)) continue;
    const d = dist(m.x, m.z, l.x, l.z) - m.rad;
    if (d < 3.2) { closeMobs++; avgX += m.x; avgZ += m.z; }
    if (d < 4.5) midMobs++;
    if (d < 6.5 && m.d.elite) nearElites++;
  }
  const dx = closeMobs ? avgX / closeMobs : (danger ? danger.sx : l.x);
  const dz = closeMobs ? avgZ / closeMobs : (danger ? danger.sz : l.z);
  const injuredAllies = players.reduce((n, q) => n + (!q.H.dead && q.H.hp < q.H.max * 0.72 ? 1 : 0), 0);
  const hurtStruct = structs.some((s) => s.hp < s.max * 0.8);

  // Ranger: Roll Back (E, slot 1) to escape slams or melee rushes
  if (cls === 'Ranger' && H.cds[1] <= 0) {
    const needEscape = (danger && danger.d < danger.r * 0.9) || closeMobs >= 2 || (H.hp < H.max * 0.55 && closeMobs >= 1);
    if (needEscape) return cast(1, false);
  }
  // Mage: Blink (E, slot 1) to escape, Frost/Hex/Blood Nova (Q, slot 0) on packs, Wild Bloom (R, slot 2) for team heals
  if (cls === 'Mage') {
    if (H.cds[1] <= 0) {
      const needEscape = (danger && danger.d < danger.r * 0.9) || closeMobs >= 2 || (H.hp < H.max * 0.5 && closeMobs >= 1);
      if (needEscape) {
        const esc = bestEscapeDir(l.x, l.z, dx, dz, live, base, roomAt, 5.2, awakeM);
        if (esc && esc[2] >= 2.2) { l.ry = ang(esc[0], esc[1]); return cast(1, false); }
      }
    }
    if (H.cds[0] <= 0 && (midMobs >= 2 || (nearElites > 0 && midMobs >= 1) || (H.hp < H.max * 0.7 && closeMobs >= 1))) {
      return cast(0, false);
    }
    if (H.cds[2] <= 0 && (injuredAllies >= 2 || (H.v.regen && (injuredAllies >= 1 || midMobs >= 3)))) {
      return cast(2, false);
    }
  }
  // Knight: Shield Bash (Q, slot 0) to stun slamming elites/breachers, Whirlwind (E, slot 1) on packs, Rally Cry / Holy Beacon (R, slot 2) for clutch heals
  if (cls === 'Knight') {
    if (H.cds[0] <= 0 && closeMobs >= 1) {
      const threat = live.find((m) => awakeM(m) && dist(m.x, m.z, l.x, l.z) - m.rad < 2.5 && (m.state === 'slam' || m.d.elite || m.tS));
      if (threat) { H.target = threat; return cast(0, false); }
    }
    if (H.cds[1] <= 0 && closeMobs >= 2) return cast(1, false);
    if (H.cds[2] <= 0 && ((H.hp < H.max * 0.62 && closeMobs >= 1) || injuredAllies >= 2 || (H.v.killHeal && hurtStruct) || (nearElites > 0 && H.hp < H.max * 0.8))) {
      return cast(2, false);
    }
  }
  return false;
};

// Finds the highest-priority dropped XP gem within range (prefers dense clusters and expiring gems)
export const findNearbyGem = (l, gems, maxD = 13) => {
  // gatherers & scouts only scoop gems they walk over; everyone else at most a short 6 u detour (was up to 18 u: co-op bots spent
  // whole minutes "Collecting XP gems" instead of holding their lane / gathering)
  maxD = econBodies.has(l) ? Math.min(maxD, 2.5) : Math.min(maxD, 6);
  let best = null, bestSc = -1e9;
  for (const g of gems) {
    if (g.st < 1) continue;
    const d = dist(g.x, g.z, l.x, l.z);
    if (d > maxD) continue;
    const sc = (g.val || 1) * 2.5 + (g.t > 24 ? 6 : 0) - d;
    if (sc > bestSc) { bestSc = sc; best = g; }
  }
  return best;
};

// What the squad's next goal is short of, most-short first (wood/stone first on ties): the Command Post upgrade once the tower floor
// is met (>= 4 towers, the same point the HUD switches to "Save for the Keep/Citadel"), plus the next arrow tower before that.
// the next Command Post tier with its squad-scaled cost (sim/progression postUpCost), so bots save for what the upgrade really costs
export const nextPostUp = (bd, teamSize = 1) => {
  const nx = bd?.postUp?.(); if (!nx) return null;
  const cost = postUpCost((bd.level || 1) + 1, teamSize);
  return cost ? { ...nx, cost } : nx;
};
const teamOf = (cx) => cx?.combat?.()?.teamSize?.() || cx?.combat?.()?.devPlayers?.()?.length || 1;

export const goalNeeds = (ec, bd, teamSize = 1) => {
  if (!ec || !bd) return [];
  const st = ec.stock || {}, towers = (bd.list?.() || []).filter((S) => !S.dead && S.type !== 'wall').length, goal = {};
  const addC = (c) => { for (const [k, v] of Object.entries(c || {})) goal[k] = (goal[k] || 0) + v; };
  const pup = nextPostUp(bd, teamSize);
  if (pup?.cost && towers >= 4) addC(pup.cost); else addC(bd.TYPES?.arrow?.cost);
  return Object.keys(goal).filter((k) => (st[k] || 0) < goal[k]).sort((a, b) => (goal[b] - (st[b] || 0)) / goal[b] - (goal[a] - (st[a] || 0)) / goal[a] || (['wood', 'stone'].includes(b) ? 1 : 0) - (['wood', 'stone'].includes(a) ? 1 : 0));
};

// Next-tier resource nobody has discovered yet -> what the human HUD should say and where to point (cached 2 s, cheap to poll).
// { kind, text: 'Find Silver — scout the mid ring NE', x, z, compass, ring } or null when every short resource is already known.
let hintCache = { t: -9, key: '', v: null };
export const tierScoutHint = (cx) => {
  const ec = cx.econ?.(), bd = cx.build?.(), W = cx.getW?.(), post = ec?.post;
  if (!ec || !bd || !W || !post?.built) return null;
  const nx = nextPostUp(bd, teamOf(cx)); if (!nx?.cost) return null;
  const known = new Set(ec.nodes().map((e) => e.node.kind));
  const kind = Object.keys(nx.cost).find((k) => (ec.stock[k] || 0) < nx.cost[k] && !known.has(k));
  if (!kind) return null;
  const now = performance.now() / 1000, key = kind + '|' + (bd.level || 1);
  // locked: one target per resource until it is found or 60 s pass, so the arrow never swings E -> SE -> W -> NW
  if (hintCache.key === key && hintCache.v && now - hintCache.t < 60) return hintCache.v;
  const v = scoutHint({ W, kind, isKnown: cx.isKnown || (() => true), fromX: post.t.x, fromZ: post.t.z });
  if (v) v.text += ` · ${Math.round(Math.hypot(v.x - post.t.x, v.z - post.t.z))} m`;
  hintCache = { t: now, key, v };
  return v;
};

// ------------------------------------------------------------------ Team Commander (bots-only macro AI)

// Pick the best Command Post tile: close to wood & stone, natural cover nearby, safe from portals
export const scorePostSites = (cx, { from = null, top = 3, maxD = 16 } = {}) => {
  const W = cx.getW(), ec = cx.econ(), ents = cx.getEnts();
  if (!W || !ec) return [];
  const woods = ents.filter((e) => e.kind === 'node' && e.node.kind === 'wood' && e.node.amount > 0);
  const stones = ents.filter((e) => e.kind === 'node' && e.node.kind === 'stone' && e.node.amount > 0);
  const portals = ents.filter((e) => e.kind === 'portal' && !e.closed);
  const l = from || cx.getLeader();
  // world-gen lane paths (portal -> centre) of still-open portals: a post where several lanes converge lets a few towers cover them all
  const openIds = new Set(portals.map((e) => e.t.portal?.id).filter((v) => v != null));
  const laneTiles = (W.lanes || []).filter((ln) => !openIds.size || openIds.has(ln.portal)).map((ln) => ln.path);
  const out = [];
  for (const t of W.tiles) {
    const dl = dist(t.x, t.z, l.x, l.z);
    if (dl < 2 || dl > maxD || ec.placeWhy(t)) continue; // cheap distance test first: the island has ~5,600 hexes
    // ensure open workspace right around the post (>= 4 walkable neighbors)
    let openNbr = 0;
    for (const [dq, dr] of DIRS) {
      const n = W.map.get((t.q + dq) + ',' + (t.r + dr));
      if (n && isWalkable(n)) openNbr++;
    }
    if (openNbr < 4) continue;
    // natural terrain barriers at hex radius 2-4 act as free walls
    let cover = 0;
    for (let dq = -4; dq <= 4; dq++) for (let dr = -4; dr <= 4; dr++) {
      const hd = hexDist(0, 0, dq, dr); if (hd < 2 || hd > 4) continue;
      const n = W.map.get((t.q + dq) + ',' + (t.r + dr));
      if (!n || !isWalkable(n)) cover++;
    }
    const dWood = woods.reduce((m, e) => Math.min(m, dist(t.x, t.z, e.t.x, e.t.z)), 40);
    const dStone = stones.reduce((m, e) => Math.min(m, dist(t.x, t.z, e.t.x, e.t.z)), 40);
    const dPort = portals.reduce((m, e) => Math.min(m, dist(t.x, t.z, e.t.x, e.t.z)), 50);
    let meet = 0;
    for (const path of laneTiles) if (path.some(([q, r]) => hexDist(q, r, t.q, t.r) <= 4)) meet++;
    const sc = (t.type === 'grass' ? 5 : 0) + 18 / (1 + dWood * 0.25) + 18 / (1 + dStone * 0.25) + Math.min(cover, 14) * 0.55 + Math.min(dPort, 30) * 0.45 - dl * 0.55 + Math.min(meet, 4) * 6;
    const why = [meet >= 2 ? `${meet} lanes meet` : meet === 1 ? '1 lane' : 'off the lanes', `wood ${Math.round(dWood)} m`, `stone ${Math.round(dStone)} m`].join(' · ');
    out.push({ t, q: t.q, r: t.r, x: t.x, z: t.z, score: Math.round(sc * 10) / 10, why });
  }
  out.sort((a, b) => b.score - a.score);
  // spread the picks: never suggest two hexes right next to each other
  const pick = [];
  for (const o of out) { if (pick.length >= top) break; if (pick.every((p) => hexDist(p.q, p.r, o.q, o.r) >= 3)) pick.push(o); }
  return pick;
};


// Score candidate build tiles inside the Command Post radius using real portal approach corridors
// corridors: [{ portal, path: [tile...] }] from the post; focus = one lane's portal (HUD "build a tower for THIS lane")
export const scoreBuildTiles = (cx, type, corridors = [], { focus = null, top = 1 } = {}) => {
  const W = cx.getW(), bd = cx.build(), ec = cx.econ(), p = ec?.post;
  if (!W || !bd || !p?.built) return [];
  const rad = bd.buildR(), built = bd.list();
  const isWall = type === 'wall', isFrost = type === 'frost', isCannon = type === 'cannon';
  // collect corridor tiles near the base
  const corrTiles = [];
  for (const c of corridors) {
    for (const t of c.path) {
      const hd = hexDist(p.t.q, p.t.r, t.q, t.r);
      if (hd >= 2 && hd <= rad + 2) corrTiles.push({ t, hd, assault: !!c.portal.assault, w: focus ? (c.portal === focus ? 3 : 0.25) : 1 });
    }
  }
  const frosts = built.filter((s) => s.type === 'frost' && !s.dead);
  const towers = built.filter((s) => s.type !== 'wall' && !s.dead);
  const walls = built.filter((s) => s.type === 'wall' && !s.dead);

  const out = [];
  for (const t of W.tiles) {
    const hd = hexDist(p.t.q, p.t.r, t.q, t.r);
    if (hd < 2 || hd > rad) continue;
    { const w = bd.why(t, type); if (w && !w.startsWith('Need ')) continue; } // affordability is checked when placing (the HUD suggests before you can pay)
    // never block the single open tile directly on a bridge approach or leave the post boxed in
    let walkNbr = 0, wallNbr = 0;
    for (const [dq, dr] of DIRS) {
      const n = W.map.get((t.q + dq) + ',' + (t.r + dr));
      if (!n) continue;
      if (isWalkable(n)) walkNbr++;
      if (walls.some((w) => w.t === n)) wallNbr++;
    }
    if (walkNbr < 3) continue; // preserve walkability lanes so heroes/bots never get trapped

    let corrScore = 0, onPath = false;
    for (const ct of corrTiles) {
      const d = hexDist(t.q, t.r, ct.t.q, ct.t.r);
      if (d === 0) onPath = true;
      if (d <= 2) corrScore += (3 - d) * (ct.assault ? 2.4 : 1.4) * ct.w;
    }
    if (!corrTiles.length) corrScore = 1;

    let sc = 0;
    if (isWall) {
      // Castle curtain walls sit in front of towers (radius 4-6) separating towers/heroes from portal approaches, extending cleanly into continuous lines anchored to terrain
      if (hd < 4 || hd > Math.min(6, rad)) continue;
      if (wallNbr >= 3) continue; // avoid solid blobs, form clean defensive curtain lines
      const behindTower = towers.some((tw) => hexDist(p.t.q, p.t.r, tw.t.q, tw.t.r) > hd && hexDist(t.q, t.r, tw.t.q, tw.t.r) <= 2);
      if (behindTower) continue; // never place a wall behind a tower instead of protecting it
      // leave 1-hex sally ports by avoiding plugging a 2-neighbor chokepoint unless extending a curtain flank
      sc = corrScore * 2.5 + (onPath ? 1.8 : 2.6) + (wallNbr === 1 ? 6.5 : wallNbr === 2 ? 3.5 : 0) + (6 - walkNbr) * 1.8;
      // strong bonus for shielding existing towers from the outside
      for (const tw of towers) {
        const td = hexDist(t.q, t.r, tw.t.q, tw.t.r);
        if (td >= 1 && td <= 2 && hd > hexDist(p.t.q, p.t.r, tw.t.q, tw.t.r)) sc += 5.5;
      }
    } else if (isFrost) {
      // frost towers sit right behind the front wall line (radius 3-5), spaced apart
      if (hd < 3 || hd > 5) continue;
      if (frosts.some((f) => hexDist(t.q, t.r, f.t.q, f.t.r) < 4)) continue;
      sc = corrScore * 3.0 + (onPath ? -2.2 : 2.5);
    } else if (isCannon) {
      // cannons sit at radius 2-4 behind walls & frost towers, shelling crowded chokes
      if (hd < 2 || hd > 4) continue;
      if (towers.some((tw) => hexDist(t.q, t.r, tw.t.q, tw.t.r) < 2)) continue;
      sc = corrScore * 2.8 + (onPath ? -2.5 : 2) + (t.lv > 0 ? 3 : 0);
      for (const f of frosts) { const fd = hexDist(t.q, t.r, f.t.q, f.t.r); if (fd >= 1 && fd <= 3) sc += 5.5; }
    } else {
      // arrow towers: inner ring radius 2-4 behind wall line, covering all incoming approaches
      if (hd < 2 || hd > 4) continue;
      if (towers.some((tw) => hexDist(t.q, t.r, tw.t.q, tw.t.r) < 2)) continue;
      sc = corrScore * 2.6 + (onPath ? -2.0 : 2.2) + (t.lv > 0 ? 2.5 : 0);
      const minTw = towers.reduce((m, tw) => Math.min(m, hexDist(t.q, t.r, tw.t.q, tw.t.r)), 10);
      sc += Math.min(minTw, 5) * 1.3;
    }
    out.push({ t, sc });
  }
  out.sort((a, b) => b.sc - a.sc);
  return out.slice(0, top).map((o) => o.t);
};

// Real hex paths from each open portal to the Command Post (one flood from the post serves every portal: steps are symmetric)
export const corridorsFor = (W, postTile, portalEnts) => {
  const out = []; if (!W || !postTile) return out;
  const dest = isWalkable(postTile) ? postTile : DIRS.map(([a, b]) => W.map.get((postTile.q + a) + ',' + (postTile.r + b))).find((n) => n && isWalkable(n));
  const fl = dest ? flood(W, dest.q, dest.r) : null;
  for (const e of portalEnts) {
    const start = isWalkable(e.t) ? e.t : DIRS.map(([a, b]) => W.map.get((e.t.q + a) + ',' + (e.t.r + b))).find((n) => n && isWalkable(n));
    let path = null;
    if (start && fl && fl.dist.has(start.q + ',' + start.r)) { path = []; for (let k = start.q + ',' + start.r; k; k = fl.prev.get(k)) path.push(W.map.get(k)); }
    if (path && path.length > 2) out.push({ portal: e, path });
  }
  return out;
};
// Where a "hold" hero stands for a lane: on its corridor at the meadow edge (~6 hexes out from the post)
export const laneHoldSpot = (corr, postTile, ring = 6) => {
  if (!corr?.path?.length || !postTile) return null;
  let best = null, bd = 1e9;
  for (const t of corr.path) { const d = Math.abs(hexDist(t.q, t.r, postTile.q, postTile.r) - ring); if (d < bd) { bd = d; best = t; } }
  return best;
};
// Landing role call by squad size: 1x B · 2x B+H · 4x B,H,H,G · 8x B,B,H,H,H,H,G,G (sizes in between interpolate)
export const ROLE_PLAN = { 1: ['build'], 2: ['build', 'hold'], 3: ['build', 'hold', 'gather'], 4: ['build', 'hold', 'hold', 'gather'], 5: ['build', 'hold', 'hold', 'hold', 'gather'], 6: ['build', 'build', 'hold', 'hold', 'hold', 'gather'], 7: ['build', 'build', 'hold', 'hold', 'hold', 'gather', 'gather'], 8: ['build', 'build', 'hold', 'hold', 'hold', 'hold', 'gather', 'gather'] };
// players -> Map(P -> role). Humans take the builder slots first, then tanks hold lanes, supports build, scouts gather.
export const autoRolesFor = (players) => {
  const plan = (ROLE_PLAN[Math.max(1, Math.min(8, players.length))] || ROLE_PLAN[8]).slice();
  const out = new Map();
  const take = (role) => { const i = plan.indexOf(role); if (i < 0) return false; plan.splice(i, 1); return true; };
  const humans = players.filter((p) => !p.ai), bots = players.filter((p) => p.ai);
  for (const P of humans) out.set(P, take('build') ? 'build' : take('hold') ? 'hold' : (plan.shift() || 'hold'));
  const st = (P) => heroStrengthOf(P.ent?.file || P.file);
  for (const role of ['hold', 'build', 'gather']) {
    while (plan.includes(role)) {
      const left = bots.filter((P) => !out.has(P)); if (!left.length) break;
      left.sort((a, b) => (role === 'hold' ? st(b).tank - st(a).tank : role === 'build' ? st(b).support - st(a).support : st(b).scout - st(a).scout));
      take(role); out.set(left[0], role);
    }
  }
  for (const P of players) if (!out.has(P)) out.set(P, 'hold');
  return out;
};

export const createCommander = (cx) => {
  const state = {
    tick: 0,
    phase: 'Booting',
    postSite: null,
    laneKey: '',
    corridors: [], // [{ portal, path, chokes }]
    buildCd: 0,
    craftCd: 0,
    botCd: 0,
    orders: new Map(), // player -> { kind, label, x, z, target, urgent }
    sealing: null,     // { P, e, t, x, z, hp }
    focusMob: null,    // shared squad focus-fire target
  };

  const reset = () => {
    state.tick = 0; state.phase = 'Scouting'; state.postSite = null; state.laneKey = '';
    state.corridors = []; state.buildCd = 0; state.craftCd = 0; state.botCd = 0; state.econRes = false;
    state.orders.clear(); state.sealing = null; state.focusMob = null;
  };

  const pickPostSite = () => scorePostSites(cx, { top: 1 })[0]?.t || null;

  // Compute real hex paths from each open portal to the Command Post to find true choke points & tower spots
  const refreshCorridors = () => {
    const W = cx.getW(), ec = cx.econ(), p = ec?.post;
    if (!W || !p) return;
    const open = cx.getEnts().filter((e) => e.kind === 'portal' && !e.closed);
    const key = p.t.q + ',' + p.t.r + '|' + open.map((e) => e.t.q + ',' + e.t.r).join(';');
    if (key === state.laneKey) return;
    state.laneKey = key;
    state.corridors = [];
    // find a walkable tile next to the post for pathfinding (post tile becomes solid when built)
    const dest = isWalkable(p.t) ? p.t : DIRS.map(([a, b]) => W.map.get((p.t.q + a) + ',' + (p.t.r + b))).find((n) => n && isWalkable(n));
    // one flood from the post serves every portal (steps are symmetric): walking its prev links from a portal is that portal's path in
    const fl = dest ? flood(W, dest.q, dest.r) : null;
    for (const e of open) {
      const start = isWalkable(e.t) ? e.t : DIRS.map(([a, b]) => W.map.get((e.t.q + a) + ',' + (e.t.r + b))).find((n) => n && isWalkable(n));
      let path = null;
      if (start && fl && fl.dist.has(start.q + ',' + start.r)) { path = []; for (let k = start.q + ',' + start.r; k; k = fl.prev.get(k)) path.push(W.map.get(k)); }
      if (path && path.length > 2) state.corridors.push({ portal: e, path });
    }
  };

  const pickBuildTile = (type) => scoreBuildTiles(cx, type, state.corridors)[0] || null;

  // Manage base building, tower upgrades, repairs, helper bots, and workshop crafting/use
  const runMacro = (dt, players, live, posOf, awakeM) => {
    const ec = cx.econ(), bd = cx.build(), up = cx.upg(), bt = cx.bots(), c = cx.combat();
    if (!ec?.post?.built || ec.post.dead || !bd) return;
    refreshCorridors();

    const list = bd.list(), built = list.filter((s) => s.built && !s.dead);
    const sites = list.filter((s) => !s.built && !s.dead);
    const arrows = list.filter((s) => s.type === 'arrow' && !s.dead).length;
    const frosts = list.filter((s) => s.type === 'frost' && !s.dead).length;
    const cannons = list.filter((s) => s.type === 'cannon' && !s.dead).length;
    const spires = list.filter((s) => s.type === 'spire' && !s.dead).length;
    const sancts = list.filter((s) => s.type === 'sanctuary' && !s.dead).length;
    const mortars = list.filter((s) => s.type === 'mortar' && !s.dead).length;
    const walls = list.filter((s) => s.type === 'wall' && !s.dead).length;
    const towers = arrows + frosts + cannons + spires + sancts + mortars;
    const postTier = bd.level || 1;
    const helpers = bt ? bt.bots().filter((b) => b.state !== 'dead').length : 0;

    // 1. Emergency & routine structure repairs (respects host build autonomy)
    if (botMaySpend('build')) {
      if (ec.post.hp < ec.postMax * 0.8) {
        const pr = bd.postRef();
        const rc = bd.repairCost({ post: true, hp: pr.hp, max: pr.max, level: pr.level });
        if (ec.canPay(rc)) bd.repairAny(pr, 'ai');
      }
      for (const s of built) {
        if (s.hp < s.max * 0.65 && s.fixCd <= 0 && ec.canPay(bd.repairCost(s))) {
          bd.repair(s, 'ai'); break;
        }
      }
    }

    // never spend a resource the next Command Post tier is still short of on extras (helper bots, workshop crafts):
    // crafting used to eat the iron/silver/gold so the all-bot squad sat at T1 for the whole run
    const pupX = nextPostUp(bd, teamOf(cx));
    const eatsTier = (cost) => !!pupX && towers >= 3 && towers >= (cx.getEnts().filter((e) => e.kind === 'portal' && !e.closed && e.assault).length + 2) && Object.keys(cost || {}).some((k) => (pupX.cost[k] || 0) > 0 && (ec.stock[k] || 0) - cost[k] < pupX.cost[k]);
    // 2. Hire Helper Bots (up to 4) after securing the first 2 starter Arrow Towers
    state.botCd -= dt;
    const wantBots = towers < 2 ? 0 : towers < 4 ? 1 : towers < 6 ? 2 : 4;
    if (botMaySpend('helpers') && bt && state.botCd <= 0 && helpers < wantBots && ec.canPay(bt.cost()) && !eatsTier(bt.cost())) {
      state.botCd = 4;
      bt.buy(null);
    }

    // 3. Upgrade Command Post milestones & place Tier 1 -> Tier 2 -> Tier 3 Citadel buildings
    // fortify before the Citadel: half the towers (and at least the squad Citadel gate: one per active lane, 3..5) raised to the Keep's
    // Lv 2 before T3 (all-bot squads hit T3 at ~6-7 min otherwise). It was 75% of every tower: with 12 towers, frost and cannons included,
    // the upgrades ate the Citadel's stone for minutes and T3 never came.
    const tw2 = built.filter((s) => s.type !== 'wall'), lv2N = tw2.filter((s) => (s.level || 1) >= 2).length;
    const fortified = postTier !== 2 || (lv2N >= Math.ceil(tw2.length * 0.5) && !(bd.tierGate?.()?.need > 0));
    state.buildCd -= dt;
    if (botMaySpend('build') && state.buildCd <= 0 && sites.length < 2) {
      const pup = nextPostUp(bd, teamOf(cx));
      if (pup && towers >= (postTier === 1 ? 3 : 6) && fortified && ec.canPay(pup.cost)) {
        bd.upgradePost('ai'); state.buildCd = 4;
      }
    }
    // once the next tier's metals are in, new walls/towers may not eat the wood & stone the Command Post upgrade needs
    // saving for the next tier only once the defence can carry itself: towers >= active lanes + 2, post >= 85%, nothing leaking.
    // Otherwise keep building (heroic sat at 6 towers for 3.5 min while "saving", post at 68%).
    const lanesN = cx.getEnts().filter((e) => e.kind === 'portal' && !e.closed && e.assault).length;
    // a "leak" only counts once it costs the post something: with 6 lanes the 8-in-20-s alarm is up most of the time at a full-HP post,
    // and it kept the all-bot squad spending the Citadel's stone on walls and cannons for the whole Keep era
    const hurtLeak = !!c?.leaking?.() && ec.post.hp < ec.postMax * 0.95;
    const saveOk = towers >= lanesN + 2 && ec.post.hp >= ec.postMax * 0.85 && !hurtLeak;
    const pupNow = nextPostUp(bd, teamOf(cx)), metalsIn = saveOk && pupNow && towers >= (postTier === 1 ? 3 : 6) && Object.entries(pupNow.cost).every(([k, v]) => k === 'wood' || k === 'stone' || (ec.stock[k] || 0) >= v);
    const canSpend = (cost) => (metalsIn ? ec.canPay(Object.fromEntries([...new Set([...Object.keys(cost), ...Object.keys(pupNow.cost)])].map((k) => [k, (cost[k] || 0) + (pupNow.cost[k] || 0)]))) : ec.canPay(cost));
    // saving for the next tier (tower floor met): no walls, and once fortified no tower upgrades either, unless a lane is leaking or the
    // post is under 70% (seed 4242 put 10 walls up by 1:28 at T1 and the Citadel never came)
    const savingTier = !!pupNow && postTier < 3 && towers >= (postTier === 1 ? 3 : 6) && !hurtLeak && ec.post.hp >= ec.postMax * 0.7;
    const holdExtras = savingTier && fortified;
    if (botMaySpend('build') && state.buildCd <= 0 && sites.length < 2) {
      let want = null;
      if (arrows < 3) want = 'arrow';
      else if (walls < 5 && !savingTier) want = 'wall';
      else if (postTier >= 2 && frosts < 2 && ec.canPay(bd.TYPES.frost.cost)) want = 'frost';
      else if (postTier >= 2 && cannons < 2 && ec.canPay(bd.TYPES.cannon.cost)) want = 'cannon';
      else if (postTier >= 3 && sancts < 1 && ec.canPay(bd.TYPES.sanctuary.cost)) want = 'sanctuary';
      else if (postTier >= 3 && spires < 2 && ec.canPay(bd.TYPES.spire.cost)) want = 'spire';
      else if (postTier >= 3 && mortars < 2 && ec.canPay(bd.TYPES.mortar.cost)) want = 'mortar';
      else if (walls < 10 && !savingTier) want = 'wall';
      else if (postTier >= 2 && cannons < 4 && ec.canPay(bd.TYPES.cannon.cost)) want = 'cannon';
      else if (arrows < 6) want = 'arrow';

      // with a solid defence (8+ towers, post healthy) new towers may not eat what the next tier still needs (iron went to cannons forever)
      const saving = saveOk && towers >= 8;
      if (want && (arrows < 3 ? ec.canPay(bd.TYPES[want].cost) : canSpend(bd.TYPES[want].cost)) && !(saving && eatsTier(bd.TYPES[want].cost))) {
        const t = pickBuildTile(want);
        if (t && bd.place(t, want, 'ai')) state.buildCd = 2.5;
      }
      // 4. Upgrade towers within current Command Post Tier cap
      if (state.buildCd <= 0 && towers >= 3 && postTier >= 2 && !holdExtras) {
        const upCand = built
          .filter((s) => s.type !== 'wall' && s.level < postTier && ec.canPay(bd.upgCost(s)) && !(saving && fortified && eatsTier(bd.upgCost(s))))
          .sort((a, b) => a.level - b.level || (b.type === 'spire' || b.type === 'mortar' ? 3 : b.type === 'cannon' ? 2 : b.type === 'frost' ? 1 : 0) - (a.type === 'spire' || a.type === 'mortar' ? 3 : a.type === 'cannon' ? 2 : a.type === 'frost' ? 1 : 0));
        if (upCand[0]) { bd.upgrade(upCand[0], 'ai'); state.buildCd = 3; }
      }
    }

    // 5. Workshop crafting & clutch power-up usage (respects host craft autonomy)
    state.craftCd -= dt;
    if (autonomy.craft && up && towers >= 2) {
      const inv = up.inv();
      if (botMaySpend('craft') && state.craftCd <= 0) {
        const plan = ['mend', 'banner', 'drive', 'well', 'nova'];
        for (const id of plan) {
          if ((inv[id] || 0) >= 1) continue;
          const d = up.CRAFTS.find((x) => x.id === id);
          if (d && ec.canPay(d.cost) && !eatsTier(d.cost)) { up.craft(id, 'ai'); state.craftCd = 6; break; }
        }
      }
      // Use Mend Pulse when post or squad is hurting
      const aliveH = players.filter((p) => !p.H.dead);
      const avgHp = aliveH.length ? aliveH.reduce((s, p) => s + p.H.hp / Math.max(1, p.H.max), 0) / aliveH.length : 1;
      const hurtB = built.filter((s) => s.hp < s.max * 0.55).length;
      if ((inv.mend || 0) > 0 && (ec.post.hp < ec.postMax * 0.72 || avgHp < 0.52 || hurtB >= 2)) {
        up.use('mend', { x: ec.post.t.x, z: ec.post.t.z });
      }
      // Count threats near base/squad
      const awake = live.filter((m) => awakeM(m) && !m.lair);
      const nearBase = awake.filter((m) => dist(m.x, m.z, ec.post.t.x, ec.post.t.z) < 20);
      const eliteNear = awake.find((m) => m.d.elite && dist(m.x, m.z, ec.post.t.x, ec.post.t.z) < 28);
      if ((inv.banner || 0) > 0 && (c.mods.surge || 0) <= 0 && (eliteNear || nearBase.length >= 7)) {
        const at = aliveH[0] ? posOf(aliveH[0]) : ec.post.t;
        up.use('banner', { x: at.x, z: at.z });
      }
      if ((inv.drive || 0) > 0 && (c.mods.drive || 0) <= 0 && nearBase.length >= 7 && built.filter((s) => s.type !== 'wall').length >= 2) {
        up.use('drive', { x: ec.post.t.x, z: ec.post.t.z });
      }
      // Gravity Well or Nova Bomb on a dense enemy pack
      if (((inv.well || 0) > 0 || (inv.nova || 0) > 0) && awake.length >= 6) {
        let bestM = null, bestN = 5;
        for (const m of awake) {
          const n = awake.filter((o) => dist(o.x, o.z, m.x, m.z) < 5).length + (m.d.elite ? 3 : 0);
          if (n > bestN) { bestN = n; bestM = m; }
        }
        if (bestM) {
          if ((inv.nova || 0) > 0 && bestN >= 8) up.use('nova', { x: bestM.x, z: bestM.z });
          else if ((inv.well || 0) > 0) up.use('well', { x: bestM.x, z: bestM.z });
        }
      }
    }
  };

  // Estimate one hero's live effective DPS (used to commit only as many heroes as a threat zone actually needs)
  const heroDps = (P) => {
    const H = P.H; if (!H || H.dead || !H.kit) return 0;
    const b = H.kit.basic;
    const baseDmg = b.name === 'Heavy Bolt' ? 26 : b.name === 'Cleave' ? 20 : b.name === 'Holy Smite' ? 18 : b.name === 'Sword Sweep' ? 15 : b.name === 'Soul Bolt' ? 14 : b.name === 'Arcane Bolt' ? 13 : b.name === 'Blood Bolt' ? 12 : 11;
    const basicDps = (baseDmg / Math.max(0.35, b.cd * (H.cdMul || 1))) * (H.dmg || 1);
    const critMul = 1 + 0.8 * (0.1 + (H.v?.crit || 0) + (P.pm?.crit || 0));
    const abMul = 1.45; // accounts for Q/E/R AoE & burst output
    const hpMul = H.hp < H.max * 0.4 ? 0.55 : 1;
    return basicDps * critMul * abMul * hpMul;
  };

  // Estimate friendly tower DPS covering a threat cluster (plus Frost Tower slow multiplier extending kill time)
  const towerCoverage = (cx0, cz0, count, built, c) => {
    let dps = 0, frosted = false;
    const rateMul = (c.mods?.towerRate || 1) * ((c.mods?.drive || 0) > 0 ? 2 : 1);
    const dmgMul = c.mods?.towerDmg || 1;
    const rngAdd = c.mods?.towerRange || 0;
    const LVL_D = [1, 1.5, 2.2];
    for (const s of built) {
      if (s.type === 'wall' || !s.built || s.dead) continue;
      const rng = (s.def.range || 9) + (s.level - 1) * 0.8 + rngAdd;
      if (dist(s.x, s.z, cx0, cz0) > rng + 2.5) continue;
      const d = s.def.dmg * LVL_D[s.level - 1] * dmgMul * s.def.rate * rateMul;
      if (s.type === 'frost') { frosted = true; dps += d * Math.min(count, 4); }
      else if (s.type === 'cannon') dps += d * Math.min(3.4, 1 + 0.65 * Math.max(0, count - 1));
      else dps += d;
    }
    return { dps, slowMult: frosted ? 1.45 : 1 };
  };

  // Group awake threats near the base into spatial clusters and calculate exact net hero DPS needed for each
  const analyzeThreatZones = (baseThreats, postTile, built, c) => {
    const zones = [];
    for (const m of baseThreats) {
      let z = zones.find((q) => dist(q.x, q.z, m.x, m.z) < 8.5);
      if (!z) { z = { mobs: [], x: m.x, z: m.z, hp: 0, elite: false, minD: 99 }; zones.push(z); }
      z.mobs.push(m);
      const n = z.mobs.length;
      z.x = (z.x * (n - 1) + m.x) / n;
      z.z = (z.z * (n - 1) + m.z) / n;
      z.hp += m.hp * (m.d.elite ? 1.35 : m.d.ranged ? 1.15 : 1);
      if (m.d.elite) z.elite = true;
      const dp = dist(m.x, m.z, postTile.x, postTile.z);
      if (dp < z.minD) z.minD = dp;
    }
    for (const z of zones) {
      const cov = towerCoverage(z.x, z.z, z.mobs.length, built, c);
      // Kill window shrinks as enemies get closer to the Command Post; Frost Towers extend it
      const killSec = Math.max(3.8, Math.min(12, (z.minD / 2.6) * cov.slowMult));
      const reqDps = (z.hp / killSec) * 1.18;
      z.towerDps = cov.dps;
      z.needDps = Math.max(0, reqDps - cov.dps * 0.92);
      z.urgency = (z.elite ? 40 : 0) + (24 - Math.min(24, z.minD)) + z.mobs.length * 1.8;
    }
    zones.sort((a, b) => b.urgency - a.urgency);
    return zones;
  };
  // The sealer holds its ground; the rest of the strike team can fight the reinforcements.
  const tickSeal = (dt, posOf) => {
    const s = state.sealing; if (!s) return;
    const { P, e } = s, l = posOf(P), c = cx.combat(), ht = cx.hunt();
    if (!l || P.H.dead || e.closed || !ht || brokeChannel(s, l.x, l.z)) {
      state.sealing = null; return;
    }
    cx.onSealTick?.(s, l, dt);
    if (advanceChannel(s, dt, c.teamSize?.() || 1, (type) => c.spawnPortalGuard?.(e, type))) {
      state.sealing = null;
      ht.sealPortal(e, 'ai');
    }
  };

  // Main strategic update: decides phase, macro builds, and assigns each of the 4 bots a coordinated role
  const update = (dt, players, live, structs, posOf, awakeM) => {
    const c = cx.combat(), ec = cx.econ(), bd = cx.build(), ht = cx.hunt(), bt = cx.bots();
    if (!c?.on || c.run.over || !ec) return;
    tickSeal(dt, posOf);
    if ((state.tick -= dt) > 0) return;
    state.tick = 0.55;

    const alive = players.filter((p) => !p.extracted && !p.H.dead);
    if (!alive.length) return;
    const p = ec.post, ents = cx.getEnts();

    // Pick a coordinated squad focus-fire target (Boss > Warlord > Post-attacker > Mage)
    state.focusMob = null;
    {
      let best = null, bs = -1e9;
      for (const m of live) {
        if (!awakeM(m)) continue;
        const dp = p ? dist(m.x, m.z, p.t.x, p.t.z) : 10;
        if (dp > 30 && !m.d.boss) continue;
        const sc = (m.d.boss ? 50 : m.d.elite ? 30 : 0) + (dp < 6 ? 18 : 0) + (m.d.ranged ? 8 : 0) - dp * 0.5;
        if (sc > bs) { bs = sc; best = m; }
      }
      state.focusMob = best;
    }

    // ---- Phase 1: Choose and place Command Post site (only if build autonomy is on)
    if (!p) {
      if (!botMaySpend('build')) {
        state.phase = 'Waiting for host Command Post';
        for (const P of alive) state.orders.set(P, { kind: 'guard_spot', label: 'Holding ground', x: 0, z: 0 });
        return;
      }
      state.phase = 'Choosing base spot';
      if (!state.postSite || ec.placeWhy(state.postSite)) state.postSite = pickPostSite();
      const site = state.postSite;
      if (site) {
        const arrived = alive.find((P) => dist(posOf(P).x, posOf(P).z, site.x, site.z) < 2.8);
        if (arrived) {
          ec.placePost(site, 'ai');
        } else {
          const builder = [...alive].sort((a, b) => dist(posOf(a).x, posOf(a).z, site.x, site.z) - dist(posOf(b).x, posOf(b).z, site.x, site.z))[0];
          state.orders.set(builder, { kind: 'place_post', label: 'Claiming base spot', x: site.x, z: site.z, target: site });
          for (const P of alive) if (P !== builder) state.orders.set(P, { kind: 'guard_spot', label: 'Escorting to base', x: site.x, z: site.z });
        }
      }
      return;
    }

    // ---- Phase 2: Gather wood & stone and construct the Command Post
    if (!p.built) {
      const needW = Math.max(0, 10 - (ec.stock.wood || 0)), needS = Math.max(0, 5 - (ec.stock.stone || 0));
      if (ec.siteReady() && botMaySpend('build')) {
        state.phase = 'Building Command Post';
        const builder = [...alive].sort((a, b) => dist(posOf(a).x, posOf(a).z, p.t.x, p.t.z) - dist(posOf(b).x, posOf(b).z, p.t.x, p.t.z))[0];
        const bl = posOf(builder);
        if (dist(bl.x, bl.z, p.t.x, p.t.z) < 2.3) {
          ec.buildPost('ai');
        } else {
          state.orders.set(builder, { kind: 'build_post', label: 'Building Command Post', x: p.t.x, z: p.t.z });
        }
        for (const P of alive) if (P !== builder) state.orders.set(P, { kind: 'guard_spot', label: 'Guarding build site', x: p.t.x, z: p.t.z });
        return;
      }
      state.phase = `Stocking base (${10 - needW}/10 wood, ${5 - needS}/5 stone)`;
      // 75-80% combat focus: only 1 early gatherer while 3 bots guard (or 2 if completely calm)
      const calmStart = live.filter((m) => awakeM(m) && !m.lair && dist(m.x, m.z, p.t.x, p.t.z) < 20).length < 2;
      const gCount = autonomy.harvest ? Math.min(calmStart ? 2 : 1, alive.length) : 0;
      const gatherers = alive.slice(0, gCount);
      gatherers.forEach((P, idx) => {
        const want = idx === 0 ? (needW >= needS ? 'wood' : 'stone') : (needS > 0 ? 'stone' : 'wood');
        state.orders.set(P, { kind: 'gather', pref: want, label: want === 'wood' ? 'Chopping wood' : 'Mining stone', x: p.t.x, z: p.t.z });
      });
      for (const P of alive.slice(gatherers.length)) {
        state.orders.set(P, { kind: 'guard_spot', label: 'Defending site', x: p.t.x, z: p.t.z });
      }
      return;
    }

    // ---- Phase 3+: Command Post is built — run macro builder, helper bots, upgrades, workshop
    runMacro(0.55, players, live, posOf, awakeM);

    const built = bd ? bd.structures() : [];
    const sites = bd ? bd.list().filter((s) => !s.built && !s.dead) : [];
    const towers = built.filter((s) => s.type !== 'wall').length;
    const helpers = bt ? bt.bots().filter((b) => b.state !== 'dead').length : 0;
    const awakeFree = live.filter((m) => awakeM(m) && !m.lair);
    const baseThreats = awakeFree.filter((m) => dist(m.x, m.z, p.t.x, p.t.z) < 28); // the build zone is 12+ hexes (24u+) across
    const openPortals = ents.filter((e) => e.kind === 'portal' && !e.closed);
    const assaultPortals = openPortals.filter((e) => e.assault);
    const chests = ht ? ht.chests() : [];

    // Open any chest/crate a bot is already standing right next to!
    if (ht) {
      for (const P of alive) {
        const l = posOf(P);
        for (const ch of chests) {
          if (!ch.opened && dist(l.x, l.z, ch.x, ch.z) < 2.8) { ht.openChest(ch, null, P); break; }
        }
      }
    }

    // Death March priority: stranded survivors hold back-to-back as escalating rounds swarm!
    if (c.run.dm?.on) {
      state.phase = `☠ Death March · Round ${c.run.dm.round}`;
      for (const P of alive) state.orders.set(P, { kind: 'anchor', label: `Death March (Rd ${c.run.dm.round})`, x: p.t.x, z: p.t.z, urgent: true });
      return;
    }

    // Finale priority: Legendary Boss Chest -> Carry Core -> 1-Minute All-Out Extraction Charge (get INSIDE the zone!)
    const core = ht?.core?.();
    const bossChest = chests.find((ch) => !ch.opened && ch.tier === 'boss');
    if (core && !core.done) {
      if (core.charging) {
        const left = Math.max(0, core.chargeDur - core.charge);
        state.phase = left <= 12 ? `⚡ Beam-Up in ${Math.ceil(left)}s — Get Inside!` : `⚡ Extraction Siege (${Math.ceil(left)}s)`;
        alive.forEach((P, i) => {
          const a = (i / Math.max(1, alive.length)) * 6.283;
          const r = left <= 12 ? Math.min(3.2, core.r * 0.48) : Math.min(5.0, core.r * 0.78);
          state.orders.set(P, { kind: 'anchor', label: left <= 12 ? 'Entering beam!' : 'Holding Extraction!', x: core.zone.x + Math.cos(a) * r, z: core.zone.z + Math.sin(a) * r, urgent: true });
        });
        return;
      }
      state.phase = core.carrier ? 'Carrying Core to Extract!' : 'Recovering Boss Core!';
      for (const P of alive) {
        if (P === core.carrier) state.orders.set(P, { kind: 'anchor', label: 'Carrying Core!', x: core.zone.x, z: core.zone.z, urgent: true });
        else if (!core.carrier) state.orders.set(P, { kind: 'hunt', label: 'Claiming Boss Core!', x: core.x, z: core.z, urgent: true });
        else state.orders.set(P, { kind: 'anchor', label: 'Escorting Core carrier', x: core.x, z: core.z, urgent: true });
      }
      return;
    }
    if (bossChest) {
      state.phase = 'Claiming Legendary Chest!';
      for (const P of alive) state.orders.set(P, { kind: 'chest', label: 'Opening Legendary Chest!', x: bossChest.x, z: bossChest.z, target: bossChest, urgent: true });
      return;
    }

    // Boss Raid check once Lv 8+ with strong castle and calm home front
    const zones = analyzeThreatZones(baseThreats, p.t, built, c);
    const totalNeedDps = zones.reduce((s, z) => s + z.needDps, 0);
    const hotDanger = zones.some((z) => z.elite || z.needDps > 75);
    const bossLair = ents.find((e) => e.kind === 'boss' && !e.cleared);
    const readyForBoss = autonomy.hunt && bossLair && !hotDanger && alive.length >= 4 && (c.bossReady?.()?.ready ?? (towers >= 5 && c.hero.lvl >= 15));

    state.orders.clear();
    if (readyForBoss) {
      state.phase = 'Assaulting Boss Lair';
      for (const P of alive) {
        state.orders.set(P, { kind: 'hunt', label: 'Raiding Boss Golem', x: bossLair.t.x, z: bossLair.t.z, target: bossLair, urgent: true });
      }
      return;
    }

    // ---- DPS-Budgeted Defense Allocation: commit only the heroes needed to solve each active threat zone, freeing everyone else to gather, build, scout, and hunt!
    const used = new Set();
    const activeCorr = state.corridors.find((cr) => cr.portal.assault) || state.corridors[0];
    const defTile = activeCorr?.path?.[Math.max(0, activeCorr.path.length - 5)] || p.t;
    let totalDefenders = 0;
    // Economy reserve (hysteresis): while stock for the next goal (tier upgrade, starter towers, an open site) is short and the post is
    // healthy (> 60%), keep 1-2 heroes out of the DPS budget so they gather; released only when the post drops below 45% or the goal is paid.
    // Without it every hero was committed to the endless post-T2 crowd and stock stopped growing for minutes.
    const cpR = ec.post.hp / Math.max(1, ec.postMax), pupE = nextPostUp(bd, teamOf(cx));
    const goalShort = sites.length > 0 || (pupE && Object.keys(pupE.cost).some((k) => (ec.stock[k] || 0) < pupE.cost[k])) || (towers < 6 && ((ec.stock.wood || 0) < 16 || (ec.stock.stone || 0) < 12)) || (!pupE && ((ec.stock.wood || 0) < 12 || (ec.stock.stone || 0) < 12));
    if (state.econRes) { if (cpR < 0.45 || !goalShort || !autonomy.harvest) state.econRes = false; }
    else if (goalShort && cpR > 0.6 && autonomy.harvest) state.econRes = true;
    const econReserve = state.econRes ? (alive.length >= 4 ? 2 : alive.length >= 3 ? 1 : 0) : 0;

    // Resource scout, picked BEFORE the defence budget and kept the same hero until the resource is found: the next Command Post tier
    // needs something nobody has discovered. (It used to be chosen from whoever was left over each 0.55 s tick, so the "scout" hopped
    // between bots and nobody ever walked far enough to find the mid-ring silver.)
    {
      const pupS = nextPostUp(bd, teamOf(cx)), known0 = new Set(ec.nodes().map((e) => e.node.kind));
      const missing = pupS && towers >= 3 ? Object.keys(pupS.cost).filter((k) => (ec.stock[k] || 0) < pupS.cost[k] && !known0.has(k)) : [];
      if (!missing.length || !autonomy.hunt || alive.length < 2) state.scoutP = null;
      if (missing.length && autonomy.hunt && alive.length >= 2 && c.run.t - (c.run.postBuiltAt ?? 1e9) >= 120) {
        const cands = alive.filter((P) => !used.has(P));
        const scout = state.scoutP && cands.includes(state.scoutP) ? state.scoutP : cands.sort((a, b) => heroStrengthOf(b.ent?.file).scout - heroStrengthOf(a.ent?.file).scout)[0];
        state.scoutP = scout || null;
        const sp = scout && (posOf(scout) || p.t);
        // head for the band of the island where that resource spawns (mid ring for silver/gold), not just the nearest fog
        // only fog edges you can walk to (flood from the post, cached per post hex), and give up on a spot that has not lifted in 25 s
        const W0 = cx.getW(), pk = p.t.q + ',' + p.t.r;
        if (state.reachKey !== pk) { state.reachKey = pk; state.reach = flood(W0, p.t.q, p.t.r).dist; state.scoutBan = []; }
        state.scoutBan = (state.scoutBan || []).filter((b) => c.run.t - b.t < 120);
        const frontier = sp && scoutTarget({ W: W0, kind: missing[0], isKnown: cx.isKnown || (() => true), fromX: sp.x, fromZ: sp.z, reach: state.reach, avoid: state.scoutBan });
        if (frontier) {
          const st = state.scoutGoal;
          if (st && Math.hypot(st.x - frontier.x, st.z - frontier.z) < 3) { if (c.run.t - st.t > 20) { state.scoutBan.push({ x: frontier.x, z: frontier.z, t: c.run.t }); state.scoutGoal = null; } }
          else state.scoutGoal = { x: frontier.x, z: frontier.z, t: c.run.t };
          used.add(scout); state.orders.set(scout, { kind: 'scout', label: `Scouting for ${RES[missing[0]].name}`, x: frontier.x, z: frontier.z });
        }
      }
    }
    for (const z of zones) {
      if (z.needDps <= 0) continue; // Friendly towers alone already handle this trickle!
      let committed = 0;
      // Prefer melee tanks first for frontline soak, then closest available DPS; reserve 1 Quartermaster when the castle still needs starter Wood/Stone/towers!
      const maxDef = econReserve ? Math.max(1, alive.length - econReserve) : (z.elite || z.minD < 6 ? alive.length : Math.max(1, alive.length - 1));
      const cands = alive
        .filter((P) => !used.has(P))
        .sort((a, b) => {
          const am = (a.H.kit?.basic.range || 5) < 3.5 ? -5 : 0;
          const bm = (b.H.kit?.basic.range || 5) < 3.5 ? -5 : 0;
          const da = dist(posOf(a).x, posOf(a).z, z.x, z.z) + am;
          const db = dist(posOf(b).x, posOf(b).z, z.x, z.z) + bm;
          return da - db;
        });
      for (const P of cands) {
        if (committed >= z.needDps || used.size >= maxDef) break;
        used.add(P);
        totalDefenders++;
        committed += heroDps(P);
        const isRanged = (P.H.kit?.basic.range || 5) > 3.5;
        // Pull ranged defenders slightly back toward the Command Post (behind castle walls) while tanks intercept out front
        const dx = z.x - p.t.x, dz = z.z - p.t.z, dl = Math.hypot(dx, dz) || 1;
        const standR = isRanged ? Math.max(2.5, dl - 3.8) : Math.max(3.5, dl - 1.2);
        const sx = p.t.x + (dx / dl) * standR, sz = p.t.z + (dz / dl) * standR;
        state.orders.set(P, {
          kind: 'anchor',
          label: z.elite ? 'Focusing Warlord' : (isRanged ? 'Supporting defense' : 'Holding front line'),
          x: sx, z: sz,
        });
      }
    }

    // Always keep 1 frontline sentinel watching the active assault lane if no defenders were committed and base has < 3 towers
    if (totalDefenders === 0 && towers < 3 && alive.length > 2) {
      const sentinel = [...alive].sort((a, b) => (a.H.kit?.basic.range || 5) - (b.H.kit?.basic.range || 5))[0];
      if (sentinel && !used.has(sentinel)) {
        used.add(sentinel);
        state.orders.set(sentinel, { kind: 'anchor', label: assaultPortals.length ? 'Guarding assault lane' : 'Patrolling base', x: defTile.x, z: defTile.z });
      }
    }

    const free = alive.filter((P) => !used.has(P));
    if (totalDefenders > 0) {
      state.phase = zones.some((z) => z.elite) ? 'Defending vs Warlord' : (free.length >= 2 ? `Holding (${totalDefenders}) · Economy (${free.length})` : 'Repelling wave');
    }

    // ---- Assign freed-up heroes to high-impact economy, building, chests, scouting, and strike teams!
    // 3a. Finish active tower/wall sites if no helper bot is nearby
    if (autonomy.build && sites.length) {
      for (const site of sites.slice(0, 2)) {
        const helperNear = bt && bt.bots().some((b) => b.state !== 'dead' && dist(b.x, b.z, site.x, site.z) < 5);
        if (helperNear) continue;
        const bldr = free.find((P) => !used.has(P));
        if (bldr) {
          used.add(bldr);
          state.orders.set(bldr, { kind: 'build_site', label: `Building ${site.name}`, x: site.x, z: site.z, target: site });
        }
      }
    }

    // 3b. Dedicated resource gatherers first when economy needs fuel (freed up because DPS budget solved the defense!)
    if (autonomy.harvest) {
      const st = ec.stock;
      const wantGatherers = helpers >= 4 ? 1 : (free.length >= 4 ? 3 : free.length >= 2 ? 2 : 1);
      // the next goal: the Command Post upgrade once the tower floor is met, plus the next tower; every short kind gets a gatherer
      // (wood/stone first: they refill fast and every goal needs them), and nothing is gathered past 2x what the goal needs
      const postTier = bd?.level || 1;
      const goal = {}, pupN = nextPostUp(bd, teamOf(cx)), addC = (cost) => { for (const [k, v] of Object.entries(cost || {})) goal[k] = (goal[k] || 0) + v; };
      if (pupN && towers >= (postTier === 1 ? 3 : 6)) addC(pupN.cost);
      addC(bd?.TYPES?.[postTier >= 2 ? 'cannon' : 'arrow']?.cost);
      const shortKinds = Object.keys(goal).filter((k) => (st[k] || 0) < goal[k]).sort((a, b) => (['wood', 'stone'].includes(b) ? 1 : 0) - (['wood', 'stone'].includes(a) ? 1 : 0) || (goal[b] - (st[b] || 0)) / goal[b] - (goal[a] - (st[a] || 0)) / goal[a]);
      const hoard = (k) => (st[k] || 0) >= 2 * Math.max(goal[k] || 0, k === 'wood' || k === 'stone' ? 16 : 8);
      const base = [
        (st.wood || 0) < 16 ? 'wood' : null,
        (st.stone || 0) < 16 ? 'stone' : null,
        (st.copper || 0) < 8 ? 'copper' : null,
        (st.iron || 0) < 8 ? 'iron' : null,
        (st.silver || 0) < 6 ? 'silver' : null,
        (st.gold || 0) < 6 ? 'gold' : null,
      ].filter(Boolean);
      // the next Command Post tier's missing metals come first (they are the bottleneck: wood & stone refill fast)
      const pupG = nextPostUp(bd, teamOf(cx)), tierNeeds = pupG && towers >= 3 ? Object.keys(pupG.cost).filter((k) => (st[k] || 0) < pupG.cost[k]).sort((a, b) => (METALS.includes(b) ? 1 : 0) - (METALS.includes(a) ? 1 : 0)) : [];
      // only kinds someone has actually found (an unknown kind is the scout's job; gathering "it" used to fall back to any node and hoard wood/stone)
      const knownK = new Set(ec.nodes().map((e) => e.node.kind)), shortKnown = shortKinds.filter((k) => knownK.has(k));
      const needs = shortKnown.length ? shortKnown : [...new Set([...tierNeeds, ...base])].filter((k) => !hoard(k) && knownK.has(k));
      let gAssigned = 0;
      for (const P of needs.length ? free : []) { // nothing worth gathering: these heroes defend / loot instead
        if (used.has(P) || gAssigned >= wantGatherers) break;
        const pref = needs[gAssigned % Math.max(1, needs.length)] || null;
        used.add(P);
        gAssigned++;
        // no delivery for 45 s (a far detour, a node beside a mob lane): that deposit is dropped for a minute and the brain re-picks
        const stalled = !!pref && watchGatherer(P, c.run.t, pref);
        state.orders.set(P, { kind: 'gather', pref, label: pref ? `${stalled ? 'Switching to other' : 'Gathering'} ${RES[pref].name}` : 'Gathering resources', x: p.t.x, z: p.t.z });
      }
    }

    // 3c. Open a nearby discovered chest or dropped loot crate
    state.skipUntil ||= new Map();
    const skipped = (o) => (state.skipUntil.get(o) || 0) > c.run.t;
    const safeChest = autonomy.hunt && !goalShort && chests.find((ch) => !ch.opened && !skipped(ch) && dist(ch.x, ch.z, p.t.x, p.t.z) < 60 && !c.mobsNear(ch.x, ch.z, 6));
    if (safeChest) {
      const looter = free.find((P) => !used.has(P));
      if (looter) {
        used.add(looter);
        // a chest run that has not paid off in 20 s (blocked, contested, unreachable) is dropped for 60 s and the bot re-plans
        if (state.chestJob?.target !== safeChest) state.chestJob = { target: safeChest, t: c.run.t };
        if (c.run.t - state.chestJob.t > 20) { state.skipUntil.set(safeChest, c.run.t + 60); state.chestJob = null; used.delete(looter); }
        else state.orders.set(looter, { kind: 'chest', label: 'Opening supply chest', x: safeChest.x, z: safeChest.z, target: safeChest });
      }
    }

    // 3d. Honest fog-frontier scouting when starter wood/stone runs low or metals are missing (NEVER peeks into unexplored fog!)
    const knownFn = cx.isKnown || (() => true);
    const knownMetals = ec.nodes().filter((e) => METALS.includes(e.node.kind)).length;
    const knownWood = ec.nodes().filter((e) => e.node.kind === 'wood').length;
    const knownStone = ec.nodes().filter((e) => e.node.kind === 'stone').length;
    const claimedFrontiers = [];
    // no fog scouting, camp or mini-boss pulls until the Command Post has stood for 120 s (sleeping minis woken by early scouts used to walk into the base setup)
    const gateOk = c.run.t - (c.run.postBuiltAt ?? 1e9) >= 120;
    const knownKinds = new Set(ec.nodes().map((e) => e.node.kind));
    if (autonomy.hunt && gateOk && (knownMetals < 3 || knownWood < 2 || knownStone < 2 || !knownKinds.has('copper') || !knownKinds.has('iron'))) {
      const scout = free.filter((P) => !used.has(P)).sort((a, b) => heroStrengthOf(b.ent?.file).scout - heroStrengthOf(a.ent?.file).scout)[0];
      if (scout) {
        const sp = posOf(scout) || p.t;
        const frontier = findFogFrontier(cx.getW(), sp.x, sp.z, knownFn, claimedFrontiers);
        if (frontier) {
          claimedFrontiers.push(frontier);
          used.add(scout);
          state.orders.set(scout, { kind: 'scout', label: 'Scouting fog frontier', x: frontier.x, z: frontier.z });
        }
      }
    }

    // 3e. Strike force (>= 50% of living squad!) to clear camps/mini-bosses or seal quiet portals — requires towers defending home!
    const avail = free.filter((P) => !used.has(P));
    const minStrike = Math.max(2, Math.ceil(alive.length * 0.5));
    if (autonomy.hunt && gateOk && towers >= 3 && avail.length >= minStrike) {
      const quietPortal = openPortals
        .filter((e) => !e.assault)
        .sort((a, b) => (a.quiet ? -15 : 0) - (b.quiet ? -15 : 0) + dist(a.t.x, a.t.z, p.t.x, p.t.z) - dist(b.t.x, b.t.z, p.t.x, p.t.z))[0];
      const camp = ents
        .filter((e) => {
          if (e.cleared) return false;
          if (e.kind === 'camp') return (e.t.camp?.tier || 2) <= (c.hero.lvl >= 5 ? 3 : 2);
          if (e.kind === 'mini') return c.hero.lvl >= 7 && towers >= 4;
          return false;
        })
        .sort((a, b) => dist(a.t.x, a.t.z, p.t.x, p.t.z) - dist(b.t.x, b.t.z, p.t.x, p.t.z))[0];

      const strikeTarget = (towers >= 4 && quietPortal) ? { type: 'portal', e: quietPortal }
        : camp ? { type: 'camp', e: camp }
        : quietPortal ? { type: 'portal', e: quietPortal } : null;

      if (strikeTarget) {
        if (totalDefenders === 0) state.phase = strikeTarget.type === 'portal' ? 'Sealing portal' : 'Clearing guard camp';
        const team = avail.slice(0, Math.max(minStrike, Math.min(avail.length, minStrike + 1)));
        team.forEach((P, idx) => {
          used.add(P);
          if (strikeTarget.type === 'portal') {
            const e = strikeTarget.e, l = posOf(P);
            const clear = !c.mobsNear(e.t.x, e.t.z, 5.5);
            if (idx === 0 && clear && dist(l.x, l.z, e.t.x, e.t.z) < 3.2 && !state.sealing) {
              state.sealing = { P, e, ...startChannel(l.x, l.z) };
              if (P.brain) P.brain.vx = P.brain.vz = P.brain.sp = 0;
              cx.onSealStart?.(e);
            }
            const isSealer = state.sealing?.P === P;
            state.orders.set(P, {
              kind: isSealer ? 'sealing' : 'hunt',
              label: isSealer ? `Sealing portal (${Math.ceil(SEAL_SECONDS - state.sealing.t)}s)` : (idx === 0 ? 'Advancing on portal' : 'Guarding portal strike'),
              x: e.t.x, z: e.t.z, target: e,
            });
          } else {
            state.orders.set(P, {
              kind: 'hunt',
              label: strikeTarget.e.kind === 'mini' ? 'Hunting Mini-Boss' : 'Clearing guard camp',
              x: strikeTarget.e.t.x, z: strikeTarget.e.t.z, target: strikeTarget.e,
            });
          }
        });
      }
    }

    // 3f. Any remaining unassigned hero gathers or reinforces base patrol
    for (const P of free) {
      if (used.has(P)) continue;
      if (autonomy.harvest) {
        state.orders.set(P, { kind: 'gather', pref: null, label: 'Gathering resources', x: p.t.x, z: p.t.z });
      } else {
        state.orders.set(P, { kind: 'anchor', label: 'Patrolling base', x: defTile.x, z: defTile.z });
      }
    }

    if (totalDefenders === 0 && (state.phase === 'Booting' || state.phase === 'Scouting' || state.phase.startsWith('Stocking') || state.phase === 'Building Command Post' || state.phase.startsWith('Holding'))) {
      state.phase = towers < 3 ? 'Fortifying base' : 'Expanding & hunting';
    }
  };

  return {
    update, reset,
    orderOf: (P) => state.orders.get(P) || null,
    phase: () => state.phase,
    sealing: () => state.sealing,
    focusMob: () => state.focusMob,
  };
};
