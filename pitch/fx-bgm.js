// Background songs: plays the four tracks in order, overlapping the end of one with the start of the next (no gap).
// Own volume (kept soft) and on/off, both remembered. The lab's Sound button mutes it too.
import { S } from './fx-core.js';

const DIR = './assets/music/';
const TRACKS = [
  'Race to The Rhythm of Our Hearts (Original) - 1.mp3',
  'A Struggle Shared Together (Original) - 2.mp3',
  'Joyful Dance of Newfound Hope (Original) - 3.mp3',
  'Brave Adventures in The Great Unknown (Original) - 4.mp3',
];
const XFADE = 8, FADE_IN = 2, MAX = 0.85; // seconds of overlap, first fade-in, loudest the slider can reach
const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

let on = store('bgmOn', true), vol = store('bgmVol', 0.45), idx = -1, started = false;
let live = []; // songs currently audible: { el, g (0..1 fade), dir (+1 in, -1 out), next (already queued the following song) }
let last = performance.now();
const title = (f) => f.replace(/ \(Original\) - \d+\.mp3$/, '');
// Music has its own independent on/off switch and volume curve (muting SFX no longer kills music)
const level = () => (on ? Math.pow(vol, 1.35) * MAX : 0);

const launch = (fadeSecs) => {
  idx = (idx + 1) % TRACKS.length;
  const el = new Audio(encodeURI(DIR + TRACKS[idx])); el.preload = 'auto';
  const s = { el, g: 0, dir: 1, secs: fadeSecs, next: false, name: title(TRACKS[idx]) };
  el.volume = 0; live.push(s);
  el.play().catch(() => { live = live.filter((x) => x !== s); idx = (idx + TRACKS.length - 1) % TRACKS.length; started = false; });
  el.onended = () => { if (!s.next) { s.next = true; launch(XFADE); } s.dir = -1; };
  paint();
};
const fadeOut = (s) => { s.dir = -1; s.secs = XFADE / 2; };

const tick = () => {
  const now = performance.now(), dt = Math.min(0.5, (now - last) / 1000); last = now;
  const L = level();
  for (const s of live) {
    s.g = Math.max(0, Math.min(1, s.g + s.dir * dt / s.secs));
    s.el.volume = Math.sin(s.g * Math.PI / 2) * L; // equal-power curve keeps the blend even
    const d = s.el.duration;
    if (s.dir > 0 && !s.next && Number.isFinite(d) && d > 0 && d - s.el.currentTime <= XFADE) { s.next = true; launch(XFADE); s.dir = -1; s.secs = XFADE; }
  }
  for (const s of live) if (s.dir < 0 && s.g <= 0) { s.el.pause(); s.el.removeAttribute('src'); s.el.load(); }
  live = live.filter((s) => !(s.dir < 0 && s.g <= 0));
};
setInterval(tick, 100);

const start = () => { if (started || !on) return; started = true; launch(FADE_IN); };
const stop = () => { for (const s of live) fadeOut(s); started = false; idx = Math.max(-1, idx - 1); };
// Try starting right away (works when browser allows autoplay); also unlock on first click, key, or scroll
setTimeout(() => start(), 300);
for (const ev of ['pointerdown', 'keydown', 'click', 'wheel']) addEventListener(ev, () => start(), { once: false, passive: true });

let btn = null, rng = null, lab = null, pct = null;
function paint() {
  if (!btn) return;
  btn.textContent = on ? '🎵 Music on' : '🎵 Music off'; btn.classList.toggle('off', !on);
  if (lab) lab.textContent = on && idx >= 0 ? '♪ ' + title(TRACKS[idx]) : 'Music is off';
  if (pct) pct.textContent = Math.round(vol * 100) + '%';
}
// the same switch and volume the lab's music button uses, for the settings panel
export const bgm = {
  get on() { return on; }, get vol() { return vol; },
  toggle() { on = !on; save('bgmOn', on); if (on) start(); else stop(); paint(); },
  setVol(v) { vol = v; save('bgmVol', vol); paint(); },
};
const mount = () => {
  const snd = document.querySelector('#snd'); if (!snd || btn) return;
  btn = document.createElement('button'); btn.className = 'pill'; btn.id = 'mus'; btn.title = 'Background songs on / off';
  btn.onclick = () => { on = !on; save('bgmOn', on); if (on) start(); else stop(); paint(); };
  snd.after(btn);
  const row = document.createElement('div'); row.className = 'mvol';
  row.innerHTML = '<label for="mvol">🎚 Music volume <b id="mvolp"></b></label><input id="mvol" type="range" min="0" max="100" step="1"><div id="mnow"></div>';
  btn.parentElement.append(row);
  rng = row.querySelector('#mvol'); lab = row.querySelector('#mnow'); pct = row.querySelector('#mvolp');
  rng.value = Math.round(vol * 100);
  rng.oninput = () => { vol = rng.value / 100; save('bgmVol', vol); paint(); };
  paint();
};
mount();
window.fxBgm = { jump(left) { const s = live.find((x) => x.dir > 0); if (s) s.el.currentTime = Math.max(0, s.el.duration - left); }, get on() { return on; }, get vol() { return vol; }, get playing() { return live.map((s) => ({ t: s.name, g: +s.g.toFixed(2), vol: +s.el.volume.toFixed(3), at: +s.el.currentTime.toFixed(1), len: s.el.duration })); } };
