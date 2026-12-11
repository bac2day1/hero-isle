// Headless authoritative dedicated game simulation for Hero Isle.
// Zero Three.js, zero DOM — runs inside serve.mjs (Node.js) at up to 120 Hz on LAN (30 Hz on Internet)
// while every connected browser (including the room leader) renders as a thin high-FPS client.
import { generate, fromWorld, DIRS, RES, canStep, isWalkable } from './world-gen.js';
import { createGrid } from '../client/fx-spatial.js';
import { createNetCodec } from '../client/fx-net-bin.js';
import {
  MOB, ECHO_POW, dist, adiff, fmt, compass, clamp,
  mkH, baseMods, hm, needFor, abRankFor,
  calcPressure, calcHpMul, calcDmgMul, calcHeroStats,
  pickMobType, waveGapFor, waveMobCount, waveCrowdCap, trickleRate,
} from './combat-rules.js';
import { nearestStruct, floodFrom, buildPostFlow, nextBreachStep, stepTowardTile } from './flow.js';
import { getDifficulty, pickWaveMutator, pickIslandEvent, RELIC_BLESSINGS, calcAdaptiveMul } from './mutators.js';
import { POST_TIERS, RAID_PACE_SEC, canBuildType, heroCapForPost, maxTowerLvlForPost } from './progression.js';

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
const CLASS_AB = {
  Knight: [
    { cd: 7,   rng: 2.2,  dmg: 12, stun: 1.4, kb: 2.2, aoe: 2.2 },
    { cd: 6.5, rng: 2.3,  dmg: 27, kb: 0.8, aoe: 2.4 },
    { cd: 20,  free: true, heal: 0.33, buff: 6 },
  ],
  Ranger: [
    { cd: 6,   rng: 9.0,  dmg: 28, aoe: 2.6 },
    { cd: 5,   free: true, dash: 4.0, inv: 0.45 },
    { cd: 16,  rng: 8.5,  dmg: 72, aoe: 3.2 },
  ],
  Mage: [
    { cd: 8,   rng: 3.6,  dmg: 13, slow: 0.4, slowT: 3, aoe: 3.6 },
    { cd: 7,   free: true, dash: 5.0, inv: 0.3 },
    { cd: 16,  rng: 8.5,  dmg: 85, kb: 1.5, aoe: 3.2 },
  ],
};
const AI_POOL = ['Knight.glb', 'Ranger.glb', 'Mage.glb', 'Paladin.glb', 'Barbarian.glb', 'Marksman.glb', 'Druid.glb', 'Vampire.glb'];
const BUILD_TYPES = {
  wall:      { cost: { wood: 1, stone: 2 },             hp: 520, rad: 1.0, range: 0,    dmg: 0,  rate: 0 },
  arrow:     { cost: { wood: 6, stone: 4 },             hp: 380, rad: 1.0, range: 9.5,  dmg: 14, rate: 1.0 },
  frost:     { cost: { stone: 8, copper: 3 },           hp: 400, rad: 1.0, range: 8.0,  dmg: 4,  rate: 0.72, slow: 0.45, slowT: 2.6, aoe: 3.0 },
  cannon:    { cost: { stone: 8, iron: 3 },             hp: 440, rad: 1.0, range: 10.5, dmg: 40, rate: 0.44, aoe: 3.4 },
  spire:     { cost: { copper: 6, silver: 4, gold: 2 }, hp: 480, rad: 1.0, range: 11.5, dmg: 46, rate: 0.85, chain: 5 },
  sanctuary: { cost: { stone: 12, silver: 4, gold: 2 }, hp: 560, rad: 1.0, range: 8.5,  dmg: 0,  rate: 0.5,  heal: true },
  mortar:    { cost: { stone: 14, iron: 6, gold: 3 },   hp: 500, rad: 1.0, range: 13.5, dmg: 74, rate: 0.28, aoe: 3.6 },
};
const LVL_HP = [1, 1.65, 2.5], LVL_DMG = [1, 1.55, 2.35];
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
const rand = (a, b) => a + Math.random() * (b - a);
const ang = (dx, dz) => Math.atan2(dx, dz);

