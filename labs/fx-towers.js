// Towers and upgrades: six tower families x five tiers, built only from KayKit pieces (stacked tower bodies, flags,
// crystals) plus glowing rings whose colour and number climb with the tier.
import {
  THREE, S, rand, clamp, lerp, V, hot, scene, camera, stage, renderer, bloom, inst, node, char, load, equip, handBone, wpos, ownMats, setEmissive,
  Spring, spawn, after, onTick, hitstop, shake, sparks, debris, puff, star, dome, ring, scorch, flash, trail, lightning, popText, explosion, sfx,
  flameBolt, iceBolt, iceBoltSpin, coldMist, iceSpikes, iceLane, burn, crystal, BLUE, poolTex, glowRise, poolGlow, arrowStyle, lob, armTip,
} from '../client/fx-core.js';

const Z0 = -1.8, SLOT = [-4.8, -2.4, 0, 2.4, 4.8];
const TIER = [
  { n: 'Copper', c: 0xd2753a, e: 0.0, m: 0 }, { n: 'Silver', c: 0xdfe5ee, e: 0.1, m: 0 }, { n: 'Gold', c: 0xffc43a, e: 0.3, m: 0.5 },
  { n: 'Sparkle Platinum', c: 0xeaf6ff, e: 0.9, m: 1.6 }, { n: 'Mythic Platinum', c: 0xbfe4ff, e: 1.8, m: 3.2 },
];
const BH = [0, 0, 0.3, 0.5, 0.75]; // a short stone plinth under the weapon: towers grow wider and heavier, not taller
const crit = (k) => 2 * Math.sqrt(k);

const FAMILY = {
  cannon: { label: '💣 Cannon', info: ['1 barrel, iron ball', '2 barrels, bigger balls', '2 big barrels, wide blasts', '3 barrels, heavy shells + scorch', '4 barrels, huge blasts, shock rings'] },
  catapult: { label: '🪨 Catapult', info: ['Light rock', 'Bigger rock', 'Flaming boulder', 'Cluster: 3 rocks', 'Meteor boulder, giant crater'] },
  archer: { label: '🏹 Archers', info: ['1 archer, plain arrows', '2 archers', '2 archers, flame arrows', '3 archers, flame volleys', '4 archers, thunder volleys'] },
  fire: { label: '🔥 Fire caster', info: ['Small ember crystal', 'Bigger crystal and bolt', '2 bolts, 1 ring', '3 bolts, burning ground', 'Inferno core, 3 rings'] },
  bolt: { label: '⚡ Electric caster', info: ['Single zap', 'Chains to 2', 'Chains to 3, 1 ring', 'Chains to 4, thick arcs', 'Storm core, chains to 6'] },
  frost: { label: '❄ Frost caster', info: ['Frost bolt, freezes 1', 'Bigger bolt, freezes an area', 'Bolt + ice spike ring', 'Ice spike lane', 'Glacier lane, freezes all'] },
};

