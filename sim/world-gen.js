// Landscape generator (v2) for the survival map. Pure and seeded: the same seed always gives the same world.
// Pointy-top hexes in axial coordinates (q, r). One hex is 2 units wide, matching the KayKit hex tiles.
// Order of work, like a god and then like the people who settled it:
//   1. shape the island (random outline, bays), 2. raise ranges and highlands (three levels: flat, plateau, peak), 3. run rivers
//   from snow to sea and bridge each one at least twice, 4. cut ramps up every plateau, 5. place resources / portals / bosses in tiers
//   (forests are wood), 6. repair the map until every place has two ways in and out (extra ramps, bridges, mountain passes),
//   7. paint the seasons by distance from water, 8. lay a few roads (no 4-way junctions, not everything gets one),
//   9. fit coast, river, road and ramp tiles, 10. add ship berths on the coast.
// The finished map is checked against the pacing rules; if a rule fails the generator quietly tries the next variation.

const SQ3 = 1.7320508;
export const toWorld = (q, r) => ({ x: 2 * q + r, z: SQ3 * r });
export const fromWorld = (x, z) => {
  const fr = z / SQ3, fq = (x - fr) / 2, fs = -fq - fr;
  let q = Math.round(fq), r = Math.round(fr); const s = Math.round(fs);
  const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  return { q, r };
};
export const hexDist = (aq, ar, bq, br) => (Math.abs(aq - bq) + Math.abs(aq + ar - bq - br) + Math.abs(ar - br)) / 2;
// edge k: 0=E 1=NE 2=NW 3=W 4=SW 5=SE
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export const mulberry32 = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1597334677); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y, s) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x, y, s) => vnoise(x, y, s) * 0.55 + vnoise(x * 2.1, y * 2.1, s + 11) * 0.3 + vnoise(x * 4.3, y * 4.3, s + 23) * 0.15;

export const RES = {
  wood: { tier: 1, name: 'Wood', color: '#b9722f', abbr: 'Wd' },
  stone: { tier: 1, name: 'Stone', color: '#8b97a8', abbr: 'St' },
  copper: { tier: 2, name: 'Copper', color: '#ff6a2a', abbr: 'Cu' },
  iron: { tier: 2, name: 'Iron', color: '#3d82f0', abbr: 'Fe' },
  silver: { tier: 3, name: 'Silver', color: '#e6f0fa', abbr: 'Ag' },
  gold: { tier: 3, name: 'Gold', color: '#ffd000', abbr: 'Au' },
  gems: { tier: 4, name: 'Gems', color: '#a85cff', abbr: 'Gm', use: 'xp' }, // gold and the rest are spent on building in a run; gems are shared team XP (the whole group levels up together)
};
export const SEASONS = ['spring', 'summer', 'fall', 'winter'];
const WORDS_A = ['Ashen', 'Ember', 'Frost', 'Hollow', 'Gilded', 'Mossy', 'Stormy', 'Silent', 'Crimson', 'Amber', 'Iron', 'Wild', 'Pale', 'Sunken', 'Windy', 'Thorn'];
const WORDS_B = ['Vale', 'Reach', 'Fen', 'Marches', 'Barrow', 'Hollow', 'Ridge', 'Weald', 'Glen', 'Basin', 'Heath', 'Crossing', 'Shore', 'Moor'];

export const isWalkable = (t) => !!t && t.type !== 'water' && t.type !== 'mountain' && !t.solid; // solid: a finished building stands here
export const stepCost = (t) => (t.type === 'forest' ? 1.8 : t.ramp ? 1.3 : 1);
// Bridges and ramps only run along one axis (the plank direction / the slope direction).
export const axisOf = (t) => (t.type === 'bridge' ? t.bdir : t.ramp ? t.ramp.up % 3 : undefined);
export const dirTo = (a, b) => DIRS.findIndex((d) => d[0] === b.q - a.q && d[1] === b.r - a.r);
// May a hero step from tile a to its neighbour b (direction k)? Levels must match, except across a ramp (one level up its high side);
// bridges and ramps are entered and left only along their own axis.
export const canStep = (a, b, k = dirTo(a, b)) => {
  if (k < 0 || !isWalkable(a) || !isWalkable(b)) return false;
  const ax = axisOf(a), bx = axisOf(b);
  if (ax !== undefined && k % 3 !== ax) return false;
  if (bx !== undefined && k % 3 !== bx) return false;
  if (!a.ramp && !b.ramp) return a.lv === b.lv;
  if (a.ramp && b.lv !== a.lv + (k === a.ramp.up ? 1 : 0)) return false;
  if (b.ramp && a.lv !== b.lv + ((k + 3) % 6 === b.ramp.up ? 1 : 0)) return false;
  return true;
};
// Ground height under a point of a tile (ramps climb half a unit from their low edge to their high edge).
export const LV_H = 0.5;
export const groundY = (t, x, z) => {
  if (!t) return 0;
  if (t.ramp) {
    const d = DIRS[t.ramp.up], ux = 2 * d[0] + d[1], uz = SQ3 * d[1], len = Math.hypot(ux, uz), s = ((x - t.x) * ux + (z - t.z) * uz) / len;
    return t.lv * LV_H + LV_H * Math.max(0, Math.min(1, (s + 1) / 2));
  }
  return t.lv * LV_H + (t.type === 'bridge' ? 0.2 : 0);
};

// Dijkstra over the walkable tiles: cost from one tile to every other (and the previous tile, for paths).
export const flood = (w, q0, r0) => {
  const dist = new Map(), prev = new Map(), done = new Set(), k0 = q0 + ',' + r0; dist.set(k0, 0);
  const open = [k0];
  while (open.length) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (dist.get(open[i]) < dist.get(open[bi])) bi = i;
    const k = open.splice(bi, 1)[0]; if (done.has(k)) continue; done.add(k);
    const t = w.map.get(k);
    for (let kk = 0; kk < 6; kk++) {
      const n = w.map.get((t.q + DIRS[kk][0]) + ',' + (t.r + DIRS[kk][1])); if (!n || !canStep(t, n, kk)) continue;
      const nk = n.q + ',' + n.r, nd = dist.get(k) + stepCost(n);
      if (!dist.has(nk) || nd < dist.get(nk)) { dist.set(nk, nd); prev.set(nk, k); open.push(nk); }
    }
  }
  return { dist, prev };
};
export const findPath = (w, a, b) => {
  const { dist, prev } = flood(w, a.q, a.r); let k = b.q + ',' + b.r; if (!dist.has(k)) return null;
  const out = []; while (k) { const t = w.map.get(k); out.push(t); k = prev.get(k); } return out.reverse();
};

const angOf = (q, r) => { const p = toWorld(q, r); return Math.atan2(p.z, p.x); };
const angDiff = (a, b) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
const START_R = 3;
const segDist = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(px - ax - dx * t, pz - az - dz * t); };

