// Fallen heroes. The ground swallows the body, a tombstone heaves up out of the dirt with a glowing "come revive me" marker hovering over it,
// and an ally can channel a rez spell into it: the stone cracks, shatters, and the hero climbs back out of the ground.
// Used by the lab (Bars scene) and by the game, so both play the exact same death.
import { THREE, clamp, lerp, V, hot, scene, camera, inst, spawn, sparks, ring, flash, puff, debris, star, rand, sfx, shake, poolTex } from './fx-core.js';

const eo = (k) => 1 - Math.pow(1 - clamp(k), 2);
const backOut = (k) => { k = clamp(k) - 1; return 1 + 2.4 * k * k * k + 1.4 * k * k; };
const moteGeo = new THREE.SphereGeometry(0.05, 6, 6), dirtGeo = new THREE.IcosahedronGeometry(0.2, 0);
const add = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false };
const glowMat = (c, m = 2) => new THREE.MeshBasicMaterial({ color: hot(c, m), ...add });

const markTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#10161c'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill(); x.lineWidth = 7; x.strokeStyle = '#9fe3a8'; x.stroke();
  x.fillStyle = '#eef3f0'; x.font = '62px system-ui, "Segoe UI Symbol", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('\u2620', 64, 66);
  x.fillStyle = '#9fe3a8'; x.fillRect(92, 20, 22, 7); x.fillRect(99.5, 12.5, 7, 22);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const beamTex = (() => {
  const c = document.createElement('canvas'); c.width = 4; c.height = 128; const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.65, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0.95)');
  x.fillStyle = gr; x.fillRect(0, 0, 4, 128); return new THREE.CanvasTexture(c);
})();

const anim = (dur, fn) => new Promise((res) => { let t = 0; spawn({ update(dt) { t += dt; fn(clamp(t / dur)); if (t >= dur) { res(); return false; } return true; } }); });
const STONE = [0x8a8f98, 0x6d7683, 0x4b505a];
const tmpA = V(), tmpB = V(), tmpM = V();
// revive progress pips: one shared geometry and one off/on material pair per colour (never per channel)
const PIPS = 16, pipGeo = new THREE.BoxGeometry(0.2, 0.16, 0.12), pipCache = new Map();
const pipMats = (c) => {
  if (!pipCache.has(c)) pipCache.set(c, [new THREE.MeshStandardMaterial({ color: 0x4b505a, roughness: 0.9, flatShading: true }), new THREE.MeshStandardMaterial({ color: 0xdfe8e2, roughness: 0.5, emissive: c, emissiveIntensity: 1.3, flatShading: true })]);
  return pipCache.get(c);
};

