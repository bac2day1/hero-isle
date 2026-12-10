// Live preview: a tiny hero + tower-defense skirmish built from real KayKit models.
// Hero slashes, towers lob cannonballs, kills drop gems, gems level up the towers.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const stage = document.getElementById('stage');
const hud = {
  wave: document.getElementById('hud-wave'), kills: document.getElementById('hud-kills'),
  hp: document.getElementById('hud-hp'), xp: document.getElementById('hud-xp'), lvl: document.getElementById('hud-lvl'),
  banner: document.getElementById('hud-banner'),
};

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fc7e8);
scene.fog = new THREE.Fog(0x8fc7e8, 38, 80);
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
camera.position.set(-2, 15, 21);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.5, 0);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 8;
controls.maxDistance = 40;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.35;
controls.update();

scene.add(new THREE.HemisphereLight(0xdff1ff, 0x6b5a3a, 1.35));
const sun = new THREE.DirectionalLight(0xfff2d6, 2.6);
sun.position.set(-10, 20, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 14, bottom: -14, near: 1, far: 60 });
sun.shadow.bias = -0.0004;
scene.add(sun);

const fit = () => {
  const { clientWidth: w, clientHeight: h } = stage;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = camera.aspect >= 1.6 ? 34 : Math.min(70, 34 * (1.6 / camera.aspect) ** 0.8);
  camera.updateProjectionMatrix();
};
new ResizeObserver(fit).observe(stage);
fit();

const loader = new GLTFLoader();
const load = (url) => new Promise((res, rej) => loader.load(url, res, undefined, rej));
const A = '/assets/';

const [grass, road, water, trees1, trees2, treeSingle, cannonTower, catapultTower, castle, watchtower, ball, gem,
  knight, mage, ranger, skMinion, skWarrior, skRogue, skMage, skGolem,
  animMove, animCombat, animGeneral, animMoveL, animGenL] = await Promise.all([
  'hex_grass.gltf', 'hex_road_A.gltf', 'hex_water.gltf', 'trees_A_medium.gltf', 'trees_B_small.gltf', 'tree_single_A.gltf',
  'building_tower_cannon_blue.gltf', 'building_tower_catapult_blue.gltf', 'building_castle_blue.gltf', 'building_watchtower_blue.gltf',
  'projectile_cannonball.gltf', 'Gem_Small.gltf',
  'Knight.glb', 'Mage.glb', 'Ranger.glb', 'Skeleton_Minion.glb', 'Skeleton_Warrior.glb', 'Skeleton_Rogue.glb', 'Skeleton_Mage.glb', 'Skeleton_Golem.glb',
  'anim/Rig_Medium_MovementBasic.glb', 'anim/Rig_Medium_CombatMelee.glb', 'anim/Rig_Medium_General.glb',
  'anim/Rig_Large_MovementBasic.glb', 'anim/Rig_Large_General.glb',
].map((f) => load(A + f)));

const clips = {};
for (const a of [animMove, animCombat, animGeneral]) for (const c of a.animations) clips[c.name] = c;
const clipsL = {};
for (const a of [animMoveL, animGenL]) for (const c of a.animations) clipsL[c.name] = c;

const shadowize = (o) => o.traverse((m) => { if (m.isMesh || m.isSkinnedMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; } });

// ---- hex island ------------------------------------------------------------
const world = new THREE.Group();
scene.add(world);
const ROW = 1.7320508;
const hexPos = (col, row) => new THREE.Vector3(col * 2 + (row & 1), 0, row * ROW);
const place = (src, p, rotY = 0) => { const o = src.scene.clone(true); o.position.copy(p); o.rotation.y = rotY; shadowize(o); world.add(o); return o; };

const ROAD_ROT = 0;
const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
for (let row = -5; row <= 5; row++) {
  for (let col = -9; col <= 7; col++) {
    const p = hexPos(col, row);
    const edge = Math.abs(row) >= 4 || col <= -9 || col >= 7;
    if (edge) { place(water, p); continue; }
    if (row === 0) { place(road, p, ROAD_ROT); continue; }
    place(grass, p);
    if (Math.abs(row) >= 2 && rnd() > 0.55) {
      const t = place(rnd() > 0.5 ? trees1 : trees2, p.clone().add(new THREE.Vector3(0, 0, 0)), rnd() * 6.28);
      t.scale.setScalar(0.9);
    }
  }
}
const LANE_Z = 0;
const START_X = -15, GOAL_X = 11.2;
const castleObj = place(castle, hexPos(6, 0).add(new THREE.Vector3(0, 0, 0)), -Math.PI / 2);

