// Pure replayability, difficulty tiers, adaptive director, wave mutators, and dynamic mid-run island events.
// Zero Three.js, zero DOM — shared identically by browser Solo/Co-op and the dedicated 120 Hz Node server.

// `vol` (optional, default 1) scales the between-wave trickle & live crowd cap on top of `count` (which sizes the waves).
export const DIFFICULTIES = {
  cupcake:   { id: 'cupcake',   ico: '🧁', label: 'Cupcake',   hp: 0.55, dmg: 0.45, count: 0.80, vol: 0.75, xp: 1.25, tip: 'Half-strength hordes · relaxed & sweet' },
  casual:    { id: 'casual',    ico: '🌱', label: 'Casual',    hp: 0.78, dmg: 0.70, count: 0.88, xp: 1.15, tip: 'Forgiving pace for new squads' },
  standard:  { id: 'standard',  ico: '⚔️', label: 'Standard',  hp: 1.00, dmg: 1.02, count: 1.24, xp: 0.94, tip: 'Crisp hordes & 20-min thrills' },
  heroic:    { id: 'heroic',    ico: '🔥', label: 'Heroic',    hp: 1.25, dmg: 1.32, count: 1.45, xp: 0.90, tip: 'Massive waves for sharp teams' },
  nightmare: { id: 'nightmare', ico: '💀', label: 'Nightmare', hp: 1.55, dmg: 1.60, count: 1.85, xp: 0.88, tip: 'Razor-edge pro carnage!' },
};
export const DIFF_LIST = Object.values(DIFFICULTIES);

export const WAVE_MUTATORS = [
  { id: 'swift',     ico: '⚡', label: 'Swift',     col: '#67d8ff', hp: 0.88, sp: 1.26, count: 1.05, cd: 1.00, xp: 1.10, tip: 'Fast runners — chill or stun!' },
  { id: 'armored',   ico: '🛡️', label: 'Armored',   col: '#ffb85a', hp: 1.34, sp: 0.90, count: 0.88, cd: 1.00, xp: 1.20, tip: 'Heavy shells — cannons & crits!' },
  { id: 'frenzied',  ico: '🔥', label: 'Frenzied',  col: '#ff6a5a', hp: 0.96, sp: 1.12, count: 1.00, cd: 0.78, xp: 1.25, tip: 'Rapid strikes — dodge & heal!' },
  { id: 'swarm',     ico: '💀', label: 'Swarm',     col: '#c9a6ff', hp: 0.72, sp: 1.08, count: 1.45, cd: 1.00, xp: 1.15, tip: 'Massive horde — AoE shines!' },
  { id: 'frostborn', ico: '❄️', label: 'Frostborn', col: '#9fe4ff', hp: 1.16, sp: 1.00, count: 0.95, cd: 1.00, xp: 1.20, slowImmune: true, tip: 'Slow-resistant — raw DPS!' },
];

export const RELIC_BLESSINGS = [
  { id: 'storm_turrets', ico: '⚡', name: 'Storm Turrets', desc: '+22% tower fire rate', apply: (mods) => { mods.towerRate *= 1.22; } },
  { id: 'battle_fervor', ico: '⚔️', name: 'Battle Fervor', desc: '+16% team hero & tower damage', apply: (mods) => { mods.towerDmg *= 1.16; mods.relicDmg = (mods.relicDmg || 1) * 1.16; } },
  { id: 'iron_bastion',  ico: '🏰', name: 'Iron Bastion',  desc: '+25% build speed & castle repair', apply: (mods) => { mods.build *= 1.25; } },
  { id: 'windstrider',   ico: '💨', name: 'Windstrider',   desc: 'Faster cooldowns & overdrive', apply: (mods) => { mods.drive = Math.max(mods.drive || 0, 28); } },
];

