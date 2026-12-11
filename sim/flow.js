// Pure hex pathfinding, breach-route Dijkstra flow, and structure proximity helpers.
// Zero Three.js, zero DOM — shared identically by the browser client and the headless Node server.
import { DIRS, canStep, isWalkable, axisOf } from './world-gen.js';
import { dist } from './combat-rules.js';

export const nearestStruct = (structs, x, z) => {
  let b = null, bd = 1e9;
  for (const s of structs) {
    const d = dist(x, z, s.x, s.z) - s.rad;
    if (d < bd) { bd = d; b = s; }
  }
  return b;
};

// Terrain step check that ignores player-built `solid` structures so mobs can find the shortest path through blocking walls/towers.
// Same axis rules as canStep (bridges AND ramps are only entered/left along their axis), otherwise the post flow routes mobs
// sideways onto ramps that canStep-based steering refuses, leaving them in a flow local minimum at the ramp foot.
export const canPassTerrain = (a, b, k) => {
  if (!a || !b || a.type === 'water' || a.type === 'mountain' || b.type === 'water' || b.type === 'mountain') return false;
  const ax = axisOf(a), bx = axisOf(b);
  if (ax !== undefined && k % 3 !== ax) return false;
  if (bx !== undefined && k % 3 !== bx) return false;
  if (!a.ramp && !b.ramp) return a.lv === b.lv;
  if (a.ramp && b.lv !== a.lv + (k === a.ramp.up ? 1 : 0)) return false;
  if (b.ramp && a.lv !== b.lv + ((k + 3) % 6 === b.ramp.up ? 1 : 0)) return false;
  return true;
};

// Per-world topology cache: tile index, neighbour indices and "q,r" keys, so floods walk typed arrays instead of building key strings.
// Tiles never change membership after generation (only their state: solid, type), so this is built once per world object.
const topoCache = new WeakMap();
const topoOf = (W) => {
  let T = topoCache.get(W);
  if (T && T.n === W.tiles.length) return T;
  const tiles = W.tiles, n = tiles.length, idx = new Map(), keys = new Array(n), nbr = new Int32Array(n * 6);
  for (let i = 0; i < n; i++) { idx.set(tiles[i], i); keys[i] = tiles[i].q + ',' + tiles[i].r; }
  for (let i = 0; i < n; i++) {
    const t = tiles[i];
    for (let k = 0; k < 6; k++) { const m = W.map.get((t.q + DIRS[k][0]) + ',' + (t.r + DIRS[k][1])); nbr[i * 6 + k] = m ? idx.get(m) : -1; }
  }
  T = { n, idx, keys, nbr, seen: new Int32Array(n), stamp: 0, queue: new Int32Array(n), dist: new Float64Array(n) };
  topoCache.set(W, T);
  return T;
};

// Walking distance from a hex over the same step rules mobs use (water, bridge ends, and ramps included).
// Returns a Map "q,r" -> steps (insertion order = BFS order).
export const floodFrom = (W, h) => {
  const T = topoOf(W), tiles = W.tiles, { nbr, keys, seen, queue, dist } = T, d = new Map();
  if (++T.stamp > 2e9) { T.stamp = 1; seen.fill(0); }
  const stamp = T.stamp, hi = h ? (T.idx.get(h) ?? T.idx.get(W.map.get(h.q + ',' + h.r))) : undefined;
  let head = 0, tail = 0;
  const seed = (i) => { if (i >= 0 && seen[i] !== stamp && isWalkable(tiles[i])) { seen[i] = stamp; queue[tail++] = i; dist[i] = 0; d.set(keys[i], 0); } };
  if (hi === undefined) return d;
  if (isWalkable(h)) seed(hi); else for (let k = 0; k < 6; k++) seed(nbr[hi * 6 + k]);
  while (head < tail) {
    const ci = queue[head++], c = tiles[ci], cd = dist[ci] + 1;
    for (let kk = 0; kk < 6; kk++) {
      const ni = nbr[ci * 6 + kk];
      if (ni < 0 || seen[ni] === stamp) continue;
      if (!canStep(tiles[ni], c, (kk + 3) % 6)) continue;
      seen[ni] = stamp; dist[ni] = cd; d.set(keys[ni], cd); queue[tail++] = ni;
    }
  }
  return d;
};

