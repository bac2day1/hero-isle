// Full 20-minute exact-mechanics balance simulator for all 13 Hero Isle heroes across 3 classes.
// Uses the exact base stats, passives, basic attacks, Q/E/R abilities, ability ranks/ascensions, and AI perk draft weights from fx-combat.js & fx-upgrades.js.
import fs from 'node:fs';
import path from 'node:path';

const HEROES = [
  { id: 'Knight', label: 'Knight', cls: 'Knight', color: '#9fd8ff', hpM: 1.0, taken: 0.8, basic: { dmg: 15, cd: 0.9, targets: 2.2, type: 'melee' } },
  { id: 'Paladin', label: 'Paladin', cls: 'Knight', color: '#ffd27a', hpM: 1.0, killHeal: 0.03, basic: { dmg: 22, cd: 1.0, targets: 2.0, type: 'hybrid' } },
  { id: 'Barbarian', label: 'Barbarian', cls: 'Knight', color: '#ff7a5a', hpM: 0.95, lust: true, basic: { dmg: 20, cd: 1.1, targets: 3.1, type: 'melee' } },
  { id: 'Ranger', label: 'Ranger', cls: 'Ranger', color: '#9dffb8', hpM: 1.0, spd: 1.12, basic: { dmg: 11, cd: 0.8, targets: 1.0, type: 'ranged' } },
  { id: 'Marksman', label: 'Marksman', cls: 'Ranger', color: '#ffd27a', hpM: 0.95, crit: 0.12, basic: { dmg: 26, cd: 1.5, targets: 2.4, pierce: true, type: 'ranged' } },
  { id: 'Rogue_Hooded', label: 'Hooded Rogue', cls: 'Ranger', color: '#b9a6d8', hpM: 1.0, abCd: [1, 0.5, 1], basic: { dmg: 5, n: 2, cd: 0.55, targets: 1.0, type: 'ranged' } },
  { id: 'Ninja', label: 'Ninja', cls: 'Ranger', color: '#8aa0ff', hpM: 1.0, dodge: 0.15, spd: 1.08, basic: { dmg: 6, n: 3, cd: 1.0, targets: 1.0, spreadHits: 0.82, type: 'ranged' } },
  { id: 'Mage', label: 'Mage', cls: 'Mage', color: '#c9a6ff', hpM: 1.0, abCd: [0.9, 0.9, 0.9], basic: { dmg: 13, cd: 0.95, targets: 1.0, type: 'ranged' } },
  { id: 'Witch', label: 'Witch', cls: 'Mage', color: '#7dffc8', hpM: 0.95, vsSlow: 1.15, slows: true, basic: { dmg: 11, cd: 0.9, targets: 1.0, type: 'ranged' } },
  { id: 'Necromancer', label: 'Necromancer', cls: 'Mage', color: '#8dff6a', hpM: 1.1, souls: true, basic: { dmg: 14, cd: 1.0, targets: 1.0, type: 'ranged' } },
  { id: 'MagicalGirl', label: 'Spark Mage', cls: 'Mage', color: '#ff8ad8', hpM: 0.9, crit: 0.1, chain: 0.6, basic: { dmg: 9, cd: 0.7, targets: 1.0, type: 'ranged' } },
  { id: 'Druid', label: 'Druid', cls: 'Mage', color: '#9bd05a', hpM: 1.25, regen: 0.01, dot: 4, basic: { dmg: 7, cd: 1.0, targets: 1.0, type: 'ranged' } },
  { id: 'Vampire', label: 'Vampire', cls: 'Mage', color: '#ff5a7a', hpM: 1.2, steal: 0.12, basic: { dmg: 12, cd: 0.9, targets: 1.0, type: 'ranged' } },
];

