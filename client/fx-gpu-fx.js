// Unified GPU Particle & Instanced 3D Debris Engine for Hero Isle.
// Renders up to 10,000 glowing sparks/fire/stars + 4,000 smoke/dust puffs + 512 tumbling 3D lit debris chunks in 3 DRAW CALLS TOTAL.
// Any existing or future spell, hero, mob, or tower calling sparks(), puff(), star(), or debris() in fx-core.js uses this automatically.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TIME = { value: 0 };

class GpuBillboardPool {
  constructor(n, additive, order) {
    this.n = n; this.i = 0; this.lo = n; this.hi = -1; this.wrap = false;
    const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv); g.instanceCount = n;
    this.a = {};
    // aB = (floor y, restitution, streak seconds, ground friction): zero for everything that is not a physical spark
    for (const k of ['aP', 'aV', 'aC', 'aX', 'aB']) {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      at.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, at);
      this.a[k] = at;
    }
    for (let i = 0; i < n; i++) { this.a.aP.array[i * 4 + 3] = -1e6; this.a.aV.array[i * 4 + 3] = 1; }
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: TIME },
      vertexShader: `
        attribute vec4 aP; attribute vec4 aV; attribute vec4 aC; attribute vec4 aX; attribute vec4 aB;
        uniform float uTime; varying vec2 vUv; varying vec4 vCol; varying float vSeed;
        void main() {
          float age = uTime - aP.w; float k = age / aV.w;
          if (age < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float drag = aX.y, g = aX.x;
          vec3 pos, vel;
          if (aB.y > 0.0 && g > 0.0) {
            // a physical spark: drag on the horizontal, gravity, and up to 3 analytic bounces on its floor (restitution aB.y,
            // friction aB.w); once a bounce is too weak it lies on the floor and slides to a stop
            vec3 P = aP.xyz; vec2 vh = aV.xz; float vy = aV.y, t = age, fl = aB.x, gg = g;
            for (int i = 0; i < 3; i++) {
              float th = (vy + sqrt(vy * vy + 2.0 * gg * max(0.0, P.y - fl))) / gg;
              if (t < th) break;
              float Fh = drag > 0.0 ? (1.0 - exp(-drag * th)) / drag : th;
              P.xz += vh * Fh; P.y = fl; t -= th;
              vh *= (drag > 0.0 ? exp(-drag * th) : 1.0) * aB.w;
              vy = (gg * th - vy) * aB.y;
              if (vy < 0.6) { vy = 0.0; gg = 0.0; drag = max(drag, 5.0); break; }
            }
            float F = drag > 0.0 ? (1.0 - exp(-drag * t)) / drag : t, e = drag > 0.0 ? exp(-drag * t) : 1.0;
            pos = vec3(P.x + vh.x * F, max(fl, P.y + vy * t - 0.5 * gg * t * t), P.z + vh.y * F);
            vel = vec3(vh.x * e, gg > 0.0 ? vy - gg * t : 0.0, vh.y * e);
          } else {
            float f = drag > 0.0 ? (1.0 - exp(-drag * age)) / drag : age;
            pos = aP.xyz + aV.xyz * f;
            pos.y -= 0.5 * g * age * age;
            pos.y = max(0.04, pos.y);
            vel = aV.xyz * (drag > 0.0 ? exp(-drag * age) : 1.0); vel.y -= g * age;
          }
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          float sz = aC.w * max(0.01, 1.0 + aX.z * k), glow = 1.0;
          vec2 off = position.xy * sz;
          if (aB.z > 0.0) {
            // motion streak: stretched along its on-screen velocity, head at the true position, tail behind it
            vec3 vv = mat3(modelViewMatrix) * vel;
            vec2 sv = vv.xy - mv.xy * (vv.z / min(mv.z, -0.01));
            float sl = length(sv), L = min(sl * aB.z, sz * 9.0);
            vec2 d = sl > 1e-4 ? sv / sl : vec2(1.0, 0.0), n = vec2(-d.y, d.x);
            off = d * (position.x * (sz + L) - 0.5 * L) + n * position.y * sz * 0.75;
            glow = 0.55 + 0.45 * sz / (sz + L);
          }
          mv.xy += off;
          gl_Position = projectionMatrix * mv;
          vUv = uv; vSeed = aX.w;
          float fade = pow(1.0 - k, ${additive ? '1.35' : '1.15'}) * smoothstep(0.0, 0.06, k);
          vCol = vec4(aC.rgb * glow, fade * abs(aX.w > 100.0 ? (aX.w - 100.0) : 1.0));
        }`,
      fragmentShader: `
        varying vec2 vUv; varying vec4 vCol; varying float vSeed;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float d = dot(p, p);
          float a = exp(-d * ${additive ? '4.2' : '3.4'}) * vCol.a;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vCol.rgb, a);
        }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false, toneMapped: !additive,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  emit(x, y, z, vx, vy, vz, life, size, r, g, b, grav = 0, drag = 0, grow = 0, alpha = 1, floor = 0, bounce = 0, streak = 0, fric = 0.6) {
    const i = this.i; this.i = (i + 1) % this.n;
    if (this.i === 0) this.wrap = true;
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
    const o = i * 4, a = this.a;
    a.aP.array[o] = x; a.aP.array[o + 1] = y; a.aP.array[o + 2] = z; a.aP.array[o + 3] = TIME.value;
    a.aV.array[o] = vx; a.aV.array[o + 1] = vy; a.aV.array[o + 2] = vz; a.aV.array[o + 3] = Math.max(0.05, life);
    a.aC.array[o] = r; a.aC.array[o + 1] = g; a.aC.array[o + 2] = b; a.aC.array[o + 3] = size;
    a.aX.array[o] = grav; a.aX.array[o + 1] = drag; a.aX.array[o + 2] = grow; a.aX.array[o + 3] = alpha < 0.99 ? 100 + alpha : Math.random() * 6.28;
    a.aB.array[o] = floor; a.aB.array[o + 1] = bounce; a.aB.array[o + 2] = streak; a.aB.array[o + 3] = fric;
  }

  flush() {
    if (this.hi < this.lo) return;
    let lo = this.lo, hi = this.hi;
    if (this.wrap) { lo = 0; hi = this.n - 1; }
    for (const k in this.a) {
      const at = this.a[k];
      at.clearUpdateRanges();
      at.addUpdateRange(lo * 4, (hi - lo + 1) * 4);
      at.needsUpdate = true;
    }
    this.lo = this.n; this.hi = -1; this.wrap = false;
  }
}

// Instanced 3D physical tumbling debris chunks (512 live chunks = 1 draw call). Real ballistics: gravity, air drag, bounces with restitution
// and friction on the terrain under each chunk (floorAt), a puff of dust on hard impacts, rolling to a stop, toppling onto a flat face,
// then settling into the ground (it sinks, it never shrinks or pops).
const DUST = [0x8a7a5c, 0x7a6d55, 0x958a74];
// the 12 face normals of a dodecahedron (the icosahedron's vertices): a resting chunk lies on the one nearest the ground
const FACE_N = (() => { const p = (1 + Math.sqrt(5)) / 2, v = []; for (const a of [-1, 1]) for (const b of [-p, p]) v.push([0, a, b], [a, b, 0], [b, 0, a]); return v.map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; }); })();
class InstancedDebrisPool {
  constructor(n = 512) {
    this.n = n; this.i = 0;
    // a chipped low-poly rock rather than a perfect cube: reads as rubble, earth, stone, wood splinters alike once scaled per instance
    const geo = new THREE.DodecahedronGeometry(0.62, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.05, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.items = new Array(n);
    this._p = new THREE.Vector3();
    this._e = new THREE.Euler();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._c = new THREE.Color();
    this._ax = new THREE.Vector3();
    this._dn = new THREE.Vector3(0, -1, 0);
    this._qa = new THREE.Quaternion();
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.floorAt = null; this.onDust = null;
    for (let k = 0; k < n; k++) {
      this.items[k] = { alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, sx: 0, sy: 0, sz: 0, bsx: 0.1, bsy: 0.1, bsz: 0.1, age: 0, life: 1, rest: false,
        fl: 0, qx: 1e9, qz: 1e9, hh: 0.05, hits: 0, q0: new THREE.Quaternion(), q1: new THREE.Quaternion(), st: 0 };
      this.mesh.setMatrixAt(k, this._zero);
      this.mesh.setColorAt(k, this._c.setHex(0xffffff));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.dirtyColor = false;
    this.activeCount = 0;
  }

  emit(x, y, z, vx, vy, vz, sx, sy, sz, life, hexColor) {
    const k = this.i; this.i = (this.i + 1) % this.n;
    const it = this.items[k];
    if (!it.alive) this.activeCount++;
    it.alive = true; it.rest = false; it.age = 0; it.life = Math.max(0.8, life); it.hits = 0; it.st = 0; it.qx = 1e9;
    it.x = x; it.y = y; it.z = z; it.vx = vx; it.vy = vy; it.vz = vz;
    it.rx = Math.random() * 6; it.ry = Math.random() * 6; it.rz = Math.random() * 6;
    // small pieces spin fast, big ones lazily (angular speed ~ 1/size)
    const w = Math.min(16, 2.2 / Math.max(0.05, (sx + sy + sz) / 3));
    it.sx = (Math.random() - 0.5) * w; it.sy = (Math.random() - 0.5) * w; it.sz = (Math.random() - 0.5) * w;
    it.bsx = sx; it.bsy = sy; it.bsz = sz; it.hh = Math.min(sx, sy, sz) * 0.49;
    this._c.setHex(hexColor);
    this.mesh.setColorAt(k, this._c);
    this.dirtyColor = true;
  }

  step(dt, groundY = 0) {
    if (this.activeCount <= 0 || dt <= 0) return;
    const fa = this.floorAt; let any = false, dust = 0;
    const SINK = 0.9;
    for (let k = 0; k < this.n; k++) {
      const it = this.items[k];
      if (!it.alive) continue;
      any = true;
      it.age += dt;
      if (it.age >= it.life) {
        it.alive = false; this.activeCount--;
        this.mesh.setMatrixAt(k, this._zero);
        continue;
      }
      if (!it.rest) {
        const dr = Math.exp(-0.35 * dt);
        it.vy -= 18 * dt; it.vx *= dr; it.vz *= dr;
        it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt;
        it.rx += it.sx * dt; it.ry += it.sy * dt; it.rz += it.sz * dt;
        if (!fa) it.fl = groundY; else if (Math.abs(it.x - it.qx) + Math.abs(it.z - it.qz) > 0.25) { it.fl = fa(it.x, it.z); it.qx = it.x; it.qz = it.z; }
        const fl = it.fl + it.hh;
        if (it.y < fl) {
          const imp = -it.vy;
          it.y = fl; it.vy = imp * 0.34; it.vx *= 0.6; it.vz *= 0.6;
          it.sx *= 0.55; it.sy *= 0.55; it.sz *= 0.55; it.hits++;
          if (imp > 3.2 && it.hits === 1 && dust < 6 && this.onDust) { dust++; this.onDust(it.x, it.fl, it.z, Math.min(1.5, imp * 0.08 + (it.bsx + it.bsz) * 1.2), DUST[k % 3]); }
          if (it.vy < 0.9) {
            // lies down: topple onto the face nearest the ground, then slide/roll to a stop
            it.rest = true; it.vy = 0; it.st = 0;
            this._e.set(it.rx, it.ry, it.rz); it.q0.setFromEuler(this._e);
            let best = 0, by = 2;
            for (let a = 0; a < 12; a++) { const n = FACE_N[a]; this._ax.set(n[0], n[1], n[2]).applyQuaternion(it.q0); if (this._ax.y < by) { by = this._ax.y; best = a; } }
            const n = FACE_N[best]; this._ax.set(n[0], n[1], n[2]).applyQuaternion(it.q0);
            this._qa.setFromUnitVectors(this._ax, this._dn); it.q1.copy(this._qa).multiply(it.q0);
            it.hh = 0.49 / Math.hypot(n[0] / it.bsx, n[1] / it.bsy, n[2] / it.bsz);
          }
        }
      }
      let y = it.y;
      if (it.rest) {
        it.st += dt;
        const f = Math.exp(-7 * dt); it.vx *= f; it.vz *= f; it.x += it.vx * dt; it.z += it.vz * dt;
        const u = Math.min(1, it.st / 0.14), e = u * u * (3 - 2 * u);
        this._q.slerpQuaternions(it.q0, it.q1, e);
        y = it.y + (it.fl + it.hh - it.y) * e;
        if (u >= 1) it.y = y;
        // settle into the ground over the last stretch of life
        const left = it.life - it.age;
        if (left < SINK) { const s = 1 - left / SINK; y -= s * s * (it.hh * 2.4 + 0.02); }
      } else {
        this._e.set(it.rx, it.ry, it.rz); this._q.setFromEuler(this._e);
        const left = it.life - it.age;
        if (left < 0.4) y -= (1 - left / 0.4) * it.hh * 2;
      }
      this._p.set(it.x, y, it.z);
      this._s.set(it.bsx, it.bsy, it.bsz);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(k, this._m);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
    if (this.dirtyColor && this.mesh.instanceColor) { this.mesh.instanceColor.needsUpdate = true; this.dirtyColor = false; }
  }
}

// Soft ground waves (128 live = 1 draw call): a flat additive decal on the ground whose light is a gaussian band rushing outward,
// feathered on both its inner and outer side, broken up by drifting noise, over a faint radial glow at the middle that dies first.
// No edge is ever drawn: every term falls off smoothly and the quad is several sigmas wider than the band.
class GroundWavePool {
  constructor(n) {
    this.n = n; this.i = 0; this.dirty = false;
    const q = new THREE.PlaneGeometry(2, 2); q.rotateX(-Math.PI / 2);
    const g = new THREE.InstancedBufferGeometry();
    g.index = q.index; g.setAttribute('position', q.attributes.position); g.instanceCount = n;
    this.a = {};
    for (const k of ['aW', 'aR', 'aC']) { const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); at.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, at); this.a[k] = at; }
    for (let i = 0; i < n; i++) { this.a.aW.array[i * 4 + 3] = -1e6; this.a.aR.array[i * 4 + 1] = 1; }
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: TIME },
      vertexShader: `
        attribute vec4 aW; attribute vec4 aR; attribute vec4 aC; uniform float uTime;
        varying vec2 vL; varying float vK; varying vec4 vCol; varying float vFrom; varying float vSeed;
        void main() {
          float k = (uTime - aW.w) / aR.y;
          if (k < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vL = position.xz * 1.45; vK = k; vCol = aC; vFrom = aR.z; vSeed = aR.w;
          vec3 p = aW.xyz + vec3(position.x, 0.0, position.z) * aR.x * 1.45;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        varying vec2 vL; varying float vK; varying vec4 vCol; varying float vFrom; varying float vSeed;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float nz(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          float d = length(vL), k = vK;
          float rc = mix(vFrom, 1.0, 1.0 - pow(1.0 - k, 3.0));
          float w = 0.26 + 0.3 * k;
          vec2 dir = d > 1e-4 ? vL / d : vec2(1.0, 0.0);
          float n = nz(dir * 2.3 + vSeed + vec2(d * 2.2 - k * 1.5)) * 0.6 + nz(dir * 5.1 - vSeed + vec2(d * 4.0)) * 0.4;
          float band = exp(-pow((d - rc) / w, 2.0)) * (0.35 + 0.65 * n);
          float core = exp(-pow(d / max(0.2, rc * 0.75), 2.0)) * 0.22 * (1.0 - k) * (1.0 - k);
          float a = (band + core) * pow(1.0 - k, 1.5) * smoothstep(0.0, 0.07, k) * smoothstep(1.45, 1.05, d) * vCol.a;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vCol.rgb * a, 1.0);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }
  emit(x, y, z, r, life, from, cr, cg, cb, alpha) {
    const i = this.i, o = i * 4, a = this.a; this.i = (i + 1) % this.n;
    a.aW.array.set([x, y, z, TIME.value], o); a.aR.array.set([r, Math.max(0.05, life), from, Math.random() * 40], o); a.aC.array.set([cr, cg, cb, alpha], o);
    this.dirty = true;
  }
  flush() { if (!this.dirty) return; for (const k in this.a) this.a[k].needsUpdate = true; this.dirty = false; }
}

