import fs from 'fs'; import path from 'path';
const root = 'V:/repo/kaykit-library/data/collection';
const out = []; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (!/fbx|unity|Animations|node_modules/i.test(f.name)) walk(p); } else if (/\.glb$/i.test(f.name) && /characters?[\\/]/i.test(p.replace(root, '').replace(/\\/g, '/') + '/')) out.push(p); } };
walk(root);
const sig = {};
for (const p of out) {
  const b = fs.readFileSync(p); const len = b.readUInt32LE(12); const j = JSON.parse(b.slice(20, 20 + len).toString());
  const skin = j.skins?.[0]; const names = skin ? skin.joints.map((i) => j.nodes[i].name) : [];
  const key = names.length + ':' + (names.includes('hips') ? 'hips' : names[0]) + ':' + names.filter((n) => /^(head|handslot\.r|handslot\.l|chest|upperarm\.l)$/.test(n)).join(',');
  const meshes = (j.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name)).join(' ');
  const anims = (j.animations || []).length;
  (sig[key] = sig[key] || []).push({ n: path.basename(p, '.glb'), anims, meshes });
}
for (const [k, v] of Object.entries(sig)) { console.log('\n== RIG', k); for (const c of v) console.log('  ', c.n.padEnd(24), 'anims', c.anims, '|', c.meshes.slice(0, 150)); }
