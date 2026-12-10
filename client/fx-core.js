// FX lab engine: renderer + bloom, physical sparks/debris, fresnel shells, ribbons (trails + lightning),
// springs, hit-stop, camera shake and a small synth for sound. No 2D overlay particles: everything is lit 3D.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createGpuFx } from './fx-gpu-fx.js';

export { THREE };
const loadSfx = () => { try { const v = localStorage.getItem('sfxOn'); return v === null ? false : JSON.parse(v); } catch { return false; } };
export const S = { juice: true, sound: loadSfx(), slow: 1, freeze: 0, trauma: 0, time: 0, cpu: 0 };
export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeOut = (t) => 1 - (1 - t) ** 3;
export const easeBack = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const randUnit = () => { const v = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)); return v.lengthSq() < 1e-4 ? V(0, 1, 0) : v.normalize(); };
export const hot = (c, m = 1) => new THREE.Color(c).multiplyScalar(m);

// ---------- 4K / 144Hz graphics presets (matching laser-league's proven LAN 4K setup + Phase 4 dynamic 4K scale) ----------
export const GFX_PRESETS = {
  comp:  { label: '⚡ 144Hz MAX', dpr: 1.0, bloomDiv: 2, direct: true,  shadow: 1024, shadowSkip: 4, dynRes: true },
  high:  { label: '✨ 4K High',   dpr: 1.5, bloomDiv: 2, direct: false, shadow: 1024, shadowSkip: 3, dynRes: true },
  ultra: { label: '💎 Ultra',     dpr: 2.0, bloomDiv: 2, direct: false, shadow: 2048, shadowSkip: 1, dynRes: false },
};
let gfxName = (() => { try { const v = localStorage.getItem('hi-gfx'); return GFX_PRESETS[v] ? v : 'high'; } catch { return 'high'; } })();
let gfxCfg = GFX_PRESETS[gfxName];
let resScale = 1.0, dynTimer = 0;
export const getQuality = () => gfxName;
export const getResScale = () => resScale;

// ---------- renderer, camera, glow ----------
export const stage = document.getElementById('stage');
export const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, gfxCfg.dpr));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
stage.appendChild(renderer.domElement);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x141b2b);
scene.fog = new THREE.Fog(0x141b2b, 26, 60);
export const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 120);
camera.position.set(6, 5, 9);
export const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.49;
controls.minDistance = 3;
controls.maxDistance = 22;
controls.target.set(0, 1, 0);

export const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
export const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.6, 0.5, 1.05);
composer.addPass(bloom);
composer.addPass(new OutputPass());

scene.add(new THREE.HemisphereLight(0xcfdcff, 0x5a4a38, 1.1));
export const sun = new THREE.DirectionalLight(0xfff0dc, 1.25);
sun.position.set(-6, 12, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(gfxCfg.shadow, gfxCfg.shadow);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
sun.shadow.bias = -0.0004;
scene.add(sun);

const fit = () => {
  const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight);
  const dpr = Math.min(devicePixelRatio || 1, gfxCfg.dpr) * (gfxCfg.dynRes ? resScale : 1);
  renderer.setPixelRatio(Math.max(0.6, dpr));
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  // Half-res bloom slashes 4K bloom pixel fill-rate by 75% while keeping identical soft glow
  bloom.setSize(Math.max(1, Math.ceil(w / gfxCfg.bloomDiv)), Math.max(1, Math.ceil(h / gfxCfg.bloomDiv)));
  camera.aspect = w / h;
  camera.fov = camera.aspect >= 1.5 ? 32 : Math.min(62, 32 * (1.5 / camera.aspect) ** 0.8);
  camera.updateProjectionMatrix();
};
export const setQuality = (q) => {
  if (!GFX_PRESETS[q]) return gfxName;
  gfxName = q; gfxCfg = GFX_PRESETS[q]; resScale = 1.0;
  try { localStorage.setItem('hi-gfx', q); } catch {}
  if (sun.shadow.mapSize.x !== gfxCfg.shadow) {
    sun.shadow.mapSize.set(gfxCfg.shadow, gfxCfg.shadow);
    sun.shadow.map?.dispose(); sun.shadow.map = null;
  }
  renderer.shadowMap.needsUpdate = true;
  fit();
  return gfxName;
};
window.__gfx = { presets: GFX_PRESETS, get: getQuality, set: setQuality, getResScale };
new ResizeObserver(fit).observe(stage);
fit();

// ---------- loading ----------
const loader = new GLTFLoader();
const cache = new Map();
// Tiles you edit by hand go in assets/custom (same file name); the dev server lists that folder and the lab loads those instead of the stock ones.
const customList = fetch('/__custom').then((r) => (r.ok ? r.json() : [])).catch(() => []);
export const load = (f) => {
  if (!cache.has(f)) cache.set(f, customList.then((list) => new Promise((res, rej) => loader.load((list.includes(f) ? '/assets/custom/' : '/assets/') + f, res, undefined, rej))));
  return cache.get(f);
};
export const ownMats = (o) => o.traverse((m) => {
  if (!m.material) return;
  m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
  for (const x of [].concat(m.material)) x.userData.base = x.color ? x.color.clone() : null;
});
export const shadowize = (o) => o.traverse((m) => { if (m.isMesh || m.isSkinnedMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });
export const inst = async (f) => { const g = await load(f); const o = cloneSkinned(g.scene); ownMats(o); shadowize(o); return o; };
export const node = (o, name) => o.getObjectByName(name);
const mats = (o) => { const a = []; o.traverse((m) => { if (m.material) a.push(...[].concat(m.material)); }); return a; };
export const setEmissive = (o, color, k) => { for (const m of mats(o)) if (m.emissive) { m.emissive.set(color); m.emissiveIntensity = k; } };
export const tint = (o, k) => { for (const m of mats(o)) if (m.color && m.userData.base) m.color.copy(m.userData.base).multiplyScalar(k); };

// shared animation clips (every medium-rig hero and mob uses the same skeleton)
export const clips = {};
// the golems use the Large skeleton, whose bones are proportioned differently: it must get the Large clips, never the Medium ones
export const largeClips = {};
const LARGE_ALIAS = {
  Hit_B: 'Hit_A', Death_B: 'Death_A', Running_B: 'Running_A', Walking_B: 'Walking_A', Walking_C: 'Walking_A', Idle_B: 'Idle_B',
  Melee_2H_Attack_Chop: 'Melee_2H_Attack', Melee_2H_Attack_Slice: 'Melee_2H_Slam', Melee_2H_Attack_Spin: 'Melee_Unarmed_Smash', Melee_2H_Attack_Spinning: 'Melee_Unarmed_Smash',
  Melee_1H_Attack_Chop: 'Melee_1H_Slash', Melee_1H_Attack_Slice_Horizontal: 'Melee_1H_Slash', Melee_1H_Attack_Slice_Diagonal: 'Melee_1H_Slash', Melee_1H_Attack_Stab: 'Melee_1H_Stab',
  Melee_Unarmed_Attack_Punch_A: 'Melee_Unarmed_Punch', Melee_Unarmed_Attack_Kick: 'Melee_Unarmed_Kick', Ranged_Magic_Summon: 'Melee_2H_Slam', Ranged_Magic_Raise: 'Flexing', Cheering: 'Flexing', Waving: 'Flexing',
  Jump_Full_Short: 'Dodge_Forward', Jump_Full_Long: 'Dodge_Forward', Spawn_Ground: 'Idle_A', Spawn_Air: 'Idle_A', Throw: 'Melee_2H_Slam', Interact: 'Idle_B', Use_Item: 'Idle_B', Melee_Block_Attack: 'Melee_2H_Slam',
};
const SKEL_CLIP = { Spawn_Ground: 'Skeletons_Spawn_Ground', Death_A: 'Skeletons_Death', Death_B: 'Skeletons_Death' };
export const ready = (async () => {
  const sets = await Promise.all(['MovementBasic', 'CombatMelee', 'General', 'CombatRanged', 'Simulation', 'Tools', 'Special', 'MovementAdvanced'].map((n) => load(`anim/Rig_Medium_${n}.glb`)));
  for (const s of sets) for (const c of s.animations) clips[c.name] = c;
  const big = await Promise.all(['MovementBasic', 'CombatMelee', 'General', 'MovementAdvanced', 'Simulation'].map((n) => load(`anim/Rig_Large_${n}.glb`)));
  for (const s of big) for (const c of s.animations) largeClips[c.name] = c;
  for (const [k, v] of Object.entries(LARGE_ALIAS)) if (!largeClips[k] && largeClips[v]) largeClips[k] = largeClips[v];
})();
const mixers = [];
const MESH_FIX = { 'Mage.glb': { Mage_Hat: [0.2, 0, 0.25] } }; // [lift, forward, tilt radians]
export const char = async (file, h) => {
  await ready;
  const o = await inst(file);
  const box = new THREE.Box3().setFromObject(o);
  const wrap = new THREE.Group();
  o.scale.setScalar(h / (box.getSize(V()).y || 1));
  // asset fixes (verified in herotest.html): the Mage's hat sits low enough that the hair pokes through the brim, so lift it and tip it back a little.
  // Geometry is shared by every clone, so each one is changed once.
  for (const [mesh, [dy, dz, rx]] of Object.entries(MESH_FIX[file] || {})) o.traverse((m) => {
    if (m.name !== mesh || !m.geometry || m.geometry.userData.fixed) return;
    m.geometry = m.geometry.clone(); m.geometry.userData.fixed = true; m.geometry.translate(0, -1.5, 0); m.geometry.rotateX(rx); m.geometry.translate(0, 1.5 + dy, dz);
  });
  // gold and chrome armour (Paladin, Black Knight) is fully metallic, but with no scene reflections metal renders almost black with harsh glints.
  // Keep a little sheen and let the sky light carry the colour. Materials are shared by every clone, so each is changed once.
  o.traverse((m) => {
    for (const mt of [].concat(m.material || [])) {
      if (mt.userData.tamed || !mt.isMeshStandardMaterial) continue;
      mt.userData.tamed = true;
      if (mt.metalness > 0.2) { mt.metalness = 0.15; mt.roughness = Math.max(mt.roughness, 0.55); }
    }
  });
  wrap.add(o);
  scene.add(wrap);
  const mixer = new THREE.AnimationMixer(o);
  mixers.push(mixer);
  const acts = {};
  let cur = null;
  let large = false; o.traverse((n) => { if (n.name === 'Rig_Large') large = true; });
  const set = large ? largeClips : clips;
  // skeletons have their own rise-from-the-dirt and collapse-into-bones clips; every system that asks for the generic ones gets these
  const skel = !large && /skeleton/i.test(file);
  const pick = (n) => (skel && SKEL_CLIP[n] && set[SKEL_CLIP[n]] ? SKEL_CLIP[n] : n);
  const play = (name0, { once = false, speed = 1, fade = 0.12 } = {}) => {
    const name = pick(name0), c = set[name];
    if (!c) return null;
    const a = (acts[name] ||= mixer.clipAction(c));
    a.timeScale = speed;
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    a.clampWhenFinished = once;
    if (fade <= 0 || mixer.sleep) {
      // hard switch when sleeping or zero-fade: stop and disable every other clip immediately so clamped death/spawn clips can never stick
      for (const k in acts) if (acts[k] !== a) { acts[k].stop(); acts[k].enabled = false; acts[k].setEffectiveWeight(0); }
      a.reset().setEffectiveWeight(1).play();
      mixer.update(0);
    } else {
      // stop any stale third clip (e.g. an older clamped Death) so only cur -> a cross-fades
      for (const k in acts) { const o = acts[k]; if (o !== a && o !== cur) { o.stop(); o.enabled = false; o.setEffectiveWeight(0); } }
      if (cur && cur !== a) cur.fadeOut(fade);
      if (cur !== a || once) a.reset().setEffectiveWeight(1).fadeIn(fade).play();
    }
    cur = a;
    return a;
  };
  const resetPose = () => { for (const k in acts) { acts[k].stop(); acts[k].enabled = false; acts[k].setEffectiveWeight(0); } mixer.stopAllAction(); cur = null; };
  return { wrap, body: o, play, resetPose, mixer, large, skel, dur: (n) => set[pick(n)]?.duration || 1 };
};

// ---------- tiny spring ----------
export class Spring {
  constructor(k = 220, d = 14, x = 0) { Object.assign(this, { k, d, x, v: 0, to: x }); }
  step(dt) {
    const n = Math.ceil(dt / 0.008) || 1, h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (-this.k * (this.x - this.to) - this.d * this.v) * h; this.x += this.v * h; }
    return this.x;
  }
}

