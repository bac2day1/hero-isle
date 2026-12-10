// Boss roster (mini-bosses and big bosses, each with its own look and school of ground magic) and the crowd-budget stress scene.
import {
  THREE, S, rand, clamp, easeOut, V, scene, onTick, spawn, after, sparks, flash, puff, debris, dome, sfx, shake, hitstop,
  load, inst, char, equip, setEmissive, spot, wpos, lightning, popText, ownMats, shadowize, handBone, renderer, camera, controls, sun, stage,
} from '../client/fx-core.js';
import { hud } from '../client/fx-kit.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { earthReady, spike, tremble, blob, wedge, eruptCone, eruptField, setSchool } from '../client/fx-earth.js';

// KayKit characters ship as ~9 separate skinned parts (head, arms, legs...). Fusing them into one mesh per
// character cuts draw calls roughly 9x. The originals stay (hidden) so the effect can be switched off for comparison.
export const fuseParts = (c) => {
  const parts = []; c.body.traverse((o) => { if (o.isSkinnedMesh) parts.push(o); });
  if (parts.length < 2) return;
  const ref = parts[0], bones = ref.skeleton.bones;
  const geos = parts.map((m) => {
    const g = m.geometry.clone(), map = m.skeleton.bones.map((b) => bones.indexOf(b)), si = g.attributes.skinIndex;
    for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) { const v = map[si.getComponent(i, k)]; si.setComponent(i, k, v < 0 ? 0 : v); }
    return g;
  });
  const merged = mergeGeometries(geos, false); if (!merged) return;
  const mesh = new THREE.SkinnedMesh(merged, ref.material); mesh.bind(ref.skeleton, ref.bindMatrix); mesh.castShadow = true; mesh.receiveShadow = true; mesh.visible = false; mesh.frustumCulled = false;
  ref.parent.add(mesh); c.fused = { mesh, parts };
};
const setFused = (c, on) => { if (!c.fused) return; c.fused.mesh.visible = on; c.fused.parts.forEach((p) => { p.visible = !on; }); };

const ROSTER = [
  { id: 'captain', name: 'Bone Captain', tier: 'mini', file: 'Skeleton_Warrior.glb', h: 3.0, tint: 0xd8c8b0, glow: 0xff3a2a, k: 0.35, gear: [['Skeleton_Blade.gltf', 'r'], ['Skeleton_Shield_Small_A.gltf', 'l']], school: 'earth', moves: ['single'], wave: 'Wave 3+', where: 'Guard camps and crossroads', note: 'Hits one hero with a rock spike. Easy to read, teaches dodging.' },
  { id: 'gravedigger', name: 'Gravedigger', tier: 'mini', file: 'Skeleton_Rogue.glb', h: 2.8, tint: 0x8a9a8a, glow: 0x6aff8a, k: 0.5, gear: [['Skeleton_Dagger.gltf', 'r'], ['Skeleton_Dagger.gltf', 'l']], school: 'shadow', moves: ['cone'], wave: 'Wave 4+', where: 'Graveyard clearings, forest edges', note: 'Sweeps a cone of dark spikes. Fast, flanks the base.' },
  { id: 'witch', name: 'Hex Witch', tier: 'mini', file: 'Witch.glb', h: 2.8, tint: 0xb8ffc0, glow: 0x6aff8a, k: 0.3, gear: [['staff.gltf', 'r']], school: 'shadow', moves: ['summon'], wave: 'Wave 5+', where: 'Deep forest', note: 'Raises skeletons out of the ground. Kill her first.' },
  { id: 'warlord', name: 'Warlord Brakk', tier: 'mini', file: 'Barbarian.glb', h: 3.3, tint: 0xffb090, glow: 0xff7a2a, k: 0.25, gear: [['Skeleton_Axe.gltf', 'r']], school: 'earth', moves: ['area'], wave: 'Wave 6+', where: 'Hill forts', note: 'Slams the ground; a small field of rock erupts around him.' },
  { id: 'frost', name: 'Frost Golem', tier: 'big', file: 'FrostGolem.glb', h: 5.0, tint: null, glow: 0x6ad0ff, k: 0.35, gear: [], school: 'frost', moves: ['cone', 'area'], wave: 'Wave 10', where: 'Mountain passes and snow', note: 'Icy rock fans and fields. Freezes whoever it catches.' },
  { id: 'golem', name: 'Skeleton Golem', tier: 'big', file: 'Skeleton_Golem.glb', h: 5.0, tint: null, glow: 0xff5a2a, k: 0.0, gear: [], school: 'earth', moves: ['single', 'cone', 'area'], wave: 'Wave 12', where: 'The boss lair at the far edge', note: 'The classic: three phases, earth attacks, drops the core.' },
  { id: 'reaper', name: 'The Reaper', tier: 'big', file: 'Skeleton_Mage.glb', h: 4.6, tint: 0x9a9ab8, glow: 0x9a6aff, k: 0.7, gear: [['Skeleton_Scythe.gltf', 'r']], school: 'shadow', moves: ['cone', 'single'], wave: 'Wave 16', where: 'Roams, hunts the weakest base', note: 'Fast, walks the map and picks a side to break.' },
  { id: 'lich', name: 'Lich Lord', tier: 'big', file: 'Necromancer.glb', h: 4.4, tint: 0xc8ffd8, glow: 0x6aff8a, k: 0.5, gear: [['Skeleton_Staff.gltf', 'r']], school: 'shadow', moves: ['summon', 'area'], wave: 'Wave 20', where: 'Behind the river, past the bridges', note: 'Summons an army, then crushes the middle.' },
  { id: 'ember', name: 'Ember Colossus', tier: 'big', file: 'Skeleton_Golem.glb', h: 6.4, tint: 0xc07a5a, glow: 0xff5a1a, k: 1.0, gear: [], school: 'fire', moves: ['cone', 'area', 'single'], wave: 'Wave 25', where: 'The final lair. Core and extract.', note: 'Final boss: burning rock, bigger fields, hotter phases.' },
];