const CLS_HP = { Knight: 150, Ranger: 90, Mage: 80 };
const BIAS = {
  Knight: { hp: 3, dmg: 2, kh: 2, res: 1.5, tdmg: 0.5, stone: 3, slayer: 1.5, rez: 1.5 },
  Mage: { cd: 3, crit: 2, dmg: 1.5, mag: 1.5, glass: 2, rez: 1.5 },
  Ranger: { spd: 3, crit: 2, dmg: 2, cd: 1.2, slayer: 2, glass: 1.5 },
};
const PERKS = [
  { id: 'dmg', kind: 'hero', max: 5, up: (m) => { m.dmg *= 1.12; } },
  { id: 'hp', kind: 'hero', max: 5, up: (m) => { m.hp *= 1.18; } },
  { id: 'cd', kind: 'hero', max: 4, up: (m) => { m.cd *= 0.92; } },
  { id: 'crit', kind: 'hero', max: 4, up: (m) => { m.crit += 0.08; } },
  { id: 'spd', kind: 'hero', max: 3, up: (m) => { m.spd *= 1.08; } },
  { id: 'mag', kind: 'hero', max: 3, up: () => {} },
  { id: 'kh', kind: 'hero', max: 3, up: (m) => { m.kh += 2; } },
  { id: 'res', kind: 'hero', max: 2, up: () => {} },
  { id: 'glass', kind: 'hero', max: 2, up: (m) => { m.dmg *= 1.3; m.taken *= 1.15; } },
  { id: 'slayer', kind: 'hero', max: 3, up: (m) => { m.elite *= 1.25; } },
  { id: 'stone', kind: 'hero', max: 3, up: (m) => { m.taken *= 0.92; } },
  { id: 'rez', kind: 'hero', max: 2, up: () => {} },
  ...[0, 1, 2].flatMap((slot) => [
    { id: 'ab' + slot, kind: 'ability', slot, max: 4, up: (m) => { m.ab[slot]++; } },
    { id: 'up' + slot, kind: 'ascend', slot, max: 1, up: (m) => { m.up[slot] = 1; } },
  ]),
  { id: 'tdmg', kind: 'base', max: 5, up: () => {} },
  { id: 'trate', kind: 'base', max: 4, up: () => {} },
  { id: 'trng', kind: 'base', max: 3, up: () => {} },
  { id: 'bld', kind: 'base', max: 3, up: () => {} },
  { id: 'post', kind: 'base', max: 3, up: () => {} },
];

// Deterministic PRNG for reproducible runs
let seed = 1337;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

const draftPerks = (cls, picks) => {
  const pm = { dmg: 1, hp: 1, cd: 1, crit: 0, spd: 1, kh: 0, elite: 1, taken: 1, ab: [1, 1, 1], up: [0, 0, 0] };
  const have = {};
  for (let i = 0; i < picks; i++) {
    const pool = PERKS.filter((p) => {
      if (p.kind === 'ascend') return (have['ab' + p.slot] || 0) >= 4 && !(have[p.id] || 0);
      return (have[p.id] || 0) < p.max;
    });
    const w = (p) => {
      const rank = p.slot !== undefined ? 1 + (have['ab' + p.slot] || 0) : 1;
      const base = p.kind === 'ascend' ? 14 : p.kind === 'ability' ? 3 + rank * 2.2 : p.kind === 'hero' ? 4 : 1.5;
      return base * (BIAS[cls]?.[p.id] || 1);
    };
    let r = rnd() * pool.reduce((s, p) => s + w(p), 0);
    let chosen = pool[0];
    for (const p of pool) { r -= w(p); if (r <= 0) { chosen = p; break; } }
    have[chosen.id] = (have[chosen.id] || 0) + 1;
    chosen.up(pm);
  }
  return pm;
};

// Realistic level curve across a 20-minute run (matches live 8-bot runs reaching Lv 13-14 by 20:00)
const levelAtMin = (m) => Math.max(1, Math.min(14, Math.floor(1 + 0.72 * m - 0.005 * m * m)));