// ---- towers ----------------------------------------------------------------
const towers = [];
const addTower = (src, col, row, kind) => {
  const p = hexPos(col, row);
  const o = place(src, p);
  towers.push({ obj: o, pos: p.clone().setY(2.2), kind, cd: Math.random(), baseY: 1, squash: 0 });
};
addTower(cannonTower, -3, -1, 'cannon');
addTower(cannonTower, 0, 1, 'cannon');
addTower(catapultTower, 2, -1, 'catapult');
addTower(cannonTower, 4, 1, 'cannon');

// ---- characters ------------------------------------------------------------
const heightOf = (o) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()).y;
const mkChar = (src, targetH, clipSet = clips) => {
  const o = cloneSkinned(src.scene);
  const h = heightOf(o) || 1;
  const wrap = new THREE.Group();
  o.scale.setScalar(targetH / h);
  wrap.add(o);
  shadowize(wrap);
  scene.add(wrap);
  const mixer = new THREE.AnimationMixer(o);
  const acts = {};
  const play = (name, { once = false, fade = 0.18, speed = 1 } = {}) => {
    const clip = clipSet[name];
    if (!clip) return null;
    const a = (acts[name] ||= mixer.clipAction(clip));
    a.timeScale = speed;
    if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } else a.setLoop(THREE.LoopRepeat, Infinity);
    if (wrap.userData.cur && wrap.userData.cur !== a) wrap.userData.cur.fadeOut(fade);
    if (wrap.userData.cur !== a) a.reset().fadeIn(fade).play();
    wrap.userData.cur = a;
    return a;
  };
  return { wrap, mixer, play, name: null };
};

const heroKinds = { knight, mage, ranger };
let heroModel = knight;
const hero = { ...mkChar(knight, 1.75), x: 1, z: 1.3, atk: 0, lvl: 1, xp: 0, target: null };
hero.play('Idle_A');
const setHero = (key) => {
  scene.remove(hero.wrap);
  const n = mkChar(heroKinds[key], 1.75);
  Object.assign(hero, n);
  hero.play('Idle_A');
};

const enemies = [];
const mobs = [
  { src: skMinion, h: 1.3, hp: 40, speed: 1.35, w: 6 },
  { src: skWarrior, h: 1.55, hp: 90, speed: 1.05, w: 3 },
  { src: skRogue, h: 1.4, hp: 55, speed: 1.9, w: 2 },
  { src: skMage, h: 1.5, hp: 70, speed: 1.0, w: 1.5 },
];
const spawn = (type) => {
  const t = type || (() => { let r = Math.random() * mobs.reduce((s, m) => s + m.w, 0); return mobs.find((m) => (r -= m.w) < 0) || mobs[0]; })();
  const c = mkChar(t.src, t.h);
  const e = Object.assign(c, { x: START_X - Math.random() * 2, z: LANE_Z + (Math.random() - 0.5) * 1.5, hp: t.hp, max: t.hp, speed: t.speed * (0.85 + Math.random() * 0.3), dead: 0, kb: 0, boss: false });
  c.play('Walking_B', { speed: 0.7 + e.speed * 0.3 });
  enemies.push(e);
  return e;
};
const spawnBoss = () => {
  const c = mkChar(skGolem, 3.2, clipsL);
  const e = Object.assign(c, { x: START_X, z: LANE_Z, hp: 700, max: 700, speed: 0.55, dead: 0, kb: 0, boss: true });
  c.play('Walking_B', { speed: 0.6 });
  enemies.push(e);
  banner('BOSS: SKELETON GOLEM');
};

// ---- projectiles, gems, rings ----------------------------------------------
const shots = [];
const gems = [];
const rings = [];
const ringGeo = new THREE.RingGeometry(0.5, 0.62, 40).rotateX(-Math.PI / 2);
const addRing = (x, z, color = 0xffd27a, size = 1.6) => {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
  m.position.set(x, 0.55, z);
  scene.add(m);
  rings.push({ m, t: 0, size });
};

const stats = { wave: 1, kills: 0, hp: 20, lvl: 1, xp: 0, need: 5, surge: 1 };
let bannerT = 0;
function banner(text) { hud.banner.textContent = text; hud.banner.classList.add('on'); bannerT = 2.2; }

const fireShot = (tw, target) => {
  const src = ball.scene.clone(true);
  shadowize(src);
  const s = tw.kind === 'catapult' ? 1.6 : 1;
  src.scale.setScalar(s * 2);
  scene.add(src);
  const from = tw.pos.clone();
  const to = new THREE.Vector3(target.x + 0.4, 0.5, target.z);
  shots.push({ o: src, from, to, t: 0, dur: tw.kind === 'catapult' ? 0.95 : 0.6, aoe: tw.kind === 'catapult' ? 2.2 : 1.35, dmg: (tw.kind === 'catapult' ? 70 : 38) * (1 + (stats.lvl - 1) * 0.25) });
  tw.squash = 1;
};

