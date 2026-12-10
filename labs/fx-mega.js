// Mega crowd: 1000 mobs, 200 towers and 8 heroes with full effects, built the way a shipping game would build it.
//  - mobs: animation is baked into a texture once, then every mob of a type is ONE draw call (the graphics card plays the animation)
//  - towers: static parts merged and instanced; turrets and arms rotate per instance
//  - effects: every spark, flame, smoke and bolt segment is a particle in a GPU pool (two draw calls for the whole battle)
//  - the meter reads real graphics-card time when the browser allows it
import {
  THREE, S, rand, clamp, V, scene, onTick, after, inst, char, equip, wpos, handBone, spot, renderer, camera, controls, sun, composer, clips,
} from '../client/fx-core.js';
import { hud } from '../client/fx-kit.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fuseParts } from './fx-roster.js';

const TIME = { value: 0 };
const FPS = 20;

// ------------------------------------------------------------------ GPU particle pool
class Pool {
  constructor(n, additive, order) {
    this.n = n; this.i = 0; this.lo = n; this.hi = -1; this.wrap = false; this.count = 0;
    const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv); g.instanceCount = n;
    this.a = {};
    for (const k of ['aP', 'aV', 'aC', 'aX']) { const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, at); this.a[k] = at; }
    for (let i = 0; i < n; i++) { this.a.aP.array[i * 4 + 3] = -1e6; this.a.aV.array[i * 4 + 3] = 1; }
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: TIME },
      vertexShader: `
        attribute vec4 aP; attribute vec4 aV; attribute vec4 aC; attribute vec4 aX;
        uniform float uTime; varying vec2 vUv; varying vec4 vCol; varying float vSeed;
        void main() {
          float age = uTime - aP.w; float k = age / aV.w;
          if (age < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float f = aX.y > 0.0 ? (1.0 - exp(-aX.y * age)) / aX.y : age;
          vec3 pos = aP.xyz + aV.xyz * f; pos.y -= 0.5 * aX.x * age * age;
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          mv.xy += position.xy * aC.w * (1.0 + aX.z * k);
          gl_Position = projectionMatrix * mv;
          vUv = uv; vSeed = aX.w;
          vCol = vec4(aC.rgb, pow(1.0 - k, 1.4) * smoothstep(0.0, 0.07, k));
        }`,
      fragmentShader: `
        varying vec2 vUv; varying vec4 vCol; varying float vSeed;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0; float d = dot(p, p);
          d *= 1.0 + 0.22 * sin(atan(p.y, p.x) * 3.0 + vSeed) + 0.1 * sin(atan(p.y, p.x) * 5.0 - vSeed * 2.0);
          float a = exp(-d * 3.6) * vCol.a; if (a < 0.004) discard;
          gl_FragColor = vec4(vCol.rgb, a);
        }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = order;
  }
  e(x, y, z, vx, vy, vz, life, size, r, g, b, grav = 0, drag = 0, grow = 0) {
    const i = this.i; this.i = (i + 1) % this.n; if (this.i === 0) this.wrap = true; if (i < this.lo) this.lo = i; if (i > this.hi) this.hi = i; this.count++;
    const o = i * 4, a = this.a;
    a.aP.array[o] = x; a.aP.array[o + 1] = y; a.aP.array[o + 2] = z; a.aP.array[o + 3] = TIME.value;
    a.aV.array[o] = vx; a.aV.array[o + 1] = vy; a.aV.array[o + 2] = vz; a.aV.array[o + 3] = life;
    a.aC.array[o] = r; a.aC.array[o + 1] = g; a.aC.array[o + 2] = b; a.aC.array[o + 3] = size;
    a.aX.array[o] = grav; a.aX.array[o + 1] = drag; a.aX.array[o + 2] = grow; a.aX.array[o + 3] = Math.random() * 6.28;
  }
  flush() {
    if (this.hi < this.lo) return;
    let lo = this.lo, hi = this.hi; if (this.wrap) { lo = 0; hi = this.n - 1; }
    for (const k in this.a) { const at = this.a[k]; at.clearUpdateRanges(); at.addUpdateRange(lo * 4, (hi - lo + 1) * 4); at.needsUpdate = true; }
    this.lo = this.n; this.hi = -1; this.wrap = false;
  }
}

// ------------------------------------------------------------------ baked-animation crowd
const VERT_HEAD = `attribute vec4 aAnim; attribute vec3 aTint; varying vec3 vTint; uniform highp sampler2D uVat; uniform float uTime;\n`;
const VERT_BODY = `
  vec3 transformed;
  {
    float len = abs(aAnim.y); bool lp = aAnim.y > 0.0;
    float f = lp ? (uTime * aAnim.w + aAnim.z) * ${FPS}.0 : (uTime - aAnim.z) * aAnim.w * ${FPS}.0;
    f = lp ? mod(f, len) : clamp(f, 0.0, len - 1.0);
    float f0 = floor(f); float f1 = lp ? mod(f0 + 1.0, len) : min(f0 + 1.0, len - 1.0);
    vec3 pa = texelFetch(uVat, ivec2(gl_VertexID, int(aAnim.x + f0)), 0).xyz;
    vec3 pb = texelFetch(uVat, ivec2(gl_VertexID, int(aAnim.x + f1)), 0).xyz;
    transformed = mix(pa, pb, f - f0);
    vTint = aTint;
  }`;
const patch = (tex) => (shader) => {
  shader.uniforms.uVat = { value: tex }; shader.uniforms.uTime = TIME;
  shader.vertexShader = VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', VERT_BODY);
  shader.fragmentShader = 'varying vec3 vTint;\n' + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vTint;');
};

const keepAttrs = (g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); if (!g.index) { const n = g.attributes.position.count, ix = new Uint32Array(n); for (let i = 0; i < n; i++) ix[i] = i; g.setIndex(new THREE.BufferAttribute(ix, 1)); } return g; };

// Bake a character (body + held weapon) through a list of clips into vertex textures.
const bakeChar = async (file, h, weaponFile, defs) => {
  const c = await char(file, h); c.mixer.sleep = true; c.wrap.position.set(0, 0, 0); c.wrap.rotation.set(0, 0, 0);
  if (weaponFile) await equip(c, weaponFile, 'r');
  fuseParts(c);
  let body = c.fused?.mesh; if (!body) c.body.traverse((o) => { if (o.isSkinnedMesh && !body) body = o; });
  const rigid = new Map(); c.body.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) { const k = o.material.uuid; if (!rigid.has(k)) rigid.set(k, { mat: o.material, meshes: [] }); rigid.get(k).meshes.push(o); } });
  const groups = [...rigid.values()].map((g) => {
    let off = 0; g.meshes.forEach((m) => { m.userData.off = off; off += m.geometry.attributes.position.count; }); g.V = off; return g;
  });
  const rows = defs.map((d) => { const clip = clips[d.name]; return { ...d, clip, F: Math.max(2, Math.round(clip.duration * FPS)) }; });
  const total = rows.reduce((s, r) => s + r.F, 0);
  const Vb = body.geometry.attributes.position.count;
  const dataB = new Float32Array(Vb * total * 4), dataG = groups.map((g) => new Float32Array(g.V * total * 4));
  const mx = new THREE.AnimationMixer(c.body), v = new THREE.Vector3();
  let row = 0;
  for (const r of rows) {
    r.start = row; const act = mx.clipAction(r.clip);
    for (let f = 0; f < r.F; f++) {
      act.reset(); act.play(); mx.setTime(r.loop ? f / r.F * r.clip.duration : f / (r.F - 1) * r.clip.duration);
      c.wrap.updateMatrixWorld(true); body.skeleton.update();
      for (let i = 0; i < Vb; i++) { body.getVertexPosition(i, v).applyMatrix4(body.matrixWorld); const o = (row * Vb + i) * 4; dataB[o] = v.x; dataB[o + 1] = v.y; dataB[o + 2] = v.z; dataB[o + 3] = 1; }
      groups.forEach((g, gi) => g.meshes.forEach((m) => { const pa = m.geometry.attributes.position; for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); const o = (row * g.V + m.userData.off + i) * 4; dataG[gi][o] = v.x; dataG[gi][o + 1] = v.y; dataG[gi][o + 2] = v.z; dataG[gi][o + 3] = 1; } }));
      row++;
    }
    act.stop();
  }
  mx.stopAllAction();
  const mkTex = (data, W) => { const t = new THREE.DataTexture(data, W, total, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
  const parts = [{ geo: keepAttrs(body.geometry.clone()), mat: body.material, tex: mkTex(dataB, Vb) }];
  groups.forEach((g, gi) => {
    const geos = g.meshes.map((m) => keepAttrs(m.geometry.clone()));
    parts.push({ geo: mergeGeometries(geos, false), mat: g.mat, tex: mkTex(dataG[gi], g.V) });
  });
  const clipTable = {}; rows.forEach((r) => { (clipTable[r.key] ||= []).push({ start: r.start, len: r.F, loop: r.loop }); });
  c.wrap.parent?.remove(c.wrap);
  return { parts, clipTable, verts: Vb, rows: total };
};

// ------------------------------------------------------------------ instanced towers
const towerLayers = async (file, turretName, armName) => {
  const o = await inst(file); o.updateMatrixWorld(true);
  const tn = turretName ? o.getObjectByName(turretName) : null, an = armName ? o.getObjectByName(armName) : null;
  const meshesOf = (root, stops) => { const out = []; const walk = (n) => { if (stops.includes(n)) return; if (n.isMesh) out.push(n); n.children.forEach(walk); }; walk(root); return out; };
  const relTo = (frame, n) => frame.matrixWorld.clone().invert().multiply(n.matrixWorld);
  const build = (meshes, frame) => {
    const byMat = new Map();
    for (const m of meshes) { const g = keepAttrs(m.geometry.clone()); g.applyMatrix4(relTo(frame, m)); if (!byMat.has(m.material)) byMat.set(m.material, []); byMat.get(m.material).push(g); }
    return [...byMat].map(([mat, geos]) => ({ geo: mergeGeometries(geos, false), mat }));
  };
  const stopsBase = [tn].filter(Boolean), stopsTurret = [an].filter(Boolean);
  return {
    base: build(meshesOf(o, stopsBase), o),
    turret: tn ? build(meshesOf(tn, stopsTurret), tn) : [],
    arm: an ? build(meshesOf(an, []), an) : [],
    turretLocal: tn ? relTo(o, tn) : null, armLocal: an && tn ? relTo(tn, an) : null,
  };
};

export default async function mega(ctx) {
  const { scenes, setStep, wait, goCam } = ctx;
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const ground = new THREE.Mesh(new THREE.CircleGeometry(110, 64), new THREE.MeshStandardMaterial({ color: 0x6f9a3c, roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; g.add(ground);
  const keep = await inst('building_castle_blue.gltf'); keep.scale.setScalar(1.6); g.add(keep);

  // ---- particles
  const ADD = new Pool(60000, true, 6), SMK = new Pool(24000, false, 5); g.add(SMK.mesh, ADD.mesh);
  const eA = (...a) => ADD.e(...a), eS = (...a) => SMK.e(...a);
  const rs = () => { const u = Math.random() * 2 - 1, a = Math.random() * 6.283, s = Math.sqrt(1 - u * u); return [s * Math.cos(a), u, s * Math.sin(a)]; };
  const sparksAt = (x, y, z, n, sp, col, life = 0.7, size = 0.1, up = 0.6) => { for (let i = 0; i < n; i++) { const [a, b, c] = rs(), s = sp * rand(0.4, 1); eA(x, y, z, a * s, Math.abs(b) * s * up + sp * 0.2, c * s, life * rand(0.6, 1.1), size * rand(0.7, 1.3), col[0], col[1], col[2], 20, 0.4); } };
  const smoke = (x, y, z, n, size, rise = 1.2, col = [0.34, 0.33, 0.32], spread = 0.6) => { for (let i = 0; i < n; i++) { const [a, , c] = rs(); eS(x + a * spread * 0.3, y, z + c * spread * 0.3, a * spread, rise * rand(0.5, 1.1), c * spread, rand(1.1, 2.0), size * rand(0.7, 1.2), col[0], col[1], col[2], -0.2, 1.2, 1.7); } };
  const dust = (x, z, n, sp, size = 0.8, col = [0.55, 0.45, 0.3]) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, s = sp * rand(0.5, 1); eS(x, 0.2, z, Math.cos(a) * s, rand(0.3, 1.2), Math.sin(a) * s, rand(0.6, 1.1), size * rand(0.7, 1.2), col[0], col[1], col[2], 0, 3.5, 1.4); } };
  const flames = (x, y, z, n, size, sp, life = 0.5) => { for (let i = 0; i < n; i++) { const [a, b, c] = rs(), s = sp * rand(0.3, 1); const hot = Math.random(); eA(x, y, z, a * s, Math.abs(b) * s + 0.8, c * s, life * rand(0.6, 1.2), size * rand(0.5, 1.0), 1.5 + hot * 0.4, 0.45 + hot * 0.5, 0.08 + hot * 0.12, -1.5, 2.5, 0.6); } };
  const explode = (x, y, z, s) => {
    eA(x, y + 0.4 * s, z, 0, 0, 0, 0.1, 1.0 * s, 1.4, 1.1, 0.6);
    flames(x, y + 0.3 * s, z, Math.round(10 * s), 1.0 * s, 4.2 * s, 0.55);
    sparksAt(x, y + 0.2, z, Math.round(10 * s), 9 * s ** 0.5, [3, 1.9, 0.7], 0.9, 0.09);
    smoke(x, y + 0.5, z, Math.round(5 * s), 1.2 * s, 1.6, [0.3, 0.29, 0.28], 1.4 * s);
    dust(x, z, Math.round(8 * s), 5.5 * s ** 0.5, 0.9 * s);
  };
  const bolt = (a, b, col = [0.8, 1.5, 3.1], thick = 1) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz), n = Math.max(3, Math.round(len / 0.45));
    const nx = -dz / (len || 1), nz = dx / (len || 1);
    for (let i = 0; i <= n; i++) {
      const t = i / n, j = (i === 0 || i === n) ? 0 : (Math.sin(t * 3.14) * 0.55 + 0.15) * (Math.random() * 2 - 1);
      const x = a[0] + dx * t + nx * j, y = a[1] + dy * t + (Math.random() - 0.5) * 0.3, z = a[2] + dz * t + nz * j;
      eA(x, y, z, 0, 0, 0, rand(0.14, 0.24), 0.5 * thick, col[0], col[1], col[2]); eA(x, y, z, 0, 0, 0, rand(0.1, 0.18), 0.2 * thick, 2.6, 2.6, 3.2);
      if (Math.random() < 0.18) eA(x, y, z, nx * rand(-3, 3), rand(0, 2), nz * rand(-3, 3), 0.3, 0.14, col[0], col[1], col[2], 8, 1);
    }
  };

  // ---- baked-animation mobs
  const MOB = [
    ['Skeleton_Warrior.glb', 'Skeleton_Blade.gltf'], ['Skeleton_Minion.glb', 'Skeleton_Axe.gltf'], ['Skeleton_Rogue.glb', 'Skeleton_Dagger.gltf'], ['Skeleton_Mage.glb', null],
  ];
  const DEFS = [{ key: 'run', name: 'Running_B', loop: true }, { key: 'atk', name: 'Melee_1H_Attack_Chop', loop: true }, { key: 'die', name: 'Skeletons_Death', loop: false }, { key: 'die', name: 'Death_A', loop: false }];
  const MAXM = 1000, CAP = MAXM / 4;
  const baking = hud('<div style="font:700 14px system-ui;background:rgba(12,18,30,.9);border:1px solid #ffffff44;border-radius:10px;padding:10px 16px">Baking animations into textures…</div>', 'left:50%;top:50%;transform:translate(-50%,-50%)');
  baking.on();
  const types = [];
  const PROXY = new THREE.CapsuleGeometry(0.26, 0.75, 1, 6); PROXY.translate(0, 0.7, 0);
  const PROXY_MAT = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  for (const [file, wfile] of MOB) {
    const b = await bakeChar(file, 1.4, wfile, DEFS);
    const anim = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4), tint = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3);
    anim.setUsage(THREE.DynamicDrawUsage); tint.setUsage(THREE.DynamicDrawUsage);
    const meshes = [];
    for (const p of b.parts) {
      p.geo.setAttribute('aAnim', anim); p.geo.setAttribute('aTint', tint);
      const mat = p.mat.clone(); mat.flatShading = true; mat.onBeforeCompile = patch(p.tex); mat.customProgramCacheKey = () => 'vat';
      const im = new THREE.InstancedMesh(p.geo, mat, CAP); im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true; im.count = 0;
      if (meshes[0]) im.instanceMatrix = meshes[0].instanceMatrix; else im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      g.add(im); meshes.push(im);
    }
    // Shadows use a tiny stand-in body so the heavy skeleton is drawn once, not twice.
    const proxy = new THREE.InstancedMesh(PROXY, PROXY_MAT, CAP); proxy.frustumCulled = false; proxy.castShadow = true; proxy.count = 0; proxy.instanceMatrix = meshes[0].instanceMatrix; g.add(proxy); meshes.push(proxy);
    types.push({ anim, tint, meshes, clip: b.clipTable, verts: b.verts, rows: b.rows, dirty: false });
  }
  baking.off();
  const mx = new Float32Array(MAXM), mz = new Float32Array(MAXM), my = new Float32Array(MAXM), myaw = new Float32Array(MAXM), msp = new Float32Array(MAXM), mstop = new Float32Array(MAXM), msc = new Float32Array(MAXM), mph = new Float32Array(MAXM), mt = new Float32Array(MAXM);
  const mhp = new Int8Array(MAXM), mst = new Uint8Array(MAXM);
  const setAnim = (i, st) => {
    const T = types[i & 3], o = (i >> 2) * 4, A = T.anim.array;
    const list = T.clip[st === 0 ? 'run' : st === 1 ? 'atk' : 'die'], cl = list[(Math.random() * list.length) | 0];
    A[o] = cl.start; A[o + 1] = cl.loop ? cl.len : -cl.len; A[o + 2] = cl.loop ? rand(0, 2) : TIME.value; A[o + 3] = st === 0 ? msp[i] / 4 : st === 1 ? rand(0.85, 1.15) : rand(0.9, 1.15); T.dirty = true; mst[i] = st;
  };
  const respawn = (i, far) => {
    const a = rand(0, 6.283), r = far ? rand(44, 80) : rand(14, 80); mx[i] = Math.cos(a) * r; mz[i] = Math.sin(a) * r; my[i] = 0; mt[i] = 0; mhp[i] = 2 + ((Math.random() * 3) | 0);
    msp[i] = rand(2.6, 5.4); mstop[i] = rand(2.5, 8); msc[i] = rand(0.88, 1.28); mph[i] = rand(0, 6.28); myaw[i] = Math.atan2(-mx[i], -mz[i]); setAnim(i, 0);
    const T = types[i & 3], o = (i >> 2) * 3, k = rand(0.78, 1.12); T.tint.array[o] = k * rand(0.92, 1.08); T.tint.array[o + 1] = k; T.tint.array[o + 2] = k * rand(0.9, 1.06); T.tint.needsUpdate = true;
  };
  for (let i = 0; i < MAXM; i++) respawn(i, false);

  // ---- spatial grid so 200 towers can find targets cheaply
  const GC = 8, GN = 28, GH = GN * GC / 2, gStart = new Int32Array(GN * GN + 1), gFill = new Int32Array(GN * GN), gIdx = new Int32Array(MAXM), gCell = new Int32Array(MAXM);
  const cellOf = (x, z) => clamp(((z + GH) / GC) | 0, 0, GN - 1) * GN + clamp(((x + GH) / GC) | 0, 0, GN - 1);
  let N = 0;
  const rebuild = () => {
    gStart.fill(0); let live = 0;
    for (let i = 0; i < N; i++) { if (mst[i] === 2) { gCell[i] = -1; continue; } const c = cellOf(mx[i], mz[i]); gCell[i] = c; gStart[c + 1]++; live++; }
    for (let c = 0; c < GN * GN; c++) gStart[c + 1] += gStart[c];
    gFill.fill(0);
    for (let i = 0; i < N; i++) { const c = gCell[i]; if (c < 0) continue; gIdx[gStart[c] + gFill[c]++] = i; }
    return live;
  };
  const each = (x, z, r, fn) => {
    const x0 = clamp(((x - r + GH) / GC) | 0, 0, GN - 1), x1 = clamp(((x + r + GH) / GC) | 0, 0, GN - 1), z0 = clamp(((z - r + GH) / GC) | 0, 0, GN - 1), z1 = clamp(((z + r + GH) / GC) | 0, 0, GN - 1), r2 = r * r;
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) { const c = cz * GN + cx; for (let j = gStart[c]; j < gStart[c + 1]; j++) { const i = gIdx[j]; const dx = mx[i] - x, dz = mz[i] - z, d2 = dx * dx + dz * dz; if (d2 < r2 && mst[i] !== 2) fn(i, d2); } }
  };
  const nearest = (x, z, r, skip = -1) => { let b = -1, bd = r * r; each(x, z, r, (i, d2) => { if (d2 < bd && i !== skip) { bd = d2; b = i; } }); return b; };
  let kills = 0;
  const hurt = (i, d) => {
    if (mst[i] === 2) return; mhp[i] -= d;
    if (mhp[i] <= 0) { setAnim(i, 2); mt[i] = 0; kills++; dust(mx[i], mz[i], 2, 1.4, 0.7); if (Math.random() < 0.5) eA(mx[i], 0.8, mz[i], 0, 3, 0, 0.5, 0.3, 2.4, 2, 0.9, 0, 0, 0); }
    else if (Math.random() < 0.4) eA(mx[i], 0.9, mz[i], 0, 0, 0, 0.1, 0.45, 1.6, 1.4, 0.8);
  };
  const splash = (x, z, r, d) => each(x, z, r, (i) => hurt(i, d));

  // ---- instanced towers
  const KINDS = [
    { file: 'building_tower_cannon_blue.gltf', turret: 'cannon_turret_blue', arm: null, tint: [1, 1, 1], cd: [1.4, 2.4], range: 24 },
    { file: 'building_tower_catapult_blue.gltf', turret: 'catapult_turret_blue', arm: 'catapult_arm_blue', tint: [1.1, 0.95, 0.8], cd: [3, 4.4], range: 30 },
    { file: 'building_tower_cannon_blue.gltf', turret: 'cannon_turret_blue', arm: null, tint: [0.55, 0.9, 1.7], cd: [0.8, 1.5], range: 20 },
  ];
  const MAXT = 200, TS = 1.1;
  const tx = new Float32Array(MAXT), tz = new Float32Array(MAXT), tk = new Uint8Array(MAXT), tcd = new Float32Array(MAXT), tyaw = new Float32Array(MAXT), tgt = new Int16Array(MAXT).fill(-1), trec = new Float32Array(MAXT), tarm = new Float32Array(MAXT), tarmv = new Float32Array(MAXT), tq = new Float32Array(MAXT);
  { let k = 0; for (let ring = 0; ring < 9 && k < MAXT; ring++) { const r = 9 + ring * 3.4, n = Math.floor(2 * Math.PI * r / 4.4); for (let j = 0; j < n && k < MAXT; j++, k++) { const a = j / n * 6.283 + ring * 0.37; tx[k] = Math.cos(a) * r; tz[k] = Math.sin(a) * r; tk[k] = ring % 3 === 1 ? (j % 2 ? 1 : 0) : ring % 3 === 2 ? 2 : 0; tcd[k] = rand(0, 2); tyaw[k] = Math.atan2(tx[k], tz[k]); } } }
  const kindObjs = [];
  const cache = {};
  for (const K of KINDS) {
    const key = K.file; cache[key] ||= await towerLayers(K.file, K.turret, K.arm); const L = cache[key];
    const mk = (parts, count) => parts.map((p) => { const im = new THREE.InstancedMesh(p.geo, p.mat, count); im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; im.count = 0; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(im); return im; });
    const idx = []; for (let i = 0; i < MAXT; i++) if (tk[i] === KINDS.indexOf(K)) idx.push(i);
    kindObjs.push({ K, L, idx, base: mk(L.base, idx.length), turret: mk(L.turret, idx.length), arm: mk(L.arm, idx.length) });
  }
  const tslot = new Int16Array(MAXT); kindObjs.forEach((ko) => ko.idx.forEach((i, s) => { tslot[i] = s; }));
  const M1 = new THREE.Matrix4(), M2 = new THREE.Matrix4(), M3 = new THREE.Matrix4(), col = new THREE.Color();
  let NT = 0;
  const tower = (ko, slot, i) => {
    M1.makeTranslation(tx[i], 0, tz[i]).multiply(M2.makeScale(TS, TS, TS));
    for (const im of ko.base) im.setMatrixAt(slot, M1);
    if (ko.L.turretLocal) {
      M3.copy(M1).multiply(ko.L.turretLocal).multiply(M2.makeRotationY(tyaw[i])); const m4 = M3.clone().multiply(M2.makeTranslation(0, 0, -trec[i]));
      for (const im of ko.turret) im.setMatrixAt(slot, m4);
      if (ko.arm.length) { const a = M3.clone().multiply(ko.L.armLocal).multiply(M2.makeRotationX(tarm[i])); for (const im of ko.arm) im.setMatrixAt(slot, a); }
    }
  };
  const colorTowers = () => kindObjs.forEach((ko) => { col.setRGB(...ko.K.tint); [...ko.base, ...ko.turret, ...ko.arm].forEach((im) => { for (let s = 0; s < ko.idx.length; s++) im.setColorAt(s, col); im.instanceColor.needsUpdate = true; }); });
  colorTowers();

  // ---- shots (balls and rocks have a body; glints are pure light)
  const ballGeo = new THREE.IcosahedronGeometry(0.2, 1), rockGeo = new THREE.IcosahedronGeometry(0.5, 0);
  const balls = new THREE.InstancedMesh(ballGeo, new THREE.MeshStandardMaterial({ color: 0x20242c, metalness: 0.6, roughness: 0.4 }), 700), rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ color: 0x6a5a4a, roughness: 1, flatShading: true }), 200);
  for (const im of [balls, rocks]) { im.frustumCulled = false; im.castShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.count = 0; g.add(im); }
  const shots = [];
  const G = 15;
  const launch = (type, fx, fy, fz, tx_, ty_, tz_, T, dmg, rad, extra = {}) => { shots.push({ type, x: fx, y: fy, z: fz, vx: (tx_ - fx) / T, vy: (ty_ - fy) / T + 0.5 * G * T, vz: (tz_ - fz) / T, tx: tx_, tz: tz_, t: 0, T, dmg, rad, ...extra }); };
  const lead = (i, T) => [mx[i] - mx[i] / (Math.hypot(mx[i], mz[i]) || 1) * msp[i] * T * (mst[i] === 0 ? 1 : 0), mz[i] - mz[i] / (Math.hypot(mx[i], mz[i]) || 1) * msp[i] * T * (mst[i] === 0 ? 1 : 0)];

  // ---- heroes
  const HEROF = [['Knight.glb', 'sword_2handed.gltf', 'whirl'], ['Ranger.glb', 'bow_withString.gltf', 'volley'], ['Mage.glb', 'staff.gltf', 'chain'], ['Mage.glb', 'wand.gltf', 'meteor'], ['Rogue.glb', 'Skeleton_Dagger.gltf', 'fan'], ['Barbarian.glb', null, 'quake'], ['Engineer.glb', 'hammer.gltf', 'quake'], ['Knight.glb', 'sword_1handed.gltf', 'whirl']];
  const heroes = [];
  for (let i = 0; i < 8; i++) {
    const [f, w, ab] = HEROF[i], c = await char(f, 1.7); g.add(c.wrap);
    if (w) await equip(c, w, i === 1 ? 'l' : 'r', i === 1 ? { rot: [0, 0, Math.PI] } : {}); fuseParts(c);
    if (c.fused) { c.fused.mesh.visible = true; c.fused.parts.forEach((p) => { p.visible = false; }); }
    const a = i / 8 * 6.283, r = 6.2; c.wrap.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); c.play('Idle_A'); c.wrap.visible = false; c.mixer.sleep = true;
    heroes.push({ c, ab, x: c.wrap.position.x, z: c.wrap.position.z, cd: rand(0.3, 1.5), tip: spot(handBone(c, 'r'), 0, 0.9, 0), i });
  }
  const hand = (h) => { const p = wpos(i2tip(h)); return [p.x, p.y, p.z]; };
  const i2tip = (h) => (h.ab === 'volley' ? handBone(h.c, 'l') : h.tip);
  let RM = 1, NH = 8;
  const ability = (h) => {
    h.cd = rand(1.0, 1.9) / RM; const c = h.c;
    const face = (i) => { c.wrap.rotation.y = Math.atan2(mx[i] - h.x, mz[i] - h.z); };
    const t0 = nearest(h.x, h.z, 24); if (t0 < 0) return;
    face(t0); const back = () => after(0.8, () => c.play('Idle_A', { fade: 0.2 }));
    if (h.ab === 'whirl') { c.play('Melee_2H_Attack_Spinning', { once: true, fade: 0.05 }); after(0.35, () => { dust(h.x, h.z, 26, 9, 1.1); sparksAt(h.x, 1.2, h.z, 30, 10, [3, 2.2, 1], 0.7, 0.1, 0.2); splash(h.x, h.z, 6.5, 3); }); back(); }
    else if (h.ab === 'quake') { c.play('Melee_1H_Attack_Chop', { once: true, fade: 0.05 }); after(0.3, () => { const px = h.x + Math.sin(c.wrap.rotation.y) * 2, pz = h.z + Math.cos(c.wrap.rotation.y) * 2; dust(px, pz, 30, 8, 1.2); sparksAt(px, 0.4, pz, 24, 9, [3, 1.6, 0.5], 0.8, 0.1); splash(px, pz, 5, 3); }); back(); }
    else if (h.ab === 'volley') {
      c.play('Ranged_Bow_Release', { once: true, fade: 0.05 }); back();
      after(0.25, () => { const [px, py, pz] = hand(h); for (let k = 0; k < 10; k++) { const i = nearest(h.x + rand(-6, 6), h.z + rand(-6, 6), 26); if (i < 0) break; const T = rand(0.28, 0.42); launch('glint', px, py, pz, mx[i], 0.9, mz[i], T, 3, 0, { mob: i, g: 2 }); } });
    }
    else if (h.ab === 'chain') {
      c.play('Ranged_Magic_Shoot', { once: true, fade: 0.05 }); back();
      after(0.28, () => { let [px, py, pz] = hand(h), cur = t0; const seen = new Set(); for (let k = 0; k < 7 && cur >= 0; k++) { bolt([px, py, pz], [mx[cur], 1, mz[cur]], [0.9, 1.5, 3.2]); hurt(cur, 3); sparksAt(mx[cur], 1, mz[cur], 6, 6, [1, 1.8, 3.2], 0.4, 0.08); seen.add(cur); px = mx[cur]; py = 1; pz = mz[cur]; let nx = -1, bd = 36; each(px, pz, 6, (i, d2) => { if (!seen.has(i) && d2 < bd) { bd = d2; nx = i; } }); cur = nx; } });
    }
    else if (h.ab === 'meteor') {
      c.play('Ranged_Magic_Shoot', { once: true, fade: 0.05 }); back();
      after(0.28, () => { const [px, py, pz] = hand(h), T = 0.55; const [lx, lz] = lead(t0, T); launch('fire', px, py, pz, lx, 0.3, lz, T, 4, 6.5, { g: 3 }); });
    }
    else if (h.ab === 'fan') {
      c.play('Throw', { once: true, fade: 0.05 }); back();
      after(0.25, () => { const [px, py, pz] = hand(h); for (let k = 0; k < 9; k++) { const a = c.wrap.rotation.y + (k - 4) * 0.12, d = rand(10, 20); launch('glint', px, py, pz, h.x + Math.sin(a) * d, 0.8, h.z + Math.cos(a) * d, 0.3, 2, 1.4, { g: 0, col: [3, 0.4, 0.4] }); } });
    }
  };

  // ---- main sim
  let live = 0;
  const grid = { tick: 0 }; let acc = 0, emitted = 0;
  onTick((dt, real) => {
    if (!g.visible) return;
    const d = Math.min(dt, 0.05); TIME.value += d; if (!d) return;
    live = rebuild();
    // mobs
    const mats = types.map((T) => T.meshes[0].instanceMatrix.array);
    for (let i = 0; i < N; i++) {
      const st = mst[i];
      if (st === 2) { mt[i] += d; if (mt[i] > 2.0) my[i] = -(mt[i] - 2.0) * 1.2; if (mt[i] > 3.2) respawn(i, true); }
      else {
        const x = mx[i], z = mz[i], r = Math.hypot(x, z);
        if (r > mstop[i]) { const ux = -x / r, uz = -z / r, sw = Math.sin(TIME.value * 1.3 + mph[i]) * 0.3, dx = ux - uz * sw, dz = uz + ux * sw; mx[i] += dx * msp[i] * d; mz[i] += dz * msp[i] * d; myaw[i] = Math.atan2(dx, dz); if (st !== 0) setAnim(i, 0); }
        else if (st !== 1) { setAnim(i, 1); myaw[i] = Math.atan2(-x, -z); }
      }
      const A = mats[i & 3], o = (i >> 2) * 16, c = Math.cos(myaw[i]), s = Math.sin(myaw[i]), k = msc[i];
      A[o] = c * k; A[o + 1] = 0; A[o + 2] = -s * k; A[o + 3] = 0; A[o + 4] = 0; A[o + 5] = k; A[o + 6] = 0; A[o + 7] = 0; A[o + 8] = s * k; A[o + 9] = 0; A[o + 10] = c * k; A[o + 11] = 0; A[o + 12] = mx[i]; A[o + 13] = my[i]; A[o + 14] = mz[i]; A[o + 15] = 1;
    }
    for (const T of types) { T.meshes[0].instanceMatrix.needsUpdate = true; if (T.dirty) { T.anim.needsUpdate = true; T.dirty = false; } }
    // towers
    for (let i = 0; i < NT; i++) {
      const ko = kindObjs[tk[i]], K = ko.K; tcd[i] -= d * RM; tq[i] -= d;
      if (tq[i] <= 0) { tq[i] = rand(0.2, 0.4); const j = nearest(tx[i], tz[i], K.range); tgt[i] = j; }
      let j = tgt[i]; if (j >= 0 && mst[j] === 2) { j = tgt[i] = -1; }
      trec[i] *= Math.exp(-d * 6); if (tk[i] === 1) tarm[i] += (0 - tarm[i]) * Math.min(1, d * 2.2);
      if (j >= 0) {
        const want = Math.atan2(mx[j] - tx[i], mz[j] - tz[i]); let df = want - tyaw[i]; df = Math.atan2(Math.sin(df), Math.cos(df)); tyaw[i] += clamp(df, -d * 4, d * 4);
        if (tcd[i] <= 0 && Math.abs(df) < 0.12) {
          tcd[i] = rand(K.cd[0], K.cd[1]); const sy = Math.sin(tyaw[i]), cy = Math.cos(tyaw[i]);
          if (tk[i] === 0) { const fx = tx[i] + sy * 1.4, fy = 2.5, fz = tz[i] + cy * 1.4, dist = Math.hypot(mx[j] - fx, mz[j] - fz), T = clamp(dist / 28, 0.25, 0.9), [lx, lz] = lead(j, T); launch('ball', fx, fy, fz, lx, 0.8, lz, T, 2, 2.6); trec[i] = 0.16; eA(fx, fy, fz, 0, 0, 0, 0.08, 0.9, 1.8, 1.3, 0.6); sparksAt(fx + sy * 0.3, fy, fz + cy * 0.3, 7, 8, [3, 2, 0.8], 0.4, 0.08); smoke(fx + sy * 0.4, fy, fz + cy * 0.4, 2, 0.5, 0.8); }
          else if (tk[i] === 1) { const fx = tx[i], fy = 3.2, fz = tz[i], dist = Math.hypot(mx[j] - fx, mz[j] - fz), T = clamp(0.8 + dist * 0.022, 0.9, 1.5), [lx, lz] = lead(j, T); launch('rock', fx, fy, fz, lx, 0.5, lz, T, 4, 5.5); tarm[i] = 2.4; dust(fx, fz, 3, 2, 0.6); }
          else { const fx = tx[i] + sy * 0.8, fy = 2.5, fz = tz[i] + cy * 0.8; let a = [fx, fy, fz], cur = j; const seen = new Set(); for (let h = 0; h < 3 && cur >= 0; h++) { bolt(a, [mx[cur], 1, mz[cur]], [0.5, 1.2, 3.4], 0.8); hurt(cur, 2); sparksAt(mx[cur], 0.9, mz[cur], 4, 5, [1, 1.8, 3.2], 0.35, 0.07); seen.add(cur); a = [mx[cur], 1, mz[cur]]; let nx = -1, bd = 25; each(a[0], a[2], 5, (q, d2) => { if (!seen.has(q) && d2 < bd) { bd = d2; nx = q; } }); cur = nx; } trec[i] = 0.05; }
        }
      }
      tower(ko, tslot[i], i);
    }
    for (const ko of kindObjs) { for (const im of [...ko.base, ...ko.turret, ...ko.arm]) im.instanceMatrix.needsUpdate = true; }
    // shots
    let nb = 0, nr = 0;
    for (let q = shots.length - 1; q >= 0; q--) {
      const s = shots[q]; s.t += d; const k = Math.min(1, s.t / s.T);
      s.x += s.vx * d; s.z += s.vz * d; s.y += s.vy * d; s.vy -= (s.g === 2 ? 2 : G) * d; const done = s.t >= s.T;
      if (s.type === 'glint') { const col = s.col || [3, 2.4, 1.1]; eA(s.x, s.y, s.z, 0, 0, 0, 0.22, 0.2, col[0], col[1], col[2]); eA(s.x, s.y, s.z, 0, 0, 0, 0.1, 0.34, 3, 3, 3); }
      else if (s.type === 'fire') { flames(s.x, s.y, s.z, 3, 0.9, 1.2, 0.4); smoke(s.x, s.y, s.z, 1, 0.9, 0.4); eA(s.x, s.y, s.z, 0, 0, 0, 0.1, 1.7, 3, 1.6, 0.5); }
      else if (s.type === 'ball') { eA(s.x, s.y, s.z, 0, 0, 0, 0.3, 0.26, 2.4, 1.1, 0.3, 0, 0, 0); if (Math.random() < 0.5) eS(s.x, s.y, s.z, 0, 0.3, 0, 0.7, 0.3, 0.4, 0.4, 0.4, 0, 1, 1.5); M1.makeTranslation(s.x, s.y, s.z); balls.setMatrixAt(nb++, M1); }
      else { eA(s.x, s.y, s.z, 0, 0, 0, 0.3, 0.5, 2.6, 1.2, 0.3); if (Math.random() < 0.6) eS(s.x, s.y, s.z, 0, 0.3, 0, 0.9, 0.5, 0.4, 0.4, 0.4, 0, 1, 1.6); M1.makeTranslation(s.x, s.y, s.z); rocks.setMatrixAt(nr++, M1); }
      if (done) {
        shots.splice(q, 1);
        if (s.type === 'glint') { if (s.mob !== undefined) hurt(s.mob, s.dmg); else splash(s.tx, s.tz, s.rad, s.dmg); sparksAt(s.tx, 0.8, s.tz, 5, 5, s.col || [3, 2.2, 0.9], 0.3, 0.07); }
        else if (s.type === 'fire') { explode(s.tx, 0, s.tz, 3.2); flames(s.tx, 0.5, s.tz, 30, 2.0, 6, 0.9); splash(s.tx, s.tz, s.rad, s.dmg); }
        else if (s.type === 'rock') { explode(s.tx, 0, s.tz, 2.2); splash(s.tx, s.tz, s.rad, s.dmg); }
        else { explode(s.tx, 0, s.tz, 1.0); splash(s.tx, s.tz, s.rad, s.dmg); }
      }
    }
    balls.count = nb; rocks.count = nr; balls.instanceMatrix.needsUpdate = nb > 0; rocks.instanceMatrix.needsUpdate = nr > 0;
    // heroes
    for (let i = 0; i < NH; i++) { const h = heroes[i]; h.cd -= d; if (h.cd <= 0) ability(h); }
    ADD.flush(); SMK.flush();
    acc += real; if (acc > 0.5) { acc = 0; }
  });

  // ---- sizing
  const setSizes = (m, t, h) => {
    N = m; NT = t; NH = h;
    types.forEach((T, ti) => { const c = Math.max(0, Math.ceil((N - ti) / 4)); T.meshes.forEach((im) => { im.count = c; }); });
    kindObjs.forEach((ko) => { const c = ko.idx.filter((i) => i < NT).length; [...ko.base, ...ko.turret, ...ko.arm].forEach((im) => { im.count = c; }); });
    heroes.forEach((hh, i) => { hh.c.wrap.visible = i < h; hh.c.mixer.sleep = i >= h; });
    for (let i = 0; i < MAXM; i++) if (i < m && mst[i] === 2 && mt[i] > 0.1 && false) respawn(i, false);
  };

  // ---- GPU timer, readout and benchmark
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let pend = [], gpuMs = 0, origRender = null, frameMs = 0, lastT = 0;
  const wrapRender = () => {
    if (origRender) return; origRender = composer.render.bind(composer);
    composer.render = (...a) => {
      let q = null; if (ext && pend.length < 6) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
      origRender(...a);
      if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pend.push(q); }
      for (let i = pend.length - 1; i >= 0; i--) { const p = pend[i]; if (gl.getQueryParameter(p, gl.QUERY_RESULT_AVAILABLE)) { if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(p, gl.QUERY_RESULT) / 1e6; gpuMs = gpuMs ? gpuMs * 0.85 + ms * 0.15 : ms; } gl.deleteQuery(p); pend.splice(i, 1); } }
    };
  };
  const unwrapRender = () => { if (origRender) { composer.render = origRender; origRender = null; } pend.forEach((p) => gl.deleteQuery(p)); pend = []; };
  const meter = hud('<div class="mm" style="min-width:250px;font:600 11px/1.55 system-ui,sans-serif;background:rgba(12,18,30,.86);border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:8px 10px"></div>', 'left:10px;top:10px');
  const bench = hud('<div class="mb" style="font:600 11px/1.5 system-ui,sans-serif;background:rgba(12,18,30,.9);border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:8px 12px;min-width:360px"></div>', 'right:10px;top:10px');
  let calls = 0, tris = 0, hacc = 0, rec = null, results = [], pr = Math.min(devicePixelRatio, 1.5), benchRun = 0;
  const gpuName = (() => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL).replace(/ANGLE \((.*?),.*/, '$1').replace(/\(0x.*?\)/, '') : 'unknown'; })();
  const setRes = (ratio) => {
    pr = ratio; const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight; renderer.setPixelRatio(ratio); composer.setPixelRatio?.(ratio); renderer.setSize(w, h, false); composer.setSize(w, h);
  };
  const fourK = () => Math.sqrt(3840 * 2160 / (renderer.domElement.clientWidth * renderer.domElement.clientHeight));
  const verdict = (ms) => (ms < 6.9 ? ['#7dffa0', '145+ fps'] : ms < 11 ? ['#d6ff7a', '90+ fps'] : ms < 16.7 ? ['#ffd34d', '60+ fps'] : ['#ff6a4a', 'under 60']);
  onTick((dt, real) => {
    if (!g.visible) { meter.off(); bench.off(); return; }
    meter.on(); calls = renderer.info.render.calls; tris = renderer.info.render.triangles; renderer.info.reset(); const nowT = performance.now(); if (lastT) frameMs = frameMs ? frameMs * 0.9 + (nowT - lastT) * 0.1 : nowT - lastT; lastT = nowT;
    if (rec) { rec.n++; rec.cpu += S.cpu; rec.gpu += gpuMs; rec.calls += calls; rec.tris += tris; rec.frame += frameMs; rec.em += ADD.count + SMK.count; }
    hacc += real; if (hacc > 0.4) {
      hacc = 0; const w = renderer.domElement.width, h = renderer.domElement.height, em = Math.round((ADD.count + SMK.count - (meter.last || 0)) / 0.4); meter.last = ADD.count + SMK.count;
      const [c1, w1] = verdict(gpuMs || S.cpu);
      meter.el.firstChild.innerHTML = `<div style="opacity:.75;letter-spacing:.1em;font-size:10px">ON SCREEN</div>${N} mobs (${live} alive) · ${NT} towers · ${NH} heroes<div style="margin-top:4px">Frame <b>${frameMs.toFixed(1)} ms</b> · JS <b>${S.cpu.toFixed(1)} ms</b></div><div>Graphics card <b style="color:${c1}">${gpuMs ? gpuMs.toFixed(1) + ' ms' : 'n/a'}</b> <span style="opacity:.8">${gpuMs ? w1 : ''}</span></div><div style="opacity:.9">Draw calls ${calls} · triangles ${(tris / 1e6).toFixed(2)}M</div><div style="opacity:.9">Particles ${(em / 1000).toFixed(1)}k/s · kills ${kills}</div><div style="opacity:.6;font-weight:500;font-size:10px">${w}×${h} px · ${gpuName}</div>`;
    }
  });
  renderer.info.autoReset = false;

  const SC = { calm: 0.35, normal: 1, extreme: 2.6 };
  const setAb = (k) => () => { RM = SC[k]; };
  const apply = (m, t, h) => async () => { benchRun++; rec = null; bench.off(); setSizes(m, t, h); };
  const render = () => '<table style="border-collapse:collapse;margin-top:4px;width:100%">' + results.map((r) => { const [col, w] = verdict(r.gpu || r.cpu); return `<tr><td style="padding:1px 6px 1px 0">${r.label}</td><td style="text-align:right;color:${col}">${r.gpu ? r.gpu.toFixed(1) + ' ms GPU' : '—'}</td><td style="text-align:right;padding-left:6px;opacity:.85">${r.cpu.toFixed(1)} ms JS</td><td style="text-align:right;padding-left:6px;opacity:.85">${r.calls} calls</td><td style="padding-left:6px;opacity:.8">${(r.em / 1000).toFixed(0)}k fx/s</td></tr>`; }).join('') + '</table>';
  const runBench = async () => {
    const id = ++benchRun; results = []; bench.on(); const el = bench.el.firstChild;
    const plan = [
      ['150·24·8 normal', 150, 24, 8, 'normal', 1], ['1000·200·8 calm', 1000, 200, 8, 'calm', 1], ['1000·200·8 normal', 1000, 200, 8, 'normal', 1], ['1000·200·8 EXTREME', 1000, 200, 8, 'extreme', 1], ['same at 4K pixels', 1000, 200, 8, 'extreme', 'k'],
    ];
    for (const [label, m, t, h, ab, res] of plan) {
      setRes(res === 'k' ? fourK() : Math.min(devicePixelRatio, 1.5)); RM = SC[ab]; setSizes(m, t, h);
      el.innerHTML = `<b>Testing</b> ${label}…` + render(); await wait(2.0); if (id !== benchRun) return;
      rec = { n: 0, cpu: 0, gpu: 0, calls: 0, tris: 0, frame: 0, em: 0 }; const e0 = ADD.count + SMK.count, t0 = performance.now(); await wait(3.5); const r = rec; rec = null; if (id !== benchRun) return;
      const secs = (performance.now() - t0) / 1000;
      results.push({ label, cpu: r.cpu / r.n, gpu: ext ? r.gpu / r.n : 0, calls: Math.round(r.calls / r.n), tris: r.tris / r.n, frame: r.frame / r.n, em: (ADD.count + SMK.count - e0) / secs, w: renderer.domElement.width, h: renderer.domElement.height });
      el.innerHTML = '<b>Benchmark</b>' + render();
    }
    setRes(Math.min(devicePixelRatio, 1.5)); RM = 1; setSizes(1000, 200, 8);
    el.innerHTML = '<b>Benchmark done</b>' + render(); window.megaResults = results;
  };

  scenes.mega = {
    group: g, title: 'Mega crowd', noGround: true,
    blurb: 'Your dream battle: 1000 skeletons, 200 towers and 8 heroes all firing their biggest effects at once, built with the tricks a shipping game would use. The meter shows real graphics-card time.',
    cam: [[0, 46, 70], [0, 0, 0]],
    enter: () => {
      scene.fog.near = 120; scene.fog.far = 260; camera.far = 340; camera.updateProjectionMatrix(); controls.maxDistance = 160; controls.minDistance = 4;
      sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.mapSize.set(4096, 4096);
      Object.assign(sun.shadow.camera, { left: -58, right: 58, top: 58, bottom: -58, near: 1, far: 200 }); sun.shadow.camera.updateProjectionMatrix(); sun.position.set(-40, 70, 36);
      wrapRender(); setSizes(N || 1000, NT || 200, NH || 8);
    },
    leave: () => {
      benchRun++; rec = null; meter.off(); bench.off(); unwrapRender(); controls.autoRotate = false; setRes(Math.min(devicePixelRatio, 1.5));
      scene.fog.near = 26; scene.fog.far = 60; camera.far = 120; camera.updateProjectionMatrix(); controls.maxDistance = 22; controls.minDistance = 3;
      sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); sun.shadow.camera.updateProjectionMatrix(); sun.position.set(-6, 12, 7);
      heroes.forEach((h) => { h.c.mixer.sleep = true; h.c.wrap.visible = false; }); setSizes(0, 0, 0);
    },
    buttons: [
      ['— Crowd size —'], ['Old target: 150 · 24 · 8', apply(150, 24, 8)], ['Big: 500 · 100 · 8', apply(500, 100, 8)], ['Your dream: 1000 · 200 · 8', apply(1000, 200, 8), 'go'],
      ['— Ability intensity —'], ['Calm', setAb('calm')], ['Normal', setAb('normal')], ['EXTREME: everything at once', setAb('extreme'), 'go'],
      ['— View —'], ['Wide', () => goCam([0, 46, 70], [0, 0, 0])], ['Ground level (hero view)', () => goCam([-14, 4.5, 20], [0, 1.5, -6])], ['Orbit slowly: on / off', () => { controls.autoRotate = !controls.autoRotate; controls.autoRotateSpeed = 0.8; }], ['Resolution: window / 4K pixels', () => setRes(pr > 1.6 ? Math.min(devicePixelRatio, 1.5) : fourK())],
      ['— Measure —'], ['📊 Run the benchmark (about 35 s)', runBench, 'go'],
    ],
    recipeTitle: 'How this fits in one frame',
    recipe: [
      ['Mobs.', 'Each skeleton type has its walk, attack and death baked into a texture. The graphics card plays it, so 250 skeletons are one draw call.'],
      ['Towers.', 'Bases are merged and instanced; each turret still turns, kicks and swings on its own.'],
      ['Effects.', 'Sparks, flames, smoke and lightning are particles in two GPU pools: about 84k slots, two draw calls.'],
      ['Heroes.', 'The 8 heroes are real animated characters, fused to one mesh each.'],
      ['Meter.', 'Frame time is what the player feels. Graphics-card time is the real limit.'],
    ],
    rules: ['Same skeletons, towers and heroes as everywhere else; only the way they are drawn changes.', 'Shadows follow the camera area and mobs share one shadow pass per type.'],
  };
  window.megaApi = { setSizes, setRes, fourK, setAb: (k) => { RM = SC[k]; }, stat: () => ({ N, NT, NH, live, gpuMs, frameMs, calls, tris, types: types.map((t) => [t.verts, t.rows]) }) };
}
