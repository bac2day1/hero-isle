import fs from 'fs';
// how much do clips scale/translate the head bone? (scale != 1 makes hats float or sink relative to faces)
const rd = (f) => { const b = fs.readFileSync(f), jl = b.readUInt32LE(12); return { j: JSON.parse(b.slice(20, 20 + jl).toString()), bin: b.slice(20 + jl + 8) }; };
const acc = ({ j, bin }, i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], c = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type], base = (v.byteOffset || 0) + (a.byteOffset || 0), o = []; for (let n = 0; n < a.count; n++) { const r = []; for (let k = 0; k < c; k++) r.push(bin.readFloatLE(base + (n * c + k) * 4)); o.push(r); } return o; };
const bones = process.argv.slice(2).length ? process.argv.slice(2) : ['head'];
for (const set of ['General', 'MovementBasic', 'CombatMelee', 'CombatRanged', 'Special', 'MovementAdvanced', 'Simulation', 'Tools']) {
  const g = rd(`assets/anim/Rig_Medium_${set}.glb`);
  for (const an of g.j.animations) for (const ch of an.channels) {
    const nm = g.j.nodes[ch.target.node].name; if (!bones.includes(nm) || ch.target.path !== 'scale') continue;
    const v = acc(g, an.samplers[ch.sampler].output), mn = [0, 1, 2].map((k) => Math.min(...v.map((x) => x[k]))), mx = [0, 1, 2].map((k) => Math.max(...v.map((x) => x[k])));
    if (Math.max(...mx) > 1.02 || Math.min(...mn) < 0.98) console.log(set.padEnd(16), an.name.padEnd(36), nm, 'scale min', mn.map((x) => x.toFixed(2)).join(','), 'max', mx.map((x) => x.toFixed(2)).join(','));
  }
}
