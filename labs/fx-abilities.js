// Class ability kits: every hero's signature moves, built from the hero's own weapon and real physics (hit-stop, debris, springs).
// Three lab scenes: Knight kits, Ranger kits, Caster kits. Each hero gets a few abilities; everything starts at the weapon or the hand.
import {
  THREE, S, rand, clamp, lerp, easeOut, easeBack, V, scene, onTick, spawn, after, sparks, ring, flash, puff, debris, star, dome, scorch, sfx, shake, hitstop,
  load, inst, char, equip, spot, wpos, popText, trail, lightning, sigil, explosion, glide, Spring, setEmissive, hot, handBone, flameBolt, fireTrail, chunks,
  arrowStyle, lob, poolTex, tameMetal,
} from '../client/fx-core.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { spike, eruptField, tremble, blob, earthReady, setSchool } from '../client/fx-earth.js';
import { lightColumn, slowmo } from '../client/fx-kit.js';

const PI = Math.PI, sm = (k) => k * k * (3 - 2 * k);
const snd = (n, ...a) => sfx[n]?.(...a);
const glowMat = (color, k = 3) => new THREE.MeshBasicMaterial({ color: hot(color, k), toneMapped: false });
const orb = (color, r = 0.2, k = 3) => new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), glowMat(color, k));
const drop = (m) => { m.removeFromParent(); m.geometry?.dispose(); m.material?.dispose?.(); };
const starGeo = (() => {
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.42 : 1, a = (i / 10) * PI * 2 + PI / 2; if (i) sh.lineTo(Math.cos(a) * r, Math.sin(a) * r); else sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.34, bevelEnabled: false }); g.translate(0, 0, -0.17); return g;
})();
const wingGeo = (() => {
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0.2, 0.2); sh.lineTo(0.5, 0.12); sh.lineTo(0.42, -0.02); sh.lineTo(0.34, 0.04); sh.lineTo(0.26, -0.1); sh.lineTo(0.12, -0.04); sh.closePath();
  return new THREE.ShapeGeometry(sh);
})();

// An object flying a real arc. tumble spins it end over end; roll spins it about its own flight line; otherwise it points along its path.
const toss = (obj, from, to, T, h, { tr = null, tumble = 0, roll = 0, ease = (u) => u } = {}) => new Promise((res) => {
  let a = 0; obj.position.copy(from); if (tr) tr.head.copy(from);
  const at = (k) => from.clone().lerp(to, k).add(V(0, 4 * h * k * (1 - k), 0));
  spawn({ update(dt) {
    a += dt; const u = Math.min(1, a / T), k = ease(u), p = at(k), n = at(Math.min(1, k + 0.02));
    obj.position.copy(p);
    if (tumble) { obj.rotation.x += tumble * dt; obj.rotation.z += tumble * 0.35 * dt; }
    else { if (n.distanceToSquared(p) > 1e-7) obj.lookAt(n); if (roll) obj.rotateZ(a * roll); }
    if (tr) tr.head.copy(p);
    if (u >= 1) { tr?.stop(); res(); return false; }
    return true;
  } });
});

