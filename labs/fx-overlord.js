// Overlords: the commander behind a wave. Human or bot. Each one has a look, a lore line, a living aura that
// grows as it charges, and four attacks (single, cone, area, signature). No circles or flat shapes anywhere:
// warnings are the ground itself lifting; casts leave the caster's hand or staff in a straight line.
import {
  THREE, rand, clamp, easeOut, V, scene, onTick, spawn, after, sparks, flash, puff, sfx, shake, setEmissive, char, equip, wpos, handBone, spot,
  lightning, popText, camera, controls, sun, stage,
} from '../client/fx-core.js';
import { hud } from '../client/fx-kit.js';
import { earthReady, tremble, blob, wedge, eruptCone, eruptField, setSchool } from '../client/fx-earth.js';

const OVL = [
  {
    id: 'storm', name: 'Vael the Stormcaller', short: 'Storm', title: 'Lord of the Static Sky', file: 'Mage.glb', h: 3.7, tint: 0xcfe0ff, glow: 0x6ab4ff, k: 0.3, gear: [['staff.gltf', 'r']], tipAt: [0, 0.9, 0],
    school: 'storm', hover: 0.55, wave: 'Wave 8+', col: '#8cc8ff',
    note: 'Static crawls over his skin and hair. When the crackle peaks, bolts leave his staff in straight lines.',
    moves: { single: 'Skybolt: one bolt, then it jumps to a second hero', cone: 'Forked storm: spikes of charged rock fan out, arcs leap between them', area: 'Charged field: the ground floats and sparks, then erupts', sig: 'Pulse: a held breath, then a burst of bolts racing out along the ground' },
  },
  {
    id: 'necro', name: 'Mortis the Gravewarden', short: 'Grave', title: 'Keeper of Hollow Graves', file: 'Necromancer.glb', h: 3.9, tint: 0xd8ffe0, glow: 0x6aff8a, k: 0.35, gear: [['Skeleton_Staff.gltf', 'r']], tipAt: [0, 0.9, 0],
    school: 'shadow', hover: 0.25, wave: 'Wave 10+', col: '#7dffa0',
    note: 'Cold green mist pools at his feet and souls drift up his robe. He drains, he raises, he never hurries.',
    moves: { single: 'Soul drain: a green tendril snaps from his staff to one hero', cone: 'Grave fan: dark spikes race out in a wedge', area: 'Hollow field: the ground heaves in a wide patch', sig: 'Grave call: skeletons claw out of the ground and charge' },
  },
  {
    id: 'fire', name: 'Brakk Emberhide', short: 'Ember', title: 'The Burning Warlord', file: 'Barbarian.glb', h: 4.3, tint: 0xffcfb0, glow: 0xff5a1a, k: 0.4, gear: [['Skeleton_Axe.gltf', 'r']], tipAt: [0, 0.3, 0],
    school: 'fire', hover: 0, wave: 'Wave 12+', col: '#ff9a5a',
    note: 'Embers stream off his shoulders and smoke curls from his axe. He stays on the ground and wants you close.',
    moves: { single: 'Flame lance: a fast jet of fire from his fist to one hero', cone: 'Hellfan: burning rock races out in a wedge', area: 'Scorch field: the ground glows, then bursts', sig: 'Ember quake: a slam sends lines of fire racing across the ground' },
  },
  {
    id: 'frost', name: 'Isolde Rimeveil', short: 'Frost', title: 'Queen of the Long Winter', file: 'Witch.glb', h: 3.6, tint: 0xd8f0ff, glow: 0x6ad0ff, k: 0.3, gear: [['staff.gltf', 'r']], tipAt: [0, 0.9, 0],
    school: 'frost', hover: 0.5, wave: 'Wave 14+', col: '#9adcff',
    note: 'Cold mist rolls off her and the air glints with ice dust. Heroes near her slow down before she even casts.',
    moves: { single: 'Ice lance: a hard shard of cold leaves her staff and hits one hero', cone: 'Rime fan: icy rock races out in a wedge', area: 'Deep freeze: the ground whitens, then bursts', sig: 'Whiteout: mist floods the field and chills every hero, then ice rises' },
  },
];

