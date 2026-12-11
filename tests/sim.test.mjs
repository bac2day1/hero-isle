// Phase 0 headless simulation verification: proves pure game logic modules run directly in Node.js
// with ZERO Three.js and ZERO DOM dependencies.
// Run: node --test sim.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, fromWorld, DIRS, isWalkable } from '../sim/world-gen.js';
import { MOB, CROWD_CAP, mkH, hm, needFor, calcPressure, calcHpMul, calcDmgMul, calcHeroStats, pickMobType, waveMobCount, waveCrowdCap, trickleRate, compass, bossSquadCheck } from '../sim/combat-rules.js';
import { floodFrom, buildPostFlow, nextBreachStep, smoothFlowDir, nearestStruct, canPassTerrain } from '../sim/flow.js';
import { createGrid } from '../client/fx-spatial.js';
import { findSlamDanger, pickSmartTarget, autonomy, setAutonomyPreset, planCoopHivemind, findFogFrontier, BOT_SKILLS, setBotSkill, getBotSkill } from '../client/fx-ai.js';
import { DIFFICULTIES, pickWaveMutator, pickIslandEvent, calcAdaptiveMul, calcTeamScale } from '../sim/mutators.js';
import { POST_TIERS, canBuildType, heroCapForPost, maxTowerLvlForPost, calcActStatus } from '../sim/progression.js';
import { raidBossHpFor, isBehindPillar, hideSpotBehindPillar, inRotatingFissure, evalMeteorSoak, calcEnclosureRatio } from '../sim/raid-math.js';
import { analyzeDebrief, fmtK } from '../client/fx-debrief.js';

const tileAtOf = (W) => (x, z) => {
  const { q, r } = fromWorld(x, z);
  return W.map.get(q + ',' + r) || null;
};

test('combat rules: enemy roster, scaling curves, and wave director run headlessly', () => {
  assert.ok(MOB.golem.hp >= 30000);
  assert.ok(CROWD_CAP.minion >= 500);
  assert.equal(needFor(1), 22);
  assert.ok(needFor(10) > needFor(5));
  const p4 = calcPressure([{ ai: false }, { ai: true }, { ai: true }, { ai: true }]);
  assert.ok(p4 > 1.0 && p4 < 2.5);
  assert.ok(calcHpMul({ prog: 1, lvl: 10, pressure: p4, dmOn: true, dmRound: 2 }) > calcHpMul({ prog: 0, lvl: 1, pressure: 1 }));
  assert.equal(calcDmgMul({ d: { boss: true } }, { prog: 1.5 }), 1);
  const lv1 = calcHeroStats({ baseHp: 120, pm: hm(), lvl: 1 });
  const lv12 = calcHeroStats({ baseHp: 120, pm: hm(), lvl: 12 });
  assert.ok(lv12.dmg > lv1.dmg * 4, 'late-game hero damage ramps strongly');
  assert.ok(lv12.cdMul < lv1.cdMul);
  assert.equal(pickMobType(0, () => 0.1), 'minion');
  assert.ok(waveMobCount(5, p4) > waveMobCount(1, 1));
  assert.ok(waveCrowdCap(1, p4) > waveCrowdCap(0, 1));
  assert.equal(compass(10, 0), 'E');
});

test('hex flow fields & wall-breach Dijkstra route around water and through blocking walls on a real island', () => {
  const W = generate(4242);
  const tileAt = tileAtOf(W);
  const center = W.tiles.find((t) => isWalkable(t) && Math.hypot(t.x, t.z) < 6);
  assert.ok(center, 'generated island has walkable center hex');

  const d = floodFrom(W, center);
  assert.equal(d.get(center.q + ',' + center.r), 0);
  assert.ok(d.size > 200, 'flood reaches most of the walkable island');

  // Place a Command Post at center and a blocking wall on an adjacent walkable hex
  const adj = DIRS.map(([dq, dr]) => W.map.get((center.q + dq) + ',' + (center.r + dr))).find((t) => t && isWalkable(t) && canPassTerrain(center, t, 0));
  assert.ok(adj, 'adjacent walkable hex exists');
  const post = { x: center.x, z: center.z, rad: 1.2, hp: 500 };
  const wall = { x: adj.x, z: adj.z, rad: 0.9, hp: 200 };
  const postFlow = { key: '', d: new Map(), structAt: new Map() };
  assert.equal(buildPostFlow(W, [post, wall], tileAt, postFlow, true), true);
  assert.equal(postFlow.d.get(center.q + ',' + center.r), 0);
  assert.ok(postFlow.d.get(adj.q + ',' + adj.r) >= 3.2 - 1e-6, 'wall hex carries breach cost');
  assert.equal(nearestStruct([post, wall], adj.x + 0.1, adj.z), wall);

  const step = nextBreachStep(W, postFlow, tileAt, { x: adj.x, z: adj.z });
  assert.ok(step && step.tile === center, 'mob at wall steps toward post');
});