const hit = (e, dmg, kbDir = 1, power = 2.2) => {
  if (e.dead) return;
  e.hp -= dmg;
  e.kb = power * kbDir;
  if (e.hp <= 0) {
    e.dead = 0.0001;
    e.play(e.boss ? 'Death_A' : (Math.random() > 0.5 ? 'Death_A' : 'Death_B'), { once: true, fade: 0.05 });
    stats.kills++;
    const n = e.boss ? 8 : 1;
    for (let i = 0; i < n; i++) dropGem(e.x, e.z);
    if (e.boss) banner('GOLEM DOWN');
  } else if (!e.boss) e.play('Hit_A', { once: true, fade: 0.04 });
};

const dropGem = (x, z) => {
  const g = gem.scene.clone(true);
  shadowize(g);
  g.scale.setScalar(3);
  g.position.set(x, 0.6, z);
  scene.add(g);
  gems.push({ o: g, vx: (Math.random() - 0.3) * 2.2, vz: (Math.random() - 0.5) * 2.6, vy: 3 + Math.random() * 2, y: 0.6, rest: 0, born: 0 });
};

// ---- loop ------------------------------------------------------------------
let lastT = performance.now();
let spawnT = 0, waveT = 0, lastEnemyCount = 0;
const dist2 = (ax, az, bx, bz) => (ax - bx) ** 2 + (az - bz) ** 2;

