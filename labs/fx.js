// FX + animation lab scenes. Every effect follows the recipes from the reference clips (see the recipe panel).
import {
  THREE, S, rand, clamp, lerp, easeOut, easeBack, V, hot, scene, camera, controls, stage, ready, clips, inst, node, char, load, shadowize,
  setEmissive, tint, Spring, spawn, after, onTick, hitstop, shake, sparks, debris, puff, star, dome, ring, scorch, flash, trail, lightning,
  popText, explosion, sfx, unlockAudio, buildGround, ground, bloom, sun,
  renderer, equip, handBone, spot, wpos, sweep, frostPatch, iceCase, iceCoat, iceLane, iceShatter, iceSpikes, coldMist, sigil, flameBolt, fireTrail, iceTrail, iceBolt, iceBoltSpin, burn, fuseSparks, ownMats, BLUE, poolGlow, poolTex, glowRise,
  standPoint, glide, arrowStyle, lob, armTip, chunks, machCone,
} from '../client/fx-core.js';

import { sceneMusic } from '../client/fx-audio.js';
import '../client/fx-bgm.js';

const $ = (s) => document.querySelector(s);
const wait = (s) => new Promise((r) => after(s, r));
const until = (fn) => new Promise((r) => spawn({ update() { if (fn()) { r(); return false; } return true; } }));
const playAny = (c, names, o) => { const n = names.find((x) => clips[x]); return n ? c.play(n, o) : null; };

await ready;
const baseGround = await buildGround(3);

// ---------- shared helpers ----------
const throwBody = (o, v, spin, r = 0.3, life = 9) => {
  let age = 0, rest = false;
  spawn({ update(dt) {
    age += dt;
    if (!rest) {
      v.y -= 18 * dt; o.position.addScaledVector(v, dt);
      o.rotation.x += spin.x * dt; o.rotation.y += spin.y * dt; o.rotation.z += spin.z * dt;
      if (o.position.y < r) {
        o.position.y = r; if (Math.abs(v.y) > 3) { sparks(o.position, { n: 6, speed: 3, color: 0xffd27a }); shake(0.12); sfx.thud(); }
        v.y *= -0.35; v.x *= 0.6; v.z *= 0.6; spin.multiplyScalar(0.55);
        if (Math.abs(v.y) < 0.9) { rest = true; }
      }
    }
    return age < life;
  } });
};

// arc flight: nothing flies straight. The body stretches along its path and the trail lags behind.
// snap > 0 launches fast and slows slightly, like something that just left a bowstring.
const flight = (obj, from, to, T, h, { tr = null, stretch = 0.03, spin = 0, snap = 0 } = {}) => new Promise((res) => {
  let a = 0; if (tr) tr.head.copy(from);
  const ease = (u) => u * (1 + snap) - snap * u * u;
  spawn({ update(dt) {
    a += dt; const t = Math.min(1, ease(Math.min(1, a / T))), t2 = Math.min(1, t + 0.03);
    const at = (k) => from.clone().lerp(to, k).add(V(0, 4 * h * k * (1 - k), 0));
    const p = at(t), n = at(t2);
    obj.position.copy(p);
    if (n.distanceToSquared(p) > 1e-6) obj.lookAt(n);
    const sp = from.distanceTo(to) / T;
    obj.scale.z = S.juice ? 1 + sp * stretch : 1; obj.scale.x = obj.scale.y = S.juice ? 1 / Math.sqrt(obj.scale.z) : 1;
    if (spin) obj.rotateZ(a * spin);
    if (tr) tr.head.copy(p);
    if (t >= 1) { tr?.stop(); res(); return false; }
    return true;
  } });
});
// flight times from real speeds (units per second): a bow arrow leaves the string far faster than a thrown dagger
const SPEED = { bow: 30, xbow: 46, throw: 20 };
const shotT = (a, b, speed, min = 0.09) => Math.max(min, a.distanceTo(b) / speed);

// ---------- enemies that react: flash, squash, knock-back, hit-stop, throw on the last hit ----------
const enemies = [];
const mkEnemy = async (x, z, face = Math.PI / 2, file = 'Skeleton_Warrior.glb', h = 1.5, hpMax = 3) => {
  const c = await char(file, h);
  const e = { c, home: V(x, 0, z), pos: V(x, 0, z), kx: new Spring(240, 15), kz: new Spring(240, 15), sq: new Spring(380, 13), dead: false, hp: hpMax, hpMax, vel: V(), face, thrown: false, h, spin: V() };
  c.wrap.rotation.y = face; c.play('Idle_A'); e.base = c.body.scale.x;
  enemies.push(e); e.group = null; return e;
};
const mix = new Map();
onTick((dt) => {
  for (const e of enemies) {
    if (!e.c.wrap.visible) continue;
    if (e.thrown) {
      e.vel.y -= 18 * dt; e.pos.addScaledVector(e.vel, dt); e.c.wrap.rotation.x += e.spin.x * dt;
      if (e.pos.y < 0) { e.pos.y = 0; if (Math.abs(e.vel.y) > 3) { dust(e.pos); shake(0.15); } e.vel.y *= -0.3; e.vel.x *= 0.55; e.vel.z *= 0.55; e.spin.multiplyScalar(0.5); if (Math.abs(e.vel.y) < 1) { e.vel.y = 0; } }
      if (e.pos.y === 0 && e.vel.lengthSq() < 0.1) e.thrown = false;
    }
    const s = e.sq.step(dt);
    e.c.wrap.position.set(e.pos.x + e.kx.step(dt), e.pos.y, e.pos.z + e.kz.step(dt));
    e.c.wrap.scale.set(1 + s * 0.6, 1 - s, 1 + s * 0.6);
  }
});
const dust = (p) => { for (let i = 0; i < 3; i++) puff(p.clone().add(V(rand(-0.3, 0.3), 0.1, rand(-0.3, 0.3))), { size: 0.5, grow: 2, life: 0.9, color: 0x8a8070, rise: 0.5, a0: 0.4 }); };
const respawn = (e) => {
  if (e.ice && !e.ice.done) { e.ice.done = true; e.ice.coat.remove(); }
  e.frozen = false; e.c.mixer.timeScale = 1; setEmissive(e.c.wrap, 0, 0);
  e.dead = false; e.hp = e.hpMax; e.thrown = false; e.pos.copy(e.home); e.c.wrap.rotation.set(0, e.face, 0); e.c.play('Idle_A', { fade: 0.05 });
  e.c.wrap.visible = true; e.sq.x = -0.4; e.sq.to = 0; setEmissive(e.c.wrap, 0xffffff, 0.8); after(0.1, () => setEmissive(e.c.wrap, 0, 0));
  ring(e.home.clone(), { r: 1.2, color: 0xffffff, life: 0.4 });
};
const hit = (e, dir, { big = false, dmg = 20, color = 0xffd27a, hs = 70, soft = false, nums = true } = {}) => {
  if (e.dead) return; if (e.frozen) { shatterEnemy(e, true); return; }
  e.hp--; const dead = e.hp <= 0, chest = e.pos.clone().add(V(0, e.h * 0.55, 0)), d = dir.clone().setY(0).normalize();
  if (nums) popText(chest.clone().add(V(0, 0.6, 0)), String(dmg + Math.round(rand(0, 9))), { color: big ? '#ff6a3d' : '#ffd34d', size: big ? 0.95 : 0.7 });
  if (S.juice) {
    setEmissive(e.c.wrap, 0xffffff, 1.1); after(0.09, () => setEmissive(e.c.wrap, 0, 0));
    e.sq.x = big ? 0.36 : 0.26; e.sq.to = 0;
    e.kx.v += d.x * (big ? 16 : 9); e.kz.v += d.z * (big ? 16 : 9);
    sparks(chest, { n: soft ? 7 : big ? 26 : 14, speed: big ? 9 : 6, dir: d, cone: 0.8, color, mult: 6, life: 0.6 });
    dome(chest, { r: soft ? 0.4 : 0.7, color, life: 0.18, mult: soft ? 2 : 4, power: 1.3 });
    flash(chest, { color, k: soft ? 2.5 : big ? 7 : 4.5, life: 0.12, dist: 4 });
    hitstop(soft ? 25 : dead ? 140 : hs); shake(soft ? 0.06 : dead ? 0.45 : big ? 0.35 : 0.2);
  }
  sfx.crack(); sfx.thud();
  if (dead) kill(e, d, big); else e.c.play('Hit_A', { once: true, fade: 0.04 });
};
const kill = (e, d, big) => {
  e.dead = true; const kid = e.kid = (e.kid || 0) + 1; e.c.play(Math.random() > 0.5 ? 'Death_A' : 'Death_B', { once: true, fade: 0.05 });
  if (S.juice) { e.thrown = true; e.vel.set(d.x * (big ? 8 : 5), big ? 7 : 4.5, d.z * (big ? 8 : 5)); e.spin.set(rand(-4, 4), 0, 0); sparks(e.pos.clone().setY(1), { n: 24, speed: 8, color: 0xffe6b0 }); debris(e.pos.clone().setY(1), { n: 8, colors: [0xe8e2d0, 0xcfc8b4], size: 0.1, speed: 5 }); }
  after(2.6, () => { if (e.kid !== kid) return; e.c.wrap.visible = false; if (!e.noRespawn) after(0.5, () => { if (e.kid === kid) respawn(e); }); });
};
const resetEnemies = () => enemies.forEach((e) => { e.kid = (e.kid || 0) + 1; if (e.c.wrap.parent) { e.c.wrap.visible = true; respawn(e); } });

// A real iron ball. It leaves the muzzle in a jet of fire and smoke with a shell of compressed air behind it, tears straight through
// whatever is on its line (survivors are thrown back and sideways, the unlucky are ripped apart), then gouges the ground and bounces on
// along the same line. The promise resolves when the ball passes the aim point; the ball keeps going.
const cannonShot = (ball, parent, from, aimAt, { scale = 1, power = 1, list = () => enemies, speed = 46 } = {}) => new Promise((res) => {
  const d0 = aimAt.clone().sub(from), R = Math.max(1, Math.hypot(d0.x, d0.z)), dir = V(d0.x, 0, d0.z).normalize(), G = 9, t0 = R / speed;
  const v = V(dir.x * speed, (d0.y + 0.5 * G * t0 * t0) / t0, dir.z * speed), side = V(dir.z, 0, -dir.x);
  ball.scale.setScalar(2.2 * scale); parent.add(ball); ball.position.copy(from);
  for (let i = 0; i < 4; i++) puff(from.clone().addScaledVector(dir, i * 0.25), { fire: true, color: 0xff8a2a, mult: 3, size: 0.5 * scale, grow: 2.2, life: 0.35, a0: 0.8, vel: dir.clone().multiplyScalar(13 - i * 2).add(V(0, 0.4, 0)) });
  for (let i = 0; i < 9; i++) puff(from.clone().addScaledVector(dir, i * 0.2), { size: 0.45 * scale, grow: 3, life: 1.5, color: i % 2 ? 0x9a9ea8 : 0x6a6e78, a0: 0.55, vel: dir.clone().multiplyScalar(10 - i * 0.8).add(V(rand(-0.6, 0.6), rand(0.1, 1), rand(-0.6, 0.6))) });
  const cone = machCone(2.6 * scale, 0.5 * scale), tr = trail({ color: 0xff7a30, width: 0.1 * scale, life: 0.3, mult: 1.3 }); tr.head.copy(from);
  const prev = from.clone(), hitSet = new Set(); let mom = 1, bounces = 0, age = 0, smoke = 0, reached = false, done = false, travelled = 0;
  const chestOf = (e) => e.pos.clone().add(V(0, e.h * 0.5, 0));
  const rip = (e, p) => {
    e.dead = true; const kid = e.kid = (e.kid || 0) + 1; e.c.wrap.visible = false;
    if (e.ice && !e.ice.done) { e.ice.done = true; e.ice.coat.remove(); } e.frozen = false;
    chunks(p, dir, { n: 18, speed: 12 * Math.min(1, 0.5 + mom), size: 0.2 });
    sparks(p, { n: 16, speed: 9, dir, cone: 0.6, color: 0xffe6b0, mult: 5, life: 0.5 });
    for (let i = 0; i < 4; i++) puff(p.clone(), { size: 0.7, grow: 2.5, life: 1.1, color: 0xb7ae98, a0: 0.5, vel: dir.clone().multiplyScalar(rand(3, 7)).add(V(rand(-1, 1), rand(0, 1.5), rand(-1, 1))) });
    popText(p.clone().add(V(0, 0.6, 0)), String(60 + Math.round(rand(0, 40))), { color: '#ff6a3d', size: 0.95 }); sfx.crack(); sfx.thud(); shake(0.12); hitstop(60);
    after(3, () => { if (e.kid === kid && !e.noRespawn) respawn(e); });
  };
  const strike = (e) => {
    hitSet.add(e); const p = chestOf(e), sgn = Math.sign((e.pos.x - ball.position.x) * side.x + (e.pos.z - ball.position.z) * side.z) || (Math.random() < 0.5 ? 1 : -1);
    const dmg = Math.round(1 + power * mom * 2);
    if (e.hp <= dmg) { rip(e, p); mom *= 0.88; }
    else {
      const k = dir.clone().multiplyScalar(0.8).addScaledVector(side, sgn * 0.9).normalize(); e.hp = e.hp - dmg + 1; hit(e, k, { big: true, dmg: 60 });
      e.kx.v += k.x * 28; e.kz.v += k.z * 28; mom *= 0.72;
    }
    v.multiplyScalar(0.93);
  };
  const gouge = (p) => {
    for (let i = 0; i < 7; i++) puff(p.clone().add(V(rand(-0.2, 0.2), 0.1, rand(-0.2, 0.2))), { size: 0.7, grow: 3, life: 1.2, color: 0x8a7a5a, a0: 0.55, vel: dir.clone().multiplyScalar(rand(4, 10)).add(V(rand(-1, 1), rand(1, 3), rand(-1, 1))) });
    debris(p.clone().setY(0.2), { n: 12, speed: 8, size: 0.16 * scale, up: 1.2 }); sparks(p, { n: 10, speed: 8, dir, cone: 0.5, color: 0xffc070, mult: 4, life: 0.4 });
    scorch(p.clone(), 0.8 * scale, 10); sfx.thud(); shake(0.1);
  };
  const finish = () => {
    if (done) return; done = true; cone.stop(); tr.stop(); reached = true; res();
    after(0.2, () => { puff(ball.position.clone(), { size: 0.8, grow: 2, life: 0.8, color: 0x8a8070, a0: 0.4 }); parent.remove(ball); });
  };
  spawn({ update(dt) {
    if (done) return false;
    age += dt; const n = Math.max(1, Math.ceil(dt / 0.01)), h = dt / n;
    for (let s = 0; s < n && !done; s++) {
      prev.copy(ball.position); v.y -= G * h; ball.position.addScaledVector(v, h); travelled += v.length() * h;
      for (const e of list()) {
        if (e.dead || hitSet.has(e)) continue;
        const c = chestOf(e), seg = ball.position.clone().sub(prev), tt = clamp(seg.lengthSq() ? c.clone().sub(prev).dot(seg) / seg.lengthSq() : 0);
        if (prev.clone().addScaledVector(seg, tt).distanceTo(c) < 0.45 + 0.4 * scale) strike(e);
      }
      if (ball.position.y < 0.3 * scale) {
        ball.position.y = 0.3 * scale;
        if (bounces < 2 && Math.abs(v.y) > 1.5) { gouge(ball.position); v.y = Math.abs(v.y) * 0.4 + 2; v.x *= 0.8; v.z *= 0.8; bounces++; } else { gouge(ball.position); finish(); }
      }
      if (!reached && Math.hypot(ball.position.x - from.x, ball.position.z - from.z) >= R) { reached = true; res(); }
      if (Math.hypot(v.x, v.z) < 7 || travelled > 40) finish();
    }
    ball.rotation.x += dt * 12; tr.head.copy(ball.position); cone.place(ball.position, v.clone().normalize());
    smoke -= dt; if (smoke <= 0 && age < 0.9) { smoke = 0.025; puff(ball.position.clone(), { size: 0.34 * scale, grow: 2.4, life: 0.9, color: 0x8a8e98, a0: 0.4, rise: 0.3, drift: 0.2 }); if (age < 0.3) puff(ball.position.clone(), { fire: true, color: 0xff7a20, mult: 3, size: 0.4 * scale, grow: 1.4, life: 0.25, a0: 0.7, rise: 0, drift: 0.1 }); }
    return true;
  } });
});

// freeze: the mob stops mid-step, a glassy shell grows up around it (fast ease-out, no bounce), frost spreads on the floor.
// Any hit, or the timer, shatters it.
const freezeEnemy = (e, secs = 4) => {
  if (e.dead || e.frozen) return;
  e.frozen = true; e.c.mixer.timeScale = 0; setEmissive(e.c.wrap, 0x3a9ae0, 0.7);
  const ice = { coat: iceCoat(e.c, e.h), done: false }; e.ice = ice;
  const mid = e.pos.clone().add(V(0, e.h * 0.5, 0));
  sfx.ice(); flash(mid, { color: 0x9fe0ff, k: 12, life: 0.25, dist: 5 }); ring(e.pos.clone().setY(0.05), { r: 1.8, color: 0xbfeaff, life: 0.5 }); coldMist(e.pos.clone().setY(0), 1.2, 6);
  frostPatch(e.pos.clone(), 1.7, secs + 1); sparks(mid, { n: 12, speed: 3.5, color: 0xeaffff, mult: 7, life: 0.7, grav: 3, size: 0.7 });
  after(secs, () => { if (e.ice === ice) shatterEnemy(e, false); });
};
const shatterEnemy = (e, byHit) => {
  const ic = e.ice; if (!ic || ic.done) return; ic.done = true; ic.coat.remove();
  e.frozen = false; e.c.mixer.timeScale = 1; setEmissive(e.c.wrap, 0, 0);
  iceShatter(e.pos.clone().add(V(0, e.h * 0.5, 0)), 0.8);
  if (byHit) { e.hp = 1; hit(e, V(1, 0, 0), { big: true, dmg: 99, color: 0xbfeaff }); } else e.c.play('Idle_A');
};