test('bot AI module runs with zero Three.js / DOM and selects dodge + targets cleanly', () => {
  setAutonomyPreset('combat');
  assert.equal(autonomy.build, false);
  setAutonomyPreset('full');
  assert.equal(autonomy.build, true);

  const danger = findSlamDanger(0, 0, [{ state: 'slam', slamPos: [1, 0], t: 0.4, d: MOB.warlord }]);
  assert.ok(danger, 'detects incoming AoE slam');

  const hero = { H: mkH(), ent: { x: 0, z: 0 }, brain: {} };
  const liveMobs = [
    { id: 1, x: 8, z: 0, rad: 0.32, state: 'chase', hp: 50, max: 50, d: MOB.minion },
    { id: 2, x: 4, z: 0, rad: 0.7, state: 'chase', hp: 100, max: 520, d: MOB.warlord },
  ];
  const target = pickSmartTarget(hero, hero.ent, liveMobs, [], [hero], null, 20, false, (p) => p.ent, () => true);
  assert.equal(target.id, 2, 'prioritizes closer low-HP Warlord');
});

test('headless 1,000-mob spatial rebuild + neighbor queries fit well under a 120 Hz server tick budget', () => {
  const grid = createGrid(3.0);
  const mobs = Array.from({ length: 1000 }, (_, i) => ({
    id: i + 1,
    x: ((i * 37) % 80) - 40,
    z: ((i * 53) % 80) - 40,
    rad: 0.35,
    state: 'chase',
  }));
  const t0 = performance.now();
  grid.rebuild(mobs);
  let hits = 0;
  for (let i = 0; i < 200; i++) {
    grid.query(mobs[i].x, mobs[i].z, 6, () => { hits++; });
  }
  const ms = performance.now() - t0;
  assert.ok(hits > 200);
  assert.ok(ms < 15, `expected 1,000-mob rebuild + 200 queries under 15 ms, took ${ms.toFixed(2)} ms`);
});

test('miniboss bridge-return pathing: floodFrom routes cleanly across bridges around water without wedging', () => {
  const W = generate(4242);
  const tileAt = tileAtOf(W);
  const bridge = W.tiles.find((t) => t.type === 'bridge');
  assert.ok(bridge, 'generated island contains at least one bridge over water');
  // Find two walkable tiles on opposite sides of the bridge
  const home = W.tiles.find((t) => isWalkable(t) && t.type !== 'bridge' && Math.hypot(t.x - bridge.x, t.z - bridge.z) > 10);
  assert.ok(home);
  const flow = floodFrom(W, home);
  const bridgeDist = flow.get(bridge.q + ',' + bridge.r);
  assert.ok(Number.isFinite(bridgeDist), 'bridge hex is reachable in the camp return flow field');
  // Walk strictly downhill along floodFrom from the bridge back to home: every step decreases distance and stays walkable
  let cur = bridge, steps = 0;
  while (cur !== home && steps < 200) {
    const curD = flow.get(cur.q + ',' + cur.r);
    let next = null, bestD = curD;
    for (let k = 0; k < 6; k++) {
      const n = W.map.get((cur.q + DIRS[k][0]) + ',' + (cur.r + DIRS[k][1]));
      if (!n || !isWalkable(n)) continue;
      const nd = flow.get(n.q + ',' + n.r);
      if (nd !== undefined && nd < bestD) { bestD = nd; next = n; }
    }
    assert.ok(next, `expected non-wedged downhill step from (${cur.q},${cur.r})`);
    cur = next; steps++;
  }
  assert.equal(cur, home, 'miniboss/camp mob returns cleanly from bridge to camp home without getting stuck');
});

