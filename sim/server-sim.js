// Headless authoritative dedicated game simulation for Hero Isle.
// Zero Three.js, zero DOM — runs inside serve.mjs (Node.js) at up to 120 Hz on LAN (30 Hz on Internet)
// while every connected browser (including the room leader) renders as a thin high-FPS client.
import { generate, fromWorld, DIRS, RES, canStep, isWalkable, hexDist, MAP_R, tileIndex, tileAtFast, HERO_SIGHT, markVisibleHexes } from './world-gen.js';
import { planCoopHivemind } from '../client/fx-ai.js';
import { createGrid } from '../client/fx-spatial.js';
import { startChannel, advanceChannel, brokeChannel, SEAL_REACH } from './portal-channel.js';
import { CHEST_REACH, rollSupplyChest, rollMiniCache } from './supply-chest.js';
import { WOOKAR, WOOKAR_SEAT, stepWookar } from './wookar.js';
import { CRAFTS } from './shop.js';
import { createWorkers } from './helper-workers.js';
import { createNetCodec } from '../client/fx-net-bin.js';
import {
  MOB, ECHO_POW, dist, adiff, fmt, compass, clamp, bossSquadCheck,
  mkH, baseMods, hm, needFor, abRankFor,
  calcPressure, calcHpMul, calcDmgMul, calcHeroStats,
  pickMobType, waveGapFor, waveMobCount, waveCrowdCap, trickleRate,
  waveStreamRate, trickleBatch, firstWaveAt, BUILD_WINDOW, laneCountFor, pickLanes, mobEngagesHero, engagesHero, AGGRO, waveSpec, warlordHp, isSiegeWave, laneLabels, MERCY, mercyArmed,
} from './combat-rules.js';
import { nearestStruct, floodFrom, buildPostFlow, nextBreachStep, stepTowardTile, moveMobOnTerrain, mobCanStand, flowWatchdog } from './flow.js';
import { getDifficulty, pickWaveMutator, pickIslandEvent, RELIC_BLESSINGS, calcAdaptiveMul } from './mutators.js';
import { TUNE_DEFAULTS, sanitizeTune, spawnVolume, waveVolume, enemyHitScale } from './director.js';
import { POST_TIERS, postUpCost, citadelGate, RAID_PACE_SEC, POST_HP, POST_REGEN, postRegenPct, capPostHit, canBuildType, heroCapForPost, maxTowerLvlForPost } from './progression.js';

export const MT = ['spawn', 'chase', 'idle', 'atk', 'slam', 'return', 'dead'];
export const NET_MODES = {
  lan:      { label: 'Pure LAN · 120 Hz', tickHz: 120, snapHz: 60, instantPush: true,  interestR: 0 },
  internet: { label: 'Internet · 30 Hz',  tickHz: 30,  snapHz: 20, instantPush: false, interestR: 44 },
};

// Pure hero roster & class stats (mirrors fx-heroes.js & fx-combat.js KITS/VAR without Three.js)
export const HERO_META = {
  'Knight.glb':       { cls: 'Knight', label: 'Knight',       hp: 150, rng: 1.65, basicDmg: 13,   basicCd: 0.90, taken: 0.8,  curve: { d0: 1.05, grow: 1.095, hpLvl: 24 } },
  'Paladin.glb':      { cls: 'Knight', label: 'Paladin',      hp: 150, rng: 4.5,  basicDmg: 15,   basicCd: 1.00, killHeal: 0.03, curve: { d0: 1.08, grow: 1.095, hpLvl: 22 } },
  'Barbarian.glb':    { cls: 'Knight', label: 'Barbarian',    hp: 132, rng: 1.95, basicDmg: 16.5, basicCd: 1.08, lust: true,  abCd: [1, 0.82, 1], curve: { d0: 1.18, grow: 1.088, hpLvl: 20 } },
  'Ranger.glb':       { cls: 'Ranger', label: 'Ranger',       hp: 90,  rng: 9.5,  basicDmg: 16,   basicCd: 0.70, spd: 1.15,   abCd: [0.82, 1, 1], curve: { d0: 1.12, grow: 1.098, mid: 0.22 } },
  'Marksman.glb':     { cls: 'Ranger', label: 'Marksman',     hp: 83,  rng: 11.5, basicDmg: 23.5, basicCd: 1.50, crit: 0.16,  vsElite: 1.2, curve: { d0: 0.74, grow: 1.138 } },
  'Rogue_Hooded.glb': { cls: 'Ranger', label: 'Rogue',        hp: 90,  rng: 7.0,  basicDmg: 16.4, basicCd: 0.48, abCd: [1, 0.5, 1], curve: { d0: 0.90, grow: 1.112, mid: 0.42 } },
  'Ninja.glb':        { cls: 'Ranger', label: 'Ninja',        hp: 90,  rng: 6.5,  basicDmg: 22,   basicCd: 0.85, dodge: 0.15, spd: 1.1, curve: { d0: 0.90, grow: 1.11, mid: 0.42 } },
  'Mage.glb':         { cls: 'Mage',   label: 'Mage',         hp: 80,  rng: 8.5,  basicDmg: 19,   basicCd: 0.84, abCd: [0.85, 0.85, 0.85], curve: { d0: 0.78, grow: 1.14 } },
  'Witch.glb':        { cls: 'Mage',   label: 'Witch',        hp: 76,  rng: 8.5,  basicDmg: 14,   basicCd: 0.85, vsSlow: 1.25, curve: { d0: 0.88, grow: 1.112, mid: 0.32 } },
  'Necromancer.glb':  { cls: 'Mage',   label: 'Necromancer',  hp: 88,  rng: 8.5,  basicDmg: 16,   basicCd: 0.92, souls: true, curve: { d0: 0.70, grow: 1.132 } },
  'MagicalGirl.glb':  { cls: 'Mage',   label: 'Spark Mage',   hp: 70,  rng: 8.5,  basicDmg: 19.5, basicCd: 0.68, crit: 0.12,  curve: { d0: 0.74, grow: 1.142 } },
  'Druid.glb':        { cls: 'Mage',   label: 'Druid',        hp: 100, rng: 8.5,  basicDmg: 14,   basicCd: 0.90, regen: 0.015, curve: { d0: 0.86, grow: 1.115, hpLvl: 22 } },
  'Vampire.glb':      { cls: 'Mage',   label: 'Vampire',      hp: 96,  rng: 8.5,  basicDmg: 15.5, basicCd: 0.84, steal: 0.16, curve: { d0: 0.82, grow: 1.118, mid: 0.30, hpLvl: 20 } },
};
// Server kits mirror the browser kits (client/fx-combat.js KITS) per target hit, so a dedicated-server fight plays out like a host fight:
//  Knight  Q Shield Bash 14 in a 2.25 cone + stun · E Whirlwind 3 x 10 around you (r 2.55) · R Rally Cry heal 33% + 30% dmg 6 s
//  Ranger  Q Volley 5 arrows x 12 (cap 5 targets) · R Arrow Storm ~22 drops x 7 over r 3.1 (~2 drops per body ≈ 15 each)
//  Mage    Q Frost Nova 15 + slow r 3.8 · R Meteor 92 r 3.3
// (aiCast: when the server's AI heroes fire it, mirroring the browser kit's smart() auto-cast conditions)
const CLASS_AB = {
  Knight: [
    { cd: 7,   rng: 2.2,  dmg: 14, stun: 1.4, kb: 2.4, aoe: 2.25, aiCast: 1 },
    { cd: 6.5, rng: 2.5,  dmg: 30, kb: 0.9, aoe: 2.55, self: true, aiCast: 3 },
    { cd: 20,  free: true, heal: 0.33, buff: 6, aiHeal: 0.55 },
  ],
  Ranger: [
    { cd: 6,   rng: 9.0,  dmg: 12, aoe: 2.8, cap: 5, aiCast: 2 },
    { cd: 5,   free: true, dash: 4.0, inv: 0.45 },
    { cd: 16,  rng: 8.5,  dmg: 15, aoe: 3.2, aiCast: 4 },
  ],
  Mage: [
    { cd: 8,   rng: 3.8,  dmg: 15, slow: 0.4, slowT: 3, aoe: 3.8, self: true, aiCast: 3 },
    { cd: 7,   free: true, dash: 5.0, inv: 0.3 },
    { cd: 16,  rng: 8.5,  dmg: 92, kb: 1.6, aoe: 3.3, aiCast: 3 },
  ],
};
const BLOOD_NOVA = { cd: 7, rng: 3.6, dmg: 16, aoe: 3.6, self: true, drain: 0.25, aiCast: 2 };
const abilityFor = (p, slot) => p.file === 'Vampire.glb' && slot === 0 ? BLOOD_NOVA : CLASS_AB[p.meta.cls]?.[slot];
// Browser bots pick a perk at every team level (fx-upgrades auto-pick); server AI heroes follow the same simple plan
const AI_PERK_PLAN = ['dmg', 'hp', 'cd', 'crit', 'dmg', 'stone', 'ab0', 'ab2', 'hp', 'dmg', 'cd', 'kh', 'crit', 'ab0', 'ab2', 'res', 'dmg', 'hp', 'ab1', 'cd'];
const AI_POOL = ['Knight.glb', 'Ranger.glb', 'Mage.glb', 'Paladin.glb', 'Barbarian.glb', 'Marksman.glb', 'Druid.glb', 'Vampire.glb'];
export const BUILD_TYPES = {
  wall:      { cost: { wood: 1, stone: 2 },             hp: 520, rad: 1.0, range: 0,    dmg: 0,  rate: 0 },
  arrow:     { cost: { wood: 6, stone: 4 },             hp: 380, rad: 1.0, range: 9.5,  dmg: 14, rate: 1.0 },
  frost:     { cost: { stone: 8, copper: 3 },           hp: 400, rad: 1.0, range: 8.0,  dmg: 4,  rate: 0.72, slow: 0.45, slowT: 2.6, aoe: 3.0 },
  cannon:    { cost: { stone: 8, iron: 3 },             hp: 440, rad: 1.0, range: 10.5, dmg: 40, rate: 0.44, aoe: 3.4 },
  spire:     { cost: { copper: 6, silver: 4, gold: 2 }, hp: 480, rad: 1.0, range: 11.5, dmg: 46, rate: 0.85, chain: 5 },
  sanctuary: { cost: { stone: 12, silver: 4, gold: 2 }, hp: 560, rad: 1.0, range: 8.5,  dmg: 0,  rate: 0.5,  heal: true },
  mortar:    { cost: { stone: 14, iron: 6, gold: 3 },   hp: 500, rad: 1.0, range: 13.5, dmg: 74, rate: 0.28, aoe: 3.6 },
};
const LVL_HP = [1, 1.65, 2.5], LVL_DMG = [1, 1.55, 2.35];
// same formula as client fx-build upgCost: base cost x current level, plus iron (Lv1->2) or gold (Lv2->3)
export const upgCostFor = (type, level) => { const def = BUILD_TYPES[type]; const c = {}; for (const k of Object.keys(def?.cost || {})) c[k] = Math.ceil(def.cost[k] * level); const a = type === 'wall' ? 1 : 2; if (level === 1) c.iron = (c.iron || 0) + a; else c.gold = (c.gold || 0) + a; return c; };
const STOCK_KEYS = ['wood', 'stone', 'copper', 'iron', 'silver', 'gold'];
const PERK_FX = {
  exec: (m) => { m.dmg *= 1.15; m.elite *= 1.25; }, vamp: (m) => { m.kh += 5; m.hp *= 1.12; },
  aegis: (m) => { m.taken *= 0.86; m.hp *= 1.20; }, hoard: (m) => { m.magnet *= 1.85; m.spd *= 1.10; },
  ward: (m) => { m.rez *= 1.75; m.hp *= 1.15; }, titan: (m) => { m.elite *= 1.45; m.crit += 0.12; },
  frenzy: (m) => { m.cd *= 0.78; m.spd *= 1.12; },
  dmg: (m) => { m.dmg *= 1.12; }, crit: (m) => { m.crit += 0.08; }, cd: (m) => { m.cd *= 0.92; },
  slayer: (m) => { m.elite *= 1.25; }, glass: (m) => { m.dmg *= 1.3; m.taken *= 1.15; },
  hp: (m) => { m.hp *= 1.18; }, stone: (m) => { m.taken *= 0.92; }, kh: (m) => { m.kh += 2; },
  res: (m) => { m.respawn *= 0.75; }, spd: (m) => { m.spd *= 1.08; }, mag: (m) => { m.magnet *= 1.45; },
  rez: (m) => { m.rez *= 1.4; },
  ab0: (m) => { m.ab[0]++; }, ab1: (m) => { m.ab[1]++; }, ab2: (m) => { m.ab[2]++; },
  up0: (m) => { m.up[0] = 1; }, up1: (m) => { m.up[1] = 1; }, up2: (m) => { m.up[2] = 1; },
};
const BASE_PERK_FX = {
  tdmg: (m) => { m.towerDmg *= 1.2; }, trate: (m) => { m.towerRate *= 1.15; },
  trng: (m) => { m.towerRange += 1.2; }, bld: (m) => { m.build *= 1.3; },
};