// ---------- UI plumbing ----------
const scenes = {};
let cur = null, camTween = null;
const goCam = (pos, tgt) => { camTween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: V(...pos), t1: V(...tgt), a: 0 }; };
onTick((dt, real) => {
  if (!camTween) return; camTween.a += real / 0.9; const k = easeOut(clamp(camTween.a));
  camera.position.lerpVectors(camTween.p0, camTween.p1, k); controls.target.lerpVectors(camTween.t0, camTween.t1, k);
  if (camTween.a >= 1) camTween = null;
});
const setStep = (i) => document.querySelectorAll('#recipe li').forEach((li, k) => { li.classList.toggle('now', k === i); if (k < i) li.classList.add('seen'); });
const clearSteps = () => document.querySelectorAll('#recipe li').forEach((li) => li.classList.remove('now', 'seen'));

// close cameras + many additive sparks blow out the frame, so busy scenes get a calmer bloom
const SCENE_BLOOM = { hero: [0.28, 1.4], abilK: [0.3, 1.4], abilR: [0.3, 1.4], abilM: [0.3, 1.4], chest: [0.35, 1.3], boss: [0.28, 1.4], moments: [0.4, 1.2], horde: [0.4, 1.2], build: [0.45, 1.1] };
const drawButtons = (sc) => {
  const btns = $('#btns'); btns.innerHTML = '';
  let box = null;
  const open = (label) => {
    const s = document.createElement('section'); s.className = 'grp';
    if (label) { const h = document.createElement('h3'); h.textContent = label; s.appendChild(h); }
    box = document.createElement('div'); box.className = 'grid'; s.appendChild(box); btns.appendChild(s);
  };
  for (const [label, fn, cls] of (typeof sc.buttons === 'function' ? sc.buttons() : sc.buttons)) {
    if (!fn) { open(label.replace(/^[\s—–-]+|[\s—–-]+$/g, '')); continue; }
    if (!box) open('Try it');
    const b = document.createElement('button'); b.textContent = label; b.className = 'pill' + (cls ? ' ' + cls : '');
    b.onclick = () => { unlockAudio(); fn(); }; box.appendChild(b);
  }
};
// the rail groups scenes into families; scenes that belong together share one rail entry and switch from the "views" strip above the buttons
const FAMILIES = [
  ['Defend', [['🗼', 'Towers', [['towers', 'Families + tiers'], ['tower', 'Tower life'], ['catapult', 'Catapult'], ['build', 'Build + level up']]]]],
  ['Fighters', [['⚔', 'Heroes', [['hero', 'Attacks'], ['abilK', 'Knight kits'], ['abilR', 'Ranger kits'], ['abilM', 'Caster kits'], ['bars', 'Bars + names']]], ['💀', 'Mobs + portals', [['horde', 'Horde'], ['portal', 'Portals']]], ['🐉', 'Bosses', [['roster', 'Boss roster'], ['overlord', 'Overlords'], ['boss', 'Loot + extract']]]]],
  ['The run', [['🗺', 'World', [['world', 'Landscape']]], ['🎯', 'Moments', [['moments', 'Game moments'], ['chest', 'Reward chest'], ['ends', 'Win + lose']]]]],
  ['Performance', [['📊', 'Crowd tests', [['stress', 'Crowd budget'], ['mega', 'Mega crowd']]]]],
];
const familyOf = (id) => { for (const [, items] of FAMILIES) for (const it of items) if (it[2].some((v) => v[0] === id)) return it; return null; };
const showViews = (id) => {
  const bar = $('#views'), fam = familyOf(id); bar.innerHTML = '';
  if (!fam || fam[2].length < 2) { bar.hidden = true; return; }
  bar.hidden = false;
  for (const [vid, lb] of fam[2]) { const b = document.createElement('button'); b.className = 'vw' + (vid === id ? ' on' : ''); b.textContent = lb; b.onclick = () => show(vid); bar.appendChild(b); }
};
const show = (id) => {
  const sc = scenes[id]; if (!sc) return; if (cur && cur !== sc) cur.leave?.(); cur = sc; baseGround.visible = !sc.noGround; sceneMusic(id);
  const bl = SCENE_BLOOM[id] || [0.6, 1.05]; bloom.strength = bl[0]; bloom.threshold = bl[1]; baseGround.visible = !sc.noGround; sceneMusic(id);
  for (const k in scenes) scenes[k].group.visible = k === id;
  const fam = familyOf(id);
  document.querySelectorAll('#tabs .tab').forEach((b) => b.classList.toggle('on', b.dataset.id === (fam ? fam[2][0][0] : id)));
  showViews(id);
  $('#sc-title').textContent = sc.title; $('#sc-blurb').textContent = sc.blurb;
  sc.rebuildButtons = () => drawButtons(sc); drawButtons(sc);  $('#recipe-h').textContent = sc.recipeTitle;
  $('#recipe').innerHTML = sc.recipe.map((r, i) => `<li><b>${i + 1}</b><span><em>${r[0]}</em> ${r[1]}</span></li>`).join('');
  $('#rules').innerHTML = sc.rules.map((r) => `<li>${r}</li>`).join('');
  goCam(...sc.cam); sc.enter?.();
  history.replaceState(null, '', '#' + id);
};

// =====================================================================================
// 1. TOWER LIFE: aim, fire, take damage, burn, need repair, get repaired, get destroyed
// =====================================================================================
{
  const g = new THREE.Group(); scene.add(g);
  const tower = await inst('building_tower_cannon_blue.gltf'); g.add(tower); tower.position.set(-2.8, 0, 0);
  const turret = node(tower, 'cannon_turret_blue'), barrel = node(tower, 'cannon_blue');
  const SC = 1.5, TOP = () => tower.position.clone().add(V(0, 2.3, 0));
  const scaffold = await inst('building_scaffolding.gltf'); scaffold.position.copy(tower.position); scaffold.visible = false; g.add(scaffold);
  const ruin = await inst('building_destroyed.gltf'), rubble = new THREE.Group(); rubble.add(ruin); rubble.position.copy(tower.position); rubble.visible = false; g.add(rubble);
  // loose broken stone that gets thrown out of the blast and settles in a different pile every time
  const shards = []; for (const n of 'ABCDEABCD') { const o = await inst('rock_single_' + n + '.gltf'); ownMats(o); o.traverse((m) => { if (m.material?.color) m.material.color.multiplyScalar(0.5); }); const sz = new THREE.Box3().setFromObject(o).getSize(V()); o.userData.n = 1 / Math.max(sz.x, sz.y, sz.z, 0.01); o.visible = false; rubble.add(o); shards.push(o); }
  let huskId = 0, huskAge = 99;
  const ballSrc = await load('projectile_cannonball.gltf'), rockSrc = await load('projectile_catapult.gltf');
  const foes = [await mkEnemy(3.4, -1.4), await mkEnemy(3.9, 1.3)];
  foes.forEach((e) => { e.c.wrap.rotation.y = -Math.PI / 2; e.face = -Math.PI / 2; g.add(e.c.wrap); });

  // repair marker: spinning wrench over a pulsing ring
  const mark = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9d2de, metalness: 0.7, roughness: 0.35, emissive: 0x405060, emissiveIntensity: 0.15 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xb4783a, roughness: 0.8, emissive: 0x663300, emissiveIntensity: 0.2 });
  const bx = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
  const cyl = (r, h, m, y) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 12), m); o.position.y = y; return o; };
  // one clear hammer on a dark amber badge that taps like it is working
  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 40), new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 0.6 })); badge.rotation.x = Math.PI / 2; badge.position.z = -0.1;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 10, 40), new THREE.MeshBasicMaterial({ color: hot(0xffb020, 1.6), toneMapped: false })); rim.position.z = -0.08;
  const hammer = new THREE.Group(); hammer.add(cyl(0.06, 0.95, wood, -0.05), bx(0.52, 0.28, 0.26, steel, 0, 0.36, 0), bx(0.06, 0.34, 0.3, steel, 0.27, 0.36, 0), bx(0.06, 0.34, 0.3, steel, -0.27, 0.36, 0));
  hammer.position.y = -0.12; hammer.scale.setScalar(0.85);
  mark.userData.hammer = hammer;
  mark.add(badge, rim, hammer);
  const mlight = new THREE.PointLight(0xffa030, 1.2, 3, 2); mlight.position.set(0, 0, 0.6); mark.add(mlight);
  const towerTop = new THREE.Box3().setFromObject(tower).max.y * SC, markY = towerTop + 1.0; // badge hovers clear above the turret
  mark.position.copy(tower.position).add(V(0, markY, 0)); mark.visible = false; g.add(mark);

  // Real hardware does not bounce: aiming and the barrel's return are critically damped (they glide and stop dead).
  const crit = (k) => 2 * Math.sqrt(k);
  const BASE = tower.position.clone(), kdir = V(0, 0, 1);
  const yaw = new Spring(22, crit(22)), elev = new Spring(30, crit(30)), rec = new Spring(14, crit(14)), bodyK = new Spring(160, crit(160)), pop = new Spring(60, crit(60), 1);
  let shud = 0, firing = false;
  let hp = 100, destroyed = false, smokeT = 0, repairing = false, chunk = null;
  tower.scale.setScalar(SC); tower.updateMatrixWorld(true);
  // fuse: a rope on top of the breech with a glowing end that burns down toward the barrel
  const wickInfo = (() => {
    const bb = new THREE.Box3().setFromObject(barrel), s = barrel.getWorldScale(V()).x;
    const base = barrel.worldToLocal(V((bb.min.x + bb.max.x) / 2, bb.max.y - 0.02, bb.min.z + (bb.max.z - bb.min.z) * 0.14));
    const u = 1 / s, curve = new THREE.CatmullRomCurve3([V(0, 0, 0), V(0, 0.07 * u, -0.01 * u), V(0.012 * u, 0.13 * u, -0.035 * u), V(0.04 * u, 0.17 * u, -0.07 * u)]);
    const geo = new THREE.TubeGeometry(curve, 12, 0.011 * u, 6), mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 1 }));
    mesh.position.copy(base); barrel.add(mesh); return { curve, geo, mesh };
  })();
  const wickAt = (f) => wickInfo.mesh.localToWorld(wickInfo.curve.getPoint(f));
  const burnWick = (T) => new Promise((res) => {
    let f = 1; fuseSparks(() => wickAt(f), T); sfx.hiss(T);
    spawn({ update(dt) { f = Math.max(0, f - dt / T); wickInfo.geo.setDrawRange(0, Math.floor(f * 12) * 36); if (f <= 0) { res(); return false; } return true; } });
  });
  onTick((dt) => {
    if (!g.visible) return;
    turret.rotation.y = yaw.step(dt); barrel.rotation.x = elev.step(dt); barrel.position.z = rec.step(dt);
    tower.scale.setScalar(SC * pop.step(dt));
    shud *= Math.exp(-dt * 14); const kb = bodyK.step(dt);
    tower.position.copy(BASE).addScaledVector(kdir, kb); tower.position.x += Math.sin(S.time * 95) * shud; tower.position.z += Math.cos(S.time * 83) * shud;
    mark.visible = hp < 35 && !destroyed && !repairing;
    if (mark.visible) { mark.rotation.y = Math.sin(S.time * 1.6) * 0.6; mark.position.y = markY + Math.sin(S.time * 3) * 0.08; mark.userData.hammer.rotation.z = -0.5 + Math.max(0, Math.sin(S.time * 6)) * 0.7; }
    smokeT -= dt; huskAge += dt;
    if (smokeT <= 0 && (destroyed ? huskAge < 7 : hp < 60) && S.juice) {
      const rub = destroyed; smokeT = rub ? 0.07 : hp < 35 ? 0.09 : 0.2;
      const base = rub ? tower.position.clone().add(V(rand(-0.4, 0.4), 0.9, rand(-0.4, 0.4))) : TOP().add(V(rand(-0.3, 0.3), rand(-0.1, 0.1), rand(-0.3, 0.3)));
      puff(base, { size: 0.55, grow: 2.5, life: rub ? 2.6 : 1.8, color: rub ? 0x23262d : 0x4a4e58, rise: rub ? 2.2 : 1.3, a0: 0.5 });
      if (hp < 35 || rub) puff(base.clone().setY(base.y - 0.1), { size: 0.45, grow: 0.8, life: 0.45, color: 0xff7a1a, fire: true, mult: 3, rise: 1.6, a0: 0.9 });
      if ((hp < 35 || rub) && Math.random() < 0.12) sparks(base, { n: 4, speed: 3, color: 0xffb050 });
    }
  });
  const alive = () => foes.filter((e) => !e.dead);
  const muzzle = () => barrel.localToWorld(V(0, 0.05, 0.6));
  const dirNow = () => V(Math.sin(yaw.x), 0, Math.cos(yaw.x));

  const fire = async (tgt) => {
    tgt = tgt || alive()[0]; if (!tgt || destroyed || repairing || firing) return; firing = true;
    setStep(0); const to = tgt.pos.clone().sub(tower.position); yaw.to = Math.atan2(to.x, to.z); elev.to = -0.06 - Math.min(0.1, to.length() * 0.012);
    await until(() => Math.abs(yaw.x - yaw.to) < 0.03 && Math.abs(yaw.v) < 0.12);
    setStep(1); if (S.juice) await burnWick(0.75); else await wait(0.1);
    if (destroyed) { firing = false; return; }
    setStep(2); const m = muzzle(), d = dirNow();
    flash(m, { color: 0xffb050, k: 32, life: 0.22, dist: 8 });
    dome(m, { r: 0.7, color: 0xffc070, life: 0.16, mult: 5, power: 1.4 }); star(m, { size: 1.4, color: 0xffd090, mult: 6, life: 0.22, v: V() });
    sparks(m, { n: 16, speed: 11, dir: d, cone: 0.5, color: 0xffc070, mult: 6 });
    for (let i = 0; i < 6; i++) puff(m.clone().addScaledVector(d, i * 0.3), { size: 0.4, grow: 2.6, life: 1.4, color: 0x9a9ea8, rise: 0.4, a0: 0.5 });
    // a big kick that returns slowly, with a small shudder through the body: no squash, no wobble
    if (S.juice) { rec.x = -0.4; rec.v = 0; rec.to = 0; kdir.copy(d); bodyK.x = -0.07; bodyK.v = 0; shud = 0.035; shake(0.32); }
    sfx.shot();
    const ball = ballSrc.scene.clone(true); shadowize(ball); const end = tgt.pos.clone().add(V(0, 0.8, 0));
    after(0.12, () => sfx.whiz());
    after(0.9, () => { wickInfo.geo.setDrawRange(0, Infinity); firing = false; });
    setStep(3); await cannonShot(ball, g, m, end, { list: alive, power: 1 });
    setStep(4); sfx.boom(0.7); setStep(5);
  };
  const burst = async () => { for (let i = 0; i < 3; i++) { const t = alive()[i % Math.max(1, alive().length)]; if (!t) break; await fire(t); await until(() => !firing); } };

  const incoming = async () => {
    if (destroyed) return; const from = tower.position.clone().add(V(8, 4.5, rand(-2, 2))), top = TOP(), r = rockSrc.scene.clone(true); r.scale.setScalar(2.4); shadowize(r); g.add(r);
    const tr = trail({ color: 0xff5a30, width: 0.35, life: 0.5 }); sfx.whoosh(); await flight(r, from, top.clone().add(V(0.4, -0.5, 0.2)), 0.7, 1.2, { tr, spin: 0.2 }); g.remove(r); damage(34);
  };
  const damage = (n = 22) => {
    if (destroyed || repairing) return; hp = Math.max(0, hp - n); const t = TOP();
    if (S.juice) {
      setEmissive(tower, 0xff3b2a, 1.4); after(0.14, () => setEmissive(tower, 0, 0)); shud = 0.05; shake(0.4);
      sparks(t, { n: 14, speed: 6, color: 0xffd27a }); debris(t, { n: 8, colors: [0x8a8f99, 0x6d7380], speed: 4, size: 0.12 }); dust(t); hitstop(60);
      tint(tower, lerp(1, 0.5, 1 - hp / 100));
    }
    sfx.crack(); sfx.thud(); popText(t.clone().add(V(0, 0.5, 0)), '-' + n, { color: '#ff6a5a' });
    if (hp <= 0) destroy();
  };
  const repair = async () => {
    if (destroyed || repairing || hp >= 100) return; repairing = true; scaffold.visible = true; scaffold.scale.setScalar(0.01);
    const sp = new Spring(180, 11, 0); sp.to = 1.5; let on = true; onTick((dt) => { if (on) scaffold.scale.setScalar(Math.max(0.01, sp.step(dt))); });
    ring(tower.position.clone(), { r: 2.4, color: 0xffd24d, life: 0.5 }); sfx.thud(); await wait(0.5);
    for (let i = 0; i < 6; i++) {
      const p = tower.position.clone().add(V(rand(-0.8, 0.8), rand(0.5, 2.3), rand(-0.8, 0.8)));
      sfx.hammer(); sparks(p, { n: 12, speed: 5, color: 0xffd24d, mult: 6, life: 0.5 }); star(p, { size: 0.6, v: V(0, 0.6, 0) }); shud = 0.015; shake(0.1);
      hp = Math.min(100, hp + 100 / 6 + 1); tint(tower, lerp(0.5, 1, hp / 100)); await wait(0.28);
    }
    hp = 100; tint(tower, 1); sp.to = 0.01; sfx.chime(); await wait(0.25); scaffold.visible = false; on = false; repairing = false;
    debris(tower.position.clone().add(V(0, 1.5, 0)), { n: 10, colors: [0xb98a4e, 0x9c733c], size: 0.12, speed: 4 });
    ring(tower.position.clone(), { r: 3, color: 0x4dff9a, life: 0.7, mult: 4 }); dome(tower.position.clone().add(V(0, 1, 0)), { r: 2.4, color: 0x4dff9a, life: 0.5, mult: 3 });
    for (let i = 0; i < 10; i++) star(tower.position.clone().add(V(rand(-1, 1), rand(0.3, 2.4), rand(-1, 1))), { size: rand(0.3, 0.6), color: 0x9dffc4, v: V(0, rand(0.8, 1.6), 0), life: rand(0.6, 1.1) });
    popText(TOP().add(V(0, 0.4, 0)), 'REPAIRED', { color: '#7dffb0', size: 0.8 });
  };
  // the husk is different every time: ruin spun and squashed, stone thrown out and left in a new pile; later it all sinks back into the earth as dust
  const makeHusk = () => {
    const id = ++huskId; huskAge = 0; rubble.position.copy(tower.position); rubble.visible = true;
    const jit = V(rand(0.85, 1.2), rand(0.7, 1.1), rand(0.85, 1.2)).multiplyScalar(1.4), sp = new Spring(160, 10, 0.1); sp.to = 1;
    ruin.rotation.set(rand(-0.07, 0.07), rand(0, 6.28), rand(-0.07, 0.07)); ruin.position.y = 0;
    spawn({ update(dt) { if (id !== huskId) return false; ruin.scale.copy(jit).multiplyScalar(sp.step(dt)); return huskAge < 12; } });
    const used = shards.slice().sort(() => Math.random() - 0.5).slice(0, 5 + Math.floor(rand(0, 5)));
    shards.forEach((o) => { o.visible = false; });
    used.forEach((o, i) => {
      const size = rand(0.25, 0.8), n = o.userData.n * size; o.visible = true; o.scale.setScalar(n); o.position.set(rand(-0.3, 0.3), rand(0.8, 1.8), rand(-0.3, 0.3)); o.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
      const a = rand(0, 6.28), v = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(rand(2, 5.5)); v.y = rand(5, 9); const spin = V(rand(-6, 6), rand(-6, 6), rand(-6, 6)), floor = -size * rand(0.05, 0.35); let rest = false, t = -i * 0.03, sink = 0; const sinkAt = rand(7, 10.5);
      spawn({ update(dt) {
        if (id !== huskId) return false; t += dt; if (t < 0) return true;
        if (!rest) {
          v.y -= 18 * dt; o.position.addScaledVector(v, dt); o.rotation.x += spin.x * dt; o.rotation.y += spin.y * dt; o.rotation.z += spin.z * dt;
          if (o.position.y < floor) { o.position.y = floor; if (v.y < -3) puff(o.position.clone(), { size: 0.4, grow: 1.6, life: 0.8, color: 0x8a8070, rise: 0.4, a0: 0.4 }); v.y *= -0.3; v.x *= 0.55; v.z *= 0.55; spin.multiplyScalar(0.5); if (Math.abs(v.y) < 0.8) rest = true; }
        } else if (t > sinkAt) {
          sink += dt; const k = clamp(sink / 2.6); o.position.y = floor - k * size * 0.9; o.scale.setScalar(n * (1 - k * 0.5));
          if (S.juice && Math.random() < dt * 8) puff(o.position.clone().add(V(0, size * 0.3, 0)), { size: 0.35, grow: 1.2, life: 0.9, color: 0x8a8070, rise: 0.3, a0: 0.3 });
          if (k >= 1) { o.visible = false; return false; }
        }
        return true;
      } });
    });
    // the ruin itself slumps into the ground last, shedding dust
    let s = 0; spawn({ update(dt) {
      if (id !== huskId) return false; if (huskAge < 9) return true; s += dt; const k = clamp(s / 3.4); ruin.position.y = -k * 1.3;
      if (S.juice && Math.random() < dt * 14) puff(rubble.position.clone().add(V(rand(-1.1, 1.1), 0.1, rand(-1.1, 1.1))), { size: 0.5, grow: 1.6, life: 1.1, color: 0x8a8070, rise: 0.5, a0: 0.35 });
      if (k >= 1) { rubble.visible = false; return false; } return true;
    } });
  };
  const destroy = () => {
    if (destroyed) return; destroyed = true; hp = 0; const wp = turret.getWorldPosition(V()), wq = turret.getWorldQuaternion(new THREE.Quaternion()), ws = turret.getWorldScale(V());
    chunk = turret.clone(true); chunk.position.copy(wp); chunk.quaternion.copy(wq); chunk.scale.copy(ws); g.add(chunk);
    tower.visible = false; makeHusk();
    const c = tower.position.clone().setY(1.2); explosion(c, 1.7, { color: 0xff7a20 }); sfx.boom(1.4);
    for (let i = 0; i < 6; i++) after(i * 0.07, () => debris(c.clone().add(V(rand(-0.6, 0.6), rand(0, 1.5), rand(-0.6, 0.6))), { n: 10, colors: [0x8a8f99, 0x6d7380, 0x4e5360, 0x3a5fb0], size: 0.22, speed: 9, up: 1.3 }));
    after(0.1, () => explosion(c.clone().add(V(0.5, 0.8, 0.3)), 0.9)); after(0.22, () => explosion(c.clone().add(V(-0.5, 1.2, -0.2)), 0.8));
    throwBody(chunk, V(rand(-2, 2), 11, rand(2, 4)), V(rand(-5, 5), rand(-3, 3), rand(-5, 5)), 0.5, 30);
    hitstop(150); shake(1); setStep(6);
  };
  const rebuild = () => {
    if (!destroyed) { hp = 100; tint(tower, 1); return; } destroyed = false; hp = 100; tint(tower, 1); huskId++; rubble.visible = false; tower.visible = true; pop.x = 0.05; pop.v = 0; pop.to = 1;
    if (chunk) { g.remove(chunk); chunk = null; } ring(tower.position.clone(), { r: 3, color: 0x6aa0ff, life: 0.6 }); dust(tower.position.clone().setY(0.5)); sfx.chime(); yaw.to = 0;
  };
  const wreck = () => { if (destroyed) return; hp = 28; tint(tower, 0.5); damage(0); hp = 28; popText(TOP().add(V(0, 0.8, 0)), 'NEEDS REPAIR', { color: '#ffb020', size: 0.7 }); };

  scenes.tower = {
    group: g, title: 'Tower life', blurb: 'A cannon tower that aims, kicks back, gets hurt, smokes, begs for repair, gets fixed, and finally explodes.',
    cam: [[2, 5.4, 9.5], [0.4, 2.0, 0]],
    buttons: [['🎯 Fire', () => fire(), 'go'], ['🔥 Burst of 3', burst], ['💥 Enemy hits tower', incoming], ['🩹 Wreck to "needs repair"', wreck], ['🔧 Repair', repair], ['☠ Destroy', destroy], ['♻ Rebuild + reset foes', () => { rebuild(); resetEnemies(); }]],
    recipeTitle: 'Tower recipe (fire shot)', recipe: [['Aim.', 'The turret glides onto the target and stops dead. Real hardware: no overshoot, no wobble.'], ['Light the fuse.', 'A rope on the breech burns down with sparks and a hiss.'], ['Fire.', 'Flash on the same frame, the barrel slams back, the body shudders, the camera kicks.'], ['Flight.', 'A heavy iron ball with smoke, a thin fire trail and a faint air-ripple cone behind it. It does not stop at the target.'], ['Plough through.', 'Survivors are thrown back and sideways; anything killed is torn into bone chunks as the ball passes. Each hit slows the ball.'], ['Bounce.', 'The ball skips along the ground, gouging dirt forward, then rolls out.'], ['Settle.', 'The barrel slides home slowly. Smoke and dirt linger.'], ['Wreck.', 'Big blast, the turret flies off, rubble smoulders.']],
    rules: ['Rules OFF = the same shot with no kick, flash, shake or freeze. Flip it and compare.', 'Damage tints the tower darker, then smoke, then fire.', 'Under 35% health: a tapping hammer badge and red ring beg for repair.'],
  };
}

