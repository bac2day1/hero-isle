// Ability highlight reel: a small stage under the big hero in the picker.
// The hero runs its auto attack and Q / E / R on straw training dummies, looping forever. Everything is real 3D in the studio scene
// (springs, bouncing debris, a light that flashes on impacts), rendered by its own renderer onto its own canvas.
import { THREE, Spring } from './fx-core.js';

const SX = 40; // the stage sits far from the big hero so neither camera sees the other
const PI = Math.PI, Y = new THREE.Vector3(0, 1, 0);
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);
const ease = (k) => 1 - (1 - k) ** 3;
const BEAT = 2.7;

// how each character's auto attack looks in the reel
const BASIC = {
  'Knight.glb': { k: 'slash' }, 'Paladin.glb': { k: 'slash', fx: 'holy' }, 'Barbarian.glb': { k: 'slash', fx: 'blood', big: 1 },
  'Ranger.glb': { k: 'arrow' }, 'Marksman.glb': { k: 'heavy' }, 'Rogue_Hooded.glb': { k: 'knife', n: 2 }, 'Ninja.glb': { k: 'knife', n: 1 },
  'Mage.glb': { k: 'zap' }, 'Witch.glb': { k: 'orb', fx: 'slow' }, 'Necromancer.glb': { k: 'orb', fx: 'soul' }, 'MagicalGirl.glb': { k: 'chain' },
  'Druid.glb': { k: 'orb', fx: 'poison' }, 'Vampire.glb': { k: 'orb', fx: 'drain' },
};
const POSE = {
  Knight: { q: 'Melee_Block_Attack', e: 'Melee_2H_Attack_Spin', r: 'Use_Item' },
  Ranger: { q: 'Ranged_Bow_Release', e: 'Dodge_Backward', r: 'Ranged_Bow_Release_Up' },
  Mage: { q: 'Ranged_Magic_Spellcasting', e: 'Dodge_Forward', r: 'Ranged_Magic_Spellcasting_Long' },
};
const HOMES = [[1.0, 0], [1.65, 0.72], [1.65, -0.72], [2.3, 0]];