// ---------- effect list ----------
const live = [];
const ticks = [];
export const onTick = (fn) => ticks.push(fn);
export const spawn = (fx) => { live.push(fx); return fx; };
export const after = (sec, fn) => { let t = 0; spawn({ update: (dt) => { t += dt; if (t >= sec) { fn(); return false; } return true; } }); };
export const afterReal = (sec, fn) => setTimeout(fn, sec * 1000);

// Melee fighters close the gap instead of swinging from a distance.
// standPoint: the spot `reach` short of the target, on the line from where the fighter is now.
export const standPoint = (from, target, reach) => { const d = target.clone().sub(from).setY(0), l = d.length(); return l <= reach ? from.clone() : from.clone().addScaledVector(d, (l - reach) / l); };
// glide: move along the ground (plus an optional leap arc) in real game time; set(x, y, z) receives every step.
export const glide = (from, to, T, set, { arc = 0, ease = (u) => u } = {}) => new Promise((res) => {
  let a = 0;
  spawn({ update(dt) { a += dt; const u = Math.min(1, a / T), k = ease(u); set(from.x + (to.x - from.x) * k, arc * 4 * u * (1 - u), from.z + (to.z - from.z) * k); if (u >= 1) { res(); return false; } return true; } });
});

// camera calm rule: only big events (>= 0.7) move the camera; everything else is a barely-there tremor
export const hitstop = (ms) => { if (S.juice && ms >= 150) S.freeze = Math.max(S.freeze, Math.min(ms, 220) / 1000); };
export const shake = (t) => { if (S.juice) S.trauma = Math.min(0.9, S.trauma + (t >= 0.7 ? t * 0.7 : t * 0.1)); };

// ---------- shared geometry and soft sprite ----------
const sparkGeo = new THREE.BoxGeometry(0.03, 0.03, 0.34);
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const sphereGeo = new THREE.SphereGeometry(1, 24, 16);
const ringGeo = new THREE.RingGeometry(0.88, 1, 64);
ringGeo.rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(1, 32);
discGeo.rotateX(-Math.PI / 2);
const softTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const starTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); g.translate(64, 64); g.fillStyle = '#fff';
  g.beginPath();
  for (let i = 0; i < 8; i++) { const r = i % 2 ? 9 : 60, a = i * Math.PI / 4; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  g.closePath(); g.fill();
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 30); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(-64, -64, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const matCache = new Map();
const glowMat = (color, mult = 4) => {
  const k = color + ':' + mult;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshBasicMaterial({ color: hot(color, mult), toneMapped: false, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  return matCache.get(k);
};
const litMat = (color) => {
  const k = 'L' + color;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, flatShading: true }));
  return matCache.get(k);
};

export const ground = { y: 0 };
export const gpuFx = createGpuFx(scene);

// ---------- sparks: GPU-pooled glowing particles with real gravity (zero per-particle draw calls or GC!) ----------
export const sparks = (p, { n = 20, speed = 6, dir = null, cone = 1, color = 0xffa040, mult = 5, life = 0.7, grav = 14, size = 1, bounce = 0.4 } = {}) => {
  if (!S.juice) n = Math.ceil(n * 0.15);
  const dn = dir ? dir.clone().normalize() : null;
  for (let i = 0; i < n; i++) {
    const v = randUnit(); if (v.y < 0) v.y *= -0.4;
    if (dn) v.lerp(dn, 1 - cone * 0.7).normalize();
    v.multiplyScalar(speed * rand(0.45, 1.2));
    gpuFx.emitGlow(p.x, p.y, p.z, v.x, v.y, v.z, life * rand(0.6, 1.2), 0.24 * size * rand(0.7, 1.3), color, Math.min(mult, 4.5), grav, 0.4, -0.55);
  }
};

// ---------- debris: instanced 3D tumbling lit chunks (512 live chunks = 1 draw call total!) ----------
export const debris = (p, { n = 10, speed = 5, colors = [0x6b4a2a, 0x4f8f3a], size = 0.14, life = 3.5, up = 1 } = {}) => {
  if (!S.juice) n = Math.ceil(n * 0.2);
  for (let i = 0; i < n; i++) {
    const v = randUnit(); v.y = Math.abs(v.y) * up + 0.3; v.multiplyScalar(speed * rand(0.4, 1.1));
    const s = size * rand(0.5, 1.5);
    gpuFx.emitDebris(p.x, p.y, p.z, v.x, v.y, v.z, s, s * rand(0.5, 1), s * rand(0.7, 1.3), life, colors[i % colors.length]);
  }
};

// ---------- shatter: a real model splits along its own triangles into chunks that keep its own texture. Nothing is added and nothing is a different material: the rubble is exactly the building. ----------
export const shatter = (obj, { origin = null, speed = 9, up = 1, life = 10, groundY = 0, cells = 4.5 } = {}) => {
  obj.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3());
  const org = origin || box.getCenter(new THREE.Vector3()).setY(box.min.y + size.y * 0.35);
  const cell = Math.max(size.x, size.y, size.z) / cells, groups = new Map();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  obj.traverse((m) => {
    if (!m.isMesh || !m.visible) return;
    const g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, idx = g.index, mw = m.matrixWorld, nm = new THREE.Matrix3().getNormalMatrix(mw);
    const tris = (idx ? idx.count : pos.count) / 3;
    for (let t = 0; t < tris; t++) {
      const ids = [0, 1, 2].map((k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k));
      a.fromBufferAttribute(pos, ids[0]).applyMatrix4(mw); b.fromBufferAttribute(pos, ids[1]).applyMatrix4(mw); c.fromBufferAttribute(pos, ids[2]).applyMatrix4(mw);
      const kx = Math.floor((a.x + b.x + c.x) / 3 / cell), ky = Math.floor((a.y + b.y + c.y) / 3 / cell), kz = Math.floor((a.z + b.z + c.z) / 3 / cell), key = m.uuid + kx + ',' + ky + ',' + kz;
      let G = groups.get(key); if (!G) groups.set(key, G = { mat: m.material, P: [], N: [], U: [], sum: new THREE.Vector3(), cnt: 0 });
      for (let k = 0; k < 3; k++) {
        const v = k === 0 ? a : k === 1 ? b : c; G.P.push(v.x, v.y, v.z); G.sum.add(v); G.cnt++;
        if (nor) { n.fromBufferAttribute(nor, ids[k]).applyMatrix3(nm).normalize(); G.N.push(n.x, n.y, n.z); }
        if (uv) G.U.push(uv.getX(ids[k]), uv.getY(ids[k]));
      }
    }
  });
  const chunks = [];
  for (const G of groups.values()) {
    const cen = G.sum.clone().divideScalar(G.cnt), geo = new THREE.BufferGeometry(); let r = 0;
    for (let i = 0; i < G.P.length; i += 3) { G.P[i] -= cen.x; G.P[i + 1] -= cen.y; G.P[i + 2] -= cen.z; r = Math.max(r, Math.hypot(G.P[i], G.P[i + 1], G.P[i + 2])); }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(G.P, 3)); if (G.N.length) geo.setAttribute('normal', new THREE.Float32BufferAttribute(G.N, 3)); else geo.computeVertexNormals(); if (G.U.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.U, 2));
    const m = new THREE.Mesh(geo, G.mat); m.position.copy(cen); m.castShadow = true; scene.add(m);
    const h = clamp((cen.y - box.min.y) / (size.y || 1)), d = cen.clone().sub(org); d.y = 0; if (d.lengthSq() < 0.05) d.set(rand(-1, 1), 0, rand(-1, 1)); d.normalize();
    const v = d.multiplyScalar(speed * (0.3 + 0.7 * h) * rand(0.6, 1.1)); v.y = (2 + 9 * h) * up * rand(0.7, 1.2);
    chunks.push({ m, geo, v, r, spin: randUnit().multiplyScalar(rand(1.5, 6) * (1.2 - Math.min(1, r))), rest: false });
  }
  let age = 0, done = false;
  const fx = { count: chunks.length, update(dt) {
    age += dt;
    for (const k of chunks) {
      const { m, v } = k;
      if (!k.rest) {
        v.y -= 18 * dt; m.position.addScaledVector(v, dt); m.rotation.x += k.spin.x * dt; m.rotation.y += k.spin.y * dt; m.rotation.z += k.spin.z * dt;
        const floor = groundY + k.r * 0.5;
        if (m.position.y < floor) { m.position.y = floor; v.y *= -0.3; v.x *= 0.55; v.z *= 0.55; k.spin.multiplyScalar(0.5); if (Math.abs(v.y) < 0.9) { k.rest = true; v.set(0, 0, 0); } }
      }
      if (age > life - 1.2) m.scale.setScalar(Math.max(0.001, (life - age) / 1.2));
    }
    if (age < life) return true; return false;
  }, dispose() { if (done) return; done = true; for (const k of chunks) { scene.remove(k.m); k.geo.dispose(); } }, stop() { age = life; this.dispose(); chunks.length = 0; } };
  spawn(fx); obj.visible = false; return fx;
};

// ---------- soft 3D puffs & stars: GPU-pooled (zero sprite allocations or draw calls!) ----------
export const puff = (p, { size = 1, grow = 2, life = 1.4, color = 0x555a66, fire = false, mult = 3, rise = 1, drift = 0.5, a0 = 0.55, vel = null } = {}) => {
  const vx = vel ? vel.x : rand(-drift, drift), vy = vel ? vel.y : rise * rand(0.6, 1.3), vz = vel ? vel.z : rand(-drift, drift);
  if (fire) gpuFx.emitGlow(p.x, p.y, p.z, vx, vy, vz, life, size, color, Math.min(mult, 3.2), 0, 1.2, grow);
  else gpuFx.emitMatte(p.x, p.y, p.z, vx, vy, vz, life, size, color, 0, 1.2, grow, a0);
};
export const star = (p, { size = 0.5, color = 0xffe08a, mult = 4, life = 0.7, v = V(0, 1, 0) } = {}) => {
  gpuFx.emitGlow(p.x, p.y, p.z, v.x, v.y, v.z, life, size * 1.15, color, Math.min(mult, 4.5), 0, 0.3, -0.4);
};