// =====================================================================================
// 2. CATAPULT: wind-up, release snap, high arc with landing telegraph, crater
// =====================================================================================
{
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const cat = await inst('catapult_blue_full.gltf'); cat.scale.setScalar(2.4); cat.position.set(-3.6, 0, 0); g.add(cat);
  const arm = node(cat, 'catapult_arm_blue_full'); const rock = await load('projectile_catapult.gltf');
  const foes = [await mkEnemy(3.2, -3.4), await mkEnemy(4.9, -0.7), await mkEnemy(2.8, 2.9), await mkEnemy(5.6, 2.2)];
  foes.forEach((e) => { e.c.wrap.rotation.y = -Math.PI / 2; e.face = -Math.PI / 2; g.add(e.c.wrap); });
  const aSp = new Spring(70, 9, 0), wheels = [node(cat, 'catapult_axle_front_blue_full'), node(cat, 'catapult_axle_rear_blue_full')];
  // the whole machine swings round to face its target and stops dead (critically damped, no wobble)
  const FWD = 0, yawC = new Spring(24, 2 * Math.sqrt(24)); let shud = 0, nextI = 0;
  onTick((dt) => {
    if (!g.visible) return; arm.rotation.x = aSp.step(dt); cat.rotation.y = yawC.step(dt) + FWD;
    shud *= Math.exp(-dt * 12); cat.position.set(-3.6 + Math.sin(S.time * 90) * shud, 0, Math.cos(S.time * 77) * shud);
  });
  let busy = false;
  const launch = async (pick) => {
    if (busy) return; busy = true;
    const alive = foes.filter((e) => !e.dead); const foe = pick || alive[nextI++ % Math.max(1, alive.length)] || foes[0], tgt = foe.pos.clone();
    const to = tgt.clone().sub(cat.position); setStep(0); yawC.to = Math.atan2(to.x, to.z); sfx.creak();
    await until(() => Math.abs(yawC.x - yawC.to) < 0.03 && Math.abs(yawC.v) < 0.1);
    aSp.k = 14; aSp.d = 6; aSp.to = -0.55; setStep(1);    for (let i = 0; i < 3; i++) { await wait(0.28); sfx.creak(); shake(0.06); dust(cat.position.clone().add(V(0.3 * i, 0.1, 0))); }
    const r = rock.scene.clone(true); r.scale.setScalar(4.4); shadowize(r); g.add(r);
    const CUP = V(0, 0.02, -0.55), cup = () => arm.localToWorld(CUP.clone()); r.position.copy(cup()); let holding = true; onTick(() => { if (holding) r.position.copy(cup()); });
    pop(r); await wait(0.35);
    // the landing marker starts now, so the warning is long; the arm then releases when the cup is heading up at the lob angle
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: poolTex, color: hot(0xff3a20, 1.6), transparent: true, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    mark.rotation.x = -Math.PI / 2; mark.position.copy(tgt).setY(0.06); g.add(mark); let a = 0, Tm = 1.4;
    spawn({ update(dt) { a += dt; const k = clamp(a / Tm); mark.scale.setScalar(1.3 - 0.4 * k + Math.sin(a * 18) * 0.03); mark.material.opacity = 0.2 + 0.6 * k; if (Math.random() < 0.4) sparks(tgt.clone().setY(0.1), { n: 1, speed: 1.6, dir: V(0, 1, 0), cone: 0.3, color: 0xff5a30, life: 0.8, grav: -1, size: 0.5 }); if (k >= 1) { g.remove(mark); return false; } return true; } });
    setStep(2); aSp.k = 60; aSp.d = 5; aSp.to = 2.5; sfx.whoosh(); shake(0.3); shud = 0.04;
    let tip; await until(() => { tip = armTip(arm, aSp, CUP); return aSp.x > 0.2 && tip.elev < 0.95; }); holding = false;
    const from = tip.pos; sfx.whiz();
    sparks(from, { n: 10, speed: 7, color: 0xd7b680, mult: 1.5 }); dust(from);
    const tr = trail({ color: 0xff8a30, width: 0.5, life: 0.7 }); setStep(4);
    const fl = lob(r, from, tgt.clone().setY(0.3), { speed: clamp(tip.speed, 14, 30), elev: clamp(tip.elev, 0.7, 1.1),     tr, spin: 0.15, stretch: 0.012 }); Tm = a + fl.T;
    await fl; g.remove(r);
    setStep(5); explosion(tgt.clone(), 1.6); sfx.boom(1.3); scorch(tgt, 2.2, 20);
    ring(tgt.clone(), { r: 5, color: 0xffd9a0, life: 0.8 }); debris(tgt.clone().setY(0.4), { n: 22, speed: 10, size: 0.2, up: 1.4 });
    for (const e of foes) { const d = e.pos.clone().sub(tgt); if (d.length() < 2.8) { e.hp = Math.min(e.hp, 1); hit(e, d, { big: true, dmg: 90, hs: 120 }); } }
    aSp.k = 60; aSp.d = 8; aSp.to = 0; await wait(1.2); setStep(6); busy = false;
  };
  const pop = (o) => { const s = new Spring(300, 12, 0.1), base = o.scale.x; o.userData.pop = s; s.to = 1; let n = 0; spawn({ update(dt) { const k = s.step(dt); if (!o.parent) return false; if (o.userData.pop === s) { o.scale.setScalar(base * clamp(k, 0.1, 1.4)); } return ++n < 40; } }); };
  scenes.catapult = {
    group: g, title: 'Catapult', blurb: 'Wind-up, snap release, a high arc with a red landing marker, then a crater and a crowd getting launched.',
    cam: [[-0.2, 6.4, 13.4], [0.1, 1.0, 0]],
    buttons: [['🪨 Launch at next foe', () => launch(), 'go'], ['♻ Reset foes', resetEnemies]],
    recipeTitle: 'Siege recipe', recipe: [['Aim.', 'The whole machine swings round to face the target and stops dead.'], ['Anticipation.', 'The arm creaks back and the cup loads. Nothing happens for a beat.'], ['Release.', 'The arm whips on a stiff spring, overshoots and rattles.'], ['Telegraph.', 'A red marker tightens on the landing spot so players can dodge or cheer.'], ['Arc.', 'The boulder leaves the cup at the cup\'s own speed and angle, then follows a true arc to the marker.'], ['Impact.', 'Hit-stop, shockwave, crater, flying debris, crowd thrown.'], ['Recover.', 'Arm eases back to rest.']],
    rules: ['The landing marker is gameplay: it tells friends where NOT to stand.', 'Enemies close to the crater get thrown, the rest stagger.'],
  };
}

