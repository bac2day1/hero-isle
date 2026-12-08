import fs from 'fs';
const dir = 'V:/repo/game1/pitch/assets/';
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.glb'))) {
  const b = fs.readFileSync(dir + f); const j = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString());
  const hot = (j.materials || []).filter((m) => (m.pbrMetallicRoughness?.metallicFactor ?? 1) > 0.2 || m.emissiveFactor);
  const all = (j.materials || []).map((m) => `${m.name}:m${m.pbrMetallicRoughness?.metallicFactor ?? 'u'}/r${m.pbrMetallicRoughness?.roughnessFactor ?? 'u'}`);
  if (hot.length) console.log(f.padEnd(24), all.join(' ').slice(0, 200));
}
