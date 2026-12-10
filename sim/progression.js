// Shared 30–45 minute Open-Ended Raid-Survival Progression & Tech Tree rules.
// Zero Three.js, zero DOM — used identically by browser client, dedicated server, AI commander, and 40m simulator.

export const RAID_PACE_SEC = 2400; // 40-minute target progression curve (open-ended — never auto-wins on timer!)

export const POST_TIERS = [
  null,
  {
    tier: 1,
    name: 'Outpost',
    badge: 'T1 Outpost',
    heroCap: 6,
    maxTowerLvl: 1,
    buildR: 8,
    unlocks: ['wall', 'arrow'],
    desc: 'Basic walls & arrow towers · Hero Lv cap 6',
  },
  {
    tier: 2,
    name: 'Keep',
    badge: 'T2 Keep',
    cost: { wood: 24, stone: 24, copper: 8, iron: 6 },
    hpBonus: 1200,
    heroCap: 12,
    maxTowerLvl: 2,
    buildR: 11,
    unlocks: ['frost', 'cannon', 'bots', 'workshop'],
    desc: 'Unlocks Frost & Cannon Towers, Tower Lv 2, Helper Bots, Workshop & Hero Lv 7–12',
  },
  {
    tier: 3,
    name: 'Grand Citadel',
    badge: 'T3 Citadel',
    cost: { stone: 45, iron: 14, silver: 8, gold: 6 },
    hpBonus: 2000,
    heroCap: 20,
    maxTowerLvl: 3,
    buildR: 14,
    unlocks: ['spire', 'sanctuary', 'mortar', 'ascension'],
    desc: 'Unlocks Arcane Spire, Sanctuary Shrine, Siege Catapult, Tower Lv 3 & Hero Mastery Lv 13–20',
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
  postBuilt: 180,   // ~3 min
  postTier2: 720,   // ~12 min
  firstMini: 1020,  // ~17 min
  postTier3: 1440,  // ~24 min
  bossEngage: 1860, // ~31 min
  extract: 2280,    // ~38 min
};