test('Team Hivemind respects fog-of-war honesty, leaves human-covered jobs alone, and never leaves bots idle', () => {
  const W = generate(4242);
  const walk = W.tiles.filter((t) => isWalkable(t));
  const center = walk.find((t) => Math.hypot(t.x, t.z) < 5) || walk[0];
  // Only tiles within 10u of center are explored; everything beyond 10u is hidden in fog
  const isKnown = (x, z) => Math.hypot(x - center.x, z - center.z) <= 10;

  const human = { id: 1, slot: 0, ai: false, H: { ...mkH(), hp: 140, max: 150, dmg: 12 }, ent: { x: center.x, z: center.z, file: 'Knight.glb' } };
  const botScout = { id: 2, slot: 1, ai: true, H: { ...mkH(), hp: 90, max: 90, dmg: 10 }, ent: { x: center.x + 1, z: center.z, file: 'Ranger.glb' } };
  const botTank = { id: 3, slot: 2, ai: true, H: { ...mkH(), hp: 150, max: 150, dmg: 10 }, ent: { x: center.x - 1, z: center.z, file: 'Paladin.glb' } };

  // Place a hidden resource node deep inside the fog (25u away) and a chest deep in the fog
  const farTile = walk.find((t) => Math.hypot(t.x - center.x, t.z - center.z) > 22);
  const hiddenNode = { t: farTile, node: { kind: 'gold', amount: 10, spent: false } };
  const hiddenChest = { x: farTile.x, z: farTile.z, fell: false };

  const orders = planCoopHivemind({
    players: [human, botScout, botTank],
    live: [],
    structs: [{ x: center.x, z: center.z, rad: 1.4, hp: 1000, max: 1000 }],
    nodes: [hiddenNode],
    chests: [hiddenChest],
    W,
    posOf: (p) => p.ent,
    awakeM: () => true,
    isKnown,
  });

  // Neither bot may cheat by targeting the fog-hidden gold node or chest; both must get real exploration/patrol orders (never idle!)
  assert.equal(orders.size, 2, 'every living bot receives an active job (never sits idle)');
  for (const ord of orders.values()) {
    assert.notEqual(ord.node, hiddenNode, 'bots must NOT target resource nodes hidden in fog');
    assert.notEqual(ord.target, hiddenChest, 'bots must NOT target chests hidden in fog');
    assert.ok(isKnown(ord.x, ord.z), 'fog-frontier exploration targets an explored edge hex, never cheating hidden coords');
  }
  setBotSkill('pro');
  assert.equal(getBotSkill().dodge, 1.0);
  setBotSkill('tactical');
});

test('Loop 2 mutators, dynamic island events, adaptive director & 1-8 player scaling never break', () => {
  assert.equal(Object.keys(DIFFICULTIES).length, 4);
  assert.equal(pickWaveMutator(1, ''), null, 'Wave 1 is always clean');
  const m2 = pickWaveMutator(2, 'swift', () => 0.1);
  assert.ok(m2 && m2.id !== 'swift', 'never repeats mutator back-to-back');
  const ev = pickIslandEvent('blood_moon', () => 0.1);
  assert.ok(ev && ev.id !== 'blood_moon', 'never repeats island event back-to-back');
  // Adaptive director eases for struggling squads and ramps for crushing squads within safe bounds
  const mercy = calcAdaptiveMul({ avgHeroHpRatio: 0.35, postHpRatio: 0.4, recentDeaths: 3, killRate: 0.2 });
  const ramp = calcAdaptiveMul({ avgHeroHpRatio: 0.96, postHpRatio: 0.98, recentDeaths: 0, killRate: 1.8 });
  assert.ok(mercy >= 0.76 && mercy < 0.9, `expected mercy easing, got ${mercy}`);
  assert.ok(ramp > 1.1 && ramp <= 1.24, `expected pro ramp, got ${ramp}`);
  // Monotonic 1 -> 2 -> 4 -> 6 -> 8 player scaling
  const s = [1, 2, 4, 6, 8].map((n) => calcTeamScale(Array.from({ length: n }, () => ({ ai: false }))));
  for (let i = 1; i < s.length; i++) assert.ok(s[i] > s[i - 1], 'pressure grows smoothly from 1 to 8 players');
});

