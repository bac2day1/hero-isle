// Core-loop audit model: geography -> economy -> pressure vs defense, per squad size and difficulty.
// Pure Node, read-only on game code (imports the shared sim/*.js rules so numbers move when they are retuned).
//   node tools/sim-loop.mjs                       # R = MAP_R, seeds 1234,2024,777,4242, squads 1/2/4/8, cupcake/standard/heroic
//   node tools/sim-loop.mjs --R 20 --seeds 1,2    # compare against the old radius-20 island
//   node tools/sim-loop.mjs --live 900            # also run the real headless server sim (sim/server-sim.js) for 900 s per config
//   node tools/sim-loop.mjs --out <dir>           # writes sim-loop.json (+ prints tables)
//   node tools/sim-loop.mjs --live 900 --econ real  # live runs fed by the realistic economy (half the squad gathering at 70% trip efficiency)
import fs from 'node:fs';
import path from 'node:path';
import { generate, flood, hexDist, MAP_R, meadowStats, laneStats, isWalkable, RES } from '../sim/world-gen.js';
import { calcTeamScale, getDifficulty } from '../sim/mutators.js';
import { MOB, calcHpMul, calcDmgMul, calcHeroStats, hm, waveMobCount, waveCrowdCap, trickleRate, waveGapFor, pickMobType, needFor, waveStreamRate, trickleBatch, firstWaveAt, BUILD_WINDOW, laneCountFor, waveSpec, warlordHp } from '../sim/combat-rules.js';
import { spawnVolume, waveVolume, TUNE_DEFAULTS } from '../sim/director.js';
import { POST_TIERS, heroCapForPost, postUpCost } from '../sim/progression.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const R_ = Number(arg('R', MAP_R));
const SEEDS = String(arg('seeds', '1234,2024,777,4242')).split(',').map(Number);
const SQUADS = String(arg('squads', '1,2,4,8')).split(',').map(Number);
const DIFFS = String(arg('diffs', 'cupcake,standard,heroic')).split(',');
const LIVE = Number(arg('live', 0));
const OUT = arg('out', path.join(process.env.TEMP || '.', 'heroisle-audit'));
const LIVE_ECON = arg('econ', 'perfect'); // perfect | real
const TOWER_FRAC = Number(arg('towers', 1)); // poor-play probe: build only this share of the towers/walls the economy could afford (0 = none)
const LEN = 2400; // client R.len = RAID_PACE_SEC (endless run, prog = t / 2400)

