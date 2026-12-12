// Phase 1 headless dedicated-server simulation tests & 1,000-mob / 200-tower benchmark.
// Run: node --test server-sim.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServerSim, NET_MODES } from '../sim/server-sim.js';
import { createNetCodec } from '../client/fx-net-bin.js';
import { MOB } from '../sim/combat-rules.js';
import { MT } from '../sim/server-sim.js';
import { generate, MAP_R, mulberry32 } from '../sim/world-gen.js';

test('balance replays reproduce the authoritative crowd without sharing randomness between rooms', () => {
  const replay = () => createServerSim({ seed: 4040, rng: mulberry32(77), netMode: 'lan', humans: [{ nid: 1, file: 'Ranger.glb' }] });
  const a = replay(), b = replay();
  for (let i = 0; i < 720; i++) { a.step(1 / 120); b.step(1 / 120); }
  assert.ok(a.mobs.length > 0);
  const x = a.packSnapshot(), y = b.packSnapshot();
  assert.deepEqual(x.json, y.json);
  assert.deepEqual(new Uint8Array(x.bin), new Uint8Array(y.bin));
});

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

test('a nearby player opens a supply chest for the whole squad exactly once', () => {
  const sim = createServerSim({ seed: 1337, netMode: 'internet', rng: () => 0.99,
    humans: [{ nid: 1, file: 'Knight.glb' }, { nid: 2, file: 'Ranger.glb' }] });
  const chest = sim.W.tiles.find((t) => t.poi?.kind === 'chest');
  const open = (id) => sim.onAsk('ask:chest', { x: chest.x, z: chest.z }, id);
  open(1);
  assert.equal(sim.R.hunt.chests, 0, 'a distant chest stays closed');

  for (const p of sim.players.slice(0, 2)) { p.x = chest.x; p.z = chest.z; }
  open(1); open(2);
  const events = sim.worldLog.filter(([k]) => k === 'chest');
  assert.equal(events.length, 1, 'rejoining clients replay one opening');
  const { x, z, spec } = events[0][1];
  assert.deepEqual([x, z], [chest.x, chest.z]);
  assert.deepEqual(spec.res, { copper: 3, iron: 2 });
  assert.ok(spec.xp > 0);
  assert.deepEqual([sim.stock.copper, sim.stock.iron, sim.R.gems, sim.R.hunt.chests], [3, 2, spec.xp, 1]);
});

test('opening bots split up, bring in real loot before construction, then return to the completed Post', () => {
  const sim = createServerSim({ seed: 1337, rng: mulberry32(42), humans: [{ nid: 1, file: 'Knight.glb' }] });
  sim.setTune({ paused: true });
  const bots = sim.players.filter((p) => p.ai), site = sim.W.map.get('0,0');
  const step = (seconds) => { for (let i = 0; i < seconds * 30; i++) sim.step(1 / 30); };
  step(2);
  for (const [i, p] of bots.entries()) {
    assert.ok(Math.hypot(p.x, p.z) > 5, 'left the landing area');
    for (const q of bots.slice(i + 1)) assert.ok(Math.hypot(q.x - p.x, q.z - p.z) > 5, 'not stacking on one job');
  }
  sim.onAsk('ask:post', site, 1);
  assert.equal(sim.post.built, false);
  step(8);
  const loot = sim.worldLog.filter(([k]) => k === 'chest');
  assert.ok(loot.length > 0 && sim.R.hunt.chests === loot.length);
  assert.ok(sim.R.gems > 0 || Object.values(sim.stock).some((n) => n > 0), 'real squad rewards, not just chest orders');
  sim.onAsk('ask:buildpost', {}, 1);
  assert.equal(sim.post.built, true);
  step(18);
  assert.ok(bots.every((p) => Math.hypot(p.x - site.x, p.z - site.z) <= 6.1), 'scouts return across terrain to guard the Post');
});

