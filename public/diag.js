// Hero Isle Health Check: audits graphics / CPU / network, benchmarks the real game per quality tier,
// and produces a compact text report + a full JSON report for the dev team.
import { assess4k144, meets144 } from './diag-target.js';
const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const QS = new URLSearchParams(location.search);
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what || 'step'} timed out after ${Math.round(ms / 1000)} s`)), ms))]);
const nextFrame = (w = window) => new Promise((r) => w.requestAnimationFrame(r));

// ---------- stats ----------
const sortNum = (a) => Float64Array.from(a).sort();
const q = (s, p) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))] : null);
const stats = (a) => {
  if (!a?.length) return { n: 0 };
  const s = sortNum(a); let sum = 0; for (const v of s) sum += v;
  return { n: s.length, mean: r2(sum / s.length), p50: r2(q(s, 0.5)), p95: r2(q(s, 0.95)), p99: r2(q(s, 0.99)), max: r2(s[s.length - 1]), min: r2(s[0]) };
};
const FRAME_EDGES = [8.4, 12, 16.8, 20, 25, 33.4, 50, 100, 250, 500, 1000];
const hist = (a, edges = FRAME_EDGES) => { const c = new Array(edges.length + 1).fill(0); for (const v of a) { let i = 0; while (i < edges.length && v >= edges[i]) i++; c[i]++; } return { edges, counts: c }; };

// ---------- theme ----------
const setTheme = (t) => { document.documentElement.dataset.theme = t; try { localStorage.setItem('hi-diag-theme', t); } catch {} };
$('#theme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

// ---------- environment watch (hidden / unfocused tabs throttle rAF and make results garbage) ----------
const ENV = { hiddenEvents: 0, blurEvents: 0, hiddenMs: 0, hiddenSince: null, log: [] };
const t0 = performance.now();
const envNote = (k) => { ENV.log.push([Math.round(performance.now() - t0), k]); if (ENV.log.length > 60) ENV.log.shift(); };
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { ENV.hiddenEvents++; ENV.hiddenSince = performance.now(); envNote('hidden'); }
  else { if (ENV.hiddenSince) ENV.hiddenMs += performance.now() - ENV.hiddenSince; ENV.hiddenSince = null; envNote('visible'); }
});
window.addEventListener('blur', () => { ENV.blurEvents++; envNote('blur'); });
window.addEventListener('focus', () => envNote('focus'));

// ---------- UI: stepper ----------
const STEPS = [
  { id: 'system', label: 'System & graphics card', est: 4 },
  { id: 'gpu', label: 'Raw GPU power', est: 9 },
  { id: 'net', label: 'Connection', est: 8 },
  { id: 'game', label: 'Game benchmark', est: 150 },
  { id: 'verdict', label: 'Diagnosis', est: 1 },
];
const hud = $('#hud');
const showHud = (t) => { hud.hidden = !t; if (t) hud.textContent = t; };
const setNow = (t) => { $('#now-t').textContent = t; };
let progDone = 0, progTotal = 1;
const setProg = (extra = 0) => { $('#pbar').style.width = Math.min(100, ((progDone + extra) / progTotal) * 100) + '%'; };

// =====================================================================================
// STEP 1: system
// =====================================================================================
const classifyGpu = (name) => {
  const n = String(name || '');
  if (!n) return 'unknown';
  if (/swiftshader|llvmpipe|software|basic render|microsoft basic|warp/i.test(n)) return 'software';
  if (/nvidia|geforce|quadro|rtx|gtx|radeon rx|radeon pro|arc\(tm\) a|arc a\d|firepro/i.test(n)) return 'discrete';
  if (/intel|iris|uhd|hd graphics|radeon\(tm\)|radeon graphics|vega \d|mali|adreno|powervr|apple m\d|apple gpu/i.test(n)) return 'integrated';
  return 'unknown';
};
const glProbe = (powerPreference) => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2', { powerPreference, failIfMajorPerformanceCaveat: false });
  if (!gl) return { webgl2: false, powerPreference };
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const out = {
    webgl2: true, powerPreference,
    vendor: String(gl.getParameter(dbg ? dbg.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
    renderer: String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxRenderbufferSize: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    maxSamples: gl.getParameter(gl.MAX_SAMPLES),
    maxViewport: Array.from(gl.getParameter(gl.MAX_VIEWPORT_DIMS) || []),
    extensions: gl.getSupportedExtensions() || [],
  };
  out.timerQuery = out.extensions.includes('EXT_disjoint_timer_query_webgl2');
  out.gpuClass = classifyGpu(out.renderer);
  out.majorPerformanceCaveat = !document.createElement('canvas').getContext('webgl2', { powerPreference, failIfMajorPerformanceCaveat: true });
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return out;
};
const gpuAdapter = async (powerPreference) => {
  if (!navigator.gpu) return null;
  try {
    const a = await withTimeout(navigator.gpu.requestAdapter({ powerPreference }), 3000, 'WebGPU');
    if (!a) return { powerPreference, none: true };
    let info = a.info;
    if (!info && a.requestAdapterInfo) info = await a.requestAdapterInfo().catch(() => null);
    return { powerPreference, vendor: info?.vendor || '', architecture: info?.architecture || '', device: info?.device || '', description: info?.description || '', fallback: !!(a.isFallbackAdapter || info?.isFallbackAdapter) };
  } catch (e) { return { powerPreference, error: e.message }; }
};
const measureRefresh = (ms = 1500) => new Promise((ok) => {
  const d = []; let last = 0; const end = performance.now() + ms;
  const f = (t) => { if (last) d.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else { const s = stats(d); ok({ samples: d.length, medianMs: s.p50, hz: s.p50 ? r1(1000 / s.p50) : null, p95Ms: s.p95, maxMs: s.max }); } };
  requestAnimationFrame(f);
});
const browserOf = (ua, uad) => {
  const fv = uad?.fullVersionList || uad?.brands || [];
  const pick = (re) => fv.find((b) => re.test(b.brand));
  const b = pick(/Edge/) || pick(/Opera|OPR/) || pick(/Chrome/) || pick(/Chromium/);
  if (b) return { name: b.brand.replace('Google ', '').replace('Microsoft ', ''), version: b.version };
  let m;
  if ((m = /Edg\/([\d.]+)/.exec(ua))) return { name: 'Edge', version: m[1] };
  if ((m = /Firefox\/([\d.]+)/.exec(ua))) return { name: 'Firefox', version: m[1] };
  if ((m = /Chrome\/([\d.]+)/.exec(ua))) return { name: 'Chrome', version: m[1] };
  if ((m = /Version\/([\d.]+).*Safari/.exec(ua))) return { name: 'Safari', version: m[1] };
  return { name: 'unknown', version: '' };
};
async function stepSystem() {
  const ua = navigator.userAgent;
  let uad = null;
  try { uad = navigator.userAgentData ? await navigator.userAgentData.getHighEntropyValues(['platform', 'platformVersion', 'architecture', 'bitness', 'model', 'fullVersionList', 'formFactors', 'mobile']) : null; } catch {}
  const browser = browserOf(ua, uad);
  let os = uad?.platform || (/Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'unknown');
  if (os === 'Windows' && uad?.platformVersion) os = parseInt(uad.platformVersion, 10) >= 13 ? 'Windows 11' : 'Windows 10';
  const dpr = devicePixelRatio || 1;
  const screenInfo = {
    cssWidth: screen.width, cssHeight: screen.height, devicePixelRatio: dpr,
    physicalWidth: Math.round(screen.width * dpr), physicalHeight: Math.round(screen.height * dpr),
    availWidth: screen.availWidth, availHeight: screen.availHeight, colorDepth: screen.colorDepth,
    innerWidth, innerHeight, windowPhysical: `${Math.round(innerWidth * dpr)}×${Math.round(innerHeight * dpr)}`,
    isExtended: screen.isExtended ?? null, hdr: matchMedia('(dynamic-range: high)').matches, orientation: screen.orientation?.type || null,
  };
  screenInfo.physicalMegapixels = r2((screenInfo.physicalWidth * screenInfo.physicalHeight) / 1e6);
  screenInfo.is4kClass = screenInfo.physicalWidth * screenInfo.physicalHeight >= 3840 * 2160 * 0.9;
  setNow('Measuring your display refresh rate…');
  const refresh = await measureRefresh(1500);
  let battery = null;
  try { const b = await withTimeout(navigator.getBattery?.() ?? Promise.resolve(null), 2000, 'battery'); if (b) battery = { charging: b.charging, level: r2(b.level), chargingTime: b.chargingTime, dischargingTime: b.dischargingTime }; } catch {}
  setNow('Asking the browser which graphics card it is using…');
  const glHigh = glProbe('high-performance');
  const glLow = glProbe('low-power');
  const [wgHigh, wgLow] = await Promise.all([gpuAdapter('high-performance'), gpuAdapter('low-power')]);
  const rendererName = glHigh.renderer || '';
  const softwareRendering = glHigh.gpuClass === 'software' || glHigh.majorPerformanceCaveat;
  const wgHighClass = classifyGpu(`${wgHigh?.vendor} ${wgHigh?.architecture} ${wgHigh?.description}`.replace(/\bintel\b/i, (m) => (wgHigh?.vendor === 'intel' ? 'Intel' : m)));
  const discreteSeen = [glLow.renderer, wgHigh?.vendor, wgHigh?.description, wgLow?.vendor].some((s) => /nvidia|amd|ati|radeon rx|geforce|rtx/i.test(String(s || '')))
    || (glHigh.renderer && glLow.renderer && glHigh.renderer !== glLow.renderer);
  const integratedInUse = glHigh.gpuClass === 'integrated';
  const cores = navigator.hardwareConcurrency || null;
  return {
    userAgent: ua, uaData: uad, browser, os, platform: navigator.platform, language: navigator.language,
    cores, deviceMemoryGB: navigator.deviceMemory ?? null,
    screen: screenInfo, refresh,
    visibility: { state: document.visibilityState, hasFocus: document.hasFocus() },
    battery,
    connection: navigator.connection ? { effectiveType: navigator.connection.effectiveType, downlinkMbps: navigator.connection.downlink, rttMs: navigator.connection.rtt, saveData: navigator.connection.saveData } : null,
    webgl: { high: glHigh, low: { ...glLow, extensions: undefined } },
    webgpu: { high: wgHigh, low: wgLow },
    gpu: {
      renderer: rendererName, vendor: glHigh.vendor, gpuClass: glHigh.gpuClass, softwareRendering, integratedInUse,
      discreteSeenElsewhere: !!discreteSeen, webgpuHighPerfClass: wgHigh ? wgHighClass : null,
      likelyHasDiscrete: !!discreteSeen || (integratedInUse && (cores || 0) >= 16),
    },
  };
}

// =====================================================================================
// STEP 2: raw GPU fill (independent of the game)
// =====================================================================================
const FILL_VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FILL_FS = `#version 300 es
precision highp float;
uniform float uT; uniform float uPass; uniform vec2 uRes;
out vec4 o;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec2 uv = gl_FragCoord.xy / uRes; float a = 0.0, w = 0.5; vec2 p = uv * 6.0 + uPass * 1.7 + uT * 0.05;
  for (int i = 0; i < 6; i++) { a += w * n(p); p = p * 2.03 + vec2(1.3, 7.1); w *= 0.5; }
  vec3 c = 0.5 + 0.5 * cos(6.2831 * (a + vec3(0.0, 0.33, 0.67) + uT * 0.1));
  o = vec4(c * 0.25, 1.0);
}`;
async function stepGpu(ctx) {
  const dpr = devicePixelRatio || 1;
  const native = { w: Math.round(screen.width * dpr), h: Math.round(screen.height * dpr) };
  const PASSES = 4;
  const cv = document.createElement('canvas');
  cv.className = 'fill-canvas';
  document.body.appendChild(cv);
  const gl = cv.getContext('webgl2', { powerPreference: 'high-performance', antialias: false, alpha: false, depth: false, preserveDrawingBuffer: false });
  if (!gl) { cv.remove(); throw new Error('WebGL2 not available'); }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, FILL_VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FILL_FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const uT = gl.getUniformLocation(prog, 'uT'), uPass = gl.getUniformLocation(prog, 'uPass'), uRes = gl.getUniformLocation(prog, 'uRes');
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
  const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
  const phase = async (scale, seconds, label) => {
    cv.width = Math.max(1, Math.round(native.w * scale)); cv.height = Math.max(1, Math.round(native.h * scale));
    gl.viewport(0, 0, cv.width, cv.height);
    const gpuMs = [], syncMs = [], frames = [], pend = [];
    let disjoint = 0, last = 0, fi = 0;
    const warmEnd = performance.now() + 500, end = warmEnd + seconds * 1000;
    while (performance.now() < end) {
      const t = await nextFrame();
      const warm = t < warmEnd;
      if (last && !warm) frames.push(t - last);
      last = t;
      showHud(`GPU test · ${label} · ${cv.width}×${cv.height}`);
      let qy = null;
      if (tq && pend.length < 6) { qy = gl.createQuery(); gl.beginQuery(tq.TIME_ELAPSED_EXT, qy); }
      const s0 = performance.now();
      gl.uniform1f(uT, t / 1000); gl.uniform2f(uRes, cv.width, cv.height);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      for (let p = 0; p < PASSES; p++) { gl.uniform1f(uPass, p); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      if (qy) { gl.endQuery(tq.TIME_ELAPSED_EXT); pend.push(qy); }
      if (!tq && !warm && fi++ % 8 === 0) { const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); syncMs.push(performance.now() - s0); }
      while (pend.length && gl.getQueryParameter(pend[0], gl.QUERY_RESULT_AVAILABLE)) {
        const p = pend.shift();
        if (gl.getParameter(tq.GPU_DISJOINT_EXT)) disjoint++;
        else if (!warm) gpuMs.push(gl.getQueryParameter(p, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(p);
      }
    }
    for (const p of pend) gl.deleteQuery(p);
    const fs = stats(frames), gs = stats(gpuMs), ss = stats(syncMs);
    const mpx = (cv.width * cv.height) / 1e6;
    const workMs = gs.p50 ?? ss.p50 ?? fs.p50;
    return {
      label, scale, width: cv.width, height: cv.height, megapixels: r2(mpx), passes: PASSES,
      method: gpuMs.length ? 'GPU timer query' : syncMs.length ? 'gl.readPixels sync' : 'rAF only',
      gpuMs: gs, syncMs: ss, frameMs: fs, hitches50: frames.filter((v) => v > 50).length, hitches100: frames.filter((v) => v > 100).length,
      disjoint, fps: fs.p50 ? r1(1000 / fs.p50) : null,
      gpixPerSec: workMs ? r2((mpx * PASSES) / workMs) : null,
      frameHist: hist(frames),
    };
  };
  try {
    setNow('Raw GPU test at your full screen resolution…');
    const nativeRes = await phase(1, ctx.quick ? 2 : 3, 'native resolution');
    setNow('Raw GPU test at half resolution…');
    const halfRes = await phase(0.5, ctx.quick ? 2 : 3, '50% resolution');
    return { renderer, timerQuery: !!tq, native, nativeRes, halfRes, ratio: nativeRes.gpuMs.p50 && halfRes.gpuMs.p50 ? r2(nativeRes.gpuMs.p50 / halfRes.gpuMs.p50) : null };
  } finally {
    showHud(null);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cv.remove();
  }
}

// =====================================================================================
// STEP 3: network
// =====================================================================================
const DL_CANDIDATES = [
  '/assets/anim/Rig_Medium_Tools.glb', '/assets/Hoarder.glb', '/vendor/three.module.js', '/assets/4GTN_Forgotten.glb',
  '/assets/music/Brave Adventures in The Great Unknown (Original) - 4.mp3', '/assets/music/Joyful Dance of Newfound Hope (Original) - 3.mp3',
];
async function stepNet(ctx) {
  const pings = [];
  let errors = 0;
  setNow('Pinging the game server 40×…');
  for (let i = 0; i < 40; i++) {
    const a = performance.now();
    try { const r = await withTimeout(fetch('/__ping', { cache: 'no-store' }), 4000, 'ping'); await r.text(); if (r.ok) pings.push(performance.now() - a); else errors++; }
    catch { errors++; }
  }
  const diffs = pings.slice(1).map((v, i) => Math.abs(v - pings[i]));
  const rtt = stats(pings);
  let server = null;
  try { const r = await withTimeout(fetch('/__diag', { cache: 'no-store' }), 4000, 'diag'); if (r.ok) server = await r.json(); } catch { /* older server without /__diag */ }
  setNow('Measuring download speed with real game files…');
  const dl = { files: [], bytes: 0, ms: 0 };
  const budget = performance.now() + (ctx.quick ? 6000 : 10000);
  for (const u of DL_CANDIDATES) {
    if (performance.now() > budget || dl.bytes > 14e6) break;
    const a = performance.now(); let n = 0;
    try {
      const r = await withTimeout(fetch(encodeURI(u), { cache: 'no-store' }), 15000, 'download');
      if (!r.ok) { dl.files.push({ url: u, status: r.status }); continue; }
      const rd = r.body.getReader();
      for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.byteLength; if (performance.now() > budget + 4000) { rd.cancel(); break; } }
      const ms = performance.now() - a;
      dl.files.push({ url: u, bytes: n, ms: Math.round(ms), mbps: r2((n * 8) / 1e6 / (ms / 1000)) });
      dl.bytes += n; dl.ms += ms;
    } catch (e) { dl.files.push({ url: u, error: e.message }); }
  }
  dl.mbps = dl.ms ? r2((dl.bytes * 8) / 1e6 / (dl.ms / 1000)) : null;
  dl.megabytesPerSec = dl.ms ? r2(dl.bytes / 1e6 / (dl.ms / 1000)) : null;
  setNow('Checking the multiplayer connection…');
  const ws = await new Promise((ok) => {
    const res = { url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws` };
    let s; const a = performance.now();
    const done = (extra) => { clearTimeout(to); try { s.close(); } catch {} ok({ ...res, ...extra }); };
    const to = setTimeout(() => done({ error: 'timeout' }), 5000);
    try { s = new WebSocket(res.url + '?name=HealthCheck'); } catch (e) { clearTimeout(to); ok({ ...res, error: e.message }); return; }
    s.onopen = () => { res.connectMs = r1(performance.now() - a); };
    s.onmessage = () => done({ firstMessageMs: r1(performance.now() - a) }); // server answers "no room" right away: a full round trip
    s.onerror = () => { if (res.connectMs == null) done({ error: 'connect failed' }); };
    s.onclose = () => { if (res.connectMs != null) done({}); };
  });
  return {
    host: location.host, pings: pings.length, errors, rttMs: rtt, jitterMs: diffs.length ? r2(diffs.reduce((a, b) => a + b, 0) / diffs.length) : null,
    pingHist: hist(pings, [2, 5, 10, 20, 40, 80, 150, 300]), download: dl, websocket: ws, server,
  };
}