// ---------- fresnel shell (glowing rim) ----------
const fresnelMat = (color, power = 2.5, mult = 3) => new THREE.ShaderMaterial({
  uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: 1 }, uP: { value: power }, uM: { value: mult } },
  vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
  fragmentShader: 'uniform vec3 uC; uniform float uA,uP,uM; varying vec3 vN; varying vec3 vV; void main(){ float f=pow(1.-abs(dot(vN,vV)),uP); gl_FragColor=vec4(uC*uM*f*uA,1.); }',
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
});
// A blast is a ball of billowing light: many soft lumps thrown outward, never a glass sphere.
export const dome = (p, { r = 2, color = 0xffa040, life = 0.4, mult = 3 } = {}) => {
  const n = Math.round(clamp(5 + r * 3, 6, 18)), m = Math.min(mult * 0.3 + 0.8, 4.5);
  for (let i = 0; i < n; i++) {
    const d = randUnit().multiplyScalar(r * rand(0.35, 0.95)), L = life * rand(0.9, 1.1), sp = 1 / (L * 0.6);
    gpuFx.emitGlow(p.x, p.y, p.z, d.x * sp, d.y * sp, d.z * sp, L, r * rand(0.45, 0.85) * 0.6, color, m, 0, 2.4, 0.4);
  }
};
// A ground shockwave is a rushing bank of glowing dust and sparks, never a drawn circle.
export const ring = (p, { r = 3, color = 0xffc070, life = 0.55, mult = 3, from = 0.1 } = {}) => {
  const n = Math.round(clamp(10 + r * 5, 12, 34)), m = Math.min(mult * 0.28 + 0.6, 4.5), y0 = ground.y + 0.12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand(-0.2, 0.2), L = life * rand(0.8, 1.1), reach = r * rand(0.65, 1.05), sp = reach * (1 - from) / (L * 0.5);
    gpuFx.emitGlow(p.x + Math.cos(a) * r * from * 0.5, y0, p.z + Math.sin(a) * r * from * 0.5, Math.cos(a) * sp, rand(0.2, 0.6), Math.sin(a) * sp, L, rand(0.5, 1.0) * (0.25 + r * 0.06) * 0.9, color, m, 0, 2.5, 0.5);
  }
  sparks(V(p.x, y0, p.z), { n: Math.round(n * 0.8), speed: r * 1.8, color, mult: 5, life: life * 1.4, grav: 5, size: 0.7 });
};
// Scorch is a few soft smoky smudges that thin out within seconds, not a decal circle (capped for 100-tower battles).
let liveScorches = 0;
export const scorch = (p, r = 1, life = 14) => {
  if (liveScorches >= 18) { puff(V(p.x, ground.y + 0.2, p.z), { size: r * 0.65, grow: 1.6, life: 1.6, color: 0x3a3c44, rise: 0.45, a0: 0.32 }); return; }
  liveScorches++;
  const L = Math.min(life, 3 + r * 0.8), blobs = [], mat = new THREE.MeshBasicMaterial({ map: softTex, color: 0x050607, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(blobGeo, mat), a = rand(0, 6.28), d = r * rand(0, 0.55); m.rotation.x = -Math.PI / 2; m.rotation.z = rand(0, 6); m.position.set(p.x + Math.cos(a) * d, ground.y + 0.02 + i * 0.002, p.z + Math.sin(a) * d); m.scale.set(r * rand(0.9, 1.6), r * rand(0.7, 1.3), 1); scene.add(m); blobs.push(m); }
  for (let i = 0; i < 2; i++) puff(V(p.x + rand(-r, r) * 0.4, ground.y + 0.2, p.z + rand(-r, r) * 0.4), { size: r * 0.6, grow: 1.6, life: L * 0.7, color: 0x3a3c44, rise: 0.5, a0: 0.3 });
  let age = 0;
  spawn({ update(dt) { age += dt; const t = age / L; mat.opacity = 0.42 * Math.min(1, age / 0.15) * (1 - t) ** 1.4; return t < 1; }, dispose() { liveScorches--; for (const m of blobs) scene.remove(m); mat.dispose(); } });
};
const blobGeo = new THREE.PlaneGeometry(2, 2);

// ---------- point-light flashes from a fixed pool (no shader recompiles) ----------
const lights = Array.from({ length: 4 }, () => { const l = new THREE.PointLight(0xffffff, 0, 10, 2); scene.add(l); return l; });
let lightI = 0;
export const flash = (p, { color = 0xffa040, k = 30, life = 0.3, dist = 9 } = {}) => {
  const l = lights[lightI++ % lights.length]; l.position.copy(p); l.color.set(color); l.distance = dist; let age = 0;
  spawn({ update(dt) { age += dt; const t = age / life; l.intensity = k * (1 - t) ** 2; if (t >= 1) { l.intensity = 0; return false; } return true; } });
};

// ---------- camera-facing ribbons (projectile trails + lightning) ----------
export class Ribbon {
  constructor(max, color = 0xffffff, mult = 4) {
    this.max = max;
    this.pos = new Float32Array(max * 6); this.col = new Float32Array(max * 6);
    const idx = [];
    for (let i = 0; i < max - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
    this.mesh.frustumCulled = false; this.c = new THREE.Color(color).multiplyScalar(mult);
    scene.add(this.mesh);
  }
  set(pts, widths, alphas) {
    const n = Math.min(pts.length, this.max), t = V(), c = V(), s = V();
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      t.subVectors(b, a); c.subVectors(camera.position, pts[i]); s.crossVectors(t, c).normalize().multiplyScalar(widths[i] / 2);
      const o = i * 6, p = pts[i], k = alphas[i];
      this.pos.set([p.x + s.x, p.y + s.y, p.z + s.z, p.x - s.x, p.y - s.y, p.z - s.z], o);
      this.col.set([this.c.r * k, this.c.g * k, this.c.b * k, this.c.r * k, this.c.g * k, this.c.b * k], o);
    }
    this.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
  }
  dispose() { scene.remove(this.mesh); this.geo.dispose(); this.mesh.material.dispose(); }
}

// a trail that lags behind its owner (follow-through); call .head.copy(pos) every frame, .stop() when done
export const trail = ({ color = 0xffb060, width = 0.22, life = 0.45, mult = 4 } = {}) => {
  const r = new Ribbon(40, color, mult), hist = []; let stopped = false, stopAge = 0;
  // the head starts unset (NaN) so no ribbon is drawn from the world origin before the owner reports its first position
  const fx = { head: V(NaN, NaN, NaN), stop() { stopped = true; },
    update(dt) {
      if (!stopped) { if (Number.isFinite(fx.head.x)) hist.unshift({ p: fx.head.clone(), a: 0 }); } else stopAge += dt;
      for (const h of hist) h.a += dt;
      while (hist.length > 40 || (hist.length && hist[hist.length - 1].a > life)) hist.pop();
      if (hist.length < 2) { r.set([], [], []); return !(stopped && stopAge > life); }
      r.set(hist.map((h) => h.p), hist.map((h) => width * (1 - h.a / life) ** 0.8), hist.map((h) => (1 - h.a / life) ** 1.5));
      return !(stopped && hist.length < 2);
    }, dispose() { r.dispose(); } };
  return spawn(fx);
};

// Lightning following the 7-step recipe: jagged path, sharp corners, thick at bends, wide soft glow under a
// narrow bright core with a white sliver on top, 4 variants swapped every 2 frames, over about 1/4 second.
export const lightning = (a, b, { color = 0x58a6ff, life = 0.27, jag = 0.55, segs = 11, branches = 2, thick = 0.16 } = {}) => {
  const mk = (from, to, sg, jg, th) => {
    const variants = [];
    for (let v = 0; v < 4; v++) {
      const dir = V().subVectors(to, from), len = dir.length(), d = dir.clone().normalize();
      const side = V().crossVectors(d, V(0, 1, 0)).normalize(), up = V().crossVectors(d, side).normalize();
      const pts = [], bend = [];
      for (let i = 0; i <= sg; i++) {
        const t = i / sg, e = Math.sin(Math.PI * t) ** 0.6, sign = i % 2 ? 1 : -1;
        const off = sign * rand(0.4, 1) * jg * e * (len / sg) * 1.4, off2 = rand(-0.5, 0.5) * jg * e * (len / sg);
        pts.push(from.clone().addScaledVector(dir, t).addScaledVector(side, off).addScaledVector(up, off2));
      }
      for (let i = 0; i <= sg; i++) {
        if (i === 0 || i === sg) { bend.push(0); continue; }
        const p0 = V().subVectors(pts[i], pts[i - 1]).normalize(), p1 = V().subVectors(pts[i + 1], pts[i]).normalize();
        bend.push(clamp((1 - p0.dot(p1)) * 1.6));
      }
      variants.push({ pts, bend });
    }
    return { variants, th, rs: [new Ribbon(sg + 1, color, 1.1), new Ribbon(sg + 1, color, 3.2), new Ribbon(sg + 1, 0xffffff, 6)] };
  };
  const paths = [mk(a, b, segs, jag, thick)];
  for (let i = 0; i < branches; i++) {
    const k = rand(0.3, 0.75), from = a.clone().lerp(b, k), to = from.clone().add(randUnit().multiplyScalar(rand(0.8, 1.6)));
    paths.push(mk(from, to, 5, jag * 0.8, thick * 0.55));
  }
  let age = 0;
  return spawn({ update(dt) {
    age += dt; const t = age / life, vi = Math.floor(age / 0.066) % 4;
    const flashK = t < 0.2 ? 1.35 : 1, thin = t < 0.25 ? 1 : 1 - (t - 0.25) / 0.75, fade = (1 - t) ** 1.2;
    for (const p of paths) {
      const { pts, bend } = p.variants[vi], n = pts.length;
      const gap = t > 0.55 ? 0.35 : 0; // late on, the bolt breaks apart
      p.rs.forEach((r, li) => {
        const wide = [3.2, 1.0, 0.38][li] * p.th * 2.2 * flashK * thin;
        r.set(pts, pts.map((_, i) => wide * (0.35 + bend[i] * 0.9) * Math.sin(Math.PI * (i / (n - 1))) ** 0.5 + 0.01),
          pts.map((_, i) => (gap && (i + vi) % 3 === 0 ? 0 : 1) * fade * [0.55, 0.9, 1][li]));
      });
    }
    return t < 1;
  }, dispose() { for (const p of paths) p.rs.forEach((r) => r.dispose()); } });
};

// ---------- floating numbers on a parabola (nothing flies straight) ----------
export const popText = (p, text, { color = '#ffd34d', size = 0.7 } = {}) => {
  const c = document.createElement('canvas'); const FONT = '900 84px system-ui, sans-serif';
  const mg = c.getContext('2d'); mg.font = FONT; const tw = Math.ceil(mg.measureText(text).width);
  c.width = Math.max(256, tw + 48); c.height = 128; const cw = c.width;
  const g = c.getContext('2d'); g.font = FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 14; g.strokeStyle = '#1b1020'; g.lineJoin = 'round'; g.strokeText(text, cw / 2, 66); g.fillStyle = color; g.fillText(text, cw / 2, 66);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false });
  const s = new THREE.Sprite(mat); s.position.copy(p); s.renderOrder = 10; scene.add(s);
  const v = V(rand(-1.2, 1.2), 4.2, rand(-0.6, 0.6)); let age = 0;
  spawn({ update(dt) {
    age += dt; v.y -= 9 * dt; s.position.addScaledVector(v, dt);
    const t = age / 1.1; s.scale.set(size * (cw / 128) * easeBack(clamp(age / 0.18)), size, 1); mat.opacity = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
    return t < 1;
  }, dispose() { scene.remove(s); tex.dispose(); mat.dispose(); } });
};

// ---------- the big one ----------
export const explosion = (p, s = 1, { color = 0xff8a30, dirt = true } = {}) => {
  const c = p.clone();
  flash(c.clone().setY(c.y + 0.8), { color, k: 45 * s, life: 0.38, dist: 10 * s });
  dome(c, { r: 2.4 * s, color, life: 0.42, mult: 3.5, power: 2.0 });
  dome(c, { r: 1.4 * s, color: 0xffe6b0, life: 0.22, mult: 5, power: 1.4 });
  ring(c, { r: 3.4 * s, color: 0xffd08a, life: 0.6 });
  for (let i = 0; i < 4; i++) puff(c.clone().add(V(rand(-0.3, 0.3), 0.2 + i * 0.12, rand(-0.3, 0.3))), { size: 1.1 * s, grow: 1.6, life: 0.4, color, fire: true, mult: 3.5, rise: 1.6, a0: 0.9 });
  sparks(c, { n: Math.round(30 * s), speed: 10 * s, color: 0xffb050, mult: 6, life: 0.9 });
  for (let i = 0; i < 9; i++) puff(c.clone().add(V(rand(-0.5, 0.5), 0.3, rand(-0.5, 0.5))), { size: 0.9 * s, grow: 2.6, life: rand(1.3, 2.1), color: 0x3a3d47, rise: 1.4, drift: 0.9, a0: 0.5 });
  if (dirt) debris(c, { n: Math.round(12 * s), speed: 7 * s });
  scorch(c, 1.2 * s);
  shake(0.55 * s); hitstop(70 * s);
};

