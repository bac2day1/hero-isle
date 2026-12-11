// Pure combat rules, enemy definitions, hero scaling curves, and wave director formulas.
// Zero Three.js, zero DOM — shared identically by the browser client and the headless Node server.

import { calcTeamScale } from './mutators.js';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
export const adiff = (a, b) => { const d = a - b; return Math.atan2(Math.sin(d), Math.cos(d)); };
export const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
export const compass = (x, z) => ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'][(Math.round(Math.atan2(z, x) / (Math.PI / 4)) + 8) % 8];

export const MOB = {
  minion: { name: 'Skeleton minion', file: 'Skeleton_Minion.glb', h: 0.8, gear: [], hp: 14, sp: 3.25, dmg: 3, rng: 0.85, cd: 1.15, rad: 0.31, gems: 1, anim: 'Melee_Unarmed_Attack_Punch_A' },
  warrior: { name: 'Skeleton warrior', file: 'Skeleton_Warrior.glb', h: 1.0, gear: [['Skeleton_Blade.gltf', 'r'], ['Skeleton_Shield_Small_A.gltf', 'l']], hp: 34, sp: 2.75, dmg: 6, rng: 1.05, cd: 1.35, rad: 0.36, gems: 2, anim: 'Melee_1H_Attack_Chop' },
  rogue: { name: 'Skeleton rogue', file: 'Skeleton_Rogue.glb', h: 0.95, gear: [['Skeleton_Dagger.gltf', 'r']], hp: 22, sp: 4.15, dmg: 5, rng: 0.9, cd: 0.9, rad: 0.32, gems: 2, anim: 'Melee_1H_Attack_Stab' },
  mage: { name: 'Skeleton mage', file: 'Skeleton_Mage.glb', h: 1.0, gear: [], hp: 20, sp: 2.3, dmg: 6, rng: 6.5, cd: 2.15, rad: 0.34, gems: 3, ranged: true, anim: 'Ranged_Magic_Shoot' },
  warlord: { name: 'Warlord', file: 'Skeleton_Warrior.glb', h: 1.0, sc: 1.75, gear: [['Skeleton_Axe.gltf', 'r']], hp: 540, sp: 2.45, dmg: 22, rng: 1.55, cd: 1.5, rad: 0.7, gems: 18, elite: true, tag: 'WARLORD', slam: { r: 2.8, dmg: 34, wind: 1.0, cd: 5.5 }, anim: 'Melee_1H_Attack_Chop', tint: 0xffb83a },
  guard: { name: 'Camp guard', file: 'Skeleton_Warrior.glb', gear: [['Skeleton_Blade.gltf', 'r'], ['Skeleton_Shield_Small_A.gltf', 'l']], hp: 48, sp: 2.65, dmg: 8, rng: 1.05, cd: 1.4, rad: 0.38, gems: 3, aggro: 7.5, leash: 15, anim: 'Melee_1H_Attack_Chop' },
  mini: { name: 'Mini-boss', hp: 3400, sp: 2.55, dmg: 32, rng: 1.75, cd: 1.45, rad: 0.8, gems: 36, elite: true, tag: 'MINI-BOSS', aggro: 8, leash: 17, slam: { r: 3.3, dmg: 54, wind: 1.05, cd: 5.0 }, anim: 'Melee_1H_Attack_Chop' },
  golem: { name: 'Boss golem', hp: 32000, sp: 2.15, dmg: 78, rng: 2.35, cd: 1.95, rad: 1.3, gems: 220, elite: true, boss: true, tag: 'BOSS', aggro: 8.5, leash: 18, slam: { r: 4.3, dmg: 96, wind: 1.2, cd: 4.0 }, anim: 'Melee_2H_Attack', slamAnim: 'Melee_2H_Slam', large: true },
};

// Squad-commitment check: Mini-Bosses & Boss Golem demand >= 50% of the squad rallied together (solo 1x stays 1).
export const bossSquadCheck = (m, players, posOf) => {
  const isSquadBoss = !!(m && (m.d?.boss || m.kind === 'mini'));
  if (!isSquadBoss || !players || players.length <= 1) return { need: 1, engaged: 1, short: false };
  const need = Math.max(2, Math.ceil(players.length * 0.5));
  let engaged = 0;
  for (const P of players) {
    if (P.H?.dead || P.extracted) continue;
    const p = posOf ? posOf(P) : P;
    if (p && dist(m.x, m.z, p.x, p.z) <= 14.5) engaged++;
  }
  return { need, engaged, short: engaged < need };
};

