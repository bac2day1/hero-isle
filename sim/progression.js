// Shared 30–45 minute Open-Ended Raid-Survival Progression & Tech Tree rules.
// Zero Three.js, zero DOM — used identically by browser client, dedicated server, AI commander, and 40m simulator.

export const RAID_PACE_SEC = 2400; // 40-minute target progression curve (open-ended — never auto-wins on timer!)

export const POST_TIERS = [
  null,
  {
    tier: 1,
    name: 'Command Post',
    badge: 'Tier 1 - Command Post',
    heroCap: 8,
    maxTowerLvl: 1,
    buildR: 12, // hexes from the Command Post (fx-build and the server both read this)
    unlocks: ['wall', 'arrow'],
    desc: 'Basic walls & arrow towers · Hero Lv cap 8',
  },
  {
    tier: 2,
    name: 'Keep',
    badge: 'Tier 2 - Keep',
    cost: { wood: 24, stone: 24, copper: 8, iron: 6 },
    hpBonus: 1200,
    heroCap: 12,
    maxTowerLvl: 2,
    buildR: 15,
    unlocks: ['frost', 'cannon', 'bots', 'workshop'],
    desc: 'Unlocks Frost & Cannon Towers, Tower Lv 2, Helper Bots, Workshop & Hero Lv 9–12',
  },
  {
    tier: 3,
    name: 'Grand Citadel',
    badge: 'Tier 3 - Grand Citadel',
    // stone was 45 (79 for a 4x squad): co-op squads sat 60+ stone short for minutes while mining near the mob paths
    cost: { stone: 30, iron: 14, silver: 8, gold: 6 },
    hpBonus: 2000,
    heroCap: Infinity,
    maxTowerLvl: 3,
    buildR: 18,
    unlocks: ['spire', 'sanctuary', 'mortar', 'ascension'],
    desc: 'Unlocks Arcane Spire, Sanctuary Shrine, Siege Catapult, Tower Lv 3 & uncapped hero levels until extraction',
  },
];

export const TOWER_TIER = {
  wall: 1,
  arrow: 1,
  frost: 2,
  cannon: 2,
  spire: 3,
  sanctuary: 3,
  mortar: 3,
};

// Command Post tier costs scale with the squad: four heroes gather ~3x what one does, so flat costs let a 4x squad reach the
// Citadel by ~3 min while a solo hero needed ~10. Multiplier by hero count: 1 -> 1.0, 2 -> 1.4, 4 -> 1.75, 8 -> 2.2 (linear in between,
// clamped outside), every resource rounded to whole units.
export const POST_UP_SCALE = [[1, 1.0], [2, 1.4], [4, 1.75], [8, 2.2]];
// Squads wait for the Citadel gate (Lv 2 towers + hold into wave 12, below); a lone hero is not gated and, with x1.5 loads and the
// towers-first strip, raised it at 8:35-9:00 (target 10-12). Solo pays 1.25x for the Citadel instead. The Keep stays at 1.0: a pricier
// Keep kept a solo hero saving on 3 towers into wave 6 and the Post fell to half (the T2 floor of 6 towers comes before Citadel saving).
export const SOLO_CITADEL_MUL = 1.25;
export const postUpScale = (teamSize = 1) => {
  const n = Math.max(1, +teamSize || 1), P = POST_UP_SCALE;
  if (n >= P[P.length - 1][0]) return P[P.length - 1][1];
  for (let i = 1; i < P.length; i++) if (n <= P[i][0]) { const [a, ka] = P[i - 1], [b, kb] = P[i]; return ka + (kb - ka) * (n - a) / (b - a); }
  return 1;
};
// cost to upgrade the Command Post TO `tier` (2 = Keep, 3 = Citadel) for a squad of `teamSize` heroes; null when there is no such upgrade
export const postUpCost = (tier, teamSize = 1) => {
  const base = tier >= 2 ? POST_TIERS[tier | 0]?.cost : null; if (!base) return null;
  const k = postUpScale(teamSize) * (tier >= 3 && Math.max(1, +teamSize || 1) < CITADEL_GATE.minTeam ? SOLO_CITADEL_MUL : 1);
  return Object.fromEntries(Object.entries(base).map(([r, v]) => [r, Math.round(v * k)]));
};

// Squads raise the Citadel on a fortified Keep that has held: at least one Lv 2 tower per active lane (3 to 5) and the Keep standing into
// wave 12 (~8:30 on the standard clock). A 4x squad with a lucky metal haul (mini-boss and camp silver/gold) reached T3 at 4:54-5:38 on
// four Lv 2 towers. Solo heroes are not gated (they are already well behind that pace).
export const CITADEL_GATE = { minTeam: 2, minLv2: 3, maxLv2: 5, minWave: 12 };
export const citadelGate = ({ teamSize = 1, lv2Towers = 0, lanes = 0, wave = Infinity } = {}) => {
  if ((teamSize | 0) < CITADEL_GATE.minTeam) return { ok: true, need: 0, want: 0, waveLeft: 0, text: '', progress: '' };
  const want = Math.max(CITADEL_GATE.minLv2, Math.min(CITADEL_GATE.maxLv2, lanes | 0)), need = Math.max(0, want - (lv2Towers | 0));
  const waveLeft = Math.max(0, CITADEL_GATE.minWave - (Number.isFinite(+wave) ? +wave : Infinity));
  const text = [
    need && `Upgrade ${need} more tower${need > 1 ? 's' : ''} to Lv 2 to unlock the Citadel`,
    waveLeft && `Hold the Keep through wave ${CITADEL_GATE.minWave - 1} to unlock the Citadel (wave ${wave | 0} now)`,
  ].filter(Boolean).join(' · ');
  const progress = `Lv 2+ towers (not walls): ${want - need}/${want} · Reach wave ${CITADEL_GATE.minWave}: ${CITADEL_GATE.minWave - waveLeft}/${CITADEL_GATE.minWave}`;
  return { ok: !need && !waveLeft, need, want, waveLeft, text, progress };
};

