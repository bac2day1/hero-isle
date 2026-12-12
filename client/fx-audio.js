// Layered sound design + adaptive battle music. Replaces the simple one-shot beeps in fx-core.js.
// Chain: voices -> (pan, reverb send, delay send) -> bus -> compressor -> master. Music stems fade in and out with an intensity level.
import { S, sfx, audioCtx } from './fx-core.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const P = () => rnd(-0.4, 0.4);
let A = null;
const curves = {};
const curve = (k) => curves[k] || (curves[k] = (() => { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); } return c; })());
const STEMS = ['mPad', 'mBass', 'mDrum', 'mArp', 'mLead', 'mBrass', 'mChoir'];

const init = () => {
  if (A) return A;
  const { ac, master, noiseBuf } = audioCtx();
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.22;
  // brick-wall limiter after the compressor so stacked hits can never clip into static
  const lim = ac.createDynamicsCompressor();
  lim.threshold.value = -8; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.12;
  comp.connect(lim); lim.connect(master);
  const an = ac.createAnalyser(); an.fftSize = 2048; lim.connect(an);
  const sfxBus = ac.createGain(), musBus = ac.createGain(); musBus.gain.value = 0; sfxBus.gain.value = 0.55;
  // ear-friendly tone: tame the hiss and the top end of every effect
  const shelf = ac.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 3000; shelf.gain.value = -9;
  const tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 7500; tone.Q.value = 0.4;
  shelf.connect(tone); tone.connect(comp);
  sfxBus.connect(shelf); musBus.connect(comp);
  // synthetic hall: decaying, darkening noise with a short pre-delay
  const len = Math.floor(ac.sampleRate * 2.8), ir = ac.createBuffer(2, len, ac.sampleRate), pre = Math.floor(ac.sampleRate * 0.018);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch); let lp = 0;
    for (let i = pre; i < len; i++) { const k = (i - pre) / (len - pre); lp += (rnd(-1, 1) - lp) * (0.85 - 0.75 * k); d[i] = lp * Math.pow(1 - k, 2.3) * 2.2; }
  }
  const verb = ac.createConvolver(); verb.buffer = ir;
  const verbIn = ac.createGain(), verbOut = ac.createGain(); verbOut.gain.value = 0.5;
  verbIn.connect(verb); verb.connect(verbOut); verbOut.connect(shelf);
  // dotted-eighth echo for the music's plucks and lead
  const delIn = ac.createGain(), del = ac.createDelay(1.2), fb = ac.createGain(), dlp = ac.createBiquadFilter();
  del.delayTime.value = (60 / 100) * 0.75; fb.gain.value = 0.38; dlp.type = 'lowpass'; dlp.frequency.value = 2600;
  delIn.connect(del); del.connect(dlp); dlp.connect(fb); fb.connect(del); dlp.connect(musBus);
  A = { ac, noiseBuf, sfxBus, musBus, verbIn, delIn, an };
  for (const k of STEMS) { const g = ac.createGain(); g.gain.value = 0; g.connect(musBus); A[k] = g; }
  // soft, hollow and breathy waveforms: far less buzzy than a raw sawtooth
  const wave = (fn) => { const re = new Float32Array(32), im = new Float32Array(32); for (let n = 1; n < 32; n++) im[n] = fn(n); return ac.createPeriodicWave(re, im); };
  A.wSaw = wave((n) => 1 / Math.pow(n, 1.7)); A.wFlute = wave((n) => (n === 1 ? 1 : n === 2 ? 0.22 : n === 3 ? 0.1 : 0.015 / n));
  A.wBrass = wave((n) => (1 / Math.pow(n, 1.25)) * (n < 9 ? 1 : 0.4)); A.wChoir = wave((n) => (n % 2 ? 1 : 0.5) / Math.pow(n, 1.5));
  return A;
};

const route = (a, n, { pan = 0, verb = 0, delay = 0, bus = 'sfxBus' }) => {
  let x = n;
  if (pan) { const p = a.ac.createStereoPanner(); p.pan.value = pan; x.connect(p); x = p; }
  x.connect(a[bus]);
  if (verb) { const s = a.ac.createGain(); s.gain.value = verb; x.connect(s); s.connect(a.verbIn); }
  if (delay) { const s = a.ac.createGain(); s.gain.value = delay; x.connect(s); s.connect(a.delIn); }
};
const sweep = (param, v, t, dur) => {
  if (Array.isArray(v)) { param.setValueAtTime(v[0], t); param.exponentialRampToValueAtTime(Math.max(20, v[1]), t + dur); } else param.setValueAtTime(v, t);
};

// oscillator voice
const T = ({ f0, f1 = f0, dur = 0.3, type = 'sine', g = 0.4, at = 0, att = 0.004, hold = 0, lp = 0, drive = 0, j = 0.03, det = 0, vib = 0, w = '', ...r }) => {
  const a = init(), ac = a.ac, t = ac.currentTime + Math.max(0, at), jj = 1 + rnd(-j, j);
  const o = ac.createOscillator(); if (w) o.setPeriodicWave(a[w]); else o.type = type; o.frequency.setValueAtTime(f0 * jj, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(18, f1 * jj), t + dur);
  if (det) o.detune.value = det;
  const e = ac.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(g, t + att);
  if (hold) e.gain.setValueAtTime(g, t + dur * hold);
  e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let x = o;
  if (vib) { const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 5.2; lg.gain.value = vib; l.connect(lg); lg.connect(o.detune); l.start(t); l.stop(t + dur + 0.05); }
  if (drive) { const w = ac.createWaveShaper(); w.curve = curve(drive); x.connect(w); x = w; }
  if (lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; sweep(f.frequency, lp, t, dur); x.connect(f); x = f; }
  x.connect(e); route(a, e, r);
  o.start(t); o.stop(t + dur + 0.05);
};
// noise voice
const N = ({ dur = 0.3, f0 = 2000, f1 = f0, q = 0.8, g = 0.5, type = 'lowpass', at = 0, att = 0.002, j = 0.1, ...r }) => {
  const a = init(), ac = a.ac, t = ac.currentTime + Math.max(0, at), jj = 1 + rnd(-j, j);
  const s = ac.createBufferSource(); s.buffer = a.noiseBuf; s.loop = true;
  const f = ac.createBiquadFilter(); f.type = type; f.Q.value = q; sweep(f.frequency, [f0 * jj, f1 * jj], t, dur);
  const e = ac.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(g, t + att); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(e); route(a, e, r);
  s.start(t, rnd(0, 0.5)); s.stop(t + dur + 0.05);
};
const bell = (f, { dur = 1.2, g = 0.1, at = 0, verb = 0.5, ratios = [1, 2.76, 5.4, 8.93], ...r } = {}) =>
  ratios.forEach((k, i) => T({ f0: f * k, dur: dur / (1 + i * 0.7), g: g / (1 + i * 0.9), at, verb, j: 0.002, ...r }));

