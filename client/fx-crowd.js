// Data-driven GPU Baked-Animation Crowd Engine for Hero Isle.
// Any mob entry in MOB (current or future) automatically bakes its KayKit animations + held gear into a vertex texture once,
// then renders up to hundreds of animated instances of that mob in 1-2 draw calls with live Fog-of-War, tinting, slow-blue & hit-flash!
import { THREE, char, equip, clips } from './fx-core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const FPS = 20;
const TIME = { value: 0 };
const STD_CLIPS = ['Idle_A', 'Walking_A', 'Running_A', 'Hit_A', 'Death_A', 'Spawn_Ground'];

// Key materials by actual texture/appearance (char() clones materials per part, so object identity never matches!)
const matKey = (m) => `${m.map?.source?.uuid || m.map?.uuid || 'nomap'}|${m.color?.getHex?.() ?? 0}|${m.transparent ? 1 : 0}`;

// Fuses multiple SkinnedMeshes that share a texture/material appearance into ONE SkinnedMesh (also reusable for Heroes!).
export const fuseSkinned = (c) => {
  const byMat = new Map();
  c.body.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const k = matKey(o.material);
    if (!byMat.has(k)) byMat.set(k, { mat: o.material, parts: [] });
    byMat.get(k).parts.push(o);
  });
  const fusedMeshes = [], origParts = [];
  for (const { mat, parts } of byMat.values()) {
    if (parts.length < 2) { fusedMeshes.push(parts[0]); continue; }
    const ref = parts[0], bones = ref.skeleton.bones;
    const geos = parts.map((m) => {
      const g = m.geometry.clone(), map = m.skeleton.bones.map((b) => bones.indexOf(b)), si = g.attributes.skinIndex;
      for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) { const v = map[si.getComponent(i, k)]; si.setComponent(i, k, v < 0 ? 0 : v); }
      return g;
    });
    const merged = mergeGeometries(geos, false);
    if (!merged) { fusedMeshes.push(...parts); continue; }
    const mesh = new THREE.SkinnedMesh(merged, mat);
    mesh.bind(ref.skeleton, ref.bindMatrix);
    mesh.castShadow = true; mesh.receiveShadow = ref.receiveShadow; mesh.frustumCulled = false; mesh.userData.charMesh = !!ref.userData.charMesh;
    ref.parent.add(mesh);
    for (const p of parts) { p.visible = false; origParts.push(p); }
    fusedMeshes.push(mesh);
  }
  c.fusedMeshes = fusedMeshes;
  c.origParts = origParts;
  return fusedMeshes;
};

const keepAttrs = (g) => {
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.index) {
    const n = g.attributes.position.count, ix = new Uint32Array(n);
    for (let i = 0; i < n; i++) ix[i] = i;
    g.setIndex(new THREE.BufferAttribute(ix, 1));
  }
  return g;
};

const VERT_HEAD = `
attribute vec4 aAnim;
attribute vec4 aTint;
varying vec4 vTint;
varying vec3 vFw;
uniform highp sampler2D uVat;
uniform float uTime;
`;

const VERT_BODY = `
  vec3 transformed;
  {
    float len = abs(aAnim.y);
    bool lp = aAnim.y > 0.0;
    float f = lp ? (uTime * aAnim.w + aAnim.z) * ${FPS}.0 : (uTime - aAnim.z) * aAnim.w * ${FPS}.0;
    f = lp ? mod(f, max(1.0, len)) : clamp(f, 0.0, max(0.0, len - 1.0));
    float f0 = floor(f);
    float f1 = lp ? mod(f0 + 1.0, max(1.0, len)) : min(f0 + 1.0, max(0.0, len - 1.0));
    vec3 pa = texelFetch(uVat, ivec2(gl_VertexID, int(aAnim.x + f0)), 0).xyz;
    vec3 pb = texelFetch(uVat, ivec2(gl_VertexID, int(aAnim.x + f1)), 0).xyz;
    transformed = mix(pa, pb, f - f0);
    vTint = aTint;
  }
`;