export default async function overlord(ctx) {
  await earthReady;
  const { scenes, setStep, wait, goCam } = ctx;
  const tween = (dur, fn) => new Promise((res) => { let a = 0; spawn({ update(dt) { a += dt; const k = clamp(a / dur); fn(k); if (k >= 1) { res(); return false; } return true; } }); });
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: 0x6f9a3c, roughness: 1 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; g.add(floor);

  const homes = [V(-2.8, 0, 3.4), V(2.8, 0, 3.4)];
  const mkHero = async (file, h, i, gear) => { const c = await char(file, h); c.wrap.position.copy(homes[i]); c.wrap.rotation.y = Math.PI; c.play('Idle_A'); g.add(c.wrap); for (const [f, side, o] of gear) await equip(c, f, side, o); return c; };
  const H = [await mkHero('Knight.glb', 1.75, 0, [['sword_1handed.gltf', 'r']]), await mkHero('Rogue.glb', 1.7, 1, [['Skeleton_Dagger.gltf', 'r']])];

  const state = { d: null, run: 0, mode: 'solo', human: true, charge: 0 };
  const BO = V(0, 0, -3.6);

  // ---- name plate with a charge meter
  const plate = hud('<div></div>', 'left:50%;top:12px;transform:translateX(-50%)');
  const setPlate = (d) => {
    const chip = state.human ? '<b style="background:#4aa3ff;color:#06121f;padding:1px 8px;border-radius:9px">HUMAN</b>' : '<b style="background:#b78cff;color:#12081f;padding:1px 8px;border-radius:9px">BOT · slower warnings</b>';
    plate.el.firstChild.innerHTML = `<div style="width:min(80vw,440px);text-align:center;text-shadow:0 1px 3px #000">
      <div style="font-size:11px;letter-spacing:.16em"><b style="background:#ffd34d;color:#241a05;padding:1px 8px;border-radius:9px">OVERLORD</b> ${chip} &nbsp;${d.wave}</div>
      <div style="font-size:20px;font-weight:800;letter-spacing:.06em;margin-top:3px;color:${d.col}">${d.name.toUpperCase()}</div>
      <div style="font-size:12px;opacity:.9">${d.title}</div>
      <div style="position:relative;height:6px;margin-top:5px;border-radius:5px;background:#14161ccc;border:1px solid #ffffff44;overflow:hidden"><div class="och" style="position:absolute;left:0;top:0;bottom:0;width:0;background:${d.col}"></div></div>
      <div style="font-size:11px;opacity:.85;margin-top:4px">${d.note}</div></div>`;
  };
  onTick(() => { if (!g.visible || !state.d) return; const b = plate.el.querySelector('.och'); if (b) b.style.width = (state.charge * 100).toFixed(0) + '%'; });

  const tintTo = (c, hex) => { const col = new THREE.Color(hex); c.body.traverse((m) => { if (!m.material) return; for (const x of [].concat(m.material)) if (x.color && x.userData.base) x.color.copy(x.userData.base).multiply(col); }); };
  const addEyes = (c, color, h) => {
    const head = c.body.getObjectByName('head'); if (!head) return;
    const s = 1 / (c.body.scale.x || 1), r = 0.028 * (h / 2.8) * s;
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.2), toneMapped: false });
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mat); e.position.set(sx * r * 2.6, r * 3.2, r * 7.5); head.add(e); }
  };
  const build = async (d) => {
    if (d.c) return d.c;
    const c = await char(d.file, d.h); g.add(c.wrap); c.wrap.visible = false; c.play('Idle_A', { fade: 0 });
    tintTo(c, d.tint);
    for (const [f, side, o] of d.gear) await equip(c, f, side, o);
    d.tip = spot(handBone(c, 'r'), ...d.tipAt);
    d.bone = { head: c.body.getObjectByName('head'), chest: c.body.getObjectByName('chest') || c.body.getObjectByName('spine'), hl: handBone(c, 'l'), hr: handBone(c, 'r') };
    addEyes(c, d.glow, d.h); d.c = c; return c;
  };
  const minions = [];
  const getMinions = async () => {
    while (minions.length < 5) { const c = await char('Skeleton_Minion.glb', 1.3); await equip(c, 'Skeleton_Blade.gltf', 'r'); c.wrap.visible = false; g.add(c.wrap); minions.push(c); }
    return minions;
  };
  const hideAll = () => { for (const d of OVL) if (d.c) { d.c.wrap.visible = false; d.c.mixer.sleep = true; } minions.forEach((m) => { m.wrap.visible = false; m.mixer.sleep = true; }); };
  const heroHome = () => H.forEach((c, i) => { c.wrap.position.copy(homes[i]); c.wrap.rotation.set(0, Math.PI, 0); c.play('Idle_A', { fade: 0.1 }); setEmissive(c.wrap, 0, 0); c.mixer.sleep = false; });

  // ---- the living aura: runs for as long as the overlord stands; charge makes it crackle harder
  const pt = (o) => wpos(o);
  const startAura = (d) => {
    const id = state.run, c = d.c; let t = rand(0, 6);
    const around = (p, r) => p.clone().add(V(rand(-r, r), rand(-r * 0.4, r), rand(-r, r)));
    spawn({ update(dt) {
      if (id !== state.run || !c.wrap.visible) return false;
      t += dt; const boost = 1 + (state.mode === 'solo' && state.d === d ? state.charge : 0) * 3.5, rate = (r) => Math.random() < dt * r * boost;
      if (d.hover) c.wrap.position.y = d.hover * (0.8 + 0.2 * Math.sin(t * 1.7));
      const chest = pt(d.bone.chest), head = pt(d.bone.head), feet = V(c.wrap.position.x, 0.15, c.wrap.position.z);
      if (d.id === 'storm') {
        if (rate(7)) { const a = [chest, head, pt(d.bone.hl), pt(d.bone.hr)][(Math.random() * 4) | 0], to = a.clone().add(V(rand(-1, 1), rand(-0.3, 0.9), rand(-1, 1)).setLength(rand(0.6, 1.5))); to.y = Math.max(0.1, to.y); lightning(a, to, { color: 0x9fd0ff, life: 0.13, segs: 4, branches: 0, thick: 0.03, jag: 0.9 }); }
        if (rate(12)) sparks(pt(d.tip), { n: 1, speed: 1.2, color: 0xbfe4ff, mult: 6, life: 0.5, grav: -1.5, size: 0.45 });
        if (rate(3)) { const a = around(feet, 0.5), b = a.clone().add(V(rand(-0.5, 0.5), 0.1, rand(-0.5, 0.5))); lightning(a, b, { color: 0x9fd0ff, life: 0.12, segs: 3, branches: 0, thick: 0.025, jag: 0.8 }); }
      } else if (d.id === 'necro') {
        if (rate(9)) puff(around(feet, 0.9).setY(0.15), { size: 1.5, grow: 1.8, life: 2, color: 0x254a34, rise: 0.25, drift: 0.5, a0: 0.32 });
        if (rate(11)) sparks(around(chest, 0.7), { n: 1, speed: 0.6, dir: V(0, 1, 0), cone: 0.4, color: 0x6aff8a, mult: 3.5, life: 1.4, grav: -0.5, size: 0.5 });
      } else if (d.id === 'fire') {
        const sh = chest.clone().add(V(rand(-0.6, 0.6), 0.5, rand(-0.3, 0.3)));
        if (rate(18)) sparks(sh, { n: 1, speed: 1.6, dir: V(0, 1, 0), cone: 0.6, color: 0xff8a2a, mult: 5, life: 1.1, grav: -3, size: 0.5 });
        if (rate(7)) puff(sh, { fire: true, size: 0.7, color: 0xff6a1a, mult: 3, life: 0.55, a0: 0.5, rise: 1.6, drift: 0.2 });
        if (rate(3)) puff(head.clone().add(V(0, 0.3, 0)), { size: 0.9, grow: 1.6, life: 1.6, color: 0x2a2624, rise: 1.4, a0: 0.3 });
      } else {
        if (rate(8)) puff(around(feet, 0.9).setY(0.2), { size: 1.8, grow: 1.6, life: 2.4, color: 0xdcecf6, rise: 0.15, drift: 0.9, a0: 0.26 });
        if (rate(10)) sparks(around(chest, 1.0), { n: 1, speed: 0.4, color: 0xcfeeff, mult: 6, life: 1, grav: -0.1, size: 0.35 });
      }
      return true;
    } });
  };

  // ---- warnings: the ground lifts, and each school adds its own signs of what is coming
  const TELE = () => (state.human ? 1.1 : 1.4);
  const warn = (d, sample, dur) => {
    const id = state.run; setSchool(d.school); tremble(g, sample, { n: 24, dur, lift: 0.8 });
    let a = 0; spawn({ update(dt) {
      a += dt; const k = a / dur, r = (n) => Math.random() < dt * n;
      if (d.id === 'storm' && r(14 + 30 * k)) { const p = sample(); lightning(p, p.clone().add(V(rand(-0.4, 0.4), rand(0.4, 0.9), rand(-0.4, 0.4))), { color: 0x9fd0ff, life: 0.12, segs: 3, branches: 0, thick: 0.03, jag: 0.8 }); }
      if (d.id === 'necro' && r(16)) sparks(sample(), { n: 1, speed: 0.7, dir: V(0, 1, 0), cone: 0.3, color: 0x6aff8a, mult: 4, life: 1.2, grav: -0.8, size: 0.5 });
      if (d.id === 'fire' && r(12 + 12 * k)) puff(sample().setY(0.2), { fire: true, size: 0.7, color: 0xff6a1a, mult: 3, life: 0.5, a0: 0.5, rise: 1.2 });
      if (d.id === 'frost' && r(14)) { puff(sample().setY(0.2), { size: 1.2, grow: 1.4, life: 1.4, color: 0xe8f6ff, rise: 0.3, a0: 0.25, drift: 0.5 }); sparks(sample().setY(0.3), { n: 1, speed: 0.5, color: 0xcfeeff, mult: 6, life: 0.9, grav: -0.2, size: 0.35 }); }
      return a < dur && id === state.run;
    } });
  };

  // ---- the cast itself: from the hand or staff, in a straight line
  const stream = (d, from, to) => new Promise((res) => {
    const head = from.clone(), fire = d.id === 'fire'; let a = 0; (fire ? sfx.fire : sfx.ice)();
    spawn({ update(dt) {
      a += dt; const k = clamp(a / 0.2); head.lerpVectors(from, to, k);
      if (fire) { puff(head, { fire: true, size: 1.0, color: 0xff6a1a, mult: 3, life: 0.5, a0: 0.75, rise: 0.8, drift: 0.3 }); puff(head, { size: 0.9, color: 0x2a2624, life: 1.0, a0: 0.3, rise: 1 }); sparks(head, { n: 2, speed: 3, color: 0xffa04a, mult: 5, life: 0.5, size: 0.8 }); }
      else { puff(head, { size: 0.9, color: 0xe8f6ff, life: 0.9, a0: 0.4, rise: 0.2 }); sparks(head, { n: 3, speed: 2.5, color: 0xcfeeff, mult: 6, life: 0.7, grav: 2, size: 0.6 }); }
      if (k >= 1) { res(); return false; } return true;
    } });
  });
  const cast = async (d, from, to, k = 1) => {
    if (d.id === 'storm') { sfx.zap(); lightning(from, to, { color: 0x8cc8ff, life: 0.32, jag: 0.6, segs: 12, branches: 3, thick: 0.2 * k }); await wait(0.1); }
    else if (d.id === 'necro') { sfx.zap(); lightning(from, to, { color: 0x6aff8a, life: 0.6, jag: 1.1, segs: 10, branches: 1, thick: 0.12 * k }); await wait(0.15); }
    else await stream(d, from, to);
  };
  const impact = (d, p, k = 1) => {
    if (d.id === 'storm') { sparks(p, { n: Math.round(26 * k), speed: 9, color: 0x9fd0ff, mult: 6, life: 0.5 }); flash(p, { color: 0x8cc8ff, k: 18 * k, life: 0.18, dist: 7 }); }
    else if (d.id === 'necro') { sparks(p, { n: Math.round(18 * k), speed: 5, color: 0x6aff8a, mult: 5, life: 0.7 }); puff(p, { size: 1.4, color: 0x2a5a3a, a0: 0.4, life: 1.3, rise: 0.6 }); }
    else if (d.id === 'fire') { for (let i = 0; i < 3; i++) puff(p.clone().add(V(rand(-0.3, 0.3), rand(0, 0.4), rand(-0.3, 0.3))), { fire: true, size: 1.5 * k, color: 0xff7a2a, mult: 3, life: 0.5, a0: 0.7, rise: 1.2 }); sparks(p, { n: Math.round(22 * k), speed: 7, color: 0xffa04a, mult: 5, life: 0.7 }); }
    else { puff(p, { size: 1.3, color: 0xdff3ff, life: 1.2, rise: 0.3, a0: 0.35 }); sparks(p, { n: Math.round(22 * k), speed: 6, color: 0xcfeeff, mult: 6, life: 0.8, grav: 8 }); }
  };
  const tween2 = tween;
  const hurt = (c, dx, dz, text = 90) => { const p0 = c.wrap.position.clone(); c.play('Hit_B', { once: true, fade: 0.04 }); popText(wpos(c.body).add(V(0, 2.1, 0)), '-' + Math.round(rand(text * 0.7, text * 1.3)), { color: '#ff6a3d', size: 0.8 }); tween2(0.7, (k) => c.wrap.position.set(p0.x + dx * easeOut(k), Math.sin(k * Math.PI) * 1.1, p0.z + dz * easeOut(k))); };
  const hop = (c, dx, dz, hgt, T) => { const p0 = c.wrap.position.clone(); c.play('Jump_Full_Short', { once: true, fade: 0.05 }); tween(T, (k) => c.wrap.position.set(p0.x + dx * easeOut(k), Math.sin(k * Math.PI) * hgt, p0.z + dz * easeOut(k))); };
  const chestOf = (c) => wpos(c.body).add(V(0, 1.1, 0));
  const charge = (T) => tween(T, (k) => { state.charge = k; });

  // ---- arrival: each overlord shows up in its own way
  const enter = async (d) => {
    const id = ++state.run, ok = () => id === state.run; state.mode = 'solo'; state.d = d; state.charge = 0; hideLabels();
    hideAll(); heroHome(); setPlate(d); plate.on(); setStep(0); setSchool(d.school);
    const c = await build(d); if (!ok()) return false;
    c.mixer.sleep = false; c.wrap.rotation.set(0, 0, 0); c.wrap.position.copy(BO); setEmissive(c.wrap, d.glow, d.k * 0.12); c.play('Idle_A', { fade: 0 });
    tremble(g, blob(BO, 1.6 + d.h * 0.4), { n: 18, dur: 1.2, lift: 0.8 }); sfx.rumble();
    if (d.id === 'storm') {
      c.wrap.visible = false; await wait(0.8); if (!ok()) return false;
      for (let i = 0; i < 3; i++) after(i * 0.12, () => { sfx.zap(); lightning(V(BO.x + rand(-1.5, 1.5), 14, BO.z + rand(-1.5, 1.5)), BO.clone().setY(0.2), { color: 0x9fd0ff, life: 0.3, jag: 0.6, segs: 12, branches: 3, thick: 0.2 }); });
      await wait(0.3); if (!ok()) return false;
      c.wrap.visible = true; flash(BO.clone().setY(1.5), { color: 0x8cc8ff, k: 40, life: 0.3, dist: 10 }); sparks(BO.clone().setY(1), { n: 40, speed: 9, color: 0x9fd0ff, mult: 6, life: 0.7 }); shake(0.7);
      c.play('Ranged_Magic_Raise', { once: true, fade: 0.05 }); after(1.1, () => ok() && c.play('Idle_A', { fade: 0.3 }));
    } else {
      c.wrap.visible = true; const T = d.id === 'frost' ? 1.8 : 1.3;
      for (let i = 0; i < 4; i++) after(i * 0.25, () => { sfx.thud(); sparks(BO.clone().add(V(rand(-1.2, 1.2), 0.2, rand(-1, 1))), { n: 8, speed: 4.5, color: d.glow, mult: 4, life: 0.8 }); });
      c.play('Spawn_Ground', { once: true, fade: 0 });
      await tween(T, (k) => {
        c.wrap.position.set(BO.x, -d.h * 0.9 * (1 - easeOut(k)), BO.z);
        if (Math.random() < 0.5) puff(V(BO.x + rand(-1.2, 1.2), 0.2, BO.z + rand(-1, 1)), d.id === 'fire' ? { fire: true, size: 1.0, color: 0xff6a1a, mult: 3, life: 0.6, a0: 0.5, rise: 1.5 } : { size: 1.3, grow: 1.8, life: 1.6, color: d.id === 'frost' ? 0xdcecf6 : 0x254a34, rise: 0.5, a0: 0.35 });
      });
      if (!ok()) return false; c.wrap.position.copy(BO); sfx.gong(); shake(0.7);
      c.play('Melee_2H_Attack_Spin', { once: true, fade: 0.08 }); after(1.1, () => ok() && c.play('Idle_A', { fade: 0.3 }));
    }
    startAura(d);
    H.forEach((h, i) => { const p0 = h.wrap.position.clone(); tween(0.5, (k) => { h.wrap.position.z = p0.z + Math.sin(k * Math.PI) * 0.6; }); h.play('Hit_A', { once: true, fade: 0.05 }); after(0.5, () => h.play('Idle_A', { fade: 0.2 })); });
    await wait(1.3); return ok();
  };

  // ---- the four attacks
  const back = (c) => { c.play('Idle_A', { fade: 0.3 }); };
  const single = async (d) => {
    const id = state.run, ok = () => id === state.run, c = d.c, t = H[0], T = TELE();
    warn(d, blob(t.wrap.position, 1.0), T); c.play('Ranged_Magic_Raise', { once: true, fade: 0.1 }); sfx.rumble(); charge(T);
    await wait(T - 0.25); if (!ok()) return;
    c.play('Ranged_Magic_Shoot', { once: true, fade: 0.05 }); await wait(0.3); if (!ok()) return;
    const from = wpos(d.tip), to = chestOf(t);
    await cast(d, from, to); if (!ok()) return;
    impact(d, to); hurt(t, -1.4, 0.4, 110);
    if (d.id === 'storm') { const t2 = H[1], to2 = chestOf(t2); await wait(0.1); cast(d, to, to2, 0.7); impact(d, to2, 0.7); hurt(t2, 1.4, 0.4, 70); }
    state.charge = 0; await wait(1.1); if (!ok()) return; back(c);
  };
  const cone = async (d) => {
    const id = state.run, ok = () => id === state.run, c = d.c, t = H[1], T = TELE();
    const ang = Math.atan2(t.wrap.position.x - BO.x, t.wrap.position.z - BO.z), half = 0.3;
    warn(d, wedge(BO, ang, half, 1.4, 8), T); c.play(d.id === 'fire' ? 'Melee_2H_Attack_Slice' : 'Ranged_Magic_Summon', { once: true, fade: 0.1, speed: d.id === 'fire' ? 0.55 : 0.8 }); sfx.rumble(); charge(T);
    await wait(T); if (!ok()) return;
    eruptCone(g, BO, ang, half, 1.4, 8.4); shake(0.1);
    if (d.id === 'storm') for (let i = 0; i < 9; i++) after(0.05 + i * 0.05, () => { const a = ang + rand(-half, half), r0 = rand(1.6, 7.5); const p = V(BO.x + Math.sin(a) * r0, 1.0, BO.z + Math.cos(a) * r0); lightning(p, p.clone().add(V(rand(-1, 1), rand(-0.3, 0.6), rand(-1, 1))), { color: 0x9fd0ff, life: 0.16, segs: 4, branches: 0, thick: 0.04, jag: 0.8 }); });
    after(0.4, () => { impact(d, chestOf(t), 0.8); hurt(t, 1.2, 1.2, 80); });
    state.charge = 0; await wait(1.5); if (!ok()) return; back(c);
  };
  const area = async (d) => {
    const id = state.run, ok = () => id === state.run, c = d.c, T = TELE(), c0 = V(0, 0, 2.6), r = 4.6;
    warn(d, blob(c0, r), T); c.play('Ranged_Magic_Spellcasting_Long', { once: true, fade: 0.1, speed: 0.8 }); sfx.rumble(); charge(T);
    await wait(T - 0.05); if (!ok()) return;
    H.forEach((h, i) => after(i * 0.05, () => hop(h, 0, 0, 1.3, 1.1))); eruptField(g, c0, r - 0.2, BO, { hold: 0.45 });
    if (d.id === 'storm') for (let i = 0; i < 10; i++) after(0.1 + i * 0.06, () => { const p = blob(c0, r)(); p.y = 0.9; lightning(p, p.clone().add(V(rand(-1, 1), rand(0.2, 0.8), rand(-1, 1))), { color: 0x9fd0ff, life: 0.16, segs: 4, branches: 0, thick: 0.04, jag: 0.8 }); });
    state.charge = 0; await wait(1.5); if (!ok()) return; back(c);
  };

  const sigStorm = async (d) => {
    const id = state.run, ok = () => id === state.run, c = d.c, T = TELE() + 0.6;
    c.play('Ranged_Magic_Spellcasting_Long', { once: true, fade: 0.1, speed: 0.7 }); sfx.rumble(); warn(d, blob(BO, 5.5), T); charge(T);
    await wait(T); if (!ok()) return;
    shake(0.7); sfx.boom(0.7); flash(wpos(d.bone.chest), { color: 0x8cc8ff, k: 36, life: 0.3, dist: 12 });
    const origin = wpos(d.bone.chest);
    for (let w = 0; w < 3; w++) after(w * 0.18, () => {
      if (!ok()) return; sfx.zap();
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * 6.283 + rand(-0.25, 0.25) + w * 0.3, r = rand(4.5, 8.5), e = V(BO.x + Math.sin(a) * r, 0.35, BO.z + Math.cos(a) * r);
        lightning(origin, e, { color: 0x8cc8ff, life: 0.26, jag: 0.7, segs: 10, branches: 2, thick: 0.13 });
        after(0.06, () => sparks(e, { n: 9, speed: 5, color: 0x9fd0ff, mult: 6, life: 0.5 }));
      }
    });
    after(0.25, () => H.forEach((h, i) => { const to = chestOf(h); lightning(origin, to, { color: 0x8cc8ff, life: 0.3, jag: 0.6, segs: 11, branches: 3, thick: 0.17 }); impact(d, to, 0.8); hurt(h, i ? 1.6 : -1.6, 0.8, 95); }));
    state.charge = 0; await wait(1.8); if (!ok()) return; back(c);
  };
  const sigNecro = async (d) => {
    const id = state.run, ok = () => id === state.run, c = d.c, ms = await getMinions(); if (!ok()) return;
    c.play('Ranged_Magic_Summon', { once: true, fade: 0.1 }); sfx.rumble(); charge(1.4);
    ms.forEach((m, i) => {
      const a = (i / ms.length) * 3.1 + 0.05, p = V(BO.x + Math.cos(a) * 4.2, 0, BO.z + 1.4 + Math.sin(a) * 3.2);
      after(i * 0.22, () => {
        if (!ok()) return; setSchool('shadow'); tremble(g, blob(p, 0.9), { n: 8, dur: 0.8, lift: 0.5 });
        after(0.6, () => { if (!ok()) return; m.mixer.sleep = false; m.wrap.visible = true; m.wrap.position.set(p.x, -1.2, p.z); m.wrap.rotation.y = Math.atan2(homes[i % 2].x - p.x, homes[i % 2].z - p.z); m.play('Spawn_Ground', { once: true, fade: 0 }); sfx.thud(); sparks(p.clone().setY(0.3), { n: 12, speed: 4, color: 0x8aff9a, mult: 4, life: 0.8 }); tween(0.9, (k) => { m.wrap.position.y = -1.2 * (1 - easeOut(k)); }); after(1.1, () => m.play('Running_B', { fade: 0.2 })); });
      });
    });
    await wait(3.6); if (!ok()) return; state.charge = 0;
    ms.forEach((m, i) => after(i * 0.12, () => { m.play('Death_A', { once: true, fade: 0.1 }); after(1.2, () => { tween(0.8, (k) => { m.wrap.position.y = -1.3 * k; }).then(() => { m.wrap.visible = false; m.mixer.sleep = true; }); }); }));
    await wait(1.4); if (!ok()) return; back(c);
  };
  const sigFire = async (d) => {
    const id = state.run, ok = () => id === state.run, c = d.c, T = TELE();
    c.play('Melee_2H_Attack_Chop', { once: true, fade: 0.1, speed: 0.55 }); sfx.rumble(); charge(T);
    warn(d, wedge(BO, 0, 1.2, 1.6, 9), T);
    await wait(T); if (!ok()) return;
    shake(0.7); sfx.boom(0.6); H.forEach((h, i) => after(0.4 + i * 0.08, () => hop(h, 0, 0, 1.3, 1.0)));
    for (let l = 0; l < 7; l++) {
      const a = (l / 6 - 0.5) * 2.2;
      for (let d2 = 1.6; d2 <= 9.5; d2 += 0.8) after((d2 - 1.6) / 13 + l * 0.015, () => {
        const p = V(BO.x + Math.sin(a) * d2, 0.3, BO.z + Math.cos(a) * d2);
        puff(p, { fire: true, size: 1.5, color: 0xff6a1a, mult: 3, life: 0.6, a0: 0.7, rise: 1.4 }); sparks(p, { n: 3, speed: 4, color: 0xffa04a, mult: 5, life: 0.6 });
      });
    }
    setSchool('fire'); eruptCone(g, BO, 0, 1.1, 1.8, 9.2);
    state.charge = 0; await wait(1.8); if (!ok()) return; back(c);
  };
  const sigFrost = async (d) => {
    const id = state.run, ok = () => id === state.run, c = d.c, T = TELE();
    c.play('Ranged_Magic_Spellcasting_Long', { once: true, fade: 0.1, speed: 0.7 }); sfx.ice(); charge(T + 0.6);
    await wait(T); if (!ok()) return;
    for (let i = 0; i < 70; i++) after(i * 0.02, () => puff(V(BO.x + rand(-1, 1), rand(0.2, 0.8), BO.z + rand(-1, 1)), { size: rand(1.8, 2.8), grow: 1.6, life: 2.6, color: 0xe8f4fb, rise: 0.1, drift: rand(1.5, 5), a0: 0.3 }));
    await wait(1.2); if (!ok()) return;
    H.forEach((h) => { setEmissive(h.wrap, 0x6ad0ff, 0.9); h.mixer.sleep = true; sparks(chestOf(h), { n: 14, speed: 3, color: 0xcfeeff, mult: 6, life: 0.9, grav: 2 }); });
    sfx.ice(); await wait(0.5); if (!ok()) return;
    setSchool('frost'); const c0 = V(0, 0, 3.4); warn(d, blob(c0, 4), 0.6); await wait(0.6); if (!ok()) return;
    eruptField(g, c0, 3.8, BO, { hold: 0.5 }); shake(0.1);
    await wait(0.7); H.forEach((h) => { setEmissive(h.wrap, 0, 0); h.mixer.sleep = false; popText(wpos(h.body).add(V(0, 2.1, 0)), '-' + Math.round(rand(50, 90)), { color: '#9adcff', size: 0.8 }); h.play('Hit_B', { once: true, fade: 0.05 }); after(0.5, () => h.play('Idle_A', { fade: 0.2 })); });
    state.charge = 0; await wait(1.4); if (!ok()) return; back(c);
  };
  const SIG = { storm: sigStorm, necro: sigNecro, fire: sigFire, frost: sigFrost };
  const MOVE = { single, cone, area, sig: (d) => SIG[d.id](d) };

  const doMove = async (kind) => { if (!state.d || state.mode !== 'solo' || !state.d.c?.wrap.visible) await enter(state.d || OVL[0]); if (state.d) { heroHome(); await MOVE[kind](state.d); } };
  const full = async () => { const d = state.d || OVL[0]; if (!(await enter(d))) return; const id = state.run; for (const k of ['single', 'cone', 'area', 'sig']) { if (id !== state.run) return; heroHome(); await MOVE[k](d); } };
  const toggleCtl = () => { state.human = !state.human; if (state.d) setPlate(state.d); };

  // ---- lineup with name labels
  const labs = document.createElement('div'); labs.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden'; stage.appendChild(labs);
  const labEls = OVL.map((d) => { const e = document.createElement('div'); e.style.cssText = 'position:absolute;transform:translate(-50%,0);text-align:center;white-space:nowrap;font:700 10px/1.25 system-ui,sans-serif;color:#fff;background:rgba(15,20,32,.8);padding:2px 6px;border-radius:6px;border:1px solid rgba(255,255,255,.22);display:none'; e.innerHTML = `<b style="color:${d.col}">${d.name}</b><br><span style="opacity:.75;font-weight:500">${d.title}</span>`; labs.appendChild(e); return e; });
  const hideLabels = () => labEls.forEach((e) => { e.style.display = 'none'; });
  const LX = OVL.map((d, i) => -7.2 + i * 4.8), proj = V();
  onTick(() => { if (!g.visible || state.mode !== 'lineup') return; const w = stage.clientWidth, h = stage.clientHeight; OVL.forEach((d, i) => { proj.set(LX[i], 0, 1.8).project(camera); const e = labEls[i]; e.style.display = 'block'; e.style.left = ((proj.x * 0.5 + 0.5) * w) + 'px'; e.style.top = ((-proj.y * 0.5 + 0.5) * h) + 'px'; }); });
  const lineup = async () => {
    const id = ++state.run; state.mode = 'lineup'; state.d = null; state.charge = 0; plate.off(); hideAll(); setStep(1);
    for (const d of OVL) { await build(d); if (id !== state.run) return; }
    OVL.forEach((d, i) => { const c = d.c; c.wrap.visible = true; c.mixer.sleep = false; c.wrap.position.set(LX[i], 0, 0); c.wrap.rotation.set(0, 0, 0); setEmissive(c.wrap, d.glow, d.k * 0.12); c.play(i % 2 ? 'Idle_B' : 'Idle_A', { fade: 0 }); c.mixer.update(rand(0, 2)); startAura(d); });
    H.forEach((h, i) => { h.wrap.position.set(-9.5 + i * 1.6, 0, 5); h.wrap.rotation.set(0, 0, 0); });
    goCam([0, 7, 25], [0, 2, 0]);
  };

  scenes.overlord = {
    group: g, title: 'Overlords', noGround: true,
    blurb: 'The commander behind the wave: a human player or a bot. Four overlords from the KayKit cast, each with a look, a lore line, a living aura that grows as it charges, and four attacks.',
    cam: [[0, 7.5, 16], [0, 2.4, -1]],
    enter: () => { scene.fog.near = 40; scene.fog.far = 90; camera.far = 140; camera.updateProjectionMatrix(); controls.maxDistance = 60; Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 80 }); sun.shadow.camera.updateProjectionMatrix(); setStep(-1); lineup(); },
    leave: () => { state.run++; plate.off(); hideLabels(); hideAll(); scene.fog.near = 26; scene.fog.far = 60; camera.far = 120; camera.updateProjectionMatrix(); controls.maxDistance = 22; Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); sun.shadow.camera.updateProjectionMatrix(); setSchool('earth'); },
    buttons: [
      ['— Meet them —'], ['▦ Lineup of all four', lineup, 'go'],
      ['— Choose an overlord —'], ...OVL.map((d) => [`${d.short}: ${d.name}`, () => enter(d)]),
      ['— Attacks (chosen overlord) —'], ['🎯 Single target', () => doMove('single')], ['🔺 Cone', () => doMove('cone')], ['🌋 Area', () => doMove('area')], ['⭐ Signature', () => doMove('sig')], ['▶ Full show', full, 'go'],
      ['— Who is playing —'], ['🧑 Human / 🤖 Bot: flip', toggleCtl],
    ],
    recipeTitle: 'Overlord design',
    recipe: [
      ['Look.', 'A tinted KayKit hero scaled up to 2 to 2.5 heroes tall, glowing eyes, a held weapon, and a hover or stance that fits the theme.'],
      ['Aura.', 'Always on and never a shape. Storm: arcs crawl over the body. Grave: cold green mist and rising souls. Ember: sparks and smoke off the shoulders. Frost: low mist and ice dust.'],
      ['Charge.', 'Before every attack the aura crackles harder and a thin meter fills. Players read it without a label.'],
      ['Warning.', 'The ground lifts where it will hit, plus signs from the school: static arcs, green wisps, fire puffs, ice glints.'],
      ['Cast.', 'From the hand or staff in a straight line: bolt, tendril, fire jet or ice lance. No arcs, no sky drops, no circles.'],
      ['Human or bot.', 'Same kit. A bot gets a slower warning so it feels fair, and its name card says so.'],
    ],
    rules: ['Every attack has a warning of at least a second to read and hop out.', 'The overlord is always one of four themes, so players learn what each can do.', 'A bot overlord never gets faster or hits harder than a human one.'],
  };
}