export const MINI_ARCHETYPES = [
  { id: 'ravager',   name: 'Ember Ravager',   tag: 'PYROLORD',  col: 0xff5a20, glow: 0.34, hpMul: 1.05, spMul: 1.06, slamR: 3.4, school: 'fire',  elem: 'fire',  summon: ['warrior', 'warrior'],           callout: 'Calls Fire from Heaven — dodge the burning craters!' },
  { id: 'frostlord', name: 'Crypt Frostlord', tag: 'FROSTLORD', col: 0x52d4ff, glow: 0.36, hpMul: 1.0,  spMul: 0.96, slamR: 4.0, school: 'wind',  elem: 'ice',   summon: ['mage', 'mage'],                 callout: 'Unleashes Deep Freeze — step out of the glacial ring!' },
  { id: 'tidal',     name: 'Abyssal Warden',  tag: 'TIDELORD',  col: 0x28c8e8, glow: 0.36, hpMul: 1.08, spMul: 1.0,  slamR: 3.6, school: 'wind',  elem: 'water', summon: ['warrior', 'rogue'],             callout: 'Sends Crashing Tidal Waves — sidestep the surge!' },
  { id: 'necrolord', name: 'Void Necrolord',  tag: 'MINDLORD',  col: 0xb85cff, glow: 0.38, hpMul: 0.96, spMul: 1.0,  slamR: 3.5, school: 'fire',  elem: 'void',  summon: ['minion', 'minion', 'rogue'],    callout: 'Casts Mind Tether — sprint away to break control!' },
  { id: 'storm',     name: 'Storm Titan',     tag: 'STORMLORD', col: 0xffd24a, glow: 0.36, hpMul: 1.12, spMul: 0.94, slamR: 3.8, school: 'earth', elem: 'storm', summon: ['warrior', 'mage'],              callout: 'Calls Chain Thunder — spread apart to break arcs!' },
];

export const CROWD_CAP = { minion: 850, warrior: 550, rogue: 320, mage: 220, warlord: 64 };
export const ECHO_AT = 0.8;
export const ECHO_POW = 0.85;

export const mkH = () => ({ name: '', kit: null, hp: 1, max: 1, lvl: 1, xp: 0, need: 16, dead: false, rt: 0, inv: 0, atkCd: 0, cds: [0, 0, 0], auto: [true, true, true], autoAll: true, target: null, lock: 0, dash: null, buff: 0, dmg: 1, cdMul: 1, calm: 0, hitT: 0, v: {}, souls: 0 });
export const baseMods = () => ({ towerDmg: 1, towerRate: 1, towerRange: 0, build: 1, surge: 0, drive: 0, stack: {} });
export const hm = () => ({ dmg: 1, hp: 1, cd: 1, crit: 0, spd: 1, magnet: 1, kh: 0, respawn: 1, elite: 1, taken: 1, rez: 1, ab: [1, 1, 1], up: [0, 0, 0] });

// Team XP curve: snappy Lv 2-4 pop, paced cleanly for 1,000+ mob carnage so 1x-8x squads progress Lv 6 (T2) -> Lv 12 (T3) -> Lv 20 on arc!
export const needFor = (lvl, teamScale = 1) => Math.round((22 + 34 * (lvl - 1) + 9.5 * (lvl - 1) * (lvl - 1)) * Math.max(0.85, Math.pow(teamScale, 0.78)));
export const abRankFor = (pm, i) => 1 + 0.18 * (pm.ab[i] - 1);

// Balanced 1-8 player pressure curve (fair for solo/duo novices, intense for 6-8 player pro squads).
export const calcPressure = (players) => calcTeamScale(players);

// Carnage over bullet sponges: keep regular mobs crisp early while scaling mid/late & 4x-8x threats to test castle walls!
export const calcHpMul = ({ prog, lvl, pressure, extractCharging = false, dmOn = false, dmRound = 0 }) => {
  const earlyRamp = 0.62 + 0.38 * clamp(prog / 0.22);
  // no team-level term: time already scales HP through prog, and levelling up must feel like getting stronger (lvl kept for callers)
  void lvl;
  const base = (1 + 5 * prog + 4 * prog * prog) * earlyRamp * (1 + 0.18 * Math.max(0, pressure - 0.8));
  const ext = extractCharging ? 1.20 : 1;
  const dm = dmOn ? Math.pow(1.26, dmRound) : 1;
  return base * ext * dm;
};