// ---------- sound: small synth (crack, thud, whoosh, ping, chime...) ----------
let ac = null, master = null, noiseBuf = null;
const audio = () => {
  if (!ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)(); master = ac.createGain(); master.gain.value = 0.5; master.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 1.5, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
};
export const audioCtx = () => { audio(); return { ac, master, noiseBuf }; };
const tone = ({ f0, f1 = f0, dur = 0.2, type = 'sine', g = 0.5, at = 0 }) => {
  if (!S.sound) return; const a = audio(), t = a.currentTime + at, o = a.createOscillator(), e = a.createGain(), j = rand(0.94, 1.06);
  o.type = type; o.frequency.setValueAtTime(f0 * j, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * j), t + dur);
  e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(g, t + 0.006); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(e).connect(master); o.start(t); o.stop(t + dur + 0.02);
};
const noise = ({ dur = 0.3, f0 = 2000, f1 = 400, q = 0.8, g = 0.5, type = 'lowpass', at = 0 }) => {
  if (!S.sound) return; const a = audio(), t = a.currentTime + at, s = a.createBufferSource(), f = a.createBiquadFilter(), e = a.createGain(), j = rand(0.9, 1.1);
  s.buffer = noiseBuf; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0 * j, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1 * j), t + dur);
  e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(e).connect(master); s.start(t, rand(0, 0.4)); s.stop(t + dur + 0.02);
};
export const sfx = {
  boom: (k = 1) => { noise({ dur: 0.9, f0: 900, f1: 60, g: 0.9 * k }); tone({ f0: 120, f1: 34, dur: 0.7, g: 0.9 * k }); noise({ dur: 0.12, f0: 6000, f1: 1500, type: 'highpass', g: 0.35 }); },
  shot: () => { noise({ dur: 0.18, f0: 5000, f1: 700, g: 0.7 }); tone({ f0: 220, f1: 60, dur: 0.15, g: 0.6 }); },
  whoosh: () => noise({ dur: 0.45, f0: 400, f1: 2400, q: 2, g: 0.35, type: 'bandpass' }),
  whiz: () => tone({ f0: 2400, f1: 900, dur: 0.22, type: 'sawtooth', g: 0.08 }),
  thud: () => { tone({ f0: 150, f1: 45, dur: 0.22, g: 0.8 }); noise({ dur: 0.1, f0: 1400, f1: 200, g: 0.4 }); },
  crack: () => { noise({ dur: 0.14, f0: 7000, f1: 900, type: 'highpass', g: 0.7 }); tone({ f0: 900, f1: 200, dur: 0.08, type: 'square', g: 0.2 }); },
  ping: (f = 1) => { tone({ f0: 1500 * f, f1: 1480 * f, dur: 0.5, g: 0.25 }); tone({ f0: 2250 * f, f1: 2240 * f, dur: 0.35, g: 0.1 }); },
  chime: () => [880, 1108, 1318, 1760].forEach((f, i) => tone({ f0: f, f1: f, dur: 0.9, g: 0.18, at: i * 0.07 })),
  hammer: () => { tone({ f0: 1800, f1: 1700, dur: 0.18, type: 'triangle', g: 0.3 }); noise({ dur: 0.06, f0: 5000, f1: 2500, type: 'highpass', g: 0.4 }); },
  creak: () => tone({ f0: 180, f1: 340, dur: 0.5, type: 'sawtooth', g: 0.06 }),
  zap: () => { noise({ dur: 0.28, f0: 7000, f1: 800, type: 'bandpass', q: 3, g: 0.6 }); tone({ f0: 1200, f1: 90, dur: 0.25, type: 'sawtooth', g: 0.22 }); },
  swish: () => noise({ dur: 0.22, f0: 1200, f1: 5000, q: 3, g: 0.35, type: 'bandpass' }),
  rumble: () => noise({ dur: 0.7, f0: 220, f1: 70, g: 0.5 }),
  coin: () => { tone({ f0: 1300, f1: 1300, dur: 0.07, type: 'square', g: 0.1 }); tone({ f0: 1950, f1: 1950, dur: 0.35, type: 'square', g: 0.1, at: 0.07 }); },
  charm: () => [520, 660, 780, 1040].forEach((f, i) => tone({ f0: f, f1: f * 1.02, dur: 0.6, type: 'triangle', g: 0.14, at: i * 0.09 })),
};
export const unlockAudio = () => { if (S.sound) audio(); };
Object.assign(sfx, {
  hiss: (d = 0.7) => noise({ dur: d, f0: 7500, f1: 5000, type: 'highpass', g: 0.1, q: 0.5 }),
  ice: () => { [2400, 3100, 3900, 2900].forEach((f, i) => tone({ f0: f, f1: f * 0.97, dur: 0.35, type: 'triangle', g: 0.07, at: i * 0.03 })); noise({ dur: 0.25, f0: 9000, f1: 3000, type: 'highpass', g: 0.25 }); },
  shatter: () => { noise({ dur: 0.35, f0: 9000, f1: 1500, type: 'highpass', g: 0.7 }); for (let i = 0; i < 7; i++) tone({ f0: rand(2000, 5200), f1: rand(1200, 2500), dur: 0.25, type: 'triangle', g: 0.08, at: i * 0.025 }); tone({ f0: 200, f1: 60, dur: 0.2, g: 0.5 }); },
  twang: () => { tone({ f0: 260, f1: 150, dur: 0.25, type: 'triangle', g: 0.35 }); noise({ dur: 0.12, f0: 3000, f1: 900, type: 'bandpass', q: 2, g: 0.25 }); },
  bolt: () => { noise({ dur: 0.1, f0: 4000, f1: 600, g: 0.6 }); tone({ f0: 300, f1: 90, dur: 0.12, type: 'square', g: 0.25 }); },
  fire: () => noise({ dur: 0.5, f0: 700, f1: 300, type: 'bandpass', q: 1.2, g: 0.35 }),
  clank: () => { tone({ f0: 1100, f1: 900, dur: 0.3, type: 'square', g: 0.1 }); noise({ dur: 0.08, f0: 6000, f1: 2000, type: 'highpass', g: 0.4 }); },
  horn: () => { tone({ f0: 110, f1: 104, dur: 1.5, type: 'sawtooth', g: 0.16 }); tone({ f0: 165, f1: 156, dur: 1.5, type: 'sawtooth', g: 0.09 }); noise({ dur: 1.2, f0: 300, f1: 120, g: 0.12 }); },
  fanfare: () => { [523, 659, 784, 1047].forEach((f, i) => tone({ f0: f, f1: f, dur: 0.5 + i * 0.12, type: 'triangle', g: 0.2, at: i * 0.13 })); [523, 659, 784].forEach((f) => tone({ f0: f, f1: f, dur: 1.6, type: 'triangle', g: 0.12, at: 0.55 })); },
  sad: () => [392, 349, 294, 220].forEach((f, i) => tone({ f0: f, f1: f * 0.98, dur: 0.9, type: 'triangle', g: 0.2, at: i * 0.38 })),
  gong: () => { tone({ f0: 110, f1: 98, dur: 2.2, g: 0.5 }); tone({ f0: 233, f1: 220, dur: 1.6, g: 0.2 }); noise({ dur: 0.5, f0: 4000, f1: 600, type: 'bandpass', q: 2, g: 0.3 }); },
  rise: () => { tone({ f0: 180, f1: 900, dur: 1.3, type: 'sine', g: 0.14 }); noise({ dur: 1.3, f0: 500, f1: 3500, type: 'bandpass', q: 1.5, g: 0.18 }); },
});

// ---------- weapons in the hands: attached to the hero's own hand-slot bone, so every effect can start from the real weapon ----------
export const handBone = (c, side = 'r') => c.body.getObjectByName('handslot' + side) || c.body.getObjectByName('handslot.' + side);
// held metal needs the same de-chroming as the armour, or a gold hammer renders black
export const tameMetal = (o) => o.traverse((m) => { for (const mt of [].concat(m.material || [])) if (mt.isMeshStandardMaterial && mt.metalness > 0.2) { mt.metalness = 0.15; mt.roughness = Math.max(mt.roughness, 0.55); } });
export const equip = async (c, file, side = 'r', { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) => {
  const g = await load(file), w = cloneSkinned(g.scene); ownMats(w); tameMetal(w); shadowize(w);
  w.position.set(...pos); w.rotation.set(...rot); w.scale.setScalar(scale); handBone(c, side).add(w); return w;
};
// Work tools: hide whatever the hero holds, show an axe or pickaxe, and put it all back afterwards.
export const dropTool = (c) => {
  c.__tt = (c.__tt || 0) + 1;
  if (c.__tool) { c.__tool.parent?.remove(c.__tool); c.__tool = null; }
  if (c.__held) { for (const o of c.__held) o.visible = true; c.__held = null; }
};
export const holdTool = async (c, file) => {
  if (c.__toolFile === file && c.__tool) return;
  if (!handBone(c, 'r')) return;
  dropTool(c); const tok = c.__tt; c.__toolFile = file; c.__held = [];
  for (const s of ['r', 'l']) for (const o of handBone(c, s)?.children || []) if (o.visible) { o.visible = false; c.__held.push(o); }
  const w = await equip(c, file, 'r');
  if (c.__tt !== tok) { w.parent?.remove(w); return; }
  c.__tool = w;
};
export const spot = (parent, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
export const wpos = (o) => o.getWorldPosition(new THREE.Vector3());

// ---------- blade sweep: samples the real blade (base + tip) every frame and meshes the path between them ----------
export const sweep = (getBase, getTip, { color = 0x9fd8ff, k = 1.2, life = 0.34, dur = 0.3, minSpeed = 0 } = {}) => {
  const MAX = 90, pos = new Float32Array(MAX * 6), uv = new Float32Array(MAX * 4), idx = [];
  for (let i = 0; i < MAX - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage)); geo.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) }, uK: { value: k }, uT: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vUv; uniform float uK,uT; uniform vec3 uC;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){ float age=vUv.x, v=vUv.y; float fade=pow(1.-age,1.7);
        float body=smoothstep(0.,.55,v)*.5+pow(v,5.)*1.9;
        float streak=.45+.9*n(vec2(age*13.-uT*7.,v*5.))+.4*n(vec2(age*34.-uT*11.,v*12.));
        float a=fade*body*streak;
        vec3 col=mix(uC,vec3(1.),clamp(pow(v,5.)*fade*1.3,0.,1.))*uK;
        gl_FragColor=vec4(col*a*2.2,1.); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; scene.add(mesh);
  const hist = []; let age = 0, prev = null;
  return spawn({
    update(dt) {
      age += dt; for (const h of hist) h.a += dt;
      if (age <= dur) {
        const b = getBase(), t = getTip(), fast = !prev || t.distanceTo(prev.t) / Math.max(dt, 1e-3) >= minSpeed;
        if (!fast) prev = { b, t }; else {
        if (prev) { const n = Math.min(6, Math.floor(t.distanceTo(prev.t) / 0.18)); for (let i = 1; i <= n; i++) { const q = i / (n + 1); hist.unshift({ b: prev.b.clone().lerp(b, q), t: prev.t.clone().lerp(t, q), a: dt * (1 - q) }); } }
        hist.unshift({ b, t, a: 0 }); prev = { b, t };
        }
      }
      while (hist.length > MAX || (hist.length && hist[hist.length - 1].a > life)) hist.pop();
      hist.forEach((h, i) => { pos.set([h.b.x, h.b.y, h.b.z, h.t.x, h.t.y, h.t.z], i * 6); const u = h.a / life; uv.set([u, 0, u, 1], i * 4); });
      geo.setDrawRange(0, Math.max(0, hist.length - 1) * 6); geo.attributes.position.needsUpdate = true; geo.attributes.uv.needsUpdate = true; mat.uniforms.uT.value += dt;
      return age < dur + life;
    }, dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); } });
};

