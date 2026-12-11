// Wookar arena: the pitch page's live 3D sandbox. It runs on Hero Isle's own FX core, so every ability uses the same GPU sparks,
// billowing blasts, dust shockwaves, fire, debris, lightning, rising rocks, danger-zone decals and hit-stop as the real game.
import {
  THREE, S, rand, clamp, lerp, easeOut, V, scene, camera, controls, spawn, after, sparks, ring, flash, puff, debris, star, dome, scorch,
  shake, hitstop, load, char, equip, wpos, popText, trail, lightning, explosion, hot, fuseSparks, lob, chunks, burn, Spring, buildGround,
  shadowize, tameMetal, clips, bloom,
} from '/client/fx-core.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { tremble, blob, setSchool, earthReady, spike } from '/client/fx-earth.js';
import { lightColumn, slowmo, lootGem } from '/client/fx-kit.js';

const PI = Math.PI;
const BOSS_H = 3.1, HERO_H = 1.75, MAX_HP = 3600;
const HOME = V(0, 0, -3.2);
const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
const sleep = (s) => new Promise((res) => after(s, res));

// ---------------------------------------------------------------- look variants
// Each look is its own forged GLB; if a file is missing the base model is recoloured by material name instead.
export const LOOKS = {
  classic: { file: 'chewy/classic-fur.glb', bolt: 0x3dff8a, rune: 0x22c55e,
    pal: { Fur_Base: 0x5c2d14, Fur_Light: 0x995826, Fur_Dark: 0x2c1408, Leather_Bandolier: 0x2a170d, Metal_Canister: 0xc2c8d4, Brass_Trim: 0xd49b38, Rune_Glow: 0x22c55e, Eye_Amber: 0xf59e0b } },
  elder: { file: 'chewy/elder-silverback.glb', bolt: 0xffc84a, rune: 0xf59e0b,
    pal: { Fur_Base: 0x3d2419, Fur_Light: 0xcbd5e1, Fur_Dark: 0x1c120d, Leather_Bandolier: 0x24130a, Metal_Canister: 0xf0c15a, Brass_Trim: 0xfde047, Rune_Glow: 0xf59e0b, Eye_Amber: 0xfbbf24 } },
  cursed: { file: 'chewy/cursed-wood.glb', bolt: 0xc084fc, rune: 0xa855f7,
    pal: { Fur_Base: 0x2c2030, Fur_Light: 0x6b4f78, Fur_Dark: 0x160f1a, Leather_Bandolier: 0x181320, Metal_Canister: 0x8b9eb8, Brass_Trim: 0x7c3aed, Rune_Glow: 0xc084fc, Eye_Amber: 0x38bdf8 } },
};

// ---------------------------------------------------------------- the game's danger-zone decal (fills from the centre; fill touching the rim = impact)
const DZ_FS = `uniform float uFill, uTime, uR, uA; uniform vec3 uCol; varying vec2 vP;
  void main(){
    float d = length(vP); if (d > 1.0) discard;
    float px = 1.0 / max(uR, 0.6), ang = atan(vP.y, vP.x);
    float inF = 1.0 - smoothstep(uFill - px * 0.3, uFill, d);
    float churn = 0.86 + 0.14 * sin(ang * 9.0 + d * 26.0 - uTime * 5.0);
    float a = mix(0.07, (0.24 + 0.24 * uFill) * churn, inF);
    vec3 c = mix(uCol * 0.5, uCol * (0.9 + 0.2 * churn), inF);
    float front = (1.0 - smoothstep(0.0, px * 0.5, abs(d - uFill))) * step(0.03, uFill) * step(uFill, 0.995);
    float rim = smoothstep(1.0 - px * 0.7, 1.0 - px * 0.3, d);
    float beat = 0.7 + 0.3 * sin(uTime * (8.0 + 24.0 * uFill));
    a = max(a, front * 0.95); c = mix(c, vec3(1.0, 0.93, 0.8), front * 0.8);
    a = max(a, rim * beat); c = mix(c, mix(uCol, vec3(1.0), 0.4), rim);
    c += smoothstep(0.8, 1.0, uFill) * 0.3 * uCol;
    gl_FragColor = vec4(c, a * uA);
  }`;
// the same look stretched along a charge lane: it fills from the boss toward the far end
const LANE_FS = `uniform float uFill, uTime, uR, uA; uniform vec3 uCol; varying vec2 vP;
  void main(){
    float u = abs(vP.x), v = vP.y;
    float inF = 1.0 - smoothstep(uFill - 0.02, uFill, v);
    float churn = 0.86 + 0.14 * sin(v * 38.0 - uTime * 6.0 + u * 5.0);
    float a = mix(0.07, (0.24 + 0.24 * uFill) * churn, inF);
    vec3 c = mix(uCol * 0.5, uCol * (0.9 + 0.2 * churn), inF);
    float front = (1.0 - smoothstep(0.0, 0.025, abs(v - uFill))) * step(0.02, uFill) * step(uFill, 0.995);
    float edge = smoothstep(0.84, 0.95, u) + smoothstep(0.97, 1.0, v);
    float beat = 0.7 + 0.3 * sin(uTime * (8.0 + 24.0 * uFill));
    a = max(a, front * 0.95); c = mix(c, vec3(1.0, 0.93, 0.8), front * 0.8);
    a = max(a, min(1.0, edge) * beat); c = mix(c, mix(uCol, vec3(1.0), 0.4), min(1.0, edge));
    gl_FragColor = vec4(c, a * uA);
  }`;