// =====================================================================================
// STEP 4: game benchmark (real game in a full-window iframe)
// =====================================================================================
const waitFor = async (fn, ms, what, step = 120) => {
  const end = performance.now() + ms;
  for (;;) { let v; try { v = fn(); } catch {} if (v) return v; if (performance.now() > end) throw new Error(`waiting for ${what} timed out`); await sleep(step); }
};
// Measures frames inside the iframe's own window/realm
function measureIn(iw, ctx, seconds, label, onTick) {
  return new Promise((ok) => {
    const gfx = iw.__gfx, combat = iw.__combat, core = ctx.core;
    const frames = [], cpuMs = [], gpuMs = [], perSec = [], longTasks = [], loafs = [];
    const cnv = core?.renderer?.domElement || iw.document.querySelector('#stage canvas');
    const nativeSize = () => cnv?.width === 3840 && cnv?.height === 2160 &&
      core?.composer?.readBuffer.width === 3840 && core.composer.readBuffer.height === 2160;
    let native4k = nativeSize(), battleActive = true;
    const info = core?.renderer?.info, autoReset = info?.autoReset, calls = [], triangles = [];
    if (info) { info.autoReset = false; info.reset(); }
    const res0 = gfx?.getResScale?.(), tier0 = gfx?.tier?.();
    let resChanges = 0, tierChanges = 0, lastRes = res0, lastTier = tier0, hiddenFrames = 0;
    const prog0 = core?.renderer?.info?.programs?.length ?? null;
    const mem0 = iw.performance?.memory?.usedJSHeapSize ?? null;
    let sec = { t: 0, n: 0, worst: 0 }, secStart = 0;
    const obs = [], seenLT = new Set(), seenLF = new Set();
    // same-origin iframe shares the parent's main thread; browsers differ in which window gets the entries, so watch both
    for (const W of [iw, window]) {
      try { const o = new W.PerformanceObserver((l) => { for (const e of l.getEntries()) { const k = Math.round(e.startTime + W.performance.timeOrigin); if (seenLT.has(k)) continue; seenLT.add(k); longTasks.push(r1(e.duration)); } }); o.observe({ type: 'longtask', buffered: false }); obs.push(o); } catch {}
      try {
        const o = new W.PerformanceObserver((l) => {
          for (const e of l.getEntries()) {
            const k = Math.round(e.startTime + W.performance.timeOrigin);
            if (loafs.length >= 200 || seenLF.has(k)) continue;
            seenLF.add(k);
            const scripts = (e.scripts || []).slice().sort((a, b) => b.duration - a.duration).slice(0, 3)
              .map((s) => ({ ms: r1(s.duration), invoker: String(s.invoker || '').slice(0, 80), src: String(s.sourceURL || '').replace(location.origin, '').slice(0, 80), fn: String(s.sourceFunctionName || '').slice(0, 40), forcedLayoutMs: r1(s.forcedStyleAndLayoutDuration) }));
            loafs.push({ ms: r1(e.duration), blockingMs: r1(e.blockingDuration), renderMs: r1(e.renderStart ? e.startTime + e.duration - e.renderStart : 0), styleLayoutMs: r1(e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0), scripts });
          }
        });
        o.observe({ type: 'long-animation-frame', buffered: false }); obs.push(o);
      } catch {}
    }
    // GPU time of the game's own frame (wrap composer.render with a timer query, when the browser allows one)
    let unwrapGpu = null;
    try {
      const gl = core?.renderer?.getContext?.(), comp = core?.composer, ext = gl?.getExtension?.('EXT_disjoint_timer_query_webgl2');
      if (gl && comp && ext) {
        const orig = comp.render, pend = [];
        comp.render = function (...a) {
          let qy = null;
          if (pend.length < 5) { qy = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, qy); }
          const r = orig.apply(this, a);
          if (qy) { gl.endQuery(ext.TIME_ELAPSED_EXT); pend.push(qy); }
          while (pend.length && gl.getQueryParameter(pend[0], gl.QUERY_RESULT_AVAILABLE)) {
            const p = pend.shift();
            if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpuMs.push(gl.getQueryParameter(p, gl.QUERY_RESULT) / 1e6);
            gl.deleteQuery(p);
          }
          return r;
        };
        unwrapGpu = () => { comp.render = orig; for (const p of pend) gl.deleteQuery(p); };
      }
    } catch {}
    const start = iw.performance.now(), end = start + seconds * 1000;
    let last = 0, first = null;
    const loop = (t) => {
      first ??= t; native4k &&= nativeSize(); battleActive &&= !!combat?.on && !combat.run.over;
      if (last) {
        const d = t - last; frames.push(d);
        if (info) { calls.push(info.render.calls); triangles.push(info.render.triangles); }
        if (iw.document.hidden || document.hidden) hiddenFrames++;
        const s = core?.S?.cpu; if (Number.isFinite(s)) cpuMs.push(s);
        if (d > sec.worst) sec.worst = d;
        sec.n++;
      }
      info?.reset();
      last = t;
      const rs = gfx?.getResScale?.(); if (rs !== lastRes) { resChanges++; lastRes = rs; }
      const tr = gfx?.tier?.(); if (tr !== lastTier) { tierChanges++; lastTier = tr; }
      if (t - (secStart || start) >= 1000) {
        const st = combat?.state;
        perSec.push({ s: perSec.length + 1, fps: sec.n, worstMs: r1(sec.worst), mobs: st?.live ?? null, res: r2(rs), tier: tr });
        secStart = t; sec = { n: 0, worst: 0 };
        onTick?.(perSec.length);
      }
      if (t < end) iw.requestAnimationFrame(loop); else finish();
    };
    const finish = () => {
      for (const o of obs) { try { o.disconnect(); } catch {} }
      unwrapGpu?.();
      if (info) info.autoReset = autoReset;
      const fs = stats(frames);
      const gi = (() => { try { return gfx?.info?.(); } catch { return null; } })();
      const elapsedMs = last - first;
      ok({
        label, seconds, elapsedMs, native4k, battleActive, frames: frames.length, fps: elapsedMs > 0 ? r1(frames.length * 1000 / elapsedMs) : null,
        frameMs: fs, frameHist: hist(frames),
        pctOver33: frames.length ? r1((frames.filter((v) => v > 33.4).length / frames.length) * 100) : null,
        pctOver20: frames.length ? r1((frames.filter((v) => v > 20).length / frames.length) * 100) : null,
        hitches100: frames.filter((v) => v > 100).length, hitches500: frames.filter((v) => v > 500).length, worstMs: r1(fs.max),
        gameCpuMs: stats(cpuMs), gameGpuMs: stats(gpuMs),
        longTasks: { count: longTasks.length, totalMs: r1(longTasks.reduce((a, b) => a + b, 0)), stats: stats(longTasks) },
        loaf: { count: loafs.length, top: loafs.sort((a, b) => b.ms - a.ms).slice(0, 6) },
        memMB: { before: mem0 != null ? r1(mem0 / 2 ** 20) : null, after: iw.performance?.memory ? r1(iw.performance.memory.usedJSHeapSize / 2 ** 20) : null },
        canvas: cnv ? { width: cnv.width, height: cnv.height, megapixels: r2((cnv.width * cnv.height) / 1e6) } : null,
        resScale: { start: r2(res0), end: r2(lastRes), changes: resChanges }, tier: { start: tier0, end: lastTier, changes: tierChanges },
        renderer: info ? { calls: stats(calls).p50, triangles: stats(triangles).p50, programs: info.programs?.length, programsAdded: prog0 != null ? (info.programs?.length ?? 0) - prog0 : null, textures: info.memory?.textures, geometries: info.memory?.geometries } : null,
        gfxInfo: gi, mobsEnd: combat?.state?.live ?? null,
        hiddenFrames, invalid: hiddenFrames > frames.length * 0.05 || (fs.p50 > 95 && (stats(cpuMs).p50 ?? 0) < 30), // ~10 fps with little work = background throttling
        perSecond: perSec,
      });
    };
    iw.requestAnimationFrame(loop);
  });
}
async function stepGame(ctx) {
  const out = { tiers: [], errors: [], notes: [] };
  const frame = document.createElement('iframe');
  frame.className = 'bench-frame';
  frame.allow = 'autoplay; fullscreen';
  frame.src = '/play.html?diag=1';
  document.body.appendChild(frame);
  window.focus();
  let iw = null, gfx = null, original = null, director = null, savedTune = null;
  try {
    setNow('Loading the game…');
    showHud('Loading the game…');
    await waitFor(() => frame.contentWindow?.__combat?.leader && frame.contentWindow.__gfx && !frame.contentWindow.__building, 150000, 'the game to load', 250);
    iw = frame.contentWindow; gfx = iw.__gfx;
    out.loadMs = Math.round(performance.now() - ctx.gameT0);
    await sleep(1500);
    original = gfx.get?.() ?? null; out.originalQuality = original;
    out.presets = Object.entries(gfx.presets || {}).map(([id, p]) => ({ id, label: p?.label, desc: p?.desc, maxH: p?.maxH, samples: p?.samples, shadow: p?.shadow }));
    try { ctx.core = await withTimeout(iw.eval("import('/client/fx-core.js')"), 8000, 'fx-core import'); } catch (e) { out.notes.push('fx-core not reachable: ' + e.message); }
    try { director = await withTimeout(iw.eval("import('/sim/director.js')"), 8000, 'director import'); savedTune = { ...director.TUNE }; } catch (e) { out.notes.push('director not reachable: ' + e.message); }
    out.gpuInGame = (() => { try { return gfx.info?.(); } catch { return null; } })();
    // start a solo run with a big crowd
    setNow('Starting a solo battle with a huge enemy crowd…'); showHud('Starting a battle…');
    const combat = iw.__combat;
    try { iw.__attract?.stop?.(); } catch {}
    try { iw.__home?.close?.(); } catch {}
    try { combat.reset?.(); } catch {}
    try { combat.setTeam?.(1); } catch {} // the attract-mode demo leaves an 8-hero squad behind: the benchmark is a true solo run
    try { await withTimeout(Promise.resolve(combat.startRun?.('Knight', { botFiles: [] })), 40000, 'startRun'); } catch (e) { out.errors.push('startRun: ' + e.message); }
    out.squadSize = (() => { try { return combat.players?.length ?? null; } catch { return null; } })();
    try { iw.document.body.classList.add('in-run'); } catch {}
    if (director?.TUNE) Object.assign(director.TUNE, { spawnMul: 3, rampSec: 0, godMode: true });
    try { if (combat.run) combat.run.reveal = true; } catch {}
    // same starting crowd for every tier so tiers compare fairly (spawnMul 3 keeps adding more during the run)
    const crowd = (n) => { combat.devClearMobs(); const s = iw.__stress(n, 0); if (s.error) throw new Error(s.error); combat.callWarlord?.(); return s.mobsAdded; };
    try { const s = iw.__stress?.(220, 16); out.stress = s; } catch (e) { out.notes.push('stress: ' + e.message); }
    try { combat.callWarlord?.(); } catch {}
    await sleep(2500);
    const ids = Object.keys(gfx.presets || {});
    const fixed = ids.filter((id) => id !== 'auto');
    const runs = fixed.map((id) => ({ id, label: gfx.presets[id]?.label || id }));
    if (ids.includes('auto')) runs.push({ id: 'auto', label: gfx.presets.auto?.label || 'Auto' });
    if (fixed.length) runs.push({ id: fixed[0], label: `Worst case: ${gfx.presets[fixed[0]]?.label || fixed[0]} · max crowd`, worst: true });
    const secs = ctx.seconds;
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (!frame.isConnected) break;
      try {
        const spawned = crowd(r.worst ? 600 : 220);
        const tSet = performance.now();
        gfx.set(r.id);
        const pre = `${i + 1}/${runs.length} · ${r.label.replace(/^[^\w]+/, '')}`;
        setNow(`Benchmarking ${pre}`);
        showHud(`Benchmark ${pre} · warming up`);
        const warm = await withTimeout(measureIn(iw, ctx, 2, 'warmup'), 15000, 'warmup');
        const m = await withTimeout(measureIn(iw, ctx, secs, r.label, (s) => { showHud(`Benchmark ${pre} · ${Math.max(0, secs - s)} s`); setProg(i / runs.length + s / secs / runs.length); }), (secs + 30) * 1000, r.label);
        m.id = r.id; m.spawned = spawned; m.worstCase = !!r.worst; m.switchMs = r1(performance.now() - tSet - (warm.seconds + m.seconds) * 1000); m.warmupWorstMs = warm.worstMs; m.warmupHitches100 = warm.hitches100;
        out.tiers.push(m);
      } catch (e) { out.errors.push(`${r.label}: ${e.message}`); }
    }
  } catch (e) {
    out.errors.push(e.message);
  } finally {
    try { if (gfx && original) gfx.set(original); } catch {}
    try { if (director?.TUNE && savedTune) Object.assign(director.TUNE, savedTune); } catch {}
    try { iw?.__combat?.endRun?.(); } catch {}
    showHud(null);
    ctx.core = null;
    frame.remove();
  }
  return out;
}