// =====================================================================================
// 3. REWARD CHEST: wobble, press, snap, light, sparkles, loot, legendary
// =====================================================================================
{
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const CS = 1.05; // chest size (was 1.6: too big); rays, loot and camera scale with it
  const chest = await inst('chest_large.gltf'); chest.scale.setScalar(CS); g.add(chest);
  const lid = node(chest, 'chest_large_lid') || node(chest, 'chest_lid');
  const gems = [await load('Gem_Small.gltf'), await load('Gem_Medium.gltf'), await load('Gem_Large.gltf')], big = await load('Gems_Chest.gltf');
  const rz = new Spring(180, 7), sq = new Spring(300, 10), ls = new Spring(420, 14);
  let glowK = 0, pulseT = 0, tier = 0, loot = [];
  onTick((dt) => {
    if (!g.visible) return; lid.rotation.x = ls.step(dt); const q = sq.step(dt);
    chest.rotation.z = rz.step(dt); chest.scale.set(CS * (1 + q * 0.5), CS * (1 - q), CS * (1 + q * 0.5));
    if (glowK > 0 && S.juice) { shell.visible = tier === 2; shell.material.uniforms.uA.value = 0.7 + Math.sin(S.time * 4) * 0.3; rays.rotation.y += dt * 0.5; rays.visible = glowK > 0; for (const r of rays.children) { r.material.uniforms.uO.value = glowK; r.material.uniforms.uT.value += dt * 0.5; } }
    else { rays.visible = false; shell.visible = false; }
  });
  // rays: a fan of long additive quads rotating slowly (the "light from deep inside")
  const rays = new THREE.Group(); rays.position.y = 0.65; g.add(rays);
  // each shaft is a thin open cone (point at the chest mouth, widening upward) with soft edges, so it reads as volumetric light, not a board
  const rayGeo = new THREE.ConeGeometry(0.34, 2.9, 28, 1, true); rayGeo.rotateX(Math.PI); rayGeo.translate(0, 1.45, 0);
  const rayMats = [];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.ShaderMaterial({
      uniforms: { uC: { value: hot(0xffd070, 2.2) }, uO: { value: 0 }, uT: { value: rand(0, 9) } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
      fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform vec3 uC; uniform float uO,uT;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ float along=1.-vUv.y;
          float edge=pow(abs(dot(vN,vV)),1.6);
          float fade=pow(1.-along,1.4)*smoothstep(0.,0.1,along);
          float shimmer=.65+.55*n(vec2(vUv.x*14.,along*3.-uT));
          float a=edge*fade*shimmer*uO;
          gl_FragColor=vec4(uC*a*0.85,1.); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const r = new THREE.Mesh(rayGeo, m); r.rotation.y = i * 0.7; r.rotation.z = (i % 2 ? 1 : -1) * rand(0.12, 0.5); r.scale.set(rand(0.7, 1.5), rand(0.8, 1.15), rand(0.7, 1.5)); rays.add(r); rayMats.push(m);
  }
  // legendary golden rim: a fresnel shell cloned from the chest meshes
  const shell = (() => {
    const grp = new THREE.Group();
    const fm = new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(0xffb020) }, uA: { value: 1 }, uP: { value: 2.0 }, uM: { value: 3.5 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'uniform vec3 uC; uniform float uA,uP,uM; varying vec3 vN; varying vec3 vV; void main(){ float f=pow(1.-abs(dot(vN,vV)),uP); gl_FragColor=vec4(uC*uM*f*uA,1.); }',
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    chest.traverse((m) => { if (m.isMesh) { const c = new THREE.Mesh(m.geometry, fm); c.position.copy(m.position); c.quaternion.copy(m.quaternion); c.scale.copy(m.scale).multiplyScalar(1.04); c.userData.follow = m; grp.add(c); } });
    grp.userData.fm = fm; return grp;
  })();
  // the shell must follow the chest and lid: parent each copy next to its source
  chest.traverse((m) => { if (m.isMesh) { const c = shell.children.find((x) => x.userData.follow === m); if (c) { shell.remove(c); c.position.set(0, 0, 0); c.quaternion.identity(); c.scale.setScalar(1.045); m.add(c); } } });
  const shellMat = shell.userData.fm; const shellProxy = { visible: false, material: { uniforms: shellMat.uniforms } };
  Object.defineProperty(shell, 'visible', { get() { return shellProxy.visible; }, set(v) { shellProxy.visible = v; chest.traverse((m) => { for (const c of m.children) if (c.material === shellMat) c.visible = v; }); } });
  shell.material = shellProxy.material;

  const palette = [{ c: 0xffe08a, n: 'COMMON', col: '#ffe9a8' }, { c: 0x58a6ff, n: 'RARE', col: '#8cc4ff' }, { c: 0xffb020, n: 'LEGENDARY', col: '#ffc94d' }];
  let busy = false;
  const open = async (t) => {
    if (busy) return; busy = true; tier = t; const P = palette[t], mouth = V(0, 0.72, 0.07);
    loot.forEach((o) => g.remove(o)); loot = [];
    const light = new THREE.PointLight(P.c, 0, 6, 2); light.position.set(0, 0.8, 0); g.add(light);
    const G = [0.3, 0.45, 1][t]; // glow strength per tier: legendary is the only one allowed to dazzle
    rayMats.forEach((m) => m.uniforms.uC.value.copy(hot(P.c, 2.2 * [0.45, 0.6, 1][t])));
    setStep(0); sfx.creak();
    for (let i = 0; i < 5; i++) { const amp = 0.06 + i * 0.025; rz.to = (i % 2 ? 1 : -1) * amp; sfx.thud(); await wait(0.15 - i * 0.015); }
    rz.to = 0; setStep(1); sq.to = 0.2; sq.k = 600; await wait(0.22);
    for (let i = 0; i < 6; i++) { chest.position.x = (i % 2 ? 1 : -1) * 0.015; await wait(0.03); } chest.position.x = 0;
    setStep(2); sq.k = 260; sq.to = 0; sq.x = 0.2; sq.v = -14; ls.to = -2.0; ls.k = 520; sfx.thud(); shake(0.35); hitstop(130);
    setStep(3); glowK = 1; spawn({ update(dt) {     light.intensity = Math.min(26 * G, light.intensity + dt * 80 * G); return glowK > 0; } });
        flash(mouth, { color: P.c, k: 30 * G, life: 0.5, dist: 6 }); dome(mouth, { r: 1.1, color: P.c, life: 0.35, mult: 3 * G }); ring(V(0, 0, 0), { r: 2.1, color: P.c, life: 0.7, mult: Math.max(1, 3 * G) });
    sfx.chime();
    setStep(4);
    for (let i = 0; i < (t === 2 ? 28 : 16); i++) after(i * 0.05, () => { const p = mouth.clone().add(V(rand(-0.35, 0.35), rand(0, 0.35), rand(-0.2, 0.2))); star(p, { size: rand(0.2, 0.45), color: P.c, v: V(rand(-0.3, 0.3), rand(0.8, 1.8), rand(-0.3, 0.3)), life: rand(0.6, 1.2) }); });
    sparks(mouth, { n: 30, speed: 4, color: P.c, mult: 6 * Math.max(0.5, G), grav: -1.5, life: 1.6, bounce: 0 });
    // loot pops out on arcs and lands with a bounce + glint
    const n = [4, 6, 9][t];
    for (let i = 0; i < n; i++) after(0.25 + i * 0.09, () => {
      const src = gems[Math.min(2, Math.floor(rand(0, 3)))].scene.clone(true); src.scale.setScalar(1.5 + rand(0, 0.5)); shadowize(src); src.position.copy(mouth); g.add(src); loot.push(src);
      const v = V(rand(-1.8, 1.8), rand(5, 7.4), rand(0.9, 2.6)), spin = V(rand(-6, 6), rand(-9, 9), 0); let landed = false;
      spawn({ update(dt) {
        if (landed || !src.parent) return false; v.y -= 18 * dt; src.position.addScaledVector(v, dt); src.rotation.x += spin.x * dt; src.rotation.y += spin.y * dt;
        if (src.position.y < 0.14) { src.position.y = 0.14; if (Math.abs(v.y) > 2.2) { v.y *= -0.45; v.x *= 0.6; v.z *= 0.6; sfx.coin(); star(src.position.clone().setY(0.35), { size: 0.4, color: P.c, v: V(0, 0.5, 0), life: 0.5 }); } else { landed = true; src.rotation.set(0.4, rand(0, 6), 0.2); star(src.position.clone().setY(0.4), { size: 0.5, color: 0xffffff, mult: 5, v: V(0, 0.3, 0), life: 0.7 }); } }
        return true;
      } });
    });
    if (t === 2) {
      setStep(5); await wait(0.5);
      const top = big.scene.clone(true); top.scale.setScalar(1.25); shadowize(top); top.position.copy(mouth); g.add(top); loot.push(top);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.62, 9, 32, 1, true), new THREE.ShaderMaterial({
        uniforms: { uC: { value: hot(0xffc040, 2.0) }, uO: { value: 0.55 } },
        vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); vY=position.y/9.+.5; gl_Position=projectionMatrix*mv; }',
        fragmentShader: 'uniform vec3 uC; uniform float uO; varying vec3 vN; varying vec3 vV; varying float vY; void main(){ float f=pow(abs(dot(vN,vV)),1.6); float h=pow(1.-vY,1.8)*smoothstep(0.,.06,vY); gl_FragColor=vec4(uC*f*h*uO,1.); }',
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      beam.position.set(0, 4.5, 0); g.add(beam); loot.push(beam); ring(V(0, 0, 0), { r: 4.2, color: 0xffc040, life: 1.0, mult: 4 }); dome(mouth, { r: 2.4, color: 0xffa000, life: 0.6, mult: 3 }); shake(0.5);
      let a = 0; spawn({ update(dt) { a += dt; top.position.y = lerp(0.72, 2.0, easeOut(clamp(a / 0.9))) + Math.sin(a * 3) * 0.06; top.rotation.y += dt * 2.2; beam.material.uniforms.uO.value = 0.9 - clamp(a / 6) * 0.55; return top.parent != null; } });
      popText(V(0, 3.2, 0), 'LEGENDARY', { color: P.col, size: 1.0 }); sfx.boom(0.6);
      for (let i = 0; i < 24; i++) after(i * 0.08, () => star(V(rand(-1, 1), rand(0.7, 2.7), rand(-1, 1)), { size: rand(0.25, 0.55), color: 0xffe9a8, v: V(0, rand(0.5, 1.3), 0), life: rand(0.7, 1.3) }));
    } else { popText(V(0, 2.3, 0), P.n, { color: P.col, size: 0.8 }); }
    await wait(2.6); glowK = 0; g.remove(light); busy = false;
  };
  const close = () => { if (busy) return; ls.to = 0; glowK = 0; loot.forEach((o) => g.remove(o)); loot = []; sfx.thud(); sq.x = 0.1; };
  scenes.chest = {
    group: g, title: 'Reward chest', blurb: 'Same chest, three levels of juice. Wobble, press, snap, light, sparkles, then loot that really bounces.',
    cam: [[0, 3.6, 8.2], [0, 0.8, 0.3]],
    buttons: [['🎁 Common', () => open(0), 'go'], ['💎 Rare', () => open(1), 'go'], ['👑 Legendary', () => open(2), 'go'], ['↩ Close chest', close]],
    recipeTitle: 'Chest recipe', recipe: [['Wobble.', 'Rocks side to side, faster and faster.'], ['Press.', 'Squashes down and trembles.'], ['Snap.', 'Springs back, lid slams, game freezes for a beat.'], ['Light.', 'Glow from deep inside with slow turning rays.'], ['Sparkles.', 'Stars pop in and sparks keep rising.'], ['Legendary.', 'Golden rim glow and a light beam lift the prize.']],
    rules: ['Loot is real objects: they arc, bounce, glint and rest on the ground.', 'Higher tiers add more stars, more gems and the golden rim.'],
  };
}

// =====================================================================================
// 4. HERO COMBAT: real weapons in the hands, blade-traced swipes, arrow types, spells from the staff tip
// =====================================================================================
{
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const hero = { knight: await char('Knight.glb', 1.75), ranger: await char('Ranger.glb', 1.75), mage: await char('Mage.glb', 1.75) };
  const HOME = { knight: -1.9, ranger: -4.5, mage: -4.0 }, kick = {};
  for (const k in hero) { const h = hero[k]; h.wrap.position.set(HOME[k], 0, 0); h.wrap.rotation.y = Math.PI / 2; h.wrap.visible = k === 'knight'; h.play('Idle_A'); g.add(h.wrap); kick[k] = new Spring(160, 2 * Math.sqrt(160)); }
  onTick((dt) => { if (g.visible) for (const k in hero) hero[k].wrap.position.x = HOME[k] + kick[k].step(dt); });
  const foes = [await mkEnemy(0.2, -1.6), await mkEnemy(1.0, 0.0), await mkEnemy(2.2, 0.05), await mkEnemy(0.5, 1.6)];
  foes.forEach((e) => { e.c.wrap.rotation.y = -Math.PI / 2; e.face = -Math.PI / 2; g.add(e.c.wrap); });

  // real weapons, attached to the hand-slot bones. Every effect below starts from these.
  const W = {
    sword1: await equip(hero.knight, 'sword_1handed.gltf', 'r'), sword2: await equip(hero.knight, 'sword_2handed.gltf', 'r'),
    bow: await equip(hero.ranger, 'bow_withString.gltf', 'l', { rot: [0, 0, Math.PI] }), xbow: await equip(hero.ranger, 'crossbow_2handed.gltf', 'r', { rot: [0, Math.PI / 2, 0] }),
    staff: await equip(hero.mage, 'staff.gltf', 'r'),
  };
  W.sword2.visible = false; W.xbow.visible = false;
  const T = {
    b1: spot(W.sword1, 0, 0.3, 0), t1: spot(W.sword1, 0, 1.41, 0), b2: spot(W.sword2, 0, 0.45, 0), t2: spot(W.sword2, 0, 1.96, 0),
    staff: spot(W.staff, 0, 1.25, 0), muzzle: spot(W.xbow, 0, 0.1, 1.16), rail: spot(W.xbow, 0, 0.2, 0.5),
  };
  globalThis.heroDbg = { hero, W, T, kick, foes };
  const arrowSrc = await load('arrow_bow.gltf'), boltSrc = await load('arrow_crossbow.gltf');
  const ARROW_FLIP = 0;

  const RECIPES = {
    knight: { t: 'Sword recipe', r: [['Wind-up.', 'The hero leans in and lunges; the clip itself is the anticipation.'], ['Trace the blade.', 'We sample the real hilt and tip every frame, so every swing, stab or spin draws its own path.'], ['Mesh, not sprite.', 'The path becomes a ribbon: bright at the edge, fading to nothing at the tail.'], ['Hit.', 'Hit-stop, flash, knock-back. Chops crack the ground, stabs fire a cone, spins send a ring.'], ['Recover.', 'Hero settles back to guard.']] },
    ranger: { t: 'Archery recipe', r: [['Turn and draw.', 'Hero turns to the target. The arrow sits on the string between both hands.'], ['Release.', 'The arrow leaves from the string, the shooter rocks back, the bowstring snaps.'], ['Fly.', 'Each type flies differently: ember trail, frost mist, crackle, or a straight piercing line.'], ['Land.', 'Embed, burn, freeze, explode or chain. A frozen foe shatters on the next hit.'], ['Aftermath.', 'Fire keeps burning, ice stays solid, arrows stay stuck for a moment.']] },
    mage: { t: 'Spell recipe', r: [['Wind-up.', 'The staff draws back and a glow gathers at its tip.'], ['Cast.', 'The spell leaves the tip the moment the staff finishes its forward thrust.'], ['Travel.', 'Lightning snaps instantly. Fire and frost fly as real objects with trails.'], ['Land.', 'Chain, explosion, or a frozen shell with ice spikes.'], ['Settle.', 'Staff lowers, embers drift.']] },
  };
  const useRecipe = (r) => { $('#recipe-h').textContent = r.t; $('#recipe').innerHTML = r.r.map((x, i) => `<li><b>${i + 1}</b><span><em>${x[0]}</em> ${x[1]}</span></li>`).join(''); };
  let busy = false;
  const pick = (k) => { for (const h in hero) hero[h].wrap.visible = h === k; useRecipe(RECIPES[k]); };
  const alive = () => foes.filter((e) => !e.dead);
  const nearest = (h) => alive().sort((a, b) => a.pos.distanceTo(h.wrap.position) - b.pos.distanceTo(h.wrap.position))[0] || foes[1];
  const turnTo = (h, p, dur = 0.18) => new Promise((res) => {
    const y0 = h.wrap.rotation.y; let d = Math.atan2(p.x - h.wrap.position.x, p.z - h.wrap.position.z) - y0; d = Math.atan2(Math.sin(d), Math.cos(d)); let a = 0;
    spawn({ update(dt) { a += dt; h.wrap.rotation.y = y0 + d * easeOut(clamp(a / dur)); if (a >= dur) { res(); return false; } return true; } });
  });
  const dirFrom = (h, e) => e.pos.clone().sub(h.wrap.position).setY(0).normalize();

  // forward cone of light that bursts out of a stab (soft edges, streaks, bright rim at the far end)
  const coneGeo = (() => { const gm = new THREE.ConeGeometry(1, 1, 32, 1, true); gm.translate(0, -0.5, 0); gm.rotateX(-Math.PI / 2); return gm; })();
  const coneBlast = (origin, dir, len = 3.2, color = 0xcfeaff) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { uC: { value: hot(color, 2.4) }, uA: { value: 1 }, uT: { value: 0 } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
      fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform vec3 uC; uniform float uA,uT;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ float along=1.-vUv.y; float edge=pow(abs(dot(vN,vV)),1.1);
          float streak=.5+.9*n(vec2(vUv.x*18.,along*5.-uT*8.));
          float rim=smoothstep(.7,.97,along)*(1.-smoothstep(.97,1.,along));
          float a=edge*(.35*(1.-along)+1.1*rim)*streak*uA;
          gl_FragColor=vec4(uC*a,1.); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const c = new THREE.Mesh(coneGeo, m); c.position.copy(origin); c.lookAt(origin.clone().add(dir)); c.frustumCulled = false; scene.add(c); let a = 0;
    spawn({ update(dt) { a += dt; const k = easeOut(clamp(a / 0.16)); c.scale.set(len * 0.32 * (0.6 + 0.4 * k), len * 0.32 * (0.6 + 0.4 * k), len * k); m.uniforms.uA.value = Math.pow(clamp(1 - a / 0.45), 1.5); m.uniforms.uT.value += dt; if (a > 0.45) { scene.remove(c); return false; } return true; } });
  };

  // ---- sword: every variant plays a real clip; the ribbon follows the real blade ----
  // Timings measured from the real blade tip in each clip. ws = the frame where the strike begins, hit = the frame the blade connects,
  // fast = how much quicker we play the wind-up part (the strike itself always plays at normal speed), rib = ribbon length.
  const SW = {
    slice: { clip: 'Melee_1H_Attack_Slice_Horizontal', ws: 0.17, hit: 0.27, fast: 1.6, color: 0x9fd8ff },
    diag: { clip: 'Melee_1H_Attack_Slice_Diagonal', ws: 0.34, hit: 0.43, fast: 2.2, color: 0xb8f0ff },
    chop: { clip: 'Melee_1H_Attack_Chop', ws: 0.5, hit: 0.6, fast: 1.9, color: 0xffc060 },
    stab: { clip: 'Melee_1H_Attack_Stab', ws: 0.33, hit: 0.42, fast: 2.0, color: 0xffffff },
    slam: { clip: 'Melee_1H_Attack_Jump_Chop', ws: 0.7, hit: 0.82, fast: 1.9, color: 0xffa040 },
    heavy: { clip: 'Melee_2H_Attack_Slice', ws: 0.34, hit: 0.42, fast: 1.1, color: 0xff9a50, two: true },
    spin: { clip: 'Melee_2H_Attack_Spinning', ws: 0, hit: 0.4, fast: 1, rib: 0.67, color: 0xffe08a, two: true },
  };
  globalThis.heroDbg.SW = SW;
  // how far short of the target the hero stands so the blade lands on it: found by measuring the blade tip at the moment of impact
  const REACH = { slice: 1.2, diag: 1.2, chop: 1.15, stab: 1.5, slam: 1.2, heavy: 1.55, spin: 1.5 };
  const setKnight = (x, y, z) => { HOME.knight = x; hero.knight.wrap.position.y = y; hero.knight.wrap.position.z = z; };
  const smooth = (u) => u * u * (3 - 2 * u);
  const retreat = async (k) => {
    const home = V(-1.9, 0, 0), from = k.wrap.position.clone().setX(HOME.knight), d = home.distanceTo(from);
    if (d > 0.15) { k.wrap.rotation.y = Math.atan2(home.x - from.x, home.z - from.z); k.play('Running_A', { fade: 0.1, speed: 1.2 }); await glide(from, home, d / 6, setKnight, { ease: smooth }); }
    setKnight(home.x, 0, home.z); k.wrap.rotation.y = Math.PI / 2; k.play('Idle_A', { fade: 0.15 });
  };
  const melee = async (id, { stay = false } = {}) => {
    if (busy) return; busy = true; pick('knight'); const k = hero.knight, v = SW[id], two = !!v.two;
    W.sword1.visible = !two; W.sword2.visible = two;
    const base = two ? T.b2 : T.b1, tip = two ? T.t2 : T.t1, tg = nearest(k);
    await turnTo(k, tg.pos, 0.14); setStep(0);
    // close the gap first: run in, and for the jump chop leap the last stretch so the landing puts the blade exactly on the target
    const here = () => k.wrap.position.clone().setX(HOME.knight), reach = REACH[id];
    const faceT = () => { const p = here(); k.wrap.rotation.y = Math.atan2(tg.pos.x - p.x, tg.pos.z - p.z); };
    let stand = standPoint(here(), tg.pos, reach), gap = here().distanceTo(stand);
    const leap = id === 'slam' && gap > 0.4;
    if (gap > (leap ? 3.2 : 0.1)) {
      const run = leap ? gap - 3.2 : gap, to = standPoint(here(), stand, leap ? 3.2 : 0);
      k.play('Running_A', { fade: 0.08, speed: 1.2 }); await glide(here(), to, run / 6.5, setKnight, { ease: smooth }); faceT();
      stand = standPoint(here(), tg.pos, reach); gap = here().distanceTo(stand);
    }
    const act = k.play(v.clip, { once: true, fade: 0.04 }), dur = k.dur(v.clip), rs = v.ws / v.fast, rh = rs + (v.hit - v.ws);
    if (leap) glide(here(), stand, rh, setKnight, { arc: clamp(gap * 0.12, 0.1, 0.45), ease: smooth });
    let alive0 = true; spawn({ update() { act.timeScale = act.time < v.ws ? v.fast : act.time > v.hit + 0.1 ? 1.4 : 1; return alive0; } });
    after(rs, () => {
      sweep(() => wpos(base), () => wpos(tip), { color: v.color, k: 1.3, life: 0.3, dur: v.rib || (v.hit - v.ws + 0.08) });
      kick.knight.v += id === 'stab' ? 22 : id === 'spin' ? 0 : 14;
    });
    after(Math.max(0, rs - 0.03), () => sfx.swish()); setStep(1);
    await wait(rh); setStep(3);
    globalThis.heroDbg.lastReach = wpos(tip).distanceTo(tg.pos.clone().setY(wpos(tip).y));

    const tp = wpos(tip), near = alive().filter((e) => e.pos.distanceTo(k.wrap.position) < 3.7), kp = k.wrap.position;
    if (id === 'slice' || id === 'diag') { for (const e of near) { hit(e, dirFrom(k, e), { dmg: 30, color: v.color }); await wait(0.03); } }
    else if (id === 'chop') {
      hit(tg, dirFrom(k, tg), { big: true, dmg: 60, color: v.color, hs: 110 }); const c = tg.pos.clone();
      scorch(c, 1.2, 10); ring(c.clone().setY(0.05), { r: 2.4, color: 0xffc060, life: 0.5 }); debris(c.clone().setY(0.2), { n: 14, speed: 6, size: 0.14, up: 1.2 }); dust(c); shake(0.35);
    } else if (id === 'stab') {
      const d = dirFrom(k, tg); coneBlast(tp, d, 3.6, 0xcfeaff); sparks(tp, { n: 14, speed: 9, dir: d, cone: 0.35, color: 0xffffff, mult: 6 });
      for (const e of alive()) { const rel = e.pos.clone().sub(tp), along = rel.dot(d), side = rel.clone().addScaledVector(d, -along).setY(0).length(); if (along > -0.4 && along < 4.6 && side < 0.8) { hit(e, d, { big: e === tg, dmg: 40, color: 0xffffff }); await wait(0.05); } }
    } else if (id === 'slam') {
      const c = tp.clone().setY(0); shake(0.5); hitstop(90); explosion(c.clone(), 0.8, { color: 0xffa040 }); ring(c.clone().setY(0.05), { r: 5, color: 0xffd9a0, life: 0.7 }); scorch(c, 1.8, 12); debris(c.clone().setY(0.2), { n: 20, speed: 9, size: 0.16, up: 1.4 });
      for (const e of alive()) if (e.pos.distanceTo(c) < 3) hit(e, e.pos.clone().sub(c).setY(0).normalize(), { big: true, dmg: 70, color: 0xffc060 });
    } else if (id === 'heavy') {
      for (const e of near) { hit(e, dirFrom(k, e), { big: true, dmg: 70, color: v.color, hs: 120 }); await wait(0.03); } shake(0.35);
    } else if (id === 'spin') {
      const c = kp.clone().setY(0.08); ring(c, { r: 4.8, color: 0xffe08a, life: 0.7, mult: 3 }); dust(c); sparks(kp.clone().setY(0.6), { n: 18, speed: 8, color: 0xffe08a, mult: 4, life: 0.5 }); shake(0.4);
      for (const e of near) hit(e, dirFrom(k, e), { big: true, dmg: 60, color: 0xffe08a, hs: 100 });
    }
    await wait(Math.max(0.25, (dur - v.hit) / 1.4)); alive0 = false; setStep(4);
    if (stay) k.play('Idle_A', { fade: 0.15 }); else await retreat(k);
    busy = false;
  };
  const combo = async () => { const ids = ['slice', 'diag', 'chop', 'stab', 'spin']; for (const id of ids) { while (busy) await wait(0.1); await melee(id, { stay: id !== ids[ids.length - 1] }); } };

  // ---- arrows ----
  const mkArrow = (src, scale = 0.75) => { const o = new THREE.Group(), m = src.scene.clone(true); ownMats(m); shadowize(m); m.scale.setScalar(scale); m.rotation.y = ARROW_FLIP; o.add(m); g.add(o); return o; };
  const KIND = {
    regular: { c: 0x9fd8ff }, multi: { c: 0xfff0b0 }, flame: { c: 0xff8a30, glow: 0xff6a20 }, freeze: { c: 0x7fd8ff, glow: 0x3a9ae0 },
    pierce: { c: 0xffffff, glow: 0xffffff, thick: true }, explosive: { c: 0xff6a20, glow: 0xff4a10 }, thunder: { c: 0x6ab4ff, glow: 0x58a6ff },
  };
  // where the arrow sits on the string: just ahead of the drawing hand, pointing at the bow hand
  const nockPoint = (h) => { const r = wpos(handBone(h, 'r')), l = wpos(handBone(h, 'l')), d = l.clone().sub(r).normalize(); return { p: r.clone().addScaledVector(d, 0.3), d }; };
  const chestOf = (e) => e.pos.clone().add(V(0, 1.0, 0));
  // arrows never land on the exact same spot: somewhere on the body, a little off-centre
  const hitSpot = (e) => chestOf(e).add(V(rand(-0.3, 0.3), rand(-0.5, 0.45), rand(-0.3, 0.3)));
  const skew = (o) => { o.rotateX(rand(-0.3, 0.3)); o.rotateY(rand(-0.3, 0.3)); o.rotateZ(rand(0, 6.28)); };
  // shots leave level with the bow, so the target point is pulled most of the way toward the launch height
  const aimAt = (p, from) => { p.y = lerp(p.y, from.y, 0.65); return p; };
  const fly = async (o, kind, from, to, dur = 0.42, arcH = 0.35) => {
    const K = KIND[kind], tr = trail({ color: K.c, width: K.thick ? 0.22 : kind === 'multi' ? 0.06 : 0.09, life: 0.35, mult: kind === 'multi' ? 1.6 : 2.6 }); let live = true;
    if (kind === 'flame' || kind === 'explosive') burn(() => o.position.clone(), { dur, size: 0.22, color: K.c });
    if (kind === 'freeze' || kind === 'thunder') {
      let t = 0; spawn({ update(dt) { t -= dt; if (t <= 0) { t = 0.04;
        if (kind === 'freeze') { puff(o.position.clone(), { size: 0.2, grow: 1.6, life: 0.55, color: 0xcff2ff, rise: 0.2, a0: 0.5 }); sparks(o.position, { n: 1, speed: 1.5, color: 0xbfeaff, mult: 6, life: 0.5, grav: 3 }); }
        else lightning(o.position.clone(), o.position.clone().add(V(rand(-0.5, 0.5), rand(-0.4, 0.4), rand(-0.5, 0.5))), { color: K.c, life: 0.1, jag: 0.6, segs: 5, branches: 0, thick: 0.07 }); }
        return live; } });
    }
    sfx.whiz(); await flight(o, from, to, dur, arcH, { tr, stretch: 0.01, snap: 0.6 }); live = false;
  };
  const land = (kind, o, e, to) => {
    // an arrow rides on its target (so it never hangs in mid-air) and vanishes at once if the target dies
    const d = V(1, 0, 0), stick = () => { after(0.03, () => { if (e.dead || !e.c.wrap.parent) return o.removeFromParent(); { skew(o); e.c.wrap.attach(o); } }); after(2.5, () => o.removeFromParent()); after(0.4, () => { if (e.dead) o.removeFromParent(); }); };
    if (kind === 'regular') { hit(e, d, { dmg: 22 }); stick(); }
    else if (kind === 'multi') { hit(e, d, { dmg: 14, soft: true }); stick(); }
    else if (kind === 'flame') {
      hit(e, d, { dmg: 28, color: 0xff9a40 }); burn(() => e.pos.clone().add(V(0, e.h * 0.5, 0)), { dur: 2.4, size: 0.5 });
      for (let i = 1; i <= 3; i++) after(0.7 * i, () => { if (!e.dead) { popText(e.pos.clone().add(V(0, e.h + 0.3, 0)), String(4 + i), { color: '#ff8a3d', size: 0.5 }); setEmissive(e.c.wrap, 0xff5a10, 0.7); after(0.12, () => setEmissive(e.c.wrap, 0, 0)); } });
      stick();
    } else if (kind === 'freeze') { if (e.frozen) hit(e, d, { dmg: 40 }); else { freezeEnemy(e, 4.5); iceSpikes(e.pos.clone(), { n: 7, r: 1.0, h: 0.9 }); } g.remove(o); }
    else if (kind === 'explosive') {
      g.remove(o); explosion(to.clone().setY(0.3), 1.0); ring(to.clone().setY(0.05), { r: 3.6, color: 0xffc070, life: 0.6 }); scorch(to.clone().setY(0), 1.4, 10);
      for (const x of alive()) if (x.pos.distanceTo(to) < 2.4) hit(x, x.pos.clone().sub(to).setY(0).normalize(), { big: true, dmg: 50, color: 0xffa040 });
    } else if (kind === 'thunder') {
      hit(e, d, { dmg: 26, color: 0x8cc8ff }); let from = to; g.remove(o);
      for (const x of alive().filter((y) => y !== e && y.pos.distanceTo(e.pos) < 4.2)) { const p = chestOf(x); lightning(from, p, { color: 0x58a6ff }); sfx.zap(); flash(p, { color: 0x6ab4ff, k: 14, life: 0.2, dist: 5 }); hit(x, d, { dmg: 18, color: 0x8cc8ff }); from = p; }
    }
  };
  const volley = async (kind) => {
    if (busy) return; busy = true; pick('ranger'); const h = hero.ranger; W.bow.visible = true; W.xbow.visible = false;
    const tg = nearest(h); await turnTo(h, kind === 'pierce' ? V(6, 0, foes[1].pos.z) : tg.pos, 0.2); setStep(0);
    h.play('Ranged_Bow_Draw', { once: true, fade: 0.08 }); sfx.creak();
    // a multi-shot loads one arrow per shot, one after another, fanned on the string
    const N = kind === 'multi' ? 5 : 1, quiver = [mkArrow(arrowSrc)], o = quiver[0]; let nocked = true, lt = 0;
    for (let i = 1; i < N; i++) { const a = mkArrow(arrowSrc); a.visible = false; quiver.push(a); } quiver.forEach((a) => arrowStyle(a, kind));
    spawn({ update(dt) { if (!nocked) return false; lt += dt; const n = nockPoint(h), side = V(-n.d.z, 0, n.d.x).normalize();
      quiver.forEach((a, i) => { if (!a.visible && lt > 0.08 + i * 0.1) { a.visible = true; sfx.twang?.(); sparks(a.position, { n: 4, speed: 2, color: 0xfff0b0, mult: 4, life: 0.25 }); } const s = i - (N - 1) / 2; a.position.copy(n.p).addScaledVector(side, s * 0.06).addScaledVector(V(0, 1, 0), Math.abs(s) * -0.02); a.lookAt(a.position.clone().add(n.d).addScaledVector(side, s * 0.1)); });
      return true; } });
    await wait(Math.min(h.dur('Ranged_Bow_Draw') * 0.95, 0.9)); setStep(1);
    const n0 = nockPoint(h); nocked = false;
    h.play('Ranged_Bow_Release', { once: true, fade: 0.04 }); kick.ranger.v -= 10; sfx.shot(); sfx.twang();
    flash(n0.p, { color: KIND[kind].c, k: 10, life: 0.12, dist: 4 }); sparks(n0.p, { n: 10, speed: 7, dir: V(1, 0, 0), cone: 0.5, color: KIND[kind].c }); shake(0.1); setStep(2);
    if (kind === 'multi') {
      const list = alive().length ? alive() : foes, shots = quiver;
      await Promise.all(shots.map(async (a, i) => {
        const st = a.position.clone(), e = list[i % list.length], end = aimAt(hitSpot(e), st); await wait(i * 0.04);
        await fly(a, 'multi', st, end, shotT(st, end, SPEED.bow * (0.92 + i * 0.03)), 0.05 + 0.02 * i); setStep(3); land('multi', a, e, end);
      }));
    } else if (kind === 'pierce') {
      const lineZ = foes[1].pos.z, end = V(6.5, n0.p.y, lineZ), dur = shotT(n0.p, end, SPEED.bow * 1.3); setStep(2);
      for (const e of alive()) if (Math.abs(e.pos.z - lineZ) < 0.7) after(dur * (e.pos.x - n0.p.x) / (end.x - n0.p.x), () => { hit(e, V(1, 0, 0), { big: true, dmg: 45, color: 0xffffff, hs: 90 }); ring(chestOf(e), { r: 1.6, color: 0xffffff, life: 0.3 }); });
      await fly(o, 'pierce', n0.p, end, dur, 0.01); setStep(3); after(1.5, () => g.remove(o));
    } else {
      const e = tg, end = aimAt(hitSpot(e), n0.p); await fly(o, kind, n0.p, end, shotT(n0.p, end, SPEED.bow), 0.05); setStep(3); land(kind, o, e, end);
    }
    setStep(4); await wait(0.6); h.play('Idle_A', { fade: 0.15 }); busy = false;
  };
  const crossbow = async () => {
    if (busy) return; busy = true; pick('ranger'); const h = hero.ranger; W.bow.visible = false; W.xbow.visible = true;
    await turnTo(h, nearest(h).pos, 0.2); setStep(0); h.play('Ranged_2H_Aiming', { fade: 0.12 }); sfx.creak(); await wait(0.45); setStep(1);
    for (let i = 0; i < 3; i++) {
      const e = alive()[i % Math.max(1, alive().length)] || foes[1]; h.play('Ranged_2H_Shoot', { once: true, speed: 1.6, fade: 0.03 });
      // the bolt rests in the crossbow's groove and leaves from there, so its trail starts at the weapon
      const b = mkArrow(boltSrc, 0.9); let loaded = true; spawn({ update() { if (!loaded) return false; const r = wpos(T.rail); b.position.copy(r); b.lookAt(wpos(T.muzzle)); return true; } });
      await wait(0.06); loaded = false; const from = b.position.clone(), end = aimAt(hitSpot(e), from), mz = wpos(T.muzzle);
      sfx.bolt(); kick.ranger.v -= 12; shake(0.14); flash(mz, { color: 0xffd9a0, k: 12, life: 0.1, dist: 4 }); sparks(mz, { n: 8, speed: 8, dir: V(1, 0, 0), cone: 0.4, color: 0xffd27a });
      puff(mz.clone(), { size: 0.3, grow: 2, life: 0.6, color: 0x9a9a9a, rise: 0.4, a0: 0.4 });
      fly(b, 'regular', from, end, shotT(from, end, SPEED.xbow), 0.01).then(() => { setStep(3); hit(e, V(1, 0, 0), { big: i === 2, dmg: 20 }); after(0.03, () => { if (e.dead || !e.c.wrap.parent) b.removeFromParent(); else { skew(b); e.c.wrap.attach(b); } }); after(2, () => b.removeFromParent()); });
      await wait(0.28);
    }
    setStep(4); await wait(0.6); h.play('Idle_A', { fade: 0.15 }); busy = false;
  };

  // ---- spells: always from the staff tip ----
  const charge = (col, dur) => {
    let a = 0; const dir = nearest(hero.mage).pos.clone().sub(hero.mage.wrap.position).setY(0).normalize();
    const face = dir.clone().multiplyScalar(0.5).add(V(0.25, 0.15, 1)).normalize();
    sigil(() => wpos(T.staff).add(dir.clone().multiplyScalar(0.3)), { r: 0.7, color: col, dir: face, life: dur + 0.15, mult: 1.3 });
    sigil(() => hero.mage.wrap.position.clone().setY(0.04), { r: 1.3, color: col, life: dur + 0.4, mult: 1.6, spin: -1.2 });
    spawn({ update(dt) { a += dt; const p = wpos(T.staff); sparks(p, { n: 2, speed: 2.5, color: col, mult: 2.5, life: 0.35, grav: -1 }); return a < dur; } }); flash(wpos(T.staff), { color: col, k: 2.5, life: dur, dist: 5 });
  };
  // the spell leaves when the staff finishes its forward thrust, and travels as fast as that thrust was (scaled up), so cast and flight match
  const CASTSPD = 0.7;
  const release = (dir) => new Promise((res) => {
    let t = 0, peak = 0, prev = wpos(T.staff);
    spawn({ update(dt) { t += dt; const p = wpos(T.staff), vf = p.clone().sub(prev).dot(dir) / Math.max(dt, 1e-3); prev = p; if (t < 0.12) return true; peak = Math.max(peak, vf);
      if ((peak > 2 && vf < peak * 0.55) || t > 1) { res({ speed: clamp(Math.max(peak, 3) * 5, 16, 36) }); return false; } return true; } });
  });
  const cast = async (col, fn) => {
    if (busy) return; busy = true; pick('mage'); const h = hero.mage; W.staff.visible = true;
    await turnTo(h, nearest(h).pos, 0.2); setStep(0); h.play('Ranged_Magic_Shoot', { once: true, fade: 0.15, speed: CASTSPD }); sfx.creak(); charge(col, 0.34 / CASTSPD); const rel = await release(nearest(h).pos.clone().sub(h.wrap.position).setY(0).normalize()); setStep(1); await fn(h, rel); setStep(4); await wait(0.5); h.play('Idle_A', { fade: 0.2 }); busy = false;
  };
  const zap = () => cast(0x58a6ff, async () => {
    let from = wpos(T.staff); setStep(2);
    for (const e of (alive().length ? alive() : foes)) {
      const to = chestOf(e); sfx.zap(); lightning(from, to, { color: 0x58a6ff }); setStep(3);
      flash(to, { color: 0x6ab4ff, k: 18, life: 0.2, dist: 5 }); sparks(to, { n: 14, speed: 7, color: 0x8cc8ff, mult: 6 }); dome(to, { r: 0.9, color: 0x6ab4ff, life: 0.2, mult: 4, power: 1.3 });
      await wait(0.04); hit(e, V(1, 0, 0), { dmg: 35, color: 0x8cc8ff, big: e.hp === 1 }); from = to; await wait(0.11);
    }
  });
  const orb = (color, r = 0.22) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: hot(color, 3), toneMapped: false })); g.add(m); return m; };
  const fireball = () => cast(0xff8a30, async (h, rel) => {
    const e = nearest(hero.mage), from = wpos(T.staff), end = chestOf(e), b = flameBolt(0xff6a10, 0.42); g.add(b); b.position.copy(from); setStep(2);
    const tr = fireTrail({ size: 0.4 }); sfx.fire(); flash(from, { color: 0xff8a30, k: 14, life: 0.15, dist: 5 });
    await flight(b, from, end, shotT(from, end, rel.speed, 0.12), 0.03, { tr }); g.remove(b); setStep(3);
    explosion(end.clone().setY(0.3), 1.2); ring(e.pos.clone().setY(0.05), { r: 4, color: 0xffc070, life: 0.6 }); scorch(e.pos.clone(), 1.5, 12); sfx.boom(0.9);
    for (const x of alive()) if (x.pos.distanceTo(e.pos) < 2.6) hit(x, x.pos.clone().sub(e.pos).setY(0).normalize(), { big: true, dmg: 55, color: 0xffa040 });
  });
  const frost = () => cast(0x7fd8ff, async (h, rel) => {
    const e = nearest(hero.mage), from = wpos(T.staff),     end = chestOf(e), b = iceBolt(0.36); g.add(b); b.position.copy(from); setStep(2);
    const tr = iceTrail({ size: 0.3 }); let live = true; sfx.ice();
        spawn({ update(dt) { iceBoltSpin(b, dt); return live; } });
    await flight(b, from, end, shotT(from, end, rel.speed, 0.12), 0.03, { tr }); live = false; g.remove(b); setStep(3);
    for (const x of alive().filter((y) => y.pos.distanceTo(e.pos) < 1.9)) freezeEnemy(x, 5);
    iceSpikes(e.pos.clone(), { n: 10, r: 1.4, h: 1.1 }); shake(0.25);
  });

  const spikes = () => cast(0x7fd8ff, async (h, rel) => {
    const e = nearest(hero.mage), from = wpos(T.staff).setY(0), to = e.pos.clone(); setStep(2);
    let victims = [];
    await iceLane(from, to, { size: 1, width: 1.8, speed: rel.speed,
      onFinale: () => { setStep(3); victims = alive().filter((y) => y.pos.distanceTo(to) < 2.2); victims.forEach((x) => freezeEnemy(x, 6)); },
      onShatter: () => setStep(4) });
  });

  const reset = () => { resetEnemies(); };
  scenes.hero = {
    group: g, title: 'Hero attacks', blurb: 'Real weapons in real hands. Every swipe, arrow and spell starts at the weapon, never from above.',
    cam: [[-1.3, 3.2, 9.4], [-1.2, 1.1, 0]],
    buttons: [
      ['— Sword (knight) —', null],
      ['↔ Horizontal slice', () => melee('slice'), 'go'], ['↗ Diagonal slash', () => melee('diag'), 'go'], ['⤵ Overhead chop', () => melee('chop'), 'go'],
      ['🗡 Stab + cone', () => melee('stab'), 'go'], ['🦘 Jump slam', () => melee('slam'), 'go'], ['⚔ Heavy 2-hand', () => melee('heavy'), 'go'], ['🌀 Full spin', () => melee('spin'), 'go'], ['🔁 Combo', combo],
      ['— Bow (ranger) —', null],
      ['🏹 Regular', () => volley('regular'), 'go'], ['🎯 Multi-shot', () => volley('multi'), 'go'], ['🔥 Flame', () => volley('flame'), 'go'], ['🧊 Freezing', () => volley('freeze'), 'go'],
      ['➡ Piercing', () => volley('pierce'), 'go'], ['💥 Explosive', () => volley('explosive'), 'go'], ['⚡ Thunder', () => volley('thunder'), 'go'], ['🔫 Crossbow burst', crossbow, 'go'],
      ['— Staff (mage) —', null],
      ['⚡ Chain lightning', zap, 'go'], ['☄ Fireball', fireball, 'go'], ['❄ Frost bolt', frost, 'go'], ['🧊 Ice spike lane', spikes, 'go'],
      ['♻ Reset foes', reset],
    ],
    recipeTitle: RECIPES.knight.t, recipe: RECIPES.knight.r,
    rules: ['Effects start at the weapon: blade, string or staff tip.', 'Hit-stop on every hit, longer on the kill.', 'Frozen foes shatter on the next hit. Try Freezing, then Thunder.'],
  };
}

