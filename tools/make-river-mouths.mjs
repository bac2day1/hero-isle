// Builds the river-mouth hex tiles (16 of them) from the Kay Kit river tiles.
//
// A mouth tile is a river meeting the sea. What it has to do depends on what sits on either side of it, so there is one tile for every case:
//   shape  A / Ac   straight river (Ac wiggles a little upstream), arriving opposite the sea
//          Bp / Bm  river bending in from the left / right neighbour edge
//   flank  b = beach  (the neighbour is a coast tile: its sand starts at the corner it shares with the sea)
//          s = sea    (the neighbour is open sea: the water must open all the way across that edge)
// Names: hex_river_mouth_<shape>_<P><M>   (P = the flank on the left of the river as it flows to the sea, M = the right)
// In the tile's own frame the sea is on side 0 (+x).
//
// How each tile is made:
//  - the shoreline is drawn on each bank: it follows the stock river bank upstream, then bows out and lands on the corner exactly square to the neighbour's edge,
//  - the sand starts at the shoreline with the same slope as the stock coast tiles (so the edges agree), and a sand/grass border cuts across behind it,
//  - the water level sinks from river level to sea level, and is exactly sea level along the sea and along any sea flank,
//  - the ground is cut out where the water is, with a vertical bank wall like the stock river tiles; the shoreline is wherever the ground meets the water.
// Run: node tools/make-river-mouths.mjs   (writes assets/hex_river_mouth_*.gltf/.bin)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets') + path.sep;
const SEA = -0.2, RIVER = -0.1, GRASS_H = 0, RIM_H = -0.045, N = 36, R6 = 1.1547005, SP = R6 / N, HW = 0.462;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const GRASS = [0.083, 0.576], BEVEL = [0.067, 0.594], WALL = [0.052, 0.64], SAND = [0.577, 0.592], SAND_SIDE = [0.54, 0.67];
const ang = (k) => (k * Math.PI) / 3, dirv = (k) => [Math.cos(ang(k)), -Math.sin(ang(k))];
const cor = (k) => [R6 * Math.cos(ang(k) + Math.PI / 6), -R6 * Math.sin(ang(k) + Math.PI / 6)]; // corner between side k and side k+1
const unit = (v) => { const L = Math.hypot(...v) || 1; return v.map((q) => q / L); };
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

const load = (name) => {
  const j = JSON.parse(fs.readFileSync(root + name + '.gltf', 'utf8'));
  return { j };
};

// ---- the river's centre line, as a function of q (0 = where it enters the tile, 1 = where it meets the sea edge) ----
const centreOf = (shape) => {
  if (shape !== 'B') {
    const c = shape === 'Ac' ? (x) => 0.22 * Math.sin(3.4 * (x + 1)) * smooth(-1, -0.6, x) * (1 - smooth(-0.1, 0.55, x)) : () => 0;
    return (q) => {
      const x = -1 + 2 * q, e = 1e-3, dz = (c(x + e) - c(x - e)) / (2 * e), L = Math.hypot(1, dz);
      return { p: [x, c(x)], t: [1 / L, dz / L], nP: [dz / L, -1 / L] };
    };
  }
  // the stock bend is an arc of radius 1.732 around the corner-side neighbour's centre
  const C = [1, -1.732], R = 1.732;
  return (q) => {
    const th = ((150 - 60 * Math.max(q, 0)) * Math.PI) / 180, t = [Math.sin(th), -Math.cos(th)], p = [C[0] + R * Math.cos(th), C[1] + R * Math.sin(th)];
    return { p: q >= 0 ? p : add(p, t, q * 1.81), t, nP: [-Math.cos(th), -Math.sin(th)] };
  };
};

const bez = (P0, P1, P2, P3, n = 18) => {
  const out = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([0, 1].map((k) => u * u * u * P0[k] + 3 * u * u * t * P1[k] + 3 * u * t * t * P2[k] + t * t * t * P3[k]));
  }
  return out;
};