export function createServerSim({ seed, len = 180, netMode = 'lan', diff = 'standard', teamSize = 0, humans = [], onWorldEvent = null, onInstantPush = null } = {}) {
  const mode = NET_MODES[netMode] ? netMode : 'lan';
  const cfg = NET_MODES[mode];
  const diffCfg = getDifficulty(diff);
  const W = generate(seed || 1000);
  const tileAt = (x, z) => { const { q, r } = fromWorld(x, z); return W.map.get(q + ',' + r) || null; };
  const tileQR = (q, r) => W.map.get(q + ',' + r) || null;
  const walkAt = (x, z) => isWalkable(tileAt(x, z));

  const R = {
    on: true, over: false, endless: false, t: 0, len: Number(len) || 180, diff: diffCfg.id,
    kills: 0, towerKills: 0, towerDmg: 0, taken: 0, deaths: 0, gems: 0, lords: 0, beamed: false,
    hunt: { portals: 0, camps: 0, chests: 0, minis: 0 },
    team: teamSize > 0 ? Math.max(1, Math.min(8, teamSize)) : Math.max(4, Math.min(8, humans.length || 4)),
    extract: null, dm: null, mut: null, lastMut: '', event: null, lastEv: '', nextEvAt: (Number(len) || 180) <= 300 ? 52 : 125, adapt: 1,
  };
  const mods = baseMods();
  // Small-squad Garrison Bonus: Solo & Duo players rely heavily on castle towers to cover multiple bridge approaches
  if (R.team === 1) { mods.towerRate *= 1.62; mods.towerDmg *= 1.65; }
  else if (R.team === 2) { mods.towerRate *= 1.24; mods.towerDmg *= 1.24; }
  const teamXp = { xp: 0, need: needFor(1), lvl: 1 };
  const stock = { wood: 0, stone: 0, copper: 0, iron: 0, silver: 0, gold: 0 };
  const nodes = new Map(); // "q,r" -> { q, r, kind, amount }
  const portals = [];      // { t, closed, assault, quiet }
  for (const t of W.tiles) {
    if (t.feat === 'portal' || t.portal) portals.push({ t, closed: false, assault: false, quiet: false });
    if (t.res && RES[t.res]) nodes.set(t.q + ',' + t.r, { q: t.q, r: t.r, kind: t.res, amount: t.res === 'wood' ? 18 : 14 });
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
      targetId: 0, flow: { key: '', d: new Map(), t: 0 },
      tomb: null,
    };
    applyHeroLevel(P);
    P.H.hp = P.H.max;
    players.push(P);
    return P;
  };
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
      const f = AI_POOL.find((x) => !used.has(x)) || AI_POOL[idx++ % AI_POOL.length];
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
  let uid = 0, gid = 0, keyCount = 0, baseKey = 0, wvT = 0, hsSig = '', hsT = 0, tickNo = 0;
  let dirtyEvent = false;

  const pushEv = (e, d, urgent = false) => {
    evQueue.push({ e, ...d });
    if (urgent && cfg.instantPush) dirtyEvent = true;
  };
  const prog = () => R.t / Math.max(1, R.len);
  const pressure = () => calcPressure(players);
  const hpMul = () => calcHpMul({ prog: prog(), lvl: teamXp.lvl, pressure: pressure(), extractCharging: !!R.extract?.charging, dmOn: !!R.dm?.on, dmRound: R.dm?.round || 0 }) * diffCfg.hp * R.adapt;
  const dmgMul = (m) => calcDmgMul(m, { prog: prog(), extractCharging: !!R.extract?.charging, dmOn: !!R.dm?.on, dmRound: R.dm?.round || 0, pressure: pressure() }) * diffCfg.dmg;

  const addMob = (type, x, z, o = {}) => {
    const d = MOB[type]; if (!d) return null;
    const id = ++uid;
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
    const amt = Math.max(1, Math.round(v * diffCfg.xp * (R.event?.xpMul || 1) * (R.mut?.xp || 1)));
    teamXp.xp += amt; R.gems += amt;
    const cap = heroCapForPost(post?.lvl || 1);
    while (teamXp.xp >= teamXp.need && teamXp.lvl < cap) {
      teamXp.xp -= teamXp.need; teamXp.lvl++; teamXp.need = needFor(teamXp.lvl, pressure());
      for (const P of players) { P.H.lvl = teamXp.lvl; P.H.need = teamXp.need; applyHeroLevel(P); P.H.hp = P.H.max; }
      pushEv('level', { lvl: teamXp.lvl }, true);
    }
  };

  const killMob = (m, by) => {
    if (m.state === 'dead') return;
    m.state = 'dead'; m.hp = 0; m.t = 0;
    R.kills++;
    if (!by) R.towerKills++;
    if (m.type === 'warlord') R.lords++;
    if (by && !by.H.dead) {
      if (by.pm.kh) by.H.hp = Math.min(by.H.max, by.H.hp + by.pm.kh);
      if (by.meta.killHeal) by.H.hp = Math.min(by.H.max, by.H.hp + Math.round(by.H.max * by.meta.killHeal));
      if (by.meta.souls && by.H.souls < 30) { by.H.souls++; by.H.hp = Math.min(by.H.max, by.H.hp + 2); }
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
    let dmg = amt;
    if (m.hexT > 0) dmg *= 1.25;
    if (by && m.d.elite && by.pm.elite > 1) dmg *= by.pm.elite;
    if (by && m.d.elite && by.meta.vsElite) dmg *= by.meta.vsElite;
    if (by && m.slow > 0 && by.meta.vsSlow) dmg *= by.meta.vsSlow;
    if (by && !o.noCrit && Math.random() < (by.pm.crit + (by.meta.crit || 0))) dmg *= 1.75;
    if (o.stun) m.stun = Math.max(m.stun, o.stun);
    if (o.slow) { m.slow = o.slow; m.slowT = Math.max(m.slowT, o.slowT || 2.5); }
    if (o.hexT) m.hexT = Math.max(m.hexT, o.hexT);
    if (o.kb && by) {
      const dx = m.x - by.x, dz = m.z - by.z, l = Math.hypot(dx, dz) || 1;
      m.kx += (dx / l) * o.kb * 5; m.kz += (dz / l) * o.kb * 5;
    }
    m.hp -= dmg;
    if (!by) R.towerDmg += dmg;
    if (by && by.meta.steal && !o.raw) by.H.hp = Math.min(by.H.max, by.H.hp + dmg * by.meta.steal);
    if (m.hp <= 0) killMob(m, by);
    return dmg;
  };

  const hurtHero = (P, amt) => {
    const H = P.H;
    if (H.dead || H.inv > 0 || R.over) return;
    if (P.meta.dodge && Math.random() < P.meta.dodge) return;
    const dmg = amt * (P.meta.taken || 1) * P.pm.taken;
    H.hp -= dmg; R.taken += dmg;
    if (H.hp <= 0) {
      H.dead = true; H.hp = 0; H.rt = Math.min(45, 5 + 30 * Math.min(prog(), 1.5) + 3 * R.deaths) * P.pm.respawn;
      H.rtMax = H.rt; H.rk = 0; H.rezBy = null; R.deaths++;
      P.tomb = { x: P.x, z: P.z };
      const anyStanding = players.some((q) => !q.H.dead);
      if (!anyStanding && (!post || !post.built || post.dead)) {
        R.over = true;
        pushEv('end', { win: false, gg: 'Every hero fell before a Command Post could bring them back.', title: 'DEFEAT', r: rsum() }, true);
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
          pushEv('end', { win: false, gg: 'The Command Post was destroyed.', title: 'COMMAND POST DESTROYED', r: rsum() }, true);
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
  const WV = { n: 0, at: R.len <= 300 ? 22 : 42, lanes: [], quiet: null, left: 0, acc: 0, k: 0 };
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
      const a = rand(0, 6.283), r = rand(1.4, 5.2);
      const cx0 = p.t.x + Math.cos(a) * r, cz0 = p.t.z + Math.sin(a) * r;
      if (walkAt(cx0, cz0)) { sx = cx0; sz = cz0; break; }
    }
    return addMob(type, sx, sz, { ...o, ry: ang(-sx, -sz) });
  };
  const startWave = (P) => {
    const n = ++WV.n;
    const pool2 = P.slice().sort(() => Math.random() - 0.5);
    const k = Math.max(1, Math.min(pool2.length, 2 + Math.floor(n / 2), 6));
    WV.lanes = pool2.slice(0, k);
    WV.quiet = null;
    for (const p of P) { p.assault = WV.lanes.includes(p); p.quiet = false; }
    const avgHp = players.reduce((s, q) => s + (q.H.dead ? 0 : q.H.hp / Math.max(1, q.H.max)), 0) / Math.max(1, players.length);
    const postHp = post ? post.hp / Math.max(1, post.max) : 1;
    R.adapt = calcAdaptiveMul({ avgHeroHpRatio: avgHp, postHpRatio: postHp, recentDeaths: Math.min(4, R.deaths), killRate: R.kills / Math.max(15, R.t) });
    R.mut = pickWaveMutator(n, R.lastMut);
    if (R.mut) R.lastMut = R.mut.id;
    WV.left = Math.max(4, Math.round(waveMobCount(n, pressure()) * diffCfg.count * (R.mut?.count || 1) * R.adapt)); WV.acc = 0; WV.k = 0; WV.at = R.t + Math.max(24, Math.round(waveGapFor(R.len) * 0.80));
    let lord = false;
    if (n % 2 === 0 && n >= 2 && WV.lanes[0]) {
      const lordHp = Math.round((MOB.warlord.hp + 120 * R.lords) * Math.max(0.55, Math.min(1.6, pressure())));
      lord = !!spawnAtPortal(WV.lanes[0], 'warlord', { hp: lordHp });
    }
    const from = WV.lanes.map((p) => compass(p.t.x, p.t.z)).join(' + ');
    const q = WV.quiet ? compass(WV.quiet.t.x, WV.quiet.t.z) : '';
    const mTag = R.mut ? `${R.mut.ico} ${R.mut.label} · ` : '';
    const sub = `${mTag}${lord ? 'Warlord inbound! ' : ''}${from}${q ? ` · ${q} quiet` : ''}`;
    pushEv('banner', { t: `WAVE ${n}`, c: lord ? '#ffb83a' : (R.mut?.col || '#ff8a5a'), s: sub }, true);
  };

  const tickIslandEvent = (dt, P) => {
    if (R.over) return;
    if (R.event) { if ((R.event.left -= dt) <= 0) R.event = null; return; }
    if (R.t < R.nextEvAt) return;
    const ev = pickIslandEvent(R.lastEv);
    R.lastEv = ev.id; R.nextEvAt = R.t + (R.len <= 300 ? 58 : 155 + Math.random() * 55);
    R.event = { ...ev, left: ev.dur };
    let sub = ev.sub;
    if (ev.grantsRelic) {
      const rel = RELIC_BLESSINGS[Math.floor(Math.random() * RELIC_BLESSINGS.length)];
      rel.apply(mods); sub = `${rel.ico} ${rel.name} — ${rel.desc}`;
    }
    if (ev.windfall) pay(ev.windfall, 1);
    if (ev.spawnTitan && P.length) spawnAtPortal(P[dir.n++ % P.length], 'warlord', { hp: Math.round(MOB.warlord.hp * 1.45) });
    pushEv('banner', { t: `${ev.ico} ${ev.title}`, c: ev.col, s: sub }, true);
  };

  const direct = (dt) => {
    if (R.over) return;
    const P = openPortals(); if (!P.length) return;
    tickIslandEvent(dt, P);
    if (R.t >= WV.at) startWave(P);
    const evSpawn = R.event?.spawnMul || 1;
    const portalFactor = portals.length ? (0.28 + 0.72 * (P.length / portals.length)) : 1;
    const cap = Math.min(1550, Math.round(waveCrowdCap(prog(), pressure()) * evSpawn * portalFactor));
    let crowdN = 0;
    for (let i = 0; i < live.length; i++) if (!live[i].d.elite) crowdN++;
    if (WV.left > 0 && WV.lanes.length && crowdN < cap) {
      WV.acc += dt * (16 + WV.n * 3.5) * Math.min(pressure(), 3.2) * evSpawn * portalFactor;
      while (WV.acc >= 1 && WV.left > 0 && crowdN < cap) {
        WV.acc--; WV.left--; crowdN++;
        const m = spawnAtPortal(WV.lanes[WV.k++ % WV.lanes.length], pickMobType(prog()));
        if (m && R.mut) { m.hp = m.max = Math.max(1, Math.round(m.max * R.mut.hp)); m.d = { ...m.d, sp: m.d.sp * R.mut.sp * (R.event?.spMul || 1), cd: m.d.cd * R.mut.cd }; }
      }
    }
    dir.next -= dt;
    if (dir.next <= 0) {
      const rate = trickleRate(prog(), pressure()) * portalFactor, n = 4 + Math.floor(Math.min(pressure(), 3.2) * 2);
      dir.next = (n / rate) * rand(0.8, 1.1);
      if (crowdN < cap * 0.92) {
        const open = P.filter((p) => p !== WV.quiet);
        const pp = open.length ? open : P;
        const p = pp[dir.n++ % pp.length];
        for (let i = 0; i < n && crowdN < cap; i++) { spawnAtPortal(p, pickMobType(prog())); crowdN++; }
      }
    }
  };

  // Hero combat (basic attacks + Q/E/R abilities)
  const bestTargetFor = (P, range) => {
    const want = P.targetId ? mobById.get(P.targetId) : null;
    if (want && want.state !== 'dead' && want.state !== 'spawn' && dist(P.x, P.z, want.x, want.z) <= range + want.rad + 1.5) return want;
    let best = null, bestSc = -1e9;
    mobGrid.query(P.x, P.z, range + 1.5, (m) => {
      if (m.state === 'dead' || m.state === 'spawn') return;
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
    const ab = CLASS_AB[P.meta.cls]?.[slot]; if (!ab) return false;
    const tg = ab.free ? null : bestTargetFor(P, ab.rng || 8);
    if (!ab.free && !tg) return false;
    const cdMul = H.cdMul * (P.meta.abCd?.[slot] || 1);
    H.cds[slot] = ab.cd * cdMul;
    const rankMul = abRankFor(P.pm, slot) * (H.buff > 0 ? 1.3 : 1);
    const dmg = (ab.dmg || 0) * H.dmg * rankMul;
    const cx = tg ? tg.x : P.x, cz = tg ? tg.z : P.z;
    if (ab.heal) H.hp = Math.min(H.max, H.hp + Math.round(H.max * ab.heal));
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
      mobGrid.query(cx, cz, ab.aoe, (m) => {
        if (m.state !== 'dead' && dist(m.x, m.z, cx, cz) <= ab.aoe + m.rad) {
          hurtMob(m, dmg * scale, P, { stun: ab.stun, slow: ab.slow, slowT: ab.slowT, kb: ab.kb });
        }
      });
    };
    applyHit(1);
    if (P.pm.up[slot]) timers.push({ t: 0.8, fn: () => applyHit(ECHO_POW) });
    pushEv('cast', { n: P.nid, i: slot, tg: tg ? tg.id : 0 }, true);
    return true;
  };

  const stepHero = (P, dt) => {
    const H = P.H;
    for (let i = 0; i < 3; i++) if (H.cds[i] > 0) H.cds[i] = Math.max(0, H.cds[i] - dt);
    if (H.inv > 0) H.inv = Math.max(0, H.inv - dt);
    if (H.buff > 0) H.buff = Math.max(0, H.buff - dt);
    if (H.atkCd > 0) H.atkCd = Math.max(0, H.atkCd - dt);
    if (H.dead) {
      // Teammate standing by tomb revives faster
      const rescuer = players.find((o) => o !== P && !o.H.dead && dist(o.x, o.z, P.x, P.z) < 2.8);
      if (rescuer) {
        H.rezBy = rescuer; H.rk = (H.rk || 0) + (dt / 3.2) * rescuer.pm.rez;
        if (H.rk >= 1) { H.dead = false; H.hp = Math.max(1, Math.round(H.max * 0.45)); H.inv = 2.5; H.rt = 0; H.rk = 0; H.rezBy = null; P.tomb = null; }
      } else {
        H.rezBy = null; H.rk = 0;
        if (post && post.built && !post.dead) {
          H.rt -= dt;
          if (H.rt <= 0) { H.dead = false; H.hp = H.max; H.inv = 3; P.x = post.x + 1.5; P.z = post.z; P.ep++; P.tomb = null; }
        }
      }
      return;
    }
    if (P.meta.regen) H.hp = Math.min(H.max, H.hp + H.max * P.meta.regen * dt);
    // AI movement (bots & covered disconnected humans)
    if (P.ai) {
      const tgt = bestTargetFor(P, 22);
      const sp = 4.6 * (P.meta.spd || 1) * P.pm.spd;
      if (tgt) {
        const d = dist(P.x, P.z, tgt.x, tgt.z), want = P.meta.rng > 4 ? P.meta.rng * 0.72 : 1.3;
        const dx = tgt.x - P.x, dz = tgt.z - P.z, l = Math.hypot(dx, dz) || 1;
        P.ry = ang(dx, dz);
        const dirSign = d > want + 0.4 ? 1 : (d < want - 1.2 && P.meta.rng > 4) ? -1 : 0;
        if (dirSign) {
          const nx = P.x + (dx / l) * dirSign * sp * dt, nz = P.z + (dz / l) * dirSign * sp * dt;
          if (walkAt(nx, nz)) { P.x = nx; P.z = nz; }
        }
        // Smart AI ability casts
        if (H.cds[0] <= 0) castAbility(P, 0);
        else if (H.cds[2] <= 0 && (H.hp < H.max * 0.6 || tgt.d.elite)) castAbility(P, 2);
      } else if (post && post.built && dist(P.x, P.z, post.x, post.z) > 6) {
        const dx = post.x - P.x, dz = post.z - P.z, l = Math.hypot(dx, dz) || 1;
        const nx = P.x + (dx / l) * sp * dt, nz = P.z + (dz / l) * sp * dt;
        if (walkAt(nx, nz)) { P.x = nx; P.z = nz; P.ry = ang(dx, dz); }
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
        hurtMob(tg, dmg, P);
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
      b.cd -= dt * mods.towerRate * b.def.rate;
      if (b.cd > 0) continue;
      const rng = b.def.range + mods.towerRange;
      if (b.def.heal) {
        b.cd = 1.0;
        for (const P of players) if (!P.H.dead && dist(P.x, P.z, b.x, b.z) <= rng) P.H.hp = Math.min(P.H.max, P.H.hp + P.H.max * 0.06);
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

  const refreshHeroFlow = (P, dt) => {
    P.flow.t += dt;
    const h = tileAt(P.x, P.z); if (!h) return;
    const k = h.q + ',' + h.r;
    if (k === P.flow.key && P.flow.t < 1.0) return;
    P.flow.key = k; P.flow.t = 0;
    P.flow.d = floodFrom(W, h);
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
        if (walkAt(nx, nz)) { m.x = nx; m.z = nz; }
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
    if (m.state === 'atk') {
      m.t += dt;
      if (!m.hit && m.t > (d.ranged ? 0.55 : 0.4)) {
        m.hit = true;
        const dmg = d.dmg * dmgMul(m);
        if (m.tS && !m.tS.dead) hitStruct(m.tS, dmg);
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
    // Castle Siege Targeting (parity with browser client):
    // Wave mobs ALWAYS prioritize the Command Post; only peel for defenders inside the Castle Perimeter (<= 13.5u) or close body-block (< 2.2u).
    let tS = null, breachTile = null;
    const heroNearPost = post && post.built && !post.dead && targetP && !targetP.H.dead && dist(targetP.x, targetP.z, post.x, post.z) <= 13.5;
    const pdPost = post && post.built && !post.dead ? dist(m.x, m.z, post.x, post.z) - post.rad : 1e9;
    const heroIntercept = targetP && !targetP.H.dead && (
      d.elite
        ? ((heroNearPost && dh <= 12.5) || dh <= 3.8)
        : ((heroNearPost && dh <= 4.2) || (dh <= 2.2 && pdPost > 5.0))
    );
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
      pushEv('tele', { x: r2(targetP.x), z: r2(targetP.z), r: d.slam.r, w: d.slam.wind }, true);
      return;
    }
    if (inRange && m.cdT <= 0) {
      m.state = 'atk'; m.t = 0; m.hit = false; m.tS = tS; m.ry = ang(tx - m.x, tz - m.z);
      return;
    }
    if (!inRange) {
      const sp = d.sp * (m.slow || 1);
      const [dx, dz] = (post && (breachTile || tS === post))
        ? stepTowardTile(W, postFlow, tileAt, m, post.x, post.z, () => false)
        : stepTowardTile(W, targetP.flow, tileAt, m, tx, tz, () => false);
      const l = Math.hypot(dx, dz) || 1;
      const nx = m.x + (dx / l) * sp * dt, nz = m.z + (dz / l) * sp * dt;
      if (walkAt(nx, nz)) { m.x = nx; m.z = nz; }
      else if (walkAt(nx, m.z)) m.x = nx;
      else if (walkAt(m.x, nz)) m.z = nz;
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
        if (walkAt(nx, nz)) { m.x = nx; m.z = nz; }
        sep++;
      }
    });
  };

  const step = (dt) => {
    if (!R.on) return;
    tickNo++;
    if (!R.over) R.t += dt;
    for (let i = timers.length - 1; i >= 0; i--) {
      if ((timers[i].t -= dt) <= 0) { const fn = timers[i].fn; timers.splice(i, 1); fn(); }
    }
    live.length = 0;
    for (let i = 0; i < mobs.length; i++) if (mobs[i].state !== 'dead') live.push(mobs[i]);
    mobGrid.rebuild(live);
    for (let i = 0; i < players.length; i++) refreshHeroFlow(players[i], dt);
    buildPostFlow(W, structs, tileAt, postFlow, false);
    for (let i = 0; i < players.length; i++) stepHero(players[i], dt);
    stepTowers(dt);
    // Calm Command Post slowly repairs itself between assaults so isolated early leaks never snowball unfairly
    // Command Post damage STAYS scary — only a tiny brace trickle after 16s of total calm (repairs & towers must hold!)
    if (post && post.built && !post.dead && post.hp < post.max) {
      post.calmT = (post.calmT || 0) + dt;
      if (post.calmT > 16) post.hp = Math.min(post.max, post.hp + 1.5 * dt);
    }
    if (!R.over || R.endless) direct(dt);
    iterMobs.length = mobs.length;
    for (let i = 0; i < mobs.length; i++) iterMobs[i] = mobs[i];
    for (let i = 0; i < iterMobs.length; i++) stepMob(iterMobs[i], dt);
    if (!R.over && !R.endless && R.t >= R.len) {
      R.over = true;
      pushEv('end', { win: true, gg: '', title: 'VICTORY', r: rsum() }, true);
    }
  };

  const rsum = () => ({ t: +R.t.toFixed(2), k: R.kills, g: R.gems, l: R.lords, d: R.deaths, ta: Math.round(R.taken), h: [R.hunt.portals, R.hunt.camps, R.hunt.chests, R.hunt.minis], len: R.len });

  // Snapshot packaging (exact same wire format as fx-combat.js pack() + fx-net-bin.js OP_MOBS)
  const packSnapshot = () => {
    const key = --keyCount <= 0;
    if (key) keyCount = cfg.snapHz; // ~1 full keyframe per second
    const h = players.map((P) => {
      const q = P.H;
      return [P.nid, r2(P.x), r2(P.z), r2(P.ry || 0), Math.round(q.hp), q.max, q.dead ? 1 : 0, q.lvl, ...q.cds.map((c) => +c.toFixed(1)), P.ep || 0, Math.round(q.rt || 0), Math.round((q.rk || 0) * 100), q.rezBy ? q.rezBy.nid : null];
    });
    const s = { h, m: [], r: rsum(), x: [teamXp.xp, teamXp.need, teamXp.lvl], w: waveHud(), a: live.length, mod: {} };
    if (--wvT <= 0) {
      wvT = 12;
      const tq = (p) => [r1(p.t.x), r1(p.t.z)];
      s.wv = [WV.n, +WV.at.toFixed(1), WV.left, WV.lanes.map(tq), WV.quiet ? tq(WV.quiet) : 0, WV.k, +dir.next.toFixed(1), dir.n, +dir.lord.toFixed(0), +WV.acc.toFixed(2)];
    }
    const sig = players.map((P) => `${P.nid}:${P.file}:${P.name}:${P.ai ? 1 : 0}`).join('|');
    if (sig !== hsSig || --hsT <= 0) {
      hsSig = sig; hsT = 40;
      s.hs = players.map((P) => ({ n: P.nid, f: P.file, nm: P.name, ai: P.ai ? 1 : 0, pk: P.perks }));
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
    if (Math.abs(x) > 80 || Math.abs(z) > 80 || !walkAt(x, z)) { P.ep++; return; }
    const now = Date.now(), dtSec = Math.min(1.5, Math.max(0.05, (now - (P.lastPosMs || now - 100)) / 1000));
    const maxStep = Math.max(5.5, 18 * dtSec);
    if (P.lastPosMs && Math.hypot(x - P.x, z - P.z) > maxStep) { P.ep++; return; }
    P.lastPosMs = now;
    P.x = x; P.z = z; P.ry = Number(ry) || 0;
  };
  const onCast = (nid, slot) => { const P = byNid(nid); if (P && P.remote) castAbility(P, slot | 0); };
  const onTarget = (nid, id) => { const P = byNid(nid); if (P && P.remote) P.targetId = Number(id) | 0; };
  const onRespawn = (nid) => { const P = byNid(nid); if (P && P.remote && !P.H.dead) hurtHero(P, 999999); };
  const cover = (nid) => { const P = byNid(nid); if (!P || !P.remote || P.cov) return; P.cov = true; P.remote = false; P.ai = true; };
  const uncover = (nid) => { const P = byNid(nid); if (!P || !P.cov) return; P.cov = false; P.ai = false; P.remote = true; P.ep++; keyCount = 0; };
  const addHuman = ({ nid, name, file }) => {
    let P = byNid(nid); if (P) return P;
    P = makePlayer({ nid, name, file, ai: false });
    fillSquad();
    keyCount = 0;
    return P;
  };
  const dropHuman = (nid) => {
    const P = byNid(nid); if (!P) return;
    players.splice(players.indexOf(P), 1);
    fillSquad();
  };
  const requestResync = () => { keyCount = 0; };

  // World-bus `ask:*` handler (economy, Command Post, buildings, perks, portals)
  const validCost = (c) => c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c).every((k) => STOCK_KEYS.includes(k) && Number.isFinite(c[k]) && c[k] >= 0 && c[k] <= 500);
  const canPay = (c) => validCost(c) && Object.keys(c).every((k) => (stock[k] || 0) >= c[k]);
  const pay = (c, sign = -1) => { for (const k of Object.keys(c)) if (STOCK_KEYS.includes(k)) stock[k] = Math.max(0, Math.round(stock[k] + sign * c[k])); emitWorld('stock', { ...stock }, true, 'stock'); };
  const basePerks = Object.create(null);
  const PERK_CAPS = { titan: 1, frenzy: 1, up0: 1, up1: 1, up2: 1, tdmg: 3, trate: 3, bld: 3, post: 3 };
  const PERK_MAX_STACK = 5;
  const onAsk = (k, d = {}, from = 0) => {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return;
    // Block non-playing spectators from mutating authoritative simulation state
    const actor = byNid(from);
    if (!actor) return;
    switch (k) {
      case 'ask:dep': {
        const n = Number(d.n);
        if (typeof d.k === 'string' && STOCK_KEYS.includes(d.k) && Number.isFinite(n) && n > 0) {
          if (post && Math.hypot(actor.x - post.x, actor.z - post.z) > 8.5) break;
          stock[d.k] += Math.min(40, Math.round(n));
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
        nd.amount = Math.max(0, nd.amount - Math.min(12, Math.round(n)));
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
        const postHp = R.len >= 600 ? 1800 : 1200;
        post = { q: t.q, r: t.r, x: t.x, z: t.z, hp: postHp, max: postHp, rad: 1.4, built: false, dead: false, lvl: 1, calmT: 0 };
        t.solid = true;
        emitWorld('post', { q: t.q, r: t.r }, true, 'post');
        break;
      }
      case 'ask:buildpost':
        if (post && !post.built && Math.hypot(actor.x - post.x, actor.z - post.z) <= 8.5) {
          post.built = true; rebuildStructs(); buildPostFlow(W, structs, tileAt, postFlow, true);
          emitWorld('postbuilt', {}, true, 'postbuilt');
        }
        break;
      case 'ask:b:upost': {
        if (!post?.built || post.dead) break;
        const nx = POST_TIERS[(post.lvl || 1) + 1];
        if (!nx || !canPay(nx.cost)) break;
        pay(nx.cost, -1);
        post.lvl = (post.lvl || 1) + 1;
        post.max += nx.hpBonus || 1200;
        post.hp = post.max;
        emitWorld('b', { type: 'postlvl', d: { v: post.lvl } }, true, 'postlvl');
        gainXp(0); // Release any XP banked at the previous Hero Power cap!
        break;
      }
      case 'ask:b:place': {
        if (typeof d.type !== 'string' || !Object.hasOwn(BUILD_TYPES, d.type)) break;
        const def = BUILD_TYPES[d.type], t = tileQR(d.q, d.r);
        const adjBridge = t && DIRS.some(([dq, dr]) => W.map.get((t.q + dq) + ',' + (t.r + dr))?.type === 'bridge');
        const liveNode = t && nodes.get(t.q + ',' + t.r);
        const buildR = (POST_TIERS[post?.lvl || 1]?.buildR || 8) + 2.0;
        const inZone = post && t && Math.hypot(t.x - post.x, t.z - post.z) <= buildR;
        if (!def || !t || t.solid || !isWalkable(t) || t.type === 'bridge' || adjBridge || (liveNode && liveNode.amount > 0) || !post?.built || !inZone || !canBuildType(d.type, post.lvl || 1) || !canPay(def.cost)) break;
        pay(def.cost, -1);
        t.solid = true;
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
          const upCost = {};
          for (const [rk, rv] of Object.entries(b.def.cost || {})) upCost[rk] = Math.max(1, Math.ceil(rv * (0.6 * b.lvl)));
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
      case 'ask:seal': {
        const p = portals.find((q) => !q.closed && q.t.q === d.q && q.t.r === d.r);
        if (p && !actor.H.dead && Math.hypot(actor.x - p.t.x, actor.z - p.t.z) <= 6) {
          p.closed = true; R.hunt.portals++; emitWorld('seal', { q: d.q, r: d.r, loot: [] }, true, `seal:${d.q},${d.r}`);
        }
        break;
      }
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

  return {
    seed, mode, cfg, W, R, players, mobs, builds, stock, worldLog,
    step, packSnapshot, spawnStress,
    onPos, onCast, onTarget, onRespawn, onAsk, cover, uncover, addHuman, dropHuman, requestResync,
    posOf: (nid) => { const P = byNid(nid); return P ? [P.x, P.z] : [spawnCenter.x, spawnCenter.z]; },
    spots: () => Object.fromEntries(players.map((P) => [P.nid, [P.x, P.z]])),
    coreBeamed: () => { R.beamed = true; },
    damagePost: (amt) => { if (post) hitStruct(post, amt); },
    hurtHeroByNid: (nid, amt) => { const P = byNid(nid); if (P) hurtHero(P, amt); },
    get post() { return post; },
    get hasUrgent() { return dirtyEvent; },
    flushUrgent: () => { if (!dirtyEvent) return null; dirtyEvent = false; onInstantPush?.(); return { t: 's', from: 0, ev: evQueue.splice(0) }; },
  };
}