// =====================================================================================
// 5. PORTALS: spawn, caster charm, caster pause
// =====================================================================================
let portalMat; // one shared portal look (Portals and Horde scenes both build theirs from this)
{
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const gate = await inst('arch_gate.gltf'); gate.scale.setScalar(1.15); gate.position.set(0, 0, -2.6); g.add(gate);
  const dl = node(gate, 'arch_gate_left'), dr = node(gate, 'arch_gate_right'); const dlx = dl.position.x, drx = dr.position.x; dl.position.x = dlx * 1.9; dr.position.x = drx * 1.9;
  portalMat = () => new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uK: { value: 0 }, uA: { value: new THREE.Color(0xff3a2a) }, uB: { value: new THREE.Color(0xffa040) }, uSpin: { value: 1 }, uReveal: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 vUv; uniform float uT,uSpin,uK,uReveal; uniform vec3 uA,uB;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
      void main(){ vec2 p=vUv*2.-1.; float r=length(p); if(r>1.) discard;
        float t=uT*uSpin, sw=(1.-r)*3.2+t*.5; float cs=cos(sw), sn=sin(sw); vec2 rp=mat2(cs,-sn,sn,cs)*p;
        vec2 q=vec2(fbm(rp*2.2+t*.12), fbm(rp*2.2+5.2-t*.15)); float f=fbm(rp*2.+2.6*q);
        float body=1.-smoothstep(.45,.98,r+(f-.5)*.55);
        float ridge=clamp(1.-abs(2.*fbm(rp*3.4+vec2(t*.9,-t*.7))-1.),0.,1.); float arcs=pow(ridge,16.)*smoothstep(.0,.35,r)*body;
        float hole=smoothstep(.0,.5,r);
        vec3 col=mix(uA*.6,uB,smoothstep(.25,.8,f))*(.05+pow(clamp(f,0.,1.),2.2)*1.5)*hole*body + uB*arcs*2.2 + vec3(1.)*arcs*.5 + uA*pow(clamp(1.-r,0.,1.),4.)*.25;
        // NaN-safe (pow bases clamped, output clamped): one NaN pixel is smeared over the screen by the bloom
        gl_FragColor=vec4(clamp(col*(1.+uK*.6),0.,64.)*uReveal,1.); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const mat = portalMat();
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 3.7), mat); disc.position.set(0, 2.3, -2.6); g.add(disc);
  const pl = new THREE.PointLight(0xff4020, 12, 9, 2); pl.position.set(0, 2.2, -1.8); g.add(pl);
  const witch = await char('Witch.glb', 1.75); witch.wrap.position.set(-3.2, 0, 1.6); witch.wrap.rotation.y = Math.atan2(3.2, -4.2); witch.play('Idle_A'); g.add(witch.wrap);
  const wstaff = await equip(witch, 'druid_staff.gltf', 'r'); const wtip = spot(wstaff, 0, 1.3, 0);
  // floating icon that telegraphs what the gate is doing: a heart when charmed, pause bars when paused
  const heartShape = new THREE.Shape(); heartShape.moveTo(0, -0.55); heartShape.bezierCurveTo(-0.15, -0.4, -0.7, -0.1, -0.7, 0.25); heartShape.bezierCurveTo(-0.7, 0.6, -0.3, 0.72, 0, 0.4); heartShape.bezierCurveTo(0.3, 0.72, 0.7, 0.6, 0.7, 0.25); heartShape.bezierCurveTo(0.7, -0.1, 0.15, -0.4, 0, -0.55);
  const heartGeo = new THREE.ExtrudeGeometry(heartShape, { depth: 0.28, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.08, bevelSegments: 4, curveSegments: 18 }); heartGeo.center();
  const iconMat = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.5, roughness: 0.25, metalness: 0.1 });
  const heart = new THREE.Mesh(heartGeo, iconMat(0xff4fb8)), pauseG = new THREE.Group();
  for (const sx of [-0.26, 0.26]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.95, 0.28), iconMat(0x5ec8ff)); b.position.x = sx; pauseG.add(b); }
  const gateTop = new THREE.Box3().setFromObject(gate).max.y, iconY = gateTop + 1.0; // the icon floats clear above the keystone
  const icon = new THREE.Group(); icon.position.set(0, iconY, -2.6); icon.add(heart, pauseG); icon.visible = false; g.add(icon);
  const iconSp = new Spring(120, 9, 0); let iconOn = '';
  const showIcon = (m) => { iconOn = m; heart.visible = m === 'charm'; pauseG.visible = m === 'pause'; iconSp.to = m ? 1 : 0; if (m) { iconSp.x = 0.2; iconSp.v = 8; icon.visible = true; } };
  const iconTick = (dt) => {
    const s = iconSp.step(dt); icon.scale.setScalar(Math.max(0.001, s) * 1.15); if (!iconOn && s < 0.02) icon.visible = false;
    if (!icon.visible) return; icon.position.y = iconY + Math.sin(S.time * 2.2) * 0.12; icon.rotation.y = Math.sin(S.time * 1.3) * 0.5;
    if (iconOn === 'charm') heart.scale.setScalar(1 + Math.max(0, Math.sin(S.time * 6)) ** 3 * 0.16);
    if (S.juice && Math.random() < dt * 14) sparks(icon.position.clone().add(V(rand(-0.4, 0.4), rand(-0.4, 0.4), 0.2)), { n: 1, speed: 0.9, dir: V(0, 1, 0), cone: 0.5, color: iconOn === 'charm' ? 0xff8ad8 : 0x9fe0ff, mult: 5, life: 1.0, grav: -0.8, size: 0.6 });
  };
  let mode = 'hostile', spawnT = 0, frozen = 0; const mobs = [];
  const colors = { hostile: [0xff3a2a, 0xffa040, 0xff4020], charm: [0xd030ff, 0xff80d0, 0xd040ff], pause: [0x1466e0, 0x58b8ff, 0x40b0ff] };
  const cA = new THREE.Color(0xff3a2a), cB = new THREE.Color(0xffa040), cL = new THREE.Color(0xff4020);
  const files = ['Skeleton_Warrior.glb', 'Skeleton_Minion.glb', 'Skeleton_Rogue.glb'];
  const spawnMob = async () => {
    const f = files[Math.floor(rand(0, files.length))], c = await char(f, 1.35); const m = { c, x: rand(-0.6, 0.6), z: -2.4, mode, a: 0, sp: new Spring(260, 11, 0.5) };
    c.wrap.position.set(m.x, 0, m.z); g.add(c.wrap); c.play('Walking_A') || c.play('Walking_B'); mobs.push(m);
    flash(V(0, 1.4, -2.2), { color: colors[mode][2], k: 14, life: 0.25, dist: 6 }); ring(V(0, 0, -2.2), { r: 2, color: colors[mode][1], life: 0.5 }); sparks(V(0, 1.2, -2.3), { n: 10, speed: 5, color: colors[mode][1], mult: 5 });
    if (mode === 'charm') { m.shell = true; setEmissive(c.wrap, 0xff40c0, 0.6); }
  };
  onTick((dt, real) => {
    if (!g.visible) return;
    mat.uniforms.uT.value += dt; const tgt = colors[mode];
    mat.uniforms.uA.value.lerp(cA.set(tgt[0]), Math.min(1, real * 4)); mat.uniforms.uB.value.lerp(cB.set(tgt[1]), Math.min(1, real * 4)); pl.color.lerp(cL.set(tgt[2]), Math.min(1, real * 4));
    mat.uniforms.uSpin.value = lerp(mat.uniforms.uSpin.value, mode === 'pause' ? 0.05 : 1, Math.min(1, real * 5));
    iconTick(dt);
    if (S.juice && Math.random() < dt * (mode === 'pause' ? 2 : 9)) { const a = rand(0, 6.28), rr = rand(0.9, 1.7); puff(V(Math.cos(a) * rr, 2.3 + Math.sin(a) * rr, -2.5), { size: rand(0.5, 0.9), grow: 1.8, life: rand(0.9, 1.5), color: colors[mode][0], rise: 0.25, a0: 0.2 }); if (Math.random() < 0.5) sparks(V(Math.cos(a) * rr, 2.3 + Math.sin(a) * rr, -2.4), { n: 1, speed: 1.2, color: colors[mode][1], mult: 5, life: 0.9, grav: -1 }); }
    spawnT -= dt; if (mode !== 'pause' && spawnT <= 0 && mobs.length < 7) { spawnT = 1.5; spawnMob(); }
    for (let i = mobs.length - 1; i >= 0; i--) {
      const m = mobs[i]; if (m.frozen) continue; m.a += dt; const dir = m.mode === 'charm' ? -1 : 1;
      m.z += dt * 1.2; m.x += (m.mode === 'charm' ? -1 : 0.25) * dt * 1.1 * (dir < 0 ? 1.6 : 1);
      m.c.wrap.position.set(m.x, 0, m.z); m.c.wrap.rotation.y = m.mode === 'charm' ? Math.atan2(-1, 0.6) : 0;
      const sq = m.sp.step(dt); m.c.wrap.scale.set(1 + (1 - sq) * 0.2, 1 + (sq - 1) * 0.6 + 0, 1 + (1 - sq) * 0.2);
      if (m.mode === 'charm' && Math.random() < dt * 5) star(V(m.x, 1.8, m.z), { size: 0.3, color: 0xff80d0, v: V(0, 1, 0), life: 0.8 });
      if (m.z > 4.5 || m.x < -6) { g.remove(m.c.wrap); mobs.splice(i, 1); }
    }
  });
  const staff = () => wpos(wtip);
  const casting = async (col) => {
    setStep(0); playAny(witch, ['Ranged_Magic_Raise', 'Ranged_Magic_Spellcasting'], { once: true, speed: 1 });
    await wait(S.juice ? 0.35 : 0.1);
    const t = staff(); flash(t, { color: col, k: 9, life: 0.6, dist: 5 }); sigil(() => staff().add(V(0, 0, -0.3)), { r: 0.8, color: col, dir: V(0, 0.15, -1), life: 0.8, mult: 3 }); sparks(t, { n: 14, speed: 2.5, color: col, mult: 5, life: 0.6 });
    await wait(S.juice ? 0.4 : 0.1);
  };
  const freezeMob = (m) => {
    if (m.frozen) return; m.frozen = true; m.c.mixer.timeScale = 0; setEmissive(m.c.wrap, 0x3a9ae0, 0.7);
    m.ice = iceCoat(m.c, 1.4);
    frostPatch(V(m.x, 0, m.z), 1.2, 7); sparks(V(m.x, 0.8, m.z), { n: 10, speed: 3.5, color: 0xbfeaff, mult: 6, life: 0.6, grav: 3 });
  };
  const thawMob = (m) => {
    if (!m.frozen) return; m.frozen = false; m.c.mixer.timeScale = 1; setEmissive(m.c.wrap, 0, 0);
    if (m.ice) { m.ice.remove(); m.ice = null; iceShatter(V(m.x, 0.7, m.z), 0.7); }
  };
  const charm = async () => {
    if (mode === 'charm') return; if (mode === 'pause') mobs.forEach(thawMob); await casting(0xd030ff); setStep(1);
    for (let i = 0; i < 3; i++) { sfx.zap(); lightning(staff(), V(0, 2.3, -2.4), { color: 0xd040ff, jag: 0.6 }); await wait(0.22); }
    setStep(2); mode = 'charm'; showIcon('charm'); sfx.charm(); shake(0.4); hitstop(80); ring(V(0, 0, -2.2), { r: 6, color: 0xff80ff, life: 0.9, mult: 4 }); flash(V(0, 2.3, -2.4), { color: 0xd030ff, k: 20, life: 0.4, dist: 8 });
    for (let i = 0; i < 16; i++) star(V(rand(-1.5, 1.5), rand(1, 3.4), -2.4), { size: rand(0.3, 0.6), color: 0xff90e0, v: V(0, rand(0.8, 1.6), 0.4), life: rand(0.8, 1.3) });
    popText(V(0, iconY + 1.1, -2.4), 'CHARMED', { color: '#ff9be8', size: 0.9 }); after(8, () => { if (mode === 'charm') release(); });
  };
  const pause = async () => {
    if (mode === 'pause') return; await casting(0x30a0ff); setStep(1); sfx.zap(); lightning(staff(), V(0, 2.3, -2.4), { color: 0x7fd0ff, jag: 0.3 });
    await wait(0.25); setStep(2); mode = 'pause'; showIcon('pause'); sfx.rumble(); shake(0.3); hitstop(60); ring(V(0, 0, -2.2), { r: 6, color: 0x8fe0ff, life: 0.9, mult: 4 }); flash(V(0, 2.3, -2.4), { color: 0x4fb0ff, k: 20, life: 0.4, dist: 8 });
    sfx.ice(); iceSpikes(V(0, 0, -2.4), { n: 12, r: 2.0, h: 1.3 }); frostPatch(V(0, 0, -2.2), 2.6, 7); mobs.forEach(freezeMob);
    popText(V(0, iconY + 1.1, -2.4), 'PAUSED', { color: '#9fe0ff', size: 0.9 }); after(6, () => { if (mode === 'pause') release(); });
  };
  const release = () => { const was = mode; mode = 'hostile'; showIcon(''); ring(V(0, 0, -2.2), { r: 5, color: 0xff6040, life: 0.7 }); sfx.boom(0.5); shake(0.3); if (was === 'pause') { mobs.forEach(thawMob); iceShatter(V(0, 1.2, -2.4), 1.6); } popText(V(0, 4.2, -2.4), 'BACK ON', { color: '#ff9a7a', size: 0.7 }); };
  // witch calls up allied skeletons: rune circle on the ground, they claw out of the dirt, charge the gate, then crumble
  let summoning = false;
  const summon = async () => {
    if (summoning) return; summoning = true; const GC = 0x40e890, cx = -0.4, cz = 1.7;
    await casting(GC); setStep(1);
    playAny(witch, ['Ranged_Magic_Summon', 'Ranged_Magic_Spellcasting'], { once: true });
    await wait(0.3); sfx.rumble(); shake(0.25);
    lightning(staff(), V(cx, 0.3, cz), { color: GC, jag: 0.4 });
    sigil(() => V(cx, 0.5, cz), { r: 1.1, color: GC, life: 3, mult: 2 });
    ring(V(cx, 0.05, cz), { r: 3.2, color: GC, life: 0.8, mult: 3 }); flash(V(cx, 0.5, cz), { color: GC, k: 12, life: 0.6, dist: 6 });
    await wait(0.6); setStep(2);
    const army = [];
    for (const [dx, dz] of [[-1.1, 0.3], [0.1, -0.8], [1.0, 0.4], [-0.3, 0.9]]) {
      const c = await char('Skeleton_Minion.glb', 1.15); await equip(c, army.length % 2 ? 'Skeleton_Mace.gltf' : 'Skeleton_Axe.gltf', 'r');
      const p = V(cx + dx, 0, cz + dz); c.wrap.position.copy(p); c.wrap.rotation.y = Math.PI; g.add(c.wrap); setEmissive(c.wrap, 0x30ff90, 0.4);
      c.play('Spawn_Ground', { once: true, fade: 0.02 }); army.push({ c, p }); sfx.thud(); shake(0.15);
      debris(p, { n: 10, speed: 3.5, colors: [0x6b4a2a, 0x4f8f3a], size: 0.1, life: 1.6, up: 1.4 }); puff(p.clone().setY(0.1), { size: 0.5, grow: 2.2, life: 0.9, color: 0x7a6a50, rise: 0.4, a0: 0.35 });
      ring(p.clone().setY(0.05), { r: 1.3, color: GC, life: 0.45, mult: 3 }); flash(p.clone().setY(0.6), { color: GC, k: 9, life: 0.2, dist: 4 }); star(p.clone().setY(1.3), { size: 0.35, color: 0xb0ffd8, v: V(0, 1.2, 0), life: 0.8 });
      await wait(0.32);
    }
    setStep(3); await wait(0.5);
    for (const a of army) { a.c.play('Running_A', { speed: 0.8, fade: 0.1 }); a.z = a.p.z; a.t = 0; }
    await new Promise((res) => {
      let t = 0; spawn({ update(dt) {
        t += dt;
        for (const a of army) {
          if (a.z > -1.2) { a.z -= dt * 3.4; a.c.wrap.position.z = a.z; if (a.z <= -1.2) a.c.play('Melee_1H_Attack_Chop', { speed: 1, fade: 0.08 }); }
          else if (t % 0.8 < dt) sparks(V(a.p.x, 1, -1.9), { n: 4, speed: 3, color: 0x9fffc8, mult: 4, life: 0.35 });
        }
        if (t > 5) { res(); return false; } return true;
      } });
    });
    for (const a of army) { const q = a.c.wrap.position.clone(); a.c.play('Death_A', { once: true, fade: 0.05 }); sparks(q.clone().setY(0.8), { n: 14, speed: 4, color: 0x9fffc8, mult: 5, life: 0.8, grav: -2 }); puff(q.clone().setY(0.4), { size: 0.5, grow: 2, life: 0.8, color: 0x9fe8c0, a0: 0.3 });
      after(1.4, () => { let s = 0; spawn({ update(dt) { s += dt; a.c.wrap.position.y = -s * 1.6; if (s > 0.7) { g.remove(a.c.wrap); return false; } return true; } }); }); }
    summoning = false;
  };
  scenes.portal = {
    group: g, title: 'Portals and casters', blurb: 'The gate churns out mobs. A witch can charm it so its mobs fight for you, or freeze it for a few seconds.',
    cam: [[-1.0, 4.6, 13.2], [-0.9, 2.5, -0.2]],
    buttons: [['💜 Charm the portal', charm, 'go'], ['🧊 Pause the portal', pause, 'go'], ['🧙 Summon minions', summon, 'go'], ['↩ Back to hostile', release]],
    recipeTitle: 'Caster recipe', recipe: [['Raise.', 'Staff lifts, a glow builds before anything fires.'], ['Tether.', 'Three lightning pulses lash the portal.'], ['Flip.', 'Colour, spin and runes change; mobs get a rim glow and walk the other way.'], ['Hold.', 'The effect lasts 6 to 8 seconds, then snaps back with a shockwave.']],
    rules: ['Colour tells the story at a glance: red hostile, pink charmed, blue paused.', 'Charmed mobs trail pink stars so allies are never confused with enemies.'],
  };
}

