// World scene: a random landscape built from the real KayKit hex tiles, with fog of war.
// Terrain is drawn with instancing (a few dozen draw calls for the ~5,600 hexes of a MAP_R island). Fog of war is a small mask texture that every terrain and building
// material reads, so unexplored land is dark under a cloud blanket, explored land is remembered dim, and what a hero or tower can see is lit.
import {
  THREE, S, rand, clamp, lerp, easeOut, V, scene, camera, controls, stage, renderer, load, inst, char, onTick, spawn, sun, sparks, debris, puff, star, ring, flash, popText, sfx, poolGlow, glowRise, equip, lightning, ownMats, gpuFx, getTier, after, scorch, floorAt,
} from './fx-core.js';
import { generate, fromWorld, hexDist, DIRS, RES, isWalkable, findPath, mulberry32, groundY, canStep, dirTo, LV_H, MAP_R, HERO_SIGHT, markVisibleHexes } from '../sim/world-gen.js';
import { lightColumn } from './fx-kit.js';
import { initCombat } from './fx-combat.js';
import { WOOKAR } from '../sim/wookar.js';
import { ROSTER } from './fx-heroes.js';
import { initEconomy } from './fx-economy.js';
import { initBuild } from './fx-build.js';
import { initUpgrades } from './fx-upgrades.js';
import { initBots } from './fx-bots.js';
import { initHunt } from './fx-hunt.js';
import { initNet } from './fx-net.js';
import { initTouch } from './fx-touch.js';
import { initCoach } from './fx-coach.js';
import { initNudge } from './fx-nudge.js';
import { initSpectate } from './fx-spectate.js';
import { initSquadBar } from './fx-squad-ui.js';
import { initHome } from './fx-home.js';
import { createCommander } from './fx-ai.js';
import { initCoords } from './fx-coords.js';
import { initSettings } from './fx-settings.js';
import { fuseSkinned } from './fx-crowd.js';
import { groundSpeed, heroGait } from './ground-gait.js';
import { SEAL_SECONDS } from '../sim/portal-channel.js';