export const calcDmgMul = (m, { prog, extractCharging = false, dmOn = false, dmRound = 0, pressure = 1 }) => {
  const earlyRamp = 0.68 + 0.32 * clamp(prog / 0.22);
  const base = (m?.d?.boss ? 1 : (1 + 2.6 * Math.min(prog, 1.8)) * earlyRamp * (1 + 0.10 * Math.max(0, pressure - 1.0))) * (m?.tierMul || 1);
  const ext = extractCharging ? 1.25 : 1;
  const dm = dmOn ? Math.pow(1.28, dmRound) : 1;
  return base * ext * dm;
};

export const calcHeroStats = ({ baseHp, pm, curve = {}, lvl, ai = false, driveOn = false }) => {
  const lv = lvl - 1;
  const hpStep = curve.hpLvl ?? 18;
  const d0 = curve.d0 ?? 1, grow = curve.grow ?? 1.115;
  const mid = curve.mid ? curve.mid * Math.exp(-((lv - 6.5) ** 2) / 14) : 0;
  const tierSpike = (lvl >= 5 ? 1.14 : 1) * (lvl >= 10 ? 1.18 : 1);
  return {
    max: Math.round((baseHp + hpStep * lv + 0.9 * lv * lv) * pm.hp),
    dmg: (d0 * Math.pow(grow, lv) + mid) * tierSpike * pm.dmg * (ai ? 0.85 : 1),
    cdMul: Math.max(0.32, (1 - 0.04 * lv) * pm.cd * (driveOn ? 0.7 : 1)),
  };
};

export const pickMobType = (prog, rng = Math.random) => {
  const w = [
    ['minion', 1.25],
    ['warrior', clamp((prog - 0.04) / 0.22) * 1.05],
    ['rogue', clamp((prog - 0.12) / 0.24) * 0.78],
    ['mage', clamp((prog - 0.20) / 0.24) * 0.62],
  ];
  const tot = w.reduce((s, x) => s + x[1], 0);
  let r = rng() * tot;
  for (const [k, v] of w) { if ((r -= v) <= 0) return k; }
  return 'minion';
};