const evalHero = (h, minute, pm, scenario) => {
  const lvl = levelAtMin(minute);
  const baseHp = Math.round(CLS_HP[h.cls] * h.hpM);
  const maxHp = Math.round((baseHp + 12 * (lvl - 1)) * pm.hp);
  const dmgStat = (1 + 0.08 * (lvl - 1)) * pm.dmg;
  const cdMul = Math.max(0.45, (1 - 0.03 * (lvl - 1)) * pm.cd);
  const critChance = Math.min(0.85, 0.1 + (h.crit || 0) + pm.crit);
  const critMul = 1 + critChance * 0.8; // crits deal 1.8x
  const eliteShare = scenario === 'boss' ? 1 : scenario === 'mixed' ? 0.15 : 0.08;
  const eliteMul = (1 - eliteShare) + eliteShare * pm.elite;
  const pack = scenario === 'boss' ? 1 : scenario === 'pack' ? 5.5 : 2.8;

  // Variant multipliers
  const souls = h.souls ? Math.min(25, Math.floor(minute * 3.5)) : 0;
  const soulMul = 1 + 0.01 * souls;
  const slowMul = h.vsSlow ? (scenario === 'boss' ? 1.12 : 1.11) : 1; // Witch slows on hit, +15% to slowed
  const lustSpd = h.lust ? 1 - 0.35 * 0.32 : 1; // Barbarian averages ~68% HP in combat -> ~11% faster swings
  const rallyUptime = h.cls === 'Knight' ? (6 + 0.8 * (pm.ab[2] - 1)) / Math.max(8, 20 * cdMul * (1 - 0.06 * (pm.ab[2] - 1))) : 0;
  const buffMul = 1 + 0.4 * Math.min(0.65, rallyUptime);

  // Combat uptime factor (melee loses slightly more time closing gaps than ranged)
  const uptime = scenario === 'boss'
    ? (h.basic.type === 'melee' ? 0.82 : 0.92)
    : (h.basic.type === 'melee' ? 0.68 : h.basic.type === 'hybrid' ? 0.76 : 0.82);

  // ---- Basic attack DPS
  const b = h.basic;
  const bCd = b.cd * cdMul * lustSpd;
  let bTargets = 1;
  if (b.type === 'melee' || b.type === 'hybrid') bTargets = Math.min(pack, b.targets);
  else if (b.pierce) bTargets = Math.min(pack, b.targets);
  else if (b.n) bTargets = b.n * (scenario === 'boss' ? (b.spreadHits ? 0.72 : 1) : (b.spreadHits || 0.92));
  let bHit = b.dmg * bTargets;
  if (h.chain && pack > 1) bHit += b.dmg * h.chain; // Spark Mage bounces to 2nd target
  const dotDps = h.dot ? h.dot * Math.min(pack, 2.2) : 0; // Druid poison DoT (noCrit)
  const basicDps = ((bHit / bCd) * dmgStat * critMul + dotDps * dmgStat) * soulMul * slowMul * eliteMul * buffMul;

  // ---- Q / E / R ability DPS (including rank scaling + Ascended 80% echo!)
  const abMult = (i) => (1 + 0.07 * (pm.ab[i] - 1)) * (pm.up[i] ? 1.8 : 1);
  const abCd = (i, base) => base * cdMul * (h.abCd ? h.abCd[i] : 1) * (1 - 0.06 * (pm.ab[i] - 1));
  let abDps = 0;
  if (h.cls === 'Knight') {
    // Q Shield Bash: 12 dmg cone; E Whirlwind: 3x11 dmg area; R Rally Cry (buff already included)
    const qD = (12 * Math.min(pack, 2.4) * abMult(0) * dmgStat * critMul) / abCd(0, 7);
    const eD = (33 * Math.min(pack, 3.6) * abMult(1) * dmgStat * critMul) / abCd(1, 6);
    abDps = (qD + eD) * eliteMul * buffMul;
  } else if (h.cls === 'Ranger') {
    // Q Volley: 5x9 arrows; R Arrow Storm: 18x7 arrows in 3u circle
    const qHits = scenario === 'boss' ? 2.4 : Math.min(5, 1.4 + pack * 0.72);
    const qD = (9 * qHits * abMult(0) * dmgStat * critMul) / abCd(0, 6);
    const rHits = scenario === 'boss' ? 7.5 : Math.min(18 * pack * 0.32, 18 * 1.9);
    const rD = (7 * rHits * abMult(2) * dmgStat * critMul) / abCd(2, 16);
    abDps = (qD + rD) * eliteMul;
  } else {
    // Mage: Q Frost Nova 9 dmg area; R Meteor 70 dmg (noCrit) area
    const qD = (9 * Math.min(pack, 3.8) * abMult(0) * dmgStat * critMul) / abCd(0, 8);
    const rD = (70 * Math.min(pack, 3.4) * abMult(2) * dmgStat) / abCd(2, 18);
    abDps = (qD + rD) * soulMul * slowMul * eliteMul;
  }

  const totalDps = (basicDps + abDps) * uptime;

  // ---- Health & Effective Survivability
  const takenMul = (h.taken || 1) * pm.taken;
  const dodgeMul = 1 - (h.dodge || 0);
  const ehp = Math.round(maxHp / (takenMul * dodgeMul));
  // Sustain HP/s in combat (assuming ~0.4 kills/s in waves, 0 in boss)
  const kps = scenario === 'boss' ? 0.04 : 0.42;
  const killHeal = ((h.killHeal ? maxHp * h.killHeal : 0) + (h.souls ? 2 : 0) + pm.kh) * kps;
  const regenS = h.regen ? maxHp * h.regen : 0;
  const stealS = h.steal ? (bHit / bCd) * dmgStat * critMul * uptime * h.steal : 0;
  const rallyS = h.cls === 'Knight' ? (maxHp * 0.33 * (1 + 0.15 * (pm.ab[2] - 1))) / abCd(2, 20) : 0;
  const sustain = +(killHeal + regenS + stealS + rallyS).toFixed(1);

  return { lvl, maxHp, ehp, sustain, dps: +totalDps.toFixed(1), basicDps: +(basicDps * uptime).toFixed(1), abDps: +(abDps * uptime).toFixed(1), uptime: Math.round(uptime * 100) };
};

