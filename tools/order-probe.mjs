import { generate } from '../sim/world-gen.js';
for (const seed of [7, 1000, 1234, 2024, 5555, 42, 99]) {
  const w = generate(seed, { R: 20 });
  const bad = w.checks.filter((c) => !c.ok).map((c) => c.label);
  const touch = w.rivers.filter((rv) => w.nb(rv[0]).some((n) => n.type === 'mountain' && n.snow)).length;
  const ms = w.tiles.filter((t) => t.type === 'mountain');
  let brownNextSnow = 0, winterBare = 0, gray = 0;
  for (const t of ms) {
    if (t.snow) { if (w.nb(t).some((n) => n.type === 'mountain' && !n.snow && (n.season === 1 || n.season === 2))) brownNextSnow++; continue; }
    if (t.season === 3) winterBare++; else if (t.season === 0) gray++;
  }
  console.log(seed, 'attempt', w.attempt, 'fails', bad.join('|') || 'none', 'rivers', w.rivers.length, 'srcOnSnow', touch, 'mtn', ms.length, 'snowPeaks', ms.filter((t) => t.snow).length, 'blueGray', winterBare, 'gray', gray, 'brownNextToSnow', brownNextSnow);
}