const numArg = (v, fb = 1) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
const defs = {
  boom: (arg = 1) => {
    const k = numArg(arg, 1), p = P();
    N({ dur: 1.2, f0: 1800, f1: 60, g: 0.8 * k, q: 0.7, verb: 0.45, pan: p });
    T({ f0: 95, f1: 26, dur: 1, g: 0.95 * k, drive: 2.2, j: 0.05 });
    N({ dur: 0.09, f0: 7000, f1: 1500, type: 'highpass', g: 0.4 * k, pan: p });
    N({ dur: 1.7, f0: 420, f1: 90, g: 0.3 * k, att: 0.06, at: 0.08, verb: 0.6, type: 'bandpass', q: 0.6 });
    T({ f0: 48, f1: 30, dur: 1.6, g: 0.45 * k, at: 0.05 });
    for (let i = 0; i < 5; i++) N({ dur: 0.08, f0: rnd(1500, 4000), f1: 500, type: 'bandpass', q: 3, g: 0.12 * k, at: 0.15 + i * rnd(0.06, 0.16), pan: rnd(-0.6, 0.6), verb: 0.3 });
  },
  shot: () => {
    const p = P();
    N({ dur: 0.24, f0: 3600, f1: 500, g: 0.75, pan: p, verb: 0.3 });
    T({ f0: 170, f1: 40, dur: 0.3, g: 0.85, drive: 2 });
    N({ dur: 0.7, f0: 700, f1: 90, g: 0.4, verb: 0.5, at: 0.02 });
    N({ dur: 0.03, f0: 8000, type: 'highpass', g: 0.35 });
  },
  whoosh: () => { const p = P(); N({ dur: 0.55, f0: 300, f1: 2600, q: 1.6, g: 0.4, att: 0.18, type: 'bandpass', pan: p, verb: 0.2 }); N({ dur: 0.45, f0: 900, f1: 5000, q: 1, g: 0.12, att: 0.2, type: 'highpass', pan: -p }); },
  whiz: () => { const p = P(); N({ dur: 0.28, f0: 3400, f1: 1500, q: 7, g: 0.14, att: 0.06, type: 'bandpass', pan: p }); T({ f0: 2200, f1: 1100, dur: 0.22, g: 0.03, type: 'triangle', pan: p }); },
  thud: () => {
    T({ f0: 140, f1: 38, dur: 0.28, g: 0.9, drive: 1.8 });
    N({ dur: 0.14, f0: 1100, f1: 130, g: 0.45 }); N({ dur: 0.02, f0: 4000, type: 'highpass', g: 0.2 });
    N({ dur: 0.5, f0: 300, f1: 80, g: 0.12, at: 0.04, verb: 0.35 });
  },
  crack: () => {
    N({ dur: 0.11, f0: 7000, f1: 1500, type: 'highpass', g: 0.6 });
    N({ dur: 0.09, f0: 2400, f1: 1800, type: 'bandpass', q: 4, g: 0.4 });
    T({ f0: 700, f1: 170, dur: 0.08, type: 'triangle', g: 0.3 });
    N({ dur: 0.35, f0: 800, f1: 200, g: 0.18, at: 0.03, verb: 0.3, type: 'bandpass', q: 1 });
  },
  ping: (arg = 1) => { const f = numArg(arg, 1); bell(1500 * f, { dur: 0.9, g: 0.12, verb: 0.55, ratios: [1, 1.5, 2.01] }); },
  chime: () => [880, 1108, 1318, 1760].forEach((f, i) => bell(f, { dur: 1.6, g: 0.09, at: i * 0.075, verb: 0.65 })),
  hammer: () => {
    bell(1250, { dur: 0.45, g: 0.16, verb: 0.2, ratios: [1, 2.32, 4.1, 6.7] });
    N({ dur: 0.05, f0: 6000, f1: 2500, type: 'highpass', g: 0.45 }); T({ f0: 130, f1: 60, dur: 0.12, g: 0.4 });
  },
  creak: () => {
    const f = rnd(110, 150), p = P();
    T({ f0: f, f1: f * rnd(1.4, 1.9), dur: 0.7, type: 'sawtooth', g: 0.05, lp: [500, 900], vib: 40, att: 0.1, pan: p, verb: 0.2 });
    N({ dur: 0.7, f0: 420, f1: 820, q: 9, type: 'bandpass', g: 0.05, att: 0.15, pan: p });
  },
  zap: () => {
    N({ dur: 0.3, f0: 8000, f1: 1500, type: 'bandpass', q: 2, g: 0.55, verb: 0.3 });
    T({ f0: 1300, f1: 90, dur: 0.28, type: 'sawtooth', g: 0.2, drive: 3 });
    T({ f0: 118, dur: 0.3, type: 'square', g: 0.12, lp: [900, 200] });
    for (let i = 0; i < 6; i++) N({ dur: 0.025, f0: rnd(3000, 9000), type: 'highpass', g: 0.25, at: 0.03 + i * rnd(0.025, 0.06), pan: rnd(-0.5, 0.5) });
  },
  swish: () => { const p = P(); N({ dur: 0.24, f0: 700, f1: 4800, q: 2.2, g: 0.38, att: 0.07, type: 'bandpass', pan: p }); N({ dur: 0.18, f0: 3000, f1: 8000, g: 0.12, att: 0.06, type: 'highpass', pan: p }); },
  rumble: () => { T({ f0: 48, f1: 32, dur: 1.4, g: 0.5, att: 0.25 }); N({ dur: 1.3, f0: 200, f1: 50, g: 0.6, att: 0.2 }); },
  coin: (arg = 1) => { const f = numArg(arg, 1); bell(1568 * f, { dur: 0.55, g: 0.1, verb: 0.35, ratios: [1, 2.01, 3.02] }); bell(2093 * f, { dur: 0.8, g: 0.1, at: 0.07, verb: 0.4, ratios: [1, 2.01, 3.02] }); N({ dur: 0.06, f0: 9000, type: 'highpass', g: 0.08 }); },
  charm: () => [520, 660, 780, 1040, 1320].forEach((f, i) => { T({ f0: f, f1: f * 1.01, dur: 0.9, type: 'sine', g: 0.1, at: i * 0.09, verb: 0.6, vib: 8 }); T({ f0: f * 2.003, dur: 0.6, g: 0.03, at: i * 0.09, verb: 0.6 }); }),
  hiss: (arg = 0.7) => { const d = numArg(arg, 0.7); N({ dur: d, f0: 7500, f1: 5000, type: 'highpass', g: 0.1, q: 0.5, att: 0.1 }); },
  ice: () => { [2400, 3100, 3900, 2900, 4700].forEach((f, i) => bell(f, { dur: 0.8, g: 0.05, at: i * 0.035, verb: 0.55, ratios: [1, 1.52, 2.37] })); N({ dur: 0.25, f0: 9000, f1: 3000, type: 'highpass', g: 0.22 }); },
  shatter: () => {
    N({ dur: 0.4, f0: 9000, f1: 1500, type: 'highpass', g: 0.7, verb: 0.3 });
    for (let i = 0; i < 11; i++) T({ f0: rnd(2000, 6200), f1: rnd(1400, 3000), dur: rnd(0.12, 0.3), type: 'triangle', g: 0.06, at: i * rnd(0.015, 0.04), pan: rnd(-0.7, 0.7), verb: 0.4 });
    T({ f0: 190, f1: 55, dur: 0.22, g: 0.55 }); N({ dur: 0.3, f0: 600, f1: 180, g: 0.3, type: 'bandpass', q: 1.2 });
  },
  twang: () => {
    const p = P(); T({ f0: 300, f1: 140, dur: 0.35, type: 'triangle', g: 0.4, pan: p, lp: [3000, 600] }); T({ f0: 600, f1: 285, dur: 0.2, g: 0.12, pan: p });
    N({ dur: 0.1, f0: 3000, f1: 900, type: 'bandpass', q: 2, g: 0.28, pan: p });
  },
  bolt: () => {
    N({ dur: 0.13, f0: 4000, f1: 500, g: 0.6 }); T({ f0: 250, f1: 70, dur: 0.16, g: 0.5, drive: 1.5 });
    N({ dur: 0.03, f0: 7000, type: 'highpass', g: 0.35 }); N({ dur: 0.3, f0: 1500, f1: 600, q: 3, type: 'bandpass', g: 0.1, at: 0.04, verb: 0.3 });
  },
  fire: () => {
    N({ dur: 0.7, f0: 650, f1: 260, type: 'bandpass', q: 1, g: 0.35, att: 0.08, verb: 0.2 }); N({ dur: 0.6, f0: 300, f1: 140, g: 0.3, att: 0.05 });
    for (let i = 0; i < 8; i++) N({ dur: 0.03, f0: rnd(2000, 6000), type: 'highpass', g: 0.14, at: i * rnd(0.04, 0.08), pan: rnd(-0.5, 0.5) });
  },
  clank: () => { bell(1000, { dur: 0.5, g: 0.14, verb: 0.25, ratios: [1, 2.4, 3.9, 5.6] }); N({ dur: 0.08, f0: 6000, f1: 2000, type: 'highpass', g: 0.4 }); },
  horn: () => {
    for (const [f, g] of [[110, 0.07], [165, 0.05], [220, 0.035]]) for (const d of [-7, 7]) T({ f0: f, f1: f * 0.99, dur: 2, type: 'sawtooth', g, att: 0.35, hold: 0.6, det: d, lp: [300, 1300], verb: 0.55, j: 0 });
    N({ dur: 1.5, f0: 300, f1: 120, g: 0.1, att: 0.3, verb: 0.4 });
  },
  fanfare: () => {
    T({ f0: 90, f1: 55, dur: 0.9, g: 0.8, drive: 1.5, verb: 0.4 }); N({ dur: 0.3, f0: 700, f1: 150, g: 0.4 });
    const note = (m, at, dur, g) => [-8, 8].forEach((d) => T({ f0: mtof(m), dur, at, type: 'sawtooth', g, att: 0.05, hold: 0.55, det: d, lp: [500, 2400], verb: 0.5, j: 0 }));
    [[60, 0.1, 0.5], [64, 0.3, 0.5], [67, 0.5, 0.5], [72, 0.75, 1.9]].forEach(([m, at, d]) => note(m, at, d, 0.06));
    [[64, 2], [67, 2], [76, 2]].forEach(([m, d]) => note(m, 0.75, d, 0.04));
    bell(2093, { at: 0.8, dur: 2, g: 0.07, verb: 0.6 });
  },
  sad: () => [[55, 0], [53, 0.55], [50, 1.1], [45, 1.7]].forEach(([m, at]) => [-9, 9].forEach((d) => T({ f0: mtof(m), dur: 1.8, at, type: 'sawtooth', g: 0.06, att: 0.25, hold: 0.4, det: d, lp: [380, 700], vib: 14, verb: 0.65, j: 0 }))),
  gong: () => {
    [1, 1.47, 2.09, 2.56, 3.4, 4.7].forEach((k, i) => T({ f0: 100 * k, f1: 97 * k, dur: 3.4 / (1 + i * 0.35), g: 0.3 / (1 + i * 0.6), att: 0.01 + i * 0.02, verb: 0.55, j: 0.004 }));
    T({ f0: 55, f1: 46, dur: 2.2, g: 0.45 }); N({ dur: 0.8, f0: 3500, f1: 700, type: 'bandpass', q: 1.5, g: 0.3, verb: 0.5 });
  },
  rise: () => {
    N({ dur: 1.5, f0: 300, f1: 6500, type: 'bandpass', q: 1.5, g: 0.26, att: 1.2, verb: 0.3 });
    T({ f0: 110, f1: 880, dur: 1.5, type: 'sawtooth', g: 0.07, att: 1.2, lp: [300, 3000], verb: 0.4 });
    T({ f0: 60, f1: 240, dur: 1.5, g: 0.25, att: 1.2 });
  },
  seal: () => defs.boom(0.85),
  ruin: () => defs.boom(0.75),
  chest: () => defs.chime(),
  dagger: () => defs.swish(),
  shuriken: () => defs.swish(),
  arrowHit: () => defs.thud(),
  bladeHit: () => defs.crack(),
  meteorFall: () => defs.whoosh(),
  deposit: () => defs.thud(),
  squadFlag: () => defs.ping(1.1),
  launch: () => defs.rise(),
  bossSlam: () => defs.boom(0.95),
  beamLand: () => defs.whoosh(),
};

