import fs from 'fs';
for (const n of process.argv.slice(2)) {
  const b = fs.readFileSync(n), len = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + len).toString());
  console.log('==', n, 'meshes:', j.meshes.map((m) => m.name).join(', '));
  const walk = (i, d) => { const o = j.nodes[i]; console.log(' '.repeat(d * 2) + (o.name || '?') + (o.mesh !== undefined ? '  [mesh ' + j.meshes[o.mesh].name + ']' : '')); (o.children || []).forEach((c) => walk(c, d + 1)); };
  j.scenes[0].nodes.forEach((i) => walk(i, 0));
}
