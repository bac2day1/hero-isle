// Both authorities lock the target position at the tell, never at impact.
export const WOOKAR = {
  id: 'wookar', name: 'Wookar the Bow-Beast', tag: 'BEASTLORD',
  file: 'Chewy_MiniBoss.glb', weapon: 'bowcaster.glb', col: 0xff9348,
};
export const WOOKAR_SEAT = 1; // reserved mob ID in the dedicated simulation
export const FAN_ANGLES = [-0.36, -0.18, 0, 0.18, 0.36];
export const BOLT_SPEED = 22, BOLT_RANGE = 15, KEG_RADIUS = 3.2;
const moves = ['fan', 'keg', 'fan', 'rush'];
const wind = { fan: 0.8, keg: 1.65, rush: 1.05 };

// Returns false outside attack range so normal lair pursuit can take over.
export function stepWookar(m, dt, target, players, posOf, move, hurt, cue) {
  const kit = m.kit ||= { next: 0, cd: 0.65, fury: false, cast: null };
  if (!kit.fury && m.hp <= m.max * 0.5) { kit.fury = true; cue('fury', m); }
  let c = kit.cast;
  if (!c) {
    if (!target || Math.hypot(target.x - m.x, target.z - m.z) > 13) return false;
    m.ry = Math.atan2(target.x - m.x, target.z - m.z);
    if ((kit.cd -= dt) > 0) return true;
    const kind = moves[kit.next++ % moves.length];
    c = kit.cast = { kind, x: m.x, z: m.z, tx: target.x, tz: target.z, a: m.ry, t: 0, hit: new Set() };
    cue(kind, c);
  }
  const prev = c.t; c.t += dt;
  const elapsed = c.t - wind[c.kind];
  if (elapsed < 0) return true;
  if (prev < wind[c.kind]) cue(c.kind + 'Fire', c);
  const hit = (p, damage) => { if (!c.hit.has(p)) { c.hit.add(p); hurt(p, damage); } };
  const ox = m.x, oz = m.z, activeDt = Math.min(elapsed, dt);
  if (c.kind === 'rush') move(Math.sin(c.a), Math.cos(c.a), Math.min(activeDt, Math.max(0, 0.65 - (elapsed - activeDt))) * 15);
  for (const p of players) {
    if (p.H.dead || p.extracted || c.hit.has(p)) continue;
    const v = posOf(p); if (!v) continue;
    if (c.kind === 'keg') {
      if (Math.hypot(v.x - c.tx, v.z - c.tz) <= KEG_RADIUS) hit(p, 40);
    } else if (c.kind === 'rush') {
      const dx = m.x - ox, dz = m.z - oz, k = Math.max(0, Math.min(1, ((v.x - ox) * dx + (v.z - oz) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(v.x - ox - dx * k, v.z - oz - dz * k) <= 1.45) hit(p, 36);
    } else {
      const dx = v.x - c.x, dz = v.z - c.z;
      for (const offset of FAN_ANGLES) {
        const sx = Math.sin(c.a + offset), sz = Math.cos(c.a + offset), along = dx * sx + dz * sz;
        if (along >= Math.max(0, (elapsed - dt) * BOLT_SPEED) - 0.42 && along <= Math.min(BOLT_RANGE, elapsed * BOLT_SPEED) + 0.42 && Math.abs(dx * sz - dz * sx) <= 0.42) { hit(p, 22); break; }
      }
    }
  }
  if (elapsed >= (c.kind === 'fan' ? BOLT_RANGE / BOLT_SPEED : c.kind === 'rush' ? 0.65 : 0)) {
    kit.cast = null; kit.cd = kit.fury ? 0.75 : 1.55;
  }
  return true;
}
