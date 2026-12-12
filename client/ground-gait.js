import { NET_TELEPORT } from './fx-netsync.js';

// Median planted-toe travel per second in the shipped rigs, before model/world scaling.
const MEDIUM = { Running_A: 3.23, Walking_A: 0.72, Walking_Backwards: 0.78, Running_Strafe_Left: 3.39, Running_Strafe_Right: 3.42 };
const LARGE = { Running_A: 3.36, Walking_A: 2.50 };

export function groundSpeed(dx, dz, dt) {
  const d2 = dx * dx + dz * dz;
  return dt > 0 && d2 > (0.08 * dt) ** 2 && d2 <= NET_TELEPORT ** 2 ? Math.sqrt(d2) / dt : 0;
}

export function gaitRate(clip, speed, scale, large = false) {
  return speed / ((large ? LARGE : MEDIUM)[clip] * scale);
}

export function heroGait(h, dx, dz, speed, resting = 'Idle_A') {
  const c = h.c, scale = c.gaitScale * c.wrap.scale.x;
  let clip = resting, rate = 1;
  if (speed) {
    const angle = Math.atan2(dx, dz) - c.wrap.rotation.y;
    const forward = Math.cos(angle), walk = speed < (c.large ? 2.5 : 1.25) * scale;
    clip = walk ? 'Walking_A' : 'Running_A';
    if (forward < -0.65) {
      if (walk && !c.large) clip = 'Walking_Backwards';
      else speed = -speed; // Backpedal at running speed without fast-forwarding a short walking stride.
    } else if (forward < 0.65 && !c.large) clip = Math.sin(angle) > 0 ? 'Running_Strafe_Left' : 'Running_Strafe_Right';
    rate = gaitRate(clip, speed, scale, c.large);
  }
  if (clip !== h.was) { h.was = clip; c.play(clip, { speed: rate }); }
  else if (speed) c.setPlaySpeed(rate);
}