const r2 = (v) => Math.round(v * 100) / 100;
const r1 = (v) => Math.round(v * 10) / 10;
const ang = (dx, dz) => Math.atan2(dx, dz);

export function createServerSim({ seed, len = RAID_PACE_SEC, netMode = 'lan', diff = 'standard', teamSize = 0, humans = [], botFiles = [], botHunt = true, onWorldEvent = null, onInstantPush = null, rng = Math.random } = {}) {
  const rand = (a, b) => a + rng() * (b - a);
  const mode = NET_MODES[netMode] ? netMode : 'lan';
  const cfg = NET_MODES[mode];
  const diffCfg = getDifficulty(diff);
  const diffVol = diffCfg.vol ?? 1;
  // Per-room live director knobs (host Tuning panel). Rooms are independent, so never the module-level TUNE singleton.
  const tune = { ...TUNE_DEFAULTS };
  const W = generate(seed || 1000, { R: MAP_R }); // same island size as every browser (fx-world), or the clients render a different map
  const worldMax = W.tiles.reduce((m, t) => Math.max(m, Math.abs(t.x), Math.abs(t.z)), 0) + 2;
  floodFrom(W, W.map.get('0,0')); // builds flow.js's per-world neighbour cache now, so the first live tick does not pay for it
  const tIdx = tileIndex(W); // integer-keyed: tileAt runs ~10x per mob per tick, so no string keys / {q,r} allocations here
  const tileAt = (x, z) => tileAtFast(tIdx, x, z);
  const tileQR = (q, r) => W.map.get(q + ',' + r) || null;
  const walkAt = (x, z) => isWalkable(tileAt(x, z));

  const R = {
    on: true, over: false, endless: true, t: 0, len: Number(len) || RAID_PACE_SEC, diff: diffCfg.id,
    kills: 0, towerKills: 0, towerDmg: 0, towerHeals: 0, taken: 0, deaths: 0, gems: 0, lords: 0, beamed: false,
    hunt: { portals: 0, camps: 0, chests: 0, minis: 0 },
    milestones: { postBuilt: null, postTier2: null, postTier3: null, firstMini: null, bossEngage: null, bossDead: null, extractStart: null, extractEnd: null, postExtract: null },
    team: teamSize > 0 ? Math.max(Math.min(8, humans.length), Math.min(8, teamSize)) : Math.max(4, Math.min(8, humans.length || 4)),
    extract: null, dm: null, mut: null, lastMut: '', event: null, lastEv: '', nextEvAt: (Number(len) || RAID_PACE_SEC) <= 300 ? 52 : 125, adapt: 1,
  };
  const mods = baseMods();
  // Small-squad Garrison Bonus: Solo & Duo players rely heavily on castle towers to cover multiple bridge approaches
  if (R.team === 1) { mods.towerRate *= 1.62; mods.towerDmg *= 1.65; }
  else if (R.team === 2) { mods.towerRate *= 1.24; mods.towerDmg *= 1.24; }
  const teamXp = { xp: 0, need: needFor(1), lvl: 1 };
  const stock = { wood: 0, stone: 0, copper: 0, iron: 0, silver: 0, gold: 0 };
  const nodes = new Map(); // "q,r" -> { q, r, kind, amount }
  const portals = [];      // { t, closed, assault, quiet }
  const openedChests = new Set();
  const chestTiles = W.tiles.filter((t) => t.poi?.kind === 'chest');
  const beastLair = W.tiles.find((t) => t.mini?.bossId === WOOKAR.id);
  let beast = null, beastCleared = false;
  for (const t of W.tiles) {
    if (t.feat === 'portal' || t.portal) portals.push({ t, closed: false, assault: false, quiet: false });
    const nd0 = t.node;
    if (nd0 && RES[nd0.kind]) nodes.set(t.q + ',' + t.r, { q: t.q, r: t.r, x: t.x, z: t.z, kind: nd0.kind, amount: Number.isFinite(nd0.amount) ? nd0.amount : 42 });
  }
  // Fallback rim portals if this seed stores portals on W.portals or W.ents
  if (!portals.length && Array.isArray(W.portals)) {
    for (const p of W.portals) { const t = p.t || p; if (t && Number.isFinite(t.x)) portals.push({ t, closed: false, assault: false, quiet: false }); }
  }
  if (!portals.length) {
    // Pick 4 walkable rim tiles in N/E/S/W quadrants so wave spawning always works cleanly
    const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    for (const [dx, dz] of dirs) {
      let best = null, bd = -1;
      for (const t of W.tiles) {
        if (!isWalkable(t)) continue;
        const sc = t.x * dx + t.z * dz;
        if (sc > bd) { bd = sc; best = t; }
      }
      if (best) portals.push({ t: best, closed: false, assault: false, quiet: false });
    }
  }

  // World-bus replay log so late joiners and reconnectors reconstruct buildings, stock, and perks
  const worldLog = [];
  const logKeys = new Map();
  const emitWorld = (k, d, keep = true, key = null) => {
    if (keep) {
      if (key && logKeys.has(key)) worldLog[logKeys.get(key)] = [k, d, key];
      else { if (key) logKeys.set(key, worldLog.length); worldLog.push([k, d, key]); }
    }
    onWorldEvent?.({ t: 'w', k, d, kp: keep ? 1 : 0, key });
  };

  // Structures: structs[0] is the Command Post once placed & built; structs[1..] are walls & towers
  let post = null; // { q, r, x, z, hp, max, rad: 1.4, built: false, dead: false, lvl: 1 }
  const builds = []; // { id, type, def, q, r, x, z, hp, max, rad, lvl, built: true, cd: 0 }
  let nextBuildId = 1;
  const structs = [];
  const rebuildStructs = () => {
    structs.length = 0;
    if (post && post.built && !post.dead) structs.push(post);
    for (const b of builds) if (!b.dead && b.hp > 0) structs.push(b);
  };
  const postFlow = { key: '', d: new Map(), structAt: new Map() };

  // Players (humans + AI squad fill up to R.team)
  const players = [];
  let nextAiNid = 101;
  const spawnCenter = (() => {
    let best = W.tiles[0], bd = 1e9;
    for (const t of W.tiles) {
      if (!isWalkable(t)) continue;
      const d = Math.hypot(t.x, t.z);
      if (d < bd) { bd = d; best = t; }
    }
    return best || { x: 0, z: 0 };
  })();
  const spawnSpot = (slot) => {
    const a = slot * 2.1, r = slot === 0 ? 0 : 2.2;
    const tx = spawnCenter.x + Math.cos(a) * r, tz = spawnCenter.z + Math.sin(a) * r;
    if (walkAt(tx, tz)) return [tx, tz];
    return [spawnCenter.x, spawnCenter.z];
  };
  const applyHeroLevel = (P) => {
    const meta = P.meta;
    const st = calcHeroStats({ baseHp: meta.hp, pm: P.pm, curve: meta.curve, lvl: P.H.lvl, ai: P.ai, driveOn: mods.drive > 0 });
    const ratio = P.H.max > 1 ? P.H.hp / P.H.max : 1;
    P.H.max = st.max; P.H.dmg = st.dmg; P.H.cdMul = st.cdMul;
    if (!P.H.dead) P.H.hp = Math.min(P.H.max, Math.max(1, Math.round(P.H.max * ratio)));
  };
  const makePlayer = ({ nid, name, file, ai = false }) => {
    const f = HERO_META[file] ? file : 'Knight.glb';
    const meta = HERO_META[f];
    const [x, z] = spawnSpot(players.length);
    const H = mkH();
    H.name = meta.cls; H.lvl = teamXp.lvl; H.xp = teamXp.xp; H.need = teamXp.need;
    const P = {
      nid, name: name || (meta.label + (ai ? ' · AI' : '')), file: f, meta,
      ai, remote: !ai, cov: false, ep: 0,
      x, z, ry: 0, perks: {}, pm: hm(), H,
      stats: { dmg: 0, kills: 0, heals: 0, taken: 0, deaths: 0, rev: 0 },
      targetId: 0, flow: { key: '', d: new Map(), t: 0 },
      tomb: null,
    };
    applyHeroLevel(P);
    P.H.hp = P.H.max;
    players.push(P);
    return P;
  };
  const preferredBots = Array.isArray(botFiles) ? botFiles.filter((f) => typeof f === 'string' && Object.hasOwn(HERO_META, f)) : [];
  for (const h of humans) makePlayer({ nid: h.nid, name: h.name, file: h.file, ai: false });
  const fillSquad = () => {
    const want = Math.max(0, R.team - players.filter((p) => !p.ai).length);
    while (players.filter((p) => p.ai).length > want) {
      const drop = players.filter((p) => p.ai && !p.cov).pop() || players.filter((p) => p.ai).pop();
      if (!drop) break;
      players.splice(players.indexOf(drop), 1);
    }
    let idx = 0;
    while (players.filter((p) => p.ai).length < want) {
      const used = new Set(players.map((p) => p.file));
      const f = preferredBots.find((x) => !used.has(x)) || AI_POOL.find((x) => !used.has(x)) || AI_POOL[idx++ % AI_POOL.length];
      makePlayer({ nid: nextAiNid++, file: f, ai: true });
    }
  };
  fillSquad();

  // Mobs, spatial hash, binary codec, events
  const mobs = [], live = [], mobById = new Map(), iterMobs = [];
  const mobGrid = createGrid(3.0);
  const binCodec = createNetCodec(MOB, MT);
  const binMobState = new Map();
  const evQueue = [];
  const timers = []; // { t, fn }
  let uid = WOOKAR_SEAT, gid = 0, keyCount = 0, baseKey = 0, wvT = 0, hsSig = '', hsT = 0, postSig = '', tickNo = 0;
  let dirtyEvent = false;

  const pushEv = (e, d, urgent = false) => {
    evQueue.push({ e, ...d });
    if (urgent && cfg.instantPush) dirtyEvent = true;
  };
  const prog = () => R.t / Math.max(1, R.len);
  const pressure = () => calcPressure(players);
  const hpMul = () => calcHpMul({ prog: prog(), lvl: teamXp.lvl, pressure: pressure(), extractCharging: !!R.extract?.charging, dmOn: !!R.dm?.on, dmRound: R.dm?.round || 0 }) * diffCfg.hp * R.adapt * tune.mobHp;
  const dmgMul = (m) => calcDmgMul(m, { prog: prog(), extractCharging: !!R.extract?.charging, dmOn: !!R.dm?.on, dmRound: R.dm?.round || 0, pressure: pressure() }) * enemyHitScale(diffCfg, R.t, R.len, tune) * tune.mobDmg;

  const addMob = (type, x, z, o = {}) => {
    const d = MOB[type]; if (!d) return null;
    const id = o.id ?? ++uid;
    const hp = Math.round((o.hp || d.hp) * (o.rawHp ? 1 : hpMul()));
    const m = {
      id, type, d, x, z, ry: o.ry || 0, hp, max: hp,
      state: o.state || 'spawn', t: 0, vx: 0, vz: 0, kx: 0, kz: 0,
      stun: 0, slow: 0, slowT: 0, hexT: 0, cdT: rand(0.2, 0.9), slamT: rand(2.5, 4.5),
      rad: d.rad, hit: false, tS: null, slamPos: null, sT: rand(0, 0.25), sC: null, sN: -1,
    };
    mobs.push(m); mobById.set(id, m);
    return m;
  };
  const retireMob = (m) => {
    const idx = mobs.indexOf(m); if (idx >= 0) mobs.splice(idx, 1);
    if (mobById.get(m.id) === m) mobById.delete(m.id);
  };

  const gainXp = (v) => {
    if (R.over) return 0;
    const amt = tune.xpMul > 0 ? Math.max(1, Math.round(v * diffCfg.xp * (R.event?.xpMul || 1) * (R.mut?.xp || 1) * tune.xpMul)) : 0;
    R.gems += amt; if (R.beamed) return 0;
    teamXp.xp += amt;
    const cap = heroCapForPost(post?.lvl || 1);
    while (teamXp.xp >= teamXp.need && teamXp.lvl < cap) {
      teamXp.xp -= teamXp.need; teamXp.lvl++; teamXp.need = needFor(teamXp.lvl, pressure());
      for (const P of players) {
        if (P.ai) { const total = Object.values(P.perks).reduce((a, b) => a + b, 0), id = AI_PERK_PLAN.find((k, i) => i >= total && (P.perks[k] || 0) < 5) || AI_PERK_PLAN.find((k) => (P.perks[k] || 0) < 5); if (id) { P.perks[id] = (P.perks[id] || 0) + 1; PERK_FX[id]?.(P.pm); if (P.cov) emitWorld('perk', { id, n: P.nid }, true); } }
        P.H.lvl = teamXp.lvl; P.H.need = teamXp.need; applyHeroLevel(P); P.H.hp = P.H.max;
      }
      pushEv('level', { lvl: teamXp.lvl }, true);
    }
    return amt;
  };

  const healHero = (target, amount, by) => {
    if (target.H.dead) return;
    const restored = Math.min(amount, target.H.max - target.H.hp);
    target.H.hp += restored;
    if (by) by.stats.heals += restored; else R.towerHeals += restored;
  };
  const killMob = (m, by) => {
    if (m.state === 'dead') return;
    m.state = 'dead'; m.hp = 0; m.t = 0;
    R.kills++;
    if (by) by.stats.kills++; else R.towerKills++;
    if (m.type === 'warlord') R.lords++;
    if (m === beast) {
      R.lords++; R.hunt.minis++; beastCleared = true;
      if (R.milestones.firstMini == null) R.milestones.firstMini = Math.round(R.t);
      emitWorld('wookarDefeated', {}, true, 'wookar-defeat');
      emitWorld('drop', { x: beastLair.x, z: beastLair.z, tier: 'mini' }, true, 'wookar-cache');
    }
    if (by && !by.H.dead) {
      if (by.pm.kh) healHero(by, by.pm.kh, by);
      if (by.meta.killHeal) healHero(by, Math.round(by.H.max * by.meta.killHeal), by);
      if (by.meta.souls && by.H.souls < 30) { by.H.souls++; healHero(by, 2, by); }
    }
    pushEv('kill', { id: m.id, by: by ? by.nid : 0 }, true);
    const gval = m.d.gems || 1;
    const gemId = ++gid;
    pushEv('gem', { id: gemId, x: r2(m.x), z: r2(m.z), v: gval, a: r2(rand(0, 6.28)), s: 2, vy: 4 });
    // Award XP smoothly on server (client animates gem pull)
    gainXp(gval);
  };

  const hurtMob = (m, amt, by, o = {}) => {
    if (!m || m.state === 'dead') return 0;
    if (m === beast && (m.state === 'return' || (m.state === 'idle' && (!by?.remote || by.ai || by.targetId !== m.id)))) return 0;
    let dmg = amt;
    if (m === beast) {
      if (m.state === 'idle') { m.state = 'chase'; pushEv('wookar', { id: m.id, cue: 'pull' }); }
      if (by && bossSquadCheck(m, players).short) dmg *= 0.42;
    }
    if (by) dmg *= tune.heroDmg * (mods.surge > 0 ? 1.35 : 1);
    if (m.hexT > 0) dmg *= 1.25;
    if (by && m.d.elite && by.pm.elite > 1) dmg *= by.pm.elite;
    if (by && m.d.elite && by.meta.vsElite) dmg *= by.meta.vsElite;
    if (by && m.slow > 0 && by.meta.vsSlow) dmg *= by.meta.vsSlow;
    if (by && !o.noCrit && rng() < (by.pm.crit + (by.meta.crit || 0))) dmg *= 1.75;
    if (o.stun) m.stun = Math.max(m.stun, o.stun);
    if (o.slow) { m.slow = o.slow; m.slowT = Math.max(m.slowT, o.slowT || 2.5); }
    if (o.hexT) m.hexT = Math.max(m.hexT, o.hexT);
    if (o.kb && by) {
      const dx = m.x - by.x, dz = m.z - by.z, l = Math.hypot(dx, dz) || 1;
      m.kx += (dx / l) * o.kb * 5; m.kz += (dz / l) * o.kb * 5;
    }
    if (o.gadget) dmg = amt;
    const dealt = Math.min(dmg, m.hp);
    m.hp -= dmg;
    if (by) { m.hitBy = by; m.hitAt = R.t; }
    if (by) by.stats.dmg += dealt; else R.towerDmg += dealt;
    if (by && by.meta.steal && !o.raw) healHero(by, dmg * by.meta.steal, by);
    if (m.hp <= 0) killMob(m, by);
    return dmg;
  };

  const hurtHero = (P, amt, force = false) => {
    const H = P.H;
    if (H.dead || H.inv > 0 || R.over || (tune.godMode && !force)) return;
    if (P.meta.dodge && rng() < P.meta.dodge) return;
    const dmg = amt * (P.meta.taken || 1) * P.pm.taken;
    P.stats.taken += Math.min(H.hp, dmg); H.hp -= dmg; R.taken += dmg;
    if (H.hp <= 0) {
      H.dead = true; H.hp = 0; H.rt = Math.min(45, 5 + 30 * Math.min(prog(), 1.5) + 3 * R.deaths) * P.pm.respawn;
      H.rtMax = H.rt; H.rk = 0; H.rezBy = null; R.deaths++; P.stats.deaths++;
      P.tomb = { x: P.x, z: P.z };
      const anyStanding = players.some((q) => !q.H.dead);
      if (!anyStanding && (!post || !post.built || post.dead)) {
        R.over = true;
        pushEv('end', { win: false, gg: 'Every hero fell before a Command Post could bring them back.', title: 'DEFEAT', r: rsum(true) }, true);
      }
    }
  };

  const hitStruct = (s, dmg) => {
    if (!s || s.dead) return;
    s.hp -= dmg;
    if (s === post) {
      s.calmT = 0;
      if (s.hp <= 0) {
        s.hp = 0; s.dead = true; rebuildStructs();
        if (R.beamed) {
          pushEv('banner', { t: 'COMMAND POST LOST', c: '#ff6a5a', s: 'Post powerups are locked. Survive while heroes stand.' }, true);
        } else if (!R.over) {
          R.over = true;
          pushEv('fall', { msg: 'The Command Post fell.', title: 'COMMAND POST DESTROYED', sub: 'The base is lost.' }, true);
          pushEv('end', { win: false, gg: 'The Command Post was destroyed.', title: 'COMMAND POST DESTROYED', r: rsum(true) }, true);
        }
      }
      return;
    }
    if (s.hp <= 0) {
      s.hp = 0; s.dead = true;
      const t = tileQR(s.q, s.r); if (t) t.solid = false;
      rebuildStructs(); buildPostFlow(W, structs, tileAt, postFlow, true);
      emitWorld('b', { type: 'dead', d: { id: s.id, salvage: false } }, true, 'bdel:' + s.id);
    }
  };

  // Wave Director
  // lanes persist between waves (nearest open portals first, +1 every 2 waves); calmUntil = end of the post-wave build window
  const WV = { n: 0, at: firstWaveAt(R.len), lanes: [], quiet: null, left: 0, acc: 0, k: 0, sealed: 0, calmUntil: 0, streaming: false };
  const laneDist = (p) => { const b = post && !post.dead ? post : { x: 0, z: 0 }; const fd = postFlow.d.size ? postFlow.d.get(p.t.q + ',' + p.t.r) : null; return Number.isFinite(fd) ? fd * 2 : Math.hypot(p.t.x - b.x, p.t.z - b.z) * 1.3; };
  const dir = { next: 2.0, n: 0, lord: Math.round(R.len * 0.55) };
  const openPortals = () => portals.filter((p) => !p.closed);
  const waveHud = () => {
    if (!WV.n && R.t < WV.at) return `Wave 1 in ${fmt(WV.at - R.t)}`;
    const from = WV.lanes.map((p) => compass(p.t.x, p.t.z)).join('+');
    const q = WV.quiet ? ` · quiet ${compass(WV.quiet.t.x, WV.quiet.t.z)}` : '';
    return `Wave ${WV.n} · ${from}${q} · next ${fmt(Math.max(0, WV.at - R.t))}`;
  };
  const spawnAtPortal = (p, type, o = {}) => {
    let sx = p.t.x, sz = p.t.z;
    for (let tries = 0; tries < 6; tries++) {
      const a = rand(0, 6.283), r = rand(1.2, 4.8);
      const cx0 = p.t.x + Math.cos(a) * r, cz0 = p.t.z + Math.sin(a) * r, tt = tileAt(cx0, cz0);
      // the portal hex or a neighbour legally steppable from it, on the Command Post flow (never behind the portal on a cut-off spit / islet)
      if (mobCanStand(W, p.t.x, p.t.z, cx0, cz0) && (!postFlow.d.size || postFlow.d.has(tt.q + ',' + tt.r))) { sx = cx0; sz = cz0; break; }
    }
    return addMob(type, sx, sz, { ...o, ry: ang(-sx, -sz) });
  };
  const startWave = (P) => {
    const n = ++WV.n;
    WV.lanes = pickLanes(P, WV.lanes, Math.min(P.length, laneCountFor(n, WV.sealed, players.length)), laneDist);
    WV.quiet = null;
    for (const p of P) { p.assault = WV.lanes.includes(p); p.quiet = false; }
    const avgHp = players.reduce((s, q) => s + (q.H.dead ? 0 : q.H.hp / Math.max(1, q.H.max)), 0) / Math.max(1, players.length);
    const postHp = post ? post.hp / Math.max(1, post.max) : 1;
    R.adapt = calcAdaptiveMul({ avgHeroHpRatio: avgHp, postHpRatio: postHp, recentDeaths: Math.min(4, R.deaths), killRate: R.kills / Math.max(15, R.t) });
    const spec = waveSpec(n, pressure());
    R.mut = pickWaveMutator(n, R.lastMut, rng, spec.forceMutator);
    if (R.mut) R.lastMut = R.mut.id;
    const vol = spawnVolume(R.t, R.len, tune);
    WV.left = vol > 0 ? Math.max(4, Math.round(waveMobCount(n, pressure()) * spec.countMul * diffCfg.count * (R.mut?.count || 1) * R.adapt * waveVolume(R.t, R.len, tune))) : 0; WV.acc = 0; WV.k = 0; WV.at = R.t + waveGapFor(R.len); WV.streaming = WV.left > 0; WV.rateMul = spec.rateMul; WV.mercy = !mercyArmed(n, WV.mercyWave, post?.built && !post.dead ? post.hp / post.max : 1);
    const names = laneLabels(WV.lanes, (p) => compass(p.t.x - (post?.x || 0), p.t.z - (post?.z || 0)));
    const lordLanes = [];
    for (let i = 0; i < spec.lords && vol > 0 && WV.lanes.length; i++) { const p = WV.lanes[i % WV.lanes.length]; if (spawnAtPortal(p, 'warlord', { hp: warlordHp(R.lords, pressure()) })) lordLanes.push(names.get(p)); }
    const from = WV.lanes.map((p) => names.get(p)).join(' + ');
    const mTag = R.mut ? `${R.mut.ico} ${R.mut.label} · ` : '';
    const sub = `${mTag}${lordLanes.length ? `Warlord${lordLanes.length > 1 ? 's' : ''} on ${lordLanes.join(' + ')}! ` : ''}Lanes: ${from}`;
    pushEv('banner', { t: spec.siege ? `SIEGE · WAVE ${n}` : `WAVE ${n}`, c: spec.siege ? '#ff4a3a' : lordLanes.length ? '#ffb83a' : (R.mut?.col || '#ff8a5a'), s: sub }, true);
  };

  const tickIslandEvent = (dt, P) => {
    if (R.over) return;
    if (R.event) { if ((R.event.left -= dt) <= 0) R.event = null; return; }
    if (R.t < R.nextEvAt) return;
    const ev = pickIslandEvent(R.lastEv, rng);
    R.lastEv = ev.id; R.nextEvAt = R.t + (R.len <= 300 ? 58 : 155 + rng() * 55);
    R.event = { ...ev, left: ev.dur };
    let sub = ev.sub;
    if (ev.grantsRelic) {
      const rel = RELIC_BLESSINGS[Math.floor(rng() * RELIC_BLESSINGS.length)];
      rel.apply(mods); sub = `${rel.ico} ${rel.name} — ${rel.desc}`;
    }
    if (ev.windfall) pay(ev.windfall, 1);
    if (ev.spawnTitan && P.length) spawnAtPortal(P[dir.n++ % P.length], 'warlord', { hp: Math.round(MOB.warlord.hp * 1.45) });
    pushEv('banner', { t: `${ev.ico} ${ev.title}`, c: ev.col, s: sub }, true);
  };

  const direct = (dt) => {
    if (R.over) return;
    // Host "Pause spawns": hold every spawn source and freeze the wave/event clocks (the fight itself keeps running)
    if (tune.paused) { WV.at += dt; R.nextEvAt += dt; return; }
    const P = openPortals(); if (!P.length) return;
    tickIslandEvent(dt, P);
    if (R.t >= WV.at) startWave(P);
    const vol = spawnVolume(R.t, R.len, tune);
    const evSpawn = R.event?.spawnMul || 1;
    const portalFactor = portals.length ? (0.28 + 0.72 * (P.length / portals.length)) : 1;
    const cap = Math.round(waveCrowdCap(prog(), pressure()) * evSpawn * portalFactor * Math.max(0.35, vol) * diffVol);
    let crowdN = 0;
    for (let i = 0; i < live.length; i++) if (!live[i].d.elite) crowdN++;
    if (WV.left > 0 && WV.lanes.length && crowdN < cap) {
      WV.acc += dt * waveStreamRate(WV.n, pressure()) * (WV.rateMul || 1) * evSpawn * portalFactor * Math.max(0.3, waveVolume(R.t, R.len, tune));
      while (WV.acc >= 1 && WV.left > 0 && crowdN < cap) {
        WV.acc--; WV.left--; crowdN++;
        const m = spawnAtPortal(WV.lanes[WV.k++ % WV.lanes.length], pickMobType(prog(), rng));
        if (m && R.mut) { m.hp = m.max = Math.max(1, Math.round(m.max * R.mut.hp)); m.d = { ...m.d, sp: m.d.sp * R.mut.sp * (R.event?.spMul || 1), cd: m.d.cd * R.mut.cd }; }
      }
    }
    // the wave's stream just ended: announced calm build window (no perimeter trickle), never running into the next wave
    if (WV.streaming && WV.left <= 0) {
      WV.streaming = false; WV.calmUntil = Math.min(WV.at - 2, R.t + BUILD_WINDOW);
      if (isSiegeWave(WV.n + 1)) pushEv('banner', { t: `SIEGE WAVE ${WV.n + 1} NEXT`, c: '#ff4a3a', s: `Fortify the lanes · ${Math.round(WV.at - R.t)}s` }, true);
    }
    if (!WV.mercy && post?.built && !post.dead && post.hp < post.max * MERCY.below) { WV.mercy = true; WV.mercyWave = WV.n; WV.left = Math.floor(WV.left * MERCY.streamMul); WV.holdUntil = R.t + MERCY.holdSec; }
    if (R.t < WV.calmUntil || R.t < (WV.holdUntil || 0)) return;
    dir.next -= dt;
    if (dir.next <= 0) {
      const rate = trickleRate(prog(), pressure()) * portalFactor * vol * diffVol, n = trickleBatch(pressure());
      dir.next = rate > 0 ? (n / rate) * rand(0.8, 1.1) : 1;
      if (rate > 0 && crowdN < cap * 0.92) {
        const open = P.filter((p) => p !== WV.quiet);
        const pp = open.length ? open : P;
        const p = pp[dir.n++ % pp.length];
        for (let i = 0; i < n && crowdN < cap; i++) { spawnAtPortal(p, pickMobType(prog(), rng)); crowdN++; }
      }
    }
  };

  // Hero combat (basic attacks + Q/E/R abilities)
  let focusCaller = null;
  const focusFor = (P) => {
    if (!P.ai || !focusCaller?.remote || focusCaller.H.dead) return null;
    const m = mobById.get(focusCaller.targetId);
    return m && m.state !== 'dead' && m.state !== 'spawn' ? m : null;
  };
  const bestTargetFor = (P, range) => {
    const focus = focusFor(P), want = focus || (P.targetId ? mobById.get(P.targetId) : null);
    if (want && want.state !== 'dead' && want.state !== 'spawn' && dist(P.x, P.z, want.x, want.z) <= range + want.rad + 1.5) return want;
    if (focus) return null;
    let best = null, bestSc = -1e9;
    mobGrid.query(P.x, P.z, range + 1.5, (m) => {
      if (m.state === 'dead' || m.state === 'spawn' || (m === beast && (m.state === 'idle' || m.state === 'return'))) return;
      const d = dist(m.x, m.z, P.x, P.z);
      if (d > range + m.rad + 1.5) return;
      // Always peel enemies threatening the Command Post or Warlords first (just like a human defender)
      const nearPost = post && !post.dead && dist(m.x, m.z, post.x, post.z) < 6.5;
      const sc = (nearPost ? 25 : 0) + (m.d.elite ? 10 : 0) - d;
      if (sc > bestSc) { bestSc = sc; best = m; }
    });
    return best;
  };
  const castAbility = (P, slot) => {
    const H = P.H;
    if (H.dead || R.over || slot < 0 || slot > 2 || H.cds[slot] > 0) return false;
    const ab = abilityFor(P, slot); if (!ab) return false;
    const tg = ab.free ? null : bestTargetFor(P, ab.rng || 8);
    if (!ab.free && !ab.self && !tg) return false;
    const cdMul = H.cdMul * (P.meta.abCd?.[slot] || 1) * (1 - 0.06 * (P.pm.ab[slot] - 1));
    H.cds[slot] = ab.cd * cdMul * tune.heroCd;
    const rankMul = abRankFor(P.pm, slot) * (H.buff > 0 ? 1.3 : 1);
    const dmg = (ab.dmg || 0) * H.dmg * rankMul;
    const cx = tg && !ab.self ? tg.x : P.x, cz = tg && !ab.self ? tg.z : P.z;
    if (ab.heal) healHero(P, Math.round(H.max * ab.heal), P);
    if (ab.buff) H.buff = Math.max(H.buff, ab.buff);
    if (ab.inv) H.inv = Math.max(H.inv, ab.inv);
    if (ab.dash) {
      const dx = Math.sin(P.ry), dz = Math.cos(P.ry);
      for (let s = ab.dash; s >= 0.5; s -= 0.5) {
        if (walkAt(P.x + dx * s, P.z + dz * s)) { P.x += dx * s; P.z += dz * s; P.ep++; break; }
      }
    }
    const applyHit = (scale = 1) => {
      if (!ab.aoe || !dmg) return;
      let hits = 0, dealt = 0;
      mobGrid.query(cx, cz, ab.aoe, (m) => {
        if (ab.cap && hits >= ab.cap) return;
        if (m.state !== 'dead' && dist(m.x, m.z, cx, cz) <= ab.aoe + m.rad) {
          hits++;
          dealt += hurtMob(m, dmg * scale, P, { stun: ab.stun, slow: ab.slow, slowT: ab.slowT, kb: ab.kb });
        }
      });
      if (ab.drain && dealt > 0) healHero(P, Math.min(Math.round(H.max * 0.24), Math.max(2, Math.round(dealt * ab.drain))), P);
    };
    applyHit(1);
    if (P.pm.up[slot]) timers.push({ t: 0.8, fn: () => applyHit(ECHO_POW) });
    pushEv('cast', { n: P.nid, i: slot, tg: tg ? tg.id : 0 }, true);
    return true;
  };

  const explored = new Uint8Array(W.tiles.length), viewpoints = new Set();
  let openingOrders = new Map(), nextOpeningPlan = 0;
  const planOpening = () => {
    if (R.over || R.t < nextOpeningPlan) return;
    nextOpeningPlan = R.t + 0.6;
    for (const p of players) {
      if (p.H.dead) continue;
      if (!p.ai) p.moving = R.t - (p.movedAt ?? -1) < 0.5;
      const t = tileAt(p.x, p.z);
      if (t && !viewpoints.has(t)) { viewpoints.add(t); markVisibleHexes(W, t.q, t.r, HERO_SIGHT, explored); }
    }
    if (post?.built || !players.some((p) => p.ai && !p.H.dead)) return;
    const knownNodes = post ? [...nodes.values()].filter((nd) => nd.amount > 0 && explored[tileQR(nd.q, nd.r)?.i]).map((nd) => ({ t: tileQR(nd.q, nd.r), node: nd })) : [];
    const needKinds = post ? ['wood', 'stone'].filter((k) => (stock[k] || 0) < (k === 'wood' ? 10 : 5)) : [];
    openingOrders = planCoopHivemind({
      players, live, structs, W, posOf: (p) => p, openingSite: post,
      nodes: knownNodes, needKinds,
      chests: chestTiles.filter((t) => explored[t.i] && !openedChests.has(t)),
      isKnown: (x, z) => !!explored[tileAt(x, z)?.i], awakeM: (m) => m.state !== 'spawn' && m.state !== 'idle',
      permissions: { hunt: botHunt, harvest: !!post && !post.built, build: true },
    });
  };
  const followOpeningOrder = (P, order, step, dt) => {
    // If carrying a resource load for the Command Post site, deliver it first
    if (P.carry && post && !post.built) {
      P.status = `Delivering ${RES[P.carry.kind]?.name || P.carry.kind}`;
      const dPost = dist(P.x, P.z, post.x, post.z);
      if (dPost <= 2.4) {
        stock[P.carry.kind] = (stock[P.carry.kind] || 0) + P.carry.n;
        emitWorld('stock', { ...stock }, true, 'stock');
        P.carry = null; nextOpeningPlan = 0;
        return;
      }
      const pt = tileQR(post.q, post.r);
      if (pt) {
        if (P.openingFlow?.tile !== pt) P.openingFlow = { tile: pt, d: floodFrom(W, pt) };
        const [dx, dz] = stepTowardTile(W, P.openingFlow, tileAt, P, post.x, post.z);
        if (moveMobOnTerrain(W, P, dx, dz, Math.min(dPost, step))) P.ry = ang(dx, dz);
      }
      return;
    }
    if (order.kind === 'gather' && order.node?.node?.amount > 0 && post && !post.built) {
      const nd = order.node.node, t = order.node.t;
      const d = dist(P.x, P.z, t.x, t.z);
      if (d <= 2.1) {
        P.status = nd.kind === 'wood' ? 'Chopping Wood' : `Mining ${RES[nd.kind]?.name || nd.kind}`;
        P.gatherT = (P.gatherT || 0) + dt;
        if (P.gatherT >= 2.8) {
          P.gatherT = 0;
          const got = Math.min(nd.amount, 6);
          nd.amount = Math.max(0, nd.amount - got);
          emitWorld('node', { q: nd.q, r: nd.r, a: nd.amount }, true, `node:${nd.q},${nd.r}`);
          if (got > 0) P.carry = { kind: nd.kind, n: got };
        }
        return;
      }
      P.gatherT = 0;
      P.status = `Heading to ${RES[nd.kind]?.name || nd.kind}`;
      if (P.openingFlow?.tile !== t) P.openingFlow = { tile: t, d: floodFrom(W, t) };
      const [dx, dz] = stepTowardTile(W, P.openingFlow, tileAt, P, t.x, t.z);
      if (moveMobOnTerrain(W, P, dx, dz, Math.min(d, step))) P.ry = ang(dx, dz);
      return;
    }
    const d = dist(P.x, P.z, order.x, order.z);
    if (order.kind === 'chest' && d < CHEST_REACH) {
      openSupplyChest(P, order.target); nextOpeningPlan = 0;
    } else if (d > (order.kind === 'escort' ? 3.5 : 1)) {
      const t = tileAt(order.x, order.z); if (!t) return;
      if (P.openingFlow?.tile !== t) P.openingFlow = { tile: t, d: floodFrom(W, t) };
      const [dx, dz] = stepTowardTile(W, P.openingFlow, tileAt, P, order.x, order.z);
      if (moveMobOnTerrain(W, P, dx, dz, Math.min(d, step))) P.ry = ang(dx, dz);
    }
  };
  const stepHero = (P, dt) => {
    const H = P.H;
    for (let i = 0; i < 3; i++) if (H.cds[i] > 0) H.cds[i] = Math.max(0, H.cds[i] - dt);
    if (H.inv > 0) H.inv = Math.max(0, H.inv - dt);
    if (H.buff > 0) H.buff = Math.max(0, H.buff - dt);
    if (H.atkCd > 0) H.atkCd = Math.max(0, H.atkCd - dt);
    if (H.dead) {
      P.status = 'Fallen';
      // Teammate standing by tomb revives faster
      const rescuer = players.find((o) => o !== P && !o.H.dead && dist(o.x, o.z, P.x, P.z) < 2.8);
      if (rescuer) {
        H.rezBy = rescuer; H.rk = (H.rk || 0) + (dt / 3.2) * rescuer.pm.rez;
        if (H.rk >= 1) { rescuer.stats.rev++; H.dead = false; H.hp = Math.max(1, Math.round(H.max * 0.45)); H.inv = 2.5; H.rt = 0; H.rk = 0; H.rezBy = null; P.tomb = null; }
      } else {
        H.rezBy = null; H.rk = 0;
        if (post && post.built && !post.dead) {
          H.rt -= dt;
          if (H.rt <= 0) { H.dead = false; H.hp = H.max; H.inv = 3; P.x = post.x + 1.5; P.z = post.z; P.ep++; P.tomb = null; }
        }
      }
      return;
    }
    if (P.meta.regen) healHero(P, H.max * P.meta.regen * dt, P);
    if (P.seal) return;
    // AI movement (bots & covered disconnected humans)
    if (P.ai) {
      const sealer = players.find((hero) => hero.seal && !hero.H.dead);
      if (sealer && dist(P.x, P.z, sealer.x, sealer.z) > 6) {
        P.status = 'Guarding portal';
        const [dx, dz] = stepTowardTile(W, sealer.flow, tileAt, P, sealer.x, sealer.z, () => false);
        moveMobOnTerrain(W, P, dx, dz, 4.6 * (P.meta.spd || 1) * P.pm.spd * dt);
        P.ry = ang(dx, dz);
        return;
      }
      const order = !R.over && !post?.built && !sealer && openingOrders.get(P);
      const focusTgt = focusFor(P);
      const tgt = focusTgt || bestTargetFor(P, order && order.kind !== 'defend' ? Math.max(5, P.meta.rng) : 22);
      const sp = 4.6 * (P.meta.spd || 1) * P.pm.spd;
      if (tgt) {
        P.status = tgt.d?.boss ? 'Fighting Raid Boss' : tgt.d?.elite ? 'Fighting Mini-Boss' : focusTgt ? 'Focusing target' : 'Fighting enemies';
        const d = dist(P.x, P.z, tgt.x, tgt.z), want = P.meta.rng > 4 ? P.meta.rng * 0.72 : 1.3;
        const dx = tgt.x - P.x, dz = tgt.z - P.z, l = Math.hypot(dx, dz) || 1;
        P.ry = ang(dx, dz);
        const dirSign = d > want + 0.4 ? 1 : (d < want - 1.2 && P.meta.rng > 4) ? -1 : 0;
        if (dirSign) {
          const nx = P.x + (dx / l) * dirSign * sp * dt, nz = P.z + (dz / l) * dirSign * sp * dt;
          if (walkAt(nx, nz)) { P.x = nx; P.z = nz; }
        }
        // Smart AI ability casts (the browser kits' smart() rules: AoE only into a pack, heals when hurt, big ultimates on elites)
        // pack counting is a grid scan per ability: think about casts 4x per second, not every 120 Hz tick
        P.castT = (P.castT || 0) - dt;
        const think = P.castT <= 0; if (think) P.castT = 0.25;
        for (let i = 0; think && i < 3; i++) {
          const ab = abilityFor(P, i); if (!ab || H.cds[i] > 0) continue;
          if (ab.aiHeal != null) { if (H.hp < H.max * ab.aiHeal) { castAbility(P, i); break; } continue; }
          if (!ab.aiCast) continue;
          const cxp = ab.self ? P.x : tgt.x, czp = ab.self ? P.z : tgt.z;
          if (!ab.self && d > (ab.rng || 8) + 0.5) continue;
          let n = 0; mobGrid.query(cxp, czp, ab.aoe, (m) => { if (m.state !== 'dead' && dist(m.x, m.z, cxp, czp) <= ab.aoe) n++; });
          if (n >= ab.aiCast || (tgt.d.elite && !ab.self)) { castAbility(P, i); break; }
        }
      } else if (order || (P.carry && post && !post.built)) {
        P.status = order?.label || (order?.kind === 'chest' ? 'Claiming chest' : order?.kind === 'escort' ? 'Escorting hero' : 'Scouting frontier');
        followOpeningOrder(P, order || { kind: 'escort', x: post.x, z: post.z }, sp * dt, dt);
      } else if (!sealer && post && post.built && dist(P.x, P.z, post.x, post.z) > 6) {
        P.carry = null; P.gatherT = 0;
        P.status = 'Returning to base';
        const [dx, dz] = stepTowardTile(W, postFlow, tileAt, P, post.x, post.z);
        if (moveMobOnTerrain(W, P, dx, dz, sp * dt)) P.ry = ang(dx, dz);
      } else {
        P.status = sealer ? 'Guarding portal' : post?.built ? 'Guarding Command Post' : 'Patrolling';
      }
    }
    // Auto basic attack
    if (H.atkCd <= 0) {
      const tg = bestTargetFor(P, P.meta.rng);
      if (tg) {
        const lust = P.meta.lust ? 1 - 0.35 * (1 - H.hp / Math.max(1, H.max)) : 1;
        const souls = P.meta.souls ? 1 + 0.015 * H.souls : 1;
        H.atkCd = P.meta.basicCd * H.cdMul * lust;
        const dmg = P.meta.basicDmg * H.dmg * souls * (H.buff > 0 ? 1.3 : 1);
        if (P.meta.rng < 3) {
          const dx = tg.x - P.x, dz = tg.z - P.z, l = Math.hypot(dx, dz) || 1; let hits = 0;
          mobGrid.query(P.x, P.z, P.meta.rng + 1, (m) => {
            if (hits >= 5 || m.state === 'dead' || m.state === 'spawn') return;
            const mx = m.x - P.x, mz = m.z - P.z, md = Math.hypot(mx, mz) || 1;
            if (md <= P.meta.rng + m.rad + 0.35 && (mx * dx + mz * dz) / (md * l) >= 0.35) { hits++; hurtMob(m, dmg, P); }
          });
          if (!hits) hurtMob(tg, dmg, P);
        } else hurtMob(tg, dmg, P);
        pushEv('cast', { n: P.nid, i: -1, tg: tg.id }, false);
      }
    }
  };

  // Towers + Command Post Garrison firing via O(1) spatial hash (handles 200+ towers + 1,000+ mobs in <1 ms!)
  const stepTowers = (dt) => {
    if (post && post.built && !post.dead) {
      post.gCd = (post.gCd || 0) - dt;
      if (post.gCd <= 0) {
        let best = null, bd = 8.5 * 8.5;
        mobGrid.query(post.x, post.z, 8.5, (m) => {
          if (m.state === 'dead' || m.state === 'spawn') return;
          const d2 = (m.x - post.x) ** 2 + (m.z - post.z) ** 2;
          if (d2 < bd) { bd = d2; best = m; }
        });
        if (best) {
          post.gCd = 1.05;
          hurtMob(best, 14 * LVL_DMG[(post.lvl || 1) - 1] * mods.towerDmg, null, { raw: true, noCrit: true });
        } else post.gCd = 0.25;
      }
    }
    for (let i = 0; i < builds.length; i++) {
      const b = builds[i];
      if (b.dead || !b.def.range) continue;
      b.cd -= dt * mods.towerRate * b.def.rate * (mods.drive > 0 ? 2 : 1);
      if (b.cd > 0) continue;
      const rng = b.def.range + mods.towerRange;
      if (b.def.heal) {
        b.cd = 1.0;
        for (const P of players) if (dist(P.x, P.z, b.x, b.z) <= rng) healHero(P, P.H.max * 0.06, null);
        for (const O of builds) if (!O.dead && O.hp < O.max && dist(O.x, O.z, b.x, b.z) <= rng) O.hp = Math.min(O.max, O.hp + O.max * 0.03);
        if (post?.built && !post.dead && post.hp < post.max && dist(post.x, post.z, b.x, b.z) <= rng) post.hp = Math.min(post.max, post.hp + post.max * 0.006);
        continue;
      }
      let best = null, bd = rng * rng;
      mobGrid.query(b.x, b.z, rng, (m) => {
        if (m.state === 'dead' || m.state === 'spawn') return;
        const d2 = (m.x - b.x) ** 2 + (m.z - b.z) ** 2;
        if (d2 < bd) { bd = d2; best = m; }
      });
      if (!best) { b.cd = 0.15; continue; }
      b.cd = 1.0;
      const dmg = b.def.dmg * LVL_DMG[(b.lvl || 1) - 1] * mods.towerDmg;
      if (b.def.chain) {
        let hits = 0;
        mobGrid.query(best.x, best.z, 5.8, (m) => {
          if (hits < b.def.chain && m.state !== 'dead') {
            hurtMob(m, dmg * (m.d?.elite ? 1.35 : 1) * Math.pow(0.84, hits++), null, { raw: true, noCrit: true });
          }
        });
      } else if (b.def.aoe) {
        mobGrid.query(best.x, best.z, b.def.aoe, (m) => {
          if (m.state !== 'dead' && dist(m.x, m.z, best.x, best.z) <= b.def.aoe + m.rad) {
            hurtMob(m, dmg, null, { raw: true, noCrit: true, slow: b.def.slow, slowT: b.def.slowT });
          }
        });
      } else {
        hurtMob(best, dmg, null, { raw: true, noCrit: true });
      }
    }
  };

  // Island-wide floods are the server's most expensive call: share them between heroes on the same tile (1 s TTL),
  // keep a moving hero's flow at least 0.3 s, and cap fresh floods per tick so 8 sprinting heroes never stall a tick.
  const flowCache = new Map();
  let floodBudget = 0;
  const refreshHeroFlow = (P, dt) => {
    P.flow.t += dt;
    const h = tileAt(P.x, P.z); if (!h) return;
    const k = h.q + ',' + h.r;
    if (k === P.flow.key && P.flow.t < 1.0) return;
    const has = P.flow.key !== '';
    if (has && P.flow.t < 0.3) return;
    let c = flowCache.get(k);
    if (!c || R.t - c.t >= 1.0) {
      if (has && floodBudget <= 0) return;
      floodBudget--;
      c = { d: floodFrom(W, h), t: R.t };
      flowCache.delete(k); flowCache.set(k, c);
      if (flowCache.size > 48) flowCache.delete(flowCache.keys().next().value);
    }
    P.flow.key = k; P.flow.t = 0; P.flow.d = c.d;
  };

  const stepMob = (m, dt) => {
    const d = m.d;
    m.cdT -= dt; m.slamT -= dt;
    if (m.slowT > 0) { m.slowT -= dt; if (m.slowT <= 0) m.slow = 0; }
    if (m.hexT > 0) m.hexT = Math.max(0, m.hexT - dt);
    if (m.state === 'dead') { m.t += dt; if (m.t > 1.5) retireMob(m); return; }
    if (m.state === 'spawn') { m.t += dt; if (m.t > 1.2) m.state = 'chase'; return; }
    if (m.kx || m.kz) {
      const k = Math.hypot(m.kx, m.kz);
      if (k > 0.05) {
        const nx = m.x + (m.kx / k) * k * dt, nz = m.z + (m.kz / k) * k * dt;
        if (mobCanStand(W, m.x, m.z, nx, nz)) { m.x = nx; m.z = nz; }
        m.kx *= Math.exp(-7 * dt); m.kz *= Math.exp(-7 * dt);
      } else m.kx = m.kz = 0;
    }
    if (m.stun > 0) { m.stun -= dt; return; }
    // Pick closest living hero
    let targetP = players[0], dh = 1e9;
    for (let i = 0; i < players.length; i++) {
      const P = players[i]; if (P.H.dead) continue;
      const dd = dist(m.x, m.z, P.x, P.z);
      if (dd < dh) { dh = dd; targetP = P; }
    }
    if (m === beast) {
      if (m.state === 'idle') {
        if (!players.some((p) => !p.ai && !p.H.dead && dist(m.x, m.z, p.x, p.z) < 3.4)) return;
        m.state = 'chase'; pushEv('wookar', { id: m.id, cue: 'pull' }, true);
      }
      if (dh > d.leash + 2 || dist(m.x, m.z, beastLair.x, beastLair.z) > d.leash) m.state = 'return';
      if (m.state === 'return') {
        m.kit = null; m.hp = Math.min(m.max, m.hp + m.max * 0.2 * dt);
        const home = m.homeFlow ||= { d: floodFrom(W, beastLair) };
        const [dx, dz] = stepTowardTile(W, home, tileAt, m, beastLair.x, beastLair.z);
        moveMobOnTerrain(W, m, dx, dz, d.sp * 1.4 * dt);
        if (dist(m.x, m.z, beastLair.x, beastLair.z) < 0.45) { m.state = 'idle'; m.hp = m.max; }
        return;
      }
      if (!stepWookar(m, dt, targetP, players, (p) => p,
        (dx, dz, step) => moveMobOnTerrain(W, m, dx, dz, step), (p, damage) => hurtHero(p, damage * dmgMul(m)),
        (cue, c) => {
          pushEv('wookar', { id: m.id, cue, x: c.x, z: c.z, tx: c.tx, tz: c.tz, a: c.a }, true);
          if (cue === 'fury') for (const offset of [-1, 1]) addMob('rogue', m.x + offset, m.z);
        })) {
        const [dx, dz] = stepTowardTile(W, targetP.flow, tileAt, m, targetP.x, targetP.z);
        moveMobOnTerrain(W, m, dx, dz, d.sp * dt); m.ry = ang(dx, dz);
      }
      return;
    }
    if (m.state === 'atk') {
      m.t += dt;
      if (!m.hit && m.t > (d.ranged ? 0.55 : 0.4)) {
        m.hit = true;
        const dmg = d.dmg * dmgMul(m);
        if (m.tS && !m.tS.dead) hitStruct(m.tS, m.tS === post ? capPostHit(post, dmg, R.t, post.max) : dmg); // siege armour (mob hits only)
        else if (targetP && !targetP.H.dead && dist(m.x, m.z, targetP.x, targetP.z) <= d.rng + 1.0) hurtHero(targetP, dmg);
      }
      if (m.t > 0.9) { m.state = 'chase'; m.cdT = d.cd * rand(0.9, 1.15); m.tS = null; }
      return;
    }
    if (m.state === 'slam') {
      m.t += dt;
      if (!m.hit && m.t >= d.slam.wind) {
        m.hit = true;
        const [sx, sz] = m.slamPos;
        for (const Q of players) if (!Q.H.dead && dist(Q.x, Q.z, sx, sz) < d.slam.r + 0.3) hurtHero(Q, d.slam.dmg * dmgMul(m));
      }
      if (m.t > d.slam.wind + 0.5) { m.state = 'chase'; m.slamT = d.slam.cd * rand(0.9, 1.2); m.cdT = 0.8; }
      return;
    }
    // Phase 4 tiered mob AI: far-away mobs (>20u from all heroes & not attacking a structure) update pathing & separation every 3rd tick
    if (dh > 20 && m.state === 'chase' && !m.tS) {
      if (((tickNo + m.id) % 3) !== 0) return;
      dt *= 3;
    }
    // Castle Siege Targeting "engage in path" (parity with the browser client, rules in combat-rules mobEngagesHero):
    // wave mobs march on the Command Post, fight a hero within 6u (8u near the post) or whoever hit them in the last 2s (<= 10u),
    // and leash back to the post flow once that hero is > 12u away. Elites only turn for a hero right on top of them.
    let tS = null, breachTile = null;
    const postUp = post && post.built && !post.dead;
    if (postUp && !d.elite && m.hitBy && !m.hitBy.H.dead && R.t - (m.hitAt || -99) <= AGGRO.tauntSec) {
      const td = dist(m.x, m.z, m.hitBy.x, m.hitBy.z);
      if (td <= AGGRO.taunt) { targetP = m.hitBy; dh = td; }
    }
    if (postUp && m.engP && !m.engP.H.dead && m.engP !== targetP) { const ed = dist(m.x, m.z, m.engP.x, m.engP.z); if (ed <= AGGRO.leash) { targetP = m.engP; dh = ed; } }
    const heroNearPost = postUp && targetP && !targetP.H.dead && dist(targetP.x, targetP.z, post.x, post.z) <= AGGRO.postZone;
    const pdPost = postUp ? dist(m.x, m.z, post.x, post.z) - post.rad : 1e9;
    const heroIntercept = !!targetP && !targetP.H.dead && engagesHero(!!d.elite, dh, !!heroNearPost, m.engP === targetP, m.hitBy === targetP ? dh : 1e9, m.hitBy === targetP ? R.t - (m.hitAt || -99) : 1e9, pdPost);
    m.engP = heroIntercept && postUp && !d.elite ? targetP : null;
    if (post && post.built && !post.dead && !heroIntercept) {
      if (pdPost <= d.rng + 0.28) {
        tS = post;
      } else {
        const br = nextBreachStep(W, postFlow, tileAt, m);
        if (br?.blocker) tS = br.blocker;
        else if (br?.tile) breachTile = br.tile;
        else tS = post;
      }
    }
    if (!tS && !breachTile && (!targetP || targetP.H.dead)) {
      if (post && post.built && !post.dead) tS = post; else return;
    }
    const tx = tS ? tS.x : breachTile ? breachTile.x : targetP.x;
    const tz = tS ? tS.z : breachTile ? breachTile.z : targetP.z;
    const th = tS ? dist(m.x, m.z, tx, tz) - tS.rad : dh;
    const inRange = tS ? th <= d.rng + 0.2 : !breachTile && dh <= d.rng + 0.18;
    if (!tS && !breachTile && d.slam && m.slamT <= 0 && dh < d.slam.r + 3.5) {
      m.state = 'slam'; m.t = 0; m.hit = false; m.slamPos = [targetP.x, targetP.z];
      pushEv('tele', { id: m.id, x: r2(targetP.x), z: r2(targetP.z), r: d.slam.r, w: d.slam.wind }, true);
      return;
    }
    if (inRange && m.cdT <= 0) {
      m.state = 'atk'; m.t = 0; m.hit = false; m.tS = tS; m.ry = ang(tx - m.x, tz - m.z);
      if (d.ranged) pushEv('mshot', { x: m.x, z: m.z, y: (tileAt(m.x, m.z)?.y || 0) + 0.9, a: m.ry, sp: dist(m.x, m.z, tx, tz) / 0.55, life: 0.55 });
      return;
    }
    if (!inRange) {
      const sp = d.sp * (m.slow || 1) * tune.mobSpeed;
      const [dx, dz] = (post && (breachTile || tS === post))
        ? stepTowardTile(W, postFlow, tileAt, m, post.x, post.z, () => false)
        : stepTowardTile(W, targetP.flow, tileAt, m, tx, tz, () => false);
      // same step rules as the flow field (levels, bridge axis) with glide + wedge release: the bare walkAt test let mobs drop off cliff
      // lips onto ledges the flow never routes through, and its x/z fallbacks "moved" ~0 along walls
      moveMobOnTerrain(W, m, dx, dz, sp * dt);
      flowWatchdog(W, (post && (breachTile || tS === post)) ? postFlow : targetP.flow, m, dt, walkAt);
      m.ry = ang(dx, dz);
    }
    // O(1) spatial separation
    let sep = 0;
    mobGrid.query(m.x, m.z, m.rad + 0.85, (o) => {
      if (o === m || sep >= 5) return;
      const dx = m.x - o.x, dz = m.z - o.z, min = m.rad + o.rad, d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-6) {
        const dd = Math.sqrt(d2), p = (min - dd) * 4 * dt;
        const nx = m.x + (dx / dd) * p, nz = m.z + (dz / dd) * p;
        if (mobCanStand(W, m.x, m.z, nx, nz)) { m.x = nx; m.z = nz; }
        sep++;
      }
    });
  };

  const step = (dt) => {
    if (!R.on) return;
    tickNo++;
    if (!R.over) R.t += dt;
    if (!beast && beastLair && !R.over && players.some((p) => !p.ai && !p.H.dead && dist(p.x, p.z, beastLair.x, beastLair.z) < 16)) {
      beast = addMob('mini', beastLair.x, beastLair.z, { id: WOOKAR_SEAT, rawHp: true, state: 'idle' });
      beast.kind = 'mini'; beast.ry = ang(-beast.x, -beast.z);
    }
    for (let i = timers.length - 1; i >= 0; i--) {
      if ((timers[i].t -= dt) <= 0) { const fn = timers[i].fn; timers.splice(i, 1); fn(); }
    }
    live.length = 0;
    for (let i = 0; i < mobs.length; i++) if (mobs[i].state !== 'dead') live.push(mobs[i]);
    mobGrid.rebuild(live);
    if (!R.over) { stepGadgets(dt); workers.step(dt, post, mobGrid); }
    floodBudget = 2;
    for (let i = 0; i < players.length; i++) refreshHeroFlow(players[i], dt);
    buildPostFlow(W, structs, tileAt, postFlow, false);
    planOpening();
    for (const P of players) {
      const s = P.seal;
      if (s) {
        if (R.over || P.H.dead || P.ai || s.portal.closed || brokeChannel(s, P.x, P.z)) endChannel(P, 'interrupted');
        else if (advanceChannel(s, dt, players.length, (type) => { if (!tune.paused && mobs.length < 2004) spawnAtPortal(s.portal, type); })) {
          const p = s.portal; endChannel(P, 'complete'); p.closed = true; R.hunt.portals++;
          if (WV.lanes.includes(p)) { WV.lanes = WV.lanes.filter((q) => q !== p); WV.sealed++; }
          emitWorld('seal', { q: p.t.q, r: p.t.r, loot: [] }, true, `seal:${p.t.q},${p.t.r}`);
        }
      }
      stepHero(P, dt);
    }
    stepTowers(dt);
    // Calm Command Post repairs itself (0.5%/s after 10s without damage, same as the browser) so isolated leaks never snowball
    if (post && post.built && !post.dead && post.hp < post.max) {
      post.calmT = (post.calmT || 0) + dt;
      post.hp = Math.min(post.max, post.hp + post.max * postRegenPct(post.calmT, R.t < WV.calmUntil) * dt);
    }
    if (!R.over || R.endless) direct(dt);
    iterMobs.length = mobs.length;
    for (let i = 0; i < mobs.length; i++) iterMobs[i] = mobs[i];
    for (let i = 0; i < iterMobs.length; i++) stepMob(iterMobs[i], dt);
  };

  const rsum = (stats) => {
    const s = { t: +R.t.toFixed(2), k: R.kills, g: R.gems, l: R.lords, d: R.deaths, ta: Math.round(R.taken), h: [R.hunt.portals, R.hunt.camps, R.hunt.chests, R.hunt.minis], len: R.len };
    if (stats) {
      s.tower = [Math.round(R.towerDmg), R.towerKills, Math.round(R.towerHeals)];
      s.heroes = players.map(({ nid, stats: p }) => [nid, Math.round(p.dmg), p.kills, Math.round(p.heals), Math.round(p.taken), p.rev, p.deaths]);
      s.ms = { ...R.milestones };
    }
    return s;
  };

  // Snapshot packaging (exact same wire format as fx-combat.js pack() + fx-net-bin.js OP_MOBS)
  const packSnapshot = () => {
    const key = --keyCount <= 0;
    if (key) keyCount = cfg.snapHz; // ~1 full keyframe per second
    const h = players.map((P) => {
      const q = P.H;
      return [P.nid, r2(P.x), r2(P.z), r2(P.ry || 0), Math.round(q.hp), q.max, q.dead ? 1 : 0, q.lvl, ...q.cds.map((c) => +c.toFixed(1)), P.ep || 0, Math.round(q.rt || 0), Math.round((q.rk || 0) * 100), q.rezBy ? q.rezBy.nid : null];
    });
    const s = { h, m: [], r: rsum(key), x: [teamXp.xp, teamXp.need, teamXp.lvl], w: waveHud(), a: live.length, mod: {} };
    if (workers.bots.length && keyCount % Math.max(1, Math.floor(cfg.snapHz / 10)) === 0) s.mod.bots = workers.snapshot();
    if (post?.built) {
      const hpR = Math.round(post.hp), sigP = `${hpR}:${post.max}:${post.dead ? 1 : 0}`;
      if (key || sigP !== postSig) { postSig = sigP; s.mod.post = [hpR, post.max, post.dead ? 1 : 0]; }
    }
    if (key && builds.length) s.mod.bd = builds.filter(b => !b.dead).map(b => [b.id, 100, Math.round(b.hp)]);
    if (--wvT <= 0) {
      wvT = 12;
      const tq = (p) => [r1(p.t.x), r1(p.t.z)];
      s.wv = [WV.n, +WV.at.toFixed(1), WV.left, WV.lanes.map(tq), WV.quiet ? tq(WV.quiet) : 0, WV.k, +dir.next.toFixed(1), dir.n, +dir.lord.toFixed(0), +WV.acc.toFixed(2), +WV.calmUntil.toFixed(1)];
    }
    const sig = players.map((P) => `${P.nid}:${P.file}:${P.name}:${P.ai ? 1 : 0}:${P.ai ? (P.status || '') : ''}`).join('|');
    if (sig !== hsSig || --hsT <= 0) {
      hsSig = sig; hsT = 40;
      s.hs = players.map((P) => ({ n: P.nid, f: P.file, nm: P.name, ai: P.ai ? 1 : 0, pk: P.perks, ...(P.ai && P.status ? { st: P.status } : {}) }));
    }
    const json = { t: 's', from: 0, s, ev: evQueue.splice(0) };
    if (key) baseKey = (baseKey + 1) & 0xffff;
    // Internet mode filters monsters to those within interestR of any human hero; Pure LAN sends everything
    let encodeList = mobs;
    if (cfg.interestR > 0) {
      const hum = players.filter((p) => !p.ai && !p.H.dead);
      if (hum.length) {
        const r2Max = cfg.interestR * cfg.interestR;
        encodeList = mobs.filter((m) => m.state === 'dead' || hum.some((p) => (m.x - p.x) ** 2 + (m.z - p.z) ** 2 <= r2Max));
      }
    }
    const bin = binCodec.encodeMobs(encodeList, key, binMobState, baseKey);
    bin[2] = 0; // sender = 0 (authoritative server)
    dirtyEvent = false;
    return { json, bin, key };
  };

  // Player & World inputs
  const byNid = (nid) => players.find((P) => P.nid === nid);
  const onPos = (nid, x, z, ry, ep) => {
    const P = byNid(nid);
    if (!P || !P.remote || P.H.dead || ep !== P.ep) return;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (Math.abs(x) > worldMax || Math.abs(z) > worldMax || !walkAt(x, z)) { P.ep++; return; }
    // Bank distance over elapsed time, not per packet. Allow a short burst for LAN jitter.
    const now = performance.now(), elapsed = P.lastPosMs === undefined ? 0 : (now - P.lastPosMs) / 1000;
    const credit = Math.min(27, (P.moveCredit ?? 5.5) + 18 * elapsed);
    const moved = Math.hypot(x - P.x, z - P.z);
    if (moved > credit) { P.ep++; return; }
    P.moveCredit = credit - moved;
    P.lastPosMs = now;
    if (moved > 0.01) { P.moveAngle = ang(x - P.x, z - P.z); P.movedAt = R.t; }
    P.x = x; P.z = z; P.ry = Number.isFinite(ry) ? ry : 0;
  };
  const endChannel = (P, reason) => {
    if (!P.seal) return;
    P.seal = null; emitWorld('channel', { n: P.nid, reason }, false);
  };
  const onCast = (nid, slot) => { const P = byNid(nid); if (P && P.remote && !P.seal) castAbility(P, slot | 0); };
  const onTarget = (nid, id) => { const P = byNid(nid); if (P && P.remote) P.targetId = Number(id) | 0; };
  const onRespawn = (nid) => { const P = byNid(nid); if (P && P.remote && !P.H.dead) hurtHero(P, 999999, true); };
  const cover = (nid) => {
    const P = byNid(nid);
    if (!P || !P.remote || P.cov) return;
    P.cov = true; P.remote = false; P.ai = true;
    hsSig = '';
  };
  const uncover = (nid) => {
    const P = byNid(nid);
    if (!P || !P.cov) return false;
    P.cov = false; P.ai = false; P.remote = true; P.ep++;
    P.moveCredit = 5.5; P.lastPosMs = undefined;
    keyCount = 0; hsSig = '';
    return true;
  };
  const takeoverBot = (oldNid, { nid, name }) => {
    const P = byNid(oldNid);
    if (!P || !P.cov) return null;
    P.nid = nid;
    if (name) P.name = name;
    P.cov = false; P.ai = false; P.remote = true; P.ep++;
    P.moveCredit = 5.5; P.lastPosMs = undefined;
    for (const entry of worldLog) {
      if (entry[0] === 'perk' && entry[1]?.n === oldNid) entry[1] = { ...entry[1], n: nid };
    }
    keyCount = 0; hsSig = '';
    return P;
  };
  const addHuman = ({ nid, name, file }) => {
    let P = byNid(nid); if (P) { if (P.cov) uncover(nid); return P; }
    P = makePlayer({ nid, name, file, ai: false });
    const seats = players.filter((p) => !p.ai || p.cov).length;
    if (seats > R.team) R.team = Math.min(8, seats);
    fillSquad();
    keyCount = 0; hsSig = '';
    return P;
  };
  const dropHuman = (nid) => {
    const P = byNid(nid); if (!P) return;
    if (P === focusCaller) focusCaller = null;
    endChannel(P, 'interrupted');
    players.splice(players.indexOf(P), 1);
    fillSquad();
  };
  const requestResync = () => { keyCount = 0; };

  // World-bus `ask:*` handler (economy, Command Post, buildings, perks, portals)
  const validCost = (c) => c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c).every((k) => STOCK_KEYS.includes(k) && Number.isFinite(c[k]) && c[k] >= 0 && c[k] <= 500);
  const canPay = (c) => validCost(c) && Object.keys(c).every((k) => (stock[k] || 0) >= c[k]);
  const pay = (c, sign = -1) => { for (const k of Object.keys(c)) if (STOCK_KEYS.includes(k)) stock[k] = Math.max(0, Math.round(stock[k] + sign * c[k])); emitWorld('stock', { ...stock }, true, 'stock'); };
  const workers = createWorkers({ W, tileAt, nodes, explored, stock, structs, players, canPay, pay, gainXp, emitWorld });
  // Transport any hero, helper worker, or mob standing on a newly solid building/post hex to the nearest open walkable hex
  const evictTile = (t) => {
    if (!t) return;
    const openFor = (x, z) => {
      const seen = new Set([`${t.q},${t.r}`]), q = [t];
      let best = null, bd = 1e9, bestRing = 99;
      for (let i = 0; i < q.length && i < 120; i++) {
        const cur = q[i];
        const ringD = hexDist(t.q, t.r, cur.q, cur.r);
        if (best && ringD > bestRing) break;
        for (const [dq, dr] of DIRS) {
          const k = `${cur.q + dq},${cur.r + dr}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const n = W.map.get(k);
          if (!n) continue;
          if (isWalkable(n)) {
            const nr = hexDist(t.q, t.r, n.q, n.r);
            const d = Math.hypot(n.x - x, n.z - z);
            if (!best || nr < bestRing || (nr === bestRing && d < bd)) { best = n; bd = d; bestRing = nr; }
          }
          if (hexDist(t.q, t.r, n.q, n.r) < 5) q.push(n);
        }
      }
      return best;
    };
    const onTile = (x, z) => tileAt(x, z) === t || Math.hypot(x - t.x, z - t.z) < 0.95;
    for (const P of players) {
      if (P.extracted || !onTile(P.x, P.z)) continue;
      const n = openFor(P.x, P.z);
      if (n) { P.x = n.x; P.z = n.z; P.ep = (P.ep || 0) + 1; }
    }
    workers.evict(t, openFor);
    for (const m of mobs) {
      if (m.state === 'dead' || !onTile(m.x, m.z)) continue;
      const n = openFor(m.x, m.z);
      if (n) { m.x = n.x; m.z = n.z; }
    }
  };
  const inventory = {}, wells = [];
  const syncInventory = () => emitWorld('inv', { ...inventory }, true, 'inv');
  const useGadget = (id, actor) => {
    const { x, z } = actor;
    if (id === 'nova') {
      for (const m of mobs) {
        const d = dist(x, z, m.x, m.z);
        if (m.state !== 'dead' && d <= 17) timers.push({ t: d / 30, fn: () => hurtMob(m, m.d.elite ? m.hp * 0.34 : m.hp, actor, { gadget: true, raw: true, noCrit: true }) });
      }
    } else if (id === 'well') wells.push({ x, z, left: 6.5, actor });
    else if (id === 'banner') mods.surge = 25;
    else if (id === 'drive') { mods.drive = 20; players.forEach(applyHeroLevel); }
    else if (id === 'mend') {
      for (const p of players) healHero(p, Math.round(p.H.max * 0.35), actor);
      for (const s of structs) s.hp = Math.min(s.max, s.hp + s.max * 0.35);
    }
    emitWorld('fx', { id, x, z }, false);
  };
  const stepGadgets = (dt) => {
    if (mods.surge > 0) mods.surge -= dt;
    if (mods.drive > 0 && (mods.drive -= dt) <= 0) players.forEach(applyHeroLevel);
    for (let i = wells.length - 1; i >= 0; i--) {
      const w = wells[i]; w.left -= dt;
      mobGrid.query(w.x, w.z, 4.6, m => {
        const dx = w.x - m.x, dz = w.z - m.z, d = Math.hypot(dx, dz) || 0.01;
        if (m.state === 'dead' || d > 4.6) return;
        const f = (m.d.elite ? 0.38 : 1) / d;
        if (w.left > 0) { m.slow = 0.28; m.slowT = 0.45; m.kx += (dx * 22 - dz * 10) * dt * f; m.kz += (dz * 22 + dx * 10) * dt * f; }
        else { m.kx -= dx * 18 * f; m.kz -= dz * 18 * f; hurtMob(m, m.d.elite ? 140 : 260, w.actor, { gadget: true, raw: true, noCrit: true }); }
      });
      if (w.left <= 0) wells.splice(i, 1);
    }
  };
  const openSupplyChest = (actor, t) => {
    const cache = beastCleared && t === beastLair;
    if (R.over || actor.H.dead || (!cache && t?.poi?.kind !== 'chest') || openedChests.has(t) || dist(actor.x, actor.z, t.x, t.z) > CHEST_REACH) return;
    openedChests.add(t);
    const spec = cache ? rollMiniCache(post?.lvl || 1, rng) : rollSupplyChest(post?.lvl || 1, [], rng);
    if (spec.relic) {
      const rel = RELIC_BLESSINGS[Math.floor(rng() * RELIC_BLESSINGS.length)];
      rel.apply(mods); pushEv('banner', { t: rel.name, c: '#ffd34d', s: rel.desc }, true);
    }
    if (Object.keys(spec.res).length) pay(spec.res, 1);
    if (spec.xp) spec.xp = gainXp(spec.xp);
    R.hunt.chests++;
    emitWorld('chest', { x: t.x, z: t.z, spec }, true, cache ? 'wookar-cache' : `chest:${t.q},${t.r}`);
  };
  const basePerks = Object.create(null);
  const PERK_CAPS = { titan: 1, frenzy: 1, up0: 1, up1: 1, up2: 1, tdmg: 3, trate: 3, bld: 3, post: 3 };
  const PERK_MAX_STACK = 5;
  const onAsk = (k, d = {}, from = 0) => {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return;
    // Block non-playing spectators from mutating authoritative simulation state
    const actor = byNid(from);
    if (!actor) return;
    switch (k) {
      case 'ask:buy':
      case 'ask:craft':
      case 'ask:use': {
        if (!actor.remote) break;
        const item = CRAFTS.find(c => c.id === d.id);
        let reason;
        if (R.over) reason = 'The expedition is over.';
        else if (k !== 'ask:use' && (!post?.built || post.dead)) reason = 'Build a Command Post first.';
        else if (k === 'ask:buy') reason = workers.buy(post);
        else if (!item) reason = 'Unknown gadget.';
        else if (k === 'ask:craft') {
          if (inventory[item.id] >= 9) reason = 'The squad already has nine of this gadget.';
          else if (!canPay(item.cost)) reason = 'Not enough materials to craft this gadget.';
          else { pay(item.cost); inventory[item.id] = (inventory[item.id] || 0) + 1; syncInventory(); }
        } else if (actor.H.dead || !inventory[item.id]) reason = 'No gadget available to use.';
        else { inventory[item.id]--; syncInventory(); useGadget(item.id, actor); }
        if (reason || k === 'ask:craft') emitWorld('shopResult', { n: from, id: item?.id, reason }, false);
        break;
      }
      case 'ask:order': if (actor.remote && !R.over && post?.built && !post.dead) workers.order(d, actor); break;
      case 'ask:focus':
        if (actor.remote && !actor.H.dead && d.on === true) focusCaller = actor;
        else if (d.on === false && focusCaller === actor) focusCaller = null;
        break;
      case 'ask:dep': {
        const n = Number(d.n);
        if (typeof d.k === 'string' && STOCK_KEYS.includes(d.k) && Number.isFinite(n) && n > 0) {
          if (post && Math.hypot(actor.x - post.x, actor.z - post.z) > 8.5) break;
          stock[d.k] += Math.min(Math.round(40 * Math.max(1, tune.gatherMul)), Math.round(n));
          emitWorld('stock', { ...stock }, true, 'stock');
        }
        break;
      }
      case 'ask:pay':
        break; // Resources are deducted strictly by authoritative build/upgrade handlers
      case 'ask:node': {
        const nd = nodes.get(`${d.q},${d.r}`), n = Number(d.n);
        if (!nd || !Number.isFinite(n) || n <= 0) break;
        if (Math.hypot(actor.x - nd.x, actor.z - nd.z) > 6.5) break;
        nd.amount = Math.max(0, nd.amount - Math.min(Math.round(12 * Math.max(1, tune.gatherMul)), Math.round(n)));
        emitWorld('node', { q: nd.q, r: nd.r, a: nd.amount }, true, `node:${nd.q},${nd.r}`);
        break;
      }
      case 'ask:xp': {
        const n = Number(d.n), now = Date.now();
        if (Number.isFinite(n) && n > 0 && now - (actor.lastXpMs || 0) >= 800) {
          actor.lastXpMs = now;
          gainXp(Math.min(16, Math.round(n)));
        }
        break;
      }
      case 'ask:post': {
        const t = tileQR(d.q, d.r);
        const liveNode = t && nodes.get(`${t.q},${t.r}`);
        if (!t || post || !isWalkable(t) || t.type === 'bridge' || (liveNode && liveNode.amount > 0)) break;
        const postHp = POST_HP;
        post = { q: t.q, r: t.r, x: t.x, z: t.z, hp: postHp, max: postHp, rad: 1.4, built: false, dead: false, lvl: 1, calmT: 0 };
        t.solid = true;
        evictTile(t);
        emitWorld('post', { q: t.q, r: t.r }, true, 'post');
        break;
      }
      case 'ask:buildpost':
        if (post && !post.built && Math.hypot(actor.x - post.x, actor.z - post.z) <= 8.5) {
          post.built = true; rebuildStructs(); buildPostFlow(W, structs, tileAt, postFlow, true);
          if (R.milestones.postBuilt == null) R.milestones.postBuilt = Math.round(R.t);
          emitWorld('postbuilt', {}, true, 'postbuilt');
        }
        break;
      case 'ask:b:upost': {
        if (!post?.built || post.dead) break;
        const nx = POST_TIERS[(post.lvl || 1) + 1], nxCost = postUpCost((post.lvl || 1) + 1, players.length);
        if (!nx || !nxCost || !canPay(nxCost)) break;
        if ((post.lvl || 1) === 2 && !citadelGate({ teamSize: players.length, lv2Towers: builds.filter((b) => !b.dead && b.type !== 'wall' && (b.lvl || 1) >= 2).length, lanes: portals.filter((p) => p.assault && !p.closed).length, wave: WV.n }).ok) break;
        pay(nxCost, -1);
        post.lvl = (post.lvl || 1) + 1;
        post.max += nx.hpBonus || 1200;
        post.hp = post.max;
        if (post.lvl === 2 && R.milestones.postTier2 == null) R.milestones.postTier2 = Math.round(R.t);
        if (post.lvl === 3 && R.milestones.postTier3 == null) R.milestones.postTier3 = Math.round(R.t);
        emitWorld('b', { type: 'postlvl', d: { v: post.lvl } }, true, 'postlvl');
        gainXp(0); // Release any XP banked at the previous Hero Power cap!
        break;
      }
      case 'ask:b:place': {
        if (typeof d.type !== 'string' || !Object.hasOwn(BUILD_TYPES, d.type)) break;
        const def = BUILD_TYPES[d.type], t = tileQR(d.q, d.r);
        const adjBridge = t && DIRS.some(([dq, dr]) => W.map.get((t.q + dq) + ',' + (t.r + dr))?.type === 'bridge');
        const liveNode = t && nodes.get(t.q + ',' + t.r);
        // build radius is in hexes from the Command Post hex (as in fx-build), not world units
        const buildR = POST_TIERS[post?.lvl || 1]?.buildR || POST_TIERS[1].buildR;
        const inZone = post && t && hexDist(t.q, t.r, post.q, post.r) <= buildR;
        if (!def || !t || t.solid || !isWalkable(t) || t.type === 'bridge' || adjBridge || (liveNode && liveNode.amount > 0) || !post?.built || !inZone || !canBuildType(d.type, post.lvl || 1) || !canPay(def.cost)) break;
        pay(def.cost, -1);
        t.solid = true;
        evictTile(t);
        const b = { id: nextBuildId++, type: d.type, def, q: t.q, r: t.r, x: t.x, z: t.z, hp: def.hp, max: def.hp, rad: def.rad, lvl: 1, dead: false, cd: 0 };
        builds.push(b); rebuildStructs(); buildPostFlow(W, structs, tileAt, postFlow, true);
        emitWorld('b', { type: 'place', d: { id: b.id, q: t.q, r: t.r, type: d.type } }, true, 'b:' + b.id);
        break;
      }
      case 'ask:b:repair': {
        const b = builds.find((s) => s.id === d.id);
        if (b && !b.dead && b.hp < b.max) {
          const repCost = { wood: Math.min(4, Math.ceil((1 - b.hp / Math.max(1, b.max)) * 4)) };
          if (!canPay(repCost)) break;
          pay(repCost, -1);
          b.hp = b.max; emitWorld('b', { type: 'repair', d: { id: b.id } }, false);
        }
        break;
      }
      case 'ask:b:upgrade': {
        const b = builds.find((s) => s.id === d.id);
        if (b && !b.dead && b.lvl < maxTowerLvlForPost(post?.lvl || 1)) {
          const upCost = upgCostFor(b.type, b.lvl);
          if (!canPay(upCost)) break;
          pay(upCost, -1);
          b.lvl++; b.max = Math.round(b.def.hp * LVL_HP[b.lvl - 1]); b.hp = b.max;
          emitWorld('b', { type: 'upgrade', d: { id: b.id, level: b.lvl, lvl: b.lvl } }, true, 'upgrade:' + b.id);
        }
        break;
      }
      case 'ask:b:salvage': {
        const b = builds.find((s) => s.id === d.id);
        if (b && !b.dead && Math.hypot(actor.x - b.x, actor.z - b.z) <= 8.5) {
          b.dead = true; const t = tileQR(b.q, b.r); if (t) t.solid = false;
          rebuildStructs(); buildPostFlow(W, structs, tileAt, postFlow, true);
          emitWorld('b', { type: 'dead', d: { id: b.id, salvage: true, full: false } }, true, 'b:' + b.id);
        }
        break;
      }
      case 'ask:pick': {
        if (typeof d.id !== 'string') break;
        const isHeroPerk = Object.hasOwn(PERK_FX, d.id);
        const isBasePerk = Object.hasOwn(BASE_PERK_FX, d.id);
        if (!isHeroPerk && !isBasePerk) break;
        const totalTaken = Object.values(actor.perks).reduce((a, b) => a + b, 0);
        if (totalTaken >= Math.max(1, actor.H.lvl)) break;
        const cap = PERK_CAPS[d.id] || PERK_MAX_STACK;
        if (/^up[012]$/.test(d.id) && (actor.perks['ab' + d.id[2]] || 0) < 4) break;
        if (isHeroPerk) {
          if ((actor.perks[d.id] || 0) >= cap) break;
          actor.perks[d.id] = (actor.perks[d.id] || 0) + 1;
          PERK_FX[d.id](actor.pm); applyHeroLevel(actor);
        } else {
          if ((basePerks[d.id] || 0) >= cap) break;
          basePerks[d.id] = (basePerks[d.id] || 0) + 1;
          actor.perks[d.id] = (actor.perks[d.id] || 0) + 1;
          BASE_PERK_FX[d.id](mods);
        }
        emitWorld('perk', { id: d.id, n: from }, true);
        break;
      }
      case 'ask:chest': {
        if (actor.remote && Number.isFinite(d.x) && Number.isFinite(d.z)) openSupplyChest(actor, tileAt(d.x, d.z));
        break;
      }
      case 'ask:seal': {
        const p = portals.find((q) => !q.closed && q.t.q === d.q && q.t.r === d.r);
        if (actor.seal) break;
        if (!p || R.over || actor.ai || actor.H.dead || dist(actor.x, actor.z, p.t.x, p.t.z) > SEAL_REACH || players.some((P) => P.seal?.portal === p)) {
          emitWorld('channel', { n: from, reason: 'unavailable' }, false); break;
        }
        actor.seal = { ...startChannel(actor.x, actor.z), portal: p };
        emitWorld('channel', { n: from, q: d.q, r: d.r }, false);
        break;
      }
      case 'ask:cancelSeal': endChannel(actor, 'interrupted'); break;
      default:
        break;
    }
  };

  // Stress helper for Phase 1 benchmarking (spawns N live mobs & T active firing towers on the real island)
  const spawnStress = (mobCount = 1000, towerCount = 200) => {
    const walk = W.tiles.filter((t) => isWalkable(t));
    if (!post && walk[0]) {
      const c = spawnCenter;
      post = { q: c.q || 0, r: c.r || 0, x: c.x, z: c.z, hp: 99999, max: 99999, rad: 1.4, built: true, dead: false, lvl: 1 };
    }
    const tTypes = ['arrow', 'frost', 'cannon'];
    for (let i = 0; i < towerCount && i + 1 < walk.length; i++) {
      const t = walk[(i * 3 + 1) % walk.length];
      const type = tTypes[i % tTypes.length], def = BUILD_TYPES[type];
      builds.push({ id: nextBuildId++, type, def, q: t.q, r: t.r, x: t.x, z: t.z, hp: def.hp, max: def.hp, rad: def.rad, lvl: 1, dead: false, cd: rand(0, 1) });
    }
    rebuildStructs(); buildPostFlow(W, structs, tileAt, postFlow, true);
    const mTypes = ['minion', 'warrior', 'rogue', 'mage'];
    for (let i = 0; i < mobCount; i++) {
      const t = walk[(i * 7 + 5) % walk.length];
      addMob(mTypes[i % mTypes.length], t.x + rand(-0.4, 0.4), t.z + rand(-0.4, 0.4), { state: 'chase' });
    }
    return { mobs: mobs.length, towers: builds.length };
  };

  // Host Tuning panel: validated knob patch (untrusted network input goes through sanitizeTune) + a few producer quick actions
  const setTune = (patch) => { Object.assign(tune, sanitizeTune(patch)); return { ...tune }; };
  const DEV_ACTS = {
    wave: () => { WV.at = R.t; },
    lord: () => { const P = openPortals(); if (P.length) spawnAtPortal(P[dir.n++ % P.length], 'warlord', { hp: Math.round(MOB.warlord.hp * Math.max(0.55, Math.min(1.6, pressure()))) }); },
    clear: () => {
      for (const m of mobs) {
        if (m.state === 'dead' || m.d.boss) continue;
        m.state = 'dead'; m.hp = 0; m.t = 0;
        pushEv('kill', { id: m.id, by: 0 }, true);
      }
    },
    res: () => { for (const k of STOCK_KEYS) stock[k] += 50; emitWorld('stock', { ...stock }, true, 'stock'); },
    xp: () => {
      if (R.beamed || teamXp.lvl >= heroCapForPost(post?.lvl || 1)) return;
      teamXp.xp = teamXp.need; gainXp(0);
    },
  };
  const devAct = (a) => { if (R.over || typeof a !== 'string' || !Object.hasOwn(DEV_ACTS, a)) return false; DEV_ACTS[a](); return true; };

  return {
    seed, mode, cfg, W, R, players, mobs, builds, stock, worldLog,
    step, packSnapshot, spawnStress, setTune, getTune: () => ({ ...tune }), devAct,
    spawnMobAt: (type, x, z) => addMob(type, x, z, { state: 'chase' }), // test hook
    onPos, onCast, onTarget, onRespawn, onAsk, cover, uncover, takeoverBot, addHuman, dropHuman, requestResync,
    hasPlayer: (nid) => !!byNid(nid),
    posOf: (nid) => { const P = byNid(nid); return P ? [P.x, P.z] : [spawnCenter.x, spawnCenter.z]; },
    spots: () => Object.fromEntries(players.map((P) => [P.nid, [P.x, P.z]])),
    coreBeamed: () => { R.beamed = true; if (R.milestones.extractEnd == null) R.milestones.extractEnd = Math.round(R.t); },
    damagePost: (amt) => { if (post) hitStruct(post, amt); },
    hurtHeroByNid: (nid, amt) => { const P = byNid(nid); if (P) hurtHero(P, amt); },
    get post() { return post; },
    get hasUrgent() { return dirtyEvent; },
    flushUrgent: () => { if (!dirtyEvent) return null; dirtyEvent = false; onInstantPush?.(); return { t: 's', from: 0, ev: evQueue.splice(0) }; },
  };
}
