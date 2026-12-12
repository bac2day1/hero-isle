// Phase 0 headless simulation verification: proves pure game logic modules run directly in Node.js
// with ZERO Three.js and ZERO DOM dependencies.
// Run: node --test sim.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, fromWorld, DIRS, isWalkable, hexDist, MAP_R, meadowStats, laneStats, flood } from '../sim/world-gen.js';
import { MOB, CROWD_CAP, mkH, hm, needFor, calcPressure, calcHpMul, calcDmgMul, calcHeroStats, pickMobType, waveMobCount, waveCrowdCap, trickleRate, compass, bossSquadCheck } from '../sim/combat-rules.js';
import { floodFrom, buildPostFlow, nextBreachStep, smoothFlowDir, nearestStruct, canPassTerrain } from '../sim/flow.js';
import { createGrid } from '../client/fx-spatial.js';
import { groundSpeed, heroGait } from '../client/ground-gait.js';
import { findSlamDanger, pickSmartTarget, autonomy, setAutonomyPreset, planCoopHivemind, findFogFrontier, BOT_SKILLS, setBotSkill, getBotSkill } from '../client/fx-ai.js';
import { DIFFICULTIES, pickWaveMutator, pickIslandEvent, calcAdaptiveMul, calcTeamScale } from '../sim/mutators.js';
import { POST_TIERS, canBuildType, heroCapForPost, maxTowerLvlForPost, calcActStatus } from '../sim/progression.js';
import { raidBossHpFor, isBehindPillar, hideSpotBehindPillar, inRotatingFissure, evalMeteorSoak, calcEnclosureRatio } from '../sim/raid-math.js';
import { analyzeDebrief, buildEventPhases, renderDebriefHTML, fmtK } from '../client/fx-debrief.js';
import { TUNE, TUNE_DEFAULTS, sanitizeTune, setTune, resetTune, tuneDiff, rampMul, spawnVolume, enemyHitScale } from '../sim/director.js';
import { stepWookar } from '../sim/wookar.js';

test('sidestepping Wookar after each tell avoids damage; standing in his lane takes exactly one hit', () => {
  for (const hz of [30, 144]) {
    const m = { x: 0, z: 0, hp: 100, max: 100 }, stand = { x: 0, z: 6, H: {} }, dodge = { ...stand };
    const hits = [], tells = [];
    for (let i = 0; i < hz * 18 && tells.length < 5; i++) {
      stepWookar(m, 1 / hz, dodge, [stand, dodge], p => p,
        (dx, dz, step) => { m.x += dx * step; m.z += dz * step; },
        (p, dmg) => hits.push([p === stand ? 'standing' : 'dodging', dmg]), (cue) => {
          if (!['fan', 'rush', 'keg'].includes(cue)) return;
          tells.push(cue); dodge.x = 8;
        });
      if (!m.kit.cast) dodge.x = 0;
    }
    assert.deepEqual(tells.slice(0, 4), ['fan', 'keg', 'fan', 'rush']);
    assert.deepEqual(hits, [['standing', 22], ['standing', 40], ['standing', 22], ['standing', 36]]);
  }
});

const tileAtOf = (W) => (x, z) => {
  const { q, r } = fromWorld(x, z);
  return W.map.get(q + ',' + r) || null;
};

test('footsteps cover the same ground at 30 and 144 Hz, including a mid-stride slowdown', () => {
  for (const hz of [30, 144]) {
    let rate, phase = 0;
    const clips = [], h = { c: { gaitScale: 0.5, wrap: { scale: { x: 1 }, rotation: { y: 0 } },
      play(clip, o) { clips.push(clip); rate = o.speed; }, setPlaySpeed(v) { rate = v; } } };
    for (let i = 0; i < hz; i++) {
      const dz = (i < hz / 2 ? 3 : 1.5) / hz;
      heroGait(h, 0, dz, groundSpeed(0, dz, 1 / hz)); phase += rate / hz;
    }
    assert.deepEqual(clips, ['Running_A'], 'speed changes must not restart the clip');
    assert.ok(Math.abs(phase * 3.23 * 0.5 - 2.25) < 1e-8, 'planted-foot travel matches ground displacement');
    heroGait(h, 0, 0, groundSpeed(0, 0, 1 / hz));
    assert.equal(clips.at(-1), 'Idle_A', 'blocked motion stops the gait');
    heroGait(h, 2 / hz, 0, 2); assert.equal(clips.at(-1), 'Running_Strafe_Left');
    heroGait(h, 0, -2 / hz, 2); assert.equal(clips.at(-1), 'Running_A'); assert.ok(rate < 0);
    assert.equal(groundSpeed(20, 0, 1 / hz), 0, 'a teleport is not a stride');
  }
});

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
  assert.equal(Object.keys(DIFFICULTIES).length, 5);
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
  // Tier 1 Outpost: only walls & arrow towers, Hero Lv cap 8, Tower Lv 1
  assert.equal(canBuildType('wall', 1), true);
  assert.equal(canBuildType('arrow', 1), true);
  assert.equal(canBuildType('frost', 1), false);
  assert.equal(canBuildType('spire', 1), false);
  assert.equal(heroCapForPost(1), 8);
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
  assert.equal(heroCapForPost(3), Infinity);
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
  assert.equal(analyzeDebrief({ totalKills: 5089, towerKills: 22 }).towerShare, 0.4);
  const cata = analyzeDebrief({ win: false, timeSec: 1950, postBuilt: true, postTier: 3, towers: 10, bossDeaths: { cataclysm: 3 } });
  assert.ok(cata.headline.toLowerCase().includes('cataclysm'));
  assert.equal(cata.tips.length, 3);

  const noTw = analyzeDebrief({ win: false, timeSec: 420, postBuilt: true, postTier: 1, towers: 2, gemsCollected: 60, gemsMissed: 40 });
  assert.ok(noTw.headline.toLowerCase().includes('overwhelmed'));
  assert.equal(noTw.gemLossPct, 40);
});

