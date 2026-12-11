// Mob pathing regressions: portals must feed a usable flow field, the flow field must never leave a mob in a canStep local minimum
// (ramps / bridge ends), and the shared headless mover must cross bridges from any approach offset.
// Run: node --test tests/pathing.test.mjs   (sim harness for the full picture: node tools/sim-stuck.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, fromWorld, DIRS, canStep, isWalkable, hexDist } from '../sim/world-gen.js';
import { floodFrom, buildPostFlow, stepTowardTile, moveMobOnTerrain, mobCanStand, nearestFlowTile } from '../sim/flow.js';

const SEEDS = [1000, 1037, 1074, 1111];
const worlds = new Map();
const world = (seed) => {
  if (!worlds.has(seed)) {
    const W = generate(seed);
    const tileAt = (x, z) => { const h = fromWorld(x, z); return W.map.get(h.q + ',' + h.r); };
    const post = W.tiles.filter(isWalkable).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
    const postFlow = { key: '', d: new Map(), structAt: new Map() };
    buildPostFlow(W, [{ x: post.x, z: post.z, rad: 1.5 }], tileAt, postFlow, true);
    worlds.set(seed, { W, tileAt, post, postFlow });
  }
  return worlds.get(seed);
};
const nbs = (W, t) => DIRS.map(([a, b], k) => [W.map.get((t.q + a) + ',' + (t.r + b)), k]).filter(([n]) => n);

test('every portal and its walkable spawn ring has a flow path to the Command Post and to a hero at the centre', () => {
  for (const seed of SEEDS) {
    const { W, postFlow, post } = world(seed);
    const heroFlow = floodFrom(W, post);
    for (const p of W.portals) {
      const pt = W.map.get(p.q + ',' + p.r);
      for (const t of [pt, ...nbs(W, pt).filter(([n, k]) => canStep(pt, n, k)).map(([n]) => n)]) {
        assert.ok(postFlow.d.has(t.q + ',' + t.r), `seed ${seed} portal ${p.q},${p.r}: spawn tile ${t.q},${t.r} off the post flow`);
        assert.ok(heroFlow.has(t.q + ',' + t.r), `seed ${seed} portal ${p.q},${p.r}: spawn tile ${t.q},${t.r} off the hero flow`);
      }
    }
  }
});

test('post flow has no canStep dead-ends: every flowed tile (ramps and bridge ends included) has a steppable downhill neighbour', () => {
  for (const seed of SEEDS) {
    const { W, postFlow } = world(seed);
    for (const [k, v] of postFlow.d) {
      if (v === 0) continue;
      const t = W.map.get(k);
      if (!isWalkable(t)) continue;
      const down = nbs(W, t).some(([n, kk]) => canStep(t, n, kk) && (postFlow.d.get(n.q + ',' + n.r) ?? 1e9) < v);
      assert.ok(down, `seed ${seed}: tile ${k} (${t.type}${t.ramp ? ' ramp' : ''} lv${t.lv}) is a flow local minimum`);
    }
  }
});

test('flow steering from every hex centre heads into a downhill hex (no saddle ping-pong between equal-cost hexes)', () => {
  for (const seed of SEEDS) {
    const { W, tileAt, postFlow } = world(seed);
    for (const [k, v] of postFlow.d) {
      const t = W.map.get(k);
      if (v === 0 || !isWalkable(t)) continue;
      const [dx, dz] = stepTowardTile(W, postFlow, tileAt, { x: t.x, z: t.z }, 0, 0, () => false);
      let kd = 0, bdot = -1e9;
      DIRS.forEach(([a, b], kk) => { const dot = dx * (2 * a + b) + dz * 1.7320508 * b; if (dot > bdot) { bdot = dot; kd = kk; } });
      const n = W.map.get((t.q + DIRS[kd][0]) + ',' + (t.r + DIRS[kd][1]));
      assert.ok(n && canStep(t, n, kd) && postFlow.d.get(n.q + ',' + n.r) < v, `seed ${seed}: hex ${k} (d=${v}) steers toward non-downhill ${n?.q},${n?.r}`);
    }
  }
});

test('mobs approaching a bridge from any side offset cross it with the shared mover (no rail grinding)', () => {
  let tried = 0;
  for (const seed of SEEDS.slice(0, 3)) {
    const { W, tileAt, postFlow } = world(seed);
    for (const b of W.tiles.filter((t) => t.type === 'bridge')) {
      const vb = postFlow.d.get(b.q + ',' + b.r);
      for (const k of [b.bdir, b.bdir + 3]) {
        const a = W.map.get((b.q - DIRS[k][0]) + ',' + (b.r - DIRS[k][1]));
        // an approach tile one step uphill of the bridge: mobs standing anywhere on it must reach the planks' flow level
        if (!a || a.type === 'bridge' || !canStep(a, b) || postFlow.d.get(a.q + ',' + a.r) !== vb + 1) continue;
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2, m = { x: a.x + Math.cos(ang) * 0.75, z: a.z + Math.sin(ang) * 0.75 };
          if (!mobCanStand(W, a.x, a.z, m.x, m.z)) continue;
          tried++;
          let crossed = false;
          for (let s = 0; s < 150 && !crossed; s++) {
            const [dx, dz] = stepTowardTile(W, postFlow, tileAt, m, 0, 0, () => false);
            moveMobOnTerrain(W, m, dx, dz, 3.25 / 30);
            const T = tileAt(m.x, m.z);
            crossed = !!T && (postFlow.d.get(T.q + ',' + T.r) ?? 1e9) <= vb;
          }
          assert.ok(crossed, `seed ${seed}: mob from ${a.q},${a.r} offset ${i} never got onto bridge ${b.q},${b.r} (stuck at ${m.x.toFixed(2)},${m.z.toFixed(2)})`);
        }
      }
    }
  }
  assert.ok(tried > 20, 'expected bridge approaches to test');
});

test('shared mover never steps off a cliff lip or sideways off a bridge, and water rescue targets nearby flowed land', () => {
  const { W, tileAt, postFlow } = world(SEEDS[0]);
  const cliff = W.tiles.find((t) => isWalkable(t) && !t.ramp && nbs(W, t).some(([n]) => isWalkable(n) && !n.ramp && n.lv !== t.lv && n.type !== 'bridge'));
  const [hi] = nbs(W, cliff).find(([n]) => isWalkable(n) && !n.ramp && n.lv !== cliff.lv);
  assert.equal(mobCanStand(W, cliff.x, cliff.z, (cliff.x + hi.x) / 2 + (hi.x - cliff.x) * 0.05, (cliff.z + hi.z) / 2 + (hi.z - cliff.z) * 0.05), false);
  const br = W.tiles.find((t) => t.type === 'bridge');
  const side = nbs(W, br).find(([n, k]) => k % 3 !== br.bdir && isWalkable(n));
  if (side) assert.equal(mobCanStand(W, br.x, br.z, (br.x + side[0].x) / 2 * 1.02 - br.x * 0.02, (br.z + side[0].z) / 2 * 1.02 - br.z * 0.02), false);
  const sea = W.tiles.find((t) => t.type === 'water' && nbs(W, t).some(([n]) => isWalkable(n) && postFlow.d.has(n.q + ',' + n.r)));
  const land = nearestFlowTile(W, postFlow, sea.x, sea.z);
  assert.ok(land && isWalkable(land) && postFlow.d.has(land.q + ',' + land.r) && hexDist(land.q, land.r, sea.q, sea.r) === 1);
});