export const createGpuFx = (scene) => {
  const add = new GpuBillboardPool(10000, true, 6);
  const matte = new GpuBillboardPool(4000, false, 5);
  const chunks = new InstancedDebrisPool(512);
  const waves = new GroundWavePool(128);
  scene.add(add.mesh, matte.mesh, chunks.mesh, waves.mesh);
  const tmpC = new THREE.Color();
  chunks.onDust = (x, y, z, s, col) => {
    tmpC.set(col);
    for (let i = 0; i < 2; i++) { const a = Math.random() * 6.283; matte.emit(x, y + 0.06, z, Math.cos(a) * s * 1.2, 0.35 + Math.random() * 0.3, Math.sin(a) * s * 1.2, 0.7 + Math.random() * 0.4, 0.16 + s * 0.18, tmpC.r, tmpC.g, tmpC.b, -0.3, 3, 2.2, 0.38); }
  };

  const tick = (dt, groundY = 0, floorAt = null) => {
    TIME.value += dt;
    add.flush();
    matte.flush();
    waves.flush();
    chunks.floorAt = floorAt;
    chunks.step(dt, groundY);
  };

  return {
    add, matte, chunks, tick,
    // floor/bounce/streak/fric (optional): a physical spark that streaks along its velocity and bounces on the floor height
    emitGlow(x, y, z, vx, vy, vz, life, size, color, mult, grav, drag, grow, floor = 0, bounce = 0, streak = 0, fric = 0.6) {
      tmpC.set(color).multiplyScalar(mult);
      add.emit(x, y, z, vx, vy, vz, life, size, tmpC.r, tmpC.g, tmpC.b, grav, drag, grow, 1, floor, bounce, streak, fric);
    },
    emitMatte(x, y, z, vx, vy, vz, life, size, color, grav, drag, grow, alpha) {
      tmpC.set(color);
      matte.emit(x, y, z, vx, vy, vz, life, size, tmpC.r, tmpC.g, tmpC.b, grav, drag, grow, alpha);
    },
    emitDebris(x, y, z, vx, vy, vz, sx, sy, sz, life, hexColor) {
      chunks.emit(x, y, z, vx, vy, vz, sx, sy, sz, life, hexColor);
    },
    // a soft light wave on the ground: radius r reached at the end of life, starting from from * r
    emitWave(x, y, z, r, life, color, mult = 1, from = 0.1, alpha = 1) {
      tmpC.set(color).multiplyScalar(mult);
      waves.emit(x, y, z, r, life, from, tmpC.r, tmpC.g, tmpC.b, alpha);
    },
  };
};
// Reusable InstancedMesh prop/projectile pool: 1 draw call per unique model (arrows, daggers, cannonballs, XP gems, etc.)
const keepGeoAttrs = (g) => {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.index) { const n = g.attributes.position.count, ix = new Uint32Array(n); for (let i = 0; i < n; i++) ix[i] = i; g.setIndex(new THREE.BufferAttribute(ix, 1)); }
  return g;
};
export const createModelPool = (parent, templateObj, cap = 256, { baseScale = 1, rotX = 0, applyFog = null } = {}) => {
  templateObj.updateMatrixWorld(true);
  const byMat = new Map();
  const invRoot = templateObj.matrixWorld.clone().invert();
  const pre = new THREE.Matrix4().makeRotationX(rotX).scale(new THREE.Vector3(baseScale, baseScale, baseScale));
  templateObj.traverse((m) => {
    if (!m.isMesh) return;
    const g = keepGeoAttrs(m.geometry.clone());
    g.applyMatrix4(invRoot.clone().multiply(m.matrixWorld));
    g.applyMatrix4(pre);
    if (!byMat.has(m.material)) byMat.set(m.material, []);
    byMat.get(m.material).push(g);
  });
  const zero = new THREE.Matrix4().makeScale(0, 0, 0), tmpM = new THREE.Matrix4();
  const meshes = [...byMat].map(([mat, geos]) => {
    const m2 = applyFog ? applyFog(mat.clone()) : mat.clone();
    const im = new THREE.InstancedMesh(mergeGeometries(geos, false), m2, cap);
    im.count = 0;
    im.frustumCulled = false; im.castShadow = false; im.receiveShadow = false;
    im.userData.keepInWorld = true;
    parent.add(im);
    return im;
  });
  const handles = [];
  const _p = new THREE.Vector3(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _la = new THREE.Matrix4(), _t = new THREE.Vector3(), _u = new THREE.Vector3(0, 1, 0);
  let dirty = false;

  const alloc = () => {
    for (const im of meshes) if (!im.parent) parent.add(im);
    if (handles.length >= cap) return null;
    const slot = handles.length;
    const h = {
      slot, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sc: 1, vis: true, alive: true,
      setPosRot(x, y, z, rx, ry, rz, sc = h.sc) {
        if (!h.alive) return;
        h.x = x; h.y = y; h.z = z; h.rx = rx; h.ry = ry; h.rz = rz; h.sc = sc;
        if (!h.vis) return;
        _p.set(x, y, z); _e.set(rx, ry, rz); _q.setFromEuler(_e); _s.setScalar(sc); _m.compose(_p, _q, _s);
        for (const im of meshes) im.setMatrixAt(h.slot, _m);
        dirty = true;
      },
      setAim(x, y, z, tx, ty, tz, sc = h.sc, spinZ = 0) {
        if (!h.alive) return;
        h.x = x; h.y = y; h.z = z; h.sc = sc;
        if (!h.vis) return;
        _p.set(x, y, z); _t.set(tx, ty, tz);
        _la.lookAt(_t, _p, _u);
        _q.setFromRotationMatrix(_la);
        if (spinZ) { const sq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), spinZ); _q.multiply(sq); }
        _s.setScalar(sc); _m.compose(_p, _q, _s);
        for (const im of meshes) im.setMatrixAt(h.slot, _m);
        dirty = true;
      },
      setVisible(v) {
        if (!h.alive || h.vis === !!v) return;
        h.vis = !!v;
        if (!h.vis) { for (const im of meshes) im.setMatrixAt(h.slot, zero); dirty = true; }
        else h.setPosRot(h.x, h.y, h.z, h.rx, h.ry, h.rz, h.sc);
      },
      release() {
        if (!h.alive) return;
        h.alive = false; h.vis = false;
        const idx = h.slot, lastIdx = handles.length - 1;
        if (idx !== lastIdx) {
          const moved = handles[lastIdx];
          handles[idx] = moved;
          moved.slot = idx;
          for (const im of meshes) { im.getMatrixAt(lastIdx, tmpM); im.setMatrixAt(idx, tmpM); }
        }
        handles.pop();
        for (const im of meshes) im.count = handles.length;
        dirty = true;
      },
    };
    handles.push(h);
    for (const im of meshes) { im.setMatrixAt(slot, zero); im.count = handles.length; }
    dirty = true;
    return h;
  };
  const flush = () => { if (!dirty) return; for (const im of meshes) im.instanceMatrix.needsUpdate = true; dirty = false; };
  return { alloc, flush, meshes, handles };
};