// Live 3D Camera Spatial Listener (updated every frame from fx-world.js!)
// Projects any world sound origin (x, z) onto camera's left-right axis & computes steep zoom/distance falloff
// for small rapid foley while keeping big iconic cues loud across the whole island.
const CAM = { x: 0, y: 18, z: 14, tx: 0, tz: 0, rx: 1, rz: 0, dist: 20 };
export const setAudioListener = (camPos, targetPos, rightVec) => {
  if (!camPos || !targetPos) return;
  CAM.x = camPos.x; CAM.y = camPos.y; CAM.z = camPos.z;
  CAM.tx = targetPos.x; CAM.tz = targetPos.z;
  CAM.dist = Math.max(4, Math.hypot(camPos.x - targetPos.x, camPos.y - (targetPos.y || 0), camPos.z - targetPos.z));
  if (rightVec) {
    const l = Math.hypot(rightVec.x, rightVec.z) || 1;
    CAM.rx = rightVec.x / l; CAM.rz = rightVec.z / l;
  } else {
    const fx = targetPos.x - camPos.x, fz = targetPos.z - camPos.z, fl = Math.hypot(fx, fz) || 1;
    CAM.rx = -fz / fl; CAM.rz = fx / fl;
  }
};
sfx.setListener = setAudioListener;