// ---- the shoreline on one bank ----
const bankLine = (spec, side) => {
  const centre = centreOf(spec.shape), s = side === 'P' ? 1 : -1, state = spec[side], bend = spec.shape === 'B';
  const off = (q) => { const c = centre(q); return add(c.p, c.nP, s * HW); };
  const T0 = side === 'P' ? (state === 'b' ? cor(0) : cor(1)) : state === 'b' ? cor(5) : cor(4);
  const nin = side === 'P' ? (state === 'b' ? dirv(1) : dirv(2)) : state === 'b' ? dirv(5) : dirv(4);
  const inward = nin.map((q) => -q);
  const pts = [];
  for (let q = -0.35; q < 0; q += 0.05) pts.push(off(q));
  if (bend && side === 'P' && state === 's') {
    pts.push(off(0), T0);
    return { pts, ext: add(T0, [0, -1]) };
  }
  const qf = state === 'b' ? 0.775 - (bend ? 0.025 : 0) : bend ? 0.45 : 0.35;
  for (let q = 0; q < qf; q += 0.025) pts.push(off(q));
  const c = centre(qf), Pf = off(qf), d = Math.hypot(...sub(T0, Pf)), h1 = 0.45 * d, h0 = (state === 'b' ? 0.3 : 0.35) * d;
  pts.push(Pf, ...bez(Pf, add(Pf, c.t, h1), add(T0, inward, h0), T0));
  return { pts, ext: add(T0, nin, 1) };
};

// ---- the sand frame behind a flank: origin on the corner where the sand starts, a along the neighbour's edge, b inward from it ----
const frameOf = (spec, side) => {
  const state = spec[side];
  if (side === 'P') return state === 'b' ? { o: cor(0), ua: unit(sub(cor(1), cor(0))) } : spec.shape === 'B' ? null : { o: cor(1), ua: unit(sub(cor(2), cor(1))) };
  return state === 'b' ? { o: cor(5), ua: unit(sub(cor(4), cor(5))) } : { o: cor(4), ua: unit(sub(cor(3), cor(4))) };
};
const inwardOf = (spec, side) => (side === 'P' ? (spec.P === 'b' ? dirv(1) : dirv(2)) : spec.M === 'b' ? dirv(5) : dirv(4)).map((q) => -q);