// wrap: the hero's model group (already lying down). Returns the tomb straight away; its burial plays on its own.
// full: the channel progress at which the game frees the hero (the pips read 100% there)
export const entomb = (wrap, { color = 0x9fe3a8, sink = 1.4, full = 0.85 } = {}) => {
  const y0 = wrap.position.y, g = new THREE.Group(); g.position.copy(wrap.position); scene.add(g);
  wrap.userData.tomb = true; // tells the game's per-frame ground-following to leave the hero's height alone
  const T = { g, pos: g.position, top: 1.45, state: 'sinking', alive: true, ch: null, y0 }, geos = [], mats = [];
  const own = (geo) => { geos.push(geo); return geo; };
  const track = (m) => { mats.push(m); return m; };

  const pool = new THREE.Mesh(own(new THREE.CircleGeometry(1.3, 36).rotateX(-Math.PI / 2)), track(new THREE.MeshBasicMaterial({ map: poolTex, color: 0x000000, transparent: true, opacity: 0, depthWrite: false })));
  pool.position.y = 0.035; g.add(pool);
  const crackMat = track(new THREE.MeshBasicMaterial({ color: hot(0xb08cff, 1.6), ...add })), cracks = [];
  for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(own(new THREE.PlaneGeometry(0.08, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5)), crackMat); c.rotation.y = i * 0.7 + rand(-0.2, 0.2); c.position.y = 0.045; c.scale.set(1, 1, 0.01); g.add(c); cracks.push({ c, L: rand(0.9, 1.5) }); }
  const motes = [], mm = track(glowMat(0xb9a3ff, 2));
  for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(moteGeo, mm); m.visible = false; g.add(m); motes.push({ m, d: rand(0, 0.55), a: rand(0, 6.28), h: rand(0.3, 1.3) }); }

  const st = new THREE.Group(); st.position.y = -1.7; st.visible = false; g.add(st);
  const stoneMats = [];
  T.ready = inst('gravestone.gltf').then((o) => {
    if (!T.alive) return; o.scale.setScalar(0.72); o.rotation.y = rand(-0.25, 0.25); st.add(o);
    o.traverse((m) => { if (m.material) for (const k of [].concat(m.material)) { if (k.emissive) stoneMats.push(k); mats.push(k); } });
  });
  const dirt = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(dirtGeo, track(new THREE.MeshStandardMaterial({ color: i % 3 ? 0x5a4332 : 0x6b5240, roughness: 1, flatShading: true }))), a = (i / 10) * 6.28 + rand(-0.2, 0.2), r = rand(0.5, 0.85);
    m.position.set(Math.cos(a) * r, -0.3, Math.sin(a) * r); m.scale.setScalar(0.01); m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3)); m.castShadow = true; g.add(m); dirt.push({ m, s: rand(0.4, 0.8), delay: rand(0, 0.25) });
  }

  const colMat = track(new THREE.MeshBasicMaterial({ map: beamTex, color: hot(color, 1.6), side: THREE.DoubleSide, ...add, opacity: 0 }));
  const colIn = track(new THREE.MeshBasicMaterial({ map: beamTex, color: hot(0xffffff, 1.2), side: THREE.DoubleSide, ...add, opacity: 0 }));
  const colH = 7, col = new THREE.Mesh(own(new THREE.CylinderGeometry(0.2, 0.2, colH, 20, 1, true).translate(0, colH / 2, 0)), colMat), colI = new THREE.Mesh(own(new THREE.CylinderGeometry(0.06, 0.06, colH, 12, 1, true).translate(0, colH / 2, 0)), colIn);
  col.visible = colI.visible = false; g.add(col, colI);
  const mark = new THREE.Sprite(track(new THREE.SpriteMaterial({ map: markTex, depthTest: false, transparent: true, toneMapped: false, opacity: 0 })));
  mark.renderOrder = 950; mark.visible = false; g.add(mark);

  let t = 0, heaving = -1, landed = 0, fallV = 0, ringCd = 0, wispCd = 0, boost = 0, markK = 0, colK = 0, fade = 1;
  const shade = new THREE.Mesh(own(new THREE.CircleGeometry(0.7, 24).rotateX(-Math.PI / 2)), track(new THREE.MeshBasicMaterial({ map: poolTex, color: 0x000000, transparent: true, opacity: 0, depthWrite: false })));
  shade.position.y = 0.04; g.add(shade);
  const upd = (dt) => {
    t += dt;
    if (T.state === 'sinking') {
      const k = clamp(t / sink);
      wrap.position.y = y0 - 1.9 * k * k;
      pool.material.opacity = 0.7 * clamp(t / 0.4); pool.scale.setScalar(0.35 + 0.85 * eo(t / 0.8));
      for (const { c, L } of cracks) c.scale.z = L * eo(t / 0.9); crackMat.opacity = 1 - k * 0.7;
      for (const mo of motes) {
        const q = clamp((t - mo.d) / (sink - 0.2)); mo.m.visible = q > 0 && q < 1; if (!mo.m.visible) continue;
        const r = 1.5 * (1 - q) + 0.05; mo.m.position.set(Math.cos(mo.a + q * 6) * r, 0.1 + mo.h * (1 - q) * (1 - q), Math.sin(mo.a + q * 6) * r); mo.m.scale.setScalar(1.3 - q);
      }
      if (Math.random() < dt * 14) puff(g.position.clone().add(V(rand(-0.7, 0.7), 0.1, rand(-0.7, 0.7))), { size: 0.4, grow: 1.4, life: 0.8, color: 0x3a3228, rise: 0.4, a0: 0.45 });
      // the headstone drops out of the sky onto the grave: its shadow tightens first, then it hits with real weight
      if (t > sink - 0.55 && heaving < 0) { heaving = 0; st.visible = true; st.position.y = 3.4; fallV = 0; st.rotation.set(rand(-0.15, 0.15), st.rotation.y, rand(-0.2, 0.2)); }
      if (t > sink - 0.1) wrap.visible = false;
      if (k >= 1) for (const mo of motes) mo.m.visible = false;
    }
    if (heaving >= 0) {
      heaving += dt;
      if (!landed) {
        fallV -= 32 * dt; st.position.y = Math.max(0, st.position.y + fallV * dt); pool.material.opacity = Math.max(pool.material.opacity, 0.85 * (1 - st.position.y / 3.4));
        if (st.position.y <= 0) {
          landed = heaving; wrap.visible = false; sfx.thud(); sfx.boom?.(0.35); sfx.rumble?.(); shake(0.45);
          const gp = g.position;
          ring(gp.clone().setY(gp.y + 0.05), { r: 2.6, color: 0x8a7a66, life: 0.6, mult: 1.4 });
          debris(gp.clone().setY(gp.y + 0.3), { n: 20, speed: 5.5, colors: [0x5a4332, 0x6b5240, 0x4a5a3a], size: 0.13, life: 2.4 });
          for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; puff(gp.clone().add(V(Math.cos(a) * 0.4, 0.15, Math.sin(a) * 0.4)), { size: 0.55, grow: 2.2, life: 1.3, color: 0x7a6a58, a0: 0.5, vel: V(Math.cos(a) * 2.4, 0.45, Math.sin(a) * 2.4) }); }
        }
      } else {
        // settles: a short damped rock on its base, dirt mounds shoved up around it
        const u = heaving - landed, e = Math.exp(-u * 7);
        st.position.y = -0.06 * e * Math.abs(Math.sin(u * 22)); st.rotation.x *= Math.exp(-dt * 6); st.rotation.z = st.rotation.z * Math.exp(-dt * 6) + 0.05 * e * Math.sin(u * 19);
        for (const d of dirt) d.m.scale.setScalar(d.s * backOut((u - d.delay * 0.4) / 0.35)), d.m.position.y = lerp(-0.3, 0.06, eo((u - d.delay * 0.4) / 0.35));
        if (T.state === 'sinking' && u >= 0.35) { T.state = 'tomb'; markK = 0; colK = 0; col.visible = colI.visible = mark.visible = true; sfx.rise?.(); }
      }
    }
    shade.material.opacity = heaving >= 0 && !landed ? 0.6 * (1 - st.position.y / 3.4) : 0; shade.scale.setScalar(heaving >= 0 && !landed ? 0.6 + st.position.y * 0.35 : 1);
    if (T.state === 'sinking') return;
    pool.material.opacity = Math.max(0, pool.material.opacity - dt * 0.15 * (T.state === 'tomb' ? 1 : 0));
    crackMat.opacity = Math.max(0, crackMat.opacity - dt);
    markK = Math.min(1, markK + dt * 2.2); colK = Math.min(1, colK + dt * 1.2); boost = Math.max(0, boost - dt * 1.6);
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.2), bob = Math.sin(t * 2.4) * 0.08, far = clamp(camera.position.distanceTo(g.position) / 13, 0.85, 2.1);
    const m = T.state === 'freeing' ? fade : 1;
    mark.position.y = T.top + 0.75 * far + bob; mark.scale.setScalar(backOut(markK) * (0.78 + 0.06 * Math.max(0, Math.sin(t * 6))) * far * m); mark.material.opacity = Math.min(1, markK * 2) * m; mark.material.rotation = Math.sin(t * 6) * 0.1;
    colMat.opacity = (0.22 + 0.12 * pulse + boost) * colK * m; colIn.opacity = (0.3 + boost * 0.8) * colK * m; col.scale.x = col.scale.z = 1 + boost * 1.5;
    if (T.state === 'tomb' || T.state === 'rezzing') {
      ringCd -= dt; if (ringCd <= 0) { ringCd = 1.9; ring(g.position.clone().setY(g.position.y + 0.07), { r: 2.1, color, life: 1.1, mult: 1.8 }); }
      wispCd -= dt; if (wispCd <= 0) { wispCd = T.ch ? 0.12 : 0.35; sparks(g.position.clone().add(V(rand(-0.4, 0.4), 0.6, rand(-0.4, 0.4))), { n: 1, speed: 0.9, dir: V(0, 1, 0), cone: 0.4, color, mult: 5, life: 1.4, grav: -1.2, size: 0.55 }); }
    }
  };
  spawn({ update(dt) { if (!T.alive) return false; upd(dt); return true; }, dispose() { } });

  // An ally channels a rez into the stone. getFrom() = world position of the caster's hand. ch.set(0..1) is the progress.
  T.channel = (getFrom) => {
    if (T.ch) { T.ch.getFrom = getFrom; return T.ch; }
    T.state = 'rezzing';
    const N = 18, grp = new THREE.Group(); scene.add(grp);
    const mmat = glowMat(color, 2.4), ms = []; for (let i = 0; i < N; i++) { const m = new THREE.Mesh(moteGeo, mmat); grp.add(m); ms.push(m); }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.7, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTex, color: hot(color, 0.8), ...add, opacity: 0 }));
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.025, 8, 64).rotateX(Math.PI / 2), glowMat(color, 1.8));
    for (const o of [disc, rim]) { o.position.set(g.position.x, g.position.y + 0.06, g.position.z); grp.add(o); }
    // progress: 16 rune stones in a circle, lit one by one clockwise; each pops up on a spring and throws a spark as it lights
    const [offM, onM] = pipMats(color), pips = [];
    for (let i = 0; i < PIPS; i++) {
      const a = Math.PI / 2 - (i / PIPS) * 6.2832, m = new THREE.Mesh(pipGeo, offM);
      m.position.set(g.position.x + Math.cos(a) * 1.55, g.position.y + 0.08, g.position.z + Math.sin(a) * 1.55); m.rotation.y = -a; m.castShadow = true; grp.add(m);
      pips.push({ m, on: false, y: 0, v: 0 });
    }
    const ch = { f: 0, u: 0, getFrom, alive: true, shown: -1 };
    ch.set = (f) => { ch.f = clamp(f); };
    ch.end = () => { st.position.y = 0; if (!ch.alive) return; ch.alive = false; scene.remove(grp); grp.traverse((o) => { if (o.geometry && o.geometry !== pipGeo) o.geometry.dispose(); if (o.material && o.material !== offM && o.material !== onM) o.material.dispose(); }); T.ch = null; if (T.state === 'rezzing') T.state = 'tomb'; for (const k of stoneMats) k.emissiveIntensity = 0; st.position.x = 0; };
    T.ch = ch; ch.set(0); sfx.charm?.();
    let cd = 0;
    spawn({ update(dt) {
      if (!ch.alive || !T.alive) { if (ch.alive) ch.end(); return false; }
      ch.u += dt * (0.8 + ch.f * 0.7); disc.material.opacity = (0.35 + 0.3 * ch.f) * (0.85 + 0.15 * Math.sin(t * 9)); rim.rotation.y += dt * (1 + ch.f * 3);
      const lit = Math.floor(Math.min(1, ch.f / full) * PIPS + 1e-6);
      for (let i = 0; i < PIPS; i++) {
        const p = pips[i], want = i < lit;
        if (want !== p.on) { p.on = want; p.m.material = want ? onM : offM; if (want) { p.v = 5.5; sparks(p.m.position.clone().setY(p.m.position.y + 0.15), { n: 3, speed: 2.2, dir: V(0, 1, 0), cone: 0.5, color, mult: 3.5, life: 0.5, grav: 6, size: 0.45 }); if (i % 4 === 3) sfx.ping?.(0.8 + i * 0.03); } }
        p.v += (-160 * p.y - 9 * p.v) * dt; p.y += p.v * dt; p.m.position.y = g.position.y + 0.08 + Math.max(0, p.y) + (p.on ? 0.04 : 0);
      }
      const from = ch.getFrom(); tmpB.set(g.position.x, g.position.y + 1.1, g.position.z); tmpM.copy(from).lerp(tmpB, 0.5); tmpM.y += 1.0;
      for (let i = 0; i < N; i++) {
        const u = (ch.u + i / N) % 1, a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u, sw = Math.sin(u * Math.PI) * (i % 2 ? 0.28 : -0.28) * Math.sin(t * 5 + i);
        ms[i].position.set(from.x * a + tmpM.x * b + tmpB.x * c + sw, from.y * a + tmpM.y * b + tmpB.y * c, from.z * a + tmpM.z * b + tmpB.z * c - sw);
        ms[i].scale.setScalar((0.55 + ch.f * 0.9) * Math.sin(Math.PI * u) + 0.12);
      }
      for (const k of stoneMats) { k.emissive.set(color); k.emissiveIntensity = ch.f * 1.1 * (0.85 + 0.15 * Math.sin(t * 12)); }
      // the stone works loose as the rez fills: lifts a little and shudders harder
      st.position.x = Math.sin(t * 40) * 0.03 * ch.f * ch.f; st.position.y = 0.12 * ch.f * ch.f + Math.abs(Math.sin(t * 31)) * 0.02 * ch.f; boost = Math.max(boost, ch.f * 0.5);
      if (ch.f > 0.6 && Math.random() < dt * 10 * ch.f) puff(g.position.clone().add(V(rand(-0.5, 0.5), 0.1, rand(-0.5, 0.5))), { size: 0.3, grow: 1.4, life: 0.7, color: 0x7a6a58, a0: 0.35, rise: 0.4 });
      cd -= dt; if (cd <= 0) { cd = 0.1; tmpA.copy(from); sparks(tmpA.clone(), { n: 1, speed: 1.5, color, mult: 5, life: 0.5, grav: 0, size: 0.6 }); sparks(g.position.clone().setY(g.position.y + 0.9), { n: 1 + Math.round(ch.f * 2), speed: 2.6, dir: V(0, 1, 0), cone: 0.9, color: 0xffffff, mult: 4, life: 0.7, grav: 2, size: 0.6 }); }
      return true;
    }, dispose() { ch.end(); } });
    return ch;
  };

  // The rez lands: the stone bursts apart and the hero climbs out of the ground at the same spot. onRise() fires as they start to emerge.
  T.free = async ({ onRise } = {}) => {
    if (!T.alive || T.state === 'freeing' || T.state === 'sinking') return; T.ch?.end(); T.state = 'freeing'; fade = 1;
    const p = g.position.clone().setY(g.position.y + 1);
    sfx.chime(); sfx.boom?.(0.5); shake(0.35); boost = 0.9;
    flash(p, { color, k: 10, life: 0.4, dist: 7 }); star(p, { size: 1.3, color: 0xffffff, mult: 3, life: 0.3, v: V() });
    ring(g.position.clone().setY(g.position.y + 0.08), { r: 3.6, color, life: 0.75, mult: 3 }); ring(g.position.clone().setY(g.position.y + 0.1), { r: 2.2, color: 0xffffff, life: 0.5, mult: 1.8, dust: false });
    sparks(p, { n: 34, speed: 8, dir: V(0, 1, 0), cone: 1.2, color, mult: 3.5, life: 1, grav: 9 });
    st.visible = false; debris(p, { n: 26, speed: 7, colors: STONE, size: 0.17, life: 2.5 });
    for (let i = 0; i < 5; i++) puff(g.position.clone().add(V(rand(-0.6, 0.6), 0.3, rand(-0.6, 0.6))), { size: 0.7, grow: 2.4, life: 1.2, color: 0x8a8070, rise: 0.8, a0: 0.5 });
    wrap.position.y = y0 - 1.9; wrap.visible = true; onRise?.();
    await anim(0.95, (k) => { wrap.position.y = lerp(y0 - 1.9, y0, backOut(k)); });
    wrap.position.y = y0; wrap.userData.tomb = false;
    await anim(0.9, (k) => { fade = 1 - k; for (const d of dirt) { d.m.position.y = lerp(0.06, -0.3, eo(k)); d.m.scale.setScalar(d.s * (1 - eo(k))); } });
    T.dispose();
  };

  // Nobody came in time: the stone sinks back into the ground quietly. The caller moves the hero.
  T.crumble = async () => {
    if (!T.alive || T.state === 'freeing') return;
    if (T.state === 'sinking') { wrap.position.y = y0; wrap.visible = true; return T.dispose(); }
    T.ch?.end(); T.state = 'freeing'; fade = 1; wrap.position.y = y0; wrap.userData.tomb = false;
    sparks(g.position.clone().setY(g.position.y + 1), { n: 14, speed: 3, dir: V(0, 1, 0), cone: 0.7, color: 0x9a9a9a, mult: 3, life: 1, grav: 1 });
    await anim(1.1, (k) => { st.position.y = -1.7 * eo(k); fade = 1 - k; for (const d of dirt) { d.m.scale.setScalar(d.s * (1 - k)); } });
    T.dispose();
  };

  T.dispose = () => {
    if (!T.alive) return; T.alive = false; T.ch?.end(); scene.remove(g); wrap.userData.tomb = false;
    for (const k of mats) k.dispose(); for (const k of geos) k.dispose();
  };
  return T;
};
