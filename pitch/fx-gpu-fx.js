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
    for (const k of ['aP', 'aV', 'aC', 'aX']) {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      at.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, at);
      this.a[k] = at;
    }
    for (let i = 0; i < n; i++) { this.a.aP.array[i * 4 + 3] = -1e6; this.a.aV.array[i * 4 + 3] = 1; }
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: TIME },
      vertexShader: `
        attribute vec4 aP; attribute vec4 aV; attribute vec4 aC; attribute vec4 aX;
        uniform float uTime; varying vec2 vUv; varying vec4 vCol; varying float vSeed;
        void main() {
          float age = uTime - aP.w; float k = age / aV.w;
          if (age < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float drag = aX.y;
          float f = drag > 0.0 ? (1.0 - exp(-drag * age)) / drag : age;
          vec3 pos = aP.xyz + aV.xyz * f;
          pos.y -= 0.5 * aX.x * age * age;
          pos.y = max(0.04, pos.y);
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          float sz = aC.w * max(0.01, 1.0 + aX.z * k);
          mv.xy += position.xy * sz;
          gl_Position = projectionMatrix * mv;
          vUv = uv; vSeed = aX.w;
          float fade = pow(1.0 - k, ${additive ? '1.35' : '1.15'}) * smoothstep(0.0, 0.06, k);
          vCol = vec4(aC.rgb, fade * abs(aX.w > 100.0 ? (aX.w - 100.0) : 1.0));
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

  emit(x, y, z, vx, vy, vz, life, size, r, g, b, grav = 0, drag = 0, grow = 0, alpha = 1) {
    const i = this.i; this.i = (i + 1) % this.n;
    if (this.i === 0) this.wrap = true;
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
    const o = i * 4, a = this.a;
    a.aP.array[o] = x; a.aP.array[o + 1] = y; a.aP.array[o + 2] = z; a.aP.array[o + 3] = TIME.value;
    a.aV.array[o] = vx; a.aV.array[o + 1] = vy; a.aV.array[o + 2] = vz; a.aV.array[o + 3] = Math.max(0.05, life);
    a.aC.array[o] = r; a.aC.array[o + 1] = g; a.aC.array[o + 2] = b; a.aC.array[o + 3] = size;
    a.aX.array[o] = grav; a.aX.array[o + 1] = drag; a.aX.array[o + 2] = grow; a.aX.array[o + 3] = alpha < 0.99 ? 100 + alpha : Math.random() * 6.28;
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

// Instanced 3D physical tumbling debris chunks (512 live chunks = 1 draw call, zero shadows overhead, real bounce physics)
class InstancedDebrisPool {
  constructor(n = 512) {
    this.n = n; this.i = 0;
    const geo = new THREE.BoxGeometry(1, 1, 1);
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
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let k = 0; k < n; k++) {
      this.items[k] = { alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, sx: 0, sy: 0, sz: 0, bsx: 0.1, bsy: 0.1, bsz: 0.1, age: 0, life: 1, rest: false };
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
    it.alive = true; it.rest = false; it.age = 0; it.life = life;
    it.x = x; it.y = y; it.z = z; it.vx = vx; it.vy = vy; it.vz = vz;
    it.rx = Math.random() * 6; it.ry = Math.random() * 6; it.rz = Math.random() * 6;
    it.sx = (Math.random() - 0.5) * 16; it.sy = (Math.random() - 0.5) * 16; it.sz = (Math.random() - 0.5) * 16;
    it.bsx = sx; it.bsy = sy; it.bsz = sz;
    this._c.setHex(hexColor);
    this.mesh.setColorAt(k, this._c);
    this.dirtyColor = true;
  }

  step(dt, groundY = 0) {
    if (this.activeCount <= 0) return;
    let any = false;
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
        it.vy -= 18 * dt;
        it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt;
        it.rx += it.sx * dt; it.ry += it.sy * dt; it.rz += it.sz * dt;
        const fl = groundY + it.bsy * 0.5;
        if (it.y < fl) {
          it.y = fl; it.vy *= -0.36; it.vx *= 0.62; it.vz *= 0.62;
          it.sx *= 0.6; it.sy *= 0.6; it.sz *= 0.6;
          if (Math.abs(it.vy) < 0.8) { it.rest = true; it.vx = it.vy = it.vz = 0; }
        }
      }
      const fade = it.age > it.life - 0.6 ? Math.max(0.01, (it.life - it.age) / 0.6) : 1;
      this._p.set(it.x, it.y, it.z);
      this._e.set(it.rx, it.ry, it.rz);
      this._q.setFromEuler(this._e);
      this._s.set(it.bsx * fade, it.bsy * fade, it.bsz * fade);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(k, this._m);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
    if (this.dirtyColor && this.mesh.instanceColor) { this.mesh.instanceColor.needsUpdate = true; this.dirtyColor = false; }
  }
}

export const createGpuFx = (scene) => {
  const add = new GpuBillboardPool(10000, true, 6);
  const matte = new GpuBillboardPool(4000, false, 5);
  const chunks = new InstancedDebrisPool(512);
  scene.add(add.mesh, matte.mesh, chunks.mesh);
  const tmpC = new THREE.Color();

  const tick = (dt, groundY = 0) => {
    TIME.value += dt;
    add.flush();
    matte.flush();
    chunks.step(dt, groundY);
  };

  return {
    add, matte, chunks, tick,
    emitGlow(x, y, z, vx, vy, vz, life, size, color, mult, grav, drag, grow) {
      tmpC.set(color).multiplyScalar(mult);
      add.emit(x, y, z, vx, vy, vz, life, size, tmpC.r, tmpC.g, tmpC.b, grav, drag, grow, 1);
    },
    emitMatte(x, y, z, vx, vy, vz, life, size, color, grav, drag, grow, alpha) {
      tmpC.set(color);
      matte.emit(x, y, z, vx, vy, vz, life, size, tmpC.r, tmpC.g, tmpC.b, grav, drag, grow, alpha);
    },
    emitDebris(x, y, z, vx, vy, vz, sx, sy, sz, life, hexColor) {
      chunks.emit(x, y, z, vx, vy, vz, sx, sy, sz, life, hexColor);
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