const panAt = (x, z) => {
  const dx = x - CAM.tx, dz = z - CAM.tz;
  const proj = dx * CAM.rx + dz * CAM.rz;
  const halfView = Math.max(6, CAM.dist * 0.46);
  return Math.max(-0.96, Math.min(0.96, proj / halfView));
};
const spatialOf = (k, arg) => {
  const isBig = BIG_KEYS.has(k);
  const pos = (arg && typeof arg === 'object' && Number.isFinite(arg.x ?? arg.x0)) ? arg : null;
  // Zoom falloff: when zoomed high out (>18u), small combat/foley drops sharply while big cues stay epic!
  const zoomMul = isBig
    ? Math.max(0.76, Math.min(1.0, 1.0 - Math.max(0, CAM.dist - 28) * 0.005))
    : Math.max(0.16, Math.min(1.0, Math.pow(15 / Math.max(15, CAM.dist), 1.35)));
  if (!pos) return { pan0: rnd(-0.2, 0.2), pan1: null, dur: 0, atten: zoomMul, distLP: isBig ? 14000 : Math.max(2400, 8200 - Math.max(0, CAM.dist - 14) * 140) };
  const x0 = pos.x0 ?? pos.x, z0 = pos.z0 ?? pos.z;
  const pan0 = panAt(x0, z0);
  const pan1 = Number.isFinite(pos.x1) ? panAt(pos.x1, pos.z1) : null;
  const dPlane = Math.hypot(x0 - CAM.tx, z0 - CAM.tz);
  const maxR = isBig ? 95 : 26;
  if (!isBig && dPlane > maxR) return { skip: true };
  const distMul = isBig ? Math.max(0.55, 1 - dPlane / 120) : Math.pow(Math.max(0, 1 - dPlane / maxR), 1.55);
  const atten = zoomMul * distMul;
  const distLP = k === 'coin' ? 12000 : isBig ? 14000 : Math.max(3200, 9200 - dPlane * 165 - Math.max(0, CAM.dist - 14) * 90);
  const finalAtten = k === 'coin' ? Math.max(0.68, atten) : atten;
  return { pan0, pan1, dur: Math.max(0.08, Math.min(0.85, pos.dur || 0.25)), atten: finalAtten, distLP };
};

// weights: how much each sound pushes the "battle intensity" used by the auto music
const W = { boom: 1, bossSlam: 1, shot: 0.6, thud: 0.4, zap: 0.5, crack: 0.4, bolt: 0.5, twang: 0.3, arrowHit: 0.3, bladeHit: 0.35, shatter: 0.7, fire: 0.5, meteorFall: 0.4, hammer: 0.15, clank: 0.3, ice: 0.4, whiz: 0.1, swish: 0.25, dagger: 0.25, shuriken: 0.25, rumble: 0.4, gong: 0.4, horn: 0.7, seal: 0.7, ruin: 0.6, rise: 0.8, launch: 0.9 };
let energy = 0;
// AAA Audio Mix Governor: keep Heroic Milestones crisp & iconic while governing rapid foley so dense battles stay lush, never annoying!
const recent = [], last = {}, COOL = { boom: 0.22, shot: 0.16, crack: 0.16, arrowHit: 0.14, bladeHit: 0.14, thud: 0.18, zap: 0.16, bolt: 0.16, twang: 0.15, whiz: 0.18, swish: 0.16, dagger: 0.15, shuriken: 0.15, shatter: 0.15, fire: 0.22, meteorFall: 0.25, ping: 0.10, coin: 0.09, clank: 0.18, hammer: 0.18 };
const BIG_KEYS = new Set(['horn', 'gong', 'chime', 'charm', 'rise', 'launch', 'seal', 'chest', 'boom', 'bossSlam', 'rumble', 'fire', 'meteorFall', 'ruin', 'squadFlag', 'beamLand', 'towerUpgrade']);
const allow = (k) => {
  const now = performance.now() / 1000;
  // XP gem pickups get their own dedicated lane so rapid combat never silences gem chimes!
  if (k === 'coin') {
    if (now - (last[k] ?? -9) < 0.065) return false;
    last[k] = now; return true;
  }
  if (BIG_KEYS.has(k)) {
    if (now - (last[k] ?? -9) < 0.12) return false;
    last[k] = now; return true;
  }
  while (recent.length && now - recent[0] > 0.18) recent.shift();
  if (recent.length >= 5 || now - (last[k] ?? -9) < (COOL[k] ?? 0.08)) return false;
  last[k] = now; recent.push(now); return true;
};

