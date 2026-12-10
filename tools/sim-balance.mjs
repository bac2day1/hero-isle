// Full 20-minute exact-mechanics balance simulator for all 13 Hero Isle heroes across 3 classes.
// Uses the exact base stats, passives, basic attacks, Q/E/R abilities, ability ranks/ascensions, and AI perk draft weights from fx-combat.js & fx-upgrades.js.
import fs from 'node:fs';
import path from 'node:path';

const HEROES = [
  { id: 'Knight', label: 'Knight', cls: 'Knight', color: '#9fd8ff', peak: 'Early–Mid', role: 'Unbreakable Tank', util: 28, hpM: 1.0, taken: 0.8, range: 1.7, curve: { d0: 1.05, grow: 1.095, hpLvl: 24 }, basic: { dmg: 13, cd: 0.9, targets: 2.1, type: 'melee' } },
  { id: 'Paladin', label: 'Paladin', cls: 'Knight', color: '#ffd27a', peak: 'Early–Mid', role: 'Team Healer / Base Mender', util: 42, hpM: 1.0, killHeal: 0.03, sig: 'holyBeacon', range: 6.0, curve: { d0: 1.08, grow: 1.095, hpLvl: 22 }, basic: { dmg: 18, cd: 1.0, targets: 1.9, type: 'hybrid' } },
  { id: 'Barbarian', label: 'Barbarian', cls: 'Knight', color: '#ff7a5a', peak: 'Early', role: 'Early Tempo Camp Breaker', util: 12, hpM: 0.88, lust: true, abCd: [1, 0.82, 1], range: 2.0, curve: { d0: 1.18, grow: 1.088, hpLvl: 20 }, basic: { dmg: 16.5, cd: 1.08, targets: 2.9, type: 'melee' } },
  { id: 'Ranger', label: 'Ranger', cls: 'Ranger', color: '#9dffb8', peak: 'Early–Mid', role: 'Fast Scout / Harvester', util: 28, hpM: 1.0, spd: 1.15, abCd: [0.82, 1, 1], range: 9.5, curve: { d0: 1.12, grow: 1.098, mid: 0.22 }, basic: { dmg: 16, cd: 0.70, targets: 1.0, type: 'ranged' } },
  { id: 'Marksman', label: 'Marksman', cls: 'Ranger', color: '#ffd27a', peak: 'Late', role: 'Boss & Line Executioner', util: 10, hpM: 0.92, crit: 0.16, vsElite: 1.2, range: 11.5, curve: { d0: 0.74, grow: 1.138 }, basic: { dmg: 23.5, cd: 1.5, targets: 2.4, pierce: true, type: 'ranged' } },
  { id: 'Rogue_Hooded', label: 'Hooded Rogue', cls: 'Ranger', color: '#b9a6d8', peak: 'Mid', role: 'Slippery Burst Assassin', util: 18, hpM: 1.0, abCd: [1, 0.5, 1], smoke: true, range: 7.0, curve: { d0: 0.90, grow: 1.112, mid: 0.42 }, basic: { dmg: 8.2, n: 2, cd: 0.48, targets: 1.0, type: 'ranged' } },
  { id: 'Ninja', label: 'Ninja', cls: 'Ranger', color: '#8aa0ff', peak: 'Mid', role: 'Evasive Skirmisher', util: 22, hpM: 1.0, dodge: 0.15, spd: 1.10, range: 6.5, curve: { d0: 0.90, grow: 1.11, mid: 0.42 }, basic: { dmg: 10.5, n: 3, cd: 0.85, targets: 1.0, spreadHits: 0.82, type: 'ranged' } },
  { id: 'Mage', label: 'Mage', cls: 'Mage', color: '#c9a6ff', peak: 'Late', role: 'Pure Arcane Burst', util: 16, hpM: 1.0, abCd: [0.85, 0.85, 0.85], range: 8.5, curve: { d0: 0.78, grow: 1.14 }, basic: { dmg: 19, cd: 0.84, targets: 1.0, type: 'ranged' } },
  { id: 'Witch', label: 'Witch', cls: 'Mage', color: '#7dffc8', peak: 'Mid', role: 'Team +25% Hex Amplifier', util: 45, hpM: 0.95, vsSlow: 1.25, slows: true, sig: 'hexNova', range: 8.5, curve: { d0: 0.88, grow: 1.112, mid: 0.32 }, basic: { dmg: 14, cd: 0.85, targets: 1.0, type: 'ranged' } },
  { id: 'Necromancer', label: 'Necromancer', cls: 'Mage', color: '#8dff6a', peak: 'Late', role: 'Scaling Hyper-Carry', util: 12, hpM: 1.1, souls: true, range: 8.5, curve: { d0: 0.70, grow: 1.132 }, basic: { dmg: 16, cd: 0.92, targets: 1.0, type: 'ranged' } },
  { id: 'MagicalGirl', label: 'Spark Mage', cls: 'Mage', color: '#ff8ad8', peak: 'Late', role: 'Glass-Cannon Chain AoE', util: 8, hpM: 0.88, crit: 0.12, chain: 0.7, range: 8.5, curve: { d0: 0.74, grow: 1.142 }, basic: { dmg: 11.5, cd: 0.68, targets: 1.0, type: 'ranged' } },
  { id: 'Druid', label: 'Druid', cls: 'Mage', color: '#9bd05a', peak: 'Mid–Late', role: 'Grove Healer / Root Warden', util: 44, hpM: 1.25, regen: 0.015, dot: 8, sig: 'wildBloom', range: 8.5, curve: { d0: 0.86, grow: 1.115, hpLvl: 22 }, basic: { dmg: 11.5, cd: 0.90, targets: 1.0, type: 'ranged' } },
  { id: 'Vampire', label: 'Vampire', cls: 'Mage', color: '#ff5a7a', peak: 'Mid', role: 'Immortal Drain Flanker', util: 20, hpM: 1.2, steal: 0.16, sig: 'bloodNova', range: 8.5, curve: { d0: 0.82, grow: 1.118, mid: 0.30, hpLvl: 20 }, basic: { dmg: 15.5, cd: 0.84, targets: 1.0, type: 'ranged' } },
];