const patchVatMaterial = (srcMat, tex, fogUni) => {
  const mat = srcMat.clone();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uVat = { value: tex };
    sh.uniforms.uTime = TIME;
    if (fogUni) Object.assign(sh.uniforms, fogUni);
    sh.vertexShader = VERT_HEAD + sh.vertexShader
      .replace('#include <begin_vertex>', VERT_BODY)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 fwp = instanceMatrix * vec4(transformed, 1.0);
        vFw = (modelMatrix * fwp).xyz;`);
    const fogFrag = fogUni ? `
      if ( fogOn > 0.5 ) {
        vec2 fm = texture2D( fogTex, ( vFw.xz - fogO ) / fogS ).rg;
        float seen = fm.r, expl = max( fm.g, fm.r );
        float lum = dot( outgoingLight, vec3( 0.3, 0.59, 0.11 ) );
        vec3 memory = mix( vec3( lum ), outgoingLight, 0.4 ) * vec3( 0.42, 0.5, 0.68 );
        vec3 lit = mix( memory, outgoingLight * vec3( 0.62, 0.92, 0.8 ), smoothstep( 0.0, 1.0, seen ) );
        lit = mix( vec3( 0.012, 0.02, 0.04 ), lit, smoothstep( 0.0, 0.7, expl ) );
        outgoingLight = lit;
      }` : '';
    sh.fragmentShader = `varying vec4 vTint; varying vec3 vFw; ${fogUni ? 'uniform sampler2D fogTex; uniform vec2 fogO; uniform float fogS; uniform float fogOn;' : ''}\n` +
      sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vTint.rgb;')
        .replace('#include <opaque_fragment>', `
          float hiFade = clamp(-vTint.a, 0.0, 1.0);
          if (hiFade > 0.002) {
            vec2 fp = mod(floor(gl_FragCoord.xy), 4.0);
            float b = mod(fp.x + fp.y, 2.0) * 8.0 + mod(fp.y, 2.0) * 4.0 + mod(floor(fp.x * 0.5) + floor(fp.y * 0.5), 2.0) * 2.0 + floor(fp.y * 0.5);
            if (hiFade >= (b + 0.5) / 16.0) discard;
          }
          outgoingLight += vec3(1.15, 0.92, 0.65) * max(0.0, vTint.a);
          outgoingLight *= mix(1.0, 0.48, hiFade);
          ${fogFrag}
          #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'hi_vat_fow_v2';
  mat.needsUpdate = true;
  return mat;
};

