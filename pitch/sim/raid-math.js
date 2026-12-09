// Pure, zero-DOM Raid Boss geometry & scaling helpers for The Obsidian Colossus (4-phase WoW-style encounter).
// Shared by fx-raid-boss.js (browser 3D) and sim.test.mjs (automated unit tests).
import { dist } from './combat-rules.js';

// Scaled so a coordinated squad fight lasts ~3.5-4.5 thrilling minutes across Solo (1x) through 8x!
export const raidBossHpFor = (teamSize = 4, teamLvl = 18) => {
  const n = Math.max(1, Math.min(8, teamSize | 0));
  const lv = Math.max(10, Math.min(20, teamLvl | 0));
  // Matches endgame hero DPS (basic + Q/E/R + perks/crits) * effective active raid squad (~70% uptime across mechanics) * ~225s target fight
  const perHeroEstDps = 44 * Math.pow(1.115, lv - 1) * 1.65;
  const effRaiders = n === 1 ? 1.0 : Math.pow(n, 0.94);
  return Math.round(perHeroEstDps * effRaiders * 0.70 * 225);
};

// Returns true if hero (hx, hz) is safely shielded behind at least one standing Obsidian Pillar from boss (bx, bz)
export const isBehindPillar = (bx, bz, hx, hz, pillars = []) => {
  const vx = hx - bx, vz = hz - bz;
  const hDist = Math.hypot(vx, vz);
  if (hDist < 1.2) return false;
  const ux = vx / hDist, uz = vz / hDist;
  for (const p of pillars) {
    if (!p || p.dead) continue;
    const px = p.x - bx, pz = p.z - bz;
    const proj = px * ux + pz * uz;
    if (proj <= 0.5 || proj >= hDist - 0.15) continue;
    const perp = Math.abs(px * (-uz) + pz * ux);
    // Shadow widens slightly behind the pillar so hiding feels fair and intuitive
    const coverRad = (p.r || 1.15) + 0.45 + (hDist - proj) * 0.08;
    if (perp <= coverRad) return true;
  }
  return false;
};

// Computes the exact safe hide coordinate behind a pillar opposite the boss (used by smart AI teammates during Cataclysm)
export const hideSpotBehindPillar = (bx, bz, p) => {
  const dx = p.x - bx, dz = p.z - bz;
  const l = Math.hypot(dx, dz) || 1;
  return { x: p.x + (dx / l) * ((p.r || 1.15) + 1.35), z: p.z + (dz / l) * ((p.r || 1.15) + 1.35) };
};

// Checks whether a hero at (hx, hz) is hit by any of N rotating lava fissure spokes emanating from (bx, bz)
export const inRotatingFissure = (bx, bz, hx, hz, angle, spokes = 3, reach = 12, halfWidth = 1.05) => {
  const dx = hx - bx, dz = hz - bz;
  const d = Math.hypot(dx, dz);
  if (d < 1.8 || d > reach) return false;
  const ha = Math.atan2(dz, dx);
  const step = (Math.PI * 2) / spokes;
  for (let i = 0; i < spokes; i++) {
    const sa = angle + i * step;
    let diff = ha - sa;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const perp = Math.abs(Math.sin(diff)) * d;
    if (Math.cos(diff) > 0 && perp <= halfWidth) return true;
  }
  return false;
};

// Evaluates Astral Meteor Soak: need >= 50% of living heroes (min 1 solo, min 2 co-op) inside radius
export const evalMeteorSoak = (sx, sz, radius, livingPositions = []) => {
  const total = livingPositions.length;
  const need = total <= 1 ? 1 : Math.max(2, Math.ceil(total * 0.5));
  const inside = livingPositions.filter((p) => dist(p.x, p.z, sx, sz) <= radius);
  return { insideCount: inside.length, need, passed: inside.length >= need, inside };
};