export const createReel = (scene) => {
  // Crisp HiDPI 520x292 canvas so Ability Reels stay razor-sharp across 1080p, 1440p & 4K displays!
  const W = 520, H = 292, dpr = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
  const rr = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  rr.setPixelRatio(dpr); rr.setSize(W, H, false); rr.setClearColor(0x000000, 0); rr.toneMapping = THREE.ACESFilmicToneMapping; rr.toneMappingExposure = 1.05;
  rr.domElement.style.cssText = 'width:100%;height:100%;display:block;object-fit:cover';
  const cam = new THREE.PerspectiveCamera(32, W / H, 0.1, 25);
  const stage = new THREE.Group(); stage.position.set(SX, 0, 0); scene.add(stage);
  const R = { onBeat: () => {}, canvas: rr.domElement, W, H };

  // ---- stage dressing
  const floorM = new THREE.MeshStandardMaterial({ color: 0x2a3550, roughness: 0.85 }), rimM = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4.2, 56).rotateX(-PI / 2), floorM); floor.position.set(0.3, -0.01, 0); stage.add(floor);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.03, 8, 72).rotateX(PI / 2), rimM); rim.position.set(0.3, 0, 0); stage.add(rim);
  const flash = new THREE.PointLight(0xffffff, 0, 10, 1.6); flash.position.set(0.6, 1.6, 1.4); stage.add(flash);
  let flashK = 0;

  // ---- effect toolkit
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const fx = [], freeSpr = [];
  const add = (life, step, end) => fx.push({ t: 0, life, step, end });
  const clearFx = () => { for (const f of fx) f.end && f.end(); fx.length = 0; };
  const spr = (color, size, addB = true) => {
    const s = freeSpr.pop() || new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, depthWrite: false, transparent: true, toneMapped: false }));
    s.material.color.set(color); s.material.opacity = 1; s.material.blending = addB ? THREE.AdditiveBlending : THREE.NormalBlending; s.scale.setScalar(size); stage.add(s); return s;
  };
  const relSpr = (s) => { stage.remove(s); freeSpr.push(s); };
  const glow = (p, color, size, life, grow = 1.8, a0 = 1, addB = true) => {
    const s = spr(color, size, addB); s.position.copy(p);
    add(life, (k) => { s.scale.setScalar(size * (1 + (grow - 1) * ease(k))); s.material.opacity = a0 * (1 - k); }, () => relSpr(s));
  };
  const burst = (p, color, n = 10, sp = 3, life = 0.5, o = {}) => {
    for (let i = 0; i < n; i++) {
      const size = o.size || 0.16, s = spr(color, size), v = V3(rnd(-1, 1), rnd(0, 1) * (o.up ?? 1) + 0.2, rnd(-1, 1)).normalize().multiplyScalar(sp * rnd(0.4, 1));
      if (o.dir) v.addScaledVector(o.dir, sp * 0.8);
      s.position.copy(p); const l = life * rnd(0.6, 1);
      add(l, (k, dt) => { s.position.addScaledVector(v, dt); v.y -= (o.g ?? 7) * dt; if (s.position.y < 0.02) { s.position.y = 0.02; v.y *= -0.35; } s.scale.setScalar(size * (1 - k)); s.material.opacity = 1 - k * k; }, () => relSpr(s));
    }
  };
  const smoke = (p, color = 0x9aa0aa, n = 4, size = 0.5) => {
    for (let i = 0; i < n; i++) {
      const s = spr(color, size, false); s.position.copy(p).add(V3(rnd(-0.2, 0.2), rnd(0, 0.15), rnd(-0.2, 0.2))); const v = V3(rnd(-0.4, 0.4), rnd(0.4, 0.9), rnd(-0.4, 0.4));
      add(rnd(0.6, 0.95), (k, dt) => { s.position.addScaledVector(v, dt); s.scale.setScalar(size * (1 + k * 1.6)); s.material.opacity = 0.55 * (1 - k); }, () => relSpr(s));
    }
  };
  const ringG = new THREE.RingGeometry(0.9, 1, 56).rotateX(-PI / 2), arcG = new THREE.RingGeometry(0.78, 1, 36, 1, 0, 2.3), cylG = new THREE.CylinderGeometry(1, 1, 1, 6), boxG = new THREE.BoxGeometry(1, 1, 1);
  const bm = (color, a = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: a, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const ring = (p, color, r0, r1, life = 0.5, a0 = 0.9) => {
    const m = new THREE.Mesh(ringG, bm(color)); m.position.copy(p); m.position.y = Math.max(p.y, 0.04); stage.add(m);
    add(life, (k) => { const r = r0 + (r1 - r0) * ease(k); m.scale.set(r, 1, r); m.material.opacity = a0 * (1 - k); }, () => { stage.remove(m); m.material.dispose(); });
  };
  // a crescent sweep: vertical (faces the camera) or flat on the floor
  const slash = (p, color, r, a0, a1, life = 0.24, flat = false, flip = 1) => {
    const m = new THREE.Mesh(arcG, bm(color)); m.position.copy(p); if (flat) m.rotation.x = -PI / 2; m.scale.set(r * flip, r, r); stage.add(m);
    add(life, (k) => { m.rotation.z = a0 + (a1 - a0) * ease(k); m.material.opacity = 1 - k * k; }, () => { stage.remove(m); m.material.dispose(); });
  };
  const beam = (a, b, color, th = 0.05, life = 0.18, jag = 0.12) => {
    const pts = [a.clone()], n = 7, d = b.clone().sub(a), mat = bm(color), grp = new THREE.Group();
    for (let i = 1; i < n; i++) pts.push(a.clone().addScaledVector(d, i / n).add(V3(rnd(-jag, jag), rnd(-jag, jag), rnd(-jag, jag))));
    pts.push(b.clone());
    for (let i = 0; i < n; i++) { const p0 = pts[i], p1 = pts[i + 1], m = new THREE.Mesh(cylG, mat); m.position.copy(p0).add(p1).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(Y, p1.clone().sub(p0).normalize()); m.scale.set(th, p0.distanceTo(p1), th); grp.add(m); }
    stage.add(grp); add(life, (k) => { mat.opacity = 1 - k; }, () => { stage.remove(grp); mat.dispose(); }); glow(b, color, 0.6, life * 1.5, 1.6);
  };
  const chunks = (p, color, n = 8, sp = 3, size = 0.07) => {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(boxG, new THREE.MeshStandardMaterial({ color: i % 2 ? color : 0xd8b571, roughness: 0.7 })), s = size * rnd(0.6, 1.5), v = V3(rnd(-1, 1), rnd(0.4, 1.3), rnd(-1, 1)).normalize().multiplyScalar(sp * rnd(0.5, 1)), sp3 = V3(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9));
      m.position.copy(p); m.scale.setScalar(s); stage.add(m);
      add(rnd(1, 1.5), (k, dt) => { m.position.addScaledVector(v, dt); v.y -= 14 * dt; if (m.position.y < s) { m.position.y = s; v.y *= -0.38; v.x *= 0.7; v.z *= 0.7; sp3.multiplyScalar(0.6); } m.rotation.x += sp3.x * dt; m.rotation.y += sp3.y * dt; m.rotation.z += sp3.z * dt; if (k > 0.75) m.scale.setScalar(s * (1 - (k - 0.75) * 4)); }, () => { stage.remove(m); m.material.dispose(); });
    }
  };
  const num = (p, text, color = '#fff', size = 0.42) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 96; const x = c.getContext('2d');
    x.font = '900 62px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 10; x.lineJoin = 'round'; x.strokeStyle = 'rgba(10,14,24,.92)'; x.strokeText(text, 128, 50); x.fillStyle = color; x.fillText(text, 128, 50);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, toneMapped: false })); s.position.copy(p); s.renderOrder = 10; stage.add(s);
    add(0.95, (k) => { s.position.y = p.y + 0.6 * ease(k); s.material.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3; const z = size * (k < 0.14 ? 1 + (1 - k / 0.14) * 0.6 : 1); s.scale.set(z * 2.66, z, 1); }, () => { stage.remove(s); t.dispose(); s.material.dispose(); });
  };
  let shake = 0, punch = 0;
  const kick = (s, l = 0.5) => { shake = Math.max(shake, s); flashK = Math.max(flashK, l); };

  // ---- straw training dummies: spring-mounted so hits feel heavy
  const strawM = () => new THREE.MeshStandardMaterial({ color: 0xd8b571, roughness: 0.9 }), woodM = () => new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 0.8 }), redM = () => new THREE.MeshStandardMaterial({ color: 0xd8503c, roughness: 0.6 });
  const D = HOMES.map(([hx, hz]) => {
    const g = new THREE.Group(), lean = new THREE.Group(), straw = strawM(), wood = woodM(), red = redM(), mats = [straw, wood, red];
    const part = (geo, mat, y, par = lean) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; par.add(m); return m; };
    part(new THREE.CylinderGeometry(0.3, 0.33, 0.06, 18), wood, 0.03, g); part(new THREE.CylinderGeometry(0.05, 0.055, 0.8, 8), wood, 0.42);
    part(new THREE.CylinderGeometry(0.2, 0.24, 0.5, 14), straw, 0.58); part(new THREE.SphereGeometry(0.17, 14, 10), straw, 1.0);
    part(new THREE.BoxGeometry(0.7, 0.07, 0.07), wood, 0.78); part(new THREE.CylinderGeometry(0.225, 0.225, 0.08, 14), red, 0.58);
    g.add(lean); g.position.set(hx, 0, hz); stage.add(g);
    const d = { g, lean, mats, home: V3(hx, 0, hz), push: new Spring(70, 9), tilt: new Spring(110, 7), flash: 0, ice: 0, alive: true };
    d.hit = (dir, force) => { d.push.v += dir * force; d.tilt.v -= dir * force * 2.4; d.flash = 1; };
    d.at = (y = 0.7) => V3(d.g.position.x, y, d.g.position.z);
    return d;
  });
  const pop = (d, color, o = {}) => {
    if (!d.alive) return; d.alive = false; d.g.visible = false; const p = d.at(0.7);
    burst(p, color, 16, 4, 0.6, { size: 0.2 }); chunks(p, color, 12, 4.5); glow(p, color, 1.2, 0.4, 2, 0.8); if (o.ring) ring(p, color, 0.2, 1.4, 0.45);
  };
  const respawn = (d) => { d.alive = true; d.g.visible = true; d.g.scale.setScalar(0.01); add(0.45, (k) => { d.g.scale.setScalar(Math.min(1.12, 1 - Math.pow(1 - k, 3) * Math.cos(k * 9))); }, () => d.g.scale.setScalar(1)); };
  const resetDummies = () => { D.forEach((d, i) => { d.push.x = d.push.v = d.push.to = 0; d.tilt.x = d.tilt.v = 0; d.flash = 0; d.ice = 0; d.g.scale.setScalar(1); if (!d.alive) respawn(d); d.g.position.copy(d.home); }); };
  const updDummies = (dt) => {
    for (const d of D) {
      d.g.position.x = d.home.x + d.push.step(dt); d.lean.rotation.z = d.tilt.step(dt); d.flash = Math.max(0, d.flash - dt * 4.5); d.ice = Math.max(0, d.ice - dt * 0.6);
      for (const m of d.mats) m.emissive.setRGB(d.flash * 0.75 + d.ice * 0.1, d.flash * 0.75 + d.ice * 0.45, d.flash * 0.75 + d.ice * 0.9);
    }
  };

  // ---- hero handling
  let hero = null, beat = 0, bt = 0, evs = [], last = 0, running = false, hx = 0, hz = 0, hv = true, shim = 0;
  const standX = () => (hero.melee ? -0.25 : -1.45);
  const tip = () => V3(hx + 0.34, 0.85, hz + 0.1);
  const front = () => V3(hx + 0.7, 0.6, hz);
  const color = () => new THREE.Color(hero.r.color);
  const play = (n, once = true) => hero.c.play(n, { once, fade: 0.06 });
  const moveHero = (x, dur, z = hz) => { const x0 = hx, z0 = hz; add(dur, (k) => { hx = x0 + (x - x0) * ease(k); hz = z0 + (z - z0) * ease(k); }); };

  const proj = (mesh, a, b, t, done, o = {}) => {
    mesh.position.copy(a); stage.add(mesh); const arc = o.arc || 0;
    add(t, (k) => {
      mesh.position.lerpVectors(a, b, k); mesh.position.y += arc * Math.sin(PI * k);
      const tg = b.clone().sub(a); tg.y += arc * PI * Math.cos(PI * k); mesh.quaternion.setFromUnitVectors(Y, tg.normalize());
      if (o.trail) glow(mesh.position, o.trail, 0.2, 0.22, 0.4, 0.55);
      if (o.spin) mesh.children[0].rotation.y += o.spin * 0.016;
    }, () => { stage.remove(mesh); done && done(); });
  };
  const mkArrow = (col, len = 0.5, th = 0.014) => {
    const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: col, toneMapped: false });
    const s = new THREE.Mesh(new THREE.CylinderGeometry(th, th, len, 5), mat), tp = new THREE.Mesh(new THREE.ConeGeometry(th * 3, len * 0.25, 6), mat); tp.position.y = len * 0.6; g.add(s, tp); return g;
  };
  const mkKnife = (col) => {
    const g = new THREE.Group(), spin = new THREE.Group(), blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.3, 0.012), new THREE.MeshBasicMaterial({ color: 0xdfe8f5, toneMapped: false })), hdl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.03), new THREE.MeshBasicMaterial({ color: col, toneMapped: false }));
    hdl.position.y = -0.2; spin.add(blade, hdl); g.add(spin); return g;
  };
  const mkOrb = (col, size = 0.1) => { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 10), new THREE.MeshBasicMaterial({ color: col, toneMapped: false })); g.add(m); const s = spr(col, size * 6); stage.remove(s); g.add(s); return g; };
  const dmgNum = (d, text, col, size) => num(d.at(1.25), text, col, size);

  // finishing blow: the dummy bursts into the hero's colour
  const finish = (d, o) => { pop(d, color(), { ring: 1 }); kick(0.12, 0.7); flash.color.copy(color()); };

  // ---- the beats
  const SCRIPT = {
    // ---------- auto attacks
    0: () => {
      const b = BASIC[hero.r.file] || { k: 'arrow' }, c = hero.r.color, col = color(), e = [];
      const hitFx = (d, kill, text, tcol = '#fff') => {
        const p = d.at(0.75);
        if (b.fx === 'holy') for (let i = 0; i < 7; i++) glow(p.clone().add(V3(rnd(-0.25, 0.25), rnd(0, 0.3), rnd(-0.2, 0.2))), 0xffe39a, 0.28, 0.9, 0.6);
        if (b.fx === 'blood' || b.fx === 'drain') { chunks(p, 0xb01818, 7, 3.2, 0.05); burst(p, 0xd02020, 8, 3, 0.45); }
        if (b.fx === 'poison') for (let t = 1; t <= 3; t++) e.push([bt + 0.35 * t, () => { dmgNum(d, '2', '#b6f26a', 0.28); burst(d.at(0.9), 0x9bd05a, 3, 1.4, 0.4); }]);
        if (b.fx === 'slow') { ring(d.at(0.1), 0x7dffc8, 0.2, 0.9, 0.7, 0.8); glow(d.at(0.9), 0x7dffc8, 0.7, 0.6, 1.4, 0.6); }
        if (b.fx === 'soul') { glow(p, 0x8dff6a, 0.5, 0.8, 2.2, 0.8); burst(d.at(0.8), 0x8dff6a, 5, 1.6, 0.9, { g: -2, up: 1.4, size: 0.18 }); }
        if (b.fx === 'drain') { for (let i = 0; i < 3; i++) { const o = spr(0xff5a7a, 0.2), a = p.clone(); add(0.55, (k) => { o.position.lerpVectors(a, tip(), ease(k)); o.position.y += Math.sin(k * PI) * 0.35; }, () => relSpr(o)); } e.push([bt + 0.55, () => num(V3(hx, 1.25, hz), '+3', '#7dffa0', 0.3)]); }
        burst(p, col, 8, 3.2, 0.35); d.hit(1, kill ? 3.4 : 2, 1); dmgNum(d, text, tcol, kill ? 0.55 : 0.4);
        if (kill) finish(d); else glow(p, 0xffffff, 0.8, 0.18, 1.5);
      };
      const volley = (t, kill) => {
        e.push([t - 0.15, () => play(hero.r.pose)]);
        if (b.k === 'slash') e.push([t + 0.2, () => { slash(front().add(V3(0.1, 0.1, 0.1)), col, b.big ? 1.45 : 1.15, 1.6, -0.5, 0.22, false, 1); smoke(V3(hx + 0.3, 0.05, hz), 0xb8a888, 2, 0.35); hitFx(D[0], kill, kill ? (b.big ? '38 CRIT' : '15') : '15', kill ? '#ffd27a' : '#fff'); if (kill) { D[1].hit(1, 2.2); if (b.big) kick(0.25, 0.7); } }]);
        if (b.k === 'arrow' || b.k === 'heavy') e.push([t + 0.12, () => {
          const heavy = b.k === 'heavy', a = tip(), tg = D[0].at(0.85);
          proj(mkArrow(heavy ? 0xffe0a0 : 0xfff2c8, heavy ? 0.85 : 0.5, heavy ? 0.03 : 0.014), a, heavy ? D[3].at(0.85) : tg, heavy ? 0.42 : 0.3, () => {}, { trail: heavy ? 0xffc070 : null });
          if (heavy) [0, 1, 3].forEach((i, j) => e.push([bt + 0.1 + j * 0.07, () => { hitFx(D[i], kill && i === 3, kill ? '52' : '34', '#ffd27a'); if (kill && i === 3) kick(0.25, 0.7); }]));
          else e.push([bt + 0.3, () => hitFx(D[0], kill, kill ? '15' : '11', '#fff')]);
        }]);
        if (b.k === 'knife') e.push([t + 0.1, () => {
          const n = b.n || 1;
          for (let i = 0; i < n; i++) { const tg = D[i % 2 === 0 ? 0 : 1].at(0.8), a = tip().add(V3(0, 0, (i - (n - 1) / 2) * 0.2)); proj(mkKnife(c), a, tg, 0.22, () => hitFx(i % 2 === 0 ? D[0] : D[1], kill && i === 0, kill ? '9' : '7', '#fff'), { spin: 40 }); }
          for (let i = 0; i < 4; i++) glow(V3(hx - i * 0.12, 0.6, hz), c, 0.4, 0.3, 1.4, 0.5);
        }]);
        if (b.k === 'zap') e.push([t + 0.12, () => { beam(tip(), D[0].at(0.85), 0xb48bff, 0.06, 0.2); hitFx(D[0], kill, kill ? '13' : '13', '#d9c4ff'); }]);
        if (b.k === 'chain') e.push([t + 0.12, () => { const idx = [0, 1, 3]; let from = tip(); idx.forEach((i, j) => e.push([bt + j * 0.09, () => { beam(j ? D[idx[j - 1]].at(0.85) : tip(), D[i].at(0.85), 0xff8ad8, 0.05, 0.2, 0.16); hitFx(D[i], kill && j === 2, '8', '#ffc4ee'); }])); }]);
        if (b.k === 'orb') e.push([t + 0.12, () => { proj(mkOrb(c, 0.1), tip(), D[0].at(0.85), 0.4, () => { hitFx(D[0], kill, kill ? '14' : '11', '#fff'); }, { arc: 0.25, trail: c }); }]);
      };
      volley(0.35, false); volley(1.3, true);
      return e;
    },
    // ---------- Q
    1: () => {
      const c = hero.r.color, col = color(), e = [], cls = hero.r.cls;
      if (cls === 'Knight') {
        e.push([0.1, () => play(POSE.Knight.q)]);
        e.push([0.4, () => {
          const f = front(); ring(V3(hx + 0.9, 0.1, hz), 0xbfe6ff, 0.3, 1.9, 0.4); slash(f, 0xcfe8ff, 1.2, 1.2, -0.4, 0.2); kick(0.3, 0.8); flash.color.set(0xbfe6ff);
          for (const i of [0, 1, 2]) { D[i].hit(1, 5.4 - i * 0.6); burst(D[i].at(0.8), 0xcfe8ff, 8, 3, 0.4); dmgNum(D[i], i ? '9' : '12', '#fff', 0.4); D[i].flash = 1; stunStars(D[i]); }
          num(V3(hx + 0.6, 1.55, hz), 'STUN!', '#ffd27a', 0.5);
        }]);
      } else if (cls === 'Ranger') {
        e.push([0.1, () => play(POSE.Ranger.q)]);
        e.push([0.35, () => {
          const a = tip(); sfxFlash(); [0, 1, 2, 3, 0].forEach((i, j) => proj(mkArrow(0xfff2c8, 0.5), a.clone().add(V3(0, (j - 2) * 0.05, (j - 2) * 0.05)), D[i].at(0.9 + (j % 2) * 0.1), 0.3 + j * 0.03, null, { trail: 0xffd27a, arc: 0.25 - j * 0.1 }));
          [0, 1, 2, 3, 0].forEach((i, j) => e.push([bt + 0.32 + j * 0.04, () => { D[i].hit(1, 2.6); burst(D[i].at(0.85), 0xffd27a, 6, 3, 0.35); dmgNum(D[i], '9', '#fff', 0.34); }]));
        }]);
      } else {
        e.push([0.1, () => play(POSE.Mage.q)]);
        e.push([0.55, () => {
          const p = V3(hx, 0.1, hz); kick(0.15, 0.9); flash.color.set(0x9fd8ff);
          ring(p, 0x9fd8ff, 0.2, 3.4, 0.7); ring(p, 0xffffff, 0.1, 2.6, 0.5, 0.6); glow(V3(hx, 0.7, hz), 0x9fd8ff, 1.6, 0.5, 2.2, 0.8);
          for (let i = 0; i < 12; i++) { const a = i / 12 * PI * 2, q = V3(hx + Math.cos(a) * rnd(0.6, 1.3), 0, hz + Math.sin(a) * rnd(0.6, 1.3)); chunks(q.setY(0.05), 0xbfe6ff, 1, 1.6, 0.1); }
          for (const d of D) { const dl = Math.abs(d.home.x - hx) / 7; e.push([bt + dl, () => { d.hit(1, 2.6); d.ice = 1.4; burst(d.at(0.8), 0xbfe6ff, 8, 2.4, 0.5); dmgNum(d, '9', '#bfe6ff', 0.34); ring(d.at(0.05), 0x9fd8ff, 0.2, 0.8, 0.8, 0.8); }]); }
          smoke(V3(hx + 0.8, 0.2, hz), 0xcfe8ff, 5, 0.6);
        }]);
      }
      return e;
    },
    // ---------- E
    2: () => {
      const col = color(), e = [], cls = hero.r.cls;
      if (cls === 'Knight') {
        e.push([0.05, () => play(POSE.Knight.e)]);
        for (let i = 0; i < 3; i++) e.push([0.3 + i * 0.26, () => {
          slash(V3(hx, 0.55, hz), 0xffe6a0, 1.5, i * 2, i * 2 + 4.4, 0.26, true); ring(V3(hx, 0.05, hz), 0xffe6a0, 0.3, 1.9, 0.3); smoke(V3(hx, 0.05, hz), 0xb8a888, 2, 0.4); kick(0.1, 0.5);
          for (const d of D.slice(0, 3)) { d.hit(1, 1.7); burst(d.at(0.8), 0xffe6a0, 4, 2.6, 0.3); if (i === 2) dmgNum(d, '33', '#ffd27a', 0.38); }
        }]);
      } else if (cls === 'Ranger') {
        e.push([0.05, () => { for (const d of D.slice(0, 3)) { d.push.to = -0.55; } }]);
        e.push([0.3, () => { play(POSE.Ranger.e); smoke(V3(hx, 0.1, hz), 0xcdbfa0, 4, 0.55); moveHero(hx - 0.9, 0.32); for (let i = 0; i < 5; i++) glow(V3(hx - i * 0.15, 0.55, hz), 0x9fd8ff, 0.5, 0.45 + i * 0.06, 1.2, 0.5); }]);
        e.push([0.5, () => { for (const d of D.slice(0, 3)) { d.push.to = 0; d.hit(-1, 1.2); } ring(V3(hx + 0.7, 0.05, hz), 0xcdbfa0, 0.2, 1.4, 0.4); smoke(V3(hx + 0.9, 0.05, hz), 0xcdbfa0, 4, 0.5); num(V3(hx, 1.3, hz), 'DODGED', '#9fd8ff', 0.42); }]);
      } else {
        e.push([0.0, () => { hx = standX() - 0.9; hv = false; }]);
        e.push([0.3, () => { const p = V3(hx, 0.7, hz); ring(p, 0xb48bff, 0.1, 1.1, 0.4); glow(p, 0xb48bff, 1.2, 0.4, 1.6); smoke(p, 0xb48bff, 3, 0.5); hx = standX() + 1.3; hv = true; shim = 1; play(POSE.Mage.e); const q = V3(hx, 0.7, hz); ring(q, 0xe0c8ff, 0.1, 1.4, 0.45); glow(q, 0xffffff, 1.4, 0.3, 1.5); burst(q, 0xb48bff, 14, 3.4, 0.5); kick(0.12, 0.7); flash.color.set(0xb48bff); for (const d of D.slice(0, 3)) d.hit(1, 2.4); }]);
        e.push([1.55, () => { const p = V3(hx, 0.7, hz); ring(p, 0xb48bff, 0.1, 1.1, 0.4); burst(p, 0xb48bff, 8, 2.6, 0.4); hv = false; }]);
        e.push([1.7, () => { hx = standX(); hv = true; shim = 1; const q = V3(hx, 0.7, hz); ring(q, 0xe0c8ff, 0.1, 1.2, 0.4); burst(q, 0xb48bff, 10, 3, 0.45); }]);
      }
      return e;
    },
    // ---------- R
    3: () => {
      const e = [], cls = hero.r.cls;
      if (cls === 'Knight') {
        e.push([0.1, () => play(POSE.Knight.r)]);
        e.push([0.45, () => {
          const p = V3(hx, 0, hz); kick(0.1, 1); flash.color.set(0x7dffa0); ring(p, 0x7dffa0, 0.2, 3.2, 0.8); ring(p, 0xffffff, 0.1, 2, 0.5, 0.6); glow(V3(hx, 0.8, hz), 0x9dffb8, 2, 0.8, 1.5, 0.7);
          const m = new THREE.Mesh(cylG, bm(0x7dffa0, 0.45)); m.scale.set(0.5, 4, 0.5); m.position.set(hx, 2, hz); stage.add(m); add(1.1, (k) => { m.scale.set(0.5 * (1 - k * 0.4), 4, 0.5 * (1 - k * 0.4)); m.material.opacity = 0.5 * (1 - k); }, () => { stage.remove(m); m.material.dispose(); });
          for (let i = 0; i < 26; i++) e.push([bt + i * 0.04, () => { const a = rnd(0, PI * 2), r = rnd(0.2, 0.9), s = spr(0x9dffb8, 0.2), o = V3(hx + Math.cos(a) * r, 0.1, hz + Math.sin(a) * r); s.position.copy(o); add(rnd(0.7, 1.1), (k, dt) => { s.position.y += dt * 1.8; s.material.opacity = 1 - k; }, () => relSpr(s)); }]);
          num(V3(hx, 1.35, hz), '+33', '#7dffa0', 0.6); e.push([bt + 0.5, () => { num(V3(hx, 1.6, hz), '+40% DAMAGE', '#ffd27a', 0.4); }]);
        }]);
      } else if (cls === 'Ranger') {
        e.push([0.1, () => play(POSE.Ranger.r)]);
        e.push([0.2, () => { ring(V3(1.65, 0.05, 0), 0xffa04a, 1.9, 1.5, 0.45, 0.9); ring(V3(1.65, 0.05, 0), 0xffa04a, 1.5, 1.5, 1.6, 0.35); }]);
        for (let i = 0; i < 17; i++) e.push([0.6 + i * 0.085, () => {
          const a = rnd(0, PI * 2), r = Math.sqrt(Math.random()) * 1.4, x = 1.65 + Math.cos(a) * r, z = Math.sin(a) * r * 0.8, m = mkArrow(0xffd9a0, 1.1, 0.018);
          m.position.set(x, 5, z); stage.add(m); add(0.14, (k) => { m.position.y = 5 * (1 - k); }, () => {
            stage.remove(m); const p = V3(x, 0.05, z); burst(p, 0xffb870, 4, 2.4, 0.3); chunks(p, 0xffd27a, 2, 2, 0.05); ring(p, 0xffa04a, 0.05, 0.5, 0.25);
            const near = D.reduce((b, d) => (Math.hypot(d.home.x - x, d.home.z - z) < Math.hypot(b.home.x - x, b.home.z - z) ? d : b)); if (Math.hypot(near.home.x - x, near.home.z - z) < 0.75) { near.hit(1, 1.3); if (i % 2) dmgNum(near, '9', '#fff', 0.3); }
          });
        }]);
        e.push([2.05, () => { kick(0.15, 0.7); for (const d of D) d.hit(1, 2); }]);
      } else {
        e.push([0.05, () => play(POSE.Mage.r)]);
        e.push([0.1, () => { ring(V3(1.65, 0.05, 0), 0xff7a3a, 1.9, 1.5, 0.5, 0.95); ring(V3(1.65, 0.05, 0), 0xff7a3a, 1.5, 1.5, 1.4, 0.4); }]);
        e.push([0.2, () => {
          const ball = mkOrb(0xff8a3a, 0.3); proj(ball, V3(-1.2, 6, -1.6), V3(1.65, 0.3, 0), 1.0, null, { trail: 0xff8a30 });
          for (let i = 0; i < 12; i++) e.push([bt + i * 0.08, () => smoke(ball.position.clone(), 0x6a5a50, 1, 0.5)]);
        }]);
        e.push([1.2, () => {
          const p = V3(1.65, 0.1, 0); kick(0.45, 1.6); punch = 1; flash.color.set(0xff8a3a); glow(V3(1.65, 0.6, 0), 0xffffff, 3.4, 0.35, 1.6); glow(V3(1.65, 0.6, 0), 0xff8a3a, 4.2, 0.6, 1.5, 0.8);
          ring(p, 0xffd9a0, 0.2, 3.2, 0.5); ring(p, 0xff7a3a, 0.2, 2.2, 0.7); burst(V3(1.65, 0.4, 0), 0xffb060, 30, 6, 0.8, { size: 0.24 }); smoke(V3(1.65, 0.2, 0), 0x4a403a, 8, 0.8); chunks(V3(1.65, 0.3, 0), 0xff8a3a, 14, 6);
          const sc = new THREE.Mesh(new THREE.CircleGeometry(1.3, 28).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ color: 0x120c08, transparent: true, opacity: 0.7, depthWrite: false })); sc.position.set(1.65, 0.02, 0); stage.add(sc); add(1.4, (k) => { sc.material.opacity = 0.7 * (1 - k); }, () => { stage.remove(sc); sc.material.dispose(); });
          D.forEach((d, i) => { d.hit(1, 6.5); dmgNum(d, i ? '70' : '70 CRIT', '#ffd27a', 0.5); if (i < 3) e.push([bt + 0.12, () => pop(d, new THREE.Color(0xff8a3a), { ring: 1 })]); });
        }]);
      }
      return e;
    },
  };
  const stunStars = (d) => { for (let i = 0; i < 2; i++) { const s = spr(0xffe08a, 0.22); add(1.3, (k) => { const a = k * 14 + i * PI; s.position.set(d.g.position.x + Math.cos(a) * 0.25, 1.35, d.g.position.z + Math.sin(a) * 0.25); s.material.opacity = k < 0.8 ? 1 : (1 - k) * 5; }, () => relSpr(s)); } };
  const sfxFlash = () => { flashK = Math.max(flashK, 0.6); flash.color.copy(color()); };

  // ---- beat control
  const begin = (i) => {
    beat = i; bt = 0; clearFx(); resetDummies(); hv = true; shim = 0; hx = standX(); hz = 0;
    hero.c.play('Idle_A', { fade: 0.15 });
    evs = SCRIPT[i]().sort((a, b) => a[0] - b[0]);
    evs.push([BEAT - 0.35, () => hero.c.play('Idle_A', { fade: 0.2 })]);
    R.onBeat(i);
  };
  R.use = (entry) => {
    if (hero && hero !== entry) { hero.c.wrap.scale.setScalar(1); }
    hero = entry ? { ...entry, melee: entry.r.cls === 'Knight' } : null; if (!hero) return;
    hero.c.wrap.rotation.set(0, 0.95, 0); const col = new THREE.Color(entry.r.color);
    rimM.color.copy(col); floorM.color.copy(col).multiplyScalar(0.22); begin(0);
  };
  R.start = () => { running = true; last = performance.now(); };
  R.stop = () => { running = false; };
  R.frame = (now) => {
    if (!running || !hero) return;
    let dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now; if (R.pauseAt != null && bt >= R.pauseAt) dt = 0; bt += dt;
    while (evs.length && evs[0][0] <= bt) { const ev = evs.shift(); ev[1](); }
    // events scheduled from inside events carry absolute beat times, so keep them ordered
    evs.sort((a, b) => a[0] - b[0]);
    for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i]; f.t += dt; const k = Math.min(1, f.t / f.life); f.step && f.step(k, dt); if (f.t >= f.life) { f.end && f.end(); fx.splice(i, 1); } }
    updDummies(dt);
    if (bt >= BEAT) begin((beat + 1) % 4);
    // the hero stands on the stage; the studio put it back at the origin afterwards for the big view
    const w = hero.c.wrap; w.position.set(SX + hx, 0, hz); w.rotation.y = 0.95; w.visible = hv; shim = Math.max(0, shim - dt * 4); w.scale.setScalar(1 + shim * 0.18);
    flashK = Math.max(0, flashK - dt * 3.5); flash.intensity = flashK * 9; shake = Math.max(0, shake - dt * 1.6); punch = Math.max(0, punch - dt * 2.2);
    const m = hero.melee, t = now / 1000, cx = (m ? 0.75 : -0.3) + Math.sin(t * 0.45) * 0.22, cz = m ? 4.3 : 5.9;
    cam.fov = 32 - punch * 3; cam.updateProjectionMatrix();
    cam.position.set(SX + cx + rnd(-1, 1) * shake * 0.12, 1.4 + rnd(-1, 1) * shake * 0.1, cz); cam.lookAt(SX + cx, 0.72, 0);
    rr.render(scene, cam);
  };
  R.beatCount = 4; R.jump = (i) => { if (hero) begin(i); };
  return R;
};