export const postTierOf = (lvl = 1) => POST_TIERS[Math.max(1, Math.min(3, lvl | 0))] || POST_TIERS[1];
export const heroCapForPost = (postLvl = 1) => postTierOf(postLvl).heroCap;
export const maxTowerLvlForPost = (postLvl = 1) => postTierOf(postLvl).maxTowerLvl;
export const canBuildType = (type, postLvl = 1) => (postLvl | 0) >= (TOWER_TIER[type] || 1);
export const requiredTierFor = (type) => TOWER_TIER[type] || 1;

// Open-ended Act & Milestone Tracker (gives players crystal-clear direction without artificial timers)
export const calcActStatus = ({ postBuilt, postLvl = 1, towers = 0, minis = 0, bossDead = false, coreCharging = false }) => {
  if (coreCharging) return { act: 4, label: 'EXTRACTION SIEGE', goal: 'Hold the Extraction Zone until Beam-Up!' };
  if (bossDead) return { act: 4, label: 'ACT IV · EXTRACT CORE', goal: 'Claim the Legendary Core & launch Extraction!' };
  if (!postBuilt) return { act: 1, label: 'ACT I · OUTPOST', goal: 'Place & build your Command Post (B) + starter walls' };
  if (postLvl < 2) return { act: 1, label: 'ACT I · OUTPOST', goal: towers < 4 ? 'Build Arrow Towers & expand for Copper + Iron' : 'Upgrade Command Post → Tier 2 Keep (B)' };
  if (postLvl < 3) return { act: 2, label: 'ACT II · KEEP', goal: minis < 1 ? 'Fortify Frost/Cannon maze · Hunt Mini-Boss & Silver/Gold' : 'Upgrade Command Post → Tier 3 Citadel (B)' };
  return { act: 3, label: 'ACT III · CITADEL', goal: 'Build Tier 3 Citadel towers, rally ≥60% squad & slay the Obsidian Colossus!' };
};

// Target milestone pace benchmarks (seconds) used by Tactical Debrief to diagnose pace vs wipe cause
export const TARGET_PACE = {
  postBuilt: 120,   // ~2 min
  postTier2: 420,   // ~7 min (4x)
  firstMini: 660,   // ~11 min
  postTier3: 720,   // ~12 min (human squads; all-bot squads run ~8)
  bossEngage: 1320, // ~22 min
  extract: 1680,    // ~28 min
};

// Command Post hit points (client fx-economy and the dedicated server both read this) and its calm self-repair.
export const POST_HP = 2400;
// The Raid Boss is a Citadel-era fight: T3 post, team Lv 15+ and at least 2 Citadel towers (spire / sanctuary / mortar) at home.
export const BOSS_READY = { postLvl: 3, teamLvl: 15, t3Towers: 2 };
export const bossReadyRule = ({ postLvl = 1, teamLvl = 1, t3Towers = 0 } = {}) => {
  const miss = [];
  if (postLvl < BOSS_READY.postLvl) miss.push('T3 Citadel');
  if (teamLvl < BOSS_READY.teamLvl) miss.push(`team Lv ${BOSS_READY.teamLvl} (now ${teamLvl})`);
  if (t3Towers < BOSS_READY.t3Towers) miss.push(`${BOSS_READY.t3Towers - t3Towers} more Citadel tower${BOSS_READY.t3Towers - t3Towers > 1 ? 's' : ''}`);
  return { ready: !miss.length, lvl: teamLvl, t3Towers, need: miss.join(' · ') };
};
// Calm repair: 0.5%/s once nothing has hit it for 10 s; inside a wave's build window it patches up 3x faster after 3 s of calm,
// so a wave-peak dip visibly recovers before the next wave (neglect still loses: a leaking lane keeps it from ever being calm).
export const POST_REGEN = { calmSec: 10, pctPerSec: 0.005, windowCalmSec: 3, windowPctPerSec: 0.015 };
// Siege armour: however many mobs reach it, the post loses at most 2.5% of its max HP per second (>= 40 s from full to rubble),
// so a collapsing lane is a readable emergency the squad can answer, not an instant loss.
export const POST_DMG_CAP_PCT = 0.025;
export const capPostHit = (p, dmg, now, max) => {
  if (!p.dw || now - p.dw.t0 >= 1) p.dw = { t0: now, sum: 0 };
  const take = Math.max(0, Math.min(dmg, max * POST_DMG_CAP_PCT - p.dw.sum));
  p.dw.sum += take; return take;
};
export const postRegenPct = (calmFor, inBuildWindow) => (inBuildWindow && calmFor > POST_REGEN.windowCalmSec ? POST_REGEN.windowPctPerSec : calmFor > POST_REGEN.calmSec ? POST_REGEN.pctPerSec : 0);
