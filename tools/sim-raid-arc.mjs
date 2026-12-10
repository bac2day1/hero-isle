// Full 35–45 minute Open-Ended Raid-Survival Expedition Simulator for Hero Isle.
// Simulates Tier 1 Outpost -> Tier 2 Keep -> Tier 3 Grand Citadel (Arcane Spires, Sanctuary Shrines, Siege Catapults)
// + 3-5 minute Raid Boss fight timing across 1x, 4x, 6x, 8x squads and failure cases.
// Run: node tools/sim-raid-arc.mjs
import { createServerSim, HERO_META } from '../sim/server-sim.js';
import { isWalkable } from '../sim/world-gen.js';
import { POST_TIERS, RAID_PACE_SEC } from '../sim/progression.js';
import { raidBossHpFor } from '../sim/raid-math.js';

const HERO_FILES = Object.keys(HERO_META);

function simulateExpedition({ teamSize, diff = 'standard', mode = 'citadel', seed = 7070 }) {
  const humans = Array.from({ length: teamSize }, (_, i) => ({
    nid: i + 1, name: `P${i + 1}`, file: HERO_FILES[i % HERO_FILES.length],
  }));
  const sim = createServerSim({ seed, len: RAID_PACE_SEC, netMode: 'lan', diff, teamSize, humans });
  for (const P of sim.players) { P.ai = true; P.remote = false; }

  const walk = sim.W.tiles.filter((t) => isWalkable(t)).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  const postTile = walk[0];
  sim.onAsk('ask:post', { q: postTile.q, r: postTile.r }, 1);
  sim.onAsk('ask:buildpost', {}, 1);

  const perks = ['dmg', 'tdmg', 'trate', 'hp', 'cd', 'exec', 'titan', 'bastion', 'aegis'];
  let postTier = 1, nextBuild = 55, built = 0, lastLvl = 1, peakMobs = 0;
  let t2At = null, t3At = null;
  const maxTime = 2400; // 40-minute expedition benchmark
  const dt = 0.5;

  for (let t = 0; t < maxTime && !sim.R.over; t += dt) {
    // Realistic Tier 1 -> Tier 2 Keep (~11m) -> Tier 3 Citadel (~22m) resource & tower progression
    if (mode !== 'no_upgrade') {
      if (postTier === 1 && t >= 660) {
        for (const [k, v] of Object.entries(POST_TIERS[2].cost)) sim.onAsk('ask:dep', { k, n: v }, 1);
        sim.onAsk('ask:b:upost', {}, 1);
        postTier = sim.post?.lvl || 1;
        if (postTier >= 2) t2At = Math.round(t / 60);
      }
      if (postTier === 2 && t >= 1320) {
        for (const [k, v] of Object.entries(POST_TIERS[3].cost)) sim.onAsk('ask:dep', { k, n: v }, 1);
        sim.onAsk('ask:b:upost', {}, 1);
        postTier = sim.post?.lvl || 2;
        if (postTier >= 3) t3At = Math.round(t / 60);
      }
    }
    const maxTowers = mode === 'no_towers' ? 0 : mode === 'no_upgrade' ? 8 : Math.min(36, 10 + teamSize * 3);
    if (t >= nextBuild && built < maxTowers && built + 2 < walk.length) {
      nextBuild = t + (postTier === 1 ? 65 : 55);
      sim.onAsk('ask:dep', { k: 'wood', n: 16 }, 1);
      sim.onAsk('ask:dep', { k: 'stone', n: 18 }, 1);
      sim.onAsk('ask:dep', { k: 'copper', n: 8 }, 1);
      sim.onAsk('ask:dep', { k: 'iron', n: 8 }, 1);
      sim.onAsk('ask:dep', { k: 'silver', n: 6 }, 1);
      sim.onAsk('ask:dep', { k: 'gold', n: 4 }, 1);
      const tt = walk[built + 2];
      let kind = 'arrow';
      if (built % 5 === 0) kind = 'wall';
      else if (postTier >= 3 && built % 4 === 1) kind = 'spire';
      else if (postTier >= 3 && built % 6 === 2) kind = 'sanctuary';
      else if (postTier >= 3 && built % 4 === 3) kind = 'mortar';
      else if (postTier >= 2 && built % 3 === 1) kind = 'frost';
      else if (postTier >= 2 && built % 3 === 2) kind = 'cannon';
      sim.onAsk('ask:b:place', { q: tt.q, r: tt.r, type: kind }, 1);
      built++;
    }
    const curLvl = sim.players[0]?.H.lvl || 1;
    while (lastLvl < curLvl) {
      lastLvl++;
      const pk = perks[lastLvl % perks.length];
      for (const P of sim.players) sim.onAsk('ask:pick', { id: pk }, P.nid);
    }
    sim.step(dt);
    if (sim.mobs.length > peakMobs) peakMobs = sim.mobs.length;
  }

  // Estimate Raid Boss kill duration for this squad's endgame DPS (target: 3-5 minutes!)
  const squadEndDps = sim.players.reduce((s, P) => s + (P.meta.basicDmg / P.meta.basicCd) * P.H.dmg * 1.45, 0);
  const endLvl = sim.players[0]?.H.lvl || 18;
  const bossHp = raidBossHpFor(teamSize, endLvl);
  // Accounting for ~30% downtime during Cataclysm hide, Meteor Soak & Runic Shield Crystals
  const estBossMin = +(bossHp / Math.max(100, squadEndDps * 0.70) / 60).toFixed(1);

  return {
    squad: `${teamSize}x`,
    mode,
    diff,
    time: `${(sim.R.t / 60).toFixed(1)}m`,
    postTier: `T${postTier}`,
    t2Min: t2At ? `${t2At}m` : '—',
    t3Min: t3At ? `${t3At}m` : '—',
    status: sim.post?.dead ? 'OVERRUN' : 'READY',
    kills: sim.R.kills,
    twKills: sim.R.towerKills,
    postHP: sim.post ? `${Math.round((sim.post.hp / Math.max(1, sim.post.max)) * 100)}%` : '0%',
    peak: peakMobs,
    bossFight: `${estBossMin}m`,
  };
}

const RUNS = [
  { teamSize: 1, diff: 'casual',   mode: 'citadel' },
  { teamSize: 4, diff: 'standard', mode: 'citadel' },
  { teamSize: 6, diff: 'heroic',   mode: 'citadel' },
  { teamSize: 8, diff: 'nightmare',mode: 'citadel' },
  { teamSize: 4, diff: 'standard', mode: 'no_upgrade' },
  { teamSize: 4, diff: 'standard', mode: 'no_towers' },
];

console.table(RUNS.map((r, i) => simulateExpedition({ ...r, seed: 7070 + i * 23 })));