// ---------------------------------------------------------------- constants mirrored from the client (fx-economy / fx-build / fx-world / fx-hunt)
const WALK = 3.6, CARRY_MUL = 0.82, HEX_U = 2; // fx-world SPEED, fx-economy setSlow(0.82), toWorld spacing (2 world units / hex)
const TOOL = { wood: { t: 2.4, n: 6 }, stone: { t: 2.8, n: 6 }, copper: { t: 3.2, n: 6 }, iron: { t: 3.2, n: 6 }, silver: { t: 3.6, n: 5 }, gold: { t: 3.6, n: 5 } };
const carryMul = (N) => (N <= 2 ? 1.5 : 1); // fx-economy carryMulFor: solo & duo loads x1.5
const POST_COST = { wood: 10, stone: 5 };
const TYPES = {
  wall: { cost: { wood: 1, stone: 2 }, need: 1.0 },
  arrow: { cost: { wood: 6, stone: 4 }, need: 4.0, dmg: 15, rate: 1.05, range: 9.5, targets: 1 },
  frost: { cost: { stone: 8, copper: 3 }, need: 4.5, dmg: 5, rate: 0.75, range: 8.0, targets: 4 },
  cannon: { cost: { stone: 8, iron: 3 }, need: 5.0, dmg: 44, rate: 0.46, range: 10.5, targets: 3.0 },
  spire: { cost: { copper: 6, silver: 4, gold: 2 }, need: 5.5, dmg: 50, rate: 0.88, range: 11.5, targets: 3.6 },
  sanctuary: { cost: { stone: 12, silver: 4, gold: 2 }, need: 5.5, dmg: 0, rate: 0.5, range: 9, targets: 0 },
  mortar: { cost: { stone: 14, iron: 6, gold: 3 }, need: 6.0, dmg: 82, rate: 0.30, range: 13.5, targets: 3.0 },
};
const LVL_DMG = [1, 1.55, 2.35];
const upgCost = (type, level) => { const c = {}; for (const k of Object.keys(TYPES[type].cost)) c[k] = Math.ceil(TYPES[type].cost[k] * level); const a = type === 'wall' ? 1 : 2; if (level === 1) c.iron = (c.iron || 0) + a; else c.gold = (c.gold || 0) + a; return c; };
const CHEST_EV = { wood: 1.5, stone: 1.5, copper: 1.2, iron: 1.2, silver: 0.54, gold: 0.46 }; // fx-hunt roll('chest') expectation per chest (metal-weighted)
const MINI_LOOT = { copper: 5, iron: 5, silver: 4, gold: 3 };
const SEAL_LOOT = { gold: 3, silver: 4, iron: 4 };
const HERO_META = { // a representative mixed squad (server-sim HERO_META subset) in fill order
  Knight: { hp: 150, basicDmg: 13, basicCd: 0.9, curve: { d0: 1.05, grow: 1.095, hpLvl: 24 }, melee: true },
  Ranger: { hp: 90, basicDmg: 16, basicCd: 0.7, curve: { d0: 1.12, grow: 1.098, mid: 0.22 } },
  Mage: { hp: 80, basicDmg: 19, basicCd: 0.84, curve: { d0: 0.78, grow: 1.14 } },
  Paladin: { hp: 150, basicDmg: 15, basicCd: 1.0, curve: { d0: 1.08, grow: 1.095, hpLvl: 22 } },
  Barbarian: { hp: 132, basicDmg: 16.5, basicCd: 1.08, curve: { d0: 1.18, grow: 1.088, hpLvl: 20 }, melee: true },
  Marksman: { hp: 83, basicDmg: 23.5, basicCd: 1.5, curve: { d0: 0.74, grow: 1.138 } },
  Druid: { hp: 100, basicDmg: 14, basicCd: 0.9, curve: { d0: 0.86, grow: 1.115, hpLvl: 22 } },
  Vampire: { hp: 96, basicDmg: 15.5, basicCd: 0.84, curve: { d0: 0.82, grow: 1.118, mid: 0.30, hpLvl: 20 } },
};
const SQUAD_FILES = Object.keys(HERO_META);
const r1 = (v) => Math.round(v * 10) / 10;
const fmt = (s) => (s == null || !Number.isFinite(s) ? '—' : Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'));

// ---------------------------------------------------------------- 1. geography
const geo = (seed) => {
  const w = generate(seed, { R: R_ });
  const { dist } = flood(w, 0, 0);
  const steps = (o) => dist.get(o.q + ',' + o.r);
  const walkU = (o) => (steps(o) ?? hexDist(0, 0, o.q, o.r) * 1.4) * HEX_U;
  const nodes = w.nodes.filter((n) => n.kind !== 'gems').map((n) => ({ kind: n.kind, tier: n.tier, amount: n.amount, hex: hexDist(0, 0, n.q, n.r), u: walkU(n), camp: n.tier >= 2 ? (n.tier === 2 ? 2 : 3) : 0 }));
  const byKind = {};
  for (const k of Object.keys(TOOL)) {
    const a = nodes.filter((n) => n.kind === k).sort((x, y) => x.u - y.u);
    byKind[k] = { n: a.length, total: a.reduce((s, x) => s + x.amount, 0), nearestU: a[0] ? Math.round(a[0].u) : null, nearestHex: a[0]?.hex ?? null, medianU: a.length ? Math.round(a[a.length >> 1].u) : null, within12hex: a.filter((x) => x.hex <= 12).reduce((s, x) => s + x.amount, 0) };
  }
  const portals = w.portals.map((p) => ({ hex: hexDist(0, 0, p.q, p.r), u: walkU(p) })).sort((a, b) => a.u - b.u);
  const homeR = w.homeR;
  // mob march time from a portal to the meadow edge / centre (minion 3.25 u/s)
  const march = portals.map((p) => Math.round(p.u / MOB.minion.sp));
  const chests = w.pois.filter((p) => p.kind === 'chest').map((p) => ({ hex: hexDist(0, 0, p.q, p.r), u: walkU(p) })).sort((a, b) => a.u - b.u);
  const minis = w.minis.map((m) => ({ hex: hexDist(0, 0, m.q, m.r), u: walkU(m) })).sort((a, b) => a.u - b.u);
  const meadow = meadowStats(w, dist), lanes = laneStats(w);
  // buildable hexes within each Command Post build radius (client fx-build buildR = 8/11/14, progression buildR = 12/15/18)
  const buildable = (r) => w.tiles.filter((t) => hexDist(0, 0, t.q, t.r) <= r && hexDist(0, 0, t.q, t.r) >= 1 && isWalkable(t) && t.type !== 'bridge' && !t.node && !t.portal && !t.camp && !t.poi && !t.boss && !t.mini).length;
  // lanes entering the build radius: distinct lane paths that cross the radius-8 ring
  const laneEntries = (r) => (w.lanes || []).filter((ln) => ln.path.some(([q, rr]) => hexDist(0, 0, q, rr) <= r)).length;
  return {
    w, seed, R: w.R, homeR, tiles: w.tiles.length, nodes, byKind, portals, march, chests, minis,
    camps: w.camps.length, boss: w.boss ? { hex: hexDist(0, 0, w.boss.q, w.boss.r), u: Math.round(walkU(w.boss)) } : null,
    meadow, lanes: { n: w.lanes.length, wide: r1(lanes.wide * 100), entries8: laneEntries(homeR + 1), entries12: laneEntries(12) },
    buildable: { r8: buildable(8), r11: buildable(11), r12: buildable(12), r14: buildable(14) },
  };
};

// ---------------------------------------------------------------- 2. hero / tower DPS
const levelAt = (min, postLvl) => Math.min(heroCapForPost(postLvl), Math.max(1, Math.floor(1 + 0.72 * min - 0.005 * min * min)));
const heroDps = (file, lvl) => {
  const m = HERO_META[file];
  const st = calcHeroStats({ baseHp: m.hp, pm: hm(), curve: m.curve, lvl });
  const basic = (m.basicDmg * st.dmg * 1.08) / (m.basicCd * st.cdMul);
  // Q + R AoE abilities ≈ +90% on crowds (sim-balance 'mixed' ratio), ~70% uptime in a real fight (walking, kiting, harvesting)
  return { dps: basic * 1.9 * 0.7, hp: st.max };
};
const squadDps = (N, lvl, fightFrac = 1) => { let s = 0; for (let i = 0; i < N; i++) s += heroDps(SQUAD_FILES[i % SQUAD_FILES.length], lvl).dps; return s * fightFrac; };
const towerMods = (N) => (N === 1 ? { rate: 1.62, dmg: 1.65 } : N === 2 ? { rate: 1.24, dmg: 1.24 } : { rate: 1, dmg: 1 });
// effective DPS of one tower on a marching crowd (coverage: share of the fight inside its range, ~0.55 for a well-placed inner-ring tower)
const towerDps = (type, lvl, N, cover = 0.55) => { const d = TYPES[type]; if (!d.dmg) return 0; const md = towerMods(N); return d.dmg * LVL_DMG[lvl - 1] * md.dmg * d.rate * md.rate * d.targets * cover; };

// ---------------------------------------------------------------- 3. director (client fx-combat direct() for an endless 40-min run)
const expMobHp = (prog) => { let w = 0, h = 0; const N = 400; let seed = 7; const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; for (let i = 0; i < N; i++) { const t = pickMobType(prog, rng); h += MOB[t].hp; w++; } return h / w; };
const directorTimeline = (N, diff, { spawnMul = 1, rampSec = TUNE_DEFAULTS.rampSec } = {}) => {
  const df = getDifficulty(diff), dfVol = df.vol ?? 1, p = calcTeamScale(Array.from({ length: N }, () => ({ ai: false })));
  const tune = { ...TUNE_DEFAULTS, spawnMul, rampSec };
  const WV = { n: 0, at: firstWaveAt(LEN), left: 0, acc: 0, streaming: false, calmUntil: 0 }; let trickT = 1.5, perMin = [], cur = { spawned: 0, hp: 0, waves: [], warlords: 0 };
  const gap = waveGapFor(LEN);
  const dt = 0.25;
  for (let t = 0; t < 1800; t += dt) {
    const prog = t / LEN, vol = spawnVolume(t, LEN, tune);
    const lvl = levelAt(t / 60, t < 720 ? 1 : 2);
    const mhp = expMobHp(prog) * calcHpMul({ prog, lvl, pressure: p }) * df.hp;
    if (t >= WV.at) {
      WV.n++; const spec = waveSpec(WV.n, p); WV.rateMul = spec.rateMul;
      WV.left = Math.max(2, Math.round(waveMobCount(WV.n, p) * spec.countMul * (spec.forceMutator ? 1.06 : 1) * df.count * waveVolume(t, LEN, tune))); WV.acc = 0; WV.at = t + gap; WV.streaming = true;
      cur.waves.push({ n: WV.n, at: Math.round(t), count: WV.left, lanes: laneCountFor(WV.n) });
      for (let i = 0; i < spec.lords; i++) { cur.warlords++; cur.hp += warlordHp(Math.max(0, WV.n / 2 - 1), p) * calcHpMul({ prog, lvl, pressure: p }) * df.hp; }
    }
    const cap = Math.round(waveCrowdCap(prog, p) * Math.max(0.35, vol) * dfVol);
    cur.cap = cap;
    // assume the crowd is NOT at cap (upper bound: what the director would pour in if it could)
    if (WV.left > 0) { WV.acc += dt * waveStreamRate(WV.n, p) * (WV.rateMul || 1) * Math.max(0.3, waveVolume(t, LEN, tune)); while (WV.acc >= 1 && WV.left > 0) { WV.acc--; WV.left--; cur.spawned++; cur.hp += mhp; } }
    if (WV.streaming && WV.left <= 0) { WV.streaming = false; WV.calmUntil = Math.min(WV.at - 2, t + BUILD_WINDOW); }
    if (t >= WV.calmUntil) trickT -= dt;
    if (trickT <= 0) {
      const rate = trickleRate(prog, p) * Math.max(0.05, vol * dfVol), n = Math.max(2, Math.round(trickleBatch(p) * Math.min(1, Math.max(0.3, vol * dfVol))));
      trickT = n / rate; cur.spawned += n; cur.hp += n * mhp;
    }
    if (Math.abs((t + dt) % 60) < 1e-9 || Math.abs(((t + dt) % 60) - 60) < 1e-9) {
      perMin.push({ min: Math.round((t + dt) / 60), mobs: cur.spawned, hpK: Math.round(cur.hp / 1000), mobHp: Math.round(mhp), cap: cur.cap, waves: cur.waves.length, maxWave: cur.waves.at(-1)?.count || 0, lanes: cur.waves.at(-1)?.lanes || 0, warlords: cur.warlords, vol: r1(vol * 100) / 100 });
      cur = { spawned: 0, hp: 0, waves: [], warlords: 0 };
    }
  }
  return { pressure: p, perMin };
};

// ---------------------------------------------------------------- 4. economy (trip-based gathering against a build order)
const BUILD_ORDER = (N) => {
  const q = [{ id: 'CP', cost: POST_COST }];
  const add = (type, n) => { for (let i = 0; i < n; i++) q.push({ id: type, type, cost: TYPES[type].cost }); };
  add('arrow', 2); add('wall', 4); add('arrow', 2); add('wall', 4);         // Act I: 4 arrows + 8 walls (squad-ui goal 'Build Towers (n/4)')
  q.push({ id: 'T2', cost: postUpCost(2, N) });
  add('frost', 2); add('cannon', 2);
  for (let i = 0; i < 4; i++) q.push({ id: 'arrow→L2', cost: upgCost('arrow', 1), up: 'arrow' });
  add('wall', 6); add('arrow', 2);
  q.push({ id: 'T3', cost: postUpCost(3, N) });
  add('spire', 2); add('mortar', 1); add('sanctuary', 1);
  for (let i = 0; i < 2; i++) q.push({ id: 'cannon→L2', cost: upgCost('cannon', 1), up: 'cannon' });
  for (let i = 0; i < 4; i++) q.push({ id: 'arrow→L3', cost: upgCost('arrow', 2), up: 'arrow3' });
  return q;
};
const econ = (G, N, { gatherFrac = 0.5, hunter = false, mini = false, campFight = true, horizon = 1800, eff = 1 } = {}) => {
  const nodes = G.nodes.map((n) => ({ ...n, left: n.amount, cleared: !campFight || !n.camp }));
  const stock = Object.fromEntries(Object.keys(TOOL).map((k) => [k, 0]));
  const order = BUILD_ORDER(N); let oi = 0;
  const done = [], inFlight = Object.fromEntries(Object.keys(TOOL).map((k) => [k, 0]));
  const gatherers = Math.max(1, N === 1 ? 1 : Math.round(N * gatherFrac));
  const workers = Array.from({ length: gatherers }, () => ({ busy: 0, kind: null, n: 0 }));
  const chests = hunter ? G.chests.slice() : [];
  let hunterT = hunter ? 30 : Infinity, built = { arrow: 0, wall: 0, frost: 0, cannon: 0, spire: 0, mortar: 0, sanctuary: 0 }, post = 0, upg = { arrowL2: 0, arrowL3: 0, cannonL2: 0 };
  const income = Object.fromEntries(Object.keys(TOOL).map((k) => [k, 0]));
  const tl = [];
  const deficit = () => {
    // look ahead over the next 3 queue items so gatherers pre-stage scarce resources
    const need = {}; for (let j = oi; j < Math.min(order.length, oi + 3); j++) for (const [k, v] of Object.entries(order[j].cost)) need[k] = (need[k] || 0) + v;
    const out = {}; for (const k of Object.keys(TOOL)) out[k] = (need[k] || 0) - stock[k] - inFlight[k]; return out;
  };
  const tripOf = (n) => (n.u / WALK + n.u / (WALK * CARRY_MUL) + TOOL[n.kind].t + 1.2) / eff;
  for (let t = 0; t <= horizon; t++) {
    const postTier = post;
    for (const wk of workers) {
      if (wk.busy > 0) { wk.busy--; if (wk.busy === 0 && wk.kind) { stock[wk.kind] += wk.n; income[wk.kind] += wk.n; inFlight[wk.kind] -= wk.n; wk.kind = null; } continue; }
      const def = deficit();
      // the scarcest needed resource; tier-3 metals only once T2 is up (they are deep in the outer ring)
      const kinds = Object.keys(TOOL).filter((k) => def[k] > 0).sort((a, b) => def[b] / TOOL[b].n - def[a] / TOOL[a].n);
      let pick = null;
      for (const k of kinds) {
        const cand = nodes.filter((n) => n.kind === k && n.left > 0).sort((a, b) => tripOf(a) - tripOf(b))[0];
        if (cand) { pick = cand; break; }
      }
      if (!pick) continue;
      const base = Math.min(TOOL[pick.kind].n, pick.left); pick.left -= base; const n = Math.round(base * carryMul(N));
      let T = tripOf(pick);
      if (!pick.cleared) { pick.cleared = true; T += pick.camp * 48 * (pick.tier === 2 ? 1.35 : 2.1) * calcHpMul({ prog: t / LEN, lvl: levelAt(t / 60, 1), pressure: 1 }) / Math.max(8, heroDps('Knight', levelAt(t / 60, 1)).dps); }
      wk.busy = Math.ceil(T); wk.kind = pick.kind; wk.n = n; inFlight[pick.kind] += n;
    }
    if (hunter && t >= hunterT && chests.length && post >= 1) {
      const c = chests.shift(); hunterT = t + Math.ceil((2 * c.u) / WALK + 4);
      for (const [k, v] of Object.entries(CHEST_EV)) { stock[k] += v; income[k] += v; }
    }
    if (mini && t === 1020) for (const [k, v] of Object.entries(MINI_LOOT)) { stock[k] += v; income[k] += v; }
    // spend in queue order (strict: the squad saves for the next item)
    while (oi < order.length && Object.entries(order[oi].cost).every(([k, v]) => stock[k] >= v)) {
      const it = order[oi]; for (const [k, v] of Object.entries(it.cost)) stock[k] -= v;
      if (it.id === 'CP') post = 1; else if (it.id === 'T2') post = 2; else if (it.id === 'T3') post = 3;
      else if (it.up === 'arrow') upg.arrowL2++; else if (it.up === 'arrow3') upg.arrowL3++; else if (it.up === 'cannon') upg.cannonL2++;
      else built[it.type]++;
      done.push({ id: it.id, type: it.type, t, n: it.type ? built[it.type] : undefined });
      oi++;
    }
    if (t % 60 === 0) tl.push({ min: t / 60, post, ...built, upg: { ...upg }, stock: Object.fromEntries(Object.entries(stock).map(([k, v]) => [k, Math.round(v)])) });
  }
  const firstAt = (id, n = 1) => done.filter((d) => d.id === id)[n - 1]?.t ?? null;
  return {
    gatherers, done, tl,
    at: { CP: firstAt('CP'), arrow1: firstAt('arrow', 1), arrow2: firstAt('arrow', 2), arrow4: firstAt('arrow', 4), wall8: firstAt('wall', 8), T2: firstAt('T2'), cannon2: firstAt('cannon', 2), arrowL2x4: firstAt('arrow→L2', 4), arrow6: firstAt('arrow', 6), T3: firstAt('T3'), spire2: firstAt('spire', 2), arrowL3x4: firstAt('arrow→L3', 4) },
    incomePerMin: Object.fromEntries(Object.entries(income).map(([k, v]) => [k, r1(v / (horizon / 60))])),
    left: Object.fromEntries(Object.keys(TOOL).map((k) => [k, nodes.filter((n) => n.kind === k).reduce((s, n) => s + n.left, 0)])),
  };
};

// ---------------------------------------------------------------- 5. pressure vs defense per minute
// Hero AoE (Q/R, cleaves, novas) hits more bodies the denser the crowd. Calibrated against the live server sim (round 2):
// without it the model called 8x standard hopeless (ratio 4+) while live 8x squads held 15 min; with it, model break points
// line up with live CP losses for 1x/4x/8x within ~1 minute.
const crowdAoe = (mobsPerSec) => 1 + 0.08 * Math.min(30, Math.max(0, mobsPerSec));
const defenseAt = (min, N, E, fightFrac, mobsPerSec = 0) => {
  const row = E.tl[Math.min(E.tl.length - 1, min)] || E.tl.at(-1);
  const postLvl = Math.max(1, row.post);
  const lvl = levelAt(min, postLvl);
  const hero = squadDps(N, lvl, fightFrac) * crowdAoe(mobsPerSec);
  const up2 = row.upg.arrowL2 || 0, up3 = row.upg.arrowL3 || 0;
  let tw = 0;
  for (let i = 0; i < row.arrow; i++) tw += towerDps('arrow', i < up3 ? 3 : i < up2 ? 2 : 1, N);
  tw += row.frost * towerDps('frost', 1, N) + row.cannon * towerDps('cannon', 1, N) * 1 + row.spire * towerDps('spire', 1, N) + row.mortar * towerDps('mortar', 1, N);
  if (row.frost > 0) tw *= 1.25; // chilled crowds linger in range
  const garrison = row.post ? 14 * towerMods(N).dmg * towerMods(N).rate / 1.05 * 0.6 : 0;
  return { lvl, hero: Math.round(hero), towers: Math.round(tw + garrison), total: Math.round(hero + tw + garrison), towersN: row.arrow + row.frost + row.cannon + row.spire + row.mortar, walls: row.wall, post: row.post };
};

// ---------------------------------------------------------------- run
const t0 = performance.now();
const geos = SEEDS.map(geo);
const avg = (f) => r1(geos.reduce((s, g) => s + (f(g) ?? 0), 0) / geos.length);
const geoSummary = {
  R: R_, seeds: SEEDS, homeR: geos[0].homeR, tiles: avg((g) => g.tiles), meadowOpen: avg((g) => g.meadow.open), lanes: avg((g) => g.lanes.n), lanesIntoMeadow: avg((g) => g.lanes.entries8), lanesInto12: avg((g) => g.lanes.entries12),
  buildable: { r8: avg((g) => g.buildable.r8), r11: avg((g) => g.buildable.r11), r12: avg((g) => g.buildable.r12), r14: avg((g) => g.buildable.r14) },
  portals: avg((g) => g.portals.length), nearestPortalU: avg((g) => g.portals[0].u), nearestPortalMarchS: avg((g) => g.march[0]), medianPortalMarchS: avg((g) => g.march[g.march.length >> 1]),
  chests: avg((g) => g.chests.length), nearestChestU: avg((g) => g.chests[0]?.u), medianChestU: avg((g) => g.chests[g.chests.length >> 1]?.u), camps: avg((g) => g.camps), minis: avg((g) => g.minis.length), nearestMiniU: avg((g) => g.minis[0]?.u), bossU: avg((g) => g.boss?.u),
  res: Object.fromEntries(Object.keys(TOOL).map((k) => [k, { nodes: avg((g) => g.byKind[k].n), total: avg((g) => g.byKind[k].total), nearestU: avg((g) => g.byKind[k].nearestU), medianU: avg((g) => g.byKind[k].medianU), within12hex: avg((g) => g.byKind[k].within12hex), tripS: avg((g) => { const n = g.byKind[k].nearestU; return n == null ? null : n / WALK + n / (WALK * CARRY_MUL) + TOOL[k].t + 1.2; }) }])),
};

const results = [];
for (const N of SQUADS) {
  const E = {};
  for (const [name, o] of Object.entries({ gatherHalf: { gatherFrac: 0.5 }, gatherAll: { gatherFrac: 0.75 }, gatherHalfHunt: { gatherFrac: 0.5, hunter: N >= 2, mini: N >= 2 }, real: { gatherFrac: 0.5, eff: 0.7 } })) {
    const runs = geos.map((g) => econ(g, N, o));
    const keys = Object.keys(runs[0].at);
    E[name] = { gatherers: runs[0].gatherers, at: Object.fromEntries(keys.map((k) => { const v = runs.map((r) => r.at[k]); return [k, v.some((x) => x == null) ? null : Math.round(v.reduce((s, x) => s + x, 0) / v.length)]; })), incomePerMin: runs[0].incomePerMin, tl: runs[0].tl, left: runs[0].left };
  }
  for (const diff of DIFFS) {
    const D = directorTimeline(N, diff);
    const rowsFor = (EE) => D.perMin.map((pm) => {
      const def = defenseAt(pm.min, N, EE, N === 1 ? 0.55 : 0.6, pm.mobs / 60); // gatherers aren't fighting
      const offered = (pm.hpK * 1000) / 60;
      return { ...pm, offeredHps: Math.round(offered), ...def, ratio: r1(offered / Math.max(1, def.total)) };
    });
    const rows = rowsFor(E.gatherHalf), rowsReal = rowsFor(E.real);
    const breaks = rows.find((r) => r.min >= 2 && r.ratio > 1.5), breaksReal = rowsReal.find((r) => r.min >= 2 && r.ratio > 1.5);
    results.push({ N, diff, pressure: D.pressure, econ: { half: E.gatherHalf.at, all: E.gatherAll.at, hunt: E.gatherHalfHunt.at, real: E.real.at, gatherers: E.gatherHalf.gatherers, incomePerMin: E.gatherHalf.incomePerMin }, rows, rowsReal, breaksAtMin: breaks?.min ?? null, breaksRealAtMin: breaksReal?.min ?? null });
  }
}

// ---------------------------------------------------------------- optional: the real headless server sim with a scripted economy
const live = [];
const AGGROS = String(arg('aggro', 'post')).split(',');
const simFor = async (aggro) => {
  if (aggro === 'post' || aggro === 'shipped') return (await import('../sim/server-sim.js')).createServerSim;
  // A/B variant of the shipped server sim with a different mob target rule (scratch copy, game files untouched)
  const simDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..', 'sim');
  const src = fs.readFileSync(new URL('../sim/server-sim.js', import.meta.url), 'utf8').replace(/from '(\.\.?\/[^']+)'/g, (_, rel) => "from 'file:///" + path.resolve(simDir, rel).replace(/\\/g, '/') + "'");
  const needle = ': ((heroNearPost && dh <= 4.2) || (dh <= 2.2 && pdPost > 5.0))';
  if (!src.includes(needle)) throw new Error('aggro rule not found in server-sim.js');
  const rule = aggro === 'hero' ? ': (dh <= 10)' : aggro === 'strict' ? ': (dh <= 2.2 && pdPost > 5.0)' : needle;
  const f = path.join(OUT, `server-sim-${aggro}.mjs`); fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(f, src.replace(needle, rule));
  return (await import('file:///' + f.replace(/\\/g, '/'))).createServerSim;
};
if (LIVE > 0) {
  for (const N of SQUADS) for (const diff of DIFFS) {
    for (const aggro of AGGROS) {
      const createServerSim = await simFor(aggro);
      const E = econ(geos[0], N, LIVE_ECON === 'real' ? { gatherFrac: 0.5, eff: 0.7 } : { gatherFrac: 0.5 });
      const sim = createServerSim({ seed: SEEDS[0], len: LEN, netMode: 'lan', diff, teamSize: N, humans: Array.from({ length: N }, (_, i) => ({ nid: i + 1, name: 'P' + (i + 1), file: SQUAD_FILES[i % SQUAD_FILES.length] + '.glb' })) });
      for (const P of sim.players) { P.ai = true; P.remote = false; }
      // CP on the open meadow hex nearest the centre, towers on the inner ring along portal approach paths
      const W = sim.W, walk = W.tiles.filter((t) => isWalkable(t) && !t.node && t.type !== 'bridge').sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
      const postT = walk[0];
      const fromPost = flood(W, postT.q, postT.r);
      // corridor tiles: prev-chains from every portal back to the post
      const corr = new Map();
      for (const p of W.portals) { let k = p.q + ',' + p.r; let guard = 0; while (k && guard++ < 400) { const t = W.map.get(k); const hd = hexDist(postT.q, postT.r, t.q, t.r); if (hd >= 2 && hd <= 6) corr.set(k, (corr.get(k) || 0) + 1); k = fromPost.prev.get(k); } }
      const nearCorr = (t) => { let s = 0; for (const [k, c] of corr) { const [q, r] = k.split(',').map(Number); const d = hexDist(q, r, t.q, t.r); if (d >= 1 && d <= 2) s += c * (3 - d); } return s; };
      const towerSpots = walk.filter((t) => { const hd = hexDist(postT.q, postT.r, t.q, t.r); return hd >= 2 && hd <= 4 && !corr.has(t.q + ',' + t.r); }).map((t) => ({ t, s: nearCorr(t) })).sort((a, b) => b.s - a.s).map((x) => x.t);
      const wallSpots = walk.filter((t) => { const hd = hexDist(postT.q, postT.r, t.q, t.r); return hd >= 5 && hd <= 6 && !corr.has(t.q + ',' + t.r); }).map((t) => ({ t, s: nearCorr(t) })).sort((a, b) => b.s - a.s).map((x) => x.t);
      const used = new Set();
      const spot = (list) => { for (const t of list) { const k = t.q + ',' + t.r; if (!used.has(k) && !t.solid) { const ok = [...used].every((u) => { const [q, r] = u.split(',').map(Number); return hexDist(q, r, t.q, t.r) >= 2; }); if (ok) { used.add(k); return t; } } } return null; };
      const doneQ = E.done.slice(); let qi = 0, skipAcc = 0;
      const log = []; let peak = 0, cpDeadAt = null, cpMin = 101; const cpMinByMin = [];
      const dt = 0.1;
      for (let t = 0; t < LIVE && !sim.R.over; t += dt) {
        while (qi < doneQ.length && doneQ[qi].t <= t) {
          const it = doneQ[qi++]; const P = sim.players[0]; const sx = P.x, sz = P.z;
          if (it.id === 'CP') { sim.onAsk('ask:post', { q: postT.q, r: postT.r }, 1); P.x = postT.x; P.z = postT.z; sim.onAsk('ask:buildpost', {}, 1); P.x = sx; P.z = sz; continue; }
          const cost = it.id === 'T2' ? postUpCost(2, N) : it.id === 'T3' ? postUpCost(3, N) : it.type ? TYPES[it.type].cost : null;
          if (!cost) continue;
          if (it.type && TOWER_FRAC < 1) { skipAcc += 1 - TOWER_FRAC; if (skipAcc >= 1) { skipAcc -= 1; continue; } }
          P.x = postT.x; P.z = postT.z;
          for (const [k, v] of Object.entries(cost)) sim.onAsk('ask:dep', { k, n: v }, 1);
          if (it.id === 'T2' || it.id === 'T3') sim.onAsk('ask:b:upost', {}, 1);
          else { const t2 = spot(it.type === 'wall' ? wallSpots : towerSpots); const nb0 = sim.builds.length; if (t2) sim.onAsk('ask:b:place', { q: t2.q, r: t2.r, type: it.type }, 1); if (process.env.DBG && sim.builds.length === nb0) console.error('place fail', it.id, t2 && [t2.q, t2.r, t2.solid], JSON.stringify(sim.stock), towerSpots.length, wallSpots.length); }
          P.x = sx; P.z = sz;
        }
        sim.step(dt);
        const alive = sim.mobs.filter((m) => m.state !== 'dead').length; if (alive > peak) peak = alive;
        if (sim.post?.dead && cpDeadAt == null) cpDeadAt = Math.round(t);
        if (sim.post?.built) cpMin = Math.min(cpMin, sim.post.dead ? 0 : (100 * sim.post.hp) / sim.post.max);
        if (Math.round(t * 10) % 600 === 0 && t > 1) { cpMinByMin.push(cpMin > 100 ? null : Math.round(cpMin)); cpMin = 101; }
        if (Math.round(t * 10) % 300 === 0) {
          const pp = sim.post;
          const nearCP = pp ? sim.mobs.filter((m) => m.state !== 'dead' && Math.hypot(m.x - pp.x, m.z - pp.z) < 12).length : 0;
          const bl = sim.builds.filter((b) => !b.dead);
          log.push({ t: Math.round(t), alive, nearCP, cp: pp ? (pp.dead ? 'DEAD' : pp.built ? Math.round((100 * pp.hp) / pp.max) : 'site') : '-', towers: bl.filter((b) => b.type !== 'wall').length, walls: bl.filter((b) => b.type === 'wall').length, lostB: sim.builds.filter((b) => b.dead).length, tier: pp?.lvl || 0, lvl: sim.players[0].H.lvl, deaths: sim.R.deaths, kills: sim.R.kills, towerKills: sim.R.towerKills, dead: sim.players.filter((P) => P.H.dead).length });
        }
      }
      live.push({ N, diff, aggro, econ: LIVE_ECON, towersFrac: TOWER_FRAC, cpMinByMin, cpDeadAt, peak, kills: sim.R.kills, towerKills: sim.R.towerKills, deaths: sim.R.deaths, lvl: sim.players[0].H.lvl, log });
      console.error(`live N=${N} ${diff}: CP dead at ${fmt(cpDeadAt)} peak ${peak} kills ${sim.R.kills} (towers ${sim.R.towerKills}) deaths ${sim.R.deaths} lvl ${sim.players[0].H.lvl}`);
    }
  }
}