function step(dt) {
  waveT += dt;
  spawnT -= dt;
  const rate = Math.max(0.16, 0.9 - stats.wave * 0.07) / stats.surge;
  if (spawnT <= 0 && enemies.length < 70) { spawn(); spawnT = rate; }
  if (waveT > 14) {
    waveT = 0; stats.wave++;
    banner(`WAVE ${stats.wave}`);
    if (stats.wave % 4 === 0) spawnBoss();
  }

  // enemies
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    e.mixer.update(dt);
    if (e.dead) {
      e.dead += dt;
      if (e.dead > 1.1) e.wrap.position.y -= dt * 0.8;
      if (e.dead > 2.0) { scene.remove(e.wrap); enemies.splice(i, 1); continue; }
    } else {
      e.x += (e.speed + e.kb) * dt;
      e.kb *= Math.pow(0.02, dt);
      e.z += (Math.sin(performance.now() / 700 + i) * 0.12) * dt;
      if (e.x > GOAL_X) {
        stats.hp -= e.boss ? 8 : 1;
        addRing(e.x, e.z, 0xff6b6b, 2);
        scene.remove(e.wrap); enemies.splice(i, 1);
        if (stats.hp <= 0) { stats.hp = 20; banner('CASTLE REPAIRED'); }
        continue;
      }
    }
    e.wrap.position.set(e.x, e.dead > 1.1 ? e.wrap.position.y : 0.55, e.z);
    e.wrap.rotation.y = e.dead ? e.wrap.rotation.y : Math.PI / 2 - Math.sin(performance.now() / 900 + i) * 0.15;
  }

  // towers
  const interval = (t) => (t.kind === 'catapult' ? 2.6 : 1.5) / (1 + (stats.lvl - 1) * 0.18) / stats.surge;
  for (const t of towers) {
    t.cd -= dt;
    t.squash = Math.max(0, t.squash - dt * 5);
    t.obj.scale.set(1 + t.squash * 0.05, 1 - t.squash * 0.1, 1 + t.squash * 0.05);
    if (t.cd > 0) continue;
    let best = null;
    for (const e of enemies) {
      if (e.dead || e.x < -12) continue;
      if (dist2(e.x, e.z, t.pos.x, t.pos.z) > 8.5 ** 2) continue;
      if (!best || e.x > best.x) best = e;
    }
    if (best) { fireShot(t, best); t.cd = interval(t); }
  }

  // shots
  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i];
    s.t += dt / s.dur;
    const k = Math.min(1, s.t);
    s.o.position.lerpVectors(s.from, s.to, k);
    s.o.position.y += Math.sin(k * Math.PI) * 3.2;
    s.o.rotation.x += dt * 12;
    if (s.t >= 1) {
      scene.remove(s.o); shots.splice(i, 1);
      addRing(s.to.x, s.to.z, 0xffb347, s.aoe * 1.3);
      for (const e of enemies) if (!e.dead && dist2(e.x, e.z, s.to.x, s.to.z) < s.aoe ** 2) hit(e, s.dmg, -1, 3.2);
    }
  }

  // hero
  hero.mixer.update(dt);
  hero.atk -= dt;
  const reach = 1.5 + stats.lvl * 0.12;
  let tgt = null, bd = 1e9;
  for (const e of enemies) {
    if (e.dead) continue;
    const d = dist2(e.x, e.z, hero.x, hero.z);
    if (d < bd && d < 7 ** 2) { bd = d; tgt = e; }
  }
  if (tgt) {
    const d = Math.sqrt(bd);
    const dx = tgt.x - hero.x, dz = tgt.z - hero.z;
    hero.wrap.rotation.y = Math.atan2(dx, dz);
    if (d > reach * 0.7) {
      const sp = 4.6 * dt;
      hero.x += (dx / d) * sp; hero.z += (dz / d) * sp;
      hero.play('Running_A', { speed: 1.2 });
    } else if (hero.atk <= 0) {
      hero.play('Melee_1H_Attack_Slice_Horizontal', { once: true, fade: 0.05, speed: 1.6 });
      hero.atk = 0.62 / (1 + (stats.lvl - 1) * 0.08);
      addRing(hero.x, hero.z, 0xbfe3ff, reach * 1.7);
      for (const e of enemies) if (!e.dead && dist2(e.x, e.z, hero.x, hero.z) < (reach * 1.1) ** 2) hit(e, 48 + stats.lvl * 8, 1, 4.5);
    }
  } else {
    const dx = 1 - hero.x, dz = 1.8 - hero.z;
    if (Math.hypot(dx, dz) > 0.4) { hero.x += dx * dt * 1.4; hero.z += dz * dt * 1.4; hero.play('Running_A', { speed: 0.9 }); }
    else hero.play('Idle_A');
  }
  hero.x = THREE.MathUtils.clamp(hero.x, -12, 10);
  hero.z = THREE.MathUtils.clamp(hero.z, -5, 5);
  hero.wrap.position.set(hero.x, 0.55, hero.z);

  // gems (physical hop, then magnet to the hero)
  for (let i = gems.length - 1; i >= 0; i--) {
    const g = gems[i];
    g.born += dt;
    const near = dist2(g.o.position.x, g.o.position.z, hero.x, hero.z) < 3.2 ** 2 && g.born > 0.5;
    if (near) {
      const k = 1 - Math.pow(0.0008, dt);
      g.o.position.x += (hero.x - g.o.position.x) * k;
      g.o.position.z += (hero.z - g.o.position.z) * k;
      g.o.position.y += (hero.wrap.position.y + 0.6 - g.o.position.y) * k;
      if (dist2(g.o.position.x, g.o.position.z, hero.x, hero.z) < 0.35) {
        scene.remove(g.o); gems.splice(i, 1);
        stats.xp++;
        if (stats.xp >= stats.need) {
          stats.xp = 0; stats.lvl++; stats.need = Math.round(stats.need * 1.4 + 1);
          banner(`LEVEL ${stats.lvl}: TOWERS FASTER`);
          addRing(hero.x, hero.z, 0x9dffb0, 5);
          for (const t of towers) t.squash = 1.2;
        }
      }
    } else {
      g.vy -= 14 * dt;
      g.y += g.vy * dt;
      if (g.y < 0.6) { g.y = 0.6; g.vy = Math.abs(g.vy) * 0.4; g.vx *= 0.6; g.vz *= 0.6; }
      g.o.position.set(g.o.position.x + g.vx * dt, g.y, g.o.position.z + g.vz * dt);
      g.o.rotation.y += dt * 3;
    }
  }

  // rings
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.t += dt * 3;
    r.m.scale.setScalar(0.3 + r.t * r.size);
    r.m.material.opacity = Math.max(0, 0.9 - r.t);
    if (r.t >= 1) { scene.remove(r.m); r.m.material.dispose(); rings.splice(i, 1); }
  }

  bannerT -= dt;
  if (bannerT <= 0) hud.banner.classList.remove('on');
  hud.wave.textContent = stats.wave;
  hud.kills.textContent = stats.kills;
  hud.hp.style.width = `${Math.max(0, stats.hp / 20) * 100}%`;
  hud.xp.style.width = `${(stats.xp / stats.need) * 100}%`;
  hud.lvl.textContent = stats.lvl;
}

let running = true;
const frame = () => {
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 0.05);
  lastT = now;
  if (running) step(dt);
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
};
frame();
stage.dataset.ready = '1';
document.getElementById('stage-loading')?.remove();

// page controls
window.demo = {
  surge: (v) => { stats.surge = v; },
  boss: spawnBoss,
  hero: setHero,
  pause: (p) => { running = !p; },
  spin: (on) => { controls.autoRotate = on; },
  view: (name) => {
    const v = { iso: [-2, 15, 21], top: [0, 30, 4], low: [-9, 3.5, 9], lane: [-13, 5, 6] }[name];
    if (v) camera.position.set(...v);
  },
  stats,
  advance: (sec) => { for (let t = 0; t < sec; t += 1 / 30) step(1 / 30); },
};