// ---- tile catalogue: which edges each KayKit tile connects, so a tile can be rotated to fit the edges a map needs
const rotSet = (edges, rot) => edges.map((e) => (e + rot) % 6).sort((a, b) => a - b).join('');
const ROAD_TABLE = new Map();
for (const [f, edges] of [['hex_road_A', [3, 0]], ['hex_road_B', [3, 1]], ['hex_road_C', [3, 2]], ['hex_road_D', [3, 1, 5]], ['hex_road_E', [3, 0, 1]], ['hex_road_F', [3, 0, 5]], ['hex_road_G', [3, 2, 4]], ['hex_road_M', [3]]]) {
  for (let rot = 0; rot < 6; rot++) { const k = rotSet(edges, rot); if (!ROAD_TABLE.has(k)) ROAD_TABLE.set(k, { f, rot }); }
}
export const roadTile = (set) => {
  const e = [...set].sort((a, b) => a - b); if (!e.length) return null;
  const hit = ROAD_TABLE.get(e.join('')); if (hit) return { ...hit };
  if (e.length >= 6) return { f: 'hex_road_L', rot: 0 };
  // four or five arms: the five-arm tile, turned so its one missing arm is one this junction does not use
  const miss = [0, 1, 2, 3, 4, 5].find((m) => !e.includes(m));
  return { f: 'hex_road_K', rot: miss };
};
// Exact verified KayKit hex_river_A..L channel edge maps (for 2-way channels, Y-forks, and 3-to-6-way river confluences)
const RIVER_TABLE = new Map();
for (const [f, edges] of [
  ['hex_river_A', [0, 3]], ['hex_river_B', [1, 3]], ['hex_river_C', [2, 3]],
  ['hex_river_D', [1, 3, 5]], ['hex_river_E', [0, 1, 3]], ['hex_river_F', [0, 3, 5]], ['hex_river_G', [2, 3, 4]],
  ['hex_river_H', [0, 2, 3, 4]], ['hex_river_I', [1, 2, 4, 5]], ['hex_river_J', [0, 3, 4, 5]],
  ['hex_river_K', [1, 2, 3, 4, 5]], ['hex_river_L', [0, 1, 2, 3, 4, 5]],
]) {
  for (let rot = 0; rot < 6; rot++) { const k = rotSet(edges, rot); if (!RIVER_TABLE.has(k)) RIVER_TABLE.set(k, { f, rot }); }
}
export const riverTile = (set) => {
  const e = [...set].sort((a, b) => a - b); if (!e.length) return null;
  const hit = RIVER_TABLE.get(e.join('')); if (hit) return { ...hit };
  if (e.length >= 6) return { f: 'hex_river_L', rot: 0 };
  const miss = [0, 1, 2, 3, 4, 5].find((m) => !e.includes(m));
  return { f: 'hex_river_K', rot: miss ?? 0 };
};
export const riverEdges = (t) => {
  const s = new Set();
  if (!t?.river) return s;
  if (t.river.in !== null && t.river.in !== undefined) s.add(t.river.in);
  if (t.river.out !== null && t.river.out !== undefined) s.add(t.river.out);
  if (t.river.ins) for (const k of t.river.ins) s.add(k);
  return s;
};
const COAST = { 1: ['hex_coast_A', 5], 2: ['hex_coast_B', 4], 3: ['hex_coast_C', 4], 4: ['hex_coast_D', 4] };

