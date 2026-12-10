import { generate, DIRS } from '../sim/world-gen.js';
const seeds = process.argv.slice(2).map(Number);
for (const s of seeds) {
  const w = generate(s, { R: 20 });
  const mouths = w.tiles.filter((t) => t.tile.f.includes('mouth'));
  console.log(s, 'rivers', w.rivers.length, 'mouths', mouths.map((t) => t.tile.f.replace('hex_river_mouth_', '') + '@' + t.x.toFixed(0) + ',' + t.z.toFixed(0) + ' rot' + t.tile.rot).join(' '), 'srcLen', w.rivers.map((r) => r.length).join('/'));
}