// Budgeted director: waves are the spike, the perimeter trickle is the floor, and every wave's stream is followed by an
// announced calm "build window" (no trickle) so the squad can spend what it gathered. Sized so offered enemy HP/s stays
// near what a competent squad's defence can kill (tools/sim-loop.mjs: ratio <= 1.0 to minute 6, 1.0-1.3 to minute 15 on standard).
// The time-based opening ramp lives in director.js (rampMul / spawnVolume) and is multiplied in by the callers.
export const BUILD_WINDOW = 12;                                  // seconds of no trickle after a wave's stream ends
// Spawn budget from team pressure. Defence has a big squad-size-independent part (towers from a one-gatherer economy + the
// solo/duo garrison bonus), so the budget is affine, not proportional: per-hero pressure stays linear (calcTeamScale), while a
// solo run still gets a real fight (budget 1x 0.78 · 2x 1.0 · 4x 1.45 · 8x 2.35).
export const directorBudget = (pressure) => { const p = Math.max(0, pressure); return Math.min(6.4, 0.75 + 0.7 * p + 1.0 * p * p); };
export const firstWaveAt = (len) => (len <= 300 ? 22 : 60);
export const waveGapFor = (len) => (len <= 300 ? 18 : 40);
export const waveMobCount = (waveN, pressure) => Math.max(6, Math.round((18 + 9 * waveN) * directorBudget(pressure)));
export const waveStreamRate = (waveN, pressure) => (8 + 1.5 * waveN) * directorBudget(pressure); // mobs/s while a wave pours out
export const waveCrowdCap = (prog, pressure) => Math.round(Math.min(800, 240 + 130 * directorBudget(pressure)) * (0.7 + 0.3 * Math.min(prog * 3, 1)));
// Anti-cliff mercy: when the Command Post *falls* below 40% during a wave it started above 40%, the rest of that wave's stream is
// halved and the trickle holds for a few seconds. A dip becomes a scramble, not an instant loss. Not farmable: a post already
// below 40% at the wave start gets no mercy (so parking it low does not halve every wave), and it fires at most once every 3 waves.
export const MERCY = { below: 0.4, streamMul: 0.5, holdSec: 6, everyWaves: 3 };
export const mercyArmed = (waveN, lastMercyWave, postRatioAtStart) => postRatioAtStart >= MERCY.below && waveN - (lastMercyWave ?? -99) >= MERCY.everyWaves;
export const trickleRate = (prog, pressure) => (1.6 + 4.4 * Math.min(prog * 3, 1)) * directorBudget(pressure);
export const trickleBatch = (pressure) => 3 + Math.floor(directorBudget(pressure) * 2);
// Readable spikes on top of the budget (instead of raw count): a warlord every 2nd wave (two from wave 8, down different lanes)
// and a SIEGE wave every 5th wave (guaranteed mutator, denser & faster stream, plus a warlord), telegraphed one build window ahead.
export const isSiegeWave = (n) => n >= 5 && n % 5 === 0;
export const waveSpec = (n, pressure = 1) => {
  const siege = isSiegeWave(n), lords = n >= 2 && n % 2 === 0 ? 1 + (n >= 8 && pressure >= 1 ? 1 : 0) + (n >= 12 && pressure >= 2 ? 1 : 0) : siege ? 1 : 0;
  return { siege, lords, countMul: siege ? 1.2 : 1, rateMul: siege ? 1.4 : 1, forceMutator: siege };
};
export const warlordHp = (lordsKilled, pressure) => Math.round((MOB.warlord.hp + 130 * lordsKilled) * Math.max(0.75, Math.min(1.6, 0.55 + 0.45 * pressure)));
// unique, stable lane names: compass from the post, with an ordinal for a second lane on the same bearing ("W", "W2")
export const laneLabels = (lanes, compassOf) => {
  const seen = new Map(), out = new Map();
  for (const p of lanes) { const c = compassOf(p), k = (seen.get(c) || 0) + 1; seen.set(c, k); out.set(p, k === 1 ? c : c + k); }
  return out;
};
// Persistent assault lanes: 2 at wave 1, +1 every 2 waves, cap 6 (each sealed lane portal permanently removes one).
// A lone hero cannot stand on six lanes: solo adds a lane every 3 waves up to 4, a duo every 2 waves up to 5 (same total budget,
// fewer fronts to cover, so a solo loss reads as "I let a lane leak" rather than "the map out-ran me").
export const laneCountFor = (waveN, sealed = 0, squad = 4) => {
  const every = squad <= 1 ? 3 : 2, cap = squad <= 1 ? 4 : squad <= 2 ? 5 : 6;
  return Math.max(1, Math.min(cap, 2 + Math.floor((Math.max(1, waveN) - 1) / every)) - sealed);
};
// Keep every still-open lane, then add the nearest open portals (distOf = march distance to the Command Post) until `want`.
export const pickLanes = (open, prev, want, distOf) => {
  const keep = prev.filter((p) => open.includes(p)).slice(0, want);
  const rest = open.filter((p) => !keep.includes(p)).sort((a, b) => distOf(a) - distOf(b));
  while (keep.length < want && rest.length) keep.push(rest.shift());
  return keep;
};

// Mob aggro "engage in path": wave mobs march on the Command Post but fight heroes standing in their way, and turn on whoever
// just hit them. Elites (warlords) stay on the Command Post unless a hero is right on top of them.
// A mob that has reached the post (atPost: within 2.5u of its wall) hits the post, whoever stands there: leaks cost CP hit points.
export const AGGRO = { engage: 6, engageNearPost: 8, postZone: 13.5, taunt: 10, tauntSec: 2, leash: 12, elite: 3.8, atPost: 2.5 };
// positional form for the per-mob-per-tick hot loop (no argument object allocated 2,000x a tick)
export const engagesHero = (elite, dh, nearPost, engaged, tauntD, tauntAgo, pdPost) => {
  if (pdPost <= AGGRO.atPost) return false;
  if (elite) return dh <= AGGRO.elite;
  if (engaged) return dh <= AGGRO.leash;
  return dh <= AGGRO.engage || (nearPost && dh <= AGGRO.engageNearPost) || (tauntAgo <= AGGRO.tauntSec && tauntD <= AGGRO.taunt);
};
export const mobEngagesHero = ({ elite = false, dh = 1e9, nearPost = false, engaged = false, tauntD = 1e9, tauntAgo = 1e9, pdPost = 1e9 }) => engagesHero(elite, dh, nearPost, engaged, tauntD, tauntAgo, pdPost);
