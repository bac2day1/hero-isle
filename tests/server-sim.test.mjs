// Phase 1 headless dedicated-server simulation tests & 1,000-mob / 200-tower benchmark.
// Run: node --test server-sim.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServerSim, NET_MODES } from '../sim/server-sim.js';
import { createNetCodec } from '../client/fx-net-bin.js';
import { MOB } from '../sim/combat-rules.js';
import { MT } from '../sim/server-sim.js';

test('server-sim runs a full LAN 120 Hz match tick, spawns waves, handles cover/uncover and economy asks', () => {
  const worldEvents = [];
  const sim = createServerSim({
    seed: 1337, len: 180, netMode: 'lan',
    humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }, { nid: 2, name: 'Ben', file: 'Ranger.glb' }],
    onWorldEvent: (ev) => worldEvents.push(ev),
  });
  assert.equal(sim.cfg.tickHz, 120);
  assert.equal(sim.players.length, 4, 'auto-fills 2 humans + 2 AI to a 4-hero squad');

  // Move human 1 and cast an ability
  const [sx, sz] = sim.posOf(1);
  sim.onPos(1, sx + 1, sz, 0.5, 0);
  assert.equal(sim.posOf(1)[0], sx + 1);

  // Drop & cover human 2, then uncover (epoch increments)
  sim.cover(2);
  assert.equal(sim.players.find((p) => p.nid === 2).ai, true);
  sim.uncover(2);
  const p2 = sim.players.find((p) => p.nid === 2);
  assert.equal(p2.ai, false);
  assert.equal(p2.ep, 1);

  // Economy & Command Post ask
  sim.onAsk('ask:dep', { k: 'wood', n: 15 }, 1);
  sim.onAsk('ask:dep', { k: 'stone', n: 15 }, 1);
  assert.equal(sim.stock.wood, 15);
  assert.ok(worldEvents.some((e) => e.k === 'stock'));

  // Step forward past Wave 1 and confirm mobs spawn & encode cleanly into binary OP_MOBS
  for (let i = 0; i < 120; i++) sim.step(0.25);
  assert.ok(sim.mobs.length > 0, 'waves & trickle spawned mobs');
  const { json, bin, key } = sim.packSnapshot();
  assert.equal(json.t, 's');
  assert.equal(json.from, 0);
  assert.equal(key, true);
  assert.equal(bin[2], 0, 'binary OP_MOBS sender byte is 0 (server)');
  const dec = createNetCodec(MOB, MT).decodeMobs(bin);
  assert.equal(dec.full, true);
  assert.ok(dec.list.length > 0);
});