// =====================================================================================
// STEP 5: verdict
// =====================================================================================
const LV = { good: 0, warn: 1, bad: 2, na: -1 };
function diagnose(R) {
  const F = [];
  const add = (level, title, meaning, tips, extra = {}) => F.push({ level, title, meaning, tips, ...extra });
  const sys = R.steps.system?.data, gpu = R.steps.gpu?.data, net = R.steps.net?.data, game = R.steps.game?.data;
  // validity
  const hiddenRuns = game?.tiers?.filter((t) => t.invalid).length || 0;
  const refreshHz = sys?.refresh?.hz;
  if (ENV.hiddenEvents || hiddenRuns || sys?.visibility?.state === 'hidden') {
    add('bad', 'The test window was hidden or minimized', 'Browsers slow hidden tabs down on purpose, so some numbers are not real.', ['Run it again and keep this window in front until it finishes.'], { key: 'hidden' });
  } else if (ENV.blurEvents) {
    add('warn', 'Another window took focus during the test', 'Some browsers slow down background windows a little.', ['Run again without clicking other windows.'], { key: 'blur' });
  }
  if (sys) {
    const g = sys.gpu;
    if (g.softwareRendering) add('bad', 'Hardware graphics acceleration is OFF', `The browser is drawing with the CPU ("${g.renderer}"). The game will be very slow.`, ['Open browser Settings → System → turn ON "Use graphics acceleration when available".', 'Restart the browser, then run this check again.', 'Update your graphics drivers (NVIDIA app / Intel Driver & Support Assistant).'], { key: 'software' });
    if (g.integratedInUse) {
      const sure = g.discreteSeenElsewhere;
      add(sure || sys.screen.is4kClass ? 'bad' : 'warn', sure ? 'The game is running on the weak built-in graphics chip, not your gaming GPU' : 'The game is running on built-in (integrated) graphics',
        `Browser is using "${g.renderer}". ${sure ? 'We can see a faster graphics card in this machine that the browser is NOT using.' : 'If this laptop has an NVIDIA or AMD graphics card, the browser is not using it.'} At 4K this chip can't keep up: this is the #1 suspect for stutter and freezes.`,
        ['Open Windows Settings → System → Display → Graphics.', 'Under "Custom options for apps", click Add desktop app (or find it in the list): add Google Chrome (chrome.exe) and/or Microsoft Edge (msedge.exe).', 'Click the browser → Options → choose "High performance" (your NVIDIA/AMD GPU) → Save.', 'Close ALL browser windows completely (check the system tray) and reopen. No chrome://flags change is needed.', 'Run this Health Check again: the graphics card line should now say NVIDIA / AMD.'],
        { key: 'igpu', big: true });
    }
    if (sys.battery && sys.battery.charging === false) add('warn', 'Laptop is running on battery', 'On battery, Windows and the GPU slow down to save power. Expect lower FPS and spikes.', ['Plug in the charger.', 'Windows Settings → System → Power → Power mode: "Best performance".'], { key: 'battery' });
    if (refreshHz && refreshHz < 20) add('bad', 'The browser was slowing this page down', `Animation ran at only ~${Math.round(refreshHz)} fps even with nothing to draw. The window was probably hidden, minimized, covered, or the laptop is in battery-saver, so the results can't be trusted.`, ['Keep this window in front, maximized, plugged in, and run again.'], { key: 'throttled' });
    else if (refreshHz && refreshHz < 34 && !ENV.hiddenEvents && sys.visibility.state === 'visible') add('bad', `Your display is refreshing at only ~${Math.round(refreshHz)} Hz`, 'The game can never look smoother than your monitor. Many 4K monitors fall back to 30 Hz on older HDMI cables/ports, which looks exactly like "the game is stuck at 30 fps".', ['Use a DisplayPort or USB-C/Thunderbolt cable, or an HDMI 2.0+ cable and port.', 'Windows Settings → System → Display → Advanced display → choose 60 Hz (or higher).'], { key: 'hz30' });
    else if (refreshHz && refreshHz < 50 && sys.visibility.state === 'visible') add('warn', `Display refresh measured at ~${Math.round(refreshHz)} Hz`, 'Lower than the usual 60 Hz. The browser may be throttled, or the monitor is set low.', ['Check Windows Settings → System → Display → Advanced display refresh rate.'], { key: 'hzlow' });
  }
  if (gpu?.nativeRes) {
    const n = gpu.nativeRes, h = gpu.halfRes;
    const nMs = n.gpuMs.p50 ?? n.syncMs.p50 ?? n.frameMs.p50, hMs = h?.gpuMs.p50 ?? h?.syncMs.p50 ?? h?.frameMs.p50;
    if (n.fps && n.fps < 45 && h?.fps >= 55) add('bad', 'Graphics card is overwhelmed by the full screen resolution', `A simple full-screen test runs at ~${Math.round(n.fps)} fps at ${n.width}×${n.height}, but ~${Math.round(h.fps)} fps at half resolution. That's "fill-bound": too many pixels for this GPU.`, ['Pick a lower quality tier (it renders fewer pixels and scales up).', 'Or set Windows display scale/resolution lower on the 4K monitor while playing.'], { key: 'fill' });
    else if (n.fps && n.fps < 45) add('warn', 'Graphics card is slow even for a simple test', `Full-screen test at ~${Math.round(n.fps)} fps (GPU ${r1(nMs)} ms per frame).`, ['Use the Low or Performance tier.'], { key: 'fillslow' });
    if (n.hitches100 > 1) add('warn', 'Freezes even in the simple GPU test', `${n.hitches100} frames took over 100 ms in a test that has no game code at all. That points at drivers, power-saving, or another app.`, ['Update graphics drivers.', 'Close overlays (Discord, GeForce overlay, screen recorders).'], { key: 'fillhitch' });
    if (nMs && hMs) gpu.summary = { nativeMs: r1(nMs), halfMs: r1(hMs) };
  }
  if (net) {
    const rtt = net.rttMs;
    if (net.errors > 3) add('bad', 'Connection drops', `${net.errors} of 40 pings to the server failed.`, ['Move closer to Wi-Fi or use a cable.'], { key: 'neterr' });
    if (rtt.p50 > 120) add('bad', 'High ping', `Typical ping ${Math.round(rtt.p50)} ms.`, ['Use a closer server or a wired connection.'], { key: 'ping' });
    else if (rtt.p50 > 60) add('warn', 'Medium ping', `Typical ping ${Math.round(rtt.p50)} ms.`, ['Wired internet helps.'], { key: 'ping' });
    if (rtt.p95 - rtt.p50 > 40 || net.jitterMs > 25) add('warn', 'Unsteady connection (jitter)', `Ping jumps around: p50 ${Math.round(rtt.p50)} ms vs p95 ${Math.round(rtt.p95)} ms.`, ['Pause downloads/streams on the network.', 'Use a cable instead of Wi-Fi.'], { key: 'jitter' });
    if (net.websocket?.error) add('warn', 'Multiplayer connection test failed', `WebSocket: ${net.websocket.error}.`, ['Check firewall/antivirus web filtering.'], { key: 'ws' });
  }
  let rec = null;
  if (game?.tiers?.length) {
    const fixed = game.tiers.filter((t) => !t.worstCase && t.id !== 'auto');
    const interrupted = ENV.hiddenEvents > 0 || ENV.blurEvents > 0 || sys?.visibility?.state === 'hidden';
    rec = interrupted ? null : fixed.find((t) => t.canvas && meets144(t) && t.spawned === 220 && game.stress?.towersAdded === 16) || null;
    game.recommended = rec?.id || null;
    game.target4k144 = assess4k144(game, sys, interrupted);
    const { status, reasons } = game.target4k144;
    const measured = game.tiers.filter((t) => t.id === 'ultra').map((t) => `${t.worstCase ? 'Max' : 'Standard'} crowd: ${t.fps} FPS at ${t.canvas?.width ?? '?'}×${t.canvas?.height ?? '?'}, 99% within ${t.frameMs.p99 ?? '?'} ms.`);
    add(status === 'passed' ? 'good' : 'warn', `4K Ultra / 144 FPS: ${status === 'unverified' ? 'not verified' : status}`,
      measured.join(' '), reasons.length ? reasons : ['Target: 144+ average, 99% of frames within one refresh (~6.94 ms), no 100 ms freezes.'], { key: '4k144' });
    const locks = game.tiers.reduce((a, t) => a + t.hitches500, 0), spikes = game.tiers.reduce((a, t) => a + t.hitches100, 0);
    const allLongTasks = game.tiers.flatMap((t) => t.loaf.top);
    const scriptHot = {};
    for (const l of allLongTasks) for (const s of l.scripts) { const k = `${s.src || '?'} ${s.fn || s.invoker}`; scriptHot[k] = (scriptHot[k] || 0) + s.ms; }
    const hot = Object.entries(scriptHot).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, ms]) => `${k} (${Math.round(ms)} ms)`);
    game.hotScripts = hot;
    const bigLoafs = allLongTasks.filter((l) => l.ms >= 300);
    const scriptShare = bigLoafs.length ? bigLoafs.reduce((a, l) => a + l.scripts.reduce((b, s) => b + s.ms, 0), 0) / bigLoafs.reduce((a, l) => a + l.ms, 0) : null;
    game.freezeScriptShare = scriptShare != null ? r2(scriptShare) : null;
    const where = scriptShare == null ? (hot.length ? ` The slow code was mostly: ${hot.slice(0, 2).join('; ')}.` : '')
      : scriptShare < 0.3 ? ` Only ${Math.round(scriptShare * 100)}% of the frozen time was game code: the rest was the browser waiting on graphics work (GPU/driver stall).`
      : ` ${Math.round(scriptShare * 100)}% of the frozen time was game code: ${hot.slice(0, 2).join('; ')}.`;
    if (locks) add('bad', `The game froze ${locks}× for half a second or more`, 'These are the "hard locks".' + where, ['Send this report to the team: it pinpoints where the freezes happen.', rec ? `Meanwhile try the "${rec.label}" tier.` : 'Try a lower quality tier.'], { key: 'locks' });
    else if (spikes > 6) add('warn', `${spikes} short freezes (over 0.1 s) during the benchmark`, where || 'Short stutters.', ['Send this report to the team.'], { key: 'spikes' });
    const progs = game.tiers.reduce((a, t) => a + (t.renderer?.programsAdded > 0 ? t.renderer.programsAdded : 0), 0);
    if (progs > 4) add('warn', 'Shaders were still compiling during play', `${progs} new GPU shader programs were built mid-battle; each can freeze for a moment on integrated GPUs.`, ['Team: pre-warm shaders at load.'], { key: 'shaders' });
    const osc = game.tiers.filter((t) => t.resScale.changes > 3 || t.tier.changes > 2);
    if (osc.length) add('warn', 'Resolution kept changing during play', `Dynamic resolution changed ${osc.map((t) => t.resScale.changes).join('/')}× in ${osc.map((t) => t.label).join(', ')}. Each change can cause a hitch.`, ['Pick a fixed tier instead of Auto.'], { key: 'dynres' });
    const memGrow = game.tiers.filter((t) => t.memMB.before != null && t.memMB.after - t.memMB.before > 120);
    if (memGrow.length) add('warn', 'Memory grew quickly during play', 'Big memory growth leads to garbage-collection pauses.', ['Team: check for per-frame allocations.'], { key: 'mem' });
    const cpuBound = fixed.filter((t) => t.gameCpuMs.p50 > 14);
    if (cpuBound.length >= Math.max(1, fixed.length - 1)) add('warn', 'The processor (CPU) is the bottleneck', `Game logic takes ~${Math.round(cpuBound[0].gameCpuMs.p50)} ms per frame on every tier, so lowering graphics won't help much.`, ['Close other apps; plug in the charger; Power mode "Best performance".'], { key: 'cpu' });
    if (rec) add('good', `144 FPS at measured size: ${rec.label}`, `Standard crowd: ${rec.fps} fps at ${rec.canvas.width}×${rec.canvas.height}.`, [], { key: 'rec' });
  } else if (R.steps.game) add('warn', "Couldn't run the game benchmark", (R.steps.game.error || game?.errors?.join('; ') || 'unknown error'), ['Make sure the game loads normally at /play.html, then run again.'], { key: 'gamefail' });
  if (!F.some((f) => f.level !== 'good')) add('good', 'Everything looks healthy', 'No problems found on this computer.', [], { key: 'ok' });
  F.sort((a, b) => LV[b.level] - LV[a.level]);
  const overall = F.some((f) => f.level === 'bad') ? 'bad' : F.some((f) => f.level === 'warn') ? 'warn' : 'good';
  return { overall, findings: F, recommendedTier: rec?.id || null, recommendedLabel: rec?.label || null };
}

