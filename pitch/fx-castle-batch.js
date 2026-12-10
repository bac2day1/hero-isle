// Data-driven Instanced Castle & Tower Renderer for Hero Isle.
// Any finished building, tower, wall segment, bastion pillar, or rotating cannon turret in fx-build.js
// is batched into one InstancedMesh per unique .gltf model (with live Fog-of-War!).
// Adding new towers or walls to TYPES in fx-build.js automatically renders through this engine with zero extra wiring.
import { THREE, inst } from './fx-core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const keepAttrs = (g) => {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.index) {
    const n = g.attributes.position.count, ix = new Uint32Array(n);
    for (let i = 0; i < n; i++) ix[i] = i;
    g.setIndex(new THREE.BufferAttribute(ix, 1));
  }
  return g;
};

const extractLayers = async (file, turretName) => {
  const o = await inst(file);
  o.updateMatrixWorld(true);
  const tn = turretName ? o.getObjectByName(turretName) : null;
  const collect = (root, stop) => {
    const out = [];
    const walk = (n) => {
      if (n === stop) return;
      if (n.isMesh) out.push(n);
      for (const ch of n.children) walk(ch);
    };
    walk(root);
    return out;
  };
  const relTo = (frame, n) => frame.matrixWorld.clone().invert().multiply(n.matrixWorld);
  const buildParts = (meshes, frame) => {
    const byMat = new Map();
    for (const m of meshes) {
      const g = keepAttrs(m.geometry.clone());
      g.applyMatrix4(relTo(frame, m));
      const k = `${m.material.map?.source?.uuid || m.material.map?.uuid || 'nomap'}|${m.material.color?.getHex?.() ?? 0}`;
      if (!byMat.has(k)) byMat.set(k, { mat: m.material, geos: [] });
      byMat.get(k).geos.push(g);
    }
    return [...byMat.values()].map(({ mat, geos }) => ({ geo: mergeGeometries(geos, false), mat }));
  };
  return {
    base: buildParts(collect(o, tn), o),
    turret: tn ? buildParts(collect(tn, null), tn) : [],
    turretLocal: tn ? relTo(o, tn) : null,
  };
};

class CastlePool {
  constructor(parent, extracted, cap, applyFog, castShadow = true) {
    this.cap = cap;
    this.turretLocal = extracted.turretLocal;
    this.handles = [];
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._y = new THREE.Vector3(0, 1, 0);
    this._m = new THREE.Matrix4();
    this._tm = new THREE.Matrix4();
    this._tq = new THREE.Quaternion();
    this._tr = new THREE.Matrix4();
    this._tmpM = new THREE.Matrix4();
    this._c = new THREE.Color();
    this.dirtyBase = false;
    this.dirtyTurret = false;
    this.dirtyColor = false;

    const mkMeshes = (parts, cast) => parts.map((p) => {
      const mat = applyFog ? applyFog(p.mat.clone()) : p.mat.clone();
      const im = new THREE.InstancedMesh(p.geo, mat, cap);
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = cast;
      im.receiveShadow = true;
      im.userData.keepInWorld = true;
      for (let i = 0; i < cap; i++) im.setColorAt(i, this._c.setHex(0xffffff));
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      parent.add(im);
      return im;
    });
    this.parent = parent;
    this.baseMeshes = mkMeshes(extracted.base, castShadow);
    this.turretMeshes = mkMeshes(extracted.turret, false);
  }

  ensureAttached() {
    for (const im of this.baseMeshes) if (!im.parent) this.parent.add(im);
    for (const im of this.turretMeshes) if (!im.parent) this.parent.add(im);
  }