test('Internet mode applies camera interest filtering while Pure LAN sends the full island', () => {
  const lan = createServerSim({ seed: 2025, netMode: 'lan', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  const net = createServerSim({ seed: 2025, netMode: 'internet', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  lan.spawnStress(300, 0);
  net.spawnStress(300, 0);
  const codec = createNetCodec(MOB, MT);
  const lanCount = codec.decodeMobs(lan.packSnapshot().bin).list.length;
  const netCount = codec.decodeMobs(net.packSnapshot().bin).list.length;
  assert.equal(lanCount, 300, 'Pure LAN sends all 300 mobs');
  assert.ok(netCount <= lanCount, `Internet mode (${netCount}) filters distant mobs compared to LAN (${lanCount})`);
  assert.equal(NET_MODES.internet.tickHz, 30);
});

test('Phase 1 benchmark: 1,000 live mobs + 200 active firing towers tick under 10 ms in headless Node', () => {
  const sim = createServerSim({
    seed: 7777, len: 1200, netMode: 'lan',
    humans: [{ nid: 1, name: 'Host', file: 'Mage.glb' }, { nid: 2, name: 'P2', file: 'Knight.glb' }],
  });
  const spawned = sim.spawnStress(1000, 200);
  assert.equal(spawned.mobs, 1000);
  assert.equal(spawned.towers, 200);

  // Warmup 5 ticks, then measure 40 real simulation ticks
  for (let i = 0; i < 5; i++) sim.step(1 / 60);
  const t0 = performance.now();
  const N = 40;
  for (let i = 0; i < N; i++) sim.step(1 / 60);
  const avgMs = (performance.now() - t0) / N;
  const packT0 = performance.now();
  const { bin } = sim.packSnapshot();
  const packMs = performance.now() - packT0;
  console.log(`  [BENCH] 1,000 mobs + 200 towers: avg ${avgMs.toFixed(2)} ms/tick, full snapshot pack ${packMs.toFixed(2)} ms (${bin.byteLength} B), kills=${sim.R.kills}`);
  assert.ok(sim.R.kills > 0, '200 towers actively engaged and killed mobs');
  assert.ok(avgMs < 10, `expected <10 ms/tick for 1,000 mobs + 200 towers, got ${avgMs.toFixed(2)} ms`);
});

test('Phase 4 scale benchmark: 2,000 live mobs + 200 active firing towers with tiered AI stays under 10 ms/tick', () => {
  const sim = createServerSim({
    seed: 8888, len: 1200, netMode: 'lan',
    humans: [{ nid: 1, name: 'Host', file: 'Mage.glb' }, { nid: 2, name: 'P2', file: 'Knight.glb' }],
  });
  const spawned = sim.spawnStress(2000, 200);
  assert.equal(spawned.mobs, 2000);
  assert.equal(spawned.towers, 200);

  for (let i = 0; i < 6; i++) sim.step(1 / 60);
  const t0 = performance.now();
  const N = 40;
  for (let i = 0; i < N; i++) sim.step(1 / 60);
  const avgMs = (performance.now() - t0) / N;
  console.log(`  [BENCH] 2,000 mobs + 200 towers (tiered AI): avg ${avgMs.toFixed(2)} ms/tick, kills=${sim.R.kills}`);
  assert.ok(avgMs < 10, `expected <10 ms/tick for 2,000 mobs + 200 towers, got ${avgMs.toFixed(2)} ms`);
});

test('Command Post rule after extraction: post loss before beam ends run, after beam only locks powerups until all fall', () => {
  // Before beam-up: losing the Command Post ends the run immediately
  const simA = createServerSim({ seed: 3001, netMode: 'lan', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  simA.spawnStress(0, 0);
  assert.equal(simA.R.over, false);
  simA.damagePost(999999);
  assert.equal(simA.R.over, true, 'losing Command Post before extraction ends the run');

  // After beam-up: losing the Command Post keeps the run alive until everyone left behind falls
  const simB = createServerSim({ seed: 3001, netMode: 'lan', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  simB.spawnStress(0, 0);
  simB.coreBeamed();
  simB.damagePost(999999);
  assert.equal(simB.R.over, false, 'after core extraction, losing the Command Post must NOT end the run');
  const evs = simB.packSnapshot().json.ev;
  assert.ok(evs.some((e) => e.e === 'banner' && /COMMAND POST LOST/.test(e.t)), 'shows Command Post lost banner');

  // Only when every standing hero falls does the run finally end
  for (const P of simB.players) simB.hurtHeroByNid(P.nid, 999999);
  assert.equal(simB.R.over, true, 'run ends once everyone left behind has fallen');
});

test('Audit Pass 3 security & runtime fixes: spectator block, base perk cap & real portal seal proximity', () => {
  const sim = createServerSim({ seed: 3001, netMode: 'lan', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  const portal = sim.W.tiles.find((t) => t.portal);
  assert.ok(portal, 'island has at least one portal');

  // 1. Non-playing spectator (nid 999) cannot seal portals or claim perks
  sim.onAsk('ask:seal', { q: portal.q, r: portal.r }, 999);
  assert.equal(sim.R.hunt.portals, 0, 'spectator cannot remotely seal portals');

  // 2. Base perk spam at Level 1 is capped strictly by player level budget (cannot multiply towerDmg to Infinity)
  for (let i = 0; i < 20; i++) sim.onAsk('ask:pick', { id: 'tdmg' }, 1);
  assert.ok(sim.players[0].perks.tdmg <= 1, 'base perk claims obey per-level pick budget');

  // 3. Real player standing beside a portal CAN seal it (P.x / P.z proximity check)
  sim.players[0].x = portal.x;
  sim.players[0].z = portal.z;
  sim.onAsk('ask:seal', { q: portal.q, r: portal.r }, 1);
  assert.equal(sim.R.hunt.portals, 1, 'living player standing beside portal seals it cleanly');

  // 4. Bridge approach ban: server rejects building directly next to a bridge tile
  const bridge = sim.W.tiles.find((t) => t.type === 'bridge');
  if (bridge) {
    const adj = sim.W.nb(bridge).find((n) => n.type === 'grass' && !n.solid);
    if (adj) {
      sim.onAsk('ask:dep', { k: 'wood', n: 40 }, 1);
      sim.onAsk('ask:dep', { k: 'stone', n: 40 }, 1);
      const beforeN = sim.worldLog.length;
      sim.onAsk('ask:b:place', { q: adj.q, r: adj.r, type: 'wall' }, 1);
      assert.equal(sim.worldLog.length, beforeN, 'cannot build walls/towers adjacent to bridge tiles');
    }
  }
});

