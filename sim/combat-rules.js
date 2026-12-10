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
  const base = (1 + 2.15 * prog + 1.85 * prog * prog + 0.16 * Math.max(0, lvl - 1)) * earlyRamp * (1 + 0.18 * Math.max(0, pressure - 0.8));
  const ext = extractCharging ? 1.20 : 1;
  const dm = dmOn ? Math.pow(1.26, dmRound) : 1;
  return base * ext * dm;
};

export const calcDmgMul = (m, { prog, extractCharging = false, dmOn = false, dmRound = 0, pressure = 1 }) => {
  const earlyRamp = 0.68 + 0.32 * clamp(prog / 0.22);
  const base = (m?.d?.boss ? 1 : (1 + 1.45 * Math.min(prog, 1.8)) * earlyRamp * (1 + 0.10 * Math.max(0, pressure - 1.0))) * (m?.tierMul || 1);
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

// Juiced 1,000+ Mob Horde Director: smooth opening ramp (fair Minute-1 setup for 1x-8x) -> massive 1,000+ mob rivers by Minute 3!
export const waveGapFor = (len) => (len <= 300 ? 18 : 26);
export const waveMobCount = (waveN, pressure) => Math.max(20, Math.round((46 + 48 * waveN) * Math.min(pressure, 3.6)));
export const waveCrowdCap = (prog, pressure) => {
  const openRamp = 0.42 + 0.58 * clamp(prog / 0.14);
  return Math.min(1650, Math.round((480 + 560 * Math.min(prog * 3.6, 1)) * openRamp * Math.max(0.68, Math.min(pressure, 2.6))));
};
export const trickleRate = (prog, pressure) => {
  const openRamp = 0.44 + 0.56 * clamp(prog / 0.14);
  return (4.2 + 10.8 * Math.min(prog * 3.2, 1.4)) * openRamp * Math.max(0.68, pressure);
};
