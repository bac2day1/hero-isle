export const SEAL_SECONDS = 12, SEAL_REACH = 6;
const GUARDS = ['warrior', 'rogue', 'mage'];
export const startChannel = (x, z) => ({ x, z, t: 0, pulses: 0 });
// Allow for rounded LAN positions, not walking around inside the portal radius.
export const brokeChannel = (s, x, z) => Math.hypot(x - s.x, z - s.z) > 0.12;
export function advanceChannel(s, dt, team, spawn) {
  s.t = Math.min(SEAL_SECONDS, s.t + dt);
  while (s.pulses < SEAL_SECONDS && s.t >= s.pulses + 0.5) {
    const beat = s.pulses++;
    if (beat === 6) spawn('warlord');
    for (let i = 0; i < 3 + team; i++) spawn(GUARDS[(i + beat) % GUARDS.length]);
  }
  return s.t >= SEAL_SECONDS;
}
