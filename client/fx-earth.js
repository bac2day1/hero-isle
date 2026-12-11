// Earth magic: real rocks that rise out of the ground, and pebbles that lift off before a strike.
// No rings and no flat shapes: the warning is the ground itself coming alive.
import { THREE, rand, clamp, easeOut, V, spawn, after, sparks, puff, debris, sfx, load, shadowize, floorAt, gpuFx } from './fx-core.js';

// Schools of ground magic: same rising rock, different material, glow, dust and embers.
const SCHOOLS = {
  earth: { tint: null, glow: 0, k: 0, ember: 0xffa24a, dust: 0x8a7a60, bits: [0x6b4a2a, 0x4f3a24, 0x7a6a50] },
  frost: { tint: 0xb8dcff, glow: 0x3a9ae0, k: 0.55, ember: 0xcfeeff, dust: 0xcfe6f2, bits: [0xdff3ff, 0xa8d4f0, 0x7fb8e0] },
  fire: { tint: 0x6e5a50, glow: 0xff5a1a, k: 0.07, ember: 0xff7a2a, dust: 0x5a4640, bits: [0x2a1a14, 0x4a2a1c, 0xff6a2a] },
  shadow: { tint: 0x5a4a7a, glow: 0x6aff8a, k: 0.45, ember: 0x8aff9a, dust: 0x3f4a46, bits: [0x2a2438, 0x3a2f52, 0x6aff8a] },
  storm: { tint: 0x56637f, glow: 0x6ab4ff, k: 0.5, ember: 0xbfe4ff, dust: 0x6a7080, bits: [0x2a3448, 0x56637f, 0x9fd0ff] },
};
let SC = SCHOOLS.earth;
export const setSchool = (name) => { SC = SCHOOLS[name] || SCHOOLS.earth; };

const FILES = ['rock_single_A.gltf', 'rock_single_B.gltf', 'rock_single_C.gltf', 'rock_single_D.gltf', 'rock_single_E.gltf'];
let rocks = null;
export const earthReady = (async () => {
  rocks = await Promise.all(FILES.map(async (f) => {
    const src = (await load(f)).scene, box = new THREE.Box3().setFromObject(src), s = box.getSize(V());
    return { src, uh: 1 / Math.max(s.y, 0.01), uw: 1 / Math.max(s.x, s.z, 0.01), minY: box.min.y };
  }));
})();

// (schools glow only faintly: a strong emissive flattens the lit rock into a cut-out)
// tinted rock materials are shared per school and source material (a P4 fissure raises ~200 rocks a second: never a material per rock)
const tinted = new Map();
const tintOf = (mt) => {
  const k = SC.tint + ':' + SC.glow + ':' + mt.uuid;
  let t = tinted.get(k);
  if (!t) { t = mt.clone(); t.color.set(SC.tint); if (t.emissive) { t.emissive.set(SC.glow); t.emissiveIntensity = SC.k * 0.75; } tinted.set(k, t); }
  return t;
};
const mkRock = (sx, sy) => {
  const R = rocks[(Math.random() * rocks.length) | 0], o = new THREE.Group(), m = R.src.clone(true);
  m.position.y = -R.minY; o.add(m);
  if (SC.tint !== null) m.traverse((x) => { if (x.material) x.material = Array.isArray(x.material) ? x.material.map(tintOf) : tintOf(x.material); });
  shadowize(o); o.scale.set(R.uw * sx, R.uh * sy, R.uw * sx); return o;
};
// the ground bursts where a rock breaks through: a low skirt of dust rushing out, a puff rising, and clods thrown
const dustAt = (p, k = 1) => {
  const y = floorAt(p.x, p.z), n = Math.ceil(5 * k);
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + rand(-0.4, 0.4), sp = rand(1.6, 2.6) * k; gpuFx.emitMatte(p.x + Math.cos(a) * 0.3 * k, y + 0.1, p.z + Math.sin(a) * 0.3 * k, Math.cos(a) * sp, rand(0.2, 0.6), Math.sin(a) * sp, rand(0.9, 1.3), 0.4 * k, SC.dust, -0.2, 2.8, 2.0, 0.42); }
  puff(V(p.x, y + 0.2, p.z), { size: 0.6 * k, grow: 1.8, life: 1.1, color: SC.dust, rise: 0.6, drift: 0.4, a0: 0.35 });
  debris(V(p.x, y + 0.2, p.z), { n: Math.ceil(5 * k), speed: 4.5, size: 0.12, colors: SC.bits, up: 1.4 });
};
// a rock cluster erupts: one tall spike with shards around it; it holds for a beat and sinks back
export const spike = (parent, pos, { h = 2.6, w = 1, delay = 0, hold = 0.8 } = {}) => {
  // the rock punches up through the ground, overshoots and settles with a shudder (damped spring), holds, then grinds back down
  const one = (p, hh, ww, d) => after(d, () => {
    const y0 = floorAt(p.x, p.z), o = mkRock(ww * 0.8, hh), rx = rand(-0.25, 0.25), rz = rand(-0.25, 0.25), ph = rand(0, 6);
    o.position.set(p.x, y0 - hh * 0.7, p.z); o.rotation.set(rx, rand(0, 6.28), rz); parent.add(o);
    dustAt(p, hh > 1.5 ? 1 : 0.6); sfx.thud();
    let a = 0; const settle = 0.42, sink = 0.7;
    spawn({ update(dt) {
      a += dt;
      if (a < settle + hold) {
        const e = Math.exp(-a * 8.5);
        o.position.y = y0 - hh * 0.7 * e * Math.cos(a * 19.6);
        o.rotation.x = rx + 0.14 * e * Math.sin(a * 31 + ph); o.rotation.z = rz + 0.14 * e * Math.cos(a * 27 + ph);
      } else {
        const k = (a - settle - hold) / sink, j = 0.025 * (1 - k);
        o.position.set(p.x + Math.sin(a * 47 + ph) * j, y0 - k * k * hh * 1.1, p.z + Math.cos(a * 43 + ph) * j);
        if (Math.random() < dt * 18) puff(V(p.x, y0 + 0.2, p.z), { size: 0.3, grow: 1, life: 0.7, color: SC.dust, a0: 0.25, rise: 0.3 });
        if (k >= 1) { parent.remove(o); return false; }
      }
      return true;
    } });
  });  one(pos, h, w, delay);
  for (let i = 0; i < 3; i++) { const a = rand(0, 6.28), d = rand(0.6, 1.1) * w; one(pos.clone().add(V(Math.sin(a) * d, 0, Math.cos(a) * d)), h * rand(0.3, 0.6), w * rand(0.45, 0.7), delay + 0.03 + i * 0.04); }
};