fs.mkdirSync(OUT, { recursive: true });
const outFile = path.join(OUT, `sim-loop-R${R_}.json`);
fs.writeFileSync(outFile, JSON.stringify({ generated: new Date().toISOString(), R: R_, geo: geoSummary, results, live }, null, 1));

// ---------------------------------------------------------------- print
console.log(`\n=== HERO ISLE CORE-LOOP MODEL · R=${R_} · seeds ${SEEDS.join(',')} · ${Math.round(performance.now() - t0)} ms ===`);
const G0 = geoSummary;
console.log(`Island: ${G0.tiles} hexes, meadow r${G0.homeR} (${G0.meadowOpen} open hexes), ${G0.portals} portals (nearest ${G0.nearestPortalU}u = ${G0.nearestPortalMarchS}s minion march, median ${G0.medianPortalMarchS}s), ${G0.lanes} lanes (${G0.lanesIntoMeadow} reach the meadow)`);
console.log(`Buildable hexes: r8 ${G0.buildable.r8} · r11 ${G0.buildable.r11} · r12 ${G0.buildable.r12} · r14 ${G0.buildable.r14}`);
console.log(`Chests ${G0.chests} (nearest ${G0.nearestChestU}u, median ${G0.medianChestU}u) · camps ${G0.camps} · minis ${G0.minis} (nearest ${G0.nearestMiniU}u) · boss ${G0.bossU}u`);
console.table(Object.fromEntries(Object.entries(G0.res).map(([k, v]) => [k, { nodes: v.nodes, total: v.total, nearestU: v.nearestU, medianU: v.medianU, 'trip s (nearest)': r1(v.tripS), 'per trip': TOOL[k].n, 'within 12 hex': v.within12hex }])));
console.log('\n--- Economy (half the squad gathering; strict build order) — game clock when each item is affordable ---');
const seen = new Set();
console.table(results.filter((r) => !seen.has(r.N) && seen.add(r.N)).map((r) => ({ squad: r.N + 'x', gatherers: r.econ.gatherers, CP: fmt(r.econ.half.CP), '1st arrow': fmt(r.econ.half.arrow1), '4th arrow': fmt(r.econ.half.arrow4), '8 walls': fmt(r.econ.half.wall8), 'T2': fmt(r.econ.half.T2), 'T2 real': fmt(r.econ.real.T2), '2 cannons': fmt(r.econ.half.cannon2), 'T3': fmt(r.econ.half.T3), 'T3 (75% gather)': fmt(r.econ.all.T3), 'T3 (+chests+mini)': fmt(r.econ.hunt.T3) })));
console.log('\n--- Pressure vs defense (offered enemy HP/s ÷ defense DPS; >1.5 = the crowd snowballs) ---');
for (const r of results) {
  const pick = r.rows.filter((x) => [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30].includes(x.min));
  console.log(`${r.N}x ${r.diff.padEnd(8)} p=${r.pressure} breaks@${r.breaksAtMin ?? '—'}m | ` + pick.map((x) => `m${x.min}:${x.mobs}mob/${x.offeredHps}hp/s vs ${x.total}(${x.towersN}t) r${x.ratio}`).join(' · '));
}
console.log('\n--- Ratio summary (offered HP/s ÷ defence DPS) · perfect = half gathering at ideal trips · real = half gathering at 70% trip efficiency ---');
const MINS = [2, 3, 4, 6, 8, 10, 12, 15, 20];
console.table(results.map((r) => Object.fromEntries([['cfg', `${r.N}x ${r.diff}`], ...MINS.map((m) => [`m${m}`, `${r.rows.find((x) => x.min === m)?.ratio ?? '—'} / ${r.rowsReal.find((x) => x.min === m)?.ratio ?? '—'}`]), ['max≤6', Math.max(...r.rows.filter((x) => x.min >= 2 && x.min <= 6).map((x) => x.ratio))], ['max7-15', Math.max(...r.rows.filter((x) => x.min >= 7 && x.min <= 15).map((x) => x.ratio))]])));
if (live.length) {
  console.log('\n--- Live headless server sim ---'); console.table(live.map((l) => ({ squad: l.N + 'x', diff: l.diff, aggro: l.aggro, 'CP dead': fmt(l.cpDeadAt), peak: l.peak, kills: l.kills, towerKills: l.towerKills, deaths: l.deaths, lvl: l.lvl })));
  console.log('\n--- CP low-water mark per minute (%, live) ---');
  for (const l of live) console.log(`${l.N}x ${l.diff.padEnd(8)} dead@${fmt(l.cpDeadAt)} deaths ${l.deaths} | ` + l.cpMinByMin.map((v, i) => `m${i + 1}:${v ?? '-'}`).join(' '));
  for (const l of live) console.log(`${l.N}x ${l.diff} ${l.aggro}: ` + l.log.filter((x) => x.t % 60 === 0).map((x) => `${x.t / 60}m a${x.alive}/cp${x.nearCP} CP${x.cp} T${x.tier} ${x.towers}t${x.walls}w-${x.lostB} L${x.lvl} d${x.deaths}`).join(' | '));
}
console.log('\nwrote', outFile);