// Shortest-path maze & breach flow to Command Post:
// Open hex = cost 1, blocking wall/tower = cost 250.
// Result: if ANY open path exists around walls & towers, mobs follow the tower maze cleanly to heroes & Command Post.
// ONLY when the Command Post is completely sealed off (no open path) do mobs target and breach the blocking wall/tower!
export const buildPostFlow = (W, structs, tileAt, postFlow, force = false) => {
  const post = structs[0];
  if (!W || !post) { postFlow.key = ''; postFlow.d.clear(); postFlow.structAt.clear(); return false; }
  const pt = tileAt(post.x, post.z); if (!pt) return false;
  const sig = pt.q + ',' + pt.r + '|' + structs.length + '|' + structs.map((s) => `${Math.round(s.x)},${Math.round(s.z)}`).join(';');
  if (!force && sig === postFlow.key) return false;
  postFlow.key = sig;
  const sat = new Map();
  // Exclude structs[0] (the Command Post itself) so only player walls & towers carry the breach penalty
  for (let i = 1; i < structs.length; i++) {
    const s = structs[i], st = tileAt(s.x, s.z);
    if (st) sat.set(st.q + ',' + st.r, s);
  }
  postFlow.structAt = sat;
  // Dijkstra on typed arrays (tile indices) with a binary heap; the "q,r" Map is written once at the end
  const T = topoOf(W), tiles = W.tiles, { nbr, keys, seen, dist } = T;
  if (++T.stamp > 2e9) { T.stamp = 1; seen.fill(0); }
  const stamp = T.stamp, p0 = T.idx.get(pt) ?? T.idx.get(W.map.get(pt.q + ',' + pt.r));
  const satI = new Set(); for (const k of sat.keys()) { const i = T.idx.get(W.map.get(k)); if (i !== undefined) satI.add(i); }
  const hI = [], hP = [], order = [];
  const push = (i, p) => {
    let j = hI.length; hI.push(i); hP.push(p);
    while (j > 0) { const q = (j - 1) >> 1; if (hP[q] <= p) break; hI[j] = hI[q]; hP[j] = hP[q]; j = q; }
    hI[j] = i; hP[j] = p;
  };
  const pop = () => {
    const top = hI[0], li = hI.pop(), lp = hP.pop(), n = hI.length;
    if (n) {
      let j = 0;
      for (;;) { const l = 2 * j + 1, r = l + 1; let s = j, sp = lp; if (l < n && hP[l] < sp) { s = l; sp = hP[l]; } if (r < n && hP[r] < sp) { s = r; } if (s === j) break; hI[j] = hI[s]; hP[j] = hP[s]; j = s; }
      hI[j] = li; hP[j] = lp;
    }
    return top;
  };
  if (p0 !== undefined) { seen[p0] = stamp; dist[p0] = 0; push(p0, 0); }
  while (hI.length) {
    const cd = hP[0], ci = pop();
    if (cd > dist[ci]) continue;
    order.push(ci);
    const c = tiles[ci];
    for (let kk = 0; kk < 6; kk++) {
      const ni = nbr[ci * 6 + kk];
      if (ni < 0 || !canPassTerrain(tiles[ni], c, (kk + 3) % 6)) continue;
      const nd = cd + (satI.has(ni) ? 250 : 1);
      if (seen[ni] !== stamp || nd < dist[ni]) { seen[ni] = stamp; dist[ni] = nd; push(ni, nd); }
    }
  }
  const d = new Map();
  for (const i of order) d.set(keys[i], dist[i]);
  postFlow.d = d;
  return true;
};

// The answer depends only on the mob's hex and the post flow, so it is cached per hex until the flow is rebuilt
// (buildPostFlow swaps in a new `d` Map and `structAt` together). Hundreds of mobs share a hex: ~2x fewer string-keyed lookups per tick.
export const nextBreachStep = (W, postFlow, tileAt, m) => {
  const F = tileAt(m.x, m.z);
  if (!W || !F || !postFlow.d.size) return null;
  if (postFlow._brRef !== postFlow.d || postFlow._brSat !== postFlow.structAt) { postFlow._brRef = postFlow.d; postFlow._brSat = postFlow.structAt; postFlow._br = new Map(); }
  const hit = postFlow._br.get(F);
  if (hit !== undefined) return hit;
  const res = breachStepOf(W, postFlow, F);
  postFlow._br.set(F, res);
  return res;
};
const breachStepOf = (W, postFlow, F) => {
  let best = null, bd = postFlow.d.get(F.q + ',' + F.r) ?? 1e9;
  for (let k = 0; k < 6; k++) {
    const n = W.map.get((F.q + DIRS[k][0]) + ',' + (F.r + DIRS[k][1]));
    if (!n || !canPassTerrain(F, n, k)) continue;
    const v = postFlow.d.get(n.q + ',' + n.r);
    if (v !== undefined && v < bd) { bd = v; best = n; }
  }
  if (!best) return null;
  return { tile: best, blocker: postFlow.structAt.get(best.q + ',' + best.r) || null };
};