export default async function roster(ctx) {
  await earthReady;
  const { scenes, setStep, wait, goCam } = ctx;
  const tween = (dur, fn) => new Promise((res) => { let a = 0; spawn({ update(dt) { a += dt; const k = clamp(a / dur); fn(k); if (k >= 1) { res(); return false; } return true; } }); });
  const grass = (r) => { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 64), new THREE.MeshStandardMaterial({ color: 0x6f9a3c, roughness: 1 })); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m; };
  const tintTo = (c, hex) => { const col = new THREE.Color(hex); c.body.traverse((m) => { if (!m.material) return; for (const x of [].concat(m.material)) if (x.color && x.userData.base) x.color.copy(x.userData.base).multiply(col); }); };

  // =========================================================================== boss roster
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  g.add(grass(26));
  const homes = [V(-2.8, 0, 3.4), V(2.8, 0, 3.4)];
  const mkHero = async (file, h, i, gear) => { const c = await char(file, h); c.wrap.position.copy(homes[i]); c.wrap.rotation.y = Math.PI; c.play('Idle_A'); g.add(c.wrap); for (const [f, side, o] of gear) await equip(c, f, side, o); return c; };
  const H = [await mkHero('Knight.glb', 1.75, 0, [['sword_1handed.gltf', 'r']]), await mkHero('Mage.glb', 1.7, 1, [['staff.gltf', 'r']])];

  const state = { def: null, run: 0, mode: 'solo' };
  const plate = hud('<div class="rp"></div>', 'left:50%;top:12px;transform:translateX(-50%)');
  const setPlate = (d) => {
    const mini = d.tier === 'mini', col = mini ? '#ffb347' : '#ff5a4a';
    plate.el.firstChild.innerHTML = `<div style="width:min(78vw,420px);text-align:center;text-shadow:0 1px 3px #000">
      <div style="font-size:11px;letter-spacing:.16em"><b style="background:${col};color:#1a1208;padding:1px 8px;border-radius:9px">${mini ? 'MINI-BOSS' : 'BOSS'}</b> &nbsp;${d.wave} · ${d.where}</div>
      <div style="font-size:20px;font-weight:800;letter-spacing:.08em;margin-top:3px">${d.name.toUpperCase()}</div>
      <div style="position:relative;height:10px;margin-top:4px;border-radius:6px;background:#14161ccc;border:1px solid #ffffff55;overflow:hidden"><div style="position:absolute;inset:0;background:linear-gradient(#ff6a4a,#b8281a)"></div>
      ${(mini ? [50] : [33.3, 66.6]).map((p) => `<div style="position:absolute;left:${p}%;top:0;bottom:0;width:2px;background:#000a"></div>`).join('')}</div>
      <div style="font-size:11px;opacity:.85;margin-top:4px">${d.note}</div></div>`;
  };

  const addEyes = (c, color, h) => {
    const head = c.body.getObjectByName('head'); if (!head) return;
    const s = 1 / (c.body.scale.x || 1), r = 0.028 * (h / 2.8) * s * 1.0;
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), toneMapped: false });
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mat); e.position.set(sx * r * 2.6, r * 3.2, r * 7.5); head.add(e); }
  };
  const build = async (d) => {
    if (d.c) return d.c;
    const c = await char(d.file, d.h); g.add(c.wrap); c.wrap.visible = false; c.play('Idle_A', { fade: 0 });
    if (d.tint) tintTo(c, d.tint);
    for (const [f, side, o] of d.gear) await equip(c, f, side, o);
    addEyes(c, d.glow, d.h);
    d.c = c; d.rs = clamp(d.h / 5, 0.7, 1.25); return c;
  };
  const minions = []; // reusable summoned skeletons
  const getMinions = async () => {
    while (minions.length < 5) { const c = await char('Skeleton_Minion.glb', 1.3); await equip(c, 'Skeleton_Blade.gltf', 'r'); c.wrap.visible = false; g.add(c.wrap); minions.push(c); }
    return minions;
  };
  const bossAt = (d) => V(0, 0, d.tier === 'mini' ? -0.8 : -3.6);
  const hideAll = () => { for (const d of ROSTER) if (d.c) { d.c.wrap.visible = false; d.c.mixer.sleep = true; } minions.forEach((m) => { m.wrap.visible = false; m.mixer.sleep = true; }); };
  const heroHome = () => H.forEach((c, i) => { c.wrap.position.copy(homes[i]); c.wrap.rotation.set(0, Math.PI, 0); c.play('Idle_A', { fade: 0.1 }); });

  const enter = async (d) => {
    const id = ++state.run, ok = () => id === state.run; state.mode = 'solo'; state.def = d; hideLabels();
    hideAll(); heroHome(); setSchool(d.school); setPlate(d); plate.on(); setStep(0);
    const c = await build(d); if (!ok()) return false;
    const bo = bossAt(d); c.mixer.sleep = false; c.wrap.visible = true; c.wrap.rotation.set(0, 0, 0); setEmissive(c.wrap, 0, 0);
    c.play('Spawn_Ground', { once: true, fade: 0 }); sfx.rumble(); shake(0.3);
    tremble(g, blob(bo, 1.4 + d.h * 0.45), { n: 12 + Math.round(d.h * 4), dur: 1.3, lift: 0.8 });
    for (let i = 0; i < 4; i++) after(i * 0.2, () => { sfx.thud(); debris(bo.clone().add(V(rand(-1.2, 1.2), 0.2, rand(-1, 1))), { n: 6, speed: 4.5, size: 0.18, colors: [0x6b4a2a, 0x4f3a24, 0x7a6a50], up: 1.5 }); });
    await tween(1.3, (k) => { c.wrap.position.set(bo.x, -d.h * 0.9 * (1 - easeOut(k)), bo.z); if (Math.random() < 0.4) puff(V(bo.x + rand(-1, 1), 0.2, bo.z + rand(-1, 1)), { size: 0.9, grow: 2, life: 1.3, color: 0x8a7a60, rise: 0.7, a0: 0.4 }); });
    if (!ok()) return false;
    c.wrap.position.copy(bo); sfx.gong(); shake(d.tier === 'big' ? 0.7 : 0.3); if (d.k) { tween(0.8, (k) => setEmissive(c.wrap, d.glow, d.k * 0.5 * Math.sin(k * Math.PI))); }
    c.play('Melee_2H_Attack_Spin', { once: true, fade: 0.08 }); after(1.1, () => ok() && c.play('Idle_A', { fade: 0.3 }));
    H.forEach((h, i) => { const p0 = h.wrap.position.clone(); tween(0.5, (k) => { h.wrap.position.z = p0.z + Math.sin(k * Math.PI) * 0.6; }); h.play('Hit_A', { once: true, fade: 0.05 }); after(0.5, () => h.play('Idle_A', { fade: 0.2 })); });
    await wait(1.3); return ok();
  };

  const back = () => H.forEach((c, i) => { const p0 = c.wrap.position.clone(); tween(0.5, (k) => c.wrap.position.lerpVectors(p0, homes[i], easeOut(k))); c.play('Idle_A', { fade: 0.2 }); });
  const hop = (c, dx, dz, hgt, T) => { const p0 = c.wrap.position.clone(); c.play('Jump_Full_Short', { once: true, fade: 0.05 }); tween(T, (k) => c.wrap.position.set(p0.x + dx * easeOut(k), Math.sin(k * Math.PI) * hgt, p0.z + dz * easeOut(k))); };
  const hurt = (c, dx, dz) => { const p0 = c.wrap.position.clone(); c.play('Hit_B', { once: true, fade: 0.04 }); popText(wpos(c.body).add(V(0, 2.1, 0)), '-' + Math.round(rand(60, 120)), { color: '#ff6a3d', size: 0.8 }); tween(0.7, (k) => c.wrap.position.set(p0.x + dx * easeOut(k), Math.sin(k * Math.PI) * 1.4, p0.z + dz * easeOut(k))); };

  const move = async (d, kind) => {
    const id = state.run, ok = () => id === state.run, c = d.c, bo = bossAt(d), rs = d.rs, tele = 1.2;
    setSchool(d.school); heroHome();
    if (kind === 'single') {
      const t = H[0], tp = homes[0].clone();
      c.play('Melee_2H_Attack_Chop', { once: true, fade: 0.1, speed: 0.55 }); sfx.rumble();
      tremble(g, blob(tp, 1.1), { n: 16, dur: tele, lift: 0.7 }); after(tele - 0.5, () => hop(t, -2.2, 0.4, 0.9, 0.55));
      await wait(tele); if (!ok()) return; spike(g, tp, { h: 3.2 * Math.max(0.8, rs), w: 1.2, hold: 0.6 });
    } else if (kind === 'cone') {
      const t = H[1], ang = Math.atan2(t.wrap.position.x - bo.x, t.wrap.position.z - bo.z), half = 0.3;
      c.play('Melee_2H_Attack_Slice', { once: true, fade: 0.1, speed: 0.55 }); sfx.rumble();
      tremble(g, wedge(bo, ang, half, 1.4, 6 + 3 * rs), { n: 34, dur: tele, lift: 0.8 }); await wait(tele); if (!ok()) return;
      eruptCone(g, bo, ang, half, 1.4, 5.8 + 3 * rs); shake(0.1); after(0.4, () => hurt(t, 1.2, 1.2));
    } else if (kind === 'area') {
      const r = 3.4 + 3 * rs, c0 = bo.clone().add(V(0, 0, 3.2 + rs));
      c.play('Melee_2H_Attack_Spin', { once: true, fade: 0.1, speed: 0.55 }); sfx.rumble();
      tremble(g, blob(c0, r), { n: 40, dur: tele, lift: 1.2 }); await wait(tele - 0.05); if (!ok()) return;
      H.forEach((h, i) => after(i * 0.05, () => hop(h, 0, 0, 1.3, 1.1))); eruptField(g, c0, r - 0.2, bo, { hold: 0.45 });
    } else if (kind === 'summon') {
      const ms = await getMinions(); if (!ok()) return;
      c.play('Ranged_Magic_Summon', { once: true, fade: 0.1 }); sfx.rumble();
      ms.forEach((m, i) => {
        const a = (i / ms.length) * 3.1 + 0.05, p = V(bo.x + Math.cos(a) * (3.4 + rs), 0, bo.z + 1.2 + Math.sin(a) * (2.6 + rs));
        after(i * 0.22, () => {
          if (!ok()) return; tremble(g, blob(p, 0.9), { n: 8, dur: 0.8, lift: 0.5 });
          after(0.6, () => { if (!ok()) return; m.mixer.sleep = false; m.wrap.visible = true; m.wrap.position.set(p.x, -1.2, p.z); m.wrap.rotation.y = Math.atan2(homes[0].x - p.x, homes[0].z - p.z); m.play('Spawn_Ground', { once: true, fade: 0 }); sfx.thud(); sparks(p.clone().setY(0.3), { n: 12, speed: 4, color: 0x8aff9a, mult: 4, life: 0.8 }); tween(0.9, (k) => { m.wrap.position.y = -1.2 * (1 - easeOut(k)); }); after(1.1, () => m.play('Running_B', { fade: 0.2 })); });
        });
      });
      await wait(3.2); if (!ok()) return;
      ms.forEach((m, i) => after(i * 0.12, () => { m.play('Death_A', { once: true, fade: 0.1 }); after(1.2, () => { tween(0.8, (k) => { m.wrap.position.y = -1.3 * k; }).then(() => { m.wrap.visible = false; m.mixer.sleep = true; }); }); }));
    }
    await wait(1.4); if (!ok()) return; c.play('Idle_A', { fade: 0.3 }); back(); await wait(0.5);
  };
  const doMove = async (kind) => { if (!state.def || state.mode !== 'solo' || !state.def.c?.wrap.visible) await enter(state.def || ROSTER[5]); if (state.def) await move(state.def, kind); };
  const combo = async () => { const d = state.def || ROSTER[5]; if (!(await enter(d))) return; const id = state.run; for (const k of d.moves) { if (id !== state.run) return; await move(d, k); } };

  // ---- lineup: every boss side by side next to a hero for scale
  const labs = document.createElement('div'); labs.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden'; stage.appendChild(labs);
  const labEls = ROSTER.map((d) => { const e = document.createElement('div'); e.style.cssText = 'position:absolute;transform:translate(-50%,0);text-align:center;white-space:nowrap;font:700 10px/1.25 system-ui,sans-serif;color:#fff;background:rgba(15,20,32,.8);padding:2px 6px;border-radius:6px;border:1px solid rgba(255,255,255,.22);display:none'; e.innerHTML = `<b style="color:${d.tier === 'mini' ? '#ffb347' : '#ff7a6a'}">${d.tier === 'mini' ? 'MINI' : 'BOSS'}</b> ${d.name}<br><span style="opacity:.7;font-weight:500">${d.wave}</span>`; labs.appendChild(e); return e; });
  const hideLabels = () => labEls.forEach((e) => { e.style.display = 'none'; });
  const MINIS = ROSTER.filter((x) => x.tier === 'mini').length;
  const LX = ROSTER.map((d, i) => (d.tier === 'mini' ? -6.3 + i * 4.2 : -13 + (i - MINIS) * 6.5));
  const LZ = ROSTER.map((d) => (d.tier === 'mini' ? 7 : -6));
  const proj = V();
  onTick(() => { if (!g.visible || state.mode !== 'lineup') return; const w = stage.clientWidth, h = stage.clientHeight; ROSTER.forEach((d, i) => { proj.set(LX[i], 0, LZ[i] + 1.4).project(camera); const e = labEls[i]; e.style.display = 'block'; e.style.left = ((proj.x * 0.5 + 0.5) * w) + 'px'; e.style.top = ((-proj.y * 0.5 + 0.5) * h) + 'px'; }); });
  const lineup = async () => {
    const id = ++state.run; state.mode = 'lineup'; state.def = null; plate.off(); hideAll(); setStep(1);
    for (const d of ROSTER) { await build(d); if (id !== state.run) return; }
    ROSTER.forEach((d, i) => { const c = d.c; c.wrap.visible = true; c.mixer.sleep = false; c.wrap.position.set(LX[i], 0, LZ[i]); c.wrap.rotation.set(0, 0, 0); setEmissive(c.wrap, 0, 0); c.play(i % 2 ? 'Idle_B' : 'Idle_A', { fade: 0 }); c.mixer.update(rand(0, 2)); });
    H.forEach((h, i) => { h.wrap.position.set(-13 + i * 1.6, 0, 11); h.wrap.rotation.set(0, 0, 0); });
    goCam([0, 15, 40], [0, 1.5, 0]);
  };
  scenes.roster = {
    group: g, title: 'Bosses and mini-bosses', noGround: true,
    blurb: 'Nine bosses built from the KayKit characters with a tint, glowing eyes, held weapons and their own school of ground magic. Four mini-bosses guard the map; five big bosses arrive by wave and by place.',
    cam: [[0, 7.5, 16], [0, 2, -1]],
    enter: () => { scene.fog.near = 40; scene.fog.far = 90; camera.far = 140; camera.updateProjectionMatrix(); controls.maxDistance = 60; Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 80 }); sun.shadow.camera.updateProjectionMatrix(); setStep(-1); lineup(); },
    leave: () => { state.run++; plate.off(); hideLabels(); hideAll(); scene.fog.near = 26; scene.fog.far = 60; camera.far = 120; camera.updateProjectionMatrix(); controls.maxDistance = 22; Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); sun.shadow.camera.updateProjectionMatrix(); setSchool('earth'); },
    buttons: [
      ['— Compare —'], ['▦ Lineup of all nine', lineup, 'go'],
      ['— Mini-bosses —'], ...ROSTER.filter((d) => d.tier === 'mini').map((d) => [d.name, () => enter(d)]),
      ['— Big bosses —'], ...ROSTER.filter((d) => d.tier === 'big').map((d) => [d.name, () => enter(d)]),
      ['— Attacks (chosen boss) —'], ['🪨 Single target', () => doMove('single')], ['🔺 Cone', () => doMove('cone')], ['🌋 Area', () => doMove('area')], ['💀 Summon', () => doMove('summon')], ['▶ Signature combo', combo, 'go'],
    ],
    recipeTitle: 'Boss roster',
    recipe: [
      ['Look.', 'Same KayKit skeleton rig, new body: tint, scale, glowing eyes and held weapons. Big bosses are 4 to 6 heroes tall.'],
      ['Mini-bosses.', 'Guard the lairs on the map from wave 3. One signature move, one chest. Killable by a small team.'],
      ['Big bosses.', 'Arrive on set waves or at the far lairs. Three phases, a combo of moves, and the core when they fall.'],
      ['Schools.', 'Earth (rock), frost (icy rock), fire (burning rock) and shadow (dark rock with green embers). Each warns with pebbles lifting off the exact ground it will hit.'],
      ['Moves.', 'Single target = one spike, cone = a fan racing out, area = a field rolling out, summon = skeletons claw out of the ground.'],
    ],
    rules: ['No circles or flat shapes: the warning is the ground itself coming alive.', 'Every move has a roughly one second warning, enough to hop out.', 'Each boss has a wave and a place, so players know what to prepare for.'],
  };

  // =========================================================================== crowd budget
  const sg = new THREE.Group(); scene.add(sg); sg.visible = false; sg.add(grass(60));
  const keep = await inst('building_castle_blue.gltf'); keep.scale.setScalar(1.6); sg.add(keep);
  const MOBF = ['Skeleton_Warrior.glb', 'Skeleton_Minion.glb', 'Skeleton_Rogue.glb', 'Skeleton_Warrior.glb', 'Skeleton_Mage.glb'];
  const HEROF = [['Knight.glb', [['sword_1handed.gltf', 'r']]], ['Ranger.glb', [['bow_withString.gltf', 'l', { rot: [0, 0, Math.PI] }]]], ['Mage.glb', [['staff.gltf', 'r']]], ['Rogue.glb', [['Skeleton_Dagger.gltf', 'r']]], ['Barbarian.glb', []], ['Knight.glb', [['sword_2handed.gltf', 'r']]], ['Mage.glb', [['wand.gltf', 'r']]], ['Engineer.glb', [['hammer.gltf', 'r']]]];
  const cfg = { m: 0, t: 0, h: 0, lod: true, mobShadow: true, merge: true };
  const mobs = [], towers = [], heroes = [], shots = [];
  const ballGeo = new THREE.IcosahedronGeometry(0.2, 1), ballMat = new THREE.MeshStandardMaterial({ color: 0x20242c, metalness: 0.6, roughness: 0.4 });
  const nearestMob = (p, r) => { let b = null, bd = r * r; for (let i = 0; i < cfg.m; i++) { const m = mobs[i]; if (!m || m.dead) continue; const dx = m.pos.x - p.x, dz = m.pos.z - p.z, d = dx * dx + dz * dz; if (d < bd) { bd = d; b = m; } } return b; };
  const hurtMob = (m, p, k = 1) => {
    if (!m || m.dead) return; m.hp -= k; sparks(p, { n: 5, speed: 5, color: 0xffd27a, mult: 5, life: 0.4 });
    if (Math.random() < 0.25) popText(p.clone().add(V(0, 0.6, 0)), String(10 + Math.round(rand(0, 30))), { color: '#ffd34d', size: 0.5 });
    if (m.hp <= 0) { m.dead = true; m.t = 0; m.c.play(Math.random() < 0.5 ? 'Death_A' : 'Death_B', { once: true, fade: 0.05 }); }
  };
  const spawnPos = (m) => { const a = rand(0, 6.283), r = rand(26, 34); m.pos.set(Math.cos(a) * r, 0, Math.sin(a) * r); m.hp = 2 + Math.floor(rand(0, 3)); m.dead = false; m.t = 0; m.state = 'walk'; m.c.wrap.visible = true; m.c.wrap.scale.setScalar(1); m.c.play('Running_B', { fade: 0.1 }); };
  const ensureMobs = async (n) => {
    while (mobs.length < n) {
      const i = mobs.length, f = MOBF[i % MOBF.length], c = await char(f, 1.35 * rand(0.9, 1.2)); sg.add(c.wrap);
      if (f !== 'Skeleton_Mage.glb') await equip(c, i % 3 ? 'Skeleton_Blade.gltf' : 'Skeleton_Axe.gltf', 'r'); fuseParts(c); setFused(c, cfg.merge);
      const m = { c, pos: V(), sp: rand(1.6, 3.0), ph: rand(0, 6), hp: 2, dead: false, t: 0, state: 'walk', skip: 1 }; c.mixer.sleep = true; c.wrap.visible = false; mobs.push(m); spawnPos(m); c.mixer.update(rand(0, 1));
    }
  };
  const ensureHeroes = async (n) => {
    while (heroes.length < n) {
      const i = heroes.length, [f, gear] = HEROF[i % HEROF.length], c = await char(f, 1.7); sg.add(c.wrap);
      for (const [fl, side, o] of gear) await equip(c, fl, side, o); fuseParts(c); setFused(c, cfg.merge);
      const a = (i / 8) * 6.283, r = 4.6; c.wrap.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); c.play('Idle_A'); c.mixer.sleep = true; c.wrap.visible = false;
      const tipN = f === 'Mage.glb' ? spot(handBone(c, 'r'), 0, 0.9, 0) : null;
      heroes.push({ c, f, pos: c.wrap.position, cd: rand(0.2, 1.2), tip: tipN, i });
    }
  };
  const ensureTowers = async (n) => {
    while (towers.length < n) {
      const i = towers.length, ring = i % 3, k = Math.floor(i / 3), tot = Math.ceil(n / 3) + 6;
      const o = await inst('building_tower_cannon_blue.gltf'); o.scale.setScalar(1.1); const a = (k / tot) * 6.283 + ring * 0.7, r = 8 + ring * 3.6;
      const wrap = new THREE.Group(); wrap.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); wrap.add(o); sg.add(wrap); wrap.visible = false;
      towers.push({ wrap, turret: o.getObjectByName('cannon_turret_blue'), pos: wrap.position, kind: i % 3, cd: rand(0.2, 2), yaw: 0 });
    }
  };
  const lodApply = () => { const cp = camera.position; mobs.forEach((m) => { const d = m.pos.distanceTo(cp); m.c.mixer.skip = !cfg.lod ? 1 : d < 16 ? 1 : d < 30 ? 2 : 4; const sh = cfg.mobShadow && (!cfg.lod || d < 26); if (m.sh !== sh) { m.sh = sh; m.c.body.traverse((x) => { if (x.isMesh || x.isSkinnedMesh) x.castShadow = sh; }); } }); };
  const shadowApply = () => { mobs.forEach((m) => { m.sh = null; }); lodApply(); };
  const apply = async (m, t, h) => {
    cfg.m = m; cfg.t = t; cfg.h = h; await Promise.all([ensureMobs(m), ensureTowers(t), ensureHeroes(h)]);
    mobs.forEach((x, i) => { const on = i < m; x.c.wrap.visible = on && !x.hidden; x.c.mixer.sleep = !on; }); towers.forEach((x, i) => { x.wrap.visible = i < t; }); heroes.forEach((x, i) => { x.c.wrap.visible = i < h; x.c.mixer.sleep = i >= h; });
    mobs.forEach((x, i) => { if (i < m && !x.dead && x.pos.lengthSq() < 1) spawnPos(x); }); shadowApply(); lodApply();
  };
  const dir = V();
  onTick((dt) => {
    if (!sg.visible || !dt) return;
    for (let i = 0; i < cfg.m; i++) {
      const m = mobs[i]; if (!m) continue; const w = m.c.wrap;
      if (m.dead) { m.t += dt; if (m.t > 1.4) w.position.y = -(m.t - 1.4) * 1.2; if (m.t > 2.2) { spawnPos(m); w.position.y = 0; } else continue; }
      const r = Math.hypot(m.pos.x, m.pos.z);
      if (r > 4.4) { dir.set(-m.pos.x, 0, -m.pos.z).multiplyScalar(1 / r); const sw = Math.sin(S.time * 1.3 + m.ph) * 0.5; m.pos.x += (dir.x - dir.z * sw) * m.sp * dt; m.pos.z += (dir.z + dir.x * sw) * m.sp * dt; w.rotation.y = Math.atan2(dir.x - dir.z * sw, dir.z + dir.x * sw); }
      else if (m.state !== 'atk') { m.state = 'atk'; m.c.play(i % 2 ? 'Melee_1H_Attack_Chop' : 'Melee_1H_Attack_Slice_Horizontal', { fade: 0.15 }); w.rotation.y = Math.atan2(-m.pos.x, -m.pos.z); }
      w.position.set(m.pos.x, 0, m.pos.z);
    }
    for (let i = 0; i < cfg.t; i++) {
      const t = towers[i]; if (!t) continue; t.cd -= dt; const tg = nearestMob(t.pos, 18);
      if (tg) { const want = Math.atan2(tg.pos.x - t.pos.x, tg.pos.z - t.pos.z); let d = want - t.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); t.yaw += d * Math.min(1, dt * 6); t.turret.rotation.y = t.yaw; }
      if (t.cd > 0 || !tg) continue; t.cd = rand(1.2, 2.4); const from = t.pos.clone().add(V(Math.sin(t.yaw) * 0.9, 2.3, Math.cos(t.yaw) * 0.9)), to = tg.pos.clone().setY(0.9);
      if (t.kind === 1) { lightning(from, to, { color: 0x58a6ff, thick: 0.1 }); hurtMob(tg, to, 2); }
      else { sparks(from, { n: 6, speed: 4, dir: to.clone().sub(from).normalize(), cone: 0.4, color: 0xffa040, mult: 6, life: 0.3 }); flash(from, { color: 0xffa040, k: 4, life: 0.1, dist: 4 }); puff(from, { size: 0.5, grow: 1.6, life: 0.8, color: 0x666a74, rise: 0.4, a0: 0.4 }); const b = new THREE.Mesh(ballGeo, ballMat); b.position.copy(from); sg.add(b); shots.push({ b, from, to, a: 0, T: from.distanceTo(to) / 24 + 0.15, mob: tg }); }
    }
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i]; s.a += dt; const k = Math.min(1, s.a / s.T); s.b.position.lerpVectors(s.from, s.to, k); s.b.position.y += Math.sin(k * Math.PI) * 1.4;
      if (k >= 1) { sg.remove(s.b); shots.splice(i, 1); sparks(s.to, { n: 12, speed: 6, color: 0xffb060, mult: 6, life: 0.5 }); dome(s.to, { r: 0.8, color: 0xffa040, life: 0.2, mult: 3 }); if (Math.random() < 0.4) puff(s.to, { size: 0.8, grow: 2, life: 0.9, color: 0x6a6a70, rise: 0.6, a0: 0.4 }); hurtMob(s.mob, s.to, 2); }
    }
    for (let i = 0; i < cfg.h; i++) {
      const hr = heroes[i]; if (!hr) continue; hr.cd -= dt; if (hr.cd > 0) continue; const tg = nearestMob(hr.pos, 10); if (!tg) { hr.cd = 0.4; continue; } hr.cd = rand(0.8, 1.5);
      hr.c.wrap.rotation.y = Math.atan2(tg.pos.x - hr.pos.x, tg.pos.z - hr.pos.z); const to = tg.pos.clone().setY(0.9);
      if (hr.f === 'Mage.glb') { hr.c.play('Ranged_Magic_Shoot', { once: true, fade: 0.05 }); const from = wpos(hr.tip); lightning(from, to, { color: 0x9a6aff, thick: 0.12 }); hurtMob(tg, to, 2); }
      else if (hr.f === 'Ranger.glb') { hr.c.play('Ranged_Bow_Release', { once: true, fade: 0.05 }); sparks(to, { n: 6, speed: 4, color: 0xffe3a0, mult: 5, life: 0.3 }); hurtMob(tg, to, 1); }
      else { hr.c.play(hr.i % 2 ? 'Melee_1H_Attack_Slice_Diagonal' : 'Melee_1H_Attack_Chop', { once: true, fade: 0.05 }); after(0.25, () => { sparks(to, { n: 8, speed: 5, color: 0xffd27a, mult: 6, life: 0.4 }); hurtMob(tg, to, 2); }); }
      after(0.7, () => hr.c.play('Idle_A', { fade: 0.2 }));
    }
  });

  // ---- readout and benchmark
  const meter = hud('<div class="sm" style="min-width:210px;font:600 11px/1.5 system-ui,sans-serif;background:rgba(12,18,30,.82);border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:8px 10px"></div>', 'left:10px;top:10px');
  const bench = hud('<div class="sb" style="font:600 11px/1.5 system-ui,sans-serif;background:rgba(12,18,30,.88);border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:8px 12px;min-width:300px"></div>', 'right:10px;top:10px');
  let calls = 0, tris = 0, acc = 0, rec = null, results = [];
  const verdict = (ms) => ms < 7 ? ['#7dffa0', 'smooth'] : ms < 12 ? ['#d6ff7a', 'fine'] : ms < 17 ? ['#ffd34d', 'tight'] : ['#ff6a4a', 'too heavy'];
  onTick((dt, real) => {
    if (!sg.visible) { meter.off(); bench.off(); return; }
    meter.on(); calls = renderer.info.render.calls; tris = renderer.info.render.triangles; renderer.info.reset(); acc += real;
    if (rec) { rec.sum += S.cpu; rec.calls += calls; rec.tris += tris; rec.n++; }
    if (acc > 0.4) { acc = 0; const [col, word] = verdict(S.cpu); meter.el.firstChild.innerHTML = `<div style="opacity:.75;letter-spacing:.1em;font-size:10px">ON SCREEN</div>${cfg.m} mobs · ${cfg.t} towers · ${cfg.h} heroes<div style="margin-top:4px">CPU <b style="color:${col}">${S.cpu.toFixed(1)} ms</b> <span style="opacity:.8">${word}</span></div><div style="opacity:.85">Draw calls ${calls} · triangles ${Math.round(tris / 1000)}k</div><div style="opacity:.6;font-weight:500;font-size:10px">${cfg.lod ? 'Far units animate less often' : 'All units fully animated'} · mob shadows ${cfg.mobShadow ? 'on' : 'off'} · parts ${cfg.merge ? 'fused' : 'separate'}</div>`; }
  });
  renderer.info.autoReset = false;
  let lodT = 0; onTick((dt, real) => { if (!sg.visible) return; lodT += real; if (lodT > 0.5) { lodT = 0; lodApply(); } });

  const steps = [[50, 8, 2], [100, 16, 4], [150, 24, 8], [220, 32, 8], [300, 40, 8]];
  let benchRun = 0;
  const mergeApply = () => { mobs.forEach((m) => setFused(m.c, cfg.merge)); heroes.forEach((h) => setFused(h.c, cfg.merge)); };
  const runBench = async () => {
    const id = ++benchRun; results = []; bench.on(); const el = bench.el.firstChild;
    const plan = [...steps.map((s) => [...s, true, true, true]), [150, 24, 8, false, true, true], [150, 24, 8, true, false, true], [150, 24, 8, true, true, false]];
    for (const [m, t, h, lod, sh, mg] of plan) {
      cfg.lod = lod; cfg.mobShadow = sh; cfg.merge = mg; await apply(m, t, h); mergeApply(); if (id !== benchRun) return;
      el.innerHTML = `<b>Testing</b> ${m} mobs · ${t} towers · ${h} heroes…` + render(); await wait(1.2); rec = { sum: 0, calls: 0, tris: 0, n: 0 }; await wait(3.2); const r = rec; rec = null; if (id !== benchRun) return;
      results.push({ m, t, h, lod, sh, mg, ms: r.sum / Math.max(1, r.n), calls: Math.round(r.calls / Math.max(1, r.n)), tris: Math.round(r.tris / Math.max(1, r.n)) }); el.innerHTML = '<b>Benchmark</b>' + render();
    }
    cfg.lod = true; cfg.mobShadow = true; cfg.merge = true; mergeApply(); shadowApply();
    el.innerHTML = '<b>Benchmark done</b>' + render(); window.fxlab.stress = results;
  };
  const render = () => '<table style="border-collapse:collapse;margin-top:4px;width:100%">' + results.map((r) => { const [col, w] = verdict(r.ms); return `<tr><td style="padding:1px 6px 1px 0">${r.m}·${r.t}·${r.h}${r.lod ? '' : ' no-LOD'}${r.sh ? '' : ' no-shadow'}${r.mg ? '' : ' no-merge'}</td><td style="color:${col};text-align:right">${r.ms.toFixed(1)} ms</td><td style="text-align:right;opacity:.8;padding-left:6px">${r.calls} calls</td><td style="opacity:.8;padding-left:6px">${w}</td></tr>`; }).join('') + '</table>';

  const preset = (m, t, h) => async () => { benchRun++; rec = null; bench.off(); await apply(m, t, h); };
  scenes.stress = {
    group: sg, title: 'Crowd budget', noGround: true,
    blurb: 'A stress test for your "150 mobs, two dozen towers, 8 heroes" battle: real KayKit characters walk in from every side, towers and heroes fire with full effects, and the meter shows the cost.',
    cam: [[0, 24, 32], [0, 0, 0]],
    enter: async () => {
      scene.fog.near = 60; scene.fog.far = 150; camera.far = 220; camera.updateProjectionMatrix(); controls.maxDistance = 90; controls.minDistance = 4;
      Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 80 }); sun.shadow.camera.updateProjectionMatrix(); sun.position.set(-14, 26, 14);
      await apply(cfg.m || 50, cfg.t || 8, cfg.h || 4);
    },
    leave: () => { benchRun++; rec = null; meter.off(); bench.off(); scene.fog.near = 26; scene.fog.far = 60; camera.far = 120; camera.updateProjectionMatrix(); controls.maxDistance = 22; controls.minDistance = 3; Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); sun.shadow.camera.updateProjectionMatrix(); sun.position.set(-6, 12, 7); mobs.forEach((m) => { m.c.mixer.sleep = true; }); heroes.forEach((h) => { h.c.mixer.sleep = true; }); },
    buttons: [
      ['— Crowd size —'], ['Light: 50 · 8 · 2', preset(50, 8, 2)], ['Busy: 100 · 16 · 4', preset(100, 16, 4)], ['Your target: 150 · 24 · 8', preset(150, 24, 8), 'go'], ['Heavy: 220 · 32 · 8', preset(220, 32, 8)], ['Extreme: 300 · 40 · 8', preset(300, 40, 8)],
      ['— Savings —'], ['Far units animate less: on / off', () => { cfg.lod = !cfg.lod; lodApply(); }], ['Mob shadows: on / off', () => { cfg.mobShadow = !cfg.mobShadow; shadowApply(); }], ['Fuse body parts: on / off', () => { cfg.merge = !cfg.merge; mergeApply(); }],
      ['— Measure —'], ['📊 Run the full benchmark (about 35 s)', runBench, 'go'],
    ],
    recipeTitle: 'What the meter means',
    recipe: [
      ['CPU ms.', 'Time the browser spends preparing each frame. Under 7 is smooth, under 12 is fine, over 17 will stutter on a laptop. The graphics card is measured separately.'],
      ['Draw calls.', 'How many separate pieces the screen is built from. Under about 600 is comfortable on a laptop.'],
      ['Savings.', 'Far units animate every 2nd or 4th frame and stop casting shadows; fusing each character into one piece cuts draw calls about 3x; shadows are the biggest single cost.'],
    ],
    rules: ['Everything on screen is real: skinned characters, held weapons, towers, bolts, sparks and smoke.', 'Dial effects down by distance and by crowd size, not by removing them.'],
  };
}