// ---------- ice: frost patch, glassy crystals, shatter ----------
const frostTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, 'rgba(230,248,255,.7)'); gr.addColorStop(0.6, 'rgba(200,238,255,.28)'); gr.addColorStop(1, 'rgba(200,238,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  // soft irregular frosty ground: clouded blotches and a few glints, no drawn shapes
  for (let i = 0; i < 70; i++) { const a = rand(0, 6.283), d = Math.pow(rand(0, 1), 0.7) * 100, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, r = rand(8, 26), q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(235,250,255,${rand(0.1, 0.28)})`); q.addColorStop(1, 'rgba(235,250,255,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); }
  for (let i = 0; i < 40; i++) { const a = rand(0, 6.283), d = Math.sqrt(rand(0, 1)) * 105; g.fillStyle = `rgba(255,255,255,${rand(0.4, 0.9)})`; g.beginPath(); g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, rand(0.7, 1.8), 0, 7); g.fill(); }  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
export const frostPatch = (p, r = 2, life = 5) => {
  const mat = new THREE.MeshBasicMaterial({ map: frostTex, color: 0xdff6ff, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const m = new THREE.Mesh(discGeo, mat); m.position.copy(p).setY(ground.y + 0.03); m.rotation.y = rand(0, 6); scene.add(m); let age = 0;
  spawn({ update(dt) { age += dt; m.scale.setScalar(r * (0.25 + 0.75 * easeOut(clamp(age / 0.35)))); mat.opacity = Math.min(1, (life - age) / 1.5); return age < life; }, dispose() { scene.remove(m); mat.dispose(); } });
};
// frosted ice: faceted, slightly clouded, with bright edge lines so the shape always reads
const iceTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 256, 0, 0); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, '#cfefff'); gr.addColorStop(1, '#8fd0f5'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(255,255,255,${rand(0.04, 0.16)})`; g.beginPath(); g.arc(rand(0, 256), rand(0, 256), rand(4, 22), 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
})();
const iceGlass = new THREE.MeshStandardMaterial({ color: 0x9fd4f0, map: iceTex, roughness: 0.1, metalness: 0.05, transparent: true, opacity: 0.4, flatShading: true, emissive: 0x2b86c4, emissiveIntensity: 0.22, depthWrite: false });
const iceSolid = new THREE.MeshStandardMaterial({ color: 0xbfe6fa, map: iceTex, roughness: 0.12, metalness: 0.05, flatShading: true, emissive: 0x2b86c4, emissiveIntensity: 0.3 });
const iceEdge = new THREE.LineBasicMaterial({ color: 0xf2fdff, transparent: true, opacity: 0.9, toneMapped: false });
// hexagonal crystal: prism with a pointed tip (feet at y = 0, 1 unit tall, 1 unit wide)
const crystalGeo = new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0.5, 0.62), new THREE.Vector2(0, 1)], 6);
const crystalEdges = new THREE.EdgesGeometry(crystalGeo, 25);
const blockGeo = new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0.54, 0.08), new THREE.Vector2(0.5, 0.82), new THREE.Vector2(0.3, 0.96), new THREE.Vector2(0, 1)], 6);
const blockEdges = new THREE.EdgesGeometry(blockGeo, 25);
export const crystal = (h, w, mat = iceGlass) => { const m = new THREE.Mesh(crystalGeo, mat); m.scale.set(w, h, w); return m; };
// a frozen block around something about h tall and w wide: one fat crystal plus a ring of leaning ones
export const iceCase = (h, w) => {
  const g = new THREE.Group(), core = new THREE.Mesh(blockGeo, iceGlass);
  core.scale.set(w * 1.15, h, w * 1.15); g.add(core);
  const rim = new THREE.Mesh(blockGeo, fresnelMat(0x8fd8ff, 0.7, 3.0)); rim.scale.copy(core.scale).multiplyScalar(1.03); g.add(rim);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + rand(-0.2, 0.2), ch = h * rand(0.28, 0.7), c = crystal(ch, w * rand(0.2, 0.32));
    c.position.set(Math.cos(a) * w * 0.62, 0, Math.sin(a) * w * 0.62); c.rotation.set(Math.sin(a) * 0.45, rand(0, 3), -Math.cos(a) * 0.45); g.add(c);
  }
  return g;
};
const shardGeo = new THREE.TetrahedronGeometry(1, 0);
// frozen coat that hugs the body: a faceted ice skin built from the character's own mesh (slightly puffed out along its surface),
// revealed from the feet upward, plus small crystals that grow out of the body as the frost passes them.
export const iceCoat = (c, h) => {
  const mat = new THREE.MeshStandardMaterial({ color: 0xaee3ff, map: iceTex, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.6, flatShading: true, emissive: 0x2b86c4, emissiveIntensity: 0.3, depthWrite: false });
  const u = { uCut: { value: -1 }, uInf: { value: 0.03 / c.body.scale.x } };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uInf; varying float vWy;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += objectNormal * uInf;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWy = (modelMatrix * vec4(transformed, 1.0)).y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uCut; varying float vWy;').replace('void main() {', 'void main() {\nif (vWy > uCut) discard;');
  };
  const src = []; c.body.traverse((m) => { if (m.isSkinnedMesh && m.visible) src.push(m); });
  const skins = src.map((m) => { const s = new THREE.SkinnedMesh(m.geometry, mat); s.bind(m.skeleton, m.bindMatrix); s.frustumCulled = false; s.position.copy(m.position); s.quaternion.copy(m.quaternion); s.scale.copy(m.scale); m.parent.add(s); return s; });
  const g = new THREE.Group(), tips = [], up = V(0, 1, 0);
  for (let i = 0; i < 9; i++) {
    const a = rand(0, 6.28), y = h * (0.12 + 0.8 * (i + rand(0, 0.8)) / 9), ch = h * rand(0.12, 0.24), m = crystal(ch, h * rand(0.05, 0.085));
    const d = V(Math.cos(a), 0.55, Math.sin(a)).normalize(); m.quaternion.setFromUnitVectors(up, d); m.position.set(Math.cos(a) * h * 0.1, y, Math.sin(a) * h * 0.1); tips.push({ m, y, s: m.scale.clone() }); m.scale.setScalar(0.001); g.add(m);
  }
  c.wrap.add(g); let age = 0, alive = true; const top = h * 1.2;
  spawn({ update(dt) {
    age += dt; const cut = top * easeOut(clamp(age / 0.55)); u.uCut.value = cut;
    for (const t of tips) { const k = easeOut(clamp((cut - t.y) / 0.25)); t.m.visible = k > 0.001; t.m.scale.copy(t.s).multiplyScalar(k); }
    return alive;
  } });
  return { g, remove() { alive = false; g.parent?.remove(g); for (const s of skins) s.parent?.remove(s); mat.dispose(); } };
};
// real tumbling ice shards: gravity, floor bounce, spin, then they melt away
const shards = (p, n, { speed = 7, size = 0.16, up = 1.2 } = {}) => {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(shardGeo, iceSolid); const s = size * rand(0.6, 1.5); m.scale.set(s, s * rand(0.7, 2.2), s * rand(0.5, 1)); m.position.copy(p).add(V(rand(-0.3, 0.3), rand(-0.3, 0.4), rand(-0.3, 0.3))); scene.add(m);
    const a = rand(0, 6.28), sp = speed * rand(0.4, 1), v = V(Math.cos(a) * sp, rand(0.4, 1.1) * speed * up * 0.6, Math.sin(a) * sp), w = V(rand(-9, 9), rand(-9, 9), rand(-9, 9)); let age = 0; const life = rand(1.6, 2.6);
    spawn({ update(dt) {
      age += dt; v.y -= 16 * dt; m.position.addScaledVector(v, dt); m.rotation.x += w.x * dt; m.rotation.y += w.y * dt;
      if (m.position.y < ground.y + s * 0.4) { m.position.y = ground.y + s * 0.4; if (v.y < -1.5) { v.y *= -0.35; v.x *= 0.6; v.z *= 0.6; w.multiplyScalar(0.6); } else { v.set(0, 0, 0); w.set(0, 0, 0); } }
      if (age > life - 0.5) m.scale.multiplyScalar(0.92); return age < life; }, dispose() { scene.remove(m); } });
  }
};
// low cold mist that rolls out along the ground
export const coldMist = (p, r = 1.5, n = 9) => { for (let i = 0; i < n; i++) { const a = i / n * 6.28 + rand(-0.3, 0.3); puff(p.clone().add(V(Math.cos(a) * r * rand(0.2, 0.5), 0.12, Math.sin(a) * r * rand(0.2, 0.5))), { size: r * 0.5, grow: 2.4, life: rand(1.4, 2.2), color: 0xdaf4ff, rise: 0.12, drift: r * 0.9, a0: 0.28 }); } };
// ---------- shaped spell pieces (no bare glowing balls: every effect has a readable form) ----------
// A charge-up is energy streaming into a point plus a soft swelling glow. No drawn runes or circles.
export const sigil = (getPos, { r = 0.6, color = 0xffffff, life = 0.7, mult = 3 } = {}) => {
  const mat = new THREE.SpriteMaterial({ map: softTex, color: hot(color, mult * 0.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const s = new THREE.Sprite(mat); s.position.copy(getPos()); s.scale.setScalar(0.01); scene.add(s);
  let a = 0, cd = 0;
  spawn({ update(dt) {
    a += dt; const c = getPos(); s.position.copy(c); const k = clamp(a / Math.max(0.2, life - 0.15));
    s.scale.setScalar(r * (0.9 + 1.6 * k) * (0.92 + 0.08 * Math.sin(a * 24))); mat.opacity = Math.min(1, a / 0.1) * clamp((life - a) / 0.25) * 0.9;
    cd -= dt; if (cd <= 0 && S.juice && a < life - 0.2) { cd = 0.035; const d = randUnit().multiplyScalar(r * rand(1.4, 2.6)); const sp = new THREE.Mesh(sparkGeo, glowMat(color, 5)); sp.position.copy(c).add(d); scene.add(sp); let t = 0; const L = 0.28;
      spawn({ update(dt2) { t += dt2; const u = t / L; sp.position.lerp(getPos(), clamp(dt2 * 9)); sp.lookAt(getPos()); const q = (1 - u) * 0.9; sp.scale.set(q, q, 2.2 * q); return u < 1; }, dispose() { scene.remove(sp); } }); }
    return a < life;
  }, dispose() { scene.remove(s); mat.dispose(); } });
};
// flame comet: a teardrop of licking fire (round bright head, long tail pointing backwards). Travels along +z; orient with lookAt.
const flameGeo = (() => { const pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector2(Math.sin(Math.pow(t, 0.6) * Math.PI) * (1 - t * 0.35) * 0.5, -t)); } const g = new THREE.LatheGeometry(pts, 20); g.rotateX(Math.PI / 2); return g; })();
export const flameBolt = (color = 0xff7a1a, size = 0.5) => {
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uC: { value: hot(color, 1.5) } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uT; uniform vec3 uC;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      void main(){ float along=vUv.y; float edge=pow(abs(dot(vN,vV)),.8);
        float lick=n(vec2(vUv.x*9.,along*4.+uT*7.))*.7+n(vec2(vUv.x*20.,along*9.+uT*13.))*.5;
        float a=edge*(1.-along*.85)*(.55+lick);
        vec3 col=mix(uC,vec3(1.,.72,.3),pow(1.-along,3.)*edge*.8)*(.8+lick*.6);
        gl_FragColor=vec4(col*a*1.0,1.); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const g = new THREE.Group(), body = new THREE.Mesh(flameGeo, m); body.scale.set(size, size, size * 2.6); body.position.z = size * 0.5; g.add(body);
  const core = new THREE.Mesh(flameGeo, m); core.scale.set(size * 0.55, size * 0.55, size * 1.5); core.position.z = size * 0.3; g.add(core);
  spawn({ update(dt) { m.uniforms.uT.value += dt; return g.parent != null || m.uniforms.uT.value < 0.1; } });
  return g;
};
// An ice bolt leaves a wake of frost: cold mist hanging in the air, glittering dust and tiny crystals shed as it flies.
// Same interface as trail() (.head, .stop()).
export const iceTrail = ({ size = 0.3 } = {}) => {
  let last = null, stopped = false, n = 0;
  const fx = { head: V(NaN, NaN, NaN), stop() { stopped = true; },
    update() {
      if (stopped) return false;
      if (!Number.isFinite(fx.head.x)) return true;
      if (!last) last = fx.head.clone();
      const d = fx.head.distanceTo(last), step = size * 0.7, cnt = Math.min(8, Math.floor(d / step));
      for (let i = 1; i <= cnt; i++) {
        const p = last.clone().lerp(fx.head, i / cnt), j = () => V(rand(-0.1, 0.1), rand(-0.1, 0.1), rand(-0.1, 0.1)).multiplyScalar(size * 2);
        n++;
        puff(p.clone().add(j()), { size: size * rand(1.2, 1.8), grow: 1.4, life: 0.7 + rand(0, 0.5), color: 0xcfeeff, a0: 0.42, vel: V(rand(-0.3, 0.3), rand(0.1, 0.5), rand(-0.3, 0.3)) });
        puff(p.clone().add(j()), { size: size * rand(0.9, 1.3), grow: -0.6, life: 0.22 + rand(0, 0.12), color: 0x7fd8ff, fire: true, mult: 1.2, a0: 0.4, vel: V(0, 0.1, 0) });
        if (n % 3 === 0) shards(p.clone(), 1, { speed: 0.9, size: 0.06, up: 0.25 });
        if (n % 2 === 0) sparks(p, { n: 2, speed: 1.2, color: 0xeaffff, mult: 3, life: 0.9, grav: 1.5, size: 0.5 });
      }
      if (cnt) last.copy(fx.head);
      return true;
    } };
  return spawn(fx);
};
// ice shard bolt: a long faceted crystal that spins about its flight axis. Travels along +z.
export const iceBolt = (size = 0.35) => {
  const g = new THREE.Group(), c = crystal(1, 1, iceSolid); c.scale.set(size * 0.7, size * 2.6, size * 0.7); c.rotation.x = Math.PI / 2; c.position.z = -size * 1.2; g.add(c);
  const glow = new THREE.Mesh(crystalGeo, fresnelMat(0xbfeaff, 2.2, 1.2)); glow.scale.copy(c.scale).multiplyScalar(1.12); glow.rotation.copy(c.rotation); glow.position.copy(c.position); g.add(glow);
  const sat = []; for (let i = 0; i < 4; i++) {
    const s = crystal(1, 1, iceSolid), k = size * rand(0.7, 1.1); s.scale.set(k * 0.3, k * 1.1, k * 0.3); s.rotation.x = Math.PI / 2; g.add(s); sat.push({ s, a: i / 4 * 6.28, z: -size * rand(0.4, 2.2), r: size * rand(0.5, 0.8) });
  }
  g.userData.spin = (dt) => { c.rotation.y += dt * 9; glow.rotation.y += dt * 9; for (const o of sat) { o.a += dt * 7; o.s.position.set(Math.cos(o.a) * o.r, Math.sin(o.a) * o.r, o.z); o.s.rotation.z += dt * 5; } };
  g.userData.spin(0);
  return g;
};
export const iceBoltSpin = (g, dt) => g.userData.spin(dt);
export const iceShatter = (p, s = 1) => {
  flash(p, { color: 0x9fe0ff, k: 24 * s, life: 0.25, dist: 7 });
  ring(p.clone().setY(ground.y + 0.05), { r: 3 * s, color: 0xcff2ff, life: 0.5, mult: 3 });
  shards(p, Math.round(30 * s), { speed: 7 * s, size: 0.15 * s }); shards(p, Math.round(8 * s), { speed: 4 * s, size: 0.3 * s, up: 1.6 });
  sparks(p, { n: Math.round(26 * s), speed: 8 * s, color: 0xeaffff, mult: 7, life: 0.8, size: 0.7 });
  coldMist(p.clone().setY(ground.y), 1.6 * s, 8); frostPatch(p.clone(), 2.2 * s, 5); shake(0.4 * s); sfx.shatter();
};
// crystals that burst out of the ground in a ring: instanced into 1 draw call (up to 256 live spikes across 100 Frost Towers!)
const SPIKE_MAX = 256;
const spikeIM = new THREE.InstancedMesh(crystalGeo, iceGlass, SPIKE_MAX);
spikeIM.count = 0; spikeIM.frustumCulled = false; spikeIM.castShadow = false; spikeIM.receiveShadow = false;
scene.add(spikeIM);
const liveSpikes = [], _spP = new THREE.Vector3(), _spE = new THREE.Euler(), _spQ = new THREE.Quaternion(), _spS = new THREE.Vector3(), _spM = new THREE.Matrix4();
onTick((dt) => {
  if (!liveSpikes.length) { if (spikeIM.count) spikeIM.count = 0; return; }
  for (let i = liveSpikes.length - 1; i >= 0; i--) {
    const s = liveSpikes[i]; s.age += dt;
    if (s.age >= 3.4) { liveSpikes.splice(i, 1); continue; }
    const grow = Math.max(0.01, easeOut(clamp(s.age / 0.2)));
    const fade = s.age > 2.8 ? Math.max(0.01, (3.4 - s.age) / 0.6) : 1;
    _spP.set(s.x, s.y, s.z); _spE.set(s.rx, s.ry, s.rz); _spQ.setFromEuler(_spE);
    _spS.set(s.sx * fade, s.sy * grow * fade, s.sz * fade);
    _spM.compose(_spP, _spQ, _spS);
    spikeIM.setMatrixAt(i, _spM);
  }
  spikeIM.count = liveSpikes.length;
  spikeIM.instanceMatrix.needsUpdate = true;
});
export const iceSpikes = (p, { n = 9, r = 1.4, h = 1.2, delay = 0.025 } = {}) => {
  coldMist(V(p.x, p.y ?? ground.y, p.z), r, 6);
  const y0 = p.y ?? ground.y;
  for (let i = 0; i < n; i++) after(i * delay, () => {
    if (liveSpikes.length >= SPIKE_MAX) liveSpikes.shift();
    const a = i / n * Math.PI * 2 + rand(-0.2, 0.2), rr = r * rand(0.7, 1.1), ch = h * rand(0.6, 1.3);
    const px = p.x + Math.cos(a) * rr, pz = p.z + Math.sin(a) * rr;
    liveSpikes.push({ x: px, y: y0, z: pz, rx: Math.sin(a) * 0.4, ry: rand(0, 3), rz: -Math.cos(a) * 0.4, sx: 0.2 * h * rand(0.9, 1.4), sy: ch, sz: 0.2 * h, age: 0 });
    sparks(V(px, y0 + 0.1, pz), { n: 4, speed: 3, color: 0xeaffff, mult: 6, life: 0.4, grav: 4, size: 0.6 });
  });
};

// dark cracks that spread across the ground just before the finale
const crackTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.translate(128, 128); g.lineCap = 'round';
  // frozen ground fracture: a soft dark bruise with a few uneven, wandering splits that fade out. No symmetric star or snowflake.
  const bruise = g.createRadialGradient(0, 0, 0, 0, 0, 120); bruise.addColorStop(0, 'rgba(10,30,52,.5)'); bruise.addColorStop(0.55, 'rgba(10,30,52,.2)'); bruise.addColorStop(1, 'rgba(10,30,52,0)'); g.fillStyle = bruise; g.fillRect(-128, -128, 256, 256);
  const split = (x, y, a, len, w, d) => {
    g.lineWidth = w; g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 6; s++) { a += rand(-0.5, 0.5); x += Math.cos(a) * len / 6; y += Math.sin(a) * len / 6; g.lineTo(x, y); if (d > 0 && Math.random() < 0.3) { g.stroke(); split(x, y, a + (Math.random() < 0.5 ? -1 : 1) * rand(0.6, 1.2), len * rand(0.25, 0.45), w * 0.6, d - 1); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); } }
    g.stroke();
  };
  g.filter = 'blur(2.5px)'; g.strokeStyle = 'rgba(8,22,40,.7)';
  for (let i = 0, a0 = rand(0, 6.28); i < 6; i++) { a0 += rand(0.4, 1.7); split(rand(-8, 8), rand(-8, 8), a0, rand(40, 105), rand(3, 6), 2); }
  g.filter = 'blur(0.8px)'; g.strokeStyle = 'rgba(190,235,255,.35)';
  for (let i = 0, a0 = rand(0, 6.28); i < 3; i++) { a0 += rand(1, 2.4); split(rand(-6, 6), rand(-6, 6), a0, rand(30, 70), 1.2, 1); }
  g.filter = 'none'; g.globalCompositeOperation = 'destination-in'; const fade = g.createRadialGradient(0, 0, 10, 0, 0, 124); fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(0.65, 'rgba(0,0,0,.8)'); fade.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = fade; g.fillRect(-128, -128, 256, 256); g.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