const dzGeo = new THREE.CircleGeometry(1, 72).rotateX(-PI / 2);
const laneGeo = new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2);
const dangerMat = (fs, col, r) => {
  const m = new THREE.ShaderMaterial({
    uniforms: { uFill: { value: 0 }, uTime: { value: rand(0, 9) }, uR: { value: r }, uA: { value: 1 }, uCol: { value: new THREE.Color(col) } },
    vertexShader: fs === DZ_FS
      ? 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
      : 'varying vec2 vP; void main(){ vP = vec2(position.x * 2.0, position.z + 0.5); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: fs, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  m.toneMapped = false; return m;
};
// A hostile zone exactly like the game's: the decal fills over the wind-up while the ground inside trembles and embers leak at the rim.
const danger = (x, z, r, dur, { col = 0xff2236, school = 'fire', rocks = true } = {}) => new Promise((res) => {
  const mat = dangerMat(DZ_FS, col, r), mesh = new THREE.Mesh(dzGeo, mat);
  mesh.position.set(x, 0.13, z); mesh.scale.setScalar(r); mesh.renderOrder = 3; scene.add(mesh);
  if (rocks) { setSchool(school); tremble(scene, blob(V(x, 0, z), r), { n: Math.min(30, Math.round(10 + r * 5)), dur, lift: 0.4 + r * 0.1 }); }
  let t = 0, fade = 0;
  spawn({ update(dt) {
    t += dt; mat.uniforms.uTime.value += dt;
    if (t < dur) {
      mat.uniforms.uFill.value = t / dur;
      if (Math.random() < dt * 18) { const a = rand(0, 6.283); sparks(V(x + Math.cos(a) * r * 0.95, 0.12, z + Math.sin(a) * r * 0.95), { n: 1, speed: 1.4, dir: V(0, 1, 0), cone: 0.22, color: col, mult: 5, life: 0.55, grav: -0.9, size: 0.55 }); }
      return true;
    }
    if (!fade) { mat.uniforms.uFill.value = 1; res(); }
    fade += dt; mat.uniforms.uA.value = Math.max(0, 1.4 * (1 - fade / 0.2));
    if (fade >= 0.2) { scene.remove(mesh); mat.dispose(); return false; }
    return true;
  } });
});
const laneDanger = (from, to, width, dur, col = 0xff2236) => new Promise((res) => {
  const len = from.distanceTo(to), mat = dangerMat(LANE_FS, col, width), mesh = new THREE.Mesh(laneGeo, mat);
  mesh.position.copy(from).lerp(to, 0.5).setY(0.13); mesh.rotation.y = yawTo(from, to); mesh.scale.set(width, 1, len); mesh.renderOrder = 3; scene.add(mesh);
  let t = 0, fade = 0;
  spawn({ update(dt) {
    t += dt; mat.uniforms.uTime.value += dt;
    if (t < dur) {
      mat.uniforms.uFill.value = t / dur;
      if (Math.random() < dt * 22) { const k = rand(0, 1), s = Math.random() < 0.5 ? -1 : 1, p = from.clone().lerp(to, k), side = V(Math.cos(mesh.rotation.y), 0, -Math.sin(mesh.rotation.y)); p.addScaledVector(side, s * width * 0.48); sparks(p.setY(0.12), { n: 1, speed: 1.4, dir: V(0, 1, 0), cone: 0.22, color: col, mult: 5, life: 0.5, grav: -0.9, size: 0.5 }); }
      return true;
    }
    if (!fade) { mat.uniforms.uFill.value = 1; res(); }
    fade += dt; mat.uniforms.uA.value = Math.max(0, 1.4 * (1 - fade / 0.2));
    if (fade >= 0.2) { scene.remove(mesh); mat.dispose(); return false; }
    return true;
  } });
});

// ---------------------------------------------------------------- arena
export async function initArena(cb) {
  const say = (k, ...a) => cb[k]?.(...a);
  scene.background = new THREE.Color(0x9cc4e4);
  scene.fog = new THREE.Fog(0x9cc4e4, 28, 70);
  // a sunlit clearing is far brighter than the game's dusk lab, so the glow is trimmed to keep blasts readable instead of washing out
  bloom.strength = 0.45; bloom.threshold = 1.12;
  const far = new THREE.Mesh(new THREE.CircleGeometry(80, 48).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ color: 0x5d8f3c, roughness: 0.95 }));
  far.position.y = -0.06; far.receiveShadow = true; scene.add(far);
  await Promise.all([buildGround(5), earthReady]);
  say('boot', 'Planting the forest clearing…');

  // ---- forest clearing: real KayKit trees, hills, rocks, banners, keg stacks and torches. Trees are on springs so roars and blasts sway them.
  const trees = [];
  const prop = async (file, x, z, s = 1, ry = 0, sway = false) => {
    try {
      const o = (await load(file)).scene.clone(true); shadowize(o); tameMetal(o); o.position.set(x, 0, z); o.scale.setScalar(s); o.rotation.y = ry;
      if (sway) { const pivot = new THREE.Group(); pivot.position.set(x, 0, z); o.position.set(0, 0, 0); pivot.add(o); scene.add(pivot); trees.push({ g: pivot, sx: new Spring(60, 5), sz: new Spring(60, 5) }); return pivot; }
      scene.add(o); return o;
    } catch { return null; }
  };
  const ringSpots = [];
  for (let i = 0; i < 26; i++) { const a = (i / 26) * PI * 2 + rand(-0.08, 0.08), r = rand(9.2, 11.2); ringSpots.push([Math.sin(a) * r, Math.cos(a) * r, a]); }
  await Promise.all(ringSpots.map(([x, z], i) => {
    if (z > 6.5 && Math.abs(x) < 6) return null; // keep the camera side open
    const f = ['trees_A_large.gltf', 'trees_B_large.gltf', 'trees_A_medium.gltf', 'trees_B_medium.gltf', 'tree_single_A.gltf', 'tree_single_B.gltf'][i % 6];
    return prop(f, x, z, rand(0.95, 1.25), rand(0, 6.28), true);
  }));
  await Promise.all([
    prop('hills_A_trees.gltf', -15, -12, 1.6, 0.3), prop('hills_B_trees.gltf', 14, -13, 1.7, 2.1), prop('hills_C_trees.gltf', 0, -17, 1.8, 0.6),
    prop('banner_red_full.gltf', -2.6, -5.8, 1.0, 0), prop('banner_red_full.gltf', 2.6, -5.8, 1.0, 0),
    prop('Wood_Log_Stack.gltf', -5.0, -4.6, 0.9, 0.5), prop('tent.gltf', 5.6, -6.2, 1.0, -0.7),
    prop('barrel_large.gltf', 4.1, -3.9, 0.42, 0.3), prop('barrel_large.gltf', 4.7, -4.4, 0.42, 1.2), prop('barrel_large.gltf', 4.35, -4.15, 0.36, 2.2),
    prop('rock_single_A.gltf', -6.2, -1.5, 1.1, 0.4), prop('rock_single_C.gltf', 6.6, -0.6, 1.0, 2.0), prop('rock_single_D.gltf', -6.8, 3.2, 0.9, 1.1),
    prop('torch_lit.gltf', -3.3, -3.6, 1.0, 0), prop('torch_lit.gltf', 3.3, -3.6, 1.0, 0),
  ]);
  const torchLights = [-3.3, 3.3].map((x) => { const l = new THREE.PointLight(0xff9a40, 6, 7, 2); l.position.set(x, 1.6, -3.6); scene.add(l); return l; });
  spawn({ update() { const t = S.time; torchLights.forEach((l, i) => { l.intensity = 5.2 + Math.sin(t * 13 + i * 2) * 0.7 + Math.sin(t * 29 + i) * 0.4; if (Math.random() < 0.25) sparks(V(l.position.x, 1.45, l.position.z), { n: 1, speed: 0.8, dir: V(0, 1, 0), cone: 0.3, color: 0xffa040, mult: 5, life: 0.8, grav: -1.2, size: 0.4 }); }); return true; } });
  spawn({ update(dt) { for (const t of trees) { t.g.rotation.x = t.sx.step(dt); t.g.rotation.z = t.sz.step(dt); } return true; } });
  const gust = (c, power, radius = 14) => { for (const t of trees) { const dx = t.g.position.x - c.x, dz = t.g.position.z - c.z, d = Math.hypot(dx, dz); if (d > radius) continue; const k = power * (1 - d / radius); t.sx.v += (dz / d) * k; t.sz.v -= (dx / d) * k; } };

  // ---- heroes (the Marksman shows the fixed crossbow grip in every clip)
  say('boot', 'Suiting up the hero squad…');
  const HEROES = [
    { key: 'knight', file: 'Knight.glb', home: V(-3.0, 0, 3.6), gear: [['sword_1handed.gltf', 'r'], ['shield_badge_color.gltf', 'l']] },
    { key: 'ranger', file: 'Ranger.glb', home: V(-1.0, 0, 4.4), gear: [['bow_withString.gltf', 'l', { rot: [0, 0, PI] }]] },
    { key: 'marks', file: 'Marksman.glb', home: V(1.1, 0, 4.4), gear: [['crossbow_2handed.gltf', 'r']] },
    { key: 'mage', file: 'Mage.glb', home: V(3.1, 0, 3.6), gear: [['staff.gltf', 'r']] },
  ];
  const heroes = [];
  for (const d of HEROES) {
    const c = await char(d.file, HERO_H); c.wrap.position.copy(d.home); c.wrap.rotation.y = PI; c.play('Idle_A');
    const w = []; for (const [f, side, o] of d.gear) w.push(await equip(c, f, side, o || {}));
    heroes.push({ ...d, c, w, busy: 0, cd: rand(0.4, 1.6) });
  }
  const H = Object.fromEntries(heroes.map((h) => [h.key, h]));
  const xbowTip = new THREE.Object3D(); xbowTip.position.set(0, 0.1, 1.16); H.marks.w[0].add(xbowTip);
  const has = (n) => !!clips[n];

  // ---- the boss
  say('boot', 'Waking Wookar…');
  let boss = null, bowcaster = null, muzzle = null, look = 'classic', glowMats = [], bodyMats = [];
  const enr = { on: false, k: 0 };
  const lean = new Spring(150, 13), recoil = new Spring(220, 16);
  const buildBowcaster = async (c) => {
    try {
      const w = await equip(c, 'bowcaster.glb', 'r');
      return { w, muzzle: w.getObjectByName('muzzle') || (() => { const m = new THREE.Object3D(); m.position.set(0, 0.12, 1.2); w.add(m); return m; })() };
    } catch {
      // stand-in until the forged bowcaster exists: the KayKit crossbow with glowing limb orbs and a rune rail
      const w = await equip(c, 'crossbow_2handed.gltf', 'r');
      const gm = new THREE.MeshBasicMaterial({ color: hot(LOOKS[look].bolt, 1.5), toneMapped: false });
      // ref-art bowcaster: dark metal balls on short stalks at the limb tips, a glowing rune rail along the top
      const ballMat = new THREE.MeshStandardMaterial({ color: 0x1c1e24, metalness: 0.4, roughness: 0.35 }), stalkMat = new THREE.MeshStandardMaterial({ color: 0x3a3d45, metalness: 0.3, roughness: 0.5 });
      for (const sx of [-0.56, 0.56]) {
        const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 8), stalkMat); stalk.position.set(sx, 0.13, 0.9); w.add(stalk);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), ballMat); ball.position.set(sx, 0.23, 0.9); ball.castShadow = true; w.add(ball);
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.7), gm); rail.position.set(0, 0.19, 0.55); w.add(rail);
      w.userData.standInGlow = gm;
      const m = new THREE.Object3D(); m.position.set(0, 0.1, 1.18); w.add(m); return { w, muzzle: m };
    }
  };
  const collectMats = (c) => {
    glowMats = []; bodyMats = [];
    c.body.traverse((o) => { for (const m of [].concat(o.material || [])) { if (!m.emissive) continue; if (/glow|rune|eye/i.test(m.name) || m.emissiveIntensity > 0.05 && m.emissive.getHex() !== 0) glowMats.push(m); else bodyMats.push(m); } });
    bowcaster?.w.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.emissive && /glow|rune/i.test(m.name)) glowMats.push(m); });
  };
  let flashT = 0, wind = 0;
  spawn({ update(dt) {
    // body glow: enrage heat, the wind-up glow before a charge, and a white flash when struck; rune/eye materials keep their own glow
    flashT = Math.max(0, flashT - dt);
    enr.k += ((enr.on ? 1 : 0) - enr.k) * Math.min(1, dt * 3);
    const heat = enr.k * (0.12 + 0.05 * Math.sin(S.time * 7)) + wind * wind * 0.3, fl = flashT > 0 ? flashT / 0.09 : 0;
    for (const m of bodyMats) { m.emissive.setRGB(1 * heat + fl * 0.5, 0.22 * heat + fl * 0.5, 0.03 * heat + fl * 0.5); m.emissiveIntensity = 1; }
    if (boss) {
      boss.wrap.rotation.order = 'YXZ';
      boss.wrap.rotation.x = -lean.step(dt) * 0.2;
      boss.body.position.z = -recoil.step(dt) * 0.35;
    }
    return true;
  } });
  const spawnBoss = async (key) => {
    const L = LOOKS[key]; let c;
    try { c = await char(L.file, BOSS_H); }
    catch {
      c = await char('Chewy_MiniBoss.glb', BOSS_H);
      c.body.traverse((o) => { for (const m of [].concat(o.material || [])) { const col = L.pal[m.name]; if (col !== undefined) { m.color.setHex(col); if (m.emissive && /Rune|Eye/.test(m.name)) m.emissive.setHex(col); } } });
    }
    c.play('Idle_A'); return c;
  };
  const placeBoss = async (key) => {
    const old = boss, pos = old ? old.wrap.position.clone() : HOME.clone(), ry = old ? old.wrap.rotation.y : 0;
    const c = await spawnBoss(key); look = key;
    if (old) { old.wrap.visible = false; old.wrap.removeFromParent(); }
    boss = c; boss.wrap.position.copy(pos); boss.wrap.rotation.y = ry;
    bowcaster = await buildBowcaster(c); muzzle = bowcaster.muzzle; collectMats(c);
    if (bowcaster.w.userData.standInGlow) bowcaster.w.userData.standInGlow.color.copy(hot(enr.on ? 0xff6a20 : LOOKS[key].bolt, 2.4));
  };
  await placeBoss('classic');
  const bone = (n) => boss.body.getObjectByName(n);
  const bPos = (n, up = 0) => { const b = bone(n); return b ? wpos(b).add(V(0, up, 0)) : boss.wrap.position.clone().add(V(0, BOSS_H * 0.6 + up, 0)); };
  const chest = () => boss.wrap.position.clone().add(V(0, BOSS_H * 0.55, 0));
  const fwd = () => V(Math.sin(boss.wrap.rotation.y), 0, Math.cos(boss.wrap.rotation.y));
  const boltCol = () => (enr.on ? 0xff7a2a : LOOKS[look].bolt);

  // ---------------------------------------------------------------- shared motion helpers
  const turn = (c, toYaw, T = 0.25) => new Promise((res) => {
    const from = c.wrap.rotation.y; let d = toYaw - from; d = Math.atan2(Math.sin(d), Math.cos(d)); let a = 0;
    spawn({ update(dt) { a += dt; const k = easeOut(clamp(a / T)); c.wrap.rotation.y = from + d * k; if (k >= 1) { res(); return false; } return true; } });
  });
  const move = (c, to, T, { arc = 0, ease = (u) => u, step = null } = {}) => new Promise((res) => {
    const from = c.wrap.position.clone(); let a = 0, st = 0;
    spawn({ update(dt) {
      a += dt; const u = clamp(a / T), k = ease(u);
      c.wrap.position.set(lerp(from.x, to.x, k), arc * 4 * u * (1 - u), lerp(from.z, to.z, k));
      if (step && (st -= dt) <= 0) { st = step.every; step.fn(); }
      if (u >= 1) { res(); return false; } return true;
    } });
  });
  const dmgText = (p, n, color = '#ff6b6b', size = 0.55) => popText(p, String(n), { color, size });
  // a hero gets hit: flinch, physical knock-back arc, then walks back to its spot
  const knock = (h, dir, dist = 1.2, height = 0.6, dmg = 60) => {
    const c = h.c, to = c.wrap.position.clone().addScaledVector(dir, dist); to.x = clamp(to.x, -7, 7); to.z = clamp(to.z, -6, 7);
    h.busy = 2.2; c.play(dist > 1.6 ? 'Hit_B' : 'Hit_A', { once: true, fade: 0.05 });
    dmgText(c.wrap.position.clone().add(V(0, 2.1, 0)), '-' + dmg);
    move(c, to, 0.42, { arc: height, ease: easeOut }).then(async () => {
      puff(c.wrap.position.clone().setY(0.15), { size: 0.6, grow: 1.6, life: 0.7, color: 0xcdbfa0, rise: 0.25, drift: 0.8, a0: 0.4 });
      await sleep(0.45); await home(h);
    });
  };
  const home = async (h) => {
    const c = h.c; if (c.wrap.position.distanceTo(h.home) > 0.25) {
      await turn(c, yawTo(c.wrap.position, h.home), 0.12); c.play('Running_A', { fade: 0.1 });
      await move(c, h.home, Math.max(0.25, c.wrap.position.distanceTo(h.home) / 5.5));
    }
    c.play('Idle_A', { fade: 0.15 }); await turn(c, yawTo(c.wrap.position, boss.wrap.position), 0.2); h.busy = 0;
  };
  const dodge = (h, side, dist = 1.6, away = null) => {
    const c = h.c, f = V(Math.sin(c.wrap.rotation.y), 0, Math.cos(c.wrap.rotation.y)), r = V(f.z, 0, -f.x).multiplyScalar(side);
    if (away) { const d = c.wrap.position.clone().sub(away).setY(0); if (d.lengthSq() > 1e-4) { d.normalize(); side = d.dot(V(f.z, 0, -f.x)) >= 0 ? 1 : -1; r.copy(d); } }
    h.busy = 1.6; c.play(has('Dodge_Right') && has('Dodge_Left') ? (side > 0 ? 'Dodge_Left' : 'Dodge_Right') : 'Jump_Full_Short', { once: true, fade: 0.05 });
    const to = c.wrap.position.clone().addScaledVector(r, dist);
    move(c, to, 0.38, { ease: easeOut, arc: 0.15 }).then(async () => { puff(to.clone().setY(0.12), { size: 0.5, grow: 1.5, life: 0.6, color: 0xcdbfa0, rise: 0.2, a0: 0.35 }); await sleep(0.5); await home(h); });
  };
  const hitBoss = (dmg, at, color = '#ffffff', crit = false) => {
    flashT = 0.09; hp = Math.max(floor, hp - dmg); say('hp', hp, MAX_HP, enr.on, dead);
    dmgText(at.clone().add(V(rand(-0.4, 0.4), 0.6, 0)), (crit ? 'CRIT ' : '') + '-' + dmg, color, crit ? 0.85 : 0.5);
  };

  // a projectile that flies a shallow arc and points along its path, with a ribbon trail
  const shoot = (obj, from, to, T, { color = 0xffffff, width = 0.12, arc = 0.25, onHit } = {}) => {
    const tr = trail({ color, width, life: 0.3, mult: 4 }); scene.add(obj); obj.position.copy(from); let a = 0;
    const at = (k) => from.clone().lerp(to, k).add(V(0, arc * 4 * k * (1 - k), 0));
    spawn({ update(dt) {
      a += dt; const k = clamp(a / T), p = at(k); obj.position.copy(p); obj.lookAt(at(Math.min(1, k + 0.02))); tr.head.copy(p);
      if (k >= 1) { tr.stop(); onHit?.(obj); return false; } return true;
    } });
  };
  const arrowMesh = async (file, s = 1, glow = null) => {
    const o = (await load(file)).scene.clone(true); o.scale.setScalar(s);
    if (glow) o.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.emissive = new THREE.Color(glow); m.material.emissiveIntensity = 1.6; } });
    return o;
  };
  // a bolt that misses buries itself in the dirt at an angle, then sinks away a few seconds later
  const stick = (o, p) => {
    o.position.copy(p); o.position.y = 0.12; puff(p.clone().setY(0.1), { size: 0.35, grow: 1.4, life: 0.6, color: 0xb8a582, rise: 0.3, a0: 0.4 });
    debris(p.clone().setY(0.1), { n: 4, speed: 2.5, size: 0.07, colors: [0x6b4a2a, 0x8a6a40] }); let a = 0;
    spawn({ update(dt) { a += dt; if (a > 3) o.position.y -= dt * 0.4; if (a > 4) { o.removeFromParent(); return false; } return true; } });
  };

  // ---------------------------------------------------------------- hero auto-attacks (the battle around the boss)
  let skirmish = false, hp = MAX_HP, floor = 0, dead = false;
  const heroAttack = async (h) => {
    if (dead || !boss) return;
    const c = h.c, target = chest().add(V(rand(-0.4, 0.4), rand(-0.3, 0.4), 0)); h.busy = 1.2;
    await turn(c, yawTo(c.wrap.position, boss.wrap.position), 0.12);
    if (h.key === 'ranger') {
      c.play('Ranged_Bow_Release', { once: true, fade: 0.06 }); await sleep(0.32); say('sfx', 'twang', 0.35);
      const hand = wpos(c.body.getObjectByName('handslot.l') || c.body);
      shoot(await arrowMesh('arrow_bow.gltf', 0.9), hand, target, 0.32, { color: 0xeaffd8, width: 0.08, arc: 0.5, onHit: (o) => { o.removeFromParent(); sparks(target, { n: 8, speed: 4, color: 0xfff0c0, mult: 5, life: 0.4 }); hitBoss(Math.round(rand(52, 74)), target); } });
    } else if (h.key === 'marks') {
      c.play('Ranged_2H_Aiming', { fade: 0.08 }); await sleep(0.35); c.play('Ranged_2H_Shoot', { once: true, fade: 0.04 }); say('sfx', 'shot', 0.35);
      const from = wpos(xbowTip); flash(from, { color: 0xffe0a0, k: 8, life: 0.12, dist: 4 }); puff(from, { size: 0.25, grow: 2, life: 0.5, color: 0x9a9a9a, rise: 0.3, a0: 0.35 });
      shoot(await arrowMesh('arrow_crossbow.gltf', 1.0, 0xffc040), from, target, 0.2, { color: 0xffd27a, width: 0.1, arc: 0.12, onHit: (o) => { o.removeFromParent(); sparks(target, { n: 14, speed: 6, color: 0xffd27a, mult: 6, life: 0.45 }); hitBoss(Math.round(rand(88, 120)), target, '#ffd27a'); } });
    } else if (h.key === 'mage') {
      c.play('Ranged_Magic_Shoot', { once: true, fade: 0.06 }); await sleep(0.35); say('sfx', 'zap', 0.3);
      const from = wpos(c.body.getObjectByName('handslot.r') || c.body).add(V(0, 0.5, 0)), orbM = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), new THREE.MeshBasicMaterial({ color: hot(0xc9a6ff, 4), toneMapped: false }));
      shoot(orbM, from, target, 0.42, { color: 0xb070ff, width: 0.22, arc: 0.6, onHit: (o) => { o.removeFromParent(); dome(target, { r: 0.7, color: 0xb070ff, life: 0.3 }); sparks(target, { n: 14, speed: 5, color: 0xd0a0ff, mult: 6, life: 0.5 }); hitBoss(Math.round(rand(70, 96)), target, '#d7b8ff'); } });
    } else {
      // the Knight dashes in, chops, and falls back to the line
      const p0 = c.wrap.position.clone(), to = boss.wrap.position.clone().add(c.wrap.position.clone().sub(boss.wrap.position).setY(0).normalize().multiplyScalar(1.9));
      c.play('Running_A', { fade: 0.08 }); await move(c, to, 0.4);
      c.play('Melee_1H_Attack_Chop', { once: true, fade: 0.05 }); await sleep(0.3); say('sfx', 'clank', 0.35);
      const hitP = chest().add(V(0, -0.4, 0)).lerp(c.wrap.position, 0.35);
      sparks(hitP, { n: 16, speed: 6, color: 0xffe0a0, mult: 6, life: 0.4 }); hitBoss(Math.round(rand(60, 85)), hitP);
      await sleep(0.3); await turn(c, yawTo(c.wrap.position, p0), 0.1); c.play('Running_A', { fade: 0.08 }); await move(c, p0, 0.45);
      c.play('Idle_A', { fade: 0.12 }); await turn(c, yawTo(c.wrap.position, boss.wrap.position), 0.15);
    }
    await sleep(0.5); if (h.busy <= 1.2) h.busy = 0;
  };
  spawn({ update(dt) {
    for (const h of heroes) {
      if (h.busy > 0) { h.busy -= dt; continue; }
      if (!skirmish || dead) continue;
      if ((h.cd -= dt) <= 0) { h.cd = rand(1.6, 2.8) * (h.key === 'knight' ? 1.4 : 1); heroAttack(h); }
    }
    return true;
  } });

  // ---------------------------------------------------------------- minions (summoned at 50%)
  const minions = [];
  const summon = async (p) => {
    const c = await char('Skeleton_Warrior.glb', 1.55); await equip(c, 'Skeleton_Blade.gltf', 'r'); await equip(c, 'Skeleton_Shield_Small_A.gltf', 'l');
    c.wrap.position.copy(p); c.wrap.rotation.y = yawTo(p, V(0, 0, 4)); c.play('Spawn_Ground', { once: true, fade: 0 });
    setSchool('fire'); tremble(scene, blob(p, 1.3), { n: 14, dur: 0.9, lift: 0.5 });
    debris(p.clone().setY(0.2), { n: 12, speed: 4.5, size: 0.13, colors: [0x4a3a28, 0x6b4a2a, 0x2a1a14] });
    for (let i = 0; i < 5; i++) puff(p.clone().add(V(rand(-0.6, 0.6), 0.1, rand(-0.6, 0.6))), { size: 0.8, grow: 1.8, life: 1.1, color: 0x6a5a48, rise: 0.6, drift: 0.8, a0: 0.4 });
    flash(p.clone().setY(0.6), { color: 0xff5a1a, k: 10, life: 0.4, dist: 5 });
    const m = { c, alive: true }; minions.push(m); after(1.1, () => m.alive && c.play('Idle_A', { fade: 0.2 })); return m;
  };
  const killMinion = (m, dir = V(0, 0, -1)) => {
    if (!m.alive) return; m.alive = false; m.c.play('Death_A', { once: true, fade: 0.05 });
    chunks(m.c.wrap.position.clone().add(V(0, 0.9, 0)), dir, { n: 12, speed: 6 }); say('sfx', 'shatter', 0.45);
    after(2.4, () => { let a = 0; spawn({ update(dt) { a += dt; m.c.wrap.position.y -= dt * 0.6; if (a > 1.4) { m.c.wrap.visible = false; return false; } return true; } }); });
  };

  // ---------------------------------------------------------------- fire aura while enraged: burning fur, embers and heat shimmer from his own bones
  const AURA_BONES = ['head', 'chest', 'upperarm.l', 'upperarm.r', 'lowerarm.l', 'lowerarm.r', 'hips'];
  spawn({ update() {
    if (!enr.on || dead || !boss) return true;
    if (Math.random() < 0.55) { const p = bPos(AURA_BONES[(Math.random() * AURA_BONES.length) | 0]).add(V(rand(-0.25, 0.25), rand(-0.1, 0.2), rand(-0.25, 0.25))); puff(p, { size: rand(0.35, 0.6), grow: 0.5, life: 0.45, color: 0xff6a18, fire: true, mult: 2.6, rise: 2.2, a0: 0.8, drift: 0.2 }); }
    if (Math.random() < 0.35) sparks(bPos('chest').add(V(rand(-0.6, 0.6), rand(-0.6, 0.8), rand(-0.4, 0.4))), { n: 1, speed: 1.8, dir: V(0, 1, 0), cone: 0.5, color: 0xffa040, mult: 6, life: 1.0, grav: -2.5, size: 0.5 });
    if (Math.random() < 0.08) puff(bPos('head', 0.5), { size: 0.7, grow: 2.2, life: 1.2, color: 0x2a2c33, rise: 1.6, a0: 0.3 });
    return true;
  } });

  // ---------------------------------------------------------------- abilities
  let tok = 0;
  const live = (t) => t === tok;
  const faceSquad = () => turn(boss, yawTo(boss.wrap.position, V(0, 0, 4)), 0.25);

  const ROAR = async (t) => {
    say('callout', `🐾 ${cb.name().toUpperCase()}: CHALLENGE BELLOW!`, '#d97706', 2.4);
    await faceSquad(); if (!live(t)) return;
    boss.play('Skeletons_Taunt_Longer', { once: true, fade: 0.1 }); lean.to = 0.6;
    await sleep(0.32); if (!live(t)) return;
    say('voice', 'bellow'); lean.to = 0; lean.v = -6;
    const head = bone('head'); let a = 0;
    spawn({ update(dt) {
      a += dt; if (!live(t)) return false;
      // breath blast: dust and leaves blown out of the mouth along the facing, real puffs with velocity
      const p = (head ? wpos(head) : chest()).addScaledVector(fwd(), 0.5), f = fwd();
      for (let i = 0; i < 3; i++) puff(p.clone(), { size: rand(0.45, 0.8), grow: 2.6, life: 1.0, color: 0x9c8a6a, a0: 0.5, vel: f.clone().multiplyScalar(rand(6, 9)).add(V(rand(-1.8, 1.8), rand(-1.8, 0.4), rand(-1.8, 1.8))) });
      if (Math.random() < 0.5) star(p.clone().addScaledVector(f, 0.4), { size: 0.3, color: 0xfff0d0, mult: 2.2, life: 0.35, v: f.clone().multiplyScalar(9).add(V(rand(-2, 2), rand(-1, 1), rand(-2, 2))) });
      if (Math.random() < 0.3) debris(boss.wrap.position.clone().addScaledVector(f, rand(1.5, 3)).setY(0.15), { n: 3, speed: 5, size: 0.08, colors: [0x4f8f3a, 0x6b8f2a, 0x8a6a3a], up: 1.6 });
      return a < 1.15;
    } });
    ring(boss.wrap.position.clone(), { r: 5.5, color: 0xc8a878, life: 0.8, mult: 2.4 });
    after(0.35, () => live(t) && ring(boss.wrap.position.clone(), { r: 8, color: 0xc8a878, life: 1.0, mult: 2 }));
    for (let i = 0; i < 10; i++) { const a = (i / 10) * PI * 2; puff(boss.wrap.position.clone().add(V(Math.sin(a) * 0.8, 0.15, Math.cos(a) * 0.8)), { size: 0.8, grow: 2.2, life: 1.2, color: 0x9c8a6a, a0: 0.5, vel: V(Math.sin(a) * 6, 0.4, Math.cos(a) * 6) }); }
    gust(boss.wrap.position, 0.9); shake(0.45);
    for (const h of heroes) if (!h.busy) {
      if (h.key === 'knight') { h.c.play(has('Melee_Block') ? 'Melee_Block' : 'Hit_A', { once: true, fade: 0.06 }); h.busy = 1.2; }
      else { const d = h.c.wrap.position.clone().sub(boss.wrap.position).setY(0).normalize(); h.busy = 1.6; h.c.play('Hit_A', { once: true, fade: 0.06 }); move(h.c, h.c.wrap.position.clone().addScaledVector(d, 0.5), 0.35, { ease: easeOut }).then(() => sleep(0.6)).then(() => home(h)); }
    }
    await sleep(1.2); if (live(t)) boss.play('Idle_A', { fade: 0.2 });
  };

  const VOLLEY = async (t) => {
    const n = enr.on ? 5 : 3, col = boltCol();
    say('callout', `🏹 RUNIC BOWCASTER · ${n}-BOLT SCATTER!`, '#10b981', 2.2);
    await faceSquad(); if (!live(t)) return;
    boss.play('Ranged_2H_Aiming', { fade: 0.1 }); say('voice', 'bark');
    // charge: motes of light are drawn into the muzzle while a hot core swells there
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: hot(col, 3.5), toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    core.scale.setScalar(0.01); scene.add(core); let a = 0; const CH = 0.75;
    spawn({ update(dt) {
      a += dt; const m = wpos(muzzle); core.position.copy(m); core.scale.setScalar(0.03 + 0.1 * easeOut(clamp(a / CH)) * (1 + 0.15 * Math.sin(a * 40)));
      if (Math.random() < 0.9) { const off = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(0.7, 1.2)); star(m.clone().add(off), { size: 0.12, color: col, mult: 3, life: 0.3, v: off.multiplyScalar(-3.3) }); }
      if (a >= CH || !live(t)) { core.removeFromParent(); return false; } return true;
    } });
    flash(wpos(muzzle), { color: col, k: 6, life: CH, dist: 5 });
    await sleep(CH); if (!live(t)) return;
    boss.play('Ranged_2H_Shoot', { once: true, fade: 0.04 }); recoil.v = 9; lean.v = -4; say('sfx', 'shot', 0.6);
    const from = wpos(muzzle), f = fwd();
    flash(from, { color: col, k: 12, life: 0.18, dist: 7 }); dome(from, { r: 0.4, color: col, life: 0.16, mult: 2.2 });
    sparks(from, { n: 18, speed: 9, dir: f, cone: 0.35, color: col, mult: 6, life: 0.35 });
    for (let i = 0; i < 4; i++) puff(from.clone(), { size: 0.4, grow: 2.2, life: 0.9, color: 0x9a9aa0, a0: 0.35, vel: f.clone().multiplyScalar(rand(1.5, 3)).add(V(rand(-0.4, 0.4), rand(0.2, 0.7), rand(-0.4, 0.4))) });
    const lanes = n === 5 ? [-0.5, -0.25, 0, 0.25, 0.5] : [-0.3, 0, 0.3];
    const yaw0 = boss.wrap.rotation.y;
    lanes.forEach((da, i) => after(i * 0.05, async () => {
      if (!live(t)) return;
      const yaw = yaw0 + da, dir = V(Math.sin(yaw), 0, Math.cos(yaw));
      // which hero (if any) stands in this lane
      let victim = null, best = 0.9;
      for (const h of heroes) { const rel = h.c.wrap.position.clone().sub(boss.wrap.position).setY(0), along = rel.dot(dir), side = Math.abs(rel.clone().addScaledVector(dir, -along).length()); if (along > 1 && side < best && !h.dodging) { best = side; victim = h; } }
      if (victim && victim.key === 'ranger' && Math.random() < 0.6) { victim.dodging = true; dodge(victim, Math.random() < 0.5 ? 1 : -1); after(0.5, () => (victim.dodging = false)); victim = null; }
      const end = victim ? victim.c.wrap.position.clone().add(V(0, 1.0, 0)) : boss.wrap.position.clone().addScaledVector(dir, 12).setY(0.1);
      const bolt = await arrowMesh('arrow_crossbow.gltf', 1.7, col);
      const sleeve = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: hot(col, 4), toneMapped: false })); sleeve.scale.set(1, 1, 2.6); bolt.add(sleeve);
      shoot(bolt, from.clone(), end, from.distanceTo(end) / 34, { color: col, width: 0.26, arc: 0.05, onHit: (o) => {
        if (!victim) { o.remove(sleeve); stick(o, end); sparks(end.clone().setY(0.2), { n: 8, speed: 4, color: col, mult: 5, life: 0.4 }); return; }
        o.removeFromParent();
        const p = end.clone(), kd = p.clone().sub(boss.wrap.position).setY(0).normalize();
        if (victim.key === 'knight') {
          victim.c.play(has('Melee_Block_Hit') ? 'Melee_Block_Hit' : 'Hit_A', { once: true, fade: 0.04 }); victim.busy = 1;
          sparks(p, { n: 26, speed: 8, dir: kd.clone().negate().add(V(0, 0.6, 0)), cone: 0.6, color: 0xffe0a0, mult: 7, life: 0.5 }); say('sfx', 'clank', 0.5);
          popText(p.clone().add(V(0, 0.9, 0)), 'BLOCKED', { color: '#9fd8ff', size: 0.5 }); move(victim.c, victim.c.wrap.position.clone().addScaledVector(kd, 0.45), 0.2, { ease: easeOut });
        } else {
          dome(p, { r: 0.9, color: col, life: 0.25, mult: 3 }); sparks(p, { n: 18, speed: 6, color: col, mult: 6, life: 0.5 }); say('sfx', 'boom', 0.25);
          knock(victim, kd, 1.4, 0.55, Math.round(enr.on ? rand(90, 110) : rand(60, 75)));
        }
      } });
    }));
    await sleep(0.9); if (live(t)) boss.play('Idle_A', { fade: 0.2 });
  };

  const KEG = async (t) => {
    say('callout', '💣 BANDOLIER THERMAL KEG · CLEAR THE FUSE ZONE!', '#ea580c', 2.6);
    const tgtHero = H.knight, tgt = tgtHero.c.wrap.position.clone().lerp(H.ranger.c.wrap.position, 0.5).add(V(0, 0, -0.3));
    await turn(boss, yawTo(boss.wrap.position, tgt), 0.2); if (!live(t)) return;
    boss.play('Throw', { once: true, fade: 0.06 }); say('voice', 'bark'); lean.to = 0.5;
    const keg = new THREE.Group(), body = (await load('barrel_large.gltf')).scene.clone(true); shadowize(body); body.scale.setScalar(0.3); keg.add(body);
    const box = new THREE.Box3().setFromObject(body); body.position.y = -(box.min.y + box.max.y) / 2;
    const bandMat = new THREE.MeshBasicMaterial({ color: hot(0xff3a10, 3), toneMapped: false });
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 6, 20), bandMat); band.rotation.x = PI / 2; keg.add(band);
    const fuseTip = new THREE.Object3D(); fuseTip.position.set(0, 0.32, 0); keg.add(fuseTip);
    // the keg sits on his hip, then leaves his hand on the throw
    const hand = bone('handslot.l') || bone('hand.l'); scene.add(keg);
    let held = true; spawn({ update() { if (!held || !live(t)) return false; keg.position.copy(hand ? wpos(hand) : chest()); return true; } });
    fuseSparks(() => wpos(fuseTip), 3.4);
    await sleep(0.45); if (!live(t)) { keg.removeFromParent(); return; }
    held = false; lean.to = 0; lean.v = -6; say('sfx', 'swish', 0.5);
    const from = keg.position.clone(), land = tgt.clone().setY(0.3), fl = lob(keg, from, land, { speed: 15, elev: 0.95, tilt: false, stretch: 0 });
    let spinA = 0; spawn({ update(dt) { spinA += dt; keg.rotation.x += dt * 8; keg.rotation.z += dt * 3; return spinA < fl.T; } });
    const FUSE = 1.25, zone = danger(land.x, land.z, 2.6, fl.T + FUSE, { col: 0xff3a1a, rocks: false });
    // squad reacts: ranger and mage roll clear, the knight raises his shield and takes it
    after(fl.T * 0.4, () => { if (!live(t)) return; for (const h of [H.ranger, H.marks]) if (h.c.wrap.position.distanceTo(land) < 3.1) dodge(h, 1, 2.6, land); H.knight.c.play(has('Melee_Block') ? 'Melee_Block' : 'Idle_A', { once: true, fade: 0.08 }); H.knight.busy = 3; });
    await fl; if (!live(t)) { keg.removeFromParent(); return; }
    keg.scale.set(1, 1, 1);
    say('sfx', 'thud', 0.6); puff(land.clone().setY(0.15), { size: 0.7, grow: 1.6, life: 0.7, color: 0xb8a582, rise: 0.3, a0: 0.45 });
    // two real bounces, then it rolls and wobbles while the fuse burns down and the band blinks faster
    const roll = tgt.clone().sub(boss.wrap.position).setY(0).normalize();
    let a = 0, vy = 3.2, y = 0.3, blink = 0;
    spawn({ update(dt) {
      a += dt; if (!live(t)) return false;
      vy -= 16 * dt; y += vy * dt; if (y < 0.3) { y = 0.3; vy = Math.abs(vy) > 1.2 ? -vy * 0.4 : 0; }
      const sp = Math.max(0, 1.6 - a * 1.8); keg.position.addScaledVector(roll, sp * dt); keg.position.y = y; keg.rotation.x += sp * dt * 3.5; keg.rotation.z = Math.sin(a * 18) * 0.06;
      blink += dt * (6 + a * 22); bandMat.color.copy(hot(0xff3a10, Math.sin(blink) > 0 ? 4 : 0.6));
      return a < FUSE;
    } });
    await zone; if (!live(t)) { keg.removeFromParent(); return; }
    const p = keg.position.clone().setY(0.4); keg.removeFromParent();
    explosion(p, 1.35, { color: 0xff7a2a }); say('sfx', 'boom', 0.85);
    chunks(p, V(0, 1, 0), { n: 16, colors: [0x8a5a2e, 0x6b4423, 0x4a2e18, 0x3a3a40], speed: 9, size: 0.2, spread: 0.9 });
    for (let i = 0; i < 3; i++) { const q = p.clone().add(V(rand(-1.2, 1.2), 0, rand(-1.2, 1.2))).setY(0.1); burn(() => q.clone(), { dur: 3.2, size: 0.5 }); }
    gust(p, 0.7, 10); shake(0.65); hitstop(160);
    for (const h of heroes) { const d = h.c.wrap.position.distanceTo(p); if (d < 3.0) { const kd = h.c.wrap.position.clone().sub(p).setY(0).normalize(); if (h.key === 'knight') { h.c.play('Hit_B', { once: true, fade: 0.04 }); move(h.c, h.c.wrap.position.clone().addScaledVector(kd, 1.1), 0.3, { ease: easeOut }).then(() => sleep(0.6)).then(() => home(h)); dmgText(h.c.wrap.position.clone().add(V(0, 2.1, 0)), '-' + Math.round(rand(80, 95))); } else knock(h, kd, 2.4, 1.2, Math.round(rand(110, 140))); } }
    await sleep(0.5); if (live(t)) { boss.play('Idle_A', { fade: 0.2 }); faceSquad(); }
  };

  const RUSH = async (t) => {
    say('callout', '💨 WOOKIEE RUSH! · SIDESTEP THE CHARGE LANE!', '#2563eb', 2.5);
    const target = H.knight.c.wrap.position.clone(), start = boss.wrap.position.clone(), dir = target.clone().sub(start).setY(0).normalize();
    const end = target.clone().addScaledVector(dir, -1.3);
    await turn(boss, yawTo(start, target), 0.2); if (!live(t)) return;
    say('voice', 'bellow');
    // wind-up: he crouches back on a spring, paws the dirt and his fur glows as the lane fills
    lean.to = 1; boss.play(has('Melee_2H_Idle') ? 'Melee_2H_Idle' : 'Idle_A', { fade: 0.1 });
    const WIND = 1.0, lane = laneDanger(start.clone().addScaledVector(dir, 0.8), end.clone().addScaledVector(dir, 1.6), 2.0, WIND);
    let a = 0; spawn({ update(dt) { a += dt; wind = clamp(a / WIND); if (Math.random() < 0.4) puff(bPos('foot.r').setY(0.12), { size: 0.45, grow: 1.6, life: 0.7, color: 0xc8b48e, rise: 0.25, drift: 0.6, a0: 0.4 }); if (a >= WIND || !live(t)) { wind = 0; return false; } return true; } });
    after(WIND * 0.55, () => { if (!live(t)) return; dodge(H.ranger, -1, 1.8); });
    await lane; if (!live(t)) return;
    lean.to = 0; lean.v = 10; boss.play('Running_A', { fade: 0.06, speed: 1.8 }); say('sfx', 'whoosh', 0.6);
    const stepFx = () => {
      for (const f of ['foot.l', 'foot.r']) { const p = bPos(f).setY(0.1); puff(p, { size: 0.6, grow: 2, life: 0.8, color: 0xc8b48e, rise: 0.4, drift: 0.9, a0: 0.45 }); }
      debris(boss.wrap.position.clone().setY(0.15), { n: 3, speed: 3.5, size: 0.09, colors: [0x6b4a2a, 0x4f8f3a] });
    };
    await move(boss, end, 0.55, { step: { every: 0.09, fn: stepFx } }); if (!live(t)) return;
    boss.play('Melee_2H_Attack_Chop', { once: true, fade: 0.04, speed: 1.15 });
    await sleep(0.32); if (!live(t)) return;
    const imp = end.clone().addScaledVector(dir, 1.3);
    // impact: the ground breaks: rocks punch up around the blow, a dust shockwave rolls out, the tree line sways
    setSchool('earth');
    for (let i = 0; i < 7; i++) { const ang = (i / 7) * PI * 2 + rand(-0.2, 0.2), d = rand(1.0, 2.0); spike(scene, imp.clone().add(V(Math.sin(ang) * d, 0, Math.cos(ang) * d)), { h: rand(0.7, 1.4), w: rand(0.5, 0.8), delay: d * 0.05, hold: 0.5 }); }
    ring(imp, { r: 5, color: 0xd8c09a, life: 0.8, mult: 2 }); dome(imp.clone().setY(0.4), { r: 1.4, color: 0xffd08a, life: 0.25, mult: 3 });
    chunks(imp.clone().setY(0.3), V(0, 1, 0), { n: 14, colors: [0x7a6a50, 0x5a4a38, 0x8a7a60], speed: 8, size: 0.18, spread: 1 });
    for (let i = 0; i < 6; i++) puff(imp.clone().add(V(rand(-1, 1), 0.2, rand(-1, 1))), { size: 1.0, grow: 2.2, life: 1.4, color: 0xb8a582, rise: 0.8, drift: 1.4, a0: 0.45 });
    flash(imp.clone().setY(1), { color: 0xffc070, k: 20, life: 0.3, dist: 9 }); say('sfx', 'boss_slam', 0.8);
    gust(imp, 1.1, 12); shake(0.8); hitstop(170);
    for (const h of heroes) { const d = h.c.wrap.position.distanceTo(imp); if (d < 2.6) knock(h, h.c.wrap.position.clone().sub(imp).setY(0).normalize(), 2.6, 1.3, Math.round(rand(120, 150))); }
    await sleep(0.8); if (!live(t)) return;
    await turn(boss, yawTo(boss.wrap.position, HOME), 0.2); boss.play('Running_A', { fade: 0.1, speed: 1.2 });
    await move(boss, HOME.clone(), boss.wrap.position.distanceTo(HOME) / 6.5); if (!live(t)) return;
    boss.play('Idle_A', { fade: 0.15 }); await faceSquad();
  };

  const ENRAGE = async (t) => {
    say('callout', `🔥 ${cb.name().toUpperCase()} · 50% ENRAGE: LIFE-DEBT FURY!`, '#dc2626', 3.2);
    floor = 0; hp = Math.min(hp, MAX_HP * 0.5);
    await faceSquad(); if (!live(t)) return;
    boss.play('Skeletons_Taunt_Longer', { once: true, fade: 0.08, speed: 0.9 }); lean.to = 0.8;
    await sleep(0.25); if (!live(t)) return;
    say('voice', 'enrage'); say('sfx', 'gong', 0.5);
    enr.on = true; say('hp', hp, MAX_HP, true, false); lean.to = 0; lean.v = -10;
    if (bowcaster.w.userData.standInGlow) bowcaster.w.userData.standInGlow.color.copy(hot(0xff6a20, 2.6));
    for (const m of glowMats) { m.emissive.setHex(0xff5a14); m.emissiveIntensity = 2.6; }
    const c = boss.wrap.position.clone();
    slowmo(0.5, 450); flash(c.clone().setY(2.2), { color: 0xff5a1a, k: 60, life: 0.6, dist: 14 });
    dome(c.clone().setY(1.6), { r: 3.2, color: 0xff6a1a, life: 0.5, mult: 3.5 });
    ring(c, { r: 7, color: 0xff7a2a, life: 0.9, mult: 3 }); after(0.2, () => ring(c, { r: 9.5, color: 0xffb060, life: 1.1, mult: 2 }));
    sparks(c.clone().setY(1.8), { n: 70, speed: 10, color: 0xffa040, mult: 6, life: 1.1 });
    for (let i = 0; i < 10; i++) puff(c.clone().add(V(rand(-1, 1), rand(0.5, 2.5), rand(-1, 1))), { size: 0.8, grow: 0.6, life: 0.5, color: 0xff6a18, fire: true, mult: 3, rise: 2.5, a0: 0.9 });
    gust(c, 1.4, 16); shake(0.85); hitstop(180);
    for (const h of heroes) if (!h.busy) { h.c.play('Hit_A', { once: true, fade: 0.05 }); h.busy = 0.8; }
    await sleep(0.7); if (!live(t)) return;
    say('callout', '☠️ BONE RAIDERS CLAW OUT OF THE EARTH!', '#f97316', 2.2);
    await Promise.all([summon(V(-2.4, 0, -1.0)), summon(V(2.4, 0, -1.0))]);
    await sleep(1.0); if (live(t)) boss.play('Idle_A', { fade: 0.2 });
  };

  // the squad clears the raiders: lightning from the Mage, the Knight's blade
  const CLEAR_ADDS = async (t) => {
    const alive = minions.filter((m) => m.alive); if (!alive.length) return;
    const [m1, m2] = alive, mg = H.mage;
    if (m1) {
      mg.busy = 2; await turn(mg.c, yawTo(mg.c.wrap.position, m1.c.wrap.position), 0.15); mg.c.play('Ranged_Magic_Shoot', { once: true, fade: 0.05 }); await sleep(0.35); if (!live(t)) return;
      const from = wpos(mg.c.body.getObjectByName('handslot.r') || mg.c.body).add(V(0, 0.6, 0)), to = m1.c.wrap.position.clone().add(V(0, 0.9, 0));
      lightning(from, to, { color: 0xb88aff, thick: 0.08, glow: 0.8 }); after(0.08, () => lightning(from, to, { color: 0xd0b0ff, thick: 0.05, glow: 0.7, branches: 3 }));
      flash(to, { color: 0xb88aff, k: 16, life: 0.25, dist: 6 }); sparks(to, { n: 20, speed: 6, color: 0xd0b0ff, mult: 6, life: 0.5 }); say('sfx', 'zap', 0.5);
      popText(to.clone().add(V(0, 0.8, 0)), '-210', { color: '#d7b8ff', size: 0.55 }); killMinion(m1, to.clone().sub(from).normalize());
    }
    if (m2) {
      const k = H.knight; k.busy = 3; const p0 = k.c.wrap.position.clone(), to = m2.c.wrap.position.clone().add(p0.clone().sub(m2.c.wrap.position).setY(0).normalize().multiplyScalar(1.1));
      await turn(k.c, yawTo(p0, to), 0.1); k.c.play('Running_A', { fade: 0.08 }); await move(k.c, to, 0.45); if (!live(t)) return;
      k.c.play('Melee_1H_Attack_Chop', { once: true, fade: 0.05 }); await sleep(0.3);
      sparks(m2.c.wrap.position.clone().add(V(0, 1, 0)), { n: 18, speed: 6, color: 0xffe0a0, mult: 6, life: 0.45 }); say('sfx', 'clank', 0.5);
      popText(m2.c.wrap.position.clone().add(V(0, 1.8, 0)), '-180', { color: '#ffffff', size: 0.55 }); killMinion(m2, m2.c.wrap.position.clone().sub(p0).setY(0).normalize());
      await sleep(0.4); home(k);
    }
  };

  const DEFEAT = async (t) => {
    say('callout', '💔 WOOKAR FALLS · MINI-BOSS CACHE DROPPED!', '#7c3aed', 3.4);
    skirmish = false; floor = 0;
    // finishing volley: a charged gold bolt from the Marksman with lightning from the Mage
    const mk = H.marks; mk.busy = 3; await turn(mk.c, yawTo(mk.c.wrap.position, boss.wrap.position), 0.1);
    mk.c.play('Ranged_2H_Aiming', { fade: 0.06 });
    let a = 0; spawn({ update(dt) { a += dt; const m = wpos(xbowTip); if (Math.random() < 0.8) { const off = V(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(0.5); star(m.clone().add(off), { size: 0.12, color: 0xffd27a, mult: 4, life: 0.25, v: off.multiplyScalar(-2) }); } return a < 0.6; } });
    await sleep(0.6); if (!live(t)) return;
    mk.c.play('Ranged_2H_Shoot', { once: true, fade: 0.04 }); say('sfx', 'shot', 0.7);
    const from = wpos(xbowTip), tgt = chest(); flash(from, { color: 0xffd27a, k: 18, life: 0.2, dist: 6 });
    const mg = H.mage; mg.c.play('Ranged_Magic_Shoot', { once: true, fade: 0.05 });
    after(0.25, () => { const f2 = wpos(mg.c.body.getObjectByName('handslot.r') || mg.c.body).add(V(0, 0.6, 0)); lightning(f2, tgt, { color: 0xb88aff, thick: 0.07, glow: 0.7, branches: 2 }); say('sfx', 'zap', 0.5); });
    shoot(await arrowMesh('arrow_crossbow.gltf', 1.2, 0xffc040), from, tgt, 0.22, { color: 0xffd27a, width: 0.22, arc: 0.1, onHit: (o) => {
      o.removeFromParent(); dead = true; hp = 0; enr.on = false; say('hp', 0, MAX_HP, false, true);
      for (const m of glowMats) m.emissiveIntensity = 0.3;
      popText(tgt.clone().add(V(0, 1.2, 0)), 'CRIT -640', { color: '#ffd34d', size: 0.95 });
      flash(tgt, { color: 0xffe0a0, k: 30, life: 0.3, dist: 8 }); dome(tgt, { r: 1.2, color: 0xffd27a, life: 0.3, mult: 4 }); sparks(tgt, { n: 40, speed: 9, color: 0xffe066, mult: 6, life: 0.8 });
      slowmo(0.35, 1300); hitstop(200);
    } });
    await sleep(0.24); if (!live(t)) return;
    say('voice', 'whimper');
    boss.play('Death_A', { once: true, fade: 0.08, speed: 0.85 });
    // the fire goes out in a gasp of smoke
    for (let i = 0; i < 8; i++) puff(bPos(AURA_BONES[i % AURA_BONES.length]), { size: 0.7, grow: 2.2, life: 1.6, color: 0x3a3c44, rise: 1.2, drift: 0.6, a0: 0.45 });
    for (const m of minions) if (m.alive) killMinion(m, V(0, 0, -1));
    await sleep(1.25); if (!live(t)) return;
    const c = boss.wrap.position.clone().addScaledVector(fwd(), -0.8);
    ring(c, { r: 4.5, color: 0xd0bc98, life: 0.9, mult: 1.6 }); debris(c.clone().setY(0.2), { n: 14, speed: 5, size: 0.12, colors: [0x6b4a2a, 0x4f8f3a] });
    for (let i = 0; i < 6; i++) puff(c.clone().add(V(rand(-1.4, 1.4), 0.2, rand(-1.4, 1.4))), { size: 0.9, grow: 2, life: 1.3, color: 0xb8a582, rise: 0.5, drift: 1.2, a0: 0.4 });
    say('sfx', 'thud', 0.8); shake(0.5); gust(c, 0.5, 10);
    await sleep(0.5); if (!live(t)) return;
    await dropLoot(t);
  };

  let loot = [];
  const dropLoot = async (t) => {
    const p = V(0.4, 0, 0.6), col = lightColumn(scene, { color: 0xffd34d, r: 0.45, h: 9, pos: p, gain: 0.35 }); loot.push(col);
    let a = 0; spawn({ update(dt) { a += dt; if (col.dead) return false; col.k = Math.min(1, a / 0.4) * (a > 6 ? Math.max(0, 1 - (a - 6) / 1.5) : 1); return a < 7.6; } });
    const ch = (await load('chest_large.gltf')).scene.clone(true); shadowize(ch); ch.scale.setScalar(0.62); scene.add(ch); loot.push({ dispose: () => ch.removeFromParent() });
    const tr = trail({ color: 0xffd34d, width: 0.4, life: 0.4, mult: 3 });
    const sq = new Spring(260, 9, 1);
    await new Promise((res) => { let b = 0; spawn({ update(dt) { b += dt; const k = clamp(b / 0.5); ch.position.set(p.x, 12 * (1 - k * k), p.z); ch.rotation.y = k * 2.4; tr.head.copy(ch.position).add(V(0, 0.5, 0)); if (k >= 1) { tr.stop(); res(); return false; } return true; } }); });
    if (!live(t)) return;
    // landing: it squashes on a spring, kicks up dust and the coins burst out and fly to the heroes
    sq.x = 0.62; sq.v = -3; spawn({ update(dt) { const s = sq.step(dt); ch.scale.set(0.62 * (2 - s), 0.62 * s, 0.62 * (2 - s)); return Math.abs(sq.v) > 0.01 || Math.abs(s - 1) > 0.005; } });
    say('sfx', 'chest_open', 0.7); say('sfx', 'coin', 0.5); shake(0.4);
    ring(p, { r: 4, color: 0xffd34d, life: 0.9, mult: 2.4 }); sparks(p.clone().setY(0.9), { n: 40, speed: 7, color: 0xffd34d, mult: 6, life: 1.2 });
    for (let i = 0; i < 6; i++) puff(p.clone().add(V(rand(-1, 1), 0.2, rand(-1, 1))), { size: 0.8, grow: 2, life: 1.1, color: 0xd8c8a8, rise: 0.4, drift: 1.2, a0: 0.35 });
    popText(p.clone().add(V(0, 2.4, 0)), '+45 TEAM XP', { color: '#ffd34d', size: 0.7 });
    after(0.5, () => live(t) && popText(p.clone().add(V(0, 2.0, 0)), 'RELIC: LOYAL BANDOLIER', { color: '#ffe9a8', size: 0.5 }));
    for (let i = 0; i < 12; i++) {
      const h = heroes[i % 4];
      after(i * 0.06, () => live(t) && lootGem(scene, p.clone().add(V(0, 0.9, 0)), { file: 'coin.gltf', size: 0.55, color: 0xffd34d, delay: 0.7 + i * 0.05, target: () => h.c.wrap.position.clone().add(V(0, 1.2, 0)) }));
    }
    for (const h of heroes) { h.busy = 4; h.c.play(has('Cheer') ? 'Cheer' : 'Interact', { once: true, fade: 0.1 }); }
  };

  // ---------------------------------------------------------------- public API
  const MOVES = { pull: ROAR, volley: VOLLEY, keg: KEG, rush: RUSH, enrage: ENRAGE, defeat: DEFEAT };
  const clearScene = () => {
    for (const m of minions) { m.alive = false; m.c.wrap.visible = false; m.c.wrap.removeFromParent(); } minions.length = 0;
    for (const l of loot) l.dispose?.(); loot = [];
  };
  const reset = () => {
    tok++; skirmish = false; dead = false; hp = MAX_HP; floor = 0; enr.on = false; lean.to = 0; S.slow = 1;
    clearScene();
    boss.wrap.position.copy(HOME); boss.wrap.rotation.set(0, 0, 0); boss.play('Idle_A', { fade: 0 });
    for (const m of glowMats) { const L = LOOKS[look]; m.emissive.setHex(/eye/i.test(m.name) ? L.pal.Eye_Amber ?? L.rune : L.rune); m.emissiveIntensity = 1.4; }
    if (bowcaster.w.userData.standInGlow) bowcaster.w.userData.standInGlow.color.copy(hot(LOOKS[look].bolt, 2.4));
    for (const h of heroes) { h.busy = 0; h.c.wrap.position.copy(h.home); h.c.wrap.rotation.y = PI; h.c.play('Idle_A', { fade: 0 }); }
    say('hp', hp, MAX_HP, false, false);
  };
  const run = async (kind) => {
    if (dead && kind !== 'defeat') reset();
    if (dead && kind === 'defeat') reset();
    const t = ++tok; floor = 0;
    if (kind === 'defeat' && hp > MAX_HP * 0.3) { hp = MAX_HP * 0.12; say('hp', hp, MAX_HP, enr.on, false); }
    await MOVES[kind]?.(t);
    if (kind === 'enrage' && live(t)) { await sleep(0.6); await CLEAR_ADDS(t); }
  };
  const fullFight = async () => {
    reset(); const t = tok;
    const step = async (fn, pause) => { if (!live(t)) return false; await fn(t); if (!live(t)) return false; await sleep(pause); return live(t); };
    skirmish = true; floor = MAX_HP * 0.52;
    if (!await step(ROAR, 0.8)) return;
    if (!await step(VOLLEY, 1.6)) return;
    if (!await step(KEG, 1.6)) return;
    if (!await step(RUSH, 1.2)) return;
    skirmish = false; await sleep(0.4); if (!live(t)) return;
    if (!await step(ENRAGE, 0.4)) return;
    skirmish = true; floor = MAX_HP * 0.1;
    if (!await step(CLEAR_ADDS, 0.6)) return;
    if (!await step(VOLLEY, 1.4)) return;
    if (!await step(KEG, 1.6)) return;
    await step(DEFEAT, 0);
  };
  const playAnim = (name) => { tok++; const loop = /^(Idle|Running|Walking|Ranged_2H_Aiming)/.test(name); boss.play(name, { once: !loop, fade: 0.12 }); };
  const setLook = async (key) => {
    await placeBoss(key);
    if (enr.on) for (const m of glowMats) { m.emissive.setHex(0xff5a14); m.emissiveIntensity = 2.6; }
    const c = boss.wrap.position.clone(); sparks(c.clone().setY(1.6), { n: 30, speed: 5, color: LOOKS[key].bolt, mult: 6, life: 0.7 }); ring(c, { r: 2.6, color: LOOKS[key].bolt, life: 0.5, mult: 2.6 });
  };

  // ---------------------------------------------------------------- camera presets (smooth glide; the turntable orbits the boss)
  const CAMS = {
    battle: { pos: V(0.2, 9.6, 15.6), tgt: V(0, 0.9, 0.3) },
    closeup: { pos: V(3.6, 3.3, 4.4), tgt: V(0, 1.7, -3.2) },
    topdown: { pos: V(0, 17, 10.5), tgt: V(0, 0, 0.2) },
  };
  let camMode = 'battle', goal = CAMS.battle, orbitA = 0.4;
  camera.position.copy(CAMS.battle.pos); controls.target.copy(CAMS.battle.tgt);
  const setCam = (mode) => { camMode = mode; goal = CAMS[mode] || null; if (mode === 'orbit') orbitA = Math.atan2(camera.position.x - HOME.x, camera.position.z - HOME.z); };
  controls.addEventListener('start', () => { goal = null; if (camMode === 'orbit') { camMode = 'free'; say('cam', 'free'); } });
  spawn({ update(dt) {
    const real = dt / Math.max(0.05, S.slow);
    if (camMode === 'orbit') { orbitA += real * 0.45; camera.position.lerp(V(HOME.x + Math.sin(orbitA) * 6.8, 3.3, HOME.z + Math.cos(orbitA) * 6.8), Math.min(1, real * 3)); controls.target.lerp(V(HOME.x, 1.8, HOME.z), Math.min(1, real * 4)); }
    else if (goal) { camera.position.lerp(goal.pos, Math.min(1, real * 4)); controls.target.lerp(goal.tgt, Math.min(1, real * 4)); if (camera.position.distanceTo(goal.pos) < 0.03) goal = null; }
    return true;
  } });

  say('hp', hp, MAX_HP, false, false);
  return { run, fullFight, reset, setLook, playAnim, setCam, LOOKS, debug: { heroes: H, boss: () => boss } };
}
