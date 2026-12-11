// Combat layer for the world scene (roadmap step 1): mobs pour out of the portals and chase you, your hero fights automatically,
// you can pick out a warlord or boss to focus, and every ability shows its cooldown. Gems from kills are shared team XP.
// The world scene hands in the few things combat needs (tile lookups, walking rules, fog) so this file never touches terrain code.
import { THREE, S, rand, clamp, lerp, V, char, inst, equip, onTick, spawn as spawnCore, after as afterCore, sparks, debris, puff, ring, flash, lightning, dome, sfx, shake, hitstop, handBone, wpos, spot, camera, explosion, coldMist, iceSpikes, trail, fireTrail, popText, holdTool, dropTool, tameMetal, scorch, setEmissive, sweep, star } from './fx-core.js';
import { earthReady, tremble, blob, spike, eruptField, setSchool } from './fx-earth.js';
import { lightColumn } from './fx-kit.js';
import { entomb } from './fx-grave.js';
import { ROSTER, CLASSES, createStudio, heroIconImg, heroIconSvg } from './fx-heroes.js';
import { ABILITY_ICONS, applyAbilityIcons } from './fx-ability-icons.js';
import { createLobby } from './fx-lobby.js';
import { DIRS, canStep, isWalkable, hexDist, RES } from '../sim/world-gen.js';
import { TOOL, toolFile } from './fx-economy.js';
import { bus } from './fx-bus.js';
import { findSlamDanger, findBoltDodge, bestEscapeDir, pickSmartTarget, tryTacticalAbilities, findNearbyGem, isTooScary, autonomy, setAutonomyPreset, squadCmd, getHeroRole, getBotSkill, planCoopHivemind } from './fx-ai.js';
import { createGrid } from './fx-spatial.js';
import { createCrowdEngine } from './fx-crowd.js';
import { createModelPool } from './fx-gpu-fx.js';
import { createNetCodec, OP_MOBS, OP_POS, OP_CAST } from './fx-net-bin.js';
import { pushNet, samplePos, deltaUsable, interpDelay, reconcilePos, NET_DELAY } from './fx-netsync.js';
import { MOB, MINI_ARCHETYPES, CROWD_CAP, ECHO_AT, ECHO_POW, dist, adiff, fmt, compass, mkH, baseMods, hm, needFor, abRankFor, calcPressure, calcHpMul, calcDmgMul, calcHeroStats, pickMobType, waveGapFor, waveMobCount, waveCrowdCap, trickleRate, bossSquadCheck } from '../sim/combat-rules.js';
import { DIFFICULTIES, DIFF_LIST, getDifficulty, pickWaveMutator, pickIslandEvent, RELIC_BLESSINGS, calcAdaptiveMul } from '../sim/mutators.js';
import { RAID_PACE_SEC, heroCapForPost, postTierOf } from '../sim/progression.js';
import { initRaidBoss } from './fx-raid-boss.js';
import { raidBossHpFor } from '../sim/raid-math.js';
import { renderDebriefHTML, DEBRIEF_CSS } from './fx-debrief.js';
import { nearestStruct, floodFrom, buildPostFlow, nextBreachStep as nextBreachFrom, stepTowardTile } from '../sim/flow.js';

const ICON = {
  bow: '<path d="M6 4c8 2 12 8 12 16M6 4v16c4-1 8-1 12 0" fill="none"/><path d="M5 12h13M15 9l3 3-3 3" fill="none"/>',
  volley: '<path d="M12 22 3 6.5M12 22 7.5 4M12 22 12 2.6M12 22 16.5 4M12 22 21 6.5" fill="none" stroke-width="1.8"/><circle cx="3" cy="6.5" r="1.5"/><circle cx="7.5" cy="4" r="1.5"/><circle cx="12" cy="2.6" r="1.5"/><circle cx="16.5" cy="4" r="1.5"/><circle cx="21" cy="6.5" r="1.5"/>',
  roll: '<path d="M5 12a7 7 0 1 0 3-5.7M5 4v4h4" fill="none"/>',
  storm: '<path d="M6.2 10.4a3.8 3.8 0 0 1 3.4-3.9 4.9 4.9 0 0 1 9.2 1.6 3.2 3.2 0 0 1 .4 6.3H7.4a2.6 2.6 0 0 1-1.2-4z"/><path d="M8 14.6 10.6 21.4M13 14.6 15.6 21.4M18 14.6 20.6 21.4" fill="none" stroke-width="1.8"/>',
  slash: '<path d="M19 3l2 2-12 12-3 1 1-3z"/><path d="M5 15l4 4M3 21l3-3" fill="none"/>',
  bash: '<path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/>',
  whirl: '<path d="M12 3.5a8.5 8.5 0 1 1-7.4 4.3M4.6 3.6v4.4H9" fill="none" stroke-width="2.2"/><path d="M12 7.5a4.5 4.5 0 1 1-3.9 2.3" fill="none" stroke-width="1.8"/>',
  rally: '<path d="M12 2.4 14.4 8.2 20.6 8.8 15.8 12.8 17.4 19 12 15.6 6.6 19 8.2 12.8 3.4 8.8 9.6 8.2Z"/>',
  bolt: '<path d="M13.5 2 4.5 13.5h6l-1.5 8.5 10.5-13h-6.2Z"/>',
  nova: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9.6 4.4 12 2l2.4 2.4M9.6 19.6 12 22l2.4-2.4" fill="none" stroke-width="2"/><circle cx="12" cy="12" r="2.4"/>',
  blink: '<path d="M3 12h11M9.5 6.8 14.8 12l-5.3 5.2" fill="none" stroke-width="2.3"/><path d="M18.5 4.2v15.6" fill="none" stroke-width="2.4" stroke-dasharray="2.5 2.5"/>',
  meteor: '<circle cx="16.2" cy="7.8" r="4.4"/><path d="M12.6 11.4 2.6 21.4 8.2 21.6 14.4 13.2Z" opacity=".65"/><path d="M10.4 7.2 5.4 12.2M17.2 14.2 12.2 19.2" fill="none" stroke-width="1.6"/>',
  axe: '<path d="M12 4.6C14.8 2.4 19.6 2.8 21.2 6.8 21.8 9.8 18.8 12.6 14 11.4L12 10.6 10 11.4C5.2 12.6 2.2 9.8 2.8 6.8 4.4 2.8 9.2 2.4 12 4.6Z"/><path d="M12 2.4V21.8" fill="none" stroke-width="2.4" stroke-linecap="round"/>',
  hammer: '<path d="M8.4 3.4h7.2a1.4 1.4 0 0 1 1.4 1.4v3.4a1.4 1.4 0 0 1-1.4 1.4H8.4A1.4 1.4 0 0 1 7 8.2V4.8a1.4 1.4 0 0 1 1.4-1.4Z"/><path d="M12 9.6V21.4" fill="none" stroke-width="2.4" stroke-linecap="round"/>',
  xbow: '<path d="M2.4 8.6C7.2 5 16.8 5 21.6 8.6M12 6.6V21.2M9 21.2h6M7.4 13.2H18.6" fill="none" stroke-width="1.8"/><path d="M22 13.2 18.2 11.2V15.2Z"/>',
  knife: '<path d="M5 19L17 5l2 2-11 14zM4 20l3-1" />',
  star: '<path d="M12 2l2.9 6.2 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.2 1.3-6.6L2.5 9l6.6-.8z"/>',
  skull: '<path d="M12 3c-5 0-8 3-8 7 0 3 1.500 4.500 3 5.500V20h10v-4.500c1.500-1 3-2.500 3-5.500 0-4-3-7-8-7z"/><path d="M9 11h.1M15 11h.1M10 20v-3M14 20v-3" fill="none"/>',
  leaf: '<path d="M5 19C4 9 10 4 20 4c0 10-5 16-15 15zM5 19l9-9" />',
  drop: '<path d="M12 3s7 7.500 7 12a7 7 0 0 1-14 0c0-4.500 7-12 7-12z"/>',
  hex: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z" fill="none"/><path d="M12 8v5" fill="none"/><circle cx="12" cy="16.5" r="1.3"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none"/><circle cx="12" cy="12" r="3"/>',
  sun: '<circle cx="12" cy="12" r="4.500"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" fill="none"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 13h16a3 3 0 1 1-3 3M3 18h7" fill="none"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.5-8 5.500 5.500 0 0 1 10.500 1A3.500 3.500 0 0 1 17 18z"/>',
  book: '<path d="M4 5c4-1 6 0 8 2 2-2 4-3 8-2v13c-4-1-6 0-8 2-2-2-4-3-8-2z"/><path d="M12 7v13" fill="none"/>',
  ghost: '<path d="M14 4a7 7 0 0 1 7 7v9l-2.3-1.6L16.4 20l-2.4-1.6L11.6 20V11a7 7 0 0 1 2.4-7z"/><path d="M8 7a7 7 0 0 0-5 6.5V20M5.5 9.5v9" fill="none" opacity=".55"/>',
  rune: '<circle cx="12" cy="12" r="9" fill="none"/><path d="M12 5l5 12H7z" fill="none"/><circle cx="12" cy="13" r="2"/>',
  fang: '<path d="M4 4h16l-3 6-2-2-3 12-3-12-2 2z"/>',
};
const svg = (k, c) => `<svg viewBox="0 0 24 24" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="${c}" fill-opacity=".44">${ICON[k] || ICON.star}</svg>`;

export const initCombat = (cx) => {
  const { g, ui, css, HERO, getLeader, setLeader, getW, getEnts, tileAt, roomAt, walkAt, gY, seenAt, shown, toast, teleport, cancelWalk, walkToXZ, setKeys, stage, isMoving } = cx;
  const ang = (dx, dz) => Math.atan2(dx, dz);

  // ------------------------------------------------------------------ enemies (data lives in sim/combat-rules.js)
  const crowd = createCrowdEngine(g, cx.fogUni);
  const mobGrid = createGrid(3.0);
  let warmed = false, warming = null;
  let arrowInst = null, knifeInst = null, gemInsts = [];
  const hammerPool = [], decals = [];
  const warm = () => warming ||= (async () => {
    await earthReady;
    await crowd.warmRegistry(MOB, CROWD_CAP);
    const arrT = await inst('arrow_bow.gltf'); arrowInst = createModelPool(g, arrT, 420, { baseScale: 0.55 });
    const knfT = await inst('dagger.gltf'); knifeInst = createModelPool(g, knfT, 180, { baseScale: 0.42, rotX: Math.PI / 2 });
    for (let i = 0; i < 6; i++) { const o = await inst('paladin_hammer.gltf'), w = new THREE.Group(); tameMetal(o); o.scale.setScalar(0.45); w.add(o); w.visible = false; g.add(w); hammerPool.push(w); }
    // Same stock KayKit gem models batched into 3 InstancedMeshes (300+ gems = 3 draw calls total!)
    const gFiles = [['Gem_Small.gltf', 1.5], ['Gem_Medium.gltf', 1.0], ['Gem_Large.gltf', 0.6]];
    gemInsts = await Promise.all(gFiles.map(async ([f, sc]) => {
      const o = await inst(f);
      return createModelPool(g, o, 140, { baseScale: sc });
    }));
    warmed = true;
  })();

  // ------------------------------------------------------------------ state (pure helpers live in sim/combat-rules.js)
  const abRank = (i) => abRankFor(CUR.pm, i);
  const abInfo = (P) => (P.H.kit ? P.H.kit.ab.map((a) => ({ name: a.name, key: a.key, color: a.color, desc: a.desc })) : []);
  const mods = baseMods();
  // Every hero (you, AI teammates, other players) is a "player" with its own state H. The kit code reads the current hero through H and L();
  // as(P, fn) runs fn as that hero, and delayed effects (after, spawn, shots) remember who cast them. P.perks is what the hero picked; P.pm the resulting multipliers.
  const P0 = { id: 0, slot: 0, host: true, ai: false, H: mkH(), ent: null, flow: { key: '', d: new Map(), t: 0 }, perks: {}, pm: hm(), brain: { retreat: false, t: 0 } };
  const players = [P0]; let H = P0.H, CASTER = null, CUR = P0;
  const enter = (P) => { CUR = P; H = P.H; CASTER = P.host ? null : P.ent; };
  const as = (P, fn) => { if (P === CUR) return fn(); const o = CUR; enter(P); try { return fn(); } finally { enter(o); } };
  // A ranked-up ability scales H.dmg while it casts; delayed parts (after, spawn, shots) pin that same value so the rank still counts when they land.
  const pin = (dm, fn) => { const o = H.dmg; H.dmg = dm; try { return fn(); } finally { H.dmg = o; } };
  const after = (sec, fn) => { const P = CUR, dm = H.dmg; afterCore(sec, () => as(P, () => pin(dm, fn))); };
  const spawn = (fx) => { const P = CUR, dm = H.dmg, u = fx.update; return spawnCore({ ...fx, update: (dt) => as(P, () => pin(dm, () => u(dt))) }); };
  const R = { on: false, over: false, endless: false, allBots: false, t: 0, len: 180, diff: 'standard', kills: 0, towerKills: 0, towerDmg: 0, taken: 0, deaths: 0, gems: 0, lords: 0, hunt: { portals: 0, camps: 0, chests: 0, minis: 0 }, picking: false, dirty: false, look: {}, team: window.__PLAY ? 4 : 1, ghost: false, kinds: {}, extract: null, dm: null, beamed: false, mut: null, lastMut: '', event: null, lastEv: '', nextEvAt: 95, adapt: 1 };
  // Online play: the host's browser runs the real game; guests ("ghost" mode) only show what the host reports and send their moves and button presses.
  // baseKey: keyframe number the host is building deltas on; keySeq: keyframe this guest has applied (-1 = none, so deltas wait); paused: this guest's world holds still while the link or host is away
  const NET = { host: false, ev: [], gid: 0, hsig: '', hsT: 0, snapT: 0, my: 0, ep: 0, cur: {}, pend: new Set(), pressT: [0, 0, 0], wave: '', alive: 0, wvT: 0, wv: null, key: 0, pred: [], bytes: 0, baseKey: 0, keySeq: -1, askedT: 0, paused: false, delay: NET_DELAY };
  // a cast is time-critical: send it the moment it happens instead of waiting for the next world update
  const netEv = (e, d) => { if (!NET.host) return; NET.ev.push({ e, ...d }); if (e === 'cast' && NET.out) NET.out({ t: 's', to: 'all', ev: NET.ev.splice(0) }); };
  let mobs = [], live = [], uid = 0; const mobById = new Map(), iterMobs = [], gems = [], shots = [], floats = [], fxList = [];
  const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeCol = (c) => (typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c) ? c : '#ffd34d');
  const fillLive = (skipSpawn = false) => {
    live.length = 0;
    for (let i = 0; i < mobs.length; i++) {
      const m = mobs[i];
      if (m.state !== 'dead' && (!skipSpawn || m.state !== 'spawn')) live.push(m);
    }
  };
  const copyMobs = () => { iterMobs.length = mobs.length; for (let i = 0; i < mobs.length; i++) iterMobs[i] = mobs[i]; return iterMobs; };
  const dir = { next: 2, acc: 0, lord: 100, n: 0 };
  const L = () => CASTER || getLeader();
  // enemy pressure grows strongly with team size so waves demand 75-80% of the squad's focus
  const pressure = () => calcPressure(players);

  // ------------------------------------------------------------------ damage numbers, hit sounds
  let hitSfxT = 0;
  const floater = (x, y, z, text, color = '#fff', k = 1, opt = null) => {
    const a = opt?.alpha ?? 1, dx = opt?.dx ?? 0;
    if (a < 0.7 && floats.length > 26) return; // keep background ally/tower numbers from ever drowning out YOUR hits!
    floats.push({ x: x + rand(-0.22, 0.22), y, z, text, color, k, a, dx, t: 0 });
    if (floats.length > 64) floats.shift();
  };
  const hitSound = (kind = 'blade', pos = null) => {
    if (kind === 'magic') return;
    if (hitSfxT <= 0) {
      hitSfxT = 0.09;
      if (kind === 'arrow') (sfx.arrowHit || sfx.thud)?.(pos);
      else (sfx.bladeHit || sfx.crack)?.(pos);
    }
  };

  // ------------------------------------------------------------------ mobs
  // attract mode (the live bots-only match): runs with real rules and notifies the spectator layer when a match ends
  const ATT = { on: false, progOv: null, onEnd: null };
  const prog = () => ATT.progOv ?? R.t / R.len;
  // run stats per player (damage, kills, revives, falls, damage taken), a team timeline sampled once a second, and the moments that mark it
  const ST = new Map(), stOf = (P) => { let s = ST.get(P); if (!s) ST.set(P, s = { dmg: 0, heals: 0, kills: 0, rev: 0, deaths: 0, taken: 0, hitAt: -99, up: 0, pts: [] }); return s; };
  const TL = [], EV = []; let tlAcc = 0;
  const hpMul = () => {
    const df = getDifficulty(R.diff);
    return calcHpMul({ prog: prog(), lvl: P0.H.lvl, pressure: pressure(), extractCharging: !!R.extract?.charging, dmOn: !!R.dm?.on, dmRound: R.dm?.round || 0 }) * df.hp * (R.adapt || 1);
  };
  const dmgMul = (m) => {
    const df = getDifficulty(R.diff);
    return calcDmgMul(m, { prog: prog(), extractCharging: !!R.extract?.charging, dmOn: !!R.dm?.on, dmRound: R.dm?.round || 0, pressure: pressure() }) * df.dmg;
  };
  const SWARM_TINTS = [0xffffff, 0xeae0cf, 0xd4e3d0, 0xf2dcd0, 0xc8d7ea, 0xe5d4ea];
  const addMob = (type, x, z, o = {}) => {
    const d = o.def || MOB[type];
    const vary = !d.elite && !o.lair;
    const tint = d.tint || (vary ? SWARM_TINTS[Math.floor(Math.random() * SWARM_TINTS.length)] : null);
    const c = o.c || crowd.spawn(d, tint); if (!c) return null;
    const bossScale = d.boss ? (1 + 0.35 * (pressure() - 1)) : 1;
    const hp = Math.round((o.hp || d.hp) * (o.lair ? bossScale : hpMul()));
    const sc = (o.sc || d.sc || 1) * (vary ? rand(0.84, 1.18) : 1);
    const id = o.id || ++uid;
    const m = {
      type, d, c, x, z, y: 0, hp, max: hp, state: o.sleep ? 'idle' : 'spawn', t: 0, ry: 0, vx: 0, vz: 0, kx: 0, kz: 0,
      stun: 0, slow: 0, slowT: 0, cdT: rand(0.2, 0.9), rad: d.rad, id, vis: false, anim: '', hitT: 0, slamT: rand(2.5, 4.5),
      elemCd: rand(6.5, 9.5), spMul: vary ? rand(0.86, 1.16) : 1, flank: vary ? rand(-1.55, 1.55) : 0,
      home: o.home || null, lair: o.lair || null, own: !o.c, name: o.name || d.name, tag: d.tag || '',
      stuck: 0, hit: false, kind: o.kind || type, tierMul: o.tierMul || 1, phase: 1, phaseCol: 0, phaseGlow: 0,
    };
    m.c.resetPose?.();
    m.c.wrap.scale.setScalar(sc); m.sc = sc; m.c.wrap.position.set(x, gY(tileAt(x, z), x, z), z); m.c.wrap.visible = false;
    m.c.mixer.sleep = cx.deepFog ? cx.deepFog(x, z) : false;
    m.nap = m.c.mixer.sleep;
    mobs.push(m); mobById.set(id, m); if (m.state === 'spawn') play(m, 'Spawn_Ground', true); else play(m, 'Idle_A');
    return m;
  };
  const play = (m, name, once = false, speed = 1) => { const key = name + (once ? '!' : ''); if (m.anim === key && !once) return; m.anim = key; m.c.play(name, { once, speed, fade: once ? 0.06 : 0.15 }); };
  const mobY = (m) => gY(tileAt(m.x, m.z), m.x, m.z);
  const retire = (m) => {
    m.c.resetPose?.(); m.c.wrap.visible = false; m.c.mixer.sleep = true;
    const idx = mobs.indexOf(m); if (idx >= 0) mobs.splice(idx, 1);
    if (mobById.get(m.id) === m) mobById.delete(m.id);
    if (m.own) { if (m.c.isVat) m.c.release(); else m.c.wrap.scale.setScalar(m.d.sc || 1); }
  };
  const aggro = (m) => {
    if (m.state !== 'idle') return;
    // Dynamically calibrate the Raid Boss's HP on first engagement to guarantee an epic 3.5-4.5 min 4-phase encounter
    if (m.d?.boss && !m.bossScaled && !R.ghost) {
      m.bossScaled = true;
      const targetHp = raidBossHpFor(players.length, P0.H.lvl || 16);
      m.max = targetHp; m.hp = targetHp;
    }
    for (const o of mobs) if (o.state === 'idle' && (o === m || (m.lair && o.lair === m.lair))) { o.state = 'chase'; o.t = 0; play(o, 'Running_A'); }
  };
  const kill = (m, fromTower = false) => {
    if (m.state === 'dead') return;
    const gh = R.ghost;
    m.state = 'dead'; m.t = 0; m.lift = null; m.stun = 0; m.hitT = 0; m.tAcc = 0; m.sinkPuff = false;
    m.deathDur = m.c.dur ? Math.min(2.2, Math.max(0.75, m.c.dur('Death_A'))) : 0.85;
    m.sinkDur = m.d.boss ? 2.0 : m.d.elite ? 1.55 : 1.25;
    if (m.c.isVat) m.c.setFlash(0);
    else { m.c.mixer.sleep = false; m.nap = false; }
    if (!gh) {
      R.kills++;
      if (fromTower) R.towerKills = (R.towerKills || 0) + 1;
      else stOf(CUR).kills++;
      R.kinds[m.name] = (R.kinds[m.name] || 0) + 1;
    }
    if (H.target === m) H.target = null;
    play(m, 'Death_A', true); sfx.shatter?.({ x: m.x, z: m.z });
    if (!gh) {
      const n = m.d.gems || 1, big = n >= 8, each = big ? 3 : 1, pieces = Math.ceil(n / each);
      for (let i = 0; i < pieces; i++) dropGem(m.x, m.z, Math.min(each, n - i * each));
      netEv('kill', { id: m.id, by: fromTower ? 0 : CUR.nid });
    }
    debris(V(m.x, 0.6, m.z), { n: m.d.elite ? 16 : 7, speed: 4, colors: [0xe8e2d0, 0xcfc8b4], size: 0.1, life: 2.2 });
    if (m.d.boss) {
      hitstop(95); shake(0.65);
      if (!gh && R.milestones && !R.milestones.bossDead) R.milestones.bossDead = Math.round(R.t);
    }
    killFx(m);
    const v = H.v;
    if (!gh && !fromTower) {
      if (CUR.pm.kh && !H.dead && R.t - (H.khAt || 0) >= 0.4) { H.khAt = R.t; H.hp = Math.min(H.max, H.hp + CUR.pm.kh); }
      // Balanced sustain: Paladin Radiant Blows & Necro Soul Harvest use an internal cooldown so 1,000-mob AoE never makes a hero immortal!
      if (v.killHeal && !H.dead && R.t - (H.kh2At || 0) >= 0.45) {
        H.kh2At = R.t;
        const h = Math.max(1, Math.round(H.max * Math.min(0.014, v.killHeal)));
        H.hp = Math.min(H.max, H.hp + h); stOf(CUR).heals += h;
        floater(L().x, g0y(L()) + 1.4, L().z, '+' + h, '#ffd27a', 0.85);
      }
      if (v.souls && !H.dead) {
        H.souls = Math.min(30, H.souls + 1);
        if (R.t - (H.soulAt || 0) >= 0.5) { H.soulAt = R.t; const h = Math.min(3, Math.max(1, Math.round(H.max * 0.01))); H.hp = Math.min(H.max, H.hp + h); stOf(CUR).heals += h; }
      }
    }
    if (m.d.elite) { if (!gh) R.lords++; sfx.boom(0.5); shake(0.6); toast(`<b style="color:#ffb83a">${m.name.toUpperCase()}</b> FELLED · +${m.d.gems || 1} team XP`, '#ffb83a'); }
    if (m.lair && !gh) {
      const left = mobs.filter((o) => o.lair === m.lair && o.state !== 'dead').length;
      if (!left) {
        m.lair.cleared = true; if (m.lair.kind === 'camp') { R.hunt.camps++; toast('<b style="color:#ff9a4a">GUARD CAMP CLEARED</b>', '#ff9a4a'); } else if (m.lair.kind === 'mini') R.hunt.minis++;
        wemit('lair', { kind: m.lair.kind, x: m.lair.t.x, z: m.lair.t.z });
      }
    }
  };
  // what the fallen leave behind depends on who killed them: soft, matte, organic ground soaks that fit KayKit's stylized terrain (no cartoon outlines)
  const decalGeo = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
  const splatCache = new Map();
  const splatTex = (color) => {
    const k = color + ':' + Math.floor(rand(0, 3));
    if (!splatCache.has(k)) {
      const c = document.createElement('canvas'); c.width = c.height = 192; const x = c.getContext('2d');
      const col = new THREE.Color(color), r0 = Math.round(col.r * 255), g0 = Math.round(col.g * 255), b0 = Math.round(col.b * 255);
      const dark = `rgba(${Math.round(r0 * 0.55)},${Math.round(g0 * 0.55)},${Math.round(b0 * 0.55)},`;
      const mid = `rgba(${r0},${g0},${b0},`;
      const dab = (cx, cy, rad, alpha) => {
        const gr = x.createRadialGradient(cx, cy, rad * 0.12, cx, cy, rad);
        gr.addColorStop(0, dark + (alpha * 0.95).toFixed(2) + ')');
        gr.addColorStop(0.55, mid + (alpha * 0.72).toFixed(2) + ')');
        gr.addColorStop(0.85, mid + (alpha * 0.25).toFixed(2) + ')');
        gr.addColorStop(1, mid + '0)');
        x.fillStyle = gr; x.beginPath(); x.arc(cx, cy, rad, 0, 6.283); x.fill();
      };
      // soft central soak + 4 overlapping organic lobes + a few muted droplets
      dab(96, 96, rand(34, 44), 0.78);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283 + rand(-0.4, 0.4), d = rand(14, 28); dab(96 + Math.cos(a) * d, 96 + Math.sin(a) * d, rand(18, 28), 0.58); }
      for (let i = 0; i < 6; i++) { const a = rand(0, 6.283), d = rand(38, 66); dab(96 + Math.cos(a) * d, 96 + Math.sin(a) * d, rand(5, 11), 0.46); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; splatCache.set(k, t);
    }
    return splatCache.get(k);
  };
  const stain = (x, z, color, r = 0.65) => {
    let d = decals.length < 40 ? null : decals.shift(); if (!d) { d = { o: new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })), t: 0 }; g.add(d.o); }
    decals.push(d); d.t = 0; d.r = r * rand(0.75, 1.15); d.o.material.map = splatTex(color); d.o.material.color.set(0xffffff); d.o.material.opacity = 0.62; d.o.scale.setScalar(d.r * 1.1); d.o.rotation.y = rand(0, 6.28); d.o.position.set(x + rand(-0.25, 0.25), gY(tileAt(x, z), x, z) + 0.05, z + rand(-0.25, 0.25)); d.o.visible = true;
  };
  const updateDecals = (dt) => { for (const d of decals) { d.t += dt; if (d.t > 12) d.o.material.opacity = Math.max(0, 0.62 - (d.t - 12) * 0.14); if (d.o.material.opacity <= 0) d.o.visible = false; } };
  const clearDecals = () => { for (const d of decals) { g.remove(d.o); d.o.material.dispose(); } decals.length = 0; };
  const killFx = (m) => {
    const th = H.v.kill; if (!th) return; const p = pos3(m.x, m.z, 0.5 * m.sc), s = m.d.elite ? 2 : 1;
    switch (th) {
      case 'steel': sparks(p, { n: 12 * s, speed: 6, color: 0xcfe8ff, mult: 6, life: 0.35 }); break;
      case 'holy': ring(pos3(m.x, m.z, 0.1), { r: 1.3 * s, color: 0xffe08a, life: 0.5, mult: 3 }); sparks(p, { n: 10 * s, speed: 2.5, dir: V(0, 1, 0), cone: 0.5, color: 0xffe08a, mult: 6, life: 0.9, grav: -1.2 }); break;
      case 'blood': debris(p, { n: 8 * s, speed: 4.5, colors: [0x6e181c, 0x8a2228, 0x4a1014], size: 0.08, life: 1.1, up: 1.1 }); puff(p, { size: 0.55, grow: 1.4, life: 0.5, color: 0x5c161b, mult: 1, rise: 0.12, a0: 0.36 }); stain(m.x, m.z, 0x6b181c, 0.72 * s); break;
      case 'leaf': sparks(p, { n: 9 * s, speed: 3, dir: V(1, 0.6, 0.3), cone: 1.2, color: 0x7be06a, mult: 5, life: 0.9, grav: 1, size: 1.1 }); break;
      case 'flash': flash(p, { color: 0xffffff, k: 6, life: 0.14, dist: 5 }); sparks(p, { n: 8 * s, speed: 7, color: 0xffffff, mult: 6, life: 0.2 }); break;
      case 'smoke': puff(p, { size: 0.8, grow: 1.8, life: 0.9, color: 0x4a4560, mult: 1, rise: 0.5, a0: 0.55 }); puff(p, { size: 0.5, grow: 1.6, life: 0.7, color: 0x5a5470, mult: 1, rise: 0.8, a0: 0.45 }); break;
      case 'ink': debris(p, { n: 7 * s, speed: 4, colors: [0x2a2444, 0x483b7a], size: 0.08, life: 1.0 }); stain(m.x, m.z, 0x3b3168, 0.65 * s); break;
      case 'arcane': sparks(p, { n: 12 * s, speed: 5, color: 0xc9a6ff, mult: 6, life: 0.4 }); break;
      case 'bubble': sparks(p, { n: 9 * s, speed: 1.6, dir: V(0, 1, 0), cone: 0.8, color: 0x7dffc8, mult: 5, life: 1.0, grav: -1.5, size: 1.3 }); stain(m.x, m.z, 0x2c7d5c, 0.55 * s); break;
      case 'soul': sparks(p, { n: 6 * s, speed: 2, dir: V(0, 1, 0), cone: 0.25, color: 0x9dff7a, mult: 8, life: 1.4, grav: -2.5, size: 1.4 }); break;
      case 'star': sparks(p, { n: 12 * s, speed: 5, color: 0xff9ae0, mult: 7, life: 0.5, size: 1.3 }); star(p, { size: 0.9, color: 0xffb0ec, mult: 5, life: 0.35 }); break;
      case 'mist': puff(p, { size: 0.85, grow: 1.8, life: 1.1, color: 0x751924, mult: 1, rise: 0.15, a0: 0.32 }); debris(p, { n: 5 * s, speed: 3, colors: [0x6e181c, 0x4e1018], size: 0.07, life: 0.9 }); break;
    }
  };
  const hurt = (m, amt, o = {}) => {
    if (m.state === 'dead' || m.state === 'spawn') return 0;
    // Never let stray AoE/cleaves accidentally pull a sleeping Mini-Boss or Raid Boss that is still covered in clouds!
    if (m.state === 'idle' && (m.kind === 'mini' || m.d.boss)) {
      const sv = seenAt ? seenAt(m.x, m.z) : (m.vis ? 1 : 0);
      if (!R.reveal && sv < 0.75) return 0;
    }
    if (R.ghost) { // a guest only shows the hit; the host decides the damage
      const d0 = Math.max(1, Math.round(amt * H.dmg)), crit = !o.raw && !o.noCrit && Math.random() < 0.1; m.hitT = 0.12;
    const isMyGhostHit = !o.tower && CUR === P0 && !P0.ai;
    const shownD = crit ? Math.round(d0 * 1.8) : d0;
    floater(m.x, mobY(m) + m.sc * 1.05, m.z, isMyGhostHit && crit ? `${shownD}!` : String(shownD), isMyGhostHit ? (crit ? '#ffd84d' : '#ffffff') : '#b8c6df', isMyGhostHit ? (crit ? 1.62 : 1.12) : 0.54, isMyGhostHit ? null : { alpha: 0.44 });
      if (!o.quiet) { sparks(V(m.x, mobY(m) + 0.6 * m.sc, m.z), { n: 4, speed: 3, color: crit ? 0xffd34d : 0xfff0c0, mult: 5, life: 0.25 }); hitSound(o.hitKind || 'blade', { x: m.x, z: m.z }); }
      return d0;
    }
    const v = H.v, vm = (v.vsSlow && m.slow ? v.vsSlow : 1) * (v.souls ? 1 + 0.015 * H.souls : 1);
    const crit = !o.raw && !o.noCrit && Math.random() < 0.1 + (v.crit || 0) + CUR.pm.crit, hexMul = m.hexT > 0 ? 1.25 : 1;
    // Squad-commitment check: Mini-Bosses & Boss Golem harden against solo/under-staffed (<50% squad) cheese!
    const sqChk = !o.tower ? bossSquadCheck(m, players, posOf) : { short: false };
    const wardMul = (sqChk.short ? 0.42 : 1) * (m.d.boss && raidBoss ? raidBoss.dmgTakenMul() : 1);
    if (sqChk.short && (!m.wardWarnT || R.t > m.wardWarnT)) {
      m.wardWarnT = R.t + 3.2;
      floater(m.x, mobY(m) + m.sc * 1.45, m.z, `WARD · Need ${sqChk.need}+ heroes!`, '#ffb83a', 1.15);
    }
    if (m.d.boss && raidBoss?.isShielded?.()) raidBoss.hitNearbyCrystal(m.x, m.z, 9.5, amt * (H.dmg || 1) * 0.45);
    const d = o.raw ? Math.max(1, Math.round(amt * hexMul * wardMul)) : Math.max(1, Math.round(amt * H.dmg * vm * (m.d.elite ? CUR.pm.elite * (v.vsElite || 1) : 1) * (H.buff > 0 ? 1.3 : 1) * (mods.surge > 0 ? 1.35 : 1) * hexMul * wardMul * (crit ? 1.8 : 1)));
    m.hp -= d; m.hitT = 0.12;
    if (m.d.boss && raidBoss) {
      const floor = Math.ceil(m.max * raidBoss.phaseFloorRatio(m));
      if (floor > 0 && m.hp < floor) m.hp = floor;
    }
    if (o.tower) {
      R.towerDmg = (R.towerDmg || 0) + d;
    } else {
      H.calm = 0; const stc = stOf(CUR); stc.dmg += d; stc.hitAt = R.t;
    }
    const isMyHit = !o.tower && CUR === P0 && !P0.ai;
    if (isMyHit) {
      floater(m.x, mobY(m) + m.sc * 1.1, m.z, crit ? `${d}!` : String(d), crit ? '#ffd84d' : m.hexT > 0 ? '#7dffc8' : '#ffffff', crit ? 1.62 : 1.12);
    } else if (o.tower) {
      floater(m.x, mobY(m) + m.sc * 0.9, m.z, String(d), '#e6c88a', 0.52, { alpha: 0.42 });
    } else {
      floater(m.x, mobY(m) + m.sc * 0.9, m.z, String(d), '#b8c6df', 0.54, { alpha: 0.44 });
    }
    if (o.kb) { const a = ang(m.x - L().x, m.z - L().z), k = m.d.elite ? o.kb * 0.35 : o.kb; m.kx += Math.sin(a) * k * 3; m.kz += Math.cos(a) * k * 3; }
    if (o.stun && !m.d.boss) m.stun = Math.max(m.stun, m.d.elite ? o.stun * 0.4 : o.stun);
    if (o.slow) { m.slow = o.slow; m.slowT = o.slowT || 2.5; }
    if (o.hexT) { m.hexT = Math.max(m.hexT || 0, o.hexT); }
    if (o.dot) { m.dot = { dps: o.dot, t: o.dotT || 3 }; m.dotAcc = 0; }
    if (!o.quiet) {
      sparks(V(m.x, mobY(m) + 0.6 * m.sc, m.z), { n: 4, speed: 3, color: crit ? 0xffd34d : 0xfff0c0, mult: 5, life: 0.25 });
      if (m.vis && S.juice) {
        if (m.c.isVat) m.c.setFlash(0.85);
        else { setEmissive(m.c.wrap, 0xffffff, 0.75); afterCore(0.08, () => { if (m.c?.wrap) setEmissive(m.c.wrap, m.phaseCol || 0, m.phaseGlow || 0); }); }
      }
      hitSound(o.hitKind || (o.tower ? 'arrow' : 'blade'), { x: m.x, z: m.z });
    }
    if (m.hp <= 0) kill(m, !!o.tower);
    else {
      if (m.state === 'idle') aggro(m);
      // Mini-boss 50% enrage (Boss Golem's full 4-phase WoW raid mechanics run inside raidBoss.tick!)
      if (!R.ghost && m.kind === 'mini' && !m.p50 && m.hp <= m.max * 0.5) {
        m.p50 = true;
        const arch = m.arch || MINI_ARCHETYPES[0];
        m.phase = 2; m.phaseCol = arch.col; m.phaseGlow = arch.glow; setEmissive(m.c.wrap, m.phaseCol, m.phaseGlow);
        if (arch.id === 'ravager') m.d = { ...m.d, sp: m.d.sp * 1.25 };
        banner(`${arch.name.toUpperCase()} · ENRAGED`, '#' + arch.col.toString(16).padStart(6, '0'), arch.callout);
        slamFx(m.x, m.z, arch.slamR || 3.6, false);
        arch.summon.forEach((st, idx) => {
          const a = (idx / arch.summon.length) * 6.283;
          addMob(st, m.x + Math.cos(a) * 2.2, m.z + Math.sin(a) * 2.2);
        });
      }
      if (!m.d.elite && !o.stun && m.state === 'chase' && Math.random() < 0.3) { m.stun = Math.max(m.stun, 0.25); play(m, 'Hit_A', true); }
    }
    return d;
  };
  const mobsNear = (x, z, r) => mobGrid.inRadius(x, z, r);

  // ------------------------------------------------------------------ flow fields (pure hex pathing lives in sim/flow.js)
  let structs = [];
  const postFlow = { key: '', d: new Map(), structAt: new Map() };
  const nearestS = (m) => nearestStruct(structs, m.x, m.z);
  // a mob re-picks its nearest structure about four times a second (or at once when buildings are added or lost), not every frame
  const nearestSCached = (m, dt) => {
    m.sT = (m.sT ?? rand(0, 0.25)) - dt;
    if (m.sT <= 0 || m.sN !== structs.length || (m.sC && m.sC.hp !== undefined && m.sC.hp <= 0)) { m.sC = nearestS(m); m.sN = structs.length; m.sT = rand(0.2, 0.3); }
    return m.sC;
  };
  const refreshPostFlow = (force) => buildPostFlow(getW(), structs, tileAt, postFlow, force);
  const nextBreachStep = (m) => nextBreachFrom(getW(), postFlow, tileAt, m);
  const refreshFlow = (force) => { for (const P of players) refreshFlowFor(P, force); refreshPostFlow(force); };
  const refreshFlowFor = (P, force) => {
    const flow = P.flow, f = (P.H.dead && structs[0]) || (P.host ? getLeader() : P.ent), W = getW(), h = tileAt(f.x, f.z); if (!h || !W) return; const k = h.q + ',' + h.r;
    if (!force && k === flow.key && flow.t < 1) return; flow.key = k; flow.t = 0;
    flow.d = floodFrom(W, h);
  };
  // a camp's way home, computed once per camp and world: leashed mobs path around water and bridge corners instead of walking straight into them
  const homeFlows = new WeakMap();
  const homeFlow = (m) => {
    const W = getW(), h = m.home && tileAt(m.home.x, m.home.z); if (!W || !h) return { d: new Map() };
    let byHome = homeFlows.get(W); if (!byHome) homeFlows.set(W, byHome = new Map());
    const k = h.q + ',' + h.r; if (!byHome.has(k)) byHome.set(k, { d: floodFrom(W, h) });
    return byHome.get(k);
  };
  const clearLine = (x0, z0, x1, z1) => {
    const d = dist(x0, z0, x1, z1), n = Math.ceil(d / 0.5); let prev = tileAt(x0, z0);
    for (let i = 1; i <= n; i++) {
      const x = lerp(x0, x1, i / n), z = lerp(z0, z1, i / n), T = tileAt(x, z);
      if (!isWalkable(T) || !walkAt(x, z)) return false;
      if (T !== prev) { if (!canStep(prev, T)) return false; prev = T; }
    }
    return true;
  };
  const stepToward = (m, tx, tz, flow = CUR.flow) => stepTowardTile(getW(), flow, tileAt, m, tx, tz, clearLine);
  const moveMob = (m, dx, dz, sp, dt, glide) => {
    const l0 = Math.hypot(dx, dz) || 1;
    // Gently steer mobs on a bridge back toward the plank centerline so Mini-Bosses/Warlords never rub or snag on railings
    const curT = tileAt(m.x, m.z);
    if (curT?.type === 'bridge') {
      const dv = DIRS[curT.bdir], vx = 2 * dv[0] + dv[1], vz = 1.7320508 * dv[1], vl = Math.hypot(vx, vz) || 1;
      const px = -vz / vl, pz = vx / vl, off = (m.x - curT.x) * px + (m.z - curT.z) * pz;
      if (Math.abs(off) > 0.1) { dx = dx / l0 - px * off * 1.4; dz = dz / l0 - pz * off * 1.4; }
    }
    const l = Math.hypot(dx, dz) || 1, st = sp * dt / l, nx = m.x + dx * st, nz = m.z + dz * st;
    if (glide) { const r = cx.slideMove(m.x, m.z, dx, dz, st * l, m); if (!r) return false; m.x = r[0]; m.z = r[1]; return true; }
    if (roomAt(nx, nz, m.x, m.z)) { m.x = nx; m.z = nz; return true; }
    if (roomAt(nx, m.z, m.x, m.z)) { m.x = nx; return true; }
    if (roomAt(m.x, nz, m.x, m.z)) { m.z = nz; return true; }
    // Diagonal slide fallback lets mobs glide onto 60-degree hex bridges and ramps instead of freezing on X/Z axes
    const r = cx.slideMove?.(m.x, m.z, dx, dz, st * l, m);
    if (r) { m.x = r[0]; m.z = r[1]; return true; }
    return false;
  };

  // ------------------------------------------------------------------ physical AoE telegraphs:
  // RED/CRIMSON = HOSTILE DANGER (HURTS YOU!) | CYAN/GOLD = FRIENDLY SPELL (SAFE!)
  const telegraph = (x, z, r, dur, done, school = 'fire') => {
    const y = gY(tileAt(x, z), x, z), c = V(x, y, z);
    if (school === 'friendly') {
      // Safe friendly targeting glow (cyan + warm gold) — visually impossible to mistake for hostile red danger!
      ring(V(x, y + 0.14, z), { r, color: 0x66e0ff, life: dur, mult: 2.6 });
      let t = 0;
      spawn({ update(dt) {
        t += dt;
        if (Math.random() < dt * 18) {
          const a = rand(0, 6.283), d = Math.sqrt(Math.random()) * r * 0.92;
          sparks(V(x + Math.cos(a) * d, y + 0.15, z + Math.sin(a) * d), { n: 1, speed: 1.5, dir: V(0, 1, 0), cone: 0.25, color: 0x66e0ff, mult: 5, life: 0.5, grav: -0.9, size: 0.5 });
        }
        if (t >= dur) { done(); return false; } return true;
      } });
      return;
    }
    if (school === 'wind') {
      let t = 0;
      spawn({ update(dt) {
        t += dt;
        if (Math.random() < dt * 22) { const a = rand(0, 6.283), d = Math.sqrt(Math.random()) * r; sparks(V(x + Math.cos(a) * d, y + 0.2, z + Math.sin(a) * d), { n: 1, speed: 1.8, dir: V(0, 1, 0), cone: 0.4, color: 0xffd27a, mult: 5, life: 0.55, grav: -1, size: 0.55 }); }
        if (Math.random() < dt * 8) { const a = rand(0, 6.283), d = Math.random() * r; puff(V(x + Math.cos(a) * d, y + 0.15, z + Math.sin(a) * d), { size: 0.6, grow: 1.5, life: 0.7, color: 0xd0c2a8, rise: 0.35, drift: 0.9, a0: 0.28 }); }
        if (t >= dur) { done(); return false; } return true;
      } });
      return;
    }
    // Hostile Enemy Danger Zone: unmistakable pulsing crimson hazard perimeter + trembling earth + crimson sparks!
    const hazMat = new THREE.MeshBasicMaterial({ color: 0xff2236, transparent: true, opacity: 0.30, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const rimMat = new THREE.MeshBasicMaterial({ color: 0xff4050, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 36).rotateX(-Math.PI / 2), hazMat); disc.position.set(x, y + 0.12, z);
    const rim = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.1, r - 0.16), r, 36).rotateX(-Math.PI / 2), rimMat); rim.position.set(x, y + 0.15, z);
    g.add(disc); g.add(rim);
    setSchool(school === 'earth' ? 'earth' : 'fire');
    const smp = () => { const p = blob(c, r)(); p.y = y; return p; };
    tremble(g, smp, { n: Math.min(34, Math.round(12 + r * 5)), dur, lift: 0.45 + r * 0.12 });
    let t = 0;
    spawn({ update(dt) {
      t += dt;
      const frac = Math.min(1, t / Math.max(0.05, dur));
      disc.scale.setScalar(0.25 + 0.75 * frac);
      hazMat.opacity = 0.16 + 0.28 * frac;
      rimMat.opacity = 0.65 + 0.35 * Math.sin(t * 22);
      if (Math.random() < dt * 18) {
        const a = rand(0, 6.283), px = x + Math.cos(a) * r * 0.95, pz = z + Math.sin(a) * r * 0.95;
        sparks(V(px, y + 0.12, pz), { n: 1, speed: 1.4, dir: V(0, 1, 0), cone: 0.22, color: 0xff2e3a, mult: 5, life: 0.55, grav: -0.9, size: 0.55 });
      }
      if (t >= dur) { g.remove(disc); g.remove(rim); disc.geometry.dispose(); rim.geometry.dispose(); hazMat.dispose(); rimMat.dispose(); done(); return false; }
      return true;
    } });
  };

  // ------------------------------------------------------------------ the hero
  const kitDmg = () => H.dmg * (H.buff > 0 ? 1.4 : 1);
  const faceTo = (x, z, t = 0.4) => { const l = L(); l.ry = ang(x - l.x, z - l.z); l.face = { ry: l.ry, t }; };
  const lockAnim = (name, t, opts = {}) => { const l = L(); l.c.play(name, { once: true, fade: 0.05, ...opts }); l.was = 'act'; H.lock = t; };
  const aimDir = (tg) => { const l = L(); if (tg) { const dx = tg.x - l.x, dz = tg.z - l.z, d = Math.hypot(dx, dz) || 1; return [dx / d, dz / d]; } return [Math.sin(l.ry), Math.cos(l.ry)]; };
  const arrowShot = (dx, dz, { speed = 28, dmg = 11, pierce = false, spread = 0, life = 0.7, pool: pl = 'arrow', spin = 0, scale = 1, quiet = false, hitKind = 'arrow' } = {}) => {
    const l = L(), mp = pl === 'knife' ? knifeInst : arrowInst, o = mp?.alloc(); if (!o) return;
    const a = ang(dx, dz) + spread, ux = Math.sin(a), uz = Math.cos(a), y = gY(tileAt(l.x, l.z), l.x, l.z) + 0.75;
    const px = l.x + ux * 0.5, pz = l.z + uz * 0.5;
    o.setAim(px, y, pz, px + ux, y, pz + uz, scale, 0);
    shots.push({ o, inst: true, x: px, y, z: pz, ux, uz, vx: ux * speed, vz: uz * speed, t: 0, life, dmg, pierce, hit: new Set(), mine: true, spin, spinA: 0, scale, P: CUR, dm: H.dmg, hitKind });
    if (!quiet) sfx.swish({ x: l.x, z: l.z });
  };
  const hurtHero = (amt, src) => {
    if (H.dead || H.inv > 0 || R.over || R.ghost) return;
    const l = L(); if (H.v.dodge && Math.random() < H.v.dodge) { floater(l.x, gY(tileAt(l.x, l.z), l.x, l.z) + 1.3, l.z, 'DODGE', '#9fd8ff', 1.2); puff(pos3(l.x, l.z, 0.8), { size: 0.6, grow: 1.4, life: 0.4, color: 0x6a58ff, mult: 2, rise: 0.2, a0: 0.35 }); return; }
    amt *= (H.v.taken || 1) * CUR.pm.taken; H.hp -= amt; R.taken += amt; stOf(CUR).taken += amt; H.calm = 0; H.hitT = 0.25;
    const isMe = CUR === P0 && !P0.ai;
    if (isMe) {
      const pctHit = Math.min(1, 0.45 + (amt / Math.max(1, H.max)) * 2.4);
      vig.style.opacity = String(pctHit.toFixed(2));
      setTimeout(() => (vig.style.opacity = '0'), 240);
      setEmissive(l.c.wrap, 0xff2236, 0.85);
      setTimeout(() => setEmissive(l.c.wrap, 0, 0), 170);
      shake(Math.min(0.45, 0.22 + pctHit * 0.2));
      sfx.thud({ x: l.x, z: l.z });
      floater(l.x, gY(tileAt(l.x, l.z), l.x, l.z) + 1.5, l.z, `-${Math.round(amt)}`, '#ff2e44', 1.65, { dx: -26 });
    } else {
      floater(l.x, gY(tileAt(l.x, l.z), l.x, l.z) + 1.15, l.z, `-${Math.round(amt)}`, '#ff949e', 0.62, { alpha: 0.52 });
    }
    if (H.lock <= 0 && !H.dash) { l.c.play('Hit_A', { once: true, fade: 0.05 }); l.was = 'act'; H.lock = 0.25; }
    if (H.hp <= 0) die();
  };
  const downHero = () => {
    const l = L(); H.dead = true; H.hp = 0; H.target = null; H.dash = null; if (CUR === P0 && !P0.ai) cancelWalk(); if (CUR.brain?.work || CUR.brain?.carry) dropBusy(CUR, ''); l.c.play('Death_A', { once: true }); l.was = 'dead'; H.lock = 9;
        H.rk = 0; H.rezBy = null; H.tombT = 0; if (H.tomb) { H.tomb.dispose(); H.tomb = null; }
  };
  const die = () => {
    const l = L(); H.rt = Math.min(45, 5 + 30 * Math.min(prog(), 1.5) + 3 * R.deaths) * CUR.pm.respawn; H.rtMax = H.rt; R.deaths++; stOf(CUR).deaths++;
    const whoName = CUR === P0 && !CUR.ai ? (window.__home?.account?.()?.name || CUR.name || 'You') : ((CUR.ent?.disp || CUR.name || '').replace(/ · AI$/, '').trim() || `Bot ${Math.max(1, players.indexOf(CUR))}`);
    EV.push({ t: R.t, label: whoName + ' down', short: whoName + ' fell', kind: 'down' }); downHero(); if (CUR === P0 && !P0.ai) cx.onDeath?.(l.x, l.z); sfx.boom(0.4);
    structs = cx.structures?.() || [];
    // During the Death March, fallen stranded heroes do NOT respawn; once the last left-behind hero falls, the Death March ends!
    if (R.dm?.on) {
      H.rt = 99999; H.rtMax = 99999;
      const stillStanding = players.some((p) => !p.extracted && !p.H.dead);
      if (!stillStanding) {
        const exN = R.dm.extracted.length, rd = R.dm.round;
        const msg = exN
          ? `${exN} hero${exN === 1 ? '' : 'es'} extracted (${R.dm.extracted.join(', ')}). Left-behind squad survived ${rd} Death March round${rd === 1 ? '' : 's'}!`
          : `Nobody made the beam! The stranded squad survived ${rd} Death March round${rd === 1 ? '' : 's'}.`;
        endRun(exN > 0, msg, exN > 0 ? `PARTIAL EXTRACTION · DM RD ${rd}` : `DEATH MARCH ENDED · RD ${rd}`);
      }
      return;
    }
    if (!structs.length) {
      if (players.every((p) => p.extracted || p.H.dead)) startFall('Your whole team fell before a Command Post was built. The post is your respawn point, so build one early.', 'FALLEN', 'No Command Post to bring you back.');
      else if (CUR === P0 && !P0.ai) banner('FALLEN', '#ff6a5a', 'No Command Post yet. A teammate can revive you at your tomb.');
      return;
    }
    if (CUR === P0 && !P0.ai) banner('FALLEN', '#ff6a5a', 'A teammate can revive you at your tomb, or you return at the Command Post.');
  };
  // ---- tombs: a fallen hero sinks into the ground and leaves a tombstone. A teammate who stands beside it revives them on the spot.
  const REZ_TIME = 3.2, REZ_R = 2.8;
  const rezSim = (dt) => {
    if (R.over || fall.on) return;
    for (const P of players) {
      const q = P.H, T = q.tomb;
      if (!q.dead || !T || q.tombT < 1.3 || T.state === 'sinking') { if (q.dead) q.rezBy = null; continue; }
      let best = null, bd = REZ_R, n = 0;
      for (const Q of players) { if (Q === P || Q.H.dead || Q.H.dash) continue; const e = posOf(Q); if (!e) continue; const d = dist(e.x, e.z, T.pos.x, T.pos.z); if (d < REZ_R) { n++; if (d < bd) { bd = d; best = Q; } } }
      q.rezBy = best; q.rk = best ? Math.min(1, q.rk + dt / REZ_TIME * best.pm.rez * (1 + 0.5 * (n - 1))) : Math.max(0, q.rk - dt * 0.4);
      if (q.rk >= 1 && q.rezBy) stOf(q.rezBy).rev++; if (q.rk >= 1) as(P, () => { H.dead = false; H.hp = Math.max(1, Math.round(H.max * 0.45)); H.inv = 2.5; H.lock = 1.1; H.rt = 0; H.rezBy = null; if (CUR === P0 && !P0.ai) banner('BACK IN THE FIGHT', '#7dffa0', 'A teammate revived you.'); });
    }
  };
  const tombTick = (dt) => {
    for (const P of players) {
      const q = P.H, e = posOf(P); if (!e) continue;
      if (q.dead) {
        q.tombT = (q.tombT || 0) + dt;
        if (!q.tomb && q.tombT > 1.0) q.tomb = entomb(e.c.wrap);
        const T = q.tomb; if (!T) continue;
        if (q.rezBy && T.state !== 'sinking') {
          const qe = posOf(q.rezBy); T.channel(() => wpos(handBone(qe.c, 'r'))).set(q.rk);
          if (!qe.moving) { q.rezBy.H.lock = Math.max(q.rezBy.H.lock, 0.15); if (qe.was !== 'rez') { qe.was = 'rez'; qe.c.play('Ranged_Magic_Spellcasting_Long', { fade: 0.1 }); } }
        } else T.ch?.end();
      } else if (q.tomb) {
        const T = q.tomb; q.tomb = null; q.tombT = 0;
        if (q.rk >= 0.85 && T.state !== 'sinking') T.free({ onRise: () => { e.was = 'act'; q.lock = Math.max(q.lock, 0.9); e.c.play('Spawn_Ground', { once: true, fade: 0.05 }); } });
        else { T.crumble(); if (!(P === P0 && emerge.on)) e.c.wrap.visible = true; }
      }
    }
  };
  const clearTombs = () => { for (const P of players) { const q = P.H; if (q.tomb) { q.tomb.dispose(); q.tomb = null; const e = posOf(P); if (e) e.c.wrap.visible = true; } q.tombT = 0; q.rk = 0; q.rezBy = null; } };
  // The loss plays out (hero down, base collapsing, mobs swarming) before the stats card appears.
  const fall = { on: false, t: 0, msg: '', focus: null };
  const startFall = (msg, title, sub) => {
    if (CUR !== P0) return as(P0, () => startFall(msg, title, sub));
    if (fall.on || R.over) return;
    if (ATT.on) { R.over = true; banner(title || 'SQUAD FALLEN', '#ff6a5a', 'Starting a fresh bot match…'); ATT.onEnd?.({ win: false, msg, title }); return; }
    const l = L(), S = structs[0];
    Object.assign(fall, { on: true, t: 0, msg, focus: S ? { x: S.x, z: S.z } : null }); netEv('fall', { msg, title, sub });
    if (emerge.on) { emerge.on = false; l.c.wrap.scale.setScalar(emerge.s0); l.c.wrap.visible = true; }
    for (const P of players) as(P, () => { if (!H.dead) { sfx.boom(0.4); downHero(); } H.rt = 999; });
    rezEl.style.display = 'none'; rezSec = -1; shake(0.6); structs = [];
    banner(title, '#ff6a5a', sub);
  };
  // The hero steps out of the Command Post door (never drops from the sky).
  const emerge = { on: false, t: 0, x0: 0, z0: 0, x1: 0, z1: 0, s0: 1, shown: false };
  const respawn = () => {
    const l = L(), P = structs[0]; if (!P) return;
    H.dead = false; H.hp = H.max; H.inv = 3; H.lock = 1.1; H.rt = 0;
    let a0 = Math.hypot(P.x, P.z) > 1 ? ang(-P.x, -P.z) : 0, door = [P.x, P.z];
    for (let k = 0; k < 8; k++) { const a = a0 + k * Math.PI / 4 + (CUR === P0 ? 0 : 0.4), x = P.x + Math.sin(a) * (P.rad + 0.5), z = P.z + Math.cos(a) * (P.rad + 0.5); if (walkAt(x, z)) { door = [x, z]; break; } }
    if (CUR !== P0 || P0.ai) {
      l.x = door[0]; l.z = door[1]; l.was = null;
      l.c.resetPose?.(); l.c.wrap.userData.tomb = false; l.c.wrap.visible = true;
      l.c.wrap.position.set(door[0], gY(tileAt(door[0], door[1]), door[0], door[1]), door[1]);
      if (CUR.remote) CUR.ep = (CUR.ep || 0) + 1; H.lock = 0.3; l.c.play('Idle_A', { fade: 0 });
      ring(pos3(door[0], door[1], 0.2), { r: 2, color: 0xbfe6ff, life: 0.5, mult: 3 }); return;
    }
    teleport(P.x, P.z); Object.assign(emerge, { on: true, t: 0, x0: P.x, z0: P.z, x1: door[0], z1: door[1], s0: l.c.wrap.scale.x, shown: false });
    l.c.wrap.visible = false; l.ry = ang(door[0] - P.x, door[1] - P.z); l.was = 'act';
    const p = pos3(P.x, P.z, 0.2); flash(V(p.x, p.y + 1, p.z), { color: 0xbfe6ff, k: 10, life: 0.5, dist: 7 }); sfx.chime();
  };
  const emergeTick = (dt) => {
    const l = L(), w = l.c.wrap; emerge.t += dt;
    if (emerge.t < 0.4) { w.visible = false; return; }
    const k = clamp((emerge.t - 0.4) / 0.7), e = k * k * (3 - 2 * k);
    if (!emerge.shown) {
      emerge.shown = true; w.visible = true; l.c.play('Running_A', { fade: 0.05 }); const p = pos3(emerge.x1, emerge.z1, 0.2);
      ring(p, { r: 2.4, color: 0xbfe6ff, life: 0.6, mult: 3 }); debris(p, { n: 8, speed: 4 }); sfx.whoosh(); shake(0.25);
      for (const m of live) if (dist(m.x, m.z, emerge.x1, emerge.z1) < 4.5) { const d = dist(m.x, m.z, emerge.x1, emerge.z1) || 1; m.kx += (m.x - emerge.x1) / d * 6; m.kz += (m.z - emerge.z1) / d * 6; }
      banner('BACK IN THE FIGHT', '#7dffa0', '');
    }
    l.x = lerp(emerge.x0, emerge.x1, e); l.z = lerp(emerge.z0, emerge.z1, e); w.scale.setScalar(emerge.s0 * (0.7 + 0.3 * e));
    if (k >= 1) { emerge.on = false; w.scale.setScalar(emerge.s0); H.lock = 0; l.was = null; }
  };
  const levelFx = (lvl) => {
    for (const P of players) { const l = P.host ? getLeader() : P.ent; if (l && l.c.wrap.visible) { ring(V(l.x, 0.1, l.z), { r: 3, color: 0x7dffa0, life: 0.8, mult: 3 }); sparks(V(l.x, 0.8, l.z), { n: 30, speed: 6, color: 0x7dffa0, mult: 6 }); } }
    banner('LEVEL ' + lvl, '#7dffa0', '⚔ +DMG · ♥ +HP · ⏱ Faster CDs'); sfx.chime();
  };
  const gainXp = (v) => {
    const df = getDifficulty(R.diff), evXp = R.event?.xpMul || 1, mutXp = R.mut?.xp || 1;
    const amt = Math.max(1, Math.round(v * df.xp * evXp * mutXp));
    const T = P0.H; T.xp += amt; R.gems += amt;
    const postLvl = cx.build?.()?.level || 1;
    const cap = heroCapForPost(postLvl);
    while (T.xp >= T.need && T.lvl < cap) {
      T.xp -= T.need; T.lvl++; T.need = needFor(T.lvl, pressure());
      for (const P of players) as(P, () => { H.lvl = T.lvl; H.need = T.need; applyLevel(); H.hp = H.max; if (P.ent) P.ent.lv = H.lvl; });
      levelFx(T.lvl); wemit('level', { lvl: T.lvl }); netEv('level', { lvl: T.lvl });
    }
    if (T.lvl >= cap && T.xp >= T.need && !R.capWarned?.[postLvl]) {
      (R.capWarned ||= {})[postLvl] = true;
      const nx = postTierOf(postLvl + 1);
      banner(`HERO CAP · LV ${cap}`, '#ffd34d', `XP is banking! Upgrade Command Post → Tier ${postLvl + 1} ${nx.name} to unlock Lv ${cap + 1}–${nx.heroCap}!`);
    }
  };
  const grantRelicBoon = (x, z) => {
    const rel = RELIC_BLESSINGS[Math.floor(Math.random() * RELIC_BLESSINGS.length)];
    rel.apply(mods); reapply();
    toast(`<b>✨ RELIC BOON · ${rel.ico} ${rel.name}</b> · ${rel.desc}`, '#ffd34d');
    ring(pos3(x, z, 0.2), { r: 4.5, color: 0xffd34d, life: 0.9, mult: 3.5 });
    sparks(pos3(x, z, 1.0), { n: 28, speed: 6, color: 0xffe48a, mult: 6 });
    return rel;
  };
  const onPostTierUp = (tier) => {
    if (tier === 2 && !R.milestones.postTier2) R.milestones.postTier2 = Math.round(R.t);
    if (tier === 3 && !R.milestones.postTier3) R.milestones.postTier3 = Math.round(R.t);
    // Release any banked XP immediately into a thrilling level surge!
    const T = P0.H, cap = heroCapForPost(tier);
    while (T.xp >= T.need && T.lvl < cap) {
      T.xp -= T.need; T.lvl++; T.need = needFor(T.lvl, pressure());
      for (const P of players) as(P, () => { H.lvl = T.lvl; H.need = T.need; applyLevel(); H.hp = H.max; if (P.ent) P.ent.lv = H.lvl; });
      levelFx(T.lvl); wemit('level', { lvl: T.lvl }); netEv('level', { lvl: T.lvl });
    }
  };
  const applyLevel = () => {
    const st = calcHeroStats({ baseHp: H.kit.hp, pm: CUR.pm, curve: H.v.curve, lvl: H.lvl, ai: CUR.ai, driveOn: mods.drive > 0 });
    H.max = st.max; H.dmg = st.dmg; H.cdMul = st.cdMul;
  };
  // Re-derive every hero's numbers after a perk changes; keeps the health ratio so a pick never kills or fully heals.
  const reapply = () => {
    for (const P of players) as(P, () => { if (!H.kit) return; const r = H.max ? H.hp / H.max : 1; applyLevel(); if (!H.dead) H.hp = Math.min(H.max, Math.max(1, Math.round(H.max * r))); });
    cx.setSpd?.((P0.H.v.spd || 1) * P0.pm.spd);
  };

  // ------------------------------------------------------------------ gems: shared team XP (instanced!)
  let gemIdx = 0;
  const makeGem = (x, z, val, id, a, s, vy) => {
    const poolG = gemInsts.length ? gemInsts[gemIdx++ % gemInsts.length] : null;
    const o = poolG?.alloc(); if (!o) return false;
    const g0 = gY(tileAt(x, z), x, z), sc = 0.9 + 0.1 * Math.min(val, 3), ry = rand(0, 6.28);
    o.setPosRot(x, g0 + 0.5, z, 0.4, ry, 0.2, sc);
    gems.push({ o, x, z, y: g0 + 0.5, ry, sc, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy, val, st: 0, t: 0, g0, id, tgt: null });
    return true;
  };
  const dropGem = (x, z, val) => {
    // Auto-merge nearby gems when 180+ are on the ground (keeps 1,000-mob AoE explosions silky fast with 100% XP preserved!)
    if (gems.length >= 180) {
      let best = null, bd = 5.5;
      for (let i = 0; i < gems.length; i++) {
        const g0 = gems[i];
        if (g0.st !== 1) continue;
        const d = dist(x, z, g0.x, g0.z);
        if (d < bd) { bd = d; best = g0; }
      }
      if (best) { best.val += val; best.sc = Math.min(0.46, best.sc + 0.015); best.t = Math.min(best.t, 12); return; }
      if (gems.length >= 240) { gainXp(val); return; }
    }
    const a = rand(0, 6.28), s = rand(1.5, 3.2), vy = rand(3, 5), id = ++NET.gid;
    if (!makeGem(x, z, val, id, a, s, vy)) { gainXp(val); return; }
    netEv('gem', { id, x: +x.toFixed(2), z: +z.toFixed(2), v: val, a: +a.toFixed(2), s: +s.toFixed(2), vy: +vy.toFixed(2) });
  };
  let pickT = 0, pickN = 0;
  const nearHero = (x, z, alive = true) => { let b = null, bd = 1e9; for (const P of players) { if (alive && P.H.dead) continue; const e = P.host ? getLeader() : P.ent; if (!e) continue; const d = dist(x, z, e.x, e.z); if (d < bd) { bd = d; b = P; } } return b && { P: b, e: b.host ? getLeader() : b.ent, d: bd }; };
  const updateGems = (dt) => {
    for (let i = gems.length - 1; i >= 0; i--) {
      const p = gems[i]; p.t += dt;
      if (p.st === 0) { p.vy -= 16 * dt; p.y += p.vy * dt; const nx = p.x + p.vx * dt, nz = p.z + p.vz * dt; if (isWalkable(tileAt(nx, nz))) { p.x = nx; p.z = nz; } p.vx *= 0.97; p.vz *= 0.97; if (p.y <= p.g0 + 0.25) { p.y = p.g0 + 0.25; p.st = 1; } }
      else if (p.st === 1) { p.y = p.g0 + 0.3 + Math.sin(p.t * 3 + i) * 0.06; }
      const nh = R.ghost ? (p.tgt && { e: p.tgt, d: dist(p.x, p.z, p.tgt.x, p.tgt.z), me: p.tgt === getLeader() }) : p.st >= 1 ? nearHero(p.x, p.z) : null;
      if (nh) {
        const l = nh.e, d = nh.d, mg = 3.6 * (nh.P || P0).pm.magnet;
        if (p.st === 2 || (p.st === 1 && d < mg)) {
          p.st = 2; const sp = 6 + p.t * 3 + (mg - Math.min(d, mg)) * 4, a = ang(l.x - p.x, l.z - p.z); p.x += Math.sin(a) * sp * dt; p.z += Math.cos(a) * sp * dt; p.y = lerp(p.y, g0y(l) + 0.9, Math.min(1, dt * 8));
          if (d < 0.55) { if (!R.ghost) { gainXp(p.val); netEv('gget', { id: p.id, n: nh.P.nid }); } pickN = pickT > 0 ? pickN + 1 : 0; pickT = 0.25; sfx.coin?.({ x: p.x, z: p.z, val: p.val }); star2(p.x, p.y, p.z); p.o.release(); gems.splice(i, 1); continue; }
        }
      }
      if (p.t > 38) {
        R.gemsMissed = (R.gemsMissed || 0) + (p.val || 1);
        sparks(V(p.x, p.y, p.z), { n: 4, speed: 2.2, color: 0x6280a8, mult: 3, life: 0.35, size: 0.45 });
        p.o.release(); gems.splice(i, 1); continue;
      }
      p.ry += dt * 2.4;
      const vis = p.t < 30 || Math.sin(p.t * 18) > -0.25;
      p.o.setVisible(vis);
      if (vis) p.o.setPosRot(p.x, p.y, p.z, 0.4, p.ry, 0.2, p.sc);
      if (p.st === 1 && Math.random() < dt * 1.6) sparks(V(p.x + rand(-0.3, 0.3), p.y + rand(0.2, 1.2), p.z + rand(-0.3, 0.3)), { n: 1, speed: 0.6, dir: V(0, 1, 0), cone: 0.4, color: 0xbff4ff, mult: 6, life: 0.7, grav: -0.3, size: 0.5 });
    }
    for (const gp of gemInsts) gp.flush();
    pickT -= dt;
  };
  const g0y = (l) => gY(tileAt(l.x, l.z), l.x, l.z), star2 = (x, y, z) => sparks(V(x, y, z), { n: 5, speed: 2.5, color: 0x7dffa0, mult: 6, life: 0.3 });

  // ------------------------------------------------------------------ hero kits: one basic attack that fires by itself, plus three abilities with cooldowns
  const hitCone = (dx, dz, range, arc, dmg, o) => {
    let n = 0; const l = L(), aimA = ang(dx, dz);
    mobGrid.query(l.x, l.z, range + 1.5, (m) => {
      const d = dist(m.x, m.z, l.x, l.z); if (d > range + m.rad) return;
      if (Math.abs(adiff(ang(m.x - l.x, m.z - l.z), aimA)) > arc / 2) return;
      hurt(m, dmg, o); n++;
    });
    return n;
  };
  const hitArea = (x, z, r, dmg, o) => { let n = 0; for (const m of mobsNear(x, z, r)) { hurt(m, dmg, o); n++; } return n; };
  const dashHero = (dx, dz, dist_, dur, inv) => { H.dash = { dx, dz, left: dist_, sp: dist_ / dur, t: dur }; H.inv = Math.max(H.inv, inv); };
  const pos3 = (x, z, y = 0.1) => V(x, gY(tileAt(x, z), x, z) + y, z);
  const nearCam = (x, z, r = 32) => { const l = getLeader(); return !l || dist(x, z, l.x, l.z) <= r; };
  const rainGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.45, 5), rainMat = new THREE.MeshBasicMaterial({ color: 0xffe29a, toneMapped: false });

  // Sculpted craggy burning rock asteroid (jagged basalt crust + glowing molten magma core veins!) — NEVER a plain orange sphere!
  const meteorRockGeo = (() => {
    const geo = new THREE.IcosahedronGeometry(0.68, 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      const n = Math.sin(vx * 7.3 + vy * 5.1) * Math.cos(vz * 6.7 - vx * 4.2) + 0.5 * Math.sin(vy * 13.1 + vz * 9.4);
      const crag = 0.82 + n * 0.24;
      pos.setXYZ(i, vx * crag, vy * crag, vz * crag);
    }
    geo.computeVertexNormals();
    return geo;
  })();
  const meteorCrustMat = new THREE.MeshStandardMaterial({ color: 0x261714, emissive: 0xff4508, emissiveIntensity: 0.65, roughness: 0.92, metalness: 0.1, flatShading: true });
  const meteorCoreGeo = new THREE.IcosahedronGeometry(0.54, 1);
  const meteorCoreMat = new THREE.MeshBasicMaterial({ color: 0xff9a28, toneMapped: false });
  const makeMeteorRock = (sc = 1) => {
    const grp = new THREE.Group();
    const crust = new THREE.Mesh(meteorRockGeo, meteorCrustMat);
    const core = new THREE.Mesh(meteorCoreGeo, meteorCoreMat);
    core.scale.setScalar(1.02);
    grp.add(crust, core);
    grp.scale.setScalar(sc);
    return grp;
  };
  // Reusable sky-fall craggy burning meteor helper (used by Mage R, Ember Ravager, and Obsidian Colossus!)
  const dropBurningMeteor = (X, Z, { r = 3.2, fallDur = 1.1, sc = 1.0, friendly = true, onImpact } = {}) => {
    const y = gY(tileAt(X, Z), X, Z);
    const rock = makeMeteorRock(sc);
    const sx = X + rand(-4.8, 4.8), sz = Z + rand(-4.2, 4.2), sy = y + 15;
    rock.position.set(sx, sy, sz); g.add(rock);
    const tr = fireTrail({ size: 0.42 * sc, color: 0xff5a10 });
    telegraph(X, Z, r, fallDur, () => {}, friendly ? 'friendly' : 'fire');
    (sfx.meteorFall || sfx.rumble)?.({ x0: sx, z0: sz, x1: X, z1: Z, dur: fallDur });
    let t = 0;
    spawnCore({
      update(dt) {
        t += dt; const k = Math.min(1, t / fallDur);
        const px = lerp(sx, X, k), py = lerp(sy, y + 0.3, k * k), pz = lerp(sz, Z, k);
        rock.position.set(px, py, pz);
        rock.rotation.x += dt * 7.5; rock.rotation.y += dt * 5.2; rock.rotation.z += dt * 4.1;
        tr.head.set(px, py, pz);
        if (Math.random() < dt * 24) debris(V(px, py, pz), { n: 1, speed: 3.5, size: 0.08 * sc, colors: [0x2a1814, 0xff6a18], life: 0.45 });
        if (k >= 1) {
          g.remove(rock); tr.stop();
          const visNear = nearCam(X, Z, 34);
          if (visNear) {
            explosion(V(X, y + 0.2, Z), 1.05 * sc, { color: 0xff6a1a });
            dome(V(X, y + 0.1, Z), { r: r * 0.95, color: 0xff7a2a, life: 0.42, mult: 3, power: 1.5 });
            debris(V(X, y + 0.3, Z), { n: 14, speed: 7, size: 0.12 * sc, colors: [0x281814, 0x5c2b18, 0xff6a18], life: 1.4 });
            if (sc >= 1) shake(0.28);
          }
          scorch(V(X, y, Z), r * 0.92, 14);
          sfx.fire?.({ x: X, z: Z });
          onImpact?.(X, Z, y);
          return false;
        }
        return true;
      },
    });
  };
  // Max-Value AoE Cluster Targeting: scans mob clusters inside castRange and returns the centroid of the highest-value pack!
  const bestAoESpot = (cx, cz, castRange, aoeR, leadSec = 0) => {
    const cands = [];
    mobGrid.query(cx, cz, castRange, (m) => {
      if (m.state === 'dead' || m.state === 'idle' || m.state === 'spawn') return;
      if (dist(cx, cz, m.x, m.z) <= castRange) cands.push(m);
    });
    if (!cands.length) return null;
    const step = Math.max(1, Math.floor(cands.length / 18));
    let best = null, bestSc = -1;
    for (let i = 0; i < cands.length; i += step) {
      const m = cands[i];
      let sc = 0, sx = 0, sz = 0, svx = 0, svz = 0, cnt = 0;
      mobGrid.query(m.x, m.z, aoeR, (o) => {
        if (o.state === 'dead' || o.state === 'idle') return;
        const w = o.d.boss ? 8 : o.d.elite ? 4 : 1;
        sc += w; sx += o.x * w; sz += o.z * w; svx += (o.vx || 0) * w; svz += (o.vz || 0) * w; cnt += w;
      });
      if (sc > bestSc) {
        bestSc = sc;
        const bx = sx / Math.max(1, cnt) + (svx / Math.max(1, cnt)) * leadSec;
        const bz = sz / Math.max(1, cnt) + (svz / Math.max(1, cnt)) * leadSec;
        // Clamp lead point strictly inside castRange so spells never exceed their range!
        const dd = dist(cx, cz, bx, bz);
        if (dd > castRange) { const k = castRange / dd; best = { x: cx + (bx - cx) * k, z: cz + (bz - cz) * k, count: sc }; }
        else best = { x: bx, z: bz, count: sc };
      }
    }
    return best;
  };
  const KITS = {
    Ranger: {
      hp: 90, role: 'Fast and fragile', color: '#ffd27a', strong: ['Shoots from far away', 'Rolls out of trouble', 'Arrow Storm wrecks packs'], weak: ['Lowest armour', 'Gets hurt if rushed'],
      basic: { name: 'Quick Shot', icon: 'bow', range: 9.5, cd: 0.70, desc: 'Fires an arrow at the nearest enemy, all by itself.', cast: (tg) => { const [dx, dz] = aimDir(tg); faceTo(tg.x, tg.z); lockAnim('Ranged_Bow_Release', 0.35); after(0.15, () => arrowShot(dx + (tg.vx || 0) * 0.12, dz + (tg.vz || 0) * 0.12, { dmg: 16 * H.dmg })); } },
      ab: [
        { name: 'Volley', key: 'Q', icon: 'volley', color: '#ffd27a', cd: 6, range: 9, desc: 'Fans five arrows into the densest enemy pack in front of you.', auto: true, smart: (tg) => tg && (mobsNear(tg.x, tg.z, 3).length >= 2 || tg.d.elite), cast: (tg) => { const l = L(), cl = bestAoESpot(l.x, l.z, 9, 2.8, 0.12), tx = cl ? cl.x : tg.x, tz = cl ? cl.z : tg.z, d0 = Math.hypot(tx - l.x, tz - l.z) || 1, dx = (tx - l.x) / d0, dz = (tz - l.z) / d0; faceTo(tx, tz); lockAnim('Ranged_Bow_Release', 0.4); after(0.12, () => { for (let i = -2; i <= 2; i++) arrowShot(dx, dz, { dmg: 12 * H.dmg, spread: i * 0.18 }); sfx.shot({ x: l.x, z: l.z }); }); } },
        { name: 'Roll Back', key: 'E', icon: 'roll', color: '#9fd8ff', cd: 5, desc: 'Roll away from danger. You cannot be hurt mid-roll.', auto: false, free: true, cast: () => { const l = L(); let nx = 0, nz = 0; for (const m of live) { const d = dist(m.x, m.z, l.x, l.z); if (d < 6) { nx += (l.x - m.x) / (d + 0.3); nz += (l.z - m.z) / (d + 0.3); } } if (!nx && !nz) { nx = -Math.sin(l.ry); nz = -Math.cos(l.ry); } const k = Math.hypot(nx, nz) || 1; lockAnim('Dodge_Backward', 0.45); dashHero(nx / k, nz / k, 4, 0.3, 0.4); puff(pos3(l.x, l.z), { size: 0.7, grow: 1.5, life: 0.6, color: 0xcdbfa0, rise: 0.2, a0: 0.4 }); sfx.whoosh({ x: l.x, z: l.z }); } },
        { name: 'Arrow Storm', key: 'R', icon: 'storm', color: '#ff8a4a', cd: 16, range: 8.5, desc: 'Rains arrows on the densest enemy crowd for 2.5 seconds.', auto: true, smart: () => { const l = L(), cl = bestAoESpot(l.x, l.z, 8.5, 3.2, 0.2); return cl && cl.count >= 4; }, cast: (tg) => { const l = L(), cl = bestAoESpot(l.x, l.z, 8.5, 3.2, 0.25), X = cl ? cl.x : tg.x, Z = cl ? cl.z : tg.z; faceTo(X, Z, 0.8); lockAnim('Ranged_Bow_Release_Up', 0.6); telegraph(X, Z, 3.2, 0.45, () => {}, 'friendly'); let t = 0, k = 0; spawn({ update(dt) { t += dt; while (k * 0.12 < t && k < 22) { k++; const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * 3.1, px = X + Math.cos(a) * r, pz = Z + Math.sin(a) * r, y = gY(tileAt(px, pz), px, pz); const line = new THREE.Mesh(rainGeo, rainMat); line.position.set(px, y + 6, pz); g.add(line); fxList.push({ o: line, y0: y, vy: -28, px, pz, kind: 'rain', P: CUR, dm: H.dmg }); } return t < 2.7; } }); sfx.whoosh({ x: X, z: Z }); } },
      ],
    },
    Knight: {
      hp: 150, role: 'Tough and close', color: '#9fd8ff', strong: ['Lots of health', 'Hits everything in front', 'Stuns and heals'], weak: ['Must stay in melee', 'No way to escape'],
      basic: { name: 'Sword Sweep', icon: 'slash', range: 1.65, cd: 0.9, desc: 'Swings at enemies in front of you, all by itself.', cast: (tg) => { const [dx, dz] = aimDir(tg); faceTo(tg.x, tg.z); const alt = (H.alt = !H.alt); lockAnim(alt ? 'Melee_1H_Attack_Chop' : 'Melee_1H_Attack_Slice_Horizontal', 0.5); after(0.2, () => { const l = L(); hitCone(dx, dz, 1.65, 2.0, 13 * H.dmg); sfx.swish({ x: l.x, z: l.z }); sparks(pos3(l.x + dx * 1.0, l.z + dz * 1.0, 0.8), { n: 6, speed: 4, dir: V(dx, 0.2, dz), cone: 0.7, color: 0xcfe8ff, mult: 5, life: 0.25 }); }); } },
      ab: [
        { name: 'Shield Bash', key: 'Q', icon: 'bash', color: '#9fd8ff', cd: 7, range: 2.15, desc: 'Slam enemies in front: damage, knock-back and a 1.4 second stun.', auto: true, smart: (tg) => tg && dist(tg.x, tg.z, L().x, L().z) < 2.15, cast: (tg) => { const [dx, dz] = aimDir(tg); faceTo(tg.x, tg.z); lockAnim('Melee_Block_Attack', 0.55); after(0.18, () => { hitCone(dx, dz, 2.25, 2.1, 14 * H.dmg, { stun: 1.4, kb: 2.4 }); const l = L(), p = pos3(l.x + dx * 1.0, l.z + dz * 1.0); ring(p, { r: 1.6, color: 0xbfe6ff, life: 0.4, mult: 3.5 }); debris(p.clone().setY(p.y + 0.2), { n: 8, speed: 5, size: 0.1, colors: [0x8b97a8, 0xbfe6ff], life: 0.65 }); flash(p.clone().setY(p.y + 0.6), { color: 0x9fd8ff, k: 8, life: 0.2, dist: 6 }); sfx.thud({ x: p.x, z: p.z }); if (nearCam(p.x, p.z, 22)) shake(0.25); }); } },
        { name: 'Whirlwind', key: 'E', icon: 'whirl', color: '#ffd27a', cd: 6.5, range: 2.5, desc: 'Spin and hit everything around you three times.', auto: true, smart: () => mobsNear(L().x, L().z, 2.5).length >= 3, cast: () => { lockAnim('Melee_2H_Attack_Spin', 0.9); for (let i = 0; i < 3; i++) after(0.2 + i * 0.22, () => { const l = L(), p = pos3(l.x, l.z); hitArea(l.x, l.z, 2.55, 10 * H.dmg, { kb: 0.9 }); ring(p.clone().setY(p.y + 0.15 + i * 0.22), { r: 2.55, color: 0xffe6a0, life: 0.34, mult: 3.4 }); sparks(p.clone().setY(p.y + 0.8), { n: 10, speed: 6, color: 0xffd27a, mult: 5, life: 0.3 }); puff(p, { size: 0.7, grow: 1.7, life: 0.5, color: 0x8a8070, rise: 0.3, a0: 0.32 }); sfx.swish({ x: l.x, z: l.z }); }); } },
        { name: 'Rally Cry', key: 'R', icon: 'rally', color: '#7dffa0', cd: 20, desc: 'Heal a third of your health and hit 30% harder for 6 seconds.', auto: true, free: true, smart: () => H.hp < H.max * 0.55 && mobsNear(L().x, L().z, 6).length >= 2, cast: () => { const l = L(); lockAnim('Use_Item', 0.6); const h = Math.round(H.max * 0.33 * (1 + 0.15 * (CUR.pm.ab[2] - 1))); H.hp = Math.min(H.max, H.hp + h); H.buff = 6 + 0.8 * (CUR.pm.ab[2] - 1); floater(l.x, g0y(l) + 1.3, l.z, '+' + h, '#7dffa0', 1.3); ring(pos3(l.x, l.z), { r: 3.4, color: 0x7dffa0, life: 0.75, mult: 3.5 }); dome(pos3(l.x, l.z, 0), { r: 3.2, color: 0x7dffa0, life: 0.45, mult: 2.2 }); sparks(pos3(l.x, l.z, 0.8), { n: 24, speed: 5, color: 0x9dffb8, mult: 6 }); sfx.charm({ x: l.x, z: l.z }); } },
      ],
    },
    Mage: {
      hp: 80, role: 'Slow, then burn', color: '#c9a6ff', strong: ['Freezes whole packs', 'Meteor melts bosses', 'Blinks out of a rush'], weak: ['Lowest health', 'Slow basic attack'],
      basic: { name: 'Arcane Bolt', icon: 'bolt', range: 8.5, cd: 0.84, desc: 'Zaps the nearest enemy with lightning, all by itself.', cast: (tg) => { faceTo(tg.x, tg.z); lockAnim('Ranged_Magic_Shoot', 0.4); after(0.14, () => { const l = L(), tip = L().tip ||= spot(handBone(l.c, 'r'), 0, 0.9, 0); lightning(wpos(tip), V(tg.x, mobY(tg) + 0.7, tg.z), { color: 0xb48bff, thick: 0.12 }); hurt(tg, 19 * H.dmg); sfx.zap({ x: l.x, z: l.z }); }); } },
      ab: [
        { name: 'Frost Nova', key: 'Q', icon: 'nova', color: '#9fd8ff', cd: 8, range: 3.8, desc: 'A freezing crystal ring that hurts and slows everything near you for 3 seconds.', auto: true, smart: () => mobsNear(L().x, L().z, 3.8).length >= 3, cast: () => { const l = L(); lockAnim('Ranged_Magic_Spellcasting', 0.6); after(0.2, () => { const p = pos3(l.x, l.z); hitArea(l.x, l.z, 3.8, 15 * H.dmg, { slow: 0.4, slowT: 3 }); ring(p, { r: 3.8, color: 0x9fd8ff, life: 0.55, mult: 3.5 }); dome(p, { r: 3.8, color: 0x9fd8ff, life: 0.45, mult: 2.5 }); coldMist(p, 3.8, 10); for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; iceSpikes(V(l.x + Math.cos(a) * 2.2, p.y, l.z + Math.sin(a) * 2.2), 1.1, 3); } flash(p.clone().setY(p.y + 0.8), { color: 0x9fd8ff, k: 10, life: 0.25, dist: 7 }); sfx.ice?.({ x: l.x, z: l.z }); }); } },
        { name: 'Blink', key: 'E', icon: 'blink', color: '#c9a6ff', cd: 7, desc: 'Teleport a few steps the way you are heading.', auto: false, free: true, cast: () => { const l = L(); let dx = Math.sin(l.ry), dz = Math.cos(l.ry); lockAnim('Dodge_Forward', 0.25); ring(pos3(l.x, l.z), { r: 1.5, color: 0xc9a6ff, life: 0.4, mult: 3 }); puff(pos3(l.x, l.z, 0.6), { size: 1, grow: 1.5, life: 0.5, color: 0xb48bff, mult: 3, rise: 0.4, a0: 0.5 }); let best = 0; for (let s = 0.5; s <= 5.5; s += 0.5) { if (roomAt(l.x + dx * s, l.z + dz * s, l.x, l.z)) best = s; else break; } l.x += dx * best; l.z += dz * best; H.inv = Math.max(H.inv, 0.25); ring(pos3(l.x, l.z), { r: 1.6, color: 0xc9a6ff, life: 0.45, mult: 3.5 }); puff(pos3(l.x, l.z, 0.6), { size: 1, grow: 1.5, life: 0.5, color: 0xb48bff, mult: 3, rise: 0.4, a0: 0.5 }); sfx.whoosh({ x: l.x, z: l.z }); } },
        { name: 'Meteor', key: 'R', icon: 'meteor', color: '#ff7a3a', cd: 16, range: 8.5, desc: 'Calls a craggy burning meteor straight onto the densest mob cluster.', auto: true, smart: () => { const l = L(), cl = bestAoESpot(l.x, l.z, 8.5, 3.3, 0.55); return cl && cl.count >= 3; }, cast: (tg) => { const l = L(), cl = bestAoESpot(l.x, l.z, 8.5, 3.3, 0.55), X = cl ? cl.x : (tg.x + (tg.vx || 0) * 0.5), Z = cl ? cl.z : (tg.z + (tg.vz || 0) * 0.5); faceTo(X, Z, 0.8); lockAnim('Ranged_Magic_Spellcasting_Long', 0.9); const dmg = 92 * H.dmg, caster = CUR; dropBurningMeteor(X, Z, { r: 3.3, fallDur: 1.1, sc: 1.05, friendly: true, onImpact: (ix, iz) => { as(caster, () => hitArea(ix, iz, 3.3, dmg, { kb: 1.6, noCrit: true, hitKind: 'magic' })); } }); } },
      ],
    },
  };

  // ------------------------------------------------------------------ hero variants: the same three class kits, but every character has its own basic attack, passive and kill style
  const swing = (o) => ({ name: o.name, icon: o.icon, range: o.range, cd: o.cd, desc: o.desc, cast: (tg) => {
    const [dx, dz] = aimDir(tg); faceTo(tg.x, tg.z); const alt = (H.alt = !H.alt); lockAnim(o.anims[alt ? 0 : 1], 0.5);
    after(0.2, () => { const l = L(); hitCone(dx, dz, o.range, o.arc, o.dmg * H.dmg, { kb: o.kb || 0, hitKind: 'blade' }); sfx.swish({ x: l.x, z: l.z }); sparks(pos3(l.x + dx * 1.2, l.z + dz * 1.2, 0.8), { n: 7, speed: 4, dir: V(dx, 0.2, dz), cone: 0.8, color: o.color, mult: 5, life: 0.25 }); });
  } });
  const shootBasic = (o) => ({ name: o.name, icon: o.icon, range: o.range, cd: o.cd, desc: o.desc, cast: (tg) => {
    const [dx, dz] = aimDir(tg); faceTo(tg.x, tg.z); lockAnim(o.anim, 0.35);
    after(o.delay || 0.15, () => {
      const l = L(), isKnife = o.pool === 'knife', isShuriken = isKnife && (o.n || 1) >= 3;
      const travel = { x0: l.x, z0: l.z, x1: tg.x, z1: tg.z, dur: Math.max(0.14, dist(l.x, l.z, tg.x, tg.z) / Math.max(12, o.speed || 26)) };
      if (isShuriken) (sfx.shuriken || sfx.dagger)?.(travel);
      else if (isKnife) (sfx.dagger || sfx.swish)?.(travel);
      else sfx.twang?.(travel);
      const n = o.n || 1;
      for (let i = 0; i < n; i++) arrowShot(dx + (tg.vx || 0) * 0.12, dz + (tg.vz || 0) * 0.12, { dmg: o.dmg * H.dmg, speed: o.speed, life: o.life, pierce: o.pierce, pool: isKnife ? 'knife' : 'arrow', spin: o.spin || 0, scale: o.scale || 1, spread: n > 1 ? (i - (n - 1) / 2) * o.spread : 0, quiet: true, hitKind: 'arrow' });
    });
  } });
  const boltBasic = (o) => ({ name: o.name, icon: o.icon, range: o.range || 8.5, cd: o.cd, desc: o.desc, cast: (tg) => {
    faceTo(tg.x, tg.z); lockAnim('Ranged_Magic_Shoot', 0.4);
    after(0.14, () => {
      const l = L(), tip = l.tip ||= spot(handBone(l.c, 'r'), 0, o.tipY, 0); lightning(wpos(tip), V(tg.x, mobY(tg) + 0.7, tg.z), { color: o.color, thick: o.thick || 0.12 });
      const d = hurt(tg, o.dmg * H.dmg, { slow: o.slow, slowT: o.slow ? 2 : 0, dot: o.dot, dotT: o.dotT || 3, hitKind: 'magic' });
      sfx.zap?.({ x0: l.x, z0: l.z, x1: tg.x, z1: tg.z, dur: 0.18 });
      if (d && H.v.steal && !H.dead) { const h = Math.min(Math.round(H.max * 0.06), Math.max(1, Math.round(d * H.v.steal))); H.hp = Math.min(H.max, H.hp + h); stOf(CUR).heals += h; floater(l.x, g0y(l) + 1.3, l.z, '+' + h, '#ff7a8a', 0.8); }
      if (o.chain) { let b = null, bd = 3.8; for (const m of live) { if (m === tg || m.state === 'dead') continue; const dd = dist(m.x, m.z, tg.x, tg.z); if (dd < bd) { bd = dd; b = m; } } if (b) { lightning(V(tg.x, mobY(tg) + 0.7, tg.z), V(b.x, mobY(b) + 0.7, b.z), { color: o.color, thick: 0.09 }); hurt(b, o.dmg * 0.7 * H.dmg); } }
    });
  } });
  // Paladin basic: close up it brings the hammer down; farther out it hurls the real hammer, which hits and flies back to the hand to be caught.
  const hammerBasic = () => {
    const smite = swing({ name: 'Holy Smite', icon: 'hammer', range: 1.65, arc: 1.8, dmg: 15, cd: 1.0, color: 0xffe08a, anims: ['Melee_1H_Attack_Chop', 'Melee_1H_Attack_Slice_Diagonal'], desc: '' });
    const throwIt = (tg) => {
      const l = L(), o = hammerPool.pop(), hand = handBone(l.c, 'r'), held = hand.children.find((c) => c.visible);
      faceTo(tg.x, tg.z, 0.6); lockAnim('Throw', 0.6, { speed: 1.1 }); H.hmr = 1;
      after(0.24, () => {
        if (H.dead) { o.visible = false; hammerPool.push(o); H.hmr = 0; return; }
        if (held) held.visible = false;
        const from = wpos(hand), to = from.clone(), back = from.clone(), tr = trail({ color: 0xffd34d, width: 0.2, life: 0.35, mult: 2.5 }); let ph = 0, t = 0;
        o.visible = true; o.position.copy(from); sfx.whoosh();
        const end = () => { o.visible = false; hammerPool.push(o); tr.stop(); if (held) held.visible = true; H.hmr = 0; };
        spawn({ update(dt) {
          if (H.dead || R.over) { end(); return false; }
          t += dt; const hp = wpos(hand);
          if (ph === 0) {
            if (tg.state !== 'dead') to.set(tg.x, mobY(tg) + 0.8, tg.z);
            const k = Math.min(1, t / 0.4); o.position.lerpVectors(from, to, k); o.position.y += 2 * k * (1 - k); o.rotation.x -= 24 * dt; o.rotation.z -= 8 * dt; tr.head.copy(o.position);
            if (k >= 1) { hitArea(to.x, to.z, 1.6, 22 * H.dmg, { kb: 1.2 }); ring(pos3(to.x, to.z), { r: 1.6, color: 0xffd34d, life: 0.4, mult: 3 }); debris(V(to.x, to.y - 0.5, to.z), { n: 8, speed: 5, size: 0.1 }); sfx.thud(); shake(0.3); ph = 1; t = 0; back.copy(to); }
          } else if (ph === 1) { if (t > 0.15) { ph = 2; t = 0; back.copy(o.position); } }
          else {
            const k = Math.min(1, t / 0.45); o.position.lerpVectors(back, hp, k * k); o.position.y += 1.2 * k * (1 - k); o.rotation.x += 20 * dt; tr.head.copy(o.position);
            if (k >= 1) { sparks(hp, { n: 12, speed: 4, color: 0xffd34d, mult: 5, life: 0.4 }); sfx.thud(); end(); return false; }
          }
          return true;
        } });
      });
    };
    return { ...smite, range: 6, desc: 'Up close it brings the hammer down. Farther out it hurls the hammer, which hits hard and flies back to be caught.', cast: (tg) => {
      const l = L();
      if (dist(tg.x, tg.z, l.x, l.z) < 2.2) { if (!H.hmr) smite.cast(tg); } else if (!H.hmr && hammerPool.length) throwIt(tg);
    } };
  };
  // Signature hero abilities that let each hero lean into a unique team fantasy (heal, debuff, drain, siege)
  const SIG_AB = {
    holyBeacon: {
      name: 'Holy Beacon', key: 'R', icon: 'sun', color: '#ffd27a', cd: 18, desc: 'Blesses nearby allies (+28% HP) and mends nearby structures (+8% HP).', auto: true, free: true,
      smart: () => players.some((p) => !p.H.dead && p.H.hp < p.H.max * 0.72) || structs.some((s) => s.hp < s.max * 0.8),
      cast: () => {
        const l = L(); lockAnim('Use_Item', 0.6); const mul = 1 + 0.12 * (CUR.pm.ab[2] - 1);
        ring(pos3(l.x, l.z), { r: 7.5, color: 0xffd27a, life: 0.85, mult: 3 }); sparks(pos3(l.x, l.z, 0.8), { n: 26, speed: 5, color: 0xffe6a0, mult: 6 }); sfx.charm();
        for (const P of players) { if (P.H.dead) continue; const e = posOf(P); if (!e || dist(e.x, e.z, l.x, l.z) > 7.5) continue; const h = Math.round(P.H.max * 0.28 * mul); P.H.hp = Math.min(P.H.max, P.H.hp + h); stOf(CUR).heals += h; floater(e.x, g0y(e) + 1.4, e.z, '+' + h, '#ffe27a', 1.2); }
        for (const s of structs) { if (dist(s.x, s.z, l.x, l.z) <= 7.5 && s.hp < s.max) { if (s.post && cx.econ?.()?.post) cx.econ().post.hp = Math.min(s.max, s.hp + s.max * 0.08 * mul); else if (!s.post) s.hp = Math.min(s.max, s.hp + s.max * 0.08 * mul); } }
      },
    },
    hexNova: {
      name: 'Hex Nova', key: 'Q', icon: 'hex', color: '#7dffc8', cd: 7.5, range: 4.5, desc: 'Curses enemies in a wide ring: slows and makes ALL team & tower hits deal +25% damage for 5s.', auto: true,
      smart: () => mobsNear(L().x, L().z, 4.5).length >= 2 || mobsNear(L().x, L().z, 4.5).some((m) => m.d.elite),
      cast: () => { const l = L(); lockAnim('Ranged_Magic_Spellcasting', 0.6); after(0.2, () => { hitArea(l.x, l.z, 4.5, 11 * H.dmg, { slow: 0.45, slowT: 4, hexT: 5 }); ring(pos3(l.x, l.z), { r: 4.5, color: 0x7dffc8, life: 0.6, mult: 3 }); dome(pos3(l.x, l.z, 0), { r: 4.5, color: 0x7dffc8, life: 0.4, mult: 2.5 }); sfx.charm(); }); },
    },
    wildBloom: {
      name: 'Wild Bloom', key: 'R', icon: 'leaf', color: '#9bd05a', cd: 16, desc: 'Blooms an emerald grove: heals all nearby allies (+22% HP), slows and poisons enemies inside.', auto: true, free: true,
      smart: () => mobsNear(L().x, L().z, 6.5).length >= 2 || players.some((p) => !p.H.dead && p.H.hp < p.H.max * 0.72),
      cast: () => {
        const l = L(); lockAnim('Ranged_Magic_Spellcasting_Long', 0.7); const mul = 1 + 0.12 * (CUR.pm.ab[2] - 1);
        after(0.25, () => {
          hitArea(l.x, l.z, 6.5, 18 * H.dmg, { slow: 0.35, slowT: 4, dot: 9 * H.dmg, dotT: 4 });
          ring(pos3(l.x, l.z), { r: 6.5, color: 0x9bd05a, life: 0.85, mult: 3 }); sparks(pos3(l.x, l.z, 0.5), { n: 28, speed: 4.5, dir: V(0, 1, 0), cone: 0.9, color: 0x9bd05a, mult: 6, life: 1.0, grav: -0.8 }); sfx.charm();
          for (const P of players) { if (P.H.dead) continue; const e = posOf(P); if (!e || dist(e.x, e.z, l.x, l.z) > 6.5) continue; const h = Math.round(P.H.max * 0.22 * mul); P.H.hp = Math.min(P.H.max, P.H.hp + h); stOf(CUR).heals += h; floater(e.x, g0y(e) + 1.4, e.z, '+' + h, '#9dffb8', 1.2); }
        });
      },
    },
    bloodNova: {
      name: 'Blood Nova', key: 'Q', icon: 'drop', color: '#ff5a7a', cd: 7, range: 3.6, desc: 'Drains every enemy around you and heals for 35% of total damage dealt.', auto: true,
      smart: () => mobsNear(L().x, L().z, 3.6).length >= 2 || (H.hp < H.max * 0.75 && mobsNear(L().x, L().z, 3.6).length >= 1),
      cast: () => {
        const l = L(); lockAnim('Ranged_Magic_Spellcasting', 0.55);
        after(0.18, () => {
          let tot = 0; for (const m of mobsNear(l.x, l.z, 3.6)) tot += hurt(m, 16 * H.dmg);
          if (tot > 0 && !H.dead) { const h = Math.min(Math.round(H.max * 0.24), Math.max(2, Math.round(tot * 0.25))); H.hp = Math.min(H.max, H.hp + h); stOf(CUR).heals += h; floater(l.x, g0y(l) + 1.4, l.z, '+' + h, '#ff7a8a', 1.15); }
          ring(pos3(l.x, l.z), { r: 3.6, color: 0xff4a6a, life: 0.55, mult: 3.5 }); dome(pos3(l.x, l.z, 0), { r: 3.6, color: 0xff3055, life: 0.4, mult: 2.2 }); sparks(pos3(l.x, l.z, 0.5), { n: 22, speed: 4.5, dir: V(0, 1, 0), cone: 0.8, color: 0xff4a6a, mult: 5, life: 0.7 }); puff(pos3(l.x, l.z, 0.4), { size: 1.4, grow: 2.2, life: 0.8, color: 0x751924, rise: 0.2, a0: 0.38 }); sfx.charm({ x: l.x, z: l.z });
        });
      },
    },
    earthLeap: {
      name: 'Earthshaker Leap', key: 'R', icon: 'axe', color: '#ff7a3a', cd: 14, range: 6.5, desc: 'Leaps onto your target and slams the ground with jagged earth spikes, stunning all foes in 4u.', auto: true,
      smart: (tg) => tg && (mobsNear(tg.x, tg.z, 4.0).length >= 2 || tg.d.elite),
      cast: (tg) => {
        const l = L(), tx = tg ? tg.x : l.x + Math.sin(l.ry) * 4, tz = tg ? tg.z : l.z + Math.cos(l.ry) * 4;
        faceTo(tx, tz, 0.6); lockAnim('Jump_Full_Short', 0.55); H.inv = Math.max(H.inv, 0.5);
        after(0.26, () => {
          if (roomAt(tx, tz, l.x, l.z)) { l.x = tx; l.z = tz; }
          const y = gY(tileAt(l.x, l.z), l.x, l.z);
          setSchool('earth'); spike(g, V(l.x, y, l.z), { h: 2.3, w: 1.15, hold: 0.4 }); scorch(V(l.x, y, l.z), 3.4, 12);
          hitArea(l.x, l.z, 4.0, 58 * H.dmg, { kb: 1.8, stun: 1.3 });
          sparks(V(l.x, y + 0.5, l.z), { n: 22, speed: 7, color: 0xff9a4a, mult: 6 }); shake(0.32); sfx.boom(0.5);
        });
      },
    },
    shadowStep: {
      name: 'Shadowstep', key: 'E', icon: 'ghost', color: '#b48bff', cd: 6, range: 7.5, desc: 'Vanishes in dark smoke and blinks right behind your target for a guaranteed ambush crit.', auto: true,
      smart: (tg) => tg && (tg.d.ranged || tg.d.elite || dist(L().x, L().z, tg.x, tg.z) > 3.5),
      cast: (tg) => {
        const l = L(); if (!tg) return;
        puff(pos3(l.x, l.z, 0.6), { size: 1.0, grow: 1.8, life: 0.55, color: 0x3a2d5a, mult: 1.6, rise: 0.3, a0: 0.55 });
        const dx = tg.x - l.x, dz = tg.z - l.z, dl = Math.hypot(dx, dz) || 1;
        const bx = tg.x + (dx / dl) * 1.1, bz = tg.z + (dz / dl) * 1.1;
        if (roomAt(bx, bz, l.x, l.z)) { l.x = bx; l.z = bz; }
        faceTo(tg.x, tg.z, 0.4); H.inv = Math.max(H.inv, 0.35); lockAnim('Melee_1H_Attack_Stab', 0.35);
        puff(pos3(l.x, l.z, 0.6), { size: 0.9, grow: 1.6, life: 0.5, color: 0x7a52ff, mult: 2.2, rise: 0.3, a0: 0.45 });
        hurt(tg, 42 * H.dmg, { noCrit: false }); sfx.whoosh();
      },
    },
    soulHarvest: {
      name: 'Soul Harvest', key: 'R', icon: 'skull', color: '#7dff8a', cd: 15, desc: 'Rips emerald soul-fire from every foe within 7.5u, banking +2 Souls per enemy and healing you.', auto: true, free: true,
      smart: () => mobsNear(L().x, L().z, 7.5).length >= 3 || (H.hp < H.max * 0.65 && mobsNear(L().x, L().z, 7.5).length >= 1),
      cast: () => {
        const l = L(); lockAnim('Ranged_Magic_Spellcasting_Long', 0.65);
        after(0.22, () => {
          const near = mobsNear(l.x, l.z, 7.5); let heal = 0;
          for (const m of near) {
            lightning(V(m.x, mobY(m) + 0.8, m.z), V(l.x, g0y(l) + 1.0, l.z), { color: 0x7dff8a, thick: 0.08, segs: 5 });
            hurt(m, 34 * H.dmg); H.souls = Math.min(80, (H.souls || 0) + 2); heal += 6;
          }
          if (heal > 0 && !H.dead) { H.hp = Math.min(H.max, H.hp + heal); floater(l.x, g0y(l) + 1.4, l.z, '+' + heal, '#7dff8a', 1.2); }
          ring(pos3(l.x, l.z), { r: 7.5, color: 0x7dff8a, life: 0.7, mult: 3 }); sfx.zap();
        });
      },
    },
    starTempest: {
      name: 'Starfall Tempest', key: 'R', icon: 'star', color: '#ff8ad8', cd: 15, range: 9.0, desc: 'Calls 5 rapid cascading star-lightning strikes onto enemies around your target.', auto: true,
      smart: (tg) => tg && (mobsNear(tg.x, tg.z, 5.2).length >= 2 || tg.d.elite),
      cast: (tg) => {
        const cx0 = tg ? tg.x : L().x, cz0 = tg ? tg.z : L().z;
        faceTo(cx0, cz0, 0.6); lockAnim('Ranged_Magic_Spellcasting_Long', 0.7); sfx.charm();
        for (let k = 0; k < 5; k++) {
          after(0.15 + k * 0.22, () => {
            if (H.dead || R.over) return;
            const sx = cx0 + rand(-2.8, 2.8), sz = cz0 + rand(-2.8, 2.8), sy = gY(tileAt(sx, sz), sx, sz);
            lightning(V(sx + rand(-1, 1), sy + 9, sz + rand(-1, 1)), V(sx, sy + 0.2, sz), { color: 0xff8ad8, thick: 0.14, branches: 1 });
            ring(V(sx, sy + 0.1, sz), { r: 2.3, color: 0xff8ad8, life: 0.4, mult: 3 });
            sparks(V(sx, sy + 0.4, sz), { n: 12, speed: 5, color: 0xffc0ee, mult: 6, life: 0.4 });
            hitArea(sx, sz, 2.3, 30 * H.dmg); sfx.zap();
          });
        }
      },
    },
  };
  const VAR = {
    'Knight.glb': { taken: 0.8, kill: 'steel', curve: { d0: 1.05, grow: 1.095, hpLvl: 24 } },
    'Paladin.glb': { killHeal: 0.03, kill: 'holy', ab: { 2: SIG_AB.holyBeacon }, curve: { d0: 1.08, grow: 1.095, hpLvl: 22 }, basic: hammerBasic() },
    'Barbarian.glb': { hp: 0.88, lust: true, abCd: [1, 0.82, 1], ab: { 2: SIG_AB.earthLeap }, kill: 'blood', curve: { d0: 1.18, grow: 1.088, hpLvl: 20 }, basic: swing({ name: 'Cleave', icon: 'axe', range: 1.95, arc: 2.6, dmg: 16.5, cd: 1.08, kb: 0.5, color: 0xff8a6a, anims: ['Melee_2H_Attack_Chop', 'Melee_2H_Attack_Slice'], desc: 'A huge wide axe swing that shoves enemies back, all by itself.' }) },
    'Ranger.glb': { spd: 1.15, abCd: [0.82, 1, 1], harvestMul: 0.8, kill: 'leaf', curve: { d0: 1.12, grow: 1.098, mid: 0.22 } },
    'Marksman.glb': { hp: 0.92, crit: 0.16, vsElite: 1.2, kill: 'flash', curve: { d0: 0.74, grow: 1.138 }, basic: shootBasic({ name: 'Heavy Bolt', icon: 'xbow', range: 11.5, cd: 1.5, dmg: 23.5, speed: 38, life: 0.4, pierce: true, scale: 1.25, anim: 'Ranged_2H_Shoot', desc: 'A heavy crossbow bolt that punches through a whole line of enemies.' }) },
    'Rogue_Hooded.glb': { abCd: [1, 0.5, 1], ab: { 1: SIG_AB.shadowStep }, smoke: true, kill: 'smoke', curve: { d0: 0.90, grow: 1.112, mid: 0.42 }, basic: shootBasic({ name: 'Throwing Knives', icon: 'knife', range: 7, cd: 0.48, dmg: 8.2, n: 2, spread: 0.12, speed: 24, life: 0.4, pool: 'knife', spin: 26, anim: 'Ranged_1H_Shoot', desc: 'Flicks two knives at the nearest enemy, very fast.' }) },
    'Ninja.glb': { dodge: 0.15, spd: 1.10, kill: 'ink', curve: { d0: 0.90, grow: 1.11, mid: 0.42 }, basic: shootBasic({ name: 'Kunai Fan', icon: 'knife', range: 6.5, cd: 0.85, dmg: 10.5, n: 3, spread: 0.14, speed: 26, life: 0.35, pool: 'knife', spin: 0, scale: 0.9, anim: 'Ranged_1H_Shoot', desc: 'Throws a fan of three kunai, great against crowds.' }) },
    'Mage.glb': { abCd: [0.85, 0.85, 0.85], kill: 'arcane', curve: { d0: 0.78, grow: 1.14 } },
    'Witch.glb': { hp: 0.95, vsSlow: 1.25, ab: { 0: SIG_AB.hexNova }, kill: 'bubble', curve: { d0: 0.88, grow: 1.112, mid: 0.32 }, basic: boltBasic({ name: 'Hex Bolt', icon: 'hex', cd: 0.85, dmg: 14, color: 0xd070ff, tipY: 0.5, slow: 0.4, desc: 'A hex that slows the enemy for 2 seconds.' }) },
    'Necromancer.glb': { hp: 1.1, souls: true, ab: { 2: SIG_AB.soulHarvest }, kill: 'soul', curve: { d0: 0.70, grow: 1.132 }, basic: boltBasic({ name: 'Soul Bolt', icon: 'skull', cd: 0.92, dmg: 16, color: 0x8dff6a, tipY: 0.9, desc: 'A bolt of green soul-fire at the nearest enemy.' }) },
    'MagicalGirl.glb': { hp: 0.88, crit: 0.12, ab: { 2: SIG_AB.starTempest }, kill: 'star', curve: { d0: 0.74, grow: 1.142 }, basic: boltBasic({ name: 'Star Chain', icon: 'star', cd: 0.68, dmg: 11.5, color: 0xff8ad8, tipY: 0.5, chain: true, thick: 0.09, desc: 'A quick star bolt that leaps to a second enemy.' }) },
    'Druid.glb': { hp: 1.25, regen: 0.015, ab: { 2: SIG_AB.wildBloom }, kill: 'leaf', curve: { d0: 0.86, grow: 1.115, hpLvl: 22 }, basic: boltBasic({ name: 'Thorn Shot', icon: 'leaf', cd: 0.90, dmg: 11.5, color: 0x9bd05a, tipY: 0.9, dot: 8, dotT: 4, desc: 'A thorn that poisons the enemy for 8 damage a second.' }) },
    'Vampire.glb': { hp: 1.2, steal: 0.16, ab: { 0: SIG_AB.bloodNova }, kill: 'mist', curve: { d0: 0.82, grow: 1.118, mid: 0.30, hpLvl: 20 }, basic: boltBasic({ name: 'Blood Bolt', icon: 'drop', cd: 0.84, dmg: 15.5, color: 0xff3050, tipY: 0.3, desc: 'A blood bolt that heals you for part of the damage.' }) },
  };
  Object.assign(ICON, ABILITY_ICONS);
  applyAbilityIcons(KITS, SIG_AB, VAR, ROSTER);

  // ------------------------------------------------------------------ casting
  const bestTarget = () => {
    const l = L(), rb = H.kit.basic.range; let t = H.target;
    if (t && (t.state === 'dead' || !t.vis)) t = H.target = null;
    if (t && dist(t.x, t.z, l.x, l.z) <= rb + t.rad) {
      if (!(t.state === 'idle' && (t.kind === 'mini' || t.d.boss) && !R.reveal && (seenAt ? seenAt(t.x, t.z) < 0.75 : false))) return t;
    }
    let b = null, bd = rb;
    mobGrid.query(l.x, l.z, rb + 1.5, (m) => {
      if (m.state === 'spawn' || !m.vis) return;
      // Never auto-shoot a sleeping Mini-Boss or Raid Boss — players must intentionally pull them!
      if (m.state === 'idle' && (m.kind === 'mini' || m.d.boss)) return;
      const d = dist(m.x, m.z, l.x, l.z) - m.rad;
      if (d <= bd) { bd = d; b = m; }
    });
    return b;
  };
  const hands = () => (CUR.ai ? !!(CUR.brain?.carry || CUR.brain?.work) : (CUR === P0 ? !!cx.carrying?.() : !!(CUR.brain?.carry || CUR.brain?.work)));
  const cast = (i, manual) => {
    const a = H.kit.ab[i]; if (H.dead || R.over || CUR.extracted) return false;
    if (H.cds[i] > 0) { if (manual) nope(i, `${a.name} cooling down · ${H.cds[i].toFixed(1)}s`); return false; }
    if (hands()) { if (manual) nope(i, 'Hands full: deliver or drop (G)'); return false; }
    const tg = bestTarget(), l = L();
    if (!a.free && !tg) { if (manual) nope(i, 'No enemy in range'); return false; }
    if (!a.free && a.range && tg && dist(tg.x, tg.z, l.x, l.z) - tg.rad > a.range) { if (manual) nope(i, 'Too far'); return false; }
    if (R.ghost) {
      NET.out?.(binCodec.encodeCast(i)); H.cds[i] = cdOf(i); NET.pressT[i] = performance.now();
      // predicted: show the spell now; the host's matching 'cast' event for this player is then skipped (see applyEv)
      if (CUR === P0) { NET.pred.push({ i, t: performance.now() }); castAb(a, i, tg); if (H.lock > 0.3) H.lock = 0.3; slotEls[i + 1].classList.add('used'); setTimeout(() => slotEls[i + 1].classList.remove('used'), 200); }
      return true;
    }
    castAb(a, i, tg); H.cds[i] = cdOf(i); netEv('cast', { n: CUR.nid, i, tg: tg ? tg.id : 0 });
    if (H.v.smoke && a.name === 'Roll Back') { const p = pos3(l.x, l.z, 0.5); for (let k = 0; k < 3; k++) puff(p, { size: 1.1, grow: 2.2, life: 1.4, color: 0x4a4560, mult: 1, rise: 0.4, a0: 0.5, drift: 1.2 }); }
    if (CUR === P0) { slotEls[i + 1].classList.add('used'); setTimeout(() => slotEls[i + 1].classList.remove('used'), 200); } return true;
  };
  const cdOf = (i) => H.kit.ab[i].cd * H.cdMul * (H.v.abCd ? H.v.abCd[i] : 1) * (1 - 0.06 * (CUR.pm.ab[i] - 1));
  // Every cast goes through here: rank scales the damage, and an Ascended ability repeats itself once, a little weaker.
  const castAb = (a, i, tg) => {
    const dm = H.dmg, ar = abRank(i); H.dmg = dm * ar;
    try {
      a.cast(tg);
      if (CUR.pm.up[i]) {
        H.dmg = dm * ar * ECHO_POW;
        after(ECHO_AT, () => { if (H.dead || R.over) return; const t2 = a.free || (tg && tg.state !== 'dead') ? tg : bestTarget(); if (!a.free && !t2) return; const l = L(); ring(pos3(l.x, l.z, 0.1), { r: 1.7, color: 0xffd34d, life: 0.4, mult: 3 }); a.cast(t2); });
      }
    } finally { H.dmg = dm; }
  };
  const nope = (i, why) => { const el = slotEls[i + 1]; el.classList.remove('no'); void el.offsetWidth; el.classList.add('no'); hintEl.textContent = why; hintEl.style.opacity = 1; hintT = 1.2; };
  let hintT = 0;

  const updateHero = (dt) => {
    const l = L();
    for (let i = 0; i < 3; i++) if (H.cds[i] > 0) { H.cds[i] = Math.max(0, H.cds[i] - dt); if (H.cds[i] === 0 && CUR === P0) { const el = slotEls[i + 1]; el.classList.remove('rdy'); void el.offsetWidth; el.classList.add('rdy'); } }
    H.atkCd = Math.max(0, H.atkCd - dt); H.inv = Math.max(0, H.inv - dt); H.buff = Math.max(0, H.buff - dt); H.calm += dt; H.hitT = Math.max(0, H.hitT - dt);
    if (l.face) l.face.t -= dt;
    if (H.lock > 0) { H.lock -= dt; if (H.lock <= 0 && !H.dead) l.was = null; }
    if (H.dead) { if (structs[0]) { if (!H.rezBy) H.rt -= dt; } else H.rt = Math.max(H.rt, 1); if (H.rt <= 0) respawn(); return; }
    if (emerge.on && CUR === P0) emergeTick(dt);
    if (H.calm > 3.5 && H.hp < H.max) {
      const cp = structs[0];
      const nearPost = !!(cp && !cp.dead && dist(l.x, l.z, cp.x, cp.z) <= 6.8);
      const rate = nearPost ? 0.075 : (H.calm > 4.5 ? 0.02 : 0);
      if (rate > 0) {
        const gain = H.max * rate * dt;
        H.hp = Math.min(H.max, H.hp + gain);
        if (nearPost) {
          H.hearthAcc = (H.hearthAcc || 0) + gain;
          H.hearthT = (H.hearthT || 0) - dt;
          if (H.hearthT <= 0) {
            H.hearthT = 1.1;
            const show = Math.round(H.hearthAcc); H.hearthAcc = 0;
            if (show > 0) {
              const hy = gY(tileAt(l.x, l.z), l.x, l.z);
              floater(l.x, hy + 1.6, l.z, `+${show}`, '#7dffa0', 1.05);
              sparks(V(l.x, hy + 0.9, l.z), { n: 4, speed: 1.4, dir: V(0, 1, 0), cone: 0.6, color: 0x7dffa0, mult: 4, life: 0.6, grav: -0.6, size: 0.55 });
            }
          }
        }
      }
    }
    if (H.v.regen && H.hp < H.max) H.hp = Math.min(H.max, H.hp + H.max * H.v.regen * dt);
    if (H.dash) { const D = H.dash, st = Math.min(D.left, D.sp * dt); const nx = l.x + D.dx * st, nz = l.z + D.dz * st; if (roomAt(nx, nz, l.x, l.z)) { l.x = nx; l.z = nz; D.left -= st; } else D.left = 0; D.t -= dt; if (D.t <= 0 || D.left <= 0.01) { H.dash = null; if (CUR.remote) CUR.ep = (CUR.ep || 0) + 1; } l.moving = true; }
    const tg = bestTarget();
    if (CUR === P0 && !P0.ai && H.target && H.target.state !== 'dead' && dist(H.target.x, H.target.z, l.x, l.z) > H.kit.basic.range + H.target.rad - 0.3 && !isMoving() && !H.dash) { chaseT -= dt; if (chaseT <= 0) { chaseT = 0.5; walkToXZ(H.target.x, H.target.z); } }
    if (tg && H.atkCd <= 0 && H.lock <= 0 && !H.dash && !hands()) { H.kit.basic.cast(tg); netEv('cast', { n: CUR.nid, i: -1, tg: tg.id }); H.atkCd = H.kit.basic.cd * H.cdMul * (H.v.lust ? 1 - 0.35 * (1 - H.hp / H.max) : 1); }
    if (autoOn() && H.lock <= 0 && !H.dash && !hands()) for (let i = 0; i < 3; i++) { const a = H.kit.ab[i]; if (H.auto[i] && a.smart && H.cds[i] <= 0) { const t2 = bestTarget(); if (a.smart(t2) && (a.free || (t2 && dist(t2.x, t2.z, l.x, l.z) - t2.rad <= (a.range || 99)))) { cast(i, false); break; } } }
  };
  let chaseT = 0;
  // Boss focus: while a warlord, mini-boss or boss is the focused target, human abilities stop auto-firing so the player times them around its red circles. AI bots always auto-cast.
  const bossFocus = () => !!(H.target && H.target.d.elite && H.target.state !== 'dead');
  const autoOn = () => H.autoAll && (CUR.ai || !bossFocus());

  // ------------------------------------------------------------------ mob behaviour
  const mobHits = (m) => {
    const l = L(), d = dist(m.x, m.z, l.x, l.z);
    const sqChk = bossSquadCheck(m, players, posOf);
    const dmg = m.d.dmg * dmgMul(m) * (sqChk.short ? 1.35 : 1);
    if (m.tS) { const S = m.tS; if (S.hp > 0) { S.hit(dmg * 0.75); sparks(pos3(S.x, S.z, 1.0), { n: 5, speed: 3, color: 0xffb060, mult: 5, life: 0.25 }); sfx.thud(); } return; }
    if (m.d.ranged) {
      // Skeleton Mage fires an Arcane 3-Bolt Fan Barrage every 3rd shot (dodgeable by strafing or Blink/Roll!)
      m.shots = (m.shots || 0) + 1;
      const fan = (m.shots % 3 === 0) ? [-0.24, 0, 0.24] : [0];
      const baseA = ang(l.x - m.x, l.z - m.z), sp = 9.5, y = mobY(m) + 0.9;
      for (const off of fan) {
        const a = baseA + off, o = boltMesh();
        o.position.set(m.x, y, m.z);
        shots.push({ o, x: m.x, y, z: m.z, vx: Math.sin(a) * sp, vz: Math.cos(a) * sp, t: 0, life: 1.6, dmg: fan.length > 1 ? dmg * 0.72 : dmg, mine: false, hit: new Set() });
        netEv('mshot', { x: +m.x.toFixed(2), y: +y.toFixed(2), z: +m.z.toFixed(2), a: +a.toFixed(3) });
      }
      sfx.zap(); return;
    }
    // Siege Warlord 50% HP War Cry Rally: hastens nearby skeletons so players prioritize focus-firing Warlords!
    if (m.type === 'warlord' && !m.warCried && m.hp <= m.max * 0.5) {
      m.warCried = true;
      ring(pos3(m.x, m.z, 0.15), { r: 6.5, color: 0xffa030, life: 0.7, mult: 3 });
      sfx.horn?.();
      for (const o of mobsNear(m.x, m.z, 6.5)) { o.hasteT = 5.0; }
      floater(m.x, mobY(m) + 2.2, m.z, 'WAR CRY!', '#ffb83a', 1.25);
    }
    if (d <= m.d.rng + 0.3) { hurtHero(dmg, m); sparks(V(l.x, g0y(l) + 0.8, l.z), { n: 5, speed: 3, color: 0xff6a5a, mult: 5, life: 0.25 }); }
  };
  // Hostile enemy bolts are vivid crimson-red (never violet/blue like friendly Mage/Witch/Spark Mage bolts!)
  const boltGeo = new THREE.SphereGeometry(0.24, 10, 8), boltMat = new THREE.MeshBasicMaterial({ color: 0xff263b, toneMapped: false });
  const boltMesh = () => { const o = new THREE.Mesh(boltGeo, boltMat); g.add(o); return o; };
  const slamFx = (sx, sz, r, boss = false) => {
    const y = gY(tileAt(sx, sz), sx, sz), p = V(sx, y, sz);
    setSchool(boss ? 'fire' : 'earth');
    if (boss) eruptField(g, p, r * 0.95, p, { hold: 0.5 });
    else spike(g, p, { h: 1.9 + r * 0.35, w: 0.85, hold: 0.45 });
    scorch(p, r * 0.7, 14);
    sparks(V(sx, y + 0.3, sz), { n: 20, speed: 7, color: 0xffb060, mult: 6 });
    flash(V(sx, y + 0.8, sz), { color: 0xff8a3a, k: 8, life: 0.2, dist: 8 });
    shake(boss ? 0.7 : 0.35); (boss ? (sfx.bossSlam || sfx.boom) : sfx.boom)?.({ x: sx, z: sz });
  };

  // Plays a killed mob's death animation to completion, then smoothly sinks & fades it into the ground before retiring
  const stepDeadMob = (m, dt) => {
    const w = m.c.wrap;
    if (m.anim !== 'Death_A!') {
      if (!m.c.isVat) { m.c.mixer.sleep = false; m.nap = false; }
      play(m, 'Death_A', true);
    }
    m.t += dt;
    const deathDur = m.deathDur || (m.c.dur ? Math.min(2.2, Math.max(0.75, m.c.dur('Death_A'))) : 0.85);
    const sinkDur = m.sinkDur || (m.d.boss ? 2.0 : m.d.elite ? 1.55 : 1.25);
    if (m.t >= deathDur + sinkDur) { w.visible = false; retire(m); return true; }
    m.y = mobY(m);
    const show = m.vis || R.reveal;
    w.visible = show;
    if (m.t <= deathDur) {
      w.position.set(m.x, lerp(w.position.y, m.y, 0.35), m.z);
      if (m.c.isVat) m.c.setFade(0);
    } else {
      const rawK = Math.min(1, (m.t - deathDur) / sinkDur);
      const sinkK = rawK * rawK * (3 - 2 * rawK);
      const sinkDepth = (m.d.large ? 1.35 : m.d.elite ? 0.95 : 0.68) * (m.sc || 1);
      w.position.set(m.x, m.y - sinkK * sinkDepth, m.z);
      if (m.c.isVat) {
        m.c.setFade(rawK);
      } else if (show && !m.sinkPuff) {
        m.sinkPuff = true;
        puff(V(m.x, m.y + 0.2, m.z), { size: 0.7 * (m.sc || 1), grow: 1.5, life: 1.0, color: 0x5c5347, a0: 0.36, rise: 0.35 });
      }
    }
    if (!m.c.isVat) { m.c.mixer.skip = 1; m.c.mixer.sleep = false; m.nap = false; }
    return true;
  };

  const updateMob = (m, dt) => {
    const l = L(), w = m.c.wrap, d = m.d, dh = dist(m.x, m.z, l.x, l.z);
    if (m.state === 'dead') {
      const seenVal = seenAt ? seenAt(m.x, m.z) : (shown(m.x, m.z) ? 1 : 0);
      m.vis = R.reveal || (m.vis ? seenVal > 0.04 : seenVal > 0.14);
      stepDeadMob(m, dt);
      return;
    }
    // Extraction beam-up physics: pulled skyward for ~0.9-1.8s, then loses grip and crashes back down to earth!
    if (m.lift) {
      const lf = m.lift; lf.a += dt;
      if (lf.a < lf.fa) { lf.y += lf.vy * dt; lf.vy *= Math.max(0.2, 1 - dt * 0.55); }
      else { lf.vy -= 22 * dt; lf.y += lf.vy * dt; }
      m.ry += lf.spin * dt;
      const gy = mobY(m);
      if (lf.a >= lf.fa && lf.y <= 0) {
        m.lift = null; m.y = gy; w.position.set(m.x, gy, m.z);
        puff(V(m.x, gy + 0.25, m.z), { size: 0.85, grow: 2, life: 1, color: 0x8a7a60, a0: 0.42 });
        debris(V(m.x, gy + 0.2, m.z), { n: 4, speed: 3.5, size: 0.09 });
        sfx.thud();
        if (m.state !== 'dead') hurt(m, Math.max(45, m.max * 0.45), { raw: true, noCrit: true, stun: 1.4, quiet: true });
      } else {
        m.y = gy + Math.max(0, lf.y); w.position.set(m.x, m.y, m.z); w.rotation.y = m.ry; w.visible = true;
      }
      return;
    }
    // Smooth fog-edge visibility hysteresis (zero flashing in/out at fog edges!)
    // Visible mobs within 36u step EVERY frame cleanly; only far/fogged mobs (>36u or hidden) use 3x tiered AI.
    const seenVal = seenAt ? seenAt(m.x, m.z) : (shown(m.x, m.z) ? 1 : 0);
    m.vis = R.reveal || (m.vis ? seenVal > 0.04 : seenVal > 0.14);
    if (!m.d.elite && !m.lift && m.state === 'chase' && (!m.vis || dh > 36)) {
      m.tAcc = (m.tAcc || 0) + dt;
      m.tTick = ((m.tTick || 0) + 1);
      if (m.tTick % 3 !== (m.id % 3)) {
        if (!m.vis && w.visible) w.visible = false;
        return;
      }
      dt = Math.min(0.10, m.tAcc); m.tAcc = 0;
    } else if (m.tAcc) { dt = Math.min(0.10, dt + m.tAcc); m.tAcc = 0; }
    m.hitT = Math.max(0, m.hitT - dt); m.cdT -= dt; m.slamT -= dt;
    if (m.slowT > 0) { m.slowT -= dt; if (m.slowT <= 0) m.slow = 0; }
    if (m.hexT > 0) m.hexT = Math.max(0, m.hexT - dt);
    if (m.dot && m.state !== 'dead') { m.dot.t -= dt; m.dotAcc += dt; if (m.dotAcc >= 0.5) { m.dotAcc -= 0.5; hurt(m, m.dot.dps * 0.5, { quiet: true, noCrit: true }); sparks(V(m.x, mobY(m) + 0.6 * m.sc, m.z), { n: 2, speed: 1, color: 0x8be04a, mult: 5, life: 0.4 }); } if (m.dot && m.dot.t <= 0) m.dot = null; if (m.state === 'dead') return; }
    if (m.hasteT > 0) m.hasteT = Math.max(0, m.hasteT - dt);
    const sp = d.sp * (m.spMul || 1) * (m.slow ? m.slow : 1) * (m.hasteT > 0 ? 1.26 : 1);
    // Skeleton Rogue Shadow Lunge: rapid closing dash across 3.8u when stalking isolated heroes
    if (m.type === 'rogue' && m.state === 'chase' && !m.lair && dh > 2.4 && dh < 4.8 && (!m.lungeCd || m.lungeCd <= 0)) {
      m.lungeCd = 6.5;
      const a = ang(l.x - m.x, l.z - m.z);
      m.kx += Math.sin(a) * 5.2; m.kz += Math.cos(a) * 5.2;
      puff(V(m.x, mobY(m) + 0.4, m.z), { size: 0.65, grow: 1.4, life: 0.4, color: 0x3a2f4a, a0: 0.4 });
    }
    if (m.lungeCd > 0) m.lungeCd -= dt;
    if (m.state !== 'return') m.rbest = undefined;
    if (m.kx || m.kz) { const k = Math.hypot(m.kx, m.kz); if (k > 0.05) { moveMob(m, m.kx, m.kz, k, dt); m.kx *= Math.exp(-7 * dt); m.kz *= Math.exp(-7 * dt); } else m.kx = m.kz = 0; }
    // Sea / Water rescue: if knockback or coastal crowding ever puts a mob on non-walkable water, guide it cleanly back onto dry land!
    if (m.state !== 'dead' && !walkAt(m.x, m.z)) {
      const ix = -m.x, iz = -m.z, il = Math.hypot(ix, iz) || 1;
      for (const r of [0.8, 1.6, 2.6, 4.0]) {
        const rx = m.x + (ix / il) * r, rz = m.z + (iz / il) * r;
        if (walkAt(rx, rz)) { m.x = rx; m.z = rz; m.kx = 0; m.kz = 0; break; }
      }
    }
    switch (m.state) {
      case 'spawn': m.t += dt; if (m.t > 1.3) { m.state = 'chase'; play(m, 'Running_A'); } break;
      case 'idle': {
        // Fog MUST lift clearly above a camp / Mini-Boss / Raid Boss before it can aggro!
        // Mini-Bosses & Raid Boss wait for an intentional pull (player attack or stepping right inside their uncovered arena), never accidental fog-edge scouting.
        const fogLifted = R.reveal || (seenVal >= 0.75 && !(cx.deepFog && cx.deepFog(m.x, m.z)));
        const pullR = (m.kind === 'mini' || m.d.boss) ? (m.d.boss ? 4.2 : 3.4) : Math.min(5.5, d.aggro || 5.5);
        if (!H.dead && m.lair && fogLifted && dh < pullR) aggro(m);
        play(m, 'Idle_A');
        break;
      }
      case 'return': {
        const hx = m.home.x - m.x, hz = m.home.z - m.z, hd = Math.hypot(hx, hz); m.hp = Math.min(m.max, m.hp + m.max * 0.2 * dt);
        if (hd < 0.4) { m.state = 'idle'; m.hp = m.max; break; }
        // wedged (no closer for 1.5s, e.g. a water or bridge corner): reappear on the camp instead of sitting there healing
        if (m.rbest === undefined) { m.rbest = hd; m.rbT = 0; }
        if (hd < m.rbest - 0.3) { m.rbest = hd; m.rbT = 0; }
        else if ((m.rbT += dt) > 1.5) { m.x = m.home.x; m.z = m.home.z; m.rbest = undefined; break; }
        const [dx, dz] = stepToward(m, m.home.x, m.home.z, homeFlow(m));
        moveMob(m, dx, dz, sp * 1.4, dt); m.ry = ang(dx, dz); play(m, 'Running_A', false, 1); break;
      }
      case 'chase': {
        if (m.stun > 0) { m.stun -= dt; break; }
        if (H.dead && m.lair) { m.state = 'return'; break; }
        // Castle Siege Targeting (True Tower Defense!):
        //  - Wave mobs ALWAYS march to destroy the Command Post through your tower maze — NEVER lured across the map by explorers!
        //  - Mobs ONLY peel to fight a hero defending inside the Castle Perimeter (<= 13.5u of Command Post) or physically body-blocking (< 2.2u).
        //  - Exploration threats (m.lair: Guard Camps, Mini-Bosses, Raid Boss) actively hunt venturing heroes out on the island!
        const post = structs[0]; let tS = null, breachTile = null;
        const heroNearPost = post && !H.dead && dist(l.x, l.z, post.x, post.z) <= 13.5;
        const pdPost = post ? dist(m.x, m.z, post.x, post.z) - post.rad : 1e9;
        const heroIntercept = !H.dead && (
          m.d.elite
            ? ((heroNearPost && dh <= 12.5) || dh <= 3.8)
            : ((heroNearPost && dh <= 4.2) || (dh <= 2.2 && pdPost > 5.0))
        );
        const chasePost = !m.lair && post && (H.dead || !heroIntercept);
        if (chasePost) {
          if (pdPost <= d.rng + 0.28) {
            tS = post;
          } else {
            const br = nextBreachStep(m);
            if (br?.blocker) tS = br.blocker;
            else if (br?.tile) breachTile = br.tile;
            else tS = post; // Never fall back to chasing a distant hero when locked onto the Command Post!
          }
        }
        // Elemental Mini-Boss signature telegraphed mechanics (Fire from Heaven / Deep Freeze / Tidal Wave / Void Mind-Tether / Chain Thunder)!
        if (!R.ghost && m.kind === 'mini' && m.vis && !H.dead && dh < 13 && (m.elemCd = (m.elemCd ?? 7) - dt) <= 0) {
          m.elemCd = 9.5;
          const elem = m.arch?.elem || 'fire';
          const hList = players.filter((Q) => !Q.H.dead && !Q.extracted && posOf(Q) && dist(posOf(Q).x, posOf(Q).z, m.x, m.z) < 13);
          if (hList.length) {
            if (elem === 'fire') {
              // Fire from Heaven: 3 staggered craggy burning meteors onto telegraphed red craters!
              if (nearCam(m.x, m.z, 26)) toast(`<b style="color:#ff7a3a">🔥 ${m.name}: FIRE FROM HEAVEN!</b> · Dodge the falling meteors!`, '#ff7a3a');
              hList.slice(0, 3).forEach((Q, idx) => afterCore(idx * 0.35, () => {
                if (m.state === 'dead' || !R.on) return;
                const pe = posOf(Q); if (!pe) return;
                dropBurningMeteor(pe.x, pe.z, { r: 2.8, fallDur: 1.35, sc: 0.9, friendly: false, onImpact: (ix, iz) => {
                  for (const Q2 of players) { if (Q2.H.dead) continue; const e2 = posOf(Q2); if (e2 && dist(e2.x, e2.z, ix, iz) < 2.9) as(Q2, () => hurtHero(Math.round(Q2.H.max * 0.28), m)); }
                } });
              }));
            } else if (elem === 'ice') {
              // Deep Freeze Ring: 1.5s glacial telegraph freezes any hero inside for 2.2s in 3D crystal spikes!
              const fx = m.x, fz = m.z;
              if (nearCam(fx, fz, 26)) toast(`<b style="color:#62d4ff">❄️ ${m.name}: DEEP FREEZE!</b> · Step outside the frost ring!`, '#62d4ff');
              telegraph(fx, fz, 4.8, 1.5, () => {
                if (m.state === 'dead' || !R.on) return;
                const fp = pos3(fx, fz); coldMist(fp, 4.8, 12); sfx.ice?.({ x: fx, z: fz });
                for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.283; iceSpikes(V(fx + Math.cos(a) * 3.0, fp.y, fz + Math.sin(a) * 3.0), 1.4, 4); }
                for (const Q2 of players) {
                  if (Q2.H.dead) continue; const e2 = posOf(Q2);
                  if (e2 && dist(e2.x, e2.z, fx, fz) < 4.9) {
                    Q2.H.lock = Math.max(Q2.H.lock, 2.2);
                    as(Q2, () => hurtHero(Math.round(Q2.H.max * 0.2), m));
                    popText(V(e2.x, mobY(m) + 2.1, e2.z), '❄️ FROZEN!', { color: '#7fe8ff', size: 0.45 });
                  }
                }
              }, 'wind');
            } else if (elem === 'water') {
              // Crashing Tidal Wave: sweeping glowing aqua crest along a telegraphed corridor!
              const tgt = posOf(hList[0]);
              const dirA = ang(tgt.x - m.x, tgt.z - m.z), ux = Math.sin(dirA), uz = Math.cos(dirA);
              if (nearCam(m.x, m.z, 26)) toast(`<b style="color:#38d9f5">🌊 ${m.name}: TIDAL WAVE!</b> · Sidestep the surge!`, '#38d9f5');
              telegraph(m.x + ux * 4.5, m.z + uz * 4.5, 3.2, 1.2, () => {
                if (m.state === 'dead' || !R.on) return;
                let wt = 0; const hitSet = new Set();
                sfx.whoosh?.({ x: m.x, z: m.z });
                spawnCore({ update(dt2) {
                  wt += dt2; const dNow = wt * 11;
                  const wx = m.x + ux * dNow, wz = m.z + uz * dNow, wy = gY(tileAt(wx, wz), wx, wz);
                  for (let lat = -2.2; lat <= 2.2; lat += 1.1) {
                    puff(V(wx - uz * lat, wy + 0.5, wz + ux * lat), { size: 1.0, grow: 1.6, life: 0.45, color: 0x38d9f5, mult: 2.4, rise: 0.8, a0: 0.65 });
                  }
                  for (const Q2 of players) {
                    if (Q2.H.dead || hitSet.has(Q2)) continue; const e2 = posOf(Q2);
                    if (e2 && dist(e2.x, e2.z, wx, wz) < 2.8) {
                      hitSet.add(Q2);
                      as(Q2, () => hurtHero(Math.round(Q2.H.max * 0.24), m));
                      const nx = e2.x + ux * 2.8, nz = e2.z + uz * 2.8;
                      if (walkAt(nx, nz)) { e2.x = nx; e2.z = nz; }
                      popText(V(e2.x, wy + 2.0, e2.z), '🌊 SWEPT!', { color: '#58e4ff', size: 0.42 });
                    }
                  }
                  return wt < 0.9;
                } });
              }, 'wind');
            } else if (elem === 'void') {
              // Void Mind-Control Tether: 1.8s purple leash — sprint >10.5u away to snap it, or suffer 2.2s Fear/Mind Control!
              const victim = hList[Math.floor(Math.random() * hList.length)];
              const ve0 = posOf(victim);
              if (nearCam(m.x, m.z, 26)) toast(`<b style="color:#c87bff">🧠 ${m.name}: MIND TETHER on ${dispNameOf(victim)}!</b> · Sprint away (>10u) to break!`, '#c87bff');
              let mt = 0;
              spawnCore({ update(dt2) {
                mt += dt2;
                const ve = posOf(victim);
                if (!R.on || m.state === 'dead' || victim.H.dead || !ve) return false;
                const dd = dist(m.x, m.z, ve.x, ve.z);
                if (dd > 10.5) {
                  popText(V(ve.x, gY(tileAt(ve.x, ve.z), ve.x, ve.z) + 2.2, ve.z), '✦ TETHER SNAPPED!', { color: '#7dffa0', size: 0.42 });
                  return false;
                }
                if (Math.random() < dt2 * 14) lightning(V(m.x, mobY(m) + 1.4, m.z), V(ve.x, gY(tileAt(ve.x, ve.z), ve.x, ve.z) + 1.1, ve.z), { color: 0xc87bff, thick: 0.08 });
                if (mt >= 1.8) {
                  victim.H.lock = Math.max(victim.H.lock, 2.2);
                  as(victim, () => hurtHero(Math.round(victim.H.max * 0.22), m));
                  popText(V(ve.x, gY(tileAt(ve.x, ve.z), ve.x, ve.z) + 2.2, ve.z), '🧠 MIND CONTROLLED!', { color: '#e08aff', size: 0.46 });
                  ring(V(ve.x, gY(tileAt(ve.x, ve.z), ve.x, ve.z) + 0.15, ve.z), { r: 2.5, color: 0xc87bff, life: 0.7, mult: 3.5 });
                  return false;
                }
                return true;
              } });
            } else {
              // Storm Chain Thunder: telegraphed lightning pillars on up to 3 heroes!
              if (nearCam(m.x, m.z, 26)) toast(`<b style="color:#ffd24a">⚡ ${m.name}: CHAIN THUNDER!</b> · Spread out!`, '#ffd24a');
              hList.slice(0, 3).forEach((Q) => {
                const pe = posOf(Q); if (!pe) return;
                const sx = pe.x, sz = pe.z;
                telegraph(sx, sz, 2.4, 1.25, () => {
                  if (m.state === 'dead' || !R.on) return;
                  const sy = gY(tileAt(sx, sz), sx, sz);
                  lightning(V(sx, sy + 14, sz), V(sx, sy + 0.1, sz), { color: 0xffe46b, thick: 0.18, branches: 2 });
                  ring(V(sx, sy + 0.12, sz), { r: 2.5, color: 0xffd24a, life: 0.5, mult: 3.5 });
                  sfx.zap?.({ x: sx, z: sz });
                  for (const Q2 of players) { if (Q2.H.dead) continue; const e2 = posOf(Q2); if (e2 && dist(e2.x, e2.z, sx, sz) < 2.5) as(Q2, () => hurtHero(Math.round(Q2.H.max * 0.24), m)); }
                }, 'earth');
              });
            }
          }
        }
        if (H.dead && !tS && !breachTile) { if (post) tS = post; else { play(m, 'Idle_A'); break; } }
        if (m.lair && dist(m.x, m.z, m.home.x, m.home.z) > (d.leash || 14)) { m.state = 'return'; for (const o of mobs) if (o.lair === m.lair && o.state === 'chase') o.state = 'return'; break; }
        const tx = tS ? tS.x : breachTile ? breachTile.x : l.x, tz = tS ? tS.z : breachTile ? breachTile.z : l.z;
        const th = tS ? dist(m.x, m.z, tx, tz) - tS.rad : dh;
        const inRange = tS ? th <= d.rng + 0.2 : !breachTile && (d.ranged ? dh <= d.rng && clearLine(m.x, m.z, l.x, l.z) : dh <= d.rng + 0.18);
        if (!tS && !breachTile && d.slam && m.slamT <= 0 && dh < d.slam.r + 3.5) { m.state = 'slam'; m.t = 0; m.hit = false; const sx = l.x, sz = l.z; m.slamPos = [sx, sz]; play(m, d.slamAnim || d.anim, true, 0.8); netEv('tele', { x: +sx.toFixed(2), z: +sz.toFixed(2), r: d.slam.r, w: d.slam.wind }); telegraph(sx, sz, d.slam.r, d.slam.wind, () => { for (const Q of players) { if (Q.H.dead) continue; const qe = posOf(Q); if (qe && dist(qe.x, qe.z, sx, sz) < d.slam.r + 0.3) as(Q, () => hurtHero(d.slam.dmg * dmgMul(m), m)); } slamFx(sx, sz, d.slam.r, !!d.boss); }, d.boss ? 'fire' : 'earth'); break; }
        if (inRange && m.cdT <= 0) { m.state = 'atk'; m.t = 0; m.hit = false; m.tS = tS; m.ry = ang(tx - m.x, tz - m.z); play(m, d.anim, true, d.ranged ? 1 : 1.1); break; }
        if (inRange) { m.ry = ang(tx - m.x, tz - m.z); play(m, 'Idle_A'); break; }
        const [rawDx, rawDz] = (post && (breachTile || tS === post))
          ? stepToward(m, post.x, post.z, postFlow)
          : stepToward(m, tx, tz, CUR.flow);
        const ox = m.x, oz = m.z;
        // Organic flank drift: spreads marching hordes into wide, natural, churning rivers instead of single-file clones!
        const fl = m.flank || 0, flK = fl && dh > 3.5 ? 0.26 : 0;
        const dx = rawDx - rawDz * fl * flK, dz = rawDz + rawDx * fl * flK;
        moveMob(m, dx, dz, sp, dt); m.ry = ang(dx, dz); m.vx = (m.x - ox) / dt; m.vz = (m.z - oz) / dt; play(m, 'Running_A', false, (0.8 + sp / 6) * (m.spMul || 1));
        // a camp mob that can't move for 2s (wedged on an edge) gives up and walks home along the camp path
        if (m.lair) { m.stuck = Math.hypot(m.x - ox, m.z - oz) < sp * dt * 0.25 ? m.stuck + dt : 0; if (m.stuck > 2) { m.state = 'return'; m.stuck = 0; } }
        break;
      }
      case 'atk': m.t += dt; if (m.stun > 0) { m.stun -= dt; m.state = 'chase'; break; } { const S = m.tS, ax = S ? S.x : l.x, az = S ? S.z : l.z; m.ry = ang(ax - m.x, az - m.z); } if (!m.hit && m.t > (d.ranged ? 0.55 : 0.4)) { m.hit = true; mobHits(m); } if (m.t > 0.9) { m.state = 'chase'; m.cdT = d.cd * (m.phase >= 3 ? 0.72 : 1) * rand(0.9, 1.15); m.anim = ''; m.tS = null; } break;
      case 'slam': m.t += dt; m.ry = ang(m.slamPos[0] - m.x, m.slamPos[1] - m.z); if (m.t > d.slam.wind + 0.5) { m.state = 'chase'; m.slamT = d.slam.cd * (m.phase >= 3 ? 0.72 : 1) * rand(0.9, 1.2); m.cdT = 0.8; m.anim = ''; } break;
    }
    if (m.d.boss && !R.ghost) raidBoss?.tick(m, dt, R);
    if (m.state !== 'dead') { m.vx *= 0.9; m.vz *= 0.9; }
    // Silky-smooth viscous crowd separation: tight 1.06x body radius so mobs pack densely & pile up against heroes/walls
    // without stacking on the same body OR pinball-jerking across the screen (accumulated vector clamped to <= 1.35 * dt)!
    if ((m.state === 'chase' || m.state === 'idle') && m.vis && dh < 26) {
      let sep = 0, sx = 0, sz = 0;
      mobGrid.query(m.x, m.z, m.rad * 2.4 + 0.35, (o) => {
        if (o === m || sep >= 5) return;
        const dx = m.x - o.x, dz = m.z - o.z, min = (m.rad + o.rad) * 1.06, d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-6) {
          const dd = Math.sqrt(d2), push = (min - dd) / min;
          sx += (dx / dd) * push; sz += (dz / dd) * push;
          sep++;
        }
      });
      if (sep > 0) {
        const sl = Math.hypot(sx, sz);
        if (sl > 1e-4) {
          const step = Math.min(1.35 * dt, sl * 2.2 * dt);
          const nx = m.x + (sx / sl) * step, nz = m.z + (sz / sl) * step;
          if (walkAt(nx, nz)) { m.x = nx; m.z = nz; }
        }
      }
    }
    const show = m.vis || R.reveal;
    w.visible = show;
    if (show || !m.c.isVat) {
      m.y = mobY(m); w.position.set(m.x, lerp(w.position.y, m.y, 0.35), m.z);
      let da = adiff(m.ry, w.rotation.y); w.rotation.y += da * Math.min(1, dt * 12);
    }
    if (m.c.isVat) {
      m.c.setFlash(m.hitT > 0 ? Math.min(1, m.hitT * 6.5) : 0);
      m.c.setSlow(m.slow > 0);
    } else {
      // Only sleep full-rig mob animations when buried deep inside solid cloud-covered fog
      const nap = !R.reveal && cx.deepFog ? cx.deepFog(m.x, m.z) : !show;
      m.c.mixer.skip = 1;
      if (m.nap && !nap && m.state !== 'dead') {
        m.c.mixer.sleep = false;
        const want = m.state === 'idle' ? 'Idle_A' : m.state === 'spawn' ? 'Spawn_Ground' : 'Running_A';
        m.anim = '';
        m.c.play(want, { once: m.state === 'spawn', fade: 0 });
        m.c.mixer.update(m.state === 'spawn' ? Math.min(m.t, 1.1) : 0.25);
      }
      m.nap = nap; m.c.mixer.sleep = nap;
    }
    if (m.d.elite && m.state !== 'dead' && show) { w.position.y = m.y; }
  };

  // ------------------------------------------------------------------ the director: what comes out of the portals and when
  const portals = () => getEnts().filter((e) => e.kind === 'portal' && !e.closed);
  const pickType = () => pickMobType(prog());
  // Flank Fan-Out Spawning: scatter mobs strictly on dry, reachable land hexes around the portal (never in the sea!)
  const spawnAt = (p, type, o = {}) => {
    let sx = p.t.x, sz = p.t.z;
    for (let tries = 0; tries < 10; tries++) {
      const a = rand(0, 6.283), r = rand(1.2, 4.8);
      const cx0 = p.t.x + Math.cos(a) * r, cz0 = p.t.z + Math.sin(a) * r;
      const tt = tileAt(cx0, cz0);
      if (tt && tt.type !== 'water' && walkAt(cx0, cz0) && roomAt(cx0, cz0, p.t.x, p.t.z)) { sx = cx0; sz = cz0; break; }
    }
    const m = addMob(type, sx, sz, o);
    if (m) { m.ry = ang(-sx, -sz); puff(pos3(sx, sz, 0.4), { size: 0.7, grow: 1.4, life: 0.6, color: 0x7a2cff, mult: 2.5, rise: 0.3, a0: 0.4 }); }
    return m;
  };
  // Waves: 360° multi-angle overlapping assaults with NO silent lulls — ALL open portals keep trickling between crescendos!
  const WV = { n: 0, at: 20, lanes: [], quiet: null, left: 0, acc: 0, k: 0 };
  const wl = []; const wemit = (type, d) => { for (const f of wl) f(type, d); };
  const waveGap = () => Math.max(24, Math.round(waveGapFor(R.len) * 0.80));
  const waveReset = () => { WV.n = 0; WV.at = 28; WV.lanes = []; WV.quiet = null; WV.left = 0; WV.acc = 0; WV.k = 0; for (const p of portals()) { p.assault = false; p.quiet = false; } };
  const startWave = (P) => {
    const n = ++WV.n, ok = P.filter((p) => nearHero(p.t.x, p.t.z, false).d > 12), pool2 = (ok.length ? ok : P).slice().sort(() => Math.random() - 0.5);
    // Escalate from 2 simultaneous compass fronts -> 4-6 fronts (360° surround!) — sealing portals is how teams earn relief!
    const k = Math.max(1, Math.min(pool2.length, 2 + Math.floor(n / 2), 6));
    WV.lanes = pool2.slice(0, k); WV.quiet = null;
    for (const p of P) { p.assault = WV.lanes.includes(p); p.quiet = false; }
    // Roll a wave mutator (Wave 2+) and refresh Adaptive Director so 2-8 player novice & pro squads stay thrilled
    const avgHp = players.reduce((s, q) => s + (q.H.dead ? 0 : q.H.hp / Math.max(1, q.H.max)), 0) / Math.max(1, players.length);
    const postHp = structs[0] ? structs[0].hp / Math.max(1, structs[0].max) : 1;
    R.adapt = calcAdaptiveMul({ avgHeroHpRatio: avgHp, postHpRatio: postHp, recentDeaths: Math.min(4, R.deaths), killRate: R.kills / Math.max(15, R.t) });
    R.mut = pickWaveMutator(n, R.lastMut);
    if (R.mut) R.lastMut = R.mut.id;
    const df = getDifficulty(R.diff);
    WV.left = Math.max(4, Math.round(waveMobCount(n, pressure()) * df.count * (R.mut?.count || 1) * R.adapt)); WV.acc = 0; WV.k = 0; WV.at = R.t + waveGap();
    const from = WV.lanes.map((p) => compass(p.t.x, p.t.z)).join(' + '), q = WV.quiet ? compass(WV.quiet.t.x, WV.quiet.t.z) : '';
    let lord = false;
    if (n % 2 === 0 && n >= 2) {
      const p = WV.lanes[0], m = spawnAt(p, 'warlord', { hp: MOB.warlord.hp + 140 * R.lords }); lord = !!m;
      if (n >= 10 && WV.lanes.length > 1) spawnAt(WV.lanes[1], 'warlord', { hp: MOB.warlord.hp + 140 * R.lords });
    }
    const mTag = R.mut ? `${R.mut.ico} ${R.mut.label} · ` : '';
    const sub = `${mTag}${lord ? 'Warlord inbound! ' : ''}${from}${q ? ` · ${q} quiet` : ''}`;
    const col = lord ? '#ffb83a' : (R.mut?.col || '#ff8a5a');
    banner(`WAVE ${n}`, col, sub); netEv('banner', { t: `WAVE ${n}`, c: col, s: sub }); sfx.horn?.();
    EV.push({ t: R.t, label: 'Wave ' + n, kind: 'wave' }); wemit('wave', { n, mut: R.mut?.id || null, lanes: WV.lanes.map((p) => [p.t.x, p.t.z]), quiet: WV.quiet ? [WV.quiet.t.x, WV.quiet.t.z] : null, lord });
  };
  const tickIslandEvent = (dt, P) => {
    if (R.over || R.extract?.charging || R.dm?.on) return;
    if (R.event) {
      R.event.left -= dt;
      if (R.event.left <= 0) { R.event = null; cx.setEventMood?.(null); }
      return;
    }
    if (R.t < R.nextEvAt) return;
    const ev = pickIslandEvent(R.lastEv);
    R.lastEv = ev.id;
    R.nextEvAt = R.t + (R.len <= 300 ? 58 : 155 + Math.random() * 55);
    R.event = { ...ev, left: ev.dur };
    cx.setEventMood?.(ev.id);
    let sub = ev.sub;
    if (ev.grantsRelic) {
      const rel = RELIC_BLESSINGS[Math.floor(Math.random() * RELIC_BLESSINGS.length)];
      rel.apply(mods); reapply();
      sub = `${rel.ico} ${rel.name} \u2014 ${rel.desc}`;
      const hl = getLeader();
      if (hl) { ring(pos3(hl.x, hl.z, 0.2), { r: 4.0, color: 0xffd34d, life: 0.9, mult: 3.5 }); sparks(pos3(hl.x, hl.z, 1.0), { n: 26, speed: 6, color: 0xffe48a, mult: 6 }); }
    }
    if (ev.windfall && cx.econ?.()) cx.econ().pay(ev.windfall, 1);
    if (ev.spawnTitan && P.length) {
      const p = P[dir.n++ % P.length];
      spawnAt(p, 'warlord', { hp: Math.round(MOB.warlord.hp * 1.45), sc: 2.0 });
    }
    banner(`${ev.ico} ${ev.title}`, ev.col, sub);
    netEv('banner', { t: `${ev.ico} ${ev.title}`, c: ev.col, s: sub });
    sfx[ev.grantsRelic ? 'chime' : 'horn']?.();
  };
  const waveHud = () => {
    if (R.ghost) return NET.wave;
    if (!WV.n && R.t < WV.at) return `Wave 1 in ${fmt(WV.at - R.t)}`;
    const from = WV.lanes.map((p) => compass(p.t.x, p.t.z)).join('+'), q = WV.quiet ? ` · quiet ${compass(WV.quiet.t.x, WV.quiet.t.z)}` : '';
    return `Wave ${WV.n} · ${from}${q} · next ${fmt(Math.max(0, WV.at - R.t))}`;
  };
  const allPortalSpots = () => {
    const open = portals();
    if (open.length) return open;
    // If players sealed all portals before Extraction / Death March, tear open emergency rim rifts at the old portal sites!
    return getEnts().filter((e) => e.kind === 'portal');
  };
  const direct = (dt) => {
    if (R.over) return;
    // ---- 1-MINUTE ALL-OUT EXTRACTION SIEGE: hardest push in the game — every portal erupts, zero quiet lanes, Warlords every 15s!
    if (R.extract?.charging) {
      const P = allPortalSpots(); if (!P.length) return;
      const ex = R.extract;
      ex.spawnAcc = (ex.spawnAcc || 0) + dt * (22 + 8 * Math.min(pressure(), 3.5));
      ex.lordCd = (ex.lordCd ?? 6) - dt;
      const cap = Math.min(1450, Math.round(480 * Math.min(pressure(), 3.0)));
      let crowd = live.filter((m) => !m.d.elite).length;
      while (ex.spawnAcc >= 1 && crowd < cap) {
        ex.spawnAcc--; crowd++;
        const p = P[dir.n++ % P.length];
        const m = spawnAt(p, pickType());
        if (m) m.state = 'chase';
      }
      if (ex.lordCd <= 0) {
        ex.lordCd = 14;
        const p = P[dir.n++ % P.length];
        spawnAt(p, 'warlord', { hp: MOB.warlord.hp + 220 * (R.lords + 1) });
        sfx.horn?.();
      }
      return;
    }
    // ---- TIMED DEATH MARCH (for heroes left behind after extraction): every 25s round scales mob count, HP, damage & Warlords relentlessly!
    if (R.dm?.on) {
      const P = allPortalSpots(); if (!P.length) return;
      const dm = R.dm;
      dm.t += dt;
      if (dm.t >= dm.roundLen) {
        dm.t -= dm.roundLen; dm.round++;
        const lords = Math.min(5, 1 + Math.floor(dm.round / 2));
        for (let k = 0; k < lords; k++) spawnAt(P[(dir.n + k) % P.length], 'warlord', { hp: Math.round(MOB.warlord.hp * Math.pow(1.32, dm.round)) });
        banner(`DEATH MARCH · ROUND ${dm.round}`, '#ff3a3a', `Mobs ×${Math.pow(1.32, dm.round).toFixed(1)} HP · ×${Math.pow(1.25, dm.round).toFixed(1)} DMG · ${lords} Warlord${lords > 1 ? 's' : ''}!`);
        sfx.horn?.(); sfx.boom?.(0.6);
      }
      const rd = dm.round, countMul = 1 + 0.35 * rd;
      const cap = Math.min(1550, Math.round(360 * countMul));
      dm.acc = (dm.acc || 0) + dt * (18 * countMul);
      let crowd = live.filter((m) => !m.d.elite).length;
      while (dm.acc >= 1 && crowd < cap) {
        dm.acc--; crowd++;
        const m = spawnAt(P[dir.n++ % P.length], pickType());
        if (m) m.state = 'chase';
      }
      return;
    }
    const P = portals(); if (!P.length) return;
    const totalPortals = Math.max(1, getEnts().filter((e) => e.kind === 'portal').length);
    // Sealing distributed portals visibly stems the tide! (100% when all open -> drops smoothly down to 28% as portals collapse)
    const portalFactor = 0.28 + 0.72 * (P.length / totalPortals);
    tickIslandEvent(dt, P);
    if (R.t >= WV.at) startWave(P);
    const evSpawn = (R.event?.spawnMul || 1) * portalFactor;
    const cap = Math.min(1850, Math.round(waveCrowdCap(prog(), pressure()) * evSpawn));
    let crowd = live.filter((m) => !m.d.elite).length;
    // Juiced assault stream: pours huge rivers of 1,000+ skeletons simultaneously across active assault lanes!
    if (WV.left > 0 && WV.lanes.length && crowd < cap) {
      WV.acc += dt * (16 + WV.n * 3.5) * Math.min(pressure(), 3.2) * evSpawn;
      while (WV.acc >= 1 && WV.left > 0 && crowd < cap) {
        WV.acc--; WV.left--; crowd++;
        const m = spawnAt(WV.lanes[WV.k++ % WV.lanes.length], pickType());
        if (m && R.mut) { m.hp = m.max = Math.max(1, Math.round(m.max * R.mut.hp)); m.d = { ...m.d, sp: m.d.sp * R.mut.sp * (R.event?.spMul || 1), cd: m.d.cd * R.mut.cd }; }
      }
    }
    // Relentless perimeter trickle across open lanes up to 92% of cap
    dir.next -= dt;
    if (dir.next <= 0) {
      const rate = trickleRate(prog(), pressure()), n = 4 + Math.floor(Math.min(pressure(), 3.2) * 2);
      dir.next = (n / rate) * rand(0.8, 1.1);
      if (crowd < cap * 0.92) {
        const open = P.filter((p) => p !== WV.quiet), ok = open.filter((p) => nearHero(p.t.x, p.t.z, false).d > 11), pp = (ok.length ? ok : open.length ? open : P);
        const p = pp[dir.n++ % pp.length];
        for (let i = 0; i < n && crowd < cap; i++) { spawnAt(p, pickType()); crowd++; }
      }
    }
  };

  // ------------------------------------------------------------------ shots in the air (instanced + spatial hash!)
  const updateShots = (dt) => {
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i]; s.t += dt; s.x += s.vx * dt; s.z += s.vz * dt;
      if (s.inst) {
        if (s.spin) s.spinA += s.spin * dt;
        s.o.setAim(s.x, s.y, s.z, s.x + s.ux, s.y, s.z + s.uz, s.scale || 1, s.spinA || 0);
      } else {
        s.o.position.x = s.x; s.o.position.z = s.z;
      }
      let gone = s.t > s.life;
      if (!gone && s.mine) {
        mobGrid.query(s.x, s.z, 1.4, (m) => {
          if (gone || s.hit.has(m) || m.state === 'spawn') return;
          if (dist(m.x, m.z, s.x, s.z) < m.rad + 0.3) {
            as(s.P, () => pin(s.dm, () => hurt(m, s.dmg)));
            s.hit.add(m);
            if (!s.pierce) gone = true;
          }
        });
      }
      else if (!gone) { for (const P of players) { const e = P.host ? getLeader() : P.ent; if (!P.H.dead && P.H.inv <= 0 && dist(e.x, e.z, s.x, s.z) < 0.5) { as(P, () => hurtHero(s.dmg)); gone = true; break; } } }
      if (gone) { if (s.inst) s.o.release(); else { g.remove(s.o); sparks(V(s.x, s.y, s.z), { n: 4, speed: 3, color: 0xc98bff, mult: 5, life: 0.25 }); } shots.splice(i, 1); }
    }
    arrowInst?.flush();
    knifeInst?.flush();
    for (let i = fxList.length - 1; i >= 0; i--) {
      const f = fxList[i];
      if (f.kind === 'rain') { f.o.position.y += f.vy * dt; if (f.o.position.y <= f.y0 + 0.65) { g.remove(f.o); fxList.splice(i, 1); as(f.P, () => pin(f.dm, () => hitArea(f.px, f.pz, 1.0, 7 * H.dmg, { quiet: true }))); sparks(V(f.px, f.y0 + 0.2, f.pz), { n: 4, speed: 3, color: 0xffd9a0, mult: 5, life: 0.25 }); } }
    }
  };

  // ------------------------------------------------------------------ the on-screen overlay: health bars, damage numbers, arrows pointing at danger
  const cv = document.createElement('canvas'); cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; ui.appendChild(cv);
  const _p = new THREE.Vector3(), _c = new THREE.Vector3();
  const sc2 = (x, y, z, w, h) => { _p.set(x, y, z).project(camera); return [(_p.x * 0.5 + 0.5) * w, (-_p.y * 0.5 + 0.5) * h, _p.z]; };
  const drawOverlay = (dt) => {
    const w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h); if (!R.on) return;
    c.textAlign = 'center'; c.lineJoin = 'round';
    let barsDrawn = 0;
    for (const m of live) {
      if (!m.vis || m.state === 'spawn') continue; const big = m.d.elite, show = big || m.hp < m.max || H.target === m; if (!show) continue;
      if (!big && H.target !== m && barsDrawn >= 60) continue;
      const [x, y, z] = sc2(m.x, m.y + (m.d.large ? 3.4 : m.sc * 1.15 + 0.25), m.z, w, h); if (z > 1 || x < -40 || x > w + 40 || y < -40 || y > h + 40) continue;
      if (!big) barsDrawn++;
      const bw = big ? 92 : 38, bh = big ? 9 : 5, f = clamp(m.hp / m.max);
      c.fillStyle = 'rgba(8,12,20,.85)'; c.fillRect(x - bw / 2 - 1.5, y - bh - 1.5, bw + 3, bh + 3);
      c.fillStyle = m.d.elite ? '#ffb83a' : '#ff5a4a'; c.fillRect(x - bw / 2, y - bh, bw * f, bh);
      if (m.hitT > 0) { c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(x - bw / 2, y - bh, bw * f, bh); }
      if (big) { c.font = '800 11px system-ui,sans-serif'; c.lineWidth = 3; c.strokeStyle = '#000'; c.strokeText(m.name, x, y - bh - 5); c.fillStyle = '#ffe9b0'; c.fillText(m.name, x, y - bh - 5); }
    }
    // helper: hero icon badge flush to the left of a hero's color health bar, with the player/bot name above the bar
    // hero card: icon medallion on the left, name above the health bar, HP inside the bar's right end
    const rrect = (x0, y0, w0, h0, r) => { c.beginPath(); c.moveTo(x0 + r, y0); c.arcTo(x0 + w0, y0, x0 + w0, y0 + h0, r); c.arcTo(x0 + w0, y0 + h0, x0, y0 + h0, r); c.arcTo(x0, y0 + h0, x0, y0, r); c.arcTo(x0, y0, x0 + w0, y0, r); c.closePath(); };
    const drawHeroBar = (P, x, y, bw, bh, f, col, hitT) => {
      const info = heroInfo(P), img = heroIconImg(info, info.color), accent = info.color || '#9fd8ff';
      const nm = dispNameOf(P);
      const sz = bh + 16, left = x - bw / 2, right = x + bw / 2, top = y - 17, bottom = y + bh + 4;
      const cardX = left - sz - 8, cardY = top, cardW = right + 4 - cardX, cardH = bottom - top, cx = cardX + 3 + sz / 2, cy = cardY + cardH / 2;
      c.save();
      rrect(cardX, cardY, cardW, cardH, 7); c.fillStyle = 'rgba(8,12,20,.8)'; c.fill();
      c.globalAlpha = 0.6; c.strokeStyle = accent; c.lineWidth = 1; c.stroke(); c.globalAlpha = 1;
      c.beginPath(); c.arc(cx, cy, sz / 2, 0, Math.PI * 2); c.fillStyle = '#0d1424'; c.fill();
      if (img && img.complete && img.naturalWidth) c.drawImage(img, cx - sz / 2 + 1.5, cy - sz / 2 + 1.5, sz - 3, sz - 3);
      c.beginPath(); c.arc(cx, cy, sz / 2, 0, Math.PI * 2); c.strokeStyle = accent; c.lineWidth = 1.6; c.stroke();
      c.font = '800 10px system-ui,sans-serif'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.lineWidth = 3; c.lineJoin = 'round'; c.strokeStyle = 'rgba(0,0,0,.85)'; c.fillStyle = '#fff';
      c.strokeText(nm, left, y - 4); c.fillText(nm, left, y - 4);
      c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(left, y, bw, bh);
      c.fillStyle = col; c.fillRect(left, y, bw * f, bh);
      c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(left, y, bw * f, bh * 0.45);
      if (hitT > 0) { c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(left, y, bw * f, bh); }
      c.font = '800 9px system-ui,sans-serif'; c.textAlign = 'right'; c.textBaseline = 'middle'; c.lineWidth = 2.5; c.strokeStyle = 'rgba(0,0,0,.9)'; c.fillStyle = '#fff';
      const hpTxt = String(Math.ceil(P.H.hp)), hy = y + bh / 2 + 0.5; c.strokeText(hpTxt, right - 3, hy); c.fillText(hpTxt, right - 3, hy);
      c.restore();
    };
    // health bar right under the hero's feet (with hero icon on the left!)
    const hl = L();
    if (!P0.extracted && !H.dead && !intro.on && !emerge.on && hl.c.wrap.visible) {
      const [x, y0, z] = sc2(hl.x, gY(tileAt(hl.x, hl.z), hl.x, hl.z), hl.z, w, h);
      if (z < 1) {
        const y = y0 + (R.allBots ? 10 : 12), bw = R.allBots ? 66 : 96, bh = R.allBots ? 9 : 13, f = clamp(H.hp / H.max);
        const col = R.allBots ? heroInfo(P0).color : (f > 0.5 ? '#7dffa0' : f > 0.25 ? '#ffd34d' : '#ff5a4a');
        drawHeroBar(P0, x, y, bw, bh, f, col, H.hitT);
      }
    }
    for (const P of players) {
      if (P.host || P.extracted || P.H.dead || !P.ent.c.wrap.visible) continue; const e = P.ent, [x, y0, z] = sc2(e.x, gY(tileAt(e.x, e.z), e.x, e.z), e.z, w, h); if (z > 1) continue;
      const y = y0 + 10, bw = 66, bh = 9, f = clamp(P.H.hp / P.H.max);
      const col = R.allBots ? heroInfo(P).color : (f > 0.5 ? '#7fd4ff' : f > 0.25 ? '#ffd34d' : '#ff5a4a');
      drawHeroBar(P, x, y, bw, bh, f, col, P.H.hitT);
    }
    // fallen heroes: a card over the tomb with live respawn/revive countdown so everyone sees who needs a rez & exact seconds left
    for (const P of players) {
      const q = P.H, T = q.tomb; if (!q.dead || !T || T.state === 'sinking') continue;
      const [x, y, z] = sc2(T.pos.x, T.pos.y + T.top + 3.1, T.pos.z, w, h); if (z > 1) continue;
      const rez = !!q.rezBy, f = rez ? q.rk : clamp(q.rt / (q.rtMax || 1)), bw = 96, bh = 7;
      const secLeft = rez ? Math.max(1, Math.ceil((1 - q.rk) * 3.2)) : Math.max(0, Math.ceil(q.rt || 0));
      const nm = (P.name || q.name || 'Hero') + (rez ? ` · reviving ${secLeft}s` : ` · rez ${secLeft}s`);
      c.font = '800 11px system-ui,sans-serif'; c.lineWidth = 3; c.strokeStyle = '#000'; c.strokeText(nm, x, y - bh - 5); c.fillStyle = rez ? '#9fffbf' : '#ffe9b0'; c.fillText(nm, x, y - bh - 5);
      c.fillStyle = 'rgba(8,12,20,.88)'; c.fillRect(x - bw / 2 - 1.5, y - bh - 1.5, bw + 3, bh + 3); c.fillStyle = rez ? '#7dffa0' : '#ffb83a'; c.fillRect(x - bw / 2, y - bh, bw * f, bh);
    }
    // damage numbers rise and fade (bold crimson off your hero = TO YOU; crisp white/gold = FROM YOU; subtle small = allies/towers)
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i]; f.t += dt; if (f.t > 0.92) { floats.splice(i, 1); continue; }
      const [x, y, z] = sc2(f.x, f.y + f.t * 1.15, f.z, w, h); if (z > 1) continue;
      const sx = x + (f.dx || 0) * (0.4 + f.t * 0.9);
      const sz = (12 + 7 * f.k) * (f.t < 0.1 ? 0.65 + f.t * 4.2 : 1);
      c.font = `900 ${sz}px system-ui,sans-serif`;
      c.globalAlpha = (f.a ?? 1) * (1 - Math.max(0, (f.t - 0.5) / 0.42));
      c.lineWidth = f.k >= 1.4 ? 5 : 3.5;
      c.strokeStyle = '#120a18';
      c.strokeText(f.text, sx, y);
      c.fillStyle = f.color;
      c.fillText(f.text, sx, y);
      c.globalAlpha = 1;
    }
    // arrows at the screen edge for enemies you cannot see yet (omitted in high-cam all-bots spectate)
    if (R.allBots) return;
    const l = L(); camera.getWorldDirection(_c); const fl = Math.hypot(_c.x, _c.z) || 1, fx = _c.x / fl, fz = _c.z / fl, rx = -fz, rz = fx;
    const cand = []; for (const m of live) { if (m.state === 'spawn' || m.state === 'dead') continue; const d = dist(m.x, m.z, l.x, l.z); if (d < 5 || d > 20) continue; const [sx, sy, sz] = sc2(m.x, m.y + 0.6, m.z, w, h); const on = sz < 1 && sx > 40 && sx < w - 40 && sy > 40 && sy < h - 40 && m.vis; if (!on) cand.push({ m, d }); }
    cand.sort((a, b) => a.d - b.d); const used = [];
    for (const { m, d } of cand.slice(0, 24)) {
      const dx = m.x - l.x, dz = m.z - l.z, a = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz); if (used.some((u) => Math.abs(adiff(u, a)) < 0.16)) continue; used.push(a);
      const ex = w / 2 + Math.sin(a) * (w / 2 - 34), ey = h / 2 - Math.cos(a) * (h / 2 - 90), k = 1 - (d - 5) / 15;
      c.save(); c.translate(ex, ey); c.rotate(Math.atan2(ex - w / 2, -(ey - h / 2))); c.globalAlpha = 0.45 + 0.5 * k; c.fillStyle = m.d.elite ? '#ffb83a' : '#ff4a3a'; c.strokeStyle = '#1b0a0a'; c.lineWidth = 2.5; const s = m.d.elite ? 15 : 10;
      c.beginPath(); c.moveTo(0, -s); c.lineTo(s * 0.9, s * 0.7); c.lineTo(0, s * 0.25); c.lineTo(-s * 0.9, s * 0.7); c.closePath(); c.stroke(); c.fill(); c.restore();
    }
  };

  // ------------------------------------------------------------------ the target marker (a ring on the ground under whoever you picked)
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false, toneMapped: false })); mark.renderOrder = 9; mark.visible = false; g.add(mark);

  // ------------------------------------------------------------------ interface
  css.textContent += `
  .cb{position:absolute;font:600 12px/1.25 system-ui,sans-serif;color:#fff;pointer-events:none}
  .cb-bar{left:50%;bottom:36px;transform:translateX(-50%);display:flex;gap:16px;align-items:flex-end;pointer-events:auto}
  .cb-slot{position:relative;width:64px;height:64px;border-radius:13px;background:rgba(12,18,30,.86);border:2px solid var(--c);box-shadow:0 3px 12px rgba(0,0,0,.45);cursor:pointer;user-select:none}
  .cb-slot.basic{width:54px;height:54px;cursor:default;background:linear-gradient(180deg,color-mix(in srgb,var(--c) 32%,#0c121e),color-mix(in srgb,var(--c) 12%,#0c121e));overflow:visible}
  .cb-slot.basic svg{width:72%;height:72%;margin:-36% 0 0 -36%;fill-opacity:.5}
  .cb-slot.basic .cd{background:none}
  .cb-slot.basic::after{content:"";position:absolute;left:6px;right:6px;bottom:5px;height:4px;border-radius:3px;background:linear-gradient(90deg,var(--c) calc((1 - var(--p,0))*100%),rgba(255,255,255,.14) 0)}
  .cb-slot.basic.used svg{filter:drop-shadow(0 0 6px var(--c))}
  .cb-pass{position:absolute;left:16px;top:-26px;display:flex;align-items:center;gap:6px;padding:3px 12px 3px 7px;background:#0b1220;border:1px solid var(--c);border-radius:99px;font:800 11px system-ui,sans-serif;letter-spacing:.03em;pointer-events:auto;cursor:default;box-shadow:0 4px 12px rgba(0,0,0,.4)}
  .cb-pass svg{width:16px;height:16px}.cb-pass i{font-style:normal;opacity:.6;font-weight:600}
  .cb-pass div{display:none;position:absolute;bottom:30px;left:0;width:230px;background:rgba(12,18,30,.97);border:1px solid var(--c);border-radius:10px;padding:8px 11px;font:500 12px/1.3 system-ui,sans-serif;white-space:normal}
  .cb-pass:hover div{display:block}.cb-pass div b{display:block;color:var(--c);font-size:13px;margin-bottom:2px}
  .cb-picking .wx:not(.cb){display:none !important}
  .cb-picking .ec-bar,.cb-picking .wx-chip,.cb-picking .wx-name,.cb-picking .wx-hud,.cb-picking .ec-chip,.cb-picking .ec-ctx,.cb-picking .bd-bar,.cb-picking .bd-ctx,.cb-picking .ht-ctx{display:none !important}
  .pk-tile .pk-ico{position:absolute;left:2px;top:2px;z-index:2;filter:drop-shadow(0 2px 4px rgba(0,0,0,.7));pointer-events:none}
  .cb-slot svg{position:absolute;left:50%;top:50%;width:62%;height:62%;margin:-31% 0 0 -31%}
  .cb-slot .cd{position:absolute;inset:0;border-radius:11px;background:conic-gradient(rgba(6,10,18,.8) calc(var(--p,0)*360deg),transparent 0)}
  .cb-slot .t{position:absolute;inset:0;display:grid;place-items:center;font:800 22px system-ui,sans-serif;text-shadow:0 1px 4px #000}
  .cb-slot .k{position:absolute;left:-4px;top:-8px;min-width:19px;text-align:center;font:800 11px system-ui,sans-serif;background:#0b1220;border:1px solid var(--c);padding:1px 4px;border-radius:6px}
  .cb-slot .au{position:absolute;left:50%;bottom:-10px;transform:translateX(-50%);font:800 9px system-ui,sans-serif;letter-spacing:.06em;padding:1px 7px;border-radius:99px;background:#0b1220;border:1px solid var(--c);color:var(--c)}
  .cb-slot .au.on{background:var(--c);color:#111}
  .cb-slot .rk{position:absolute;right:-6px;top:-8px;font:800 10px system-ui,sans-serif;padding:0 6px;border-radius:99px;background:var(--c);color:#111;display:none}.cb-slot .rk.up{background:#ffd34d;box-shadow:0 0 8px #ffd34d}
  .cb-slot .nm{position:absolute;left:50%;top:-22px;transform:translateX(-50%);white-space:nowrap;font:700 10px system-ui,sans-serif;opacity:.9;text-shadow:0 1px 3px #000}
  .cb-slot.rdy{animation:cbrdy .55s ease-out}.cb-slot.no{animation:cbno .3s}.cb-slot.used{transform:translateY(2px) scale(.96)}
  .cb-slot.ready{box-shadow:0 0 0 2px var(--c),0 3px 14px rgba(0,0,0,.5)}
  @keyframes cbrdy{0%{box-shadow:0 0 0 0 var(--c);transform:scale(1.18)}100%{box-shadow:0 0 0 14px transparent;transform:scale(1)}}@keyframes cbno{25%{transform:translateX(-5px)}75%{transform:translateX(5px)}}
  .cb-slot .tip{display:none;position:absolute;bottom:84px;left:50%;transform:translateX(-50%);width:220px;background:rgba(12,18,30,.96);border:1px solid var(--c);border-radius:10px;padding:8px 11px;font-weight:500;pointer-events:none;z-index:5}
  .cb-slot:hover .tip{display:block}.cb-slot .tip b{display:block;font-size:13px;margin-bottom:2px;color:var(--c)}.cb-slot .tip i{display:block;font-style:normal;opacity:.65;margin-top:4px;font-size:11px}
  .cb-hint{left:50%;bottom:122px;transform:translateX(-50%);font:700 12px system-ui,sans-serif;opacity:0;transition:opacity .2s;text-shadow:0 1px 3px #000;background:rgba(12,18,30,.7);padding:2px 10px;border-radius:99px}
  .cb-track{height:11px;border-radius:6px;background:rgba(255,255,255,.14);overflow:hidden;margin-top:5px;position:relative}.cb-track u{position:absolute;left:0;top:0;bottom:0;display:block;width:50%}
  .cb-track span{position:absolute;inset:0;text-align:center;font:800 9px/11px system-ui,sans-serif;text-shadow:0 1px 2px #000}
  .cb-xp{left:0;right:0;bottom:0;height:17px;background:rgba(8,12,20,.9);border-top:1px solid rgba(255,255,255,.18);overflow:hidden}
  .cb-xp u{position:absolute;left:0;top:0;bottom:0;display:block;width:0;background:linear-gradient(90deg,#2a9bd8,#56d6ff);transition:width .35s ease-out}
  .cb-xp span{position:absolute;inset:0;text-align:center;font:800 10px/17px system-ui,sans-serif;letter-spacing:.1em;text-shadow:0 1px 2px #000}
  .cb-xpon .wx-keys{bottom:158px}.cb-xpon .cb-hint{bottom:188px}
  .cb-dock{left:50%;bottom:18px;transform:translateX(-50%);display:flex;align-items:center;gap:20px;padding:26px 20px 14px;max-width:96%;background:rgba(12,18,30,.88);border:1px solid rgba(255,255,255,.2);border-radius:18px;box-shadow:0 10px 34px rgba(0,0,0,.5);pointer-events:auto}
  .cb-dock .cb-bar{position:static;transform:none;left:auto;bottom:auto}
  .cb-dock .cb-slot{width:72px;height:72px}.cb-dock .cb-slot.basic{width:60px;height:60px}
  .cb-tgt{left:50%;bottom:128px;transform:translateX(-50%);width:300px;background:rgba(12,18,30,.88);border:1px solid #ffb83a;border-radius:12px;padding:6px 10px;display:none}
  .cb-tgt .n{display:flex;justify-content:space-between;align-items:center;font:800 13px system-ui,sans-serif}.cb-tgt em{font:800 9px system-ui,sans-serif;letter-spacing:.08em;background:#ffb83a;color:#111;padding:1px 7px;border-radius:99px;font-style:normal}
  .cb-boss{left:50%;top:64px;transform:translateX(-50%);width:min(460px,54vw);background:rgba(12,16,28,.9);border:1.5px solid rgba(255,120,74,.65);border-radius:14px;padding:7px 12px 9px;display:none;box-shadow:0 10px 30px rgba(0,0,0,.55);z-index:6}
  .cb-boss .bh{display:flex;justify-content:space-between;align-items:center;font:900 12.5px system-ui,sans-serif;letter-spacing:.05em;margin-bottom:5px}
  .cb-boss .bh em{font:800 10px system-ui,sans-serif;font-style:normal;padding:1px 8px;border-radius:999px;background:#ff5a3a;color:#fff}
  .cb-boss .bt{height:13px;border-radius:7px;background:rgba(255,255,255,.12);position:relative;overflow:hidden}
  .cb-boss .bt i{position:absolute;left:0;top:0;bottom:0;background:rgba(255,215,90,.65);transition:width .45s ease-out}
  .cb-boss .bt u{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#ff3b30,#ff8a3a);transition:width .12s}
  .cb-boss .bt b{position:absolute;top:0;bottom:0;width:2px;background:rgba(10,14,24,.75);z-index:2}
  .cb-boss .bt span{position:absolute;inset:0;text-align:center;font:800 10px/13px system-ui,sans-serif;text-shadow:0 1px 2px #000;z-index:3}
  body.attract .cb-boss{top:78px}
  .cb-run{right:10px;top:8px;width:196px;text-align:center;font:800 13px system-ui,sans-serif;background:rgba(12,18,30,.82);border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:4px 0}.cb-run small{display:block;font:600 10px system-ui,sans-serif;opacity:.7}.cb-run small.wv{color:#ffb98a;opacity:1;font-weight:700}
  .cb-vig{inset:0;background:radial-gradient(ellipse at center,transparent 50%,rgba(255,30,30,.55));opacity:0;transition:opacity .25s}
  .cb-banner{left:50%;top:22%;transform:translateX(-50%);text-align:center;animation:cbban 2.6s ease-out forwards;text-shadow:0 3px 10px #000}.cb-banner b{display:block;font:900 46px system-ui,sans-serif;letter-spacing:.06em}.cb-banner span{font:600 14px system-ui,sans-serif}
  @keyframes cbban{0%{opacity:0;transform:translateX(-50%) scale(.7)}12%{opacity:1;transform:translateX(-50%) scale(1.06)}20%{transform:translateX(-50%) scale(1)}80%{opacity:1}100%{opacity:0;transform:translateX(-50%) translateY(-14px)}}
  .cb-card{left:50%;top:50%;transform:translate(-50%,-50%);z-index:25;pointer-events:auto;background:rgba(12,18,30,.95);border:1px solid rgba(255,255,255,.22);border-radius:16px;padding:20px 22px;box-shadow:0 24px 70px rgba(0,0,0,.6);max-width:min(94%,760px);text-align:center}
  .cb-card.debrief{width:min(1140px,94vw) !important;max-width:min(1140px,94vw) !important;max-height:92vh;overflow:visible;padding:12px 14px;background:rgba(8,12,22,.96);box-shadow:0 30px 90px rgba(0,0,0,.78),0 0 0 100vmax rgba(4,8,16,.52)}
  .cb-card h3{margin:0 0 4px;font:800 24px system-ui,sans-serif}.cb-card p{margin:0 0 14px;opacity:.75;font-weight:500;font-size:13px}
  .cb-card.pk{width:min(96%,1000px);max-width:min(96%,1000px);max-height:92vh;overflow-y:auto;overflow-x:hidden;text-align:left;padding:12px 16px 12px}
  .cb-card.pk .cb-btns{position:sticky;bottom:-12px;margin:8px -16px -12px;padding:8px 16px 10px;background:rgba(12,18,30,.96);border-top:1px solid rgba(255,255,255,.12);z-index:3}
  .pk-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.pk-tm{font:800 11px system-ui,sans-serif;opacity:.7;margin:0 2px 0 14px;letter-spacing:.1em;text-transform:uppercase}.pk-top h3{margin:0}.pk-top .cb-len{margin:0}.pk-top .cb-btn{margin:0 0 0 6px;padding:6px 12px;font-size:12px}
  .pk-main{display:flex;gap:16px;margin-top:10px;align-items:stretch}
  .pk-roster{flex:0 0 auto;width:236px;display:flex;flex-direction:column;gap:8px}
  .pk-cls h4{margin:0 0 4px;font:800 12px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:var(--c)}.pk-cls h4 em{font-style:normal;font-weight:600;opacity:.65;text-transform:none;letter-spacing:0;margin-left:6px}
  .pk-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
  .pk-tile{position:relative;height:84px;border-radius:10px;border:2px solid transparent;background:radial-gradient(ellipse at 50% 85%,color-mix(in srgb,var(--c) 40%,#18223a),#141c30);cursor:pointer;overflow:hidden;transition:transform .12s}
  .pk-tile:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--c) 60%,transparent)}.pk-tile.on{border-color:var(--c);box-shadow:0 0 12px color-mix(in srgb,var(--c) 55%,transparent)}
  .pk-tile img{position:absolute;left:50%;top:2px;height:86px;width:auto;transform:translateX(-50%);pointer-events:none}
  .pk-tile .pk-ico{position:absolute;left:3px;top:3px;z-index:2;filter:drop-shadow(0 2px 3px rgba(0,0,0,.6));pointer-events:none}
  .pk-peak{display:inline-block;margin-left:8px;padding:2px 8px;border-radius:999px;font:800 10px system-ui,sans-serif;letter-spacing:.05em;background:color-mix(in srgb,var(--c) 22%,#0d1322);border:1px solid color-mix(in srgb,var(--c) 65%,transparent);color:var(--c);vertical-align:2px}
  .pk-ab .meta{display:inline-block;margin-left:5px;font:700 10.5px ui-monospace,monospace;opacity:.92;color:#dbeafe}
  .pk-sub{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,.08)}
  .pk-sub .pk-tm{margin-left:0}
  .pk-sub .cb-btn{margin:0;padding:4px 10px;font-size:11px}
  .pk-tile b{position:absolute;left:0;right:0;bottom:0;text-align:center;font:800 9px/14px system-ui,sans-serif;background:rgba(8,12,20,.78);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 2px}
  .pk-tile.wait img{display:none}
  .pk-tile.wait::before{content:"";position:absolute;left:50%;top:34%;width:16px;height:16px;margin:-8px;border-radius:50%;border:2px solid var(--c);border-top-color:transparent;animation:pkspin .8s linear infinite}
  @keyframes pkspin{to{transform:rotate(360deg)}}
  .pk-detail{flex:1;min-width:0;display:flex;gap:14px;background:#141c30;border-radius:14px;padding:12px;border:1px solid color-mix(in srgb,var(--c,#fff) 50%,transparent)}
  .pk-left{flex:0 0 auto;width:262px;display:flex;flex-direction:column;gap:8px}
  .pk-view{flex:0 0 auto;width:170px;height:212px;margin:0 auto;border-radius:12px;overflow:hidden;background:radial-gradient(ellipse at 50% 90%,color-mix(in srgb,var(--c,#789) 45%,#141c30),#0d1322);position:relative}
  .pk-reel{position:relative;width:100%;aspect-ratio:260/146;border-radius:12px;overflow:hidden;background:radial-gradient(ellipse at 50% 100%,color-mix(in srgb,var(--c,#789) 38%,#101828),#080d18 75%);border:1px solid color-mix(in srgb,var(--c,#789) 55%,transparent);box-shadow:0 0 16px color-mix(in srgb,var(--c,#789) 28%,transparent)}
  .rl-cv{position:absolute;inset:0}
  .rl-cap{position:absolute;left:6px;top:6px;display:flex;align-items:center;gap:6px;animation:rlpop .35s cubic-bezier(.2,1.6,.4,1);transform-origin:left top;pointer-events:none}
  .rl-cap b{font:900 14px/1 system-ui,sans-serif;text-transform:uppercase;letter-spacing:.04em;color:#fff;text-shadow:0 2px 0 rgba(0,0,0,.6),0 0 10px rgba(0,0,0,.7)}
  .rl-k{min-width:22px;height:22px;padding:0 6px;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;font:900 12px system-ui,sans-serif;color:#0d1322;box-shadow:0 2px 0 rgba(0,0,0,.45)}
  .rl-live{position:absolute;right:7px;top:8px;display:flex;align-items:center;gap:4px;font:800 8.5px system-ui,sans-serif;letter-spacing:.12em;color:rgba(255,255,255,.75);pointer-events:none}.rl-live i{width:6px;height:6px;border-radius:50%;background:#ff4a4a;animation:rlblink 1s infinite}
  .rl-p{position:absolute;left:6px;right:6px;bottom:5px;display:flex;gap:4px;pointer-events:none}.rl-p i{flex:1;height:4px;border-radius:2px;background:rgba(255,255,255,.18);transition:background .2s}.rl-p i.on{background:var(--c)}
  .pk-ab div.hot{outline:1.5px solid var(--c);background:color-mix(in srgb,var(--c) 16%,#0d1322)}.pk-ab div{transition:background .2s}
  @keyframes rlpop{from{transform:scale(.5) translateY(-6px);opacity:0}to{transform:none;opacity:1}}@keyframes rlblink{50%{opacity:.25}}
  .pk-info{flex:1;min-width:0}.pk-info .cl{font:800 10px system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:var(--c)}
  .pk-info h2{margin:1px 0 0;font:900 25px/1.1 system-ui,sans-serif}.pk-info h2 small{font:700 13px system-ui,sans-serif;color:var(--c);margin-left:6px}
  .pk-info p{margin:4px 0 8px;font:500 12px/1.35 system-ui,sans-serif;opacity:.8}
  .pk-pass{display:flex;gap:8px;align-items:center;background:color-mix(in srgb,var(--c) 14%,#0d1322);border:1px solid color-mix(in srgb,var(--c) 55%,transparent);border-radius:10px;padding:6px 9px;margin-bottom:8px}
  .pk-pass svg{flex:0 0 22px;width:22px;height:22px}.pk-pass b{display:block;font:800 12px system-ui,sans-serif;color:var(--c)}.pk-pass span{font:500 11.5px/1.3 system-ui,sans-serif}
  .pk-stats{display:grid;grid-template-columns:auto 1fr auto 1fr;gap:3px 8px;align-items:center;margin-bottom:8px;font:700 10.5px system-ui,sans-serif}.pk-stats span{opacity:.75}
  .pk-pips{display:flex;gap:3px}.pk-pips i{width:14px;height:7px;border-radius:2px;background:rgba(255,255,255,.14)}.pk-pips i.f{background:var(--c)}
  .pk-ab{display:grid;grid-template-columns:1fr 1fr;gap:5px}.pk-ab div{display:flex;gap:6px;align-items:flex-start;background:#0d1322;border-radius:8px;padding:5px 7px;font:500 10.5px/1.25 system-ui,sans-serif}
  .pk-ab svg{flex:0 0 20px;width:20px;height:20px;margin-top:1px}.pk-ab b{display:block;font:800 11.5px system-ui,sans-serif}.pk-ab em{font-style:normal;font-weight:700;opacity:.55;margin-left:4px;font-size:9px}
  .pk-kill{margin-top:7px;font:600 11px system-ui,sans-serif;opacity:.8}.pk-kill b{color:var(--c)}
  .pk-bot{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:10px}.pk-bot .cb-btn{margin:0}.pk-bot .go{font-size:16px;padding:11px 26px}
  @media (max-width:760px){.pk-main{flex-direction:column}.pk-roster{width:auto}.pk-detail{flex-wrap:wrap}}
  .cb-btn{border:0;border-radius:10px;padding:8px 16px;font:800 13px system-ui,sans-serif;cursor:pointer;margin:12px 5px 0;background:#7dffa0;color:#0b1220}.cb-btn.alt{background:#2a3858;color:#fff}
  .cb-stuck{position:fixed;left:50%;bottom:150px;transform:translateX(-50%);display:none;z-index:30;pointer-events:none;font:800 13px system-ui,sans-serif;color:#fff;background:linear-gradient(90deg,#ff6a5a var(--p,0%),rgba(12,18,30,.9) 0);border:1px solid rgba(255,255,255,.35);border-radius:999px;padding:6px 16px;text-shadow:0 1px 4px #000}
  .cb-stuck:before{content:'Hold K to respawn…'}
  .cb-rez{left:50%;top:150px;transform:translateX(-50%);text-align:center;text-shadow:0 3px 12px #000;display:none}
  .cb-rez small{display:block;font:800 14px system-ui,sans-serif;letter-spacing:.12em;color:#ffd0c8;margin-bottom:6px}
  .cb-rez .ring{width:150px;height:150px;border-radius:50%;margin:0 auto;background:conic-gradient(#7dffa0 calc(var(--p,0)*1%),rgba(255,255,255,.14) 0);display:grid;place-items:center;box-shadow:0 0 40px rgba(125,255,160,.25)}
  .cb-rez .ring div{width:126px;height:126px;border-radius:50%;background:rgba(12,18,30,.92);display:grid;place-items:center}
  .cb-rez .ring b{font:900 72px system-ui,sans-serif;color:#fff;animation:cbtick 1s ease-out}
  @keyframes cbtick{0%{transform:scale(1.28);color:#7dffa0}40%{transform:scale(1)}}
  .cb-rez span{display:block;margin-top:10px;font:700 14px system-ui,sans-serif;background:rgba(12,18,30,.88);border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:5px 12px}
  .cb-rez span i{display:inline-block;vertical-align:middle;width:110px;height:8px;border-radius:5px;background:rgba(255,255,255,.18);margin:0 6px;overflow:hidden}.cb-rez span u{display:block;height:100%;background:#58b4ff}
  .cb-cta{left:50%;bottom:60px;transform:translateX(-50%);pointer-events:auto;text-align:center;background:rgba(12,18,30,.9);border:2px solid #7dffa0;border-radius:16px;padding:12px 22px 14px;box-shadow:0 10px 40px rgba(0,0,0,.55);cursor:pointer;animation:cbcta 1.8s ease-in-out infinite}
  .cb-cta b{display:block;font:900 22px system-ui,sans-serif;color:#7dffa0}.cb-cta span{display:block;font:600 12px system-ui,sans-serif;opacity:.8;margin-top:2px}
  @keyframes cbcta{50%{transform:translateX(-50%) translateY(-5px);box-shadow:0 14px 44px rgba(125,255,160,.35)}}
  .cb-len{margin:0 0 12px}.cb-len .cb-btn{margin:0 4px}.cb-rez.nopost .ring{opacity:.35}.cb-rez.nopost small{color:#ffb4a8}
  .cb-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:4px 0}.cb-stats div{background:#18223a;border-radius:10px;padding:8px}.cb-stats b{display:block;font:800 22px system-ui,sans-serif}.cb-stats span{font-size:11px;opacity:.7}
.rc-chips{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:6px 0}.rc-chips div{background:#18223a;border-radius:10px;padding:7px}.rc-chips b{display:block;font:800 18px system-ui,sans-serif}.rc-chips span{font-size:11px;opacity:.7}
.rc-sec{margin:14px 0 6px;font:800 11px system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;opacity:.65}
.rc-svg{display:block;background:#0f1729;border-radius:10px;padding:6px;box-sizing:border-box}
.rc-leg{display:flex;flex-wrap:wrap;gap:4px 12px;font:700 11px system-ui,sans-serif;margin-top:6px;opacity:.85}.rc-leg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:middle}
.rc-aws{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px}
.rc-aw{display:flex;gap:9px;align-items:center;background:#18223a;border-left:3px solid var(--c);border-radius:10px;padding:7px}.rc-aw img{width:46px;height:46px;border-radius:8px;object-fit:cover;background:#0b1120;flex:none}
.rc-aw b{display:block;font:800 11px system-ui,sans-serif;opacity:.8}.rc-aw span{display:block;font:800 14px system-ui,sans-serif}.rc-aw em{font-style:normal;font-size:12px;opacity:.75}
.rc-bar{display:grid;grid-template-columns:150px 1fr 44px;gap:8px;align-items:center;font:700 12px system-ui,sans-serif;margin:4px 0}
.rc-track{height:10px;background:rgba(255,255,255,.1);border-radius:6px;overflow:hidden}.rc-track u{display:block;height:100%;background:#58b4ff;border-radius:6px}
.rc-tab{width:100%;border-collapse:collapse;font:700 12px system-ui,sans-serif}.rc-tab td,.rc-tab th{padding:5px 6px;text-align:left;border-bottom:1px solid rgba(255,255,255,.08)}.rc-tab th{opacity:.6}.rc-tab td:nth-child(2){width:28%}
${DEBRIEF_CSS}
.rc-who{display:flex;gap:7px;align-items:center}.rc-who img,.rc-who i,.rc-aw i{display:inline-block;width:30px;height:30px;border-radius:7px;object-fit:cover;background:#0b1120}.rc-who img{width:30px;height:30px}.rc-aw img{width:46px;height:46px}.rc-who i,.rc-aw i{display:grid;place-items:center;background:var(--c);color:#0b1120;font:900 16px system-ui,sans-serif;border-radius:8px}.rc-aw i{width:46px;height:46px;flex:none}`;
  const mk = (cls, html = '', style = '') => { const e = document.createElement('div'); e.className = 'cb ' + cls; if (style) e.style.cssText = style; e.innerHTML = html; ui.appendChild(e); return e; };
  const vig = mk('cb-vig'), barEl = mk('cb-bar'), hintEl = mk('cb-hint'), tgtEl = mk('cb-tgt'), bossEl = mk('cb-boss'), runEl = mk('cb-run'), cardEl = mk('cb-card'); cardEl.style.display = 'none';
  let bossTrail = 100;
  const rezEl = mk('cb-rez'); let rezSec = -1;
  const xpEl = mk('cb-xp', '<u></u><span></span>');
  // hero card and abilities live in one bottom dock so everything about your character is in one place
  const dockEl = mk('cb-dock'); dockEl.append(barEl);
  const passEl = mk('cb-pass'); dockEl.append(passEl);
  const hideAll = (on) => {
    document.body.classList.toggle('in-run', !!on && !ATT.on);
    for (const e of [dockEl, xpEl]) e.style.display = on ? '' : 'none';
    runEl.style.display = on ? '' : 'none';
    ui.classList.toggle('cb-xpon', !!on);
    if (!on) { tgtEl.style.display = 'none'; bossEl.style.display = 'none'; hintEl.style.opacity = 0; cx.setEventMood?.(null); }
  };
  const ctaEl = mk('cb-cta', '<b>⚔ Start a run</b><span>Pick a hero and start your epic journey.</span>'); ctaEl.addEventListener('click', () => { if (ATT.on) { window.__attract?.stop(); api.reset(); } showPicker(); });
  let slotEls = [], pickCard = null;
  hideAll(false);
  const buildBar = () => {
    const k = H.kit; barEl.innerHTML = '';
    const b = k.basic, slots = [{ ...b, key: 'auto', color: k.color, basic: true }, ...k.ab];
    slotEls = slots.map((a, i) => {
      const e = document.createElement('div'); e.className = 'cb-slot' + (a.basic ? ' basic' : ''); e.style.setProperty('--c', a.color);
      e.innerHTML = `${svg(a.icon, a.color)}<div class="cd"></div><div class="t"></div><span class="k">${a.basic ? 'AUTO' : a.key}</span><span class="nm">${a.name}</span>${a.basic ? '' : '<span class="rk"></span><span class="au on">AUTO</span>'}<div class="tip"><b>${a.name}</b>${a.desc}<i>${a.basic ? `Range ${a.range} · every ${a.cd}s` : `${a.key} or ${i} · cooldown ${a.cd}s${a.free ? '' : ` · range ${a.range}`}`}</i></div>`;
      if (!a.basic) { e.addEventListener('click', () => cast(i - 1, true)); const au = e.querySelector('.au'); au.addEventListener('click', (ev) => { ev.stopPropagation(); H.auto[i - 1] = !H.auto[i - 1]; refreshAuto(); }); }
      barEl.appendChild(e); return e;
    });
    refreshAuto();
    const rs = ROSTER.find((r) => r.file === (R.look[H.name] || cx.LOOKS[H.name][0][0]));
    passEl.style.setProperty('--c', rs.color); passEl.innerHTML = `${svg(rs.passive.icon, rs.color)}${rs.passive.name} <i>· ${rs.label}</i><div><b>${rs.passive.name}</b>${rs.passive.desc}</div>`;
  };
  const refreshAuto = () => { const bf = bossFocus(); H.kit.ab.forEach((a, i) => { const au = slotEls[i + 1].querySelector('.au'), on = H.auto[i] && H.autoAll && !bf; au.classList.toggle('on', on); au.textContent = on ? 'AUTO' : bf ? 'YOU AIM' : 'MANUAL'; }); autoSig = autoKey(); };
  const autoKey = () => `${bossFocus()}${H.autoAll}${H.auto.join()}`; let autoSig = '';
  let hudT = 0;
  const updateRez = () => {
    if (!H.dead || R.over || fall.on || R.allBots) { rezEl.style.display = 'none'; rezSec = -1; return; }
    if (rezSec < 0) { rezEl.innerHTML = '<small>BACK AT THE COMMAND POST IN</small><div class="ring"><div><b></b></div></div><span></span>'; rezEl.style.display = 'block'; }
    const rb = H.rezBy, S = structs[0], sec = rb ? Math.round(H.rk * 100) + 1000 : Math.ceil(H.rt), b = rezEl.querySelector('b');
    if (sec !== rezSec) { rezSec = sec; b.textContent = rb ? Math.round(H.rk * 100) + '%' : sec; b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; }
    rezEl.querySelector('.ring').style.setProperty('--p', (rb ? H.rk * 100 : (1 - H.rt / (H.rtMax || 1)) * 100).toFixed(1));
    const hint = players.some((p) => p !== P0 && !p.H.dead) ? 'A teammate can revive you right here at your tomb' : 'No teammates standing · you return at the Command Post';
    if (rb) rezEl.querySelector('span').innerHTML = `<b style="color:#7dffa0">${escHtml(rb.name || 'A teammate')}</b> is bringing you back`;
    else if (S) { const pc = Math.max(0, S.hp / S.max * 100); rezEl.querySelector('span').innerHTML = `${hint}<br>Command Post<i><u style="width:${pc}%"></u></i>${Math.ceil(S.hp)} / ${S.max}`; }
    else rezEl.querySelector('span').innerHTML = 'No Command Post yet · a teammate has to revive you at your tomb';
    rezEl.querySelector('small').textContent = rb ? 'REVIVING' : S ? 'BACK AT THE COMMAND POST IN' : 'YOU ARE DOWN';
    rezEl.classList.toggle('nopost', !S);
  };
  const updateHud = (dt) => { sampleTL(dt);
    updateRez();
    hintT -= dt; if (hintT <= 0) hintEl.style.opacity = 0; if (autoKey() !== autoSig) refreshAuto();
    const k = H.kit; slotEls.forEach((e, i) => {
      const cd = i ? H.cds[i - 1] : H.atkCd, full = i ? cdOf(i - 1) : k.basic.cd * H.cdMul;
      e.style.setProperty('--p', cd > 0 ? (cd / full).toFixed(3) : 0); e.querySelector('.t').textContent = i && cd > 0.05 ? (cd >= 1 ? Math.ceil(cd) : cd.toFixed(1)) : ''; e.classList.toggle('ready', !!i && cd <= 0);
      const rk = e.querySelector('.rk'); if (rk) { const n = P0.pm.ab[i - 1], u = P0.pm.up[i - 1], t = u ? '★' + n : n > 1 ? 'R' + n : ''; if (rk.textContent !== t) { rk.textContent = t; rk.title = u ? 'Ascended: every cast repeats' : 'Ability rank ' + n + ' of 5'; rk.style.display = t ? 'block' : 'none'; rk.classList.toggle('up', !!u); } }
    });
    hudT -= dt; if (hudT > 0) return; hudT = 0.1;
    L().lv = H.lvl;
    xpEl.firstChild.style.width = clamp(H.xp / H.need) * 100 + '%'; xpEl.lastChild.textContent = `TEAM XP  ${H.xp} / ${H.need}  ·  LEVEL ${H.lvl}`;
    const left = R.endless ? null : Math.max(0, R.len - R.t), alive = R.ghost ? (Number(NET.alive) | 0) : live.filter((m) => m.state !== 'dead' && m.state !== 'idle').length;
    runEl.innerHTML = `${R.endless ? '∞ ' + fmt(R.t) : '⏱ ' + fmt(left)}<small>${Number(R.kills) | 0} defeated · ${alive} coming</small><small class="wv">${escHtml(waveHud())}</small>`;
    // Only show the bottom Target Frame for Elites, Warlords & Mini-Bosses (never cluttering the HUD for regular skeletons; Raid Boss already has the top bar!)
    const t = H.target;
    if (t && t.state !== 'dead' && t.d.elite && !t.d.raidBoss) {
      tgtEl.style.display = 'block';
      tgtEl.innerHTML = `<div class="n"><span>${escHtml(t.name)}</span>${t.tag ? `<em>${escHtml(t.tag)}</em>` : ''}</div><div class="cb-track" style="height:12px"><u style="width:${clamp(t.hp / t.max) * 100}%;background:#ffb83a"></u><span>${Math.max(0, Math.ceil(t.hp)).toLocaleString()} / ${Math.round(t.max).toLocaleString()}</span></div>`;
    } else tgtEl.style.display = 'none';
    // Full-width cinematic Boss Health Bar whenever a Boss Golem or Mini-Boss is actively engaged & visible
    const boss = live.find((m) => (m.d.boss || m.kind === 'mini') && m.state !== 'idle' && m.vis);
    if (boss) {
      const pct = clamp(boss.hp / Math.max(1, boss.max)) * 100;
      bossTrail = pct > bossTrail ? pct : lerp(bossTrail, pct, 0.25);
      bossEl.style.display = 'block';
      bossEl.innerHTML = `<div class="bh"><span>${escHtml(boss.name)}</span><em>${escHtml(boss.tag || 'BOSS')} · P${boss.phase || 1}${boss.d.boss ? '/4' : ''}</em></div><div class="bt"><i style="width:${bossTrail.toFixed(1)}%"></i><u style="width:${pct.toFixed(1)}%"></u>${boss.d.boss ? '<b style="left:25%"></b><b style="left:50%"></b><b style="left:75%"></b>' : '<b style="left:50%"></b>'}<span>${Math.max(0, Math.ceil(boss.hp)).toLocaleString()} / ${boss.max.toLocaleString()}</span></div>`;
    } else { bossEl.style.display = 'none'; bossTrail = 100; }
  };
  const banner = (title, color, sub = '') => { const b = mk('cb-banner', `<b style="color:${safeCol(color)}">${escHtml(title)}</b><span>${escHtml(sub)}</span>`); setTimeout(() => b.remove(), 2700); };
  const raidBoss = initRaidBoss({
    g, ui, css, tileAt, gY, walkAt, getW, banner, toast, floater,
    players: () => players,
    posOf: (P) => posOf(P),
    spawnAtBoss: (boss, types) => {
      types.forEach((ty, idx) => {
        const a = (idx / Math.max(1, types.length)) * 6.283;
        addMob(ty, boss.x + Math.cos(a) * 3.2, boss.z + Math.sin(a) * 3.2);
      });
    },
    hurtHeroByBoss: (Q, dmg, boss, cause) => {
      if (!Q || Q.H.dead) return;
      if (cause && R.bossDeaths) R.bossDeaths[cause] = (R.bossDeaths[cause] || 0) + 1;
      as(Q, () => hurtHero(dmg, boss));
    },
    dropBurningMeteor,
  });

  // ------------------------------------------------------------------ choosing a class and starting / ending a run (Opus AAA New Game & Room Lobby)
  let studio = null, pickSel = null;
  const getStudio = () => { if (!studio) { studio = createStudio(); studio.onReady((f) => { const t = document.querySelector(`.lb-tile[data-f="${f}"], .pk-tile[data-f="${f}"]`); if (t) { t.classList.remove('wait'); const im = t.querySelector('img'); if (im) im.src = studio.url(f); } if (R.picking && pickSel === f) studio.show(f); }); } return studio; };
  setTimeout(() => getStudio().prep(), 6000); // warm the portraits in the background so the lobby is already full when it opens
  const abRows = (r) => { const k = KITS[r.cls], v = VAR[r.file] || {}, b = v.basic || k.basic; return [{ ...b, key: 'AUTO', color: r.color }, ...k.ab.map((a, i) => v.ab?.[i] || a)]; };
  const abMeta = (r, a, idx) => {
    const v = VAR[r.file] || {};
    const cd = idx === 0 ? `${a.cd}s` : `${(a.cd * (v.abCd ? v.abCd[idx - 1] : 1)).toFixed(1).replace(/\.0$/, '')}s CD`;
    return `${cd}${a.range ? ` · ${a.range}u` : ''}`;
  };
  const closePicker = () => { cardEl.style.display = 'none'; R.picking = false; ui.classList.remove('cb-picking'); lobby.close(); studio?.stop(); };
  const lobby = createLobby({
    ui, css, ROSTER, CLASSES, heroIconSvg, getStudio, abRows, abMeta, svg, DIFF_LIST, sfx,
    getNet: () => window.__net,
    getState: () => ({ diff: R.diff, team: R.team, look: R.look, autonomy, on: R.on, picking: R.picking }),
    setDiff: (d) => { R.diff = d; },
    setTeam: (n) => { R.team = clamp(Math.round(n), 1, 8); },
    setAutonomyPreset,
    setLook: (c, f) => { R.look[c] = f; pickSel = f; },
    onStart: ({ cls, botFiles }) => startRun(cls, { botFiles }),
    onCancel: () => { closePicker(); if (window.__PLAY && !R.on) window.__attract?.start(); },
  });
  window.__lobby = lobby;
  const showPicker = () => {
    R.picking = true; cardEl.style.display = 'none'; ui.classList.add('cb-picking');
    lobby.open();
  };
  const fitCard = () => {};
  window.addEventListener('resize', fitCard);
  // The run opens like the Moments "team drops in" beat: a light column draws a line from the sky, the hero falls down it and lands with a shock ring.
  const intro = { on: false, t: 0, y: 0, vy: 0, gy: 0, col: null, tr: null };
  const summonIn = () => {
    cx.fogAll?.(0);
    const l = L(), p = pos3(l.x, l.z, 0); intro.col ||= lightColumn(g, { color: 0xbfe6ff, r: 0.5, h: 24, gain: 0.45 });
    intro.col.g.position.copy(p); intro.col.k = 0; intro.gy = p.y; intro.y = p.y + 20; intro.vy = 0; intro.t = 0; intro.on = true; H.lock = 99; H.inv = 4; l.was = 'act';
    l.c.wrap.visible = false; l.c.play('Jump_Idle', { fade: 0 }); sfx.rumble();
    // Drop EVERY squadmate down in staggered light beams so an 8-hero party lands with 8 booming staggered thuds!
    players.slice(1).forEach((P, idx) => {
      const e = posOf(P); if (!e) return;
      const gy = gY(tileAt(e.x, e.z), e.x, e.z), colHex = new THREE.Color(heroInfo(P).color).getHex();
      P.lifting = true; e.c.wrap.visible = false; e.c.wrap.position.set(e.x, gy + 22, e.z);
      afterCore(0.55 + (idx + 1) * 0.13, () => {
        if (!R.on) { P.lifting = false; return; }
        const beam = lightColumn(g, { color: colHex, r: 0.46, h: 24, pos: V(e.x, gy, e.z), gain: 0.48 });
        beam.k = 0; e.c.wrap.visible = true; e.c.play('Jump_Idle', { fade: 0.04 });
        sfx.whoosh?.({ x: e.x, z: e.z });
        let y = 22, vy = 8, landed = false, fade = 0;
        spawnCore({
          update(dt) {
            if (!R.on) { beam.dispose?.(); P.lifting = false; return false; }
            if (!landed) {
              vy += 74 * dt; y -= vy * dt; beam.k = Math.min(1, beam.k + dt * 7);
              if (y <= 0) {
                landed = true; P.lifting = false; e.c.wrap.position.set(e.x, gy, e.z);
                e.c.play('Jump_Land', { once: true, fade: 0.04 });
                ring(V(e.x, gy + 0.12, e.z), { r: 2.6, color: colHex, life: 0.55, mult: 3 });
                puff(V(e.x, gy + 0.2, e.z), { size: 0.85, grow: 1.9, life: 0.85, color: 0x8a8070, rise: 0.45, a0: 0.4 });
                debris(V(e.x, gy + 0.1, e.z), { n: 6, speed: 4, size: 0.09 });
                (sfx.beamLand || sfx.thud)?.({ x: e.x, z: e.z });
              } else e.c.wrap.position.set(e.x, gy + y, e.z);
            } else {
              fade += dt; beam.k = Math.max(0, 1 - fade / 0.75);
              if (fade >= 0.75) { beam.dispose?.(); return false; }
            }
            return true;
          },
        });
      });
    });
  };
  const introOff = () => {
    if (!intro.on) return;
    intro.on = false; intro.tr?.stop(); intro.tr = null; if (intro.col) intro.col.k = 0;
    const l = getLeader(); if (l?.c?.wrap) { l.c.wrap.visible = true; l.c.wrap.position.y = intro.gy; l.was = null; }
    P0.H.lock = 0; cx.releaseFog?.();
  };
  const introTick = (dt) => {
    const l = L(), w = l.c.wrap; intro.t += dt;
    if (intro.t < 0.6) { intro.col.k = Math.min(1, intro.t / 0.3); w.visible = false; return; }
    if (!w.visible) { w.visible = true; intro.tr = trail({ color: 0xbfe6ff, width: 0.3, life: 0.4, mult: 3 }); sfx.whoosh(); }
    intro.vy += 60 * dt; intro.y -= intro.vy * dt;
    if (intro.y > intro.gy) { w.position.y = intro.y; intro.tr.head.set(l.x, intro.y + 1.2, l.z); return; }
    w.position.y = intro.gy; intro.tr.stop(); intro.tr = null; intro.on = false;
    const p = pos3(l.x, l.z, 0.1), col = intro.col;
    // Touchdown breaks open the clouds & fog!
    cx.revealFog?.(l.x, l.z, 10, 1); cx.releaseFog?.();
    ring(p, { r: 3.4, color: 0xbfe6ff, life: 0.65 }); dome(p.clone().setY(p.y), { r: 2.2, color: 0xbfe6ff, life: 0.35, mult: 2, power: 1.4 });
    flash(V(p.x, p.y + 0.5, p.z), { color: 0xbfe6ff, k: 12, life: 0.3, dist: 6 }); shake(0.4); hitstop(60);
    for (let k = 0; k < 5; k++) puff(p.clone().add(V(rand(-0.5, 0.5), 0, rand(-0.5, 0.5))), { size: 0.7, grow: 2.2, life: 1.1, color: 0x8a8070, rise: 0.6, a0: 0.45 });
    debris(p, { n: 10, speed: 5 }); (sfx.beamLand || sfx.thud)?.({ x: p.x, z: p.z });
    l.c.play('Jump_Land', { once: true, fade: 0.04 }); H.lock = 0.5; l.was = 'act';
    popText(V(p.x, p.y + 2.5, p.z), H.name.toUpperCase(), { color: '#bfe6ff', size: 0.55 });
    let a = 0; spawn({ update(d2) { a += d2; if (intro.on) return false; col.k = Math.max(0, 1 - a / 0.9); return a < 0.9; } });
    banner('EXPEDITION LAUNCHED', '#ffd34d', 'Build your Outpost, evolve to Tier 3 Citadel, slay the Obsidian Colossus & Extract!'); sfx.chime();
  };
  // ------------------------------------------------------------------ teammates: AI heroes that fight beside you (and the same player records hold other people online)
  let pid = 0;
  const setupHero = (P, cls, file) => as(P, () => {
    H.name = cls; H.v = VAR[file] || {}; H.souls = 0; H.kit = { ...KITS[cls], hp: Math.round(KITS[cls].hp * (H.v.hp || 1)), basic: H.v.basic || KITS[cls].basic, ab: KITS[cls].ab.map((a, i) => H.v.ab?.[i] || a) };
    H.lvl = P0.H.lvl; H.xp = 0; H.need = P0.H.need; H.dead = false; H.auto = H.kit.ab.map((a) => a.auto); H.autoAll = true; H.cds = [2 + rand(0, 2), 1.5 + rand(0, 2), 5 + rand(0, 3)]; H.atkCd = rand(0, 0.5); H.target = null; H.buff = 0; H.inv = 2; H.lock = 0; H.dash = null;
    applyLevel(); H.hp = H.max; if (P.ent) { P.ent.lv = H.lvl; P.ent.was = null; }
  });
  const spawnSpot = (i, l = getLeader()) => {
    const total = Math.max(4, R.team || 8);
    const baseA = (i / total) * Math.PI * 2;
    for (let k = 0; k < 12; k++) {
      const a = baseA + k * 0.45, r = 2.8 + (i % 2) * 0.8 + k * 0.22;
      const x = l.x + Math.cos(a) * r, z = l.z + Math.sin(a) * r;
      if (walkAt(x, z)) return [x, z];
    }
    return [l.x, l.z];
  };
  const BOT_CALLSIGNS = ['Aria', 'Bram', 'Lyra', 'Kael', 'Nyx', 'Torin', 'Vex', 'Sera', 'Orin', 'Mina', 'Dax', 'Talia'];
  const pickBotName = () => {
    const used = new Set(players.map((p) => (p.name || '').replace(/ · AI$/, '')));
    return BOT_CALLSIGNS.find((n) => !used.has(n)) || `Bot ${players.length + 1}`;
  };
  const dispNameOf = (P) => {
    if (!P) return 'Hero';
    if (P === P0 && !P.ai) return window.__home?.account?.()?.name || P.name || 'You';
    const raw = (P.name || P.ent?.disp || '').replace(/ · AI$/, '').trim();
    return raw || pickBotName();
  };
  const addAlly = async (file, o = {}) => {
    const r = ROSTER.find((x) => x.file === file); if (!r) return null;
    const callsign = o.name || pickBotName();
    const ent = await cx.makeHero(file, callsign);
    const P = { id: ++pid, nid: o.nid ?? 100 + pid, name: callsign, ai: !o.remote, remote: !!o.remote, ep: 0, net: null, perks: {}, pm: hm(), H: mkH(), ent, flow: { key: '', d: new Map(), t: 0 }, slot: players.length, brain: { retreat: false, t: 0 } };
    setupHero(P, r.cls, file); players.push(P);
    const [x, z] = spawnSpot(P.slot); ent.x = x; ent.z = z; ent.ry = 0; ent.c.wrap.position.set(x, gY(tileAt(x, z), x, z), z); ent.c.wrap.visible = !intro.on; ent.moving = false;
    refreshFlowFor(P, true); return P;
  };
  const dropAlly = (P) => { const i = players.indexOf(P); if (i < 1) return; if (P.brain?.work || P.brain?.carry) dropBusy(P, ''); players.splice(i, 1); P.H.tomb?.dispose(); P.H.tomb = null; cx.dropHero(P.ent); players.forEach((p, k) => (p.slot = k)); };
  const clearAI = () => { for (const P of players.slice(1)) dropAlly(P); };
  // fill the empty team slots with AI heroes of classes the team is missing
  const fillTeam = async () => {
    const want = Math.max(0, R.team - players.filter((p) => !p.ai).length);
    while (players.filter((p) => p.ai).length > want) {
      const drop = players.filter((p) => p.ai && !p.cov).pop() || players.filter((p) => p.ai).pop();
      if (!drop) break; dropAlly(drop);
    }
    while (players.filter((p) => p.ai).length < want) {
      const haveF = players.map((p) => p.ent?.file || R.look[p.H.name]).filter(Boolean);
      // Respect the exact unique bot hero files chosen in the New Game Lobby first!
      const chosenFile = (R.botFiles || []).find((f) => f && !haveF.includes(f) && ROSTER.some((x) => x.file === f));
      let r = chosenFile ? ROSTER.find((x) => x.file === chosenFile) : null;
      if (!r) {
        const order = ['Knight', 'Mage', 'Ranger'].sort((a, b) => players.filter((p) => p.H.name === a).length - players.filter((p) => p.H.name === b).length);
        const pool_ = ROSTER.filter((x) => x.cls === order[0] && !haveF.includes(x.file));
        const anyFree = ROSTER.filter((x) => !haveF.includes(x.file));
        const pickFrom = pool_.length ? pool_ : (anyFree.length ? anyFree : ROSTER);
        r = pickFrom[Math.floor(Math.random() * pickFrom.length)];
      }
      if (!await addAlly(r.file)) break;
    }
  };
  // ------------------------------------------------------------------ bot heroes: teammates with game sense and smooth movement
  // Each bot re-reads the battlefield a couple of times a second (who is under attack, what the humans are doing) and commits to one job:
  // help the hurt wall or human, deliver a load, harvest while all is quiet, or stay close to the humans. Movement is velocity-smoothed and uses
  // the bot's own path to wherever it is going, so it never zig-zags between "go to the target" and "go back to the player".
  const METAL = ['copper', 'iron', 'silver', 'gold'];
  const awakeM = (m) => m.state !== 'dead' && m.state !== 'spawn' && m.state !== 'idle';
  const navTo = (B, l, tx, tz) => {
    const W = getW(), t = tileAt(tx, tz), F = tileAt(l.x, l.z); if (!W || !t || !F) return null;
    const k = t.q + ',' + t.r; if (B.nav && (B.nav.key === k || B.nav.age < 0.4)) return B.nav.d;
    const cap = Math.ceil(hexDist(F.q, F.r, t.q, t.r)) + 14, mine = F.q + ',' + F.r;
    const seeds = isWalkable(t) ? [t] : DIRS.map(([a, b]) => W.map.get((t.q + a) + ',' + (t.r + b))).filter((n) => n && isWalkable(n));
    const d = new Map(seeds.map((n) => [n.q + ',' + n.r, 0])), Q = [...seeds];
    for (let i = 0; i < Q.length; i++) {
      const c = Q[i], cd = d.get(c.q + ',' + c.r); if (cd >= cap || (d.has(mine) && cd > d.get(mine) + 1)) continue;
      for (let kk = 0; kk < 6; kk++) { const n = W.map.get((c.q + DIRS[kk][0]) + ',' + (c.r + DIRS[kk][1])); if (!n) continue; const nk = n.q + ',' + n.r; if (d.has(nk) || !canStep(n, c, (kk + 3) % 6)) continue; d.set(nk, cd + 1); Q.push(n); }
    }
    B.nav = { key: k, d, age: 0 }; return d;
  };
  // the direction to walk to reach (tx, tz): straight when the way is open, otherwise along this bot's own route
  const aim = (B, l, tx, tz) => {
    let dx = tx - l.x, dz = tz - l.z; const d = Math.hypot(dx, dz); B.seed = false;
    if (d > 1.2 && !(d < 7 && clearLine(l.x, l.z, tx, tz))) {
      const F = tileAt(l.x, l.z), f = navTo(B, l, tx, tz), W = getW();
      if (F && f) {
        const mine = f.get(F.q + ',' + F.r);
        if (mine === undefined) { B.lost = true; return [0, 0]; }
        B.seed = mine === 0;
        let best = null, bd = mine;
        for (let k = 0; k < 6; k++) { const n = W.map.get((F.q + DIRS[k][0]) + ',' + (F.r + DIRS[k][1])); if (!n || !canStep(F, n, k)) continue; const v = f.get(n.q + ',' + n.r); if (v !== undefined && v < bd) { bd = v; best = n; } }
        if (best) { dx = best.x - l.x; dz = best.z - l.z; }
      }
    }
    return [dx, dz];
  };
  const stowLoad = (B) => { if (B.prop) { cx.things.remove(B.prop); B.prop = null; } };
  const carryProp = (B, kind) => { const f = TOOL[kind]?.prop; if (!f) return; inst(f).then((o) => { if (!B.carry || B.carry.kind !== kind || B.prop) return; cx.patchObj?.(o); o.scale.setScalar(TOOL[kind].sc * 0.8); cx.things.add(o); B.prop = o; }); };
  // drop whatever the bot is doing with its hands so it can fight; the load goes back into the deposit it came from
  const dropBusy = (P, why) => {
    const l = posOf(P), B = P.brain; if (!l || (!B.work && !B.carry)) return;
    if (B.work) { B.work = null; dropTool(l.c); }
    if (B.carry) { const c = B.carry; if (B.from && !B.from.node.spent) B.from.node.amount += c.n; B.carry = null; stowLoad(B); if (why) popText(V(l.x, gY(tileAt(l.x, l.z), l.x, l.z) + 2, l.z), why, { color: '#ffb83a', size: 0.4 }); }
    l.was = null; B.t = 0;
  };
  let coopOrders = new Map(), coopTick = 0;
  const brain = (P, dt) => {
    const l = posOf(P), B = P.brain; if (!l) return;
    l.moving = false;
    if (B.vx === undefined) Object.assign(B, { vx: 0, vz: 0, sp: 0, rest: false, flee: false, blk: 0, ft: 0, bl: new Map(), esc: false, status: 'Ready', huntGoal: false });
    if (B.nav) B.nav.age += dt;
    if (H.dead || R.over) { B.vx = B.vz = B.sp = 0; B.status = H.dead ? 'Fallen' : 'Done'; return; }
    if (H.dash) { B.status = 'Dodging'; return; }
    const skill = getBotSkill();
    const ec = cx.econ?.(), humans = players.filter((p) => !p.ai && !p.H.dead).map(posOf), post = structs[0], postObj = ec?.post;
    const cmd = R.allBots ? cx.commander?.()?.orderOf(P) : (coopOrders.get(P) || null);
    let lead = null, ld = 1e9; for (const h of humans) { const d = dist(h.x, h.z, l.x, l.z); if (d < ld) { ld = d; lead = h; } }
    const base = post || (postObj ? postObj.t : null) || lead || getLeader();
    const isWingman = !R.allBots && !!lead && (P.slot % 2 === 1 || players.length <= 2);
    const catchUpMul = !R.allBots && lead && ld > 18 ? 1.35 : 1;
    const range = H.kit.basic.range, melee = range < 3.2, spd0 = 4.4 * (H.v.spd || 1) * CUR.pm.spd * (B.carry ? 0.82 : 1) * catchUpMul;
    const hd = post && lead ? dist(lead.x, lead.z, post.x, post.z) : 0;
    if (!B.esc && hd > 16) B.esc = true; else if (B.esc && hd < 10) B.esc = false;
    const away = !!(lead && (isWingman || (post && B.esc)));
    const hub = cmd && (cmd.kind === 'hunt' || cmd.kind === 'scout' || cmd.kind === 'chest' || cmd.kind === 'sealing') ? { x: cmd.x, z: cmd.z } : (away ? lead : base);
    B.huntGoal = !!(cmd && (cmd.kind === 'hunt' || cmd.kind === 'scout' || cmd.kind === 'chest' || cmd.kind === 'sealing'));
    if (H.hp < H.max * 0.28) { if (!B.retreat) dropBusy(P, ''); B.retreat = true; } else if (H.hp > H.max * 0.68) B.retreat = false;
    // Never teleport living bots on top of the player! They sprint smoothly (+35% catchUpMul) across the map to stay with you.

      // ---- TOP PRIORITY: Extraction Beam Charging! Every living AI bot drops gathering/wandering and sprints into the Extraction Circle!
      if (R.extract?.charging && R.extract.zone) {
        if (B.work || B.carry) dropBusy(P, '');
        const ez = R.extract.zone, er = Math.max(2.2, (R.extract.r || 6.5) - 1.3);
        const aSlot = P.slot * 1.55, tx = ez.x + Math.cos(aSlot) * Math.min(2.6, er * 0.48), tz = ez.z + Math.sin(aSlot) * Math.min(2.6, er * 0.48);
        const ed = dist(l.x, l.z, ez.x, ez.z);
        B.mode = 'extract'; B.task = 'extract'; B.node = null; B.call = null; B.status = ed <= er ? 'Holding Beam!' : 'Sprinting to Extract!';
        if (ed > er) {
          const dx = tx - l.x, dz = tz - l.z, dd = Math.hypot(dx, dz) || 1;
          const sp = spd0 * 1.24, st = Math.min(dd, sp * dt);
          const mv = slideMove(l.x, l.z, dx / dd, dz / dd, st, l);
          if (mv) { l.x = mv[0]; l.z = mv[1]; l.ry = ang(dx, dz); l.moving = true; }
          else {
            const pth = pathTo(l.x, l.z, tx, tz);
            if (pth && pth.length > 1) {
              const wx = pth[1].x - l.x, wz = pth[1].z - l.z, wd = Math.hypot(wx, wz) || 1;
              const mv2 = slideMove(l.x, l.z, wx / wd, wz / wd, st, l);
              if (mv2) { l.x = mv2[0]; l.z = mv2[1]; l.ry = ang(wx, wz); l.moving = true; }
            }
          }
          return;
        }
        // Inside the Extraction Zone: stay anchored inside the ring and shoot/swing at any mob threatening the circle!
        B.st = { x: tx, z: tz };
      }

      // ---- top survival check: Raid Boss WoW mechanics (hide behind pillars / soak meteor / break crystals) + red slams
      const raidDir = raidBoss?.aiDirective?.(P, l);
      if (raidDir) {
        B.mode = raidDir.label;
        const rdx = raidDir.x - l.x, rdz = raidDir.z - l.z, rd = Math.hypot(rdx, rdz);
        if (rd > 0.7) {
          const sp = 4.9 * (H.v.spd || 1) * P.pm.spd, st = Math.min(rd, sp * dt);
          const nx = l.x + (rdx / rd) * st, nz = l.z + (rdz / rd) * st;
          if (roomAt(nx, nz, l.x, l.z)) { l.x = nx; l.z = nz; l.ry = ang(rdx, rdz); l.moving = true; }
        }
        return;
      }
    const danger = Math.random() < skill.dodge ? findSlamDanger(l.x, l.z, live) : null;
    if (danger && (B.work || B.carry)) dropBusy(P, 'DODGE!');
    if (!B.work && !B.carry && H.lock <= 0 && Math.random() < skill.tactical) tryTacticalAbilities(P, l, H, live, base, roomAt, cast, danger, awakeM, players, structs);

    // ---- player-issued squad command & per-hero role override (Auto / Focus / Defend / Gather / Rally)
    const pRole = !R.allBots ? getHeroRole(P) : 'auto';
    const sqMode = !R.allBots ? (pRole !== 'auto' ? pRole : squadCmd.mode) : 'auto';

    // ---- think: pick one job (revive > urgent base defense > Hivemind/Commander directive > never idle)
    if ((B.t -= dt) <= 0) {
      B.t = skill.think + Math.random() * 0.14;
      if (B.lost) { B.lost = false; if (B.node) B.bl.set(B.node, R.t + 25); B.node = null; B.nav = null; }
      const calls = [];
      for (const s of structs) { let n = 0, sx = 0, sz = 0; for (const m of live) if (awakeM(m) && !m.lair && dist(m.x, m.z, s.x, s.z) < 10) { n++; sx += m.x; sz += m.z; } if (n) calls.push({ key: s, s, n, x: sx / n, z: sz / n, w: n + (s === post ? 4 : 0) }); }
      for (const h of humans) {
        if (structs.some((s) => dist(s.x, s.z, h.x, h.z) < 12)) continue;
        let n = 0, sx = 0, sz = 0; for (const m of live) if (awakeM(m) && !m.lair && dist(m.x, m.z, h.x, h.z) < 10) { n++; sx += m.x; sz += m.z; }
        if (n >= 2) calls.push({ key: h, h, n, x: sx / n, z: sz / n, w: n + 1.5 });
      }
      calls.sort((a, b) => b.w - a.w);
      let call = calls.find((c) => c.key === B.call);
      if (!call || (calls[0] && calls[0].w > call.w + 3)) call = calls.length ? calls[P.slot % calls.length] : null;
      const busy = !!(B.work || B.carry);

      // Revive fallen teammates when safe enough
      B.rezFor = null; let rezT = null, rezD = 1e9;
      if (!B.retreat) for (const Q of players) {
        const q = Q.H, T = q.tomb; if (Q === P || !q.dead || !T || q.tombT < 1.2) continue;
        const d = dist(T.pos.x, T.pos.z, l.x, l.z); if (d > 48 || d >= rezD) continue;
        const taken = players.some((o) => { if (o === P || o === Q || o.H.dead) return false; const e = posOf(o), od = dist(e.x, e.z, T.pos.x, T.pos.z); return o.ai ? o.brain?.rezFor === Q && od < d - 1 : od < 6; });
        if (taken || live.filter((m) => awakeM(m) && !m.lair && dist(m.x, m.z, T.pos.x, T.pos.z) < 5.5).length > 3) continue;
        rezT = Q; rezD = d;
      }

      // Calm, confident squad callouts (throttled globally so bots clearly communicate base emergencies & mini-boss backup!)
      if (!R.allBots && R.t - (R.botCallAt || 0) > 14) {
        if (call && call.s === post && call.w >= 8 && post.hp < post.max * 0.82) {
          R.botCallAt = R.t;
          toast(`<b style="color:#ff8a7a">🚨 ${dispNameOf(P)}:</b> Command Post under heavy siege — rallying to defend!`, '#ff8a7a');
        } else if (B.foe && (B.foe.kind === 'mini' || B.foe.d?.boss) && dist(B.foe.x, B.foe.z, l.x, l.z) < 12) {
          R.botCallAt = R.t;
          toast(`<b style="color:#ffd34d">📣 ${dispNameOf(P)}:</b> Engaging ${B.foe.name} — bring backup!`, '#ffd34d');
        }
      }
      if (cmd?.kind === 'sealing') {
        if (busy) dropBusy(P, '');
        B.call = null; B.task = 'sealing'; B.mode = 'sealing'; B.node = null; B.st = { x: cmd.x, z: cmd.z };
      } else if (rezT && !B.carry && (!call || call.w < 10)) {
        if (busy) dropBusy(P, ''); const T = rezT.H.tomb, a = P.slot * 1.9;
        B.call = null; B.task = 'rez'; B.mode = 'rez'; B.node = null; B.rezFor = rezT; B.st = { x: T.pos.x + Math.sin(a) * 1.5, z: T.pos.z + Math.cos(a) * 1.5 };
      } else if (call && !cmd && (!busy || call.w >= 4)) {
        // In co-op (no Commander), pull AI teammates to defend structures; in Commander mode, the DPS budget decides who defends vs gathers!
        if (busy) dropBusy(P, 'DEFEND!');
        B.call = call.key; B.task = 'defend'; B.mode = 'defend'; B.node = null;
        const side = (P.slot % 3 - 1) * 0.55;
        if (call.s) { const a = Math.atan2(call.x - call.s.x, call.z - call.s.z), r = melee ? call.s.rad + 1.8 : Math.max(0.7, call.s.rad + 0.3), dir = melee ? a + side : a + Math.PI + side; B.st = { x: call.s.x + Math.sin(dir) * r, z: call.s.z + Math.cos(dir) * r }; }
        else { const a = Math.atan2(call.x - call.h.x, call.z - call.h.z), r = melee ? 3.2 : 2.2, dir = melee ? a + side : a + Math.PI + side; B.st = { x: call.h.x + Math.sin(dir) * r, z: call.h.z + Math.cos(dir) * r }; }
      } else if (cmd) {
        B.call = null;
        if (B.carry) { B.task = 'deliver'; B.mode = 'deliver'; }
        else if (B.work) { B.task = 'harvest'; B.mode = 'harvest'; }
        else if (cmd.kind === 'gather' && postObj && !B.retreat) {
          let best = null, bs = 1e9; const stock = ec.stock || {}, pref = cmd.pref;
          for (const e of ec.nodes()) {
            if (pref && e.node.kind !== pref) continue;
            if (B.bl.get(e) > R.t || players.some((q) => q !== P && q.ai && q.brain.node === e)) continue;
            const pd = dist(e.t.x, e.t.z, postObj.t.x, postObj.t.z); if (pd > 42) continue;
            const s = (pref ? 0 : (stock[e.node.kind] || 0) + (METAL.includes(e.node.kind) ? 10 : 0)) + pd / 4 + dist(e.t.x, e.t.z, l.x, l.z) / 5;
            if (s < bs) { bs = s; best = e; }
          }
          // fallback to any needed resource if preferred kind isn't discovered/available
          if (!best && pref) {
            for (const e of ec.nodes()) {
              if (B.bl.get(e) > R.t || players.some((q) => q !== P && q.ai && q.brain.node === e)) continue;
              const pd = dist(e.t.x, e.t.z, postObj.t.x, postObj.t.z); if (pd > 42) continue;
              const s = (stock[e.node.kind] || 0) + pd / 4; if (s < bs) { bs = s; best = e; }
            }
          }
          B.node = best; B.task = best ? 'harvest' : 'anchor'; B.mode = best ? 'harvest' : 'patrol';
          if (!best) B.st = { x: cmd.x, z: cmd.z };
        } else {
          B.node = null; B.task = cmd.kind; B.mode = cmd.kind;
          const a = P.slot * 1.7, spread = (cmd.kind === 'anchor' || cmd.kind === 'guard_spot') ? (melee ? 2.2 : 3.8) : 1.1;
          B.st = { x: cmd.x + Math.sin(a) * spread, z: cmd.z + Math.cos(a) * spread };
        }
      } else {
        B.call = null; B.mode = sqMode === 'defend' ? 'defend' : sqMode === 'rally' ? 'escort' : 'patrol';
        if (B.carry) B.task = 'deliver';
        else if (B.work) B.task = 'harvest';
        else if (sqMode === 'rally' && lead) {
          B.node = null; B.task = 'escort';
          const a = P.slot * 1.9 + 0.5, r = melee ? 2.8 : 4.2;
          B.st = { x: lead.x + Math.sin(a) * r, z: lead.z + Math.cos(a) * r };
        } else if (sqMode === 'defend' && post) {
          B.node = null; B.task = 'defend';
          const a = P.slot * 1.8, r = melee ? post.rad + 2.4 : post.rad + 4.2;
          B.st = { x: post.x + Math.sin(a) * r, z: post.z + Math.cos(a) * r };
        } else {
          // co-op teammate mode: gather when ordered ('gather') or during calm moments if host enabled harvest autonomy
          const ais = players.filter((p) => p.ai && !p.H.dead);
          const forceGather = sqMode === 'gather' && autonomy.harvest;
          const calm = forceGather || !live.some((m) => awakeM(m) && !m.lair && (dist(m.x, m.z, l.x, l.z) < 16 || (post && dist(m.x, m.z, post.x, post.z) < 16)));
          B.node = null;
          if (autonomy.harvest && postObj && !B.retreat && calm && H.hp > H.max * (forceGather ? 0.35 : 0.6) && (forceGather || ais.indexOf(P) % 2 === 0)) {
            let best = null, bs = 1e9; const stock = ec.stock || {};
            for (const e of ec.nodes()) {
              if (!postObj.built && e.node.kind !== 'wood' && e.node.kind !== 'stone') continue;
              if (B.bl.get(e) > R.t || players.some((q) => q !== P && q.ai && q.brain.node === e)) continue;
              const pd = dist(e.t.x, e.t.z, postObj.t.x, postObj.t.z); if (pd > (forceGather ? 48 : 36)) continue;
              const s = (stock[e.node.kind] || 0) + (METAL.includes(e.node.kind) ? 10 : 0) + pd / 4 + dist(e.t.x, e.t.z, l.x, l.z) / 6; if (s < bs) { bs = s; best = e; }
            }
            B.node = best;
          }
          B.task = B.node ? 'harvest' : 'patrol';
          if (!B.node) { const a = P.slot * 2.1 + 0.6, r = (away ? 3.5 : 4.5) + (P.slot % 3) * 0.8; B.st = { x: hub.x + Math.sin(a) * r, z: hub.z + Math.cos(a) * r }; }
        }
      }
    }

    // ---- foe: threat-weighted target selection with squad focus-fire & danger-aware scout retreat
    const leash = B.mode === 'defend' ? 15 : (B.huntGoal ? 16 : 12);
    const scaryNow = !B.mode?.startsWith('defend') ? isTooScary(P, l, live, players, posOf, awakeM) : null;
    if (scaryNow) { B.scary = scaryNow; B.scaryT = 2.4; }
    else if (B.scaryT > 0) {
      B.scaryT -= dt;
      if (!B.scary || B.scary.state === 'dead' || dist(B.scary.x, B.scary.z, l.x, l.z) > 15) { B.scary = null; B.scaryT = 0; }
    } else B.scary = null;
    const scary = B.scary;
    if (B.foe && (!awakeM(B.foe) || dist(B.foe.x, B.foe.z, l.x, l.z) - B.foe.rad > leash + 4)) B.foe = null;
    if ((B.ft -= dt) <= 0) {
      B.ft = B.foe ? 0.35 : 0.14;
      const leaderTarget = !R.allBots && P0.H.target && P0.H.target.state !== 'dead' ? P0.H.target : null;
      const focusMob = R.allBots ? cx.commander?.()?.focusMob?.() : (sqMode === 'focus' ? (leaderTarget || live.find((m) => awakeM(m) && m.d.elite) || null) : leaderTarget);
      B.foe = pickSmartTarget(P, l, live, structs, players, hub, sqMode === 'focus' ? 28 : leash, melee, posOf, awakeM, B.huntGoal || sqMode === 'focus' ? 38 : 26, focusMob);
      // if hunting a camp/mini/boss and right next to sleeping guards, wake them up (only if not too scary!)
      if (!B.foe && !scary && cmd?.kind === 'hunt' && cmd.target) {
        const sleeper = live.find((m) => m.state === 'idle' && m.lair === cmd.target && dist(m.x, m.z, l.x, l.z) < 7 && (R.reveal || (seenAt ? seenAt(m.x, m.z) >= 0.75 : m.vis)));
        if (sleeper) { aggro(sleeper); B.foe = sleeper; }
      }
    }
    if (B.retreat || B.mode === 'sealing' || scary) B.foe = null;
    const foe = B.foe, fd = foe ? dist(foe.x, foe.z, l.x, l.z) - foe.rad : 1e9;
    H.target = foe || null;
    // Gatherers freed by the Commander's DPS budget ignore distant fights and only drop their load if attacked up close!
    if ((B.work || B.carry) && ((foe && fd < 5.0) || H.hitT > 0)) dropBusy(P, 'DROP IT!');

    // ---- harvesting: chop or mine at the deposit, then walk the load to the post (works both before and after Post is built!)
    if (B.work) {
      const wk = B.work, e = wk.e, T = TOOL[e.node.kind]; wk.t += dt; wk.tick -= dt;
      if (e.node.amount <= 0) { B.work = null; dropTool(l.c); l.was = null; B.t = 0; }
      else {
        if (wk.tick <= 0) { wk.tick = 0.85; debris(V(e.t.x, e.t.y + 0.8, e.t.z), { n: 4, speed: 2.5, size: 0.07 }); if (dist(l.x, l.z, getLeader().x, getLeader().z) < 14) sfx.hammer?.(); }
        if (wk.t >= wk.need) {
          const n = ec.take(e, T.n); B.work = null; dropTool(l.c); l.was = null; B.t = 0;
          if (n > 0) { B.carry = { kind: e.node.kind, n }; B.from = e; carryProp(B, e.node.kind); sparks(V(l.x, gY(tileAt(l.x, l.z), l.x, l.z) + 1, l.z), { n: 8, speed: 2.5, color: 0xffe08a, mult: 4, life: 0.35 }); } else B.node = null;
        }
      }
    }

    // ---- where to go (priority: slam dodge > bolt dodge > sealing hold > retreat > work/deliver > rez > combat kite/engage > harvest/site/chest/gems > station)
    let tx = l.x, tz = l.z, stop = 0.7, go = false, flee = false, arrive = null, status = cmd?.label || 'Patrolling';
    const dd = (x, z) => dist(x, z, l.x, l.z);
    // Give each AI hero its own formation offset around the player/hub with wide arrival hysteresis so allies never stack & shake violently!
    const pIdx = Math.max(0, players.indexOf(P));
    const slotAng = (pIdx / Math.max(2, players.length)) * 6.2832 + 0.5;
    const station = () => {
      const basePt = B.st || { x: hub.x + Math.cos(slotAng) * 2.8, z: hub.z + Math.sin(slotAng) * 2.8 };
      tx = basePt.x; tz = basePt.z; stop = 1.35;
      const d = dd(tx, tz), dHub = dd(hub.x, hub.z);
      // Wide arrival hysteresis + calm bubble around the player so wingmen never micro-step or jitter when you nudge!
      if (B.rest) { if (d > 3.6 && (!away || dHub > 5.8)) B.rest = false; }
      else if (d < 1.45 || (away && dHub < 4.4)) B.rest = true;
      go = !B.rest;
    };

    const bolt = !danger && !B.work && B.mode !== 'sealing' ? findBoltDodge(l.x, l.z, shots) : null;
    const activeSeal = window.__hunt?.sealingPortal?.();
    if (danger) {
      const esc = bestEscapeDir(l.x, l.z, danger.sx, danger.sz, live, base, roomAt, 3.0, awakeM);
      if (esc) { tx = l.x + esc[0] * 3.5; tz = l.z + esc[1] * 3.5; flee = true; go = true; stop = 0; status = 'Dodging slam!'; }
      else { tx = l.x + (l.x - danger.sx); tz = l.z + (l.z - danger.sz); flee = true; go = true; stop = 0; status = 'Dodging slam!'; }
    } else if (bolt) {
      tx = l.x + bolt[0] * 2.5; tz = l.z + bolt[1] * 2.5; flee = true; go = true; stop = 0; status = 'Sidestepping bolt';
    } else if (B.mode === 'sealing') {
      go = false; status = cmd?.label || 'Sealing portal';
    } else if (activeSeal && dd(activeSeal.x, activeSeal.z) > 6.5 && !B.retreat) {
      // Automatically rally to defend the player whenever a Portal Sealing Hyper-Spawn is active!
      tx = activeSeal.x + Math.cos(slotAng) * 3.6; tz = activeSeal.z + Math.sin(slotAng) * 3.6;
      stop = 2.0; go = true; status = 'Defending Portal Seal!';
    } else if (scary) {
      // Disengage from an overwhelming Mini-Boss / Boss / Tier 3+ camp back toward base (committed with 2.4s hysteresis!)
      tx = base.x; tz = base.z; stop = 2.8; go = dd(tx, tz) > stop; status = `Retreating from ${scary.name}!`;
    } else if (B.retreat) {
      tx = base.x; tz = base.z; stop = 2.4; go = dd(tx, tz) > stop; status = 'Regrouping to heal';
    } else if (B.work) {
      go = false; status = `${TOOL[B.work.e.node.kind].verb} ${RES[B.work.e.node.kind].name}`;
    } else if (B.carry) {
      if (!postObj || postObj.dead) dropBusy(P, '');
      else { tx = postObj.t.x; tz = postObj.t.z; stop = 1.9; go = true; arrive = 'deliver'; status = `Delivering ${RES[B.carry.kind].name}`; }
    } else if (B.mode === 'rez' && B.rezFor) {
      station(); status = `Reviving ${B.rezFor.H.name}`;
    } else if ((!foe || fd > 6.0) && !B.flee && !B.carry && window.__hunt?.chests && (() => {
      const ch = window.__hunt.chests().find((q) => !q.opened && dd(q.x, q.z) < 13);
      if (!ch) return false;
      if (dd(ch.x, ch.z) < 2.2) { window.__hunt.openChest(ch, null, P); return true; }
      tx = ch.x; tz = ch.z; stop = 1.4; go = true; status = 'Opening treasure chest'; return true;
    })()) {
      // AI hero detours cleanly to loot nearby discovered treasure chests for the whole team!
    } else if (!B.flee && (!foe || fd > 5.5) && findNearbyGem(l, gems, 18)) {
      // Sweep up dropped XP gems when not actively kiting/brawling (prevents tug-of-war jitter between gem pickup and kiting!)
      const gm = findNearbyGem(l, gems, 18);
      tx = gm.x; tz = gm.z; stop = 0.45; go = true; status = 'Collecting XP gems';
    } else if (foe) {
      // Smart 12-direction kiting for ranged bots with wide hysteresis (3.2u..5.6u) so they never oscillate!
      if (!melee) { if (!B.flee && fd < 3.2) B.flee = true; else if (B.flee && fd > 5.6) B.flee = false; } else B.flee = false;
      if (B.flee) {
        const esc = bestEscapeDir(l.x, l.z, foe.x, foe.z, live, base, roomAt, 2.8, awakeM);
        if (esc) { tx = l.x + esc[0] * 3.0; tz = l.z + esc[1] * 3.0; } else { tx = l.x + (l.x - foe.x); tz = l.z + (l.z - foe.z); }
        flee = true; go = true; stop = 0; status = `Kiting ${foe.name}`;
      } else if (B.mode === 'defend' && !(melee && fd < 3.5)) {
        station(); status = `Fighting ${foe.name}`;
      } else {
        tx = foe.x; tz = foe.z; stop = melee ? Math.min(range, 1.4) * 0.78 + foe.rad : range * 0.78 + foe.rad;
        const dFoe = dd(tx, tz);
        if (B.atFoe) { if (dFoe > stop + 0.95) B.atFoe = false; } else if (dFoe <= stop) B.atFoe = true;
        go = !B.atFoe; status = `Fighting ${foe.name}`;
      }
    } else if (B.task === 'harvest' && B.node && B.node.node.amount > 0) {
      tx = B.node.t.x; tz = B.node.t.z; stop = 1.35; go = true; arrive = 'work'; status = `Heading to ${RES[B.node.node.kind].name}`;
    } else if (B.task === 'build_site' && cmd?.target && !cmd.target.built && !cmd.target.dead) {
      tx = cmd.target.x; tz = cmd.target.z; stop = 1.65; go = dd(tx, tz) > stop; status = cmd.label;
    } else if (B.task === 'chest' && cmd?.target && !cmd.target.opened) {
      tx = cmd.target.x; tz = cmd.target.z; stop = 1.4; go = dd(tx, tz) > stop; status = cmd.label;
    } else {
      station();
    }
    B.status = status;

    if (arrive) {
      const seedLim = arrive === 'deliver' ? 2.15 : 1.75;
      const near = dd(tx, tz) < stop || (B.seed && dd(tx, tz) < seedLim);
      if (near) {
        go = false;
        if (arrive === 'deliver') { const c = B.carry, p = ec.post; ec.pay({ [c.kind]: c.n }, 1); popText(V(p.t.x, p.t.y + 2.6, p.t.z), `+${c.n} ${RES[c.kind].name}`, { color: RES[c.kind].color, size: 0.45 }); ring(V(p.t.x, p.t.y + 0.1, p.t.z), { r: 1.6, color: 0xffe08a, life: 0.4, mult: 3 }); sfx.chime?.(); B.carry = null; stowLoad(B); l.was = null; B.t = 0; }
        else { const e = B.node, k = e.node.kind; B.work = { e, t: 0, need: TOOL[k].time * 1.25 * (H.v.harvestMul || 1), tick: 0 }; holdTool(l.c, toolFile(k)); l.ry = ang(e.t.x - l.x, e.t.z - l.z); }
      }
    }

    // ---- move: ease up to speed and ease down again, so nothing snaps
    let ux = 0, uz = 0, want = 0;
    if (go && H.lock <= 0) {
      const d = dd(tx, tz), [dx, dz] = flee ? [tx - l.x, tz - l.z] : aim(B, l, tx, tz), n = Math.hypot(dx, dz);
      if (n > 1e-3) { ux = dx / n; uz = dz / n; want = spd0 * (flee ? 1.05 : clamp((d - stop) / 1.4, 0.35, 1)) * (1 + clamp((d - 5) / 12, 0, 0.3)); }
    }
    const k1 = 1 - Math.exp(-dt * (want > B.sp ? 8 : 13));
    B.vx += (ux * want - B.vx) * k1; B.vz += (uz * want - B.vz) * k1; B.sp = Math.hypot(B.vx, B.vz);
    // Clean stopping deadzone eliminates micro-slide jitter when coming to a halt
    if (!go && B.sp < 0.55) { B.vx = 0; B.vz = 0; B.sp = 0; }
    if (B.sp > 0.35) {
      if (moveMob(l, B.vx, B.vz, B.sp, dt, true)) B.blk = 0;
      else { B.vx *= 0.45; B.vz *= 0.45; if ((B.blk += dt) > 1.2) { B.blk = 0; B.nav = null; B.lost = true; B.t = 0; } }
    }
    l.moving = B.sp > (l.was === 'Running_A' ? 0.85 : 1.4);
    // Never fight attack-facing during a swing/cast (stops 180-degree spin jitter while kiting!)
    const atkFacing = l.face && l.face.t > 0;
    if (B.work) l.ry = ang(B.work.e.t.x - l.x, B.work.e.t.z - l.z);
    else if (B.task === 'build_site' && !go && cmd?.target) l.ry = ang(cmd.target.x - l.x, cmd.target.z - l.z);
    else if (!atkFacing && B.sp > 1.75) l.ry = ang(B.vx, B.vz);
    else if (!atkFacing && foe && !B.carry) l.ry = ang(foe.x - l.x, foe.z - l.z);
  };
  const animAlly = (P, dt) => {
    const l = posOf(P), B = P.brain; if (!l) return;
    const w = l.c.wrap;
    if (!H.dead && !w.userData.tomb) { if (!w.visible) w.visible = true; if (l.c.mixer.sleep) l.c.mixer.sleep = false; }
    w.position.set(l.x, w.userData.tomb ? w.position.y : lerp(w.position.y, gY(tileAt(l.x, l.z), l.x, l.z), 0.3), l.z);
    const da = adiff(l.ry, w.rotation.y); w.rotation.y += da * Math.min(1, dt * 8.5);
    if (B.prop) { B.prop.position.set(l.x + Math.sin(l.ry) * 0.34, w.position.y + 0.62, l.z + Math.cos(l.ry) * 0.34); B.prop.rotation.y = l.ry; }
    if (!H.dead && H.lock <= 0 && !H.dash) {
      const buildingNow = B.task === 'build_site' && !l.moving;
      const key = B.work ? TOOL[B.work.e.node.kind].anim : B.mode === 'sealing' ? 'Ranged_Magic_Spellcasting_Long' : buildingNow ? 'Hammering' : l.moving ? 'Running_A' : 'Idle_A';
      if (l.was !== key) { l.was = key; l.c.play(key, { fade: 0.15, speed: 1 }); }
    }
  };
  const mobTarget = (m) => { let b = null, bd = 1e9; for (const P of players) { if (P.extracted || P.H.dead) continue; const e = P.host ? getLeader() : P.ent, d = (e.x - m.x) ** 2 + (e.z - m.z) ** 2; if (d < bd) { bd = d; b = P; } } return b || players.find((p) => !p.extracted) || P0; };
  const startRun = async (name, o = {}) => {
    document.activeElement?.blur?.();
    closePicker(); cx.ecoReset?.(); await warm(); resetRun(); if (R.dirty && !o.ghost) await cx.fresh(); R.dirty = true; R.ghost = !!o.ghost; R.allBots = !!o.allBots; R.botFiles = [...(o.botFiles ?? (R.allBots ? [] : lobby.getBotFiles?.() ?? []))]; P0.ai = !!o.allBots; if (R.allBots) P0.name = BOT_CALLSIGNS[0]; P0.brain = { retreat: false, t: 0 }; NET.ev.length = 0; NET.gid = 0; NET.hsig = ''; NET.ep = 0;
    await cx.setLook(name, R.look[name] || cx.LOOKS[name][0][0]);
    setLeader(name); setupHero(P0, name, R.look[name] || cx.LOOKS[name][0][0]); cx.setSpd?.((H.v.spd || 1) * P0.pm.spd); H.lvl = 1; H.xp = 0; H.need = 16; applyLevel(); H.hp = H.max; H.cds = [1.5, 1, 4];
    teleport(...(o.spot || [0, 0])); L().was = null; R.on = true; R.len = RAID_PACE_SEC; R.t = 0; R.towerDmg = 0; R.towerKills = 0; R.mut = null; R.lastMut = ''; R.event = null; R.lastEv = ''; R.nextEvAt = 155; R.adapt = 1; R.gemsMissed = 0; R.capWarned = {}; R.milestones = { postBuilt: null, postTier2: null, postTier3: null, firstMini: null, bossEngage: null, bossP2: null, bossP3: null, bossP4: null, bossDead: null }; R.bossDeaths = {}; dir.next = 1.5; dir.lord = 480; dir.n = 0; R.over = false; R.endless = true; R.kills = 0; R.taken = 0; R.deaths = 0; R.gems = 0; R.lords = 0; R.hunt = { portals: 0, camps: 0, chests: 0, minis: 0 }; ST.clear(); TL.length = 0; EV.length = 0; R.kinds = {}; tlAcc = 0; waveReset();
    cx.commander?.()?.reset();
    adoptLairs(); buildBar(); hideAll(true); refreshFlow(true);
    if (!R.ghost) { for (const r of o.remotes || []) await addAlly(r.file, { remote: true, name: r.name, nid: r.nid }); await fillTeam(); }
    if (R.allBots) {
      // Cloud-blanketed opening: the whole island starts covered in clouds, then teleport beams pop up and drop every hero down — breaking the clouds open on touchdown!
      cx.fogAll?.(0);
      const dropList = players.map((P, idx) => {
        const e = posOf(P); if (!e) return null;
        if (idx === 0) { const [sx, sz] = spawnSpot(0, { x: 0, z: 0 }); e.x = sx; e.z = sz; }
        const gy = gY(tileAt(e.x, e.z), e.x, e.z);
        P.lifting = true;
        e.c.wrap.visible = false;
        e.c.wrap.position.set(e.x, gy + 24, e.z);
        return { P, e, x: e.x, z: e.z, gy, col: heroInfo(P).color, delay: 0.25 + idx * 0.14 };
      }).filter(Boolean);
      let landed = 0;
      for (const d of dropList) {
        afterCore(d.delay, () => {
          if (!R.on) return;
          const beam = lightColumn(g, { color: new THREE.Color(d.col).getHex(), r: 0.55, h: 28, pos: V(d.x, d.gy, d.z), gain: 0.5 });
          beam.k = 0;
          d.e.c.wrap.visible = true;
          d.e.c.play('Jump_Idle', { fade: 0.04 });
          sfx.whoosh?.();
          let y = 24, vy = 4;
          spawnCore({
            update(dt) {
              if (!R.on) { beam.dispose?.(); d.P.lifting = false; return false; }
              vy += 74 * dt; y -= vy * dt;
              beam.k = Math.min(1, beam.k + dt * 6);
              if (y <= 0) {
                d.e.c.wrap.position.set(d.x, d.gy, d.z);
                d.P.lifting = false;
                d.e.c.play('Jump_Land', { once: true, fade: 0.04 });
                // Touchdown BREAKS the clouds & fog open right where the hero lands!
                cx.revealFog?.(d.x, d.z, 8.5, 1);
                ring(V(d.x, d.gy + 0.12, d.z), { r: 3.4, color: new THREE.Color(d.col).getHex(), life: 0.65, mult: 3 });
                flash(V(d.x, d.gy + 0.8, d.z), { color: 0xbfe6ff, k: 10, life: 0.3, dist: 7 });
                puff(V(d.x, d.gy + 0.2, d.z), { size: 1.0, grow: 2.3, life: 1.0, color: 0x9aa4b8, rise: 0.5, a0: 0.45 });
                debris(V(d.x, d.gy + 0.1, d.z), { n: 8, speed: 4.5, size: 0.1 });
                (sfx.beamLand || sfx.thud)?.({ x: d.x, z: d.z });
                if (++landed >= dropList.length) {
                  cx.releaseFog?.();
                  sfx.boom?.(0.35);
                }
                let fade = 0;
                spawnCore({ update(d2) { fade += d2 / 0.85; beam.k = Math.max(0, 1 - fade); if (fade >= 1) { beam.dispose?.(); return false; } return true; } });
                return false;
              }
              d.e.c.wrap.position.set(d.x, d.gy + y, d.z);
              return true;
            },
          });
        });
      }
    } else {
      document.body.classList.add('in-run');
      cx.lockHeroCam?.();
      cx.releaseFog?.();
      setKeys('WASD move · Q E R cast · F harvest · B build · P perks · V gadgets · C bots · L squad · M map');
      summonIn();
    }
  };
  const adoptLairs = () => {
    let miniIdx = 0;
    for (const e of getEnts()) {
      if (!e.chars || !e.chars.length || !['camp', 'mini', 'boss'].includes(e.kind)) continue;
      e.adopted = []; e.chars.forEach((c) => {
        const p = c.wrap.position, home = { x: p.x, z: p.z };
        let def = e.kind === 'boss' ? { ...MOB.golem, name: 'Obsidian Colossus', tag: 'RAID BOSS', hp: raidBossHpFor(players.length) } : e.kind === 'mini' ? MOB.mini : MOB.guard;
        let arch = null;
        if (e.kind === 'mini') {
          arch = MINI_ARCHETYPES[miniIdx++ % MINI_ARCHETYPES.length];
          def = { ...def, name: arch.name, tag: arch.tag, hp: Math.round(def.hp * arch.hpMul), sp: def.sp * arch.spMul, slam: { ...def.slam, r: arch.slamR } };
          setEmissive(c.wrap, arch.col, arch.glow * 0.5);
        }
        // Scale guard camps by tier so outer Silver/Gold/Gem camps feel genuinely dangerous if stumbled into early
        const ct = e.kind === 'camp' ? (e.t.camp?.tier || 2) : 1;
        const hpScale = e.kind === 'camp' ? (ct === 2 ? 1.35 : ct === 3 ? 2.1 : 2.8) : 1;
        const tierMul = e.kind === 'camp' ? (ct === 2 ? 1.1 : ct === 3 ? 1.35 : 1.6) : 1;
        // camp guards fight as crowd figures (one batched draw for many); their placed rig stays hidden while the guard lives
        const opts = { def, sleep: true, home, lair: e, sc: c.wrap.scale.x, name: def.name, kind: e.kind, hp: Math.round(def.hp * hpScale), tierMul };
        const crowdM = e.kind === 'camp' ? addMob('guard', p.x, p.z, opts) : null;
        if (crowdM) { crowdM.rig = c; c.wrap.visible = false; c.mixer.sleep = true; e.adopted.push(c); return; }
        const m = addMob(e.kind === 'camp' ? 'guard' : e.kind, p.x, p.z, { ...opts, c });
        if (m) {
          m.own = false;
          if (arch) { m.arch = arch; m.phaseCol = arch.col; m.phaseGlow = arch.glow * 0.5; }
          e.adopted.push(c);
        }
      });
      const set = new Set(e.adopted); e.live = (e.live || []).filter((w) => ![...set].some((c) => c.wrap === w)); e.chars = e.chars.filter((c) => !set.has(c));
    }
  };
  const releaseLairs = () => {
    for (const e of getEnts()) { if (!e.adopted) continue; for (const c of e.adopted) { const m = mobs.find((o) => o.c === c || o.rig === c); if (m && m.state !== 'dead') { c.wrap.visible = true; c.mixer.sleep = false; e.chars.push(c); e.live.push(c.wrap); c.wrap.position.set(m.home.x, gY(tileAt(m.home.x, m.home.z), m.home.x, m.home.z), m.home.z); c.resetPose?.(); c.play('Idle_A', { fade: 0 }); } } e.adopted = null; }
  };
  const resetRun = () => {
    introOff(); fall.on = false; fall.focus = null; raidBoss?.reset(); Object.assign(mods, baseMods());
    if (R.team === 1) { mods.towerRate *= 1.62; mods.towerDmg *= 1.65; }
    else if (R.team === 2) { mods.towerRate *= 1.24; mods.towerDmg *= 1.24; }
    P0.pm = hm(); P0.perks = {}; wemit('reset', {}); if (emerge.on) { emerge.on = false; L().c.wrap.scale.setScalar(emerge.s0); L().c.wrap.visible = true; }     rezEl.style.display = 'none'; structs = []; clearTombs();
    R.extract = null; R.dm = null; R.beamed = false; recallCd = 0;
    document.body.classList.remove('is-spectating');
    for (const P of players) { P.extracted = false; P.lifting = false; }
    for (const m of [...mobs]) { if (!m.own && m.state === 'dead') { m.c.wrap.visible = false; } retire(m); }
    releaseLairs(); mobs.length = 0; live.length = 0; iterMobs.length = 0; mobById.clear(); mobGrid.rebuild(live); uid = 0; R.ghost = false;
    for (const p of gems) p.o.release(); gems.length = 0; for (const gp of gemInsts) gp.flush();
    for (const s of shots) { if (s.inst) s.o.release(); else g.remove(s.o); } shots.length = 0; arrowInst?.flush(); knifeInst?.flush(); clearDecals();
    for (const f of fxList) { g.remove(f.o); } fxList.length = 0; floats.length = 0; H.target = null; mark.visible = false; clearAI();
  };
  const rsum = () => ({ t: +R.t.toFixed(2), k: R.kills, g: R.gems, l: R.lords, d: R.deaths, ta: Math.round(R.taken), h: [R.hunt.portals, R.hunt.camps, R.hunt.chests, R.hunt.minis], len: R.len });
  const loadR = (s) => { if (Math.abs(R.t - s.t) > 0.5 || R.ghost) R.t = s.t; R.kills = s.k; R.gems = s.g; R.lords = s.l; R.deaths = s.d; R.taken = s.ta; R.hunt = { portals: s.h[0], camps: s.h[1], chests: s.h[2], minis: s.h[3] }; R.len = s.len; };
  // ------------------------------------------------------------------ run recap: the fight as a timeline, kill sources, awards and a hero table
  const sampleTL = (dt) => {
    if (!R.on || R.over || R.ghost) return; tlAcc -= dt; if (tlAcc > 0) return; tlAcc = 1;
    const hp = players.reduce((s, p) => s + (p.H.dead ? 0 : p.H.hp / Math.max(1, p.H.max)), 0) / Math.max(1, players.length), S = structs[0];
    TL.push({ t: R.t, hp: Math.round(hp * 100), kills: R.kills, post: S ? Math.round(100 * S.hp / Math.max(1, S.max)) : null });
    // Sample per-hero cumulative metrics every 15s for the end-of-game banded power curves
    if (TL.length === 1 || Math.floor(R.t) % 15 === 0) {
      for (const p of players) {
        const s = stOf(p);
        if (s.pts.length < 180) s.pts.push({ t: R.t, dmg: Math.round(s.dmg), heals: Math.round(s.heals || 0), kills: s.kills, taken: Math.round(s.taken) });
      }
    }
  };
  const heroFile = (p) => p.ent?.file || R.look[p.H.name];
  const heroInfo = (p) => ROSTER.find((r) => r.file === heroFile(p)) || { label: p.H.name || 'Hero', color: '#9fd8ff' };
  const heroLabel = (p) => heroInfo(p).label + (p === P0 ? ' (you)' : '');
  const heroPic = (p) => { const f = heroFile(p), c = heroInfo(p).color; return `<i data-pic="${f || ''}" style="--c:${c}">${heroInfo(p).label.charAt(0)}</i>`; };
  // swap each placeholder for the hero's rendered portrait as soon as the studio has it
  const fillPics = (root) => {
    const s = getStudio(); s.prep?.(); const t = setInterval(() => {
      let left = 0; root.querySelectorAll('i[data-pic]').forEach((el) => { const u = el.dataset.pic ? s.url(el.dataset.pic) : ''; if (!u) { left++; return; } const img = document.createElement('img'); img.src = u; img.alt = ''; el.replaceWith(img); });
      if (!left) clearInterval(t);
    }, 400); setTimeout(() => clearInterval(t), 15000);
  };
  const recapHTML = () => {
    const ps = players.slice(), T = Math.max(1, R.t), W = 620, Hh = 190, st = (p) => stOf(p);
    const X = (t) => 24 + (t / T) * (W - 36), Y = (v) => 10 + (1 - v / 100) * (Hh - 30), maxK = Math.max(1, R.kills), KY = (k) => 10 + (1 - k / maxK) * (Hh - 30);
    const path = (pts) => pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
    const hpPts = TL.map((s) => [X(s.t), Y(s.hp)]), kPts = TL.map((s) => [X(s.t), KY(s.kills)]), postPts = TL.filter((s) => s.post != null).map((s) => [X(s.t), Y(s.post)]);
    const marks = EV.map((e) => { const x = X(e.t), c = e.kind === 'down' ? '#ff6a5a' : e.kind === 'elite' ? '#ff9a4a' : '#ffd34d'; return `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="10" y2="${Hh - 20}" stroke="${c}" stroke-dasharray="3 3" opacity=".65"/><text x="${(x + 3).toFixed(1)}" y="${Hh - 6}" font-size="10" fill="#cfe0ff">${e.label}</text>`; }).join('');
    const svg = `<svg class="rc-svg" viewBox="0 0 ${W} ${Hh}" width="100%" role="img" aria-label="Team health, Command Post health and kills over time">
      <line x1="24" x2="${W - 12}" y1="${Y(50)}" y2="${Y(50)}" stroke="rgba(255,255,255,.08)"/>
      ${marks}
      ${hpPts.length ? `<path d="${path(hpPts)}" fill="none" stroke="#7dffa0" stroke-width="3"/>` : ''}
      ${postPts.length ? `<path d="${path(postPts)}" fill="none" stroke="#58b4ff" stroke-width="2" stroke-dasharray="5 4"/>` : ''}
      ${kPts.length ? `<path d="${path(kPts)}" fill="none" stroke="#ffd34d" stroke-width="2.5"/>` : ''}
      <text x="24" y="${Hh - 6}" font-size="10" fill="#9aa8c7">0:00</text><text x="${W - 40}" y="${Hh - 6}" font-size="10" fill="#9aa8c7" text-anchor="end">${fmt(T)}</text></svg>`;
    const kinds = Object.entries(R.kinds).sort((a, b) => b[1] - a[1]), kt = kinds.reduce((s, k) => s + k[1], 0) || 1, KC = ['#ff7a5a', '#ffd34d', '#7dffa0', '#58b4ff', '#c9a6ff', '#ff8ad8'];
    const kindBars = kinds.map(([n, v], i) => `<div class="rc-bar"><span>${n}</span><div class="rc-track"><u style="width:${(v / kt * 100).toFixed(1)}%;background:${KC[i % KC.length]}"></u></div><b>${v}</b></div>`).join('') || '<small>No enemies yet</small>';
    const score = (p) => st(p).kills + st(p).dmg / 100 + st(p).rev * 4 - st(p).deaths * 2;
    const mvp = ps.reduce((b, p) => (!b || score(p) > score(b) ? p : b), null);
    const AW = [['🏆 Team MVP', mvp, () => Math.round(score(mvp)) + ' points'], ['🗡 Top slayer', 'kills'], ['💥 Damage dealer', 'dmg'], ['🛡 Iron wall', 'taken'], ['✚ Lifeline', 'rev'], ['💀 Most falls', 'deaths']];
    const awards = AW.map(([title, key, val]) => {
      const p = typeof key === 'string' ? ps.reduce((b, q) => (!b || st(q)[key] > st(b)[key] ? q : b), null) : key;
      const v = typeof key === 'string' ? st(p)[key] : 1; if (!p || (typeof key === 'string' && v <= 0)) return '';
      const txt = val ? val() : Math.round(v) + ' ' + ({ kills: 'defeated', dmg: 'damage', taken: 'damage taken', rev: 'revives', deaths: 'falls' })[key];
      return `<div class="rc-aw" style="--c:${heroInfo(p).color}">${heroPic(p)}<div><b>${escHtml(title)}</b><span>${escHtml(heroLabel(p))}</span><em>${escHtml(txt)}</em></div></div>`;
    }).join('');
    const maxD = Math.max(1, R.towerDmg || 0, ...ps.map((p) => st(p).dmg));
    const towerRow = (R.towerDmg || 0) > 0 ? `<tr><td><div class="rc-who"><span style="font-size:18px">🗼</span><span>Castle Towers</span></div></td><td><div class="rc-track"><u style="width:${((R.towerDmg || 0) / maxD * 100).toFixed(1)}%;background:#ffd34d"></u></div></td><td>${Math.round(R.towerDmg || 0)}</td><td>${R.towerKills || 0}</td><td>—</td><td>—</td><td>—</td></tr>` : '';
    const rows = ps.map((p) => `<tr><td><div class="rc-who">${heroPic(p)}<span>${escHtml(heroLabel(p))}</span></div></td><td><div class="rc-track"><u style="width:${(st(p).dmg / maxD * 100).toFixed(1)}%"></u></div></td><td>${Math.round(st(p).dmg)}</td><td>${st(p).kills}</td><td>${Math.round(st(p).taken)}</td><td>${st(p).rev}</td><td>${st(p).deaths}</td></tr>`).join('') + towerRow;
    const chip = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    return `<div class="rc-chips">${chip(fmt(R.t), 'time survived')}${chip(R.kills, 'enemies defeated')}${chip('Lv ' + H.lvl, 'team level')}${chip(R.gems, 'team XP gems')}${chip(R.lords, 'warlords felled')}${chip(R.deaths, 'times fallen')}${chip(R.hunt.portals, 'portals sealed')}${chip(R.hunt.camps, 'camps cleared')}</div>
      <div class="rc-sec">The fight over time</div>${svg}
      <div class="rc-leg"><span><i style="background:#7dffa0"></i>Team health</span><span><i style="background:#58b4ff"></i>Command Post</span><span><i style="background:#ffd34d"></i>Enemies defeated</span><span><i style="background:#ffd34d"></i>Waves (gold marks)</span><span><i style="background:#ff6a5a"></i>Falls</span></div>
      <div class="rc-sec">Awards</div><div class="rc-aws">${awards}</div>
      <div class="rc-sec">Where the enemies fell</div>${kindBars}
      <div class="rc-sec">Heroes</div><table class="rc-tab"><tr><th>Hero</th><th>Damage</th><th></th><th>Kills</th><th>Taken</th><th>Revives</th><th>Falls</th></tr>${rows}</table>`;
  };
  const endRun = (win, gg, title) => {
    if (ATT.on) { R.over = true; banner(title || (win ? 'BOTS VICTORY!' : 'MATCH OVER'), win ? '#7dffa0' : '#ff6a5a', 'Starting a fresh bot match…'); ATT.onEnd?.({ win, msg: gg, title }); return; }
    netEv('end', { win, gg, title, r: rsum() });
    R.over = true;
    for (const m of live) if (m.state !== 'dead') {
      m.hp = 0; m.state = 'dead'; m.t = 0; m.lift = null; m.hitT = 0; m.sinkPuff = false;
      m.deathDur = m.c.dur ? Math.min(2.2, Math.max(0.75, m.c.dur('Death_A'))) : 0.85;
      m.sinkDur = m.d.boss ? 2.0 : m.d.elite ? 1.55 : 1.25;
      if (m.c.isVat) m.c.setFlash(0);
      else { m.c.mixer.sleep = false; m.nap = false; }
      play(m, 'Death_A', true);
    }
    cardEl.className = 'cb cb-card debrief'; cardEl.style.width = ''; cardEl.style.maxHeight = ''; cardEl.style.overflow = ''; cardEl.style.padding = ''; cardEl.style.display = 'block'; rezEl.style.display = 'none';
    document.body.classList.remove('is-spectating');
    const bList = cx.build?.()?.list?.() || [];
    const heroStats = players.map((p, idx) => {
      const s = stOf(p), info = heroInfo(p);
      const acctName = p === P0 ? (window.__home?.account?.()?.name || 'You') : (p.name || `Bot ${idx}`);
      const pts = s.pts.length ? [...s.pts, { t: R.t, dmg: Math.round(s.dmg), heals: Math.round(s.heals || 0), kills: s.kills, taken: Math.round(s.taken) }] : null;
      return {
        name: `${acctName} · ${info.label}`,
        player: acctName,
        heroClass: info.label,
        isYou: p === P0,
        color: info.color,
        avatarHtml: heroPic(p),
        dmg: s.dmg, heals: s.heals || 0, kills: s.kills, taken: s.taken, rev: s.rev, deaths: s.deaths,
        series: pts,
      };
    });
    const debriefHtml = renderDebriefHTML({
      win: !!win,
      title: title || (win ? 'ISLAND CONQUERED!' : 'EXPEDITION FAILED'),
      timeSec: R.t,
      postTier: cx.build?.()?.level || 1,
      postBuilt: !!cx.econ?.()?.post?.built,
      towers: bList.filter((s) => s.type !== 'wall' && !s.dead).length,
      walls: bList.filter((s) => s.type === 'wall' && !s.dead).length,
      lvl: H.lvl,
      gemsCollected: R.gems || 0,
      gemsMissed: R.gemsMissed || 0,
      minis: R.hunt.minis || 0,
      portals: R.hunt.portals || 0,
      totalPortals: getEnts().filter((e) => e.kind === 'portal').length || 16,
      deaths: R.deaths || 0,
      towerDmg: R.towerDmg || 0,
      towerKills: R.towerKills || 0,
      totalKills: R.kills || 0,
      milestones: R.milestones || {},
      bossDeaths: R.bossDeaths || {},
      heroes: heroStats,
      timeline: TL,
      events: EV,
      cause: gg || '',
    });
    cardEl.innerHTML = `${debriefHtml}<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:9px"><button class="cb-btn" id="cb-rematch">⚔ Rematch Seed</button>${win ? '<button class="cb-btn" id="cb-go" style="background:#ff6a5a;color:#fff">☠ Fight to the Death</button>' : ''}<button class="cb-btn alt" id="cb-new">🎲 New Run</button></div>`;
    fillPics(cardEl);
    if (!ATT.on && window.__home?.recordRun) {
      window.__home.recordRun({
        win: !!win, hero: heroLabel(P0), mode: window.__net?.active ? (window.__net.state.netMode === 'lan' ? 'LAN 120Hz' : 'Online') : 'Solo',
        online: !!window.__net?.active, kills: R.kills, towerKills: R.towerKills || 0, time: R.t, level: H.lvl,
        lords: R.lords, portals: R.hunt.portals, minis: R.hunt.minis, bosses: R.kinds['Obsidian Colossus'] || R.kinds['Boss golem'] || 0,
        extracted: !!P0.extracted, dmRound: R.dm?.round || 0,
      });
    }
    const rematch = cardEl.querySelector('#cb-rematch');
    if (rematch) rematch.onclick = () => { const cls = H.name || 'Knight'; stop(); startRun(cls); };
    const go = cardEl.querySelector('#cb-go');
    if (go) go.onclick = () => { cardEl.style.display = 'none'; R.over = false; R.endless = true; startDeathMarch([]); netEv('cont', {}); };
    cardEl.querySelector('#cb-new').onclick = () => { stop(); showPicker(); }; NET.onEnd?.(cardEl); fillPics(cardEl);
  };
  const stop = () => { if (P0.brain?.work || P0.brain?.carry) dropBusy(P0, ''); R.on = false; R.over = false; R.allBots = false; P0.ai = false; resetRun(); hideAll(false); cardEl.style.display = 'none'; setKeys(); cx.party(); cx.setSpd?.(1); H.v = {}; const l = getLeader(); l.face = null; l.was = null; mark.visible = false; };

  // ------------------------------------------------------------------ picking targets with the mouse or Tab
  const pick = (ev) => {
    if (!R.on || H.dead) return false; const r = stage.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top; let best = null, bd = 1e9;
    for (const m of live) { if (!m.vis || m.state === 'spawn') continue; const [sx, sy, sz] = sc2(m.x, m.y + 0.6 * m.sc, m.z, r.width, r.height); if (sz > 1) continue; const rad = 30 + 22 * (m.sc - 1) + (m.d.elite ? 14 : 0), d = Math.hypot(sx - x, sy - y); if (d < rad && d < bd) { bd = d; best = m; } }
    if (!best) return false; H.target = best; NET.out?.({ t: 'tg', to: 'host', id: best.id }); sfx.ping(1.3); ring(pos3(best.x, best.z), { r: best.rad + 0.7, color: 0xffd34d, life: 0.4, mult: 3 }); chaseT = 0; return true;
  };
  const cycle = () => {
    const l = L(), list = live.filter((m) => m.vis && m.state !== 'spawn' && dist(m.x, m.z, l.x, l.z) < 22).sort((a, b) => (b.d.elite ? 1000 : 0) - (a.d.elite ? 1000 : 0) + dist(a.x, a.z, l.x, l.z) - dist(b.x, b.z, l.x, l.z));
    if (!list.length) return; const i = list.indexOf(H.target); H.target = list[(i + 1) % list.length]; NET.out?.({ t: 'tg', to: 'host', id: H.target.id }); sfx.ping(1.3); chaseT = 0;
  };
  // Hold K for a second to give up on a bad spot (stuck in rock): goes through the normal death, so the usual respawn timer applies
  const stuck = { t: 0, on: false, el: null };
  const stuckEl = () => stuck.el ||= Object.assign(document.body.appendChild(document.createElement('div')), { className: 'cb-stuck' });
  const stuckStop = () => { stuck.on = false; stuck.t = 0; if (stuck.el) stuck.el.style.display = 'none'; };
  const forceRespawn = () => {
    if (R.ghost) { NET.out?.({ t: 'rs', to: 'host' }); toast('<b>Respawning…</b> asking the host', '#ff9a7a'); return; }
    if (!H.dead && !R.over) die();
  };
  window.addEventListener('keyup', (e) => { if (e.code === 'KeyK') stuckStop(); });
  window.addEventListener('blur', stuckStop);
  onTick((dt) => {
    if (!stuck.on) return;
    if (H.dead || R.over || !R.on) return stuckStop();
    stuck.t += dt; const k = Math.min(1, stuck.t / 1), el = stuckEl(); el.style.display = 'block'; el.style.setProperty('--p', k * 100 + '%');
    if (k >= 1) { stuckStop(); forceRespawn(); }
  });
  window.addEventListener('keydown', (e) => {
    if (!R.on || P0.extracted || !cx.active() || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = { KeyQ: 0, KeyE: 1, KeyR: 2, Digit1: 0, Digit2: 1, Digit3: 2 }[e.code];
    if (e.code === 'KeyK' && !e.repeat && !H.dead && !R.over) { stuck.on = true; stuck.t = 0; e.preventDefault(); }
    else if (k !== undefined && !e.repeat) { cast(k, true); e.preventDefault(); }
    else if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) cycle(); }
    else if (e.code === 'Escape') { H.target = null; NET.out?.({ t: 'tg', to: 'host', id: 0 }); }
    else if (e.code === 'KeyT' && !e.repeat) { H.autoAll = !H.autoAll; refreshAuto(); toast(H.autoAll ? '<b>Auto-cast on</b> · abilities fire when they make sense' : '<b>Auto-cast off</b> · press Q E R yourself', '#9fd8ff'); }
  });

  // ------------------------------------------------------------------ online sync: compact binary LAN frames for mobs/pos/cast + JSON for lobby/events
  const MT = ['spawn', 'chase', 'idle', 'atk', 'slam', 'return', 'dead'], r2 = (v) => Math.round(v * 100) / 100, r1 = (v) => Math.round(v * 10) / 10;
  const binCodec = createNetCodec(MOB, MT);
  const binMobState = new Map();
  const byNid = (n) => (n === NET.my ? P0 : players.find((P) => P.nid === n));
  const lookOf = (P) => P.ent?.file || R.look[P.H.name] || cx.LOOKS[P.H.name]?.[0]?.[0] || '';
  const posOf = (P) => (P.host ? getLeader() : P.ent);
  const pack = (skipMobs = false) => {
    const key = --NET.key <= 0; if (key) NET.key = 20; // once a second (20 Hz) the full mob list goes out, so a late joiner or missed update heals itself
    const h = players.map((P) => { const e = posOf(P), q = P.H; return [P.nid, r2(e.x), r2(e.z), r2(e.ry || 0), Math.round(q.hp), q.max, q.dead ? 1 : 0, q.lvl, ...q.cds.map((c) => +c.toFixed(1)), P.ep || 0, Math.round(q.rt || 0), Math.round((q.rk || 0) * 100), q.rezBy ? q.rezBy.nid : null]; });
    const m = [];
    if (!skipMobs) {
      for (const o of mobs) {
        if (o.state === 'dead' || !(o.sent || o.state !== 'idle' || o.hp < o.max)) continue;
        const st = MT.indexOf(o.state), hp = Math.round(o.hp), x = r1(o.x), z = r1(o.z), ry = r1(o.ry);
        if (!o.sent || key) { o.sent = true; o.lx = x; o.lz = z; o.lry = ry; o.lst = st; o.lhp = hp; m.push([o.id, o.type, x, z, ry, st, hp, o.max]); continue; }
        if (x === o.lx && z === o.lz && ry === o.lry && st === o.lst && hp === o.lhp) continue;
        o.lx = x; o.lz = z; o.lry = ry; o.lst = st; o.lhp = hp; m.push([o.id, x, z, ry, st, hp]);
      }
    }
    const s = { h, m, r: rsum(), x: [P0.H.xp, P0.H.need, P0.H.lvl], w: waveHud(), a: live.filter((m) => m.state !== 'idle').length, mod: bus.snapOut() };
    if (key && !skipMobs) s.full = 1;
    if (--NET.wvT <= 0) { NET.wvT = 12; const tq = (p) => [r1(p.t.x), r1(p.t.z)]; s.wv = [WV.n, +WV.at.toFixed(1), WV.left, WV.lanes.map(tq), WV.quiet ? tq(WV.quiet) : 0, WV.k, +dir.next.toFixed(1), dir.n, +dir.lord.toFixed(0), +WV.acc.toFixed(2)]; }
    const sig = players.map((P) => `${P.nid}:${lookOf(P)}:${P.name}:${P.ai ? 1 : 0}`).join('|');
    if (sig !== NET.hsig || --NET.hsT <= 0) { NET.hsig = sig; NET.hsT = 40; s.hs = players.map((P) => ({ n: P.nid, f: lookOf(P), nm: P.name, ai: P.ai ? 1 : 0, pk: P.perks })); }
    return { t: 's', to: 'all', s, ev: NET.ev.splice(0), _key: key };
  };
  const askResync = () => { const t = performance.now(); if (t - NET.askedT < 1000) return; NET.askedT = t; NET.out?.({ t: 'resync', to: 'host' }); };
  const applyBinMobs = (buf) => {
    if (!R.on || !R.ghost) return;
    const decoded = binCodec.decodeMobs(buf), { full, keySeq, list } = decoded;
    // a delta built on a keyframe we don't hold would copy changes onto the wrong picture: wait for the next keyframe instead
    if (!deltaUsable(decoded, NET.keySeq)) { askResync(); return; }
    if (full) NET.keySeq = keySeq;
    const idx = new Map(mobs.map((o) => [o.id, o])), seen = new Set(), now = performance.now();
    for (const q of list) {
      seen.add(q.id);
      let m = idx.get(q.id);
      // a removal takes the mob off every screen at once: it plays its death animation and sinks into the ground
      if (q.st === 'dead') { if (m && m.state !== 'dead') kill(m); continue; }
      if (!m) {
        if (!q.isFull || !q.type) continue;
        m = addMob(q.type, q.x, q.z, { id: q.id }); if (!m) continue;
        if (q.st === 'spawn') puff(pos3(q.x, q.z, 0.4), { size: 0.7, grow: 1.4, life: 0.6, color: 0x7a2cff, mult: 2.5, rise: 0.3, a0: 0.4 });
        else { m.state = q.st; m.t = 2; }
      } else if (m.state === 'dead') continue;
      pushNet(m, q.x, q.z, q.ry, now); m.hp = q.hp;
      if (q.isFull && q.max) m.max = q.max;
      if (q.st !== m.state) { m.state = q.st; m.t = 0; }
    }
    if (full) for (const m of [...mobs]) if (!m.lair && !seen.has(m.id) && m.state !== 'dead') retire(m);
  };
  const syncHeroes = (list) => {
    const want = new Set(list.map((x) => x.n));
    for (const P of players.slice(1)) if (!want.has(P.nid)) dropAlly(P);
    for (const x of list) {
      const P = byNid(x.n);
      if (P && P !== P0 && x.pk) P.perks = x.pk;
      if (P && P !== P0 && P.ent) { const base = (P.ent.disp || P.ent.name || '').replace(/ · AI$/, ''), want = x.ai ? base + ' · AI' : base; if (P.ent.disp !== want) P.ent.disp = want; }
      if (x.n === NET.my || P || NET.pend.has(x.n) || !x.f) continue; NET.pend.add(x.n); addAlly(x.f, { remote: true, name: x.nm, nid: x.n }).finally(() => NET.pend.delete(x.n));
    }
  };
  const applySnap = (s) => {
    if (!R.on || !R.ghost) return;
    loadR(s.r); const T = P0.H; T.xp = s.x[0]; T.need = s.x[1]; T.lvl = s.x[2]; NET.wave = s.w; NET.alive = s.a; if (s.wv) NET.wv = s.wv; if (s.hs) syncHeroes(s.hs); bus.snapIn(s.mod);
    for (const q of s.h) {
      const [n, x, z, ry, hp, max, dead, lvl, c0, c1, c2, ep, rt, rk, rn] = q, P = byNid(n); if (!P || !P.H.kit) continue;
      as(P, () => {
        const e = posOf(P), was = H.hp; if (lvl !== H.lvl) { H.lvl = lvl; applyLevel(); } H.max = max;
        [c0, c1, c2].forEach((c, k) => { H.cds[k] = P === P0 && performance.now() - (NET.pressT[k] || 0) < 600 ? Math.max(H.cds[k], c) : c; });
        if (hp < was - 0.5 && !dead && was > 0) { floater(e.x, g0y(e) + 1.2, e.z, '-' + Math.round(was - hp), '#ff6a5a', 1.3); H.hitT = 0.25; if (P === P0) { vig.style.opacity = '1'; setTimeout(() => (vig.style.opacity = '0'), 180); shake(0.35); sfx.thud(); } }
        H.hp = hp;
        if (dead && !H.dead) { downHero(); H.rtMax = Math.max(rt, 1); if (P === P0) { cx.onDeath?.(e.x, e.z); banner('FALLEN', '#ff6a5a', 'Your team will bring you back at the Command Post.'); } sfx.boom(0.3); }
        else if (!dead && H.dead) { H.dead = false; H.lock = 0.4; H.inv = 2; e.was = null; e.c.wrap.visible = true; e.c.play('Idle_A', { fade: 0.05 }); ring(pos3(e.x, e.z, 0.2), { r: 2, color: 0xbfe6ff, life: 0.5, mult: 3 }); sfx.chime(); }
        H.rt = rt; H.rk = (rk || 0) / 100; H.rezBy = rn == null ? null : byNid(rn);
        if (P === P0) {
          if (ep !== NET.ep) { NET.ep = ep; cx.teleport(x, z); }
          else if (!dead && !H.dash) {
            const rec = reconcilePos(e.x, e.z, x, z, NET.ping || 0);
            if (rec) {
              if (rec.snap) cx.teleport(rec.x, rec.z);
              else if (walkAt(rec.x, rec.z)) { e.x = rec.x; e.z = rec.z; e.c.wrap.position.set(rec.x, gY(tileAt(rec.x, rec.z), rec.x, rec.z), rec.z); }
            }
          }
        }
        else { const snap = P.ep !== ep || P.tx === undefined; P.ep = ep; if (P.tx === undefined) { e.x = x; e.z = z; e.c.wrap.position.set(x, gY(tileAt(x, z), x, z), z); } pushNet(P, x, z, ry, performance.now(), snap); }
      });
    }
    const idx = new Map(mobs.map((o) => [o.id, o])), seen = new Set();
    for (const q of s.m) {
      // a long entry introduces a mob; a short one only reports what changed
      const long = q.length > 6, id = q[0], type = long ? q[1] : 0, o = long ? 2 : 1, x = q[o], z = q[o + 1], ry = q[o + 2], st = q[o + 3], hp = q[o + 4], max = long ? q[7] : 0;
      seen.add(id); let m = idx.get(id);
      if (!m) {
        if (!long) continue;
        m = addMob(type, x, z, { id }); if (!m) continue; if (MT[st] === 'spawn') puff(pos3(x, z, 0.4), { size: 0.7, grow: 1.4, life: 0.6, color: 0x7a2cff, mult: 2.5, rise: 0.3, a0: 0.4 }); else { m.state = MT[st]; m.t = 2; }
      }
      else if (m.state === 'dead') continue;
      pushNet(m, x, z, ry, performance.now()); m.hp = hp; if (long) m.max = max; const ns = MT[st];
      if (ns === 'dead') { if (m.state !== 'dead') kill(m); }
      else if (ns !== m.state) { m.state = ns; m.t = 0; }
    }
    if (s.full) for (const m of [...mobs]) if (!m.lair && !seen.has(m.id) && m.state !== 'dead') retire(m);
  };
  const applyEv = (e) => {
    switch (e.e) {
      case 'cast': {
        const P = byNid(e.n); if (!P || !P.H.kit || P.H.dead) break; const tg = e.tg ? mobById.get(e.tg) || null : null;
        if (P === P0) { const now = performance.now(); NET.pred = NET.pred.filter((q) => now - q.t < 2500); const k = NET.pred.findIndex((q) => q.i === e.i); if (k >= 0) { NET.pred.splice(k, 1); break; } }
        as(P, () => { const ab = e.i < 0 ? H.kit.basic : H.kit.ab[e.i]; if (!ab || (!tg && !ab.free)) return; if (e.i < 0) ab.cast(tg); else castAb(ab, e.i, tg); if (P !== P0) H.dash = null; else if (H.lock > 0.3) H.lock = 0.3; });
        break;
      }
      case 'kill': { const m = mobById.get(e.id); if (m && m.state !== 'dead') as(byNid(e.by) || P0, () => kill(m)); break; }
      case 'gem': makeGem(e.x, e.z, e.v, e.id, e.a, e.s, e.vy); break;
      case 'gget': { const p = gems.find((q) => q.id === e.id), P = byNid(e.n); if (p) { p.st = 2; p.tgt = !P || P === P0 ? getLeader() : P.ent; } break; }
      case 'level': levelFx(e.lvl); wemit('level', { lvl: e.lvl }); break;
      case 'banner': banner(e.t, e.c, e.s); sfx.boom(0.5); break;
      case 'mshot': { const o = boltMesh(); o.position.set(e.x, e.y, e.z); shots.push({ o, x: e.x, y: e.y, z: e.z, vx: Math.sin(e.a) * 9, vz: Math.cos(e.a) * 9, t: 0, life: 1.6, dmg: 0, mine: false, hit: new Set() }); sfx.zap(); break; }
      case 'tele': telegraph(e.x, e.z, e.r, e.w, () => slamFx(e.x, e.z, e.r)); break;
      case 'fall': startFall(e.msg, e.title, e.sub); break;
      case 'end': if (!R.over) { loadR(e.r); endRun(e.win, e.gg, e.title); } break;
      case 'cont': cardEl.style.display = 'none'; R.over = false; R.endless = true; break;
    }
  };
  const ghostHero = (P, dt) => {
    const e = posOf(P), q = H;
    for (let i = 0; i < 3; i++) if (q.cds[i] > 0) q.cds[i] = Math.max(0, q.cds[i] - dt);
    q.inv = Math.max(0, q.inv - dt); q.hitT = Math.max(0, q.hitT - dt); if (e.face) e.face.t -= dt;
    if (P !== P0 && !intro.on && !q.dead && !e.c.wrap.visible) e.c.wrap.visible = true;
    if (q.dead) { if (!q.rezBy) q.rt = Math.max(0, q.rt - dt); }
    else if (q.lock > 0) { q.lock -= dt; if (q.lock <= 0) e.was = null; }
    if (P.remote) {
      if (P.tx !== undefined && !q.dead) { const [nx, nz] = samplePos(P, performance.now(), NET.delay), dx = nx - e.x, dz = nz - e.z; e.moving = Math.hypot(dx, dz) > 0.04; e.x = nx; e.z = nz; if (!(e.face && e.face.t > 0)) e.ry = P.try; } else e.moving = false;
      animAlly(P, dt);
    } else if (q.dash && !q.dead) { const D = q.dash, st = Math.min(D.left, D.sp * dt), nx = e.x + D.dx * st, nz = e.z + D.dz * st; if (roomAt(nx, nz, e.x, e.z)) { e.x = nx; e.z = nz; D.left -= st; } else D.left = 0; D.t -= dt; if (D.t <= 0 || D.left <= 0.01) q.dash = null; }
  };
  // a guest's copy of a mob: slides to where the host says it is and plays the matching animation
  const puppetMob = (m, dt) => {
    const w = m.c.wrap, d = m.d; m.vis = shown(m.x, m.z); m.hitT = Math.max(0, m.hitT - dt);
    if (m.state === 'dead') { stepDeadMob(m, dt); return; }
    {
      if (m.tx !== undefined) { const ox = m.x, oz = m.z, [nx, nz] = samplePos(m, performance.now(), NET.delay); m.x = nx; m.z = nz; m.ry = m.try; m.mv = lerp(m.mv || 0, Math.hypot(m.x - ox, m.z - oz) / Math.max(dt, 1e-3), 0.2); }
      if (m.pst !== m.state) { m.pst = m.state; if (m.state === 'atk') play(m, d.anim, true, d.ranged ? 1 : 1.1); else if (m.state === 'slam') play(m, d.slamAnim || d.anim, true, 0.8); else if (m.state === 'spawn') m.anim = ''; }
      if (m.state === 'spawn') { m.t += dt; if (m.anim !== 'Spawn_Ground!') play(m, 'Spawn_Ground', true); }
      else if (m.state === 'chase' || m.state === 'return') play(m, m.mv > 0.6 ? 'Running_A' : 'Idle_A', false, 0.8 + d.sp / 6);
      else if (m.state === 'idle') play(m, 'Idle_A');
    }
    m.y = mobY(m); w.position.set(m.x, lerp(w.position.y, m.y, 0.3), m.z);
    const da = adiff(m.ry, w.rotation.y); w.rotation.y += da * Math.min(1, dt * 12);
    const show = m.vis || R.reveal, nap = !show; w.visible = show;
    if (m.c.isVat) { m.c.setFlash(m.hitT > 0 ? Math.min(1, m.hitT * 6.5) : 0); m.c.setSlow(m.slow > 0); }
    else { m.c.mixer.skip = 1; if (m.nap && !nap && m.state !== 'dead') m.c.mixer.update(m.state === 'spawn' ? Math.min(m.t, 1.2) : 0.3); m.nap = nap; m.c.mixer.sleep = nap; }
  };
  const markTick = () => { const t = H.target; if (t && t.state !== 'dead') { mark.visible = true; mark.position.set(t.x, t.y + 0.08, t.z); mark.scale.setScalar(t.rad + 0.55 + Math.sin(R.t * 8) * 0.05); mark.material.color.set(t.d.elite ? 0xffb83a : 0xffd34d); } else mark.visible = false; };
  const ghostFrame = (dt) => {
    // the link is down or the host is away: the world holds still, so nothing drifts on stale data while we wait
    if (NET.paused) { updateHud(dt); drawOverlay(dt); return; }
    if (!R.over) R.t += dt;
    if (fall.on && (fall.t += dt) >= 5.4) { fall.on = false; if (!R.over) endRun(false, fall.msg); }
    structs = cx.structures?.() || []; fillLive(false); mobGrid.rebuild(live);
    for (const P of players) as(P, () => ghostHero(P, dt)); tombTick(dt);
    const snapMobs = copyMobs(); for (let i = 0; i < snapMobs.length; i++) puppetMob(snapMobs[i], dt);
    fillLive(true); mobGrid.rebuild(live);
    crowd.tick(dt, getLeader()?.x, getLeader()?.z);
    updateShots(dt); updateGems(dt); updateDecals(dt); markTick();
    NET.snapT += dt; if (NET.snapT >= 0.05) { NET.snapT = 0; const l = getLeader(); NET.out?.(binCodec.encodePos(l.x, l.z, l.ry || 0, NET.ep)); }
    updateHud(dt); drawOverlay(dt);
  };
  // on the host a remote player's body follows what their own browser reports, while the host's game does the fighting for them
  const applyNet = (P, dt) => {
    const e = P.ent, n = P.net; e.moving = false; if (!n || H.dead || H.dash) return;
    const [tx, tz] = samplePos(n, performance.now(), NET.delay), dx = tx - e.x, dz = tz - e.z; e.moving = Math.hypot(dx, dz) > 0.03; e.x = tx; e.z = tz; if (!(e.face && e.face.t > 0)) e.ry = n.try;
  };

  // ------------------------------------------------------------------ per frame
  const update = (dt) => {
    hitSfxT -= dt;
    ctaEl.style.display = (R.on && !ATT.on) || R.picking || window.__building ? 'none' : 'block';
    if (!R.on) { overlayOnly(dt); return; }
    for (const P of players) P.flow.t += dt; if (R.picking) return;
    if (NET.paused) { updateHud(dt); drawOverlay(dt); return; }
    if (NET.host) {
      NET.snapT += dt;
      if (NET.snapT >= 0.05) {
        NET.snapT = 0;
        const pkt = pack(true), key = pkt._key; delete pkt._key;
        NET.out?.(pkt);
        if (key) NET.baseKey = (NET.baseKey + 1) & 0xffff;
        NET.out?.(binCodec.encodeMobs(mobs, key, binMobState, NET.baseKey));
      }
    }
    if (intro.on) { introTick(dt); updateHud(dt); return; }
    if (R.ghost) { ghostFrame(dt); return; }
    if (!R.over) {
      R.t += dt;
      if (recallCd > 0) recallCd = Math.max(0, recallCd - dt);
      for (const P of players) { const s = stOf(P); if (!P.H.dead && R.t - s.hitAt <= 3.0) s.up += dt; }
    }
    if (mods.surge > 0) mods.surge -= dt; if (mods.drive > 0 && (mods.drive -= dt) <= 0) { mods.drive = 0; reapply(); }
    if (fall.on && (fall.t += dt) >= 5.4) { fall.on = false; endRun(false, fall.msg); }
    structs = cx.structures?.() || [];
    fillLive(false); mobGrid.rebuild(live); refreshFlow(false);
    if (R.allBots && !R.over) cx.commander?.()?.update(dt, players, live, structs, posOf, awakeM);
    else if (!R.over && (coopTick -= dt) <= 0) {
      coopTick = getBotSkill().think;
      const ec = cx.econ?.();
      coopOrders = planCoopHivemind({
        players, live, structs, nodes: ec?.nodes?.() || [], sites: [], chests: [],
        W: getW(), posOf, awakeM, isKnown: cx.isKnown, squadMode: squadCmd.mode, roleOf: getHeroRole,
      });
    }
    if (P0.ai) { if (!P0.extracted && !P0.lifting) as(P0, () => { if (!R.over) brain(P0, dt); updateHero(dt); animAlly(P0, dt); }); }
    else if (!P0.extracted && !P0.lifting) updateHero(dt);
    for (const P of players) if (P !== P0 && P.ai && !P.extracted && !P.lifting) as(P, () => { if (!R.over) brain(P, dt); updateHero(dt); animAlly(P, dt); });
    for (const P of players) if (P.remote && !P.extracted && !P.lifting) as(P, () => { applyNet(P, dt); updateHero(dt); animAlly(P, dt); });
    rezSim(dt); tombTick(dt);
    if (!R.over || R.endless) direct(dt);
    const stepMobs = copyMobs(); for (let i = 0; i < stepMobs.length; i++) as(mobTarget(stepMobs[i]), () => updateMob(stepMobs[i], dt));
    fillLive(true);
    crowd.tick(dt, getLeader()?.x, getLeader()?.z);
    updateShots(dt); updateGems(dt); updateDecals(dt);
    const t = H.target; if (t && t.state !== 'dead') { mark.visible = true; mark.position.set(t.x, t.y + 0.08, t.z); mark.scale.setScalar(t.rad + 0.55 + Math.sin(R.t * 8) * 0.05); mark.material.color.set(t.d.elite ? 0xffb83a : 0xffd34d); } else mark.visible = false;
    // Open-ended survival-TD-RPG: NO artificial timer auto-win — victory comes strictly from defeating the Raid Boss & Extracting!
    updateHud(dt); drawOverlay(dt);
  };
  const overlayOnly = (dt) => { if (cv.width) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); };
  onTick((dt) => { if (cx.active()) update(Math.min(dt, 0.05)); });

  // Tactical Squad Recall (2-minute cooldown): beams all living AI hero bots directly to your side in glowing sky columns!
  let recallCd = 0;
  const RECALL_CD = 120;
  const recallBots = () => {
    if (!R.on || R.over || R.ghost || R.allBots || P0.extracted) return false;
    const aiAlive = players.filter((P) => P.ai && !P.H.dead && !P.extracted && posOf(P));
    if (!aiAlive.length) { toast('<b>No living AI teammates to recall</b>', '#ffb83a'); return false; }
    if (recallCd > 0) {
      const m = Math.floor(recallCd / 60), s = String(Math.ceil(recallCd % 60)).padStart(2, '0');
      sfx.thud?.(); toast(`<b>Squad Recall recharging</b> · ready in ${m}:${s}`, '#ffb83a'); return false;
    }
    recallCd = RECALL_CD;
    const mePos = getLeader();
    sfx.whoosh?.({ x: mePos.x, z: mePos.z });
    toast(`<b>⚡ SQUAD RECALL!</b> · Beaming ${aiAlive.length} teammate${aiAlive.length > 1 ? 's' : ''} to your side!`, '#7fd4ff');
    aiAlive.forEach((P, idx) => {
      const e = posOf(P); if (!e) return;
      dropBusy(P, '');
      const colHex = new THREE.Color(heroInfo(P).color).getHex();
      const oy = gY(tileAt(e.x, e.z), e.x, e.z);
      ring(V(e.x, oy + 0.15, e.z), { r: 2.0, color: colHex, life: 0.5, mult: 3 });
      sparks(V(e.x, oy + 0.8, e.z), { n: 12, speed: 4, dir: V(0, 1, 0), cone: 0.4, color: colHex, mult: 5, life: 0.5, grav: -2 });
      const [tx, tz] = spawnSpot(idx + 1, mePos);
      const ty = gY(tileAt(tx, tz), tx, tz);
      const beam = lightColumn(g, { color: colHex, r: 0.48, h: 22, pos: V(tx, ty, tz), gain: 0.55 });
      beam.k = 0;
      e.x = tx; e.z = tz;
      if (P.brain) { P.brain.nav = null; P.brain.vx = 0; P.brain.vz = 0; P.brain.sp = 0; P.brain.rest = false; P.brain.retreat = false; P.brain.st = { x: tx, z: tz }; }
      e.c.wrap.position.set(tx, ty + 14, tz);
      let yOff = 14, vy = 10, landed = false, fade = 0;
      spawnCore({
        update(dt) {
          if (!R.on) { beam.dispose?.(); return false; }
          if (!landed) {
            vy += 70 * dt; yOff -= vy * dt;
            beam.k = Math.min(1, beam.k + dt * 8);
            if (yOff <= 0) {
              landed = true; e.c.wrap.position.set(tx, ty, tz);
              e.c.play('Jump_Land', { once: true, fade: 0.04 });
              ring(V(tx, ty + 0.14, tz), { r: 2.6, color: colHex, life: 0.55, mult: 3 });
              puff(V(tx, ty + 0.2, tz), { size: 0.85, grow: 1.8, life: 0.8, color: 0x9aa4b8, rise: 0.4, a0: 0.4 });
              if (idx === 0) (sfx.beamLand || sfx.thud)?.({ x: tx, z: tz });
            } else {
              e.c.wrap.position.set(tx, ty + yOff, tz);
            }
          } else {
            fade += dt; beam.k = Math.max(0, 1 - fade / 0.5);
            if (fade >= 0.5) { beam.dispose?.(); return false; }
          }
          return true;
        },
      });
    });
    return true;
  };
  const onLocalExtracted = () => {
    if (!P0.extracted || R.over) return;
    H.target = null; stuckStop();
    window.__closeDrawers?.();
    document.body.classList.add('is-spectating');
    cx.enterSpectatorCam?.();
    toast('<b>✦ EXTRACTED · SPECTATOR MODE</b> · WASD / Right-Drag to roam · Scroll to zoom out', '#9fd8ff');
  };
  const api = {
    get on() { return R.on; }, get dead() { return H.dead; }, get extracted() { return !!P0.extracted; }, get frozen() { return intro.on || emerge.on; }, get recallCd() { return recallCd; }, recallBots, onLocalExtracted, camFocus: () => (R.on && fall.on && fall.focus) || (R.on && H.dead && !R.over && structs[0] && !players.some((p) => p !== P0 && !p.H.dead) && structs[0]) || null, coreBeamed: () => { R.beamed = true; }, gameOver: (msg) => { if (!R.on || R.over) return; if (R.beamed) { banner('COMMAND POST LOST', '#ff6a5a', 'Post powerups are locked. The run continues until everyone left behind has fallen.'); return; } startFall(msg, 'COMMAND POST DESTROYED', 'The base is lost. Everything you built went with it.'); }, victory: (msg) => { if (R.on && !R.over) endRun(true, msg, 'VICTORY'); },     mobsNear: (x, z, r) => live.some((m) => m.state !== 'dead' && m.state !== 'idle' && !m.lair && dist(m.x, m.z, x, z) < r),
    spawnPortalGuards: (e) => {
      if (!e || e.closed || R.ghost) return;
      // Relentless 4-burst HYPER-SPAWN straight out of THIS portal while the 8s seal ritual runs!
      const n1 = 10 + players.length * 2;
      const n2 = 9 + players.length * 2;
      const n3 = 8 + players.length * 2;
      const n4 = 6 + players.length;
      const total = n1 + n2 + n3 + n4 + 1;
      const px = e.t.x, pz = e.t.z, py = gY(e.t, px, pz);
      sfx.horn?.(); shake(0.5);
      ring(V(px, py + 0.16, pz), { r: 6.8, color: 0xc070ff, life: 0.9, mult: 3 });
      flash(V(px, py + 2.2, pz), { color: 0xd060ff, k: 24, life: 0.5, dist: 14 });
      banner('🌀 PORTAL HYPER-SPAWN!', '#d896ff', `${total} guardians + Portal Warden erupting — HOLD THE 7.5u CIRCLE!`);
      for (let i = 0; i < n1; i++) spawnAt(e, i % 3 === 0 ? 'rogue' : 'warrior');
      afterCore(1.8, () => {
        if (!R.on || R.over || e.closed) return;
        ring(V(px, py + 0.16, pz), { r: 5.5, color: 0xff4a8a, life: 0.7, mult: 3 });
        for (let i = 0; i < n2; i++) spawnAt(e, i % 2 === 0 ? 'mage' : 'warrior');
      });
      afterCore(3.7, () => {
        if (!R.on || R.over || e.closed) return;
        sfx.horn?.();
        ring(V(px, py + 0.16, pz), { r: 6.2, color: 0xff3a5a, life: 0.8, mult: 3 });
        spawnAt(e, 'warlord');
        for (let i = 0; i < n3; i++) spawnAt(e, i % 2 === 0 ? 'rogue' : 'warrior');
      });
      afterCore(5.8, () => {
        if (!R.on || R.over || e.closed) return;
        for (let i = 0; i < n4; i++) spawnAt(e, i % 3 === 0 ? 'mage' : 'rogue');
      });
      toast(`<b>🌀 PORTAL HYPER-SPAWN!</b> · ${total} enemies + Warden pouring out — survive inside the purple circle for 8s!`, '#d896ff');
    },
    busy: () => R.on && (H.lock > 0 || H.dead), get state() { return { R, H: { ...H, target: !!H.target }, mobs: mobs.length, live: live.length, gems: gems.length } },
    mobs: () => mobs, queryMobs: (x, z, r, fn) => mobGrid.query(x, z, r, fn), mobsIn: (x, z, r) => mobGrid.inRadius(x, z, r),
    gems: () => gems,
    collectGemsNear: (x, z, r = 2.6) => {
      if (R.ghost) return 0;
      let got = 0;
      for (let i = gems.length - 1; i >= 0; i--) {
        const p = gems[i];
        if (p.st < 1 || dist(p.x, p.z, x, z) > r) continue;
        gainXp(p.val); netEv('gget', { id: p.id, n: P0.nid });
        sfx.coin?.({ x: p.x, z: p.z, val: p.val });
        star2(p.x, p.y, p.z);
        p.o.release(); gems.splice(i, 1); got++;
      }
      return got;
    },
    addMob, MOB, hero: P0.H, towerHit: (m, amt, o = {}) => as(P0, () => hurt(m, amt * mods.towerDmg, { ...o, raw: true, kb: 0, tower: true })), mods, reapply, refreshFlow: () => refreshFlow(true), run: R, shots, leader: () => getLeader(), players, addAlly, dropAlly, fillTeam, pressure,
    setTeam: (n) => { R.team = clamp(Math.round(n), 1, 8); },
    faceLocked: () => !!(L().face && L().face.t > 0),
    showPicker, startRun, endRun: () => (R.on ? stop() : 0), pick, onPostTierUp, grantRelicBoon, reset: () => { if (R.on) stop(); else resetRun(); },
    attract: {
      on: (v) => { ATT.on = v; }, prep: (team = 8, len = 1200) => { R.team = team; R.len = len; },
      onEnd: (fn) => { ATT.onEnd = fn; },
      progOv: (v) => { ATT.progOv = v; }, wave: () => { if (R.on && !R.over) WV.at = R.t; },
      addHero: (file) => addAlly(file), kill: (P) => { as(P, () => { H.inv = 0; hurtHero(9999); }); },
    },
    waveText: () => waveHud(),
    waveShort: () => {
      if (R.dm?.on) return `☠ DM R${R.dm.round} · ${fmt(Math.max(0, R.dm.roundLen - R.dm.t))}`;
      if (R.extract?.charging) return `⚡ EXT · ${fmt(Math.max(0, R.extract.left))}`;
      return WV.n ? `W${WV.n} · ${fmt(Math.max(0, WV.at - R.t))}` : `W1 · ${fmt(Math.max(0, WV.at - R.t))}`;
    },
    setExtraction: (state) => {
      R.extract = state;
      if (state?.charging) {
        banner('EXTRACTION SIEGE · 1:00', '#9fd8ff', 'HOLD THE ZONE! All portals erupting — only heroes inside at 0:00 will be beamed up!');
        sfx.horn?.(); sfx.boom?.(0.6);
      }
    },
    startDeathMarch: (extractedNames = []) => {
      R.extract = null;
      R.dm = { on: true, round: 1, t: 0, roundLen: 25, acc: 0, extracted: extractedNames };
      const P = allPortalSpots();
      if (P.length) spawnAt(P[dir.n++ % P.length], 'warlord', { hp: Math.round(MOB.warlord.hp * 1.32) });
      const leftN = players.filter((p) => !p.extracted && !p.H.dead).length;
      banner('LEFT BEHIND · DEATH MARCH (RD 1)', '#ff3a3a', `${extractedNames.length} extracted · ${leftN} stranded! Mobs grow stronger every 25s round!`);
      sfx.horn?.(); sfx.boom?.(0.75);
    },
    liftMobsIn: (zx, zz, r) => {
      for (const m of live) {
        if (m.state === 'dead') continue;
        if (dist(m.x, m.z, zx, zz) <= r) {
          m.lift = { a: 0, y: 0, vy: rand(3.2, 5.2), fa: 0.9 + rand(0, 0.95), spin: rand(-5, 5) };
          play(m, 'Hit_A', true);
        }
      }
    },
    comingCount: () => live.filter((m) => m.state !== 'dead' && m.state !== 'idle').length,
    allBots: () => R.allBots,
    botStatus: () => players.map((P) => {
      const e = posOf(P), f = e?.file || R.look[P.H.name], info = ROSTER.find((r) => r.file === f);
      const st = stOf(P), dmg = st.dmg || 0, dps = R.t >= 2 ? dmg / Math.max(3, R.t) : 0;
      const up = R.t >= 2 ? Math.min(100, Math.round((st.up / Math.max(1, R.t)) * 100)) : 0;
      return { name: dispNameOf(P), file: f || info?.file || 'Knight.glb', cls: info?.label || P.H.name, color: info?.color || '#9fd8ff', hp: P.H.hp, max: P.H.max, dead: P.H.dead, extracted: !!P.extracted, lvl: P.H.lvl, dps, up, status: P.extracted ? '✦ Extracted!' : (P.brain?.status || 'Ready'), x: e?.x || 0, z: e?.z || 0 };
    }),
    callWarlord: () => { if (!R.on) return; WV.at = R.t; WV.n = Math.max(WV.n, 2); }, onWorld: (f) => { wl.push(f); }, hurt: (n) => hurtHero(n),
    addXp: (v) => R.on && gainXp(v),
    mini: (c, mx, my) => { if (!R.on) return; for (const m of live) { if (!m.vis) continue; c.fillStyle = m.d.elite ? '#ffb83a' : '#ff4a3a'; c.strokeStyle = '#220808'; c.lineWidth = 2; c.beginPath(); c.arc(mx(m.x), my(m.z), m.d.elite ? 11 : 5, 0, 6.3); c.fill(); if (m.d.elite) c.stroke(); } },
  };
  window.__combat = api;
  // everything the online module (fx-net.js) needs from the fight
  api.net = {
    begin: (o) => { NET.host = !!o.host; NET.my = o.my || 0; P0.nid = NET.my; P0.name = o.name || ''; },
    end: () => { NET.host = false; NET.my = 0; NET.ev.length = 0; P0.nid = 0; },
    // the old host left: this browser becomes the referee, keeping the world as it stands
    promote: (humans) => {
      if (!R.on || !R.ghost) return;
      if (intro.on) introOff();
      R.ghost = false; NET.host = true; NET.snapT = 0; NET.hsig = ''; NET.wvT = 0; NET.key = 0; R.team = 4; NET.pred.length = 0; NET.paused = false;
      const w = NET.wv, P = portals(), at = (a) => a && P.find((p) => dist(p.t.x, p.t.z, a[0], a[1]) < 0.6) || null;
      for (const p of P) { p.assault = false; p.quiet = false; }
      if (w) { WV.n = w[0]; WV.at = w[1]; WV.left = w[2]; WV.lanes = w[3].map(at).filter(Boolean); WV.quiet = at(w[4]); WV.k = w[5]; dir.next = w[6]; dir.n = w[7]; dir.lord = w[8]; WV.acc = w[9]; for (const p of P) { p.assault = WV.lanes.includes(p); p.quiet = p === WV.quiet; } }
      else { WV.at = R.t + 8; }
      for (const m of mobs) {
        delete m.tx; delete m.tz; delete m.try; delete m.pst; delete m.mv; m.slamT = rand(2.5, 4.5); m.cdT = rand(0.2, 0.9);
        if (m.state === 'atk' || m.state === 'slam') { m.state = 'chase'; m.t = 0; }
      }
      uid = mobs.reduce((a, m) => Math.max(a, m.id), uid); NET.gid = gems.reduce((a, g) => Math.max(a, g.id || 0), NET.gid) + 1000;
      for (const g of gems) g.tgt = null;
      for (const Q of players.slice(1)) {
        Q.net = null; Q.ep = Q.ep || 0;
        if (humans.includes(Q.nid)) continue;
        Q.remote = false; Q.ai = true; Q.cov = true; Q.nb = null; Q.brain = { retreat: false, t: 0 }; Q.ent.disp = (Q.ent.disp || Q.ent.name).replace(/ · AI$/, '') + ' · AI'; Q.ent.moving = false; Q.ent.was = null;
        as(Q, () => { H.dash = null; H.lock = 0; }); refreshFlowFor(Q, true);
      }
      reapply(); refreshFlow(true); fillTeam(); bus.fire('promote');
      banner('YOU ARE THE HOST', '#ffd34d', 'The old host left. Their hero is now an AI helper.'); sfx.chime();
    },
    setSender: (f) => { NET.out = f; }, onEnd: (f) => { NET.onEnd = f; },
    // a player dropped off: the AI holds their hero where they left it, and they take it back when they return
    cover: (nid) => {
      const P = byNid(nid); if (!P || P === P0 || !P.remote || P.cov || !P.ent) return;
      P.cov = true; P.remote = false; P.ai = true; P.brain = { retreat: false, t: 0 }; P.net = null; P.nb = null;
      P.ent.disp = (P.ent.disp || P.ent.name || '').replace(/ · AI$/, '') + ' · AI'; P.ent.moving = false; P.ent.was = null;
      refreshFlowFor(P, true);
    },
    uncover: (nid) => {
      const P = byNid(nid); if (!P || !P.cov || !P.ent) return;
      // bump the position epoch so stale packets from before the drop are ignored and the returning browser snaps to where the AI brought their hero
      P.ep = (P.ep || 0) + 1;
      P.cov = false; P.ai = false; P.remote = true; P.ent.disp = (P.ent.disp || P.ent.name || '').replace(/ · AI$/, '');
      as(P, () => { H.dash = null; H.lock = 0; });
      P.nb = pushNet({}, P.ent.x, P.ent.z, P.ent.ry || 0, performance.now(), true); P.net = P.nb;
      refreshFlowFor(P, true);
    },
    // the link is down or the host is away: hold the world still
    setPaused: (on) => { NET.paused = !!on; },
    setPing: (ms) => { NET.ping = Number(ms) || 0; NET.delay = interpDelay(ms); },
    // back in the room as a guest: wait for a fresh keyframe, then carry on
    resumeSync: () => { NET.keySeq = -1; NET.askedT = 0; NET.paused = false; },
    // a former host who came back after the room moved on: from now on they only receive the world
    becomeGuest: () => { if (!R.on) return; R.ghost = true; NET.host = false; NET.keySeq = -1; NET.askedT = 0; NET.pred.length = 0; NET.paused = false; },
    // a guest asked for a keyframe (they missed deltas): the next snapshot is a full one
    resync: () => { NET.key = 0; },
    get host() { return NET.host; }, get my() { return NET.my; },
    pack, apply: (m) => { if (!R.on || !R.ghost) return; if (m.s) applySnap(m.s); for (const e of m.ev || []) applyEv(e); },
    applyBin: (buf, isHost, hostId) => {
      if (!buf || buf.byteLength < 3) return;
      const dv = new DataView(buf), op = dv.getUint8(0), from = dv.getUint8(2);
      if (op === OP_MOBS && !isHost) { if (hostId !== undefined && from !== (hostId & 255)) return; applyBinMobs(buf); }
      else if (op === OP_POS && isHost) { const p = binCodec.decodePos(buf); api.net.input(p.from, p); }
      else if (op === OP_CAST && isHost) { const c = binCodec.decodeCast(buf); api.net.cast(c.from, c.i); }
    },
    portrait: (f) => { const s = getStudio(); s.prep(); return s.ready(f) ? s.url(f) : ''; },
    input: (nid, m) => { const P = byNid(nid); if (!P || !P.remote || m.ep !== P.ep) return; P.nb ||= {}; pushNet(P.nb, m.x, m.z, m.ry, performance.now()); P.net = P.nb; },
    cast: (nid, i) => { const P = byNid(nid); if (P && P.remote && R.on && !R.over) as(P, () => cast(i, false)); },
    target: (nid, id) => { const P = byNid(nid); if (P && P.remote) P.H.target = id ? mobById.get(id) || null : null; },
    respawnMe: (nid) => { const P = byNid(nid); if (P && P.remote && R.on && !R.over) as(P, () => { if (!H.dead) die(); }); },
    addRemote: async (r) => { if (byNid(r.nid)) return; const P = await addAlly(r.file, { remote: true, name: r.name, nid: r.nid }); if (P && R.on) { const AI = players.filter((p) => p.ai).pop(); if (AI) dropAlly(AI); } return P; },
    dropRemote: async (nid) => { const P = byNid(nid); if (P && (P.remote || P.cov)) { dropAlly(P); if (R.on && !R.ghost) await fillTeam(); } },
    pos: (nid) => { const P = byNid(nid); return P ? [posOf(P).x, posOf(P).z] : null; },
    remotes: () => players.filter((P) => P.remote && !P.ai && P.ent && !P.H.dead).map((P) => ({ x: P.ent.x, z: P.ent.z, nid: P.nid })),
    spots: (n) => { const l = getLeader(); return Array.from({ length: n }, (_, i) => spawnSpot(i + 1, l)); },
    loadSeed: async (s) => { await cx.newSeed(s); R.dirty = false; },
    get run() { return R; }, get roster() { return ROSTER; }, get looks() { return cx.LOOKS; },
    heroes: () => players.map((P) => ({ n: P.nid, f: lookOf(P), nm: P.name, ai: !!P.ai })),
    // perks belong to heroes: the upgrade layer reads and writes each hero's picks through these
    perkHeroes: () => players.map((P) => ({ n: P.nid, name: P.ent?.disp || P.ent?.name || P.name || P.H.name, cls: P.H.name, file: heroFile(P), ai: !!P.ai, me: P === P0, perks: P.perks, pm: P.pm, abs: abInfo(P) })),
    perkHero: (nid) => { const P = byNid(nid); return P && { perks: P.perks, pm: P.pm, ai: !!P.ai, cls: P.H.name, name: P.name || P.H.name, abs: abInfo(P) }; },
    hm,
  };
  // the upgrade layer reads these straight off the combat object
  Object.defineProperty(api, 'my', { get: () => NET.my, enumerable: true });
  Object.assign(api, { perkHeroes: api.net.perkHeroes, perkHero: api.net.perkHero, hm });
  return api;
};