const segDist = (p, A, B) => {
  const dx = B[0] - A[0], dz = B[1] - A[1], t = Math.min(1, Math.max(0, ((p[0] - A[0]) * dx + (p[1] - A[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - A[0] - dx * t, p[1] - A[1] - dz * t);
};
const lineDist = (p, pts) => { let d = 1e9; for (let i = 0; i + 1 < pts.length; i++) d = Math.min(d, segDist(p, pts[i], pts[i + 1])); return d; };
const inPoly = (p, poly) => {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const A = poly[i], B = poly[j];
    if (A[1] > p[1] !== B[1] > p[1] && p[0] < ((B[0] - A[0]) * (p[1] - A[1])) / (B[1] - A[1]) + A[0]) ins = !ins;
  }
  return ins;
};

const makeField = (spec) => {
  const centre = centreOf(spec.shape), P = bankLine(spec, 'P'), M = bankLine(spec, 'M');
  const shoreP = [...P.pts, P.ext], shoreM = [...M.pts, M.ext];
  const poly = [...P.pts, P.ext, [2.4, -2.4], [2.4, 2.4], M.ext, ...[...M.pts].reverse()];
  const frames = { P: frameOf(spec, 'P'), M: frameOf(spec, 'M') }, ins = { P: inwardOf(spec, 'P'), M: inwardOf(spec, 'M') };
  const cs = []; for (let q = 0; q <= 1.0001; q += 0.01) cs.push({ q, p: centre(q).p });
  const seaEdges = [];
  if (spec.P === 's') seaEdges.push([cor(0), cor(1)]);
  if (spec.M === 's') seaEdges.push([cor(5), cor(4)]);
  return (x, z) => {
    const pt = [x, z];
    const dP = lineDist(pt, shoreP), dM = lineDist(pt, shoreM), dw = (inPoly(pt, poly) ? -1 : 1) * Math.min(dP, dM);
    let q = 0, best = 1e9; for (const c of cs) { const d = Math.hypot(x - c.p[0], z - c.p[1]); if (d < best) { best = d; q = c.q; } }
    const pp = -1 + 2 * q;
    const flank = Math.max(0, ...seaEdges.map((e) => 1 - smooth(0, 0.6, segDist(pt, e[0], e[1]))));
    const yw = lerp(RIVER, SEA, Math.max(smooth(0.3, 1, pp), flank));
    const side = dP < dM ? 'P' : 'M', fr = frames[side];
    let sc = 0, sandH = SEA;
    if (fr) {
      const rel = sub(pt, fr.o), a = dot(rel, fr.ua), b = Math.max(0, dot(rel, ins[side]));
      sc = smooth(0, 1, 0.5 + (0.55 + 0.79 * b - a) / 0.07) * (1 - smooth(1.0, 1.25, Math.hypot(rel[0], rel[1]))); // the sand ends in a rounded tip, not a thin spike
      const s = Math.max(0, lerp(a, side === 'P' ? dP : dM, smooth(0, 0.1, b)));
      sandH = Math.max(SEA + 0.1 * smooth(0, 0.33, s), yw + 0.006);
    }
    return { dw, pp, yw, sc, sandH };
  };
};

// ---- the tile ----
const build = (spec, mir) => {
  const field = makeField(spec), V = new Map(), id = (a, b) => (a + N) * (2 * N + 1) + (b + N);
  for (let a = -N; a <= N; a++) for (let b = -N; b <= N; b++) {
    if (Math.abs(a + b) > N) continue;
    const x = a * SP * 0.8660254, z = a * SP * 0.5 + b * SP, ring = Math.max(Math.abs(a), Math.abs(b), Math.abs(a + b));
    const f = field(x, mir ? -z : z), grassH = ring === N ? RIM_H : GRASS_H, h = lerp(grassH, f.sandH, f.sc);
    V.set(id(a, b), { a, b, x, z, p: f.pp, h, hr: f.dw < 0 ? f.yw - 0.04 : h, yw: f.yw, ring, sc: f.sc, dw: f.dw, nrm: [0, 0, 0] });
  }
  const tops = [];
  for (let a = -N; a < N; a++) for (let b = -N; b < N; b++) {
    for (const t of [[[a, b], [a + 1, b], [a, b + 1]], [[a + 1, b], [a + 1, b + 1], [a, b + 1]]]) {
      const v = t.map(([i, j]) => V.get(id(i, j))); if (v.some((q) => !q)) continue;
      const P = v.map((q) => [q.x, q.h, q.z]), e1 = P[1].map((q, k) => q - P[0][k]), e2 = P[2].map((q, k) => q - P[0][k]);
      let nr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const L = Math.hypot(...nr) || 1; nr = nr.map((q) => q / L);
      if (nr[1] < 0) { v.reverse(); nr = nr.map((q) => -q); }
      v.forEach((q) => q.nrm.forEach((_, k) => (q.nrm[k] += nr[k])));
      tops.push({ v, ny: nr[1], fn: nr });
    }
  }
  for (const q of V.values()) { const L = Math.hypot(...q.nrm) || 1; q.nrm = q.nrm.map((k) => k / L); }

  const out = { p: [], u: [], n: [] };
  const put = (P, U, Nn) => P.forEach((q, k) => { out.p.push(...q); out.u.push(...U[k]); out.n.push(...Nn[k]); });
  const fan = (poly, uv) => { for (let k = 1; k + 1 < poly.length; k++) put([poly[0].p, poly[k].p, poly[k + 1].p], [uv, uv, uv], [poly[0].n, poly[k].n, poly[k + 1].n]); };
  const lerp3 = (a, b, t) => { const r = a.map((q, k) => q + (b[k] - q) * t), L = Math.hypot(...r) || 1; return r.map((q) => q / L); };
  const mix = (A, B, t) => ({ p: A.p.map((q, k) => q + (B.p[k] - q) * t), n: lerp3(A.n, B.n, t), s: lerp(A.s, B.s, t), d: lerp(A.d, B.d, t), yw: lerp(A.yw, B.yw, t) });
  const clipBy = (poly, f, mark) => {
    const r = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length], fa = f(A), fb = f(B);
      if (fa >= 0) r.push(A);
      if ((fa >= 0) !== (fb >= 0)) { const c = mix(A, B, fa / (fa - fb)); c.cut = mark; if (mark) c.d = 0; r.push(c); }
    }
    return r;
  };
  const bank = (A, B, v) => {
    const yb = (q) => Math.min(q.yw - 0.04, q.p[1]);
    if (A.p[1] <= A.yw - 0.038 && B.p[1] <= B.yw - 0.038) return;
    const e1 = [v[1].x - v[0].x, v[1].z - v[0].z, v[1].dw - v[0].dw], e2 = [v[2].x - v[0].x, v[2].z - v[0].z, v[2].dw - v[0].dw], det = e1[0] * e2[1] - e1[1] * e2[0] || 1e-9;
    const gx = (e1[2] * e2[1] - e2[2] * e1[1]) / det, gz = (e2[2] * e1[0] - e1[2] * e2[0]) / det, gl = Math.hypot(gx, gz) || 1, nn = [-gx / gl, 0, -gz / gl];
    const P = [A.p, B.p, [B.p[0], yb(B), B.p[2]], [A.p[0], yb(A), A.p[2]]], f1 = P[1].map((q, k) => q - P[0][k]), f2 = P[2].map((q, k) => q - P[0][k]);
    const nr = [f1[1] * f2[2] - f1[2] * f2[1], f1[2] * f2[0] - f1[0] * f2[2], f1[0] * f2[1] - f1[1] * f2[0]], o = nr[0] * nn[0] + nr[2] * nn[2] < 0 ? [P[0], P[3], P[2], P[1]] : P, uv = A.s + B.s >= 1 ? SAND_SIDE : WALL;
    put([o[0], o[1], o[2]], [uv, uv, uv], [nn, nn, nn]); put([o[0], o[2], o[3]], [uv, uv, uv], [nn, nn, nn]);
  };
  for (const { v, fn } of tops) {
    const rim = v.some((q) => q.ring === N);
    let poly = v.map((q) => ({ p: [q.x, q.h, q.z], n: q.ring === N ? fn : lerp3(fn, q.nrm, smooth(0.35, 0.6, q.p)), s: q.sc, d: q.dw, yw: q.yw }));
    if (poly.every((q) => q.d < 0)) continue;
    poly = clipBy(poly, (q) => q.d, true);
    if (poly.length < 3) continue;
    const cuts = poly.filter((q) => q.cut); if (cuts.length === 2) bank(cuts[0], cuts[1], v);
    const gUV = rim ? BEVEL : GRASS, grass = clipBy(poly, (q) => 0.5 - q.s, false), sand = clipBy(poly, (q) => q.s - 0.5, false);
    if (grass.length >= 3) fan(grass, gUV); if (sand.length >= 3) fan(sand, SAND);
  }
  // the rim's side walls, down to the tile's base
  const rimV = [...V.values()].filter((q) => q.ring === N).sort((A, B) => Math.atan2(A.z, A.x) - Math.atan2(B.z, B.x));
  for (let i = 0; i < rimV.length; i++) {
    const A = rimV[i], B = rimV[(i + 1) % rimV.length], uv = Math.min(A.hr, B.hr) < -0.12 ? SAND_SIDE : WALL;
    const P = [[A.x, A.hr, A.z], [B.x, B.hr, B.z], [B.x, -1, B.z], [A.x, -1, A.z]];
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, e1 = P[1].map((q, k) => q - P[0][k]), e2 = P[2].map((q, k) => q - P[0][k]);
    let nr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const L = Math.hypot(...nr) || 1; nr = nr.map((q) => q / L);
    const flip = nr[0] * mx + nr[2] * mz < 0, o = flip ? [P[0], P[3], P[2], P[1]] : P; const nn = flip ? nr.map((q) => -q) : nr;
    put([o[0], o[1], o[2]], [uv, uv, uv], [nn, nn, nn]); put([o[0], o[2], o[3]], [uv, uv, uv], [nn, nn, nn]);
  }
  // the water: one surface under the whole tile, kept only where some ground is below it. Its colour runs shallow to deep like the stock river's.
  const up = [0, 1, 0], wv = (q) => {
    const e = -q.dw, sea = smooth(0.6, 1, q.p), v = lerp(e >= 0 ? 0.273 + 0.094 * smooth(0, 0.3, e) : 0.273 + Math.max(e, -0.1) * 0.2, 0.367, sea);
    return { p: [q.x, q.yw, q.z], u: [lerp(0.168, 0.197, smooth(0.3, 1, q.p)), v] };
  };
  for (const { v } of tops) {
    if (!v.some((q) => q.dw < 0.01 || q.h < q.yw + 0.004)) continue;
    const w = v.map(wv); put(w.map((q) => q.p), w.map((q) => q.u), [up, up, up]);
  }
  return out;
};

const write = (name, m, o) => {
  const f32 = (a) => Buffer.from(new Float32Array(a).buffer), P = f32(o.p), U = f32(o.u), N3 = f32(o.n), cnt = o.p.length / 3;
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]; for (let i = 0; i < cnt; i++) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], o.p[i * 3 + k]); max[k] = Math.max(max[k], o.p[i * 3 + k]); }
  const j = JSON.parse(JSON.stringify(m.j));
  j.buffers = [{ byteLength: P.length + U.length + N3.length, uri: name + '.bin' }];
  j.bufferViews = [{ buffer: 0, byteOffset: 0, byteLength: P.length, target: 34962 }, { buffer: 0, byteOffset: P.length, byteLength: U.length, target: 34962 }, { buffer: 0, byteOffset: P.length + U.length, byteLength: N3.length, target: 34962 }];
  j.accessors = [{ bufferView: 0, componentType: 5126, count: cnt, type: 'VEC3', min, max }, { bufferView: 1, componentType: 5126, count: cnt, type: 'VEC2' }, { bufferView: 2, componentType: 5126, count: cnt, type: 'VEC3' }];
  j.meshes[0].name = name; j.meshes[0].primitives[0] = { attributes: { POSITION: 0, TEXCOORD_0: 1, NORMAL: 2 }, material: m.j.meshes[0].primitives[0].material };
  j.nodes[0].name = name;
  fs.writeFileSync(root + name + '.bin', Buffer.concat([P, U, N3])); fs.writeFileSync(root + name + '.gltf', JSON.stringify(j));
  console.log(name, cnt / 3, 'triangles, y', min[1].toFixed(2), max[1].toFixed(2));
};

const only = process.argv[2], base = load('hex_river_A');
for (const shape of ['A', 'Bp', 'Bm']) for (const P of ['b', 's']) for (const M of ['b', 's']) {
  const name = `hex_river_mouth_${shape}_${P}${M}`;
  if (only && !name.includes(only)) continue;
  // a right-hand bend is the left-hand bend seen in a mirror, with the two flanks swapped
  const spec = shape === 'Bm' ? { shape: 'B', P: M, M: P } : { shape: shape === 'Bp' ? 'B' : shape, P, M };
  write(name, base, build(spec, shape === 'Bm'));
}