test('Grand Isle (MAP_R) generates distributed portals, >=6 mini-bosses, open boss crater & scaled finite resources', () => {
  const W = generate(4242);
  assert.equal(W.R, MAP_R);
  assert.ok(W.portals.length >= 6, `expected >=6 perimeter portals, got ${W.portals.length}`);
  assert.ok(W.minis.length >= 6, `expected >=6 mini-bosses, got ${W.minis.length}`);
  assert.ok(W.nodes.length >= 60, `expected scaled finite resource veins, got ${W.nodes.length}`);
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

test('2x island: raid boss far out, flat open home meadow, wide portal lanes, every portal reaches the post, fast generation', () => {
  for (const seed of [4242, 7777, 9001, 1234]) {
    const t0 = performance.now(), W = generate(seed), ms = performance.now() - t0;
    assert.equal(W.R, MAP_R);
    assert.ok(ms < 2500, `seed ${seed}: generate() took ${ms.toFixed(0)} ms`);
    assert.deepEqual(W.checks.filter((c) => !c.ok).map((c) => c.label), [], `seed ${seed}: every pacing check passes`);
    const bd = hexDist(0, 0, W.boss.q, W.boss.r);
    assert.ok(bd >= Math.ceil(0.7 * MAP_R), `seed ${seed}: raid boss only ${bd} hexes from the start`);
    assert.ok(W.portals.every((p) => hexDist(0, 0, p.q, p.r) >= Math.round(0.4 * MAP_R)), `seed ${seed}: a portal sits too close to the start`);
    const m = meadowStats(W);
    assert.ok(m.open >= 200 && m.ratio >= 0.8, `seed ${seed}: home meadow ${m.open}/${m.land} open`);
    for (const t of W.tiles) if (t.d <= W.homeR && t.type !== 'water') assert.ok(t.lv === 0 && t.type !== 'mountain' && t.type !== 'hill', `seed ${seed}: meadow hex ${t.q},${t.r} is not flat`);
    const l = laneStats(W);
    assert.ok(W.lanes.length >= 6 && l.wide >= 0.85, `seed ${seed}: ${W.lanes.length} lanes, ${(l.wide * 100).toFixed(0)}% 3+ wide`);
    for (const ln of W.lanes) {
      const [q0, r0] = ln.path[0], [q1, r1] = ln.path[ln.path.length - 1], p = W.portals[ln.portal];
      assert.ok(p.q === q0 && p.r === r0 && W.map.get(q1 + ',' + r1).d <= W.homeR, `seed ${seed}: lane ${ln.portal} runs portal -> meadow`);
    }
    const tileAt = tileAtOf(W), center = W.map.get('0,0'), pf = { key: '', d: new Map(), structAt: new Map() };
    buildPostFlow(W, [{ x: center.x, z: center.z, rad: 1.5 }], tileAt, pf, true);
    for (const p of W.portals) assert.ok(pf.d.has(p.q + ',' + p.r), `seed ${seed}: portal ${p.q},${p.r} cannot reach the post`);
  }
});
test('16-portal distribution, redundant river crossings, nearby stone & fair Minute-1 ramp scaling', () => {
  for (const seed of [9, 4242, 7777, 9001]) {
    const W = generate(seed);
    assert.ok(W.portals.length >= 14, `seed ${seed}: expected >=14 distributed sealable portals, got ${W.portals.length}`);
    const bridges = W.tiles.filter((t) => t.type === 'bridge'), reach = flood(W, 0, 0).dist;
    assert.ok(bridges.length > 1 && bridges.length <= W.rivers.length * 3.5, `seed ${seed}: ${bridges.length} crossings on ${W.rivers.length} rivers`);
    for (const b of bridges) {
      b.solid = true;
      assert.equal(flood(W, 0, 0).dist.size, reach.size - Number(reach.has(`${b.q},${b.r}`)), `seed ${seed}: losing ${b.q},${b.r} cuts off land`);
      delete b.solid;
    }
    assert.ok(W.nodes.filter(n => n.kind === 'stone' && reach.get(`${n.q},${n.r}`) <= 6).reduce((a,n)=>a+n.amount,0) >= 165, 'two short quarry routes');
  }
  // Budgeted director: the live crowd cap grows into the mid-game and stays in a readable 300-700 band by squad size
  const soloOpenCap = waveCrowdCap(0, 0.3);
  const soloMidCap = waveCrowdCap(0.35, 0.3);
  assert.ok(soloOpenCap < soloMidCap * 0.8, `Solo Minute-1 cap (${soloOpenCap}) ramps into mid-game (${soloMidCap})`);
  assert.ok(trickleRate(0, 0.3) < trickleRate(0.3, 0.3) * 0.35, 'Solo opening trickle starts fair before accelerating');
  assert.ok(soloMidCap >= 300 && soloMidCap <= 450, `solo mid-game cap in the 300s (got ${soloMidCap})`);
  const lan8MidCap = waveCrowdCap(0.35, 2.4);
  assert.ok(lan8MidCap >= 600 && lan8MidCap <= 800, `8x squad mid-game cap 600-800 live mobs (got ${lan8MidCap})`);

  // Monotonic difficulty progression (Cupcake < Casual < Standard < Heroic < Nightmare)
  const order = ['cupcake', 'casual', 'standard', 'heroic', 'nightmare'].map((k) => DIFFICULTIES[k]);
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




test('director: opening ramp is a trickle at 0:00, noticeable by 3:00 and full power at 5:00 (1:00 in 3-min runs)', () => {
  const r = [0, 60, 180, 300, 400].map((t) => rampMul(t, 1200));
  for (let i = 1; i < r.length; i++) assert.ok(r[i] >= r[i - 1], 'ramp never dips');
  assert.ok(r[0] > 0.1 && r[0] < 0.25, `opening trickle, got ${r[0]}`);
  assert.ok(r[1] < 0.3, `minute 1 still light, got ${r[1]}`);
  assert.ok(r[2] > 0.4 && r[2] < 0.7, `minute 3 noticeable, got ${r[2]}`);
  assert.equal(r[3], 1); assert.equal(r[4], 1);
  assert.equal(rampMul(60, 180), 1, '3-min mode peaks at 1:00');
  assert.equal(rampMul(0, 1200, { ...TUNE_DEFAULTS, rampSec: 0 }), 1, 'rampSec 0 disables the ramp');
  assert.equal(spawnVolume(400, 1200, { ...TUNE_DEFAULTS, spawnMul: 2 }), 2);
});

test('enemy hits ease into the full horde on lower tiers; Nightmare keeps its original hits', () => {
  for (const tier of Object.values(DIFFICULTIES)) {
    const full = tier.dmg * (tier.id === 'nightmare' ? 1 : 0.92);
    for (const [len, ramp] of [[2400, 300], [180, 60]]) {
      assert.equal(enemyHitScale(tier, ramp / 2, len), tier.dmg);
      assert.ok(Math.abs(enemyHitScale(tier, ramp * 0.75, len) - (tier.dmg + full) / 2) < 1e-10);
      assert.equal(enemyHitScale(tier, ramp, len), full);
      assert.equal(enemyHitScale(tier, len, len), full);
    }
    assert.equal(enemyHitScale(tier, 0, 2400, { rampSec: 0 }), full);
  }
});

test('director: sanitizeTune clamps and rejects junk (safe for untrusted network input)', () => {
  const junk = JSON.parse('{"__proto__":{"polluted":1},"spawnMul":99,"mobHp":"2","mobDmg":null,"heroDmg":NaN,"godMode":"yes","paused":true,"evil":5,"rampSec":-3}'.replace('NaN', '"NaN"'));
  const clean = sanitizeTune(junk);
  assert.deepEqual(clean, { spawnMul: 3, paused: true, rampSec: 0 });
  assert.equal({}.polluted, undefined, 'no prototype pollution');
  assert.deepEqual(sanitizeTune([1, 2]), {});
  assert.deepEqual(sanitizeTune(null), {});
  assert.deepEqual(sanitizeTune({ xpMul: Infinity }), {});
  setTune({ mobHp: 1.5, bogus: 1 });
  assert.deepEqual(tuneDiff(), { mobHp: 1.5 });
  resetTune();
  assert.deepEqual(TUNE, TUNE_DEFAULTS);
});

test('Cupcake difficulty is roughly half-strength Standard: fewer, softer, slightly squishier foes & more XP', () => {
  const c = DIFFICULTIES.cupcake, s = DIFFICULTIES.standard, ca = DIFFICULTIES.casual;
  assert.ok(c && c.ico && c.label === 'Cupcake' && c.tip);
  assert.ok(c.count < s.count * 0.75 && c.count < ca.count, 'clearly fewer foes than Standard (but enough for some tension)');
  assert.ok((c.vol ?? 1) < 0.8, 'trickle & crowd cap are trimmed too');
  assert.ok(c.dmg <= s.dmg * 0.5 && c.dmg < ca.dmg, 'hits much softer');
  assert.ok(c.hp < s.hp && c.hp < ca.hp, 'somewhat lower HP');
  assert.ok(c.xp > ca.xp, 'slightly more XP');
});

// ---------------------------------------------------------------- balance pass: budgeted director, lanes, aggro, roles, parity
import { laneCountFor, pickLanes, mobEngagesHero, AGGRO, directorBudget, firstWaveAt, waveGapFor as waveGapFor2, BUILD_WINDOW } from '../sim/combat-rules.js';
import { autoRolesFor } from '../client/fx-ai.js';
import { POST_HP, POST_REGEN } from '../sim/progression.js';

test('balance: team scale is linear per hero and team level no longer inflates mob HP', () => {
  const sq = (n, ai = false) => Array.from({ length: n }, () => ({ ai }));
  assert.deepEqual([1, 2, 4, 8].map((n) => calcTeamScale(sq(n))), [0.3, 0.6, 1.2, 2.4]);
  assert.equal(calcHpMul({ prog: 0.2, lvl: 1, pressure: 1 }), calcHpMul({ prog: 0.2, lvl: 12, pressure: 1 }));
  // the director budget grows with pressure (big squads' hero AoE scales with crowd density) and solo still gets a real fight
  const b = [0.3, 0.6, 1.2, 2.4].map(directorBudget);
  assert.ok(b[0] > 0.7 && b.every((v, i) => i === 0 || v > b[i - 1]) && b[3] <= 6.4, `budget ${b}`);
});

test('balance: waves are spaced spikes with a build window; first wave at 1:00 on the long island', () => {
  assert.equal(firstWaveAt(2400), 60);
  assert.equal(waveGapFor2(2400), 40);
  assert.ok(BUILD_WINDOW >= 10 && BUILD_WINDOW < waveGapFor2(2400) / 2);
  assert.ok(waveMobCount(1, 1.2) >= 25 && waveMobCount(1, 1.2) <= 90, `4x wave 1 ${waveMobCount(1, 1.2)}`);
  assert.ok(waveCrowdCap(1, 2.4) <= 800, 'the live crowd stays bounded however big late waves get');
});

test('balance: persistent lanes grow +1 every 2 waves (cap 6), keep their portals and lose sealed ones', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9, 20].map((n) => laneCountFor(n)), [2, 2, 3, 3, 4, 6, 6]);
  assert.equal(laneCountFor(5, 2), 2, 'each sealed lane portal removes a lane for good');
  assert.deepEqual([1, 3, 4, 7, 10, 20].map((n) => laneCountFor(n, 0, 1)), [2, 2, 3, 4, 4, 4], 'solo: a lane every 3 waves, never more than 4');
  assert.equal(laneCountFor(20, 0, 2), 5, 'a duo tops out at 5 lanes');
  const P = [10, 4, 7, 2, 30].map((d, i) => ({ id: i, d }));
  const by = (p) => p.d;
  const w1 = pickLanes(P, [], 2, by);
  assert.deepEqual(w1.map((p) => p.d), [2, 4], 'nearest portals first');
  const w3 = pickLanes(P, w1, 3, by);
  assert.deepEqual(w3.map((p) => p.d), [2, 4, 7], 'old lanes persist, the next nearest joins');
  const open = P.filter((p) => p.d !== 4);
  assert.deepEqual(pickLanes(open, w3, 2, by).map((p) => p.d), [2, 7], 'a sealed portal drops out');
});

test('balance: mobs engage heroes in their path, turn on attackers, leash back; elites stay on the post', () => {
  assert.equal(mobEngagesHero({ dh: 5.5 }), true);
  assert.equal(mobEngagesHero({ dh: 7 }), false);
  assert.equal(mobEngagesHero({ dh: 7.5, nearPost: true }), true);
  assert.equal(mobEngagesHero({ dh: 9.5, tauntD: 9.5, tauntAgo: 1.5 }), true, 'the hero that hit it within 2 s');
  assert.equal(mobEngagesHero({ dh: 9.5, tauntD: 9.5, tauntAgo: 2.5 }), false);
  assert.equal(mobEngagesHero({ dh: 11.5, engaged: true }), true, 'keeps chasing until the leash');
  assert.equal(mobEngagesHero({ dh: AGGRO.leash + 0.5, engaged: true }), false);
  assert.equal(mobEngagesHero({ elite: true, dh: 5, nearPost: true }), false);
  assert.equal(mobEngagesHero({ elite: true, dh: 3.5 }), true);
  assert.equal(mobEngagesHero({ dh: 1, tauntD: 1, tauntAgo: 0.5, pdPost: 1.5 }), false, 'a mob at the post wall hits the post');
});

test('balance: landing role call by squad size (1x B · 2x B+H · 4x B,H,H,G · 8x B,B,H,H,H,H,G,G)', () => {
  const sq = (n) => Array.from({ length: n }, (_, i) => ({ ai: i > 0, file: ['Knight.glb', 'Ranger.glb', 'Paladin.glb', 'Mage.glb'][i % 4] }));
  const count = (m) => { const c = {}; for (const r of m.values()) c[r] = (c[r] || 0) + 1; return c; };
  const one = sq(1); assert.equal(autoRolesFor(one).get(one[0]), 'build');
  const two = sq(2), r2 = autoRolesFor(two); assert.equal(r2.get(two[0]), 'build'); assert.equal(r2.get(two[1]), 'hold');
  assert.deepEqual(count(autoRolesFor(sq(4))), { build: 1, hold: 2, gather: 1 });
  assert.deepEqual(count(autoRolesFor(sq(8))), { build: 2, hold: 4, gather: 2 });
});

test('opening squad splits around two humans, then reprioritizes a marked site and a fight', () => {
  const hero = (ai, x, z) => ({ ai, H: { hp: 100, max: 100 }, ent: { x, z } });
  const builder = hero(false, 0, 0), looter = hero(false, 4, 0);
  Object.assign(looter.ent, { moving: true, ry: Math.PI / 2 });
  const players = [builder, looter, hero(true, 0, 3), hero(true, -3, 0), hero(true, 0, -3)];
  const free = { x: -8, z: 0 }, claimed = { x: 11, z: 0 }, hidden = { x: 22, z: 0 };
  const node = (kind, x, z) => ({ t: { x, z }, node: { kind, amount: 40 } });
  const wood = node('wood', 0, 1), stone = node('stone', 0, 8);
  const ctx = { W: generate(4242), players, posOf: (p) => p.ent, isKnown: (x, z) => Math.hypot(x, z) < 14,
    structs: [], live: [], awakeM: () => true, chests: [claimed, hidden, free], nodes: [wood, stone], scoutOk: false };
  const orders = [...planCoopHivemind(ctx).values()];
  assert.deepEqual(orders.filter((o) => o.kind === 'chest').map((o) => o.target), [free]);
  const scouts = orders.filter((o) => o.kind === 'scout');
  assert.equal(scouts.length, 2, 'no harvesting before there is a delivery site');
  assert.ok(Math.hypot(scouts[0].x - scouts[1].x, scouts[0].z - scouts[1].z) > 6, 'scouts cover different ground');

  builder.H.hp = 35;
  const active = [...planCoopHivemind({ ...ctx, openingSite: builder.ent, needKinds: ['wood', 'stone'],
    live: [{ x: 0, z: -2, hp: 20 }] }).values()];
  assert.deepEqual(active.map((o) => o.kind).sort(), ['chest', 'defend', 'gather']);
  assert.equal(active.find((o) => o.kind === 'gather').node, stone, 'leave the deposit beside the human alone');
  assert.equal(active.find((o) => o.kind === 'defend').x, builder.ent.x);

  const escort = planCoopHivemind({ ...ctx, squadMode: 'rally' });
  assert.ok([...escort.values()].every((o) => o.kind === 'escort'), 'explicit orders beat autonomous opening jobs');
});

test('balance: after the Post is built, co-op bots hold lanes until the scout gate opens', () => {
  const mk = (slot) => ({ ai: true, slot, H: { dead: false, hp: 100, max: 100 }, ent: { x: slot, z: 0, file: 'Ranger.glb' } });
  const players = [{ ai: false, H: { dead: false, hp: 100, max: 100 }, ent: { x: 0, z: 0 } }, mk(1), mk(2), mk(3)];
  const W = generate(4242);
  const base = { players, live: [], structs: [{ x: 0, z: 0, rad: 1.5, hp: 2400, max: 2400 }], nodes: [], sites: [], chests: [], W, posOf: (P) => P.ent, awakeM: () => true, isKnown: (x, z) => Math.hypot(x, z) < 12 };
  const gated = planCoopHivemind({ ...base, scoutOk: false, holdSpot: (P) => ({ x: 10 + P.slot, z: 0, label: 'Holding E lane' }) });
  assert.ok([...gated.values()].every((o) => o.kind !== 'scout'), 'no scouting before CP + 120 s');
  assert.ok([...gated.values()].some((o) => o.kind === 'anchor' && o.label === 'Holding E lane'), 'idle bots hold their lane instead');
});

test('balance: Command Post HP & regen constants are shared (client fx-economy and server read progression.js)', () => {
  assert.equal(POST_HP, 2400);
  assert.ok(POST_REGEN.calmSec === 10 && POST_REGEN.pctPerSec === 0.005);
});

import { waveSpec, isSiegeWave, laneLabels, MERCY, mercyArmed } from '../sim/combat-rules.js';
import { postRegenPct, capPostHit } from '../sim/progression.js';

test('round 2: readable spikes (warlords by lane, telegraphed siege waves), unique lane labels, build-window repair', () => {
  assert.equal(waveSpec(3).lords, 0);
  assert.equal(waveSpec(4, 0.3).lords, 1);
  assert.equal(waveSpec(8, 0.3).lords, 1, 'small squads never face a double warlord');
  assert.equal(waveSpec(8, 1.2).lords, 2);
  assert.equal(waveSpec(12, 2.4).lords, 3);
  assert.ok(isSiegeWave(5) && isSiegeWave(10) && !isSiegeWave(4));
  const s = waveSpec(10, 1.2); assert.ok(s.siege && s.forceMutator && s.countMul > 1 && s.rateMul > 1);
  const forced = Array.from({ length: 40 }, () => pickWaveMutator(5, '', Math.random, true));
  assert.ok(forced.every((m) => m && m.id !== 'swarm'), 'a siege always gets a mutator, never Swarm on top');
  const P = ['a', 'b', 'c', 'd'], cmp = { a: 'W', b: 'E', c: 'W', d: 'W' };
  assert.deepEqual([...laneLabels(P, (p) => cmp[p]).values()], ['W', 'E', 'W2', 'W3']);
  assert.equal(postRegenPct(4, true), 0.015, 'build window patches the post up fast');
  assert.equal(postRegenPct(4, false), 0);
  assert.equal(postRegenPct(11, false), 0.005);
  assert.ok(MERCY.below > 0.3 && MERCY.below < 0.5);
  assert.equal(mercyArmed(6, null, 0.9), true);
  assert.equal(mercyArmed(6, null, 0.35), false, 'parking the post below 40% never earns halved waves');
  assert.equal(mercyArmed(7, 6, 0.9), false, 'at most once every 3 waves');
  assert.equal(mercyArmed(9, 6, 0.9), true);
  const cp = {}; let lost = 0; for (let i = 0; i < 10; i++) lost += capPostHit(cp, 500, i * 0.1, 2400);
  assert.equal(lost, 60, 'a flood at the post costs at most 2.5%/s');
});

import { pickSmartTarget as pickST, findNearbyGem as findGem } from '../client/fx-ai.js';
test('round 4: bots on an economy job only defend themselves and skip XP-gem detours', () => {
  const l = { x: 0, z: 0 }, mob = { x: 6, z: 0, rad: 0.3, hp: 10, max: 10, d: {}, state: 'chase' };
  const P = { brain: { task: 'harvest' }, H: {} };
  assert.equal(pickST(P, l, [mob], [], [P], l, 12, true, (q) => q, () => true), null, 'a gatherer ignores a fight 6 u away');
  assert.equal(findGem(l, [{ x: 5, z: 0, st: 1, val: 1, t: 0 }], 18), null, 'and does not wander off for a gem');
  const F = { brain: { task: 'anchor' }, H: {} }, l2 = { x: 0, z: 0 };
  assert.equal(pickST(F, l2, [mob], [], [F], l2, 12, true, (q) => q, () => true), mob, 'a defender still engages');
  assert.ok(findGem(l2, [{ x: 5, z: 0, st: 1, val: 1, t: 0 }], 18));
});

import { MID_RING, tileIndex, tileAtFast } from '../sim/world-gen.js';
import { scoutHint, scoutBand } from '../sim/scout-hint.js';
test('round 5: one silver + one gold in the reachable mid ring on every island; honest scout hint names the ring', () => {
  for (const seed of [1234, 2024, 4242]) {
    const W = generate(seed, { R: MAP_R });
    const lo = MID_RING[0](MAP_R) - 2, hi = MID_RING[1](MAP_R) + 2;
    for (const k of ['silver', 'gold']) assert.ok(W.nodes.some((n) => n.kind === k && hexDist(0, 0, n.q, n.r) >= lo && hexDist(0, 0, n.q, n.r) <= hi), `seed ${seed}: ${k} in the mid ring`);
  }
  const W = generate(4242, { R: MAP_R });
  const h = scoutHint({ W, kind: 'silver', isKnown: (x, z) => Math.hypot(x, z) < 20 });
  assert.ok(h && /^Find Silver — scout the mid ring (N|NE|E|SE|S|SW|W|NW)$/.test(h.text), h?.text);
  assert.equal(scoutBand('gold', MAP_R).ring, 'mid ring');
  const idx = tileIndex(W);
  for (let i = 0; i < 500; i++) { const x = Math.sin(i) * 70, z = Math.cos(i * 1.7) * 70, { q, r } = fromWorld(x, z); assert.equal(tileAtFast(idx, x, z), W.map.get(q + ',' + r) || null); }
});

import { bossReadyRule } from '../sim/progression.js';
import { goalNeeds } from '../client/fx-ai.js';
test('final: boss readiness rule, goal needs and the meadow wood guarantee', () => {
  assert.equal(bossReadyRule({ postLvl: 3, teamLvl: 12, t3Towers: 2 }).ready, false, 'Lv-12 heroes are not boss-ready');
  assert.match(bossReadyRule({ postLvl: 3, teamLvl: 12, t3Towers: 1 }).need, /Lv 15.*1 more Citadel tower/);
  assert.equal(bossReadyRule({ postLvl: 3, teamLvl: 15, t3Towers: 2 }).ready, true);
  const bd = (towers, up) => ({ list: () => Array.from({ length: towers }, () => ({ type: 'arrow' })), postUp: () => up, TYPES: { arrow: { cost: { wood: 6, stone: 4 } } } });
  const keep = { cost: { wood: 24, stone: 24, copper: 8, iron: 6 } };
  assert.deepEqual(goalNeeds({ stock: { wood: 2, stone: 9 } }, bd(2, keep)), ['wood'], 'before the tower floor: the next arrow tower');
  const n = goalNeeds({ stock: { wood: 30, stone: 20, copper: 0, iron: 6 } }, bd(5, keep));
  assert.equal(n[0], 'copper'); assert.ok(n.includes('stone') && !n.includes('wood') && !n.includes('iron'), n.join());
  for (const seed of [1234, 2024, 4242]) {
    const W = generate(seed, { R: MAP_R });
    assert.ok(W.nodes.filter((x) => x.kind === 'wood' && hexDist(0, 0, x.q, x.r) <= W.homeR + 1).length >= 2, `seed ${seed}: two wood groves at the meadow`);
  }
});

import { postUpCost, postUpScale } from '../sim/progression.js';
test('postUpCost: Command Post tier costs scale with the squad (1.0 / 1.4 / 1.75 / 2.2, interpolated, whole units)', () => {
  assert.deepEqual(postUpCost(2, 1), POST_TIERS[2].cost, 'solo pays the base Keep cost');
  assert.deepEqual(postUpCost(3, 1), { stone: 38, iron: 18, silver: 10, gold: 8 }, 'solo is not Citadel-gated, so it pays x1.25 for the Citadel');
  assert.deepEqual(postUpCost(3, 2), { stone: 42, iron: 20, silver: 11, gold: 8 }, 'gated squads pay only the squad scale (duo x1.4)');
  assert.deepEqual(postUpCost(3, 4), { stone: 53, iron: 25, silver: 14, gold: 11 }, '4 heroes: Citadel x1.75 (base stone 30)');
  assert.deepEqual(postUpCost(2, 8), { wood: 53, stone: 53, copper: 18, iron: 13 }, '8 heroes: Keep x2.2');
  assert.ok(Math.abs(postUpScale(3) - 1.575) < 1e-9 && Math.abs(postUpScale(6) - 1.975) < 1e-9, 'linear between the anchors');
  assert.equal(postUpScale(0), 1); assert.equal(postUpScale(12), 2.2);
  assert.equal(postUpCost(1, 4), null); assert.equal(postUpCost(4, 4), null);
});

import { citadelGate } from '../sim/progression.js';
test('citadelGate: squads need one Lv 2 tower per active lane (3..5) and the Keep held into wave 12; solo is not gated', () => {
  assert.equal(citadelGate({ teamSize: 1, lv2Towers: 0, lanes: 4, wave: 3 }).ok, true);
  const g = citadelGate({ teamSize: 4, lv2Towers: 3, lanes: 5, wave: 14 });
  assert.equal(g.ok, false); assert.equal(g.need, 2); assert.equal(g.text, 'Upgrade 2 more towers to Lv 2 to unlock the Citadel');
  assert.equal(citadelGate({ teamSize: 4, lv2Towers: 2, lanes: 1, wave: 14 }).need, 1, 'at least 3');
  assert.equal(citadelGate({ teamSize: 4, lv2Towers: 5, lanes: 7, wave: 14 }).ok, true, 'at most 5');
  const w = citadelGate({ teamSize: 4, lv2Towers: 4, lanes: 4, wave: 7 });
  assert.equal(w.ok, false); assert.equal(w.waveLeft, 5); assert.match(w.text, /through wave 11.*wave 7 now/);
  assert.equal(citadelGate({ teamSize: 4, lv2Towers: 4, lanes: 4, wave: 12 }).ok, true);
});

test('Citadel preview exposes both milestones even when neither or only one is met', () => {
  const gate = (wave, lv2Towers, teamSize = 4) => citadelGate({ teamSize, lanes: 4, lv2Towers, wave });
  assert.match(gate(7, 1).progress, /towers \(not walls\): 1\/4.*wave 12: 7\/12/i);
  assert.match(gate(7, 1).text, /3 more towers.*through wave 11/);
  assert.match(gate(7, 4).progress, /4\/4.*7\/12/);
  assert.match(gate(13, 1).progress, /1\/4.*12\/12/);
  assert.equal(gate(7, 0, 1).progress, '');
});

import { watchGatherer, GATHER_STALL_SEC } from '../client/fx-ai.js';
test('watchGatherer: no delivery for 45 s drops the deposit for a minute; a delivery or a load in hand resets the clock', () => {
  const node = { node: { kind: 'stone' } }, B = { bl: new Map(), node };
  const P = { brain: B };
  for (let t = 0; t < GATHER_STALL_SEC; t += 0.5) assert.equal(watchGatherer(P, t, 'stone'), false);
  assert.equal(watchGatherer(P, GATHER_STALL_SEC + 0.5, 'stone'), true);
  assert.ok(B.bl.get(node) > GATHER_STALL_SEC + 50 && B.node === null, 'the stalled deposit is blacklisted');
  B.node = node; B.lastDel = 60;
  for (let t = 46; t < 100; t += 0.5) assert.equal(watchGatherer(P, t, 'stone'), false, 'delivered at 60 s: not stalled before 105 s');
  B.carry = { kind: 'stone', n: 6 }; assert.equal(watchGatherer(P, 120, 'stone'), false, 'carrying a load home');
});

test('debrief breaks matches into actual event-driven phases (I–VII) instead of time buckets', () => {
  // Early defeat before Command Post: only Phase I. Survival
  const early = buildEventPhases({ timeSec: 150, milestones: {} });
  assert.deepEqual(early.map((p) => p.label), ['I. Survival']);
  assert.deepEqual([early[0].startT, early[0].endT], [0, 150]);

  // Mid-run loss at T2 Keep: only Phases I, II, III
  const mid = buildEventPhases({ timeSec: 720, milestones: { postBuilt: 85, postTier2: 410 } });
  assert.deepEqual(mid.map((p) => p.label), ['I. Survival', 'II. Command Post T1', 'III. CP T2']);
  assert.deepEqual(mid.map((p) => [p.startT, p.endT]), [[0, 85], [85, 410], [410, 720]]);

  // Full clear + Post-Extraction Survival: all 7 phases in exact event order
  const fullSummary = {
    win: true, timeSec: 2300, postBuilt: true, postTier: 3, lvl: 22, totalKills: 1800, towerKills: 900,
    heroes: [{ name: 'Aria · Knight', dmg: 120000, heals: 10000, kills: 900, taken: 8000 }],
    milestones: { postBuilt: 95, postTier2: 520, postTier3: 1180, bossEngage: 1550, bossDead: 1820, extractStart: 1850, extractEnd: 1920, postExtract: 1920 },
  };
  const full = buildEventPhases(fullSummary);
  assert.deepEqual(full.map((p) => p.label), [
    'I. Survival', 'II. Command Post T1', 'III. CP T2', 'IV. CP T3',
    'V. Raid Boss', 'VI. Extraction', 'VII. Post-Extraction / Survival',
  ]);
  assert.deepEqual([full[4].startT, full[4].endT], [1550, 1820], 'Raid Boss phase spans engage to defeat');
  assert.deepEqual([full[5].startT, full[5].endT], [1820, 1920], 'Extraction phase spans post-boss extraction to beam');
  assert.deepEqual([full[6].startT, full[6].endT], [1920, 2300], 'Post-Extraction phase spans beam to match end');

  const html = renderDebriefHTML(fullSummary);
  assert.ok(html.includes('VII. Post-Extraction / Survival'), 'rendered report shows event phase breakdown');
  assert.ok(!/EARLY \(0–/.test(html), 'time-based EARLY/MID/LATE bands are completely removed');
});