const CLS_HP = { Knight: 150, Ranger: 90, Mage: 80 };
const BIAS = {
  Knight: { hp: 3, dmg: 2, kh: 2, res: 1.5, tdmg: 0.5, stone: 3, slayer: 1.5, rez: 1.5 },
  Mage: { cd: 3, crit: 2, dmg: 1.5, mag: 1.5, glass: 2, rez: 1.5 },
  Ranger: { spd: 3, crit: 2, dmg: 2, cd: 1.2, slayer: 2, glass: 1.5 },
};
const PERKS = [
  { id: 'dmg', kind: 'hero', max: 5, up: (m) => { m.dmg *= 1.20; } },
  { id: 'hp', kind: 'hero', max: 5, up: (m) => { m.hp *= 1.25; } },
  { id: 'cd', kind: 'hero', max: 4, up: (m) => { m.cd *= 0.88; } },
  { id: 'crit', kind: 'hero', max: 4, up: (m) => { m.crit += 0.10; } },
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
  const lvl = levelAtMin(minute), lv = lvl - 1, cv = h.curve || {};
  const baseHp = Math.round(CLS_HP[h.cls] * h.hpM);
  const maxHp = Math.round((baseHp + (cv.hpLvl ?? 18) * lv + 0.9 * lv * lv) * pm.hp);
  const midBump = cv.mid ? cv.mid * Math.exp(-((lv - 6.5) ** 2) / 14) : 0;
  const tierSpike = (lvl >= 5 ? 1.14 : 1) * (lvl >= 10 ? 1.18 : 1);
  const dmgStat = ((cv.d0 ?? 1) * Math.pow(cv.grow ?? 1.115, lv) + midBump) * tierSpike * pm.dmg;
  const cdMul = Math.max(0.32, (1 - 0.04 * lv) * pm.cd);
  const critChance = Math.min(0.85, 0.1 + (h.crit || 0) + pm.crit);
  const critMul = 1 + critChance * 0.8;
  const eliteShare = scenario === 'boss' ? 1 : scenario === 'mixed' ? 0.15 : 0.08;
  const eliteMul = (1 - eliteShare) + eliteShare * pm.elite * (h.vsElite || 1);
  const pack = scenario === 'boss' ? 1 : scenario === 'pack' ? 5.5 : 2.8;

  // Variant multipliers
  const souls = h.souls ? Math.min(30, Math.floor(minute * 2.2)) : 0;
  const soulMul = 1 + 0.015 * souls;
  const slowMul = h.vsSlow ? (scenario === 'boss' ? 1.20 : 1.18) : 1;
  const hexSelf = h.sig === 'hexNova' ? 1.15 : 1;
  const lustSpd = h.lust ? 1 - 0.35 * 0.32 : 1;
  const rallyUptime = h.cls === 'Knight' && h.sig !== 'holyBeacon' ? (6 + 0.8 * (pm.ab[2] - 1)) / Math.max(8, 20 * cdMul * (1 - 0.06 * (pm.ab[2] - 1))) : 0;
  const buffMul = 1 + 0.3 * Math.min(0.65, rallyUptime);

  // ---- Basic & Ability raw combat DPS (before real-world uptime)
  const b = h.basic;
  const bCd = b.cd * cdMul * lustSpd;
  let bTargets = 1;
  if (b.type === 'melee' || b.type === 'hybrid') bTargets = Math.min(pack, b.targets);
  else if (b.pierce) bTargets = Math.min(pack, b.targets);
  else if (b.n) bTargets = b.n * (scenario === 'boss' ? (b.spreadHits ? 0.72 : 1) : (b.spreadHits || 0.92));
  let bHit = b.dmg * bTargets;
  if (h.chain && pack > 1) bHit += b.dmg * h.chain;
  const dotDps = h.dot ? h.dot * Math.min(pack, 2.2) : 0;
  const basicRaw = ((bHit / bCd) * dmgStat * critMul + dotDps * dmgStat) * soulMul * slowMul * hexSelf * eliteMul * buffMul;

  const abMult = (i) => (1 + 0.18 * (pm.ab[i] - 1)) * (pm.up[i] ? 1.85 : 1);
  const abCd = (i, base) => base * cdMul * (h.abCd ? h.abCd[i] : 1) * (1 - 0.06 * (pm.ab[i] - 1));
  let abRaw = 0, bonusHeal = 0;
  if (h.cls === 'Knight') {
    const qD = (12 * Math.min(pack, 2.3) * abMult(0) * dmgStat * critMul) / abCd(0, 7);
    const eD = (27 * Math.min(pack, 3.5) * abMult(1) * dmgStat * critMul) / abCd(1, 6.5);
    abRaw = (qD + eD) * eliteMul * buffMul;
  } else if (h.cls === 'Ranger') {
    const qHits = scenario === 'boss' ? 2.4 : Math.min(5, 1.4 + pack * 0.72);
    const qD = (11 * qHits * abMult(0) * dmgStat * critMul) / abCd(0, 6);
    const rHits = scenario === 'boss' ? 7.5 : Math.min(18 * pack * 0.32, 18 * 1.9);
    const rD = (7 * rHits * abMult(2) * dmgStat * critMul) / abCd(2, 16);
    abRaw = (qD + rD) * eliteMul;
  } else {
    const qBase = h.sig === 'bloodNova' ? 16 : h.sig === 'hexNova' ? 11 : 13;
    const qCd = h.sig === 'bloodNova' ? 7 : h.sig === 'hexNova' ? 7.5 : 8;
    const qD = (qBase * Math.min(pack, h.sig === 'hexNova' ? 4.4 : 3.8) * abMult(0) * dmgStat * critMul) / abCd(0, qCd);
    if (h.sig === 'bloodNova') bonusHeal += qD * 0.35;
    let rD = 0;
    if (h.sig === 'wildBloom') {
      rD = ((18 + 36) * Math.min(pack, 4.2) * abMult(2) * dmgStat) / abCd(2, 16);
      bonusHeal += (maxHp * 0.22 * (1 + 0.12 * (pm.ab[2] - 1))) / abCd(2, 16);
    } else {
      rD = (85 * Math.min(pack, 3.4) * abMult(2) * dmgStat) / abCd(2, 16);
    }
    abRaw = (qD + rD) * soulMul * slowMul * hexSelf * eliteMul;
  }

  // ---- Health, EHP & Sustain
  const takenMul = (h.taken || 1) * pm.taken;
  const dodgeMul = 1 - (h.dodge || 0);
  const ehp = Math.round(maxHp / (takenMul * dodgeMul));
  const kps = scenario === 'boss' ? 0.04 : 0.42;
  const killHeal = ((h.killHeal ? maxHp * h.killHeal : 0) + (h.souls ? 2 : 0) + pm.kh) * kps;
  const regenS = h.regen ? maxHp * h.regen : 0;
  const stealS = h.steal ? (bHit / bCd) * dmgStat * critMul * 0.78 * h.steal : 0;
  const rallyS = h.cls === 'Knight' ? (maxHp * (h.sig === 'holyBeacon' ? 0.28 : 0.33) * (1 + 0.12 * (pm.ab[2] - 1))) / abCd(2, h.sig === 'holyBeacon' ? 18 : 20) : 0;
  const sustain = +(killHeal + regenS + stealS + rallyS + bonusHeal).toFixed(1);

  // ---- Real-World Battlefield Uptime Model:
  // Reach + move speed + escape mobility push uptime UP; late-game incoming threat vs (EHP + sustain) pushes uptime DOWN via retreats & deaths!
  const reachBase = scenario === 'boss'
    ? (b.type === 'melee' ? 0.78 : b.type === 'hybrid' ? 0.85 : 0.90)
    : (b.type === 'melee' ? 0.65 : b.type === 'hybrid' ? 0.74 : 0.76 + Math.min(0.06, ((h.range || 8.5) - 6.5) * 0.012));
  const effSpd = (h.spd || 1) * pm.spd;
  const speedGain = (effSpd - 1) * 0.36; // faster heroes spend less time walking between targets/lanes
  const escapeGain = h.smoke ? 0.055 : h.cls === 'Ranger' ? 0.025 : h.cls === 'Mage' ? 0.02 : 0;
  // Incoming threat exposure: melee takes 1.38x pressure, slows/smoke reduce exposure; grows with match minute
  const threat = (8 + minute * 1.45) * (scenario === 'boss' ? 1.3 : 1) * (b.type === 'melee' ? 1.38 : b.type === 'hybrid' ? 1.15 : 0.86) * (h.slows ? 0.82 : 1) * (h.smoke ? 0.85 : 1);
  // Survival cushion: effective HP buffer + sustain over an 8-second skirmish window
  const cushion = ehp / 8 + sustain;
  const risk = Math.max(0, (threat - cushion * 0.42) / Math.max(12, cushion));
  const retreatLoss = Math.min(0.20, risk * 0.18); // retreating behind walls + death/respawn timer downtime
  const uptime = Math.max(0.45, Math.min(0.95, reachBase + speedGain + escapeGain - retreatLoss));
  const estDeaths = +(risk * 2.4).toFixed(2); // expected falls across a 20m run

  const totalDps = (basicRaw + abRaw) * uptime;
  return { lvl, maxHp, ehp, sustain, dps: +totalDps.toFixed(1), rawDps: +(basicRaw + abRaw).toFixed(1), basicDps: +(basicRaw * uptime).toFixed(1), abDps: +(abRaw * uptime).toFixed(1), uptime: Math.round(uptime * 100), estDeaths };
};

