// Game moments: run start drop-in, wave warning, mining gold and gems, coin magnet, gravity well, screen-clearing blast.
import {
  THREE, S, rand, clamp, lerp, easeOut, V, scene, stage, onTick, spawn, after, sparks, ring, flash, puff, debris, star, dome, scorch, sfx, shake, hitstop,
  load, inst, char, equip, spot, wpos, popText, trail, lightning, setEmissive, hot, poolTex, camera,
} from '../client/fx-core.js';
import { lightColumn, titleCard, hud, slowmo, lootGem } from '../client/fx-kit.js';

export default async function moments(ctx) {
  const { scenes, wait, goCam, mkEnemy, hit, portalMat } = ctx;
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  let run = 0;
  const tween = (dur, fn) => new Promise((res) => { let a = 0; spawn({ update(dt) { a += dt; const k = clamp(a / dur); fn(k); if (k >= 1) { res(); return false; } return true; } }); });
  const sm = (k) => k * k * (3 - 2 * k);
  const polar = (a, r, y = 0) => V(Math.cos(a) * r, y, Math.sin(a) * r);

  // ---- heroes
  const spec = [['Knight.glb', 1.75, 'KNIGHT'], ['Ranger.glb', 1.7, 'RANGER'], ['Mage.glb', 1.7, 'MAGE'], ['Rogue.glb', 1.65, 'ROGUE']];
  const H = [];
  for (const [f, h] of spec) { const c = await char(f, h); c.wrap.visible = false; g.add(c.wrap); c.play('Idle_A'); H.push(c); }
  await equip(H[0], 'sword_1handed.gltf', 'r'); await equip(H[1], 'bow_withString.gltf', 'l', { rot: [0, 0, Math.PI] });
  const staff = await equip(H[2], 'staff.gltf', 'r'), tip = spot(staff, 0, 1.3, 0);
  const pick = await equip(H[3], 'pickaxe.gltf', 'r'), headA = spot(pick, 0.8, 0.8, 0), headB = spot(pick, -0.8, 0.8, 0);
  const spots = [0, 1, 2, 3].map((i) => polar(i * Math.PI / 2 + 0.6, 1.7));
  const heroHome = () => H.forEach((c, i) => { c.wrap.visible = true; c.wrap.position.copy(spots[i]); c.wrap.rotation.set(0, Math.PI / 2, 0); c.wrap.scale.setScalar(1); c.play('Idle_A', { fade: 0.05 }); });

  // ---- mobs (reused by several demos)
  const kinds = [
    ['Skeleton_Warrior.glb', 1.3, [['Skeleton_Blade.gltf', 'r'], ['Skeleton_Shield_Small_A.gltf', 'l']]],
    ['Skeleton_Minion.glb', 1.15, [['Skeleton_Axe.gltf', 'r']]],
    ['Skeleton_Rogue.glb', 1.2, [['Skeleton_Dagger.gltf', 'r'], ['Skeleton_Dagger.gltf', 'l']]],
    ['Skeleton_Minion.glb', 1.2, [['Skeleton_Mace.gltf', 'r']]],
  ];
  const mobs = [];
  for (let i = 0; i < 24; i++) {
    const [f, h, w] = kinds[i % kinds.length], e = await mkEnemy(0, 0, 0, f, h, 1);
    for (const [wf, side] of w) await equip(e.c, wf, side);
    e.c.wrap.visible = false; g.add(e.c.wrap); e.noRespawn = true; e.sp = rand(1.1, 2.4); mobs.push(e);
  }
  const rez = (e, x, z, face = 0) => {
    e.kid = (e.kid || 0) + 1; e.dead = false; e.hp = 1; e.thrown = false; e.vel.set(0, 0, 0); e.pulled = false; e.pos.set(x, 0, z); e.home.copy(e.pos);
    e.kx.x = e.kz.x = e.kx.v = e.kz.v = 0; e.sq.x = 0; e.sq.to = 0; setEmissive(e.c.wrap, 0, 0);
    e.c.wrap.rotation.set(0, face, 0); e.c.wrap.position.copy(e.pos); e.c.wrap.visible = true; e.c.play('Idle_A', { fade: 0.05 });
  };
  const hideMobs = () => mobs.forEach((e) => { e.kid = (e.kid || 0) + 1; e.dead = true; e.thrown = false; e.pulled = false; e.c.wrap.visible = false; });
  const faceTo = (e, dx, dz) => { e.c.wrap.rotation.y = Math.atan2(dx, dz); };

  // ---- temporary props and overlays
  let temp = [], overlays = [];
  const addT = (o) => { temp.push(o); g.add(o); return o; };
  const clearTemp = () => { temp.forEach((o) => o.parent?.remove(o)); temp = []; overlays.forEach((o) => o.remove()); overlays = []; };
  const css = document.createElement('style');
  css.textContent = `@keyframes mvEdge{0%,100%{opacity:.15}30%{opacity:1}60%{opacity:.3}}@keyframes mvFlash{0%{opacity:.18}100%{opacity:0}}
    .mv-edge{position:absolute;top:0;bottom:0;right:0;width:42%;pointer-events:none;z-index:4;background:radial-gradient(120% 90% at 100% 50%,rgba(255,70,40,.6),rgba(255,70,40,0) 65%);animation:mvEdge 1.1s ease-in-out 3}
    .mv-edge span{position:absolute;right:14px;top:50%;transform:translateY(-50%);font:800 28px system-ui;color:#fff;text-shadow:0 2px 6px #000}
    .mv-flash{position:absolute;inset:0;pointer-events:none;z-index:4;background:#eaf4ff;animation:mvFlash .55s ease-out forwards}`;
  document.head.appendChild(css);
  const overlay = (cls, html = '', ms = 4000) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; stage.appendChild(d); overlays.push(d); setTimeout(() => d.remove(), ms); return d; };
  const counter = hud('<div class="mvC" style="display:flex;align-items:center;gap:8px;padding:6px 14px;border-radius:30px;background:#0d1a2acc;border:1px solid #ffffff44;font-size:20px;text-shadow:0 1px 3px #000"><span class="mvI">💎</span><b class="mvN">0</b><small class="mvT" style="font-size:12px;opacity:.8"></small></div>', 'left:14px;top:14px');
  let count = 0;
  const setCounter = (icon, n, note = '') => { count = n; counter.el.querySelector('.mvI').textContent = icon; counter.el.querySelector('.mvN').textContent = n; counter.el.querySelector('.mvT').textContent = note; counter.on(); counter.el.animate([{ transform: 'scale(1.3)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' }); };
  onTick(() => { if (!g.visible) counter.off(); });
  const reset = () => { run++; clearTemp(); counter.off(); hideMobs(); heroHome(); gate.visible = false; cols.forEach((c) => { c.k = 0; }); tornadoOff(); titleCard0.hide(); titleW.hide(); count = 0; };
  const titleCard0 = titleCard('RUN 1', 'Hold the camp  ·  find wood and stone  ·  stay together', 'neutral');
  const titleW = titleCard('WAVE 7', 'From the EAST  ·  12 skeletons', 'lose');

  // ================= 1. run start =================
  const cols = spots.map((p) => lightColumn(g, { color: 0xbfe6ff, r: 0.5, h: 14, pos: p, gain: 0.3 }));
  const land = (i, my) => {
    const c = H[i], p = spots[i].clone(), col = cols[i];
    c.wrap.position.set(p.x, 16, p.z); c.wrap.visible = true; c.wrap.rotation.y = Math.PI / 2; c.play('Jump_Idle'); col.k = 0;
    const tr = trail({ color: 0xbfe6ff, width: 0.3, life: 0.4, mult: 3 }); sfx.whoosh();
    let vy = 0, y = 16;
    spawn({ update(dt) {
      if (my !== run) { tr.stop(); col.k = 0; return false; }
      vy += 60 * dt; y -= vy * dt; col.k = Math.min(1, col.k + dt * 5);
      if (y <= 0) {
        c.wrap.position.y = 0; tr.stop();
        ring(p, { r: 2.8, color: 0xbfe6ff, life: 0.6 }); dome(p.clone().setY(0.1), { r: 1.8, color: 0xbfe6ff, life: 0.35, mult: 2, power: 1.4 });
        flash(V(p.x, 0.6, p.z), { color: 0xbfe6ff, k: 12, life: 0.3, dist: 6 }); shake(0.4); hitstop(60);
        for (let k = 0; k < 5; k++) puff(p.clone().add(V(rand(-0.5, 0.5), 0.1, rand(-0.5, 0.5))), { size: 0.7, grow: 2.2, life: 1.1, color: 0x8a8070, rise: 0.6, a0: 0.45 });
        debris(p.clone().setY(0.1), { n: 10, speed: 5 }); sfx.thud(); sfx.boom(0.45);
        c.play('Jump_Land', { once: true, fade: 0.04 }); after(0.5, () => { if (my === run) c.play('Idle_A', { fade: 0.15 }); });
        popText(V(p.x, 2.5, p.z), spec[i][2], { color: '#bfe6ff', size: 0.55 });
        let a = 0; spawn({ update(d2) { a += d2; col.k = my === run ? Math.max(0, 1 - a / 0.9) : 0; return a < 0.9 && my === run; } });
        return false;
      }
      c.wrap.position.y = y; tr.head.set(p.x, y + 1.2, p.z); return true;
    } });
  };
  const dropIn = async () => {
    reset(); const my = run; H.forEach((c) => { c.wrap.visible = false; }); goCam([0, 7.5, 11], [0, 1.3, 0]);
    await wait(0.5); if (my !== run) return;
    for (let i = 0; i < 4; i++) { land(i, my); await wait(0.55); if (my !== run) return; }
    await wait(1.4); if (my !== run) return;
    sfx.horn(); titleCard0.show();
  };

  // ================= 2. wave warning =================
  const gate = new THREE.Group(); gate.position.set(8.5, 0, 0); gate.visible = false; g.add(gate);
  const gm = await inst('arch_gate.gltf'); gm.scale.setScalar(0.9); gm.rotation.y = Math.PI / 2; gate.add(gm);
  const pm = portalMat(), pdisc = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 2.9), pm); pdisc.rotation.y = Math.PI / 2; pdisc.position.set(-0.1, 1.8, 0); gate.add(pdisc);
  onTick((dt) => { if (g.visible && gate.visible) pm.uniforms.uT.value += dt; });
  const portalFx = (on) => {
    const c = V(8.4, 1.5, 0);
    flash(c, { color: 0xa050ff, k: on ? 22 : 10, life: 0.5, dist: 9 }); ring(V(8.4, 0, 0), { r: 3.4, color: 0xb070ff, life: 0.8 });
    for (let i = 0; i < 6; i++) puff(c.clone().add(V(rand(-0.3, 0.3), rand(-1.2, 1.2), rand(-1, 1))), { size: 1.1, grow: 1.4, life: 1.3, color: 0x6a2cc8, rise: 0.2, drift: 0.8, a0: 0.6 });
    lightning(c.clone().add(V(0, 1.3, -1.2)), c.clone().add(V(0, -1.3, 1.2)), { color: 0xb070ff, thick: 0.1 });
  };
  const wave = async () => {
    reset(); const my = run; gate.visible = true; goCam([1.5, 8.5, 13], [3.2, 0.8, 0]);
    H.forEach((c, i) => { c.wrap.position.set(-1.4 + (i % 2) * 1.4, 0, -1.6 + i * 1.1); c.wrap.rotation.y = Math.PI / 2; });
    sfx.horn(); overlay('mv-edge', '<span>EAST</span>', 3600); titleW.show();
    await wait(1.8); if (my !== run) return;
    sfx.rumble(); shake(0.25); portalFx(true); sfx.zap();
    const lanes = [];
    for (let i = 0; i < 12; i++) {
      const e = mobs[i], lane = rand(-3.4, 3.4), ph = rand(0, 6);
      lanes.push({ e, lane, ph, t: 0, state: 0, tx: rand(2.4, 3.4) });
      after(0.5 + i * 0.32, () => {
        if (my !== run) return; rez(e, 8.2, rand(-1.2, 1.2), -Math.PI / 2); e.c.play('Spawn_Ground', { once: true }); e.c.wrap.visible = true;
        puff(e.pos.clone().setY(0.2), { size: 0.9, grow: 2, life: 1, color: 0x5a2aa0, rise: 0.4, a0: 0.55 }); ring(e.pos.clone().setY(0.05), { r: 1.2, color: 0xb070ff, life: 0.5 }); sfx.thud();
        after(0.9, () => { if (my !== run) return; const l = lanes[i]; l.state = 1; e.c.play(e.sp > 1.8 ? 'Running_A' : 'Walking_B', { speed: e.sp / (e.sp > 1.8 ? 2.4 : 1.7), fade: 0.12 }); });
      });
    }
    spawn({ update(dt) {
      if (my !== run) return false; let moving = 0;
      for (const l of lanes) {
        const e = l.e; if (l.state === 0) { moving++; continue; } if (l.state === 2) continue; moving++; l.t += dt;
        const z = lerp(e.pos.z, l.lane + Math.sin(l.t * 1.3 + l.ph) * 0.45, Math.min(1, dt * 1.6)), dx = l.tx - e.pos.x, step = e.sp * dt * (e.sp > 1.8 ? 1.6 : 1);
        if (dx > -0.05 && Math.abs(dx) < step) { l.state = 2; e.c.play('Melee_1H_Attack_Chop', { fade: 0.1, speed: rand(0.8, 1.1) }); faceTo(e, -1, 0); continue; }
        const dz = z - e.pos.z; e.pos.x -= step; e.pos.z = z; faceTo(e, -step, dz);
        if (e.pos.x <= l.tx) { l.state = 2; e.c.play('Melee_1H_Attack_Chop', { fade: 0.1, speed: rand(0.8, 1.1) }); faceTo(e, -1, 0); }
      }
      return true;
    } });
    H[1].play('Ranged_Bow_Aiming_Idle', { fade: 0.2 }); H[0].play('Melee_Blocking', { fade: 0.2 }); H[2].play('Ranged_Magic_Raise', { once: true, fade: 0.2 });
  };

  // ================= 3. mining: gold (spent on building in the run) and gems (shared team XP) =================
  const mine = async (kind = 'gems') => {
    const isGold = kind === 'gold', icon = isGold ? '🪙' : '💎', tint = isGold ? 0xffd25a : 0xbfe6ff, note = isGold ? 'gold · spend on building' : 'gems · team XP (shared)';
    reset(); const my = run; goCam([0.4, 3.6, 6.6], [1.4, 1, 0]);
    const rk = new THREE.Group(); rk.position.set(2.5, 0, 0); addT(rk);
    const rock = await inst('rock_single_B.gltf'); const bb = new THREE.Box3().setFromObject(rock), sz = bb.getSize(V()); rock.scale.setScalar(1.9 / Math.max(sz.x, sz.z)); rk.add(rock);
    const top = 1.9 / Math.max(sz.x, sz.z) * sz.y;
    const gem = []; for (const [x, z, s, ry] of [[-0.25, 0.3, 1.1, 0.3], [0.2, -0.3, 0.8, 1.3], [0.05, 0.05, 1.5, 2.2]]) { const m = await inst(isGold ? 'Gold_Nugget_Large.gltf' : 'Gem_Large.gltf'); m.position.set(x, top * 0.72, z); m.scale.setScalar(s); m.rotation.set(rand(-0.3, 0.3), ry, rand(-0.3, 0.3)); rk.add(m); gem.push(m); }
    if (my !== run) return;
    const R = H[3], rogue = V(0.7, 0, 0); H.forEach((c, i) => { if (c !== R) c.wrap.visible = false; });
    R.wrap.position.copy(rogue); R.wrap.rotation.y = Math.PI / 2; setCounter(icon, 0, note);
    let broken = false; const sq = { x: 0, v: 0 }; spawn({ update(dt) { if (my !== run) return false; if (broken) return false; sq.v += (-380 * sq.x - 13 * sq.v) * dt; sq.x += sq.v * dt; rk.scale.set(1 + sq.x * 0.4, 1 - sq.x, 1 + sq.x * 0.4); return true; } });
    const dur = R.dur('Pickaxing') / 1.15, chest = () => wpos(R.body).add(V(0, 1.1, 0));
    await wait(0.5);
    for (let n = 0; n < 4; n++) {
      if (my !== run) return;
      R.play('Pickaxing', { once: true, speed: 1.15, fade: 0.08 });
      // the pick rises, then drops; the impact is the moment it comes back down to the rock face (found from the real head path)
      const contact = await new Promise((res) => {
        let a = 0, peak = 0; spawn({ update(dt) {
          if (my !== run) { res(null); return false; } a += dt;
          const hd = headA.getWorldPosition(V()), hb = headB.getWorldPosition(V()), h = hd.x > hb.x ? hd : hb; peak = Math.max(peak, h.y);
          if ((peak > 1.2 && h.y < 0.55 && h.x > 1.6) || a > 0.8) { res(h); return false; }
          return true;
        } });
      });
      if (my !== run || !contact) return;
      const p = V(Math.min(contact.x, 1.78), clamp(contact.y, 0.5, 1.5), contact.z);
      sparks(p, { n: 16, speed: 7, dir: V(-1, 0.5, 0), cone: 0.9, color: 0xffe0a0, mult: 6, life: 0.55 }); debris(p, { n: 7, speed: 4, colors: [0x8a8d96, 0x6c6f78], size: 0.09, life: 2.5 });
      flash(p, { color: 0xffe0a0, k: 5, life: 0.12, dist: 4 }); sq.x = 0.1; sfx.crack(); sfx.thud(); shake(0.12); hitstop(40);
      setEmissive(rock, 0xffffff, 0.5); after(0.08, () => setEmissive(rock, 0, 0)); gem.forEach((m) => star(wpos(m).add(V(0, 0.15, 0.1)), { size: 0.35, color: tint, mult: 5, life: 0.4, v: V(0, 0.4, 0) }));
      popText(p.clone().add(V(0, 0.9, 0)), String(n + 1) + ' / 4', { color: '#e8e2d0', size: 0.5 });
      await wait(0.35);
    }
    if (my !== run) return;
    const top0 = V(2.5, top * 0.8, 0); sfx.boom(0.5); sfx.chime();
    ring(V(2.5, 0, 0), { r: 2.4, color: tint, life: 0.6 }); flash(top0, { color: tint, k: 14, life: 0.3, dist: 6 }); shake(0.35); hitstop(90);
    for (let k = 0; k < 6; k++) puff(top0.clone().add(V(rand(-0.6, 0.6), rand(-0.4, 0.3), rand(-0.6, 0.6))), { size: 0.8, grow: 2.2, life: 1.2, color: 0x8a8d96, rise: 0.6, a0: 0.5 });
    debris(top0, { n: 18, speed: 6, colors: [0x8a8d96, 0x6c6f78, 0x4d5058], size: 0.12 });
    gem.forEach((m) => { m.visible = false; }); broken = true; tween(0.28, (k) => rk.scale.setScalar(1 - sm(k)));     sparks(top0, { n: 30, speed: 7, color: isGold ? 0xffe9a0 : 0xcfeaff, mult: 6, life: 0.9, grav: 8 });
        // gold lands in the hero's hands (it is spent on the spot); gems arc up toward the team XP bar, because the whole group shares them
        const cols = isGold ? [0xffd25a, 0xffe08a, 0xffc13a, 0xffd25a, 0xffe08a, 0xffc13a] : [0x7ad8ff, 0xff7ad8, 0x9dff8a, 0xffe08a, 0x7ad8ff, 0xff7ad8], bank = () => V(-1.6, 3.6, 2.4);
        cols.forEach((c, i) => lootGem(g, top0.clone(), { size: isGold ? 0.5 + (i % 3) * 0.12 : 0.7 + (i % 3) * 0.2, kind: i % 3, file: isGold ? 'Gold_Nugget_Large.gltf' : null, color: c, target: isGold ? chest : bank, delay: 0.6 + i * 0.09 }).then(() => { if (my === run) { setCounter(icon, count + 1, note); } }));
  };

  // ================= 4. coin magnet =================
  const coins = async () => {
    reset(); const my = run; goCam([14, 8, 0.8], [0, 0.8, 0.8]);
    H.forEach((c, i) => { if (i !== 1) c.wrap.visible = false; });
    const R = H[1], src = await load('coin.gltf'), bb = new THREE.Box3().setFromObject(src.scene), sz = bb.getSize(V()), sc = 0.5 / Math.max(sz.x, sz.z);
    R.wrap.position.set(0, 0, -6); R.wrap.rotation.y = 0; R.play('Running_A', { fade: 0.1 }); setCounter('🪙', 0);
    const list = [];
    for (let i = 0; i < 32; i++) {
      const o = src.scene.clone(true); o.scale.setScalar(sc); const z = -3.5 + (i / 32) * 7.5, x = rand(-1.4, 1.4); o.position.set(x, 0.05, z + rand(-0.4, 0.4)); o.rotation.set(0, rand(0, 6), 0); addT(o);
      list.push({ o, st: 0, a: 0, from: null, spin: rand(8, 14) });
    }
    let n = 0, t = 0;
    spawn({ update(dt) {
      if (my !== run) return false; t += dt;
      const z = Math.min(5.5, -6 + t * 3.4); R.wrap.position.z = z; const hp = R.wrap.position.clone().add(V(0, 1.0, 0));
      for (const c of list) {
        if (c.st === 0) {
          const d = c.o.position.distanceTo(R.wrap.position);
          if (d < 2.6) { c.st = 1; c.a = 0; c.from = c.o.position.clone(); }
        } else if (c.st === 1) {
          c.a += dt; const k = clamp(c.a / 0.38), kk = k * k * (3 - 2 * k), p = c.from.clone().lerp(hp, kk); p.y += Math.sin(k * Math.PI) * 0.7; c.o.position.copy(p);
          c.o.rotation.y += c.spin * dt; c.o.scale.setScalar(sc * (1 - 0.5 * k));
          if (k >= 1) { c.st = 2; c.o.visible = false; star(hp.clone().add(V(0, 0.2, 0)), { size: 0.35, color: 0xffe08a, mult: 5, life: 0.35, v: V(0, 0.5, 0) }); sfx.coin(1 + Math.min(n, 24) * 0.035); n++; setCounter('🪙', n); }
        }
      }
      if (z >= 5.5) { R.play('Idle_A', { fade: 0.2 }); return false; }
      return true;
    } });
  };

  // ================= 5. gravity well =================
  // A tornado, not a vortex disc: dust and pebbles go up first, heavy rocks and big mobs last. The funnel is wide at the top and narrow at the ground.
  const FH = 5.2, funnelR = (h) => 0.45 + h * 0.62;
  const NP = 150, NG = 90;
  const mkPts = (n, tint, blending, k) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(n), 1));
    geo.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(n), 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: poolTex }, uC: { value: new THREE.Color(tint) }, uK: { value: k }, uPx: { value: 600 } },
      vertexShader: 'attribute float aA; attribute float aS; varying float vA; uniform float uPx; void main(){ vA=aA; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=aS*uPx/max(0.1,-mv.z); gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'uniform sampler2D uTex; uniform vec3 uC; uniform float uK; varying float vA; void main(){ float a=texture2D(uTex,gl_PointCoord).a*vA*uK; gl_FragColor=vec4(uC,a); }',
      transparent: true, depthWrite: false, blending, toneMapped: false,
    });
    const p = new THREE.Points(geo, mat); p.frustumCulled = false; p.visible = false; g.add(p);
    const st = { p, mat, n, h: new Float32Array(n), a: new Float32Array(n), j: new Float32Array(n), v: new Float32Array(n), s: new Float32Array(n) };
    for (let i = 0; i < n; i++) { st.h[i] = rand(0, FH); st.a[i] = rand(0, 6.3); st.j[i] = rand(0.55, 1.2); st.v[i] = rand(0.7, 1.6); st.s[i] = rand(0.6, 1.5); }
    return st;
  };
  const dust = mkPts(NP, 0x6a5f78, THREE.NormalBlending, 0.22), glow = mkPts(NG, hot(0xb070ff, 1.6), THREE.AdditiveBlending, 0.9);
  const stepPts = (L, dt, open, size, speed) => {
    const pos = L.p.geometry.attributes.position, aA = L.p.geometry.attributes.aA, aS = L.p.geometry.attributes.aS;
    for (let i = 0; i < L.n; i++) {
      L.h[i] += dt * L.v[i] * speed * (0.4 + open); if (L.h[i] > FH) { L.h[i] = 0; L.j[i] = rand(0.55, 1.2); }
      const h = L.h[i], r = funnelR(h) * L.j[i] + (1 - Math.min(1, h / 1.1)) * 1.4 * open;
      L.a[i] += dt * (2.2 + 7 / (r + 0.5));
      pos.setXYZ(i, Math.cos(L.a[i]) * r, h, Math.sin(L.a[i]) * r);
      aA.setX(i, Math.sin(Math.PI * Math.min(1, h / FH)) * open); aS.setX(i, size * L.s[i] * (0.6 + h * 0.18));
    }
    pos.needsUpdate = aA.needsUpdate = aS.needsUpdate = true;
    L.mat.uniforms.uPx.value = stage.clientHeight * (window.devicePixelRatio || 1) * 0.5 / Math.tan(camera.fov * Math.PI / 360);
  };
  const NB = 70, bits = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.06, 0.1), new THREE.MeshStandardMaterial({ color: 0x9a907a, roughness: 0.9 }), NB); bits.visible = false; bits.frustumCulled = false; g.add(bits);
  const tornadoOff = () => { dust.p.visible = glow.p.visible = bits.visible = false; };
  const well = async () => {
    reset(); const my = run; goCam([0, 9.5, 12.5], [0, 2.4, 0]);
    H.forEach((c, i) => { if (i !== 2) c.wrap.visible = false; });
    const M = H[2]; M.wrap.position.set(0, 0, 6.2); M.wrap.rotation.y = Math.PI; // throws toward -z
    // heavier mobs (warriors) are lifted last, light ones (rogues, minions) first
    const ms = []; for (let i = 0; i < 10; i++) { const e = mobs[i], a = i * 0.63 + rand(-0.2, 0.2), r = rand(3.8, 6), p = polar(a, r); rez(e, p.x, p.z, a + Math.PI); e.c.play('Walking_B', { speed: 0.7, fade: 0.1 }); const mass = [0.9, 0.55, 0.3, 0.55][i % 4] + rand(-0.08, 0.08); ms.push({ e, a, r0: r, r, mass }); }
    await wait(0.9); if (my !== run) return;
    // the mage throws a small rune stone into the middle of the mob
    M.play('Throw', { once: true, fade: 0.1 }); await wait(M.dur('Throw') * 0.45); if (my !== run) return;
    const stone = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 1), new THREE.MeshStandardMaterial({ color: 0x3a1a6a, emissive: 0xb070ff, emissiveIntensity: 1.8, roughness: 0.4 })); g.add(stone); temp.push(stone);
    const from = wpos(M.body).add(V(0, 1.3, 0)), tr = trail({ color: 0xb070ff, width: 0.16, life: 0.35, mult: 3 });
    await tween(0.65, (k) => { const p = from.clone().lerp(V(0, 0.2, 0), k); p.y += Math.sin(k * Math.PI) * 1.8; stone.position.copy(p); stone.rotation.x += 0.4; tr.head.copy(p); });
    tr.stop(); g.remove(stone); if (my !== run) return;
    // it lands: the ground sucks air in, dust and sparks race up
    sfx.boom(0.6); sfx.rise(); shake(0.3); hitstop(60); flash(V(0, 0.8, 0), { color: 0xa050ff, k: 12, life: 0.4, dist: 8 }); scorch(V(0, 0, 0), 2.2, 6);
    for (let i = 0; i < 10; i++) puff(polar(rand(0, 6.3), rand(0.4, 2.6), 0.2), { size: 1.1, grow: 1.8, life: 1.1, color: 0x7a6e88, rise: 1.6, drift: 0.6, a0: 0.35 });
    dust.p.visible = glow.p.visible = bits.visible = true;
    const ang = new Float32Array(NB), rad0 = new Float32Array(NB), hgt = new Float32Array(NB), spd = new Float32Array(NB), mass = new Float32Array(NB), rr = new Float32Array(NB);
    for (let i = 0; i < NB; i++) { ang[i] = rand(0, 6.3); rad0[i] = rr[i] = rand(0.9, 3.6); spd[i] = rand(0.8, 1.4); mass[i] = Math.pow(Math.random(), 1.4); }
    const T = 4.4, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e0 = new THREE.Euler(), sc = V(1, 1, 1), pp = V();
    let t = 0, released = false, burstT = 0;
    spawn({ update(dt) {
      if (my !== run) { tornadoOff(); return false; }
      t += dt; const open = released ? Math.max(0, 1 - burstT / 0.7) : Math.min(1, t / 1.2);
      stepPts(dust, dt, open, 1.2, 1.1); stepPts(glow, dt, open, 0.1, 1.8);
      if (!released) {
        const k = clamp(t / T), inward = sm(clamp(t / (T * 0.8)));
        for (const m of ms) {
          const e = m.e, L = sm(clamp((t - 0.3 - m.mass * 2) / 1.3)), top = 4.4 - 2.6 * m.mass, h = L * top;
          m.r = lerp(lerp(m.r0, 0.9, inward), funnelR(h) * 0.9 + 0.35, L); m.a += dt * (1.6 + 4.5 * L + 2.5 / (m.r + 0.5));
          e.pulled = true; e.pos.set(Math.cos(m.a) * m.r, h, Math.sin(m.a) * m.r); faceTo(e, -Math.sin(m.a), Math.cos(m.a));
          if (L > 0.02 && e.c.wrap.userData.pa !== 1) { e.c.wrap.userData.pa = 1; e.c.play('Jump_Idle', { fade: 0.15 }); }
          e.c.wrap.rotation.z = L * 0.7 * Math.sin(t * 7 + m.a); e.c.wrap.rotation.x = L * 0.5 * Math.cos(t * 6 + m.a * 2);
        }
        if (open > 0.3 && Math.random() < dt * 9 * open) { const h1 = rand(0.5, 4), h2 = h1 + rand(0.6, 1.4), a1 = rand(0, 6.3); lightning(V(Math.cos(a1) * funnelR(h1) * 0.8, h1, Math.sin(a1) * funnelR(h1) * 0.8), V(Math.cos(a1 + rand(0.8, 2)) * funnelR(h2) * 0.8, h2, Math.sin(a1 + rand(0.8, 2)) * funnelR(h2) * 0.8), { color: 0xc890ff, thick: 0.05 }); }
        for (let i = 0; i < NB; i++) {
          const L = sm(clamp((t - 0.2 - mass[i] * 2.4) / 1.4)), h = L * (FH * 0.9 - mass[i] * 2.2) + 0.08;
          rr[i] = lerp(lerp(rad0[i], 0.7, inward), funnelR(h) * (0.75 + mass[i] * 0.3), L); ang[i] += dt * spd[i] * (2 + 5 / (rr[i] + 0.5)) * (0.6 + 0.8 * L); hgt[i] = h;
        }
        if (t >= T) {
          released = true; burstT = 0; sfx.boom(1); sfx.shatter(); shake(0.7); hitstop(110); slowmo(0.4, 450);
          dome(V(0, 1.2, 0), { r: 4, color: 0xb070ff, life: 0.45, mult: 3, power: 1.5 }); flash(V(0, 1.2, 0), { color: 0xc890ff, k: 9, life: 0.35, dist: 8 });
          sparks(V(0, 1.2, 0), { n: 50, speed: 11, color: 0xd0a0ff, mult: 6, life: 0.9 });
          for (let i = 0; i < 14; i++) puff(polar(rand(0, 6.3), rand(0.3, 2), rand(0.4, 3)), { size: 1.3, grow: 2.4, life: 1.2, color: 0x8a7e98, rise: 0.8, drift: 3, a0: 0.4 });
          for (const m of ms) { const e = m.e; e.pulled = false; e.c.wrap.rotation.set(0, e.c.wrap.rotation.y, 0); e.c.wrap.userData.pa = 0; const d = V(e.pos.x || 0.01, 0, e.pos.z).normalize(); e.hp = 1; hit(e, d, { big: true, dmg: 60, color: 0xc890ff, hs: 0, soft: true, nums: Math.random() < 0.3 }); }
          for (let i = 0; i < NB; i++) spd[i] = rand(5, 9);
        }
      } else {
        burstT += dt;
        for (let i = 0; i < NB; i++) { rr[i] += dt * spd[i] * 1.3; hgt[i] = Math.max(0.05, hgt[i] + dt * (2.2 * (1 - burstT) - 3 * burstT)); ang[i] += dt * 0.8; }
        if (burstT > 0.9) { tornadoOff(); return false; }
      }
      for (let i = 0; i < NB; i++) { const s = 0.7 + mass[i] * 1.3; pp.set(Math.cos(ang[i]) * rr[i], hgt[i] + 0.1, Math.sin(ang[i]) * rr[i]); e0.set(ang[i] * 2, ang[i], ang[i] * 1.4); q.setFromEuler(e0); sc.setScalar(s); m4.compose(pp, q, sc); bits.setMatrixAt(i, m4); }
      bits.instanceMatrix.needsUpdate = true;
      return true;
    } });
  };

  // ================= 6. screen-clearing blast =================
  const blast = async () => {
    reset(); const my = run; goCam([0, 15, 15.5], [0, 0, 0]);
    const M = H[2]; H.forEach((c, i) => { c.wrap.position.copy(spots[i]); c.wrap.position.multiplyScalar(0.7); });
    const walkers = [];
    for (let i = 0; i < mobs.length; i++) { const e = mobs[i], a = rand(0, 6.28), r = 3.4 + (i / mobs.length) * 10 + rand(-0.4, 0.4), p = polar(a, r); rez(e, p.x, p.z, a + Math.PI); e.c.play('Walking_B', { speed: e.sp / 1.7, fade: 0.1 }); walkers.push({ e, a, r }); }
    let live = true, killed = 0;
    spawn({ update(dt) {
      if (my !== run || !live) return false;
      for (const w of walkers) { if (w.e.dead) continue; w.r = Math.max(2.4, w.r - w.e.sp * dt * 0.8); w.e.pos.set(Math.cos(w.a) * w.r, 0, Math.sin(w.a) * w.r); faceTo(w.e, -Math.cos(w.a), -Math.sin(w.a)); }
      return true;
    } });
    await wait(2.6); if (my !== run) return;
    M.play('Ranged_Magic_Raise', { once: true, fade: 0.15 }); sfx.rise(); await wait(0.8); if (my !== run) return;
    const t0 = wpos(tip); flash(t0, { color: 0xcfe8ff, k: 14, life: 0.7, dist: 6 });
    sparks(t0, { n: 24, speed: 4, color: 0xcfe8ff, mult: 6, life: 0.8, grav: -2 }); await wait(0.5); if (my !== run) return;
    // the blast: one bright ring races across the ground, everything it touches is thrown
    overlay('mv-flash', '', 700); sfx.boom(1.4); sfx.gong(); sfx.rumble(); shake(0.8); hitstop(90); slowmo(0.5, 350);
    dome(V(0, 0.5, 0), { r: 3, color: 0xcfe8ff, life: 0.4, mult: 2.4, power: 1.6 }); flash(V(0, 1.2, 0), { color: 0xcfe8ff, k: 10, life: 0.4, dist: 12 }); scorch(V(0, 0, 0), 2.4, 10);
    const RMAX = 19, DUR = 1.5; let a = 0;
    await new Promise((res) => spawn({ update(dt) {
      if (my !== run) { res(); return false; }
      a += dt; const k = clamp(a / DUR), R = RMAX * (1 - (1 - k) * (1 - k)); if (Math.random() < 0.8) { const an = rand(0, 6.28); sparks(V(Math.cos(an) * R, 0.25, Math.sin(an) * R), { n: 3, speed: 3, dir: V(Math.cos(an), 0.5, Math.sin(an)), cone: 0.5, color: 0xcfe8ff, mult: 6, life: 0.5, grav: 3, size: 0.5 }); }
      for (let i = 0; i < 2; i++) { const an = rand(0, 6.28); puff(V(Math.cos(an) * R, 0.15, Math.sin(an) * R), { size: 0.5, grow: 1.1, life: 0.7, color: 0xb8b2a0, rise: 0.6, a0: 0.22 }); }
      for (const w of walkers) { const e = w.e; if (e.dead) continue; if (Math.hypot(e.pos.x, e.pos.z) <= R) { killed++; e.hp = 1; hit(e, V(e.pos.x || 0.01, 0, e.pos.z).normalize(), { big: killed % 6 === 0, dmg: 99, color: 0xcfe8ff, hs: 0, soft: true, nums: Math.random() < 0.2 }); } }
      if (k >= 1) { res(); return false; } return true;
    } }));
    live = false; if (my !== run) return;
    popText(V(0, 3.2, 0), 'SCREEN CLEARED · ' + killed, { color: '#cfe8ff', size: 1.1 }); sfx.chime();
  };

  scenes.moments = {
    group: g, title: 'Game moments',
    blurb: 'The beats between fights: dropping into a run, a wave warning, mining, loot, and the two big mini-metro style items (gravity well and screen-clearing blast).',
    cam: [[0, 7.5, 11], [0, 1.2, 0]],
    enter: () => { reset(); },
    leave: () => { run++; clearTemp(); counter.off(); hideMobs(); tornadoOff(); titleCard0.hide(); titleW.hide(); },
    buttons: [
      ['— Moments —'],
      ['🪂 Run start: team drops in', dropIn, 'go'], ['🚨 Wave warning and march', wave],
      ['⛏ Mine gold (spent on building)', () => mine('gold')], ['💎 Mine gems (team XP)', () => mine('gems')], ['🪙 Coin magnet', coins],
      ['— Big items —'],
      ['🌀 Gravity well', well, 'go'], ['💥 Screen-clearing blast', blast, 'go'],
      ['↺ Reset', reset],
    ],
    recipeTitle: 'Moments',
    recipe: [
      ['Drop-in.', 'Each hero falls in a light streak and lands hard.'],
      ['Warning.', 'Red edge glow on the threatened side, horn, portal flare.'],
      ['Mining.', 'Pickaxe hits chip the rock. Gold bursts into the hero\'s hands (it is spent on building in the run). Gems arc up to the counter instead: they are shared team XP, earned by the whole group rather than one player.'],
      ['Loot.', 'Coins hop, fly to the hero, and the pitch rises per coin.'],
      ['Gravity well.', 'A thrown rune stone starts a tornado. Dust and pebbles lift first, rocks and heavy mobs last; then it bursts and everything is hurled out.'],
      ['Blast.', 'A ground-level shock wave of dust and sparks throws every mob it touches.'],
    ],
    rules: ['Every flight starts at its source: the hero, the stone, the staff.', 'Real objects do the work: falling bodies, orbiting rubble, flying gems.', 'Big moments get slow motion and a short freeze, never a long blinding flash.'],
  };
}