// Real mastered ElevenLabs medieval-fantasy SFX bank (prior takes preserved in assets/audio/sfx/archive/)
const SAMPLE_FILE = {
  bolt: 'shot', rise: 'extract_charge', launch: 'extract_launch', seal: 'portal_seal', ruin: 'struct_ruin',
  chest: 'chest_open', dagger: 'dagger_fan', shuriken: 'shuriken', arrowHit: 'arrow_hit',
  bladeHit: 'blade_hit', meteorFall: 'meteor_fall', deposit: 'deposit', squadFlag: 'squad_flag',
  bossSlam: 'boss_slam', beamLand: 'beam_land', towerUpgrade: 'tower_upgrade',
};
const SAMPLE_KEYS = new Set([
  'swish', 'twang', 'shot', 'bolt', 'hammer', 'shatter', 'boom', 'thud', 'crack', 'clank', 'zap', 'ice', 'fire',
  'horn', 'rumble', 'whoosh', 'coin', 'chime', 'charm', 'ping', 'gong', 'rise', 'launch', 'seal', 'ruin',
  'chest', 'dagger', 'shuriken', 'arrowHit', 'bladeHit', 'meteorFall', 'deposit', 'squadFlag', 'bossSlam', 'beamLand', 'towerUpgrade',
  'chewy_bellow', 'chewy_bark', 'chewy_enrage', 'chewy_whimper',
]);
const SAMPLE_GAIN = {
  boom: 0.84, bossSlam: 0.90, horn: 0.92, rumble: 0.86, fire: 0.78, meteorFall: 0.72, gong: 0.86,
  rise: 0.82, launch: 0.88, seal: 0.88, ruin: 0.78, chest: 0.78, chime: 0.86, charm: 0.78, towerUpgrade: 0.78,
  squadFlag: 0.74, deposit: 0.68, beamLand: 0.74, whoosh: 0.44,
  shatter: 0.36, thud: 0.42, shot: 0.46, bolt: 0.46, hammer: 0.48, clank: 0.44, swish: 0.38, twang: 0.50,
  dagger: 0.50, shuriken: 0.52, arrowHit: 0.44, bladeHit: 0.44, crack: 0.48, zap: 0.48, ice: 0.54,
  coin: 0.66, ping: 0.48,
};
const RAPID_KEYS = new Set(['swish', 'twang', 'shot', 'hammer', 'shatter', 'crack', 'clank', 'thud', 'zap', 'dagger', 'shuriken', 'arrowHit', 'bladeHit']);
const ICONIC_KEYS = new Set(['horn', 'gong', 'chime', 'charm', 'rise', 'launch', 'seal', 'chest', 'bossSlam', 'rumble', 'squadFlag', 'beamLand']);
const PENTA_SCALE = [1.0, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0];
const PITCH_BANDS = [[0.84, 0.94], [0.95, 1.05], [1.06, 1.18]];
const MULTI_TAKES = {
  shot: ['shot', 'shot_2', 'shot_3'],
  swish: ['swish', 'swish_2', 'swish_3'],
  twang: ['twang', 'twang_2', 'twang_3', 'twang_4'],
  thud: ['thud', 'thud_2', 'thud_3', 'thud_4'],
  clank: ['clank', 'clank_2'],
  meteorFall: ['meteor_fall', 'meteor_fall_2'],
  towerUpgrade: ['tower_upgrade', 'tower_upgrade_2'],
  dagger: ['dagger_fan', 'dagger_fan_2'],
  shuriken: ['shuriken', 'shuriken_2'],
};
const lastBand = {}, lastTake = {}, hitHist = {}, gemChain = { n: 0, t: 0 };
const buffers = new Map(), loadingBuf = new Set();