const TRIALS = 60;
const MINUTES = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
const SCENARIOS = ['mixed', 'pack', 'boss'];

const out = { minutes: MINUTES, heroes: [], classes: {} };

for (const h of HEROES) {
  const perScen = {};
  for (const sc of SCENARIOS) {
    const series = MINUTES.map((m) => ({ m, dps: 0, basicDps: 0, abDps: 0, maxHp: 0, ehp: 0, sustain: 0 }));
    for (let t = 0; t < TRIALS; t++) {
      // Simulate one continuous perk draft trajectory per trial
      const picksByMin = MINUTES.map((m) => levelAtMin(m) - 1);
      const pmMax = draftPerks(h.cls, picksByMin[picksByMin.length - 1]);
      // Re-draft incrementally for accurate curve across minutes
      let pm = { dmg: 1, hp: 1, cd: 1, crit: 0, spd: 1, kh: 0, elite: 1, taken: 1, ab: [1, 1, 1], up: [0, 0, 0] };
      const have = {};
      let picked = 0;
      for (let i = 0; i < MINUTES.length; i++) {
        const want = picksByMin[i];
        while (picked < want) {
          const pool = PERKS.filter((p) => (p.kind === 'ascend' ? (have['ab' + p.slot] || 0) >= 4 && !(have[p.id] || 0) : (have[p.id] || 0) < p.max));
          const w = (p) => { const rank = p.slot !== undefined ? 1 + (have['ab' + p.slot] || 0) : 1; return (p.kind === 'ascend' ? 14 : p.kind === 'ability' ? 3 + rank * 2.2 : p.kind === 'hero' ? 4 : 1.5) * (BIAS[h.cls]?.[p.id] || 1); };
          let r = rnd() * pool.reduce((s, p) => s + w(p), 0), chosen = pool[0];
          for (const p of pool) { r -= w(p); if (r <= 0) { chosen = p; break; } }
          have[chosen.id] = (have[chosen.id] || 0) + 1;
          chosen.up(pm);
          picked++;
        }
        const res = evalHero(h, MINUTES[i], pm, sc);
        series[i].dps += res.dps / TRIALS;
        series[i].basicDps += res.basicDps / TRIALS;
        series[i].abDps += res.abDps / TRIALS;
        series[i].maxHp += res.maxHp / TRIALS;
        series[i].ehp += res.ehp / TRIALS;
        series[i].sustain += res.sustain / TRIALS;
      }
      void pmMax;
    }
    const clean = series.map((s) => ({
      m: s.m, dps: +s.dps.toFixed(1), basicDps: +s.basicDps.toFixed(1), abDps: +s.abDps.toFixed(1),
      maxHp: Math.round(s.maxHp), ehp: Math.round(s.ehp), sustain: +s.sustain.toFixed(1),
    }));
    // Total 20m damage contribution (trapezoidal integral over 1200s)
    let totalDmg = 0;
    for (let i = 1; i < clean.length; i++) totalDmg += 0.5 * (clean[i - 1].dps + clean[i].dps) * (clean[i].m - clean[i - 1].m) * 60;
    perScen[sc] = {
      series: clean,
      totalDmg: Math.round(totalDmg),
      avgDps: +(totalDmg / 1200).toFixed(1),
      endDps: clean[clean.length - 1].dps,
      startHp: clean[0].maxHp,
      endHp: clean[clean.length - 1].maxHp,
      endEhp: clean[clean.length - 1].ehp,
      endSustain: clean[clean.length - 1].sustain,
    };
  }
  out.heroes.push({ id: h.id, label: h.label, cls: h.cls, color: h.color, ...perScen });
}