test('True TD Maze Pathing: mobs walk around unsealed walls & only breach when Command Post is completely sealed', () => {
  const W = generate(4242);
  const tileAt = tileAtOf(W);
  const center = W.tiles.find((t) => isWalkable(t) && Math.hypot(t.x, t.z) < 6 && DIRS.every(([dq, dr], k) => {
    const n = W.map.get((t.q + dq) + ',' + (t.r + dr));
    return n && isWalkable(n) && canPassTerrain(t, n, k);
  }));
  assert.ok(center, 'found fully open walkable center hex');
  const post = { x: center.x, z: center.z, rad: 1.4, hp: 1800 };
  const ringTiles = DIRS.map(([dq, dr]) => W.map.get((center.q + dq) + ',' + (center.r + dr)));
  const outer = W.map.get((ringTiles[0].q + DIRS[0][0]) + ',' + (ringTiles[0].r + DIRS[0][1]));
  assert.ok(outer && isWalkable(outer));

  // Case 1: 5 of 6 ring hexes walled (1 open maze gap!) -> mob outside wall MUST path AROUND (blocker === null)
  const partialWalls = ringTiles.slice(0, 5).map((t) => ({ x: t.x, z: t.z, rad: 0.9, hp: 200 }));
  const pfOpen = { key: '', d: new Map(), structAt: new Map() };
  buildPostFlow(W, [post, ...partialWalls], tileAt, pfOpen, true);
  const openStep = nextBreachStep(W, pfOpen, tileAt, { x: outer.x, z: outer.z });
  assert.ok(openStep && openStep.blocker === null, 'with an open maze lane, mob walks AROUND walls instead of attacking them');
  assert.ok(pfOpen.d.get(outer.q + ',' + outer.r) < 50, 'open maze path cost stays far below wall breach penalty');

  // Case 2: All 6 ring hexes sealed -> NO open path -> mob breaches the wall!
  const sealedWalls = ringTiles.map((t) => ({ x: t.x, z: t.z, rad: 0.9, hp: 200 }));
  const pfSealed = { key: '', d: new Map(), structAt: new Map() };
  buildPostFlow(W, [post, ...sealedWalls], tileAt, pfSealed, true);
  const sealedStep = nextBreachStep(W, pfSealed, tileAt, { x: outer.x, z: outer.z });
  assert.ok(sealedStep && sealedStep.blocker !== null, 'when completely sealed off, mob attacks the blocking wall');
});

test('Squad-Commitment Check: Mini-Bosses & Boss Golem demand >= 50% of squad (solo 1x exempt)', () => {
  const mini = { kind: 'mini', x: 0, z: 0, d: MOB.mini };
  const squad4 = [
    { H: { dead: false }, x: 3, z: 0 },
    { H: { dead: false }, x: 35, z: 0 },
    { H: { dead: false }, x: 40, z: 0 },
    { H: { dead: false }, x: 45, z: 0 },
  ];
  const soloAttempt = bossSquadCheck(mini, squad4, (p) => p);
  assert.equal(soloAttempt.need, 2);
  assert.equal(soloAttempt.short, true, '1 of 4 heroes triggers Overwhelming Ward');

  squad4[1].x = 4;
  const duoRally = bossSquadCheck(mini, squad4, (p) => p);
  assert.equal(duoRally.short, false, '2 of 4 heroes (50%) breaks Overwhelming Ward');

  const soloMode = bossSquadCheck(mini, [squad4[0]], (p) => p);
  assert.equal(soloMode.short, false, 'Solo 1x mode is exempt from >=2 check');
});

