// Sync rules for remote entities (other heroes and mobs on a guest's screen).
// Pure functions with no DOM or three.js, so they can be unit-tested in Node (see netcode.test.mjs).

// Remote things are drawn slightly behind the newest snapshot, so motion glides between two real samples
// instead of chasing the latest packet (that chase is what looks like rubber-banding). Own hero is predicted, never delayed.
// Snapshots run at 20 Hz (50 ms apart): on LAN a ~55 ms buffer gives smooth, ultra-snappy motion; on higher ping it widens automatically.
export const NET_DELAY_LAN = 55;
export const NET_DELAY_MAX = 130;
export const NET_DELAY = NET_DELAY_LAN;
// A jump bigger than this (world units) is a teleport or a respawn: snap, don't glide across the island.
export const NET_TELEPORT = 6;

// Choose a smoothing buffer for the current round-trip ping: tight on LAN (~55 ms), wider on jittery remote links (up to 130 ms).
export const interpDelay = (pingMs = 0) => Math.max(NET_DELAY_LAN, Math.min(NET_DELAY_MAX, Math.round(52 + Math.max(0, Number(pingMs) || 0) * 0.75)));

// Record a new sample for an entity. `snap` forces an immediate jump (first sample, epoch change, teleport).
export const pushNet = (o, x, z, ry, now, snap = false) => {
  if (snap || o.tx === undefined || Math.hypot(x - o.tx, z - o.tz) > NET_TELEPORT) {
    o.px = o.tx = x; o.pz = o.tz = z; o.pt = o.rt = now;
  } else {
    o.px = o.tx; o.pz = o.tz; o.pt = o.rt;
    o.tx = x; o.tz = z; o.rt = now;
  }
  o.try = ry;
  return o;
};

// Position to draw at `now`: interpolated between the two samples that bracket now - delay, held at the newest one when late.
export const samplePos = (o, now, delay = NET_DELAY) => {
  const k = Math.min(1, Math.max(0, (now - delay - o.pt) / Math.max(1, o.rt - o.pt)));
  return [o.px + (o.tx - o.px) * k, o.pz + (o.tz - o.pz) * k];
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