const build = (seed, R) => {
  const rng = mulberry32(seed), ox = rng() * 100, oy = rng() * 100, mx = rng() * 100, my = rng() * 100, sx = rng() * 100, sy = rng() * 100;
  const tiles = [], map = new Map();
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const at = (t, k) => map.get((t.q + DIRS[k][0]) + ',' + (t.r + DIRS[k][1]));
  const nb = (t) => DIRS.map((_, k) => at(t, k)).filter(Boolean);
  const isSea = (t) => !t || (t.type === 'water' && !t.river);

  // ---- 1. outline: dramatic organic peninsula/archipelago silhouette (less circular — 2-4 coastal bays + bold angular lobes!)
  const phi = rng() * Math.PI * 2, asp = 0.72 + rng() * 0.22, ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28];
  const bays = Array.from({ length: 2 + Math.floor(rng() * 3) }, () => ({ a: rng() * Math.PI * 2, w: 0.26 + rng() * 0.34, k: 0.22 + rng() * 0.20 }));
  const rhoAt = (th) => {
    const a = th - phi, e = 1 / Math.sqrt(Math.cos(a) ** 2 + (Math.sin(a) / asp) ** 2);
    let k = 1 + 0.12 * Math.sin(2 * th + ph[0]) + 0.09 * Math.sin(3 * th + ph[1]) + 0.055 * Math.sin(4 * th + ph[2]);
    for (const b of bays) k *= 1 - b.k * Math.exp(-((angDiff(th, b.a) / b.w) ** 2));
    return Math.min(1.04, Math.max(0.55, e * k));
  };
  for (let q = -R - 2; q <= R + 2; q++) for (let r = -R - 2; r <= R + 2; r++) {
    const p = toWorld(q, r), dE = Math.hypot(p.x, p.z) / 2; if (dE > R + 1.2) continue;
    const e = dE / rhoAt(Math.atan2(p.z, p.x)) + (vnoise(p.x * 0.11 + sx, p.z * 0.11 + sy, seed + 3) - 0.5) * 2.4;
    const t = { q, r, i: tiles.length, d: Math.round(dE), x: p.x, z: p.z, e, type: e < R - 0.5 || dE < 4 ? 'grass' : 'water', h: 0, m: 0, v: rng(), rot: Math.floor(rng() * 6), season: 0, snow: false, elev: 0, lv: 0, ramp: null, node: null, poi: null, camp: null, portal: null, boss: false, river: null, road: null, cross: null, tile: null };
    tiles.push(t); map.set(q + ',' + r, t);
  }
  // sand-bar and one-hex spit clean-up, then drop any land cut off from the middle
  for (let pass = 0; pass < 3; pass++) for (const t of tiles) {
    if (t.type !== 'grass' || t.d <= 4) continue;
    const f = DIRS.map((_, k) => isSea(at(t, k))), c = f.filter(Boolean).length;
    const runs = f.filter((v, k) => v && !f[(k + 5) % 6]).length;
    if (c >= 5 || (runs > 1 && c >= 2)) t.type = 'water';
  }
  { const seen = new Set(['0,0']), st = [map.get('0,0')];
    while (st.length) { const t = st.pop(); for (const n of nb(t)) if (n.type === 'grass' && !seen.has(n.q + ',' + n.r)) { seen.add(n.q + ',' + n.r); st.push(n); } }
    for (const t of tiles) if (t.type === 'grass' && !seen.has(t.q + ',' + t.r)) t.type = 'water'; }
  const land = tiles.filter((t) => t.type !== 'water');

  // ---- 2. height: two or three mountain ranges (long ridges) over rolling noise, sinking toward the coast
  const ridges = [];
  for (let tries = 0; ridges.length < 2 + (rng() < 0.5 ? 1 : 0) && tries < 60; tries++) {
    const a = rng() * Math.PI * 2, rr = 12 + rng() * 18, cx = Math.cos(a) * rr, cz = Math.sin(a) * rr, dir = rng() * Math.PI, len = 8 + rng() * 10;
    const s = { ax: cx - Math.cos(dir) * len, az: cz - Math.sin(dir) * len, bx: cx + Math.cos(dir) * len, bz: cz + Math.sin(dir) * len, w: 4.5 + rng() * 3 };
    if (segDist(0, 0, s.ax, s.az, s.bx, s.bz) >= 14 && ridges.every((o) => segDist((s.ax + s.bx) / 2, (s.az + s.bz) / 2, o.ax, o.az, o.bx, o.bz) > 12)) ridges.push(s);
  }
  for (const t of tiles) {
    const bump = Math.max(0, ...ridges.map((s) => Math.exp(-((segDist(t.x, t.z, s.ax, s.az, s.bx, s.bz) / s.w) ** 2))));
    const sink = Math.max(0, (t.e / R - 0.72) / 0.28);
    t.h = 0.42 * fbm(t.x * 0.07 + ox, t.z * 0.07 + oy, seed) + 0.62 * bump * (0.75 + 0.5 * vnoise(t.x * 0.2 + ox, t.z * 0.2 + oy, seed + 9)) - 0.3 * sink * sink;
    t.m = fbm(t.x * 0.09 + mx, t.z * 0.09 + my, seed + 77);
  }
  const pct = (arr, p) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };
  const body = land.filter((t) => t.d > START_R);
  const mLim = pct(body.map((t) => t.h), 0.91), hLim = pct(body.map((t) => t.h), 0.76), fLim = pct(body.map((t) => t.m), 0.63);
  // three levels: 0 flat, 1 plateau (walkable highland, reached by ramps), 2 peak (mountain, impassable)
  for (const t of land) {
    if (t.h >= mLim && t.d > 5) { t.type = 'mountain'; t.lv = 2; continue; }
    if (t.h >= hLim && t.d > 3) { t.lv = 1; t.type = 'hill'; }
    if (t.m >= fLim && t.d > 3) t.type = 'forest';
  }
  // tidy the levels: no one-tile pillars, no one-tile pits
  for (let pass = 0; pass < 2; pass++) for (const t of land) {
    if (t.type === 'mountain' || t.d <= 3) continue;
    const hi = nb(t).filter((n) => n.lv >= 1 && n.type !== 'water').length;
    if (t.lv === 1 && hi < 2) { t.lv = 0; if (t.type === 'hill') t.type = 'grass'; }
    else if (t.lv === 0 && hi >= 5) { t.lv = 1; if (t.type === 'grass') t.type = 'hill'; }
  }
  // Snow line: each map picks one elevation; every peak at or above it is snow-capped and every peak below it is bare rock.
  // Peaks also stand taller the higher they are (the renderer stretches them by `elev`), so the snow line is visible from the ground.
  const snowLine = 0.3 + rng() * 0.22;
  { const peaks = land.filter((t) => t.type === 'mountain'), hMax = Math.max(...peaks.map((t) => t.h), mLim + 0.01), e0 = new Map(peaks.map((t) => [t, Math.max(0, Math.min(1, (t.h - mLim) / (hMax - mLim)))]));
    for (const t of peaks) { const ns = nb(t).filter((n) => e0.has(n)); t.elev = ns.length ? 0.6 * e0.get(t) + 0.4 * (ns.reduce((s, n) => s + e0.get(n), 0) / ns.length) : e0.get(t); }
    const top = Math.max(...peaks.map((t) => t.elev), 0.01); for (const t of peaks) { t.elev = Math.min(1, t.elev / top); t.snow = t.elev >= snowLine; } }

  // ---- 4. rivers: born beside snowy mountain ranges (one snowy range can randomly spawn 1-3 rivers), running downhill to the sea OR joining into another river to become one!
  const rivers = [], used = new Set();
  const riverAdj = (t, except) => nb(t).some((n) => n.river && !except.has(n) && used.has(n));
  const peakNear = (t) => nb(t).some((n) => n.type === 'mountain' && n.snow);
  // Group snowy peaks into distinct ranges so each snowy range can randomly spawn multiple rivers from different flanks
  const snowRanges = [];
  {
    const seenS = new Set();
    for (const t of land) {
      if (t.type !== 'mountain' || !t.snow || seenS.has(t)) continue;
      const comp = [t], q = [t]; seenS.add(t);
      while (q.length) {
        const c = q.pop();
        for (const n of nb(c)) if (n.type === 'mountain' && n.snow && !seenS.has(n)) { seenS.add(n); comp.push(n); q.push(n); }
      }
      snowRanges.push(new Set(comp));
    }
  }
  const rangeOfSrc = (t) => snowRanges.findIndex((rg) => nb(t).some((n) => rg.has(n)) || nb(t).some((n) => nb(n).some((m) => rg.has(m))));
  const srcs = shuffle(land.filter((t) => t.type !== 'mountain' && t.d >= START_R + 3 && t.d <= R - 5 && (peakNear(t) || nb(t).some((n) => peakNear(n)))))
    .sort((a, b) => (peakNear(b) ? 1 : 0) - (peakNear(a) ? 1 : 0));
  // Random target count per snowy range (1..3 rivers off a single snowy range!) + overall map cap (3..6 rivers)
  const rangeQuota = snowRanges.map((rg) => 1 + (rng() < 0.65 ? 1 : 0) + (rg.size >= 5 && rng() < 0.45 ? 1 : 0));
  const rangeCount = snowRanges.map(() => 0);
  const nRiv = Math.max(3, Math.min(6, rangeQuota.reduce((s, q) => s + q, 0)));
  for (const src of srcs) {
    if (rivers.length >= nRiv) break;
    if (src.river) continue;
    const ri = rangeOfSrc(src);
    if (ri >= 0 && rangeCount[ri] >= rangeQuota[ri]) continue;
    // Allow multiple springs off the same snowy range as long as springs stay >= 3 hexes apart
    if (rivers.some((rv) => hexDist(rv[0].q, rv[0].r, src.q, src.r) < 3)) continue;
    if (nb(src).some((n) => n.river)) continue;
    for (let tryN = 0; tryN < 5; tryN++) {
      const run = [src], runSet = new Set([src]); let h = Math.floor(rng() * 6), cur = src, ok = false, joinedAt = null, joinDir = -1;
      const first = at(src, h); if (!first || first.type === 'mountain') continue;
      const dirs = [];
      for (let step = 0; step < 70; step++) {
        let best = null, bs = 1e9, bh = h, bestJoin = false;
        const canJoinNode = (n, dirFromCur) => {
          if (!n?.river || runSet.has(n)) return false;
          const inc = (dirFromCur + 3) % 6, ne = riverEdges(n);
          return !n.river.src && !isSea(at(n, n.river.out)) && n.river.out !== inc && ne.size < 4 && !ne.has(inc);
        };
        for (const dh of [-1, 0, 1]) {
          const hh = (h + dh + 6) % 6, n = at(cur, hh); if (!n) continue;
          if (isSea(n)) { if (step >= 4) { best = n; bh = hh; bs = -1e9; bestJoin = false; break; } continue; }
          if (n.type === 'mountain' || runSet.has(n) || n.d < START_R + 3 || n.coast) continue;
          // Join directly into an existing river to form a confluence!
          if (n.river) {
            if (step >= 3 && canJoinNode(n, hh)) {
              const sc = n.h - 0.35 + (rng() - 0.5) * 0.14;
              if (sc < bs) { bs = sc; best = n; bh = hh; bestJoin = true; }
            }
            continue;
          }
          if (nb(n).some((m) => runSet.has(m) && m !== cur)) continue;
          // Allow stepping next to an existing river once step >= 2 ONLY if we can merge into it on the next step (no parallel double-wide channels)
          const adjRiv = nb(n).filter((m) => m.river && m !== cur);
          if (adjRiv.length) {
            if (step < 2) continue;
            const joinable = adjRiv.some((m) => {
              const rDir = DIRS.findIndex(([dq, dr]) => n.q + dq === m.q && n.r + dr === m.r);
              const diff = (rDir - hh + 6) % 6;
              return (diff === 0 || diff === 1 || diff === 5) && canJoinNode(m, rDir);
            });
            if (!joinable) continue;
          }
          const pull = adjRiv.length ? -0.35 : 0;
          const sc = n.h + pull + (rng() - 0.5) * 0.22 - 0.045 * (n.e - cur.e) + (dh ? 0.05 : 0);
          if (sc < bs) { bs = sc; best = n; bh = hh; bestJoin = false; }
        }
        if (!best) break;
        dirs.push(bh); h = bh;
        if (isSea(best)) { ok = true; break; }
        if (bestJoin) { ok = true; joinedAt = best; joinDir = (bh + 3) % 6; break; }
        run.push(best); runSet.add(best); cur = best;
      }
      if (!ok || run.length < (joinedAt ? 4 : 7)) continue;
      run.forEach((t, i) => { t.river = { in: i ? (dirs[i - 1] + 3) % 6 : null, out: dirs[i], ins: [] }; t.type = 'water'; used.add(t); });
      run[0].river.src = true;
      if (joinedAt) {
        (joinedAt.river.ins ||= []).push(joinDir);
      }
      rivers.push(run);
      if (ri >= 0) rangeCount[ri]++;
      break;
    }
  }
  for (const t of tiles) { t.coast = t.type !== 'water' && nb(t).some(isSea); if (t.type === 'water') t.lv = 0; }
  // the shore is the beach plus the banks beside a river mouth: nothing tall grows there
  for (const t of tiles) t.shore = t.type !== 'water' && (t.coast || nb(t).some((n) => n.river && n.type === 'water' && isSea(at(n, n.river.out))));
  // beaches and river banks are flat; no woods, hills or peaks on the sand
  for (const t of tiles) {
    if (t.type === 'water') continue;
    const wet = nb(t).some((n) => n.type === 'water' && n.river);
    if (t.shore && t.type === 'forest') t.type = 'grass';
    if (t.coast) { t.lv = 0; t.snow = false; if (t.type === 'hill' || t.type === 'mountain' || t.type === 'forest') t.type = 'grass'; }
    else if (wet && t.type !== 'mountain') { t.lv = 0; if (t.type === 'hill') t.type = 'grass'; }
  }
  // ---- 4b. bridges: every river is crossed at least twice (three times when long), spread along its length and never close together.
  // A plank bridge runs along one of the three hex axes, straight over a straight stretch or over the inside of a bend (any axis the water itself does not use).
  // a bridge needs clear ground around it: nothing may stand on the hexes beside it
  const nearBridge = (t) => t.type === 'bridge' || nb(t).some((n) => n.type === 'bridge');
  const busy = (n) => n.node || n.portal || n.boss || n.poi || n.camp || n.mini || n.scenery;
  const bridgeAxes = (t) => {
    const out = []; if (t.type !== 'water' || !t.river || t.river.in === null || (t.river.ins && t.river.ins.length) || nb(t).some(busy)) return out;
    const usedAx = [t.river.in % 3, t.river.out % 3];
    for (let k = 0; k < 3; k++) {
      if (usedAx.includes(k)) continue;
      const a = at(t, k), b = at(t, k + 3);
      if (a && b && isWalkable(a) && isWalkable(b) && a.type !== 'bridge' && b.type !== 'bridge' && !a.coast && !b.coast && a.lv === 0 && b.lv === 0) out.push(k);
    }
    return out;
  };
  const turnOf = (t) => ((t.river.out - t.river.in - 3 + 12) % 6 === 0 ? 0 : 1);
  const allBridges = () => tiles.filter((t) => t.type === 'bridge');
  for (const run of rivers) {
    const spots = [];
    run.forEach((t, i) => { for (const k of bridgeAxes(t)) spots.push({ t, i, k, bend: turnOf(t) }); });
    shuffle(spots);
    // straight stretches are preferred (the road meets the planks head on); bends are the fallback
    spots.sort((a, b) => a.bend - b.bend + (rng() - 0.5) * 0.6);
    // Abundant river crossings (4-6 bridges per river!) so 1,000+ mob hordes NEVER jam into single-file bridge queues!
    const want = run.length >= 14 ? 5 : run.length >= 9 ? 4 : 3; let chosen = [];
    for (const gap of [3, 2, 1]) {
      chosen = [];
      for (let f = 0; f < want; f++) {
        const target = (f + 1) / (want + 1) * run.length; let best = null, bd = 1e9;
        for (const s of spots) {
          if (chosen.some((c) => hexDist(c.t.q, c.t.r, s.t.q, s.t.r) < gap) || allBridges().some((b) => hexDist(b.q, b.r, s.t.q, s.t.r) < gap)) continue;
          const d = Math.abs(s.i - target) + s.bend * 1.5; if (d < bd) { bd = d; best = s; }
        }
        if (best) chosen.push(best);
      }
      if (chosen.length >= 3) break;
    }
    for (const s of chosen) { s.t.type = 'bridge'; s.t.bdir = s.k; s.t.cross = { axis: s.k }; }
  }

  const nodes = [], portals = [], camps = [], pois = [], minis = [];
  const free = (t) => !t.node && !t.portal && !t.boss && !t.poi && !t.camp && !t.mini && !t.ramp && !t.scenery && !nearBridge(t);

  // ---- 4c. ramps: a ramp is a flat tile that climbs half a level toward the plateau (and is entered only along its slope).
  // Each plateau gets two to five of them, spread around its edge, so a plateau is never a closed fortress or a dead end.
  const canRamp = (x, k) => {
    if (!isWalkable(x) || x.ramp || x.type === 'bridge' || x.type === 'forest' || x.coast || !free(x)) return false;
    const n = at(x, k), d = at(x, (k + 3) % 6);
    if (!n || !d || !isWalkable(n) || !isWalkable(d) || n.lv !== x.lv + 1 || d.lv !== x.lv || n.ramp || d.ramp || n.type === 'bridge' || d.type === 'bridge') return false;
    return !nb(x).some((m) => m.ramp);
  };
  { const seenH = new Set();
    for (const t0 of tiles.filter((t) => t.lv === 1 && isWalkable(t))) {
      if (seenH.has(t0)) continue;
      const region = [t0], st = [t0]; seenH.add(t0);
      while (st.length) { const t = st.pop(); for (const n of nb(t)) if (n.lv === 1 && isWalkable(n) && !seenH.has(n)) { seenH.add(n); region.push(n); st.push(n); } }
      if (region.length < 3) { for (const t of region) { t.lv = 0; if (t.type === 'hill') t.type = 'grass'; } continue; }
      const cands = [];
      for (const n of region) for (let k = 0; k < 6; k++) { const x = at(n, k); if (x && canRamp(x, (k + 3) % 6)) cands.push({ x, up: (k + 3) % 6 }); }
      shuffle(cands);
      const want = Math.max(2, Math.min(5, Math.round(region.length / 8))), put = [];
      while (put.length < want && cands.length) {
        let bi = -1, bd = -1;
        cands.forEach((c, i) => { const dd = put.length ? Math.min(...put.map((p) => hexDist(p.x.q, p.x.r, c.x.q, c.x.r))) : 99; if (dd > bd) { bd = dd; bi = i; } });
        const c = cands.splice(bi, 1)[0]; if (put.length && bd < 4) break;
        if (canRamp(c.x, c.up)) { c.x.ramp = { up: c.up }; put.push(c); }
      }
    } }

  // pick the best tile that meets the rules; if nothing fits, loosen the distance a little rather than fail
  const pick = ({ dMin, dMax, rules = [], prefer = () => 0, types = null, coast = false }) => {
    for (let widen = 0; widen < 5; widen++) {
      const cand = shuffle(tiles.filter((t) => t.d >= dMin - widen && t.d <= Math.min(R - 2, dMax + widen) && t.d > START_R && free(t) && t.type !== 'water' && t.type !== 'bridge' && t.type !== 'mountain' && (coast || !t.shore) && (!types || types.includes(t.type))));
      let best = null, bs = -1e9;
      for (const t of cand) { if (!rules.every((f) => f(t))) continue; const s = rng() + prefer(t); if (s > bs) { bs = s; best = t; } }
      if (best) return best;
    }
    return null;
  };
  const addNode = (kind, t, amount) => { const n = { id: nodes.length, kind, tier: RES[kind].tier, q: t.q, r: t.r, amount }; t.node = n; nodes.push(n); return n; };
  const far = (list, min) => (t) => list.every((n) => hexDist(t.q, t.r, n.q, n.r) >= min);
  const near = (list, max) => (t) => list.some((n) => hexDist(t.q, t.r, n.q, n.r) <= max);
  const ofKind = (...ks) => nodes.filter((n) => ks.includes(n.kind));
  const mountainSide = (t) => nb(t).filter((n) => n.type === 'mountain').length;

  // ---- 5a. tier 1: wood and stone, close to the start and in different directions so the team splits up
  const a0 = rng() * Math.PI * 2;
  // forests are where wood grows: the starter grove is planted around the first wood node, and every other forest gets wood of its own
  const settle = (t, ty) => { t.type = t.lv ? 'hill' : ty; };
  const wt = pick({ dMin: 4, dMax: 6, rules: [(t) => angDiff(angOf(t.q, t.r), a0) < 0.5, (t) => t.lv === 0] });
  wt.type = 'forest'; addNode('wood', wt, 48);
  for (const n of shuffle(nb(wt))) if (free(n) && n.lv === 0 && isWalkable(n) && n.type !== 'bridge' && !n.shore && n.d > START_R && rng() < 0.65) n.type = 'forest';
  const aw = angOf(wt.q, wt.r), as = aw + (rng() < 0.5 ? 1 : -1) * (2.0 + rng() * 0.9);
  const st = pick({ dMin: 4, dMax: 7, rules: [(t) => angDiff(angOf(t.q, t.r), as) < 0.5, (t) => angDiff(angOf(t.q, t.r), aw) > 1.5] });
  settle(st, 'grass'); addNode('stone', st, 42);
  for (let i = 0; i < 6; i++) { const t = pick({ dMin: 5, dMax: 16, rules: [far(ofKind('stone'), 4)] }); if (t) { settle(t, 'grass'); addNode('stone', t, 75); } }
  const woodOut = () => {
    const seenW = new Set();
    for (const t0 of tiles.filter((t) => t.type === 'forest')) {
      if (seenW.has(t0)) continue; const reg = [t0], q = [t0]; seenW.add(t0);
      while (q.length) { const t = q.pop(); for (const n of nb(t)) if (n.type === 'forest' && !seenW.has(n)) { seenW.add(n); reg.push(n); q.push(n); } }
      if (reg.length < 3) continue;
      let have = reg.filter((t) => t.node).length; const want = Math.min(3, Math.ceil(reg.length / 10));
      for (const t of shuffle(reg.slice())) {
        if (have >= want) break;
        if (free(t) && t.lv === 0 && !t.shore && t.d > START_R && far(ofKind('wood'), 3)(t)) { addNode('wood', t, 60 + Math.floor(rng() * 5) * 10); have++; }
      }
    }
  };
  woodOut();
  for (let i = 0; ofKind('wood').length < 7 && i < 10; i++) {
    const t = pick({ dMin: 6, dMax: 17, rules: [far(ofKind('wood'), 4), (x) => x.lv === 0] });
    if (t) { t.type = 'forest'; for (const n of shuffle(nb(t))) if (free(n) && n.lv === 0 && isWalkable(n) && n.type !== 'bridge' && !n.shore && n.d > START_R && rng() < 0.6) n.type = 'forest'; addNode('wood', t, 80); }
  }
  // ---- 5b. tier 2: copper and iron beside the foothills, scaled up for Grand Isle expansion
  for (const [kind, anchor] of [['copper', 'stone'], ['iron', 'wood']]) {
    for (let i = 0; i < 6; i++) {
      const t = pick({ dMin: 9, dMax: 17, rules: [near(ofKind(anchor), 8), far(ofKind('copper', 'iron'), 4)], prefer: (x) => mountainSide(x) * 0.35 });
      if (t) { settle(t, 'grass'); addNode(kind, t, 60); }
    }
  }
  // ---- 5c. tier 3: silver and gold tucked against outer mountains
  for (const kind of ['silver', 'silver', 'silver', 'silver', 'gold', 'gold', 'gold', 'gold']) {
    const t = pick({ dMin: 14, dMax: R - 2, rules: [far(ofKind('silver', 'gold'), 5), near(ofKind('copper', 'iron'), 10)], prefer: (x) => mountainSide(x) * 0.5 });
    if (t) {
      settle(t, 'grass');
      if (!mountainSide(t)) for (const n of shuffle(nb(t))) if (n.d > t.d && free(n) && n.type !== 'water' && n.type !== 'bridge' && !n.coast && n.d > START_R + 2 && !nb(n).some((m) => m.ramp)) { n.type = 'mountain'; n.lv = 2; break; }
      addNode(kind, t, 32);
    }
  }
  // ---- 5d. tier 4: gems, the rarest, at the very edge
  for (let i = 0; i < 4; i++) { const t = pick({ dMin: R - 4, dMax: R - 2, rules: [far(ofKind('gems'), 10)], prefer: (x) => x.d * 0.08 }); if (t) { settle(t, 'grass'); addNode('gems', t, 14); } }
  // ---- spawn portals: 16 distributed portals across near-mid, mid-ring & outer-rim!
  // Sealing portals visibly stems the tide across the island while guaranteeing multi-angle horde pressure!
  const portalBands = [
    ...Array(6).fill([11, 15, 5]),
    ...Array(5).fill([15, 19, 5]),
    ...Array(5).fill([19, R - 2, 5]),
  ];
  for (const [dMin, dMax, minSep] of portalBands) {
    let t = null;
    for (const sep of [minSep, 4, 3]) {
      t = pick({
        dMin, dMax,
        rules: [
          (x) => portals.every((p) => hexDist(x.q, x.r, p.q, p.r) >= sep),
          far(nodes, 2),
          (x) => x.type !== 'mountain',
        ],
        prefer: (x) => rng() * 0.4,
      });
      if (t) break;
    }
    if (t) { settle(t, 'grass'); t.portal = { id: portals.length, q: t.q, r: t.r }; portals.push(t.portal); }
  }
  // ---- boss lair: wide open raid arena at the far end of Grand Isle (flattens surrounding pocket for 8-hero WoW mechanics!)
  const bt = pick({ dMin: R - 5, dMax: R - 2, rules: [far(nodes, 4), (x) => portals.every((p) => hexDist(x.q, x.r, p.q, p.r) > 5), (x) => x.type !== 'mountain'], prefer: (x) => x.d * 0.05 });
  let boss = null;
  if (bt) {
    settle(bt, 'grass'); bt.lv = 0; bt.boss = true; boss = { q: bt.q, r: bt.r };
    // Carve an open 2-hex-radius boss raid plateau so Pillars, Meteor Soaks & Rotating Lava Fissures have generous room
    for (const n of nb(bt)) {
      if (n.type !== 'water' && !n.node && !n.portal) { n.type = 'grass'; n.lv = 0; n.ramp = null; }
      for (const n2 of nb(n)) {
        if (n2 !== bt && n2.type === 'forest' && !n2.node && !n2.portal && rng() < 0.75) n2.type = 'grass';
      }
    }
  }
  // ---- 5 mini-boss strongholds spread across the mid & outer rings (keeps Inner Ring clear for clean base setup while punishing premature wandering!)
  for (let i = 0; i < 5; i++) {
    const t = pick({ dMin: 13, dMax: Math.min(R - 4, 20), rules: [far(nodes, 3), far(minis, 8), (x) => portals.every((p) => hexDist(x.q, x.r, p.q, p.r) > 4), (x) => !boss || hexDist(x.q, x.r, boss.q, boss.r) > 7, (x) => x.type !== 'mountain'] });
    if (t) { settle(t, 'grass'); t.mini = { q: t.q, r: t.r, id: minis.length }; minis.push(t.mini); }
  }
  // ---- guard camps beside the better resources, bigger the rarer
  for (const n of nodes.filter((x) => x.tier >= 2)) {
    const c = shuffle(nb(map.get(n.q + ',' + n.r))).find((t) => isWalkable(t) && free(t) && t.type !== 'bridge' && t.type !== 'forest' && !t.coast && t.d > START_R + 2);
    if (c) { c.camp = { q: c.q, r: c.r, n: n.tier === 2 ? 2 : n.tier === 3 ? 3 : 4, tier: n.tier }; camps.push(c.camp); }
  }
  // ---- 12 supply chests hidden across the larger island
  for (let i = 0; i < 12; i++) { const t = pick({ dMin: 6, dMax: R - 2, rules: [far(pois, 6)], types: ['grass'] }); if (t) { t.poi = { kind: 'chest', q: t.q, r: t.r, tier: t.d > 14 ? 2 : 1 }; pois.push(t.poi); } }

  // ---- 6. repair: no dead ends. Every walkable hex must keep two ways in and out (losing any single hex may not cut anything off).
  // The finder looks for such choke points, then tries small fixes near the worst one (another ramp, another bridge, lowering a plateau
  // tile, cutting a pass through a mountain) and keeps whichever fix helps most, until nothing is left or nothing helps.
  const nbI = tiles.map((t) => DIRS.map((_, k) => { const n = at(t, k); return n ? n.i : -1; }));
  const startI = map.get('0,0').i;
  const ent = (t) => t.node || t.portal || t.boss || t.poi || t.camp || t.mini;
  const sigTiles = (ts) => ts.length >= 4 || ts.some(ent);
  const analyse = () => {
    const n = tiles.length, disc = new Int32Array(n).fill(-1), low = new Int32Array(n), sz = new Int32Array(n), par = new Int32Array(n).fill(-1), order = [], arts = [], comps = [];
    const dfs = (v) => {
      disc[v] = low[v] = order.length; order.push(v); sz[v] = 1; let ch = 0, parts = null; const tv = tiles[v];
      for (let k = 0; k < 6; k++) {
        const u = nbI[v][k]; if (u < 0 || !canStep(tv, tiles[u], k)) continue;
        if (disc[u] < 0) {
          par[u] = v; ch++; dfs(u); sz[v] += sz[u]; if (low[u] < low[v]) low[v] = low[u];
          if (par[v] < 0 || low[u] >= disc[v]) (parts ||= []).push({ s: disc[u], n: sz[u] });
        } else if (u !== par[v] && disc[u] < low[v]) low[v] = disc[u];
      }
      if (parts && (par[v] >= 0 || ch >= 2)) arts.push({ v, parts });
    };
    for (let v = 0; v < n; v++) if (disc[v] < 0 && isWalkable(tiles[v])) { const s = order.length; dfs(v); comps.push({ s, n: sz[v] }); }
    // a "defect" is a whole stranded patch, or a single hex whose loss would strand a patch; patches of one to three plain hexes are ignored
    const bad = [], tl = (s, m) => order.slice(s, s + m).map((i) => tiles[i]);
    for (const c of comps) { if (disc[startI] >= c.s && disc[startI] < c.s + c.n) continue; const ts = tl(c.s, c.n); if (sigTiles(ts)) bad.push({ ts }); }
    for (const a of arts) for (const p of a.parts) { const ts = tl(p.s, p.n); if (sigTiles(ts)) { bad.push({ ts: [...ts, tiles[a.v]] }); break; } }
    return { bad, score: bad.length };
  };  const snap = (t) => ({ t, type: t.type, lv: t.lv, snow: t.snow, ramp: t.ramp, bdir: t.bdir, cross: t.cross });
  const mkOp = (ts, cost, fn) => ({ ts, cost, fn });
  const opsNear = (S) => {
    const inS = new Set(S.map((t) => t.i)), edge = S.length > 24 ? S.filter((t) => nb(t).some((n) => !inS.has(n.i))) : S, X = new Set();
    for (const t of edge) { X.add(t); for (const n of nb(t)) { X.add(n); for (const m of nb(n)) X.add(m); } }
    const ops = [], flat = new Set();
    for (const x of X) {
      if (x.type === 'mountain') {
        for (const lv of new Set(nb(x).filter(isWalkable).map((n) => n.lv))) ops.push(mkOp([x], 4, () => { x.type = lv ? 'hill' : 'grass'; x.lv = lv; x.snow = false; }));
      } else if (isWalkable(x) && x.type !== 'bridge' && !x.ramp) {
        for (let k = 0; k < 6; k++) if (canRamp(x, k)) ops.push(mkOp([x], 0, () => { x.ramp = { up: k }; }));
        if (x.lv === 1 && !flat.has(x)) {
          const reg = [x], seenR = new Set([x]); flat.add(x);
          for (let i = 0; i < reg.length && reg.length <= 40; i++) for (const m of nb(reg[i])) if (m.lv === 1 && isWalkable(m) && !seenR.has(m)) { seenR.add(m); flat.add(m); reg.push(m); }
          if (reg.length <= 40) {
            const ramps = [...new Set(reg.flatMap((m) => nb(m)).filter((m) => m.ramp && seenR.has(at(m, m.ramp.up))))];
            ops.push(mkOp([...reg, ...ramps], 5, () => { for (const m of reg) { m.lv = 0; if (m.type === 'hill') m.type = 'grass'; } for (const m of ramps) m.ramp = null; }));
          }
        }
      } else if (x.type === 'water' && x.river) {
        for (const k of bridgeAxes(x)) ops.push(mkOp([x], 1, () => { x.type = 'bridge'; x.bdir = k; x.cross = { axis: k }; }));
      }
    }
    return ops;
  };
  const stuck = new Set();
  for (let it = 0; it < 80; it++) {
    const cur = analyse(); if (!cur.score) break;
    const live = cur.bad.filter((b) => !stuck.has(b.ts[0].i)); if (!live.length) break;
    const worst = live.reduce((a, b) => (b.ts.length < a.ts.length ? b : a));
    const ops = shuffle(opsNear(worst.ts)).slice(0, 160); let best = null, bs = cur.score;
    for (const op of ops) {
      const s0 = op.ts.map(snap); op.fn(); const sc = analyse().score + op.cost * 0.001; for (const { t, ...s } of s0) Object.assign(t, s);
      if (sc < bs) { bs = sc; best = op; }
    }
    if (!best) { stuck.add(worst.ts[0].i); continue; }
    best.fn();
  }
  const fin = analyse(), pockets = fin.bad.length;
  if (globalThis.__dbg) console.log('repair', seed, 'bad', fin.bad.map((b) => b.ts.length).join(','));
  // ---- 7. seasons. Water = snow > summer > spring > fall: snow on and around snowy peaks (melt-water runoff), summer hugging snow and water,
  // spring next, fall far from either. A final pass makes the steps strictly ordered (no fall beside summer, summer between snow and spring).
  { const snowRock = (t) => t.type === 'mountain' && t.snow, wet = (t) => t.type === 'water' || t.type === 'bridge';
    for (const t of tiles) if (!wet(t) && t.type !== 'mountain' && nb(t).some(snowRock)) t.season = 3;
    const wd = new Map(), fr = tiles.filter((t) => wet(t) || snowRock(t) || t.season === 3 && !wet(t) && t.type !== 'mountain'); fr.forEach((t) => wd.set(t, 0));
    for (let i = 0; i < fr.length; i++) { const t = fr[i]; for (const n of nb(t)) if (!wd.has(n)) { wd.set(n, wd.get(t) + 1); fr.push(n); } }
    const L = tiles.filter((t) => !wet(t) && !snowRock(t) && wd.get(t) > 0);
    const p1 = pct(L.map((t) => wd.get(t)), 0.3), p2 = pct(L.map((t) => wd.get(t)), 0.78);
    for (const t of tiles) {
      if (snowRock(t)) { t.season = 3; continue; }
      if (wet(t) || (t.type !== 'mountain' && t.season === 3 && wd.get(t) === 0)) continue;
      const v = wd.get(t) + (fbm(t.x * 0.12 + sx, t.z * 0.12 + sy, seed + 500) - 0.5) * 3; let s = wd.get(t) <= 1 || v <= p1 ? 1 : v <= p2 ? 0 : 2;
      if (t.d <= 7 && s === 2) s = 0;
      t.season = s;
    }
    const soft = (t) => !wet(t) && !snowRock(t) && !(t.type !== 'mountain' && t.season === 3);
    for (let pass = 0; pass < 3; pass++) for (const t of tiles) {
      if (!soft(t)) continue; const ns = nb(t);
      if (t.season === 0 && ns.some((n) => n.season === 3)) t.season = 1;
      if (t.season === 2 && ns.some((n) => (n.season === 1 || n.season === 3) && !wet(n))) t.season = 0;
    }
    for (const t of tiles) if (wet(t)) { const c = [0, 0, 0, 0]; for (const n of nb(t)) if (!wet(n)) c[n.season]++; t.season = c.indexOf(Math.max(...c)); if (Math.max(...c) === 0) t.season = 1; }
    // a spring is snow-melt: the pond tile itself is a winter tile, so the water visibly starts in the snow
    for (const rv of rivers) {
      rv[0].season = 3;
      const ring = nb(rv[0]).filter((n) => !wet(n) && n.type !== 'mountain' && n.season !== 3);
      for (const n of ring) n.season = 1;
      for (const n of ring) for (const m of nb(n)) if (!wet(m) && m.type !== 'mountain' && m.season === 2) m.season = 0;
    }
    // rock colour steps outward from the snowy peaks: white cap, then blue-gray rock (winter palette), then plain gray rock (spring palette),
    // and only beyond that the warm brown of the local season
    const md = new Map(), mq = tiles.filter((t) => snowRock(t)); mq.forEach((t) => md.set(t, 0));
    for (let i = 0; i < mq.length; i++) for (const n of nb(mq[i])) if (n.type === 'mountain' && !md.has(n)) { md.set(n, md.get(mq[i]) + 1); mq.push(n); }
    for (const t of tiles) if (t.type === 'mountain' && !t.snow && md.has(t)) { const k = md.get(t); t.season = k === 1 ? 3 : k === 2 ? 0 : t.season; }
  }

  // ---- 8. roads: a few, the way settlers would have worn them. Only some places are joined (the starters, the nearest copper and iron,
  // most portals, some lairs, the odd rare find): the rest are for scouts to find. Joined places form a spanning tree (no loops);
  // junctions have at most three arms and never a tight fork. Flat ground is cheap, forest costs more, and a road already laid is cheap.
  const hubs = [map.get('0,0')], addHub = (p) => { const t = map.get(p.q + ',' + p.r); if (t && !hubs.includes(t)) hubs.push(t); }, first = {};
  for (const n of nodes) {
    const keep = n.kind === 'wood' || n.kind === 'stone' ? !first[n.kind] : n.tier === 2 ? !first[n.kind] || rng() < 0.3 : rng() < 0.18;
    first[n.kind] ||= n; if (keep) addHub(n);
  }
  const pk = portals.map((p) => rng() < 0.7); portals.forEach((p, i) => { if (pk[i] || pk.filter(Boolean).length < 2) { pk[i] = true; addHub(p); } });
  for (const m of minis) if (rng() < 0.5) addHub(m);
  if (boss && rng() < 0.55) addHub(boss);
  // A river tile can be bridged by the road itself: the road may enter it along any free axis and must leave straight out the far side,
  // so a bridge is laid wherever the road wants to cross instead of the road wandering to a ready-made one. Bridges close to another cost extra.
  const virt = (t) => t.type === 'water' && !!t.river && t.river.in !== null && !t.coast;
  const bridgeNear = (n) => tiles.some((b) => b.type === 'bridge' && hexDist(b.q, b.r, n.q, n.r) < 4);
  const enter = (a, n, k) => {
    if (virt(n)) return a.type === 'water' || !bridgeAxes(n).includes(k % 3) ? null : 5 + (bridgeNear(n) ? 30 : 0);
    if (n.type === 'water' || n.coast) return null;
    if (virt(a)) { if (!bridgeAxes(a).includes(k % 3)) return null; } else if (!canStep(a, n, k)) return null;
    let c = n.type === 'forest' ? 3.2 : n.type === 'hill' ? 1.4 : n.type === 'bridge' || n.ramp ? 1.5 : 1;
    if (!virt(a)) c += Math.max(0, (Math.abs(n.h - a.h) - 0.04) * 40);
    return n.road && n.road.size ? c * 0.25 : c;
  };
  const okSet = (s) => { if (s.size > 3) return false; if (s.size === 3) for (const e of s) if (s.has((e + 1) % 6)) return false; return true; };
  const roadLink = (a, b, strict) => {
    const K = (t) => t.q + ',' + t.r, g = new Map([[K(a), 0]]), from = new Map(), closed = new Set(), open = [a];
    while (open.length) {
      let bi = 0, bf = 1e9; for (let i = 0; i < open.length; i++) { const f = g.get(K(open[i])) + hexDist(open[i].q, open[i].r, b.q, b.r) * 0.9; if (f < bf) { bf = f; bi = i; } }
      const cur = open.splice(bi, 1)[0]; if (closed.has(K(cur))) continue; closed.add(K(cur));
      if (cur === b) { const out = []; let k = K(b); while (k) { const f = from.get(k); out.push(f ? { t: map.get(k), k: f.k } : { t: map.get(k) }); k = f ? K(f.p) : null; } return out.reverse(); }
      for (let k = 0; k < 6; k++) {
        const n = at(cur, k); if (!n) continue;
        if (virt(cur)) { const fr = from.get(K(cur)); if (!fr || fr.k !== k) continue; }
        let c = enter(cur, n, k); if (c === null) continue;
        if (strict) {
          const fr = from.get(K(cur)), cs = new Set(cur.road || []); if (fr) cs.add((fr.k + 3) % 6); cs.add(k);
          const ns = new Set(n.road || []); ns.add((k + 3) % 6);
          if (!okSet(cs) || !okSet(ns)) continue;
          if (cs.size === 2 && [...cs].some((e) => cs.has((e + 1) % 6))) c += 2.5;
        }
        const nd = g.get(K(cur)) + c; if (!g.has(K(n)) || nd < g.get(K(n))) { g.set(K(n), nd); from.set(K(n), { p: cur, k }); open.push(n); }
      }
    }
    return null;
  };
  let roadFail = 0;
  { const done = [hubs[0]], todo = hubs.slice(1);
    while (todo.length) {
      let bi = 0, bj = 0, bd = 1e9; todo.forEach((t, i) => done.forEach((d, j) => { const dd = hexDist(t.q, t.r, d.q, d.r); if (dd < bd) { bd = dd; bi = i; bj = j; } }));
      const t = todo.splice(bi, 1)[0], path = roadLink(done[bj], t, true) || roadLink(done[bj], t, false);
      if (!path) { roadFail++; continue; }
      for (const s of path) if (s.t.type === 'forest' && !s.t.node) s.t.type = 'grass';
      for (const s of path) if (virt(s.t)) { s.t.type = 'bridge'; s.t.bdir = s.k % 3; s.t.cross = { axis: s.k % 3 }; }
      for (let i = 1; i < path.length; i++) { const a = path[i - 1].t, b = path[i].t, k = path[i].k; (a.road ||= new Set()).add(k); (b.road ||= new Set()).add((k + 3) % 6); }
      done.push(t);
    }
  }
  // every wood needs a grove and every grove a wood node: tiny orphan patches become meadow, bigger ones get a node
  { const seenF = new Set();
    for (const t0 of tiles.filter((t) => t.type === 'forest')) {
      if (seenF.has(t0)) continue; const reg = [t0], st = [t0]; seenF.add(t0);
      while (st.length) { const t = st.pop(); for (const n of nb(t)) if (n.type === 'forest' && !seenF.has(n)) { seenF.add(n); reg.push(n); st.push(n); } }
      if (reg.some((t) => t.node)) continue;
      const spot = reg.filter((t) => free(t) && !(t.road && t.road.size)).sort((a, b) => hexDist(0, 0, a.q, a.r) - hexDist(0, 0, b.q, b.r))[0];
      if (reg.length <= 2 || !spot) reg.forEach((t) => { if (!t.node) t.type = 'grass'; }); else addNode('wood', spot, 80);
    } }
  // ---- 8b. scenery: places with a story but (for now) no prize. Abandoned caravans beside the roads, ruined hamlets, and wrecked outposts on high ground.
  // Later these can become capture-and-repair sites (restore a ruin to hold a choke point); today they only make the map feel lived in.
  const scenery = [];
  { const plan = [['caravan', 3, { dMin: 5, dMax: R - 3, types: ['grass'], rules: [(x) => nb(x).some((n) => n.road && n.road.size)], gap: 7 }],
      ['hamlet', 2, { dMin: 8, dMax: R - 3, types: ['grass'], rules: [(x) => nb(x).every((n) => n.type !== 'water')], gap: 9 }],
      ['outpost', 2, { dMin: 8, dMax: R - 3, types: ['grass', 'hill'], rules: [], gap: 9, prefer: (x) => x.lv * 0.6 }]];
    for (const [kind, n, o] of plan) for (let i = 0; i < n; i++) {
      const t = pick({ dMin: o.dMin, dMax: o.dMax, types: o.types, prefer: o.prefer, rules: [...o.rules, (x) => !(x.road && x.road.size) && !nearBridge(x), far(scenery, o.gap), far(camps, 3), far(pois, 3), far(nodes, 2), far(minis, 4)] });
      if (t) { t.scenery = { kind, q: t.q, r: t.r, rot: Math.floor(rng() * 6) }; scenery.push(t.scenery); }
    } }
  // clear the ground beside every bridge so no woods block the planks
  for (const b of tiles) if (b.type === 'bridge') for (const n of nb(b)) if (n.type === 'forest' && !busy(n)) n.type = 'grass';
  // ---- final tile for every hex: file + rotation + season, so rendering is a table lookup
  for (const t of tiles) {
    let f = 'hex_grass', rot = t.rot;
    t.y = t.lv * LV_H;
    if (t.ramp) { const u = t.ramp.up, rd = t.road; f = rd && rd.size === 2 && rd.has(u) && rd.has((u + 3) % 6) ? 'hex_road_A_sloped_low' : 'hex_grass_sloped_low'; rot = u; }
    else if (t.type === 'water' && !t.river) f = 'hex_water';
    else if (t.river && t.type === 'water') {
      const { in: i, out: o } = t.river, edges = riverEdges(t), mouth = isSea(at(t, o));
      // a mouth tile turns to face the sea (local side 0) and is cut for what sits either side of it: the beach continues (b) or it is open sea (s)
      const flanks = () => (isSea(at(t, (o + 1) % 6)) ? 's' : 'b') + (isSea(at(t, (o + 5) % 6)) ? 's' : 'b');
      if (edges.size >= 3) {
        const rt = riverTile(edges); f = rt.f; rot = rt.rot;
      } else if (i === null) { f = 'hex_river_C'; rot = (o + 3) % 6; }
      else if ((i + 3) % 6 === o) { f = mouth ? `hex_river_mouth_A_${flanks()}` : t.v < 0.5 ? 'hex_river_A' : 'hex_river_A_curvy'; rot = mouth ? o : i % 3; }
      else {
        const lo = (o - i + 6) % 6 === 2 ? i : o; f = 'hex_river_B'; rot = (lo + 5) % 6;
        if (mouth) { f = `hex_river_mouth_${(o - i + 6) % 6 === 2 ? 'Bm' : 'Bp'}_${flanks()}`; rot = o; }
      }
    } else if (t.type === 'bridge' && t.river) {
      const { in: i, out: o } = t.river;
      if ((i + 3) % 6 === o) { const e = i % 3; f = ((t.cross.axis - e + 3) % 3) === 1 ? 'hex_river_crossing_B' : 'hex_river_crossing_A'; rot = e; }
      else { f = 'hex_river_B'; const lo = (o - i + 6) % 6 === 2 ? i : o; rot = (lo + 5) % 6; }
    } else if (t.road && t.road.size && !t.coast) { const rt = roadTile(t.road); f = rt.f; rot = rt.rot; }
    else if (t.coast) {
      const sea = DIRS.map((_, k) => isSea(at(t, k))); let best = null;
      for (let s = 0; s < 6; s++) if (sea[s] && !sea[(s + 5) % 6]) { let L = 0; while (L < 6 && sea[(s + L) % 6]) L++; if (!best || L > best.L) best = { s, L: Math.min(L, 4) }; }
      if (best) { const [cf, base] = COAST[best.L]; f = cf; rot = (best.s - base + 6) % 6; }
    }
    t.tile = { f, rot, season: t.season };
  }

  // ---- 8. ship berths: sea hexes beside a walkable beach, spread around the compass; ships sail in from open water and land raiders
  const { dist } = flood({ map }, 0, 0), ships = [];
  const berths = shuffle(tiles.filter((s) => isSea(s) && s.e < R + 3 && nb(s).some((l) => l.coast && isWalkable(l) && !l.node && dist.has(l.q + ',' + l.r))));
  for (const s of berths) {
    if (ships.length >= 3) break;
    if (ships.some((o) => angDiff(angOf(o.q, o.r), angOf(s.q, s.r)) < 1.3)) continue;
    const kL = DIRS.findIndex((_, k) => { const l = at(s, k); return l && l.coast && isWalkable(l) && !l.node && dist.has(l.q + ',' + l.r); }), land = at(s, kL), k = (kL + 3) % 6;
    let far0 = s; for (let i = 0; i < 4; i++) { const n = at(far0, k); if (!n || !isSea(n)) break; far0 = n; }
    if (far0 === s) continue;
    ships.push({ id: ships.length, q: s.q, r: s.r, lq: land.q, lr: land.r, sq: far0.q, sr: far0.r });
  }
  const names = `${WORDS_A[Math.floor(hash(seed, 1, 5) * WORDS_A.length)]} ${WORDS_B[Math.floor(hash(seed, 2, 5) * WORDS_B.length)]}`;
  return { seed, R, tiles, map, nodes, portals, camps, pois, minis, boss, rivers, ships, scenery, roadFail, pockets, start: { q: 0, r: 0 }, name: names, nb, ridges: ridges.length, snowLine };
};