for (const cls of ['Knight', 'Ranger', 'Mage']) {
  const hs = out.heroes.filter((x) => x.cls === cls);
  out.classes[cls] = {};
  for (const sc of SCENARIOS) {
    out.classes[cls][sc] = {
      series: MINUTES.map((m, i) => ({
        m,
        dps: +(hs.reduce((s, h) => s + h[sc].series[i].dps, 0) / hs.length).toFixed(1),
        maxHp: Math.round(hs.reduce((s, h) => s + h[sc].series[i].maxHp, 0) / hs.length),
        ehp: Math.round(hs.reduce((s, h) => s + h[sc].series[i].ehp, 0) / hs.length),
        sustain: +(hs.reduce((s, h) => s + h[sc].series[i].sustain, 0) / hs.length).toFixed(1),
      })),
      avgDps: +(hs.reduce((s, h) => s + h[sc].avgDps, 0) / hs.length).toFixed(1),
      totalDmg: Math.round(hs.reduce((s, h) => s + h[sc].totalDmg, 0) / hs.length),
      endHp: Math.round(hs.reduce((s, h) => s + h[sc].endHp, 0) / hs.length),
      endEhp: Math.round(hs.reduce((s, h) => s + h[sc].endEhp, 0) / hs.length),
    };
  }
}

const outPath = path.join(import.meta.dirname, '..', 'data', 'balance-sim.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log('=== 20-MINUTE HERO BALANCE SIM (Mixed Waves, 60 trials/hero) ===');
const sorted = [...out.heroes].sort((a, b) => b.mixed.totalDmg - a.mixed.totalDmg);
for (const h of sorted) {
  console.log(`${h.label.padEnd(14)} [${h.cls.padEnd(6)}]  TotalDmg: ${String(h.mixed.totalDmg).padStart(7)}  AvgDPS: ${String(h.mixed.avgDps).padStart(5)}  EndDPS: ${String(h.mixed.endDps).padStart(5)}  BossDPS: ${String(h.boss.avgDps).padStart(5)}  HP: ${h.mixed.startHp}->${h.mixed.endHp}  EHP: ${h.mixed.endEhp}  Heal/s: ${h.mixed.endSustain}`);
}
console.log('=== CLASS AVERAGES (Mixed) ===');
for (const cls of ['Knight', 'Ranger', 'Mage']) {
  const c = out.classes[cls].mixed;
  console.log(`${cls.padEnd(8)} TotalDmg: ${c.totalDmg}  AvgDPS: ${c.avgDps}  EndHP: ${c.endHp}  EndEHP: ${c.endEhp}`);
}