// fog-of-war film: covers the whole island (land reaches ~2*(MAP_R+1) world units from the middle) at ~0.54u per texel
const SZ = 4 * (MAP_R + 3), O0 = -SZ / 2, N = Math.min(384, Math.ceil(SZ / 0.54 / 16) * 16), CELL = SZ / N;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// One silhouette per resource (24x24 boxes) so each is told apart by shape as well as colour; shared by the list, map chips and minimap.
// Layers: the first is the silhouette (outlined, in the resource colour 'c'); the rest add highlights, shade and detail.
const circ = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`, L = (d, f = 'c') => ({ d, f }), HI = 'rgba(255,255,255,.45)', SH = 'rgba(0,0,0,.28)';
const ICON = {
  wood: [L(circ(7, 17, 5.2) + circ(17, 17, 5.2) + circ(12, 8, 5.2)), ...[[7, 17], [17, 17], [12, 8]].flatMap(([x, y]) => [L(circ(x, y, 3.4), '#f0d49a'), L(circ(x, y, 1.4), '#8a5424')])],
  stone: [L('M3 19l-1-7 5-7 8-1 6 5 1 10z'), L('M7 5l8-1 6 5-8 2-6-1z', HI), L('M2 12l6 2 5 3 8.5-5 .5 7H3z', SH)],
  copper: [L('M2 19v-6l4-5 6 0 4 4v7zM13 19l1-5 4-3 4 2v6z'), L('M4 13l3-3.5 4-.5-2 3.5z', HI), L('M16 14l2-2.2 3 1.4-3 1.2z', HI), L('M2 17h20v2H2z', SH)],
  iron: [L('M2 6h20v4h-7c0 3 1.5 4 3 6.5V19H6v-2.5C7.5 14 9 13 9 10H2z'), L('M3 7h18v1.7H3z', HI), L('M6 17h12v2H6z', SH)],
  silver: [L(circ(12, 12, 10.2)), L(circ(12, 12, 7.6), 'rgba(70,90,120,.4)'), L(circ(12, 12, 6.2)), L('M12 7l1.3 3.7L17 12l-3.7 1.3L12 17l-1.3-3.7L7 12l3.7-1.3z', '#8fa4bd')],
  gold: [L('M7.5 4h9l1.5 7H6zM2 12.5h9l1 7H1zM13 12.5h9l1 7H12z'), L('M8.6 5.2h6.8l.6 2.6H8z', HI), L('M3 13.7h7l.4 2.4H2.6z', HI), L('M14 13.7h7l.4 2.4h-7.8z', HI), L('M1.3 17.8h10.9l.2 1.7H1z', SH), L('M12.3 17.8h10.9l.2 1.7H12z', SH)],
  gems: [L('M6 3h12l5 6-11 14L1 9z'), L('M8 4.5h8l2.5 4h-13z', HI), L('M1 9h4.5L12 22z', SH), L('M18.5 9H23L12 22z', 'rgba(0,0,0,.14)')],
  chest: [L('M2 9a5 5 0 0 1 5-5h10a5 5 0 0 1 5 5v11H2z'), L('M2 11.5h20v2H2z', SH), L('M10 11h4v5h-4z', '#ffe9a0')],
  ruin: [L('M2 21V12l6-6 3 3 4-5 7 7v10z'), L('M8 6l3 3-2 3z', HI), L('M9 21v-6h5v6z', SH), L('M15 11l2 2-2 2z', '#0b1220')],
};
const iconSvg = (k, col, px = 12) => ICON[k] ? `<svg width="${px}" height="${px}" viewBox="0 0 24 24" style="vertical-align:-2px;margin-right:5px">${ICON[k].map((l, i) => `<path d="${l.d}" fill="${l.f === 'c' ? col : l.f}"${i ? '' : ' stroke="#0b1220" stroke-width="2" stroke-linejoin="round" paint-order="stroke"'}/>`).join('')}</svg>` : `<i style="background:${col}"></i>`;

export default async function ({ scenes, wait, goCam, portalMat }) {
  const portalMats = [], springs = [];
  renderer.localClippingEnabled = true;
  const g = new THREE.Group(); g.visible = false; scene.add(g);
  const terrain = new THREE.Group(), things = new THREE.Group(); g.add(terrain, things);
  scene.add(sun.target);

  // ------------------------------------------------------------------ fog of war: shader patch + mask
  const data = new Uint8Array(N * N * 4);
  const fogTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); fogTex.magFilter = fogTex.minFilter = THREE.LinearFilter; fogTex.needsUpdate = true;
  const uni = { fogTex: { value: fogTex }, fogO: { value: new THREE.Vector2(O0, O0) }, fogS: { value: SZ }, fogOn: { value: 1 }, edgeA: { value: 1e5 }, edgeB: { value: 2e5 } };
  const applyFog = (m) => {
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uni);
      sh.vertexShader = 'varying vec3 vFw;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec4 fwp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          fwp = instanceMatrix * fwp;
        #endif
        vFw = ( modelMatrix * fwp ).xyz;`);
      sh.fragmentShader = 'varying vec3 vFw; uniform sampler2D fogTex; uniform vec2 fogO; uniform float fogS; uniform float fogOn; uniform float edgeA; uniform float edgeB;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', `
        if ( fogOn > 0.5 ) {
          vec2 fm = texture2D( fogTex, ( vFw.xz - fogO ) / fogS ).rg;
          float seen = fm.r, expl = max( fm.g, fm.r );
          float lum = dot( outgoingLight, vec3( 0.3, 0.59, 0.11 ) );
          vec3 memory = mix( vec3( lum ), outgoingLight, 0.4 ) * vec3( 0.42, 0.5, 0.68 );
          vec3 lit = mix( memory, outgoingLight * vec3( 0.62, 0.92, 0.8 ), smoothstep( 0.0, 1.0, seen ) );
          lit = mix( vec3( 0.012, 0.02, 0.04 ), lit, smoothstep( 0.0, 0.7, expl ) );
          lit += vec3( 0.6, 0.45, 0.25 ) * seen * ( 1.0 - seen ) * 0.18;
          outgoingLight = lit;
        }
        #include <opaque_fragment>`).replace('#include <fog_fragment>', `#include <fog_fragment>
        { // the sea melts into the backdrop by hex distance from the island's middle, so no edge of the world is ever visible
          float er = vFw.z / 1.7320508, eq = ( vFw.x - er ) * 0.5, ed = max( abs( eq ), max( abs( er ), abs( eq + er ) ) );
          gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, smoothstep( edgeA, edgeB, ed ) );
        }`);
    };
    m.customProgramCacheKey = () => 'fow2'; m.needsUpdate = true; return m;
  };
  const sharedMats = new Map();
  const patchShared = (m) => { if (!sharedMats.has(m)) sharedMats.set(m, applyFog(m.clone())); return sharedMats.get(m); };
  // Seasons: the same tiles and trees, but their colour atlas is swapped (spring is the default atlas), so one map holds four moods.
  const SEAS_FILES = ['hexagons_medieval.png', 'hexagons_medieval_Summer.png', 'hexagons_medieval_Fall.png', 'hexagons_medieval_Winter.png'], ENV = /^(hex_|trees_|tree_single|mountain_|hills_|hill_single|rock_single)/;
  const seasonTex = await Promise.all(SEAS_FILES.map((f) => new THREE.TextureLoader().loadAsync('/assets/' + f).then((t) => { t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; })));
  const seasonMats = new Map();
  const seasonShared = (m, s) => {
    const k = m.uuid + s; if (!seasonMats.has(k)) { const c = m.clone(), t = seasonTex[s]; if (m.map) { t.magFilter = m.map.magFilter; t.minFilter = m.map.minFilter; t.wrapS = m.map.wrapS; t.wrapT = m.map.wrapT; } c.map = t; seasonMats.set(k, applyFog(c)); }
    return seasonMats.get(k);
  };
  const patchObj = (o) => o.traverse((m) => { if (m.material) m.material = Array.isArray(m.material) ? m.material.map(applyFog) : applyFog(m.material); });
  const islandProp = async (file) => {
    const o = await inst(file);
    patchObj(o);
    // Prepare bounds at island generation, not on the first pan toward this mesh.
    o.traverse((m) => { if (m.isMesh && !m.isSkinnedMesh) {
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      m.frustumCulled = true;
    } });
    o.visible = false;
    return o;
  };
  const fading = new Set();
  const prepareLandmark = (e, roots) => {
    const mats = new Set(), casters = [];
    for (const root of roots) root.traverse(m => {
      if (!m.isMesh) return;
      if (m.castShadow) casters.push(m);
      for (const mat of [].concat(m.material)) if (!mat.isShaderMaterial) mats.add(mat);
    });
    e.fade = { roots, casters, mats: [...mats].map(m => [m, m.opacity, m.transparent]), k: 0, target: 0 };
  };
  const paintLandmark = (e, k) => {
    const f = e.fade, a = k * k * (3 - 2 * k), partial = k > 0 && k < 1;
    for (const [m, opacity, transparent] of f.mats) {
      const blend = transparent || partial;
      if (m.transparent !== blend) { m.transparent = blend; m.needsUpdate = true; }
      m.opacity = opacity * a;
    }
    if (e.pm) e.pm.uniforms.uReveal.value = a;
    if (partial && !f.depth && f.casters.length) {
      f.depth = new THREE.MeshDepthMaterial({ alphaHash: true });
      for (const m of f.casters) m.customDepthMaterial = f.depth;
    }
    if (f.depth) {
      f.depth.opacity = a;
      if (!partial) {
        for (const m of f.casters) m.customDepthMaterial = undefined;
        f.depth.dispose(); f.depth = null;
      }
    }
    f.k = k;
  };
  const updateLandmark = (e, immediate = false) => {
    const f = e.fade;
    f.target = +(e.ship ? seenAt(e.t.x, e.t.z) > 0.5 : revealAll || knownAt(e.t.x, e.t.z) > 0.45);
    if (immediate) paintLandmark(e, f.target);
    for (const root of f.roots) root.visible = f.k > 0;
    if (f.k !== f.target) fading.add(e);
  };

  const Rf = new Float32Array(N * N), Gf = new Float32Array(N * N), tg = new Float32Array(N * N), tmp = new Float32Array(N * N), pixHex = new Int32Array(N * N);
  let W = null, visHex = null, lastKey = '', revealAll = false, Gsaved = null, hold = false;
  window.fxWorld = { get W() { return W; } };
  // hero camera zoom-out limit (room to look over the home meadow and plan a maze), hero sight radius in hexes, and how far from the
  // middle the camera may wander before it is pulled back over the island (set per island once it is built)
  const HERO_ZOOM = 32; let islandR = 54;
  const px = (x, z) => { const i = Math.floor((x - O0) / CELL), j = Math.floor((z - O0) / CELL); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; };
  const seenAt = (x, z) => { const p = px(x, z); return p < 0 ? 0 : Rf[p]; };
  const knownAt = (x, z) => { const p = px(x, z); return p < 0 ? 0 : Gf[p]; };
  // Only true when a point is buried several hexes/pixels deep inside unexplored cloud fog (used to sleep distant mob animations safely)
  const deepFog = (x, z) => {
    if (!fogOn || revealAll) return false;
    if (knownAt(x, z) >= 0.05) return false;
    const r = 3.5;
    return knownAt(x + r, z) < 0.05 && knownAt(x - r, z) < 0.05 && knownAt(x, z + r) < 0.05 && knownAt(x, z - r) < 0.05;
  };
  // the film paints the known map directly: 1 = clear, 0 = under fog. Reveal clears a disc, forget fogs one, fogAll fogs everything above the level.
  const paintK = (x, z, r, f, alsoSeen = false) => {
    const R = Math.ceil(r / CELL), i0 = Math.floor((x - O0) / CELL), j0 = Math.floor((z - O0) / CELL);
    for (let j = j0 - R; j <= j0 + R; j++) for (let i = i0 - R; i <= i0 + R; i++) {
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = Math.hypot(O0 + (i + 0.5) * CELL - x, O0 + (j + 0.5) * CELL - z);
      if (d > r) continue;
      const p = j * N + i, fall = Math.max(0, Math.min(1, 1 - (d / r) ** 2.2));
      Gf[p] = f(Gf[p], fall);
      if (alsoSeen) Rf[p] = Math.max(Rf[p], fall);
      data[p * 4] = Rf[p] * 255; data[p * 4 + 1] = Gf[p] * 255; data[p * 4 + 3] = 255;
    }
    fogTex.needsUpdate = true;
  };
  const cloudCtl = {
    known: (x, z) => knownAt(x, z), seen: (x, z) => seenAt(x, z),
    reveal: (x, z, r, k = 1) => paintK(x, z, r, (g, fall) => Math.max(g, k * fall), true),
    forget: (x, z, r, k = 0) => paintK(x, z, r, (g) => Math.min(g, k), false),
    // fogAll covers the entire island (middle too!) in clouds and holds it covered until release()
    fogAll: (k = 0) => {
      fogOn = true; revealAll = false; uni.fogOn.value = 1;
      for (let i = 0; i < Gf.length; i++) { Gf[i] = Math.min(Gf[i], k); Rf[i] = Math.min(Rf[i], k); data[i * 4] = Rf[i] * 255; data[i * 4 + 1] = Gf[i] * 255; data[i * 4 + 3] = 255; }
      fogTex.needsUpdate = true;
      for (const it of cloudItems) if (it.cur !== 1) setCloud(it, 1);
      hold = true;
    },
    release: () => { hold = false; lastKey = ''; },
  };

  const blur = () => {
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const p = j * N + i; tmp[p] = (tg[j * N + Math.max(0, i - 1)] + 2 * tg[p] + tg[j * N + Math.min(N - 1, i + 1)]) * 0.25; }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const p = j * N + i; tg[p] = (tmp[Math.max(0, j - 1) * N + i] + 2 * tmp[p] + tmp[Math.min(N - 1, j + 1) * N + i]) * 0.25; }
    }
  };
  const retarget = (viewers) => {
    visHex.fill(0); for (const v of viewers) markVisibleHexes(W, v.q, v.r, v.rad, visHex);
    for (let p = 0; p < N * N; p++) tg[p] = pixHex[p] >= 0 ? visHex[pixHex[p]] : 0;
    blur();
  };
  let maskAcc = 0;
  const updateMask = (dt, viewers, settle) => {
    if (!settle) {
      maskAcc += dt;
      if (maskAcc < 0.065) return false;
      dt = maskAcc; maskAcc = 0;
    } else maskAcc = 0;
    if (hold) viewers = [];
    const key = viewers.map((v) => v.q + ',' + v.r + ',' + v.rad).join('|');
    if (key !== lastKey) { lastKey = key; retarget(viewers); }
    const step = settle ? 1 : Math.min(1, dt * 4.5);
    for (let p = 0; p < N * N; p++) Rf[p] += (tg[p] - Rf[p]) * step;
    for (const v of viewers) {
      if (v.x === undefined) continue;
      const ci = Math.floor((v.x - O0) / CELL), cj = Math.floor((v.z - O0) / CELL), rp = Math.ceil(2.1 / CELL);
      for (let j = Math.max(0, cj - rp); j <= Math.min(N - 1, cj + rp); j++) for (let i = Math.max(0, ci - rp); i <= Math.min(N - 1, ci + rp); i++) {
        const d = Math.hypot(O0 + (i + 0.5) * CELL - v.x, O0 + (j + 0.5) * CELL - v.z), a = 1 - smooth(1.1, 2.0, d), p = j * N + i;
        if (a > Rf[p]) Rf[p] = a;
      }
    }
    for (let p = 0; p < N * N; p++) { if (Rf[p] > Gf[p]) Gf[p] = Rf[p]; if (revealAll) Gf[p] = 1; data[p * 4] = Rf[p] * 255; data[p * 4 + 1] = Gf[p] * 255; data[p * 4 + 3] = 255; }
    fogTex.needsUpdate = true;
    return true;
  };

  // ------------------------------------------------------------------ instancing helpers
  const partCache = new Map();
  const partsOf = async (file) => {
    if (partCache.has(file)) return partCache.get(file);
    // "name.gltf@1.4" is the same model stretched to 1.4x its height: the foot stays rigid on the ground, the middle is pulled tall and the
    // crown (snow cap included) rides up on top unchanged, so a higher peak is steeper rather than squashed or smeared.
    const [base, tall] = file.split('@'), k = tall ? +tall : 1;
    const gl = await load(base); gl.scene.updateMatrixWorld(true); const out = [];
    gl.scene.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) out.push({ geo: k === 1 ? o.geometry : stretchGeo(o.geometry, k), mat: o.material, m: o.matrixWorld.clone() }); });
    partCache.set(file, out); return out;
  };
  const stretchGeo = (src, k) => {
    const geo = src.index ? src.toNonIndexed() : src.clone(), pos = geo.attributes.position;
    let y0 = 1e9, y1 = -1e9; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const H = y1 - y0 || 1, add = (k - 1) * H;
    for (let i = 0; i < pos.count; i++) { const u = (pos.getY(i) - y0) / H, s = Math.min(1, Math.max(0, (u - 0.08) / 0.55)); pos.setY(i, pos.getY(i) + add * s * s * (3 - 2 * s)); }
    pos.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere(); geo.computeBoundingBox(); return geo;
  };
  const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _y = new THREE.Vector3(0, 1, 0), _white = new THREE.Color(1, 1, 1);
  const setItem = (it, k = 1) => {
    _q.setFromAxisAngle(_y, it.ry || 0); const s = it.s * k; _s.set(s, s, s); _p.set(it.x, it.y, it.z); _m.compose(_p, _q, _s);
    for (const r of it.refs) { r.im.setMatrixAt(r.i, r.tmp.multiplyMatrices(_m, r.m)); r.im.instanceMatrix.needsUpdate = true; }
  };
  // Keep only visible clouds in each chunk's draw range. Moving its last slot into a hole
  // preserves every other cloud's transform, including ones still fading at the fog edge.
  const setCloud = (it, k) => {
    if (k === 0 || it.cur === 0) for (const r of it.refs) {
      const { im, slots } = r;
      if (k === 0) {
        const tail = slots.pop();
        if (tail !== r) {
          slots[r.i] = tail; tail.i = r.i;
          im.setMatrixAt(tail.i, tail.tmp); im.instanceMatrix.needsUpdate = true;
        }
      } else { r.i = slots.length; slots.push(r); }
      im.count = slots.length; im.visible = im.count > 0;
    }
    it.cur = k;
    if (k > 0) { it.y = it.y0 + (1 - k) * 2.2; setItem(it, k); }
  };
  // River water drifts toward the sea. Each river tile carries which way the water arrives and leaves (world directions), whether it is the mouth, whether it bends,
  // and how far along its river it starts. The shader lays the glints out in river coordinates (distance along the channel, offset across it) so they follow every
  // bend as one continuous current: in a bend the channel is an arc around the neighbouring tile's centre, and at a mouth the current widens, slows and fades.
  const flowU = { uFlowT: { value: 0 } }, dirXZ = (k) => [Math.cos(k * Math.PI / 3), -Math.sin(k * Math.PI / 3)];
  const flowOf = (t, f, s0 = 0, rid = 0) => { const o = dirXZ(t.river.out), i = t.river.in === null ? [-o[0], -o[1]] : dirXZ(t.river.in), bend = t.river.in !== null && (t.river.in + 3) % 6 !== t.river.out ? 1 : 0; return [i[0], i[1], o[0], o[1], f.includes('mouth') ? 1 : 0, s0, bend, rid * 17.3]; };
  const flowMat = (mat) => {
    const c = mat.clone(), base = mat.onBeforeCompile;
    c.onBeforeCompile = (sh, r) => {
      base(sh, r); Object.assign(sh.uniforms, flowU);
      sh.vertexShader = sh.vertexShader.replace('varying vec3 vFw;', 'varying vec3 vFw; attribute vec4 aFlow; attribute vec4 aMeta; varying vec4 vFlow; varying vec4 vMeta; varying vec2 vCen;')
        .replace('vFw = ( modelMatrix * fwp ).xyz;', 'vFw = ( modelMatrix * fwp ).xyz; vFlow = aFlow; vMeta = aMeta; vCen = ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('varying vec3 vFw;', `varying vec3 vFw; varying vec4 vFlow; varying vec4 vMeta; varying vec2 vCen; uniform float uFlowT;
        float fh( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float fn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( fh( i ), fh( i + vec2( 1.0, 0.0 ) ), f.x ), mix( fh( i + vec2( 0.0, 1.0 ) ), fh( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
        float streak( vec2 sw, float ph ) {
          float a = fract( ph ), b = fract( ph + 0.5 ), w = abs( 2.0 * a - 1.0 );
          float sa = fn( vec2( ( sw.x - a * 1.3 ) * 0.55, sw.y * 2.4 ) ), sb = fn( vec2( ( sw.x - b * 1.3 ) * 0.55 + 7.3, sw.y * 2.4 + 5.1 ) );
          return mix( sa, sb, w );
        }`).replace('if ( fogOn > 0.5 ) {', `
        if ( vMapUv.x > 0.125 && vMapUv.x < 0.25 && vMapUv.y > 0.25 && vMapUv.y < 0.5 ) {
          vec2 p = vFw.xz - vCen, dIn = vFlow.xy, dOut = vFlow.zw;
          float sL, wL, len = 2.0;
          if ( vMeta.z > 0.5 ) {
            vec2 C = 2.0 * ( dIn + dOut ), r = p - C, r1 = dIn - C; float rr = length( r ) + 1e-4;
            float ang = atan( r1.x * r.y - r1.y * r.x, dot( r1, r ) );
            sL = abs( ang ) * 1.7320508; wL = ( rr - 1.7320508 ) * sign( dot( vec2( -r1.y, r1.x ), -dIn ) ); len = 1.8138;
          } else { sL = dot( p, dOut ) + 1.0; wL = dot( p, vec2( -dOut.y, dOut.x ) ); }
          float tt = clamp( sL / len, 0.0, 1.0 ), m = vMeta.x * smoothstep( 0.3, 1.0, tt );
          vec2 sw = vec2( vMeta.y + sL, ( wL / ( 1.0 + 1.4 * m ) ) + vMeta.w );
          float ph = uFlowT * 0.1;
          float calm = 0.55 + 0.65 * fn( vec2( sw.x * 0.22, sw.y * 0.5 + 3.0 ) );
          float n = streak( sw, ph ) * 0.65 + streak( vec2( sw.x * 1.1 + 3.1, sw.y * 1.9 ), ph * 1.3 ) * 0.35;
          float amp = ( 1.0 - m * 0.85 ) * calm;
          outgoingLight += vec3( 0.5, 0.78, 1.0 ) * smoothstep( 0.5, 0.95, n ) * 0.11 * amp;
          outgoingLight *= 1.0 - 0.07 * smoothstep( 0.3, 0.0, n ) * amp;
        }
        if ( fogOn > 0.5 ) {`);
    };
    c.customProgramCacheKey = () => 'fow1flow3'; c.needsUpdate = true; return c;
  };
  const batch = async (items, parent, { cast = () => false, plain = null, chunk = 0 } = {}) => {
    const by = new Map(); for (const it of items) { const bk = it.file + '#' + (it.season | 0) + (chunk ? '@' + Math.floor(it.x / chunk) + ',' + Math.floor(it.z / chunk) : ''); if (!by.has(bk)) by.set(bk, []); by.get(bk).push(it); it.refs = []; }
    const out = [];
    for (const list of by.values()) for (const p of await partsOf(list[0].file)) {
      const sn = list[0].season | 0, mat = plain ? plain(p.mat) : sn && ENV.test(list[0].file) ? seasonShared(p.mat, sn) : patchShared(p.mat);
      let geo = p.geo, fmat = mat;
      if (list[0].flow) {
        geo = p.geo.clone(); fmat = flowMat(mat);
        const af = new Float32Array(list.length * 4), am = new Float32Array(list.length * 4);
        list.forEach((it, i) => { af.set(it.flow.slice(0, 4), i * 4); am.set(it.flow.slice(4, 8), i * 4); });
        geo.setAttribute('aFlow', new THREE.InstancedBufferAttribute(af, 4)); geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(am, 4));
      }
      const im = new THREE.InstancedMesh(geo, fmat, list.length);
      im.matrixAutoUpdate = false; // only the individual instance matrices move
      if (list[0].flow) im.userData.ownFlow = true;
      if (list.some((it) => it.col)) list.forEach((it, i) => im.setColorAt(i, it.col || _white));
      im.frustumCulled = false; im.castShadow = cast(list[0].file); im.receiveShadow = true; out.push(im); if (chunk) im.userData.chunk = true;
      list.forEach((it, i) => it.refs.push({ im, i, m: p.m, tmp: new THREE.Matrix4() }));
    }
    for (const it of items) setItem(it);
    for (const im of out) if (im.userData.chunk) { im.computeBoundingSphere(); im.boundingSphere.radius += 3; im.frustumCulled = true; } // chunks off screen are skipped by the GPU
    for (const im of out) parent.add(im); // only now: added earlier, every tile sat stacked at the origin while the rest of the models loaded // only now: added earlier, every tile sat stacked at the origin while the rest of the models loaded
    return out;
  };

  // ------------------------------------------------------------------ heroes (made once, reused for every map)
  const HERO = ['Ranger', 'Knight', 'Mage'].map((name) => { const r = ROSTER.find((x) => x.cls === name); return { name, file: r.file, weapons: r.weapons, disp: r.label }; });
  // Draw only the occluded part of a teammate against already-rendered walls/terrain;
  // the normal lit skin draws last, untouched wherever it is visible.
  const allyInk = new THREE.MeshBasicMaterial({ color: 0x86b9c9, depthFunc: THREE.GreaterDepth, depthWrite: false });
  const prepareHero = (c) => {
    for (const skin of fuseSkinned(c)) {
      const ink = new THREE.SkinnedMesh(skin.geometry, allyInk);
      ink.bind(skin.skeleton, skin.bindMatrix); ink.position.copy(skin.position); ink.quaternion.copy(skin.quaternion); ink.scale.copy(skin.scale);
      ink.frustumCulled = false; ink.renderOrder = 1; skin.renderOrder = 2; skin.parent.add(ink);
    }
  };
  for (const h of HERO) { h.c = await char(h.file, 1.0); prepareHero(h.c); for (const w of h.weapons) await equip(h.c, ...w); g.add(h.c.wrap); h.c.play('Idle_A'); h.x = 0; h.z = 0; h.moving = false; h.ry = 0; }
  let leader = HERO[0], combat = null, econ = null, build = null, upg = null, bots = null, hunt = null, net = null, coach = null, commander = null, slowMul = 1, heroSpd = 1;
  // Every class can wear a few different characters (see fx-heroes.js); same animations, different look. Loaded the first time they are picked.
  const LOOKS = {};
  for (const r of ROSTER) (LOOKS[r.cls] ||= []).push([r.file, r.label, r.weapons]);
  const looks = new Map(HERO.map((h) => [h.file, h.c]));
  const lookSeq = new Map();
  const setLook = async (name, file) => {
    const h = HERO.find((x) => x.name === name), L = LOOKS[name]?.find((x) => x[0] === file); if (!h || !L || h.file === file) return;
    const seq = (lookSeq.get(name) || 0) + 1; lookSeq.set(name, seq);
    let c = looks.get(file);
    if (!c) { c = await char(file, 1.0); prepareHero(c); for (const w of L[2]) await equip(c, ...w); g.add(c.wrap); c.wrap.visible = false; c.mixer.sleep = true; looks.set(file, c); }
    if (lookSeq.get(name) !== seq) return;
    const old = h.c; c.wrap.position.copy(old.wrap.position); c.wrap.rotation.y = old.wrap.rotation.y; c.wrap.visible = old.wrap.visible; c.mixer.sleep = !old.wrap.visible;
    old.wrap.visible = false; old.mixer.sleep = true; h.c = c; h.file = file; h.disp = L[1]; h.tip = null; h.was = null; c.play('Idle_A', { fade: 0 });
  };
  const skelPool = [], skelUsed = []; let golemC = null, wookarC = null;
  const skel = async () => {
    let c = skelPool.pop();
    if (!c) { c = await char('Skeleton_Warrior.glb', 1.0); fuseSkinned(c); await equip(c, 'Skeleton_Blade.gltf', 'r'); await equip(c, 'Skeleton_Shield_Small_A.gltf', 'l'); }
    g.add(c.wrap); skelUsed.push(c); c.wrap.scale.setScalar(1); c.wrap.visible = false; c.mixer.sleep = true; return c;
  };

  // ------------------------------------------------------------------ UI
  const css = document.createElement('style');
  const wxHudHide = `body.in-run .cb-run,body.in-run .cb-xp,body.in-run .ec-bar > :not(.ec-goal){display:none !important}
  body.in-run .wx-hud{display:none}
  body.in-run .wx-hud.open{display:block !important}
  body.in-run .cb-boss{top:64px !important}
  body.in-run .st-gear{top:7px;right:8px;width:38px;height:38px;font-size:19px}
  body.in-run .wx-mini{top:88px !important;border-radius:0 0 10px 10px !important;border-color:rgba(159,216,255,.22) !important}
  /* B · P · V · C tray under the minimap: equal columns for whichever buttons are live (no empty slot), each an obvious button:
     a big tinted glyph, a one-word label and a gold keycap; --c is the button's accent (set by its owner module) */
  .hi-tray{position:absolute;right:10px;top:var(--dock-top,276px);display:none;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:6px;z-index:8;pointer-events:none;box-sizing:border-box}
  body.in-run .hi-tray{display:grid}
  .hi-tray > *{--c:#9fd8ff;position:relative !important;transform:none;pointer-events:auto;cursor:pointer;user-select:none;box-sizing:border-box;min-width:0;min-height:60px;padding:9px 3px 7px !important;border-radius:12px !important;
    display:flex !important;flex-direction:column !important;align-items:center !important;justify-content:center !important;gap:4px;text-align:center;color:#eef4ff !important;font:800 12px/1 system-ui,sans-serif !important;
    background:linear-gradient(180deg,color-mix(in srgb,var(--c) 15%,#162033),#0b111d 88%) !important;border:1.5px solid color-mix(in srgb,var(--c) 50%,transparent) !important;
    box-shadow:0 6px 16px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.09);transition:transform .22s cubic-bezier(.3,1.7,.5,1),border-color .12s,box-shadow .15s,background .15s}
  .hi-tray > *:hover{transform:translateY(-2px);border-color:var(--c) !important;box-shadow:0 10px 22px rgba(0,0,0,.5),0 0 14px -4px var(--c),inset 0 1px 0 rgba(255,255,255,.14)}
  .hi-tray > *:active{transform:translateY(1px) scale(.96);transition-duration:.06s}
  .hi-tray > *[style*="display: none"],.hi-tray > *[style*="display:none"]{display:none !important}
  .hi-tray > *.open{background:linear-gradient(180deg,color-mix(in srgb,var(--c) 34%,#162033),color-mix(in srgb,var(--c) 10%,#0b111d)) !important;border-color:var(--c) !important;box-shadow:0 0 0 1.5px var(--c),0 8px 20px rgba(0,0,0,.5)}
  .hi-tray .dk-i{display:block;width:26px;height:26px;color:var(--c);filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))}
  .hi-tray .dk-i svg{display:block;width:100%;height:100%}
  .hi-tray .dk-l{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:800 12px/1.1 system-ui,sans-serif;letter-spacing:.01em;color:#eef4ff;text-shadow:0 1px 2px rgba(0,0,0,.6)}
  .hi-tray .dk-k{position:absolute;left:5px;top:5px;min-width:19px;height:19px;padding:0 4px;box-sizing:border-box;display:grid;place-items:center;border-radius:5px;
    background:linear-gradient(180deg,#fff6cf,#ffd34d 58%,#eab01c);color:#241a00;font:900 11.5px/1 system-ui,sans-serif;border-bottom:2px solid #a8740a;box-shadow:0 1px 3px rgba(0,0,0,.55)}
  .hi-tray .dk-b{position:absolute;top:-7px;right:-5px;min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:999px;background:#ffd34d;color:#1b1200;font:900 11px/20px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #0b111d,0 2px 6px rgba(0,0,0,.5)}
  .hi-tray > [data-tip]::after{content:attr(data-tip);position:absolute;right:0;top:calc(100% + 8px);width:max-content;max-width:250px;padding:7px 10px;border-radius:9px;background:rgba(10,16,28,.97);border:1px solid color-mix(in srgb,var(--c) 55%,transparent);
    color:#e8f0ff;font:600 12px/1.35 system-ui,sans-serif;text-align:left;white-space:normal;box-shadow:0 10px 24px rgba(0,0,0,.55);opacity:0;transform:translateY(-4px);pointer-events:none;transition:opacity .1s,transform .14s;z-index:3}
  .hi-tray > [data-tip]:hover::after{opacity:1;transform:none;transition-delay:.25s}
  .hi-tray > .open[data-tip]::after{display:none}
  .hi-drawer{position:absolute;right:10px;top:var(--dock-bottom,324px);max-height:calc(100vh - var(--dock-bottom,324px) - 14px);overflow-y:auto;overflow-x:hidden;z-index:9;pointer-events:auto;background:rgba(10,16,28,.95);border:1px solid rgba(159,216,255,.26);border-radius:13px;box-shadow:0 16px 44px rgba(0,0,0,.62)}
  .hi-spec-pill{position:absolute;left:50%;top:50px;transform:translateX(-50%);display:none;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;background:rgba(10,18,34,.9);border:1.5px solid rgba(159,216,255,.6);color:#dff4ff;font:800 11.5px system-ui,sans-serif;letter-spacing:.02em;box-shadow:0 8px 24px rgba(0,0,0,.45);z-index:12;pointer-events:none;white-space:nowrap}
  .hi-spec-pill b{color:#7dffa0}
  body.is-spectating .hi-spec-pill{display:inline-flex}
  body.is-spectating .hi-tray,
  body.is-spectating .sq-dock,
  body.is-spectating .hi-drawer,
  body.is-spectating .cb-dock,
  body.is-spectating .cb-xp,
  body.is-spectating .cb-tgt,
  body.is-spectating .cb-rez,
  body.is-spectating .up-qbar,
  body.is-spectating .up-card,
  body.is-spectating .up-modal,
  body.is-spectating .bd-bar,
  body.is-spectating .bd-card,
  body.is-spectating .bd-ghost,
  body.is-spectating .ec-bar,
  body.is-spectating .wx-keys,
  body.is-spectating .sq-rec,
  body.is-spectating .sq-bar,
  body.is-spectating .bt-bar{display:none!important}`;
  css.textContent = `.wx{position:absolute;pointer-events:none;font:600 11px/1.2 system-ui,sans-serif;color:#fff}
  ${wxHudHide}
  .wx-hud{display:none;left:auto;right:calc(var(--mini-w,290px) + 22px);top:88px;z-index:8;pointer-events:auto;background:rgba(12,18,30,.92);border:1px solid rgba(159,216,255,.28);border-radius:12px;padding:10px 12px;min-width:196px;box-shadow:0 12px 28px rgba(0,0,0,.55);backdrop-filter:blur(6px)}
  .wx-hud.open{display:block}
  .wx-hud b{display:block;font-size:13px;margin-bottom:2px;color:#ffd34d}.wx-hud small{opacity:.72;display:block;margin-bottom:6px}
  .wx-row{display:flex;justify-content:space-between;gap:12px;opacity:.48;margin-top:3px;font-size:11.5px}.wx-row.on{opacity:1}.wx-row i{font-style:normal;display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
  .wx-toasts{right:calc(var(--mini-w,290px) + 22px);top:122px;max-width:min(520px,34vw);transition:top .25s ease;display:flex;flex-direction:column;gap:5px;align-items:flex-end;z-index:5}
  .wx-toast{background:rgba(12,18,30,.88);border:1px solid rgba(255,255,255,.22);border-left:4px solid var(--c);border-radius:8px;padding:5px 10px;font-size:12px;animation:wxin .35s ease-out, wxout .5s 3.2s forwards;backdrop-filter:blur(4px)}
  @keyframes wxin{from{transform:translateY(-14px);opacity:0}}@keyframes wxout{to{opacity:0;transform:translateY(-8px)}}
  body.rc-open .wx-toasts{top:250px}
  /* a centre banner (fx-combat, ~22% down) can reach under the toasts on narrow screens: toasts step below it while it shows */
  body.nx-ban .wx-toasts{top:calc(22vh / var(--ui,1) + 100px)}
  .wx-chip{transform:translate(-50%,-100%);background:rgba(12,18,30,.8);border:1px solid var(--c);border-radius:6px;padding:1px 5px;font-size:10px;white-space:nowrap}
  .wx-name{transform:translate(-50%,-100%);background:rgba(12,18,30,.78);border-radius:5px;padding:1px 6px;font-size:10px;border:1px solid rgba(255,255,255,.25);white-space:nowrap;display:inline-flex;align-items:center;gap:4px}.wx-lv{margin-left:4px;padding:0 5px;border-radius:4px;background:#ffd34d;color:#241a00;font-weight:800}
  /* solid dark backdrop (no backdrop blur: too costly at 4K) so the 3D world never shows through the map; it sits above the 2D overlay canvas too */
  .wx-mini{right:10px;top:64px;width:var(--mw,156px);height:var(--mh,135px);background:radial-gradient(120% 90% at 50% 40%,#16233a 0%,#0d1626 70%,#0a111e 100%);border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:4px;pointer-events:auto;z-index:6;box-shadow:0 8px 22px rgba(0,0,0,.45),inset 0 0 0 1px rgba(0,0,0,.35)}
  .wx-mini canvas{display:block;border-radius:6px;width:var(--mw,156px);height:var(--mh,135px)}
  .wx-mini-z,.wx-mini-i{position:absolute;left:7px;bottom:7px;width:26px;height:26px;padding:0;border-radius:8px;border:1px solid rgba(255,255,255,.4);background:rgba(10,16,28,.82);color:#fff;font:800 15px/1 system-ui,sans-serif;cursor:pointer;pointer-events:auto;z-index:2;display:grid;place-items:center;transition:background .12s,border-color .12s,color .12s}.wx-mini-z:hover,.wx-mini-i:hover{background:rgba(40,60,96,.95)}
  .wx-mini-i{left:38px;font:900 13.5px/1 Georgia,serif;font-style:italic}.wx-mini-i.on{border-color:#ffd34d;background:rgba(255,211,77,.24);color:#ffd34d;box-shadow:0 0 10px -2px rgba(255,211,77,.6)}
  .wx-keys{left:50%;bottom:158px;transform:translateX(-50%);background:rgba(10,16,28,.82);border:1px solid rgba(255,255,255,.15);border-radius:999px;padding:5px 14px;font:600 11px/1 system-ui,sans-serif;white-space:nowrap;opacity:0;transition:opacity .6s;pointer-events:none;z-index:5}.wx-keys.on{opacity:.92}`;
  document.head.appendChild(css);
  const ui = document.createElement('div'); ui.className = 'wx'; ui.style.cssText = 'inset:0;overflow:hidden;display:none'; stage.appendChild(ui);
  const tray = document.createElement('div'); tray.className = 'hi-tray'; ui.appendChild(tray);
  // one look for every tray button (fx-build B, fx-upgrades P/V, fx-bots C): glyph + one-word label + gold keycap (+ optional count badge)
  const TRAY_ICO = {
    build: '<rect x="9.5" y="6.5" width="11" height="5" rx="1.3" transform="rotate(45 15 9)" fill-opacity=".9"/><path d="M5 19.5 13.4 11.1" stroke-width="2.8"/><path d="M3.6 20.9l1.6-1.6" stroke-width="3.4"/>',
    perks: '<path d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill-opacity=".55"/>',
    gadgets: '<path d="M9.2 2.8h5.6M10.4 3v5.4L5.1 18.2A1.9 1.9 0 0 0 6.8 21h10.4a1.9 1.9 0 0 0 1.7-2.8L13.6 8.4V3" fill="none"/><path d="M7.4 15h9.2l1.8 3.4a.9.9 0 0 1-.8 1.3H6.4a.9.9 0 0 1-.8-1.3z" fill-opacity=".9" stroke="none"/><circle cx="11" cy="12.4" r=".9" fill-opacity="1" stroke="none"/>',
    bots: '<rect x="4.6" y="8" width="14.8" height="11.4" rx="3.2" fill-opacity=".3"/><path d="M12 8V4.8M2.6 12.2v3.4M21.4 12.2v3.4" fill="none"/><circle cx="12" cy="3.9" r="1.5" fill-opacity="1" stroke="none"/><circle cx="9.2" cy="13.4" r="1.7" fill-opacity="1" stroke="none"/><circle cx="14.8" cy="13.4" r="1.7" fill-opacity="1" stroke="none"/>',
  };
  tray.btn = (icon, label, key, badge = '', badgeStyle = '') => `<span class="dk-i"><svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="currentColor" fill-opacity=".3">${TRAY_ICO[icon] || TRAY_ICO.perks}</svg></span><span class="dk-l">${label}</span><kbd class="dk-k">${key}</kbd>${badge !== '' && badge != null ? `<span class="dk-b"${badgeStyle ? ` style="${badgeStyle}"` : ''}>${badge}</span>` : ''}`;
  const specPill = document.createElement('div'); specPill.className = 'hi-spec-pill'; specPill.innerHTML = '<b>✦ EXTRACTED · SPECTATING</b><span>WASD / Right-Drag to roam · Scroll to zoom</span>'; ui.appendChild(specPill);
  const syncDockPos = () => {
    const m = stage.querySelector('.wx-mini');
    if (!m) return;
    const mr = m.getBoundingClientRect(), sr = stage.getBoundingClientRect();
    // the tray and the drawers zoom with the HUD (--ui), so visual px measured here go back to their own CSS px
    const Z = window.__uiZ || 1, w = Math.max(220, Math.round(mr.width / Z));
    const baseTop = Math.max(52, Math.round((mr.bottom - sr.top) / Z) + 6);
    const botDock = stage.querySelector('.sq-dock');
    let dockTop = baseTop;
    if (botDock) {
      botDock.style.width = w + 'px';
      stage.style.setProperty('--botbar-top', baseTop + 'px');
      if (botDock.classList.contains('has-ai') && document.body.classList.contains('in-run')) {
        const bh = Math.round(botDock.getBoundingClientRect().height / Z) || 90;
        dockTop = baseTop + bh + 6;
      }
    }
    tray.style.width = w + 'px'; stage.style.setProperty('--mini-w', Math.round(mr.width / Z) + 'px');
    stage.style.setProperty('--dock-top', dockTop + 'px');
    stage.style.setProperty('--dock-bottom', (dockTop + 68) + 'px');
  };
  new ResizeObserver(syncDockPos).observe(stage);
  window.__syncDock = syncDockPos;
  window.__closeDrawers = (keep) => {
    if (keep !== 'build') window.__build?.open_?.(false);
    if (keep !== 'perks') window.__upg?.setTeam?.(false);
    if (keep !== 'gadgets') window.__upg?.setShop?.(false);
    if (keep !== 'bots') window.__bots?.setWheel?.(false);
  };
  window.__anyDrawerOpen = (except) => {
    if (except !== 'build' && window.__build?.open) return true;
    if (except !== 'perks' && window.__upg?.teamOpen) return true;
    if (except !== 'gadgets' && window.__upg?.shop) return true;
    if (except !== 'bots' && window.__bots?.open) return true;
    if (document.querySelector('.so-wrap.on, .tn.on, .hm-modal.on, .lb.on, .nt.on, .nt-rename[open]')) return true;
    const chat = document.querySelector('.nt-chat');
    if (chat && chat.style.display === 'block') return true;
    return false;
  };
  const hudEl = document.createElement('div'); hudEl.className = 'wx wx-hud'; ui.appendChild(hudEl);
  const toasts = document.createElement('div'); toasts.className = 'wx wx-toasts'; ui.appendChild(toasts);
  const keysEl = document.createElement('div'); keysEl.className = 'wx wx-keys'; const KEYS0 = 'WASD move · Q E R cast · F harvest · B build · F1–F5 squad · M map · O settings'; keysEl.textContent = KEYS0; ui.appendChild(keysEl);
  // short one-line reminder that fades out cleanly after 6 seconds
  let keysT = 0; const showKeys = (t, sec = 6) => { keysEl.textContent = t || KEYS0; keysEl.classList.add('on'); clearTimeout(keysT); keysT = setTimeout(() => keysEl.classList.remove('on'), sec * 1000); };
  showKeys(KEYS0, 6);
  const miniEl = document.createElement('div'); miniEl.className = 'wx wx-mini'; const mini = document.createElement('canvas'); mini.width = 520; mini.height = 450; mini.style.cssText = ''; miniEl.appendChild(mini); ui.appendChild(miniEl);
  // the minimap grows with the screen (about a fifth of the width, never taller than a third of the height)
  const fitMini = () => {
    const Z = window.__uiZ || 1, w = stage.clientWidth / Z, h = stage.clientHeight / Z;
    const mw = Math.round(Math.max(156, Math.min(440, w * 0.21, h * 0.34 * 156 / 135))), mh = Math.round(mw * 135 / 156);
    miniEl.style.setProperty('--mw', mw + 'px'); miniEl.style.setProperty('--mh', mh + 'px');
    for (const canvas of [mini, viewC]) {
      const px = Math.max(1, Math.round(mw * Z * devicePixelRatio)), py = Math.max(1, Math.round(mh * Z * devicePixelRatio));
      if (canvas.width !== px || canvas.height !== py) { canvas.width = px; canvas.height = py; }
      canvas.getContext('2d').setTransform(px / 520, 0, 0, py / 450, 0, 0);
    }
  };
  let miniOn = true; miniEl.style.display = 'block';
  // camera view box on the minimap (drawn every frame on its own layer) with a yellow arrow on its top edge showing which way the camera looks; the minimap itself always keeps north at the top
  const viewC = document.createElement('canvas'); viewC.width = 520; viewC.height = 450; viewC.style.cssText = 'position:absolute;left:4px;top:4px;width:var(--mw,156px);height:var(--mh,135px);pointer-events:none'; miniEl.appendChild(viewC); fitMini(); new ResizeObserver(fitMini).observe(stage); addEventListener('ui-scale', () => { fitMini(); requestAnimationFrame(() => syncDockPos()); });
  const chips = [];
  const addChip = (cls, html, color, pos, vis, persistent = false) => { const el = document.createElement('div'); el.className = 'wx ' + cls; el.style.setProperty('--c', color); el.innerHTML = html; ui.appendChild(el); chips.push({ el, pos, vis, persistent }); return el; };
  // toasts are for passing events only: the Next strip swallows the ones that repeat it, and a repeat of a showing toast just restarts it
  const toast = (html, color) => {
    if (window.__nudge?.swallow?.(html)) return;
    const same = [...toasts.children].find((x) => x._h === html);
    if (same) { same.remove(); clearTimeout(same._t); }
    const t = document.createElement('div'); t.className = 'wx-toast'; t.style.setProperty('--c', color); t.innerHTML = html; t._h = html; toasts.appendChild(t); while (toasts.children.length > 3) toasts.firstChild.remove(); t._t = setTimeout(() => t.remove(), 4000);
  };
  HERO.forEach((h) => { addChip('wx-name', h.name, '#fff', V(), () => h.c.wrap.visible)._h = h; });
  // extra heroes (AI teammates now, other players online): they are driven by the combat layer, which sets x, z, ry and the animation
  const ALLY = [];
  const makeHero = async (file, name) => {
    const r = ROSTER.find((x) => x.file === file);
    const reuse = ALLY.find((a) => a.gone && a.file === file);
    if (reuse) {
      reuse.gone = false; reuse.name = name || r.label; reuse.disp = name || r.label;
      reuse.x = 0; reuse.z = 0; reuse.ry = 0; reuse.moving = false; reuse.was = null; reuse.lv = 0;
      reuse.c.resetPose?.(); reuse.c.wrap.userData.tomb = false; reuse.c.wrap.visible = true; reuse.c.mixer.sleep = false; reuse.c.play('Idle_A', { fade: 0 });
      return reuse;
    }
    const h = { name: name || r.label, disp: name || r.label, file, ally: true, x: 0, z: 0, ry: 0, moving: false, was: null, lv: 0, gone: false };
    h.c = await char(file, 1.0); prepareHero(h.c); for (const w of r.weapons) await equip(h.c, ...w); g.add(h.c.wrap);
    h.c.play('Idle_A', { fade: 0 });
    h.c.wrap.visible = false;
    addChip('wx-name wx-ally', String(h.name || '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])), '#9fd8ff', V(), () => h.c.wrap.visible && !h.gone)._h = h; ALLY.push(h); return h;
  };
  const dropHero = (h) => { if (!h) return; h.gone = true; h.c.wrap.visible = false; h.c.mixer.sleep = true; };
  const clearAllies = () => {
    for (const a of ALLY) dropHero(a);
    const activeWraps = new Set(HERO.map((h) => h.c));
    for (const c of looks.values()) if (!activeWraps.has(c)) { c.wrap.visible = false; c.mixer.sleep = true; }
  };
  const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  // ------------------------------------------------------------------ build a world
  const lootBeam = [0, 1, 2].map(() => lightColumn(things, { color: 0xfff0c0, r: 0.5, h: 7, gain: 0.8 })); let beamI = 0;
  const gY = (t, x, z) => groundY(t, x, z);
  let seed = 7, clock = 0, found = null, ents = [], cloudItems = [], nodeSpark = 0, speedMul = 1, buildings = [], freeCam = false, fogOn = true, gen = 0;
  // the party's breadcrumb path; seeded with a zig-zag behind the leader so idle heroes stand staggered instead of stacked
  const trail = [];
  const seedTrail = (x, z) => {
    trail.length = 0; let s = 0, px = 0, pz = 0;
    for (const [dx, dz] of [[-1.0, 1.9], [1.1, 0.6], [0, 0]]) { if (trail.length) s += Math.hypot(dx - px, dz - pz); trail.push({ x: x + dx, z: z + dz, s }); px = dx; pz = dz; }
  };
  seedTrail(0, 0);

  const clearWorld = () => {
    for (const e of fading) paintLandmark(e, 1);
    fading.clear();
    combat?.reset(); econ?.reset(); build?.reset();
    for (const o of [...terrain.children]) {
      terrain.remove(o);
      if (o.userData?.ownFlow) { o.geometry?.dispose?.(); o.material?.dispose?.(); }
      o.dispose?.();
    }
    for (const o of [...things.children]) { if (!o.userData?.keepInWorld && !lootBeam.some((b) => b.g === o)) things.remove(o); }
    for (const c of skelUsed.splice(0)) { c.wrap.visible = false; c.mixer.sleep = true; c.wrap.removeFromParent(); skelPool.push(c); }
    const keepChip = (c) => c.persistent || c.el._h;
    chips.filter((c) => !keepChip(c)).forEach((c) => c.el.remove()); chips.splice(0, chips.length, ...chips.filter(keepChip));
    if (golemC) { golemC.wrap.visible = false; golemC.mixer.sleep = true; }
    if (wookarC) { wookarC.wrap.visible = false; wookarC.mixer.sleep = true; }
    for (const pm of portalMats) pm.dispose?.();
    ents = []; cloudItems = []; buildings = []; portalMats.length = 0; springs.length = 0;
  };

  // A plank bridge sized for the characters: about 1.3 wide and a little over one hex long, gently arched, with rails and posts.
  // It follows the road across the river tile (which is one of the three hex axes), so it always lines up with the road tiles either side.
  const bridgeMat = applyFog(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, flatShading: true })), boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const buildBridges = (list) => {
    if (!list.length) return;
    const parts = [], arch = (s) => 0.07 + 0.13 * (1 - (s / 1.1) ** 2), pitchAt = (s) => Math.atan(-0.26 * s / 1.21);
    for (const t of list) {
      const dv = DIRS[t.cross.axis], ux0 = 2 * dv[0] + dv[1], uz0 = 1.7320508 * dv[1], len = Math.hypot(ux0, uz0), ux = ux0 / len, uz = uz0 / len, yaw = Math.atan2(-uz, ux);
      const put = (s, lat, y, sx, sy, sz, col, tilt = true) => parts.push({ x: t.x + ux * s - uz * lat, y, z: t.z + uz * s + ux * lat, yaw, pitch: tilt ? pitchAt(s) : 0, sx, sy, sz, col: new THREE.Color(col).multiplyScalar(0.92 + Math.random() * 0.14) });
      for (let s = -1.0; s <= 1.001; s += 0.2) put(s, 0, arch(s) - 0.03, 0.18, 0.06, 1.3, 0xb48a58);
      for (let s = -0.9; s <= 0.901; s += 0.3) for (const lat of [-0.62, 0.62]) put(s, lat, arch(s) + 0.3, 0.34, 0.06, 0.06, 0x8c6038);
      for (let s = -1.0; s <= 1.001; s += 0.5) for (const lat of [-0.62, 0.62]) put(s, lat, arch(s) + 0.14, 0.09, 0.36, 0.09, 0x6c4828, false);
    }
    const im = new THREE.InstancedMesh(boxGeo, bridgeMat, parts.length), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), zAx = new THREE.Vector3(0, 0, 1);
    parts.forEach((p, i) => { qa.setFromAxisAngle(_y, p.yaw); qb.setFromAxisAngle(zAx, p.pitch); qa.multiply(qb); _m.compose(_p.set(p.x, p.y, p.z), qa, _s.set(p.sx, p.sy, p.sz)); im.setMatrixAt(i, _m); im.setColorAt(i, p.col); });
    im.computeBoundingSphere(); im.boundingSphere.radius += 2; im.frustumCulled = true; im.castShadow = true; im.receiveShadow = true; terrain.add(im);
  };

  // Cliff edges: wherever two neighbouring tiles stand at different heights (and no ramp joins them) the party cannot step across.
  // A pale chalky lip runs along the top of the drop and a dark band of shadow lies along its foot, so the wall reads at a glance.
  const lipMat = applyFog(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, emissive: 0x6b5a38, emissiveIntensity: 0.5, flatShading: true }));
  // the shadow at the foot is a soft gaussian falloff painted on a flat strip: darkest against the wall, fading smoothly to nothing, with feathered ends
  const shadowTex = (() => {
    const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d'), im = x.createImageData(N, N);
    const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = i / (N - 1), v = Math.abs(j / (N - 1) - 0.5) * 2, a = Math.exp(-((u / 0.42) ** 2)) * (1 - ss(0.55, 1, v)) * (1 - ss(0.82, 1, u)), k = (j * N + i) * 4;
      im.data[k] = im.data[k + 1] = im.data[k + 2] = 255; im.data[k + 3] = Math.round(255 * a);
    }
    x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  })();
  const shadowMat = applyFog(new THREE.MeshBasicMaterial({ color: 0x120c06, map: shadowTex, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const buildCliffs = (tiles, W) => {
    const parts = [], shades = [];
    for (const t of tiles) {
      if (t.type === 'water' || t.type === 'mountain' || t.ramp) continue;
      for (let k = 0; k < 6; k++) {
        const n = at2(W, t, k); if (!n || n.type === 'water' || n.type === 'mountain' || n.ramp || n.lv >= t.lv) continue;
        const ux0 = 2 * DIRS[k][0] + DIRS[k][1], uz0 = 1.7320508 * DIRS[k][1], len = Math.hypot(ux0, uz0), ux = ux0 / len, uz = uz0 / len, yaw = Math.atan2(-uz, ux);
        parts.push({ x: t.x + ux * 0.95, y: t.y + 0.022, z: t.z + uz * 0.95, yaw, sx: 0.085, sy: 0.045, sz: 1.12, col: new THREE.Color(0xf0e2bc).multiplyScalar(0.9 + Math.random() * 0.2) });
        shades.push({ x: t.x + ux * 1.5, y: n.y + 0.03, z: t.z + uz * 1.5, yaw });
      }
    }
    if (!parts.length) return;
    const im = new THREE.InstancedMesh(boxGeo, lipMat, parts.length), q = new THREE.Quaternion();
    parts.forEach((p, i) => { q.setFromAxisAngle(_y, p.yaw); _m.compose(_p.set(p.x, p.y, p.z), q, _s.set(p.sx, p.sy, p.sz)); im.setMatrixAt(i, _m); im.setColorAt(i, p.col); });
    im.computeBoundingSphere(); im.boundingSphere.radius += 2; im.frustumCulled = true; im.receiveShadow = true; terrain.add(im);
    const sm = new THREE.InstancedMesh(shadowGeo, shadowMat, shades.length);
    shades.forEach((p, i) => { q.setFromAxisAngle(_y, p.yaw); _m.compose(_p.set(p.x, p.y, p.z), q, _s.set(1.1, 1, 1.7)); sm.setMatrixAt(i, _m); });
    sm.computeBoundingSphere(); sm.boundingSphere.radius += 2; sm.frustumCulled = true; sm.renderOrder = 2; terrain.add(sm);
  };
  const at2 = (W, t, k) => W.map.get((t.q + DIRS[k][0]) + ',' + (t.r + DIRS[k][1]));

  // Builds run one at a time: a map still loading when a newer one is asked for used to land its tiles, bridges and ore in the sea after the newer map was cleared.
  let building = Promise.resolve();
  const newWorld = (s) => {
    const my = ++gen; window.__building = (window.__building || 0) + 1; window.fxBusy?.('Building the island…');
    building = building.then(() => buildWorld(s, my)).catch((e) => console.error(e)).finally(() => { if (!--window.__building && !window.__bootHolding) window.fxBusy?.(null); });
    return building;
  };
  const buildWorld = async (s, my) => {
    if (my !== gen) return;
    seed = s; found = null; ents = []; miniView = null; W = generate(s, { R: MAP_R }); W.tiles.forEach((t, i) => { t.i = i; }); // the dedicated server generates with the same MAP_R, so both see one island
    islandR = W.tiles.reduce((m, t) => (t.type === 'water' ? m : Math.max(m, Math.hypot(t.x, t.z))), 0) + 4;
    visHex = new Uint8Array(W.tiles.length); pixHex.fill(-1);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const h = fromWorld(O0 + (i + 0.5) * CELL, O0 + (j + 0.5) * CELL), t = W.map.get(h.q + ',' + h.r); if (t) pixHex[j * N + i] = t.i; }
    Rf.fill(0); Gf.fill(0); tg.fill(0); lastKey = ''; revealAll = false; fogOn = true; uni.fogOn.value = 1; clock = 0; clearWorld();
    const rng = mulberry32(s * 31 + 7), pick = (a) => a[Math.floor(rng() * a.length)], items = [];
    const add = (file, x, y, z, sc = 1, ry = rng() * Math.PI * 2) => { const it = { file, x, y, z, s: sc, ry }; items.push(it); return it; };
    const kinds = { wood: 'trees_A_cut.gltf', stone: 'rock_single_B.gltf' }, FOREST = ['trees_A_large.gltf', 'trees_B_large.gltf', 'trees_B_medium.gltf', 'trees_A_medium.gltf'], bridges = [];
    const riverS = new Map(); W.rivers.forEach((run, ri) => { let s = 0; run.forEach((t) => { riverS.set(t, [s, ri]); const r = t.river; s += r.in !== null && (r.in + 3) % 6 !== r.out ? 1.8138 : 2; }); });
    const hs = W.tiles.filter((t) => t.type !== 'water').map((t) => t.h), h0 = Math.min(...hs), h1 = Math.max(...hs);
    for (const t of W.tiles) {
      const { x, z } = t; t.decor = [];
      const T = t.tile, flat = t.type === 'water' && (!t.river || T.f.includes('mouth')), // open sea and river mouths share one steady shade, so no lighter hex patches and no seam where the river meets the sea
        tone = (amt) => { if (flat) return new THREE.Color(0.97, 0.97, 0.97); const k = 0.9 + 0.13 * clamp((t.h - h0) / (h1 - h0 || 1)) + (rng() - 0.5) * amt; return new THREE.Color(k, k, k); };
      { const ti = add(T.f + '.gltf', x, t.y, z, 1, T.rot * Math.PI / 3); ti.season = T.season; ti.col = tone(0.07); if (t.river && T.f.startsWith('hex_river')) ti.flow = flowOf(t, T.f, ...(riverS.get(t) || [0, 0])); if (t.lv > 0) { const fi = add('hex_grass_bottom.gltf', x, t.y - 1, z, 1, 0); fi.season = T.season; fi.col = ti.col; } }
      if (t.type === 'bridge') bridges.push(t);
      const d = (file, ox, oz, sc, y = 0, ry) => { if (t.ramp) return; const it = add(file, x + ox, y + t.y, z + oz, sc, ry); it.season = t.season; it.col = tone(0.16); t.decor.push(it); };
      if (t.river && t.river.in === null && T.f.startsWith('hex_river')) { // spring: a rim of rocks behind the pool, with mist rising off it
        const o = dirXZ(t.river.out), base = Math.atan2(-o[1], -o[0]); springs.push(t);
        [-1.1, -0.55, 0, 0.55, 1.1].forEach((da, i) => d(['rock_single_A.gltf', 'rock_single_C.gltf', 'rock_single_E.gltf', 'rock_single_B.gltf', 'rock_single_D.gltf'][i], Math.cos(base + da) * 0.95, Math.sin(base + da) * 0.95, 0.8 + (i % 2) * 0.35, 0, rng() * 6));
      }
      const nbs = W.nb(t), nF = nbs.filter((n) => n.type === 'forest').length, nR = nbs.filter((n) => n.type === 'hill' || n.type === 'mountain').length, atBridge = t.type === 'bridge' || nbs.some((n) => n.type === 'bridge'), plain = !atBridge && !t.node && !t.portal && !t.boss && !t.mini && !t.camp && !t.poi && !t.scenery;
      if (t.node) {
        const k = t.node.kind, K = k[0].toUpperCase() + k.slice(1);
        if (k === 'wood') { d(kinds.wood, -0.4, -0.3, 1); d('Wood_Log_Stack.gltf', 0.25, 0.2, 0.55); }
        else if (k === 'stone') { d('Stone_Chunks_Large.gltf', 0, 0, 0.85); d(kinds.stone, 0.6, -0.5, 0.9); }
        else if (k === 'gems') { d('Gems_Pile_Large.gltf', 0, 0, 1.1); d('rock_single_C.gltf', -0.6, 0.5, 0.9); }
        else { d(`${K}_Nuggets.gltf`, 0, 0.1, 1.4); d(`${K}_Nugget_Large.gltf`, 0.45, -0.35, 1.3); d('rock_single_D.gltf', -0.6, -0.4, 0.9); }
      } else if (t.type === 'forest' && plain) { d(pick(FOREST), 0, 0, 0.95 + rng() * 0.2); for (let k = rng() * 2.2 | 0; k >= 0; k--) d(pick(['tree_single_A.gltf', 'tree_single_B.gltf']), rand(-0.7, 0.7), rand(-0.6, 0.6), rand(0.85, 1.15)); }
      else if (t.type === 'hill' && plain) {
        // a plateau: flat ground up on a ledge, dotted with boulders and a few windswept trees (nothing tall enough to hide a hero)
        for (let k = 0; k < 3; k++) { if (rng() < 0.55) d(pick(['rock_single_A.gltf', 'rock_single_B.gltf', 'rock_single_C.gltf', 'rock_single_D.gltf', 'rock_single_E.gltf']), rand(-0.8, 0.8), rand(-0.7, 0.7), rand(0.8, 1.5)); else if (t.m > 0.45) d(pick(['tree_single_A.gltf', 'tree_single_B.gltf', 'trees_A_small.gltf']), rand(-0.8, 0.8), rand(-0.7, 0.7), rand(0.85, 1.15)); }
      }
      else if (t.type === 'mountain') {
        // taller with elevation (0.85x at the foot of a range up to ~2.1x on the highest crown), in steps so identical stretches share one batch
        const tall = (Math.round((0.85 + t.elev * 1.25) * 5) / 5).toFixed(1);
        // the "grass" crown is the snow cap on a winter tile (the winter palette turns its green to white); bare rock has no crown at all.
        // Below the snow line: wooded foothill peaks, then bare rock above the tree line.
        const wooded = t.elev < W.snowLine * 0.55 && t.season !== 3, tail = t.snow ? '_grass.gltf' : wooded ? (t.m > 0.5 ? '_grass_trees.gltf' : '_grass.gltf') : '.gltf';
        d(pick(['mountain_A', 'mountain_B', 'mountain_C']) + tail + '@' + tall, 0, 0, 1 + rng() * 0.2);
      }
      else if (t.river) { if (!atBridge && !T.f.includes('mouth') && rng() < 0.18) d(pick(['waterlily_A.gltf', 'waterlily_B.gltf']), rand(-0.4, 0.4), rand(-0.3, 0.3), 1, -0.05); }
      else if (plain && t.type === 'grass' && !t.shore && !(t.road && t.road.size) && t.d > 1) {
        // woodland thins out into scattered trees at its edge, and loose rocks gather at the foot of hills and mountains
        for (let k = 0; k < 2; k++) {
          if (rng() < 0.1 + 0.13 * nF) d(pick(['tree_single_A.gltf', 'tree_single_B.gltf', 'trees_A_small.gltf', 'trees_B_small.gltf']), rand(-0.7, 0.7), rand(-0.6, 0.6), rand(0.85, 1.2));
          else if (rng() < 0.05 + 0.1 * nR) d(pick(['rock_single_A.gltf', 'rock_single_B.gltf', 'rock_single_C.gltf', 'rock_single_D.gltf', 'rock_single_E.gltf']), rand(-0.7, 0.7), rand(-0.6, 0.6), rand(0.7, 1.3));
        }
      }
    }
    { // open sea beyond the generated rim, so the coast never shows a hex-shaped edge against the empty backdrop
      // only a few rings of sea; the shader fades them into the backdrop (see applyFog), so there is no visible edge
      // the fade runs by hex distance, and a round coast reaches ~1.15x R hexes on the diagonals: start it past the farthest land
      const have = new Set(W.tiles.map((t) => t.q + ',' + t.r)), maxHD = W.tiles.reduce((m, t) => (t.type === 'water' ? m : Math.max(m, hexDist(0, 0, t.q, t.r))), 0), RS = maxHD + 9;
      uni.edgeA.value = maxHD + 1.5; uni.edgeB.value = RS - 1;
      for (let q = -RS; q <= RS; q++) for (let r = -RS; r <= RS; r++) {
        if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) > RS || have.has(q + ',' + r)) continue;
        const it = add('hex_water.gltf', 2 * q + r, 0, 1.7320508 * r, 1, 0); it.col = new THREE.Color(0.97, 0.97, 0.97);
      }
    }
    await batch(items, terrain, { chunk: 26, cast: (f) => /Wood/.test(f) });
    buildBridges(bridges); buildCliffs(W.tiles, W);
    if (my !== gen) return;

    // clouds over everything unexplored (chunked 26x26 so off-screen clouds are frustum-culled with low draw-call count!)
    const cl = [];
    for (const t of W.tiles) { const ci = { file: pick(['cloud_big.gltf', 'cloud_big.gltf', 'cloud_small.gltf']), x: t.x + rand(-0.5, 0.5), y: 1.5 + t.y + rng() * 0.4, z: t.z + rand(-0.4, 0.4), s: 0.78 + rng() * 0.22, ry: rng() * 6.28, t, base: 0, cur: 1 }; ci.base = ci.s; ci.y0 = ci.y; cl.push(ci); }
    const cloudMeshes = await batch(cl, terrain, { chunk: 26, plain: (m) => new THREE.MeshStandardMaterial({ color: 0xe4ecff, emissive: 0x3a4666, roughness: 1, flatShading: true, fog: true }) });
    const slots = new Map(cloudMeshes.map((im) => [im, []]));
    for (const it of cl) for (const r of it.refs) { r.slots = slots.get(r.im); r.slots[r.i] = r; }
    for (const c of cloudMeshes) { c.castShadow = false; c.receiveShadow = false; }
    cloudItems = cl;

    // things you can find
    const gAt = (x, z) => { const h = fromWorld(x, z); return groundY(W.map.get(h.q + ',' + h.r), x, z); };
    const mk = async (file, x, z, sc, ry = 0) => { const o = await islandProp(file); o.position.set(x, gAt(x, z), z); o.scale.setScalar(sc); o.rotation.y = ry; things.add(o); return o; };
    for (const t of W.tiles) {
      if (t.portal) {
        const e = { kind: 'portal', t, name: 'Spawn portal', color: '#c070ff', abbr: '☠' }, gate = await mk('arch_gate.gltf', t.x, t.z, 0.55, Math.atan2(-t.x, -t.z)); e.stat = [gate]; e.gate = gate; ents.push(e);
        const gl = gate.getObjectByName('arch_gate_left'), gr = gate.getObjectByName('arch_gate_right'); if (gl && gr) { gl.position.x *= 1.9; gr.position.x *= 1.9; }
        const pm = portalMat(); pm.uniforms.uA.value.set(0x7a2cff); pm.uniforms.uB.value.set(0xd08aff); pm.uniforms.uT.value = rng() * 50; portalMats.push(pm);
        const disc = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 3.7), pm); disc.position.set(0, 2.1, 0); gate.add(disc); e.pm = pm;
      }
      if (t.boss) { const e = { kind: 'boss', t, name: 'Boss lair', color: '#ff5a5a', abbr: '♛' }, tw = await mk('building_watchtower_red.gltf', t.x + 0.9, t.z + 0.6, 1.2, 0); const b = golemC || (golemC = await char('Skeleton_Golem.glb', 2.6)); b.wrap.position.set(t.x - 0.2, t.y, t.z - 0.2); b.wrap.rotation.y = Math.atan2(-t.x, -t.z); b.play('Idle_A'); g.add(b.wrap); e.stat = [tw]; e.live = [b.wrap]; e.chars = [b]; e.golem = b; ents.push(e); }
      if (t.mini) {
        const beast = t.mini.bossId === WOOKAR.id;
        const e = { kind: 'mini', t, name: beast ? WOOKAR.name : 'Mini-boss lair', color: '#ff7a3a', abbr: '♚' }, fl = await mk('flag_red.gltf', t.x + 0.8, t.z - 0.7, 1.5);
        if (beast && !wookarC) { const rig = await char(WOOKAR.file, 1); await equip(rig, WOOKAR.weapon, 'r'); wookarC = rig; }
        const c = beast ? wookarC : await skel();
        if (beast) { g.add(c.wrap); c.resetPose?.(); }
        c.wrap.scale.setScalar(beast ? 2.45 : 1.9); c.wrap.position.set(t.x, t.y, t.z); c.wrap.rotation.y = Math.atan2(-t.x, -t.z); c.play('Idle_A', { speed: 0.8 }); e.stat = [fl]; e.live = [c.wrap]; e.chars = [c]; ents.push(e);
      }
      if (t.camp) {
        const e = { kind: 'camp', t, name: 'Guard camp', color: '#ff9a4a', abbr: '⚔' }, tent = await mk('tent.gltf', t.x - 0.3, t.z - 0.45, 1.4, rng() * 6), fl = await mk('flag_red.gltf', t.x + 0.7, t.z - 0.6, 1.3); e.stat = [tent, fl]; e.live = []; e.chars = [];
        for (let k = 0; k < t.camp.n; k++) { const c = await skel(), a = k / t.camp.n * 6.28 + 0.4; c.wrap.position.set(t.x + Math.cos(a) * 0.8, t.y, t.z + Math.sin(a) * 0.8); c.wrap.rotation.y = a + Math.PI; c.play('Idle_A', { speed: 0.7 + rng() * 0.5 }); e.live.push(c.wrap); e.chars.push(c); }
        ents.push(e);
      }
      if (t.poi) { const e = { kind: 'chest', t, name: 'Supply chest', color: '#ffd34d', abbr: '' }, ch = await mk('chest_large.gltf', t.x, t.z, 0.3, (rng() - 0.5) * 0.8); const cn = await mk('coin_stack_small.gltf', t.x + 0.62, t.z + 0.2, 0.7, rng() * 6); e.stat = [ch, cn]; ents.push(e); }
      if (t.scenery) {
        const sc = t.scenery, R6 = sc.rot * Math.PI / 3, e = { kind: 'ruin', t, name: { caravan: 'Abandoned caravan', hamlet: 'Ruined hamlet', outpost: 'Wrecked outpost' }[sc.kind], color: '#8fe0c0', abbr: '' }, st = (o) => { (e.stat ||= []).push(o); return o; };
        const at = (a, d) => [t.x + Math.cos(R6 + a) * d, t.z + Math.sin(R6 + a) * d];
        if (sc.kind === 'caravan') {
          const cart = st(await mk('cart.gltf', t.x, t.z, 1.15, R6)); cart.rotation.z = 0.14; cart.rotation.x = -0.06;
          st(await mk('crate_A_big.gltf', ...at(2.2, 0.85), 0.8, rng() * 6)); st(await mk('barrel_large.gltf', ...at(3.6, 0.8), 0.15, rng() * 6)); st(await mk('sack.gltf', ...at(1.2, 0.7), 1, rng() * 6)); st(await mk('wheelbarrow.gltf', ...at(5, 0.9), 0.9, rng() * 6));
        } else if (sc.kind === 'hamlet') {
          st(await mk('building_destroyed.gltf', ...at(0, 0.45), 1.05, R6)); const h = st(await mk('building_home_A_blue.gltf', ...at(2.5, 0.8), 0.8, R6 + 2)); h.rotation.z = 0.09;
          st(await mk('building_well_blue.gltf', ...at(4.4, 0.8), 0.9, 0)); st(await mk('haybale.gltf', ...at(5.6, 0.75), 0.9, rng() * 6)); st(await mk('fence_wood_straight.gltf', ...at(1.2, 0.95), 0.9, R6 + 1.6));
        } else {
          const w = st(await mk('building_watchtower_blue.gltf', ...at(0, 0.3), 1.0, R6)); w.rotation.z = 0.2; w.rotation.x = 0.08;
          st(await mk('building_scaffolding.gltf', ...at(0, 0.3), 1, R6)); st(await mk('tent.gltf', ...at(3, 0.85), 1.1, R6 + 3)); st(await mk('fence_wood_straight.gltf', ...at(4.6, 0.9), 0.9, R6 + 1.2)); st(await mk('crate_A_big.gltf', ...at(5.6, 0.7), 0.7, rng() * 6));
        }
        ents.push(e);
      }
      if (t.node) ents.push({ kind: 'node', t, name: RES[t.node.kind].name + ' deposit', color: RES[t.node.kind].color, abbr: RES[t.node.kind].abbr, node: t.node });
    }
    if (my !== gen) return;
    for (const sp of W.ships) {
      const b = W.map.get(sp.q + ',' + sp.r), l = W.map.get(sp.lq + ',' + sp.lr), f = W.map.get(sp.sq + ',' + sp.sr), o = await islandProp('ship_red_full.gltf'); o.scale.setScalar(0.8); things.add(o);
      ents.push({ kind: 'ship', t: { q: b.q, r: b.r, x: f.x, z: f.z }, name: 'Raider ship', color: '#5ad1ff', abbr: '⚓', live: [o], ship: { o, b, l, f, off: sp.id * 8.3, ang: 0 } });
    }
    found = Object.fromEntries(Object.keys(RES).map((k) => [k, 0])); found.portal = 0; found.boss = 0; found.mini = 0; found.camp = 0; found.chest = 0; found.ruin = 0; found.ship = 0;
    for (const e of ents) {
      e.found = false; e.pos = V(e.t.x, 0.4 + (e.t.y || 0), e.t.z);
      const amtHtml = e.node ? ` <b class="n-amt" style="margin-left:3px;color:#fff">${e.node.amount}</b>` : '';
      // deposit labels sit low on the node so harvest pops (which rise from head height) never land on them
          e.chip = addChip('wx-chip', `${iconSvg(e.kind === 'node' ? e.node.kind : e.kind, e.color, 12)}${e.abbr}${amtHtml}`, e.color, e.pos.clone().setY((e.kind === 'node' ? 0.8 : 1.7) + (e.t.y || 0)), () => (revealAll || e.found) && !e.closed && !e.opened && (!e.node || e.node.amount > 0));
    }
    // heroes start in the middle
    for (const h of HERO) { h.x = 0; h.z = 0; h.c.wrap.position.set(0, 0, 0); h.c.play('Idle_A'); }
    seedTrail(0, 0); path = []; pathRes?.(false); pathRes = null;
    updateMask(0, viewers(), true); updateMask(0, viewers(), true);
    for (const e of ents) if (e.stat || e.ship) { prepareLandmark(e, e.stat || e.live); updateLandmark(e, true); }
    renderHud(); renderRecipe(); drawMini(); drawPlan();
    camera.position.set(0, 20, 14); controls.target.set(0, 0, 0); camDelta.set(0, 0, 0); lastLx = 0; lastLz = 0;
  };

  // ------------------------------------------------------------------ hero movement along a hex path
  let path = [], pathRes = null, lastSel = null, tmpV = V();
  const SPEED = 3.6, keys = new Set(), keyV = V(), camFwd = V();
  const bridgeSideDist = (t, x, z) => {
    const dv = DIRS[t.bdir], vx = 2 * dv[0] + dv[1], vz = 1.7320508 * dv[1];
    return Math.abs((x - t.x) * vz - (z - t.z) * vx) / 2;
  };
  const walkAt = (x, z) => {
    const h = fromWorld(x, z), t = W.map.get(h.q + ',' + h.r); if (!isWalkable(t)) return false;
    if (t.type !== 'bridge') return true;
    return bridgeSideDist(t, x, z) < 0.92;
  };
  const tileAt = (x, z) => { const h = fromWorld(x, z); return W.map.get(h.q + ',' + h.r); };
  // the whole body must stand on ground, and leaving the tile it is on is only allowed where the terrain allows a step (bridges along the planks;
  // ramps are walked like a slope: you may step on or off anywhere the ground heights meet, so the low half of a ramp opens onto the flat beside it)
  const stepOk = (F, T, x, z) => (F.ramp || T.ramp) && F.type !== 'bridge' && T.type !== 'bridge' ? Math.abs(groundY(F, x, z) - groundY(T, x, z)) <= 0.2 : canStep(F, T);
  const roomAt = (x, z, fx, fz) => {
    const F = tileAt(fx, fz), C = tileAt(x, z);
    if (!walkAt(x, z)) return false;
    if (F && C && C !== F && !(hexDist(F.q, F.r, C.q, C.r) === 1 && stepOk(F, C, x, z))) return false;
    // On a bridge: never trap a unit whose side-probe clips a neighboring side-bank hex; always allow stepping back toward the plank centerline
    if (C?.type === 'bridge' || F?.type === 'bridge') {
      if (F?.type === 'bridge' && C === F && bridgeSideDist(F, x, z) < bridgeSideDist(F, fx, fz) + 0.01) return true;
      return [[0.24, 0], [-0.24, 0], [0, 0.24], [0, -0.24]].every(([a, b]) => {
        if (!walkAt(x + a, z + b)) return false;
        const T = tileAt(x + a, z + b);
        return !C || T === C || (hexDist(C.q, C.r, T.q, T.r) === 1 && stepOk(C, T, x + a, z + b));
      });
    }
    return [[0.42, 0], [-0.42, 0], [0, 0.42], [0, -0.42]].every(([a, b]) => {
      if (!walkAt(x + a, z + b)) return false;
      const T = tileAt(x + a, z + b);
      return !F || T === F || (hexDist(F.q, F.r, T.q, T.r) === 1 && stepOk(F, T, x + a, z + b));
    });
  };
  // Moves toward (dx,dz) by `st`. When the way is blocked it glides along the obstacle: it tries gentler to sharper angles (keeping the side it
  // slid to last time so it never flickers left-right) and finally shorter steps, so tight spots feel like sliding instead of stop-and-go.
  const slideMove = (x, z, dx, dz, st, who) => {
    const l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, pref = who?.sl || 1;
    for (const [a, f] of [[0, 1], [0.4, 0.95], [0.8, 0.8], [1.2, 0.6], [1.5, 0.45]]) {
      for (const sg of a ? [pref, -pref] : [1]) {
        const c = Math.cos(a * sg), s = Math.sin(a * sg), vx = ux * c - uz * s, vz = ux * s + uz * c, nx = x + vx * st * f, nz = z + vz * st * f;
        if (roomAt(nx, nz, x, z)) { if (who && a) who.sl = sg; return [nx, nz]; }
      }
    }
    for (const f of [0.5, 0.25]) if (roomAt(x + ux * st * f, z + uz * st * f, x, z)) return [x + ux * st * f, z + uz * st * f];
    return null;
  };
  // A hero that ends up inside rock or water (a bad spot, a landslide of edge cases) would be pinned for good: when every step is refused and the
  // body is not on clear ground, ease out to the nearest spot where it fits.
  const unstick = (x, z) => {
    if (roomAt(x, z, x, z)) return null;
    for (let r = 0.2; r <= 3; r += 0.2) for (let i = 0; i < 16; i++) { const a = i / 16 * 6.2832, nx = x + Math.sin(a) * r, nz = z + Math.cos(a) * r; if (roomAt(nx, nz, nx, nz)) { const k = Math.min(1, 0.25 / r); return [x + (nx - x) * Math.max(k, 0.35), z + (nz - z) * Math.max(k, 0.35)]; } }
    return null;
  };
  const walkTo = (tile) => new Promise((res) => {
    pathRes?.(false);
    const here = fromWorld(leader.x, leader.z), a = W.map.get(here.q + ',' + here.r);
    let dest = tile;
    // buildings are solid: walk up to the open hex beside it that is closest to the hero
    if (tile?.solid) { dest = null; let bd = 1e9; for (const [dq, dr] of DIRS) { const n = W.map.get((tile.q + dq) + ',' + (tile.r + dr)); if (!n || !isWalkable(n)) continue; const d = Math.hypot(n.x - leader.x, n.z - leader.z); if (d < bd) { bd = d; dest = n; } } }
    const p = a && dest && findPath(W, a, dest);
    if (!p || p.length < 2) { res(!!p && dest !== tile); return; }
    path = p.slice(1).map((t) => ({ x: t.x, z: t.z })); pathRes = res;
  });
  const cancelWalk = () => { path = []; pathRes?.(false); pathRes = null; };
  let totalS = 0;
  // During a run the hero looks at the mouse while the keys decide where it walks (strafing when the two differ).
  let mouseE = null;
  const moveHeroes = (dt) => {
    // Free-cam / Boss-Spectate / Extracted Spectator WASD & Arrow smooth camera panning across the island!
    if (freeCam || combat?.allBots?.() || combat?.extracted) {
      const rx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const rz = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      if (rx || rz) {
        camFwd.set(controls.target.x - camera.position.x, 0, controls.target.z - camera.position.z);
        if (camFwd.lengthSq() < 1e-4) camFwd.set(0, 0, -1); else camFwd.normalize();
        const panSpd = Math.max(14, camera.position.distanceTo(controls.target) * 0.72) * dt;
        const dx = (camFwd.x * rz - camFwd.z * rx) * panSpd, dz = (camFwd.z * rz + camFwd.x * rx) * panSpd;
        camera.position.x += dx; camera.position.z += dz; controls.target.x += dx; controls.target.z += dz;
      }
      if (combat?.allBots?.() || combat?.extracted) return;
    }
    const startX = leader.x, startZ = leader.z;
    keyV.set((keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0), 0, (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0));
    if (combat?.dead || combat?.frozen) { keyV.set(0, 0, 0); if (path.length) cancelWalk(); }
    if (keyV.x || keyV.z) {
      if (path.length) cancelWalk();
      camFwd.set(controls.target.x - camera.position.x, 0, controls.target.z - camera.position.z);
      if (camFwd.lengthSq() < 1e-4) camFwd.set(0, 0, -1); else camFwd.normalize();
      const dx = camFwd.x * keyV.z - camFwd.z * keyV.x, dz = camFwd.z * keyV.z + camFwd.x * keyV.x, dl = Math.hypot(dx, dz) || 1, st = SPEED * 1.2 * speedMul * slowMul * heroSpd * dt / dl;
      const mv = slideMove(leader.x, leader.z, dx, dz, st * dl, leader) || unstick(leader.x, leader.z);
      if (mv) { const [mx, mz] = mv; if (mx !== leader.x || mz !== leader.z) leader.ry = Math.atan2(mx - leader.x, mz - leader.z); leader.x = mx; leader.z = mz; }
    }
    if (path.length) {
      let step = SPEED * speedMul * slowMul * heroSpd * dt;
      while (step > 0 && path.length) {
        const w = path[0], dx = w.x - leader.x, dz = w.z - leader.z, d = Math.hypot(dx, dz);
        if (d > 0) leader.ry = Math.atan2(dx, dz);
        if (d <= step) { leader.x = w.x; leader.z = w.z; step -= d; path.shift(); } else { leader.x += dx / d * step; leader.z += dz / d * step; step = 0; }
      }
      if (!path.length) { pathRes?.(true); pathRes = null; }
    }
    if (mouseE && combat?.on && !combat.dead && !combat.frozen && !combat.faceLocked() && !econ?.working() && !econ?.holding() && !path.length) {
      const m = groundHit(mouseE);
      if (m && Math.hypot(m.x - leader.x, m.z - leader.z) > 0.7) {
        leader.ry = Math.atan2(m.x - leader.x, m.z - leader.z);
      }
    }
    const last = trail[trail.length - 1], dl = Math.hypot(leader.x - last.x, leader.z - last.z);
    if (dl > 0.2) { trail.push({ x: leader.x, z: leader.z, s: last.s + dl }); if (trail.length > 80) trail.shift(); }
    const S0 = trail[trail.length - 1].s + Math.hypot(leader.x - trail[trail.length - 1].x, leader.z - trail[trail.length - 1].z);
    HERO.forEach((h, i) => {
      const ox = i ? h.x : startX, oz = i ? h.z : startZ;
      if (i) {
        const want = S0 - i * 1.25; let k = trail.length - 1; while (k > 0 && trail[k].s > want) k--;
        const a = trail[k], b = trail[Math.min(k + 1, trail.length - 1)], span = b.s - a.s, f = span > 1e-4 ? clamp((want - a.s) / span) : 1;
        h.x = lerp(a.x, b.x, f); h.z = lerp(a.z, b.z, f);
      }
      const dx = h.x - ox, dz = h.z - oz, speed = groundSpeed(dx, dz, dt);
      h.moving = speed > 0;
      if (i && h.moving) h.ry = Math.atan2(dx, dz);
      const t = W.map.get(fromWorld(h.x, h.z).q + ',' + fromWorld(h.x, h.z).r), w = h.c.wrap;
      w.position.set(h.x, w.userData.tomb ? w.position.y : lerp(w.position.y, gY(t, h.x, h.z), 0.25), h.z);
      let da = h.ry - w.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da)); w.rotation.y += da * Math.min(1, dt * 12);
      if (!(h === leader && (combat?.busy() || econ?.working()))) heroGait(h, dx, dz, speed, h === leader && econ?.holding() ? 'Holding_A' : 'Idle_A');
    });
  };
  const viewers = () => [
    ...HERO.concat(ALLY.filter((h) => !h.gone)).map((h) => { const t = fromWorld(h.x, h.z); return { q: t.q, r: t.r, rad: HERO_SIGHT, x: h.x, z: h.z }; }),
    ...buildings.map((b) => ({ q: b.t.q, r: b.t.r, rad: b.rad })),
  ];

  // ------------------------------------------------------------------ discovery
  const checkFinds = () => {
    if (!found) return;
    for (const e of ents) {
      const s = seenAt(e.t.x, e.t.z);
      if (e.fade && (e.stat || e.ship)) updateLandmark(e);
      if (e.live && !e.ship) for (const o of e.live) o.visible = s > 0.5;
      if (e.chars) for (const c of e.chars) c.mixer.sleep = deepFog(e.t.x, e.t.z);
      if (!e.found && s > 0.6) {
        e.found = true; const key = e.kind === 'node' ? e.node.kind : e.kind; found[key]++; if (e.kind === 'node') found[e.node.kind] = found[e.node.kind];
        const tier = e.node ? ` · tier ${e.node.tier}` : '';
        toast(`<b style="color:${e.color}">${e.name.toUpperCase()}</b> found · ${fmt(clock)}${tier}`, e.color);
        const p = V(e.t.x, 0, e.t.z), b = lootBeam[beamI++ % 3]; b.g.position.copy(p); b.setColor(new THREE.Color(e.color).getHex()); b.k = 1; sfx.ping(e.node && e.node.tier > 2 ? 1.4 : 1);
        ring(p.clone().setY(0.1), { r: 2.2, color: new THREE.Color(e.color).getHex(), life: 0.9, mult: 3 }); sparks(p.clone().setY(0.5), { n: 18, speed: 5, color: new THREE.Color(e.color).getHex(), mult: 5 });
        spawn({ a: 0, update(dt) { this.a += dt; b.k = clamp(1.6 - this.a) ; if (this.a > 1.6) { b.k = 0; return false; } return true; } });
        renderHud();
      }
    }
  };
  const total = () => { const t = {}; for (const e of ents) { const k = e.kind === 'node' ? e.node.kind : e.kind; t[k] = (t[k] || 0) + 1; } return t; };
  const renderHud = () => {
    if (!W) return; const tot = total(), row = (k, label, col) => `<div class="wx-row ${found[k] ? 'on' : ''}"><span>${iconSvg(k, col, 13)}${label}</span><span>${found[k] || 0}/${tot[k] || 0}</span></div>`;
    hudEl.innerHTML = `<b>${W.name}</b><small>seed ${seed} · ${fmt(clock)}</small>` + Object.keys(RES).map((k) => row(k, RES[k].use === 'xp' ? RES[k].name + ' (team XP)' : RES[k].name, RES[k].color)).join('') + row('portal', 'Portals', '#c070ff') + row('ship', 'Raider ships', '#5ad1ff') + row('camp', 'Guard camps', '#ff9a4a') + row('chest', 'Chests', '#ffd34d') + row('ruin', 'Ruins and wrecks', '#8fe0c0') + row('mini', 'Mini-bosses', '#ff7a3a') + row('boss', 'Boss lair', '#ff5a5a');
  };
  const renderRecipe = () => {
    const sc = scenes.world; if (!sc || !W) return; sc.recipe = W.checks.map((c) => [(c.ok ? '✓ ' : '✗ ') + c.label + '.', c.detail]);
    if (g.visible) { const r = document.querySelector('#recipe'); if (r) r.innerHTML = sc.recipe.map((x, i) => `<li><b>${i + 1}</b><span><em>${x[0]}</em> ${x[1]}</span></li>`).join(''); }
  };

  // ------------------------------------------------------------------ per-frame
  const camDelta = V(); let lastLx = 0, lastLz = 0, slow = 0, acc = 0, miniN = 0, miniAcc = 0;
  // Camera modes: hero cam (default) stays on the leader with limited turn / tilt / zoom; free camera (dev button), reveal-map, all-bot spectate, and post-extraction spectator roam freely with wider zoom.
  // camera peek (window.__world.peek): eases in over 0.45 s, holds while hold() says so (or for `sec`), eases back; any WASD walking ends it
  const peek = { x: 0, z: 0, k: 0, on: false, hold: null, until: 0, back: 0 };
  const peekK = (dt) => {
    const now = performance.now() / 1000;
    if (peek.on && (keys.size > 0 || (peek.hold ? !peek.hold() : now > peek.until))) { peek.on = false; peek.back = 0.6; }
    peek.k = Math.max(0, Math.min(1, peek.k + (peek.on ? dt : -dt) / 0.45)); if (peek.back > 0) peek.back -= dt;
    const e = peek.k * peek.k * (3 - 2 * peek.k); return e;
  };
  const startPeek = (x, z, o = {}) => { const k = o.frame ?? 0.62; peek.x = leader.x + (x - leader.x) * k; peek.z = leader.z + (z - leader.z) * k; peek.on = true; peek.hold = o.hold || null; peek.until = performance.now() / 1000 + (o.sec || 2); };
  const lockOn = () => !freeCam && !revealAll && !window.__attract?.active() && !combat?.allBots?.() && !combat?.extracted;
  const applyCam = () => {
    const lk = lockOn();
    controls.enablePan = !lk; controls.zoomToCursor = !lk;
    controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    controls.mouseButtons.RIGHT = lk ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    controls.minDistance = lk ? 4.5 : 4; controls.maxDistance = lk ? HERO_ZOOM : revealAll ? 260 : 130;
    controls.minPolarAngle = lk ? 0.22 : 0.1; controls.maxPolarAngle = lk ? 1.28 : revealAll ? Math.PI * 0.49 : 1.3;
  };
  const enterSpectatorCam = () => {
    scene.fog.near = 120; scene.fog.far = 340; camera.far = 380; camera.updateProjectionMatrix();
    applyCam();
    // Pull camera smoothly upward & back for a big free-roam spectator overview
    const T = controls.target;
    pv.copy(camera.position).sub(T);
    if (pv.length() < 32) { pv.setLength(34); pv.y = Math.max(pv.y, 24); camera.position.copy(T).add(pv); }
    controls.update();
  };
  const lockHeroCam = () => {
    window.__attract?.stop?.();
    freeCam = false; revealAll = false; fogOn = true;
    scene.fog.near = 75; scene.fog.far = 200; camera.far = 230; camera.updateProjectionMatrix();
    applyCam();
    const lt = tileAt(leader.x, leader.z), ty = (lt ? groundY(lt, leader.x, leader.z) : 0) + 0.9;
    controls.target.set(leader.x, ty, leader.z);
    camera.position.set(leader.x, ty + 13, leader.z + 11);
    controls.update();
  };
  // ------------------------------------------------------------------ portals: a live rift, not a looping decal
  // Idle: the rift breathes in. Streams of violet light and a dark dust body (two particle layers, like the gravity well) are drawn
  // from the rim into the vortex on curling chords, with a little ground dust creeping toward the gate.
  // Emergence: when mobs come through, the disc flares, light and dark matter spray out of it and dust is blown off the ground.
  // Sealing ritual (hero channel or AI bot): the pull grows with progress — the vortex spins faster and brighter, ground dust and
  // grit are dragged in from farther out, the gate trembles harder. Seal: the rift implodes (everything nearby rushes into the
  // centre as fx-hunt's blast goes off) and leaves a lingering mark: a burn on the ground with violet embers and wisps of smoke
  // rising from it that thin out over ~12 s.
  const PQ = () => { const t = getTier(); return t === 'low' || t === 'perf' ? 0.5 : t === 'balanced' ? 0.8 : 1; };
  const portalSeen = new WeakSet();
  const portalFrame = (e) => {
    const ry = e.gate.rotation.y, gy = e.gate.position.y;
    return { cx: e.t.x, cy: gy + 1.16, cz: e.t.z, rx: Math.cos(ry), rz: -Math.sin(ry), gy };
  };
  // one stream mote on a chord from the rim into the eye (light or dark layer)
  const riftMote = (F, R, L, dark, k = 1) => {
    const a = rand(0, 6.283), b = a + rand(0.7, 1.3), r1 = R * 0.12;
    const x0 = F.cx + F.rx * Math.cos(a) * R, y0 = F.cy + Math.sin(a) * R, z0 = F.cz + F.rz * Math.cos(a) * R;
    const x1 = F.cx + F.rx * Math.cos(b) * r1, y1 = F.cy + Math.sin(b) * r1, z1 = F.cz + F.rz * Math.cos(b) * r1;
    if (dark) gpuFx.emitMatte(x0, y0, z0, (x1 - x0) / L, (y1 - y0) / L, (z1 - z0) / L, L, rand(0.18, 0.3) * k, 0x231436, 0, 0, -0.6, 0.55);
    else gpuFx.emitGlow(x0, y0, z0, (x1 - x0) / L, (y1 - y0) / L, (z1 - z0) / L, L, rand(0.07, 0.12) * k, Math.random() < 0.3 ? 0xe6c4ff : 0xa45cff, 2.2, 0, 0, -0.5);
  };
  // ground dust dragged in toward the gate from radius R
  const riftDust = (F, R, L) => {
    const a = rand(0, 6.283), x0 = F.cx + Math.cos(a) * R, z0 = F.cz + Math.sin(a) * R, y0 = floorAt(x0, z0) + 0.1;
    gpuFx.emitMatte(x0, y0, z0, (F.cx - x0) / L * 0.9, rand(0.3, 0.9), (F.cz - z0) / L * 0.9, L, rand(0.3, 0.5), Math.random() < 0.5 ? 0x7d6f54 : 0x4a3a5a, 0, 0, 1.2, 0.4);
  };
  const portalBurst = (e, F) => {
    const q = PQ(); e.burst = 1;
    for (let i = 0, n = Math.round(14 * q); i < n; i++) {
      const a = rand(0, 6.283), sp = rand(2.5, 5), fx = rand(-0.4, 0.4);
      const vx = -F.rz * sp * 0.8 + F.rx * Math.cos(a) * 1.5 + fx, vz = F.rx * sp * 0.8 + F.rz * Math.cos(a) * 1.5, vy = Math.sin(a) * 1.5 + 0.8;
      const s = Math.random() < 0.5 ? 1 : -1;
      gpuFx.emitGlow(F.cx, F.cy, F.cz, vx * s, vy, vz * s, rand(0.5, 0.8), rand(0.1, 0.16), 0xb070ff, 2.6, 2, 2.2, -0.5);
      if (i % 2) gpuFx.emitMatte(F.cx, F.cy, F.cz, vx * s * 0.6, vy * 0.6, vz * s * 0.6, rand(1, 1.5), rand(0.35, 0.55), 0x2a1840, -0.2, 2.4, 2.2, 0.55);
    }
    for (let i = 0, n = Math.round(10 * q); i < n; i++) { const a = (i / n) * 6.283, sp = rand(2.2, 3.4); gpuFx.emitMatte(F.cx + Math.cos(a) * 0.6, F.gy + 0.12, F.cz + Math.sin(a) * 0.6, Math.cos(a) * sp, rand(0.2, 0.5), Math.sin(a) * sp, rand(1.2, 1.7), rand(0.35, 0.5), i % 2 ? 0x7d6f54 : 0x5a4a66, -0.15, 2.8, 2.2, 0.45); }
  };
  const portalSealed = (e, F) => {
    e.sealFx = true; const q = PQ();
    // implosion: the rift swallows its surroundings as it shuts
    for (let i = 0, n = Math.round(26 * q); i < n; i++) {
      const a = rand(0, 6.283), R = rand(2.2, 4.2), L = rand(0.22, 0.38), x0 = F.cx + Math.cos(a) * R, z0 = F.cz + Math.sin(a) * R, y0 = F.gy + rand(0.2, 2.4);
      if (i % 2) gpuFx.emitMatte(x0, y0, z0, (F.cx - x0) / L, (F.cy - y0) / L, (F.cz - z0) / L, L, rand(0.35, 0.6), 0x1d1028, 0, 0, -0.7, 0.6);
      else gpuFx.emitGlow(x0, y0, z0, (F.cx - x0) / L, (F.cy - y0) / L, (F.cz - z0) / L, L, rand(0.1, 0.16), 0xd0a0ff, 2.6, 0, 0, -0.6);
    }
    scorch(V(F.cx, F.gy, F.cz), 1.6, 14);
    // aftermath: the burn keeps smouldering, embers and wisps rising from it and thinning out
    let age = 0, et = 0; const LIFE = 12;
    spawn({ update(dt) {
      age += dt; if (!g.visible || age >= LIFE) return false;
      if ((et -= dt) > 0) return true; et = 0.09 / q;
      const k = (1 - age / LIFE) ** 1.5; if (Math.random() > k) return true;
      const a = rand(0, 6.283), d = Math.sqrt(rand(0, 1)) * 1.3, x = F.cx + Math.cos(a) * d, z = F.cz + Math.sin(a) * d, y = floorAt(x, z) + 0.06;
      gpuFx.emitGlow(x, y, z, rand(-0.15, 0.15), rand(0.5, 1.1), rand(-0.15, 0.15), rand(1.2, 2), rand(0.08, 0.13), Math.random() < 0.4 ? 0xff9ad8 : 0xb070ff, 2.4, -0.2, 0.6, -0.5);
      if (Math.random() < 0.35) gpuFx.emitMatte(x, y + 0.1, z, rand(-0.1, 0.1), rand(0.35, 0.7), rand(-0.1, 0.1), rand(2.2, 3.2), rand(0.25, 0.4), 0x3a3040, -0.15, 0.6, 2.6, 0.35 * k + 0.1);
      return true;
    } });
  };
  const tickPortals = (dt) => {
    const now = performance.now() / 1000, hs = hunt?.sealingPortal?.(), q = PQ();
    for (const e of ents) {
      if (e.kind !== 'portal' || !e.gate) continue;
      if (e.closed) { if (!e.sealFx && e.gate.visible && knownAt(e.t.x, e.t.z) > 0.45) portalSealed(e, portalFrame(e)); continue; }
      if (e.sealFx) e.sealFx = false;
      if (knownAt(e.t.x, e.t.z) <= 0.45) continue;
      const seen = seenAt(e.t.x, e.t.z) > 0.3, F = portalFrame(e);
      // ritual progress: the hero's own channel, or an AI bot's (its ticks ping the portal)
      const human = hs && hs.e === e ? clamp(hs.t / SEAL_SECONDS) : -1, ai = e.sealPing && now - e.sealPing < 0.35;
      e.ritual = human >= 0 ? human : ai ? Math.min(1, (e.ritual || 0) + dt / SEAL_SECONDS) : Math.max(0, (e.ritual || 0) - dt * 0.8);
      const rk = e.ritual; e.burst = Math.max(0, (e.burst || 0) - dt * 2.5);
      if (e.pm) { e.pm.uniforms.uK.value = rk * 1.4 + e.burst * 0.8; e.pm.uniforms.uSpin.value = 1 + rk * 2.5; }
      if (rk > 0.01) e.gate.rotation.z = Math.sin(now * 37) * 0.012 * rk + Math.sin(now * 23) * 0.006 * rk; else if (e.gate.rotation.z) e.gate.rotation.z = 0;
      if (!seen || !S.juice) continue;
      // emergence: newly arrived mobs near the gate set off a burst (10 Hz check, first look only primes the set)
      if ((e.qT = (e.qT || 0) - dt) <= 0 && combat?.queryMobs) {
        e.qT = 0.1; let fresh = 0; const prime = !e.primed; e.primed = true;
        combat.queryMobs(e.t.x, e.t.z, 3.4, (m) => { if (!portalSeen.has(m)) { portalSeen.add(m); if (!prime && m.state !== 'dead') fresh++; } });
        if (fresh && now - (e.burstAt || 0) > 0.35) { e.burstAt = now; portalBurst(e, F); }
      }
      e.puffT = (e.puffT || 0) - dt; if (e.puffT > 0) continue;
      e.puffT = 0.05 / q;
      const pull = 1 + rk * 4;
      for (let i = 0, n = Math.random() < 0.5 * pull ? Math.ceil(pull) : 0; i < n; i++) riftMote(F, rand(1.0, 1.5) + rk * 0.8, rand(0.55, 0.8) / (1 + rk * 0.6), false);
      if (Math.random() < 0.35 * pull) riftMote(F, rand(1.1, 1.6) + rk, rand(0.7, 0.95), true, 1 + rk * 0.5);
      if (Math.random() < 0.06 + rk * 0.5) riftDust(F, 2.5 + rk * 3, rand(0.9, 1.3));
      if (Math.random() < 0.16) { const a = rand(-0.8, 0.8); puff(V(F.cx + F.rx * a, F.gy + rand(0.3, 1.4), F.cz + F.rz * a), { size: 0.7, grow: 1.8, life: 1.4, color: 0x7a2cff, mult: 2.4, rise: 0.5, drift: 0.25, a0: 0.4 }); }
      if (Math.random() < 0.05 + rk * 0.12) lightning(V(F.cx - F.rx * 0.9, F.gy + rand(0.2, 1.6), F.cz - F.rz * 0.9), V(F.cx + F.rx * 0.9, F.gy + rand(0.2, 1.6), F.cz + F.rz * 0.9), { color: 0xc07bff, jag: 0.25, thick: 0.05, branches: 1, segs: 7, glow: 0.6 });
    }
  };
  const pv = V();
  onTick((dt, real) => {
    if (!g.visible || !W) return;
    clock += dt * speedMul; flowU.uFlowT.value = clock; moveHeroes(dt);
    for (const e of fading) {
      const f = e.fade;
      // Once a chest opens or a gate is sealed its animation owns the meshes.
      if (!e.stat && !e.ship) { paintLandmark(e, 1); fading.delete(e); continue; }
      const k = f.k + clamp(f.target - f.k, -real * 3, real * 3);
      paintLandmark(e, k);
      for (const root of f.roots) root.visible = k > 0;
      if (k === f.target) fading.delete(e);
    }
    const cine = window.__attract?.pose(dt);
    if (cine) { camera.position.copy(cine.p); controls.target.copy(cine.t); }
    else if (lockOn()) { // hero cam: the view is pinned to the leader's chest; the player can only turn, tilt and zoom within [4.5..24u]
      // peek: the Next strip can ask the view to glide toward an off-screen build spot (framing hero and spot together) and glide back
      const pk = peekK(dt), fp = combat?.camFocus?.() || null; let fx = fp ? fp.x : leader.x, fz = fp ? fp.z : leader.z, pan = fp ? Math.min(1, dt * 3) : 1;
      if (pk > 0 && !fp) { fx += (peek.x - fx) * pk; fz += (peek.z - fz) * pk; pan = Math.min(1, dt * 9); } else if (peek.back > 0) { pan = Math.min(1, dt * 9); } // while down, the view glides to the Command Post so you watch the fight there
      const lt = tileAt(fx, fz), ty = (lt ? groundY(lt, fx, fz) : 0) + 0.9, T = controls.target;
      const ex = (fx - T.x) * pan, ey = (ty - T.y) * Math.min(1, dt * 8), ez = (fz - T.z) * pan;
      camera.position.x += ex; camera.position.y += ey; camera.position.z += ez; T.x += ex; T.y += ey; T.z += ez;
      // Enforce bounded hero zoom-out (never stays stuck out at spectate/god distance)
      const distNow = camera.position.distanceTo(T);
      if (distNow > HERO_ZOOM + 0.5) {
        pv.copy(camera.position).sub(T).setLength(HERO_ZOOM);
        camera.position.copy(T).add(pv);
      }
    }
    lastLx = leader.x; lastLz = leader.z;
    { const tx = controls.target.x, tz = controls.target.z, d = Math.hypot(tx, tz); // zooming toward open sea must not carry the view off the island
      if (d > islandR) { const k = islandR / d, sx = tx * k - tx, sz = tz * k - tz; controls.target.x += sx; controls.target.z += sz; camera.position.x += sx; camera.position.z += sz; } }
    { const cx = camera.position.x, cz = camera.position.z; let top = 0; // tall peaks are solid: lift the view over them instead of cutting through
      for (const [ox, oz] of [[0, 0], [1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]]) { const mt = tileAt(cx + ox, cz + oz); if (mt && mt.type === 'mountain') top = Math.max(top, 0.9 + 2.1 * (0.85 + (mt.elev || 0) * 1.25) * (ox || oz ? 0.8 : 1)); }
      if (camera.position.y < top) { const up = top - camera.position.y; camera.position.y += up; controls.target.y += up; } }
    if (updateMask(dt, viewers(), false)) {
      miniFogDirty = true;
      for (const it of cloudItems) {
        const k = knownAt(it.t.x, it.t.z), c = fogOn ? 1 - smooth(0.1, 0.85, k) : 0;
        if (Math.abs(c - it.cur) > 0.003 || (c === 0 && it.cur > 0)) setCloud(it, c);
      }
    }
    if (miniOn) {
      drawView(dt);
      if ((miniAcc += dt) >= 0.033) { miniAcc = 0; drawMini(false); }
    }
    sfx.setListener?.(camera.position, controls.target);
    const sfx_x = window.__attract?.active() ? controls.target.x : leader.x, sfx_z = window.__attract?.active() ? controls.target.z : leader.z;
    sun.position.set(sfx_x - 8, 22, sfx_z + 10); sun.target.position.set(sfx_x, 0, sfx_z); sun.target.updateMatrixWorld();
    for (const e of ents) if (e.ship) {
      const sh = e.ship, u = (clock + sh.off) % 26, ease = (k) => k * k * (3 - 2 * k), A = sh.f, B = sh.b; let x = A.x, z = A.z, hd = Math.atan2(B.x - A.x, B.z - A.z), mv = false;
      if (u < 9) { const k = ease(u / 9); x = lerp(A.x, B.x, k); z = lerp(A.z, B.z, k); mv = k < 0.97; } else if (u < 16) { x = B.x; z = B.z; hd = Math.atan2(sh.l.x - B.x, sh.l.z - B.z); }
      else if (u < 23) { const k = ease((u - 16) / 7); x = lerp(B.x, A.x, k); z = lerp(B.z, A.z, k); hd = Math.atan2(A.x - B.x, A.z - B.z); mv = k > 0.03; } else { hd = Math.atan2(A.x - B.x, A.z - B.z); }
      let da = hd - sh.ang; da = Math.atan2(Math.sin(da), Math.cos(da)); sh.ang += da * Math.min(1, dt * 1.6);
      sh.o.position.set(x, -0.04 + Math.sin(clock * 1.6 + sh.off) * 0.05, z); sh.o.rotation.set(Math.sin(clock * 1.2 + sh.off) * 0.03, sh.ang, Math.sin(clock * 1.5 + sh.off) * 0.04);
      e.t.x = x; e.t.z = z; if (e.pos) e.pos.set(x, 0.4, z); if (e.chip) { e.cp ||= chips.find((c) => c.el === e.chip); if (e.cp) e.cp.pos.set(x, 2.4, z); }
      if (mv && S.juice && seenAt(x, z) > 0.3 && (e.wake = (e.wake || 0) - dt) <= 0) { e.wake = 0.22; puff(V(x - Math.sin(sh.ang) * 0.9, 0.05, z - Math.cos(sh.ang) * 0.9), { size: 0.5, grow: 1.4, life: 1.1, color: 0xeaf6ff, mult: 1.1, rise: 0.04, drift: 0.12, a0: 0.3 }); }
    }
    for (const e of ents) if (e.kind === 'chest' && e.stat && e.stat[0].visible) {
      // a short rattle, then a pause: a chest nobody has claimed shakes its lid loose every few seconds so it catches the eye
      const ch = e.stat[0], u = (clock + (e.t.q * 7 + e.t.r * 3) % 5) % 3.2, w = u < 0.9 ? Math.exp(-3.2 * u) * Math.sin(u * 24) : 0;
      ch.userData.y0 ??= ch.position.y; ch.userData.r0 ??= ch.rotation.y;
      ch.rotation.z = w * 0.13; ch.rotation.x = w * 0.05; ch.rotation.y = ch.userData.r0 + w * 0.06; ch.position.y = ch.userData.y0 + Math.abs(w) * 0.05;
    }
    acc += dt; if (acc > 0.1) {
      acc = 0; checkFinds();
      // 10 Hz camera-relative 5-biome ambience sampler (ocean, river, forest, mountain, active portals/boss crater)
      if (W && sfx.setAmbience) {
        const tx = controls.target.x, tz = controls.target.z;
        const fx = tx - camera.position.x, fz = tz - camera.position.z;
        const fl = Math.hypot(fx, fz) || 1, rx = -fz / fl, rz = fx / fl;
        const camDist = camera.position.distanceTo(controls.target);
        let oW = 0, oP = 0, rW = 0, rP = 0, fW = 0, fP = 0, mW = 0, mP = 0, pW = 0, pP = 0;
        const tiles = W.tiles;
        for (let i = 0; i < tiles.length; i++) {
          const t = tiles[i], dx = t.x - tx, dz = t.z - tz, d2 = dx * dx + dz * dz;
          if (d2 > 289) continue; // 17u radius around camera focus
          const w = 1 / (1 + d2 / 36), pan = ((dx * rx + dz * rz) / 14) * w;
          if (t.river) { rW += w; rP += pan; }
          else if (t.type === 'water') { oW += w; oP += pan; }
          else if (t.type === 'forest') { fW += w; fP += pan; }
          else if (t.type === 'mountain' || t.type === 'hill' || t.snow) { mW += w; mP += pan; }
        }
        // Coastal rim beyond hex radius also contributes soft distant ocean surf
        const edgeDist = Math.max(0, Math.hypot(tx, tz) - 24);
        if (edgeDist > 0) oW += Math.min(5, edgeDist * 0.25);
        // Active unsealed portals & boss crater emit eerie rift hum when camera hovers near them
        for (let i = 0; i < ents.length; i++) {
          const e = ents[i];
          if ((e.kind === 'portal' && !e.sealed) || e.kind === 'boss') {
            const dx = e.t.x - tx, dz = e.t.z - tz, d2 = dx * dx + dz * dz;
            if (d2 < 324) { const w = (e.kind === 'boss' ? 1.5 : 1.0) / (1 + d2 / 42); pW += w; pP += ((dx * rx + dz * rz) / 14) * w; }
          }
        }
        const norm = (w, p, k) => ({ g: Math.min(1, w / k), pan: w > 0.01 ? Math.max(-0.8, Math.min(0.8, p / w)) : 0 });
        sfx.setAmbience({
          ocean: norm(oW, oP, 5.5),
          river: norm(rW, rP, 2.6),
          forest: norm(fW, fP, 6.0),
          mountain: norm(mW + Math.max(0, (camDist - 24) * 0.14), mP, 4.5),
          portal: norm(pW, pP, 1.15),
          zoom: camDist,
        });
      }
      for (const e of ents) if (e.kind === 'chest' && Math.random() < 0.05 && Math.hypot(e.t.x - leader.x, e.t.z - leader.z) < 22) sparks(V(e.t.x + rand(-0.2, 0.2), 0.3, e.t.z + rand(-0.15, 0.15)), { n: 2, speed: 0.7, dir: V(0, 1, 0), cone: 0.3, color: 0xffd24a, mult: 5, life: 0.8, grav: -0.4, size: 0.5 }); if (miniOn && ++miniN % 3 === 0) terrainMiniDirty = true; if (planOn && miniN % 3 === 0) drawPlan(); hudEl.querySelector('small') && (hudEl.querySelector('small').textContent = `seed ${seed} · ${fmt(clock)}`);
    }
    nodeSpark -= dt;
    if (nodeSpark <= 0 && S.juice) {
      nodeSpark = 0.35; const f = ents.filter((e) => e.found && e.node && seenAt(e.t.x, e.t.z) > 0.3);
      if (f.length) { const e = f[Math.floor(Math.random() * f.length)]; star(V(e.t.x + rand(-0.5, 0.5), rand(0.4, 1.1), e.t.z + rand(-0.4, 0.4)), { size: 0.3, color: new THREE.Color(e.color).getHex(), mult: 6, life: 0.7, v: V(0, 0.3, 0) }); }
    }
    for (const pm of portalMats) pm.uniforms.uT.value += dt;
    if (S.juice) for (const t of springs) if (knownAt(t.x, t.z) > 0.45 && seenAt(t.x, t.z) > 0.3 && Math.random() < dt * 3) puff(V(t.x + rand(-0.4, 0.4), t.y + 0.15, t.z + rand(-0.4, 0.4)), { size: 0.5, grow: 1.6, life: 2.2, color: 0xdff4ff, mult: 1.2, rise: 0.45, drift: 0.15, a0: 0.22 });
    tickPortals(dt);
    const w = stage.clientWidth, h = stage.clientHeight;
    // world chips never draw over the minimap or its button tray (the point sits under the panel = it is off-view); they zoom with the HUD, so their px are divided by --ui
    const UZ = window.__uiZ || 1, sR = stage.getBoundingClientRect(), mr = miniEl.getBoundingClientRect(), tr = tray.getBoundingClientRect();
    const mL = miniOn ? mr.left - sR.left - 6 : 1e9, mT = mr.top - sR.top - 6, mR = mr.right - sR.left + 6, mB = Math.max(mr.bottom, tr.bottom) - sR.top + 6;
    for (const c of chips) {
      // Team level is shared across all heroes and shown in the top bar — no redundant Lv chip floating above each hero's head
      if (c.el._h || !c.vis()) { c.el.style.display = 'none'; continue; }
      pv.copy(c.pos).project(camera);
      const sx = (pv.x * 0.5 + 0.5) * w, sy = (-pv.y * 0.5 + 0.5) * h;
      if (pv.z < -1 || pv.z > 1 || sx < -256 || sx > w + 256 || sy < -128 || sy > h + 128 || (sx > mL && sx < mR && sy > mT && sy < mB)) { c.el.style.display = 'none'; continue; }
      c.el.style.display = 'block';
      // chips sit in the 3D view: they grow with the HUD only up to 125% so a 4K screen does not get billboard-sized pills over the battlefield
      const CZ = Math.min(UZ, 1.25); if (c.z !== CZ) { c.z = CZ; c.el.style.zoom = CZ; }
      c.el.style.left = (sx / CZ) + 'px'; c.el.style.top = (sy / CZ) + 'px';
    }
  });

  // ------------------------------------------------------------------ clicking to move
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(V(0, 1, 0), 0); let down = null;
  const dom = renderer.domElement;
  dom.addEventListener('pointermove', (e) => { mouseE = { clientX: e.clientX, clientY: e.clientY }; });
  dom.addEventListener('pointerleave', () => { mouseE = null; });
  dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  dom.addEventListener('pointerup', async (e) => {
    if (!g.visible || !down || e.button !== 0 || combat?.allBots?.() || combat?.extracted) return; const d = down; down = null;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 450) return;
    if (combat?.pick(e)) return;
    const r = dom.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
    let hit = null, t = null;
    // the ground is at different heights, so test the high ledges first and take the tile whose own top is where the ray crosses it
    for (const hy of [1, 0.5, 0]) {
      plane.constant = -hy; const p = ray.ray.intersectPlane(plane, V()); if (!p) continue; const q = tileAt(p.x, p.z);
      if (q && Math.abs(groundY(q, p.x, p.z) - hy) < 0.27 && (hy > 0 || !hit)) { hit = p; t = q; if (hy > 0) break; }
    }
    plane.constant = 0; if (!hit) return;
    if (build?.tileClick(t)) return;
    if (econ?.tileClick(t)) return;
    if (t && fogOn && !revealAll && knownAt(t.x, t.z) < 0.2) { worldText(V(t.x, t.y + 1.4, t.z), 'unexplored', '#cfe0ff'); sfx.thud(); return; }
    if (!t || !isWalkable(t)) {
      // a click on water or rock walks to the closest dry, reachable spot instead of refusing (a click on a bridge plank lands on the bridge)
      let best = null, bd = 1e9;
      for (const c of W.tiles) { if (!isWalkable(c) || !W.flood.dist.has(c.q + ',' + c.r)) continue; const dd = Math.hypot(c.x - hit.x, c.z - hit.z) - (c.type === 'bridge' ? 0.8 : 0); if (dd < bd) { bd = dd; best = c; } }
      if (!best || bd > 7) { sfx.thud(); return; }
      worldText(V(t ? t.x : hit.x, (t ? t.y : 0) + 1.4, t ? t.z : hit.z), t && t.type === 'water' ? 'nearest crossing' : 'nearest way round', '#ffd0a0'); t = best;
    }
    ring(V(t.x, t.y + 0.1, t.z), { r: 0.9, color: 0x9fd8ff, life: 0.5, mult: 3 }); sfx.ping(0.8); await walkTo(t);
  });

  // Left-drag turns the camera around the spot under the mouse (not around the screen centre): the point you grabbed stays put on screen.
  // The wheel zooms toward the mouse the same way (OrbitControls zoomToCursor).
  const groundHit = (e) => {
    const r = dom.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
    let best = null;
    for (const hy of [1, 0.5, 0]) {
      plane.constant = -hy; const p = ray.ray.intersectPlane(plane, V()); if (!p) continue; const q = tileAt(p.x, p.z);
      if (q && Math.abs(groundY(q, p.x, p.z) - hy) < 0.27) { best = p; break; }
    }
    if (!best) { plane.constant = 0; best = ray.ray.intersectPlane(plane, V()); }
    plane.constant = 0; return best;
  };
  const _right = V(), _fwd = V(), _qa = new THREE.Quaternion(), _cp = V(), _tp = V();
  const polarOf = (cam, tgt) => Math.acos(clamp((cam.y - tgt.y) / (cam.distanceTo(tgt) || 1), -1, 1));
  const orbitAbout = (P, yaw, pitch) => {
    _qa.setFromAxisAngle(_y, yaw);
    camera.position.sub(P).applyQuaternion(_qa).add(P); controls.target.sub(P).applyQuaternion(_qa).add(P);
    _fwd.copy(controls.target).sub(camera.position).normalize(); _right.crossVectors(_fwd, _y).normalize();
    for (const a of [pitch, -pitch]) {
      _qa.setFromAxisAngle(_right, a); _cp.copy(camera.position).sub(P).applyQuaternion(_qa).add(P); _tp.copy(controls.target).sub(P).applyQuaternion(_qa).add(P);
      const pol = polarOf(_cp, _tp), cur = polarOf(camera.position, controls.target);
      if (pol < controls.minPolarAngle || pol > controls.maxPolarAngle || (pitch > 0) !== (pol < cur)) continue;
      camera.position.copy(_cp); controls.target.copy(_tp); break;
    }
  };
  let orb = null;
  dom.addEventListener('pointerdown', (e) => { document.activeElement?.blur?.(); if (!g.visible || !W || e.button !== 0 || lockOn() || window.__attract?.active()) return; const P = groundHit(e); if (P) orb = { x: e.clientX, y: e.clientY, P }; });
  window.addEventListener('pointermove', (e) => {
    if (!orb) return; const dx = e.clientX - orb.x, dy = e.clientY - orb.y; orb.x = e.clientX; orb.y = e.clientY;
    if (dx || dy) orbitAbout(orb.P, -dx * 0.006, dy * 0.005);
  });
  window.addEventListener('pointerup', () => { orb = null; });

  // keyboard: WASD or arrows walk the party (relative to the camera), M toggles the minimap
  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
  window.addEventListener('keydown', (e) => {
    if (!g.visible || !W || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (MOVE_KEYS.includes(e.code)) { keys.add(e.code); e.preventDefault(); if (!e.repeat) { token++; } }
    else if (e.code === 'KeyM' && !e.repeat) toggleMini();
    else if (e.code === 'KeyP' && !e.repeat && !document.body.classList.contains('in-run')) togglePlan();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  // ------------------------------------------------------------------ minimap: low-fidelity terrain plus icons, respects the fog
  // Two views: "local" (104 world units across, following you: the scale the whole old island had) and "island" (everything at once).
  // M cycles local -> island -> off; the corner button flips local / island. Positions go through mxp/myp, which follow the current view.
  const MW = 520, MH = 450, LOCAL_W = 104;
  let miniMode = 'local', miniView = null, mv = { x0: -42, z0: -36.35, w: 84, h: 72.7 };
  const mxp = (x) => (x - mv.x0) * (MW / mv.w), myp = (z) => (z - mv.z0) * (MH / mv.h);
  // the island's box (land plus a little sea), stretched to the minimap's aspect; also the sampling grid for the terrain layer
  const isleView = () => {
    if (miniView && miniView.W === W) return miniView;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const t of W.tiles) if (t.type !== 'water' || t.river) { x0 = Math.min(x0, t.x); x1 = Math.max(x1, t.x); z0 = Math.min(z0, t.z); z1 = Math.max(z1, t.z); }
    let w = x1 - x0 + 10, h = z1 - z0 + 10; if (w / h < MW / MH) w = h * MW / MH; else h = w * MH / MW;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, v = { W, x0: cx - w / 2, z0: cz - h / 2, w, h };
    // Sample the hex boundaries once; fog updates reuse the tile colours rather than repainting each sample.
    v.OW = Math.round(w / 0.32); v.OH = Math.round(h / 0.32); v.tile = new Int32Array(v.OW * v.OH).fill(-1); v.fog = new Int32Array(v.OW * v.OH).fill(-1);
    for (let j = 0; j < v.OH; j++) for (let i = 0; i < v.OW; i++) {
      const x = v.x0 + (i + 0.5) * (w / v.OW), z = v.z0 + (j + 0.5) * (h / v.OH), hh = fromWorld(x, z), t = W.map.get(hh.q + ',' + hh.r), k = j * v.OW + i;
      if (t) v.tile[k] = t.i; v.fog[k] = px(x, z);
    }
    off.width = v.OW; off.height = v.OH;
    return (miniView = v);
  };
  const syncMiniView = () => {
    if (!W) return;
    const I = isleView();
    if (miniMode === 'island' || I.w <= LOCAL_W * 1.15) { mv = I; return; }
    const w = LOCAL_W, h = w * MH / MW, f = window.__attract?.active() ? controls.target : leader;
    const cx = clamp(f.x, I.x0 + w / 2, I.x0 + I.w - w / 2), cz = clamp(f.z, I.z0 + h / 2, I.z0 + I.h - h / 2);
    mv = { x0: cx - w / 2, z0: cz - h / 2, w, h };
  };
  const HEXC = { water: '#2f6fb0', bridge: '#c18a4a', mountain: '#8d909a', hill: '#a68b55', forest: '#2f6b3a', grass: '#86b653' };
  // Cache the terrain layer of the whole island into an offscreen canvas (rebuilt at most ~2-3 Hz while the
  // fog changes), then crop the current view out of it and draw crisp moving entities, team & graves on top at 30 FPS.
  const off = document.createElement('canvas');
  const terrainMini = document.createElement('canvas'); terrainMini.width = 2 * MW; terrainMini.height = 2 * MH;
  let terrainMiniDirty = true, miniFogDirty = false, miniTerrAt = 0;
  const drawMiniTerrain = () => {
    if (!W) return;
    const v = isleView(), tc = terrainMini.getContext('2d'), oc = off.getContext('2d'), img = v.image ||= oc.createImageData(v.OW, v.OH), d = img.data, colors = W.tiles.map(tileRGB);
    for (let k = 0; k < v.tile.length; k++) {
      const ti = v.tile[k]; if (ti < 0) continue;
      const fp = v.fog[k], kn = revealAll ? 1 : fp < 0 ? 0 : Gf[fp];
      if (kn < 0.15) { d[k*4+3] = 0; continue; }
      const col = colors[ti], dim = revealAll || (fp >= 0 && Rf[fp] > 0.4) ? 1 : 0.6, p = k * 4;
      d[p] = col[0] * dim; d[p + 1] = col[1] * dim; d[p + 2] = col[2] * dim; d[p + 3] = 255 * Math.min(1, kn * 1.5);
    }
    oc.putImageData(img, 0, 0);
    tc.globalAlpha = 1; tc.clearRect(0, 0, 2 * MW, 2 * MH); tc.imageSmoothingEnabled = false; tc.drawImage(off, 0, 0, 2 * MW, 2 * MH);
    terrainMiniDirty = false; miniFogDirty = false; miniTerrAt = performance.now();
  };
  const RGB = Object.fromEntries(Object.entries(HEXC).map(([k, v]) => [k, [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)]]));
  const SEASC = [[134, 182, 83], [112, 176, 70], [200, 150, 66], [226, 234, 240]], mixc = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const tileRGB = (t) => {
    if (t.type === 'water') return t.river ? [86, 160, 224] : RGB.water;
    if (t.type === 'bridge') return RGB.bridge;
    const s = SEASC[t.season || 0];
    if (t.type === 'mountain') return t.snow ? [238, 242, 246] : RGB.mountain;
    if (t.coast) return mixc(s, [222, 206, 150], 0.7);
    if (t.road && t.road.size) return mixc(s, [190, 160, 110], 0.75);
    if (t.type === 'forest') return mixc(s, [20, 70, 36], 0.6);
    if (t.type === 'hill') return mixc(s, [170, 140, 90], 0.45);
    return s;
  };
  // a marker for something important that is off the local view: pinned to the minimap edge, on its bearing
  const edgePin = (X, Y, col) => {
    if (X >= 0 && X <= MW && Y >= 0 && Y <= MH) return false;
    const cx = MW / 2, cy = MH / 2, dx = X - cx, dy = Y - cy, k = Math.min((cx - 18) / Math.abs(dx || 1e-6), (cy - 18) / Math.abs(dy || 1e-6)), ex = cx + dx * k, ey = cy + dy * k, a = Math.atan2(dy, dx);
    const c = mini.getContext('2d'); c.save(); c.translate(ex, ey); c.rotate(a);
    c.beginPath(); c.moveTo(14, 0); c.lineTo(-8, 10); c.lineTo(-4, 0); c.lineTo(-8, -10); c.closePath();
    c.globalAlpha = 1; c.fillStyle = col; c.lineWidth = 3; c.strokeStyle = 'rgba(10,16,28,.9)'; c.fill(); c.stroke(); c.restore();
    return true;
  };
  const drawMini = (rebuildTerrain = false) => {
    if (!W) return;
    syncMiniView();
    if (rebuildTerrain || terrainMiniDirty || (miniFogDirty && performance.now() - miniTerrAt > 400)) drawMiniTerrain();
    const c = mini.getContext('2d'), I = miniView, sk = (2 * MW) / I.w;
    c.globalAlpha = 1; c.clearRect(0, 0, MW, MH);
    c.drawImage(terrainMini, (mv.x0 - I.x0) * sk, (mv.z0 - I.z0) * sk, mv.w * sk, mv.h * sk, 0, 0, MW, MH);
    c.globalAlpha = 1; c.lineWidth = 2.5; c.strokeStyle = 'rgba(10,16,28,.9)';
    // Clean, prioritized tactical minimap:
    // 1) Found Resources (tiny subtle pips for Wood/Stone, crisp pips for Ores/Gems — gone when exhausted)
    // 2) Found Chests (until opened)
    // 3) Found Portals (bright purple/red = open, dimmed grey = sealed)
    // 4) Found Mini-Bosses & Raid Boss (until defeated)
    // 5) Base/Mobs/Bots -> and finally YOUR TEAM drawn LAST on the very top layer!
    const COMMON_RES = new Set(['wood', 'stone']);
    for (const e of ents) {
      if (!revealAll && !e.found) continue;
      if (e.kind === 'node') {
        if (!e.node || e.node.amount <= 0) continue;
        const X = mxp(e.t.x), Y = myp(e.t.z), common = COMMON_RES.has(e.node.kind);
        c.globalAlpha = common ? 0.65 : 0.92;
        c.fillStyle = e.color; c.lineWidth = common ? 1.5 : 2.2;
        c.beginPath(); c.arc(X, Y, common ? 4.5 : 6, 0, 6.3); c.fill(); c.stroke();
        continue;
      }
      if (e.kind === 'ruin' || e.kind === 'camp' || e.kind === 'ship') continue;
      if (e.kind === 'chest') {
        if (e.opened) continue;
        const X = mxp(e.t.x), Y = myp(e.t.z);
        c.globalAlpha = 1; c.fillStyle = '#ffd34d'; c.lineWidth = 2.2;
        c.beginPath(); c.rect(X - 5.5, Y - 5.5, 11, 11); c.fill(); c.stroke();
        continue;
      }
      if (e.kind === 'portal') {
        const X = mxp(e.t.x), Y = myp(e.t.z), r = e.closed ? 8.5 : 11.5;
        c.globalAlpha = e.closed ? 0.55 : 1;
        c.fillStyle = e.closed ? '#64748b' : e.assault ? '#ff3a2a' : '#c070ff';
        c.lineWidth = 2.5;
        c.beginPath(); c.moveTo(X, Y - r); c.lineTo(X + r, Y); c.lineTo(X, Y + r); c.lineTo(X - r, Y); c.closePath();
        c.fill(); c.stroke();
        if (e.closed) {
          c.strokeStyle = '#cbd5e1'; c.lineWidth = 2;
          c.beginPath(); c.moveTo(X - 4, Y); c.lineTo(X - 1, Y + 3); c.lineTo(X + 4.5, Y - 3.5); c.stroke();
          c.strokeStyle = 'rgba(10,16,28,.9)';
        }
        continue;
      }
      if (e.kind === 'mini' || e.kind === 'boss') {
        if (e.cleared) continue;
        const X = mxp(e.t.x), Y = myp(e.t.z), r = e.kind === 'boss' ? 14 : 11;
        c.globalAlpha = 1; c.lineWidth = 2.8;
        c.beginPath();
        if (e.kind === 'mini') { c.fillStyle = '#ff923a'; c.moveTo(X, Y - r); c.lineTo(X + r, Y + r * 0.85); c.lineTo(X - r, Y + r * 0.85); c.closePath(); }
        else { c.fillStyle = '#ff2a3c'; c.rect(X - r * 0.8, Y - r * 0.8, r * 1.6, r * 1.6); }
        c.fill(); c.stroke();
      }
    }
    c.globalAlpha = 1;
    if (mv !== miniView) {
      for (const e of ents) if (e.kind === 'boss' && (revealAll || e.found) && !e.cleared) edgePin(mxp(e.t.x), myp(e.t.z), '#ff2a3c');
      const pt = econ?.post?.t; if (pt) edgePin(mxp(pt.x), myp(pt.z), '#7fd4ff');
    }
    // Draw enemies, Command Post, buildings & helper bots underneath your team
    combat?.mini(c, mxp, myp); econ?.mini(c, mxp, myp); build?.mini(c, mxp, myp); bots?.mini(c, mxp, myp);
    // MOST IMPORTANT LAYER (drawn LAST so nothing ever covers your squad!): YOU + Teammates + pulsing SOS alerts!
    const playersList = combat?.players || [];
    if (playersList.length) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 160);
      playersList.forEach((P, idx) => {
        const h = P.host ? leader : P.ent;
        const tombPos = P.H.dead && P.H.tomb?.pos ? P.H.tomb.pos : null;
        if (!tombPos && (!h || h.gone)) return;
        const wx = tombPos ? tombPos.x : h.x, wz = tombPos ? tombPos.z : h.z;
        const X = mxp(wx), Y = myp(wz), isMe = idx === 0 && !P.ai;
        const low = !P.H.dead && P.H.hp < P.H.max * 0.35;
        if (P.H.dead) {
          // Unmistakable Grave / Tombstone marker on minimap (pulsing crimson = needs rez; pulsing emerald = reviving!)
          const rezzing = !!P.H.rezBy;
          c.strokeStyle = rezzing ? `rgba(125,255,160,${0.65 + 0.35 * pulse})` : `rgba(255,60,60,${0.65 + 0.35 * pulse})`;
          c.lineWidth = 4.5;
          c.beginPath(); c.arc(X, Y, 17 + pulse * 6, 0, 6.3); c.stroke();
          // Rounded-top stone tombstone silhouette
          c.fillStyle = rezzing ? '#b8ffd0' : '#f1f5f9';
          c.strokeStyle = '#050914'; c.lineWidth = 3.5;
          c.beginPath();
          c.arc(X, Y - 3, 8.5, Math.PI, 0);
          c.lineTo(X + 8.5, Y + 10);
          c.lineTo(X - 8.5, Y + 10);
          c.closePath();
          c.fill(); c.stroke();
          // Crisp cross emblem inside grave
          c.strokeStyle = rezzing ? '#0f9d58' : '#e11d48'; c.lineWidth = 2.6;
          c.beginPath(); c.moveTo(X, Y - 6.5); c.lineTo(X, Y + 5.5); c.moveTo(X - 4.5, Y - 1.5); c.lineTo(X + 4.5, Y - 1.5); c.stroke();
          return;
        }
        if (low) {
          c.strokeStyle = `rgba(255,184,58,${0.55 + 0.45 * pulse})`;
          c.lineWidth = 4.5;
          c.beginPath(); c.arc(X, Y, 14 + pulse * 6, 0, 6.3); c.stroke();
        }
        // Bold dark outer halo + bright class fill + crisp white inner ring so teammates pop over any terrain!
        c.fillStyle = isMe ? '#ffe14d' : (P.H.kit?.color || '#7fd4ff');
        c.strokeStyle = '#050914'; c.lineWidth = 4.5;
        c.beginPath(); c.arc(X, Y, isMe ? 12 : 10, 0, 6.3); c.fill(); c.stroke();
        c.strokeStyle = '#ffffff'; c.lineWidth = isMe ? 2.6 : 1.8;
        c.beginPath(); c.arc(X, Y, isMe ? 12 : 10, 0, 6.3); c.stroke();
      });
    } else {
      HERO.concat(ALLY).forEach((h, i) => { if (!h.c.wrap.visible || h.gone) return; c.fillStyle = h.ally ? '#7fd4ff' : i ? '#fff' : '#ffe14d'; c.strokeStyle = '#000'; c.beginPath(); c.arc(mxp(h.x), myp(h.z), i && !h.ally ? 7 : h.ally ? 9 : 11, 0, 6.3); c.fill(); c.stroke(); });
    }
  };
  // M cycles: around you -> whole island -> hidden -> around you
  const setMiniMode = (m) => { miniMode = m; miniZoomBtn.textContent = m === 'island' ? '\u25CE' : '\u2922'; miniZoomBtn.title = m === 'island' ? 'Zoom in around you (M)' : 'Show the whole island (M)'; if (miniOn && W) { drawMini(); drawView(); } };
  const toggleMini = () => {
    if (miniOn && miniMode === 'local') { setMiniMode('island'); return; }
    miniOn = !miniOn; miniEl.style.display = miniOn ? 'block' : 'none'; if (miniOn) setMiniMode('local');
  };
  const miniZoomBtn = document.createElement('button'); miniZoomBtn.className = 'wx-mini-z'; miniZoomBtn.type = 'button'; miniEl.appendChild(miniZoomBtn);
  miniZoomBtn.addEventListener('click', (e) => { e.stopPropagation(); setMiniMode(miniMode === 'island' ? 'local' : 'island'); });
  const miniInfoBtn = document.createElement('button'); miniInfoBtn.className = 'wx-mini-i'; miniInfoBtn.type = 'button'; miniInfoBtn.textContent = 'i'; miniInfoBtn.title = 'Toggle island map inventory (deposits, bosses, portals & camps)'; miniInfoBtn.setAttribute('aria-pressed', 'false'); miniEl.appendChild(miniInfoBtn);
  miniInfoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = hudEl.classList.toggle('open');
    miniInfoBtn.classList.toggle('on', open);
    miniInfoBtn.setAttribute('aria-pressed', String(open));
    sfx.ping?.(open ? 1.15 : 0.95);
  });
  // Minimap + 3D world ping system: left-click minimap or click a dead hero in party frames to ping for everyone
  const mapPings = [];
  let lastPingAt = 0;
  const addMapPing = (x, z, opts = {}) => {
    if (!W || !Number.isFinite(x) || !Number.isFinite(z)) return;
    const now = performance.now();
    if (!opts.remote && now - lastPingAt < 250) return;
    if (!opts.remote) lastPingAt = now;
    const kind = opts.kind === 'dead' ? 'dead' : 'ping';
    const label = String(opts.label || '').slice(0, 24);
    if (!miniOn) { miniOn = true; miniEl.style.display = 'block'; }
    syncMiniView();
    // If requested (e.g. clicking a dead hero off the local minimap), auto-switch to "show the whole island" first
    if (opts.ensureVisible && miniMode === 'local') {
      const px = mxp(x), py = myp(z);
      if (px < 24 || px > MW - 24 || py < 24 || py > MH - 24) setMiniMode('island');
    }
    mapPings.push({ x, z, kind, label, t: 0, dur: 4.2 });
    if (mapPings.length > 8) mapPings.shift();
    sfx.mapPing?.(kind);
    // Soft 3D ground beacon at the pinged location (no hard geometric shapes: soft beam + rising embers)
    const gy = gY(tileAt(x, z), x, z), col = kind === 'dead' ? 0xff5a6a : 0x58d8ff;
    const beam = lightColumn(things, { color: col, r: 0.55, h: 11, pos: V(x, gy, z), gain: 0.45 });
    let bt = 0;
    spawn({ update(dt) {
      bt += dt;
      const k = bt < 0.2 ? bt / 0.2 : Math.max(0, 1 - (bt - 0.2) / 2.2);
      beam.k = k * (0.75 + 0.25 * Math.sin(bt * 8));
      if (bt > 2.4) { things.remove(beam.g); return false; }
      return true;
    } });
    sparks(V(x, gy + 0.35, z), { n: 10, speed: 2.2, dir: V(0, 1, 0), cone: 0.45, color: col, mult: 3.4, life: 0.75, grav: -1.6, size: 0.48 });
    if (opts.broadcast && !opts.remote) window.__net?.sendMapPing?.(x, z, kind, label);
    drawView(0.016);
  };
  window.__mapPing = addMapPing;
  mini.style.cursor = 'crosshair';
  mini.addEventListener('pointerdown', (e) => { if (e.button === 0) e.stopPropagation(); });
  mini.addEventListener('click', (e) => {
    if (e.button !== 0 || !W) return;
    e.stopPropagation();
    const r = mini.getBoundingClientRect();
    if (!r.width || !r.height) return;
    syncMiniView();
    const u = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const v = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    const wx = mv.x0 + u * mv.w, wz = mv.z0 + v * mv.h;
    const myName = window.__net?.state?.name || 'Ping';
    addMapPing(wx, wz, { kind: 'ping', label: myName, broadcast: true });
  });
  setMiniMode('local');
  const _vd = V(), VCORN = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
  let viewSm = null;
  const drawView = (dt = 0.016) => {
    syncMiniView();
    for (let i = mapPings.length - 1; i >= 0; i--) { mapPings[i].t += dt; if (mapPings[i].t >= mapPings[i].dur) mapPings.splice(i, 1); }
    camera.updateMatrixWorld();
    const cp = camera.position, maxReach = Math.max(140, cp.y * 5), raw = VCORN.map(([nx, ny]) => {
      _vd.set(nx, ny, 0.5).unproject(camera).sub(cp).normalize();
      const hl = Math.hypot(_vd.x, _vd.z) || 1e-6;
      const t = Math.min(_vd.y < -0.02 ? -cp.y / _vd.y : 1e9, maxReach / hl);
      return [mxp(cp.x + _vd.x * t), myp(cp.z + _vd.z * t)];
    });
    // Nothing to repaint while the camera footprint, lane badges, and map pings are stationary.
    let dirty = mapPings.length > 0 || !viewSm || raw.some(([x, y], i) => Math.abs(x - viewSm[i][0]) > 0.02 || Math.abs(y - viewSm[i][1]) > 0.02);
    for (const e of ents) if (e.kind === 'portal') {
      const badge = e.closed ? 0 : e.assault ? 2 : e.quiet ? 1 : 0;
      if (e.viewBadge !== badge) { e.viewBadge = badge; dirty = true; }
    }
    if (!dirty) return;
    const c = viewC.getContext('2d'); c.clearRect(0, 0, 520, 450);
    if (!viewSm) viewSm = raw.map((p) => p.slice());
    else {
      const k = 1 - Math.exp(-Math.min(dt, 0.05) * 14);
      for (let i = 0; i < 4; i++) {
        viewSm[i][0] += (raw[i][0] - viewSm[i][0]) * k;
        viewSm[i][1] += (raw[i][1] - viewSm[i][1]) * k;
      }
    }
    const pts = viewSm;
    c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath();
    c.fillStyle = 'rgba(255,255,255,.14)'; c.fill(); c.lineJoin = 'round'; c.lineWidth = 7; c.strokeStyle = 'rgba(0,0,0,.55)'; c.stroke(); c.lineWidth = 3.5; c.strokeStyle = '#fff'; c.stroke();
    c.font = '700 30px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 5; c.strokeStyle = 'rgba(0,0,0,.8)';
    for (const [ch, x, y, col] of [['N', 260, 24, '#ff6a5a'], ['S', 260, 426, '#fff'], ['E', 496, 225, '#fff'], ['W', 24, 225, '#fff']]) { c.strokeText(ch, x, y); c.fillStyle = col; c.fillText(ch, x, y); }
    // Assault (hot) and quiet lane icons pinned right on the minimap's perimeter bearings
    const BEARING = [
      [482, 225], [458, 392], [260, 396], [62, 392],
      [38, 225], [62, 58], [260, 54], [458, 58],
    ];
    for (const e of ents) {
      if (e.kind !== 'portal' || e.closed || (!e.assault && !e.quiet)) continue;
      const bi = (Math.round(Math.atan2(e.t.z, e.t.x) / (Math.PI / 4)) + 8) % 8;
      const [bx0, by0] = BEARING[bi];
      c.save();
      c.beginPath(); c.arc(bx0, by0, 21, 0, 6.283);
      c.fillStyle = e.assault ? 'rgba(210,36,24,.92)' : 'rgba(24,130,86,.92)';
      c.fill(); c.lineWidth = 4; c.strokeStyle = e.assault ? '#ffd34d' : '#9dffb8'; c.stroke();
      c.font = '900 22px system-ui,sans-serif'; c.fillStyle = '#fff';
      c.fillText(e.assault ? '⚔' : '✦', bx0, by0 + 1);
      c.restore();
    }
    // yellow arrow riding the top (far) edge of the view box, pointing the way the camera looks
    const mx = (pts[0][0] + pts[1][0]) / 2, my = (pts[0][1] + pts[1][1]) / 2, cx0 = pts.reduce((a, p) => a + p[0], 0) / 4, cy0 = pts.reduce((a, p) => a + p[1], 0) / 4;
    let ux = mx - cx0, uy = my - cy0; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const bx = mx + ux * 3, by = my + uy * 3, px = -uy, py = ux;
    c.beginPath(); c.moveTo(bx + ux * 30, by + uy * 30); c.lineTo(bx + px * 19, by + py * 19); c.lineTo(bx - px * 19, by - py * 19); c.closePath();
    c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,.85)'; c.stroke(); c.fillStyle = '#ffe14d'; c.fill();
    // Active tactical & fallen-hero pings on the minimap
    for (const p of mapPings) {
      const X = mxp(p.x), Y = myp(p.z);
      const life = Math.max(0, 1 - p.t / p.dur), fade = Math.min(1, life * 3);
      const isDead = p.kind === 'dead';
      const rgb = isDead ? '255,90,106' : '88,216,255';
      const hex = isDead ? '#ff5a6a' : '#58d8ff';
      c.save();
      // Two soft glowing pulse waves
      for (let w = 0; w < 2; w++) {
        const ph = (p.t * 1.15 + w * 0.5) % 1;
        const rad = 10 + ph * 46;
        const g2 = c.createRadialGradient(X, Y, rad * 0.5, X, Y, rad);
        g2.addColorStop(0, `rgba(${rgb},0)`);
        g2.addColorStop(0.75, `rgba(${rgb},${(0.65 * (1 - ph) * fade).toFixed(3)})`);
        g2.addColorStop(1, `rgba(${rgb},0)`);
        c.fillStyle = g2;
        c.beginPath(); c.arc(X, Y, rad, 0, 6.283); c.fill();
      }
      // Crisp bright center beacon dot
      const glow = c.createRadialGradient(X, Y, 2, X, Y, 18);
      glow.addColorStop(0, `rgba(255,255,255,${(0.95 * fade).toFixed(3)})`);
      glow.addColorStop(0.45, `rgba(${rgb},${(0.85 * fade).toFixed(3)})`);
      glow.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = glow;
      c.beginPath(); c.arc(X, Y, 18, 0, 6.283); c.fill();
      if (p.label) {
        c.font = '800 20px system-ui,sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'bottom';
        const lx = Math.max(58, Math.min(MW - 58, X)), ly = Math.max(32, Y - 18);
        c.lineWidth = 5; c.strokeStyle = `rgba(5,9,20,${(0.9 * fade).toFixed(3)})`;
        c.strokeText(p.label, lx, ly);
        c.fillStyle = hex; c.globalAlpha = fade;
        c.fillText(p.label, lx, ly);
      }
      c.restore();
    }
  };

  // ------------------------------------------------------------------ demos
  let token = 0;
  const explore = async () => {
    const me = ++token; speedMul = 2.6; const order = ['wood', 'stone', 'copper', 'iron', 'silver', 'gold', 'gems'];
    for (const k of order) {
      if (me !== token) return;
      const here = fromWorld(leader.x, leader.z), { dist } = { dist: W.flood.dist }, list = ents.filter((e) => e.node && e.node.kind === k && !e.found);
      if (!list.length) continue;
      list.sort((a, b) => hexDist(here.q, here.r, a.t.q, a.t.r) - hexDist(here.q, here.r, b.t.q, b.t.r));
      await walkTo(list[0].t); if (me !== token) return; await wait(0.6);
    }
    speedMul = 1; toast('<b>Explorer finished</b> · all resource tiers found', '#7dffa0');
  };
  const reveal = () => {
    revealAll = !revealAll; if (revealAll) Gsaved = Gf.slice(); else if (Gsaved) Gf.set(Gsaved);
    scene.fog.near = revealAll ? 400 : 75; scene.fog.far = revealAll ? 900 : 200; camera.far = revealAll ? 800 : 230; camera.updateProjectionMatrix();
    goCam(...(revealAll ? [[0, 100 * MAP_R / 20, 84 * MAP_R / 20], [0, 0, 0]] : [[leader.x, 8, leader.z + 7], [leader.x, 1, leader.z]])); applyCam(); drawMini();
  };
  const nearest = (type) => { let best = null, bd = 1e9; for (const t of W.tiles) if (t.type === type && !t.node && !t.portal && !t.camp && !t.poi && !t.scenery && !t.boss && !t.i0 && t.d > 1) { const d = Math.hypot(t.x - leader.x, t.z - leader.z); if (d < bd) { bd = d; best = t; } } return best; };

  const chopAndBuild = async (file, rad, label) => {
    const me = ++token; speedMul = 1.6;
    const t = nearest('forest') || nearest('grass'); if (!t) return;
    toast('Heading for ' + (t.type === 'forest' ? 'a forest' : 'open ground') + ' to clear space', '#9fd8ff');
    // footprint outline: red while blocked, blue when clear
    const ring6 = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return V(Math.cos(a) * 1.12, 0.12, Math.sin(a) * 1.15); })), new THREE.LineBasicMaterial({ color: 0xff4a4a, toneMapped: false }));
    ring6.position.set(t.x, 0, t.z); things.add(ring6);
    await walkTo(t); if (me !== token) { things.remove(ring6); return; }
    leader.c.play('Idle_A'); const knight = HERO[1]; knight.c.play('Melee_1H_Attack_Chop', { once: true });
    const trees = t.decor.slice(); for (let k = 1; k <= 3; k++) {
      await wait(0.55); sfx.hammer(); const p = V(t.x, 0.5, t.z); debris(p, { n: 10, speed: 4, colors: [0x4f8f3a, 0x6b4a2a], size: 0.12 }); puff(p, { size: 0.9, grow: 1.5, life: 1, color: 0x6e8a55, rise: 0.4 });
      for (const it of trees) setItem(it, 1 - k / 3 * 0.95); knight.c.play('Melee_1H_Attack_Chop', { once: true });
    }
    for (const it of trees) setItem(it, 0.0001); t.type = 'grass'; sfx.thud();
    ring6.material.color.set(0x58b4ff); sparks(V(t.x, 0.3, t.z), { n: 20, speed: 5, color: 0x9fd8ff, mult: 5 }); worldText(V(t.x, 1.8, t.z), 'SPACE CLEARED', '#bfe6ff');
    await wait(0.8); if (me !== token) { things.remove(ring6); return; }
    await buildOn(t, file, rad, label); things.remove(ring6); speedMul = 1;
  };
  // world labels are drawn as fixed-size overlay text (combat's resPop), never as 3D sprites that balloon near the camera
  const worldText = (v, text, color) => { if (combat?.resPop) combat.resPop(v.x, v.y, v.z, 0, text, color); else popText(v, text, { color, size: 0.3 }); };
  const buildOn = async (t, file, rad, label) => {
    const o = await inst(file); patchObj(o); o.position.set(t.x, 0, t.z); o.scale.setScalar(file.includes('watchtower') ? 1.3 : 1.15); things.add(o);
    const sc = await inst('building_scaffolding.gltf'); patchObj(sc); sc.position.set(t.x, 0, t.z); things.add(sc);
    const below = new THREE.Plane(V(0, -1, 0), 0), above = new THREE.Plane(V(0, 1, 0), 0), clip = (m, pl) => m.traverse((x) => { if (x.material) for (const k of [].concat(x.material)) { k.clippingPlanes = pl ? [pl] : null; k.needsUpdate = true; } });
    clip(o, below); clip(sc, above); below.constant = 0.01; above.constant = -0.01; sfx.creak();
    await glowRise(V(t.x, 0, t.z), 0.95, 3.2, 1.5, (y) => { below.constant = y; above.constant = -y; });
    clip(o, null); things.remove(sc); sfx.boom(0.5); ring(V(t.x, 0.1, t.z), { r: 3.2, color: 0x9fd8ff, life: 0.7, mult: 3 }); flash(V(t.x, 1.5, t.z), { color: 0x9fd8ff, k: 9, life: 0.35, dist: 6 });
    worldText(V(t.x, 2.6, t.z), label, '#bfe6ff'); buildings.push({ t, rad, obj: o }); toast(`<b>${label}</b> · reveals ${rad} hexes around it`, '#9fd8ff');
    t.solid = true; evict(t); return o;
  };
  // a building takes the whole hex: anyone standing on it (heroes, helper bots, mobs) is transported to the nearest available open hex
  const evict = (t) => {
    const out = (x, z) => {
      const seen = new Set([`${t.q},${t.r}`]), q = [t];
      let best = null, bd = 1e9, bestRing = 99;
      for (let i = 0; i < q.length && i < 120; i++) {
        const cur = q[i];
        const ringD = hexDist(t.q, t.r, cur.q, cur.r);
        if (best && ringD > bestRing) break;
        for (const [dq, dr] of DIRS) {
          const k = (cur.q + dq) + ',' + (cur.r + dr);
          if (seen.has(k)) continue;
          seen.add(k);
          const n = W.map.get(k);
          if (!n) continue;
          if (isWalkable(n)) {
            const nr = hexDist(t.q, t.r, n.q, n.r);
            const d = Math.hypot(n.x - x, n.z - z);
            if (!best || nr < bestRing || (nr === bestRing && d < bd)) { best = n; bd = d; bestRing = nr; }
          }
          if (hexDist(t.q, t.r, n.q, n.r) < 5) q.push(n);
        }
      }
      return best;
    };
    const onTile = (x, z) => tileAt(x, z) === t || Math.hypot(x - t.x, z - t.z) < 0.95;
    if (onTile(leader.x, leader.z)) {
      const n = out(leader.x, leader.z);
      if (n) { cancelWalk(); leader.x = n.x; leader.z = n.z; leader.c?.wrap?.position.set(n.x, gY(n, n.x, n.z), n.z); ring(V(n.x, gY(n, n.x, n.z) + 0.1, n.z), { r: 1.0, color: 0x9fd8ff, life: 0.35, mult: 2 }); }
    }
    for (const a of ALLY) {
      if (a.gone || !onTile(a.x, a.z)) continue;
      const n = out(a.x, a.z);
      if (n) { a.x = n.x; a.z = n.z; a.c?.wrap?.position.set(n.x, gY(n, n.x, n.z), n.z); }
    }
    bots?.evict?.(t, out, onTile);
    for (const m of combat?.mobs?.() || []) if (onTile(m.x, m.z)) { const n = out(m.x, m.z); if (n) { m.x = n.x; m.z = n.z; } }
  };
  const here = () => { const h = fromWorld(leader.x, leader.z); return W.map.get(h.q + ',' + h.r); };

  // ------------------------------------------------------------------ game plan overlay: the intended phases of a run, drawn against what THIS map can actually supply
  // Supply = every deposit's value (amount x tier weight) released once the party could plausibly reach it (walk time x a scouting detour, plus
  // the time to beat its guards) and then harvested over a short ramp. Target = the share of the map's total value a run should hold by each minute.
  // Red shading marks minutes where the map is starving the plan; green means the map is ahead of it.
  const PHASES = [
    { n: 'Landing', a: 0, b: 3, c: '#ff9a4a', goal: 'Survive the first waves. Grab wood and stone.' },
    { n: 'Foothold', a: 3, b: 8, c: '#ffd34d', goal: 'Command post and first towers. Scout copper and iron.' },
    { n: 'Fort', a: 8, b: 15, c: '#7dffa0', goal: 'Walls, upgrades, bots, all paid in gold and metal. Hunting party clears camps for silver and gold.' },
    { n: 'Expansion', a: 15, b: 22, c: '#5ad1ff', goal: 'Second base at the far deposits. Hold the choke points.' },
    { n: 'Hunt', a: 22, b: 30, c: '#c070ff', goal: 'Close portals, find the boss lair. Gems are shared team XP: the whole group levels up together, so they are not for building.' },
  ];
  const TARGET = [[0, 0], [3, 0.06], [8, 0.2], [15, 0.45], [22, 0.7], [30, 0.92]], WEIGHT = [0, 1, 2, 4, 8], GUARD = [0, 0, 60, 120, 180], OPEN = [0, 15, 150, 420, 840], RAMP = [60, 60, 120, 180, 240];
  const lerpKeys = (pts, x) => { for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); } return pts[pts.length - 1][1]; };
  const planData = () => {
    const list = W.nodes.filter((n) => RES[n.kind].use !== 'xp').map((n) => {
      const c = W.flood.dist.get(n.q + ',' + n.r) ?? 99, reach = OPEN[n.tier] + c * 2 / SPEED * 3 + GUARD[n.tier];
      return { n, reach, value: n.amount * WEIGHT[n.tier], color: RES[n.kind].color };
    }).sort((x, y) => x.reach - y.reach);
    const total = list.reduce((s, x) => s + x.value, 0);
    const supply = (m) => list.reduce((s, x) => s + x.value * clamp((m * 60 - x.reach) / RAMP[x.n.tier]), 0) / total;
    return { list, total, supply };
  };
  const planEl = document.createElement('div'); planEl.className = 'wx wx-plan'; planEl.style.display = 'none'; ui.appendChild(planEl);
  const planCv = document.createElement('canvas'); planCv.width = 1040; planCv.height = 600; planEl.appendChild(planCv);
  const planBtn = document.createElement('button'); planBtn.className = 'wx-plan-b'; planEl.appendChild(planBtn);
  const chartBtn = document.createElement('button'); chartBtn.className = 'wx-plan-b'; chartBtn.style.right = '96px'; planEl.appendChild(chartBtn);
  const goalsEl = document.createElement('div'); goalsEl.className = 'wx-goals'; planEl.insertBefore(goalsEl, planCv);
  let planOn = false, planLight = false, planChart = false;
  // Plain-language version of the plan: the five stages of a run, which one you are in, and how much of each you have done.
  const drawGoals = () => {
    const tot = total(), nodeFound = (tr) => ents.filter((e) => e.node && e.node.tier === tr && RES[e.node.kind].use !== 'xp' && e.found).length, nodeAll = (tr) => W.nodes.filter((n) => n.tier === tr && RES[n.kind].use !== 'xp').length;
    const prog = [
      [nodeFound(1), nodeAll(1), 'wood and stone deposits found'],
      [nodeFound(2), nodeAll(2), 'copper and iron deposits found'],
      [nodeFound(3), nodeAll(3), 'silver and gold deposits found'],
      [found.camp || 0, tot.camp || 0, 'guard camps found'],
      [(found.portal || 0) + (found.boss || 0), (tot.portal || 0) + (tot.boss || 0), 'portals and boss lair found'],
    ];
    const say = ['Survive the first waves and grab wood and stone.', 'Build your command post and first towers. Scout for copper and iron.', 'Wall in your base and upgrade. Spend gold and metal; the hunting party finds silver and gold.',
      'Claim a second base near the far deposits and hold the choke points.', 'Close the portals and find the boss lair. Gems are team XP shared by the whole group.'];
    const now = Math.max(0, PHASES.findIndex((p) => clock / 60 < p.b)), cur = clock / 60 >= 30 ? 4 : now, ok = W.checks.filter((c) => c.ok).length;
    goalsEl.innerHTML = `<h3>Run goals</h3><p>${W.name} · ${fmt(clock)} · A run has five stages. Work on the stage you are in; the bar shows how much of it you have found or finished.</p>`
      + PHASES.map((p, i) => { const [d, n, lbl] = prog[i], pc = n ? Math.round(100 * d / n) : 0; return `<div class="wx-ph ${i === cur ? 'now' : ''} ${n && d >= n ? 'done' : ''}" style="--c:${p.c}"><b>${i + 1}. ${p.n}</b><i>${p.a}–${p.b} min</i>${i === cur ? '<em>YOU ARE HERE</em>' : ''}<span>${say[i]}</span><div class="wx-pb"><u style="width:${pc}%"></u></div><small>${d} of ${n} ${lbl}</small></div>`; }).join('')
      + `<p class="fine">This map passed ${ok} of ${W.checks.length} fairness checks, so each stage has enough to find. Press P to close.</p>`;
  };
  const drawPlan = () => {
    if (!W || !planOn) return;
    planEl.classList.toggle('light', planLight); planCv.style.display = planChart ? 'block' : 'none'; goalsEl.style.display = planChart ? 'none' : 'block'; chartBtn.textContent = planChart ? 'Back to goals' : 'Dev: pacing chart';
    chartBtn.style.cssText = `right:96px;background:${planLight ? '#fff' : '#18223a'};color:${planLight ? '#1d2433' : '#eef3ff'}`;
    if (!planChart) { planBtn.textContent = planLight ? '☾ Dark' : '☀ Light'; planBtn.style.cssText = `background:${planLight ? '#fff' : '#18223a'};color:${planLight ? '#1d2433' : '#eef3ff'}`; drawGoals(); return; }
    const c = planCv.getContext('2d'), CW = 1040, CH = 600, th = planLight
      ? { bg: '#f7f5ef', fg: '#1d2433', mute: '#6b7488', grid: 'rgba(0,0,0,.09)', panel: '#ffffff', tgt: '#c47a00', sup: '#2a9d57', bad: 'rgba(220,60,60,.26)' }
      : { bg: '#0f1626', fg: '#eef3ff', mute: '#8d9ab6', grid: 'rgba(255,255,255,.09)', panel: '#18223a', tgt: '#ffd34d', sup: '#5fe39a', bad: 'rgba(255,90,90,.3)' };
    planBtn.textContent = planLight ? '☾ Dark' : '☀ Light'; planBtn.style.cssText = `background:${th.panel};color:${th.fg}`;
    c.clearRect(0, 0, CW, CH); c.fillStyle = th.bg; c.fillRect(0, 0, CW, CH);
    c.fillStyle = th.fg; c.font = '700 24px system-ui,sans-serif'; c.fillText('Game plan: phases against this map', 28, 42);
    c.font = '500 14px system-ui,sans-serif'; c.fillStyle = th.mute; c.fillText(`${W.name} · seed ${seed} · supply is what the map releases, target is what a healthy run holds. Press P to close.`, 28, 64);
    const X0 = 70, X1 = CW - 30, PY = 86, PH = 62, Y0 = 190, Y1 = 470, xs = (m) => X0 + (X1 - X0) * m / 30, ys = (v) => Y1 - (Y1 - Y0) * v;
    // phase bands
    for (const p of PHASES) {
      c.fillStyle = p.c + (planLight ? '55' : '33'); c.fillRect(xs(p.a), PY, xs(p.b) - xs(p.a) - 3, PH); c.fillStyle = p.c; c.fillRect(xs(p.a), PY, xs(p.b) - xs(p.a) - 3, 5);
      c.fillStyle = th.fg; c.font = '700 15px system-ui,sans-serif'; c.fillText(p.n, xs(p.a) + 8, PY + 26); c.fillStyle = th.mute; c.font = '500 11px system-ui,sans-serif';
      const words = p.goal.split(' '), maxW = xs(p.b) - xs(p.a) - 18; let line = '', ly = PY + 42;
      for (const w of words) { const t = line + w + ' '; if (c.measureText(t).width > maxW && line) { c.fillText(line, xs(p.a) + 8, ly); line = w + ' '; ly += 12; } else line = t; }
      c.fillText(line, xs(p.a) + 8, ly);
    }
    // grid
    c.strokeStyle = th.grid; c.lineWidth = 1; c.fillStyle = th.mute; c.font = '500 12px system-ui,sans-serif';
    for (let m = 0; m <= 30; m += 5) { c.beginPath(); c.moveTo(xs(m), Y0); c.lineTo(xs(m), Y1); c.stroke(); c.fillText(m + ' min', xs(m) - 14, Y1 + 18); }
    for (let v = 0; v <= 1.001; v += 0.25) { c.beginPath(); c.moveTo(X0, ys(v)); c.lineTo(X1, ys(v)); c.stroke(); c.fillText(Math.round(v * 100) + '%', 30, ys(v) + 4); }
    const { list, supply } = planData(), steps = 150;
    // gap shading and curves
    for (let i = 0; i < steps; i++) {
      const m0 = 30 * i / steps, m1 = 30 * (i + 1) / steps, s = supply(m0), t = lerpKeys(TARGET, m0);
      if (s < t) { c.fillStyle = th.bad; c.fillRect(xs(m0), ys(t), xs(m1) - xs(m0) + 0.5, ys(s) - ys(t)); }
    }
    c.beginPath(); c.moveTo(xs(0), ys(0)); for (let i = 0; i <= steps; i++) c.lineTo(xs(30 * i / steps), ys(supply(30 * i / steps))); c.lineTo(xs(30), ys(0)); c.closePath(); c.fillStyle = th.sup + '33'; c.fill();
    c.beginPath(); for (let i = 0; i <= steps; i++) { const m = 30 * i / steps; i ? c.lineTo(xs(m), ys(supply(m))) : c.moveTo(xs(m), ys(supply(m))); } c.lineWidth = 3.5; c.strokeStyle = th.sup; c.stroke();
    c.beginPath(); c.setLineDash([9, 6]); TARGET.forEach(([m, v], i) => (i ? c.lineTo(xs(m), ys(v)) : c.moveTo(xs(m), ys(v)))); c.lineWidth = 3; c.strokeStyle = th.tgt; c.stroke(); c.setLineDash([]);
    c.font = '700 13px system-ui,sans-serif'; c.fillStyle = th.sup; c.fillText('Map supply', xs(18), ys(supply(18)) - 12); c.fillStyle = th.tgt; c.fillText('Target for a healthy run', xs(23.5), ys(lerpKeys(TARGET, 23.5)) + 20);
    // deposits along the bottom of the chart, in the order the party could reach them; solid once found
    const foundSet = new Set(ents.filter((e) => e.node && e.found).map((e) => e.node.id));
    list.forEach((x, i) => {
      const m = x.reach / 60; if (m > 30) return; const px = xs(m), py = Y1 + 34 + (i % 3) * 11;
      c.beginPath(); c.arc(px, py, 4.2, 0, 6.3); if (foundSet.has(x.n.id)) { c.fillStyle = x.color; c.fill(); } else { c.lineWidth = 1.8; c.strokeStyle = x.color; c.stroke(); }
    });
    c.fillStyle = th.mute; c.font = '500 11px system-ui,sans-serif'; c.fillText('Deposits by earliest sensible arrival (filled = found)', 70, Y1 + 76);
    // now line
    const nowM = Math.min(30, clock / 60); c.strokeStyle = th.fg; c.lineWidth = 2; c.beginPath(); c.moveTo(xs(nowM), Y0 - 12); c.lineTo(xs(nowM), Y1); c.stroke(); c.fillStyle = th.fg; c.font = '700 12px system-ui,sans-serif'; c.fillText('now ' + fmt(clock), xs(nowM) - 22, Y0 - 16);
    // per-tier pacing readout
    const tiers = [1, 2, 3, 4].map((tr) => { const l = list.filter((x) => x.n.tier === tr); return { tr, n: l.length, first: l.length ? l[0].reach : null, third: l.length ? l[Math.min(2, l.length - 1)].reach : null, got: l.filter((x) => foundSet.has(x.n.id)).length }; });
    const names = ['', 'Wood and stone', 'Copper and iron', 'Silver and gold', 'Gems'], dueAt = [0, 0, 5, 12, 20], bx = 28, bw = (CW - 56 - 3 * 12) / 4;
    tiers.forEach((t, i) => {
      const x = bx + i * (bw + 12), y = 520, late = t.first !== null && t.first / 60 > dueAt[t.tr] + 4;
      c.fillStyle = th.panel; c.beginPath(); c.roundRect(x, y, bw, 68, 10); c.fill(); c.fillStyle = late ? '#ff6a6a' : th.sup; c.fillRect(x, y + 10, 4, 48);
      c.fillStyle = th.fg; c.font = '700 14px system-ui,sans-serif'; c.fillText(`Tier ${t.tr} · ${names[t.tr]}`, x + 14, y + 22);
      c.fillStyle = th.mute; c.font = '500 12px system-ui,sans-serif'; c.fillText(t.n ? `first in reach ${fmt(t.first)} · third ${fmt(t.third)}` : 'none on this map', x + 14, y + 40); c.fillText(`${t.got} of ${t.n} found · wanted by minute ${dueAt[t.tr] || 'one'}${late ? ' (late)' : ''}`, x + 14, y + 56);
    });
  };
  const togglePlan = () => { planOn = !planOn; planEl.style.display = planOn ? 'block' : 'none'; drawPlan(); };
  planBtn.addEventListener('click', () => { planLight = !planLight; drawPlan(); });
  chartBtn.addEventListener('click', () => { planChart = !planChart; drawPlan(); });
  css.textContent += `.wx-goals{padding:22px 26px 18px;background:#0f1626;color:#eef3ff;font:500 13px system-ui,sans-serif}.wx-plan.light .wx-goals{background:#f7f5ef;color:#1d2433}
  .wx-goals h3{margin:0 0 4px;font:700 24px system-ui,sans-serif}.wx-goals p{margin:0 0 14px;color:#8d9ab6;line-height:1.4}.wx-plan.light .wx-goals p{color:#6b7488}.wx-goals .fine{margin:12px 0 0;font-size:12px}
  .wx-ph{position:relative;display:grid;grid-template-columns:150px 1fr;gap:2px 14px;padding:9px 12px 9px 16px;margin-bottom:7px;border-radius:10px;background:#18223a;border-left:5px solid var(--c);opacity:.75}.wx-plan.light .wx-ph{background:#fff}
  .wx-ph.now{opacity:1;outline:2px solid var(--c)}.wx-ph b{font:700 15px system-ui,sans-serif}.wx-ph i{grid-column:1;font-style:normal;color:#8d9ab6;font-size:12px}.wx-ph span{grid-column:2;grid-row:1/3;align-self:center}
  .wx-ph em{position:absolute;right:12px;top:8px;font:700 10px system-ui,sans-serif;letter-spacing:.08em;padding:2px 7px;border-radius:99px;background:var(--c);color:#111}
  .wx-ph .wx-pb{grid-column:1/3;height:6px;border-radius:4px;background:rgba(128,128,128,.25);overflow:hidden;margin-top:5px}.wx-ph .wx-pb u{display:block;height:100%;background:var(--c)}.wx-ph small{grid-column:1/3;color:#8d9ab6}.wx-ph.done small::before{content:'✓ ';color:#5fe39a}
  .wx-ph.now span{padding-right:100px}.wx-plan{left:50%;top:50%;transform:translate(-50%,-50%);width:min(94%,1040px);border-radius:16px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.55);pointer-events:auto}#stage .wx-plan canvas{position:relative;inset:auto;display:block;width:100%;height:auto;aspect-ratio:1040/600}
  .wx-plan-b{position:absolute;right:14px;top:14px;border:1px solid rgba(128,128,128,.4);border-radius:8px;padding:5px 11px;font:600 12px system-ui,sans-serif;cursor:pointer}`;

  // Live atmospheric event mood transitions (Blood Moon crimson, Blizzard Squall icy frost, Rift Surge violet, Relic gold)
  const EVENT_MOODS = {
    default:        { bg: new THREE.Color(0x141b2b), sun: new THREE.Color(0xfff0dc), sunI: 1.25 },
    blood_moon:     { bg: new THREE.Color(0x300a14), sun: new THREE.Color(0xff6b78), sunI: 1.45 },
    frost_squall:   { bg: new THREE.Color(0x88adc8), sun: new THREE.Color(0xc8ecff), sunI: 1.15 },
    rift_surge:     { bg: new THREE.Color(0x1e1036), sun: new THREE.Color(0xc49aff), sunI: 1.35 },
    golden_tide:    { bg: new THREE.Color(0x282012), sun: new THREE.Color(0xffe08a), sunI: 1.50 },
    relic_blessing: { bg: new THREE.Color(0x1f2230), sun: new THREE.Color(0xffe69a), sunI: 1.45 },
    titan_march:    { bg: new THREE.Color(0x281410), sun: new THREE.Color(0xffa46a), sunI: 1.40 },
  };
  let targetMood = EVENT_MOODS.default;
  const setEventMood = (id) => { targetMood = EVENT_MOODS[id] || EVENT_MOODS.default; };
  onTick((dt) => {
    if (!g.visible) return;
    const k = Math.min(1, dt * 1.4);
    scene.background.lerp(targetMood.bg, k);
    scene.fog.color.lerp(targetMood.bg, k);
    sun.color.lerp(targetMood.sun, k);
    sun.intensity = lerp(sun.intensity, targetMood.sunI, k);
  });

  // ------------------------------------------------------------------ combat (fx-combat.js): mobs, auto-battle, abilities, targets, gems
  combat = initCombat({
    g, ui, css, HERO, stage, getLeader: () => leader, getW: () => W, getEnts: () => ents, tileAt, roomAt, slideMove, walkAt, gY, seenAt, isKnown: (x, z) => !fogOn || revealAll || knownAt(x, z) > 0.2, setEventMood, deepFog, fogUni: uni, applyFog, fogAll: cloudCtl.fogAll, revealFog: cloudCtl.reveal, releaseFog: cloudCtl.release, toast, cancelWalk,
    active: () => g.visible && !!W, shown: (x, z) => !fogOn || revealAll || seenAt(x, z) > 0.35, isMoving: () => path.length > 0 || keys.size > 0,
    walkToXZ: (x, z) => { const t = tileAt(x, z); if (t && isWalkable(t)) walkTo(t); },
    setLook, LOOKS, setSpd: (f) => { heroSpd = f; }, carrying: () => !!econ?.carrying(), working: () => !!econ?.working(), econ: () => econ, build: () => build, commander: () => commander, things, patchObj, onDeath: (x, z) => econ?.dropOnDeath(x, z), ecoReset: () => { econ?.reset(); build?.reset(); }, structures: () => [...(econ?.structures() || []), ...(build?.structures() || [])],
    teleport: (x, z) => { cancelWalk(); for (const h of HERO) { h.x = x; h.z = z; } seedTrail(x, z); lastLx = x; lastLz = z; },
    setLeader: (name) => { const i = HERO.findIndex((h) => h.name === name); if (i > 0) HERO.unshift(...HERO.splice(i, 1)); leader = HERO[0]; HERO.forEach((h, k) => { h.c.wrap.visible = !k; h.was = null; h.lv = 0; }); },
    party: () => { HERO.forEach((h) => { h.c.wrap.visible = true; h.was = null; }); },
    makeHero, dropHero, clearAllies, lockHeroCam, enterSpectatorCam,
    setKeys: (t) => showKeys(t),
    fresh: () => newWorld(seed), newSeed: (s) => { token++; cancelWalk(); return newWorld(s); }, seed: () => seed,
  });
  econ = initEconomy({
    g, ui, css, things, toast, getLeader: () => leader, getW: () => W, getEnts: () => ents, tileAt, roomAt, walkTo, cancelWalk, keysDown: () => keys.size > 0, addChip, iconSvg, setItem, buildOn, groundHit, dom,
    combat: () => combat, camPos: () => camera.position, setSlow: (f) => { slowMul = f; }, gY, patchObj, revealAll: () => revealAll, active: () => g.visible && !!W, coach: () => coach?.tip(),
  });
  window.__econ = econ;   window.__world = { tileAt, roomAt, slideMove, unstick, walkTo, ...cloudCtl, seed: () => seed, newSeed: (s) => { token++; cancelWalk(); return newWorld(s); }, teleport: (x, z) => { cancelWalk(); for (const h of HERO) { h.x = x; h.z = z; } seedTrail(x, z); lastLx = x; lastLz = z; }, leader: () => leader, W: () => W, reveal, miniMode: setMiniMode, isKnown: (x, z) => !fogOn || revealAll || knownAt(x, z) > 0.2, peek: (x, z, o) => startPeek(x, z, o), peeking: () => peek.k > 0, info: () => new Promise((ok) => { const i = renderer.info; i.autoReset = false; i.reset(); requestAnimationFrame(() => requestAnimationFrame(() => { const r = { calls: i.render.calls / 2, tris: Math.round(i.render.triangles / 2) }; i.autoReset = true; ok(r); })); }) };
  // Instant stress-test helper: spawns N animated GPU mobs + M firing instanced towers around the base for benchmarking
  window.__stress = (mobCount = 1000, towerCount = 100) => {
    if (!W || !combat?.on) return { error: 'run not active' };
    if (!econ.post?.built) { const t0 = tileAt(0, 0); if (t0) econ.placePost?.(t0); if (econ.post) { econ.post.prog = 1; econ.post.built = true; econ.post.hp = econ.postMax || 1200; } }
    const cx0 = econ.post ? econ.post.t.x : 0, cz0 = econ.post ? econ.post.t.z : 0;
    const types = ['arrow', 'cannon', 'frost'];
    const cands = W.tiles.filter((t) => !t.solid && isWalkable(t) && t.type !== 'bridge' && !t.ramp && !t.node && !t.portal && !t.camp && !t.poi && !t.boss && !t.mini && Math.hypot(t.x - cx0, t.z - cz0) > 2.2)
      .sort((a, b) => Math.hypot(a.x - cx0, a.z - cz0) - Math.hypot(b.x - cx0, b.z - cz0));
    let towersAdded = 0;
    for (const t of cands) {
      if (towersAdded >= towerCount) break;
      if (build.placeInstant(t, types[towersAdded % types.length])) towersAdded++;
    }
    const mobTypes = ['minion', 'warrior', 'rogue', 'mage', 'warlord'];
    const weights = [0.42, 0.28, 0.16, 0.12, 0.02];
    const pickT = () => { let r = Math.random(); for (let i = 0; i < mobTypes.length; i++) { if ((r -= weights[i]) <= 0) return mobTypes[i]; } return 'minion'; };
    const rings = W.tiles.filter((t) => !t.solid && isWalkable(t) && Math.hypot(t.x - cx0, t.z - cz0) >= 8 && Math.hypot(t.x - cx0, t.z - cz0) <= 28);
    let mobsAdded = 0;
    for (let i = 0; i < mobCount; i++) {
      const t = rings[i % rings.length]; if (!t) break;
      const m = combat.addMob(pickT(), t.x + rand(-0.7, 0.7), t.z + rand(-0.7, 0.7));
      if (m) { m.state = 'chase'; m.vis = true; mobsAdded++; }
    }
    revealAll = true;
    combat.run.reveal = true;
    return { mobsAdded, towersAdded, totalMobs: combat.mobs().length, totalBuildings: build.list().length };
  };
  build = initBuild({ things, toast, addChip, tileAt, groundHit, dom, getLeader: () => leader, getW: () => W, getEnts: () => ents, setItem, evict, patchObj, applyFog, gY, iconSvg, css, ui, tray, combat: () => combat, econ: () => econ, active: () => g.visible && !!W, keysDown: () => keys.size > 0 });
  window.__build = build;
  upg = initUpgrades({ things, toast, ui, tray, css, combat: () => combat, econ: () => econ, build: () => build, iconSvg, getLeader: () => leader, active: () => g.visible && !!W, tileAt, gY });
  window.__upg = upg;
  bots = initBots({
    things, toast, ui, tray, css, addChip, iconSvg, combat: () => combat, econ: () => econ, build: () => build, getLeader: () => leader, getW: () => W, active: () => g.visible && !!W, tileAt, gY, inst, patchObj,
    makeBot: async (file) => { const c = await char(file, 0.82); g.add(c.wrap); c.play('Idle_A'); return c; },
  });
  window.__bots = bots;
  hunt = initHunt({ things, toast, css, addChip, cancelWalk, combat: () => combat, econ: () => econ, build: () => build, upg: () => upg, getLeader: () => leader, getEnts: () => ents, active: () => g.visible && !!W, tileAt, gY, patchObj, revealAll: () => revealAll });
  window.__hunt = hunt;
  commander = createCommander({
    combat: () => combat, econ: () => econ, build: () => build, upg: () => upg, bots: () => bots, hunt: () => hunt, getW: () => W, getEnts: () => ents, getLeader: () => leader,
    isKnown: (x, z) => !fogOn || revealAll || knownAt(x, z) > 0.2,
    onSealTick: (s, body, dt) => hunt.channelArt(s, body, dt),
    onSealStart: (e) => { worldText(V(e.t.x, e.t.y + 2.4, e.t.z), 'SEALING PORTAL', '#d9a6ff'); sfx.ping?.(1.1); },
  });
  window.__commander = commander;
  // 1-Click Live 3D Late-Game Raid Boss Showcase (?demo=raidboss):
  // Drops an 8-Hero Lv 18 Geared Squad + Tier 3 Grand Citadel right into the Obsidian Colossus 4-phase lair!
  window.__launchRaidBossDemo = async () => {
    try {
      window.__attract?.stop?.();
      revealAll = true;
      fogOn = false;
      freeCam = true;
      applyCam();
      cloudCtl?.clear?.();
      combat.reset();
      combat.attract.prep(8, 2400);
      await combat.startRun('Knight', { allBots: true, dropIn: false, spot: [0, 0] });
      document.body.classList.add('in-run');
      // Build Tier 3 Golden Grand Citadel + 8 Citadel Towers around home
      const center = W.tiles.filter((t) => isWalkable(t) && !t.ramp && t.type === 'grass').sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
      if (center[0]) {
        econ.give(220);
        econ.placePost(center[0], 'ev');
        await econ.buildPost('ev');
        build.upgradePost('ai');
        build.upgradePost('ai');
        const types = ['spire', 'sanctuary', 'mortar', 'frost', 'cannon', 'spire', 'mortar', 'arrow'];
        let placed = 0;
        for (let i = 4; i < center.length && placed < types.length; i++) {
          if (!build.why(center[i], types[placed])) { build.placeInstant(center[i], types[placed]); placed++; }
        }
      }
      // Power up all 8 heroes to Raid-Ready Lv 18!
      for (let i = 0; i < 90; i++) combat.addXp(160);
      // Teleport all 8 heroes right beside the Obsidian Colossus so all 4 phases trigger immediately!
      const bossEnt = ents.find((e) => e.kind === 'boss');
      if (bossEnt) {
        const bx = bossEnt.t.x, bz = bossEnt.t.z;
        combat.players.forEach((P, idx) => {
          const e = P.host ? leader : P.ent;
          if (!e) return;
          const a = (idx / Math.max(1, combat.players.length)) * 6.283;
          const tx = bx + Math.cos(a) * 5.2, tz = bz + Math.sin(a) * 5.2;
          if (isWalkable(tileAt(tx, tz))) { e.x = tx; e.z = tz; e.c.wrap.position.set(tx, gY(tileAt(tx, tz), tx, tz), tz); }
        });
        camera.position.set(bx + 14, 22, bz + 16);
        controls.target.set(bx, 1.5, bz);
        controls.update();
        toast('<b>🌋 LIVE 4-PHASE RAID BOSS SHOWCASE</b> · Lv 18 Squad vs Obsidian Colossus (Pillars · Cataclysm · Crystals · Meteor Soak · Lava Fissures)', '#ffd34d');
      }
    } catch (e) { console.error('raidBossDemo', e); }
  };

  window.__attract = initSpectate({ combat: () => combat, econ, build, bots, commander, world: window.__world, stage, iconSvg });
  window.__squad = initSquadBar({ stage, combat: () => combat, econ, build, bots, world: window.__world, toast, iconSvg });
  window.__home = initHome({ stage, combat: () => combat, net: () => net, toast });
  initCoords({ stage, world: window.__world });
  initSettings({ stage, leave: () => { combat.reset(); window.__attract.start(); } });
  net = initNet({ ui, css, toast, combat: () => combat });
  window.__touch = initTouch({ ui, css });
  coach = initCoach({ combat: () => combat, build: () => build, upg: () => upg, bots: () => bots, econ: () => econ, toast });
  window.__coach = coach;
  initNudge({ stage, ui, things, combat: () => combat, econ: () => econ, build: () => build, coach: () => coach, world: window.__world, toast });

  scenes.world = {
    group: g, title: 'Landscape and fog of war', noGround: true,
    blurb: 'A big random map (about four times the old size) with rivers, bridges, hills and mountains the party cannot cross, and fog of war. Walk with WASD or the arrow keys, or click the ground. Toggle the minimap with M.',
    cam: [[0, 8, 7], [0, 1, 0]],
    enter: async () => {
      scene.fog.near = 90; scene.fog.far = 240; camera.far = 280; camera.updateProjectionMatrix();       freeCam = false; applyCam();
      Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 60 }); sun.shadow.camera.updateProjectionMatrix();
      ui.style.display = 'block'; if (!W) await newWorld(seed); lastLx = leader.x; lastLz = leader.z;
      if (window.__PLAY) {
        // Cover the entire island (middle too!) in clouds and frame high overhead — zero zoomed-in stacked starter heroes!
        for (const h of HERO) h.c.wrap.visible = false;
        cloudCtl.fogAll(0);
        camera.position.set(12, 44, 36); controls.target.set(0, 0.5, 0); controls.update();
      } else {
        camera.position.set(leader.x, 8, leader.z + 7); controls.target.set(leader.x, 1, leader.z); controls.update();
      }
    },
    leave: () => {
      scene.fog.near = 26; scene.fog.far = 60; camera.far = 120; camera.updateProjectionMatrix(); controls.maxDistance = 22; controls.minDistance = 3; controls.maxPolarAngle = Math.PI * 0.49; controls.minPolarAngle = 0; controls.zoomToCursor = false; controls.enablePan = true; controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE; orb = null;
      Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); sun.shadow.camera.updateProjectionMatrix(); sun.position.set(-6, 12, 7); sun.target.position.set(0, 0, 0); sun.target.updateMatrixWorld();
      ui.style.display = 'none'; token++; cancelWalk(); speedMul = 1; keys.clear(); if (revealAll) { revealAll = false;       if (Gsaved) Gf.set(Gsaved); } freeCam = false;
    },
    buttons: [
      ['— Combat —'],
      ['⚔ Start a run', () => combat.showPicker(), 'go'], ['■ End run', () => combat.endRun()], ['⚡ Dev: call a warlord now', () => combat.callWarlord()], ['✨ Dev: +20 team XP', () => combat.addXp(20)],
      ['— Map —'],
      ['🎲 New random map', () => { token++; cancelWalk(); newWorld(Math.floor(1000 + Math.random() * 9000)); }, 'go'], ['↺ Same map again', () => { token++; cancelWalk(); newWorld(seed); }],
      ['— Explore —'],
      ['🧭 Auto-explore all resources', explore, 'go'], ['👁 Reveal whole map', reveal], ['☁ Fog on / off', () => { fogOn = !fogOn; uni.fogOn.value = fogOn ? 1 : 0; }],
      ['— Build —'],
      ['🏕 Choose Command Post spot (B)', () => econ.startPlacing(), 'go'], ['🎁 Dev: +20 of every material', () => econ.give(20)],
      ['🪓 Clear trees and build', () => chopAndBuild('building_workshop_blue.gltf', 3, 'WORKSHOP BUILT'), 'go'], ['🗼 Watchtower here (sees farther)', async () => { token++; cancelWalk(); await buildOn(here(), 'building_watchtower_blue.gltf', 6, 'WATCHTOWER BUILT'); }],
      ['🎥 Dev: free camera on / off', () => { freeCam = !freeCam; applyCam(); toast(freeCam ? '<b>Free camera</b> · roam anywhere (right-drag pans)' : '<b>Hero cam</b> · locked on your character', '#9fd8ff'); }], ['🗺 Minimap on / off', toggleMini], ['🎯 Run goals (P)', togglePlan],
    ],
    recipeTitle: 'Landscape checks',
    recipe: [['Generating.', 'The map checks itself against the pacing rules.']],
    rules: ['Same seed always gives the same map; every map passes fifteen pacing checks before it is shown.', 'Water, hills, cliff edges and mountains block the party (a pale lip with a dark shadow band marks every drop). Roads join every camp, portal and deposit; a road makes its own bridge wherever it crosses a river, and bridges keep apart unless a crossing opens a new route.', 'Each map has a snow line: peaks above it are snow-capped and stand taller, peaks below it are bare rock. Land beside snow is winter (runoff), then summer, spring and fall further out. Water = snow > summer > spring > fall.', 'Rivers start on a pond tile beside snowy peaks, flow slowly down to the sea (the water drifts, with no tile seams) and widen into a flush river mouth; mountains step from snow cap to blue-gray to gray to brown; ships sail in along the coast; caravans, hamlets and outposts lie in ruins for scouts to find.', 'Gold and metals are mined and spent on building; gems are shared team XP (earned by the group, never by one player), so they are not counted in the build plan.', 'Mountains and dense forest block sight; cloud cover parts where you explore; remembered land stays dim, live vision is bright.', 'The camera stays on your character: drag to turn and tilt, wheel to zoom in close or out a little. The Dev: free camera button unlocks it to roam anywhere. P shows the run goals.'],
  };
}
