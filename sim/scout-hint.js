// Where to look for a resource nobody has found yet: an honest scouting target (only explored hexes and the fog edge are used,
// never the hidden node positions) inside the band of the island where that resource can spawn. Shared by the bot commander
// (client/fx-ai.js) and the human Next-Objective HUD ("Find Silver — scout the mid ring NE"). Zero Three.js, zero DOM.
import { DIRS, isWalkable, hexDist, MID_RING, RES_BANDS, RES } from './world-gen.js';
import { compass } from './combat-rules.js';

// The band (hex distance from the island centre) to search first, and how to name it for players.
export const scoutBand = (kind, R) => {
  if (kind === 'silver' || kind === 'gold') return { min: MID_RING[0](R) - 2, max: MID_RING[1](R) + 2, ring: 'mid ring' }; // one of each is guaranteed here
  const b = RES_BANDS[kind]?.(R) || [3, R - 2];
  return { min: b[0], max: b[1], ring: b[0] >= 9 ? 'outer meadow' : 'meadow' };
};

// Nearest explored, walkable hex that borders fog, preferring hexes inside the band (each hex outside it costs like 4 hexes of walking).
// Falls back to the band sector with the most unexplored ground. Returns { x, z, q, r } or null.
// reach: optional Map/Set of walkable "q,r" keys reachable on foot (a frontier across water is useless); avoid: [{x,z}] spots to skip.
export const scoutTarget = ({ W, kind, isKnown, fromX = 0, fromZ = 0, band = null, reach = null, avoid = null }) => {
  if (!W?.tiles) return null;
  const R = W.R || 40, b = band || scoutBand(kind, R);
  let best = null, bestSc = 1e9;
  const unknownBySector = new Array(8).fill(0), sumX = new Array(8).fill(0), sumZ = new Array(8).fill(0);
  for (let i = 0; i < W.tiles.length; i++) {
    const t = W.tiles[i];
    if (!isWalkable(t)) continue;
    const h = hexDist(0, 0, t.q, t.r), gap = h < b.min ? b.min - h : h > b.max ? h - b.max : 0;
    if (!isKnown(t.x, t.z)) {
      if (!gap) { const s = (Math.round(Math.atan2(t.z, t.x) / (Math.PI / 4)) + 8) % 8; unknownBySector[s]++; sumX[s] += t.x; sumZ[s] += t.z; }
      continue;
    }
    if (i % 2) continue; // half the hexes are plenty for a frontier search
    let fog = false;
    for (let k = 0; k < 6 && !fog; k++) { const n = W.map.get((t.q + DIRS[k][0]) + ',' + (t.r + DIRS[k][1])); fog = !!(n && isWalkable(n) && !isKnown(n.x, n.z)); }
    if (!fog) continue;
    if (reach && !reach.has(t.q + ',' + t.r)) continue;
    if (avoid && avoid.some((a) => Math.hypot(a.x - t.x, a.z - t.z) < 10)) continue;
    const sc = Math.hypot(t.x - fromX, t.z - fromZ) + gap * 8;
    if (sc < bestSc) { bestSc = sc; best = t; }
  }
  if (best) return { x: best.x, z: best.z, q: best.q, r: best.r };
  let s = -1, m = 0; for (let k = 0; k < 8; k++) if (unknownBySector[k] > m) { m = unknownBySector[k]; s = k; }
  return s >= 0 ? { x: sumX[s] / m, z: sumZ[s] / m } : null;
};

// The words for the HUD. compass is from the Command Post (or wherever fromX/fromZ is).
export const scoutHint = ({ W, kind, isKnown, fromX = 0, fromZ = 0 }) => {
  const b = scoutBand(kind, W?.R || 40), t = scoutTarget({ W, kind, isKnown, fromX, fromZ, band: b });
  if (!t) return null;
  const dir = compass(t.x - fromX, t.z - fromZ), name = RES[kind]?.name || kind;
  return { kind, x: t.x, z: t.z, compass: dir, ring: b.ring, text: `Find ${name} — scout the ${b.ring} ${dir}` };
};
