import fs from 'fs';
// which bones move each mesh? (vertex-weighted joint usage per mesh)
const f = process.argv[2], want = process.argv[3];
const b = fs.readFileSync(f), jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl).toString());
const bin = b.slice(20 + jl + 8);
const skin = j.skins[0], jn = skin.joints.map((i) => j.nodes[i].name);
const read = (ai) => { const a = j.accessors[ai], v = j.bufferViews[a.bufferView], comp = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], sz = { 5121: 1, 5123: 2, 5126: 4 }[a.componentType], stride = v.byteStride || comp * sz, base = (v.byteOffset || 0) + (a.byteOffset || 0), out = []; for (let i = 0; i < a.count; i++) { const r = []; for (let k = 0; k < comp; k++) { const o = base + i * stride + k * sz; r.push(a.componentType === 5126 ? bin.readFloatLE(o) : a.componentType === 5123 ? bin.readUInt16LE(o) : bin.readUInt8(o)); } out.push(r); } return out; };
for (const n of j.nodes) {
  if (n.mesh === undefined || (want && !j.meshes[n.mesh].name.includes(want))) continue;
  const p = j.meshes[n.mesh].primitives[0], J = read(p.attributes.JOINTS_0), W = read(p.attributes.WEIGHTS_0), P = read(p.attributes.POSITION), use = {};
  let ymin = 1e9, ymax = -1e9; P.forEach((q) => { ymin = Math.min(ymin, q[1]); ymax = Math.max(ymax, q[1]); });
  J.forEach((js, i) => js.forEach((jj, k) => { if (W[i][k] > 0.01) use[jn[jj]] = (use[jn[jj]] || 0) + W[i][k]; }));
  console.log(j.meshes[n.mesh].name, 'verts', P.length, 'y', ymin.toFixed(2), '..', ymax.toFixed(2), Object.entries(use).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => k + ':' + v.toFixed(0)).join(' '));
}