// =====================================================================================
// runner
// =====================================================================================
let REPORT = null;
async function run() {
  const seconds = Number(QS.get('sec')) || Number(document.querySelector('input[name=len]:checked')?.value) || 20;
  const quick = seconds < 15;
  const skip = new Set((QS.get('skip') || '').split(',').filter(Boolean));
  ENV.hiddenEvents = 0; ENV.blurEvents = 0; ENV.hiddenMs = 0; ENV.log.length = 0;
  REPORT = { tool: 'hero-isle-health-check', version: 2, startedAt: new Date().toISOString(), page: location.href, settings: { secondsPerTier: seconds, skip: [...skip] }, steps: {} };
  $('#intro').hidden = true; $('#results').hidden = true; $('#progress').hidden = false;
  const steps = STEPS.map((s) => ({ ...s, est: s.id === 'game' ? 25 + 7 * (seconds + 3) : s.id === 'gpu' && quick ? 6 : s.est }));
  progTotal = steps.length; progDone = 0;
  $('#stepper').innerHTML = steps.map((s, i) => `<li id="st-${s.id}"><b>Step ${i + 1}</b>${esc(s.label)}</li>`).join('');
  const ctx = { seconds, quick, gameT0: 0 };
  for (const s of steps) {
    const li = $('#st-' + s.id); li.classList.add('on');
    const a = performance.now();
    if (s.id === 'verdict') { REPORT.diagnosis = diagnose(REPORT); li.classList.replace('on', 'done'); progDone++; setProg(); break; }
    if (skip.has(s.id)) { REPORT.steps[s.id] = { skipped: true }; li.classList.replace('on', 'done'); progDone++; continue; }
    setNow(s.label + '…');
    const tick = setInterval(() => { if (s.id !== 'game') setProg(Math.min(0.95, (performance.now() - a) / 1000 / s.est)); }, 400);
    try {
      if (s.id === 'game') ctx.gameT0 = performance.now();
      const fn = { system: stepSystem, gpu: stepGpu, net: stepNet, game: stepGame }[s.id];
      const data = await withTimeout(fn(ctx), (s.est + 120) * 1000, s.label);
      REPORT.steps[s.id] = { ok: true, ms: Math.round(performance.now() - a), data };
      li.classList.replace('on', 'done');
    } catch (e) {
      REPORT.steps[s.id] = { ok: false, ms: Math.round(performance.now() - a), error: e.message };
      li.classList.replace('on', 'fail');
    }
    clearInterval(tick);
    progDone++; setProg();
  }
  REPORT.environment = { hiddenEvents: ENV.hiddenEvents, blurEvents: ENV.blurEvents, hiddenMs: Math.round(ENV.hiddenMs), log: ENV.log, endVisibility: document.visibilityState, endFocus: document.hasFocus() };
  REPORT.finishedAt = new Date().toISOString();
  window.__diagReport = REPORT;
  render(REPORT);
}

