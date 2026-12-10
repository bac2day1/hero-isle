// Win and defeat: a keep, four heroes and a crowd of mobs. Victory = last mob falls, the shock wave drops the rest, light, confetti, fireworks.
// Defeat = the horde breaks the keep, it collapses, the world dims, the heroes fall.
import {
  THREE, S, rand, clamp, lerp, easeOut, V, scene, camera, controls, renderer, sun, onTick, spawn, after, sparks, ring, flash, puff, debris, star, sfx, shake, hitstop, explosion, burn,
  inst, char, equip, tint, spot, wpos, lightning, popText, shatter,
} from '../client/fx-core.js';
import { lightFan, confetti, firework, titleCard, slowmo, pyro } from '../client/fx-kit.js';

export default async function ends(ctx) {
  const { scenes, setStep, wait, mkEnemy, hit, resetEnemies } = ctx;
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const tween = (dur, fn) => new Promise((res) => { let a = 0; spawn({ update(dt) { a += dt; const k = clamp(a / dur); fn(k); if (k >= 1) { res(); return false; } return true; } }); });
  const face = (dx, dz) => Math.atan2(dx, dz);

  // ---- the keep, its ruins and two banners
  const castle = await inst('building_castle_blue.gltf'); castle.scale.setScalar(0.95); castle.position.set(0, 0, -3); g.add(castle);
  const cb = new THREE.Box3().setFromObject(castle), cw = cb.getSize(V()), top = cb.max.y;
  const ruins = await inst('building_destroyed.gltf'); const rb0 = new THREE.Box3().setFromObject(ruins); ruins.scale.setScalar(clamp(cw.x / rb0.getSize(V()).x, 0.3, 4)); ruins.position.set(0, 0, -3); ruins.visible = false; g.add(ruins);
  for (const x of [-3.9, 3.9]) { const b = await inst('banner_blue_full.gltf'); b.scale.setScalar(1.1); b.position.set(x, 0, -2); g.add(b); }

  // ---- heroes
  const mk = async (file, h, x, rot = 0) => { const c = await char(file, h); c.wrap.position.set(x, 0, 2.7); c.wrap.rotation.y = rot; c.play('Idle_A'); g.add(c.wrap); return c; };
  const HX = [-3.2, -1.1, 1.1, 3.2];
  const H = [await mk('Knight.glb', 1.75, HX[0]), await mk('Ranger.glb', 1.7, HX[1]), await mk('Mage.glb', 1.7, HX[2]), await mk('Rogue.glb', 1.65, HX[3])];
  await equip(H[0], 'sword_1handed.gltf', 'r'); await equip(H[1], 'bow_withString.gltf', 'l', { rot: [0, 0, Math.PI] });
  const staff = await equip(H[2], 'staff.gltf', 'r'), tip = spot(staff, 0, 1.3, 0);

  // ---- the horde: one hit each, weapons in hand
  const SPOTS = [[-4.7, -0.3], [-5.3, 1.1], [-3.9, 1.5], [-4.3, -1.6], [4.7, -0.3], [5.3, 1.1], [3.9, 1.5], [4.3, -1.6], [-1.5, 0.3], [0.2, -0.5], [1.7, 0.4], [0, 1.3]];
  const mobs = [];
  for (let i = 0; i < SPOTS.length; i++) {
    const [x, z] = SPOTS[i], warrior = i % 3 !== 0;
    const e = await mkEnemy(x, z, face(-x, -3 - z), warrior ? 'Skeleton_Warrior.glb' : 'Skeleton_Minion.glb', warrior ? 1.5 : 1.2, 1); g.add(e.c.wrap);
    await equip(e.c, i % 2 ? 'Skeleton_Axe.gltf' : 'Skeleton_Blade.gltf', 'r'); if (warrior) await equip(e.c, 'Skeleton_Shield_Small_A.gltf', 'l');
    e.noRespawn = true; e.c.play(i % 2 ? 'Melee_1H_Attack_Chop' : 'Idle_A'); mobs.push(e);
  }
  const lastMob = mobs[9];

  const fan = lightFan(g, { color: 0xffd070, n: 9, r: 0.9, h: 9, pos: V(0, top + 0.1, -3), tilt: 0.5, gain: 0.85 });
  const winT = titleCard('VICTORY', 'Wave 30 cleared  ·  18:42  ·  4 of 4 heroes standing', 'win');
  const loseT = titleCard('DEFEAT', 'The keep fell on wave 17  ·  Your loot is kept  ·  Try again', 'lose');

  // ---- lighting for the defeat dusk; always restored when the scene is not on screen
  const base = { exp: renderer.toneMappingExposure, sun: sun.intensity, col: sun.color.clone() };
  let dim = 0; const dusk = new THREE.Color(0xff8a6a);
  onTick(() => { const d = g.visible ? dim : 0; renderer.toneMappingExposure = lerp(base.exp, base.exp * 0.55, d); sun.intensity = lerp(base.sun, base.sun * 0.5, d); sun.color.copy(base.col).lerp(dusk, d * 0.7); if (!g.visible) dim = 0; });
  let embers = false;
  onTick((dt) => { if (!embers || !g.visible) return; if (Math.random() < dt * 14) { sparks(V(rand(-1.6, 1.6), 0.6, -3 + rand(-0.8, 0.8)), { n: 1, speed: 1.2, dir: V(0, 1, 0), cone: 0.4, color: 0xff8a30, mult: 4, life: 1.8, grav: -1.4, size: 0.7 }); } if (Math.random() < dt * 5) puff(V(rand(-1.4, 1.4), 0.9, -3 + rand(-0.6, 0.6)), { size: 0.9, grow: 2.4, life: 2.6, color: 0x2a2c33, rise: 1.1, drift: 0.5, a0: 0.45 }); });

  // swoop-and-orbit camera for the defeat; moves in real time so slow-mo does not slow it
  let cam = null, camDirty = false;
  const flyCam = (p, t, dur, orbit = false) => { cam = { p0: camera.position.clone(), t0: controls.target.clone(), p1: V(...p), t1: V(...t), a: 0, dur, orbit }; controls.autoRotate = false; camDirty = true; };
  const homeCam = () => { controls.autoRotate = false; if (camDirty) { flyCam(...scenes.ends.cam, 0.9); camDirty = false; } };
  onTick((dt, real) => {
    if (!g.visible) { if (controls.autoRotate) controls.autoRotate = false; cam = null; return; }
    if (!cam) return; cam.a += real / cam.dur; const k = easeOut(clamp(cam.a));
    camera.position.lerpVectors(cam.p0, cam.p1, k); controls.target.lerpVectors(cam.t0, cam.t1, k);
    if (cam.a >= 1) { if (cam.orbit) { controls.autoRotate = true; controls.autoRotateSpeed = 2.4; } cam = null; }
  });

  let run = 0, conf = null, rubble = null;
  const reset = () => {
    run++; if (conf) { conf.stop(); conf = null; } if (rubble) { rubble.stop(); rubble = null; } dim = 0; embers = false; fan.k = 0; winT.hide(); loseT.hide(); S.slow = 1; cam = null;
    castle.visible = true; ruins.visible = false; castle.position.set(0, 0, -3); castle.rotation.set(0, 0, 0);
    resetEnemies(); mobs.forEach((e, i) => { e.pos.copy(e.home); e.c.wrap.rotation.set(0, e.face, 0); e.c.play(i % 2 ? 'Melee_1H_Attack_Chop' : 'Idle_A'); });
    H.forEach((c, i) => { tint(c.body, 1); c.wrap.rotation.set(0, 0, 0); c.wrap.position.set(HX[i], 0, 2.7); c.wrap.scale.setScalar(1); c.play('Idle_A', { fade: 0.1 }); });
  };

  // =============================================================== victory
  // every hero loops its own routine: random move, random speed, random rest, so no two ever line up
  const MOVES = [
    // Knight: proud and strong
    [{ c: 'Cheering' }, { c: 'Melee_2H_Attack_Spinning', spin: 6.28 }, { c: 'Melee_1H_Attack_Jump_Chop', hop: 0.5 }, { c: 'Waving' }, { c: 'Melee_Block_Attack', sway: 1 }, { c: 'Jump_Full_Short', hop: 0 }, { c: 'Push_Ups' }, { c: 'Hammering', sway: 1 }],
    // Ranger: nimble, reels in a fish for fun
    [{ c: 'Ranged_Bow_Release_Up', hop: 0.3, burst: 1 }, { c: 'Cheering' }, { c: 'Jump_Full_Long', hop: 0 }, { c: 'Dodge_Left' }, { c: 'Waving' }, { c: 'Fishing_Catch' }, { c: 'Running_Strafe_Right' }, { c: 'Interact', spin: -6.28 }],
    // Mage: sparkly showoff
    [{ c: 'Ranged_Magic_Summon', burst: 1, hop: 0.25 }, { c: 'Cheering', burst: 1 }, { c: 'Ranged_Magic_Spellcasting_Long', burst: 1, sway: 1 }, { c: 'Use_Item', spin: 6.28 }, { c: 'Waving' }, { c: 'Jump_Full_Short', hop: 0, burst: 1 }, { c: 'Ranged_Magic_Raise', hop: 0.3 }, { seq: ['Sit_Floor_Down', 'Sit_Floor_Idle', 'Sit_Floor_StandUp'], hold: 0.6 }],
    // Rogue: cocky, tired, shows off
    [{ c: 'Melee_Dualwield_Attack_Slice', spin: 6.28 }, { c: 'Cheering' }, { c: 'Throw', hop: 0.3, burst: 1 }, { c: 'Dodge_Backward' }, { c: 'Jump_Full_Long', spin: -6.28 }, { c: 'Melee_Unarmed_Attack_Kick', hop: 0.4 }, { c: 'Sit_Ups' }, { seq: ['Sit_Floor_Down', 'Sit_Floor_Idle', 'Sit_Floor_StandUp'], hold: 1.2 }, { c: 'Waving' }],
  ];
  const dance = async (c, i, ok) => {
    const set = MOVES[i], base = HX[i]; let last = -1;
    await wait(0.2 + i * 0.31 + rand(0, 0.5)); if (!ok()) return;
    while (ok()) {
      let j; do { j = Math.floor(rand(0, set.length)); } while (j === last); last = j;
      const m = set[j], sp = rand(0.85, 1.25), steps = m.seq || [m.c], hold = m.hold || 0;
      const lens = steps.map((n) => Math.max(0.3, c.dur(n) / sp)), d = Math.max(0.6, lens.reduce((a, b) => a + b, 0) + hold), dir = Math.random() < 0.5 ? 1 : -1;
      const playSteps = async () => { for (let s = 0; s < steps.length && ok(); s++) { c.play(steps[s], { once: true, fade: 0.12, speed: sp }); await wait(lens[s] + (m.seq && s === 1 ? hold : 0)); } };
      playSteps();
      tween(d, (k) => {
        if (!ok()) return; const w = c.wrap;
        w.rotation.y = (m.spin ? m.spin * dir * easeOut(k) : 0) + (m.sway ? Math.sin(k * 6.28) * 0.35 : 0);
        w.position.y = m.hop !== undefined ? Math.sin(Math.min(1, k * 1.15) * Math.PI) * (m.hop || 0.45) : 0;
      });
      if (m.burst) after(d * 0.45, () => { if (ok()) { const p = c.wrap.position.clone().setY(2.3); star(p, { size: 0.5, color: [0xffd34d, 0x7dd3ff, 0xff8ad8][Math.floor(rand(0, 3))], v: V(rand(-1, 1), 1.6, rand(-0.5, 0.5)), life: 0.9 }); sparks(p, { n: 12, speed: 3.5, color: 0xffe08a, mult: 5, life: 0.9, grav: 2 }); } });
      await wait(d); if (!ok()) return;
      c.wrap.position.y = 0; c.wrap.rotation.y = 0;
      c.play(Math.random() < 0.5 ? 'Idle_B' : 'Idle_A', { fade: 0.15 }); await wait(rand(0.05, 0.8));
    }
  };
  const victory = async () => {
    reset(); homeCam(); const id = run; const ok = () => id === run;
    setStep(0); sfx.rise();
    H.forEach((c) => c.play('Idle_B', { fade: 0.2 }));
    // the Mage fires the last bolt from the staff tip
    H[2].play('Ranged_Magic_Shoot', { once: true, fade: 0.08 }); await wait(0.32); if (!ok()) return;
    const hitP = lastMob.pos.clone().add(V(0, lastMob.h * 0.55, 0));
    lightning(wpos(tip), hitP, { color: 0x58a6ff, thick: 0.2 }); sfx.zap();
    await wait(0.06); if (!ok()) return;
    setStep(1); slowmo(0.2, 1100); hit(lastMob, V(0, 0, -1), { big: true, dmg: 999, color: 0xffe9a8 }); hitstop(160);
    ring(V(0, 0.06, 0), { r: 11, color: 0xffd27a, life: 1.3, mult: 1.4 }); sfx.boom(0.5);
    // the shock wave drops every other mob exactly when it reaches them
    for (const e of mobs) if (e !== lastMob) { const d = e.pos.length(); after(0.15 + (d / 11) * 1.3, () => { if (ok()) hit(e, e.pos.clone().setY(0).normalize(), { soft: true, dmg: 99, color: 0xffe9a8 }); }); }
    await wait(1.5); if (!ok()) return;
    setStep(2); sfx.fanfare();
    // everyone cheers together first, then each hero drifts into their own routine
    H.forEach((c, i) => { c.play(i % 2 ? 'Cheering' : 'Waving', { once: true, fade: 0.12 }); });
    sfx.rise(); await wait(Math.max(H[0].dur('Cheering'), 1.2) * 0.9); if (!ok()) return;
    H.forEach((c, i) => dance(c, i, ok));
    tween(1.6, (k) => { fan.k = easeOut(k); });
    setStep(3);
    const rain = () => { if (!ok()) return; conf = confetti(g, { n: 220, center: V(0, 0, 0.5), radius: 6.5, y0: 9, life: 8 }); after(7, rain); };
    rain();
    const show = () => { if (!ok()) return; const x = rand(-5, 5), y = rand(6.5, 9), z = rand(-5, -2); firework(V(x * 0.8, 1, z), V(x, y, z), [0xffd34d, 0x7dd3ff, 0xff8ad8, 0x9dffb8, 0xffa040][Math.floor(rand(0, 5))], 0xffffff); after(rand(0.5, 1.4), show); };
    after(0.5, show);
    after(0.9, () => { if (ok()) winT.show(); });
  };

  // =============================================================== defeat
  const defeat = async () => {
    reset(); homeCam(); const id = run; const ok = () => id === run;
    setStep(4); sfx.horn();
    H.forEach((c) => { c.wrap.rotation.y = Math.PI; c.play('Melee_Block', { fade: 0.15 }); });
    // the horde pours in toward the gate
    const gate = V(0, 0, -1.2);
    mobs.forEach((e, i) => { e.c.play('Running_A', { fade: 0.1, speed: rand(0.9, 1.15) }); e.sp = rand(2.8, 3.6); e.tgt = gate.clone().add(V((i % 2 ? 1 : -1) * rand(1.3, 3.4), 0, rand(-0.2, 1.0))); e.c.wrap.rotation.y = face(e.tgt.x - e.pos.x, e.tgt.z - e.pos.z); });
    let arrived = false;
    spawn({ update(dt) {
      if (!ok()) return false; let n = 0;
      for (const e of mobs) { const d = e.tgt.clone().sub(e.pos).setY(0), l = d.length(); if (l > 0.35) { e.pos.addScaledVector(d.normalize(), Math.min(l, e.sp * dt)); n++; } else if (!e.in) { e.in = true; e.c.play('Melee_1H_Attack_Chop', { fade: 0.1 }); } }
      if (n === 0) { arrived = true; return false; } return true;
    } });
    await new Promise((res) => spawn({ update() { if (!ok() || arrived) { res(); return false; } return true; } })); if (!ok()) return;
    setStep(5); tween(3.5, (k) => { dim = k * 0.8; });
    // three blows on the keep, each knocking stone loose
    for (let i = 0; i < 3; i++) {
      const p = V(rand(-1.2, 1.2), 1.2 + i * 0.5, -1.9); sfx.thud(); sfx.crack(); shake(0.3 + i * 0.1); hitstop(60);
      puff(p, { size: 0.8, grow: 2, life: 1.2, color: 0x8a8070, rise: 0.6, a0: 0.45 }); castle.position.x = (i % 2 ? 1 : -1) * 0.05; after(0.07, () => { castle.position.x = 0; });
      H.forEach((c) => c.play('Hit_B', { once: true, fade: 0.05 }));
      await wait(0.75); if (!ok()) return;
    }
    // collapse: the keep shakes, fire bursts from its windows, it sinks and tilts into its own dust while the camera swoops in and orbits
    setStep(6); sfx.gong(); hitstop(220); shake(0.9); slowmo(0.3, 5200);
    flyCam([0, 5.4, 7.6], [0, 1.8, -3], 0.9, true);
    const fires = [[-1.3, 2.4], [1.2, 2.9], [0.2, 4.2], [-0.6, 1.4], [1.5, 1.2]];
    fires.forEach(([x, y], i) => after(i * 0.12, () => { if (!ok()) return; const p = V(x, y, -2.1); burn(() => p, { dur: 6, size: 0.9, color: 0xff7a1a }); explosion(p, 0.7 + i * 0.08, { color: i % 2 ? 0xffa040 : 0xff6a20, dirt: false }); sfx.boom(0.6); sparks(p, { n: 18, speed: 7, color: 0xffb050, mult: 6, life: 0.9 }); }));
    for (let i = 0; i < 20; i++) after(rand(0, 1.4), () => { if (ok()) puff(V(rand(-2.2, 2.2), rand(0.4, 3), -3 + rand(-1.4, 1)), { size: rand(1.2, 2.4), grow: 3, life: rand(2.4, 3.6), color: 0x5a554e, rise: rand(0.6, 1.6), drift: 1.1, a0: 0.5 }); });
    const sink = tween(1.9, (k) => {
      if (!ok()) return; const e = k * k;
      castle.position.set(rand(-0.06, 0.06) * (1 - k) + rand(-0.04, 0.04) * k, -top * 0.1 * e, -3); castle.rotation.set(0.03 * e, 0, 0.05 * Math.sin(k * 3.1));
      if (k > 0.05 && Math.random() < 0.55) { const p = V(rand(-2, 2), top * (1 - e) * rand(0.2, 1), -3 + rand(-1.4, 1.4)); puff(p, { size: 1.3, grow: 3, life: 2, color: 0x8f836f, rise: 0.4, drift: 1.4, a0: 0.45 }); }
      if (Math.random() < 0.15) { shake(0.25); sfx.crack(); }
    });
    await wait(1.6); if (!ok()) return;
    explosion(V(0, 0.8, -3), 3, { color: 0xff8a30 }); explosion(V(0, 3.4, -3), 2, { color: 0xffb050, dirt: false }); flash(V(0, 2, -3), { color: 0xffb070, k: 3, life: 0.4, dist: 14 }); sfx.boom(1); shake(1); hitstop(160);
    rubble = shatter(castle, { origin: V(0, 0.8, -3), speed: 11, life: 40 }); pyro(V(0, 0, -3), { reach: 4.5, alive: ok });
    for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.28; puff(V(Math.cos(a) * 1.6, 0.4, -3 + Math.sin(a) * 1.6), { size: 1.3, grow: 3.2, life: 2.4, color: 0x9a8e78, rise: 0.4, drift: 3.2, a0: 0.34 }); }
    for (let i = 0; i < 18; i++) after(i * 0.07, () => { if (ok()) puff(V(rand(-0.8, 0.8), 1 + i * 0.35, -3 + rand(-0.8, 0.8)), { size: 1.8 + i * 0.1, grow: 3.2, life: 3.4, color: i < 8 ? 0xff8a30 : 0x35322e, fire: i < 8, mult: 2, rise: 1.8, drift: 0.9, a0: 0.55 }); });
    ring(V(0, 0.06, -3), { r: 12, color: 0xb59a74, life: 1.4, mult: 1.2 }); ring(V(0, 0.06, -3), { r: 9, color: 0xffc070, life: 1, mult: 3 });
    await sink; if (!ok()) return;
    embers = true; await wait(0.8); if (!ok()) return;
    mobs.forEach((e, i) => after(rand(0, 0.7), () => { if (ok()) e.c.play(i % 3 ? 'Skeletons_Taunt' : 'Skeletons_Taunt_Longer', { fade: 0.3, speed: rand(0.9, 1.15) }); }));
    setStep(7); sfx.sad();
    H.forEach((c, i) => after(i * 0.45, () => { if (!ok()) return; c.play(i % 2 ? 'Death_B' : 'Death_A', { once: true, fade: 0.1 }); tint(c.body, 0.5); sfx.thud(); sparks(c.wrap.position.clone().setY(0.2), { n: 8, speed: 2.5, color: 0x9a8f7a, mult: 2 }); }));
    after(1.4, () => { if (ok()) loseT.show(); });
  };

  const tidy = () => { reset(); homeCam(); };
  scenes.ends = {
    group: g, title: 'Win and defeat',
    blurb: 'The two moments every run ends on. Both are built from real objects: stone, bodies, light, paper.',
    cam: [[0, 7.2, 13.8], [0, 1.1, -0.2]],
    enter: () => { reset(); setStep(-1); },
    leave: () => { reset(); },
    buttons: [
      ['— Endings —'],
      ['🏆 Victory', victory, 'go'], ['💀 Defeat', defeat, 'go'], ['↩ Reset the scene', tidy],
    ],
    recipeTitle: 'Ending recipes',
    recipe: [
      ['Victory: the last blow.', 'The final mob is hit from the caster\'s hands with a freeze-frame and slow-mo.'],
      ['The shock wave.', 'A gold ring races outward; each mob drops the instant the ring touches it.'],
      ['Celebration.', 'Everyone cheers together, then each hero runs their own routine: cheers, waves, spins, sit-ups, push-ups, a fish catch, rests on the floor. Mobs taunt over the ruins.'],
      ['Paper and fire.', 'Real confetti pieces flutter, flip and land; fireworks climb on a trail then burst.'],
      ['Defeat: the breach.', 'A horn, the horde runs for the gate, heroes brace.'],
      ['Three blows.', 'Each one knocks stone loose; the world dims as the light drains.'],
      ['The collapse.', 'Fire bursts from the windows, then one huge blast. The keep itself splits along its own surfaces into chunks that keep its texture: nothing extra is added, the rubble is exactly the building.'],
      ['Pyrotechnics.', 'Rockets fan out overhead and burst, spark fountains and fire jets ring the base.'],
      ['The fall.', 'Heroes drop one by one and grey out, then the title sinks in slowly.'],
    ],
    rules: ['Victory is bright and fast, defeat is slow and heavy: the same camera, opposite pacing.', 'The title is the last thing to arrive, never the first.', 'Everything that falls, lands: no effect floats with nothing under it.'],
  };
}