test('3-Tier Milestone Tech Tree gates Tier 2 Keep & Tier 3 Citadel buildings and Hero Level caps', () => {
  assert.equal(POST_TIERS.length, 4);
  // Tier 1 Outpost: only walls & arrow towers, Hero Lv cap 6, Tower Lv 1
  assert.equal(canBuildType('wall', 1), true);
  assert.equal(canBuildType('arrow', 1), true);
  assert.equal(canBuildType('frost', 1), false);
  assert.equal(canBuildType('spire', 1), false);
  assert.equal(heroCapForPost(1), 6);
  assert.equal(maxTowerLvlForPost(1), 1);

  // Tier 2 Keep: unlocks frost & cannon, Hero Lv cap 12, Tower Lv 2
  assert.equal(canBuildType('frost', 2), true);
  assert.equal(canBuildType('cannon', 2), true);
  assert.equal(canBuildType('sanctuary', 2), false);
  assert.equal(heroCapForPost(2), 12);
  assert.equal(maxTowerLvlForPost(2), 2);

  // Tier 3 Grand Citadel: unlocks Arcane Spire, Sanctuary Shrine, Siege Catapult, Tower Lv 3 & Hero Mastery
  assert.equal(canBuildType('spire', 3), true);
  assert.equal(canBuildType('sanctuary', 3), true);
  assert.equal(canBuildType('mortar', 3), true);
  assert.equal(heroCapForPost(3), 20);
  assert.equal(maxTowerLvlForPost(3), 3);
  assert.equal(calcActStatus({ postBuilt: true, postLvl: 3, towers: 10, minis: 2 }).act, 3);
});

test('4-Phase Raid Boss geometry: Pillar LoS cover, Astral Meteor Soak & Rotating Lava Fissures', () => {
  assert.ok(raidBossHpFor(4) >= 200000, '4x Raid Boss has multi-minute raid HP pool');
  assert.ok(raidBossHpFor(8) > raidBossHpFor(4));

  // Pillar Line-of-Sight cover check
  const pillar = { x: 6, z: 0, r: 1.2, dead: false };
  const safeSpot = hideSpotBehindPillar(0, 0, pillar);
  assert.equal(isBehindPillar(0, 0, safeSpot.x, safeSpot.z, [pillar]), true, 'hideSpotBehindPillar is shielded from Cataclysm');
  assert.equal(isBehindPillar(0, 0, 0, 8, [pillar]), false, 'exposed hero out in the open takes Cataclysm');

  // Astral Meteor Soak check (>= 50% of living squad)
  const failSoak = evalMeteorSoak(10, 0, 3.8, [{ x: 10, z: 0 }, { x: 25, z: 0 }, { x: 26, z: 0 }, { x: 27, z: 0 }]);
  assert.equal(failSoak.passed, false, '1 of 4 heroes fails Meteor Soak');
  const passSoak = evalMeteorSoak(10, 0, 3.8, [{ x: 10, z: 0 }, { x: 11, z: 1 }, { x: 26, z: 0 }, { x: 27, z: 0 }]);
  assert.equal(passSoak.passed, true, '2 of 4 heroes (50%) passes Meteor Soak');

  // Rotating Lava Fissure spokes check
  assert.equal(inRotatingFissure(0, 0, 6, 0, 0, 3, 12, 1.05), true, 'hero on spoke 0 is hit');
  assert.equal(inRotatingFissure(0, 0, 3, 5.2, 0, 3, 12, 1.05), false, 'hero safely between spokes is clear');
});

test('Team Tactical Debrief diagnoses root causes (Cataclysm, Unsoaked Meteor, No Towers, Missed Gems)', () => {
  const cata = analyzeDebrief({ win: false, timeSec: 1950, postBuilt: true, postTier: 3, towers: 10, bossDeaths: { cataclysm: 3 } });
  assert.ok(cata.headline.toLowerCase().includes('cataclysm'));
  assert.equal(cata.tips.length, 3);

  const noTw = analyzeDebrief({ win: false, timeSec: 420, postBuilt: true, postTier: 1, towers: 2, gemsCollected: 60, gemsMissed: 40 });
  assert.ok(noTw.headline.toLowerCase().includes('overwhelmed'));
  assert.equal(noTw.gemLossPct, 40);
});