export default async function abilities(ctx) {
  const { scenes, setStep, wait, flight, shotT, mkEnemy, hit, resetEnemies, goCam } = ctx;
  await earthReady;
  const FOE_KINDS = [
    ['Skeleton_Warrior.glb', 1.3, [['Skeleton_Blade.gltf', 'r'], ['Skeleton_Shield_Small_A.gltf', 'l']]],
    ['Skeleton_Minion.glb', 1.15, [['Skeleton_Axe.gltf', 'r']]],
    ['Skeleton_Rogue.glb', 1.2, [['Skeleton_Dagger.gltf', 'r'], ['Skeleton_Dagger.gltf', 'l']]],
  ];
  const FOE_SPOTS = [[1.0, -1.8], [1.5, -0.1], [2.7, 1.0], [2.1, 2.0], [3.5, -1.3], [4.3, 0.5]];
  const gold = 0xffd27a;

  // ============================ scene builder ============================
  const mkScene = async ({ roster, homeX }) => {
    const g = new THREE.Group(); scene.add(g); g.visible = false;
    const H = {}, st = {}, kick = {};
    for (const d of roster) {
      const c = await char(d.file, 1.75); c.wrap.rotation.y = PI / 2; c.wrap.visible = false; g.add(c.wrap); c.play('Idle_A');
      const w = []; for (const [f, side, o] of d.weapons) w.push({ o: await equip(c, f, side, o || {}), f });
      // a spot a fraction t of the way along a weapon (so tips and heads are measured from the real model, not guessed)
      const at = async (wi, t, ox = 0, oz = 0) => { const bx = new THREE.Box3().setFromObject((await load(w[wi].f)).scene); return spot(w[wi].o, (bx.min.x + bx.max.x) / 2 + ox, lerp(bx.min.y, bx.max.y, t), (bx.min.z + bx.max.z) / 2 + oz); };
      H[d.key] = { c, w: w.map((x) => x.o), tip: await at(d.tipOn || 0, d.t ?? 1), home: d.x ?? homeX, d };
      for (const [name, [wi, x, y, z]] of Object.entries(d.spots || {})) H[d.key][name] = spot(w[wi].o, x, y, z);
      st[d.key] = { x: H[d.key].home, y: 0, z: 0 }; kick[d.key] = new Spring(160, 25);
    }
    onTick((dt) => { if (g.visible) for (const k in H) { const s = st[k]; H[k].c.wrap.position.set(s.x + kick[k].step(dt), s.y, s.z); } });
    const foes = [];
    for (let i = 0; i < FOE_SPOTS.length; i++) {
      const [f, h, ws] = FOE_KINDS[i % FOE_KINDS.length], [x, z] = FOE_SPOTS[i], e = await mkEnemy(x, z, -PI / 2, f, h, 3);
      for (const [wf, side] of ws) await equip(e.c, wf, side);
      e.face = -PI / 2; g.add(e.c.wrap); foes.push(e);
    }
    const L = { g, H, st, kick, foes };
    L.alive = () => foes.filter((e) => !e.dead);
    L.chest = (e) => e.pos.clone().add(V(0, e.h * 0.55, 0));
    L.P = (k) => V(st[k].x, 0, st[k].z);
    L.tipP = (k) => wpos(H[k].tip);
    L.hand = (k, side = 'r') => wpos(handBone(H[k].c, side));
    L.play = (k, n, o) => H[k].c.play(n, o);
    L.step = setStep;
    L.go = (k, x, z, T, o = {}) => glide(V(st[k].x, 0, st[k].z), V(x, 0, z), T, (nx, ny, nz) => { st[k].x = nx; st[k].y = ny; st[k].z = nz; }, o);
    L.slide = (e, dx, dz, T) => glide(e.pos.clone(), e.pos.clone().add(V(dx, 0, dz)), T, (x, y, z) => { e.pos.x = x; e.pos.z = z; }, { ease: easeOut });
    L.face = (k, p, dur = 0.16) => new Promise((res) => {
      const w = H[k].c.wrap, y0 = w.rotation.y; let d = Math.atan2(p.x - st[k].x, p.z - st[k].z) - y0; d = Math.atan2(Math.sin(d), Math.cos(d)); let a = 0;
      spawn({ update(dt) { a += dt; w.rotation.y = y0 + d * easeOut(clamp(a / dur)); if (a >= dur) { res(); return false; } return true; } });
    });
    L.beat = async (k, name, frac = 0.5, { speed = 1, fade = 0.1 } = {}) => { const c = H[k].c; c.play(name, { once: true, speed, fade }); await wait((c.dur(name) * frac) / speed); };
    L.back = async (k) => { const w = H[k].c.wrap; w.rotation.y = -PI / 2; L.play(k, 'Running_A', { speed: 1.3, fade: 0.08 }); await L.go(k, H[k].home, 0, 0.7, { ease: sm }); w.rotation.y = PI / 2; L.play(k, 'Idle_A', { fade: 0.15 }); };
    L.strike = (e, dir, o = {}) => { if (e.dead) return; if (o.kill) e.hp = 1; else if (o.keep) e.hp = Math.max(e.hp, 2); hit(e, dir, o); };
    L.cluster = () => { const a = L.alive(); if (!a.length) return foes[1]; return a.map((e) => [e, a.filter((o) => o.pos.distanceTo(e.pos) < 2.4).length]).sort((p, q) => q[1] - p[1])[0][0]; };
    L.near = (p) => [...L.alive()].sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))[0] || foes[1];
    L.pick = (n) => [...L.alive()].sort(() => Math.random() - 0.5).slice(0, n).sort((a, b) => a.pos.x - b.pos.x);
    L.inRange = (c, r) => L.alive().filter((e) => e.pos.distanceTo(c) < r);
    L.hitAll = (c, r, o = {}) => { for (const e of L.inRange(c, r)) L.strike(e, e.pos.clone().sub(c).setY(0).normalize().add(V(0.01, 0, 0)), o); };
    // march foes into a straight line in front of the hero (a piercing shot needs one)
    L.line = async (zl, n, T = 0.7) => {
      const list = L.alive().sort((a, b) => a.pos.x - b.pos.x).slice(0, n); let i = 0;
      await Promise.all(list.map((e) => { const x = 0.9 + i++ * 1.15; e.c.play('Walking_A', { fade: 0.1 }); return L.slide(e, x - e.pos.x, zl + rand(-0.12, 0.12) - e.pos.z, T).then(() => e.c.play('Idle_A', { fade: 0.15 })); }));
      return list;
    };
    L.stun = (e, secs = 2.2) => {
      const bits = [0, 1, 2].map(() => { const m = new THREE.Mesh(starGeo, glowMat(0xffe08a, 3)); m.scale.setScalar(0.1); g.add(m); return m; }); let a = 0;
      spawn({ update(dt) { a += dt; bits.forEach((m, i) => { const t = a * 5 + i * 2.1; m.position.set(e.pos.x + Math.cos(t) * 0.38, e.pos.y + e.h + 0.15 + Math.sin(a * 6 + i) * 0.03, e.pos.z + Math.sin(t) * 0.38); m.rotation.y = t; }); return a < secs; }, dispose() { bits.forEach((m) => m.removeFromParent()); } });
    };
    // a frozen copy of the hero's current pose, glowing and fading (afterimage)
    L.ghost = (k, color = 0x8aa0ff, life = 0.4) => {
      const w = H[k].c.wrap, o = cloneSkinned(H[k].c.body);
      const mat = new THREE.MeshBasicMaterial({ color: hot(color, 1.6), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      o.traverse((m) => { if (m.isMesh || m.isSkinnedMesh) { m.material = mat; m.castShadow = false; m.frustumCulled = false; } });
      const h = new THREE.Group(); h.position.copy(w.position); h.rotation.copy(w.rotation); h.scale.copy(w.scale); h.add(o); g.add(h); let a = 0;
      spawn({ update(dt) { a += dt; mat.opacity = 0.55 * (1 - a / life) ** 1.4; return a < life; }, dispose() { h.removeFromParent(); mat.dispose(); } });
    };
    // light columns are made once per scene and reused (thin warning shaft, wide strike shaft)
    L.cols = { thin: lightColumn(g, { color: gold, r: 0.22, h: 16, gain: 1 }), wide: lightColumn(g, { color: gold, r: 1.1, h: 16, gain: 1 }) };
    L.shaft = (which, x, z, color, k, fadeSec = 0) => {
      const f = L.cols[which]; f.g.position.set(x, 0, z); f.setColor(color); f.k = k;
      if (fadeSec) { let a = 0; spawn({ update(dt) { a += dt; f.k = k * Math.max(0, 1 - a / fadeSec); return a < fadeSec; } }); }
    };
    let busy = false, last = roster[0].key;
    const resetFoes = () => { if (foes.some((e) => e.dead || e.frozen || e.pos.distanceTo(e.home) > 0.05)) resetEnemies(); };
    const show = (k) => { for (const x in H) H[x].c.wrap.visible = x === k; };
    const home = (k) => {
      const w = H[k].c.wrap; Object.assign(st[k], { x: H[k].home, y: 0, z: 0 }); w.rotation.set(0, PI / 2, 0); w.scale.setScalar(1); setEmissive(w, 0, 0);
      kick[k].x = kick[k].v = 0; w.visible = true;
    };
    L.run = async (k, fn) => {
      if (busy) return; busy = true; last = k;
      try { show(k); home(k); resetFoes(); H[k].c.play('Idle_A', { fade: 0.1 }); setStep(0); await wait(0.2); await fn(); setStep(4); await wait(0.45); }
      catch (err) { console.error('ability failed', err); }
      home(k); H[k].c.play('Idle_A', { fade: 0.2 }); busy = false;
    };
    L.enter = () => { busy = false; show(last); home(last); resetEnemies(); };
    L.publish = ({ id, title, blurb, cam, sections, recipe, rules, bloom }) => {
      const buttons = [];
      for (const [head, k, list] of sections) { buttons.push([head]); for (const [label, fn] of list) buttons.push([label, () => L.run(k, fn), 'go']); }
      buttons.push(['♻ Reset foes', () => resetEnemies()]);
      scenes[id] = { group: g, title, blurb, cam, enter: L.enter, buttons, recipeTitle: recipe[0], recipe: recipe[1], rules };
    };
    return L;
  };

  // shared arrow / bolt bodies for the ranger kits
  const arrowSrc = 'arrow_bow.gltf', boltSrc = 'arrow_crossbow.gltf';
  const mkShaft = async (L, file, scale = 0.75) => { const o = new THREE.Group(), m = await inst(file); m.scale.setScalar(scale); o.add(m); L.g.add(o); return o; };
  const nockOf = (L, k) => { const r = L.hand(k, 'r'), l = L.hand(k, 'l'), d = l.clone().sub(r).normalize(); return { p: r.clone().addScaledVector(d, 0.3), d }; };

  // =====================================================================================================
  // KNIGHTS: Knight, Paladin, Barbarian
  // =====================================================================================================
  {
    const L = await mkScene({
      homeX: -3.4,
      roster: [
        { key: 'knight', file: 'Knight.glb', weapons: [['sword_1handed.gltf', 'r'], ['shield_badge_color.gltf', 'l']] },
        { key: 'paladin', file: 'Paladin.glb', weapons: [['paladin_hammer.gltf', 'r'], ['shield_round_color.gltf', 'l']], t: 0.9 },
        { key: 'barb', file: 'Barbarian.glb', weapons: [['axe_2handed.gltf', 'r']], t: 0.85 },
      ],
    });
    const { g, st, kick, H, go, play, strike, alive, chest, step, hand, back, beat } = L;
    const bannerSrc = await inst('banner_yellow_full.gltf');

    const shieldCharge = async () => {
      const k = 'knight', s = st[k], seen = new Set();
      play(k, 'Melee_Block', { fade: 0.08 }); snd('creak'); sparks(hand(k, 'l'), { n: 10, speed: 3, color: 0x9fd8ff, mult: 5, life: 0.4 });
      await wait(0.35); step(1);
      play(k, 'Running_A', { speed: 1.6, fade: 0.05 }); snd('whoosh'); snd('rumble');
      let live = true, t = 0;
      spawn({ update(dt) {
        t -= dt;
        if (t <= 0) { t = 0.045; puff(V(s.x - 0.2, 0.15, s.z + rand(-0.3, 0.3)), { size: 0.7, grow: 2, life: 0.9, color: 0x9a8a70, rise: 0.4, a0: 0.45 }); sparks(V(s.x, 0.1, s.z), { n: 2, speed: 3, dir: V(-1, 0.3, 0), cone: 0.5, color: 0xffc070, mult: 4, life: 0.35 }); }
        for (const e of alive()) if (!seen.has(e) && Math.abs(e.pos.z - s.z) < 1.0 && s.x + 0.9 > e.pos.x) {
          seen.add(e); step(2); strike(e, V(0.75, 0, Math.sign(e.pos.z - s.z || 1)), { kill: true, big: true, dmg: 48, color: 0x9fd8ff, hs: 90 });
          ring(e.pos.clone(), { r: 1.5, color: 0xbfe6ff, life: 0.35 }); snd('clank'); shake(0.2);
        }
        return live;
      } });
      await go(k, 5.4, 0, 0.78, { ease: (u) => u * u * (1.5 - 0.5 * u) }); live = false; step(3);
      for (let i = 0; i < 4; i++) puff(V(st[k].x + rand(-0.4, 0.4), 0.2, rand(-0.5, 0.5)), { size: 1, grow: 2.2, life: 1.1, color: 0x9a8a70, rise: 0.5, a0: 0.5 });
      play(k, 'Melee_Block_Hit', { once: true }); await wait(0.5); await back(k);
    };
    const rally = async () => {
      const k = 'knight'; play(k, 'Cheering', { once: true, fade: 0.1 }); snd('horn');
      const box = new THREE.Box3().setFromObject(bannerSrc), sc = 2.5 / Math.max(0.1, box.getSize(V()).y), grp = new THREE.Group(), b = bannerSrc.clone(true);
      b.scale.setScalar(sc); b.position.y = -box.min.y * sc; grp.add(b); const bx = st[k].x + 2.1; grp.position.set(bx, 9, 0.1); g.add(grp);
      await wait(0.5); step(1); snd('whoosh');
      let vy = 0; await new Promise((res) => spawn({ update(dt) { vy += 40 * dt; grp.position.y -= vy * dt; grp.rotation.z = -0.08; if (grp.position.y <= 0) { grp.position.y = 0; res(); return false; } return true; } }));
      const c0 = V(bx, 0, 0.1); step(2); snd('thud'); snd('boom', 0.5); shake(0.5); hitstop(90);
      ring(c0, { r: 7, color: gold, life: 0.8, mult: 3 }); ring(c0, { r: 4, color: 0xffffff, life: 0.5, mult: 2 }); dome(c0.clone().setY(0.3), { r: 2, color: gold, life: 0.3, mult: 3 }); flash(c0.clone().setY(1), { color: gold, k: 14, life: 0.3, dist: 8 });
      debris(c0.clone().setY(0.1), { n: 12, speed: 6 }); for (let i = 0; i < 6; i++) puff(c0.clone().add(V(rand(-0.6, 0.6), 0.2, rand(-0.6, 0.6))), { size: 1, grow: 2.2, life: 1.2, color: 0x9a8a70, rise: 0.5, a0: 0.5 });
      sparks(c0.clone().setY(2.2), { n: 30, speed: 4, dir: V(0, 1, 0), cone: 0.5, color: gold, mult: 5, life: 1.6, grav: -1.5 });
      popText(V(bx, 3.4, 0), 'RALLY!  +25% DAMAGE', { color: '#ffd27a', size: 0.8 });
      const sp = new Spring(120, 5); sp.x = 0.3; let a = 0; step(3);
      for (const e of alive()) if (e.pos.x < bx + 4) { e.kx.v += 7; e.sq.x = 0.18; e.sq.to = 0; }
      await new Promise((res) => spawn({ update(dt) {
        a += dt; grp.rotation.z = sp.step(dt);
        if (Math.random() < dt * 40) sparks(V(bx + rand(-1.2, 1.2), 0.2, rand(-1.2, 1.2)), { n: 1, speed: 1.4, dir: V(0, 1, 0), cone: 0.3, color: gold, mult: 4, life: 1.2, grav: -1.4, size: 0.6 });
        if (a > 1.7) { const q = Math.max(0, 1 - (a - 1.7) * 3); grp.scale.setScalar(q); if (q <= 0) { grp.removeFromParent(); res(); return false; } }
        return true;
      } }));
    };
    const shieldBash = async () => {
      const k = 'knight', e = L.near(V(0, 0, 0)), tx = e.pos.x - 1.15;
      play(k, 'Running_A', { speed: 1.5, fade: 0.06 }); await L.face(k, e.pos, 0.1); await go(k, tx, e.pos.z, 0.55, { ease: sm }); step(1);
      play(k, 'Melee_Block_Attack', { once: true, speed: 1.3, fade: 0.04 }); await wait(0.16); step(2);
      const hp = e.pos.clone().add(V(-0.5, 1, 0)); snd('clank'); snd('thud');
      flash(hp, { color: 0xffffff, k: 16, life: 0.12, dist: 5 }); sparks(hp, { n: 22, speed: 8, dir: V(1, 0.2, 0), cone: 0.6, color: 0xffe08a, mult: 6, life: 0.5 }); ring(hp.clone().setY(0.1), { r: 1.6, color: 0xffffff, life: 0.3 });
      strike(e, V(1, 0, 0), { keep: true, big: true, dmg: 31, color: 0xffffff, hs: 130 }); kick[k].v += 6;
      await L.slide(e, 1.7, 0, 0.32); dust(e.pos); L.stun(e, 2.6); step(3); popText(chest(e).add(V(0, 0.8, 0)), 'STUNNED', { color: '#ffe08a', size: 0.7 });
      await wait(0.9); await L.face(k, V(5, 0, 0), 0.1); await back(k);
    };
    const dust = (p) => { for (let i = 0; i < 3; i++) puff(p.clone().add(V(rand(-0.3, 0.3), 0.1, rand(-0.3, 0.3))), { size: 0.5, grow: 2, life: 0.9, color: 0x8a8070, rise: 0.5, a0: 0.4 }); };

    const smite = async () => {
      const k = 'paladin', e = L.cluster(), c = e.pos.clone();
      play(k, 'Ranged_Magic_Raise', { once: true, fade: 0.1 }); snd('rise');
      let a = 0; spawn({ update(dt) { a += dt; sparks(L.tipP(k), { n: 2, speed: 2.5, color: gold, mult: 3, life: 0.4, grav: -1.5 }); return a < 0.7; } });
      sigil(() => L.tipP(k), { r: 0.55, color: gold, life: 0.85, mult: 1.5 }); await wait(0.45); step(1);
      L.shaft('thin', c.x, c.z, 0xfff0c0, 0.5); for (let i = 0; i < 12; i++) after(i * 0.04, () => sparks(V(c.x + rand(-1, 1), 0.1, c.z + rand(-1, 1)), { n: 2, speed: 1.2, dir: V(0, 1, 0), cone: 0.3, color: gold, mult: 4, life: 0.7, grav: -1 }));
      snd('chime'); await wait(0.55); step(2);
      L.cols.thin.k = 0; L.shaft('wide', c.x, c.z, 0xfff0c0, 1.5, 0.5); snd('boom', 0.9); snd('zap');
      flash(V(c.x, 1.5, c.z), { color: 0xfff0c0, k: 40, life: 0.35, dist: 10 }); explosion(c.clone().setY(0.2), 1.0, { color: gold }); ring(c, { r: 6, color: 0xfff0c0, life: 0.7, mult: 3 });
      sparks(c.clone().setY(0.4), { n: 40, speed: 9, dir: V(0, 1, 0), cone: 0.5, color: 0xfff0c0, mult: 6, life: 1.3, grav: 3 });
      L.hitAll(c, 2.0, { kill: true, big: true, dmg: 62, color: gold, hs: 110 }); step(3); await wait(0.6);
    };
    const consecrate = async () => {
      const k = 'paladin'; play(k, 'Running_A', { speed: 1.3, fade: 0.06 }); await go(k, -0.7, 0, 0.55, { ease: sm });
      play(k, 'Melee_1H_Attack_Chop', { once: true, speed: 1.1, fade: 0.06 }); await wait(0.36); step(1);
      const c = V(st[k].x + 1.4, 0, 0), R = 3; snd('hammer'); snd('boom', 0.6); shake(0.5); hitstop(80);
      ring(c, { r: R + 1.5, color: gold, life: 0.7, mult: 3 }); dome(c.clone().setY(0.2), { r: 1.6, color: 0xfff0c0, life: 0.3, mult: 3 }); debris(c.clone().setY(0.2), { n: 8, speed: 5 });
      const mat = new THREE.MeshBasicMaterial({ map: poolTex, color: hot(gold, 1.3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 48), mat); disc.rotation.x = -PI / 2; disc.position.set(c.x, 0.05, c.z); g.add(disc);
      L.shaft('wide', c.x, c.z, gold, 0.3);
      let a = 0, tick = 0; step(2);
      await new Promise((res) => spawn({ update(dt) {
        a += dt; mat.opacity = 0.75 * Math.min(1, a / 0.2) * clamp((3.4 - a) / 0.6); L.cols.wide.k = 0.3 * clamp((3.4 - a) / 0.6);
        if (Math.random() < dt * 60) { const an = rand(0, 6.28), d = R * Math.sqrt(Math.random()); sparks(V(c.x + Math.cos(an) * d, 0.1, c.z + Math.sin(an) * d), { n: 1, speed: 1.3, dir: V(0, 1, 0), cone: 0.3, color: gold, mult: 4, life: 1.3, grav: -1.4, size: 0.6 }); }
        if (a > 0.7 + tick * 0.9 && tick < 3) {
          tick++; const last = tick === 3; ring(c, { r: R, color: 0xfff0c0, life: 0.45, mult: 2.5 }); snd('chime'); step(3);
          for (const e of L.inRange(c, R)) { L.strike(e, e.pos.clone().sub(c).setY(0).normalize().add(V(0.01, 0, 0)), last ? { kill: true, big: true, dmg: 40, color: 0xfff0c0 } : { keep: true, soft: true, dmg: 14, color: gold, nums: true }); setEmissive(e.c.wrap, gold, 0.9); after(0.12, () => setEmissive(e.c.wrap, 0, 0)); }
        }
        if (a > 3.4) { drop(disc); L.cols.wide.k = 0; res(); return false; } return true;
      } }));
      await back(k);
    };
    const hammerThrow = async () => {
      const k = 'paladin', e = L.near(V(2, 0, 0)), held = H[k].w[0];
      await L.face(k, e.pos, 0.12); play(k, 'Throw', { once: true, speed: 1.1, fade: 0.06 }); await wait(0.26); step(1);
      const hm = await inst('paladin_hammer.gltf'); tameMetal(hm); g.add(hm); held.visible = false; const from = L.hand(k, 'r'), to = chest(e);
      snd('whoosh'); const tr = trail({ color: gold, width: 0.2, life: 0.35, mult: 2.5 }); step(2);
      await toss(hm, from, to, 0.42, 0.5, { tr, tumble: -24 }); step(3);
      strike(e, V(1, 0, 0), { kill: true, big: true, dmg: 58, color: gold, hs: 120 }); ring(e.pos.clone(), { r: 2.2, color: gold, life: 0.4 }); snd('clank'); shake(0.35);
      chunks(to, V(1, 0.3, 0), { n: 10, speed: 7, size: 0.14 }); await wait(0.25);
      const tr2 = trail({ color: gold, width: 0.16, life: 0.3, mult: 2 });
      await toss(hm, to, L.hand(k, 'r'), 0.5, 0.3, { tr: tr2, tumble: 20 }); drop2(hm); held.visible = true; snd('clank'); sparks(L.hand(k, 'r'), { n: 12, speed: 4, color: gold, mult: 5, life: 0.4 }); kick[k].v += 5;
      await wait(0.3);
    };
    const drop2 = (o) => o.removeFromParent();

    const leap = async () => {
      const k = 'barb', e = L.cluster(), c = e.pos.clone();
      play(k, 'Jump_Start', { once: true, speed: 1.3, fade: 0.05 }); snd('creak'); await wait(0.18); step(1); play(k, 'Jump_Idle', { fade: 0.08 }); snd('whoosh');
      const tr = trail({ color: 0xffa060, width: 0.25, life: 0.35, mult: 2 });
      let live = true; spawn({ update() { tr.head.copy(V(st[k].x, st[k].y + 1.1, st[k].z)); return live; } });
      await go(k, c.x - 1.0, c.z, 0.66, { arc: 4.2, ease: sm }); live = false; tr.stop(); step(2);
      play(k, 'Jump_Land', { once: true, fade: 0.04 }); snd('thud'); snd('boom', 1); snd('rumble');
      explosion(c.clone(), 1.1, { color: 0xffb060 }); ring(c, { r: 6.5, color: 0xffc070, life: 0.8 }); scorch(c, 1.8, 14); eruptField(g, c, 2.3, c, { speed: 9 }); shake(0.85); hitstop(120);
      debris(c.clone().setY(0.3), { n: 26, speed: 9, up: 1.4 });
      for (const x of L.inRange(c, 3)) L.strike(x, x.pos.clone().sub(c).setY(0).normalize().add(V(0.01, 0, 0)), { kill: true, big: true, dmg: 75, color: 0xffa040, hs: 100 });
      step(3); await wait(0.7); await back(k);
    };
    const rage = async () => {
      const k = 'barb', c = H[k].c, w = c.wrap; play(k, 'Cheering', { once: true, speed: 1.3, fade: 0.1 });
      const beatOnce = async (n) => {
        snd('thud'); snd('rumble'); shake(0.3); ring(V(st[k].x, 0, 0), { r: 2.4 + n * 1.2, color: 0xff3a2a, life: 0.5, mult: 3 }); flash(V(st[k].x, 1.4, 0), { color: 0xff2a1a, k: 10, life: 0.25, dist: 6 });
        let a = 0; spawn({ update(dt) { a += dt; const u = Math.min(1, a / 0.4); w.scale.setScalar(1 + 0.1 * Math.sin(u * PI) + 0.05 * n); setEmissive(w, 0xff2a10, (1 - u) * 1.1 + 0.15 * n); return u < 1; } });
        await wait(0.45);
      };
      await beatOnce(0); step(1); await beatOnce(1); step(2); await beatOnce(2); step(3);
      snd('horn'); snd('boom', 1); shake(0.7); hitstop(100);
      const c0 = V(st[k].x, 0, 0); ring(c0, { r: 9, color: 0xff4a30, life: 0.9, mult: 3 }); dome(c0.clone().setY(1.2), { r: 3, color: 0xff3a2a, life: 0.4, mult: 3 });
      for (let i = 0; i < 6; i++) puff(c0.clone().add(V(rand(-0.5, 0.5), 1 + rand(0, 0.8), rand(-0.5, 0.5))), { size: 1.2, grow: 2.4, life: 0.9, color: 0xc82818, fire: true, mult: 2, rise: 0.3, drift: 3, a0: 0.7 });
      for (const e of alive()) { e.kx.v += 16; e.sq.x = 0.3; e.sq.to = 0; L.strike(e, V(1, 0, 0), { keep: true, soft: true, dmg: 20, color: 0xff6a4a }); }
      popText(V(st[k].x, 3.2, 0), 'BLOODRAGE  +40% DAMAGE', { color: '#ff6a4a', size: 0.8 });
      let a = 0; spawn({ update(dt) { a += dt; w.scale.setScalar(1.1 - 0.06 * clamp((a - 2.4) / 1.2)); setEmissive(w, 0xff2a10, 0.35 * (1 - clamp((a - 2.2) / 1.4))); if (Math.random() < dt * 30) sparks(V(st[k].x + rand(-0.5, 0.5), rand(0.2, 1.8), rand(-0.4, 0.4)), { n: 1, speed: 1.3, dir: V(0, 1, 0), cone: 0.4, color: 0xff4a30, mult: 4, life: 1, grav: -1.5, size: 0.6 }); return a < 3.6; } });
      await wait(2.4);
    };
    const earthsplit = async () => {
      const k = 'barb', hx = st[k].x, zl = 0;
      play(k, 'Melee_2H_Attack_Slice', { once: true, speed: 1, fade: 0.08 }); snd('creak'); await wait(H[k].c.dur('Melee_2H_Attack_Slice') * 0.46); step(1);
      setSchool('fire'); snd('boom', 1); snd('rumble'); shake(0.7); hitstop(90); kick[k].v -= 6;
      const tip = L.tipP(k).setY(0); flash(tip.clone().setY(0.5), { color: 0xff8a30, k: 18, life: 0.25, dist: 6 });
      for (let d = 1.2; d <= 9; d += 0.85) {
        const x = hx + d, dl = d / 15;
        spike(g, V(x, 0, zl + rand(-0.25, 0.25)), { h: rand(1.4, 2.6), w: 0.9, delay: dl, hold: 0.5 });
        after(dl, () => { sparks(V(x, 0.15, zl), { n: 8, speed: 5, dir: V(0, 1, 0), cone: 0.7, color: 0xff7a30, mult: 6, life: 0.6 }); flash(V(x, 0.4, zl), { color: 0xff6a20, k: 6, life: 0.2, dist: 4 }); });
      }
      step(2);
      for (const e of alive()) if (Math.abs(e.pos.z - zl) < 1.2) after((e.pos.x - hx) / 15, () => { step(3); L.strike(e, V(0.4, 0, Math.sign(e.pos.z - zl || 1) * 0.6), { kill: true, big: true, dmg: 66, color: 0xff7a30, hs: 90 }); e.vel.y += 4; });
      after(1.8, () => setSchool('earth'));
      await wait(1.4);
    };

    L.publish({
      id: 'abilK', title: 'Knight kits', cam: [[0.6, 4.4, 12.5], [0.7, 1.0, 0.2]],
      blurb: 'The tanks: Knight, Paladin and Barbarian. Each has three signature moves built from real weapons, hit-stop and flying rubble.',
      sections: [
        ['— Knight · Bulwark —', 'knight', [['🛡 Shield charge (bowls the lane)', shieldCharge], ['📣 Rally cry (banner slam)', rally], ['💫 Shield bash + stun', shieldBash]]],
        ['— Paladin · Lightbringer —', 'paladin', [['☀ Holy smite (pillar of light)', smite], ['✨ Consecration (holy ground)', consecrate], ['🔨 Hammer throw + catch', hammerThrow]]],
        ['— Barbarian · Berserker —', 'barb', [['🦘 Savage leap (crater)', leap], ['😡 Bloodrage roar', rage], ['🌋 Earthsplitter (fire crack)', earthsplit]]],
      ],
      recipe: ['Tank recipe', [['Anticipation.', 'Every move starts with the clip itself: brace, crouch, raise.'], ['Commit.', 'The hero physically travels: charges, leaps, runs in. Position is the move.'], ['Impact.', 'Hit-stop, shake, rising rock and dust at the exact contact point.'], ['Result.', 'Foes are bowled over, stunned or thrown with real physics.'], ['Recover.', 'The hero walks back to the line; props sink away.']]],
      rules: ['Weight is shown by freeze frames and flying debris, never by a flat flash.', 'Shield, hammer and axe stay in the hands the whole time (the thrown hammer hides the held one).'],
    });
  }

  // =====================================================================================================
  // RANGERS: Ranger, Marksman, Hooded Rogue, Ninja
  // =====================================================================================================
  {
    const L = await mkScene({
      homeX: -3.6,
      roster: [
        { key: 'ranger', file: 'Ranger.glb', weapons: [['bow_withString.gltf', 'l', { rot: [0, 0, PI] }]] },
        { key: 'marks', file: 'Marksman.glb', weapons: [['crossbow_2handed.gltf', 'r', { rot: [0, PI / 2, 0] }]], spots: { muzzle: [0, 0.1, 1.16], rail: [0, 0.2, 0.5] } },
        { key: 'rogue', file: 'Rogue_Hooded.glb', weapons: [['dagger.gltf', 'r'], ['dagger.gltf', 'l']] },
        { key: 'ninja', file: 'Ninja.glb', weapons: [['dagger.gltf', 'r']] },
      ],
    });
    const { g, st, kick, H, go, play, strike, alive, chest, step, hand, back, beat } = L;
    const daggerSrc = await load('dagger.gltf');
    const dust = (p, n = 3) => { for (let i = 0; i < n; i++) puff(p.clone().add(V(rand(-0.3, 0.3), 0.1, rand(-0.3, 0.3))), { size: 0.5, grow: 2, life: 0.9, color: 0x8a8070, rise: 0.5, a0: 0.4 }); };
    const hitSpot = (e) => chest(e).add(V(rand(-0.25, 0.25), rand(-0.45, 0.4), rand(-0.25, 0.25)));
    const stick = (o, e) => { o.rotateX(rand(-0.3, 0.3)); o.rotateY(rand(-0.3, 0.3)); if (e && !e.dead && e.c.wrap.parent) e.c.wrap.attach(o); after(1.8, () => o.removeFromParent()); };

    const rainOfArrows = async () => {
      const k = 'ranger', c = H[k].c, ctr = L.cluster().pos.clone(); play(k, 'Ranged_Bow_Draw_Up', { once: true, fade: 0.1 }); snd('creak');
      await wait(Math.min(c.dur('Ranged_Bow_Draw_Up') * 0.9, 0.8)); step(1);
      play(k, 'Ranged_Bow_Release_Up', { once: true, fade: 0.04 }); const n0 = nockOf(L, k); snd('shot'); snd('twang'); kick[k].v -= 9; shake(0.15);
      flash(n0.p, { color: 0xfff0b0, k: 10, life: 0.12, dist: 4 }); sparks(n0.p, { n: 14, speed: 6, dir: V(0.3, 1, 0), cone: 0.5, color: 0xfff0b0, mult: 5 }); step(2);
      const N = 18, smp = blob(ctr, 2.0); let landed = 0;
      for (let i = 0; i < N; i++) after(i * 0.045, async () => {
        const o = await mkShaft(L, arrowSrc, 0.7), from = n0.p.clone().add(V(rand(-0.1, 0.1), 0, rand(-0.1, 0.1))), to = smp().setY(0.1);
        const tgt = alive().find((e) => Math.hypot(e.pos.x - to.x, e.pos.z - to.z) < 0.55); if (tgt) to.copy(hitSpot(tgt));
        const tr = i % 3 === 0 ? trail({ color: 0xfff0b0, width: 0.05, life: 0.3, mult: 2 }) : null;
        await toss(o, from, to, 1.15 + rand(-0.08, 0.1), 7.5 + rand(-0.6, 1), { tr });
        landed++; if (landed === 1) step(3);
        if (tgt && !tgt.dead) { L.strike(tgt, V(0.4, 0, rand(-0.3, 0.3)), { soft: true, dmg: 9, color: 0xfff0b0, nums: i % 2 === 0 }); stick(o, tgt); }
        else { dust(to.clone().setY(0.1), 1); sparks(to, { n: 3, speed: 3, dir: V(0, 1, 0), cone: 0.6, color: 0xd8c8a0, mult: 2, life: 0.3 }); stick(o, null); }
      });
      await wait(2.0);
    };
    const backflip = async () => {
      const k = 'ranger', c = H[k].c, e = L.near(V(2.5, 0, 0)); play(k, 'Dodge_Backward', { once: true, speed: 1.15, fade: 0.05 }); snd('whoosh');
      dust(V(st[k].x, 0.1, st[k].z), 3); const done = go(k, st[k].x - 1.4, 0, 0.55, { arc: 0.9, ease: sm });
      await wait(0.2); step(1); c.play('Ranged_Bow_Release', { once: true, fade: 0.04, speed: 1.4 }); const n0 = nockOf(L, k); snd('shot'); snd('twang');
      flash(n0.p, { color: 0xbfe6ff, k: 12, life: 0.12, dist: 4 }); const o = await mkShaft(L, arrowSrc, 0.8); arrowStyle(o, 'pierce'); step(2);
      const to = chest(e), tr = trail({ color: 0xbfe6ff, width: 0.1, life: 0.3, mult: 2.5 }); await flight(o, n0.p, to, shotT(n0.p, to, 36), 0.02, { tr }); step(3);
      L.strike(e, V(1, 0, 0), { kill: true, big: true, dmg: 52, color: 0xbfe6ff, hs: 100 }); ring(to, { r: 1.8, color: 0xffffff, life: 0.3 }); stick(o, e);
      await done; dust(V(st[k].x, 0.1, st[k].z), 4); ring(V(st[k].x, 0, st[k].z), { r: 1.6, color: 0xcdbfa0, life: 0.4 }); await wait(0.4);
    };
    const snare = async () => {
      const k = 'ranger', e = L.alive().sort((a, b) => b.pos.x - a.pos.x)[0] || L.foes[1], tx = e.pos.x - 1.9, tz = e.pos.z;
      await L.face(k, V(tx, 0, tz), 0.12); await beat(k, 'Throw', 0.3, { speed: 1.2 }); step(1);
      const trap = new THREE.Group(), R = 0.55, metal = new THREE.MeshStandardMaterial({ color: 0x6a6f7a, metalness: 0.6, roughness: 0.45 }), jaws = [];
      for (const sgn of [1, -1]) {
        const jaw = new THREE.Group(), arc = new THREE.Mesh(new THREE.TorusGeometry(R, 0.05, 6, 16, PI), metal); arc.rotation.x = sgn * PI / 2; jaw.add(arc);
        for (let i = 1; i < 8; i++) { const t = (i / 8) * PI, cone = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.2, 5), metal); cone.position.set(Math.cos(t) * R * 0.9, Math.sin(t) * R * 0.9, 0); cone.rotation.z = t + PI / 2; const pv = new THREE.Group(); pv.rotation.x = sgn * PI / 2; pv.add(cone); jaw.add(pv); }
        trap.add(jaw); jaws.push([jaw, sgn]);
      }
      const setOpen = (th) => jaws.forEach(([j, s]) => { j.rotation.x = -s * th; }); setOpen(1.25);
      trap.position.copy(L.hand(k, 'r')); trap.traverse((m) => { if (m.isMesh) m.castShadow = true; }); g.add(trap);
      await toss(trap, L.hand(k, 'r'), V(tx, 0.06, tz), 0.5, 1.1, { tumble: 0 }); trap.rotation.set(0, 0, 0); snd('clank'); dust(trap.position, 3); step(2);
      e.c.play('Walking_A', { fade: 0.1 }); await L.slide(e, tx - e.pos.x + 0.02, 0, 1.0); snd('creak');
      setOpen(1.25); let a = 0;
      await new Promise((res) => spawn({ update(dt) { a += dt; const u = clamp(a / 0.07); setOpen(1.25 * (1 - u) - 0.06 * Math.sin(u * PI)); if (u >= 1) { setOpen(0); res(); return false; } return true; } }));
      step(3); snd('clank'); snd('crack'); shake(0.3); hitstop(100); flash(V(tx, 0.4, tz), { color: 0xffe0b0, k: 12, life: 0.15, dist: 4 });
      sparks(V(tx, 0.3, tz), { n: 24, speed: 6, dir: V(0, 1, 0), cone: 0.8, color: 0xffd9a0, mult: 6, life: 0.5 }); ring(V(tx, 0, tz), { r: 2, color: 0xffd9a0, life: 0.35 });
      e.c.play('Hit_A', { once: true, fade: 0.04 }); L.strike(e, V(1, 0, 0), { keep: true, dmg: 33, color: 0xffd9a0, hs: 80 }); L.stun(e, 2.8); popText(chest(e).add(V(0, 0.8, 0)), 'ROOTED', { color: '#ffe08a', size: 0.7 });
      await wait(2.4); trap.removeFromParent();
    };

    const railBolt = async () => {
      const k = 'marks', c = H[k].c; step(0); await L.line(0, 4, 0.75); await L.face(k, V(5, 0, 0), 0.05);
      c.play('Ranged_2H_Aiming', { fade: 0.1 }); snd('creak'); step(1);
      let a = 0; spawn({ update(dt) { a += dt; const m = wpos(H[k].muzzle); sparks(m.clone().add(V(rand(-0.5, 0.5), rand(-0.5, 0.5), rand(-0.5, 0.5))), { n: 1, speed: 0, color: 0xffd9a0, mult: 6, life: 0.2, grav: 0, size: 0.6 }); flash(m, { color: 0xffd9a0, k: 2 + a * 10, life: 0.06, dist: 4 }); return a < 0.9; } });
      sigil(() => wpos(H[k].muzzle), { r: 0.4, color: 0xffd9a0, life: 1.0, mult: 1.6 }); await wait(0.95); step(2);
      c.play('Ranged_2H_Shoot', { once: true, speed: 1.4, fade: 0.03 }); const m = wpos(H[k].muzzle), lane = m.z, endX = 9.5;
      snd('bolt'); snd('boom', 0.8); kick[k].v -= 20; shake(0.5); hitstop(80);
      flash(m, { color: 0xffffff, k: 40, life: 0.14, dist: 6 }); sparks(m, { n: 26, speed: 12, dir: V(1, 0, 0), cone: 0.4, color: 0xffd27a, mult: 6 });
      for (let i = 0; i < 6; i++) puff(m.clone().addScaledVector(V(1, 0, 0), i * 0.3), { size: 0.4, grow: 2.6, life: 1.2, color: 0x9a9ea8, a0: 0.5, vel: V(rand(4, 9), rand(0.1, 0.8), rand(-0.6, 0.6)) });
      const o = await mkShaft(L, boltSrc, 1.5); arrowStyle(o, 'pierce'); const to = V(endX, m.y, lane), dur = m.distanceTo(to) / 95, tr = trail({ color: 0xffffff, width: 0.2, life: 0.4, mult: 3 });
      for (const e of alive()) if (Math.abs(e.pos.z - lane) < 0.75) after(dur * (e.pos.x - m.x) / (endX - m.x), () => {
        step(3); L.strike(e, V(1, 0, rand(-0.2, 0.2)), { kill: true, big: true, dmg: 88, color: 0xffffff, hs: 110 }); ring(chest(e), { r: 2, color: 0xffffff, life: 0.3 });
        chunks(chest(e), V(1, 0.2, 0), { n: 12, speed: 11, size: 0.16 }); shake(0.2); snd('crack');
      });
      await flight(o, m, to, dur, 0, { tr, stretch: 0.01 }); sparks(to, { n: 20, speed: 8, dir: V(-1, 1, 0), cone: 0.7, color: 0xffd27a, mult: 6 }); dust(to, 3); snd('thud'); after(1.5, () => o.removeFromParent());
      await wait(0.6);
    };
    const deadEye = async () => {
      const k = 'marks', c = H[k].c, targets = L.pick(3); if (!targets.length) return; c.play('Ranged_2H_Aiming', { fade: 0.1 }); snd('creak'); const marks = [];
      for (const e of targets) {
        await L.face(k, e.pos, 0.14);
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.2), glowMat(0xff3a2a, 3.5)); m.scale.y = 1.5; g.add(m); marks.push([m, e]); snd('ping'); star(m.position.clone(), { color: 0xff6a4a, size: 0.8, life: 0.5 });
        let a = 0; spawn({ update(dt) { a += dt; m.position.set(e.pos.x, e.pos.y + e.h + 0.45 + Math.sin(a * 5) * 0.05, e.pos.z); m.rotation.y += dt * 4; return m.parent != null; } });
        await wait(0.28);
      }
      step(1); await wait(0.3); slowmo(0.35, 700); step(2);
      for (const [m, e] of marks) {
        await L.face(k, e.pos, 0.08); c.play('Ranged_2H_Shoot', { once: true, speed: 1.6, fade: 0.03 }); await wait(0.07);
        const from = wpos(H[k].muzzle), to = chest(e); snd('bolt'); kick[k].v -= 12; flash(from, { color: 0xffd9a0, k: 14, life: 0.1, dist: 4 }); sparks(from, { n: 10, speed: 8, dir: V(1, 0, 0), cone: 0.4, color: 0xffd27a });
        const o = await mkShaft(L, boltSrc, 1.0), tr = trail({ color: 0xffd9a0, width: 0.1, life: 0.3, mult: 3 }); await flight(o, from, to, shotT(from, to, 55), 0.01, { tr });
        step(3); L.strike(e, V(1, 0, 0), { kill: true, big: true, dmg: 74, color: 0xff6a4a, hs: 110 }); popText(to.clone().add(V(0, 0.9, 0)), 'CRIT', { color: '#ff6a4a', size: 0.8 }); star(m.position.clone(), { color: 0xff6a4a, size: 1.1, life: 0.5 }); drop(m); stick(o, null); o.removeFromParent();
        await wait(0.22);
      }
      await wait(0.5);
    };

    const smokeBackstab = async () => {
      const k = 'rogue', c = H[k].c, w = c.wrap, e = L.near(V(2.5, 0, 0)), bp = V(e.pos.x - 1.2, 0.1, e.pos.z + 0.1);
      await L.face(k, bp, 0.1); await beat(k, 'Throw', 0.3, { speed: 1.3 }); step(1);
      const bomb = orb(0x2a2a30, 0.14, 0.4); const fuse = orb(0xff8a30, 0.05, 6); fuse.position.y = 0.16; bomb.add(fuse); g.add(bomb);
      await toss(bomb, L.hand(k, 'r'), bp, 0.45, 0.8, { tumble: 10 }); drop(bomb); step(2);
      snd('boom', 0.5); snd('hiss', 0.9); flash(bp.clone().setY(0.6), { color: 0xb48bff, k: 12, life: 0.25, dist: 6 }); ring(bp, { r: 3, color: 0xb9a6d8, life: 0.6 });
      const smokeAt = (p, n, size = 1.6) => { for (let i = 0; i < n; i++) puff(p.clone().add(V(rand(-0.9, 0.9), rand(0.1, 1.6), rand(-0.9, 0.9))), { size, grow: 2.4, life: rand(2.2, 3.2), color: i % 2 ? 0x4a4458 : 0x6a6478, rise: 0.25, drift: 0.7, a0: 0.75 }); };
      smokeAt(bp, 14);
      play(k, 'Running_A', { speed: 1.6, fade: 0.06 }); await go(k, bp.x - 0.8, bp.z, 0.5, { ease: sm }); w.visible = false; smokeAt(V(st[k].x, 0.2, st[k].z), 6, 1.2); snd('whoosh'); step(3);
      await wait(0.35); const bx = e.pos.x + 0.95; st[k].x = bx; st[k].z = e.pos.z; w.rotation.y = -PI / 2; w.visible = true; smokeAt(V(bx, 0.2, e.pos.z), 5, 1.2);
      play(k, 'Melee_Dualwield_Attack_Stab', { once: true, speed: 1.3, fade: 0.03 }); await wait(0.16); snd('crack'); snd('clank');
      const hp = chest(e); flash(hp, { color: 0xd8c8ff, k: 16, life: 0.12, dist: 5 }); sparks(hp, { n: 24, speed: 9, dir: V(-1, 0.2, 0), cone: 0.6, color: 0xd8c8ff, mult: 6 });
      L.strike(e, V(-1, 0, 0), { kill: true, big: true, dmg: 96, color: 0xb48bff, hs: 140 }); popText(hp.clone().add(V(0, 0.9, 0)), 'BACKSTAB  ×3', { color: '#d8c8ff', size: 0.85 });
      await wait(0.7); smokeAt(V(st[k].x, 0.2, st[k].z), 5, 1.2); w.visible = false; await wait(0.25); w.rotation.y = PI / 2; st[k].x = H[k].home; st[k].z = 0; w.visible = true; smokeAt(V(H[k].home, 0.2, 0), 4, 1.0); play(k, 'Idle_A', { fade: 0.1 });
    };
    const fanOfKnives = async () => {
      const k = 'rogue', c = H[k].c; await L.face(k, V(5, 0, 0), 0.06);
      c.play('Melee_Dualwield_Attack_Slice', { once: true, speed: 1.5, fade: 0.05 }); snd('creak'); await wait(0.2); step(1); snd('swish'); snd('whoosh'); step(2);
      const N = 9, flights = [];
      for (let i = 0; i < N; i++) {
        const ang = (i / (N - 1) - 0.5) * 1.0, dir = V(Math.cos(ang), 0, Math.sin(ang)), from = L.hand(k, i % 2 ? 'l' : 'r'), to = from.clone().addScaledVector(dir, 8.2).setY(0.08);
        let tgt = null, bestD = 99; for (const e of alive()) { const rel = e.pos.clone().sub(from).setY(0), along = rel.dot(dir), off = Math.hypot(rel.x - dir.x * along, rel.z - dir.z * along); if (along > 0 && off < 0.6 && along < bestD) { bestD = along; tgt = e; } }
        const o = new THREE.Group(), m = daggerSrc.scene.clone(true); m.rotation.x = PI / 2; m.scale.setScalar(0.8); o.add(m); g.add(o); if (tgt) to.copy(chest(tgt));
        const tr = i % 2 === 0 ? trail({ color: 0xd8c8ff, width: 0.05, life: 0.25, mult: 2 }) : null;
        flights.push(wait(i * 0.025).then(() => toss(o, from, to, from.distanceTo(to) / 38, 0.15, { tr, roll: 38 })).then(() => {
          if (tgt && !tgt.dead) { L.strike(tgt, dir, { dmg: 18, color: 0xd8c8ff, kill: false }); stick(o, tgt); } else { sparks(to, { n: 4, speed: 3, dir: V(0, 1, 0), cone: 0.7, color: 0xd8c8ff, mult: 4, life: 0.3 }); stick(o, null); }
        }));
      }
      await Promise.all(flights); step(3); await wait(0.6);
    };

    const shadowChain = async () => {
      const k = 'ninja', w = H[k].c.wrap; let list = L.alive().sort((a, b) => a.pos.x - b.pos.x).slice(0, 5), p = V(st[k].x, 0, st[k].z); const order = [];
      while (list.length) { list.sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p)); const e = list.shift(); order.push(e); p = e.pos.clone(); }
      snd('whoosh'); step(1);
      for (const e of order) {
        const from = V(st[k].x, 0, st[k].z), dir = e.pos.clone().sub(from).setY(0), tx = e.pos.x - dir.clone().normalize().x * 0.9, tz = e.pos.z - dir.clone().normalize().z * 0.9;
        w.rotation.y = Math.atan2(dir.x, dir.z); play(k, 'Dodge_Forward', { once: true, speed: 2, fade: 0.03 }); snd('swish');
        let gt = 0; const live = { v: true }; spawn({ update(dt) { gt -= dt; if (gt <= 0) { gt = 0.035; L.ghost(k, 0x8aa0ff, 0.45); } return live.v; } });
        await go(k, tx, tz, 0.15, { ease: easeOut }); live.v = false; step(2);
        play(k, 'Melee_1H_Attack_Slice_Horizontal', { once: true, speed: 2.4, fade: 0.02 }); const hp = chest(e); sparks(hp, { n: 10, speed: 8, dir: dir.clone().normalize().multiplyScalar(-1), cone: 0.7, color: 0xaab8ff, mult: 7, life: 0.35 });
        lightning(hp.clone().add(V(-0.5, 0.5, -0.5)), hp.clone().add(V(0.5, -0.5, 0.5)), { color: 0xcfd8ff, thick: 0.05, jag: 0.1, branches: 0, segs: 3, life: 0.2 }); flash(hp, { color: 0xaab8ff, k: 8, life: 0.1, dist: 4 }); snd('crack');
        await wait(0.09);
      }
      step(3); await wait(0.2);
      for (const e of order) { L.strike(e, V(rand(-0.4, 1), 0, rand(-1, 1)), { kill: true, big: true, dmg: 70, color: 0xaab8ff, hs: 60 }); ring(chest(e), { r: 1.6, color: 0xaab8ff, life: 0.3 }); }
      shake(0.4); hitstop(110); snd('boom', 0.6); popText(V(st[k].x, 2.6, st[k].z), order.length + '-HIT CHAIN', { color: '#aab8ff', size: 0.8 });
      await wait(0.7); w.rotation.y = PI / 2; await go(k, H[k].home, 0, 0.001); L.ghost(k, 0x8aa0ff, 0.5); puff(V(st[k].x, 1, 0), { size: 1.6, grow: 2, life: 0.8, color: 0x2a2a44, a0: 0.5 });
    };
    const kunaiStorm = async () => {
      const k = 'ninja', c = H[k].c, tags = [], boom = [];
      c.play('Jump_Start', { once: true, speed: 1.4, fade: 0.05 }); snd('whoosh'); const up = go(k, st[k].x, 0, 1.15, { arc: 1.9, ease: (u) => u }); await wait(0.28); step(1); c.play('Jump_Idle', { fade: 0.08 });
      for (let wv = 0; wv < 3; wv++) {
        step(2); snd('swish');
        for (let i = 0; i < 4; i++) {
          const from = L.hand(k, 'r'), to = V(rand(0.3, 4.8), 0.05, rand(-2.1, 2.1)), o = new THREE.Group(), m = daggerSrc.scene.clone(true); m.rotation.x = PI / 2; m.scale.setScalar(0.75); o.add(m);
          const tag = orb(0xff4a30, 0.07, 5); tag.position.z = 0.25; o.add(tag); g.add(o); const tr = trail({ color: 0xd8e0ff, width: 0.05, life: 0.22, mult: 2 });
          const tgt = alive().find((e) => Math.hypot(e.pos.x - to.x, e.pos.z - to.z) < 0.5); if (tgt) to.copy(chest(tgt));
          after(i * 0.03, () => toss(o, from, to, 0.45, 0.4, { tr, roll: 20 }).then(() => { dust(to.clone().setY(0.1), 1); sparks(to, { n: 5, speed: 3, dir: V(0, 1, 0), cone: 0.7, color: 0xd8e0ff, mult: 4, life: 0.3 }); tags.push(o); boom.push(to.clone()); snd('thud'); }));
        }
        await wait(0.3);
      }
      await up; c.play('Jump_Land', { once: true, fade: 0.04 }); dust(V(st[k].x, 0.1, 0), 3); await wait(0.55); step(3);
      snd('boom', 0.8); for (const p of boom) { after(rand(0, 0.35), () => { explosion(p.clone().setY(0.2), 0.42, { color: 0xff7a30 }); L.hitAll(p, 1.3, { kill: true, big: true, dmg: 45, color: 0xff8a30 }); }); }
      await wait(0.6); for (const o of tags) o.removeFromParent();
    };

    L.publish({
      id: 'abilR', title: 'Ranger kits', cam: [[0.4, 4.2, 12.8], [0.6, 1.0, 0.2]],
      blurb: 'The strikers: Ranger, Marksman, Hooded Rogue and Ninja. Arrows rain, bolts tear through lines, smoke hides the stab, afterimages trail the dash.',
      sections: [
        ['— Ranger · Pathfinder —', 'ranger', [['🌧 Rain of arrows', rainOfArrows], ['🤸 Backflip shot', backflip], ['🪤 Snare trap', snare]]],
        ['— Marksman · Dead Eye —', 'marks', [['🔩 Rail bolt (through the line)', railBolt], ['🎯 Dead-eye marks', deadEye]]],
        ['— Hooded Rogue · Shade —', 'rogue', [['💨 Smoke bomb + backstab', smokeBackstab], ['🗡 Fan of knives', fanOfKnives]]],
        ['— Ninja · Blur —', 'ninja', [['👤 Shadow chain (afterimages)', shadowChain], ['🪃 Kunai storm', kunaiStorm]]],
      ],
      recipe: ['Striker recipe', [['Read.', 'Turn, draw or aim; the hero looks at what they will hit.'], ['Launch.', 'Arrows, bolts and knives leave from the string, the muzzle or the hand.'], ['Travel.', 'Every projectile has a real arc and its own trail (or none, for speed).'], ['Land.', 'Embed, pierce, mark or detonate. Hits stick into the target.'], ['Recover.', 'Hero resets; stuck shafts fade.']]],
      rules: ['Nothing flies in a straight tween: arcs, rolls and stretch show speed.', 'Afterimages are frozen copies of the real pose, not sprites.'],
    });
  }

  // =====================================================================================================
  // CASTERS: Mage, Witch, Necromancer, Spark Mage, Druid, Vampire
  // =====================================================================================================
  {
    const L = await mkScene({
      homeX: -3.8,
      roster: [
        { key: 'mage', file: 'Mage.glb', weapons: [['staff.gltf', 'r']] },
        { key: 'witch', file: 'Witch.glb', weapons: [['wand.gltf', 'r'], ['spellbook_closed.gltf', 'l']] },
        { key: 'necro', file: 'Necromancer.glb', weapons: [['Skeleton_Staff.gltf', 'r']] },
        { key: 'spark', file: 'MagicalGirl.glb', weapons: [['wand.gltf', 'r']] },
        { key: 'druid', file: 'Druid.glb', weapons: [['druid_staff.gltf', 'r']] },
        { key: 'vamp', file: 'Vampire.glb', weapons: [['spellbook_open.gltf', 'l']], t: 0.5 },
      ],
    });
    const { g, st, kick, H, go, play, strike, alive, chest, step, hand, back, beat, tipP } = L;
    const rockSrc = await load('rock_single_C.gltf');
    const dust = (p, n = 3) => { for (let i = 0; i < n; i++) puff(p.clone().add(V(rand(-0.3, 0.3), 0.1, rand(-0.3, 0.3))), { size: 0.5, grow: 2, life: 0.9, color: 0x8a8070, rise: 0.5, a0: 0.4 }); };
    // gathering glow at the weapon while the cast winds up
    const charge = (k, color, dur, r = 0.55) => {
      let a = 0; sigil(() => tipP(k), { r, color, life: dur + 0.15, mult: 1.5 }); flash(tipP(k), { color, k: 3, life: dur, dist: 5 });
      spawn({ update(dt) { a += dt; sparks(tipP(k), { n: 2, speed: 2.5, color, mult: 2.5, life: 0.35, grav: -1 }); return a < dur; } });
    };
    const cast = async (k, anim, frac, color, speed = 1) => { snd('creak'); charge(k, color, (H[k].c.dur(anim) * frac) / speed); await beat(k, anim, frac, { speed }); step(1); };

    const meteor = async () => {
      const k = 'mage', e = L.cluster(), c = e.pos.clone(); await cast(k, 'Ranged_Magic_Spellcasting_Long', 0.6, 0xff8a30);
      setSchool('fire'); tremble(L.g, blob(c, 1.9), { n: 20, dur: 0.85, lift: 0.8 }); snd('rumble'); await wait(0.15); step(2);
      const b = new THREE.Group(), rock = rockSrc.scene.clone(true); rock.scale.setScalar(0.9); rock.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.color.set(0x5a3a2a); if (m.material.emissive) { m.material.emissive.set(0xff5a10); m.material.emissiveIntensity = 1.4; } } });
      const fb = flameBolt(0xff6a10, 1.3); fb.position.z = -0.1; b.add(fb); const rk = new THREE.Group(); rk.add(rock); b.add(rk); g.add(b);
      spawn({ update(dt) { rk.rotation.x += dt * 4; rk.rotation.y += dt * 3; return b.parent != null; } });
      snd('fire'); snd('whoosh'); const from = c.clone().add(V(-9, 16, 1.5)), to = c.clone().setY(0.3), tr = fireTrail({ size: 1.0 });
      await flight(b, from, to, 0.62, 0, { tr, stretch: 0.01 }); b.removeFromParent(); step(3); setSchool('earth');
      explosion(c.clone().setY(0.3), 2.1); ring(c, { r: 9, color: 0xffc070, life: 0.9 }); scorch(c, 2.8, 18); snd('boom', 1); snd('rumble');
      debris(c.clone().setY(0.4), { n: 30, speed: 10, colors: [0x5a3a2a, 0xff6a2a, 0x2a1a14], up: 1.5 }); sparks(c.clone().setY(0.5), { n: 50, speed: 12, dir: V(0, 1, 0), cone: 0.6, color: 0xffb050, mult: 6, life: 1.6, grav: 8 });
      for (const x of L.inRange(c, 3.4)) L.strike(x, x.pos.clone().sub(c).setY(0).normalize().add(V(0.01, 0, 0)), { kill: true, big: true, dmg: 99, color: 0xffa040, hs: 140 });
      shake(0.9); await wait(0.9);
    };
    const arcaneOrbs = async () => {
      const k = 'mage', N = 5, orbs = []; await cast(k, 'Ranged_Magic_Spellcasting', 0.45, 0xb48bff);
      const centre = () => V(st[k].x + 0.1, 1.5, st[k].z); let t = 0, orbit = true;
      spawn({ update(dt) {
        t += dt; for (const o of orbs) { if (o.free) continue; o.a += dt * 6.5; o.m.position.copy(centre()).add(V(Math.cos(o.a) * 0.95 * o.k, Math.sin(o.a * 0.7) * 0.25, Math.sin(o.a) * 0.95 * o.k)); o.k = Math.min(1, o.k + dt * 4); o.tr.head.copy(o.m.position); }
        return orbit;
      } });
      for (let i = 0; i < N; i++) { const m = orb(0xb48bff, 0.2, 3.5), tr = trail({ color: 0xb48bff, width: 0.14, life: 0.3, mult: 2.5 }); g.add(m); orbs.push({ m, a: (i / N) * PI * 2, k: 0, tr, free: false }); snd('chime'); flash(centre(), { color: 0xb48bff, k: 6, life: 0.12, dist: 4 }); await wait(0.14); }
      await wait(0.9); step(2);
      const tg = L.alive().sort(() => Math.random() - 0.5);
      for (let i = 0; i < N; i++) {
        const o = orbs[i], e = tg[i % Math.max(1, tg.length)] || L.foes[1]; o.free = true; snd('zap'); const from = o.m.position.clone(), to = chest(e);
        flight(o.m, from, to, shotT(from, to, 24, 0.2), 0.7, { tr: o.tr }).then(() => {
          step(3); dome(to, { r: 1.1, color: 0xb48bff, life: 0.25, mult: 4, power: 1.3 }); flash(to, { color: 0xb48bff, k: 14, life: 0.15, dist: 5 }); sparks(to, { n: 16, speed: 7, color: 0xd8c8ff, mult: 6 }); drop(o.m);
          if (!e.dead) L.strike(e, V(1, 0, rand(-0.5, 0.5)), { big: true, dmg: 38, color: 0xb48bff, hs: 70 });
        });
        await wait(0.16);
      }
      orbit = false; await wait(0.6);
    };

    const hex = async () => {
      const k = 'witch', e = L.near(V(2.4, 0, 0)); await cast(k, 'Ranged_Magic_Shoot', 0.45, 0xb04aff, 1.1);
      const m = orb(0xb04aff, 0.18, 4); g.add(m); const from = tipP(k), to = chest(e), tr = trail({ color: 0xb04aff, width: 0.14, life: 0.3, mult: 2.5 }); snd('charm'); step(2);
      await flight(m, from, to, shotT(from, to, 22, 0.2), 0.4, { tr }); drop(m); step(3); flash(to, { color: 0xb04aff, k: 14, life: 0.2, dist: 5 }); sparks(to, { n: 18, speed: 6, color: 0xd070ff, mult: 6 });
      const mk = (c, r, spd) => { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 6, 28), glowMat(c, 3.5)); t.rotation.x = PI / 2; g.add(t); return [t, spd]; };
      const rings = [mk(0xb04aff, 0.5, 4), mk(0x7dffc8, 0.34, -6)]; let a = 0, live = true;
      spawn({ update(dt) {
        a += dt; for (const [t, sp] of rings) { t.position.set(e.pos.x, e.pos.y + e.h + 0.35, e.pos.z); t.rotation.z += sp * dt; t.rotation.x = PI / 2 + Math.sin(a * 3) * 0.3; }
        if (!e.dead) { if (Math.random() < dt * 14) e.kx.v += rand(-3, 3); setEmissive(e.c.wrap, 0xb04aff, 0.35 + 0.3 * Math.sin(a * 18)); sparks(V(e.pos.x + rand(-0.3, 0.3), e.pos.y + e.h * 0.5, e.pos.z + rand(-0.3, 0.3)), { n: 1, speed: 0.6, dir: V(0, -1, 0), cone: 0.3, color: 0xb04aff, mult: 4, life: 0.7, grav: 3, size: 0.5 }); }
        if (!live) { rings.forEach(([t]) => drop(t)); return false; } return true;
      } });
      await wait(1.0);
      const others = L.alive().filter((x) => x !== e).sort((p, q) => p.pos.distanceTo(e.pos) - q.pos.distanceTo(e.pos)).slice(0, 3);
      for (const o of others) { snd('zap'); lightning(chest(e), chest(o), { color: 0xb04aff, thick: 0.08, jag: 0.4 }); ring(chest(o), { r: 1.1, color: 0xb04aff, life: 0.3 }); const m2 = o; setEmissive(m2.c.wrap, 0xb04aff, 0.8); await wait(0.14); }
      await wait(0.35); step(3); snd('boom', 0.7); shake(0.4); hitstop(100); live = false;
      for (const x of [e, ...others]) { setEmissive(x.c.wrap, 0, 0); const p = chest(x); dome(p, { r: 1.4, color: 0xb04aff, life: 0.3, mult: 3 }); for (let i = 0; i < 3; i++) puff(p.clone(), { size: 0.9, grow: 2, life: 1.3, color: 0x4a1a6a, rise: 0.6, drift: 0.8, a0: 0.6 }); L.strike(x, V(rand(-0.5, 0.5), 0, rand(-1, 1)), { kill: true, big: true, dmg: 54, color: 0xd070ff, hs: 100 }); }
      await wait(0.5);
    };
    const brew = async () => {
      const k = 'witch', e = L.cluster(), c = e.pos.clone(); await L.face(k, c, 0.1); await beat(k, 'Throw', 0.3, { speed: 1.2 }); step(1);
      const bottle = new THREE.Group(), glass = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), new THREE.MeshStandardMaterial({ color: 0x7dffc8, emissive: 0x2acf8a, emissiveIntensity: 0.9, transparent: true, opacity: 0.85, roughness: 0.15 }));
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.14, 8), glass.material), cork = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.05, 8), new THREE.MeshStandardMaterial({ color: 0x8a5a2a }));
      neck.position.y = 0.16; cork.position.y = 0.26; bottle.add(glass, neck, cork); g.add(bottle);
      const tr = trail({ color: 0x4af08a, width: 0.08, life: 0.3, mult: 2 }), p = lob(bottle, L.hand(k, 'r'), c.clone().setY(0.1), { speed: 15, elev: 0.9, tr, spin: 7, tilt: false }); step(2); snd('whoosh'); await p; drop(bottle); step(3);
      snd('shatter'); snd('hiss', 0.9); flash(c.clone().setY(0.4), { color: 0x4af08a, k: 14, life: 0.25, dist: 6 }); ring(c, { r: 3, color: 0x4af08a, life: 0.5 });
      debris(c.clone().setY(0.3), { n: 14, speed: 6, size: 0.07, colors: [0x7dffc8, 0x4acf8a, 0xcff8e0], life: 2.5 }); for (let i = 0; i < 8; i++) puff(c.clone().add(V(rand(-0.8, 0.8), rand(0.2, 0.8), rand(-0.8, 0.8))), { size: 1.2, grow: 2, life: 1.8, color: 0x3acf6a, rise: 0.5, drift: 1.2, a0: 0.6 });
      const R = 2.1, mat = new THREE.MeshBasicMaterial({ map: poolTex, color: hot(0x3af07a, 1.2), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const pool = new THREE.Mesh(new THREE.CircleGeometry(R, 40), mat); pool.rotation.x = -PI / 2; pool.position.set(c.x, 0.05, c.z); g.add(pool);
      let a = 0, tick = 0; const bubbles = [];
      await new Promise((res) => spawn({ update(dt) {
        a += dt; mat.opacity = 0.8 * Math.min(1, a / 0.2) * clamp((3.2 - a) / 0.5);
        if (Math.random() < dt * 14) { const an = rand(0, 6.28), d = R * Math.sqrt(Math.random()), b = new THREE.Mesh(new THREE.SphereGeometry(rand(0.04, 0.09), 8, 6), glowMat(0x3acf6a, 1.3)); b.position.set(c.x + Math.cos(an) * d, 0.08, c.z + Math.sin(an) * d); g.add(b); bubbles.push({ b, age: 0, life: rand(0.5, 0.9) }); }
        for (let i = bubbles.length - 1; i >= 0; i--) { const q = bubbles[i]; q.age += dt; const u = q.age / q.life; q.b.position.y = 0.08 + u * 0.35; q.b.scale.setScalar(u < 0.85 ? 1 + u * 0.4 : 1.4 + (u - 0.85) * 10); q.b.material.opacity = 1; if (u >= 1) { sparks(q.b.position, { n: 3, speed: 2, color: 0x9affc0, mult: 4, life: 0.25 }); drop(q.b); bubbles.splice(i, 1); } }
        if (Math.random() < dt * 5) puff(V(c.x + rand(-R, R) * 0.7, 0.2, c.z + rand(-R, R) * 0.7), { size: 0.9, grow: 2, life: 1.6, color: 0x4acf7a, rise: 0.6, drift: 0.4, a0: 0.3 });
        if (a > 0.6 + tick * 0.7 && tick < 4) { tick++; const last = tick === 4; snd('hiss', 0.5); for (const x of L.inRange(c, R + 0.2)) { L.strike(x, V(rand(-1, 1), 0, rand(-1, 1)), last ? { kill: true, big: true, dmg: 44, color: 0x6aff9a } : { keep: true, soft: true, dmg: 12, color: 0x6aff9a }); setEmissive(x.c.wrap, 0x3af07a, 0.9); after(0.15, () => setEmissive(x.c.wrap, 0, 0)); x.sq.x = 0.12; x.sq.to = 0; } }
        if (a > 3.2) { drop(pool); bubbles.forEach((q) => drop(q.b)); res(); return false; } return true;
      } }));
    };

    const raiseDead = async () => {
      const k = 'necro', ctr = V(-0.2, 0, 0); setSchool('shadow'); await cast(k, 'Ranged_Magic_Summon', 0.5, 0x6aff8a);
      snd('rumble'); snd('boom', 0.6); shake(0.4); ring(V(st[k].x + 1, 0, 0), { r: 3, color: 0x6aff8a, life: 0.6 }); tremble(g, blob(ctr, 2.0), { n: 22, dur: 0.9, lift: 0.7 }); step(2);
      const spots = [V(-1.2, 0, -1.1), V(-0.4, 0, 0.1), V(-1.2, 0, 1.2)], crew = [];
      for (const [i, p] of spots.entries()) {
        const c = await char('Skeleton_Minion.glb', 1.2); await equip(c, i === 1 ? 'Skeleton_Axe.gltf' : 'Skeleton_Blade.gltf', 'r'); c.wrap.position.copy(p); c.wrap.rotation.y = PI / 2; g.add(c.wrap); c.wrap.visible = false; crew.push(c);
        after(0.3 + i * 0.2, () => { c.wrap.visible = true; c.play('Spawn_Ground', { once: true }); lightning(tipP(k), p.clone().setY(0.3), { color: 0x6aff8a, thick: 0.1 }); snd('zap'); flash(p.clone().setY(0.5), { color: 0x6aff8a, k: 12, life: 0.3, dist: 5 }); dust(p, 4); sparks(p.clone().setY(0.2), { n: 18, speed: 5, dir: V(0, 1, 0), cone: 0.5, color: 0x6aff8a, mult: 5, life: 0.9, grav: 3 }); });
      }
      await wait(1.9); step(3); const tg = L.pick(3); const sw = [];
      crew.forEach((c, i) => { const e = tg[i % Math.max(1, tg.length)] || L.foes[1]; c.play('Running_A', { speed: 1.3, fade: 0.06 }); sw.push(glide(c.wrap.position.clone(), V(e.pos.x - 0.9, 0, e.pos.z), 0.75, (x, y, z) => c.wrap.position.set(x, 0, z), { ease: sm }).then(async () => { c.play('Melee_2H_Attack_Chop', { once: true, speed: 1.4, fade: 0.04 }); await wait(0.22); L.strike(e, V(1, 0, 0), { kill: i === 0, big: true, dmg: 30, color: 0x6aff8a, hs: 80 }); flash(chest(e), { color: 0x6aff8a, k: 8, life: 0.12, dist: 4 }); })); });
      await Promise.all(sw); await wait(0.7);
      for (const c of crew) { c.play('Death_A', { once: true, fade: 0.05 }); debris(c.wrap.position.clone().setY(0.6), { n: 8, speed: 3, colors: [0xe8e2d0, 0xcfc8b4], size: 0.1 }); puff(c.wrap.position.clone().setY(0.5), { size: 1.2, grow: 2, life: 1.2, color: 0x2a5a3a, a0: 0.5 }); }
      setSchool('earth'); await wait(1.5); for (const c of crew) c.wrap.removeFromParent();
    };
    const soulDrain = async () => {
      const k = 'necro', tg = L.pick(3); await cast(k, 'Ranged_Magic_Spellcasting_Long', 0.5, 0x6aff8a); if (!tg.length) return; step(2); snd('rise');
      let a = 0; const soulT = tg.map(() => 0); const arrive = () => { flash(tipP(k), { color: 0x9affc0, k: 10, life: 0.12, dist: 4 }); sparks(tipP(k), { n: 6, speed: 3, color: 0x9affc0, mult: 6, life: 0.4 }); snd('ping'); };
      await new Promise((res) => spawn({ update(dt) {
        a += dt;
        tg.forEach((e, i) => {
          if (Math.random() < dt * 9) lightning(tipP(k), chest(e), { color: 0x6aff8a, thick: 0.045, jag: 0.25, branches: 0, life: 0.16 });
          if (!e.dead) { setEmissive(e.c.wrap, 0x6aff8a, 0.3 + 0.25 * Math.sin(a * 14 + i)); e.kx.v += rand(-1.5, 1.5); }
          soulT[i] -= dt; if (soulT[i] <= 0 && a < 1.6) { soulT[i] = 0.2; const so = orb(0x9affc0, 0.1, 5), tr = trail({ color: 0x6aff8a, width: 0.08, life: 0.3, mult: 3 }); g.add(so); flight(so, chest(e), tipP(k), 0.5, 0.8, { tr }).then(() => { drop(so); arrive(); }); }
        });
        setEmissive(H[k].c.wrap, 0x6aff8a, 0.12 + 0.12 * Math.sin(a * 12)); return a < 1.8 ? true : (res(), false);
      } })); step(3); setEmissive(H[k].c.wrap, 0, 0); snd('boom', 0.5); shake(0.3); hitstop(100);
      for (const e of tg) { setEmissive(e.c.wrap, 0, 0); L.strike(e, V(0.3, 0, rand(-0.5, 0.5)), { kill: true, big: false, dmg: 40, color: 0x6aff8a, hs: 80 }); ring(chest(e), { r: 1.4, color: 0x6aff8a, life: 0.35 }); }
      popText(V(st[k].x, 3, 0), 'SOULS +3', { color: '#9affc0', size: 0.75 }); await wait(0.8);
    };

    const starMesh = (color) => { const m = new THREE.Mesh(starGeo, glowMat(color, 3.5)); m.scale.setScalar(0.34); g.add(m); return m; };
    const starChain = async () => {
      const k = 'spark', c = H[k].c; await cast(k, 'Ranged_Magic_Shoot', 0.42, 0xff8ad8, 1.1);
      const m = starMesh(0xff8ad8); let live = true; spawn({ update(dt) { m.rotation.z += dt * 12; m.rotation.y += dt * 3; return live; } });
      let from = tipP(k), list = L.alive().slice(); const tr = trail({ color: 0xff8ad8, width: 0.14, life: 0.3, mult: 3 }); tr.head.copy(from); snd('charm'); step(2);
      for (let i = 0; i < 5 && list.length; i++) {
        list.sort((a, b) => a.pos.distanceTo(from) - b.pos.distanceTo(from)); const e = list.shift(), to = chest(e), hopT = shotT(from, to, 26, 0.12);
        await flight(m, from, to, hopT, 0.3, { tr: { head: tr.head, stop() {} } }); step(3); const last = i === 4 || !list.length;
        flash(to, { color: 0xff8ad8, k: 14, life: 0.15, dist: 5 }); sparks(to, { n: 18, speed: 8, color: 0xffb0e8, mult: 6 }); star(to.clone(), { color: 0xffd0f0, size: 1.0, life: 0.5 }); ring(e.pos.clone(), { r: 1.3, color: 0xff8ad8, life: 0.3 });
        L.strike(e, V(1, 0, rand(-0.5, 0.5)), { kill: last, big: last, dmg: 32 + i * 6, color: 0xff8ad8, hs: last ? 100 : 55 }); m.scale.multiplyScalar(1.12); snd('ping'); from = to;
      }
      live = false; tr.stop(); const end = from.clone(); explosion(end, 0.7, { color: 0xff8ad8 }); for (let i = 0; i < 6; i++) star(end.clone().add(V(rand(-0.4, 0.4), rand(0, 0.6), rand(-0.4, 0.4))), { color: 0xffd0f0, size: rand(0.4, 0.8), life: 0.8, v: V(rand(-2, 2), rand(1, 3), rand(-2, 2)) }); drop(m); await wait(0.6);
    };
    const starfall = async () => {
      const k = 'spark', c0 = L.cluster().pos.clone(); await cast(k, 'Ranged_Magic_Spellcasting_Long', 0.55, 0xffd0f0); const smp = blob(c0, 2.3); snd('rise'); step(2);
      const N = 9; const ps = [];
      for (let i = 0; i < N; i++) ps.push(wait(i * 0.12).then(() => {
        const to = smp().setY(0.3), from = to.clone().add(V(-4.5, 13, -1)), m = starMesh(i % 2 ? 0xffd0f0 : 0xff8ad8), tr = trail({ color: 0xff8ad8, width: 0.16, life: 0.35, mult: 3 }); spawn({ update(dt) { m.rotation.z += dt * 10; return m.parent != null; } });
        return flight(m, from, to, 0.42, 0, { tr, stretch: 0.01 }).then(() => {
          step(3); drop(m); dome(to, { r: 1.0, color: 0xff8ad8, life: 0.22, mult: 4, power: 1.3 }); flash(to, { color: 0xffd0f0, k: 14, life: 0.18, dist: 5 }); ring(to, { r: 1.8, color: 0xff8ad8, life: 0.35 });
          sparks(to, { n: 16, speed: 7, color: 0xffd0f0, mult: 6, life: 0.7 }); star(to.clone().setY(0.6), { color: 0xffd0f0, size: 0.9, life: 0.5 }); snd('ping'); dust(to, 1);
          for (const e of L.inRange(to, 1.0)) L.strike(e, e.pos.clone().sub(to).setY(0).normalize().add(V(0.01, 0, 0)), { soft: true, dmg: 14, color: 0xff8ad8, nums: Math.random() < 0.5 });
        });
      }));
      await Promise.all(ps); await wait(0.2);
      const big = starMesh(0xffe08a); big.scale.setScalar(0.9); spawn({ update(dt) { big.rotation.z += dt * 8; return big.parent != null; } }); const to = c0.clone().setY(0.4), tr = trail({ color: 0xffe08a, width: 0.4, life: 0.4, mult: 3 }); snd('whoosh');
      await flight(big, to.clone().add(V(-5, 14, -1)), to, 0.5, 0, { tr, stretch: 0.01 }); drop(big); explosion(to, 1.3, { color: 0xffb0e8 }); ring(to, { r: 7, color: 0xffd0f0, life: 0.8 }); snd('boom', 1); snd('chime');
      for (let i = 0; i < 12; i++) star(to.clone().add(V(rand(-1, 1), rand(0, 1), rand(-1, 1))), { color: 0xffe08a, size: rand(0.4, 0.9), life: 1.0, v: V(rand(-3, 3), rand(2, 5), rand(-3, 3)) });
      L.hitAll(to, 2.8, { kill: true, big: true, dmg: 80, color: 0xffb0e8, hs: 120 }); await wait(0.9);
    };

    const thornMat = new THREE.MeshStandardMaterial({ color: 0x4a5a2a, emissive: 0x3a8a2a, emissiveIntensity: 0.35, roughness: 0.8 });
    const thornAt = (p, h, delay) => after(delay, () => {
      const t = new THREE.Group(); t.position.copy(p);
      for (let i = 0; i < 3; i++) { const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16 - i * 0.03, h * (1 - i * 0.22), 6), thornMat); cone.position.y = h * (1 - i * 0.22) / 2; cone.rotation.set(rand(-0.3, 0.3) * i, 0, rand(-0.3, 0.3) * i); cone.castShadow = true; t.add(cone); }
      t.scale.setScalar(0.01); g.add(t); dust(p, 1); debris(p.clone().setY(0.2), { n: 3, speed: 3, size: 0.06, colors: [0x4f8f3a, 0x6aaf4a, 0x6b4a2a] }); snd('thud');
      let a = 0; spawn({ update(dt) { a += dt; const u = clamp(a / 0.16), s = a < 0.16 ? easeBack(u) : a < 0.9 ? 1 : Math.max(0, 1 - (a - 0.9) * 4); t.scale.set(s, s, s); if (a > 1.15) { t.removeFromParent(); return false; } return true; } });
    });
    const thorns = async () => {
      const k = 'druid', e = L.near(V(2.4, 0, 0)), zl = e.pos.z, hx = st[k].x; await L.face(k, V(5, 0, zl), 0.1); await cast(k, 'Ranged_Magic_Shoot', 0.45, 0x9bd05a, 1.0); snd('rumble'); step(2); kick[k].v -= 5;
      for (let d = 1.1; d <= 9.2; d += 0.7) { const x = hx + d, z = zl * (d / 6.5) * 0 + zl * clamp(d / 5, 0, 1) + rand(-0.15, 0.15), delay = d / 15; thornAt(V(x, 0, z), rand(1.0, 1.8), delay); after(delay, () => { sparks(V(x, 0.2, z), { n: 5, speed: 3, dir: V(0, 1, 0), cone: 0.7, color: 0x9bd05a, mult: 4, life: 0.5 }); }); }
      for (const f of alive()) if (Math.abs(f.pos.z - zl) < 1.0) after(clamp((f.pos.x - hx) / 15, 0, 1), () => { step(3); L.strike(f, V(0.3, 0, rand(-0.4, 0.4)), { kill: true, big: true, dmg: 60, color: 0x9bd05a, hs: 90 }); f.vel.y += 3; });
      await wait(1.5);
    };
    const bloom = async () => {
      const k = 'druid', fx = st[k].x + 1.1; await beat(k, 'Ranged_Magic_Raise', 0.4, { speed: 1 }); snd('charm'); step(1);
      const seed = orb(0xffe08a, 0.08, 5); g.add(seed); await toss(seed, tipP(k), V(fx, 0.06, 0), 0.4, 0.6); drop(seed); dust(V(fx, 0.1, 0), 3); snd('thud');
      const fl = new THREE.Group(), FS = 1.5; fl.position.set(fx, 0, 0); g.add(fl);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 1, 8), new THREE.MeshStandardMaterial({ color: 0x4f8f3a, emissive: 0x2a6a2a, emissiveIntensity: 0.4 })); stem.position.y = 0.5; fl.add(stem);
      const petals = []; for (let i = 0; i < 8; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), glowMat(i % 2 ? 0xff9ad8 : 0xffd27a, 1.6)); p.scale.set(0.35, 0.12, 0.7); const pv = new THREE.Group(); pv.position.y = 1; pv.rotation.y = (i / 8) * PI * 2; p.position.z = 0.3; pv.add(p); fl.add(pv); petals.push([pv, p]); }
      const core = orb(0xffe08a, 0.16, 4); core.position.y = 1.02; fl.add(core); let a = 0, pulses = 0; fl.scale.setScalar(0.01); step(2);
      await new Promise((res) => spawn({ update(dt) {
        a += dt; const gr = clamp(a / 0.7); fl.scale.setScalar(FS * easeBack(gr)); const open = clamp((a - 0.5) / 0.5); petals.forEach(([pv, p]) => { p.rotation.x = -(1.3 * (1 - easeOut(open))); p.position.z = 0.12 + 0.28 * open; });
        if (a > 0.9 && pulses < 2 && a > 0.9 + pulses * 0.8) { pulses++; step(3); snd('chime'); ring(V(fx, 0, 0), { r: 5, color: 0x9bd05a, life: 0.8, mult: 2.5 }); ring(V(fx, 0, 0), { r: 3, color: 0xffe08a, life: 0.6, mult: 2.5 }); flash(V(fx, 1.2, 0), { color: 0xcfffb0, k: 12, life: 0.3, dist: 7 }); sparks(V(fx, 1, 0), { n: 40, speed: 5, color: 0xcfffb0, mult: 5, life: 1.4, grav: -1.5 }); popText(V(st[k].x, 2.6, 0), '+40', { color: '#9aff7a', size: 0.9 }); setEmissive(H[k].c.wrap, 0x9aff7a, 0.5); after(0.4, () => setEmissive(H[k].c.wrap, 0, 0)); }
        if (a < 2.6 && Math.random() < dt * 40) sparks(V(fx + rand(-2.5, 2.5), 0.1, rand(-2.5, 2.5)), { n: 1, speed: 1.4, dir: V(0, 1, 0), cone: 0.3, color: 0xcfffb0, mult: 4, life: 1.2, grav: -1.4, size: 0.6 });
        if (a > 2.5) { const q = Math.max(0, 1 - (a - 2.5) * 2.5); fl.scale.setScalar(FS * q); if (q <= 0) { fl.removeFromParent(); res(); return false; } } return true;
      } }));
    };

    const batMesh = () => {
      const b = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshStandardMaterial({ color: 0x3a1a2a, emissive: 0xa01a30, emissiveIntensity: 0.6 })); body.scale.set(1.3, 1.1, 2); b.add(body);
      const wm = new THREE.MeshStandardMaterial({ color: 0x241018, emissive: 0xc0203a, emissiveIntensity: 0.55, side: THREE.DoubleSide }), wl = new THREE.Mesh(wingGeo, wm), wr = new THREE.Mesh(wingGeo, wm); wr.scale.x = -1; const pl = new THREE.Group(), pr = new THREE.Group(); pl.add(wl); pr.add(wr); b.add(pl, pr); wl.rotation.x = wr.rotation.x = -PI / 2; b.userData = { pl, pr }; b.scale.setScalar(0.85); return b;
    };
    const drain = async (k, color, pop, anim) => {
      const tg = L.pick(3); await cast(k, anim, 0.4, color); if (!tg.length) return; step(2); snd('rise'); const heart = () => V(st[k].x, 1.2, st[k].z); let a = 0; const tm = tg.map(() => 0);
      await new Promise((res) => spawn({ update(dt) {
        a += dt;
        tg.forEach((e, i) => {
          if (!e.dead) { setEmissive(e.c.wrap, color, 0.25 + 0.2 * Math.sin(a * 12 + i)); e.kx.v += rand(-1.2, 1.2); }
          tm[i] -= dt; if (tm[i] <= 0 && a < 1.7) { tm[i] = 0.14; const m = orb(color, 0.09, 4), tr = trail({ color, width: 0.09, life: 0.3, mult: 2.5 }); g.add(m); flight(m, chest(e), heart(), 0.55, rand(0.4, 1.0), { tr }).then(() => { drop(m); sparks(heart(), { n: 4, speed: 2.5, color, mult: 5, life: 0.3 }); }); }
        });
        setEmissive(H[k].c.wrap, color, 0.1 + 0.18 * Math.max(0, Math.sin(a * 9))); return a < 2.0 ? true : (res(), false);
      } })); step(3); setEmissive(H[k].c.wrap, 0, 0); snd('chime'); ring(V(st[k].x, 0, 0), { r: 2.6, color, life: 0.5 }); popText(V(st[k].x, 2.9, 0), pop, { color: '#ff9aa8', size: 0.8 });
      for (const e of tg) { setEmissive(e.c.wrap, 0, 0); L.strike(e, V(0.4, 0, rand(-0.5, 0.5)), { kill: true, dmg: 36, color, hs: 90 }); }
      await wait(0.7);
    };
    const siphon = () => drain('vamp', 0xff2a4a, '+LIFE', 'Ranged_Magic_Spellcasting');
    const batSwarm = async () => {
      const k = 'vamp'; await cast(k, 'Ranged_Magic_Summon', 0.5, 0xff2a4a); snd('horn'); snd('rise'); step(2); const bats = [], N = 16, tg = L.alive().sort(() => Math.random() - 0.5);
      const src = () => L.hand(k, 'l'); let live = true; let t = 0;
      for (let i = 0; i < N; i++) { const b = batMesh(); b.position.copy(src()); g.add(b); bats.push({ b, a: (i / N) * PI * 2, k: 0, go: null, ph: rand(0, 6), tgt: tg[i % Math.max(1, tg.length)] || L.foes[1], tr: i % 4 === 0 ? trail({ color: 0xc02040, width: 0.06, life: 0.25, mult: 2 }) : null }); }
      spawn({ update(dt) {
        t += dt;
        for (const o of bats) {
          const fl = Math.sin(t * 34 + o.ph) * 0.9; o.b.userData.pl.rotation.z = fl; o.b.userData.pr.rotation.z = -fl; if (o.gone) continue;
          if (!o.go) { o.a += dt * 8; o.k = Math.min(1, o.k + dt * 2.2); const ctr = V(st[k].x + 0.3, 1.5, st[k].z); o.b.position.set(ctr.x + Math.cos(o.a) * 1.4 * o.k, ctr.y + Math.sin(o.a * 1.3) * 0.5, ctr.z + Math.sin(o.a) * 1.4 * o.k); o.b.rotation.y = -o.a + PI; }
          else { o.go.u += dt / o.go.T; const u = Math.min(1, o.go.u), to = chest(o.tgt), p = o.go.from.clone().lerp(to, u).add(V(0, Math.sin(u * PI) * 0.6, Math.sin(u * 14 + o.ph) * 0.25 * (1 - u))); o.b.lookAt(p); o.b.position.copy(p); if (u >= 1) { o.gone = true; o.tr?.stop(); bite(o); } }
          if (o.tr) o.tr.head.copy(o.b.position);
        }
        return live;
      }, dispose() { bats.forEach((o) => o.b.removeFromParent()); } });
      const bite = (o) => { const p = o.b.position.clone(); sparks(p, { n: 6, speed: 4, color: 0xff2a4a, mult: 5, life: 0.4 }); puff(p, { size: 0.5, grow: 1.6, life: 0.6, color: 0x2a0a14, a0: 0.5 }); o.b.visible = false; step(3); snd('crack'); if (!o.tgt.dead) L.strike(o.tgt, V(1, 0, rand(-0.5, 0.5)), { soft: true, dmg: 11, color: 0xff2a4a, nums: Math.random() < 0.6, hs: 20 }); };
      await wait(1.0);
      for (const o of bats) { o.go = { u: 0, T: 0.55 + rand(0, 0.15), from: o.b.position.clone() }; await wait(0.07); }
      await wait(1.1); live = false; popText(V(st[k].x, 2.9, 0), 'BAT SWARM', { color: '#ff9aa8', size: 0.8 }); await wait(0.4);
    };

    L.publish({
      id: 'abilM', title: 'Caster kits', cam: [[0.2, 4.4, 13.2], [0.5, 1.0, 0.2]],
      blurb: 'The spell-slingers: Mage, Witch, Necromancer, Spark Mage, Druid and Vampire. Meteors fall, stars ricochet, flowers bloom, bats pour out of the book.',
      sections: [
        ['— Mage · Archmage —', 'mage', [['☄ Meteor', meteor], ['🔮 Arcane orb barrage', arcaneOrbs]]],
        ['— Witch · Hexer —', 'witch', [['🪬 Hex that spreads', hex], ['🧪 Brew (poison pool)', brew]]],
        ['— Necromancer · Soul Reaper —', 'necro', [['💀 Raise dead', raiseDead], ['👻 Soul drain', soulDrain]]],
        ['— Spark Mage · Starcaller —', 'spark', [['⭐ Star chain', starChain], ['🌠 Starfall', starfall]]],
        ['— Druid · Wildwarden —', 'druid', [['🌿 Thorn burst (line)', thorns], ['🌸 Healing bloom', bloom]]],
        ['— Vampire · Blood Count —', 'vamp', [['🩸 Blood siphon', siphon], ['🦇 Bat swarm', batSwarm]]],
      ],
      recipe: ['Caster recipe', [['Gather.', 'The cast clip plays while light gathers at the real weapon or book.'], ['Release.', 'The spell leaves exactly when the clip finishes its thrust.'], ['Travel.', 'Meteors, stars, orbs and bats are real moving objects with trails.'], ['Land.', 'Ground rises, glass shatters, bubbles pop; foes are lifted, rooted or drained.'], ['Settle.', 'Embers, smoke and pools fade out on their own.']]],
      rules: ['Magic is always sourced from the weapon, hand or book.', 'Pools, flowers and thorns are real 3D shapes that grow and sink, not decals.'],
    });
  }
}