// =====================================================================================
// 6. HORDE: spawn recipe, lane variety, speed variety, weapons, mass-spawn stress test
// =====================================================================================
{
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const GZ = -5.2, BZ = 4.3;
  const gate = await inst('arch_gate.gltf'); gate.scale.setScalar(1.7); gate.position.set(0, 0, GZ); g.add(gate);
  const dl = node(gate, 'arch_gate_left'), dr = node(gate, 'arch_gate_right'); dl.position.x *= 1.9; dr.position.x *= 1.9;
  const gmat = portalMat();
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6), gmat); disc.position.set(0, 3.4, GZ); g.add(disc);
  const gl = new THREE.PointLight(0xff4020, 10, 12, 2); gl.position.set(0, 2.6, GZ + 1.2); g.add(gl);
  const bld = await inst('building_townhall_blue.gltf'); bld.position.set(0, 0, BZ + 1.7); g.add(bld);
  const bs = new Spring(260, 16, 0);

  // each type has its own weapon(s) fixed in the hands and its own speed range
  const TYPES = [
    { f: 'Skeleton_Warrior.glb', h: 1.3, w: [['Skeleton_Blade.gltf', 'r'], ['Skeleton_Shield_Small_A.gltf', 'l']], sp: [1.2, 1.7] },
    { f: 'Skeleton_Rogue.glb', h: 1.2, w: [['Skeleton_Dagger.gltf', 'r'], ['Skeleton_Dagger.gltf', 'l']], sp: [2.0, 2.7] },
    { f: 'Skeleton_Minion.glb', h: 1.15, w: [['Skeleton_Axe.gltf', 'r']], sp: [1.4, 2.0] },
    { f: 'Skeleton_Minion.glb', h: 1.2, w: [['Skeleton_Mace.gltf', 'r'], ['Skeleton_Shield_Small_B.gltf', 'l']], sp: [1.1, 1.5] },
    { f: 'Skeleton_Mage.glb', h: 1.25, w: [['Skeleton_Staff.gltf', 'r']], sp: [0.9, 1.25], caster: true },
  ];
  const pool = TYPES.map(() => []);
  const mobs = []; let pending = 0, spawned = 0, reached = 0, mode = null, cap = 0, acc = 0, sfxT = 0;
  const stat = document.createElement('div');
  stat.style.cssText = 'position:absolute;left:12px;top:12px;font:700 12px ui-monospace,monospace;color:#fff;background:#0009;padding:6px 10px;border-radius:10px;display:none;pointer-events:none';
  stage.appendChild(stat);

  const makeMob = async (ti) => {
    const T = TYPES[ti], c = await char(T.f, T.h); const tip = [];
    for (const [file, side] of T.w) { const w = await equip(c, file, side); if (T.caster) tip.push(w); }
    c.wrap.visible = false; g.add(c.wrap);
    return { c, ti, T, tip: tip[0] ? spot(tip[0], 0, 1.1, 0) : null, sp: 0 };
  };
  const dirt = [0x6b4a2a, 0x4f8f3a, 0x8a6a3a];
  const bolt = (m) => {
    const from = wpos(m.tip), end = V(m.x * 0.6, 2.2, BZ + 1.2), b = flameBolt(0xb040ff, 0.34); g.add(b); b.position.copy(from);
    const tr = trail({ color: 0xc060ff, width: 0.25, life: 0.4 });
    flight(b, from, end, shotT(from, end, 22, 0.2), 0.05, { tr }).then(() => { g.remove(b); flash(end, { color: 0xc060ff, k: 14, life: 0.2, dist: 5 }); sparks(end, { n: 12, speed: 5, color: 0xd080ff, mult: 5 }); bs.v += 0.8; });
  };
  const spawnMob = async (loud) => {
    if (mobs.length + pending >= (cap || 400)) return; pending++;
    const ti = Math.random() < 0.18 ? 4 : Math.floor(rand(0, 4)); let m = pool[ti].pop(); if (!m) m = await makeMob(ti); pending--;
    if (!g.visible) { pool[ti].push(m); return; }
    const T = m.T, sx = rand(-2.3, 2.3), sz = GZ + rand(1.0, 1.7);
    Object.assign(m, {
      x: sx, z: sz, sx, sz, tx: rand(-2.6, 2.6), age: 0, state: 'wait', delay: loud ? 0.55 : rand(0.15, 0.5), speed: rand(...T.sp),
      amp: rand(0.25, 1.3), freq: rand(1.5, 4.5), phase: rand(0, 6.28), yaw: 0, hitT: 0, hits: 0, castAt: T.caster ? rand(0.4, 0.65) : 2, cast: 0, die: 0,
    });
    m.c.wrap.visible = false; m.c.wrap.position.set(sx, -1.4, sz); m.c.wrap.scale.setScalar(1); m.c.wrap.rotation.y = 0; m.c.mixer.timeScale = 1;
    mobs.push(m); spawned++;
    // 1. telegraph: a rune opens on the ground and the gate flares
    if (loud || Math.random() < 0.3) sigil(() => V(sx, 0.05, sz), { r: 0.7, color: 0xff4a28, life: m.delay + 0.5, mult: 2, spin: 3 });
    gmat.uniforms.uK.value = 1; gl.intensity = 16;
    if (loud && S.sound) sfx.rumble();
  };
  const emerge = (m, loud) => {
    const p = V(m.x, 0.05, m.z), c = m.c; c.wrap.visible = true; m.state = 'rise';
    const sh = mobs.length < 90; c.wrap.traverse((o) => { if (o.isMesh) o.castShadow = sh; });
    m.rise = Math.min(1.1, c.dur('Spawn_Ground') || 0.6); c.play('Spawn_Ground', { once: true, fade: 0.02 });
    m.run = m.speed > 2.1 ? 'Running_A' : ['Walking_A', 'Walking_B', 'Walking_C'][Math.floor(rand(0, 3))];
    debris(p, { n: loud ? 12 : 4, speed: 3.5, colors: dirt, size: 0.1, life: 1.6, up: 1.4 });
    puff(p, { size: 0.5, grow: 2.2, life: 0.9, color: 0x7a6a50, rise: 0.4, a0: 0.35 });
    if (loud) { ring(p, { r: 1.5, color: 0xff7a40, life: 0.45, mult: 3 }); flash(V(m.x, 0.6, m.z), { color: 0xff6a30, k: 10, life: 0.2, dist: 4 }); sparks(V(m.x, 0.4, m.z), { n: 10, speed: 4, color: 0xffa060, mult: 4 }); sfx.thud(); }
  };
  const recycle = (m) => { m.state = 'idle'; m.c.wrap.visible = false; const i = mobs.indexOf(m); if (i >= 0) mobs.splice(i, 1); pool[m.ti].push(m); };

  onTick((dt, real) => {
    if (!g.visible) { stat.style.display = 'none'; return; }
    stat.style.display = 'block'; gmat.uniforms.uT.value += dt; gmat.uniforms.uK.value = Math.max(0, gmat.uniforms.uK.value - real * 2.5); gl.intensity = lerp(gl.intensity, 10, Math.min(1, real * 4));
    if (S.juice && Math.random() < dt * 9) { const a = rand(0, 6.28), rr = rand(1.4, 2.5); puff(V(Math.cos(a) * rr, 3.4 + Math.sin(a) * rr, GZ + 0.1), { size: rand(0.7, 1.3), grow: 1.8, life: rand(0.9, 1.5), color: 0xff3a2a, rise: 0.25, a0: 0.2 }); if (Math.random() < 0.5) sparks(V(Math.cos(a) * rr, 3.4 + Math.sin(a) * rr, GZ + 0.2), { n: 1, speed: 1.2, color: 0xffa040, mult: 5, life: 0.9, grav: -1 }); }
    if (mode) { acc += dt * cap / 9; while (acc >= 1) { acc--; spawnMob(false); } }
    const b = bs.step(dt); bld.scale.set(1 + b * 0.02, 1 - b * 0.03, 1 + b * 0.02);
    for (let i = mobs.length - 1; i >= 0; i--) {
      const m = mobs[i]; m.age += dt;
      if (m.state === 'wait') { if (m.age > m.delay) { m.age = 0; emerge(m, m.delay > 0.5); } continue; }
      if (m.state === 'rise') {
        const k = easeOut(clamp(m.age / 0.25)); m.c.wrap.position.y = -0.7 * (1 - k);
        if (m.age > m.rise) { m.state = 'run'; m.age = 0; m.c.wrap.position.y = 0; m.c.play(m.run, { speed: m.speed / (m.run.startsWith('Run') ? 3.2 : 1.35), fade: 0.15 }); } continue;
      }
      if (m.state === 'run') {
        if (m.cast > 0) { m.cast -= dt; if (m.cast <= 0) { m.c.play('Walking_A', { speed: m.speed / 1.35 }); } else continue; }
        const f = clamp((m.z - m.sz) / (BZ - m.sz));
        if (m.T.caster && m.castAt < f && m.cast === 0 && m.hits === 0) {
          m.hits = 1; m.cast = 1.1; m.c.play('Ranged_Magic_Shoot', { once: true, fade: 0.08 });
          sigil(() => V(m.x, 0.05, m.z), { r: 0.9, color: 0xb040ff, life: 1.1, mult: 1.8, spin: -2 });
          after(0.3, () => { if (m.state === 'run') bolt(m); }); continue;
        }
        const v = m.speed * (0.25 + 0.75 * easeOut(clamp(m.age / 0.6)));
        const nz = m.z + v * dt, nf = clamp((nz - m.sz) / (BZ - m.sz));
        const nx = m.sx + (m.tx - m.sx) * nf + Math.sin(m.phase + nf * m.freq * 3.14) * m.amp * Math.sin(Math.PI * nf);
        const yaw = Math.atan2(nx - m.x, nz - m.z); m.yaw += (((yaw - m.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 9);
        m.x = nx; m.z = nz; m.c.wrap.position.set(nx, 0, nz); m.c.wrap.rotation.y = m.yaw;
        if (nz >= BZ) { m.state = 'hit'; m.age = 0; m.c.wrap.rotation.y = Math.atan2(-m.x * 0.3, 1); m.c.play(clips.Melee_1H_Attack_Chop ? 'Melee_1H_Attack_Chop' : 'Idle_A', { speed: 0.9 + Math.random() * 0.4, fade: 0.08 }); m.die = rand(1.6, 3.2); m.hitT = rand(0.2, 0.5); reached++; }
        continue;
      }
      if (m.state === 'hit') {
        m.hitT -= dt; if (m.hitT <= 0) { m.hitT = rand(0.7, 1.1); sparks(V(m.x, 1, BZ + 0.9), { n: 5, speed: 3, color: 0xffd090, mult: 4, life: 0.4 }); bs.v += 0.35; if (S.sound && sfxT <= 0) { sfx.thud(); sfxT = 0.15; } }
        if (m.age > m.die) { m.state = 'dead'; m.age = 0; m.c.play(Math.random() > 0.5 ? 'Death_A' : 'Death_B', { once: true, fade: 0.05 }); debris(V(m.x, 0.6, m.z), { n: 5, speed: 3, colors: [0xdad2bd, 0xb8b09a], size: 0.09, life: 1.6 }); puff(V(m.x, 0.3, m.z), { size: 0.5, grow: 2, life: 0.7, color: 0xb5ad98, a0: 0.3 }); }
        continue;
      }
      if (m.state === 'dead' && m.age > 1.3) { m.c.wrap.position.y = -(m.age - 1.3) * 1.6; if (m.age > 2.0) recycle(m); }
    }
    sfxT -= dt;
    stat.textContent = `Alive ${mobs.filter((x) => x.state !== 'wait').length}  ·  Spawned ${spawned}  ·  Reached base ${reached}`;
  });

  const wave = async (n, gap, loud) => { for (let i = 0; i < n; i++) { spawnMob(loud); await wait(gap + rand(0, gap)); } };
  const stress = (n) => { cap = n; mode = 'stress'; acc = 0; setStep(3); };
  const stopAll = () => { mode = null; cap = 0; };
  scenes.horde = {
    group: g, title: 'Horde and spawns', blurb: 'Mobs rise out of runes at the gate, each with its own speed, weapon and wandering route. Then flood it.',
    cam: [[0, 11.5, 15.5], [0, 0, 1.4]],
    enter: () => { stopAll(); },
    buttons: [
      ['— Spawn recipe —', null],
      ['👹 One mob (watch it rise)', () => spawnMob(true), 'go'], ['🌊 Wave of 12', () => wave(12, 0.25, true), 'go'],
      ['— Flood it (the full tests are in Crowd tests) —', null],
      ['🔥 Stress 60', () => stress(60)], ['🌋 Stress 150', () => stress(150)], ['☠ Stress 300', () => stress(300)], ['⏹ Stop spawning', stopAll],
      ['📊 Open the crowd budget →', () => show('stress')],
      ['🧹 Clear all', () => { stopAll(); [...mobs].forEach(recycle); }],
    ],
    recipeTitle: 'Spawn recipe', recipe: [['Telegraph.', 'A rune burns open on the ground and the gate flares.'], ['Rise.', 'The mob claws up out of the dirt with soil and dust.'], ['Set off.', 'Speeds up from a slow first step, each on its own wandering route.'], ['Arrive.', 'Takes a few swings at the base, then collapses and sinks.']],
    rules: ['Every mob rolls its own speed, weapon and wobble, so the flood never moves in lock-step.', 'Casters stop partway to throw a shaped fire bolt at the base.', 'The counter shows how many are alive and how many reached the base.'],
  };
}

// =====================================================================================
// 7. BUILD AND GROW: construction, tier upgrades, hero level-up
// =====================================================================================
{
  const g = new THREE.Group(); scene.add(g); g.visible = false; renderer.localClippingEnabled = true;
  const TIERS = ['building_tower_cannon_blue.gltf', 'building_tower_cannon_green.gltf', 'building_tower_cannon_red.gltf'], models = [];
  for (const f of TIERS) { const o = await inst(f); o.visible = false; g.add(o); models.push(o); }
  const scaf = await inst('building_scaffolding.gltf'); scaf.visible = false; g.add(scaf);
  const H = new THREE.Box3().setFromObject(models[0]).getSize(V()).y, SH = new THREE.Box3().setFromObject(scaf).getSize(V()).y;
  const below = new THREE.Plane(V(0, -1, 0), 0), above = new THREE.Plane(V(0, 1, 0), 0); // below hides everything over the line, above hides everything under it
  const clip = (o, pl) => o.traverse((m) => { if (m.material) for (const k of [].concat(m.material)) { k.clippingPlanes = pl ? [pl] : null; k.needsUpdate = true; } });
  // white-blue "teleport in" light: a streaky sleeve of light sweeps up the building (revealing it as it goes), with a soft glow pool on the ground
  const bsz = new THREE.Box3().setFromObject(models[0]).getSize(V()), R = Math.max(bsz.x, bsz.z) * 0.55 + 0.1;
  const eng = await char('Engineer.glb', 1.6); eng.wrap.position.set(2.0, 0, 1.2); eng.wrap.rotation.y = Math.atan2(-2.0, -1.2); eng.play('Idle_A'); g.add(eng.wrap);
  const hammer = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, metalness: 0.8, roughness: 0.35 }), wood = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 0.8 });
  const hd = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.5, 8), wood); hd.position.y = 0.2; hammer.add(hd);
  const hh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.11, 0.11), steel); hh.position.y = 0.47; hammer.add(hh); hammer.traverse((m) => { m.castShadow = true; });
  handBone(eng, 'r').add(hammer);
  const knight = await char('Knight.glb', 1.75); knight.wrap.position.set(-2.5, 0, 1.4); knight.play('Idle_A'); g.add(knight.wrap); await equip(knight, 'sword_1handed.gltf', 'r');
  let tier = -1, busy = false, lvl = 1;
  const state = { y: 0 }; onTick(() => { below.constant = state.y; above.constant = -state.y; });
  const tween = (obj, key, to, dur) => new Promise((res) => { const from = obj[key]; let a = 0; spawn({ update(dt) { a += dt; obj[key] = lerp(from, to, easeOut(clamp(a / dur))); if (a >= dur) { res(); return false; } return true; } }); });
  const dust = (p, n = 6) => { debris(p, { n, speed: 3, colors: [0x8a7a5a, 0x6b4a2a], size: 0.09, life: 1.4, up: 1.2 }); puff(p.clone().setY(0.1), { size: 0.45, grow: 2.2, life: 0.8, color: 0x8a7e66, rise: 0.4, a0: 0.3 }); };
  const swing = async (cb) => { eng.play('Hammering', { once: true, fade: 0.06 }); await wait(0.42); cb(); await wait(0.5); };
  const tap = () => { sfx.thud(); shake(0.15); sparks(V(0, 0.9, 0.9), { n: 12, speed: 4, color: 0xd6efff, mult: 5, life: 0.5 }); dust(V(0, 0.1, 1.0), 4); };
  let wakeId = 0;
  // a freshly built cannon looks around: turns, lifts and lowers its aim, then settles
  const wake = async (m) => {
    const col = ['blue', 'green', 'red'][models.indexOf(m)], tu = node(m, 'cannon_turret_' + col), ba = node(m, 'cannon_' + col); if (!tu || !ba) return;
    const my = ++wakeId, yaw = new Spring(14, 2 * Math.sqrt(14)), el = new Spring(20, 2 * Math.sqrt(20)); yaw.x = tu.rotation.y; el.x = ba.rotation.x;
    spawn({ update(dt) { if (my !== wakeId) return false; tu.rotation.y = yaw.step(dt); ba.rotation.x = el.step(dt); return true; } });
    for (const [y, e] of [[0.8, -0.28], [-0.7, 0.04], [0.3, -0.16], [0, -0.06]]) { if (my !== wakeId) return; yaw.to = y; el.to = e; sfx.creak(); await wait(0.75); }
  };
  const clearAll = () => { wakeId++; models.forEach((m, i) => { m.visible = false; clip(m, null); setEmissive(m, 0, 0); const c = ['blue', 'green', 'red'][i], tu = node(m, 'cannon_turret_' + c), ba = node(m, 'cannon_' + c); if (tu) tu.rotation.y = 0; if (ba) ba.rotation.x = 0; }); scaf.visible = false; tier = -1; };
  const afterglow = (o) => { const e = { v: 0.45 }; setEmissive(o, BLUE, e.v); spawn({ update(dt) { e.v -= dt * 0.8; setEmissive(o, BLUE, Math.max(0, e.v)); return e.v > 0; } }); };
  const build = async () => {
    if (busy) return; busy = true; clearAll(); state.y = 0.01; setStep(0);
    poolGlow(V(0, 0, 0), 3.4, 1.8, 0.5); ring(V(0, 0.05, 0), { r: 3, color: BLUE, life: 0.7, mult: 2 }); sfx.creak();
    eng.play('Interact', { once: true }); await wait(1.0); setStep(1);
    // the frame grows out of the ground in three stages, a tap and a puff of dust at each one
    scaf.visible = true; scaf.position.y = 0; clip(scaf, below); state.y = 0.01;
    for (let k = 1; k <= 3; k++) {
      sfx.creak(); const grow = tween(state, 'y', SH * 1.03 * k / 3, 0.55); eng.play('Hammering', { once: true, fade: 0.06 }); await grow;
      sfx.thud(); shake(0.12 + k * 0.05); ring(V(0, 0.05, 0), { r: 2.2 + k * 0.4, color: 0xc8b890, life: 0.5, mult: 1.5 }); dust(V(0, 0.2, 0), 6); await wait(0.22);
    }
    clip(scaf, null); await swing(tap); setStep(2);
    models[0].visible = true; clip(models[0], below); tier = 0; sfx.ice();
    await glowRise(V(0, 0, 0), R, H, 1.2, (y) => { state.y = y; });
    setStep(3); clip(models[0], null); clip(scaf, null); afterglow(models[0]);
    tween(scaf.position, 'y', -2.4, 0.9).then(() => { scaf.visible = false; scaf.position.y = 0; });
    sfx.boom(0.5); shake(0.4); hitstop(70); ring(V(0, 0.08, 0), { r: 4.2, color: BLUE, life: 0.7, mult: 1.6 }); flash(V(0, 1.5, 0), { color: BLUE, k: 14, life: 0.35, dist: 7 }); sparks(V(0, 1.4, 0), { n: 30, speed: 7, color: 0xd6efff, mult: 5 });
    popText(V(0, H + 0.9, 0), 'BUILT', { color: '#bfe6ff', size: 0.8 }); eng.play('Idle_A'); wake(models[0]); await wait(0.8); busy = false;
  };
  const upgrade = async () => {
    if (busy) return; if (tier < 0) return build(); if (tier >= 2) { popText(V(0, H + 0.9, 0), 'MAX TIER', { color: '#bfe6ff', size: 0.7 }); return; }
    busy = true; setStep(0); const o = models[tier], n = models[tier + 1], col = [0x7fe08a, 0xff7a5a][tier];
    poolGlow(V(0, 0, 0), 3.4, 1.4, 0.5); ring(V(0, 0.05, 0), { r: 3.4, color: BLUE, life: 0.7, mult: 2 }); sfx.creak(); eng.play('Interact', { once: true }); await wait(0.9); setStep(1);
    n.visible = true; state.y = 0.01; clip(n, below); clip(o, above); setStep(2); sfx.ice();
    await glowRise(V(0, 0, 0), R, H, 1.1, (y) => { state.y = y; });
    o.visible = false; clip(o, null); clip(n, null); afterglow(n); tier++; eng.play('Idle_A');
    setStep(3); sfx.boom(0.5); shake(0.4); hitstop(70); ring(V(0, 0.08, 0), { r: 4.4, color: col, life: 0.7, mult: 3 }); flash(V(0, 1.5, 0), { color: col, k: 14, life: 0.35, dist: 7 }); sparks(V(0, 1.4, 0), { n: 28, speed: 7, color: col, mult: 5 });
    for (let i = 0; i <= tier; i++) star(V((i - tier / 2) * 0.55, H + 0.8, 0), { size: 0.55, color: 0xeaf6ff, mult: 5, life: 1.4, v: V(0, 0.5, 0) });
    popText(V(0, H + 1.5, 0), 'TIER ' + (tier + 1), { color: '#bfe6ff', size: 0.8 }); wake(n); await wait(0.8); busy = false;
  };
  const levelUp = async () => {
    if (busy) return; busy = true; const k = knight, p = k.wrap.position.clone(); lvl++; setStep(0);
    playAny(k, ['Cheering', 'Use_Item', 'Interact'], { once: true }); sfx.creak(); sfx.ice();
    await glowRise(p, 0.7, 2.1, 1.1, null, 1.3); setStep(1);
    sfx.boom(0.4); shake(0.3); hitstop(80); ring(p.clone().setY(0.08), { r: 3.8, color: BLUE, life: 0.7, mult: 3 }); ring(p.clone().setY(0.1), { r: 2.2, color: 0xeaf6ff, life: 0.5, mult: 3 });
    flash(p.clone().setY(1.2), { color: BLUE, k: 12, life: 0.3, dist: 6 }); sparks(p.clone().setY(1), { n: 28, speed: 7, color: 0xd6efff, mult: 5 });
    for (let i = 0; i < 5; i++) star(p.clone().add(V(rand(-0.8, 0.8), rand(1.8, 2.6), rand(-0.5, 0.5))), { size: 0.5, color: 0xeaf6ff, mult: 5, life: 1.4, v: V(0, rand(0.5, 1.1), 0) });
    setStep(2); const s0 = k.wrap.scale.x; setEmissive(k.wrap, BLUE, 0.7); tween(k.wrap.scale, 'x', s0 * 1.06, 0.5); tween(k.wrap.scale, 'y', s0 * 1.06, 0.5); tween(k.wrap.scale, 'z', s0 * 1.06, 0.5);
    popText(p.clone().setY(2.9), 'LEVEL ' + lvl, { color: '#bfe6ff', size: 0.9 });
    const e = { v: 0.7 }; spawn({ update(dt) { e.v -= dt * 0.45; setEmissive(k.wrap, BLUE, Math.max(0, e.v)); return e.v > 0; } });
    await wait(1.2); k.play('Idle_A', { fade: 0.2 }); busy = false;
  };
  const reset = () => { clearAll(); busy = false; lvl = 1; knight.wrap.scale.setScalar(1); setEmissive(knight.wrap, 0, 0); };
  scenes.build = {
    group: g, title: 'Build and level up', blurb: 'Scaffolds grow up from the ground, then a white-blue light sweeps from the ground to the roof and the building teleports into place. Upgrades and hero level-ups use the same light.',
    cam: [[-0.4, 4.0, 8.0], [-0.4, 1.3, 0.8]],
    enter: () => { reset(); },
    buttons: [['🏗 Build a tower', build, 'go'], ['⬆ Upgrade the tier', upgrade, 'go'], ['⭐ Hero level up', levelUp, 'go'], ['♻ Reset', reset]],
    recipeTitle: 'Build recipe', recipe: [['Mark.', 'A soft pool of blue light glows on the cleared ground.'], ['Frame.', 'Scaffolding grows up out of the ground in three stages, with a tap and dust at each.'], ['Hammer.', 'The engineer taps the frame twice.'], ['Teleport in.', 'A white-blue light sweeps up from the ground and the building appears behind it, then glows and settles.']],
    rules: ['Nothing pops in: the building is revealed from the ground up by a real sweep of light.', 'Upgrades sweep the same light over the old model, so you see the swap happen.', 'Level-up: the same light rises around the hero, then one ring and a short glow.'],
  };
}