// Smooth, natural vector flow-field steering on hexes (eliminates robotic 60-degree hex stair-stepping!).
// Caches the blended gradient + 2-hex lookahead vector per tile on `flow._vec` (auto-reset whenever `flow.d` rebuilds),
// so 2,000+ mobs stay O(1) per tick with zero string allocations!
export const smoothFlowDir = (W, flow, tileAt, m, tx, tz, hasClearLine) => {
  let dx = tx - m.x, dz = tz - m.z;
  m.flowExact = false;
  const d = Math.hypot(dx, dz) || 1;
  // flowExact: the returned heading must be followed as-is (no flank drift) or the mob clips the rail / corner it was threaded past
  if (d < 11 && hasClearLine && hasClearLine(m.x, m.z, tx, tz)) { m.flowExact = true; return [dx, dz]; }
  const F = tileAt(m.x, m.z);
  if (!F || !W || !flow?.d?.size) return [dx, dz];
  if (flow._vecRef !== flow.d) { flow._vecRef = flow.d; flow._vec = new Map(); }
  let cached = flow._vec.get(F);
  if (cached === undefined) {
    const curD = flow.d.get(F.q + ',' + F.r) ?? 1e9;
    let best = null, bd = curD, sx = 0, sz = 0, wSum = 0, openDown = 0;
    for (let k = 0; k < 6; k++) {
      const n = W.map.get((F.q + DIRS[k][0]) + ',' + (F.r + DIRS[k][1]));
      if (!n || !canStep(F, n, k)) continue;
      const v = flow.d.get(n.q + ',' + n.r);
      if (v === undefined || v >= curD) continue;
      openDown++;
      if (v < bd) { bd = v; best = n; }
      const drop = Math.min(4, curD - v);
      const w = drop * drop;
      const nd = Math.hypot(n.x - F.x, n.z - F.z) || 1;
      sx += ((n.x - F.x) / nd) * w;
      sz += ((n.z - F.z) / nd) * w;
      wSum += w;
    }
    if (!best) {
      cached = null;
    } else if (F.type === 'bridge' || best.type === 'bridge' || openDown <= 1) {
      // Narrow bridge or single-hex maze doorway: aim straight at the doorway/plank center so mobs never snag
      cached = { snap: true, x: best.x, z: best.z };
    } else {
      // 2-hex lookahead toward the next tile past `best` for silky diagonals across open plains & around ridges
      let next2 = null, b2 = bd;
      for (let k = 0; k < 6; k++) {
        const n2 = W.map.get((best.q + DIRS[k][0]) + ',' + (best.r + DIRS[k][1]));
        if (!n2 || !canStep(best, n2, k)) continue;
        const v2 = flow.d.get(n2.q + ',' + n2.r);
        if (v2 !== undefined && v2 < b2) { b2 = v2; next2 = n2; }
      }
      if (next2 && next2.type !== 'bridge') {
        const l2 = Math.hypot(next2.x - F.x, next2.z - F.z) || 1;
        sx += ((next2.x - F.x) / l2) * (wSum * 0.75);
        sz += ((next2.z - F.z) / l2) * (wSum * 0.75);
      }
      const sl = Math.hypot(sx, sz);
      cached = { snap: true, x: best.x, z: best.z };
      if (sl > 1e-4) {
        const vx = sx / sl, vz = sz / sl;
        // The blend must still head into a downhill hex: two downhill neighbours 120° apart average out toward the equal-cost hex
        // between them (a saddle), and two such hexes pointing at each other bounce a mob back and forth forever.
        let kd = 0, bdot = -1e9;
        for (let k = 0; k < 6; k++) {
          const dot = vx * (2 * DIRS[k][0] + DIRS[k][1]) + vz * 1.7320508 * DIRS[k][1];
          if (dot > bdot) { bdot = dot; kd = k; }
        }
        const nk = W.map.get((F.q + DIRS[kd][0]) + ',' + (F.r + DIRS[kd][1]));
        const vk = nk && canStep(F, nk, kd) ? flow.d.get(nk.q + ',' + nk.r) : undefined;
        if (vk !== undefined && vk < curD) cached = { snap: false, vx, vz };
      }
    }
    flow._vec.set(F, cached);
  }
  if (!cached) return [dx, dz];
  m.flowExact = cached.snap;
  if (!cached.snap) return [cached.vx, cached.vz];
  // Doorway / bridge snap: a mob standing off to the side of the hex would aim diagonally at the next centre and clip the
  // rail, cliff lip or mountain corner beside the shared edge. Pursue a carrot on the centre-to-centre line instead, so the
  // crossing always happens through the middle of the shared edge (the widest, always-steppable part).
  const ax = cached.x - F.x, az = cached.z - F.z, L = Math.hypot(ax, az) || 1, ux = ax / L, uz = az / L;
  const rx = m.x - F.x, rz = m.z - F.z, lat = rx * uz - rz * ux;
  if (Math.abs(lat) > 0.25) {
    const c = Math.min(L, Math.max(0, rx * ux + rz * uz) + 0.7);
    return [F.x + ux * c - m.x, F.z + uz * c - m.z];
  }
  return [cached.x - m.x, cached.z - m.z];
};