// Ice spike lane, built in the order of the reference tutorial:
// 1 charge (caller) -> 2 a thin line of spikes races out -> 3 they grow -> 4 the lane fans wider -> 5 the floor cracks at the target
// -> 6 a big crystal cluster bursts up -> 7 everything shatters -> 8 fine frost glitter drifts and settles.
const laneMat = new THREE.MeshStandardMaterial({ color: 0x8fd8ff, map: iceTex, roughness: 0.2, metalness: 0.1, flatShading: true, emissive: 0x1d8ae6, emissiveIntensity: 0.9 });
const laneCrystal = (edges) => { const m = crystal(1, 1, laneMat); if (!edges) m.clear(); return m; };
export const iceLane = (from, to, { n = 64, width = 1.7, size = 1, onFinale, onShatter, hold = 0.7, speed = 24 } = {}) => new Promise((res) => {
  const d = to.clone().sub(from).setY(0), len = Math.max(0.5, d.length()), tArr = Math.max(0.16, len / speed); d.normalize(); const pr = V(-d.z, 0, d.x), spikes = [], extra = [];
  const up = V(0, 1, 0), place = (m, p, tilt) => { m.position.set(p.x, ground.y, p.z); m.quaternion.setFromUnitVectors(up, V(tilt.x * 0.45, 1, tilt.z * 0.45).normalize()); scene.add(m); };
  for (let i = 0; i < n; i++) {
    const t = 0.06 + 0.94 * Math.pow(i / (n - 1), 0.85), side = rand(-1, 1), lat = side * width * (0.04 + 0.9 * t) * 0.5, p = from.clone().addScaledVector(d, len * t).addScaledVector(pr, lat);
    const H = size * (0.3 + 0.95 * t) * rand(0.7, 1.25), w = H * rand(0.2, 0.3), m = laneCrystal(false); m.scale.set(w, 0.01, w);
    place(m, p, pr.clone().multiplyScalar(side * 0.35).addScaledVector(d, 0.25)); spikes.push({ m, H, w, t0: t * tArr, p });
  }
  let age = 0, phase = 0; const crack = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ map: crackTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  crack.position.copy(to).setY(ground.y + 0.025); crack.rotation.y = rand(0, 6); crack.scale.setScalar(0.001); scene.add(crack);
  const T_CRACK = tArr + 0.02, T_FIN = tArr + 0.1, T_SHAT = T_FIN + hold + 0.2;
  sfx.ice(); coldMist(V(from.x, ground.y, from.z).addScaledVector(d, 0.8), 0.8, 3);
  spawn({ update(dt) {
    age += dt;
    for (const s of spikes) { const a = age - s.t0; if (a < 0) continue; if (!s.up) { s.up = true; sparks(s.m.position.clone().setY(ground.y + 0.1), { n: 3, speed: 2.5, color: 0xeaffff, mult: 6, life: 0.35, grav: 4, size: 0.5 }); }
      const k = easeOut(clamp(a / 0.16)) * (0.5 + 0.5 * easeOut(clamp(age / 0.8))); s.m.scale.set(s.w, Math.max(0.01, s.H * k), s.w); }
    if (phase === 0 && age > T_CRACK) { phase = 1; sfx.thud(); shake(0.25); crack.material.opacity = 1;
      debris(to.clone().setY(ground.y + 0.1), { n: 12, speed: 4, colors: [0x6b7a8a, 0x3a4658], size: 0.1, life: 1.2, up: 1.6 }); puff(to.clone().setY(ground.y + 0.1), { size: 0.7, grow: 2.2, life: 0.9, color: 0x8fa0b2, rise: 0.4, a0: 0.35 }); }
    if (phase >= 1 && phase < 3) crack.scale.setScalar(2.9 * size * easeOut(clamp((age - T_CRACK) / 0.12)));
    if (phase === 1 && age > T_FIN) { phase = 2; sfx.boom(0.7); shake(0.5); hitstop(60); onFinale?.();
      flash(to.clone().setY(1), { color: 0xaee6ff, k: 12, life: 0.3, dist: 8 }); ring(to.clone().setY(ground.y + 0.05), { r: 4.2 * size, color: 0xdff6ff, life: 0.55, mult: 2.5 });
      sparks(to.clone().setY(0.8), { n: 30, speed: 7, color: 0xeaffff, mult: 6, life: 0.8, size: 0.7 });
      for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28 + rand(-0.3, 0.3), r = i === 0 ? 0 : rand(0.35, 0.85) * size, H = (i === 0 ? 2.4 : rand(1.2, 1.9)) * size, m = laneCrystal(true); m.scale.set(0.7 * size * (i ? 0.6 : 1), 0.01, 0.7 * size * (i ? 0.6 : 1));
        const p = V(to.x + Math.cos(a) * r, 0, to.z + Math.sin(a) * r); place(m, p, V(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5)); extra.push({ m, H, w: m.scale.x, t0: age + i * 0.02 }); } }
    for (const s of extra) { const a = age - s.t0; if (a >= 0) s.m.scale.set(s.w, Math.max(0.01, s.H * easeOut(clamp(a / 0.14))), s.w); }
    if (phase === 2 && age > T_SHAT) { phase = 3; onShatter?.();
      for (const s of [...spikes, ...extra]) { const big = s.H > 1.2; if (!big && Math.random() < 0.5) { scene.remove(s.m); continue; } const p = s.m.position.clone().setY(ground.y + s.m.scale.y * 0.5); shardsPublic(p, big ? 5 : 1, { speed: big ? 6 : 3.5, size: 0.1 + s.H * 0.05 }); scene.remove(s.m); }
      iceShatter(to.clone().setY(0.9), 1.1); crack.material.opacity = 0.8; spikes.length = extra.length = 0; frostPatch(to.clone(), 3.4 * size, 7); frostPatch(from.clone().addScaledVector(d, len * 0.5), Math.min(2.2, len * 0.45), 6); }
    if (phase === 3) { crack.material.opacity = Math.max(0, crack.material.opacity - dt * 0.6); const q = from.clone().addScaledVector(d, len * rand(0.1, 1)).addScaledVector(pr, rand(-0.5, 0.5) * width);
      sparks(q.setY(ground.y + 0.1), { n: 3, speed: 0.7, dir: V(0, 1, 0), cone: 0.5, color: 0xeaffff, mult: 6, life: 1.5, grav: -0.4, size: 0.35 });
      if (age > T_SHAT + 1.4) { scene.remove(crack); res(); return false; } }
    return true; },
  dispose() { scene.remove(crack); for (const s of [...spikes, ...extra]) scene.remove(s.m); } });
});
const shardsPublic = (p, n, o) => shards(p, n, o);

