// Sync rules for remote entities (other heroes and mobs on a guest's screen).
// Pure functions with no DOM or three.js, so they can be unit-tested in Node (see netcode.test.mjs).

// Remote things are drawn slightly behind the newest snapshot, so motion glides between two real samples
// instead of chasing the latest packet (that chase is what looks like rubber-banding). Own hero is predicted, never delayed.
// Snapshots run at 60 Hz on dedicated LAN and 20 Hz on Internet.
export const NET_DELAY_LAN = 55;
export const NET_DELAY_MAX = 130;
export const NET_DELAY = NET_DELAY_LAN;
// A jump bigger than this (world units) is a teleport or a respawn: snap, don't glide across the island.
export const NET_TELEPORT = 6;

// Choose a smoothing buffer for the current round-trip ping: tight on LAN (~55 ms), wider on jittery remote links (up to 130 ms).
export const interpDelay = (pingMs = 0) => Math.max(NET_DELAY_LAN, Math.min(NET_DELAY_MAX, Math.round(52 + Math.max(0, Number(pingMs) || 0) * 0.75)));

// Enough history to bracket even the maximum 130 ms delay at 60 snapshots/s plus jitter.
const SLOTS = 16, MASK = SLOTS - 1;
export const pushNet = (o, x, z, ry, now, snap = false) => {
  const buf = o.netSamples ??= new Float64Array(SLOTS * 3);
  if (snap || o.tx === undefined || Math.hypot(x - o.tx, z - o.tz) > NET_TELEPORT) {
    o.netSlot = 0; o.netCount = 1;
  } else if (now !== buf[o.netSlot * 3]) {
    o.netSlot = (o.netSlot + 1) & MASK;
    o.netCount = Math.min(SLOTS, o.netCount + 1);
  }
  const i = o.netSlot * 3;
  buf[i] = now; buf[i + 1] = o.tx = x; buf[i + 2] = o.tz = z; o.try = ry;
  return o;
};

// Position to draw at `now`: interpolated between the two samples that bracket now - delay, held at the newest one when late.
export const samplePos = (o, now, delay = NET_DELAY, out = [0, 0]) => {
  const t = now - delay, buf = o.netSamples;
  let slot = o.netSlot, i = slot * 3;
  if (t < buf[i]) for (let n = 1; n < o.netCount; n++) {
    slot = (slot - 1) & MASK;
    const j = slot * 3;
    if (buf[j] <= t) {
      const k = (t - buf[j]) / (buf[i] - buf[j]);
      out[0] = buf[j + 1] + (buf[i + 1] - buf[j + 1]) * k;
      out[1] = buf[j + 2] + (buf[i + 2] - buf[j + 2]) * k;
      return out;
    }
    i = j;
  }
  out[0] = buf[i + 1]; out[1] = buf[i + 2];
  return out;
};

// A delta snapshot only means something on top of the keyframe it was built from.
// Anything else (after a reconnect, or before the first keyframe) would copy changes onto state we don't have: ghosts and tearing.
export const deltaUsable = (decoded, appliedKey) => decoded.full || decoded.keySeq === appliedKey;

// Own-hero client reconciliation: ignores tiny in-flight movement lead (so movement feels instant at any ping),
// gently blends moderate drift (e.g., server-side knockback or wall block), and snaps only on large teleports.
export const reconcilePos = (lx, lz, sx, sz, pingMs = 0) => {
  const d = Math.hypot(sx - lx, sz - lz);
  const slack = Math.max(1.8, 1.2 + Math.max(0, Number(pingMs) || 0) * 0.016);
  if (d <= slack) return null;
  if (d > NET_TELEPORT) return { x: sx, z: sz, snap: true };
  const k = 0.25;
  return { x: lx + (sx - lx) * k, z: lz + (sz - lz) * k, snap: false };
};

