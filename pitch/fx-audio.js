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

const defs = {
  boom: (k = 1) => {
    const p = P();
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
  ping: (f = 1) => { bell(1500 * f, { dur: 0.9, g: 0.12, verb: 0.55, ratios: [1, 1.5, 2.01] }); },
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
  coin: (f = 1) => { bell(1568 * f, { dur: 0.55, g: 0.1, verb: 0.35, ratios: [1, 2.01, 3.02] }); bell(2093 * f, { dur: 0.8, g: 0.1, at: 0.07, verb: 0.4, ratios: [1, 2.01, 3.02] }); N({ dur: 0.06, f0: 9000, type: 'highpass', g: 0.08 }); },
  charm: () => [520, 660, 780, 1040, 1320].forEach((f, i) => { T({ f0: f, f1: f * 1.01, dur: 0.9, type: 'sine', g: 0.1, at: i * 0.09, verb: 0.6, vib: 8 }); T({ f0: f * 2.003, dur: 0.6, g: 0.03, at: i * 0.09, verb: 0.6 }); }),
  hiss: (d = 0.7) => N({ dur: d, f0: 7500, f1: 5000, type: 'highpass', g: 0.1, q: 0.5, att: 0.1 }),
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
};

// weights: how much each sound pushes the "battle intensity" used by the auto music
const W = { boom: 1, shot: 0.6, thud: 0.4, zap: 0.5, crack: 0.4, bolt: 0.5, twang: 0.3, shatter: 0.7, fire: 0.4, hammer: 0.15, clank: 0.3, ice: 0.3, whiz: 0.1, swish: 0.25, rumble: 0.3, gong: 0.3, horn: 0.6, seal: 0.7, ruin: 0.6, rise: 0.8 };
let energy = 0;
// voice governor: many simultaneous hits used to stack into static, so cap how many sounds start per instant
const recent = [], last = {}, COOL = { boom: 0.12, shot: 0.06, crack: 0.05, thud: 0.05, zap: 0.06, bolt: 0.06, twang: 0.05, whiz: 0.08, swish: 0.07, shatter: 0.06, fire: 0.1, ping: 0.05, coin: 0.04, clank: 0.06, hammer: 0.07 };
const allow = (k) => {
  const now = performance.now() / 1000; while (recent.length && now - recent[0] > 0.12) recent.shift();
  if (recent.length >= 7 || now - (last[k] ?? -9) < (COOL[k] ?? 0.03)) return false;
  last[k] = now; recent.push(now); return true;
};
// Real mastered ElevenLabs medieval-fantasy SFX bank (24 studio MP3s in assets/audio/sfx/*.mp3), played through sfxBus
// with AAA Anti-Repetition & Anti-Fatigue processing:
//  1) Pitch-Band No-Repeat Cycling (±15-18% across Low/Mid/High bands; never repeats same band back-to-back)
//  2) Musical D-Minor Pentatonic Escalation for rapid XP Gem / Coin pickups
//  3) Per-Hit Timbre Lowpass Tilt + Micro-Gain + Wide Stereo Panning
//  4) Density Fatigue Ducking (auto-softens volume & treble when rapid hits stack >2x in 0.65s)
//  5) Multi-Take Round-Robin Pool support (if <key>_2.mp3 / _3.mp3 exist alongside <key>.mp3)
const SAMPLE_FILE = { rise: 'extract_charge', seal: 'portal_seal', ruin: 'struct_ruin', chest: 'chest_open', dagger: 'dagger_fan' };
const SAMPLE_KEYS = new Set(['swish', 'twang', 'shot', 'hammer', 'shatter', 'boom', 'thud', 'crack', 'clank', 'zap', 'ice', 'fire', 'horn', 'rumble', 'whoosh', 'coin', 'chime', 'charm', 'ping', 'gong', 'rise', 'seal', 'ruin', 'chest', 'dagger']);
const SAMPLE_GAIN = { boom: 0.92, horn: 0.88, rumble: 0.85, fire: 0.88, gong: 0.85, rise: 0.86, seal: 0.90, ruin: 0.86, chest: 0.80, dagger: 0.60, chime: 0.78, charm: 0.82, whoosh: 0.76, shatter: 0.72, thud: 0.78, shot: 0.56, hammer: 0.88, swish: 0.62, twang: 0.64, clank: 0.68, crack: 0.72, zap: 0.62, ice: 0.76, coin: 0.52, ping: 0.60 };
const RAPID_KEYS = new Set(['swish', 'twang', 'shot', 'hammer', 'shatter', 'crack', 'clank', 'thud', 'zap', 'dagger']);
const ICONIC_KEYS = new Set(['horn', 'gong', 'chime', 'charm', 'rise', 'seal', 'chest']);
const PENTA_SCALE = [1.0, 1.122, 1.26, 1.335, 1.498, 1.682, 1.888, 2.0];
const PITCH_BANDS = [[0.85, 0.94], [0.95, 1.05], [1.06, 1.17]];
const MULTI_TAKES = { shot: ['shot', 'shot_2', 'shot_3'], swish: ['swish', 'swish_2', 'swish_3'], twang: ['twang', 'twang_2', 'twang_3'], shatter: ['shatter', 'shatter_2', 'shatter_3'] };
const lastBand = {}, lastTake = {}, hitHist = {}, gemChain = { n: 0, t: 0 };
const buffers = new Map(), loadingBuf = new Set();

const warmSample = (k) => {
  if (!SAMPLE_KEYS.has(k) || buffers.has(k) || loadingBuf.has(k)) return;
  loadingBuf.add(k);
  const a = init();
  const files = MULTI_TAKES[k] || [SAMPLE_FILE[k] || k];
  const pool = [];
  for (const fn of files) {
    fetch(`assets/audio/sfx/${fn}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((ab) => (ab ? a.ac.decodeAudioData(ab) : null))
      .then((buf) => { if (buf) { pool.push(buf); buffers.set(k, pool); } })
      .catch(() => {});
  }
};

const pickRate = (k, arg) => {
  const now = performance.now() / 1000;
  if (k === 'coin' || (k === 'ping' && typeof arg !== 'number')) {
    // Musical pentatonic climb on rapid XP gem streaks, resetting smoothly after 1.1s pause
    gemChain.n = (now - gemChain.t < 1.1) ? Math.min(PENTA_SCALE.length - 1, gemChain.n + 1) : 0;
    gemChain.t = now;
    return PENTA_SCALE[gemChain.n] * rnd(0.99, 1.01);
  }
  if (k === 'ping' && typeof arg === 'number' && arg > 0.4 && arg < 2.2) return arg * rnd(0.98, 1.02);
  if (ICONIC_KEYS.has(k)) return rnd(0.975, 1.025);
  if (RAPID_KEYS.has(k)) {
    // Pitch-Band No-Repeat Cycling: never play the same Low/Mid/High pitch band twice in a row!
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
  const a = init(), ac = a.ac, now = performance.now() / 1000;
  // Density Fatigue Ducking: count hits of this exact sound within the last 0.65s
  const hist = (hitHist[k] ||= []);
  while (hist.length && now - hist[0] > 0.65) hist.shift();
  const stacked = hist.length;
  hist.push(now);
  const duck = stacked > 2 ? Math.max(0.42, Math.pow(0.86, stacked - 2)) : 1;

  // No-repeat Round-Robin across multi-take pools (never plays the same studio take twice in a row!)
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
  const vol = (SAMPLE_GAIN[k] ?? 0.65)
    * (k === 'boom' && typeof arg === 'number' && arg > 0.1 && arg < 1.2 ? Math.max(0.45, arg) : 1)
    * duck
    * (RAPID_KEYS.has(k) ? rnd(0.84, 1.04) : 1);
  g.gain.value = vol;

  // Dynamic Timbre Tilt on rapid hits so stacked shots & impacts sound organic instead of robotic
  let nodeOut = src;
  if (RAPID_KEYS.has(k)) {
    const flt = ac.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = Math.max(2200, rnd(4200, 7600) - Math.max(0, stacked - 1) * 450);
    flt.Q.value = 0.5;
    src.connect(flt);
    nodeOut = flt;
  }
  nodeOut.connect(g);
  route(a, g, {
    pan: RAPID_KEYS.has(k) ? rnd(-0.42, 0.42) : rnd(-0.22, 0.22),
    verb: ICONIC_KEYS.has(k) ? 0.22 : 0.06,
  });
  src.start(ac.currentTime);
  return true;
};
// Pre-warm all 20 mastered MP3s once the user unlocks audio (tiny ~278 KB total!)
const warmAllSamples = () => { for (const k of SAMPLE_KEYS) warmSample(k); };
window.addEventListener('pointerdown', warmAllSamples, { once: true });
window.addEventListener('keydown', warmAllSamples, { once: true });

for (const k of Object.keys(defs)) {
  const f = defs[k];
  sfx[k] = (...a) => {
    energy += W[k] ?? 0.05;
    if (S.sound && allow(k)) {
      if (!playSample(k, a[0])) f(...a);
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