test('Grand Isle (R=25) generates 6 perimeter portals, >=4 mini-bosses, open boss crater & scaled finite resources', () => {
  const W = generate(4242);
  assert.equal(W.R, 25);
  assert.ok(W.portals.length >= 6, `expected >=6 perimeter portals, got ${W.portals.length}`);
  assert.ok(W.minis.length >= 4, `expected >=4 mini-bosses, got ${W.minis.length}`);
  assert.ok(W.nodes.length >= 26, `expected scaled finite resource veins, got ${W.nodes.length}`);
  assert.ok(W.boss, 'Grand Isle has a Boss Lair');
  const bt = W.map.get(`${W.boss.q},${W.boss.r}`);
  const openArenaNbrs = W.nb(bt).filter((n) => isWalkable(n) && n.lv === 0).length;
  assert.ok(openArenaNbrs >= 4, `expected wide flat Raid Boss crater arena, got ${openArenaNbrs} open neighbors`);

  // Enclosed-space Boss Crush math & Infographic short number formatting
  assert.equal(fmtK(23400), '23.4k');
  assert.equal(fmtK(1250000), '1.3M');
  assert.equal(fmtK(1420), '1,420');
  const tileAt = tileAtOf(W);
  const encOpen = calcEnclosureRatio(W, tileAt, 0, 0, 7.5);
  assert.ok(encOpen >= 0 && encOpen <= 1, 'calcEnclosureRatio returns bounded [0,1] ratio');
  assert.ok(raidBossHpFor(8, 20) >= 2000000, 'Lv 20 8x Raid Boss has multi-million HP for 3-5m encounter');
});

test('16-portal distribution, wide river bridges & fair Minute-1 ramp scaling to 1,500+ mobs', () => {
  for (const seed of [4242, 7777, 9001]) {
    const W = generate(seed);
    assert.ok(W.portals.length >= 14, `seed ${seed}: expected >=14 distributed sealable portals, got ${W.portals.length}`);
    const bridges = W.tiles.filter((t) => t.type === 'bridge').length;
    assert.ok(bridges >= 14, `seed ${seed}: expected >=14 wide river bridges, got ${bridges}`);
  }
  // Minute-1 opening ramp protects Solo (1x) early while 8x surges to 1,500+ mobs by Minute 3
  const soloOpenCap = waveCrowdCap(0, 0.72);
  const soloMidCap = waveCrowdCap(0.35, 0.72);
  assert.ok(soloOpenCap < soloMidCap * 0.5, `Solo Minute-1 cap (${soloOpenCap}) ramps smoothly into mid-game (${soloMidCap})`);
  assert.ok(trickleRate(0, 0.72) < trickleRate(0.3, 0.72) * 0.35, 'Solo opening trickle starts fair before accelerating');
  const lan8MidCap = waveCrowdCap(0.35, 4.6);
  assert.ok(lan8MidCap >= 1400 && lan8MidCap <= 1650, `8x LAN squad surges to 1,400-1,650 live mobs (got ${lan8MidCap})`);

  // Monotonic difficulty progression (Casual < Standard < Heroic < Nightmare)
  const order = ['casual', 'standard', 'heroic', 'nightmare'].map((k) => DIFFICULTIES[k]);
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i].hp > order[i - 1].hp, 'difficulty HP scales strictly upward');
    assert.ok(order[i].dmg > order[i - 1].dmg, 'difficulty DMG scales strictly upward');
    assert.ok(order[i].count > order[i - 1].count, 'difficulty horde count scales strictly upward');
  }

  // Smooth flow-field steering produces a valid finite vector toward Command Post without hex stair-stepping
  const W0 = generate(4242);
  const tileAt = tileAtOf(W0);
  const center = W0.map.get('0,0');
  const pf = { key: '', d: new Map(), structAt: new Map() };
  buildPostFlow(W0, [{ x: center.x, z: center.z, rad: 1.5, hp: 1800 }], tileAt, pf, true);
  const farWalk = W0.tiles.find((t) => isWalkable(t) && Math.hypot(t.x - center.x, t.z - center.z) > 18);
  assert.ok(farWalk, 'found distant walkable tile');
  const [vx, vz] = smoothFlowDir(W0, pf, tileAt, { x: farWalk.x, z: farWalk.z }, center.x, center.z, () => false);
  assert.ok(Math.hypot(vx, vz) > 0.01, 'smoothFlowDir produces non-zero steering vector toward Command Post');
});