// Bake any character + arbitrary gear list across a set of clip names into compact Float32 vertex animation textures.
const bakeAsset = async (file, h, gear, clipNames) => {
  const c = await char(file, h);
  c.mixer.sleep = true;
  c.wrap.position.set(0, 0, 0);
  c.wrap.rotation.set(0, 0, 0);
  for (const [gf, slot, opt] of (gear || [])) await equip(c, gf, slot, opt);
  fuseSkinned(c);

  const skinned = [];
  if (c.fusedMeshes && c.fusedMeshes.length) skinned.push(...c.fusedMeshes);
  else c.body.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });

  const rigidByMat = new Map();
  c.body.traverse((o) => {
    if (o.isMesh && !o.isSkinnedMesh) {
      const k = matKey(o.material);
      if (!rigidByMat.has(k)) rigidByMat.set(k, { mat: o.material, meshes: [] });
      rigidByMat.get(k).meshes.push(o);
    }
  });
  const rigidGroups = [...rigidByMat.values()].map((rg) => {
    let off = 0;
    rg.meshes.forEach((m) => { m.userData._off = off; off += m.geometry.attributes.position.count; });
    rg.V = off;
    return rg;
  });

  // Resolve available clips safely (deduplicated)
  const wanted = [];
  const seenClip = new Set();
  for (const raw of clipNames) {
    if (!raw || seenClip.has(raw)) continue;
    const clip = clips[raw] || (raw === 'Death_A' ? (clips.Skeletons_Death || clips.Death_B) : null);
    if (!clip) continue;
    seenClip.add(raw);
    const loop = raw === 'Idle_A' || raw === 'Walking_A' || raw === 'Running_A';
    wanted.push({ name: raw, clip, loop, F: Math.max(2, Math.round(clip.duration * FPS)) });
  }
  const totalRows = wanted.reduce((s, r) => s + r.F, 0);
  const skinData = skinned.map((m) => new Float32Array(m.geometry.attributes.position.count * totalRows * 4));
  const rigidData = rigidGroups.map((rg) => new Float32Array(rg.V * totalRows * 4));

  const mx = new THREE.AnimationMixer(c.body), v = new THREE.Vector3();
  let row = 0;
  for (const r of wanted) {
    r.start = row;
    const act = mx.clipAction(r.clip);
    // Non-looping clips (Death_A, Hit_A, Spawn_Ground, attacks) MUST clamp at their final pose
    // instead of Three.js's default LoopRepeat, which otherwise wraps t = duration back to frame 0 (standing upright!).
    act.setLoop(r.loop ? THREE.LoopRepeat : THREE.LoopOnce, r.loop ? Infinity : 1);
    act.clampWhenFinished = !r.loop;
    const endT = Math.max(0, r.clip.duration - 1e-4);
    for (let f = 0; f < r.F; f++) {
      act.reset(); act.play();
      mx.setTime(r.loop ? (f / r.F) * r.clip.duration : Math.min(endT, (f / Math.max(1, r.F - 1)) * r.clip.duration));
      c.wrap.updateMatrixWorld(true);
      skinned.forEach((sm, si) => {
        sm.skeleton.update();
        const cnt = sm.geometry.attributes.position.count, buf = skinData[si];
        for (let i = 0; i < cnt; i++) {
          sm.getVertexPosition(i, v).applyMatrix4(sm.matrixWorld);
          const o = (row * cnt + i) * 4;
          buf[o] = v.x; buf[o + 1] = v.y; buf[o + 2] = v.z; buf[o + 3] = 1;
        }
      });
      rigidGroups.forEach((rg, gi) => {
        const buf = rigidData[gi];
        rg.meshes.forEach((m) => {
          const pa = m.geometry.attributes.position;
          for (let i = 0; i < pa.count; i++) {
            v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld);
            const o = (row * rg.V + m.userData._off + i) * 4;
            buf[o] = v.x; buf[o + 1] = v.y; buf[o + 2] = v.z; buf[o + 3] = 1;
          }
        });
      });
      row++;
    }
    act.stop();
  }
  mx.stopAllAction();

  const mkTex = (data, W) => {
    const t = new THREE.DataTexture(data, W, totalRows, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };
  const parts = [];
  skinned.forEach((sm, si) => parts.push({ geo: keepAttrs(sm.geometry.clone()), mat: sm.material, tex: mkTex(skinData[si], sm.geometry.attributes.position.count) }));
  rigidGroups.forEach((rg, gi) => {
    const geos = rg.meshes.map((m) => keepAttrs(m.geometry.clone()));
    parts.push({ geo: mergeGeometries(geos, false), mat: rg.mat, tex: mkTex(rigidData[gi], rg.V) });
  });

  const clipMap = {};
  for (const r of wanted) clipMap[r.name] = { start: r.start, len: r.F, loop: r.loop, dur: r.clip.duration };
  c.wrap.parent?.remove(c.wrap);
  return { parts, clipMap, gaitScale: c.gaitScale };
};