// ---------- fire on a target, and the sparkling wick of a fuse ----------
// ---------- white-blue "teleport in" light used by build, upgrade and level-up ----------
export const BLUE = 0x9fd8ff;
const mkTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t; };
const streakTex = mkTex(128, 256, (x, w, h) => {
  const haze = x.createLinearGradient(0, 0, 0, h); haze.addColorStop(0, 'rgba(255,255,255,0.4)'); haze.addColorStop(0.4, 'rgba(255,255,255,0.1)'); haze.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = haze; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) { const gr = x.createLinearGradient(0, 0, 0, h), a = 0.2 + Math.random() * 0.8; gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(Math.random() * w, 0, 1 + Math.random() * 3, h * (0.5 + Math.random() * 0.5)); }
});
export const poolTex = mkTex(128, 128, (x, w, h) => { const gr = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, w, h); });
export const poolGlow = (c, r, life, peak = 0.7) => {
  const m = new THREE.MeshBasicMaterial({ map: poolTex, color: hot(BLUE, 1.3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const d = new THREE.Mesh(new THREE.CircleGeometry(r, 40), m); d.rotation.x = -Math.PI / 2; d.position.set(c.x, 0.04, c.z); scene.add(d); let a = 0;
  spawn({ update(dt) { a += dt; const k = clamp(a / life); m.opacity = peak * Math.sin(Math.PI * Math.pow(k, 0.7)); if (k >= 1) { scene.remove(d); d.geometry.dispose(); m.dispose(); return false; } return true; } });
};
// onY(top, bottom) gets the band's leading and trailing edges. rim adds a bright thin 3D collar on the trailing edge: the seam where one version turns into the next.
export const glowRise = (c, r, top, dur, onY, band = 1.6, { rim = false } = {}) => new Promise((res) => {
  const mat = new THREE.MeshBasicMaterial({ map: streakTex, color: hot(BLUE, 1.5), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const sl = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.97, 1, 40, 1, true), mat); scene.add(sl);
  let collar = null; if (rim) { collar = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, 0.035, 8, 56), new THREE.MeshBasicMaterial({ color: hot(0xeaf8ff, 3), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); collar.rotation.x = Math.PI / 2; scene.add(collar); }
  poolGlow(c, r * 2.4, dur + 0.3); flash(V(c.x, 0.5, c.z), { color: BLUE, k: 8, life: dur, dist: 6 }); let a = 0;
  spawn({ update(dt) {
    a += dt; const k = clamp(a / dur), y = (top + band) * k * k * (3 - 2 * k), ty = Math.min(y, top), by = Math.max(0, y - band), h = Math.max(0.001, ty - by);
    sl.scale.set(1, h, 1); sl.position.set(c.x, by + h / 2, c.z); sl.visible = ty > by + 0.01; streakTex.offset.x += dt * 0.35;
    if (onY) onY(ty, by);
    if (collar) { collar.visible = by > 0.02 && by < top; collar.position.set(c.x, by, c.z); collar.material.opacity = 0.7 + 0.3 * Math.sin(a * 40);
      if (collar.visible) { const an = rand(0, 6.28); sparks(V(c.x + Math.cos(an) * r, by, c.z + Math.sin(an) * r), { n: 2, speed: 1.2, dir: V(0, -1, 0), cone: 0.6, color: 0xffffff, mult: 6, life: 0.7, grav: 1.5, size: 0.5 }); } }
    if (y < top) { for (let q = 0; q < 2; q++) { const an = rand(0, 6.28); sparks(V(c.x + Math.cos(an) * r, ty, c.z + Math.sin(an) * r), { n: 2, speed: 1.6, dir: V(0, 1, 0), cone: 0.4, color: 0xd6efff, mult: 5, life: 0.8, grav: -2, size: 0.6 }); } }
    if (k >= 1) { scene.remove(sl); sl.geometry.dispose(); mat.dispose(); if (collar) { scene.remove(collar); collar.geometry.dispose(); collar.material.dispose(); } res(); return false; } return true;
  } });
});
export const burn = (getPos, { dur = 2.5, size = 0.6, color = 0xff7a1a } = {}) => {
  let age = 0, t = 0;
  spawn({ update(dt) {
    age += dt; t -= dt;
    if (t <= 0) {
      t = 0.05; const p = getPos().add(V(rand(-0.2, 0.2), rand(-0.1, 0.3), rand(-0.2, 0.2)));
      puff(p, { size: size * 0.8, grow: 0.6, life: 0.45, color, fire: true, mult: 3, rise: 1.8, a0: 0.9 });
      if (Math.random() < 0.4) puff(p.clone().setY(p.y + 0.4), { size, grow: 2, life: 1.0, color: 0x2a2c33, rise: 1.6, a0: 0.4 });
      if (Math.random() < 0.25) sparks(p, { n: 2, speed: 2.5, color: 0xffb050, mult: 6, life: 0.7, grav: -2 });
    }
    return age < dur;
  } });
};
// A fireball's wake is real burning gas left hanging in the air: hot core, orange body, red embers, then smoke that
// drifts up as the ball passes. Same interface as trail() (.head, .stop()), so it drops into flight().
export const fireTrail = ({ size = 0.4, color = 0xff6a10 } = {}) => {
  let last = null, stopped = false, n = 0;
  const fx = { head: V(NaN, NaN, NaN), stop() { stopped = true; },
    update() {
      if (stopped) return false;
      if (!Number.isFinite(fx.head.x)) return true;
      if (!last) last = fx.head.clone();
      const d = fx.head.distanceTo(last), step = size * 0.6, cnt = Math.min(10, Math.floor(d / step));
      for (let i = 1; i <= cnt; i++) {
        const p = last.clone().lerp(fx.head, i / cnt), age = (cnt - i) / Math.max(cnt, 1) * 0.04; n++;
        const j = () => V(rand(-0.12, 0.12), rand(-0.05, 0.2), rand(-0.12, 0.12)).multiplyScalar(size * 2.2);
        puff(p.clone().add(j()), { size: size * rand(0.9, 1.3), grow: -0.7, life: 0.2 + age + rand(0, 0.08), color: 0xffc050, fire: true, mult: 1.5, a0: 0.45, vel: V(rand(-0.3, 0.3), rand(0.4, 1), rand(-0.3, 0.3)) });
        puff(p.clone().add(j()), { size: size * rand(1.4, 2.0), grow: -0.65, life: 0.42 + rand(0, 0.2), color, fire: true, mult: 1.3, a0: 0.6, vel: V(rand(-0.5, 0.5), rand(0.8, 1.8), rand(-0.5, 0.5)) });
        if (n % 2 === 0) puff(p.clone().add(j()), { size: size * rand(1.0, 1.5), grow: -0.5, life: 0.7 + rand(0, 0.3), color: 0xc02a08, fire: true, mult: 1.3, a0: 0.55, vel: V(rand(-0.6, 0.6), rand(1, 2.2), rand(-0.6, 0.6)) });
        if (n % 3 === 0) puff(p.clone().add(j()).add(V(0, size * 0.3, 0)), { size: size * rand(1.6, 2.2), grow: 1.8, life: 1.1 + rand(0, 0.5), color: 0x2a2c33, a0: 0.5, vel: V(rand(-0.4, 0.4), rand(0.7, 1.3), rand(-0.4, 0.4)) });
        if (n % 4 === 0) sparks(p, { n: 2, speed: 2.2, color: 0xffb050, mult: 6, life: 0.9, grav: 3, size: 0.5 });
      }
      if (cnt) last.lerp(fx.head, 1);
      return true;
    } };
  return spawn(fx);
};
export const fuseSparks = (getPos, dur = 0.8) => {
  let age = 0;
  spawn({ update(dt) {
    age += dt; const p = getPos();
    sparks(p, { n: 2, speed: 2.4, dir: V(0, 1, 0), cone: 0.6, color: 0xffc060, mult: 7, life: 0.35, grav: 6, size: 0.7 });
    if (Math.random() < 0.5) puff(p.clone(), { size: 0.14, grow: 1.4, life: 0.35, color: 0xffb050, fire: true, mult: 3, rise: 0.8, a0: 0.9, drift: 0.1 });
    return age < dur;
  } });
};

// each arrow type changes the arrow itself: body colour, glow and a 3D attachment, so it reads in flight
const ARROW_LOOK = {
  multi: { tint: 0xffe08a, mix: 0.55, em: 0xffd060, k: 0.5 },
  flame: { tint: 0xff7a30, mix: 0.6, em: 0xff5a10, k: 1.6 },
  freeze: { tint: 0x9fe0ff, mix: 0.7, em: 0x3a9ae0, k: 1.3 },
  pierce: { tint: 0xffffff, mix: 0.8, em: 0xffffff, k: 1.8 },
  explosive: { tint: 0xd03a18, mix: 0.6, em: 0xff4a10, k: 1.0 },
  thunder: { tint: 0x6ab4ff, mix: 0.65, em: 0x58a6ff, k: 1.8 },
};
export const arrowStyle = (o, kind) => {
  const L = ARROW_LOOK[kind]; if (!L) return;
  for (const m of mats(o)) if (m.color && m.userData.base) { m.color.copy(m.userData.base).lerp(new THREE.Color(L.tint), L.mix); if (m.emissive) { m.emissive.set(L.em); m.emissiveIntensity = L.k; } }
  const box = new THREE.Box3().setFromObject(o), hz = box.max.z, tz = box.min.z, len = hz - tz;
  const sleeve = (color, r, l, z) => { const g = new THREE.CylinderGeometry(r, r * 0.4, l, 10, 1, true); g.rotateX(Math.PI / 2); const s = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: hot(color, 1.4), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); s.position.z = z; o.add(s); return s; };
  if (kind === 'flame') { const f = flameBolt(0xff6a10, len * 0.17); f.position.z = hz - len * 0.05; o.add(f); }
  else if (kind === 'freeze') { const ic = iceBolt(len * 0.12); ic.position.z = hz - len * 0.02; o.add(ic); spawn({ update(dt) { ic.userData.spin(dt); return ic.parent != null; } }); }
  else if (kind === 'pierce') { const m0 = o.children[0]; m0.scale.x *= 1.8; m0.scale.y *= 1.8; m0.scale.z *= 1.2; sleeve(0xffffff, len * 0.07, len * 1.9, tz - len * 0.3); }
  else if (kind === 'thunder') sleeve(0x8cc8ff, len * 0.06, len * 1.1, 0);
  else if (kind === 'explosive') {
    const keg = new THREE.Mesh(new THREE.SphereGeometry(len * 0.1, 12, 10), new THREE.MeshStandardMaterial({ color: 0x2b2b30, metalness: 0.7, roughness: 0.4, emissive: 0xff4a10, emissiveIntensity: 0.5 }));
    keg.position.z = hz - len * 0.3; keg.castShadow = true; o.add(keg);
    let t = 0; spawn({ update(dt) { t -= dt; if (t <= 0) { t = 0.03; const p = o.localToWorld(V(0, len * 0.14, hz - len * 0.3)); sparks(p, { n: 2, speed: 2.4, dir: V(0, 1, 0), cone: 0.6, color: 0xffc060, mult: 7, life: 0.3, grav: 6, size: 0.7 }); } return o.parent != null; } });
  }
};

// A thrown/lobbed object: real ballistics. The launch speed and elevation are given; gravity is solved so it lands exactly on the target.
// The returned promise carries .T (flight time) so landing markers can be timed to it.
export const lob = (obj, from, to, { speed = 20, elev = 0.9, tr = null, spin = 0, stretch = 0.01, tilt = true } = {}) => {
  const d = to.clone().sub(from), R = Math.max(0.5, Math.hypot(d.x, d.z)), dy = d.y, ca = Math.cos(elev), ta = Math.tan(elev);
  const need = Math.max(0.2, R * ta - dy);
  let G = clamp(2 * speed * speed * ca * ca * need / (R * R), 18, 140);
  const v = Math.sqrt(G * R * R / (2 * ca * ca * need)), T = R / (v * ca);
  const hx = d.x / R, hz = d.z / R, vh = v * ca, vy = v * Math.sin(elev);
  let a = 0; if (tr) tr.head.copy(from);
  const p = new Promise((res) => spawn({ update(dt) {
    a = Math.min(T, a + dt); const k = a;
    const x = from.x + hx * vh * k, z = from.z + hz * vh * k, y = from.y + vy * k - 0.5 * G * k * k;
    obj.position.set(x, y, z);
    if (tilt) { const m = V(hx * vh, vy - G * k, hz * vh); obj.lookAt(obj.position.clone().add(m)); }
    if (spin) obj.rotateZ(a * spin);
    const sp = V(hx * vh, vy - G * k, hz * vh).length();
    obj.scale.z = S.juice ? 1 + sp * stretch : 1; obj.scale.x = obj.scale.y = S.juice ? 1 / Math.sqrt(obj.scale.z) : 1;
    if (tr) tr.head.copy(obj.position);
    if (a >= T) { obj.position.set(to.x, to.y, to.z); tr?.stop(); res(); return false; }
    return true;
  } }));
  p.T = T; p.speed = v; p.G = G; return p;
};

// The cup of a swinging arm: where it is, and how fast and which way it is really moving (arm turns about its own x axis).
export const armTip = (arm, spring, local) => {
  const pos = arm.localToWorld(local.clone()), pivot = arm.getWorldPosition(V()), axis = V(1, 0, 0).transformDirection(arm.parent.matrixWorld);
  const vel = axis.cross(pos.clone().sub(pivot)).multiplyScalar(spring.v);
  return { pos, vel, speed: vel.length(), elev: Math.asin(clamp(vel.y / Math.max(vel.length(), 1e-4), -1, 1)) };
};

let debrisCount = 0;
// Bone and body chunks sprayed along a direction (something fast tore through): tumbling, bouncing, then settling.
export const chunks = (p, dir, { n = 14, colors = [0xe8e2d0, 0xcfc8b4, 0xb7ae98], speed = 9, size = 0.2, life = 4, spread = 0.5 } = {}) => {
  if (!S.juice) n = Math.ceil(n * 0.3);
  for (let i = 0; i < n && debrisCount < 260; i++) {
    const skull = i === 0, v = dir.clone().multiplyScalar(speed * rand(0.5, 1.2)).add(randUnit().multiplyScalar(speed * spread * rand(0.2, 0.8))); v.y = Math.abs(v.y) + rand(1.5, 5);
    const m = new THREE.Mesh(skull ? new THREE.SphereGeometry(1, 10, 8) : boxGeo, litMat(colors[i % colors.length])), s = size * rand(0.7, 1.4) * (skull ? 0.7 : 1);
    m.scale.set(s * (skull ? 1 : rand(0.4, 0.7)), s * (skull ? 1 : rand(0.4, 0.7)), s * (skull ? 1 : rand(1.4, 2.6)));
    m.position.copy(p).add(V(rand(-0.25, 0.25), rand(-0.4, 0.4), rand(-0.25, 0.25))); m.castShadow = true; scene.add(m); debrisCount++;
    const spin = randUnit().multiplyScalar(rand(6, 18)); let age = 0, rest = false;
    spawn({ update(dt) {
      age += dt;
      if (!rest) {
        v.y -= 18 * dt; m.position.addScaledVector(v, dt); m.rotation.x += spin.x * dt; m.rotation.y += spin.y * dt; m.rotation.z += spin.z * dt;
        if (m.position.y < ground.y + m.scale.y * 0.5) { m.position.y = ground.y + m.scale.y * 0.5; v.y *= -0.35; v.x *= 0.6; v.z *= 0.6; spin.multiplyScalar(0.55); if (Math.abs(v.y) < 0.8) { rest = true; } }
      }
      if (age > life - 0.7) m.scale.multiplyScalar(0.95);
      return age < life;
    }, dispose() { scene.remove(m); debrisCount--; } });
  }
};

// A shell of compressed air that trails a very fast object: bright at the nose, fading to nothing behind it (the "space distortion").
export const machCone = (len = 2.6, r = 0.55, color = 0xbfd8ff) => {
  const mk = (rad, ln, mult) => {
    const geo = new THREE.CylinderGeometry(0.02, rad, ln, 20, 1, true), pos = geo.attributes.position, col = [];
    for (let i = 0; i < pos.count; i++) { const k = (pos.getY(i) + ln / 2) / ln; col.push(k * mult, k * mult, k * mult); }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: hot(color, 1), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    m.userData.ln = ln; scene.add(m); return m;
  };
  const cones = [mk(r, len, 0.3), mk(r * 1.7, len * 1.3, 0.1)], up = V(0, 1, 0), q = new THREE.Quaternion(); let age = 0, alive = true, fade = 1;
  const fx = { place(pos, dir) { q.setFromUnitVectors(up, dir); for (const c of cones) { c.quaternion.copy(q); c.position.copy(pos).addScaledVector(dir, -c.userData.ln / 2); } },
    stop() { alive = false; },
    update(dt) { age += dt; if (!alive) fade -= dt * 6; const w = 1 + Math.sin(age * 70) * 0.06; for (const c of cones) { c.scale.set(w, 1, w); c.material.opacity = Math.max(0, fade); } return fade > 0; },
    dispose() { for (const c of cones) { scene.remove(c); c.geometry.dispose(); c.material.dispose(); } } };
  return spawn(fx);
};

// ---------- main loop ----------
let prevT = performance.now(), frameN = 0;
const camOff = V();
renderer.setAnimationLoop(() => {
  const t0 = performance.now();
  const real = Math.min(Math.max(0, (t0 - prevT) / 1000), 0.05);
  prevT = t0;
  S.time += real;
  let dt = real * S.slow;
  if (S.freeze > 0) { S.freeze -= real; dt = 0; }
  for (const f of ticks) f(dt, real);
  for (const m of mixers) {
    if (m.sleep) continue;
    if (m.skip > 1) { m.acc = (m.acc || 0) + dt; if (((m.n = (m.n || 0) + 1)) % m.skip) continue; m.update(m.acc); m.acc = 0; } else m.update(dt);
  }
  for (let i = live.length - 1; i >= 0; i--) if (!live[i].update(dt)) { live[i].dispose?.(); live.splice(i, 1); }
  gpuFx.tick(dt, ground.y);
  S.trauma = Math.max(0, S.trauma - real * 1.5);
  controls.update();
  const tr = S.trauma * S.trauma;
  camOff.set(Math.sin(S.time * 63) + Math.sin(S.time * 41.7), Math.sin(S.time * 57.3 + 2) + Math.sin(S.time * 37), Math.sin(S.time * 49 + 5)).multiplyScalar(0.16 * tr);
  camera.position.add(camOff); camera.rotation.z += Math.sin(S.time * 71) * 0.01 * tr;
  // On 144Hz MAX (comp), shadow maps update every 2nd frame and direct render bypasses multi-pass 4K bloom for maximum FPS
  if (++frameN % gfxCfg.shadowSkip === 0) renderer.shadowMap.needsUpdate = true;
  if (gfxCfg.direct) renderer.render(scene, camera);
  else composer.render();
  camera.position.sub(camOff); camera.rotation.z -= Math.sin(S.time * 71) * 0.01 * tr;
  S.cpu = S.cpu * 0.9 + (performance.now() - t0) * 0.1;
  const gap = Math.min(0.25, Math.max(0.0005, (t0 - (S.last || t0)) / 1000)); S.last = t0;
  S.gap = (S.gap || gap) * 0.95 + gap * 0.05;
  // Phase 4 dynamic 4K resolution scaling: keeps 4K displays silky when GPU/CPU load spikes, while HTML HUD stays native 4K
  if (gfxCfg.dynRes && (dynTimer += real) >= 1.5) {
    dynTimer = 0;
    const rawW = stage.clientWidth * Math.min(devicePixelRatio || 1, gfxCfg.dpr);
    if (rawW > 1920) {
      const prev = resScale;
      if (S.cpu > 11 && resScale > 0.72) resScale = Math.max(0.72, +(resScale - 0.07).toFixed(2));
      else if (S.cpu < 5.5 && resScale < 1.0) resScale = Math.min(1.0, +(resScale + 0.07).toFixed(2));
      if (resScale !== prev) fit();
    }
  }
});

// ground made of the real hex tiles
export const buildGround = async (radius = 3) => {
  const tile = await load('hex_grass.gltf'), g = new THREE.Group(), ROW = 1.7320508;
  for (let row = -radius - 1; row <= radius + 1; row++) for (let col = -radius - 2; col <= radius + 2; col++) {
    const x = col * 2 + (row & 1), z = row * ROW;
    if (Math.hypot(x, z) > radius * 2 + 0.5) continue;
    const o = tile.scene.clone(true); o.position.set(x, 0, z); shadowize(o); o.traverse((m) => { if (m.isMesh) m.castShadow = false; }); g.add(o);
  }
  scene.add(g); return g;
};