  add(x, y, z, ry, sx, sy, sz) {
    this.ensureAttached();
    if (this.handles.length >= this.cap) return null;
    const slot = this.handles.length;
    const pool = this;
    const h = {
      slot, x, y, z, ry, sx, sy, sz, tyaw: 0, alive: true,
      setTransform(nx, ny, nz, nry, nsx, nsy, nsz) {
        if (!h.alive) return;
        h.x = nx; h.y = ny; h.z = nz; h.ry = nry; h.sx = nsx; h.sy = nsy; h.sz = nsz;
        pool._p.set(nx, ny, nz);
        pool._q.setFromAxisAngle(pool._y, nry);
        pool._s.set(nsx, nsy, nsz);
        pool._m.compose(pool._p, pool._q, pool._s);
        for (const im of pool.baseMeshes) im.setMatrixAt(h.slot, pool._m);
        pool.dirtyBase = true;
        if (pool.turretMeshes.length) h.setTurretYaw(h.tyaw);
      },
      setTurretYaw(yaw) {
        if (!h.alive) return;
        h.tyaw = yaw;
        if (!pool.turretMeshes.length || !pool.turretLocal) return;
        pool._p.set(h.x, h.y, h.z);
        pool._q.setFromAxisAngle(pool._y, h.ry);
        pool._s.set(h.sx, h.sy, h.sz);
        pool._m.compose(pool._p, pool._q, pool._s);
        pool._tq.setFromAxisAngle(pool._y, yaw);
        pool._tr.makeRotationFromQuaternion(pool._tq);
        pool._tm.multiplyMatrices(pool._m, pool.turretLocal).multiply(pool._tr);
        for (const im of pool.turretMeshes) im.setMatrixAt(h.slot, pool._tm);
        pool.dirtyTurret = true;
      },
      setTint(r, g, b) {
        if (!h.alive) return;
        pool._c.setRGB(r, g, b);
        for (const im of pool.baseMeshes) im.setColorAt(h.slot, pool._c);
        for (const im of pool.turretMeshes) im.setColorAt(h.slot, pool._c);
        pool.dirtyColor = true;
      },
      remove() {
        if (!h.alive) return;
        h.alive = false;
        const idx = h.slot, lastIdx = pool.handles.length - 1;
        if (idx !== lastIdx) {
          const moved = pool.handles[lastIdx];
          pool.handles[idx] = moved;
          moved.slot = idx;
          for (const im of pool.baseMeshes) { im.getMatrixAt(lastIdx, pool._tmpM); im.setMatrixAt(idx, pool._tmpM); if (im.instanceColor) { im.getColorAt(lastIdx, pool._c); im.setColorAt(idx, pool._c); } }
          for (const im of pool.turretMeshes) { im.getMatrixAt(lastIdx, pool._tmpM); im.setMatrixAt(idx, pool._tmpM); if (im.instanceColor) { im.getColorAt(lastIdx, pool._c); im.setColorAt(idx, pool._c); } }
          pool.dirtyColor = true;
        }
        pool.handles.pop();
        const cnt = pool.handles.length;
        for (const im of pool.baseMeshes) im.count = cnt;
        for (const im of pool.turretMeshes) im.count = cnt;
        pool.dirtyBase = true;
        if (pool.turretMeshes.length) pool.dirtyTurret = true;
      },
    };
    this.handles.push(h);
    const cnt = this.handles.length;
    for (const im of this.baseMeshes) im.count = cnt;
    for (const im of this.turretMeshes) im.count = cnt;
    h.setTransform(x, y, z, ry, sx, sy, sz);
    return h;
  }

  flush() {
    if (this.dirtyBase) { for (const im of this.baseMeshes) im.instanceMatrix.needsUpdate = true; this.dirtyBase = false; }
    if (this.dirtyTurret) { for (const im of this.turretMeshes) im.instanceMatrix.needsUpdate = true; this.dirtyTurret = false; }
    if (this.dirtyColor) {
      for (const im of this.baseMeshes) if (im.instanceColor) im.instanceColor.needsUpdate = true;
      for (const im of this.turretMeshes) if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.dirtyColor = false;
    }
  }
}

export const createCastleBatcher = (parent, applyFog) => {
  const pools = new Map();
  const loading = new Map();

  const ensure = async (file, { cap = 200, turretName = null, castShadow = true } = {}) => {
    const key = file + '|' + (turretName || '');
    if (pools.has(key)) return pools.get(key);
    if (!loading.has(key)) {
      loading.set(key, extractLayers(file, turretName).then((ex) => {
        const pool = new CastlePool(parent, ex, cap, applyFog, castShadow);
        pools.set(key, pool);
        return pool;
      }));
    }
    return loading.get(key);
  };

  const add = async (file, x, y, z, ry, sx, sy, sz, opts = {}) => {
    const pool = await ensure(file, opts);
    return pool.add(x, y, z, ry, sx, sy, sz);
  };

  const flush = () => {
    for (const p of pools.values()) p.flush();
  };

  return { ensure, add, flush, pools };
};