class CrowdLayer {
  constructor(parent, baked, cap, fogUni) {
    this.cap = cap;
    this.clipMap = baked.clipMap;
    this.gaitScale = baked.gaitScale;
    this.animArr = new Float32Array(cap * 4);
    this.tintArr = new Float32Array(cap * 4);
    this.animAttr = new THREE.InstancedBufferAttribute(this.animArr, 4);
    this.tintAttr = new THREE.InstancedBufferAttribute(this.tintArr, 4);
    this.animAttr.setUsage(THREE.DynamicDrawUsage);
    this.tintAttr.setUsage(THREE.DynamicDrawUsage);
    this.meshes = [];
    this.handles = []; // dense packed active handles [0 .. count-1] so GPU ONLY draws active mobs!
    this._zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._y = new THREE.Vector3(0, 1, 0);
    this._m = new THREE.Matrix4();
    this.dirtyMat = false;
    this.dirtyAnim = false;
    this.dirtyTint = false;
    this.active = 0;

    const fallback = Object.values(baked.clipMap)[0] || { start: 0, len: 2, loop: true };
    for (let i = 0; i < cap; i++) {
      this.animArr[i * 4] = fallback.start; this.animArr[i * 4 + 1] = fallback.len; this.animArr[i * 4 + 2] = 0; this.animArr[i * 4 + 3] = 1;
      this.tintArr[i * 4] = 1; this.tintArr[i * 4 + 1] = 1; this.tintArr[i * 4 + 2] = 1; this.tintArr[i * 4 + 3] = 0;
    }

    for (const part of baked.parts) {
      const geo = part.geo.clone();
      geo.setAttribute('aAnim', this.animAttr);
      geo.setAttribute('aTint', this.tintAttr);
      const mat = patchVatMaterial(part.mat, part.tex, fogUni);
      const im = new THREE.InstancedMesh(geo, mat, cap);
      // Body and equipment use the same slot and pose. Upload one matrix buffer for the whole rig.
      if (this.meshes.length) im.instanceMatrix = this.meshes[0].instanceMatrix;
      else im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = true;
      parent.add(im);
      this.meshes.push(im);
    }
  }