// pebbles shiver, hover and rise off the ground over a region; embers seep up through the cracks. They fall back when it ends.
export const tremble = (parent, sample, { n = 22, dur = 1.1, lift = 0.7, rise = dur, spread = 0, big = 0 } = {}) => {
  const items = [];
  for (let i = 0; i < n; i++) {
    const s = rand(0.1, 0.26) + big * rand(0, 0.3), o = mkRock(s * 2.2, s * rand(1.2, 2)), p = sample(); o.position.copy(p); parent.add(o);
    p.y = floorAt(p.x, p.z); o.position.y = p.y; items.push({ o, base: p, t0: rand(0, rise * 0.4), fa: dur + rand(0, spread), hv: rand(0.35, 1) * lift, ph: rand(0, 6), vy: 0, y: 0, landed: false });
  }
  let a = 0;
  spawn({ update(dt) {
    a += dt;
    for (const it of items) {
      if (a < it.fa) {
        const st = it.t0 + dur - rise, k = clamp((a - st) / Math.max(0.01, it.fa - st)), j = a / dur;
        it.y = easeOut(k) * it.hv + Math.abs(Math.sin(a * 22 + it.ph)) * 0.05 * j;
        it.o.position.set(it.base.x + Math.sin(a * 41 + it.ph) * 0.03 * j, it.base.y + it.y, it.base.z + Math.cos(a * 37 + it.ph) * 0.03 * j); it.o.rotation.x = Math.sin(a * 9 + it.ph) * 0.4 * (k + 0.2 * j); it.o.rotation.z = Math.cos(a * 8 + it.ph) * 0.4 * (k + 0.2 * j);
      } else if (!it.landed) {
        it.vy -= 15 * dt; it.y += it.vy * dt; it.o.position.y = it.base.y + Math.max(0, it.y);
        if (it.y <= 0) { it.landed = true; it.o.position.y = it.base.y; puff(it.base.clone().setY(it.base.y + 0.1), { size: 0.3, grow: 1, life: 0.6, color: 0x8a7a60, a0: 0.25, rise: 0.2 }); }
      } else if (a > it.fa + 1.4) it.o.position.y -= dt * 0.4; // settles into the dirt, no shrinking
    }
    if (a < dur) {
      if (Math.random() < dt * 26)       sparks(sample(), { n: 1, speed: 0.9, dir: V(0, 1, 0), cone: 0.35, color: SC.ember, mult: 3.2, life: 1.1, grav: -0.5, size: 0.4 });
            if (Math.random() < dt * 9) { const q = sample(); puff(q.setY(floorAt(q.x, q.z) + 0.1), { size: 0.5, grow: 1.4, life: 1, color: SC.dust, a0: 0.28, rise: 0.4, drift: 0.6 }); }
    }
    if (a > dur + spread + 2) { for (const it of items) parent.remove(it.o); return false; }
    return true;
  } });
  return { dur };
};

// ---- region samplers
export const blob = (c, r) => { const ph = rand(0, 6); return () => { const a = rand(0, 6.28), k = 0.6 + 0.4 * Math.sin(a * 3 + ph) * Math.cos(a * 2 - ph); const d = r * k * Math.sqrt(rand(0.04, 1)); const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d; return V(x, floorAt(x, z), z); }; };
export const wedge = (o, ang, half, r0, r1) => () => { const a = ang + rand(-half, half), d = rand(r0, r1); const x = o.x + Math.sin(a) * d, z = o.z + Math.cos(a) * d; return V(x, floorAt(x, z), z); };

// ---- strikes
export const eruptCone = (parent, o, ang, half, r0, r1, { speed = 14 } = {}) => {
  for (let d = r0; d <= r1; d += 0.95) {
    const cnt = 1 + Math.round(d * Math.tan(half) * 0.9);
    for (let i = 0; i < cnt; i++) { const a = ang + (cnt === 1 ? 0 : (i / (cnt - 1) - 0.5) * 2 * half) + rand(-0.05, 0.05); spike(parent, V(o.x + Math.sin(a) * d, 0, o.z + Math.cos(a) * d), { h: rand(1.4, 2.6) + d * 0.08, w: rand(0.7, 1), delay: (d - r0) / speed + rand(0, 0.06), hold: 0.55 }); }
  }
};
export const eruptField = (parent, c, r, from, { speed = 9, hold = 0.7 } = {}) => {
  const smp = blob(c, r);
  for (let i = 0; i < 34; i++) { const p = smp(); spike(parent, p, { h: rand(1.2, 3), w: rand(0.6, 1.1), delay: p.distanceTo(from) / speed + rand(0, 0.08), hold }); }
};