export const stepTowardTile = (W, flow, tileAt, m, tx, tz, hasClearLine) =>
  smoothFlowDir(W, flow, tileAt, m, tx, tz, hasClearLine);


// ---- mob movement helpers: the dedicated server's mover plus the water-rescue / watchdog both builds use.
// The browser moves mobs with fx-world roomAt/slideMove (body probes); the server used a bare isWalkable point test, which let mobs drop
// off cliff lips / step sideways off bridge ends onto ground the flow field never routes through, and its x-only / z-only fallbacks
// "moved" ~0 units along walls, pinning mobs for good. These use the same step rules as canStep.
const SQ3 = 1.7320508;
const tileIdx = new WeakMap();
// Allocation-free world -> hex lookup (numeric keys; W.map's "q,r" string keys cost a concat per call, too slow for 2,000 mobs a tick).
export const hexAt = (W, x, z) => {
  let idx = tileIdx.get(W);
  if (!idx) { idx = new Map(); for (const t of W.tiles) idx.set((t.q + 4096) * 8192 + t.r + 4096, t); tileIdx.set(W, idx); }
  const fr = z / SQ3, fq = (x - fr) / 2, fs = -fq - fr;
  let q = Math.round(fq), r = Math.round(fr);
  const s = Math.round(fs), dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  return idx.get((q + 4096) * 8192 + r + 4096);
};
const onPlanks = (t, x, z) => {
  if (t.type !== 'bridge') return true;
  const dv = DIRS[t.bdir], vx = 2 * dv[0] + dv[1], vz = SQ3 * dv[1];
  return Math.abs((x - t.x) * vz - (z - t.z) * vx) / 2 < 0.92;
};
const standFrom = (W, F, x, z) => {
  const C = hexAt(W, x, z);
  if (!isWalkable(C) || !onPlanks(C, x, z)) return false;
  if (!F || F === C || !isWalkable(F)) return true;
  const dq = C.q - F.q, dr = C.r - F.r;
  for (let k = 0; k < 6; k++) if (DIRS[k][0] === dq && DIRS[k][1] === dr) return canStep(F, C, k);
  return false;
};
// May a mob standing at (fx,fz) move its centre to (x,z)? Open ground, on the planks of a bridge, and any hex change is a legal step.
export const mobCanStand = (W, fx, fz, x, z) => standFrom(W, hexAt(W, fx, fz), x, z);
const SLIDE = [[0, 1], [0.5, 0.9], [1.0, 0.7], [1.45, 0.5]].map(([a, f]) => [Math.cos(a), Math.sin(a), f]);
// Moves m by `step` toward (dx,dz), gliding along blockers (keeps the side it slid to last time so it never flickers), and when fully
// wedged eases toward the centre of its own hex (always open ground). Returns false only when it could not move at all.
export const moveMobOnTerrain = (W, m, dx, dz, step) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6 || !(step > 0)) return false;
  const ux = dx / l, uz = dz / l, pref = m.sl || 1, F = hexAt(W, m.x, m.z);
  for (let i = 0; i < SLIDE.length; i++) {
    const c = SLIDE[i][0], f = SLIDE[i][2] * step;
    for (let j = 0; j < (i ? 2 : 1); j++) {
      const sg = j ? -pref : pref, s = SLIDE[i][1] * sg, nx = m.x + (ux * c - uz * s) * f, nz = m.z + (ux * s + uz * c) * f;
      if (standFrom(W, F, nx, nz)) { if (i) m.sl = sg; m.x = nx; m.z = nz; return true; }
    }
  }
  if (!isWalkable(F)) return false;
  const cx = F.x - m.x, cz = F.z - m.z, cl = Math.hypot(cx, cz);
  if (cl < 0.05) return false;
  const s = Math.min(cl, step);
  m.x += (cx / cl) * s; m.z += (cz / cl) * s;
  return true;
};

