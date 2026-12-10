// Boss, loot and extract: a golem claws out of the ground, three phases, it falls, the chest rises, one hero carries the core to the extraction light.
import {
  THREE, S, rand, clamp, lerp, easeOut, V, scene, onTick, spawn, after, sparks, ring, flash, puff, debris, star, scorch, sfx, shake, hitstop, dome,
  load, inst, char, equip, setEmissive, spot, wpos, lightning, popText, poolGlow, poolTex, trail, ownMats, shadowize, handBone, hot, node, stage, camera, Spring, standPoint, glide,
} from '../client/fx-core.js';
import { lightFan, lightColumn, titleCard, hud, slowmo, lootGem } from '../client/fx-kit.js';
import { earthReady, spike, tremble, blob, wedge, eruptCone, eruptField } from '../client/fx-earth.js';

export default async function boss(ctx) {
  await earthReady;
  const { scenes, setStep, wait, flight, shotT, SPEED, mkEnemy, hit, resetEnemies } = ctx;
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const tween = (dur, fn) => new Promise((res) => { let a = 0; spawn({ update(dt) { a += dt; const k = clamp(a / dur); fn(k); if (k >= 1) { res(); return false; } return true; } }); });
  const ZONE = V(0, 0, 3.4);

  // ---- heroes (they face the boss, who stands at -z)
  const homes = [V(-2.6, 0, -1.2), V(-1.6, 0, 3.0), V(1.4, 0, 3.4), V(3.4, 0, 3.0)];
  const mk = async (file, h, i) => { const c = await char(file, h); c.wrap.position.copy(homes[i]); c.wrap.rotation.y = Math.PI; c.play('Idle_A'); g.add(c.wrap); return c; };
  const H = [await mk('Knight.glb', 1.75, 0), await mk('Ranger.glb', 1.7, 1), await mk('Mage.glb', 1.7, 2), await mk('Rogue.glb', 1.65, 3)];
  await equip(H[0], 'sword_1handed.gltf', 'r'); await equip(H[1], 'bow_withString.gltf', 'l', { rot: [0, 0, Math.PI] });
  const staff = await equip(H[2], 'staff.gltf', 'r'), tip = spot(staff, 0, 1.3, 0);
  const arrowSrc = await load('arrow_bow.gltf'), daggerSrc = await load('Skeleton_Dagger.gltf');
  const mkProp = (src, s) => { const o = new THREE.Group(), m = src.scene.clone(true); ownMats(m); shadowize(m); m.scale.setScalar(s); o.add(m); g.add(o); return o; };
  const heroHome = () => H.forEach((c, i) => { c.wrap.position.copy(homes[i]); c.wrap.rotation.set(0, Math.PI, 0); c.play('Idle_A', { fade: 0.1 }); });
  // the arrow rests on the string, just ahead of the drawing hand, and leaves from exactly there
  const nock = (c) => { const r = wpos(handBone(c, 'r')), l = wpos(handBone(c, 'l')); return r.clone().addScaledVector(l.clone().sub(r).normalize(), 0.3); };

  // ---- the boss
  const B = await mkEnemy(0, -3.6, 0, 'Skeleton_Golem.glb', 4.6, 15); g.add(B.c.wrap); B.noRespawn = true;
  const chestY = 2.5;
  const bossChest = () => B.pos.clone().add(V(0, chestY, 0.2));
  setEmissive(B.c.wrap, 0, 0);

  // ---- UI: boss bar with phase ticks, extraction countdown
  const bar = hud(`<div style="width:min(70vw,460px);text-align:center">
    <div style="letter-spacing:.18em;font-size:11px;text-shadow:0 1px 3px #000">☠ SKELETON GOLEM · <span class="bxPh">PHASE 1</span></div>
    <div style="position:relative;height:12px;margin-top:4px;border-radius:7px;background:#14161ccc;border:1px solid #ffffff55;overflow:hidden">
      <div class="bxChip" style="position:absolute;inset:0;width:100%;background:#ffe9c8;transition:width .9s .25s"></div>
      <div class="bxFill" style="position:absolute;inset:0;width:100%;background:linear-gradient(#ff6a4a,#b8281a);transition:width .25s"></div>
      <div style="position:absolute;left:66.6%;top:0;bottom:0;width:2px;background:#000a"></div><div style="position:absolute;left:33.3%;top:0;bottom:0;width:2px;background:#000a"></div>
    </div></div>`, 'left:50%;top:14px;transform:translateX(-50%)');
  const setBar = () => { const k = clamp(B.hp / B.hpMax) * 100; bar.el.querySelector('.bxFill').style.width = k + '%'; bar.el.querySelector('.bxChip').style.width = k + '%'; };
  const cd = hud(`<div style="display:flex;align-items:center;gap:10px;padding:6px 14px;border-radius:30px;background:#0d1a2acc;border:1px solid #9fd8ff88;text-shadow:0 1px 3px #000">
    <div class="bxRing" style="width:34px;height:34px;border-radius:50%;background:conic-gradient(#bfe6ff 0%,#ffffff22 0)"></div>
    <div><div style="font-size:10px;letter-spacing:.16em;opacity:.8">EXTRACTING · STAY IN THE LIGHT</div><div class="bxNum" style="font-size:22px;line-height:1">6</div></div></div>`, 'left:50%;top:14px;transform:translateX(-50%)');
  const phaseT = titleCard('PHASE 2', '', 'lose'); const endT = titleCard('EXTRACTED', 'Core delivered  ·  Boss down  ·  4 of 4 heroes home', 'neutral');

  // ---- spawned temporary things, so reset can clear them
  let temp = [];
  const addT = (o) => { temp.push(o); return o; };
  const clearTemp = () => { temp.forEach((o) => { o.parent?.remove(o); }); temp = []; };
  const fans = [];
  let run = 0, carrying = null, mobs = [];
  const ok0 = () => run;

  const reset = () => {
    run++; bar.off(); cd.off(); phaseT.hide(); endT.hide(); clearTemp();
    B.dead = false; B.hp = B.hpMax; B.thrown = false; B.pos.set(0, -6, -3.6); B.c.wrap.visible = false; setEmissive(B.c.wrap, 0, 0); B.c.wrap.rotation.set(0, 0, 0); B.c.play('Idle_A', { fade: 0 });
    carrying = null; chestObj = null; coreObj = null; fans.length = 0; mobs.forEach((e) => { e.dead = true; e.c.wrap.visible = false; }); mobs.length = 0;
    heroHome(); H.forEach((c) => { c.wrap.position.y = 0; c.wrap.visible = true; c.wrap.scale.setScalar(1); });
    setBar(); bar.el.querySelector('.bxPh').textContent = 'PHASE 1';
  };
  onTick(() => { if (!g.visible) { bar.off(); cd.off(); } });

  // ================================================================ 1. entrance
  const entrance = async () => {
    reset(); const id = run, ok = () => id === run; setStep(0);
    B.c.wrap.visible = true; B.pos.set(0, -4.6, -3.6); B.c.play('Spawn_Ground', { once: true, fade: 0 });
    sfx.rumble(); shake(0.5);
    const gp = V(0, 0, -3.6);
    scorch(gp, 2.6, 40);
    tremble(g, blob(gp, 3.6), { n: 30, dur: 1.5, lift: 0.9 });
    for (let i = 0; i < 5; i++) after(i * 0.18, () => { sfx.thud(); debris(gp.clone().add(V(rand(-1.5, 1.5), 0.2, rand(-1, 1))), { n: 8, speed: 5, size: 0.2, colors: [0x6b4a2a, 0x4f3a24, 0x7a6a50], up: 1.5 }); });
    await tween(1.5, (k) => { B.pos.y = lerp(-4.6, 0, easeOut(k)); if (Math.random() < 0.5) puff(V(rand(-1.4, 1.4), 0.2, -3.6 + rand(-1, 1)), { size: 1.2, grow: 2.5, life: 1.6, color: 0x8a7a60, rise: 0.8, a0: 0.5 }); });
    if (!ok()) return false;
    sfx.gong(); shake(0.7); hitstop(90); eruptField(g, gp, 3.2, gp);
    // the roar knocks the heroes back a step
    H.forEach((c, i) => { const p0 = c.wrap.position.clone(); tween(0.5, (k) => { c.wrap.position.z = p0.z + Math.sin(k * Math.PI) * 0.7; }); c.play('Hit_A', { once: true, fade: 0.05 }); after(0.5, () => c.play('Idle_A', { fade: 0.2 })); });
    B.c.play('Melee_2H_Attack_Spin', { once: true, fade: 0.08 });
    bar.on(); setBar(); await wait(1.6); if (!ok()) return false; B.c.play('Idle_A', { fade: 0.3 }); return true;
  };

  // ================================================================ 2. fight
  const bossFlinchPhase = async (n, ok) => {
    bar.el.querySelector('.bxPh').textContent = 'PHASE ' + n;
    sfx.gong(); shake(0.7); hitstop(120);
    const col = n === 2 ? 0xff7a2a : 0xff2a2a;
    B.c.play('Melee_2H_Attack_Spin', { once: true, fade: 0.06 });
    tween(0.7, (k) => setEmissive(B.c.wrap, col, 0.32 * Math.sin(k * Math.PI) + 0.06 * n * k));
    eruptField(g, V(0, 0, -3.6), 3.2, V(0, 0, -3.6));
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.28; puff(V(Math.cos(a) * 1.4, 0.3, -3.6 + Math.sin(a) * 1.4), { size: 1, grow: 3, life: 1.5, color: 0x8a7a60, rise: 0.5, drift: 2.4, a0: 0.5 }); }
    H.forEach((c) => { const p0 = c.wrap.position.clone(); tween(0.55, (k) => { c.wrap.position.z = p0.z + Math.sin(k * Math.PI) * 0.9; }); c.play('Hit_B', { once: true, fade: 0.05 }); after(0.55, () => c.play('Idle_A', { fade: 0.2 })); });
    phaseT.show('The Golem is enraged'); phaseT.el.querySelector('.ev-word').textContent = 'PHASE ' + n;
    await wait(1.1); phaseT.hide();
  };
  const swing = async (i, ok) => {
    const dir = V(0, 0, -1), c = H[i], tgt = bossChest().add(V(rand(-0.4, 0.4), 0, 1));
    if (i === 0) {
      // run in until the blade can reach the golem's body, strike, then walk back to the line
      const c0 = c.wrap.position.clone(), stand = standPoint(c0, B.pos, 2.55), d = c0.distanceTo(stand);
      if (d > 0.1) { c.wrap.rotation.y = Math.atan2(B.pos.x - c0.x, B.pos.z - c0.z); c.play('Running_A', { fade: 0.08, speed: 1.2 }); await glide(c0, stand, d / 6.5, (x, y, z) => c.wrap.position.set(x, y, z)); if (!ok()) return; }
      c.play('Melee_1H_Attack_Chop', { once: true, fade: 0.06 }); await wait(0.32); if (!ok()) return; hit(B, dir, { dmg: 70, big: false });
      await wait(0.45); if (!ok()) return; const p1 = c.wrap.position.clone();
      if (d > 0.1) { c.wrap.rotation.y = Math.atan2(c0.x - p1.x, c0.z - p1.z); c.play('Running_A', { fade: 0.08, speed: 1.2 }); await glide(p1, c0, d / 6, (x, y, z) => c.wrap.position.set(x, y, z)); if (!ok()) return; }
      c.wrap.rotation.y = Math.PI; c.play('Idle_A', { fade: 0.15 });
    }
    if (i === 1) {
      c.play('Ranged_Bow_Draw', { once: true, fade: 0.06 }); await wait(0.45); if (!ok()) return; c.play('Ranged_Bow_Release', { once: true, fade: 0.04 });
      const a = mkProp(arrowSrc, 0.75), from = nock(c), tr = trail({ color: 0xffe3a0, width: 0.06, life: 0.25, mult: 3 }); sfx.twang();
      await flight(a, from, tgt, shotT(from, tgt, SPEED.bow), 0.1, { tr, snap: 0.6 }); a.parent?.remove(a); if (!ok()) return; hit(B, dir, { dmg: 55, soft: true });
    }
    if (i === 2) {
      c.play('Ranged_Magic_Shoot', { once: true, fade: 0.06 }); await wait(0.32); if (!ok()) return;
      lightning(wpos(tip), tgt, { color: 0x58a6ff, thick: 0.16 }); sfx.zap(); await wait(0.05); if (!ok()) return; hit(B, dir, { dmg: 80, soft: true, color: 0x9fd0ff });
    }
    if (i === 3) {
      c.play('Throw', { once: true, fade: 0.06 }); await wait(0.4); if (!ok()) return;
      const d = mkProp(daggerSrc, 1), from = wpos(handBone(c, 'r')); sfx.swish();
      await flight(d, from, tgt, shotT(from, tgt, SPEED.throw), 0.2, { spin: 40 }); d.parent?.remove(d); if (!ok()) return; hit(B, dir, { dmg: 45, soft: true });
    }
  };
  // ---- earth attacks: the ground warns first (pebbles shiver, lift and glow), then rock erupts. The warning shape is the strike shape.
  const back = () => H.forEach((c, i) => { const p0 = c.wrap.position.clone(); tween(0.5, (k) => c.wrap.position.lerpVectors(p0, homes[i], easeOut(k))); c.play('Idle_A', { fade: 0.2 }); });
  const hop = (c, dx, dz, hgt, T) => { const p0 = c.wrap.position.clone(); c.play('Jump_Full_Short', { once: true, fade: 0.05 }); tween(T, (k) => c.wrap.position.set(p0.x + dx * easeOut(k), Math.sin(k * Math.PI) * hgt, p0.z + dz * easeOut(k))); };
  const hurt = (c, dx, dz) => { const p0 = c.wrap.position.clone(); c.play('Hit_B', { once: true, fade: 0.04 }); popText(wpos(c.body).add(V(0, 2.1, 0)), '-' + Math.round(rand(90, 140)), { color: '#ff6a3d', size: 0.8 }); tween(0.7, (k) => c.wrap.position.set(p0.x + dx * easeOut(k), Math.sin(k * Math.PI) * 1.6, p0.z + dz * easeOut(k))); };
  const attack = async (kind) => {
    if (!B.c.wrap.visible || B.dead) await entrance(); const id = run, ok = () => id === run; if (!ok()) return;
    const bo = V(0, 0, -3.6), tele = 1.25; H.forEach((c, i) => { c.wrap.position.copy(homes[i]); c.play('Idle_A', { fade: 0.1 }); });
    if (kind === 'single') {
      const t = H[1], tp = homes[1].clone();
      B.c.play('Melee_2H_Attack_Chop', { once: true, fade: 0.1, speed: 0.5 }); sfx.rumble();
      tremble(g, blob(tp, 1.1), { n: 16, dur: tele, lift: 0.7 });
      after(tele - 0.5, () => hop(t, -2.4, 0, 0.9, 0.55));
      await wait(tele); if (!ok()) return; spike(g, tp, { h: 3.6, w: 1.3, hold: 0.6 });
    } else if (kind === 'cone') {
      const t = H[1], ang = Math.atan2(t.wrap.position.x - bo.x, t.wrap.position.z - bo.z), half = 0.3;
      B.c.play('Melee_2H_Attack_Slice', { once: true, fade: 0.1, speed: 0.5 }); sfx.rumble();
      tremble(g, wedge(bo, ang, half, 1.6, 8.6), { n: 36, dur: tele, lift: 0.8 });
      await wait(tele); if (!ok()) return; eruptCone(g, bo, ang, half, 1.6, 8.2); shake(0.15);
      after(0.4, () => hurt(t, -1.2, 1.4));
    } else {
      const c0 = V(0, 0, 1.6);
      B.c.play('Melee_2H_Attack_Spin', { once: true, fade: 0.1, speed: 0.5 }); sfx.rumble();
      tremble(g, blob(c0, 6.4), { n: 48, dur: tele, lift: 1.3 });
      await wait(tele - 0.05); if (!ok()) return; H.forEach((c, i) => after(i * 0.04, () => hop(c, 0, 0, 1.3, 1.1)));
      eruptField(g, c0, 6.2, bo, { hold: 0.45 });
    }
    await wait(1.5); if (!ok()) return; B.c.play('Idle_A', { fade: 0.3 }); back(); await wait(0.6);
  };
  const fight = async () => {
    if (!B.c.wrap.visible || B.dead) await entrance(); const id = run, ok = () => id === run; if (!ok()) return;
    setStep(1); let phase = 1, n = 0;
    while (B.hp > 2 && ok()) {
      await swing(n % 4, ok); n++; if (!ok()) return; setBar();
      if (phase === 1 && B.hp <= 10) { phase = 2; await bossFlinchPhase(2, ok); }
      else if (phase === 2 && B.hp <= 5) { phase = 3; await bossFlinchPhase(3, ok); }
      else if (n % 3 === 0 && B.hp > 3) await attack(['single', 'cone', 'area'][(n / 3 - 1) % 3]);
      await wait(phase === 3 ? 0.28 : 0.4);
    }
    return ok();
  };

  // ---- the Extract Core: a faceted heart that beats, with loose shards drifting around it on their own paths and arcs of light jumping between them
  const makeCore = async () => {
    const cg = new THREE.Group(), big = (await load('Gem_Large.gltf')).scene.clone(true), small = (await load('Gem_Small.gltf')).scene;
    ownMats(big); big.scale.setScalar(2.6); setEmissive(big, 0x66d0ff, 1.2); cg.add(big);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTex, color: hot(0x66d0ff, 2), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    glow.scale.setScalar(3.4); cg.add(glow);
    const shards = [];
    for (let i = 0; i < 9; i++) {
      const s = small.clone(true); ownMats(s); setEmissive(s, 0xa8e8ff, 1); s.scale.setScalar(rand(0.9, 1.8)); cg.add(s);
      shards.push({ o: s, f: [rand(0.6, 1.7), rand(0.6, 1.7), rand(0.6, 1.7)], p: [rand(0, 6), rand(0, 6), rand(0, 6)], r: rand(0.95, 1.6), sp: V(rand(-2, 2), rand(-2, 2), rand(-2, 2)) });
    }
    let a = 0, arc = 0.3;
    spawn({ update(dt) {
      if (!cg.parent) return false; a += dt;
      const beat = 1 + 0.05 * Math.sin(a * 5.2) + 0.03 * Math.sin(a * 11);
      big.rotation.y += dt * 0.9; big.rotation.x = Math.sin(a * 0.7) * 0.15; big.scale.setScalar(2.6 * beat);
      glow.scale.setScalar(3.4 * beat); glow.material.opacity = 0.42 + 0.14 * Math.sin(a * 3.1);
      for (const s of shards) { s.o.position.set(Math.sin(a * s.f[0] + s.p[0]) * s.r, Math.sin(a * s.f[1] + s.p[1]) * s.r * 0.8, Math.cos(a * s.f[2] + s.p[2]) * s.r); s.o.rotation.x += dt * s.sp.x; s.o.rotation.y += dt * s.sp.y; s.o.rotation.z += dt * s.sp.z; }
      if (cg.visible && (arc -= dt) <= 0) { arc = rand(0.25, 0.7); lightning(wpos(big), wpos(shards[(Math.random() * shards.length) | 0].o), { color: 0x9fe0ff, thick: 0.05 }); }
      if (cg.visible && Math.random() < dt * 10) sparks(wpos(big).add(V(rand(-0.4, 0.4), -0.3, rand(-0.4, 0.4))), { n: 1, speed: 0.7, dir: V(0, 1, 0), cone: 0.6, color: 0x9fe0ff, mult: 4, life: 1.2, grav: -0.6, size: 0.4 });
      return true;
    } });
    return cg;
  };

  // ================================================================ 3. death, chest, loot, core
  let chestObj = null, coreObj = null, coreFan = null;
  const victory = async () => {
    if (!(await fight())) return; const id = run, ok = () => id === run;
    setStep(2); B.hp = 0; setBar();
    // the last blow from the Mage's staff, then slow motion as the body comes apart
    H[2].play('Ranged_Magic_Shoot', { once: true, fade: 0.05 }); await wait(0.32); if (!ok()) return;
    const bc = bossChest(); lightning(wpos(tip), bc, { color: 0x58a6ff, thick: 0.22 }); sfx.zap(); hitstop(220); slowmo(0.2, 1500);
    B.dead = true; B.c.play('Death_A', { once: true, fade: 0.05 }); setEmissive(B.c.wrap, 0xffffff, 1);
    sfx.boom(0.6); shake(0.9); flash(bc, { color: 0xbfd8ff, k: 5, life: 0.2, dist: 8 });
    debris(bc, { n: 36, speed: 8, colors: [0xe8e2d0, 0xcfc8b4, 0xb7ae98], size: 0.24, life: 5, up: 1.4 });
    sparks(bc, { n: 40, speed: 9, color: 0xffe9a8, mult: 5, life: 1 });
    await wait(1.5); if (!ok()) return; setEmissive(B.c.wrap, 0, 0);
    for (let i = 0; i < 10; i++) puff(V(rand(-1.5, 1.5), 0.3, -3.6 + rand(-1.2, 1.2)), { size: 1.4, grow: 3, life: 2, color: 0x8a7a60, rise: 0.6, a0: 0.5 });
    await tween(0.9, (k) => { B.pos.y = -2.2 * k; }); B.c.wrap.visible = false; bar.off(); if (!ok()) return;
    // the chest heaves up out of the ground, then wobbles until somebody clicks it
    setStep(3);
    const gp = V(0, 0, -3.6); sfx.rumble();
    const CS = 1.2, cx = addT(await inst('chest_large.gltf')); chestObj = cx; cx.scale.setScalar(CS); g.add(cx); cx.position.set(0, -1.6, -3.6);
    const lid = node(cx, 'chest_large_lid') || node(cx, 'chest_lid');
    tremble(g, blob(gp, 1.9), { n: 20, dur: 1.2, lift: 0.5 }); poolGlow(gp, 2.4, 3, 0.35);
    await tween(1.25, (k) => { cx.position.y = lerp(-1.6, 0, easeOut(k)); cx.rotation.z = Math.sin(k * 20) * 0.08 * (1 - k); if (Math.random() < 0.6) debris(V(rand(-0.9, 0.9), 0.1, -3.6 + rand(-0.7, 0.7)), { n: 2, speed: 3, size: 0.12, colors: [0x6b4a2a, 0x4f3a24], up: 1.2 }); }); if (!ok()) return;
    sfx.thud(); puff(gp.clone().setY(0.2), { size: 1.4, grow: 3, life: 1.4, color: 0x8a7a60, a0: 0.4, rise: 0.4 });
    // wobble loop: three quick rocks, a thump, a rest, with light leaking from the seam. It never stops until the click.
    const rz = new Spring(170, 7), sq = new Spring(300, 10), ls = new Spring(420, 14); let opened = false;
    const seam = wpos(cx).add(V(0, 0.78 * CS, 0.05));
    spawn({ update(dt) { if (!ok() || !cx.parent) return false; cx.rotation.z = rz.step(dt); const q = sq.step(dt); cx.scale.set(CS * (1 + q * 0.5), CS * (1 - q), CS * (1 + q * 0.5)); lid.rotation.x = ls.step(dt); if (!opened && Math.random() < dt * 5) sparks(seam.clone().add(V(rand(-0.4, 0.4), 0, 0)), { n: 1, speed: 1, dir: V(0, 1, 0), cone: 0.4, color: 0xffd070, mult: 4, life: 0.9, grav: -0.8, size: 0.4 }); return true; } });
    const wobbler = async () => { while (!opened && ok()) { for (let i = 0; i < 3 && !opened; i++) { rz.to = (i % 2 ? 1 : -1) * (0.07 + i * 0.03); await wait(0.16); } rz.to = 0; if (opened || !ok()) return; sq.x = 0.1; sq.to = 0; sfx.thud(); await wait(1.5); } };
    wobbler();
    popText(V(0, 2.5, -3.6), 'CLICK TO OPEN', { color: '#ffe9a8', size: 0.7 });
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    await new Promise((res) => {
      const fin = () => { stage.removeEventListener('pointerdown', onDown); res(); };
      const onDown = (e) => { const r = stage.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); if (ray.intersectObject(cx, true).length) fin(); };
      stage.addEventListener('pointerdown', onDown); after(9, fin);
    }); if (!ok()) return;
    opened = true; rz.to = 0;
    // open: squash, snap, lid slams back, light pours out
    sq.k = 600; sq.to = 0.2; await wait(0.2); if (!ok()) return;
    sq.k = 260; sq.to = 0; sq.x = 0.2; sq.v = -14; ls.to = -2.0; ls.k = 520; sfx.thud(); sfx.chime(); hitstop(100);
    const mouth = V(0, 0.9, -3.55);
    flash(mouth, { color: 0xffe0a0, k: 14, life: 0.45, dist: 7 });
    const fan = addT(new THREE.Group()); g.add(fan); const lf = lightFan(fan, { color: 0xffd070, n: 8, r: 0.5, h: 4.2, pos: V(0, 0.9, -3.6), tilt: 0.45, gain: 0.6 }); fans.push(lf);
    tween(0.8, (k) => { lf.k = easeOut(k); });
    sparks(mouth, { n: 40, speed: 5, color: 0xffd27a, mult: 6, grav: -1.5, life: 1.6, bounce: 0 });
    for (let i = 0; i < 20; i++) after(i * 0.05, () => star(mouth.clone().add(V(rand(-0.4, 0.4), rand(0, 0.4), rand(-0.2, 0.2))), { size: rand(0.2, 0.45), color: 0xffe08a, v: V(rand(-0.3, 0.3), rand(0.8, 1.8), rand(-0.3, 0.3)), life: rand(0.6, 1.2) }));
    for (let i = 0; i < 16; i++) after(0.2 + i * 0.07, () => { if (!ok()) return; const h = H[i % 4]; lootGem(g, mouth, { size: i % 5 === 0 ? 1.3 : 0.9, kind: i % 5 === 0 ? 2 : i % 2, vel: V(rand(-3.2, 3.2), rand(6, 8.5), rand(1.2, 3.6)), color: [0xffe08a, 0x7dd3ff, 0xff8ad8, 0x9dffb8][i % 4], target: () => wpos(h.body).add(V(0, 1.1, 0)), delay: 0.7 + i * 0.03 }); });
    // the team celebrates: each hero hops on their own beat
    H.forEach((c, i) => after(0.5 + rand(0, 0.7), () => { if (ok()) hop(c, 0, 0, rand(0.8, 1.2), rand(0.7, 1)); after(1.1, () => { if (ok()) c.play('Idle_A', { fade: 0.2 }); }); }));
    popText(V(0, 2.9, -3.6), 'BOSS LOOT', { color: '#ffe9a8', size: 0.9 });
    await wait(3.4); if (!ok()) return;
    tween(1.5, (k) => { lf.k = 1 - k; });
  };

  const pickCore = async () => {
    if (!chestObj) { await victory(); } const id = run, ok = () => id === run; if (!ok() || carrying) return;
    setStep(4);
    // the Extract Core floats up out of the chest
    coreObj = addT(await makeCore()); g.add(coreObj);
    coreObj.position.set(0, 0.8, -3.6); sfx.rise();
    coreFan = lightColumn(g, { color: 0x7fd8ff, r: 0.32, h: 4, pos: V(0, 0.4, -3.6), gain: 0.9 }); addT(coreFan.g); coreFan.k = 0;
    let bob = 0, on = true; const bobT = spawn({ update(dt) { if (!on || !ok()) return false; bob += dt; if (!carrying) { coreObj.position.y += (1.9 + Math.sin(bob * 2.4) * 0.12 - coreObj.position.y) * Math.min(1, dt * 3); coreObj.rotation.y += dt * 1.6; } return true; } });
    tween(1.2, (k) => { coreFan.k = k; });
    popText(V(0, 3.3, -3.6), 'EXTRACT CORE', { color: '#8fdcff', size: 0.8 }); sfx.chime();
    await wait(1.6); if (!ok()) return;
    // the Knight runs in and picks it up
    const k0 = H[0]; k0.play('Running_A', { fade: 0.1 }); k0.wrap.rotation.y = Math.atan2(0 - k0.wrap.position.x, -3.6 + 1.1 - k0.wrap.position.z);
    const p0 = k0.wrap.position.clone(), p1 = V(0, 0, -2.4);
    await tween(0.9, (k) => { k0.wrap.position.lerpVectors(p0, p1, k); }); if (!ok()) return;
    k0.wrap.rotation.y = 0; k0.play('PickUp', { once: true, fade: 0.08 }); await wait(0.55); if (!ok()) return;
    // the core flies into his arms and settles above his head, trailing light
    const from = coreObj.position.clone(), tr = trail({ color: 0x9fe0ff, width: 0.12, life: 0.4, mult: 4 });
    await tween(0.45, (k) => { const to = wpos(k0.body).add(V(0, 2.55, 0)); const p = from.clone().lerp(to, k * k).add(V(0, Math.sin(k * Math.PI) * 0.8, 0)); coreObj.position.copy(p); tr.head.copy(p); }); tr.stop();
    carrying = k0; coreFan.k = 0; flash(coreObj.position.clone(), { color: 0x9fe0ff, k: 3, life: 0.3, dist: 5 }); star(coreObj.position.clone(), { size: 0.8, color: 0xbfe9ff, mult: 5, life: 0.5, v: V(0, 0.5, 0) }); sfx.ping();
    spawn({ update(dt) { if (!ok() || !carrying) return false; const p = wpos(k0.body).add(V(0, 2.55 + Math.sin(performance.now() / 380) * 0.05, 0)); coreObj.position.copy(p); coreObj.rotation.y += dt * 2; if (Math.random() < dt * 14) sparks(p.clone().add(V(0, -0.2, 0)), { n: 1, speed: 0.8, dir: V(0, -1, 0), cone: 0.8, color: 0x9fe0ff, mult: 5, life: 0.9, grav: 0.5, size: 0.5 }); return true; } });
    popText(V(0, 3.9, 0), 'CORE CARRIED — GET TO THE LIGHT', { color: '#8fdcff', size: 0.55 });
    k0.play('Walking_B', { fade: 0.15 }); k0.wrap.rotation.y = 0;
    const q0 = k0.wrap.position.clone();
    await tween(1.1, (k) => { k0.wrap.position.lerpVectors(q0, V(-0.4, 0, ZONE.z - 0.4), k); }); k0.play('Idle_A', { fade: 0.2 });
  };

  // ================================================================ 4. extract
  const extract = async () => {
    if (!carrying) await pickCore(); const id = run, ok = () => id === run; if (!ok() || !carrying) return;
    setStep(5);
    // the landing zone: no drawn outline. A column of light from the sky, a soft pool, and pebbles that start to shiver and lift as the pull builds
    const zr = 3.6, zs = blob(ZONE, zr);
    const col = lightColumn(g, { color: 0xbfe6ff, r: zr * 0.3, h: 16, pos: V(ZONE.x, 0, ZONE.z), gain: 0.22 }); addT(col.g); col.k = 0;
    sfx.horn(); sfx.rise();
    tween(1.2, (k) => { col.k = easeOut(k) * 0.7; }); poolGlow(ZONE, zr * 1.1, 14, 0.5);
    // everyone gathers in the light
    heroHome(); H.forEach((c, i) => { if (c === carrying) return; const t = V(-2 + i * 1.5, 0, ZONE.z + 0.6 + (i % 2) * 0.5); c.play('Running_A', { fade: 0.1 }); const p = c.wrap.position.clone(); tween(0.8, (k) => { c.wrap.position.lerpVectors(p, t, k); }); after(0.85, () => c.play('Idle_A', { fade: 0.2 })); });
    H.forEach((c) => { c.wrap.rotation.y = Math.PI * 0.0; });
    await wait(0.9); if (!ok()) return;
    // countdown while mobs rush the zone
    cd.on(); const T = 6.5; let t = 0, done = false;
    tremble(g, zs, { n: 40, dur: T + 1, rise: 1, lift: 3.4, spread: 1.5, big: 0.45 });
    const spawnMob = async (i) => {
      const side = i % 2 ? 1 : -1, e = await mkEnemy(side * rand(4, 8), -rand(6, 9), 0, i % 3 ? 'Skeleton_Warrior.glb' : 'Skeleton_Minion.glb', i % 3 ? 1.5 : 1.2, 1); e.noRespawn = true; g.add(e.c.wrap); mobs.push(e);
      await equip(e.c, i % 2 ? 'Skeleton_Axe.gltf' : 'Skeleton_Blade.gltf', 'r'); e.c.play('Running_A', { fade: 0.05, speed: rand(0.9, 1.2) }); e.sp = rand(2.6, 3.6);
      e.tgt = ZONE.clone().add(V(rand(-2.4, 2.4), 0, rand(-1.5, -0.4))); e.c.wrap.rotation.y = Math.atan2(e.tgt.x - e.pos.x, e.tgt.z - e.pos.z); e.face = e.c.wrap.rotation.y;
      spawn({ update(dt) { if (!ok() || e.dead) return false; const d = e.tgt.clone().sub(e.pos).setY(0), l = d.length(); if (l > 0.3) { e.pos.addScaledVector(d.normalize(), Math.min(l, e.sp * dt)); return true; } e.c.play('Melee_1H_Attack_Chop', { fade: 0.1 }); return false; } });
    };
    for (let i = 0; i < 9; i++) after(i * 0.5, () => { if (ok()) spawnMob(i); });
    // heroes defend: a lightning from the staff, a chop, an arrow
    const defend = async () => {
      let n = 0;
      while (!done && ok()) {
        const live = mobs.filter((e) => !e.dead && e.c.wrap.visible && e.pos.z > -4.5);
        if (live.length) {
          const e = live.sort((a, b) => a.pos.distanceTo(ZONE) - b.pos.distanceTo(ZONE))[0], who = n % 3, ctr = e.pos.clone().add(V(0, e.h * 0.55, 0));
          if (who === 0) { H[2].play('Ranged_Magic_Shoot', { once: true, fade: 0.05 }); H[2].wrap.rotation.y = Math.atan2(e.pos.x - H[2].wrap.position.x, e.pos.z - H[2].wrap.position.z); await wait(0.38); if (!ok()) return; lightning(wpos(tip), ctr, { color: 0x58a6ff, thick: 0.12 }); sfx.zap(); await wait(0.04); hit(e, V(0, 0, -1), { soft: true, dmg: 90, color: 0x9fd0ff }); }
          if (who === 1) { const c = H[1]; c.wrap.rotation.y = Math.atan2(e.pos.x - c.wrap.position.x, e.pos.z - c.wrap.position.z); c.play('Ranged_Bow_Release', { once: true, fade: 0.05 }); const a = mkProp(arrowSrc, 0.75), from = nock(c), tr = trail({ color: 0xffe3a0, width: 0.06, life: 0.25, mult: 3 }); sfx.twang(); await flight(a, from, ctr, shotT(from, ctr, SPEED.bow), 0.08, { tr, snap: 0.6 }); a.parent?.remove(a); if (!ok()) return; hit(e, V(0, 0, -1), { soft: true, dmg: 50 }); }
          if (who === 2) { const c = H[3]; c.wrap.rotation.y = Math.atan2(e.pos.x - c.wrap.position.x, e.pos.z - c.wrap.position.z); c.play('Throw', { once: true, fade: 0.05 }); await wait(0.35); if (!ok()) return; const d = mkProp(daggerSrc, 1); sfx.swish(); await flight(d, wpos(handBone(c, 'r')), ctr, shotT(wpos(handBone(c, 'r')), ctr, SPEED.throw), 0.15, { spin: 40 }); d.parent?.remove(d); if (!ok()) return; hit(e, V(0, 0, -1), { soft: true, dmg: 40 }); }
          n++;
        }
        await wait(0.32);
      }
    };
    defend();
    await new Promise((res) => spawn({ update(dt) {
      if (!ok()) { res(); return false; } t += dt; const left = Math.max(0, T - t);
      cd.el.querySelector('.bxNum').textContent = Math.ceil(left); cd.el.querySelector('.bxRing').style.background = `conic-gradient(#bfe6ff ${(1 - left / T) * 360}deg,#ffffff22 0)`;
      const p = t / T; if (Math.random() < dt * (8 + 50 * p * p)) sparks(zs(), { n: 1, speed: 1.4 + 3 * p, dir: V(0, 1, 0), cone: 0.3, color: 0xd6efff, mult: 5, life: 1.4, grav: -1.2 - 2 * p, size: 0.55 });
      if (Math.random() < dt * (3 + 14 * p)) puff(zs().setY(0.15), { size: 0.7, grow: 1.6, life: 1.4, color: 0x9a8e78, rise: 0.6 + 1.6 * p, drift: 0.8, a0: 0.3 });
      if (t >= T) { done = true; res(); return false; } return true;
    } })); if (!ok()) return;
    // lift-off: the pull takes everything in the zone up. After the first second only the heroes keep accelerating; the rest drops back one by one.
    cd.off(); setStep(6); sfx.rise(); shake(0.3);
    carrying.play('Jump_Idle', { fade: 0.1 }); H.forEach((c) => c.play('Jump_Idle', { fade: 0.1 }));
    for (let i = 0; i < 30; i++) after(i * 0.04, () => { if (!ok()) return; const p = zs(); sparks(p, { n: 2, speed: 6, dir: V(0, 1, 0), cone: 0.3, color: 0xd6efff, mult: 5, life: 1.4, grav: -3, size: 0.6 }); puff(p.setY(0.2), { size: 0.9, grow: 2, life: 1.6, color: 0x9a8e78, rise: 2.2, drift: 1, a0: 0.4 }); });
    mobs.forEach((e) => {
      if (e.dead || Math.hypot(e.pos.x - ZONE.x, e.pos.z - ZONE.z) > zr + 2.5) { if (!e.dead) e.c.play('Idle_A', { fade: 0.2 }); return; }
      let a = 0, vy = rand(2.2, 3.8); const fa = 0.9 + rand(0, 0.9), spin = V(rand(-3, 3), 0, rand(-3, 3)); e.thrown = false; e.c.play('Hit_B', { once: true, fade: 0.1 });
      spawn({ update(dt) {
        if (!ok() || e.dead) return false; a += dt;
        if (a < fa) { e.pos.y += vy * dt; vy *= 1 - dt * 0.6; } else { vy -= 18 * dt; e.pos.y += vy * dt; }
        e.c.wrap.rotation.x += spin.x * dt; e.c.wrap.rotation.z += spin.z * dt;
        if (a > fa && e.pos.y <= 0) { e.pos.y = 0; e.c.wrap.rotation.set(0, e.face, 0); puff(e.pos.clone().setY(0.2), { size: 0.8, grow: 2, life: 1, color: 0x8a7a60, a0: 0.4 }); sfx.thud(); e.c.play('Death_B', { once: true, fade: 0.05 }); e.dead = true; after(2.2, () => { e.c.wrap.visible = false; }); return false; }
        return true;
      } });
    });
    const base = H.map((c) => c.wrap.position.clone());
    await tween(2.9, (k) => {
      if (!ok()) return;
      const lift = Math.pow(k, 2.2) * 26; col.k = 0.8 + k * 0.35;
      H.forEach((c, i) => { c.wrap.position.set(base[i].x, lift, base[i].z); c.wrap.scale.set(1 - k * 0.2, 1 + k * 0.5, 1 - k * 0.2); if (Math.random() < 0.5) sparks(c.wrap.position.clone().add(V(0, 0.4, 0)), { n: 1, speed: 1.2, dir: V(0, -1, 0), cone: 0.9, color: 0xd6efff, mult: 5, life: 0.9, grav: 0, size: 0.6 }); });
    });
    if (!ok()) return;
    H.forEach((c) => { c.wrap.visible = false; }); carrying = null; coreObj.visible = false;
    flash(ZONE.clone().setY(8), { color: 0xd6efff, k: 4, life: 0.3, dist: 14 });
    tween(1.6, (k) => { col.k = 1.15 * (1 - k); });
    endT.show(); sfx.fanfare();
    await wait(4); if (!ok()) return;
  };

  const runAll = async () => { if (!(await entrance())) return; await wait(0.3); await extract(); };
  scenes.boss = {
    group: g, title: 'Boss, loot and extract',
    blurb: 'The run\'s big finale: the boss, the prize it drops, and getting it out alive.',
    cam: [[0, 8.6, 15.5], [0, 2.6, -0.6]],
    enter: () => { reset(); setStep(-1); },
    leave: () => { reset(); },
    buttons: [
      ['— Boss —'], ['👹 Boss enters', entrance, 'go'], ['⚔ Fight (3 phases + earth attacks)', fight], ['🪨 Earth: single target', () => attack('single')], ['🪨 Earth: cone', () => attack('cone')], ['🪨 Earth: area', () => attack('area')], ['🏆 Boss falls + chest', victory],
      ['— Extract —'], ['💎 Pick up the core', pickCore], ['🚁 Extract', extract, 'go'], ['▶ Run it all', runAll, 'go'], ['↩ Reset', () => reset()],
    ],
    recipeTitle: 'Boss and extract recipes',
    recipe: [
      ['Entrance.', 'The ground heaves, pebbles shiver and lift, dust pours up, the golem claws out, a gong, rocks burst around him and the heroes are pushed back.'],
      ['The fight.', 'Four different hits each from the weapon in hand; the bar drains with a white chip that trails behind.'],
      ['Phases.', 'At two-thirds and one-third: roar, rock bursts around him, heroes knocked back, body glows hotter.'],
      ['Earth attacks.', 'The ground warns first: pebbles shiver, float and seep embers exactly where the hit will land. Then real rock erupts. Single target = one big spike, cone = a fan of spikes racing outward, area = a field of spikes rolling out from the boss. No circles, the warning IS the shape.'],
      ['Dodging.', 'The warning lasts about a second, enough to hop sideways or jump over the field. Anyone still standing there is launched.'],
      ['The fall.', 'Last bolt, freeze-frame, slow-mo, bones burst out, the rest crumbles into the ground.'],
      ['The chest.', 'It heaves up out of the dirt and wobbles in bursts with light leaking from the seam until a player clicks it. Then squash, snap, light pours out, gems fly to the heroes and everyone celebrates on their own beat.'],
      ['The core.', 'A faceted heart that beats, with loose shards drifting on their own paths and arcs of light jumping between them. One hero carries it overhead.'],
      ['Extraction.', 'A column of light marks the zone, pebbles shiver and dust rises faster as the timer runs down; mobs rush in.'],
      ['Lift-off.', 'Everything in the zone is pulled up. After one second only the heroes keep accelerating; enemies and rubble drop back one at a time, out of sync. Title lands last.'],
    ],
    rules: ['The boss bar is the only thing at the top; everything else stays on the field.', 'The carrier is visibly burdened (slower walk, core overhead) so the team protects them.', 'Rewards go to the nearest hero, so position matters.'],
  };
}
