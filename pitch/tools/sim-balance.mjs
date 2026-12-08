// Full 20-minute exact-mechanics balance simulator for all 13 Hero Isle heroes across 3 classes.
// Uses the exact base stats, passives, basic attacks, Q/E/R abilities, ability ranks/ascensions, and AI perk draft weights from fx-combat.js & fx-upgrades.js.
import fs from 'node:fs';
import path from 'node:path';

const HEROES = [
  { id: 'Knight', label: 'Knight', cls: 'Knight', color: '#9fd8ff', peak: 'Early–Mid', role: 'Unbreakable Tank', util: 28, hpM: 1.0, taken: 0.8, basic: { dmg: 13, cd: 0.9, targets: 2.1, type: 'melee' } },
  { id: 'Paladin', label: 'Paladin', cls: 'Knight', color: '#ffd27a', peak: 'Early–Mid', role: 'Team Healer / Base Mender', util: 42, hpM: 1.0, killHeal: 0.03, sig: 'holyBeacon', basic: { dmg: 18, cd: 1.0, targets: 1.9, type: 'hybrid' } },
  { id: 'Barbarian', label: 'Barbarian', cls: 'Knight', color: '#ff7a5a', peak: 'Early–Mid', role: 'Tempo Camp Breaker', util: 12, hpM: 0.88, lust: true, abCd: [1, 0.82, 1], basic: { dmg: 18, cd: 1.08, targets: 2.9, type: 'melee' } },
  { id: 'Ranger', label: 'Ranger', cls: 'Ranger', color: '#9dffb8', peak: 'Early–Mid', role: 'Fast Scout / Portal Sealer', util: 24, hpM: 1.0, spd: 1.15, abCd: [0.85, 1, 1], basic: { dmg: 15, cd: 0.72, targets: 1.0, type: 'ranged' } },
  { id: 'Marksman', label: 'Marksman', cls: 'Ranger', color: '#ffd27a', peak: 'Late', role: 'Boss & Line Executioner', util: 10, hpM: 0.92, crit: 0.16, vsElite: 1.2, basic: { dmg: 25, cd: 1.45, targets: 2.4, pierce: true, type: 'ranged' } },
  { id: 'Rogue_Hooded', label: 'Hooded Rogue', cls: 'Ranger', color: '#b9a6d8', peak: 'Mid', role: 'Slippery Burst Assassin', util: 18, hpM: 1.0, abCd: [1, 0.5, 1], basic: { dmg: 7, n: 2, cd: 0.50, targets: 1.0, type: 'ranged' } },
  { id: 'Ninja', label: 'Ninja', cls: 'Ranger', color: '#8aa0ff', peak: 'Mid', role: 'Evasive Skirmisher', util: 22, hpM: 1.0, dodge: 0.15, spd: 1.08, basic: { dmg: 8.5, n: 3, cd: 0.90, targets: 1.0, spreadHits: 0.82, type: 'ranged' } },
  { id: 'Mage', label: 'Mage', cls: 'Mage', color: '#c9a6ff', peak: 'Mid–Late', role: 'Pure Arcane Nuke', util: 16, hpM: 1.0, abCd: [0.88, 0.88, 0.88], basic: { dmg: 17, cd: 0.88, targets: 1.0, type: 'ranged' } },
  { id: 'Witch', label: 'Witch', cls: 'Mage', color: '#7dffc8', peak: 'Mid–Late', role: 'Team +25% Hex Amplifier', util: 45, hpM: 0.95, vsSlow: 1.25, slows: true, sig: 'hexNova', basic: { dmg: 14, cd: 0.85, targets: 1.0, type: 'ranged' } },
  { id: 'Necromancer', label: 'Necromancer', cls: 'Mage', color: '#8dff6a', peak: 'Late', role: 'Scaling Hyper-Carry', util: 12, hpM: 1.1, souls: true, basic: { dmg: 16, cd: 0.92, targets: 1.0, type: 'ranged' } },
  { id: 'MagicalGirl', label: 'Spark Mage', cls: 'Mage', color: '#ff8ad8', peak: 'Mid–Late', role: 'Glass-Cannon Chain AoE', util: 8, hpM: 0.88, crit: 0.12, chain: 0.7, basic: { dmg: 11.5, cd: 0.68, targets: 1.0, type: 'ranged' } },
  { id: 'Druid', label: 'Druid', cls: 'Mage', color: '#9bd05a', peak: 'Mid–Late', role: 'Grove Healer / Root Warden', util: 44, hpM: 1.25, regen: 0.015, dot: 7, sig: 'wildBloom', basic: { dmg: 10, cd: 0.95, targets: 1.0, type: 'ranged' } },
  { id: 'Vampire', label: 'Vampire', cls: 'Mage', color: '#ff5a7a', peak: 'Mid–Late', role: 'Immortal Drain Flanker', util: 20, hpM: 1.2, steal: 0.16, sig: 'bloodNova', basic: { dmg: 15, cd: 0.85, targets: 1.0, type: 'ranged' } },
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
  const eliteMul = (1 - eliteShare) + eliteShare * pm.elite * (h.vsElite || 1);
  const pack = scenario === 'boss' ? 1 : scenario === 'pack' ? 5.5 : 2.8;

  // Variant multipliers
  const souls = h.souls ? Math.min(30, Math.floor(minute * 2.2)) : 0;
  const soulMul = 1 + 0.015 * souls;
  const slowMul = h.vsSlow ? (scenario === 'boss' ? 1.20 : 1.18) : 1; // Witch slows on hit, +25% to slowed
  const hexSelf = h.sig === 'hexNova' ? 1.15 : 1; // Witch benefits from her own +25% Hex Nova uptime
  const lustSpd = h.lust ? 1 - 0.35 * 0.32 : 1;
  const rallyUptime = h.cls === 'Knight' && h.sig !== 'holyBeacon' ? (6 + 0.8 * (pm.ab[2] - 1)) / Math.max(8, 20 * cdMul * (1 - 0.06 * (pm.ab[2] - 1))) : 0;
  const buffMul = 1 + 0.3 * Math.min(0.65, rallyUptime);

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
  const basicDps = ((bHit / bCd) * dmgStat * critMul + dotDps * dmgStat) * soulMul * slowMul * hexSelf * eliteMul * buffMul;

  // ---- Q / E / R ability DPS (including signature abilities, rank scaling & Ascended 80% echo)
  const abMult = (i) => (1 + 0.07 * (pm.ab[i] - 1)) * (pm.up[i] ? 1.8 : 1);
  const abCd = (i, base) => base * cdMul * (h.abCd ? h.abCd[i] : 1) * (1 - 0.06 * (pm.ab[i] - 1));
  let abDps = 0, bonusHeal = 0;
  if (h.cls === 'Knight') {
    const qD = (12 * Math.min(pack, 2.3) * abMult(0) * dmgStat * critMul) / abCd(0, 7);
    const eD = (27 * Math.min(pack, 3.5) * abMult(1) * dmgStat * critMul) / abCd(1, 6.5);
    abDps = (qD + eD) * eliteMul * buffMul;
  } else if (h.cls === 'Ranger') {
    const qHits = scenario === 'boss' ? 2.4 : Math.min(5, 1.4 + pack * 0.72);
    const qD = (11 * qHits * abMult(0) * dmgStat * critMul) / abCd(0, 6);
    const rHits = scenario === 'boss' ? 7.5 : Math.min(18 * pack * 0.32, 18 * 1.9);
    const rD = (7 * rHits * abMult(2) * dmgStat * critMul) / abCd(2, 16);
    abDps = (qD + rD) * eliteMul;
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
    abDps = (qD + rD) * soulMul * slowMul * hexSelf * eliteMul;
  }

  const totalDps = (basicDps + abDps) * uptime;

  // ---- Health & Effective Survivability
  const takenMul = (h.taken || 1) * pm.taken;
  const dodgeMul = 1 - (h.dodge || 0);
  const ehp = Math.round(maxHp / (takenMul * dodgeMul));
  const kps = scenario === 'boss' ? 0.04 : 0.42;
  const killHeal = ((h.killHeal ? maxHp * h.killHeal : 0) + (h.souls ? 2 : 0) + pm.kh) * kps;
  const regenS = h.regen ? maxHp * h.regen : 0;
  const stealS = h.steal ? (bHit / bCd) * dmgStat * critMul * uptime * h.steal : 0;
  const rallyS = h.cls === 'Knight' ? (maxHp * (h.sig === 'holyBeacon' ? 0.28 : 0.33) * (1 + 0.12 * (pm.ab[2] - 1))) / abCd(2, h.sig === 'holyBeacon' ? 18 : 20) : 0;
  const sustain = +(killHeal + regenS + stealS + rallyS + bonusHeal).toFixed(1);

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