// =====================================================================================
// render dashboard
// =====================================================================================
const dot = (l) => `<i class="dot ${l}"></i>`;
const lvl = (v, warn, bad) => (v == null ? 'na' : v >= bad ? 'bad' : v >= warn ? 'warn' : 'good');
const kv = (rows) => `<dl class="kv">${rows.filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
const barRow = (label, val, max, cls, text) => `<div class="barrow"><span>${label}</span><div class="track"><u class="${cls}" style="width:${Math.max(2, Math.min(100, (val / Math.max(1e-9, max)) * 100))}%"></u><em>${text}</em></div></div>`;
const histBars = (h) => { const m = Math.max(1, ...h.counts); return `<div class="hist" title="frame-time histogram">${h.counts.map((c, i) => `<u class="${i >= 7 ? 'b' : i >= 5 ? 'w' : ''}" style="height:${c ? Math.max(4, (c / m) * 100) : 0}%" title="${i ? '≥' + h.edges[i - 1] : '<' + h.edges[0]} ms: ${c}"></u>`).join('')}</div>`; };
const spark = (per) => {
  if (!per?.length) return '';
  const n = per.length, mx = Math.max(60, ...per.map((p) => p.fps));
  const pts = per.map((p, i) => `${n > 1 ? ((i / (n - 1)) * 100).toFixed(1) : 50},${(32 - (p.fps / mx) * 30).toFixed(1)}`).join(' ');
  const y60 = (32 - (60 / mx) * 30).toFixed(1);
  return `<svg class="spark" viewBox="0 0 100 34" preserveAspectRatio="none"><line x1="0" x2="100" y1="${y60}" y2="${y60}"/><polyline points="${pts}"/></svg>`;
};
function render(R) {
  const D = R.diagnosis || { overall: 'na', findings: [] };
  const sys = R.steps.system?.data, gpu = R.steps.gpu?.data, net = R.steps.net?.data, game = R.steps.game?.data;
  const head = { good: 'Your setup looks healthy', warn: 'A few things could be better', bad: 'We found problems that hurt performance', na: 'Check finished' }[D.overall];
  const top = D.findings.find((f) => f.level === D.overall);
  $('#overall').className = 'card overall ' + D.overall;
  $('#overall').innerHTML = `<div class="light ${D.overall}"></div><div><h2>${head}</h2><p>${esc(top?.title || '')}${D.recommendedLabel ? ` · Recommended quality: <b>${esc(D.recommendedLabel)}</b>` : ''}</p></div>`;
  $('#findings').innerHTML = `<h3>🩺 What we found</h3>` + D.findings.map((f) => `<div class="find ${f.big ? 'bad big-warn' : ''}">${dot(f.level)}<div><h4>${esc(f.title)}</h4><p>${esc(f.meaning)}</p>${f.tips?.length ? `<${f.big ? 'ol' : 'ul'}>${f.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</${f.big ? 'ol' : 'ul'}>` : ''}</div></div>`).join('');
  // system
  if (sys) {
    const g = sys.gpu, sc = sys.screen;
    $('#c-system').innerHTML = `<h3>${dot(g.softwareRendering ? 'bad' : g.integratedInUse ? (g.discreteSeenElsewhere || sc.is4kClass ? 'bad' : 'warn') : 'good')} 🖥 System</h3>` + kv([
      ['Browser', esc(`${sys.browser.name} ${sys.browser.version}`)], ['OS', esc(sys.os)],
      ['Graphics in use', `${esc(g.renderer || 'unknown')} <span class="chip ${g.gpuClass === 'discrete' ? 'good' : g.gpuClass === 'integrated' ? 'warn' : g.gpuClass === 'software' ? 'bad' : ''}">${esc(g.gpuClass)}</span>`],
      sys.webgpu?.high?.vendor ? ['Fastest GPU seen', esc(`${sys.webgpu.high.vendor} ${sys.webgpu.high.architecture || sys.webgpu.high.description || ''}`)] : null,
      ['Screen', `${sc.physicalWidth}×${sc.physicalHeight} px ${sc.is4kClass ? '<span class="chip warn">4K</span>' : ''} <span class="muted">(${sc.cssWidth}×${sc.cssHeight} @ ${sc.devicePixelRatio}×)</span>`],
      ['Refresh rate', `${sys.refresh.hz ?? '?'} Hz`], ['CPU threads', sys.cores ?? '?'], ['Memory', sys.deviceMemoryGB ? `≥ ${sys.deviceMemoryGB} GB` : '?'],
      ['Power', sys.battery ? (sys.battery.charging ? 'Plugged in' : `<span class="chip warn">On battery ${Math.round(sys.battery.level * 100)}%</span>`) : 'n/a'],
      ['GPU timer', sys.webgl.high.timerQuery ? 'available' : 'not exposed'], ['Max texture', sys.webgl.high.maxTextureSize ?? '?'],
    ]);
  } else $('#c-system').innerHTML = `<h3>${dot('na')} 🖥 System</h3><p class="muted">${esc(R.steps.system?.error || 'skipped')}</p>`;
  // gpu fill
  if (gpu?.nativeRes) {
    const n = gpu.nativeRes, h = gpu.halfRes;
    const ms = (p) => p.gpuMs.p50 ?? p.syncMs.p50 ?? p.frameMs.p50;
    const mx = Math.max(16.7, ms(n) || 0, h ? ms(h) || 0 : 0);
    $('#c-gpu').innerHTML = `<h3>${dot(n.fps && n.fps < 40 ? 'bad' : ms(n) > 12 ? 'warn' : 'good')} ⚡ Raw GPU power</h3><p class="muted">Full-screen shader test, no game code. GPU time per frame. Full bar = a whole 60 fps frame (16.7 ms).</p><div class="bars">` +
      barRow(`Native ${n.width}×${n.height}`, ms(n), mx, lvl(ms(n), 8, 14), `${r1(ms(n))} ms · ${n.fps ?? '?'} fps`) +
      (h ? barRow(`50% ${h.width}×${h.height}`, ms(h), mx, lvl(ms(h), 8, 14), `${r1(ms(h))} ms · ${h.fps ?? '?'} fps`) : '') +
      `</div>` + kv([['Throughput', n.gpixPerSec ? `${n.gpixPerSec} Gpix/s` : '?'], ['Freezes > 50 ms', `${n.hitches50 + (h?.hitches50 || 0)}`], ['Method', esc(n.method)]]);
  } else $('#c-gpu').innerHTML = `<h3>${dot('na')} ⚡ Raw GPU power</h3><p class="muted">${esc(R.steps.gpu?.error || 'skipped')}</p>`;
  // network
  if (net) {
    const rt = net.rttMs;
    $('#c-net').innerHTML = `<h3>${dot(net.errors > 3 ? 'bad' : lvl(rt.p50, 60, 120))} 🌐 Connection</h3><div class="bars">` +
      barRow('Ping (typical)', rt.p50, Math.max(100, rt.max), lvl(rt.p50, 60, 120), `${r1(rt.p50)} ms`) +
      barRow('Ping (worst 5%)', rt.p95, Math.max(100, rt.max), lvl(rt.p95, 100, 200), `${r1(rt.p95)} ms`) +
      `</div>` + kv([['Jitter', `${net.jitterMs ?? '?'} ms`], ['Failed pings', `${net.errors}/40`], ['Download', net.download.mbps ? `${net.download.mbps} Mbit/s <span class="muted">(${r1(net.download.bytes / 1e6)} MB)</span>` : '?'], ['Multiplayer link', net.websocket?.error ? `<span class="chip bad">${esc(net.websocket.error)}</span>` : `${net.websocket?.connectMs ?? '?'} ms connect`], ['Server', esc(net.host)]]);
  } else $('#c-net').innerHTML = `<h3>${dot('na')} 🌐 Connection</h3><p class="muted">${esc(R.steps.net?.error || 'skipped')}</p>`;
  // game
  if (game?.tiers?.length) {
    const mx = Math.max(40, ...game.tiers.map((t) => t.frameMs.p95 || 0));
    $('#c-game').innerHTML = `<h3>🎮 Game benchmark <span class="muted">${game.tiers[0].seconds}s per quality tier · huge enemy crowd</span></h3>
      <table class="tiers"><thead><tr><th style="width:22%">Quality</th><th style="width:28%">Frame time (typical / worst 5%)</th><th class="hide-s" style="width:18%">FPS over time</th><th style="width:16%">Freezes</th><th class="hide-s" style="width:16%">Render size</th></tr></thead><tbody>` +
      game.tiers.map((t) => {
        const f = t.frameMs, rec = t.id === game.recommended && !t.worstCase && t.id !== 'auto';
        const l = t.hitches500 ? 'bad' : meets144(t) ? 'good' : 'warn';
        return `<tr class="${rec ? 'rec' : ''}"><td>${dot(t.invalid ? 'na' : l)} <b>${esc(t.label)}</b>${rec ? ' <span class="chip good">recommended</span>' : ''}${t.invalid ? ' <span class="chip bad">tab hidden: invalid</span>' : ''}<div class="muted">${t.fps ?? '?'} fps avg · ${t.mobsEnd ?? '?'} enemies</div></td>
          <td><div class="barrow" style="grid-template-columns:1fr"><div class="track"><u class="${lvl(f.p50, 18, 30)}" style="width:${Math.min(100, (f.p50 / mx) * 100)}%"></u><em>${r1(f.p50)} / ${r1(f.p95)} ms</em></div></div>${histBars(t.frameHist)}</td>
          <td class="hide-s">${spark(t.perSecond)}</td>
          <td><span class="chip ${t.hitches500 ? 'bad' : 'good'}">${t.hitches500} locks</span> <span class="chip ${t.hitches100 > 3 ? 'warn' : 'good'}">${t.hitches100} spikes</span><div class="muted">worst ${Math.round(t.worstMs)} ms</div></td>
          <td class="hide-s">${t.canvas ? `${t.canvas.width}×${t.canvas.height}` : '?'}<div class="muted">${t.gameGpuMs.n ? `GPU ${r1(t.gameGpuMs.p50)} ms · ` : ''}CPU ${t.gameCpuMs.p50 != null ? r1(t.gameCpuMs.p50) + ' ms' : '?'}${t.resScale.changes > 1 ? ` · res changed ${t.resScale.changes}×` : ''}</div></td></tr>`;
      }).join('') + `</tbody></table>${game.errors?.length ? `<p class="muted">Notes: ${esc(game.errors.join(' · '))}</p>` : ''}`;
  } else $('#c-game').innerHTML = `<h3>${dot('na')} 🎮 Game benchmark</h3><p class="muted">${esc(R.steps.game?.error || game?.errors?.join(' · ') || 'skipped')}</p>`;
  $('#raw').textContent = JSON.stringify(R, null, 1);
  $('#progress').hidden = true; $('#results').hidden = false; $('#intro').hidden = true;
  window.scrollTo(0, 0);
}

// ---------- compact text report (a few KB) ----------
function textReport(R) {
  const L = [];
  const sys = R.steps.system?.data, gpu = R.steps.gpu?.data, net = R.steps.net?.data, game = R.steps.game?.data, D = R.diagnosis;
  L.push(`HERO ISLE HEALTH CHECK · ${R.startedAt} · overall=${D?.overall}`);
  if (sys) {
    L.push(`SYS ${sys.browser.name} ${sys.browser.version} · ${sys.os} · ${sys.cores} thr · ${sys.deviceMemoryGB ?? '?'}GB · screen ${sys.screen.physicalWidth}x${sys.screen.physicalHeight} (css ${sys.screen.cssWidth}x${sys.screen.cssHeight}@${sys.screen.devicePixelRatio}) · win ${sys.screen.windowPhysical} · ${sys.refresh.hz}Hz · vis=${sys.visibility.state}/${sys.visibility.hasFocus ? 'focus' : 'nofocus'} · power=${sys.battery ? (sys.battery.charging ? 'AC' : 'BATTERY ' + sys.battery.level) : 'n/a'}`);
    L.push(`GPU webgl(hp)="${sys.webgl.high.renderer}" [${sys.gpu.gpuClass}] webgl(lp)="${sys.webgl.low.renderer}" webgpu(hp)=${sys.webgpu.high ? `${sys.webgpu.high.vendor}/${sys.webgpu.high.architecture}` : 'n/a'} webgpu(lp)=${sys.webgpu.low ? `${sys.webgpu.low.vendor}/${sys.webgpu.low.architecture}` : 'n/a'} · maxTex ${sys.webgl.high.maxTextureSize} · MSAA ${sys.webgl.high.maxSamples} · timer=${sys.webgl.high.timerQuery} · sw=${sys.gpu.softwareRendering} · dGPUseen=${sys.gpu.discreteSeenElsewhere}`);
  } else L.push('SYS error: ' + (R.steps.system?.error || 'skipped'));
  if (gpu?.nativeRes) for (const p of [gpu.nativeRes, gpu.halfRes].filter(Boolean)) L.push(`FILL ${p.width}x${p.height} fps=${p.fps} frame p50/p95/max=${p.frameMs.p50}/${p.frameMs.p95}/${p.frameMs.max} gpu=${p.gpuMs.p50 ?? '-'} sync=${p.syncMs.p50 ?? '-'} hitch50=${p.hitches50} ${p.gpixPerSec}Gpix/s`);
  else L.push('FILL error: ' + (R.steps.gpu?.error || 'skipped'));
  if (net) L.push(`NET rtt p50/p95/max=${net.rttMs.p50}/${net.rttMs.p95}/${net.rttMs.max} jitter=${net.jitterMs} err=${net.errors} dl=${net.download.mbps}Mbit/s ws=${net.websocket?.connectMs ?? net.websocket?.error}ms`);
  if (game) {
    L.push(`GAME load=${game.loadMs}ms orig=${game.originalQuality} rec=${game.recommended} ingame="${game.gpuInGame?.gpu || ''}" [${game.gpuInGame?.gpuClass || ''}]`);
    if (game.target4k144) L.push(`4K ULTRA / 144 FPS: ${game.target4k144.status}. ${game.target4k144.reasons.join(' ')}`);
    for (const t of game.tiers || []) L.push(`  ${t.id}${t.worstCase ? '*WORST' : ''}: fps=${t.fps} p50/p95/p99/max=${t.frameMs.p50}/${t.frameMs.p95}/${t.frameMs.p99}/${t.frameMs.max} >33=${t.pctOver33}% h100=${t.hitches100} h500=${t.hitches500} cpu=${t.gameCpuMs.p50 ?? '-'} gpu=${t.gameGpuMs.p50 ?? '-'} cv=${t.canvas?.width}x${t.canvas?.height} res=${t.resScale.start}->${t.resScale.end}(${t.resScale.changes}) tier=${t.tier.start}->${t.tier.end} mobs=${t.mobsEnd} lt=${t.longTasks.count}/${t.longTasks.totalMs}ms loaf=${t.loaf.count} progs+${t.renderer?.programsAdded ?? '-'} mem=${t.memMB.before}->${t.memMB.after}MB switch=${t.switchMs}ms warmWorst=${t.warmupWorstMs}${t.invalid ? ' INVALID(hidden)' : ''}`);
    if (game.hotScripts?.length) L.push('  hot: ' + game.hotScripts.join(' | '));
    const lf = (game.tiers || []).flatMap((t) => t.loaf.top.slice(0, 2).map((l) => `${t.id}:${l.ms}ms[${l.scripts.map((s) => `${s.src}:${s.fn || s.invoker}=${s.ms}`).join(',')}]`)).slice(0, 8);
    if (lf.length) L.push('  loaf: ' + lf.join(' '));
    if (game.errors?.length) L.push('  errors: ' + game.errors.join(' | '));
  } else L.push('GAME error: ' + (R.steps.game?.error || 'skipped'));
  L.push(`ENV hidden=${R.environment?.hiddenEvents} blur=${R.environment?.blurEvents} hiddenMs=${R.environment?.hiddenMs}`);
  for (const f of D?.findings || []) L.push(`[${f.level.toUpperCase()}] ${f.title}`);
  return L.join('\n');
}

$('#copy').onclick = async () => {
  const t = textReport(REPORT);
  try { await navigator.clipboard.writeText(t); }
  catch { const ta = Object.assign(document.createElement('textarea'), { value: t }); document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  const c = $('#copied'); c.hidden = false; setTimeout(() => (c.hidden = true), 1800);
};
$('#dl').onclick = () => {
  const blob = new Blob([JSON.stringify({ ...REPORT, textSummary: textReport(REPORT) }, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `heroisle-health-${REPORT.startedAt.replace(/[:.]/g, '-').slice(0, 19)}.json` });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('#again').onclick = () => { $('#results').hidden = true; $('#intro').hidden = false; };
$('#run').onclick = () => run().catch((e) => { alert('Health check failed: ' + e.message); });
window.__diag = { run, textReport: () => textReport(REPORT), report: () => REPORT };
if (QS.get('autorun') === '1') run();
