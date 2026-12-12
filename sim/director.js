// Live director knobs + the opening spawn ramp. Shared by the browser sim (Solo / relay host) and the dedicated Node server.
// Zero Three.js, zero DOM. TUNE is a module singleton: the host's Tuning panel edits it in the browser, and the dedicated
// server keeps its own copy per room (applied via setTune on a host-only 'tune' message).

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

// Every knob: [default, min, max]. Booleans use [default].
export const TUNE_SPEC = {
  paused:    [false],          // hold ALL enemy spawning (waves, trickle, events, extraction, death march) and freeze the wave timer
  spawnMul:  [1, 0, 3],        // enemy spawn volume (count, stream rate, crowd cap)
  rampSec:   [300, 0, 600],    // seconds to ease from a trickle to full spawn power (0 = no ramp)
  mobHp:     [1, 0.1, 4],      // enemy health
  mobDmg:    [1, 0, 4],        // enemy damage to heroes & buildings
  mobSpeed:  [1, 0.3, 2],      // enemy move speed
  heroDmg:   [1, 0.1, 5],      // hero damage dealt
  heroCd:    [1, 0.2, 3],      // hero ability cooldown length (lower = faster)
  xpMul:     [1, 0, 5],        // team XP gained
  gatherMul: [1, 0.5, 5],      // resources per harvest
  buildMul:  [1, 0.25, 6],     // construction speed
  godMode:   [false],          // heroes take no damage
};
export const TUNE_DEFAULTS = Object.fromEntries(Object.entries(TUNE_SPEC).map(([k, v]) => [k, v[0]]));
export const TUNE = { ...TUNE_DEFAULTS };

// Validated, clamped merge. Unknown keys and bad values are ignored (safe for untrusted network input). Returns the changed keys.
export const sanitizeTune = (patch, into = {}) => {
  if (!patch || typeof patch !== 'object') return into;
  for (const [k, spec] of Object.entries(TUNE_SPEC)) {
    if (!Object.hasOwn(patch, k)) continue;
    const v = patch[k];
    if (typeof spec[0] === 'boolean') { if (typeof v === 'boolean') into[k] = v; }
    else if (typeof v === 'number' && Number.isFinite(v)) into[k] = clamp(v, spec[1], spec[2]);
  }
  return into;
};
export const setTune = (patch, target = TUNE) => { const clean = sanitizeTune(patch); Object.assign(target, clean); return Object.keys(clean); };
export const resetTune = (target = TUNE) => { Object.assign(target, TUNE_DEFAULTS); return target; };
export const tuneDiff = (t = TUNE) => Object.fromEntries(Object.entries(t).filter(([k, v]) => v !== TUNE_DEFAULTS[k]));

// Opening ramp: a light trickle while the squad sets up, easing to full power over rampSec (5 min by default on the R40 island).
// Quick 3-minute runs (len <= 300s) squeeze the ramp into the first 60s so the short mode still peaks.
export const RAMP_FLOOR = 0.16;
export const rampSecFor = (len, t = TUNE) => (len <= 300 ? Math.min(60, t.rampSec) : t.rampSec);
// Keep the opening and the horde size intact. Soften hits as the director reaches full strength.
export const enemyHitScale = (difficulty, runT, len, t = TUNE) => {
  const ramp = rampSecFor(len, t);
  const relief = difficulty.id === 'nightmare' ? 0 : ramp > 0 ? clamp(2 * runT / ramp - 1) : 1;
  return difficulty.dmg * (1 - 0.08 * relief);
};
export const rampMul = (runT, len, t = TUNE) => {
  const T = rampSecFor(len, t);
  if (!(T > 0)) return 1;
  const k = clamp(runT / T);
  return RAMP_FLOOR + (1 - RAMP_FLOOR) * Math.pow(k, 1.7);
};
// Combined spawn-volume multiplier for the normal director (excludes pause, which callers check separately).
export const spawnVolume = (runT, len, t = TUNE) => rampMul(runT, len, t) * t.spawnMul;
// Waves ride a softer ramp than the trickle (sqrt): wave 1 at 1:00 is a real, readable spike, not a handful of stragglers.
export const waveVolume = (runT, len, t = TUNE) => Math.sqrt(rampMul(runT, len, t)) * t.spawnMul;