const warmSample = (k) => {
  if (!SAMPLE_KEYS.has(k) || buffers.has(k) || loadingBuf.has(k)) return;
  loadingBuf.add(k);
  const a = init();
  const files = MULTI_TAKES[k] || [SAMPLE_FILE[k] || k];
  const pool = [];
  for (const fn of files) {
    fetch(`/assets/audio/sfx/${fn}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((ab) => (ab ? a.ac.decodeAudioData(ab) : null))
      .then((buf) => { if (buf) { pool.push(buf); buffers.set(k, pool); } })
      .catch(() => {});
  }
};

const pickRate = (k, arg) => {
  const now = performance.now() / 1000;
  if (k === 'coin') {
    // Size-based XP gem pitch (small=high/bright, medium=warm, large boss gem=deep/resonant!) + subtle streak climb
    const sz = typeof arg === 'number' ? arg : (arg?.val || 1);
    const sizeBase = sz >= 3 ? 0.78 : sz === 2 ? 1.02 : 1.24;
    gemChain.n = (now - gemChain.t < 1.0) ? Math.min(5, gemChain.n + 1) : 0;
    gemChain.t = now;
    return sizeBase * Math.pow(1.06, gemChain.n) * rnd(0.98, 1.02);
  }
  if (k === 'ping' && typeof arg === 'number' && arg > 0.4 && arg < 2.2) return arg * rnd(0.98, 1.02);
  if (ICONIC_KEYS.has(k)) return rnd(0.975, 1.025);
  if (RAPID_KEYS.has(k)) {
    const prev = lastBand[k] ?? -1;
    let b = Math.floor(Math.random() * 3);
    if (b === prev) b = (b + 1 + Math.floor(Math.random() * 2)) % 3;
    lastBand[k] = b;
    return rnd(PITCH_BANDS[b][0], PITCH_BANDS[b][1]);
  }
  return rnd(0.91, 1.09);
};

const playSample = (k, arg) => {
  const pool = buffers.get(k);
  if (!pool || !pool.length) { warmSample(k); return false; }
  const sp = spatialOf(k, arg);
  if (sp.skip || sp.atten < 0.03) return true; // Far off-screen tiny sound cleanly culled!

  const a = init(), ac = a.ac, now = performance.now() / 1000;
  const hist = (hitHist[k] ||= []);
  while (hist.length && now - hist[0] > 0.65) hist.shift();
  const stacked = hist.length;
  hist.push(now);
  const duck = stacked > 2 ? Math.max(0.40, Math.pow(0.84, stacked - 2)) : 1;

  let tIdx = 0;
  if (pool.length > 1) {
    const prevT = lastTake[k] ?? -1;
    tIdx = Math.floor(Math.random() * pool.length);
    if (tIdx === prevT) tIdx = (tIdx + 1) % pool.length;
    lastTake[k] = tIdx;
  }
  const buf = pool[tIdx];
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = buf;
  src.playbackRate.value = pickRate(k, arg);
  const rapidMuffle = RAPID_KEYS.has(k) ? 0.42 : 1;
  const vol = (SAMPLE_GAIN[k] ?? 0.65)
    * (k === 'boom' && typeof arg === 'number' && arg > 0.1 && arg < 1.2 ? Math.max(0.45, arg) : 1)
    * duck * sp.atten * rapidMuffle
    * (RAPID_KEYS.has(k) ? rnd(0.85, 1.04) : 1);
  g.gain.value = vol;

  let nodeOut = src;
  if (RAPID_KEYS.has(k) || sp.distLP < 10000) {
    const flt = ac.createBiquadFilter();
    flt.type = 'lowpass';
    // Warmly muffle repetitive combat hits/shots (~1300-1850 Hz) so long horde fights never feel shrill!
    const baseLp = RAPID_KEYS.has(k) ? rnd(1250, 1850) : rnd(4400, 7600);
    flt.frequency.value = Math.max(900, Math.min(sp.distLP, baseLp - Math.max(0, stacked - 1) * 260));
    flt.Q.value = 0.5;
    src.connect(flt);
    nodeOut = flt;
  }
  nodeOut.connect(g);
  // Real-time stereo panning + traveling projectile sweep (left -> right across screen!)
  const panNode = ac.createStereoPanner();
  panNode.pan.setValueAtTime(sp.pan0, ac.currentTime);
  if (sp.pan1 !== null && Math.abs(sp.pan1 - sp.pan0) > 0.04) {
    panNode.pan.linearRampToValueAtTime(sp.pan1, ac.currentTime + sp.dur);
  }
  g.connect(panNode);
  panNode.connect(a.sfxBus);
  if (ICONIC_KEYS.has(k)) {
    const send = ac.createGain(); send.gain.value = 0.24;
    panNode.connect(send); send.connect(a.verbIn);
  }
  src.start(ac.currentTime);
  return true;
};

// School/type-varied tower upgrade cues (dedicated stone+chime tower_upgrade.mp3 + elemental accents!)
sfx.towerUpgrade = (...a) => { energy += 0.2; if (S.sound && allow('towerUpgrade')) { if (!playSample('towerUpgrade', a[0])) defs.thud?.(); } };
sfx.upgrade = (type = 'arrow', pos = null) => {
  if (type === 'frost') sfx.ice?.(pos);
  else if (type === 'spire' || type === 'sanctuary') sfx.charm?.(pos);
  else sfx.towerUpgrade?.(pos);
};
// ---------------- 5-Channel Camera-Driven Spatial Biome Ambience ----------------
// Seamless looping ocean, river, forest, mountain wind, and arcane portal beds that crossfade & pan as camera glides/zooms.
const AMB_KEYS = ['ocean', 'river', 'forest', 'mountain', 'portal'];
const AMB_BASE = { ocean: 0.24, river: 0.26, forest: 0.22, mountain: 0.20, portal: 0.22 };
const ambCh = {};
let ambBooted = false, ambLatest = null;

const bootAmbience = () => {
  if (ambBooted) return;
  ambBooted = true;
  const a = init();
  const ambBus = a.ac.createGain();
  ambBus.gain.value = 0.85;
  ambBus.connect(a.sfxBus);
  a.ambBus = ambBus;
  for (const k of AMB_KEYS) {
    const g = a.ac.createGain(); g.gain.value = 0.0001;
    const p = a.ac.createStereoPanner(); p.pan.value = 0;
    const flt = a.ac.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 6500;
    g.connect(flt); flt.connect(p); p.connect(ambBus);
    ambCh[k] = { g, p, flt, ready: false };
    fetch(`/assets/audio/sfx/amb_${k}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((ab) => (ab ? a.ac.decodeAudioData(ab) : null))
      .then((buf) => {
        if (!buf) return;
        const src = a.ac.createBufferSource();
        src.buffer = buf; src.loop = true;
        src.connect(g);
        src.start(0, Math.random() * Math.max(0.1, buf.duration * 0.6));
        ambCh[k].src = src; ambCh[k].ready = true;
        if (ambLatest) applyAmbience(ambLatest);
      })
      .catch(() => {});
  }
};
const applyAmbience = (mix) => {
  if (!ambBooted || !A) return;
  const t = A.ac.currentTime;
  const on = !!S.sound && !document.hidden;
  // Duck ambience softly during intense combat bursts so weapons & bosses stay punchy
  const combatDuck = Math.max(0.45, 1 - Math.min(0.55, energy * 0.09));
  const zoom = mix?.zoom ?? 24;
  // Zoomed in (<18u) = crisp close detail; zoomed way out (>34u) = softer local river/trees, airier wind/sea
  const nearScale = Math.max(0.28, Math.min(1.15, 1.35 - (zoom - 12) / 36));
  const skyScale = Math.max(0.35, Math.min(1.15, 0.45 + (zoom - 14) / 38));
  for (const k of AMB_KEYS) {
    const ch = ambCh[k]; if (!ch) continue;
    const m = mix?.[k];
    const raw = m ? Math.max(0, Math.min(1, m.g || 0)) : 0;
    const zMul = (k === 'mountain' || k === 'ocean') ? (0.6 + 0.4 * skyScale) : nearScale;
    const targetG = on ? Math.max(0.0001, raw * AMB_BASE[k] * zMul * combatDuck) : 0.0001;
    const targetP = Math.max(-0.75, Math.min(0.75, m?.pan || 0));
    const targetHz = k === 'portal' ? 3200 : (k === 'mountain' || k === 'ocean') ? (3600 + 2800 * nearScale) : (2600 + 4800 * nearScale);
    ch.g.gain.setTargetAtTime(targetG, t, 0.42);
    ch.p.pan.setTargetAtTime(targetP, t, 0.35);
    ch.flt.frequency.setTargetAtTime(targetHz, t, 0.45);
  }
};
sfx.setAmbience = (mix) => {
  ambLatest = mix;
  if (ambBooted) applyAmbience(mix);
};

// Pre-warm all mastered MP3s + seamless biome ambience once the user unlocks audio
const warmAllSamples = () => { for (const k of SAMPLE_KEYS) warmSample(k); bootAmbience(); };
window.addEventListener('pointerdown', warmAllSamples, { once: true });
window.addEventListener('keydown', warmAllSamples, { once: true });

for (const k of Object.keys(defs)) {
  const f = defs[k];
  sfx[k] = (...a) => {
    energy += W[k] ?? 0.05;
    if (S.sound && allow(k)) {
      if (!playSample(k, a[0])) f(...a);
    }
    for (const k of ['chewy_bellow', 'chewy_bark', 'chewy_enrage', 'chewy_whimper']) {
      sfx[k] = (pos) => { if (S.sound && allow(k)) playSample(k, pos); };
    }
  };
}

// ---------------- adaptive music ----------------
const BPM = 100, STEP = 60 / BPM / 4;
// Dm - Bb - F - C: a heroic, folk-orchestral loop. v = string voicing, r = bass root.
const CH = [{ r: 38, v: [53, 57, 62] }, { r: 34, v: [53, 58, 62] }, { r: 41, v: [53, 57, 60] }, { r: 36, v: [52, 55, 60] }];
// an 8-bar theme: [step, midi, length in steps]. Same tune at every intensity so it stays memorable.
const THEME = [
  [[0, 69, 4], [4, 74, 4], [8, 77, 4], [12, 76, 2], [14, 74, 2]], [[0, 74, 6], [6, 72, 2], [8, 70, 4], [12, 74, 4]],
  [[0, 72, 4], [4, 77, 4], [8, 76, 2], [10, 72, 2], [12, 69, 4]], [[0, 67, 4], [4, 72, 4], [8, 74, 6], [14, 76, 2]],
  [[0, 74, 6], [6, 77, 2], [8, 76, 4], [12, 74, 4]], [[0, 74, 4], [4, 77, 4], [8, 77, 6], [14, 74, 2]],
  [[0, 72, 4], [4, 77, 6], [10, 76, 2], [12, 72, 4]], [[0, 76, 4], [4, 74, 2], [6, 72, 2], [8, 74, 8]],
];
const LEVELS = ['Calm', 'Build', 'Combat', 'Boss'];
const STEM_GAIN = {
  mPad: [0.9, 0.85, 0.75, 0.75], mBass: [0, 0.8, 0.9, 1], mDrum: [0, 0.7, 0.9, 1], mArp: [0.8, 0.8, 0.7, 0.6],
  mLead: [0.6, 0.8, 0.9, 0.75], mBrass: [0, 0, 0, 0.9], mChoir: [0, 0, 0, 0.8],
};
let mode = 'off', level = 0, floor = 0, step = 0, nextT = 0, timer = null, lowTicks = 0;
const wantOn = () => mode !== 'off' && S.sound;

// plucked string (Karplus-Strong), rendered once per pitch: warm harp/guitar tone instead of a beep
const plucks = {};
const pluckBuf = (m) => plucks[m] || (plucks[m] = (() => {
  const sr = A.ac.sampleRate, Np = Math.round(sr / mtof(m)), len = Math.floor(sr * 2.4), b = A.ac.createBuffer(1, len, sr), d = b.getChannelData(0);
  let lp = 0; for (let i = 0; i < Np + 1; i++) { lp += (Math.random() * 2 - 1 - lp) * 0.4; d[i] = lp * 1.6; }
  for (let i = Np + 1; i < len; i++) d[i] = (d[i - Np] + d[i - Np - 1]) * 0.5 * 0.9992;
  for (let i = len - 2400; i < len; i++) d[i] *= (len - i) / 2400;
  return b;
})());
const pluck = (m, { at = 0, g = 0.3, bus = 'mArp', verb = 0.4, delay = 0, pan = 0 } = {}) => {
  const a = A, s = a.ac.createBufferSource(), e = a.ac.createGain(); s.buffer = pluckBuf(m); e.gain.value = g;
  s.connect(e); route(a, e, { bus, verb, delay, pan }); s.start(a.ac.currentTime + Math.max(0, at));
};
const strings = (m, at, dur, g, lp, bus = 'mPad') => [-11, 0, 11].forEach((d) => T({ f0: mtof(m), dur, at, w: 'wSaw', g, att: 0.9, hold: 0.6, lp, det: d, vib: 7, bus, verb: 0.55, j: 0 }));
const flute = (m, at, dur, g = 0.1) => {
  T({ f0: mtof(m), dur, at, w: 'wFlute', g, att: 0.07, hold: 0.7, lp: 3400, vib: 9, bus: 'mLead', verb: 0.6, delay: 0.25, j: 0 });
  N({ dur: 0.18, f0: 3000, q: 2, type: 'bandpass', g: g * 0.25, att: 0.05, at, bus: 'mLead', j: 0 });
};
const kick = (at, v = 1) => { T({ f0: 120, f1: 46, dur: 0.3, g: 0.8 * v, bus: 'mDrum', j: 0, at }); N({ dur: 0.03, f0: 1200, f1: 300, g: 0.12 * v, bus: 'mDrum', at, j: 0 }); };
const tom = (at, v = 1) => { T({ f0: 190, f1: 110, dur: 0.22, g: 0.55 * v, bus: 'mDrum', at, verb: 0.4, j: 0 }); N({ dur: 0.1, f0: 1500, f1: 600, q: 1, type: 'bandpass', g: 0.22 * v, bus: 'mDrum', at, j: 0 }); };
const shaker = (at, v = 1) => N({ dur: 0.07, f0: 4800, q: 1.2, type: 'bandpass', g: 0.07 * v, bus: 'mDrum', at, j: 0, pan: rnd(-0.3, 0.3) });
const taiko = (at, v = 1) => { T({ f0: 100, f1: 55, dur: 0.8, g: 0.8 * v, bus: 'mDrum', at, verb: 0.45, j: 0 }); N({ dur: 0.1, f0: 700, f1: 200, g: 0.25 * v, bus: 'mDrum', at, j: 0 }); };

const playStep = (s, t) => {
  const a = A, at = t - a.ac.currentTime + rnd(0, 0.012), bar = Math.floor(s / 16) % 8, st = s % 16, ch = CH[bar % 4], L = level, v = ch.v;
  if (st === 0) {
    const lp = [650 + L * 350, 900 + L * 500];
    for (const n of v) strings(n, at, STEP * 17, 0.05, lp);
    strings(ch.r + 12, at, STEP * 17, 0.06, 500);
    if (L >= 3) for (const n of v) T({ f0: mtof(n + 12), dur: STEP * 17, at, w: 'wChoir', g: 0.06, att: 1, hold: 0.55, lp: 1000, vib: 12, bus: 'mChoir', verb: 0.75, j: 0 });
    if (L >= 3) for (const n of [v[0], v[1], v[2]]) for (const d of [-6, 6]) T({ f0: mtof(n), dur: STEP * 9, at, w: 'wBrass', g: 0.05, att: 0.14, hold: 0.45, det: d, lp: [500, 2100], bus: 'mBrass', verb: 0.5, j: 0 });
  }
  if (L >= 3 && st === 8) for (const n of [v[2], v[2] + 12]) T({ f0: mtof(n), dur: STEP * 3, at, w: 'wBrass', g: 0.06, att: 0.05, lp: [700, 2300], bus: 'mBrass', verb: 0.45, j: 0 });
  // theme: flute alone when calm; strings double it in combat
  for (const [p, n, len] of THEME[bar]) if (p === st) {
    flute(n, at, len * STEP * 0.95 + 0.12, L === 0 ? 0.1 : 0.12);
    if (L >= 2) T({ f0: mtof(n - 12), dur: len * STEP + 0.2, at, w: 'wSaw', g: 0.05, att: 0.08, hold: 0.7, lp: 1500, bus: 'mLead', verb: 0.5, j: 0 });
  }
  // harp arpeggio
  const tones = [v[0] + 12, v[1] + 12, v[2] + 12, v[0] + 24], pat = [0, 1, 2, 3, 2, 1, 2, 1];
  if (st % 2 === 0 && (L > 0 || st % 4 === 0 || st % 8 === 6)) pluck(tones[pat[(st / 2) % 8]], { at, g: 0.2 * (st % 4 === 0 ? 1 : 0.7), delay: 0.3, verb: 0.45 });
  // bass + string ostinato
  if (L >= 1 && [0, 8, 10].includes(st)) pluck(ch.r + 12, { at, g: 0.55, bus: 'mBass', verb: 0.2 });
  if (L >= 2 && st % 2 === 0) { pluck(ch.r + (st % 4 === 2 ? 24 : 12), { at, g: 0.4, bus: 'mBass', verb: 0.15 }); T({ f0: mtof(v[st % 8 < 4 ? 0 : 2]), dur: 0.14, at, w: 'wSaw', g: 0.035, att: 0.01, lp: 1500, bus: 'mPad', verb: 0.3, j: 0 }); }
  if (L >= 1 && st === 0) T({ f0: mtof(ch.r), dur: STEP * 8, at, g: 0.3, att: 0.05, hold: 0.6, bus: 'mBass', j: 0 });
  // drums
  if (L === 1) { if (st === 0 || st === 8) taiko(at, 0.5); }
  if (L >= 2) {
    if (st === 0 || st === 8 || (L === 3 && st === 10)) kick(at, 1);
    if (st === 4 || st === 12) tom(at, 1);
    if (st % 2 === 0) shaker(at, st % 4 === 2 ? 1 : 0.6);
    if (L === 3 && [0, 6, 10, 14].includes(st)) taiko(at, st === 0 ? 1 : 0.6);
  }
};

const applyLevel = (L) => {
  const prev = level; level = L; if (!A) return;
  const now = A.ac.currentTime;
  for (const k of STEMS) A[k].gain.setTargetAtTime(STEM_GAIN[k][L], now, 0.7);
  if (L > prev && S.sound) { if (L === 3) { T({ f0: 100, f1: 50, dur: 0.9, g: 0.7, bus: 'mDrum', verb: 0.4, drive: 1.4 }); sfx.rise(); } }
  paint();
};
const schedule = () => {
  if (!A) return; const ac = A.ac, now = ac.currentTime;
  if (!wantOn()) { nextT = now + 0.05; return; }
  if (nextT < now) nextT = now + 0.05;
  const ahead = document.hidden ? 1.5 : 0.35;
  while (nextT < now + ahead) { playStep(step, nextT); step = (step + 1) % 128; nextT += STEP; }
};
const control = () => {
  if (!A) return; const now = A.ac.currentTime;
  A.musBus.gain.setTargetAtTime(wantOn() ? 0.55 : 0, now, 0.35);
  energy *= Math.exp(-0.25 / 4);
  if (mode === 'auto') {
    const raw = Math.max(floor, energy < 1.2 ? 0 : energy < 3.5 ? 1 : energy < 7 ? 2 : 3);
    if (raw > level) { applyLevel(raw); lowTicks = 0; } else if (raw < level) { if (++lowTicks > 12) { applyLevel(level - 1); lowTicks = 0; } } else lowTicks = 0;
  }
};

const MODES = ['off', 'auto', 'calm', 'build', 'combat', 'boss'];
let btn = null;
const paint = () => {
  if (!btn) return;
  btn.textContent = mode === 'off' ? '🎵 Music off' : mode === 'auto' ? '🎵 Auto · ' + LEVELS[level] : '🎵 ' + LEVELS[level] + ' (locked)';
  btn.classList.toggle('off', mode === 'off');
};
export const music = {
  get mode() { return mode; }, get level() { return level; }, get energy() { return energy; },
  setMode(m) {
    mode = m; init();
    if (m === 'off') { A.musBus.gain.setTargetAtTime(0, A.ac.currentTime, 0.3); paint(); return; }
    if (!timer) { timer = setInterval(schedule, 40); setInterval(control, 250); }
    if (m === 'auto') { energy = 0; lowTicks = 0; applyLevel(floor); } else applyLevel(LEVELS.map((x) => x.toLowerCase()).indexOf(m));
    control(); paint();
  },
  cycle() { this.setMode(MODES[(MODES.indexOf(mode) + 1) % MODES.length]); },
  stats() {
    if (!A) return null; const d = new Float32Array(2048); A.an.getFloatTimeDomainData(d);
    let pk = 0, sq = 0; for (const v of d) { pk = Math.max(pk, Math.abs(v)); sq += v * v; }
    return { peak: +pk.toFixed(3), rmsDb: +(20 * Math.log10(Math.sqrt(sq / d.length) + 1e-9)).toFixed(1), level, mode, energy: +energy.toFixed(2), state: A.ac.state };
  },
};
const FLOORS = { boss: 1, horde: 1 };
export const sceneMusic = (id) => { floor = FLOORS[id] ?? 0; if (mode === 'auto' && floor > level) applyLevel(floor); };

const mount = () => {
  const snd = document.querySelector('#snd'); if (!snd || btn) return;
  btn = document.createElement('button'); btn.className = 'pill off'; btn.id = 'mus'; btn.title = 'Adaptive battle music. Auto follows the action on screen.';
  btn.onclick = () => music.cycle(); snd.after(btn); paint();
};
// the lab's Music button now belongs to the song player (fx-bgm.js); the synth layers stay reachable via window.fxAudio.music
window.fxAudio = { music, sfx };