// Next hex down the flow field from F that a mob may legally step onto (null at the source or in a local minimum).
export const downhillTile = (W, flow, F) => {
  let best = null, bd = flow?.d?.get(F.q + ',' + F.r) ?? 1e9;
  for (let k = 0; k < 6; k++) {
    const n = W.map.get((F.q + DIRS[k][0]) + ',' + (F.r + DIRS[k][1]));
    if (!n || !canStep(F, n, k)) continue;
    const v = flow.d.get(n.q + ',' + n.r);
    if (v !== undefined && v < bd) { bd = v; best = n; }
  }
  return best;
};

// Nearest walkable hex (within `maxRing`) that is on the given flow field: where a mob pushed onto water / a dead ledge should go,
// instead of blindly toward the island centre (which is the sea or a cliff for mobs behind a coastal portal).
export const nearestFlowTile = (W, flow, x, z, maxRing = 4) => {
  const fr = z / SQ3, q0 = Math.round((x - fr) / 2), r0 = Math.round(fr), useFlow = !!flow?.d?.size;
  let best = null, bd = 1e9;
  for (let dq = -maxRing; dq <= maxRing; dq++) {
    for (let dr = Math.max(-maxRing, -dq - maxRing); dr <= Math.min(maxRing, -dq + maxRing); dr++) {
      const t = W.map.get((q0 + dq) + ',' + (r0 + dr));
      if (!isWalkable(t) || (useFlow && !flow.d.has(t.q + ',' + t.r))) continue;
      const d = (t.x - x) * (t.x - x) + (t.z - z) * (t.z - z);
      if (d < bd) { bd = d; best = t; }
    }
  }
  return best;
};

// Last-resort unstick, shared by client and server: call on every tick a chasing mob tries to move, with the flow it steers by.
// If the mob has neither reached a lower flow value nor moved 1.2u for 2.5s, it takes one short step (<= 0.6u) straight at the next
// downhill hex centre (or the nearest flowed hex when it stands off the field). Hero flows are rebuilt every second, so a new flow
// map only re-baselines the progress mark instead of restarting the clock. Returns true when it nudged the mob.
export const flowWatchdog = (W, flow, m, dt, canStand) => {
  if (!W || !flow?.d?.size) return false;
  const F = hexAt(W, m.x, m.z);
  let wd = m.wd;
  if (!wd) wd = m.wd = { ref: null, tile: null, v: 1e9, best: 1e9, t: 0, x: m.x, z: m.z };
  if (wd.ref !== flow.d || F !== wd.tile) {
    const fresh = wd.ref !== flow.d;
    wd.ref = flow.d; wd.tile = F; wd.v = (F && flow.d.get(F.q + ',' + F.r)) ?? 1e9;
    if (fresh) wd.best = wd.v;
  }
  if (wd.v < wd.best || (m.x - wd.x) * (m.x - wd.x) + (m.z - wd.z) * (m.z - wd.z) > 1.44) { wd.best = Math.min(wd.best, wd.v); wd.t = 0; wd.x = m.x; wd.z = m.z; return false; }
  if ((wd.t += dt) < 2.5) return false;
  wd.t = 0;
  const n = (F && wd.v < 1e9 && downhillTile(W, flow, F)) || nearestFlowTile(W, flow, m.x, m.z);
  if (!n) return false;
  const ux = n.x - m.x, uz = n.z - m.z, ul = Math.hypot(ux, uz) || 1, s = Math.min(ul, 0.6), nx = m.x + (ux / ul) * s, nz = m.z + (uz / ul) * s;
  if (canStand && !canStand(nx, nz)) return false;
  m.x = nx; m.z = nz; wd.x = nx; wd.z = nz;
  return true;
};