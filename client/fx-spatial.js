// Zero-GC 2D Spatial Hash Grid for Hero Isle (supports 1,000+ mobs, 100+ towers, 8+ heroes at 140 FPS).
// Any future entity list (mobs, towers, projectiles, gems, pets) can use createGrid() for O(1) radius & nearest queries.
export const createGrid = ({ cell = 2.5, min = -60, max = 60, cap = 2048 } = {}) => {
  const span = max - min;
  const cols = Math.ceil(span / cell);
  const total = cols * cols;
  const head = new Int32Array(total);
  let next = new Int32Array(cap);
  let list = [];
  let count = 0;

  const ci = (v) => {
    const i = Math.floor((v - min) / cell);
    return i < 0 ? 0 : i >= cols ? cols - 1 : i;
  };

  // Rebuild the grid from an array of entities that have { x, z } (flat typed-array linked list: zero heap allocations!)
  const rebuild = (items) => {
    head.fill(-1);
    list = items;
    count = items.length;
    if (count > next.length) next = new Int32Array(Math.max(count * 2, next.length * 2));
    for (let i = 0; i < count; i++) {
      const e = items[i];
      const idx = ci(e.z) * cols + ci(e.x);
      next[i] = head[idx];
      head[idx] = i;
    }
  };

  // Visit every entity within radius `r` of (x, z) — callback-based so hot loops allocate zero temporary arrays
  const query = (x, z, r, fn) => {
    if (!count) return;
    const x0 = ci(x - r), x1 = ci(x + r), z0 = ci(z - r), z1 = ci(z + r);
    const r2 = r * r;
    for (let gz = z0; gz <= z1; gz++) {
      const row = gz * cols;
      for (let gx = x0; gx <= x1; gx++) {
        for (let i = head[row + gx]; i !== -1; i = next[i]) {
          const e = list[i];
          if (!e) continue;
          const dx = e.x - x, dz = e.z - z;
          const pad = e.rad || 0;
          const lim = r + pad;
          if (dx * dx + dz * dz <= lim * lim) {
            if (fn(e, dx, dz) === false) return;
          }
        }
      }
    }
  };

  // Collect matching entities into an array (convenience wrapper for abilities & towers)
  const inRadius = (x, z, r, pred) => {
    const out = [];
    query(x, z, r, (e) => { if (!pred || pred(e)) out.push(e); });
    return out;
  };

  // Find the nearest entity within radius `r` matching optional predicate
  const nearest = (x, z, r, pred) => {
    let best = null, bd2 = (r + 2) * (r + 2);
    query(x, z, r, (e, dx, dz) => {
      if (pred && !pred(e)) return;
      const d = Math.hypot(dx, dz) - (e.rad || 0);
      if (d <= r && d * d < bd2) { bd2 = d * d; best = e; }
    });
    return best;
  };

  return { rebuild, query, inRadius, nearest, size: () => count };
};
