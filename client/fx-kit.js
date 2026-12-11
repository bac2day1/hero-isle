// Shared pieces for the event scenes: soft light shafts, confetti, fireworks, title cards, slow-mo and loot that bounces then flies to a hero.
import {
  THREE, S, rand, clamp, lerp, easeOut, V, hot, stage, onTick, spawn, after,   sparks, star, ring, flash, puff, sfx, trail, popText, load, burn,
} from './fx-core.js';

// ---------- light shafts: thin soft cones or columns with a shimmer, never flat boards ----------
const shaftMat = (color, column) => new THREE.ShaderMaterial({
  uniforms: { uC: { value: hot(color, 2) }, uO: { value: 0 }, uT: { value: rand(0, 9) }, uCol: { value: column ? 1 : 0 } },
  // NaN-safe throughout (a NaN pixel here is smeared over the screen by the bloom): zero-length normals/view vectors (zero-scaled
  // groups, the camera inside a shaft) are guarded, smoothstep edges are in order, pow bases are clamped, and the output is clamped.
  vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.); vec3 n=normalMatrix*normal; vN=n*inversesqrt(max(dot(n,n),1e-12)); vV=-mv.xyz*inversesqrt(max(dot(mv.xyz,mv.xyz),1e-12)); gl_Position=projectionMatrix*mv; }',
  fragmentShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform vec3 uC; uniform float uO,uT,uCol;
    float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
    void main(){ float v=clamp(vUv.y,0.,1.);
      float edge=pow(clamp(abs(dot(vN,vV)),0.,1.),1.6);
      float fade=uCol>.5 ? smoothstep(0.,.12,v)*(1.-smoothstep(.62,1.,v)) : pow(v,1.4)*(1.-smoothstep(.9,1.,v));
      float shimmer=.65+.55*n(vec2(vUv.x*14.,v*3.-mod(uT,512.)));
      gl_FragColor=vec4(clamp(uC*edge*fade*shimmer*uO*.85,0.,64.),1.); }`,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
});

// A fan of cones rising from one point and slowly turning (god rays). Set .k from 0 to 1 to fade it in and out.
export const lightFan = (parent, { color = 0xffd070, n = 9, r = 0.5, h = 5, pos = V(), tilt = 0.4, gain = 1 } = {}) => {
  const g = new THREE.Group(); g.position.copy(pos); parent.add(g);
  const geo = new THREE.ConeGeometry(r, h, 28, 1, true); geo.rotateX(Math.PI); geo.translate(0, h / 2, 0);
  const mats = [];
  for (let i = 0; i < n; i++) {
    const m = shaftMat(color, false); const c = new THREE.Mesh(geo, m);
    c.rotation.y = i * 0.7; c.rotation.z = (i % 2 ? 1 : -1) * rand(tilt * 0.3, tilt); c.scale.set(rand(0.7, 1.5), rand(0.8, 1.15), rand(0.7, 1.5)); g.add(c); mats.push(m);
  }
  const f = {
    g, k: 0, dead: false,
    setColor(c) { mats.forEach((m) => m.uniforms.uC.value.copy(hot(c, 2))); },
    dispose() { if (f.dead) return; f.dead = true; f.k = 0; g.parent?.remove(g); geo.dispose(); for (const m of mats) m.dispose(); },
  };
  spawn({ update(dt) { if (f.dead) return false; g.visible = f.k > 0.002; if (!g.visible) return true; g.rotation.y += dt * 0.35; for (const m of mats) { m.uniforms.uO.value = f.k * gain; m.uniforms.uT.value += dt * 0.5; } return true; } });
  return f;
};

// A tall soft column of light with a brighter inner core (extraction beam, landing light, boss core).
export const lightColumn = (parent, { color = 0xfff0c0, r = 0.6, h = 10, pos = V(), gain = 1 } = {}) => {
  const g = new THREE.Group(); g.position.copy(pos); parent.add(g);
  const mats = [], geos = [];
  for (const [rr, k] of [[r, 0.7], [r * 0.42, 1.3]]) {
    const m = shaftMat(color, true), geo = new THREE.CylinderGeometry(rr, rr, h, 28, 1, true);
    m.userData.k = k; const c = new THREE.Mesh(geo, m); c.position.y = h / 2; g.add(c); mats.push(m); geos.push(geo);
  }
  const f = {
    g, k: 0, dead: false,
    setColor(c) { mats.forEach((m) => m.uniforms.uC.value.copy(hot(c, 2))); },
    dispose() { if (f.dead) return; f.dead = true; f.k = 0; g.parent?.remove(g); for (const geo of geos) geo.dispose(); for (const m of mats) m.dispose(); },
  };
  spawn({ update(dt) { if (f.dead) return false; g.visible = f.k > 0.002; if (!g.visible) return true; for (const m of mats) { m.uniforms.uO.value = f.k * gain * m.userData.k; m.uniforms.uT.value += dt * 0.7; } return true; } });
  return f;
};

// ---------- confetti: real little flat pieces that flutter down, flip, land and lie on the floor ----------
export const confetti = (parent, { n = 200, center = V(), radius = 6, y0 = 9, colors = [0xff5a5a, 0xffd34d, 0x58a6ff, 0x7dffa0, 0xff8ad8, 0xffffff], life = 7 } = {}) => {
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
  const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.17, 0.11), mat, n); im.frustumCulled = false; parent.add(im);
  const d = new THREE.Object3D(), c = new THREE.Color(), P = [];
  for (let i = 0; i < n; i++) {
    const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * radius;
    P.push({ x: center.x + Math.cos(a) * r, y: y0 + rand(0, 3), z: center.z + Math.sin(a) * r, fall: rand(0.9, 1.7), sway: rand(0.2, 0.7), fr: rand(2, 5), ph: rand(0, 6.28), delay: rand(0, 1.4), rest: false, yaw: rand(0, 6.28) });
    c.set(colors[i % colors.length]).multiplyScalar(1.25); im.setColorAt(i, c);
    d.position.set(0, -50, 0); d.scale.setScalar(0); d.updateMatrix(); im.setMatrixAt(i, d.matrix);
  }
  let age = 0, dead = false;
  spawn({ update(dt) {
    if (dead) { parent.remove(im); im.dispose(); mat.dispose(); return false; }
    age += dt; const fadeK = clamp((life + 1.2 - age) / 1.2);
    for (let i = 0; i < n; i++) {
      const p = P[i], t = age - p.delay;
      if (t < 0) continue;
      if (!p.rest) { p.y -= p.fall * dt; p.x += Math.sin(t * p.fr + p.ph) * p.sway * dt; p.z += Math.cos(t * p.fr * 0.8 + p.ph) * p.sway * dt; if (p.y <= 0.03) { p.y = 0.03; p.rest = true; } }
      d.position.set(p.x, p.y, p.z);
      if (p.rest) d.rotation.set(-Math.PI / 2, 0, p.yaw); else d.rotation.set(Math.sin(t * p.fr * 1.7 + p.ph) * 1.2 - 0.3, p.yaw + t * 1.4, Math.cos(t * p.fr + p.ph) * 0.8);
      d.scale.setScalar(fadeK); d.updateMatrix(); im.setMatrixAt(i, d.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    if (age > life + 1.2) { parent.remove(im); im.dispose(); mat.dispose(); return false; }
    return true;
  } });
  return { stop() { dead = true; } };
};

// ---------- fireworks: a rocket with a trail that slows, then bursts into falling sparks ----------
export const firework = (from, to, color = 0xffd34d, alt = 0xffffff) => {
  const tr = trail({ color, width: 0.07, life: 0.45, mult: 2 }); let a = 0; const T = 0.95;
  sfx.whoosh();
  spawn({ update(dt) {
    a += dt; const k = easeOut(clamp(a / T)); tr.head.copy(from).lerp(to, k);
    if (Math.random() < 0.6) sparks(tr.head, { n: 1, speed: 1.4, color, mult: 4, life: 0.35, grav: 4, size: 0.6 });
    if (a < T) return true;
    tr.stop(); const p = to.clone();
    flash(p, { color, k: 3, life: 0.22, dist: 8 }); star(p, { size: 1.1, color: alt, mult: 4, life: 0.35, v: V() });
    sparks(p, { n: 70, speed: 8, color, mult: 5, life: 1.4, grav: 5, size: 0.9, bounce: 0 }); sparks(p, { n: 26, speed: 4.5, color: alt, mult: 5, life: 1.1, grav: 4, size: 0.8, bounce: 0 });
    sfx.crack(); sfx.boom(0.18); return false;
  } });
};

// ---------- pyrotechnics for a big blast: rockets fan out overhead, spark fountains and fire jets ring the base ----------
export const pyro = (c, { reach = 4, rockets = 7, colors = [0xffd34d, 0xff9a3a, 0x7dd3ff, 0xffffff], alive = () => true } = {}) => {
  for (let i = 0; i < rockets; i++) after(0.12 + i * 0.16, () => {
    if (!alive()) return; const a = (i / rockets) * 6.283 + rand(-0.3, 0.3), r = rand(0.5, 1) * reach * 0.8;
    firework(c.clone().add(V(Math.cos(a) * 0.6, 0.4, Math.sin(a) * 0.6)), c.clone().add(V(Math.cos(a) * r, rand(5.5, 8.5), Math.sin(a) * r)), colors[i % colors.length], 0xffffff);
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.283, p = c.clone().add(V(Math.cos(a) * reach * 0.55, 0.15, Math.sin(a) * reach * 0.55));
    for (let k = 0; k < 8; k++) after(0.1 + k * 0.14 + i * 0.03, () => { if (alive()) sparks(p, { n: 14, speed: 9, dir: V(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35), cone: 0.6, color: i % 2 ? 0xffb050 : 0xffe08a, mult: 6, life: 1.1, grav: 12, size: 0.85 }); });
  }
  for (let i = 0; i < 5; i++) after(0.2 + i * 0.1, () => { if (!alive()) return; const a = rand(0, 6.283), p = c.clone().add(V(Math.cos(a) * reach * 0.4, 0.1, Math.sin(a) * reach * 0.4)); burn(() => p, { dur: 4, size: 1.1, color: 0xff7a1a }); });
};

// ---------- title cards: letters drop in one by one, like a stamp ----------
let cssDone = false;
const css = () => {
  if (cssDone) return; cssDone = true;
  const s = document.createElement('style');
  s.textContent = `
  .ev-title{position:absolute;left:0;right:0;top:9%;text-align:center;pointer-events:none;display:none;z-index:6}
  .ev-title.on{display:block}
  .ev-word{display:inline-block;white-space:nowrap}
  .ev-word span{display:inline-block;font:900 var(--fs,64px)/1 Georgia,'Times New Roman',serif;opacity:0;letter-spacing:.04em}
  .ev-title.on .ev-word span{animation:evDrop .55s cubic-bezier(.2,1.3,.4,1) forwards;animation-delay:calc(var(--i)*70ms)}
  .ev-title.win .ev-word span{background:linear-gradient(#fffbe0,#ffd04a 52%,#b8700c);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 3px 0 #5a3200) drop-shadow(0 6px 10px rgba(0,0,0,.45))}
  .ev-title.lose .ev-word span{background:linear-gradient(#ffc7b8,#d2443c 55%,#561014);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 3px 0 #1c0507) drop-shadow(0 6px 10px rgba(0,0,0,.6))}
  .ev-title.lose.on .ev-word span{animation:evSink 1.3s ease-out forwards;animation-delay:calc(var(--i)*120ms)}
  .ev-title.neutral .ev-word span{background:linear-gradient(#f4fbff,#9fd8ff 55%,#3a78b8);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 3px 0 #0c2a48) drop-shadow(0 6px 10px rgba(0,0,0,.45))}
  .ev-sub{margin-top:10px;font:700 14px/1.3 system-ui,sans-serif;color:#fff;opacity:0;text-shadow:0 2px 6px rgba(0,0,0,.7);letter-spacing:.06em}
  .ev-title.on .ev-sub{animation:evFade .8s ease-out 1.1s forwards}
  @keyframes evDrop{0%{transform:translateY(-70px) scale(1.6);opacity:0}55%{transform:translateY(5px) scale(.97);opacity:1}100%{transform:none;opacity:1}}
  @keyframes evSink{0%{transform:translateY(-14px) scale(1.12);opacity:0;letter-spacing:.0em}100%{transform:none;opacity:1}}
  @keyframes evFade{to{opacity:.95}}
  .ev-hud{position:absolute;pointer-events:none;display:none;font:700 12px/1.2 system-ui,sans-serif;color:#fff;z-index:5}
  .ev-hud.on{display:block}
  `;
  document.head.appendChild(s);
};
export const titleCard = (text, sub = '', kind = 'win') => {
  css();
  const el = document.createElement('div'); el.className = 'ev-title ' + kind;
  el.innerHTML = `<div class="ev-word">${[...text].map((ch, i) => `<span style="--i:${i}">${ch === ' ' ? '&nbsp;' : ch}</span>`).join('')}</div><div class="ev-sub">${sub}</div>`;
  stage.appendChild(el);
  return {
    el,
    show(newSub) { el.style.setProperty('--fs', Math.round(clamp(stage.clientWidth * 0.085, 34, 84)) + 'px'); if (newSub) el.querySelector('.ev-sub').textContent = newSub; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); },
    hide() { el.classList.remove('on'); },
  };
};
export const hud = (html, style = '') => { css(); const el = document.createElement('div'); el.className = 'ev-hud'; el.style.cssText = style; el.innerHTML = html; stage.appendChild(el); return { el, on() { el.classList.add('on'); }, off() { el.classList.remove('on'); } }; };

// ---------- slow motion for a beat, then back ----------
export const slowmo = (scale, ms) => { if (S.slow !== 1) return; S.slow = scale; setTimeout(() => { if (S.slow === scale) S.slow = 1; }, ms); };

// ---------- loot: gems arc out, bounce, glint, then (optionally) fly to a hero ----------
let gemsP = null;
const gems = () => (gemsP ||= Promise.all(['Gem_Small', 'Gem_Medium', 'Gem_Large'].map((n) => load(n + '.gltf'))));
export const lootGem = async (parent, from, { size = 1, vel = V(rand(-1.8, 1.8), rand(5, 7), rand(0.9, 2.4)), color = 0xffe08a, target = null, delay = 0.9, kind = 0, file = null } = {}) => {
  const src = (file ? (await load(file)).scene : (await gems())[kind].scene).clone(true); src.scale.setScalar(1.5 * size); src.position.copy(from); parent.add(src);
  const v = vel.clone(), spin = V(rand(-6, 6), rand(-9, 9), 0); let landed = false, landT = 0, fly = null;
  return new Promise((res) => {
    spawn({ update(dt) {
      if (!src.parent) { res(); return false; }
      if (fly) {
        fly.a += dt; const k = clamp(fly.a / fly.T), p = fly.from.clone().lerp(target(), k * k).add(V(0, Math.sin(k * Math.PI) * 0.9, 0));
        src.position.copy(p); src.scale.setScalar(1.5 * size * (1 - k * 0.55)); src.rotation.y += dt * 8; fly.tr.head.copy(p);
        if (k >= 1) { fly.tr.stop(); parent.remove(src); star(p, { size: 0.5, color, mult: 5, life: 0.4, v: V(0, 0.6, 0) }); sfx.coin(); res(); return false; }
        return true;
      }
      if (!landed) {
        v.y -= 18 * dt; src.position.addScaledVector(v, dt); src.rotation.x += spin.x * dt; src.rotation.y += spin.y * dt;
        if (src.position.y < 0.14) {
          src.position.y = 0.14;
          if (Math.abs(v.y) > 2.2) { v.y *= -0.45; v.x *= 0.6; v.z *= 0.6; sfx.coin(); star(src.position.clone().setY(0.35), { size: 0.4, color, v: V(0, 0.5, 0), life: 0.5 }); } else { landed = true; src.rotation.set(0.4, rand(0, 6), 0.2); star(src.position.clone().setY(0.4), { size: 0.5, color: 0xffffff, mult: 5, v: V(0, 0.3, 0), life: 0.7 }); }
        }
        return true;
      }
      landT += dt;
      if (target && landT > delay) fly = { a: 0, T: 0.55, from: src.position.clone(), tr: trail({ color, width: 0.08, life: 0.3, mult: 3 }) };
      else if (!target && landT > 30) { parent.remove(src); res(); return false; }
      return true;
    } });
  });
};
export { popText };
