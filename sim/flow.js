// Pure hex pathfinding, breach-route Dijkstra flow, and structure proximity helpers.
// Zero Three.js, zero DOM — shared identically by the browser client and the headless Node server.
import { DIRS, canStep, isWalkable } from './world-gen.js';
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
export const canPassTerrain = (a, b, k) => {
  if (!a || !b || a.type === 'water' || a.type === 'mountain' || b.type === 'water' || b.type === 'mountain') return false;
  if (a.type === 'bridge' && k % 3 !== a.bdir) return false;
  if (b.type === 'bridge' && k % 3 !== b.bdir) return false;
  if (!a.ramp && !b.ramp) return a.lv === b.lv;
  if (a.ramp && b.lv !== a.lv + (k === a.ramp.up ? 1 : 0)) return false;
  if (b.ramp && a.lv !== b.lv + ((k + 3) % 6 === b.ramp.up ? 1 : 0)) return false;
  return true;
};

// Walking distance from a hex over the same step rules mobs use (water, bridge ends, and ramps included).
export const floodFrom = (W, h) => {
  const seeds = isWalkable(h) ? [h] : DIRS.map(([a, b]) => W.map.get((h.q + a) + ',' + (h.r + b))).filter((n) => n && isWalkable(n));
  const d = new Map(seeds.map((n) => [n.q + ',' + n.r, 0])), Q = [...seeds];
  for (let i = 0; i < Q.length; i++) {
    const c = Q[i], cd = d.get(c.q + ',' + c.r);
    for (let kk = 0; kk < 6; kk++) {
      const n = W.map.get((c.q + DIRS[kk][0]) + ',' + (c.r + DIRS[kk][1]));
      if (!n) continue;
      const nk = n.q + ',' + n.r;
      if (d.has(nk) || !canStep(n, c, (kk + 3) % 6)) continue;
      d.set(nk, cd + 1);
      Q.push(n);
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
  const d = new Map([[pt.q + ',' + pt.r, 0]]), heap = [[0, pt]];
  const push = (item) => {
    heap.push(item);
    for (let i = heap.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0;;) {
        let l = (i << 1) + 1, r = l + 1, s = i;
        if (l < heap.length && heap[l][0] < heap[s][0]) s = l;
        if (r < heap.length && heap[r][0] < heap[s][0]) s = r;
        if (s === i) break;
        const t = heap[s]; heap[s] = heap[i]; heap[i] = t; i = s;
      }
    }
    return top;
  };
  while (heap.length) {
    const [cd, c] = pop();
    if (cd > (d.get(c.q + ',' + c.r) ?? 1e9)) continue;
    for (let kk = 0; kk < 6; kk++) {
      const n = W.map.get((c.q + DIRS[kk][0]) + ',' + (c.r + DIRS[kk][1]));
      if (!n || !canPassTerrain(n, c, (kk + 3) % 6)) continue;
      const nk = n.q + ',' + n.r;
      const step = sat.has(nk) ? 250 : 1;
      const nd = cd + step;
      if (nd < (d.get(nk) ?? 1e9)) { d.set(nk, nd); push([nd, n]); }
    }
  }
  postFlow.d = d;
  return true;
};

export const nextBreachStep = (W, postFlow, tileAt, m) => {
  const F = tileAt(m.x, m.z);
  if (!W || !F || !postFlow.d.size) return null;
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
  const d = Math.hypot(dx, dz) || 1;
  if (d < 11 && hasClearLine && hasClearLine(m.x, m.z, tx, tz)) return [dx, dz];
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
      cached = sl > 1e-4 ? { snap: false, vx: sx / sl, vz: sz / sl } : { snap: true, x: best.x, z: best.z };
    }
    flow._vec.set(F, cached);
  }
  if (!cached) return [dx, dz];
  return cached.snap ? [cached.x - m.x, cached.z - m.z] : [cached.vx, cached.vz];
};

export const stepTowardTile = (W, flow, tileAt, m, tx, tz, hasClearLine) =>
  smoothFlowDir(W, flow, tileAt, m, tx, tz, hasClearLine);