const validate = (w) => {
  const { dist } = flood(w, 0, 0), steps = (o) => dist.get(o.q + ',' + o.r);
  const pts = [...w.nodes, ...w.portals, ...w.minis, ...(w.boss ? [w.boss] : [])];
  const reach = pts.filter((p) => steps(p) === undefined);
  const wood = w.nodes.find((n) => n.kind === 'wood'), stone = w.nodes.find((n) => n.kind === 'stone');
  const byTier = (t) => w.nodes.filter((n) => n.tier === t);
  const nearest = (a) => (a.length ? Math.min(...a.map((n) => hexDist(0, 0, n.q, n.r))) : 0), near1 = nearest(byTier(1)), near2 = nearest(byTier(2)), near3 = nearest(byTier(3)), near4 = nearest(byTier(4));
  const mean = (a) => (a.length ? a.reduce((s, n) => s + hexDist(0, 0, n.q, n.r), 0) / a.length : 0);
  const mtn = (n) => w.nb(w.map.get(n.q + ',' + n.r)).some((t) => t.type === 'mountain' || t.type === 'forest' || t.type === 'hill');
  const rare = [...byTier(3), ...byTier(4)];
  const pAng = w.portals.flatMap((a, i) => w.portals.slice(i + 1).map((b) => angDiff(angOf(a.q, a.r), angOf(b.q, b.r))));
  const openNear = w.tiles.filter((t) => t.d <= 4 && t.type === 'grass').length;
  const cnt = [1, 2, 3, 4].map((t) => byTier(t).length);
  const sec = (n) => Math.round((steps(n) || 0) * 0.55);
  const crossings = w.tiles.filter((t) => t.type === 'bridge').length;
  const woodN = w.nodes.filter((n) => n.kind === 'wood').length, forestN = w.tiles.filter((t) => t.type === 'forest').length;
  let bareGroves = 0; { const sn = new Set(); for (const t0 of w.tiles) { if (t0.type !== 'forest' || sn.has(t0)) continue; const g = [t0]; sn.add(t0); for (let i = 0; i < g.length; i++) for (const n of w.nb(g[i])) if (n.type === 'forest' && !sn.has(n)) { sn.add(n); g.push(n); } if (!g.some((t) => t.node)) bareGroves++; } }
  const roadTiles = w.tiles.filter((t) => t.road && t.road.size).length;
  const snowy = w.rivers.filter((rv) => w.tiles.some((n) => n.type === 'mountain' && hexDist(n.q, n.r, rv[0].q, rv[0].r) <= 2)).length;
  return [
    { ok: !!wood && !!stone && steps(wood) <= 9 && steps(stone) <= 10, label: 'First two finds are close', detail: wood && stone ? `Wood ${sec(wood)}s and Stone ${sec(stone)}s from the start` : 'missing' },
    { ok: !!wood && !!stone && angDiff(angOf(wood.q, wood.r), angOf(stone.q, stone.r)) > 1.5, label: 'They lie in different directions', detail: 'forces the team to split and talk' },
    { ok: reach.length === 0, label: 'Everything can be reached on foot', detail: reach.length ? reach.length + ' unreachable' : `${pts.length} places, ${roadTiles} road hexes joining the busiest` },
    { ok: w.pockets === 0, label: 'Two ways in and out of everywhere', detail: w.pockets ? w.pockets + ' choke points left' : 'no dead ends, no one-way pockets' },
    { ok: woodN >= 5 && forestN >= 6 && bareGroves === 0, label: 'Forests are wood', detail: `${woodN} wood nodes, one in every grove (${forestN} forest hexes)` },
    { ok: near1 < near2 && near2 < near3 && near3 <= near4 + 0.01 && mean(byTier(2)) < mean(byTier(3)) && mean(byTier(3)) <= mean(byTier(4)) + 0.01, label: 'Rarer finds lie farther out', detail: [near1, near2, near3, near4].map((v) => v.toFixed(0)).join(' < ') + ' hexes to the nearest of each' },
    { ok: cnt[0] > cnt[1] && cnt[1] > cnt[2] && cnt[2] > cnt[3] && cnt[3] >= 1, label: 'Rarer finds are fewer', detail: cnt.join(' > ') + ' nodes per tier' },
    { ok: byTier(2).every((n) => w.nodes.some((o) => o.tier === 1 && hexDist(o.q, o.r, n.q, n.r) <= 8)), label: 'Tier 2 sits near tier 1', detail: 'copper and iron are a short trip from the starters' },
    { ok: rare.length > 0 && rare.filter(mtn).length / rare.length >= 0.7, label: 'Rare finds are tucked away', detail: 'behind rock or trees, so scouts have to look' },
    { ok: w.portals.length >= 6 && w.portals.every((p) => hexDist(0, 0, p.q, p.r) >= 10), label: 'Distributed portals ring the island (360°)', detail: `${w.portals.length} sealable portals across inner, mid & outer rings` },
    { ok: !!w.boss, label: 'A boss lair at the far edge', detail: w.boss ? `${hexDist(0, 0, w.boss.q, w.boss.r)} hexes out` : 'missing' },
    { ok: w.minis.length >= 4, label: 'Mini-boss strongholds guard the outer rings', detail: w.minis.map((m) => hexDist(0, 0, m.q, m.r)).join(', ') + ' hexes out' },
    { ok: w.rivers.length >= 2 && snowy === w.rivers.length && crossings >= w.rivers.length * 2, label: 'Rivers run from the snow to the sea, with bridges', detail: `${w.rivers.length} rivers, ${crossings} bridges` },
    { ok: w.ships.length >= 2, label: 'Ships can land raiders on the coast', detail: `${w.ships.length} berths` },
    { ok: openNear >= 20, label: 'Room to build at the start', detail: openNear + ' open grass hexes nearby' },
  ];
};

export const generate = (seed, { R = 25 } = {}) => {
  let w = null; const retries = [];
  for (let attempt = 0; attempt < 60; attempt++) {
    try { w = build(((seed * 7919 + attempt * 104729) >>> 0) || 1, R); } catch (e) { w = null; continue; }
    w.checks = validate(w); w.attempt = attempt + 1; w.seed = seed; w.retries = retries;     retries.push(w.checks.filter((c) => !c.ok).map((c) => c.label.slice(0, 18) + (c.label.startsWith('Rivers') || c.label.startsWith('Portals') ? ' ' + c.detail : '')));
    if (w.checks.every((c) => c.ok)) break;
  }
  w.flood = flood(w, 0, 0);
  return w;
};
