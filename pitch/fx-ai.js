// Smart Bot AI: tactical combat helpers (shared by all AI teammates) + Team Commander (macro strategy for bots-only games).
// Every action the Commander takes goes through the real game APIs (economy, build, bots, upgrades, hunt) using the exact same rules and costs as a player.
import { V, rand, sparks, ring, popText, sfx } from './fx-core.js';
import { DIRS, isWalkable, hexDist, findPath, RES } from './world-gen.js';

const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
const ang = (dx, dz) => Math.atan2(dx, dz);
const METALS = ['copper', 'iron', 'silver', 'gold'];

// ------------------------------------------------------------------ host autonomy controls for hero bots
const AUTO_KEY = 'hi_bot_autonomy';
export const AUTONOMY_PRESETS = {
  full: { label: 'Full Autonomy', harvest: true, build: true, helpers: true, craft: true, hunt: true },
  nobuild: { label: 'No Build', harvest: true, build: false, helpers: true, craft: true, hunt: true },
  harvest: { label: 'Combat + Harvest', harvest: true, build: false, helpers: false, craft: false, hunt: false },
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

// Threat-weighted target selection: protects the Command Post, snipes mages, peels for squishies, finishes low-HP foes, honors squad focus-fire
export const pickSmartTarget = (P, l, live, structs, players, hub, leash, melee, posOf, awakeM, maxHubD = 26, focusMob = null) => {
  const post = structs[0], B = P.brain;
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

// Smart active ability triggers that human auto-cast leaves manual (Roll Back, Blink, clutch Rally Cry / Shield Bash)
export const tryTacticalAbilities = (P, l, H, live, base, roomAt, cast, danger, awakeM) => {
  if (H.dead || H.dash || H.lock > 0 || !H.kit) return false;
  const cls = H.kit.name;
  let closeMobs = 0, nearElites = 0, avgX = 0, avgZ = 0;
  for (const m of live) {
    if (!awakeM(m)) continue;
    const d = dist(m.x, m.z, l.x, l.z) - m.rad;
    if (d < 3.2) { closeMobs++; avgX += m.x; avgZ += m.z; }
    if (d < 6.0 && m.d.elite) nearElites++;
  }
  const dx = closeMobs ? avgX / closeMobs : (danger ? danger.sx : l.x);
  const dz = closeMobs ? avgZ / closeMobs : (danger ? danger.sz : l.z);

  // Ranger: Roll Back (E, slot 1) to escape slams or melee rushes
  if (cls === 'Ranger' && H.cds[1] <= 0) {
    const needEscape = (danger && danger.d < danger.r * 0.9) || closeMobs >= 2 || (H.hp < H.max * 0.55 && closeMobs >= 1);
    if (needEscape) return cast(1, false);
  }
  // Mage: Blink (E, slot 1) aimed toward the safest clear direction
  if (cls === 'Mage' && H.cds[1] <= 0) {
    const needEscape = (danger && danger.d < danger.r * 0.9) || closeMobs >= 2 || (H.hp < H.max * 0.5 && closeMobs >= 1);
    if (needEscape) {
      const esc = bestEscapeDir(l.x, l.z, dx, dz, live, base, roomAt, 5.2, awakeM);
      if (esc && esc[2] >= 2.2) {
        l.ry = ang(esc[0], esc[1]);
        return cast(1, false);
      }
    }
  }
  // Knight: Shield Bash (Q, slot 0) to stun slamming elites or close threats, Rally Cry (R, slot 2) for clutch heal + buff
  if (cls === 'Knight') {
    if (H.cds[0] <= 0 && closeMobs >= 1) {
      const threat = live.find((m) => awakeM(m) && dist(m.x, m.z, l.x, l.z) - m.rad < 2.5 && (m.state === 'slam' || m.d.elite || m.tS));
      if (threat) { H.target = threat; return cast(0, false); }
    }
    if (H.cds[2] <= 0 && ((H.hp < H.max * 0.62 && closeMobs >= 1) || (nearElites > 0 && H.hp < H.max * 0.8))) {
      return cast(2, false);
    }
  }
  return false;
};

// Finds the highest-priority dropped XP gem within range (prefers dense clusters and expiring gems)
export const findNearbyGem = (l, gems, maxD = 13) => {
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

// ------------------------------------------------------------------ Team Commander (bots-only macro AI)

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
    state.corridors = []; state.buildCd = 0; state.craftCd = 0; state.botCd = 0;
    state.orders.clear(); state.sealing = null; state.focusMob = null;
  };

  // Pick the best Command Post tile: close to wood & stone, natural cover nearby, safe from portals
  const pickPostSite = () => {
    const W = cx.getW(), ec = cx.econ(), ents = cx.getEnts();
    if (!W || !ec) return null;
    const woods = ents.filter((e) => e.kind === 'node' && e.node.kind === 'wood' && e.node.amount > 0);
    const stones = ents.filter((e) => e.kind === 'node' && e.node.kind === 'stone' && e.node.amount > 0);
    const portals = ents.filter((e) => e.kind === 'portal' && !e.closed);
    const l = cx.getLeader();
    let best = null, bestSc = -1e9;
    for (const t of W.tiles) {
      if (ec.placeWhy(t)) continue;
      const dl = dist(t.x, t.z, l.x, l.z);
      if (dl < 2 || dl > 16) continue;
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
      const sc = (t.type === 'grass' ? 5 : 0) + 18 / (1 + dWood * 0.25) + 18 / (1 + dStone * 0.25) + Math.min(cover, 14) * 0.55 + Math.min(dPort, 30) * 0.45 - dl * 0.55;
      if (sc > bestSc) { bestSc = sc; best = t; }
    }
    return best;
  };

  // Compute real hex paths from each open portal to the Command Post to find true choke points & tower spots
  const refreshCorridors = () => {
    const W = cx.getW(), ec = cx.econ(), p = ec?.post;
    if (!W || !p) return;
    const open = cx.getEnts().filter((e) => e.kind === 'portal' && !e.closed);
    const key = p.t.q + ',' + p.t.r + '|' + open.map((e) => e.t.q + ',' + e.t.r).join(';');
    if (key === state.laneKey) return;
    state.laneKey = key;
    state.corridors = [];
    for (const e of open) {
      // find a walkable tile next to the post for pathfinding (post tile becomes solid when built)
      const dest = isWalkable(p.t) ? p.t : DIRS.map(([a, b]) => W.map.get((p.t.q + a) + ',' + (p.t.r + b))).find((n) => n && isWalkable(n));
      const start = isWalkable(e.t) ? e.t : DIRS.map(([a, b]) => W.map.get((e.t.q + a) + ',' + (e.t.r + b))).find((n) => n && isWalkable(n));
      const path = start && dest ? findPath(W, start, dest) : null;
      if (path && path.length > 2) state.corridors.push({ portal: e, path });
    }
  };

  // Score candidate build tiles inside the Command Post radius using real portal approach corridors
  const pickBuildTile = (type) => {
    const W = cx.getW(), bd = cx.build(), ec = cx.econ(), p = ec?.post;
    if (!W || !bd || !p?.built) return null;
    const rad = bd.buildR(), built = bd.list();
    const isWall = type === 'wall', isFrost = type === 'frost', isCannon = type === 'cannon';
    // collect corridor tiles near the base
    const corrTiles = [];
    for (const c of state.corridors) {
      for (const t of c.path) {
        const hd = hexDist(p.t.q, p.t.r, t.q, t.r);
        if (hd >= 2 && hd <= rad + 2) corrTiles.push({ t, hd, assault: !!c.portal.assault });
      }
    }
    const frosts = built.filter((s) => s.type === 'frost' && !s.dead);
    const towers = built.filter((s) => s.type !== 'wall' && !s.dead);
    const walls = built.filter((s) => s.type === 'wall' && !s.dead);

    let best = null, bestSc = -1e9;
    for (const t of W.tiles) {
      const hd = hexDist(p.t.q, p.t.r, t.q, t.r);
      if (hd < 2 || hd > rad) continue;
      if (bd.why(t, type)) continue;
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
        if (d <= 2) corrScore += (3 - d) * (ct.assault ? 2.4 : 1.4);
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
      if (sc > bestSc) { bestSc = sc; best = t; }
    }
    return best;
  };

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
    const walls = list.filter((s) => s.type === 'wall' && !s.dead).length;
    const towers = arrows + frosts + cannons;
    const helpers = bt ? bt.bots().filter((b) => b.state !== 'dead').length : 0;

    // 1. Emergency & routine structure repairs (respects host build autonomy)
    if (autonomy.build) {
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

    // 2. Hire Helper Bots (up to 4) if host allows helper autonomy
    state.botCd -= dt;
    const wantBots = towers === 0 ? 1 : towers < 3 ? 2 : towers < 5 ? 3 : 4;
    if (autonomy.helpers && bt && state.botCd <= 0 && helpers < wantBots && ec.canPay(bt.cost())) {
      state.botCd = 4;
      bt.buy(null);
    }

    // 3. Place new towers / walls & upgrades (respects host build autonomy)
    state.buildCd -= dt;
    if (autonomy.build && state.buildCd <= 0 && sites.length < 2) {
      let want = null;
      if (arrows < 2) want = 'arrow';
      else if (walls < 5) want = 'wall';
      else if (frosts < 1 && ec.canPay(bd.TYPES.frost.cost)) want = 'frost';
      else if (cannons < 2 && ec.canPay(bd.TYPES.cannon.cost)) want = 'cannon';
      else if (walls < 10) want = 'wall';
      else if (frosts < 2 && ec.canPay(bd.TYPES.frost.cost)) want = 'frost';
      else if (arrows < 4) want = 'arrow';
      else if (cannons < 4 && ec.canPay(bd.TYPES.cannon.cost)) want = 'cannon';
      else if (arrows < 6) want = 'arrow';

      if (want && ec.canPay(bd.TYPES[want].cost)) {
        const t = pickBuildTile(want);
        if (t && bd.place(t, want, 'ai')) state.buildCd = 2.5;
      }
      // 4. Upgrade Command Post or high-value towers when stocked up
      if (state.buildCd <= 0) {
        const pup = bd.postUp();
        if (pup && towers >= 3 && ec.canPay(pup.cost)) {
          bd.upgradePost('ai'); state.buildCd = 4;
        } else if (towers >= 3) {
          const upCand = built
            .filter((s) => s.type !== 'wall' && s.level < 3 && ec.canPay(bd.upgCost(s)))
            .sort((a, b) => a.level - b.level || (b.type === 'cannon' ? 2 : b.type === 'frost' ? 1 : 0) - (a.type === 'cannon' ? 2 : a.type === 'frost' ? 1 : 0));
          if (upCand[0]) { bd.upgrade(upCand[0], 'ai'); state.buildCd = 3; }
        }
      }
    }

    // 5. Workshop crafting & clutch power-up usage (respects host craft autonomy)
    state.craftCd -= dt;
    if (autonomy.craft && up && towers >= 2) {
      const inv = up.inv();
      if (state.craftCd <= 0) {
        const plan = ['mend', 'banner', 'drive', 'well', 'nova'];
        for (const id of plan) {
          if ((inv[id] || 0) >= 1) continue;
          const d = up.CRAFTS.find((x) => x.id === id);
          if (d && ec.canPay(d.cost)) { up.craft(id, 'ai'); state.craftCd = 6; break; }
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
      const nearBase = awake.filter((m) => dist(m.x, m.z, ec.post.t.x, ec.post.t.z) < 16);
      const eliteNear = awake.find((m) => m.d.elite && dist(m.x, m.z, ec.post.t.x, ec.post.t.z) < 22);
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

  // Channeling a real 5-second portal seal for an AI bot (interrupted if hit or mobs enter)
  const tickSeal = (dt, posOf) => {
    const s = state.sealing; if (!s) return;
    const { P, e } = s, l = posOf(P), c = cx.combat(), ht = cx.hunt();
    if (!l || P.H.dead || e.closed || !ht || dist(l.x, l.z, e.t.x, e.t.z) > 4.2 || P.H.hp < s.hp - 1 || c.mobsNear(e.t.x, e.t.z, 5.0)) {
      state.sealing = null; return;
    }
    s.hp = Math.max(s.hp, P.H.hp);
    s.t += dt;
    if (Math.random() < dt * 12) sparks(V(e.t.x + rand(-0.9, 0.9), 1.1 + rand(0, 1.5), e.t.z), { n: 3, speed: 2, color: 0xd9a6ff, mult: 5, life: 0.4 });
    if (s.t >= 5.0) {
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

    const alive = players.filter((p) => !p.H.dead);
    if (!alive.length) return;
    const p = ec.post, ents = cx.getEnts();

    // Pick a coordinated squad focus-fire target (Boss > Warlord > Post-attacker > Mage)
    state.focusMob = null;
    {
      let best = null, bs = -1e9;
      for (const m of live) {
        if (!awakeM(m)) continue;
        const dp = p ? dist(m.x, m.z, p.t.x, p.t.z) : 10;
        if (dp > 24 && !m.d.boss) continue;
        const sc = (m.d.boss ? 50 : m.d.elite ? 30 : 0) + (dp < 6 ? 18 : 0) + (m.d.ranged ? 8 : 0) - dp * 0.5;
        if (sc > bs) { bs = sc; best = m; }
      }
      state.focusMob = best;
    }

    // ---- Phase 1: Choose and place Command Post site (only if build autonomy is on)
    if (!p) {
      if (!autonomy.build) {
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
      if (ec.siteReady() && autonomy.build) {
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
      const calmStart = live.filter((m) => awakeM(m) && !m.lair && dist(m.x, m.z, p.t.x, p.t.z) < 16).length < 2;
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
    const baseThreats = awakeFree.filter((m) => dist(m.x, m.z, p.t.x, p.t.z) < 18);
    const openPortals = ents.filter((e) => e.kind === 'portal' && !e.closed);
    const assaultPortals = openPortals.filter((e) => e.assault);
    const hotDanger = baseThreats.length >= 4 || baseThreats.some((m) => m.d.elite);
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

    // Finale priority: Legendary Boss Chest -> Carry Core back to Command Post Extraction Light!
    const core = ht?.core?.();
    const bossChest = chests.find((ch) => !ch.opened && ch.tier === 'boss');
    if (core && !core.done) {
      state.phase = core.carrier ? 'Extracting Boss Core!' : 'Recovering Boss Core!';
      for (const P of alive) {
        if (P === core.carrier) state.orders.set(P, { kind: 'anchor', label: 'Extracting Core!', x: core.zone.x, z: core.zone.z, urgent: true });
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

    // Split squad by class role: up to 2 frontline tanks anchor the lanes in an 8-bot raid, remaining heroes flex across defense/gathering/scouting/hunting
    const sorted = [...alive].sort((a, b) => (a.H.kit?.basic.range || 5) - (b.H.kit?.basic.range || 5));
    const vCount = alive.length >= 6 ? 2 : 1;
    const vanguards = sorted.slice(0, vCount);
    const rest = sorted.slice(vCount);
    state.orders.clear();

    // Determine primary defense point along the active assault lane (or busiest corridor)
    const activeCorr = state.corridors.find((cr) => cr.portal.assault) || state.corridors[0];
    const defTile = activeCorr?.path?.[Math.max(0, activeCorr.path.length - 5)] || p.t;

    // 1. Vanguards anchor base defense / active assault lanes (or lead boss push late game once Lv 8+ with strong castle)
    const bossLair = ents.find((e) => e.kind === 'boss' && !e.cleared);
    const readyForBoss = autonomy.hunt && bossLair && !hotDanger && alive.length >= 4 && towers >= 5 && c.hero.lvl >= 8 && (openPortals.length <= 1 || c.run.t > 720);

    if (readyForBoss) {
      state.phase = 'Assaulting Boss Lair';
      for (const P of alive) {
        state.orders.set(P, { kind: 'hunt', label: 'Raiding Boss Golem', x: bossLair.t.x, z: bossLair.t.z, target: bossLair, urgent: true });
      }
      return;
    }

    vanguards.forEach((v, idx) => {
      const corr = state.corridors[idx % Math.max(1, state.corridors.length)] || activeCorr;
      const dt_ = corr?.path?.[Math.max(0, corr.path.length - 5)] || defTile;
      state.orders.set(v, {
        kind: 'anchor',
        label: hotDanger ? 'Holding front line' : (assaultPortals.length ? 'Guarding assault lane' : 'Patrolling base'),
        x: dt_.x, z: dt_.z,
      });
    });

    // 2. If base is under heavy attack, rally the squad to defend in layered castle-wall formation
    if (hotDanger) {
      state.phase = baseThreats.some((m) => m.d.elite) ? 'Defending vs Warlord' : 'Repelling wave';
      rest.forEach((P, i) => {
        const corr = state.corridors[i % Math.max(1, state.corridors.length)];
        const isRanged = (P.H.kit?.basic.range || 5) > 3.5;
        // Ranged heroes hold 1-2 hexes behind the front wall line; melee tanks anchor the choke
        const backIdx = isRanged ? 3 : 5;
        const pt = corr?.path?.[Math.max(0, corr.path.length - backIdx)] || p.t;
        state.orders.set(P, { kind: 'anchor', label: isRanged ? 'Firing behind walls' : 'Holding wall choke', x: pt.x, z: pt.z });
      });
      return;
    }

    // 3. Calm or light trickle: assign specialized jobs respecting host autonomy controls!
    const used = new Set(vanguards);

    // 3a. Finish an active tower/wall site if no helper bot is nearby (respects build autonomy)
    if (autonomy.build && sites.length) {
      const site = sites[0];
      const helperNear = bt && bt.bots().some((b) => b.state !== 'dead' && dist(b.x, b.z, site.x, site.z) < 5);
      if (!helperNear) {
        const bldr = rest.find((P) => !used.has(P));
        if (bldr) {
          used.add(bldr);
          state.orders.set(bldr, { kind: 'build_site', label: `Building ${site.name}`, x: site.x, z: site.z, target: site });
        }
      }
    }

    // 3b. Open a nearby discovered chest or dropped loot crate (respects hunt autonomy)
    const safeChest = autonomy.hunt && chests.find((ch) => !ch.opened && dist(ch.x, ch.z, p.t.x, p.t.z) < 34 && !c.mobsNear(ch.x, ch.z, 6));
    if (safeChest) {
      const looter = rest.find((P) => !used.has(P));
      if (looter) {
        used.add(looter);
        state.orders.set(looter, { kind: 'chest', label: 'Opening supply chest', x: safeChest.x, z: safeChest.z, target: safeChest });
      }
    }

    // 3c. Scout undiscovered deposits when starter wood/stone runs low or metals are missing (respects hunt autonomy)
    const knownMetals = ec.nodes().filter((e) => METALS.includes(e.node.kind)).length;
    const knownWood = ec.nodes().filter((e) => e.node.kind === 'wood').length;
    const knownStone = ec.nodes().filter((e) => e.node.kind === 'stone').length;
    if (autonomy.hunt && (knownMetals < 3 || knownWood < 2 || knownStone < 2)) {
      const wantKind = knownWood < 2 ? ['wood'] : knownStone < 2 ? ['stone'] : METALS;
      const hiddenNode = ents
        .filter((e) => e.kind === 'node' && !e.found && e.node.amount > 0 && wantKind.includes(e.node.kind))
        .sort((a, b) => dist(a.t.x, a.t.z, p.t.x, p.t.z) - dist(b.t.x, b.t.z, p.t.x, p.t.z))[0];
      if (hiddenNode) {
        const scout = [...rest].reverse().find((P) => !used.has(P));
        if (scout) {
          used.add(scout);
          state.orders.set(scout, { kind: 'scout', label: `Scouting for ${RES[hiddenNode.node.kind].name}`, x: hiddenNode.t.x, z: hiddenNode.t.z, target: hiddenNode });
        }
      }
    }

    // 3d. Strike pair to clear camps/mini-bosses or seal quiet portals (respects hunt autonomy & level safety)
    const avail = rest.filter((P) => !used.has(P));
    if (autonomy.hunt && towers >= 2 && avail.length >= 2) {
      const quietPortal = openPortals
        .filter((e) => !e.assault)
        .sort((a, b) => (a.quiet ? -15 : 0) - (b.quiet ? -15 : 0) + dist(a.t.x, a.t.z, p.t.x, p.t.z) - dist(b.t.x, b.t.z, p.t.x, p.t.z))[0];
      const camp = ents
        .filter((e) => {
          if (e.cleared) return false;
          if (e.kind === 'camp') return (e.t.camp?.tier || 2) <= (c.hero.lvl >= 5 ? 3 : 2);
          if (e.kind === 'mini') return c.hero.lvl >= 6;
          return false;
        })
        .sort((a, b) => dist(a.t.x, a.t.z, p.t.x, p.t.z) - dist(b.t.x, b.t.z, p.t.x, p.t.z))[0];

      const strikeTarget = (towers >= 3 && quietPortal) ? { type: 'portal', e: quietPortal }
        : camp ? { type: 'camp', e: camp }
        : quietPortal ? { type: 'portal', e: quietPortal } : null;

      if (strikeTarget) {
        state.phase = strikeTarget.type === 'portal' ? 'Sealing portal' : 'Clearing guard camp';
        const team = avail.slice(0, 2);
        team.forEach((P, idx) => {
          used.add(P);
          if (strikeTarget.type === 'portal') {
            const e = strikeTarget.e, l = posOf(P);
            const clear = !c.mobsNear(e.t.x, e.t.z, 5.5);
            if (idx === 0 && clear && dist(l.x, l.z, e.t.x, e.t.z) < 3.2 && !state.sealing) {
              state.sealing = { P, e, t: 0, x: l.x, z: l.z, hp: P.H.hp };
              ring(V(e.t.x, e.t.y + 0.15, e.t.z), { r: 2.8, color: 0xc070ff, life: 0.7, mult: 3 });
              popText(V(e.t.x, e.t.y + 2.4, e.t.z), 'SEALING PORTAL', { color: '#d9a6ff', size: 0.42 });
              sfx.ping?.(1.1);
            }
            const isSealer = state.sealing?.P === P;
            state.orders.set(P, {
              kind: isSealer ? 'sealing' : 'hunt',
              label: isSealer ? `Sealing portal (${Math.ceil(5 - state.sealing.t)}s)` : (idx === 0 ? 'Advancing on portal' : 'Guarding portal strike'),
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

    // 3e. Any remaining bot gathers scarce resources (respects harvest autonomy) or anchors castle defense
    for (const P of rest) {
      if (used.has(P)) continue;
      const st = ec.stock;
      const pref = (st.wood || 0) < 12 ? 'wood' : (st.stone || 0) < 12 ? 'stone' : (st.copper || 0) < 6 ? 'copper' : (st.iron || 0) < 6 ? 'iron' : null;
      if (autonomy.harvest && (helpers < 3 || pref)) {
        state.orders.set(P, { kind: 'gather', pref, label: pref ? `Gathering ${RES[pref].name}` : 'Gathering resources', x: p.t.x, z: p.t.z });
      } else {
        state.orders.set(P, { kind: 'anchor', label: 'Fortifying base', x: defTile.x, z: defTile.z });
      }
    }

    if (state.phase === 'Booting' || state.phase === 'Scouting' || state.phase.startsWith('Stocking') || state.phase === 'Building Command Post') {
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