  alloc(baseScale = 1, tintHex = null) {
    if (this.handles.length >= this.cap) return null;
    const slot = this.handles.length;
    this.active = slot + 1;
    const col = new THREE.Color(1, 1, 1);
    if (tintHex) col.lerp(new THREE.Color(tintHex), 0.5);
    const layer = this;
    const h = {
      isVat: true,
      slot,
      alive: true,
      baseScale,
      gaitScale: layer.gaitScale,
      baseR: col.r, baseG: col.g, baseB: col.b,
      curFlash: 0,
      curFade: 0,
      slowed: false,
      visible: false,
      x: 0, y: 0, z: 0, ry: 0, sc: baseScale,
      wrap: {
        position: {
          set(x, y, z) { h.x = x; h.y = y; h.z = z; h._dirty = true; },
          get x() { return h.x; }, set x(v) { h.x = v; h._dirty = true; },
          get y() { return h.y; }, set y(v) { h.y = v; h._dirty = true; },
          get z() { return h.z; }, set z(v) { h.z = v; h._dirty = true; },
        },
        rotation: {
          get y() { return h.ry; }, set y(v) { h.ry = v; h._dirty = true; },
        },
        scale: {
          setScalar(s) { h.sc = s; h._dirty = true; },
        },
        get visible() { return h.visible; },
        set visible(v) { if (h.visible !== !!v) { h.visible = !!v; h._dirty = true; } },
      },
      mixer: { sleep: false },
      _dirty: true,
      dur(name) {
        const cl = layer.clipMap[name];
        return cl?.dur || (cl ? cl.len / FPS : 0.85);
      },
      play(name, { once = false, speed = 1 } = {}) {
        if (!h.alive) return;
        const cl = layer.clipMap[name] || layer.clipMap.Idle_A || Object.values(layer.clipMap)[0];
        if (!cl) return;
        const o = h.slot * 4;
        layer.animArr[o] = cl.start;
        layer.animArr[o + 1] = once ? -cl.len : cl.len;
        layer.animArr[o + 2] = once ? TIME.value : Math.random() * 4;
        layer.animArr[o + 3] = speed;
        layer.dirtyAnim = true;
      },
      setPlaySpeed(speed) {
        const o = h.slot * 4, a = layer.animArr, old = a[o + 3];
        if (Math.abs(old - speed) < 0.01) return;
        // The shader uses absolute time. Preserve its current foot phase when the rate changes.
        a[o + 2] = (a[o + 2] + TIME.value * (old - speed)) % (a[o + 1] / FPS);
        a[o + 3] = speed;
        layer.dirtyAnim = true;
      },
      resetPose() {
        h.curFlash = 0; h.curFade = 0;
        if (h.alive) { layer.tintArr[h.slot * 4 + 3] = 0; layer.dirtyTint = true; }
        h.play('Idle_A');
      },
      setFlash(v) {
        if (!h.alive || h.curFade > 0 || Math.abs(h.curFlash - v) < 0.01) return;
        h.curFlash = v;
        layer.tintArr[h.slot * 4 + 3] = v;
        layer.dirtyTint = true;
      },
      setFade(v) {
        if (!h.alive) return;
        const f = Math.max(0, Math.min(1, v));
        if (Math.abs(h.curFade - f) < 0.008) return;
        h.curFade = f; h.curFlash = 0;
        layer.tintArr[h.slot * 4 + 3] = -f;
        layer.dirtyTint = true;
      },
      setSlow(on) {
        if (!h.alive || h.slowed === !!on) return;
        h.slowed = !!on;
        const o = h.slot * 4;
        layer.tintArr[o] = on ? h.baseR * 0.55 : h.baseR;
        layer.tintArr[o + 1] = on ? h.baseG * 0.85 : h.baseG;
        layer.tintArr[o + 2] = on ? Math.min(1.4, h.baseB * 1.45) : h.baseB;
        layer.dirtyTint = true;
      },
      commit() {
        if (!h.alive || !h._dirty) return;
        h._dirty = false;
        const o = h.slot * 16, a = layer.meshes[0].instanceMatrix.array;
        if (!h.visible) {
          if (!h._wasVis) return;
          h._wasVis = false;
          a.fill(0, o, o + 15); a[o + 15] = 1;
        } else {
          h._wasVis = true;
          // Direct column-major Y-rotation + uniform scale + translation into Float32Array (zero Vector3/Quaternion/Matrix4 overhead!)
          const sc = h.sc, c = Math.cos(h.ry) * sc, sn = Math.sin(h.ry) * sc, x = h.x, y = h.y, z = h.z;
          a[o] = c;   a[o + 1] = 0;  a[o + 2] = -sn; a[o + 3] = 0;
          a[o + 4] = 0; a[o + 5] = sc; a[o + 6] = 0; a[o + 7] = 0;
          a[o + 8] = sn; a[o + 9] = 0; a[o + 10] = c; a[o + 11] = 0;
          a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
        }
        layer.dirtyMat = true;
      },
      release() {
        if (!h.alive) return;
        h.alive = false; h.visible = false; h._dirty = false;
        const idx = h.slot, lastIdx = layer.handles.length - 1;
        if (idx !== lastIdx) {
          const moved = layer.handles[lastIdx];
          layer.handles[idx] = moved;
          moved.slot = idx;
          moved._dirty = true;
          moved._wasVis = !moved.visible;
          // Copy moved instance's matrix, anim & tint into freed slot
          const a = layer.meshes[0].instanceMatrix.array;
          a.copyWithin(idx * 16, lastIdx * 16, (lastIdx + 1) * 16);
          const d = idx * 4, s = lastIdx * 4;
          for (let k = 0; k < 4; k++) { layer.animArr[d + k] = layer.animArr[s + k]; layer.tintArr[d + k] = layer.tintArr[s + k]; }
          layer.dirtyAnim = true; layer.dirtyTint = true;
        }
        layer.handles.pop();
        layer.active = layer.handles.length;
        for (const im of layer.meshes) im.count = layer.active;
        layer.dirtyMat = true;
      },
    };
    this.handles.push(h);
    const o = slot * 4;
    this.tintArr[o] = h.baseR; this.tintArr[o + 1] = h.baseG; this.tintArr[o + 2] = h.baseB; this.tintArr[o + 3] = 0;
    this.meshes[0].setMatrixAt(slot, this._zero);
    for (const im of this.meshes) im.count = this.active;
    this.dirtyMat = true;
    this.dirtyTint = true;
    return h;
  }