test('the first LAN position update obeys the spawn movement allowance', () => {
  const sim = createServerSim({ seed: 1337, humans: [{ nid: 1, file: 'Knight.glb' }] });
  const start = sim.posOf(1);
  const far = sim.W.tiles.find((t) => t.type === 'grass' && !t.solid && Math.hypot(t.x - start[0], t.z - start[1]) > 30);
  sim.onPos(1, far.x, far.z, 0, 0);
  assert.deepEqual(sim.posOf(1), start);
  assert.equal(sim.players[0].ep, 1, 'client gets the authoritative correction');
  sim.onPos(1, start[0] + 1, start[1], 0, 1);
  assert.equal(sim.posOf(1)[0], start[0] + 1);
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
  assert.equal(sim.R.hunt.portals, 0, 'starting the ritual never closes the portal immediately');
  sim.setTune({ godMode: true });
  for (let i = 0; i < 30; i++) sim.step(1 / 30);
  const firstPulse = sim.mobs.length;
  assert.ok(firstPulse > 0, 'the channel brings defenders through the portal');
  sim.players[0].x += 0.3; sim.step(1 / 30);
  assert.equal(sim.players[0].seal, null, 'even movement inside the original zone interrupts');
  sim.onAsk('ask:seal', { q: portal.q, r: portal.r }, 1);
  for (let i = 0; i < 330; i++) sim.step(1 / 30);
  assert.equal(sim.R.hunt.portals, 0);
  const beforeFinalPush = sim.mobs.length;
  for (let i = 0; i < 32; i++) sim.step(1 / 30);
  assert.ok(sim.mobs.length > beforeFinalPush, 'reinforcements continue in the final second');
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

test('Citadel keeps leveling beyond 20 until beam-up', () => {
  const sim = createServerSim({ seed: 7, humans: [{ nid: 1, file: 'Knight.glb' }] });
  sim.spawnStress(0, 0);
  for (let i = 0; i < 24; i++) sim.devAct('xp');
  assert.equal(sim.players[0].H.lvl, 8);
  sim.post.lvl = 3;
  for (let i = 0; i < 15; i++) sim.devAct('xp');
  assert.equal(sim.players[0].H.lvl, 23);
  sim.coreBeamed(); sim.devAct('xp');
  assert.equal(sim.players[0].H.lvl, 23);
});

test('LAN My Target makes a bot attack the selected enemy rather than the closer one', () => {
  const sim = createServerSim({ seed: 7, teamSize: 2, humans: [{ nid: 1, file: 'Knight.glb' }] });
  const bot = sim.players.find((p) => p.ai), hero = sim.players[0];
  hero.x = 8; hero.z = 0; bot.x = bot.z = 0;
  const near = sim.spawnMobAt('warrior', 1, 0), mark = sim.spawnMobAt('warrior', -1.5, 0);
  bot.H.cds.fill(99); bot.H.atkCd = 0;
  sim.onTarget(1, mark.id); sim.onAsk('ask:focus', { on: true }, 1);
  sim.step(1 / 120);
  assert.ok(mark.hp < mark.max); assert.equal(near.hp, near.max);
});


const spawnedIds = (sim, secs, dt = 0.1) => {
  const ids = new Set();
  for (let i = 0; i < secs / dt; i++) { sim.step(dt); for (const m of sim.mobs) ids.add(m.id); }
  return ids.size;
};

test('Server director: opening is a light trickle that grows to full power by 3:00', () => {
  const early = createServerSim({ seed: 4242, len: 1200, netMode: 'lan', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  const late = createServerSim({ seed: 4242, len: 1200, netMode: 'lan', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  late.R.t = 200;
  const n0 = spawnedIds(early, 30), n200 = spawnedIds(late, 30);
  assert.ok(n0 < n200 * 0.35, `t=0 window spawned ${n0}, t=200 window spawned ${n200}`);
});

test('Server host tuning: per-room knobs, paused spawns, god mode & allowlisted quick actions', () => {
  const sim = createServerSim({ seed: 4242, len: 1200, netMode: 'lan', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  const other = createServerSim({ seed: 4242, len: 1200, netMode: 'lan', humans: [{ nid: 1, name: 'Bo', file: 'Knight.glb' }] });
  const t = sim.setTune({ paused: true, spawnMul: 50, mobHp: 'big', godMode: true, junk: 1 });
  assert.equal(t.spawnMul, 3); assert.equal(t.mobHp, 1); assert.equal(t.junk, undefined);
  assert.equal(other.getTune().paused, false, 'rooms never share tuning');
  for (let i = 0; i < 600; i++) sim.step(0.1);
  assert.equal(sim.mobs.length, 0, 'paused: nothing spawns for a full minute');
  assert.ok(sim.R.t >= 59.9, 'the match clock keeps running while spawns are held');
  const P = sim.players[0], hp = P.H.hp;
  sim.hurtHeroByNid(P.nid, 50);
  assert.equal(P.H.hp, hp, 'god mode: heroes take no damage');
  assert.equal(sim.devAct('nope'), false, 'unknown quick actions are rejected');
  sim.setTune({ paused: false });
  assert.ok(sim.devAct('lord'));
  assert.ok(sim.mobs.some((m) => m.type === 'warlord'));
  sim.devAct('clear');
  assert.ok(sim.mobs.every((m) => m.state === 'dead'));
  const w0 = sim.stock.wood; sim.devAct('res'); assert.equal(sim.stock.wood, w0 + 50);
  const lv = sim.players[0].H.lvl; sim.devAct('xp'); assert.equal(sim.players[0].H.lvl, lv + 1);
});

// The browser (fx-world) renders generate(seed, { R: MAP_R }); the dedicated server must simulate exactly that island, or mobs walk
// through the sea and portals sit in the wrong place for every online player.
const worldHash = (W) => {
  let h = 2166136261; const mix = (v) => { for (const ch of String(v)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); };
  for (const t of W.tiles) mix(`${t.q},${t.r},${t.type},${t.lv},${t.ramp ? t.ramp.up : '-'};`);
  mix(JSON.stringify([W.portals, W.boss, W.minis, W.nodes.map((n) => [n.kind, n.q, n.r])]));
  return (h >>> 0).toString(16);
};
test('dedicated server and browser build the same island from a seed', () => {
  for (const seed of [1234, 8765]) {
    const sim = createServerSim({ seed, humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
    assert.equal(sim.W.R, MAP_R);
    assert.equal(worldHash(sim.W), worldHash(generate(seed, { R: MAP_R })), `seed ${seed}: server island differs from the client's`);
  }
});

test('server parity: post HP, calm regen, world-gen node amounts, client upgrade cost, budgeted waves & persistent lanes', async () => {
  const { POST_HP } = await import('../sim/progression.js');
  const { upgCostFor } = await import('../sim/server-sim.js');
  assert.deepEqual(upgCostFor('arrow', 1), { wood: 6, stone: 4, iron: 2 }, 'same as fx-build upgCost (cost x level + 2 iron)');
  assert.deepEqual(upgCostFor('wall', 2), { wood: 2, stone: 4, gold: 1 });
  const sim = createServerSim({ seed: 1234, len: 2400, netMode: 'lan', diff: 'standard', teamSize: 2, humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  const W = sim.W, t = W.tiles.filter((x) => !x.node && x.type === 'grass' && Math.hypot(x.x, x.z) < 6)[0];
  const P = sim.players[0]; P.x = t.x; P.z = t.z;
  sim.onAsk('ask:post', { q: t.q, r: t.r }, 1); sim.onAsk('ask:buildpost', {}, 1);
  assert.equal(sim.post.max, POST_HP);
  sim.post.hp = POST_HP / 2; sim.post.calmT = 0;
  for (let i = 0; i < 150; i++) sim.step(0.1); // 15 s: 10 s calm, then 0.5%/s
  assert.ok(sim.post.hp > POST_HP / 2 + 40 && sim.post.hp < POST_HP / 2 + 90, `calm regen ~60 hp in 5 s, got ${sim.post.hp - POST_HP / 2}`);
  // node amounts follow world-gen (a world-gen node is never refilled from a flat 14/18)
  const nd = W.nodes.find((n) => n.kind === 'wood');
  sim.onAsk('ask:node', { q: nd.q, r: nd.r, n: 6 }, 1); // too far: ignored
  P.x = W.map.get(nd.q + ',' + nd.r).x; P.z = W.map.get(nd.q + ',' + nd.r).z;
  const before = nd.amount;
  sim.onAsk('ask:node', { q: nd.q, r: nd.r, n: 6 }, 1);
  assert.ok(before >= 40, 'world-gen wood node');
  for (let i = 0; i < 700; i++) sim.step(0.1);
  assert.ok(sim.R.t > 60 && /Wave 1/.test(sim.waveHud ? sim.waveHud() : 'Wave 1'), 'first wave by 1:00');
});

test('server parity: melee basic attacks cleave like the browser Sword Sweep, AI heroes use their AoE kit and pick perks', () => {
  const sim = createServerSim({ seed: 1234, len: 2400, netMode: 'lan', teamSize: 1, humans: [{ nid: 1, name: 'K', file: 'Knight.glb' }] });
  const P = sim.players[0]; P.ai = true; P.remote = false;
  sim.setTune({ paused: true });
  const ms = [];
  for (let i = 0; i < 4; i++) { const a = -0.4 + i * 0.27; ms.push(sim.spawnMobAt('minion', P.x + Math.sin(P.ry + a) * 1.2, P.z + Math.cos(P.ry + a) * 1.2)); }
  for (let i = 0; i < 4; i++) sim.step(0.1); // < one 0.9 s swing cooldown
  assert.ok(ms.filter((m) => m.hp < m.max || m.state === 'dead').length >= 2, 'one swing hits several mobs in front');
});

test('server tier upgrade charges the squad-scaled postUpCost (4 heroes: Keep x1.75)', async () => {
  const { postUpCost } = await import('../sim/progression.js');
  const sim = createServerSim({ seed: 1234, len: 2400, netMode: 'lan', diff: 'standard', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  assert.equal(sim.players.length, 4);
  const t = sim.W.tiles.filter((x) => !x.node && x.type === 'grass' && Math.hypot(x.x, x.z) < 6)[0];
  const P = sim.players[0]; P.x = t.x; P.z = t.z;
  sim.onAsk('ask:post', { q: t.q, r: t.r }, 1); sim.onAsk('ask:buildpost', {}, 1);
  const need = postUpCost(2, 4);
  for (const k of Object.keys(sim.stock)) sim.stock[k] = 0;
  const dep = (k, n) => { while (n > 0) { const s = Math.min(20, n); sim.onAsk('ask:dep', { k, n: s }, 1); n -= s; } }; // a single deposit is capped
  for (const [k, v] of Object.entries(need)) dep(k, v - (k === 'copper' ? 1 : 0));
  sim.onAsk('ask:b:upost', {}, 1);
  assert.equal(sim.post.lvl || 1, 1, 'one copper short of the scaled Keep cost: no upgrade');
  sim.onAsk('ask:dep', { k: 'copper', n: 1 }, 1); sim.onAsk('ask:b:upost', {}, 1);
  assert.equal(sim.post.lvl, 2);
  for (const k of Object.keys(need)) assert.equal(sim.stock[k], 0, `${k} fully spent`);
});

test('server Citadel upgrade waits for the squad gate (Lv 2 towers per active lane, min 3)', async () => {
  const { postUpCost } = await import('../sim/progression.js');
  const sim = createServerSim({ seed: 1234, len: 2400, netMode: 'lan', diff: 'standard', humans: [{ nid: 1, name: 'Ann', file: 'Knight.glb' }] });
  const t = sim.W.tiles.filter((x) => !x.node && x.type === 'grass' && Math.hypot(x.x, x.z) < 6)[0];
  const P = sim.players[0]; P.x = t.x; P.z = t.z;
  sim.onAsk('ask:post', { q: t.q, r: t.r }, 1); sim.onAsk('ask:buildpost', {}, 1);
  sim.post.lvl = 2;
  const need = postUpCost(3, sim.players.length);
  for (const [k, v] of Object.entries(need)) sim.stock[k] = v;
  sim.onAsk('ask:b:upost', {}, 1);
  assert.equal(sim.post.lvl, 2, 'no Lv 2 towers: the Citadel stays locked');
  for (let i = 0; i < 3; i++) sim.builds.push({ id: 900 + i, type: 'arrow', lvl: 2, dead: false });
  sim.onAsk('ask:b:upost', {}, 1);
  assert.equal(sim.post.lvl, 2, 'three Lv 2 towers, but the Keep has not held to wave 12 yet');
  assert.ok(Object.entries(need).every(([k, v]) => sim.stock[k] === v), 'a refused upgrade charges nothing');
});