// ---------- global controls ----------
const PLAY = !!window.__PLAY; // play.html runs the game only; the Lab scenes are skipped
if (!PLAY) {
{ const mod = await import('./fx-towers.js'); await mod.default({ scenes, setStep, wait, until, flight, shotT, SPEED, mkEnemy, hit, enemies, resetEnemies, throwBody, dust, freezeEnemy, goCam, cannonShot }); }
{ const mod = await import('./fx-bars.js'); await mod.default({ scenes, setStep, wait, mkEnemy, hit, enemies, goCam }); }
{ const mod = await import('./fx-ends.js'); await mod.default({ scenes, setStep, wait, until, mkEnemy, hit, enemies, resetEnemies, goCam }); }
{ const mod = await import('./fx-boss.js'); await mod.default({ scenes, setStep, wait, until, flight, shotT, SPEED, mkEnemy, hit, enemies, resetEnemies, goCam }); }
{ const mod = await import('./fx-roster.js'); await mod.default({ scenes, setStep, wait, goCam }); }
{ const mod = await import('./fx-mega.js'); await mod.default({ scenes, setStep, wait, goCam }); }
{ const mod = await import('./fx-overlord.js'); await mod.default({ scenes, setStep, wait, goCam }); }
{ const mod = await import('./fx-abilities.js'); await mod.default({ scenes, setStep, wait, flight, shotT, mkEnemy, hit, resetEnemies, goCam }); }
}
{ const mod = await import('../client/fx-world.js'); await mod.default({ scenes, setStep, wait, goCam, portalMat }); }
if (!PLAY) { const mod = await import('./fx-moments.js'); await mod.default({ scenes, wait, goCam, mkEnemy, hit, portalMat }); }
const tabs = $('#tabs');
const addTab = (ic, lb, id, title) => { const b = document.createElement('button'); b.className = 'tab'; b.dataset.id = id; b.title = title; b.innerHTML = `<span class="ic">${ic}</span><span class="lb">${lb}</span>`; b.onclick = () => show(id); tabs.appendChild(b); };
const addHead = (t) => { const h = document.createElement('div'); h.className = 'grp-h'; h.textContent = t; tabs.appendChild(h); };
for (const [head, items] of FAMILIES) {
  addHead(head);
  for (const [ic, lb, views] of items) { const ok = views.filter((v) => scenes[v[0]]); if (ok.length) addTab(ic, lb, ok[0][0], ok.map((v) => v[1]).join(' · ')); }
}
const loose = Object.keys(scenes).filter((id) => !familyOf(id));
if (loose.length) { addHead('More'); for (const id of loose) addTab('•', scenes[id].title, id, scenes[id].title); }
const order = FAMILIES.flatMap(([, items]) => items.flatMap((it) => it[2].map((v) => v[0]))).filter((id) => scenes[id]).concat(loose);
const stepScene = (d) => { const i = order.indexOf(cur && Object.keys(scenes).find((k) => scenes[k] === cur)); show(order[(i + d + order.length) % order.length]); };
const setJuice = (on) => { S.juice = on; const b = $('#juice'); b.textContent = on ? '✨ Rules ON' : '🧊 Rules OFF'; b.classList.toggle('off', !on); };
$('#juice').onclick = () => { unlockAudio(); setJuice(!S.juice); };
$('#snd').onclick = () => { S.sound = !S.sound; try { localStorage.setItem('sfxOn', JSON.stringify(S.sound)); } catch {} $('#snd').textContent = S.sound ? '🔊 Sound on' : '🔇 Sound off'; if (S.sound) unlockAudio(); };
$('#slow').onclick = () => { S.slow = S.slow === 1 ? 0.25 : 1; $('#slow').textContent = S.slow === 1 ? '⏱ Normal speed' : '🐌 Slow-mo ¼'; };
setJuice(true);
const start = PLAY ? 'world' : location.hash.slice(1);
show(scenes[start] ? start : 'tower');
if (!PLAY && !window.__building) window.fxBusy?.(null);
if (PLAY) { const iv = setInterval(() => { if (window.__combat?.leader && !window.__building) { clearInterval(iv); window.__playReady?.(); } }, 60); }
window.fxlab = { S, scenes, show, step: stepScene, enemies, clips: Object.keys(clips), bloom, sun, renderer, scene, camera, controls, freezeEnemy };
document.documentElement.dataset.ready = '1';