export const ISLAND_EVENTS = [
  { id: 'blood_moon',     ico: '🌑', title: 'BLOOD MOON',     col: '#ff4d6a', dur: 30, sub: '2× XP gems · fast crimson surge!', xpMul: 2.0, spMul: 1.18, spawnMul: 1.35 },
  { id: 'frost_squall',   ico: '❄️', title: 'BLIZZARD SQUALL', col: '#7fd8ff', dur: 26, sub: 'Chilling winds slow foes · elite frost raiders!', xpMul: 1.3, spMul: 0.85, spawnMul: 1.1 },
  { id: 'relic_blessing', ico: '✨', title: 'ANCIENT RELIC',  col: '#ffd34d', dur: 12, sub: 'A permanent team blessing awakens!', xpMul: 1.0, spMul: 1.0, spawnMul: 1.0, grantsRelic: true },
  { id: 'golden_tide',    ico: '👑', title: 'GOLDEN TIDE',    col: '#ffe066', dur: 24, sub: '3× XP gems + supply windfall!', xpMul: 3.0, spMul: 1.05, spawnMul: 1.15, windfall: { wood: 14, stone: 14, iron: 4, gold: 2 } },
  { id: 'rift_surge',     ico: '🌀', title: 'RIFT SURGE',     col: '#c48bff', dur: 22, sub: 'All open portals pulse — hold the line!', xpMul: 1.5, spMul: 1.08, spawnMul: 1.4 },
  { id: 'titan_march',    ico: '🌋', title: 'TITAN MARCH',    col: '#ff8a3a', dur: 18, sub: 'An armored Siege Warlord approaches for huge bounty!', xpMul: 1.4, spMul: 1.0, spawnMul: 1.0, spawnTitan: true },
];

export const getDifficulty = (id) => DIFFICULTIES[id] || DIFFICULTIES.standard;

// Pick a fresh wave mutator (Wave 1 is always clean; never repeats back-to-back)
export const pickWaveMutator = (waveN, lastId = '', rng = Math.random, force = false) => {
  if (waveN <= 1 || (!force && rng() > 0.62)) return null;
  // a forced (siege) mutator never stacks Swarm's extra bodies on top of the siege's own
  const pool = WAVE_MUTATORS.filter((m) => m.id !== lastId && !(force && m.id === 'swarm'));
  return pool[Math.floor(rng() * pool.length)] || null;
};

// Pick a fresh dynamic island event (never repeats back-to-back)
export const pickIslandEvent = (lastId = '', rng = Math.random) => {
  const pool = ISLAND_EVENTS.filter((e) => e.id !== lastId);
  return pool[Math.floor(rng() * pool.length)] || ISLAND_EVENTS[0];
};

// Smart Adaptive Director: reads squad health, deaths, and Command Post health to keep every 1-8 player run
// exciting for pros and genuinely winnable (never impossible/broken!) for novices.
export const calcAdaptiveMul = ({ avgHeroHpRatio = 1, postHpRatio = 1, recentDeaths = 0, killRate = 0.5 }) => {
  let mul = 1.0;
  // Mercy floor when squad is battered so runs stay intense instead of snowballing into unfair wipes
  if (avgHeroHpRatio < 0.55) mul -= 0.12;
  if (postHpRatio < 0.55) mul -= 0.12;
  if (recentDeaths >= 2) mul -= Math.min(0.16, recentDeaths * 0.05);
  // Escalation when a strong squad is cruising comfortably
  if (avgHeroHpRatio > 0.86 && postHpRatio > 0.88 && recentDeaths === 0) {
    mul += killRate > 1.2 ? 0.18 : 0.10;
  }
  return Math.max(0.76, Math.min(1.24, +mul.toFixed(3)));
};

// Smooth 1-8 player scaling curve: fair 20-min survival for Solo (1) & Duo (2), escalating fiercely for 4x-8x squads
// Linear: every hero adds the same 0.30 of pressure (bots 0.88 of a hero); the small-squad tower bonus covers solo/duo.
export const calcTeamScale = (players) => {
  const eff = players.reduce((s, P) => s + (P.ai ? 0.88 : 1.0), 0);
  if (eff <= 1.05) return 0.3;
  return +(0.3 + 0.3 * (eff - 1)).toFixed(3);
};