export default async function towers(ctx) {
  const { scenes, setStep, wait, until, flight, shotT, SPEED, mkEnemy, hit: hit0, enemies, resetEnemies, freezeEnemy, cannonShot } = ctx;
  const hit = (e, d, o = {}) => hit0(e, d, { ...o, dmg: Math.max(1, Math.round((o.dmg || 12) / 6)) });
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const row = new THREE.Group(); g.add(row);
  const demoG = new THREE.Group(); g.add(demoG);
  renderer.localClippingEnabled = true;

  const ballSrc = await load('projectile_cannonball.gltf'), rockSrc = await load('projectile_catapult.gltf'), arrowSrc = await load('arrow_bow.gltf');
  const foes = [await mkEnemy(-1.6, 3.3, -Math.PI / 2), await mkEnemy(0, 4.0, -Math.PI / 2), await mkEnemy(1.6, 3.3, -Math.PI / 2)];
  foes.forEach((e) => { e.c.wrap.rotation.y = -Math.PI / 2; e.face = -Math.PI / 2; g.add(e.c.wrap); });
  const alive = () => foes.filter((e) => !e.dead);
  const prep = () => foes.forEach((e) => { if (!e.dead && !e.frozen) { e.hp = e.hpMax = 99; } });
  const chestOf = (e) => e.pos.clone().add(V(0, 1.0, 0));
  const nearest = (t) => alive().slice().sort((a, b) => a.pos.distanceTo(t.pos) - b.pos.distanceTo(t.pos));
  const dust = (p) => { for (let i = 0; i < 3; i++) puff(p.clone().add(V(rand(-0.3, 0.3), 0.1, rand(-0.3, 0.3))), { size: 0.5, grow: 2, life: 0.9, color: 0x8a8070, rise: 0.5, a0: 0.4 }); };

  const tickers = new Set();
  onTick((dt) => { try { lab.style.display = g.visible ? 'block' : 'none'; } catch (e) { /* not built yet */ } if (g.visible) for (const f of tickers) f(dt); });

  // ------------------------------------------------------------------ shared dressing: plinth, glowing rings, flags, pips, sparks
  const flagSrc = await load('flag_blue.gltf');
  const dress = async (t) => {
    const { tier } = t, col = TIER[tier];
    if (BH[tier] > 0) { const b = await inst('building_tower_base_blue.gltf'); b.scale.set(1.1, BH[tier] / 1.5, 1.1); t.g.add(b); }
    t.base = BH[tier];
    // glowing rings carry the tier: flat trim rings at the foot and plinth top, plus floating spinning halos from tier 3
    const ringMat = new THREE.MeshBasicMaterial({ color: hot(col.c, 1 + col.e * 0.3), toneMapped: false });
    const mkRing = (r, tube) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 10, 56), ringMat); return m; };
    for (const y of BH[tier] > 0 ? [0.07, BH[tier] + 0.02] : [0.07]) { const r = mkRing(0.66, 0.028 + tier * 0.004); r.rotation.x = Math.PI / 2; r.position.y = y; t.g.add(r); }
    const halos = [];
    for (let i = 0; i < Math.max(0, tier - 1); i++) {
      const h = mkRing(0.82 + i * 0.1, 0.02 + i * 0.004), pv = new THREE.Group(); pv.position.y = t.base + 0.45 + i * 0.38; pv.rotation.set(0.28 * (i % 2 ? -1 : 1), i * 1.7, 0.18 * (i % 2 ? 1 : -1)); h.rotation.x = Math.PI / 2; pv.add(h); t.g.add(pv); halos.push(pv);
    }
    if (halos.length) tickers.add(t.ringT = (dt) => { halos.forEach((p, i) => { p.rotation.y += dt * (0.9 + i * 0.5) * (i % 2 ? -1 : 1); p.position.y += Math.sin(S.time * 1.6 + i * 2) * dt * 0.05; }); });
    if (col.m) { let cd = 0; tickers.add(t.glintT = (dt) => { cd -= dt; if (cd > 0 || !S.juice || !t.g.parent.visible || t.hold) return; cd = 0.9 / col.m; const a = rand(0, 6.28), y = rand(0.1, Math.max(0.6, t.base + 1.6)); star(t.pos.clone().add(V(Math.cos(a) * 0.68, y, Math.sin(a) * 0.68)), { size: 0.22 + col.m * 0.1, color: tier >= 3 ? 0xffffff : col.c, mult: 6, life: 0.55, v: V(0, 0.25, 0) }); }); }
    t.dressTop = () => {
      const top = t.top, fl = [0, 1, 2, 2, 2][tier], flags = [];
      for (let i = 0; i < fl; i++) {
        const f = flagSrc.scene.clone(true); ownMats(f); f.scale.setScalar(2.1); f.position.set(i ? -0.42 : 0.42, top - 0.04, -0.4); t.g.add(f); flags.push(f);
      }
      if (flags.length) tickers.add(t.sway = (dt) => { flags.forEach((f, i) => { f.rotation.y = Math.sin(S.time * 2.4 + i * 1.7) * 0.22; }); });
      for (let i = 0; i < tier + 1; i++) {
        const p = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), new THREE.MeshStandardMaterial({ color: col.c, emissive: col.c, emissiveIntensity: 1.2 + col.e, flatShading: true, roughness: 0.3 }));
        p.position.set((i - tier / 2) * 0.2, t.pipY ?? top + 0.45, 0); p.userData.i = i; t.g.add(p); (t.pips ||= []).push(p);
      }
      tickers.add(t.pipT = (dt) => { t.pips.forEach((p) => { p.rotation.y += dt * 2; p.position.y = (t.pipY ?? top + 0.45) + Math.sin(S.time * 2 + p.userData.i) * 0.03; }); });
    };
    if (tier >= 3) {
      // a few sparks drift up off the rings, in the tier's own colour
      let ac = 0;
      tickers.add(t.moteT = (dt) => { ac -= dt; if (ac > 0 || !t.g.parent.visible || !S.juice || t.hold) return; ac = tier === 4 ? 0.14 : 0.2; const a = rand(0, 6.28), d = rand(0.6, 0.9);
        sparks(t.pos.clone().add(V(Math.cos(a) * d, 0.1, Math.sin(a) * d)), { n: 1, speed: 1.2, dir: V(0, 1, 0), cone: 0.3, color: tier === 4 ? 0xd6efff : 0xfff0c0, mult: 5, life: 1.3, grav: -1.5, size: 0.6 }); });
    }
  };

  const aimSpring = () => new Spring(22, crit(22));
  const turnTo = (sp, t, tg) => { const d = tg.pos.clone().sub(t.pos); sp.to = Math.atan2(d.x, d.z); return until(() => Math.abs(sp.x - sp.to) < 0.04 && Math.abs(sp.v) < 0.15); };

  // ------------------------------------------------------------------ CANNON
  const mkCannon = async (t) => {
    const m = await inst('building_tower_cannon_blue.gltf'); m.position.y = t.base; t.g.add(m);
    const turret = node(m, 'cannon_turret_blue'), barrel = node(m, 'cannon_blue');
    m.scale.setScalar(1.1); turret.scale.multiplyScalar([1.1, 1.22, 1.34, 1.48, 1.62][t.tier]); t.top = t.base + 2.05 * 1.1;
    const n = [1, 2, 2, 3, 4][t.tier], off = n === 1 ? [0] : n === 2 ? [-0.16, 0.16] : n === 3 ? [-0.24, 0, 0.24] : [-0.33, -0.11, 0.11, 0.33], bars = [], z0 = barrel.position.z, x0 = barrel.position.x;
    for (let i = 0; i < n; i++) { const b = i === 0 ? barrel : barrel.clone(); if (i) barrel.parent.add(b); b.position.x = x0 + off[i]; b.rotation.y = off[i] * 0.35; bars.push({ b, rec: new Spring(14, crit(14)), z0, ay: new Spring(30, crit(30), off[i] * 0.35), ap: new Spring(30, crit(30), 0), rest: off[i] * 0.35 }); }
    const yaw = aimSpring(); let busy = false;
    tickers.add(t.up = (dt) => { turret.rotation.y = yaw.step(dt); for (const r of bars) { r.b.position.z = r.z0 + r.rec.step(dt); r.b.rotation.y = r.ay.step(dt); r.b.rotation.x = r.ap.step(dt); } });
    // each barrel swings on its own to its own target, then fires
    const aimBarrel = (r, tg) => {
      const d = tg.pos.clone().sub(r.b.getWorldPosition(V())), a = Math.atan2(d.x, d.z) - yaw.x, w = Math.atan2(Math.sin(a), Math.cos(a));
      r.ay.to = clamp(w, -1.1, 1.1); r.ap.to = -clamp(Math.hypot(d.x, d.z) * 0.035, 0.05, 0.4);
    };
    t.fire = async () => {
      if (busy) return; busy = true; const list = nearest(t); if (!list.length) { busy = false; return; }
      await turnTo(yaw, t, list[0]);
      const k = [1, 1.15, 1.3, 1.5, 1.7][t.tier];
      await Promise.all(bars.map(async (r, i) => {
        await wait(i * 0.17); const tg = list[i % list.length]; aimBarrel(r, tg); await wait(0.2); turret.updateMatrixWorld(true);
        const mz = r.b.localToWorld(V(0, 0.05, 0.6)), dir = r.b.localToWorld(V(0, 0.05, 1.6)).sub(mz).normalize();
        flash(mz, { color: 0xffb050, k: 24, life: 0.2, dist: 8 }); star(mz, { size: 1.2, color: 0xffd090, mult: 6, life: 0.2, v: V() });
        sparks(mz, { n: 14, speed: 11, dir: dir, cone: 0.5, color: 0xffc070, mult: 6 }); for (let j = 0; j < 4; j++) puff(mz.clone().addScaledVector(dir, j * 0.3), { size: 0.35, grow: 2.6, life: 1.3, color: 0x9a9ea8, rise: 0.4, a0: 0.5 });
        r.rec.x = -0.4; r.rec.v = 0; r.rec.to = 0; shake(0.2); sfx.shot();
        const ball = ballSrc.scene.clone(true); ball.userData.own = true; const end = chestOf(tg); after(0.1, () => sfx.whiz());
        await cannonShot(ball, g, mz, end, { scale: k, power: 0.9 + t.tier * 0.25, list: alive }); sfx.boom(0.6 + t.tier * 0.1);
        if (t.tier >= 3) scorch(tg.pos.clone(), 0.9 + t.tier * 0.25, 10);
      }));
      await wait(0.5); for (const r of bars) { r.ay.to = r.rest; r.ap.to = 0; } busy = false;
    };
  };

  // ------------------------------------------------------------------ CATAPULT
  const mkCatapult = async (t) => {
    const m = await inst('building_tower_catapult_blue.gltf'); m.position.y = t.base; t.g.add(m);
    const turret = node(m, 'catapult_turret_blue'), arm = node(m, 'catapult_arm_blue');
    m.scale.setScalar(1.1); turret.scale.multiplyScalar([1.1, 1.24, 1.38, 1.52, 1.7][t.tier]); t.top = t.base + 1.96 * 1.1;
    const yaw = aimSpring(), aSp = new Spring(70, 9, 0); let busy = false;
    tickers.add(t.up = (dt) => { turret.rotation.y = yaw.step(dt); arm.rotation.x = aSp.step(dt); });
    t.fire = async () => {
      if (busy) return; busy = true; const list = nearest(t); if (!list.length) { busy = false; return; }
      await turnTo(yaw, t, list[0]); sfx.creak();
      aSp.k = 14; aSp.d = 6; aSp.to = -0.55; await wait(0.7);
      aSp.k = 60; aSp.d = 5; aSp.to = 2.5; sfx.whoosh(); shake(0.2);
      const CUP = V(0, 0.02, -0.55), n = [1, 1, 1, 3, 1][t.tier], big = [0.9, 1.15, 1.3, 0.9, 2.0][t.tier];
      let tip; await until(() => { tip = armTip(arm, aSp, CUP); return aSp.x > 0.2 && tip.elev < 0.95; });
      const up = tip.pos.clone(), rel = { speed: clamp(tip.speed, 14, 30), elev: clamp(tip.elev, 0.7, 1.1) };
      sparks(up, { n: 10, speed: 7, color: 0xd7b680, mult: 1.5 }); dust(up);
      await Promise.all(Array.from({ length: n }, async (_, i) => {
        const r = rockSrc.scene.clone(true); ownMats(r); r.scale.setScalar(3.2 * big); r.position.copy(up); g.add(r); const tg = list[i % list.length], end = tg.pos.clone().add(V(rand(-0.4, 0.4) * (n > 1), 0.2, rand(-0.4, 0.4) * (n > 1)));
        const tr = trail({ color: t.tier >= 2 ? 0xff8a30 : 0xd7b680, width: 0.4 * big, life: 0.6 });
        if (t.tier >= 2) { setEmissive(r, 0xff5a10, 1.3); burn(() => r.position.clone(), { dur: 1.6, size: 0.4 * big, color: 0xff7a1a }); }
        const from = up.clone().add(V(0, 0, 0));         const mk = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.MeshBasicMaterial({ map: poolTex, color: hot(0xff3a20, 1.6), transparent: true, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
        mk.rotation.x = -Math.PI / 2; mk.position.copy(end).setY(0.06); g.add(mk); let a = 0, T = 1.3;
                spawn({ update(dt) { a += dt; const k = clamp(a / T); mk.scale.setScalar((1.2 - 0.3 * k) * big); mk.material.opacity = 0.15 + 0.6 * k; if (Math.random() < 0.3) sparks(end.clone().setY(0.1), { n: 1, speed: 1.5, dir: V(0, 1, 0), cone: 0.3, color: 0xff5a30, life: 0.7, grav: -1, size: 0.5 }); if (k >= 1) { g.remove(mk); return false; } return true; } });
        await wait(i * 0.12);
        const fl = lob(r, from, end, { ...rel, tr, spin: 0.15, stretch: 0.012 }); T = a + fl.T; await fl; g.remove(r);
        explosion(end.clone(), 0.7 + t.tier * 0.2 * (n > 1 ? 0.6 : 1)); sfx.boom(0.8 + t.tier * 0.1); scorch(end, 1.2 * big, 14);
        debris(end.clone().setY(0.4), { n: 10 + t.tier * 4, speed: 8, size: 0.16, up: 1.4 });
        if (t.tier === 4) { ring(end.clone().setY(0.05), { r: 6, color: 0xffd9a0, life: 0.8, mult: 4 }); ring(end.clone().setY(0.05), { r: 3.6, color: 0xff8a30, life: 0.6, mult: 4 }); shake(0.6); hitstop(90); }
        for (const e of alive()) if (e.pos.distanceTo(end) < (n > 1 ? 1.4 : 1.6 + t.tier * 0.4)) hit(e, e.pos.clone().sub(end), { big: true, dmg: 60 + t.tier * 30 });
      }));
      aSp.k = 60; aSp.d = 8; aSp.to = 0; await wait(0.9); busy = false;
    };
  };

  // ------------------------------------------------------------------ ARCHERS
  const mkArcher = async (t) => {
    const b = await inst('building_tower_base_blue.gltf'); b.position.y = t.base; t.g.add(b); t.top = t.base + 1.5;
    const n = [1, 2, 2, 3, 4][t.tier], units = [];
    for (let i = 0; i < n; i++) {
      const c = await char('Ranger.glb', 0.85), a = (i / n) * Math.PI * 2 + 0.6, r = n === 1 ? 0 : 0.27;
      c.wrap.position.set(Math.cos(a) * r, t.top, Math.sin(a) * r); c.play('Idle_A'); t.g.add(c.wrap); await equip(c, 'bow_withString.gltf', 'l', { rot: [0, 0, Math.PI] }); units.push(c);
    }
    const kinds = ['regular', 'regular', 'flame', 'flame', 'thunder'], kind = kinds[t.tier], col = { regular: 0x9fd8ff, flame: 0xff8a30, thunder: 0x6ab4ff }[kind];
    let busy = false;
    const nock = (h) => { const r = wpos(handBone(h, 'r')), l = wpos(handBone(h, 'l')), d = l.clone().sub(r).normalize(); return { p: r.clone().addScaledVector(d, 0.14), d }; };
    t.fire = async () => {
      if (busy) return; busy = true; const list = nearest(t); if (!list.length) { busy = false; return; }
      await Promise.all(units.map(async (u, i) => {
        const tg = list[i % list.length], from0 = u.wrap.getWorldPosition(V()), d = tg.pos.clone().sub(from0);
        u.wrap.rotation.y = Math.atan2(d.x, d.z); await wait(i * 0.12);
        u.play('Ranged_Bow_Draw', { once: true, fade: 0.08 }); sfx.creak();
        const shots = t.tier >= 3 ? 3 : 1, arrows = [];
        for (let s = 0; s < shots; s++) { const o = new THREE.Group(), m = arrowSrc.scene.clone(true); ownMats(m); m.scale.setScalar(0.42); o.add(m); g.add(o); arrowStyle(o, kind); arrows.push(o); }
        let nocked = true; spawn({ update() { if (!nocked) return false; const nk = nock(u); arrows.forEach((o) => { o.position.copy(nk.p); o.lookAt(nk.p.clone().add(nk.d)); }); return true; } });
        await wait(Math.min(u.dur('Ranged_Bow_Draw') * 0.95, 0.7)); nocked = false;
        u.play('Ranged_Bow_Release', { once: true, fade: 0.04 }); sfx.twang();
        const n0 = nock(u); flash(n0.p, { color: col, k: 2.5, life: 0.1, dist: 2 }); sparks(n0.p, { n: 6, speed: 5, dir: n0.d, cone: 0.5, color: col });
        await Promise.all(arrows.map(async (o, s) => {
          o.position.copy(n0.p); const e = list[(i + s) % list.length], end = chestOf(e).add(V(rand(-0.3, 0.3), rand(-0.5, 0.45), rand(-0.3, 0.3)));
          end.y = lerp(end.y, n0.p.y, 0.35);
          const tr = trail({ color: col, width: 0.1, life: 0.4 }); if (kind === 'flame') burn(() => o.position.clone(), { dur: 0.6, size: 0.16, color: col });
          sfx.whiz(); await wait(s * 0.06); await flight(o, n0.p, end, shotT(n0.p, end, SPEED.bow, 0.12), 0.12, { tr, stretch: 0.01, snap: 0.6 });
          hit(e, e.pos.clone().sub(t.pos), { dmg: 20 + t.tier * 10, color: col });
          if (kind === 'flame') burn(() => e.pos.clone().add(V(0, 0.7, 0)), { dur: 1.6, size: 0.4 });
          if (kind === 'thunder') { let f = end; sfx.zap(); for (const x of alive().filter((y) => y !== e && y.pos.distanceTo(e.pos) < 4)) { const p = chestOf(x); lightning(f, p, { color: 0x58a6ff, thick: 0.1 }); flash(p, { color: 0x6ab4ff, k: 3, life: 0.12, dist: 3 }); hit(x, x.pos.clone().sub(e.pos), { dmg: 16, color: 0x8cc8ff }); f = p; } }
          g.remove(o);
        }));
        await wait(0.3); u.play('Idle_A', { fade: 0.15 });
      }));
      busy = false;
    };
  };

  // ------------------------------------------------------------------ CASTER TOWERS (fire / electric / frost)
  const COL = { fire: 0xff6a1a, bolt: 0x58a6ff, frost: 0x7fd8ff };
  const mkCaster = async (t, el) => {
    const m = await inst('building_tower_A_blue.gltf'); m.position.y = t.base; t.g.add(m);
    const roof = node(m, 'building_tower_A_top_blue'); if (roof) roof.visible = false;
    t.top = t.base + 1.5; const C = COL[el], tier = t.tier;
    const mat = new THREE.MeshStandardMaterial({ color: C, emissive: C, emissiveIntensity: 1.1, roughness: 0.25, flatShading: true });
    const H = [0.45, 0.55, 0.65, 0.75, 0.9][tier], gem = new THREE.Group(); gem.position.y = t.top + 0.3 + H * 0.4; t.g.add(gem);
    const up = crystal(H, H * 0.34, mat); up.clear(); up.position.y = -H * 0.3; const dn = crystal(H * 0.45, H * 0.34, mat); dn.clear(); dn.rotation.x = Math.PI; dn.position.y = -H * 0.3; gem.add(up, dn);
    const sats = [], orb = new THREE.Group(); gem.add(orb);
    for (let i = 0; i < tier; i++) { const s = crystal(0.22, 0.09, mat); s.clear(); s.position.set(Math.cos(i / tier * 6.28) * 0.5, 0, Math.sin(i / tier * 6.28) * 0.5); orb.add(s); sats.push(s); }
    const rings = [];
    for (let i = 0; i < Math.max(0, tier - 1); i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.5 + i * 0.14, 0.022, 10, 48), new THREE.MeshBasicMaterial({ color: hot(C, 1.3), toneMapped: false })); r.rotation.x = 0.9 + i * 0.55; r.rotation.y = i * 1.3; gem.add(r); rings.push(r); }
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.2 + tier * 0.3, 2.2 + tier * 0.3), new THREE.MeshBasicMaterial({ map: poolTex, color: hot(C, 0.9), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); gem.add(glow);
    let chargeK = 0, idleCd = 0; t.gem = gem;
    t.pipY = t.top + 0.3 + H * 1.1 + 0.22; // tier diamonds float clear above the tall gem, never inside it
    tickers.add(t.up = (dt) => {
      gem.rotation.y += dt * (0.8 + chargeK * 6); gem.position.y = t.top + 0.3 + H * 0.4 + Math.sin(S.time * 1.8 + t.tier) * 0.05; orb.rotation.y += dt * 1.5;
      rings.forEach((r, i) => { r.rotation.z += dt * (1 + i * 0.5); }); glow.quaternion.copy(camera.quaternion);
      chargeK *= Math.exp(-dt * 3); const s = 1 + chargeK * 0.35; up.scale.set(H * 0.34 * s, H * s, H * 0.34 * s); mat.emissiveIntensity = 1.1 + chargeK * 3;
      idleCd -= dt; if (idleCd <= 0 && S.juice && t.g.parent.visible && !t.hold) {
        idleCd = el === 'bolt' ? 0.25 : 0.12; const p = t.pos.clone().add(gem.position);
        if (el === 'fire') { sparks(p.clone().add(V(0, H * 0.4, 0)), { n: 1, speed: 1.6, dir: V(0, 1, 0), cone: 0.4, color: 0xff8a30, mult: 6, life: 1.0, grav: -2, size: 0.6 }); puff(p.clone().add(V(0, H * 0.45, 0)), { size: 0.2, grow: 0.5, life: 0.4, color: 0xff7a1a, fire: true, mult: 3, rise: 1.2, a0: 0.8 }); }
        else if (el === 'bolt' && tier > 0) { const o = sats.length ? orb.children[Math.floor(rand(0, sats.length))].getWorldPosition(V()) : p.clone().add(V(rand(-0.5, 0.5), rand(0, 0.5), rand(-0.5, 0.5))); lightning(p, o, { color: C, life: 0.1, jag: 0.5, segs: 5, branches: 0, thick: 0.04 }); }
        else if (el === 'bolt') lightning(p, p.clone().add(V(rand(-0.4, 0.4), rand(0, 0.5), rand(-0.4, 0.4))), { color: C, life: 0.1, jag: 0.5, segs: 4, branches: 0, thick: 0.04 });
        else sparks(p.clone().add(V(rand(-0.3, 0.3), rand(-0.2, 0.4), rand(-0.3, 0.3))), { n: 1, speed: 0.6, color: 0xeaffff, mult: 6, life: 1.2, grav: 0.8, size: 0.6 });
      }
    });
    const tip = () => t.pos.clone().add(gem.position).add(V(0, H * 0.3, 0));
    const charge = async () => { chargeK = 1; ring(tip().setY(t.top + 0.05), { r: 1.6, color: C, life: 0.4, mult: 2 }); sfx.creak(); flash(tip(), { color: C, k: 6 + tier * 2, life: 0.35, dist: 5 }); await wait(0.35); };
    let busy = false;
    t.fire = async () => {
      if (busy) return; busy = true; const list = nearest(t); if (!list.length) { busy = false; return; }
      await charge();
      if (el === 'fire') {
        const n = [1, 1, 2, 3, 3][tier];
        await Promise.all(Array.from({ length: n }, async (_, i) => {
          await wait(i * 0.18); const from = tip(), tg = list[i % list.length], end = chestOf(tg), b = flameBolt(0xff6a10, 0.3 + tier * 0.07); g.add(b); b.position.copy(from);
          const tr = trail({ color: 0xff8a30, width: 0.3 + tier * 0.05, life: 0.5 }); burn(() => b.position.clone(), { dur: 0.6, size: 0.35 }); sfx.fire(); flash(from, { color: 0xff8a30, k: 12, life: 0.15, dist: 5 }); shake(0.1);
          await flight(b, from, end, shotT(from, end, 22, 0.15), 0.04, { tr }); g.remove(b);
          explosion(end.clone().setY(0.3), 0.8 + tier * 0.2); sfx.boom(0.6 + tier * 0.1); scorch(tg.pos.clone(), 1 + tier * 0.25, 12);
          if (tier >= 3) { burn(() => tg.pos.clone().add(V(0, 0.6, 0)), { dur: 3, size: 0.8 }); ring(tg.pos.clone().setY(0.05), { r: 4, color: 0xffc070, life: 0.6 }); }
          for (const e of alive()) if (e.pos.distanceTo(tg.pos) < 1.5 + tier * 0.3) hit(e, e.pos.clone().sub(tg.pos), { big: true, dmg: 45 + tier * 25, color: 0xffa040 });
        }));
      } else if (el === 'bolt') {
        const n = [1, 2, 3, 4, 6][tier]; let from = tip();
        for (let i = 0; i < n; i++) {
          const e = list[i % list.length], to = chestOf(e); sfx.zap(); lightning(from, to, { color: 0x58a6ff, thick: 0.12 + tier * 0.03 }); if (tier === 4) lightning(from, to, { color: 0xcfe6ff, thick: 0.035, life: 0.14 });
          flash(to, { color: 0x6ab4ff, k: 2.5, life: 0.12, dist: 3 }); sparks(to, { n: 10, speed: 7, color: 0x8cc8ff, mult: 4 }); dome(to, { r: 0.6, color: 0x6ab4ff, life: 0.16, mult: 1.5, power: 1.6 });
          await wait(0.04); hit(e, e.pos.clone().sub(t.pos), { dmg: 30 + tier * 12, color: 0x8cc8ff }); from = to; await wait(0.11);
        }
      } else {
        const tg = list[0], from = tip(), end = chestOf(tg);
        if (tier <= 2) {
          const b = iceBolt(0.22 + tier * 0.06); g.add(b); b.position.copy(from); const tr = trail({ color: 0x7fd8ff, width: 0.25, life: 0.5 }); let live = true; sfx.ice();
          spawn({ update(dt) { iceBoltSpin(b, dt); coldMist(b.position.clone(), 0.3, 1); return live; } });
          await flight(b, from, end, shotT(from, end, 22, 0.15), 0.04, { tr }); live = false; g.remove(b);
          const r = tier === 0 ? 0.1 : 1.9; for (const x of alive().filter((y) => y.pos.distanceTo(tg.pos) < r + 0.1)) freezeEnemy(x, 5);
          if (tier === 2) iceSpikes(tg.pos.clone(), { n: 10, r: 1.4, h: 1.1 }); shake(0.2);
        } else {
          let victims = []; const to = tg.pos.clone(), size = tier === 3 ? 0.8 : 1.1;
          await iceLane(from.clone().setY(0), to, { size, width: tier === 3 ? 1.6 : 2.6, onFinale: () => { victims = alive().filter((y) => y.pos.distanceTo(to) < (tier === 3 ? 2.2 : 3.4)); victims.forEach((x) => freezeEnemy(x, 6)); } });
        }
      }
      await wait(0.4); busy = false;
    };
  };

  // ------------------------------------------------------------------ assembling towers
  const mkTower = async (fam, tier, x, parent) => {
    const t = { fam, tier, x, pos: V(x, 0, Z0), g: new THREE.Group(), pips: null };
    t.g.position.copy(t.pos); parent.add(t.g); await dress(t);
    if (fam === 'cannon') await mkCannon(t); else if (fam === 'catapult') await mkCatapult(t); else if (fam === 'archer') await mkArcher(t); else await mkCaster(t, fam);
    t.dressTop(); return t;
  };
  const dispose = (list) => { list.forEach((t) => { t.g.parent?.remove(t.g); for (const k of ['up', 'sway', 'pipT', 'ringT', 'moteT', 'glintT']) if (t[k]) tickers.delete(t[k]); }); list.length = 0; };

  // ------------------------------------------------------------------ labels
  const lab = document.createElement('div'); lab.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden'; stage.appendChild(lab);
  const labels = SLOT.map(() => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;transform:translate(-50%,0);text-align:center;white-space:nowrap;font:600 9px/1.2 system-ui,sans-serif;color:#fff;background:rgba(15,20,32,.78);padding:3px 6px;border-radius:6px;border:1px solid rgba(255,255,255,.2);backdrop-filter:blur(3px);display:none'; lab.appendChild(d); return d; });
  const proj = V();
  tickers.add(() => {
    const w = stage.clientWidth, h = stage.clientHeight;
    labels.forEach((d, i) => {
      const t = i === 'demo' ? null : cur.list[i]; if (!t || !g.visible || demo.on) { d.style.display = 'none'; return; }
      proj.set(t.x, 0, Z0 + 0.7).project(camera); d.style.display = 'block'; d.style.left = ((proj.x * 0.5 + 0.5) * w) + 'px'; d.style.top = ((-proj.y * 0.5 + 0.5) * h) + 'px';
    });
  });
  const demoLab = labels[2];

  // ------------------------------------------------------------------ state + actions
  const cur = { fam: 'cannon', list: [] }; const demo = { on: false, t: null, tier: 0, gen: 0 };
  const select = async (fam) => {
    demo.gen++; demo.on = false; demoG.visible = false; dispose(demo.t ? [demo.t] : []); demo.t = null; row.visible = true; cur.fam = fam; dispose(cur.list);
    for (let i = 0; i < 5; i++) cur.list.push(await mkTower(fam, i, SLOT[i], row));
    labels.forEach((d, i) => { d.innerHTML = `<b style="color:#${TIER[i].c.toString(16).padStart(6, '0')}">T${i + 1} ${TIER[i].n}</b>`; });
  };
  const refresh = async (fam) => { await select(fam); if (scenes.towers) { scenes.towers.recipe = TIER.map((t, i) => [`T${i + 1} ${t.n}.`, FAMILY[fam].info[i]]); scenes.towers.recipeTitle = FAMILY[fam].label.slice(2) + ': five tiers'; if (g.visible) window.fxlab.show('towers'); } };
  const fireAll = async () => { prep(); const src = demo.on ? [demo.t] : cur.list; for (const t of src) { t.fire(); await wait(0.28); } };
  const fireOne = (i) => { prep(); (demo.on ? demo.t : cur.list[i]).fire(); };

  const below = new THREE.Plane(V(0, -1, 0), 0), above = new THREE.Plane(V(0, 1, 0), 0), state = { y: 0 };
  onTick(() => { below.constant = state.y; above.constant = -state.y; });
  const clip = (o, pl) => o.traverse((m) => { if (m.material) for (const k of [].concat(m.material)) { k.clippingPlanes = pl ? [pl] : null; k.needsUpdate = true; } });
  // white-hot infusion: lit surfaces glow brightest at the seam and cool off with distance from it, on both the old and the new tower
  const INF = { seam: { value: 0 }, on: { value: 1 }, heat: { value: new THREE.Color(0xcfeaff) } };
  const infuse = (root) => root.traverse((m) => {
    if (!m.isMesh) return;
    const patch = (mt) => {
      if (!mt.isMeshStandardMaterial) return mt;
      const c = mt.clone();
      c.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uSeam: INF.seam, uOn: INF.on, uHeat: INF.heat });
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 wp0 = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nwp0 = instanceMatrix * wp0;\n#endif\nvWY = (modelMatrix * wp0).y;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWY;\nuniform float uSeam;\nuniform float uOn;\nuniform vec3 uHeat;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += uHeat * uOn * 2.2 * exp(-abs(vWY - uSeam) * 2.6);');
      };
      c.customProgramCacheKey = () => 'infuse';
      return c;
    };
    m.material = Array.isArray(m.material) ? m.material.map(patch) : patch(m.material);
  });

  let upBusy = false;
  const upgradeDemo = async () => {
    if (upBusy) return; upBusy = true; const gen = ++demo.gen; const live = () => gen === demo.gen; row.visible = false; demo.on = true; demoG.visible = true;
    if (demo.t) dispose([demo.t]);
    demo.tier = 0; const first = await mkTower(cur.fam, 0, 0, demoG); if (!live()) { dispose([first]); upBusy = false; return; } demo.t = first;
    labels[2].style.display = 'block'; setStep(0);
    for (let i = 1; i < 5; i++) {
      await wait(1.0); if (!live()) break; prep(); demo.t.fire(); await wait(2.6); if (!live()) break;
      const old = demo.t, nt = await mkTower(cur.fam, i, 0, demoG); if (!live()) { dispose([nt]); break; } setStep(Math.min(i, 3));
      nt.hold = true; old.hold = true; INF.on.value = 1; INF.seam.value = 0; infuse(nt.g); infuse(old.g);
      state.y = 0.01; clip(nt.g, below); clip(old.g, above); sfx.creak(); poolGlow(V(0, 0, Z0), 3, 1.4, 0.5);
      await glowRise(V(0, 0, Z0), 0.85, nt.top + (nt.pipY ? nt.pipY - nt.top + 0.3 : 0.7), 1.6, (y, by) => { state.y = by; INF.seam.value = by; if (nt.hold && by > 1.2) nt.hold = false; }, 1.6, { rim: true });
      INF.on.value = 0; nt.hold = false;
      dispose([old]); clip(nt.g, null); demo.t = nt; demo.tier = i;
      sfx.boom(0.5); shake(0.4); hitstop(70); ring(V(0, 0.08, Z0), { r: 4.4, color: TIER[i].c, life: 0.7, mult: 3 }); flash(V(0, 1.5, Z0), { color: TIER[i].c, k: 12, life: 0.35, dist: 7 });
      sparks(V(0, nt.top, Z0), { n: 26, speed: 7, color: TIER[i].c, mult: 5 }); popText(V(0, nt.top + 1.1, Z0), 'TIER ' + (i + 1), { color: '#bfe6ff', size: 0.9 });
    }
    if (live()) { await wait(0.8); if (live() && demo.t) { prep(); demo.t.fire(); await wait(3); } }
    upBusy = false;
  };
  const backToRow = async () => { if (upBusy) return; await select(cur.fam); };

  await select('cannon');
  scenes.towers = {
    group: g, title: 'Towers and upgrades',
    blurb: 'Six tower types, five upgrade tiers each, built from the same KayKit pieces. Towers stay compact: upgrades add a low stone plinth, bigger weapons, richer metal, flags and glowing rings.',
    cam: [[0, 5.4, 13.2], [0, 1.6, 0.2]],
    enter: () => { setStep(-1); bloom.strength = 0.22; bloom.threshold = 1.5; },
    leave: () => { bloom.strength = 0.6; bloom.threshold = 1.05; },
    buttons: [
      ['— Pick a tower family —'],
      ...Object.keys(FAMILY).map((k) => [FAMILY[k].label, () => refresh(k)]),
      ['— See it work —'],
      ['🎯 Fire all tiers', fireAll, 'go'], ['⬆ Upgrade one tower T1 → T5', upgradeDemo, 'go'], ['▦ Back to the lineup', () => refresh(cur.fam)], ['♻ Reset foes', resetEnemies],
    ],
    recipeTitle: 'Cannon: five tiers',
    recipe: TIER.map((t, i) => [`T${i + 1} ${t.n}.`, FAMILY.cannon.info[i]]),
    rules: ['Each tier changes the silhouette, not only the numbers, so players can read a tower from far away.', 'Upgrades use the same white-blue light that builds towers.', 'Gold and white trim are reserved for high tiers; a Mythic tower should be spotted across the map.'],
  };
}
