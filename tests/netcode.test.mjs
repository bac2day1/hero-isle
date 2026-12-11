// Mob snapshot codec and remote-entity sync rules.
// Run: node --test netcode.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNetCodec } from '../client/fx-net-bin.js';
import { pushNet, samplePos, deltaUsable, interpDelay, reconcilePos, NET_DELAY, NET_DELAY_LAN, NET_DELAY_MAX } from '../client/fx-netsync.js';

const MOB = { minion: {}, warrior: {} };
const STATES = ['spawn', 'chase', 'idle', 'atk', 'slam', 'return', 'dead'];
const mob = (id, extra = {}) => ({ id, type: 'minion', x: 1 + id, z: -2, ry: 0.5, hp: 20, max: 20, state: 'chase', ...extra });

test('a keyframe lists every living mob and carries its sequence number', () => {
  const codec = createNetCodec(MOB, STATES), map = new Map();
  const buf = codec.encodeMobs([mob(1), mob(2, { state: 'dead' })], true, map, 7);
  const { full, keySeq, list } = codec.decodeMobs(buf);
  assert.equal(full, true);
  assert.equal(keySeq, 7);
  assert.deepEqual(list.map((q) => q.id), [1], 'dead mobs are not part of a keyframe');
  assert.equal(list[0].type, 'minion');
});

test('a delta carries only what changed, and a killed mob is sent once as a removal', () => {
  const codec = createNetCodec(MOB, STATES), map = new Map();
  const a = mob(1), b = mob(2);
  codec.encodeMobs([a, b], true, map, 3);
  a.x += 0.5;
  const d1 = codec.decodeMobs(codec.encodeMobs([a, b], false, map, 3));
  assert.equal(d1.full, false);
  assert.equal(d1.keySeq, 3);
  assert.deepEqual(d1.list.map((q) => q.id), [1]);

  b.state = 'dead';
  const d2 = codec.decodeMobs(codec.encodeMobs([a, b], false, map, 3));
  assert.deepEqual(d2.list.map((q) => [q.id, q.st]), [[2, 'dead']]);

  const d3 = codec.decodeMobs(codec.encodeMobs([a, b], false, map, 3));
  assert.equal(d3.list.length, 0, 'a removal is not repeated');
});

test('a peak LAN crowd arrives in one complete keyframe and the last mob keeps receiving deltas', () => {
  const codec = createNetCodec(MOB, STATES), map = new Map();
  const crowd = Array.from({ length: 2004 }, (_, i) => mob(i + 1, { x: 0 }));
  const key = codec.decodeMobs(codec.encodeMobs(crowd, true, map, 5));
  assert.deepEqual(key.list.map((q) => q.id), crowd.map((m) => m.id));
  crowd.at(-1).hp--;
  const delta = codec.decodeMobs(codec.encodeMobs(crowd, false, map, 5));
  assert.deepEqual(delta.list.map((q) => [q.id, q.hp, q.isFull]), [[2004, 19, false]]);
});

test('a keyframe clears the delta baseline, so stale records never survive a resync', () => {
  const codec = createNetCodec(MOB, STATES), map = new Map();
  codec.encodeMobs([mob(1)], false, map, 1); // a delta with no keyframe first still registers the mob
  const k = codec.decodeMobs(codec.encodeMobs([mob(1)], true, map, 2));
  assert.equal(k.full, true);
  assert.equal(k.list.length, 1, 'a keyframe always lists every living mob, even if they did not change');
});

test('deltas only apply on top of the keyframe they were built from', () => {
  assert.equal(deltaUsable({ full: true, keySeq: 9 }, -1), true, 'a keyframe always applies');
  assert.equal(deltaUsable({ full: false, keySeq: 4 }, 4), true);
  assert.equal(deltaUsable({ full: false, keySeq: 4 }, -1), false, 'after a reconnect we wait for a keyframe');
  assert.equal(deltaUsable({ full: false, keySeq: 4 }, 3), false);
});

test('remote motion is drawn between real samples, delayed, and never runs past the newest one', () => {
  const o = {};
  pushNet(o, 0, 0, 0, 1000);
  pushNet(o, 2, 0, 0, 1100);
  const at = (t) => samplePos(o, t)[0];
  assert.ok(Math.abs(at(1000 + NET_DELAY) - 0) < 1e-9, 'at the older sample time');
  assert.ok(Math.abs(at(1100 + NET_DELAY) - 2) < 1e-9, 'at the newer sample time');
  assert.ok(Math.abs(at(1050 + NET_DELAY) - 1) < 1e-9, 'halfway between');
  assert.ok(Math.abs(at(5000) - 2) < 1e-9, 'late packets hold at the newest sample instead of overshooting');
});

test('a big jump snaps instead of gliding across the island', () => {
  const o = {};
  pushNet(o, 0, 0, 0, 1000);
  pushNet(o, 40, 0, 0, 1100);
  assert.equal(samplePos(o, 1100 + NET_DELAY)[0], 40);
});

test('at 144 fps remote movement advances between 60 Hz packets, including after history wraps', () => {
  for (const delay of [NET_DELAY_LAN, NET_DELAY_MAX]) {
    const o = {};
    let packet = 0;
    for (let f = 0; f < 144; f++) {
      const t = f * 1000 / 144;
      while (packet * 1000 / 60 <= t) {
        pushNet(o, packet / 60, -packet / 60, 0, packet * 1000 / 60);
        packet++;
      }
      const [x, z] = samplePos(o, t, delay), expected = Math.max(0, t - delay) / 1000;
      assert.ok(Math.abs(x - expected) < 1e-8 && Math.abs(z + expected) < 1e-8, `frame ${f} at delay ${delay}`);
    }
    pushNet(o, 1.1, 0, 0, 1000, true);
    assert.deepEqual(samplePos(o, 1000, delay), [1.1, 0], 'new epoch discards old positions');
  }
});

test('smoothing delay stays tight on LAN and widens smoothly on higher ping', () => {
  assert.equal(interpDelay(2), NET_DELAY_LAN);
  assert.equal(interpDelay(0), NET_DELAY_LAN);
  assert.ok(interpDelay(40) > NET_DELAY_LAN && interpDelay(40) < NET_DELAY_MAX);
  assert.equal(interpDelay(300), NET_DELAY_MAX);
  const o = {};
  pushNet(o, 0, 0, 0, 1000);
  pushNet(o, 2, 0, 0, 1050);
  assert.ok(Math.abs(samplePos(o, 1025 + 55, 55)[0] - 1) < 1e-9);
});

test('Phase 3 reconciliation: ignores normal ping lead, smoothly blends moderate drift, snaps teleports', () => {
  // Normal movement lead at 100 ms simulated ping (~2.5 units) does not rubber-band the player
  assert.equal(reconcilePos(2.2, 0, 0, 0, 100), null);
  // Moderate drift blends gently (25% step toward server) instead of hard-snapping
  const mid = reconcilePos(4.5, 0, 0, 0, 100);
  assert.ok(mid && !mid.snap && mid.x < 4.5 && mid.x > 0);
  // Large divergence (respawn / blink teleport) snaps immediately
  const big = reconcilePos(15, 0, 0, 0, 100);
  assert.deepEqual(big, { x: 0, z: 0, snap: true });
});