  flush() {
    if (this.active) {
      if (this.dirtyMat) this.uploadActive(this.meshes[0].instanceMatrix);
      if (this.dirtyAnim) this.uploadActive(this.animAttr);
      if (this.dirtyTint) this.uploadActive(this.tintAttr);
    }
    this.dirtyMat = this.dirtyAnim = this.dirtyTint = false;
  }

  uploadActive(attr) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, this.active * attr.itemSize);
    attr.needsUpdate = true;
  }
}

export const createCrowdEngine = (parent, fogUni) => {
  const layers = new Map();
  const baking = new Map();
  const liveHandles = new Set();

  // Signature merges identical rigs+gear into one shared GPU draw call (e.g. warrior, guard, mini share Skeleton_Warrior + blade + shield!)
  const sigOf = (def) => `${def.file}|${def.h || 1}|${(def.gear || []).map((g) => g.join(':')).join(',')}`;

  const ensure = async (def, cap = 320, extraClips = []) => {
    const sig = sigOf(def);
    if (layers.has(sig)) return layers.get(sig);
    if (!baking.has(sig)) {
      const clipList = [...STD_CLIPS, def.anim, def.slamAnim, ...extraClips].filter(Boolean);
      baking.set(sig, bakeAsset(def.file, def.h || 1, def.gear || [], clipList).then((baked) => {
        const layer = new CrowdLayer(parent, baked, cap, fogUni);
        layers.set(sig, layer);
        return layer;
      }));
    }
    return baking.get(sig);
  };

  // Pre-warm all non-boss MOB entries from the combat registry (deduplicated by model+gear signature).
  const warmRegistry = async (MOB, caps = {}) => {
    const bySig = new Map();
    for (const [key, def] of Object.entries(MOB)) {
      if (!def.file || def.boss || def.fullRig) continue;
      const sig = sigOf(def);
      const rec = bySig.get(sig) || { def, cap: 0, clips: new Set() };
      rec.cap += caps[key] || 180;
      if (def.anim) rec.clips.add(def.anim);
      if (def.slamAnim) rec.clips.add(def.slamAnim);
      bySig.set(sig, rec);
    }
    await Promise.all([...bySig.values()].map((r) => ensure(r.def, Math.min(1800, r.cap), [...r.clips])));
  };

  const spawn = (def, tintOverride = null) => {
    const layer = layers.get(sigOf(def));
    if (!layer) return null;
    const h = layer.alloc(def.sc || 1, tintOverride || def.tint || null);
    if (!h) return null;
    liveHandles.add(h);
    const origRelease = h.release;
    h.release = () => { liveHandles.delete(h); origRelease(); };
    return h;
  };

  let tickN = 0;
  const tick = (dt, focusX = null, focusZ = null) => {
    TIME.value += dt;
    tickN++;
    const hasFocus = focusX != null && focusZ != null;
    for (const h of liveHandles) {
      if (!h._dirty) continue;
      // Phase 4 distance LOD: far crowd mobs (>26u / >42u from camera target) commit transforms every 2nd/3rd frame
      if (hasFocus) {
        const p = h.wrap.position, d2 = (p.x - focusX) ** 2 + (p.z - focusZ) ** 2;
        if (d2 > 1764 ? (tickN + h.slot) % 3 !== 0 : d2 > 676 && ((tickN + h.slot) & 1) !== 0) continue;
      }
      h.commit();
    }
    for (const layer of layers.values()) layer.flush();
  };

  return { ensure, warmRegistry, spawn, tick, layers };
};