const TRIALS = 60;
const MINUTES = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
const SCENARIOS = ['mixed', 'pack', 'boss'];

const out = { minutes: MINUTES, heroes: [], classes: {} };

for (const h of HEROES) {
  const perScen = {};
  for (const sc of SCENARIOS) {
    const series = MINUTES.map((m) => ({ m, dps: 0, basicDps: 0, abDps: 0, maxHp: 0, ehp: 0, sustain: 0, uptime: 0, deaths: 0 }));
    for (let t = 0; t < TRIALS; t++) {
      // Simulate one continuous perk draft trajectory per trial
      const picksByMin = MINUTES.map((m) => levelAtMin(m) - 1);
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
        series[i].uptime += res.uptime / TRIALS;
        series[i].deaths += res.estDeaths / TRIALS;
      }
    }
    const clean = series.map((s) => ({
      m: s.m, dps: +s.dps.toFixed(1), basicDps: +s.basicDps.toFixed(1), abDps: +s.abDps.toFixed(1),
      maxHp: Math.round(s.maxHp), ehp: Math.round(s.ehp), sustain: +s.sustain.toFixed(1), uptime: Math.round(s.uptime),
    }));
    // Total 20m damage contribution + Early (0-6m), Mid (6-14m), Late (14-20m) averages!
    let totalDmg = 0;
    for (let i = 1; i < clean.length; i++) totalDmg += 0.5 * (clean[i - 1].dps + clean[i].dps) * (clean[i].m - clean[i - 1].m) * 60;
    const avgUp = Math.round(clean.reduce((s, x) => s + x.uptime, 0) / clean.length);
    const earlyDps = +(clean.slice(0, 4).reduce((s, x) => s + x.dps, 0) / 4).toFixed(1);
    const midDps = +(clean.slice(3, 8).reduce((s, x) => s + x.dps, 0) / 5).toFixed(1);
    const lateDps = +(clean.slice(7).reduce((s, x) => s + x.dps, 0) / 4).toFixed(1);
    perScen[sc] = {
      series: clean,
      totalDmg: Math.round(totalDmg),
      avgDps: +(totalDmg / 1200).toFixed(1),
      earlyDps, midDps, lateDps, avgUp,
      endDps: clean[clean.length - 1].dps,
      startHp: clean[0].maxHp,
      endHp: clean[clean.length - 1].maxHp,
      endEhp: clean[clean.length - 1].ehp,
      endSustain: clean[clean.length - 1].sustain,
      estDeaths: +series[series.length - 1].deaths.toFixed(1),
    };
  }
  out.heroes.push({ id: h.id, label: h.label, cls: h.cls, color: h.color, peak: h.peak, role: h.role, util: h.util, ...perScen });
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
console.log('=== 20-MINUTE HERO BALANCE SIM (Pass 2: Real Uptime + Early/Mid/Late Curves) ===');
const sorted = [...out.heroes].sort((a, b) => b.mixed.totalDmg - a.mixed.totalDmg);
for (const h of sorted) {
  const m = h.mixed;
  const mult = (m.endDps / Math.max(1, m.series[0].dps)).toFixed(1);
  console.log(`${h.label.padEnd(13)} [${h.peak.padEnd(9)}] 20m:${String(m.totalDmg).padStart(7)} Start->End:${String(m.series[0].dps).padStart(4)}->${String(m.endDps).padStart(5)} (${mult}x) Up:${m.avgUp}% EHP:${m.endEhp} Heal/s:${m.endSustain}`);
}
console.log('=== CLASS AVERAGES (Mixed) ===');
for (const cls of ['Knight', 'Ranger', 'Mage']) {
  const c = out.classes[cls].mixed;
  console.log(`${cls.padEnd(8)} TotalDmg: ${c.totalDmg}  AvgDPS: ${c.avgDps}  EndHP: ${c.endHp}  EndEHP: ${c.endEhp}`);
}
