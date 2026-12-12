// Print-worthy, compact, ZERO-SCROLL Championship Infographic End-of-Game Poster for Hero Isle.
// Pure JS (Node-test compatible, zero Three.js import):
//  - Tab 1: Full-width 4-phase Battle Story timeline with labeled icon medallions, instant crosshair readout & Portrait Accolades
//  - Tab 2: Dual-Y-Axis Individual Performance-Over-Time Power Band Graphs (Heroes left axis, Castle Towers optional right axis)
//           with instant vertical crosshair hover values across DPS, Total DMG, Heals/s, Kills, and Damage Taken.
import { TARGET_PACE } from '../sim/progression.js';

export const fmtK = (n) => {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (Math.abs(v) >= 10000) return (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  if (Math.abs(v) >= 1000) return Math.round(v).toLocaleString();
  return String(Math.round(v));
};
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Standalone 13-hero glossy emblem glyphs (mirrors fx-heroes.js without pulling Three.js into Node tests)
const GLYPHS = {
  knight:      { col: '#6ab4ff', p: '<path fill-rule="evenodd" d="M12 2.4 19.8 5.5V11.6C19.8 16.5 16.7 19.9 12 21.6 7.3 19.9 4.2 16.5 4.2 11.6V5.5Z M10.5 6.3H13.5V9.9H17V12.9H13.5V17.7H10.5V12.9H7V9.9H10.5Z"/>' },
  paladin:     { col: '#ffd27a', p: '<path d="M8.4 3.4h7.2a1.4 1.4 0 0 1 1.4 1.4v3.4a1.4 1.4 0 0 1-1.4 1.4H8.4A1.4 1.4 0 0 1 7 8.2V4.8a1.4 1.4 0 0 1 1.4-1.4Z"/><path d="M12 9.6V21.4M9.5 1.8h5" fill="none" stroke-width="2.6" stroke-linecap="round"/>' },
  barbarian:   { col: '#ff7a5a', p: '<path d="M10.7 2.2h2.6v19.4h-2.6z"/><path d="M10.7 5.1C8.3 5.1 5.3 3.3 3.1 2.3 1.5 5.6 1.5 10.6 3.1 13.9 5.3 12.9 8.3 11.1 10.7 11.1Z"/><path d="M13.3 5.1C15.7 5.1 18.7 3.3 20.9 2.3 22.5 5.6 22.5 10.6 20.9 13.9 18.7 12.9 15.7 11.1 13.3 11.1Z"/><circle cx="12" cy="8.1" r="1.4" fill="#0a1020"/><rect x="9.8" y="20.1" width="4.4" height="2" rx=".8"/>' },
  ranger:      { col: '#7dffa0', p: '<path d="M6.4 2.2C17.8 5.6 17.8 18.4 6.4 21.8" fill="none" stroke-width="2.6" stroke-linecap="round"/><path d="M3.2 12H18" fill="none" stroke-width="1.3"/><path d="M22 12 17.4 8.6V15.4Z"/>' },
  marksman:    { col: '#ffd27a', p: '<circle cx="12" cy="12" r="9.4" fill="none" stroke-width="2.2"/><circle cx="12" cy="12" r="5.4" fill="none" stroke-width="2.2"/><circle cx="12" cy="12" r="1.9"/><path d="M12 12 20.6 3.4" fill="none" stroke-width="1.6"/>' },
  rogue:       { col: '#b9a6d8', p: '<path d="M3.1 2.3C6.5 4.1 10.4 7.8 13.6 11.4L11.4 13.6C7.8 10.4 4.1 6.5 2.3 3.1Z"/><path d="M14.2 10.4 16.3 12.5 12.5 16.3 10.4 14.2Z"/><path d="M15.2 13.4 19.7 17.9 17.9 19.7 13.4 15.2Z"/><circle cx="19.5" cy="19.5" r="1.7"/><path d="M20.9 2.3C17.5 4.1 13.6 7.8 10.4 11.4L12.6 13.6C16.2 10.4 19.9 6.5 21.7 3.1Z"/><path d="M9.8 10.4 7.7 12.5 11.5 16.3 13.6 14.2Z"/><path d="M8.8 13.4 4.3 17.9 6.1 19.7 10.6 15.2Z"/><circle cx="4.5" cy="19.5" r="1.7"/>' },
  ninja:       { col: '#8aa0ff', p: '<path d="M12 1.2C14.7 3.4 15.6 6.4 14.4 9.6L22.8 12C20.6 14.7 17.6 15.6 14.4 14.4L12 22.8C9.3 20.6 8.4 17.6 9.6 14.4L1.2 12C3.4 9.3 6.4 8.4 9.6 9.6Z"/><circle cx="12" cy="12" r="2.7" fill="#0a1020"/><circle cx="12" cy="12" r="4.1" fill="none" stroke="#0a1020" stroke-width=".9"/>' },
  mage:        { col: '#c9a6ff', p: '<path d="M10.4 22.2 13.4 9.6" fill="none" stroke-width="2.2" stroke-linecap="round"/><circle cx="14" cy="6.6" r="4.4"/><circle cx="14" cy="6.6" r="2" fill="#0a1020"/>' },
  witch:       { col: '#7dffc8', p: '<path d="M13.4 1.8C14.4 6.6 16.6 12 18.4 16.4L21.4 17.9V20.4H2.6V17.9L5.8 16.4C7.6 11.8 10.4 6.4 13.4 1.8Z"/>' },
  necromancer: { col: '#8dff6a', p: '<path d="M12 2.6C6.8 2.6 3.6 6.1 3.6 10.4c0 2.7 1.3 4.5 3.2 5.5V19.6c0 1.2.9 2 2 2h6.4c1.1 0 2-.8 2-2v-3.7c1.9-1 3.2-2.8 3.2-5.5 0-4.3-3.2-7.8-8.4-7.8Z"/><circle cx="8.9" cy="11.2" r="2" fill="#0a1020"/><circle cx="15.1" cy="11.2" r="2" fill="#0a1020"/>' },
  'spark mage':{ col: '#ff8ad8', p: '<path d="M11.4 22.2 12.6 22.2 13.6 9.8 10.4 9.8Z"/><path d="M12.2 1.2C12.7 4 14.1 5.5 16.9 6 14.1 6.5 12.7 8 12.2 10.8 11.7 8 10.3 6.5 7.5 6 10.3 5.5 11.7 4 12.2 1.2Z"/>' },
  druid:       { col: '#9bd05a', p: '<path d="M4 20.4C2.9 10.6 8.8 4.2 20.8 3.2 21.7 14.2 15.4 20.6 4 20.4Z"/><path d="M4.2 20.2 14.6 9.8" fill="none" stroke="#0a1020" stroke-width="1.3"/>' },
  vampire:     { col: '#ff5a7a', p: '<path d="M12 2.4C12 2.4 19.6 10.6 19.6 15.4A7.6 7.6 0 0 1 4.4 15.4C4.4 10.6 12 2.4 12 2.4Z"/><path d="M8.4 14.8A3.6 3.6 0 0 0 11.6 18.2" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="1.5"/>' },
  towers:      { col: '#ffd34d', p: '<path d="M5 4h3v3h2.5V4h3v3H16V4h3v6l-1.5 1.5V21h-11v-9.5L5 10V4Zm5.5 10v7h3v-7h-3Z"/>' },
};

const parseHeroIdentity = (h) => {
  let player = h?.player || '';
  let cls = h?.heroClass || h?.cls || '';
  const raw = String(h?.name || 'Hero');
  if (!player && raw.includes('·')) {
    const parts = raw.split('·').map((s) => s.trim());
    player = parts[0];
    cls = cls || parts[1] || '';
  } else if (!player) {
    const m = raw.match(/^(.+?)\s*\(([^)]+)\)$/);
    if (m) { player = m[1].trim(); cls = cls || m[2].trim(); }
    else { player = raw; }
  }
  if (cls.toLowerCase() === 'you' && GLYPHS[player.toLowerCase()]) {
    cls = player; player = 'You';
  } else if (!cls && GLYPHS[player.toLowerCase()]) {
    cls = player;
  }
  const key = cls.toLowerCase().replace(/^hooded\s+/, '');
  return { player, cls: cls || 'Hero', key: GLYPHS[key] ? key : (GLYPHS[player.toLowerCase()] ? player.toLowerCase() : 'knight') };
};

const crestSvg = (heroOrKey, colorOverride = null, size = 32) => {
  const idInfo = typeof heroOrKey === 'string' ? { key: heroOrKey } : parseHeroIdentity(heroOrKey);
  const g = GLYPHS[idInfo.key] || GLYPHS.knight;
  const c = colorOverride || (typeof heroOrKey === 'object' ? heroOrKey?.color : null) || g.col;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" class="ig-crest" style="--c:${c}">
    <circle cx="12" cy="12" r="11.4" fill="#0d1528" stroke="${c}" stroke-width="1.6"/>
    <circle cx="12" cy="12" r="9.4" fill="${c}" fill-opacity=".14"/>
    <ellipse cx="12" cy="6.6" rx="6.4" ry="2.6" fill="#fff" fill-opacity=".14"/>
    <g transform="translate(12 12) scale(.66) translate(-12 -12)" fill="${c}" stroke="${c}" stroke-width=".6" stroke-linejoin="round" stroke-linecap="round">${g.p}</g>
  </svg>`;
};

const RAMP_SHAPE = {
  barbarian:   (u) => 0.45 + 1.15 * Math.pow(u, 1.35),
  knight:      (u) => 0.40 + 1.05 * Math.pow(u, 1.45),
  paladin:     (u) => 0.36 + 1.18 * Math.pow(u, 1.6),
  ranger:      (u) => 0.42 + 1.25 * Math.pow(u, 1.5),
  rogue:       (u) => 0.34 + 1.45 * Math.pow(u, 1.75),
  ninja:       (u) => 0.35 + 1.42 * Math.pow(u, 1.7),
  vampire:     (u) => 0.32 + 1.48 * Math.pow(u, 1.8),
  druid:       (u) => 0.30 + 1.35 * Math.pow(u, 1.75),
  witch:       (u) => 0.28 + 1.55 * Math.pow(u, 1.95),
  marksman:    (u) => 0.22 + 1.95 * Math.pow(u, 2.3),
  'spark mage':(u) => 0.20 + 2.05 * Math.pow(u, 2.35),
  mage:        (u) => 0.22 + 1.95 * Math.pow(u, 2.25),
  necromancer: (u) => 0.18 + 2.15 * Math.pow(u, 2.45),
  towers:      (u) => (u < 0.08 ? 0.02 : 0.15 + 1.9 * Math.pow(u, 1.85)),
};

// Pure root-cause analyzer: generates diagnosis headline, milestone steps & tactical tips (tested in sim.test.mjs)
export const analyzeDebrief = (d) => {
  const {
    win = false,
    timeSec = 0,
    postTier = 1,
    postBuilt = false,
    towers = 0,
    lvl = 1,
    gemsCollected = 0,
    gemsMissed = 0,
    minis = 0,
    portals = 0,
    deaths = 0,
    towerKills = 0,
    totalKills = 0,
    milestones = {},
    bossDeaths = {},
    cause = '',
  } = d || {};

  const steps = [
    { id: 'postBuilt',  ico: '⛺', label: 'Outpost',  t: milestones.postBuilt ?? (postBuilt ? Math.min(timeSec, 120) : null), target: TARGET_PACE.postBuilt },
    { id: 'postTier2',  ico: '🏰', label: 'T2 Keep',  t: milestones.postTier2 ?? (postTier >= 2 ? timeSec : null), target: TARGET_PACE.postTier2 },
    { id: 'firstMini',  ico: '☠️', label: 'Mini #1',  t: milestones.firstMini ?? (minis > 0 ? timeSec : null), target: TARGET_PACE.firstMini },
    { id: 'postTier3',  ico: '👑', label: 'Citadel',  t: milestones.postTier3 ?? (postTier >= 3 ? timeSec : null), target: TARGET_PACE.postTier3 },
    { id: 'bossEngage', ico: '🌋', label: 'Colossus', t: milestones.bossEngage ?? null, target: TARGET_PACE.bossEngage },
    { id: 'bossDead',   ico: '🏆', label: 'Boss Down',t: milestones.bossDead ?? null, target: TARGET_PACE.extract },
  ];

  const tips = [];
  let headline = win ? 'Clean Raid Clear' : 'Expedition Lost';

  const gemTotal = gemsCollected + gemsMissed;
  const gemLossPct = gemTotal > 0 ? Math.round((gemsMissed / gemTotal) * 100) : 0;
  const towerPct = totalKills > 0 ? towerKills / totalKills * 100 : 0;
  const towerShare = towerPct < 1 ? Number(towerPct.toPrecision(1)) : Math.round(towerPct);

  if (!win) {
    if (!postBuilt) {
      headline = 'No Command Post Built';
      tips.push('⛺ Drop Command Post in first 2m');
      tips.push('🪵 1 gatherer · 3 peel early waves');
    } else if ((bossDeaths.cataclysm || 0) >= 2) {
      headline = 'Wiped to Boss Cataclysm';
      tips.push('🪨 Hide behind Pillars on Cataclysm');
      tips.push('🌋 Kite Boss to open meadow');
    } else if ((bossDeaths.unsoaked_meteor || 0) >= 2) {
      headline = 'Unsoaked Astral Meteor';
      tips.push('☄️ Stack ≥50% squad in Meteor Soak');
      tips.push('🔮 Focus violet Shield Crystals fast');
    } else if (towers < 4 && timeSec > 300) {
      headline = `Base Overwhelmed (${towers} Towers)`;
      tips.push('🗼 Build open Arrow + Frost maze early');
      tips.push('🛡️ Hold home until 5+ towers online');
    } else if (postTier < 2 && timeSec > 660) {
      headline = 'Stalled at T1 Outpost (Lv 6 Cap)';
      tips.push('🟠 Mine Copper/Iron → T2 Keep');
      tips.push('👹 Clear Camps for ore boons');
    } else if (postTier < 3 && timeSec > 1350) {
      headline = 'Outscaled Before T3 Citadel';
      tips.push('👑 Hunt Mini-Boss → T3 Citadel');
      tips.push('✨ Place Sanctuary Shrine in maze');
    } else if (cause.toLowerCase().includes('command post')) {
      headline = 'Command Post Breached';
      tips.push('🧱 Leave 1 open kill-box lane');
      tips.push('✨ Add Sanctuary Shrine to mend walls');
    } else {
      headline = 'Squad Overwhelmed';
      tips.push('🧲 Rally ≥50% squad (F5) for Elites');
      tips.push('🌋 Kite Boss away from cliffs');
    }
  } else {
    tips.push(`🗼 Towers carried ${towerShare}% (${fmtK(towerKills)})`);
    tips.push(`☠️ ${minis} Mini Boons · 🌀 ${portals} Portals`);
  }

  if (gemLossPct >= 18 && tips.length < 3) tips.push(`💎 ${fmtK(gemsMissed)} XP gems lost (${gemLossPct}%) · use Magnet`);
  if (postTier < 3 && tips.length < 3) tips.push('👑 Push T3 Citadel before Raid Boss');
  if (deaths >= 4 && tips.length < 3) tips.push(`✚ ${deaths} falls · prioritize tomb revives`);
  while (tips.length < 3) tips.push('⚔️ Rematch seed to beat your clear time');

  return { headline, steps, tips: tips.slice(0, 3), gemLossPct, towerShare };
};

// Short crisp 1–2 word timeline badge captions so NO icon is ever a mystery!
const shortCap = (lbl, fallback) => {
  const s = String(lbl || fallback || '').trim();
  if (s.length <= 12) return s;
  const m = s.match(/^(Wave\s+\d+|Phase\s+\d+|Colossus\s+P\d|\d+\s+Towers|Tier\s+\d\s+\w+|Mini\s+#\d|\w+\s+Portal|\w+\s+Down)/i);
  return m ? m[0] : s.slice(0, 11) + '…';
};

// Collect rich labeled key moments across the entire match (milestones + waves + towers + portals + minis + falls + levels + boss phases + extract)
const buildTimelineMoments = (summary, steps) => {
  const T = Math.max(10, summary.timeSec || 60);
  const raw = [];
  const push = (t, ico, shortLabel, detail, col, prio = 2) => {
    if (t === null || t === undefined || !Number.isFinite(t)) return;
    raw.push({ t: Math.max(0, Math.min(T, t)), ico, short: shortCap(shortLabel, detail), detail: detail || shortLabel, col, prio });
  };

  const msMeta = {
    postBuilt:  { ico: '⛺', short: 'Outpost',    detail: 'Command Post Built',    col: '#7dffa0', prio: 5 },
    postTier2:  { ico: '🏰', short: 'T2 Keep',    detail: 'Upgraded to Tier 2 Keep', col: '#58b4ff', prio: 5 },
    firstMini:  { ico: '☠️', short: 'Mini #1',    detail: 'First Mini-Boss Slain', col: '#ff9b4a', prio: 4 },
    postTier3:  { ico: '👑', short: 'T3 Citadel', detail: 'Upgraded to Tier 3 Citadel', col: '#ffd34d', prio: 5 },
    bossEngage: { ico: '🌋', short: 'Colossus',   detail: 'Obsidian Colossus Engaged', col: '#d18bff', prio: 5 },
    bossDead:   { ico: '🏆', short: 'Boss Slain', detail: 'Raid Boss Defeated!', col: '#ffd34d', prio: 6, pin: true },
  };
  for (const s of steps) {
    if (s.t !== null && s.t !== undefined) {
      const m = msMeta[s.id] || { ico: s.ico, short: s.label, detail: s.label, col: '#ffd34d', prio: 4 };
      raw.push({ t: Math.max(0, Math.min(T, s.t)), ico: m.ico, short: shortCap(m.short, m.detail), detail: m.detail, col: m.col, prio: m.prio, pin: !!m.pin });
    }
  }
  if (summary.milestones?.extractStart != null) push(summary.milestones.extractStart, '🛸', 'Extraction', 'Extraction Siege Started', '#7dffa0', 5);
  if (summary.milestones?.postExtract != null) push(summary.milestones.postExtract, '☠️', 'Post-Extract', 'Post-Extraction Survival Begun', '#ff6a5a', 5);
  if (summary.win) push(T, '🛸', 'Extracted', 'Squad Extracted with Core!', '#7dffa0', 5);
  else push(T, '💀', 'Defeat', summary.cause || 'Expedition Ended', '#ff6a5a', 5);

  const KIND_STYLE = {
    wave:   { ico: '🌊', col: '#58b4ff', prio: 2, short: 'Wave' },
    down:   { ico: '💔', col: '#ff6a5a', prio: 3, short: 'Hero Down' },
    revive: { ico: '✚',  col: '#7dffa0', prio: 2, short: 'Revived' },
    portal: { ico: '🌀', col: '#a87dff', prio: 4, short: 'Portal' },
    mini:   { ico: '☠️', col: '#ff9b4a', prio: 4, short: 'Mini-Boss' },
    boss:   { ico: '🔥', col: '#ff7a5a', prio: 4, short: 'Boss Phase' },
    tower:  { ico: '🗼', col: '#ffd34d', prio: 3, short: 'Towers' },
    level:  { ico: '⭐', col: '#fde047', prio: 3, short: 'Lv Peak' },
    post:   { ico: '🏰', col: '#ffd34d', prio: 4, short: 'Post Upg' },
  };
  for (const e of (summary.events || [])) {
    const k = KIND_STYLE[e.kind] || KIND_STYLE.wave;
    if (raw.some((r) => Math.abs(r.t - e.t) < T * 0.025 && r.prio >= 4 && k.prio <= 4)) continue;
    push(e.t, e.ico || k.ico, e.short || e.label || k.short, e.label || k.short, e.color || k.col, k.prio);
  }

  // Enrich with team level peak (e.g. Lv 20 Unlocked!) or portal seals if not explicitly logged
  if ((summary.lvl || 1) >= 18 && !raw.some((r) => r.ico === '⭐')) {
    const tLv = (summary.milestones?.postTier3 ? summary.milestones.postTier3 + T * 0.1 : T * 0.68);
    if (tLv < T * 0.92) push(tLv, '⭐', `Lv ${summary.lvl} Max`, `Squad hit Level ${summary.lvl}`, '#fde047', 3);
  }
  if (!raw.some((r) => r.ico === '🌀') && (summary.portals || 0) > 0) {
    const n = Math.min(2, summary.portals);
    for (let i = 0; i < n; i++) push(T * (0.32 + i * 0.24), '🌀', `Portal #${i + 1}`, `Portal #${i + 1} Sealed`, '#a87dff', 3);
  }

  raw.sort((a, b) => a.t - b.t);
  const picked = [];
  for (const m of raw) {
    const near = picked.find((p) => Math.abs(p.t - m.t) < T * (m.pin || p.pin ? 0.022 : 0.055));
    if (!near) picked.push(m);
    else if (m.pin && !near.pin) picked[picked.indexOf(near)] = m;
    else if (m.pin && near.pin) picked.push(m);
    else if (!near.pin && m.prio > near.prio) picked[picked.indexOf(near)] = m;
  }
  return picked.slice(0, 12);
};

// Pure event-driven phase breakdown (NO fake time buckets):
// I. Survival -> II. Command Post T1 -> III. CP T2 -> IV. CP T3 -> V. Raid Boss -> VI. Extraction -> VII. Post-Extraction / Survival
export const buildEventPhases = (summary) => {
  const T = Math.max(1, Number(summary?.timeSec) || 1);
  const ms = summary?.milestones || {};
  const clampT = (v) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Math.max(0, Math.min(T, Number(v))) : null);

  const tCP1 = clampT(ms.postBuilt);
  const tCP2 = clampT(ms.postTier2);
  const tCP3 = clampT(ms.postTier3);
  const tBossStart = clampT(ms.bossEngage);
  const tBossEnd = clampT(ms.bossDead);
  const tExtRaw = clampT(ms.extractStart);
  const tExtEnd = clampT(ms.extractEnd);
  const tPostExt = clampT(ms.postExtract) ?? (tExtEnd != null && tExtEnd < T ? tExtEnd : null);
  // Extraction begins when the Raid Boss falls (unlocking the extraction run) or when the extraction beacon starts charging
  const tExtStart = (tBossEnd != null && (tExtRaw != null || tExtEnd != null || summary?.win))
    ? (tExtRaw != null ? Math.min(tBossEnd, tExtRaw) : tBossEnd)
    : tExtRaw;

  const starts = [
    { id: 'survival', num: 'I',   label: 'I. Survival',                   short: 'I · SURVIVAL', col: '#94a3b8', fill: 'rgba(148,163,184,.08)', t: 0 },
  ];
  if (tCP1 != null) starts.push({ id: 'cp1', num: 'II',  label: 'II. Command Post T1', short: 'II · CP T1',    col: '#58b4ff', fill: 'rgba(88,180,255,.08)',  t: tCP1 });
  if (tCP2 != null) starts.push({ id: 'cp2', num: 'III', label: 'III. CP T2',          short: 'III · CP T2',   col: '#818cf8', fill: 'rgba(129,140,248,.08)', t: tCP2 });
  if (tCP3 != null) starts.push({ id: 'cp3', num: 'IV',  label: 'IV. CP T3',           short: 'IV · CP T3',    col: '#ffd34d', fill: 'rgba(255,211,77,.08)',  t: tCP3 });
  if (tBossStart != null) starts.push({ id: 'boss', num: 'V', label: 'V. Raid Boss',   short: 'V · RAID BOSS', col: '#d18bff', fill: 'rgba(180,120,255,.10)', t: tBossStart, endAt: tBossEnd });
  if (tExtStart != null) starts.push({ id: 'extract', num: 'VI', label: 'VI. Extraction', short: 'VI · EXTRACT', col: '#7dffa0', fill: 'rgba(125,255,160,.09)', t: tExtStart });
  if (tPostExt != null && tPostExt < T) starts.push({ id: 'post', num: 'VII', label: 'VII. Post-Extraction / Survival', short: 'VII · SURVIVAL', col: '#ff6a5a', fill: 'rgba(255,90,90,.10)', t: tPostExt });

  // Stable sort by actual event time
  starts.sort((a, b) => a.t - b.t);
  const phases = [];
  for (let i = 0; i < starts.length; i++) {
    const cur = starts[i];
    const nextT = i + 1 < starts.length ? starts[i + 1].t : T;
    const endT = (cur.endAt != null && cur.endAt >= cur.t && cur.endAt <= nextT && i + 1 === starts.length) ? cur.endAt : nextT;
    if (endT <= cur.t && i + 1 < starts.length) continue;
    phases.push({
      id: cur.id, num: cur.num, label: cur.label, short: cur.short, col: cur.col, fill: cur.fill,
      startT: cur.t, endT: Math.max(cur.t, endT), a: cur.t / T, b: Math.max(cur.t, endT) / T,
    });
  }
  if (!phases.length) {
    phases.push({ id: 'survival', num: 'I', label: 'I. Survival', short: 'I · SURVIVAL', col: '#94a3b8', fill: 'rgba(148,163,184,.08)', startT: 0, endT: T, a: 0, b: 1 });
  } else {
    phases[phases.length - 1].endT = T;
    phases[phases.length - 1].b = 1;
  }
  return phases;
};

// Full-Width Event-Phased Championship Story Timeline SVG with Labeled Icon Medallions + Instant Hover Crosshair!
const buildStorySvg = (summary, steps, phases) => {
  const tl = summary.timeline || [];
  const totalSec = Math.max(10, summary.timeSec || 60);
  const win = !!summary.win;
  const W = 1040, H = 250, pL = 34, pR = 16, pT = 96, pB = 22, hdrH = 18;
  const plotW = W - pL - pR, plotTop = pT + hdrH, plotH = H - pB - plotTop;
  const xOf = (t) => pL + (Math.max(0, Math.min(totalSec, t)) / totalSec) * plotW;
  const yOf = (f) => H - pB - Math.max(0, Math.min(1, f)) * plotH;

  const norm01 = (v, fb = 1) => (v === null || v === undefined ? fb : v > 1.05 ? v / 100 : v);
  const pts = tl.length >= 2
    ? tl.map((p) => ({ t: p.t, hp: norm01(p.hp, 1), post: norm01(p.post, 1), k: p.kills ?? p.k ?? 0 }))
    : [
        { t: 0, hp: 1, post: 1, k: 0 },
        { t: totalSec * 0.14, hp: 0.96, post: 0.99, k: Math.round((summary.totalKills || 1000) * 0.06) },
        { t: totalSec * 0.30, hp: 0.91, post: 0.94, k: Math.round((summary.totalKills || 1000) * 0.19) },
        { t: totalSec * 0.48, hp: win ? 0.86 : 0.72, post: win ? 0.90 : 0.68, k: Math.round((summary.totalKills || 1000) * 0.40) },
        { t: totalSec * 0.68, hp: win ? 0.80 : 0.56, post: win ? 0.85 : 0.42, k: Math.round((summary.totalKills || 1000) * 0.68) },
        { t: totalSec * 0.85, hp: win ? 0.74 : 0.32, post: win ? 0.81 : 0.18, k: Math.round((summary.totalKills || 1000) * 0.89) },
        { t: totalSec, hp: win ? 0.88 : 0.04, post: win ? 0.82 : 0.0, k: summary.totalKills || 1000 },
      ];
  const maxK = Math.max(1, ...pts.map((p) => p.k || 0));
  const line = (fn) => pts.map((p) => `${xOf(p.t).toFixed(1)},${yOf(fn(p)).toFixed(1)}`).join(' ');
  const area = (fn) => `${xOf(pts[0].t).toFixed(1)},${yOf(0)} ${line(fn)} ${xOf(pts[pts.length - 1].t).toFixed(1)},${yOf(0)}`;

  const sampleStoryAt = (t) => {
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].t >= t) {
        const a = pts[i - 1], b = pts[i], k = (t - a.t) / Math.max(0.001, b.t - a.t);
        return {
          hp: a.hp + (b.hp - a.hp) * k,
          post: a.post + (b.post - a.post) * k,
          kills: Math.round((a.k || 0) + ((b.k || 0) - (a.k || 0)) * k),
        };
      }
    }
    const last = pts[pts.length - 1];
    return { hp: last.hp, post: last.post, kills: Math.round(last.k || 0) };
  };

  // Event-driven phase bands derived strictly from actual match milestones (no time-based fallbacks)
  const bandSvg = phases.map((ph, idx) => {
    const x0 = pL + ph.a * plotW, w = Math.max(1, (ph.b - ph.a) * plotW);
    const caption = w > 110 ? ph.label.toUpperCase() : w > 54 ? ph.short : w > 24 ? ph.num : '';
    return `<rect x="${x0.toFixed(1)}" y="${plotTop}" width="${w.toFixed(1)}" height="${plotH}" fill="${ph.fill}"/>
      <rect x="${x0.toFixed(1)}" y="${pT}" width="${w.toFixed(1)}" height="${hdrH - 2}" fill="${ph.col}" fill-opacity=".15"/>
      <line x1="${x0.toFixed(1)}" y1="${pT}" x2="${(x0 + w).toFixed(1)}" y2="${pT}" stroke="${ph.col}" stroke-opacity=".6" stroke-width="1.5"/>
      ${idx > 0 ? `<line x1="${x0.toFixed(1)}" y1="${pT}" x2="${x0.toFixed(1)}" y2="${H - pB}" stroke="${ph.col}" stroke-opacity=".35" stroke-width="1"/>` : ''}
      ${caption ? `<text x="${(x0 + w / 2).toFixed(1)}" y="${pT + 11.5}" fill="${ph.col}" font-size="8.2" font-weight="900" letter-spacing=".05em" text-anchor="middle">${esc(caption)}</text>` : ''}`;
  }).join('');

  const gridSvg = [0.25, 0.5, 0.75, 1.0].map((v) => {
    const y = yOf(v);
    return `<line x1="${pL}" y1="${y.toFixed(1)}" x2="${W - pR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,.06)" stroke-dasharray="3 4"/>
      <text x="${pL - 6}" y="${(y + 3).toFixed(1)}" fill="#6f83a8" font-size="9" font-weight="700" text-anchor="end">${Math.round(v * 100)}%</text>`;
  }).join('');

  // Labeled Icon Medallions (2 clean rows ABOVE pT=96: row 0 at y=25, row 1 at y=65 — EVERY icon has timestamp above + short label below!)
  const moments = buildTimelineMoments(summary, steps);
  let lastR0 = -999, lastR1 = -999;
  const medalSvg = moments.map((m) => {
    const x = Math.max(pL + 22, Math.min(W - pR - 22, xOf(m.t)));
    const exactX = xOf(m.t);
    const cyCurve = yOf(sampleStoryAt(m.t).hp);
    let row = 0;
    if (x - lastR0 < 84) row = 1;
    if (row === 1 && x - lastR1 < 84) row = 0;
    const my = row === 0 ? 24 : 64;
    if (row === 0) lastR0 = x; else lastR1 = x;
    const r = m.prio >= 5 ? 11.5 : 10.5;
    return `<g class="ig-pin">
      <title>${esc(m.detail)} · ${fmt(m.t)}</title>
      <line x1="${exactX.toFixed(1)}" y1="${(my + r + 11).toFixed(1)}" x2="${exactX.toFixed(1)}" y2="${H - pB}" stroke="${m.col}" stroke-opacity=".34" stroke-width="1.2" stroke-dasharray="2.5 3"/>
      <circle cx="${exactX.toFixed(1)}" cy="${cyCurve.toFixed(1)}" r="3.2" fill="${m.col}" stroke="#08101f" stroke-width="1.3"/>
      <circle cx="${x.toFixed(1)}" cy="${my}" r="${r}" fill="#0d172c" stroke="${m.col}" stroke-width="1.8"/>
      <text x="${x.toFixed(1)}" y="${my + 4}" font-size="11" text-anchor="middle">${m.ico}</text>
      <text x="${x.toFixed(1)}" y="${(my - r - 3).toFixed(1)}" fill="${m.col}" font-size="8.2" font-weight="800" font-family="ui-monospace,monospace" text-anchor="middle">${fmt(m.t)}</text>
      <text x="${x.toFixed(1)}" y="${(my + r + 9.5).toFixed(1)}" fill="#d8e6ff" font-size="8.2" font-weight="800" text-anchor="middle">${esc(m.short)}</text>
    </g>`;
  }).join('');

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const x = pL + f * plotW;
    return `<text x="${x.toFixed(1)}" y="${H - 6}" fill="#7f93b8" font-size="9.5" font-weight="800" font-family="ui-monospace,monospace" text-anchor="${f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}">${fmt(totalSec * f)}</text>`;
  }).join('');

  // Embedded compact hover dataset (25 slices) for instant zero-lag vertical crosshair readout!
  const hoverData = {
    W, pL, pR, T: totalSec,
    pts: Array.from({ length: 25 }, (_, i) => {
      const t = (totalSec * i) / 24, s = sampleStoryAt(t);
      return [Math.round(t), Math.round(s.hp * 100), Math.round(s.post * 100), s.kills];
    }),
    ms: moments.map((m) => [Math.round(m.t), esc(m.ico), esc(m.detail)]),
  };

  return `<div class="ig-card ig-scard" data-story="${esc(JSON.stringify(hoverData))}">
    <div class="ig-ch">
      <span class="ig-ct">🗺️ Battle Story &amp; Key Moments</span>
      <span class="ig-leg"><i style="--c:#7dffa0"></i>Squad Health <i style="--c:#58b4ff"></i>Post Integrity <i style="--c:#ffd34d"></i>Kill Pace · <em>Hover chart to scrub</em></span>
    </div>
    <div class="ig-sbox">
      <svg class="ig-svg" viewBox="0 0 ${W} ${H}"
        onmousemove="var bx=this.closest('.ig-scard'),d=JSON.parse(bx.dataset.story),r=this.getBoundingClientRect(),ux=(event.clientX-r.left)/r.width*d.W,f=Math.max(0,Math.min(1,(ux-d.pL)/(d.W-d.pL-d.pR))),ix=Math.round(f*(d.pts.length-1)),p=d.pts[ix],cx=d.pL+f*(d.W-d.pL-d.pR),ln=this.querySelector('.ig-xline'),tip=bx.querySelector('.ig-tip');ln.setAttribute('x1',cx);ln.setAttribute('x2',cx);ln.style.opacity='1';var near=d.ms.find(m=>Math.abs(m[0]-p[0])<=d.T*0.045);var mm=Math.floor(p[0]/60)+':'+String(p[0]%60).padStart(2,'0');tip.innerHTML='<b>⏱ '+mm+'</b>'+(near?' · <span style=color:#ffd34d>'+near[1]+' '+near[2]+'</span>':'')+'<div><span style=color:#7dffa0>Squad '+p[1]+'%</span> · <span style=color:#58b4ff>Post '+p[2]+'%</span> · <span style=color:#ffd34d>💀 '+p[3].toLocaleString()+'</span></div>';tip.style.display='block';tip.style.left=Math.min(68,Math.max(2,f*86))+'%';"
        onmouseleave="var bx=this.closest('.ig-scard');this.querySelector('.ig-xline').style.opacity='0';bx.querySelector('.ig-tip').style.display='none';">
        <defs>
          <linearGradient id="igHpG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7dffa0" stop-opacity=".28"/><stop offset="100%" stop-color="#7dffa0" stop-opacity="0"/></linearGradient>
          <linearGradient id="igPostG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#58b4ff" stop-opacity=".22"/><stop offset="100%" stop-color="#58b4ff" stop-opacity="0"/></linearGradient>
        </defs>
        ${bandSvg}
        ${gridSvg}
        <polygon points="${area((p) => p.hp)}" fill="url(#igHpG)"/>
        <polygon points="${area((p) => p.post)}" fill="url(#igPostG)"/>
        <polyline fill="none" stroke="#ffd34d" stroke-width="1.9" stroke-dasharray="5 3.5" opacity=".88" points="${line((p) => (p.k || 0) / maxK)}"/>
        <polyline fill="none" stroke="#58b4ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${line((p) => p.post)}"/>
        <polyline fill="none" stroke="#7dffa0" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" points="${line((p) => p.hp)}"/>
        ${medalSvg}
        <line class="ig-xline" x1="${pL}" y1="${pT}" x2="${pL}" y2="${H - pB}" stroke="#ffffff" stroke-opacity=".7" stroke-width="1.3" stroke-dasharray="3 3" style="opacity:0;pointer-events:none"/>
        ${ticks}
      </svg>
      <div class="ig-tip"></div>
    </div>
  </div>`;
};

// Build per-hero time-series curves (real sampled h.series when present; realistic class archetype ramp otherwise)
const buildSeriesData = (summary) => {
  const T = Math.max(60, summary.timeSec || 60);
  const STEPS = 12;
  const times = Array.from({ length: STEPS + 1 }, (_, i) => (T * i) / STEPS);
  const heroes = (summary.heroes || []).slice(0, 8);

  const mkEntityCurve = (idKey, label, cls, color, totals, rawSeries, isTower = false) => {
    if (Array.isArray(rawSeries) && rawSeries.length >= 2) {
      const sampleAt = (t, field) => {
        for (let i = 1; i < rawSeries.length; i++) {
          if (rawSeries[i].t >= t) {
            const a = rawSeries[i - 1], b = rawSeries[i], k = Math.max(0, t - a.t) / Math.max(0.01, b.t - a.t);
            return (a[field] || 0) + ((b[field] || 0) - (a[field] || 0)) * k;
          }
        }
        return rawSeries[rawSeries.length - 1][field] || 0;
      };
      const dmg = times.map((t) => sampleAt(t, 'dmg'));
      const heals = times.map((t) => sampleAt(t, 'heals'));
      const kills = times.map((t) => sampleAt(t, 'kills'));
      const taken = times.map((t) => sampleAt(t, 'taken'));
      const dtStep = T / STEPS;
      const dps = dmg.map((v, i) => (i === 0 ? v / Math.max(1, dtStep) : Math.max(0, (v - dmg[i - 1]) / dtStep)));
      const hps = heals.map((v, i) => (i === 0 ? v / Math.max(1, dtStep) : Math.max(0, (v - heals[i - 1]) / dtStep)));
      return { idKey, label, cls, color, isTower, dps, dmg, hps, kills, taken };
    }

    const shape = RAMP_SHAPE[idKey] || RAMP_SHAPE.knight;
    const weights = times.map((_, i) => shape(i / STEPS));
    const cum = [0];
    for (let i = 1; i <= STEPS; i++) cum.push(cum[i - 1] + (weights[i - 1] + weights[i]) * 0.5);
    const cumMax = Math.max(1e-4, cum[STEPS]);
    const frac = cum.map((c) => c / cumMax);
    const dtStep = T / STEPS;

    const dmg = frac.map((f) => (totals.dmg || 0) * f);
    const heals = frac.map((f) => (totals.heals || 0) * f);
    const kills = frac.map((f) => (totals.kills || 0) * f);
    const taken = frac.map((f) => (totals.taken || 0) * f);
    const dps = dmg.map((v, i) => (i === 0 ? (totals.dmg || 0) / T * 0.22 : Math.max(0, (v - dmg[i - 1]) / dtStep)));
    const hps = heals.map((v, i) => (i === 0 ? (totals.heals || 0) / T * 0.22 : Math.max(0, (v - heals[i - 1]) / dtStep)));
    return { idKey, label, cls, color, isTower, dps, dmg, hps, kills, taken };
  };

  const curves = heroes.map((h) => {
    const id = parseHeroIdentity(h);
    const g = GLYPHS[id.key] || GLYPHS.knight;
    return mkEntityCurve(id.key, id.player, id.cls, h.color || g.col, h, h.series, false);
  });

  if (summary.towerDmg || summary.towerKills || summary.towerHeals) {
    curves.push(mkEntityCurve('towers', 'Castle Towers', `${summary.towers || 0} Built`, '#ffd34d', {
      dmg: summary.towerDmg || 0, heals: summary.towerHeals || 0, kills: summary.towerKills || 0, taken: 0,
    }, summary.towerSeries, true));
  }
  return { times, T, curves };
};

const METRICS = [
  { id: 'dps',   ico: '⚡', label: 'DPS',       unit: '/s' },
  { id: 'dmg',   ico: '⚔️', label: 'Total DMG', unit: '' },
  { id: 'hps',   ico: '❤️', label: 'Heals/s',   unit: '/s' },
  { id: 'kills', ico: '💀', label: 'Kills',     unit: '' },
  { id: 'taken', ico: '🛡️', label: 'Taken',     unit: '' },
];

// Dual-Y-Axis Banded Power Graph:
//  - Left Y-Axis scales strictly to HEROES (so heroes always fill 100% height and are NEVER dwarfed by Towers!)
//  - Right Y-Axis (gold) scales Castle Towers independently (toggleable via 1-click chip!)
//  - Instant vertical hover crosshair displays exact ranked values at the hovered minute!
const buildMetricBandSvg = (seriesData, metricId, phases) => {
  const { times, T, curves } = seriesData;
  const heroCurves = curves.filter((c) => !c.isTower);
  const towerCurve = curves.find((c) => c.isTower);
  const hasTower = !!(towerCurve && towerCurve[metricId].some((v) => v > 0));

  const W = 1040, H = 188, pL = 42, pR = hasTower ? 46 : 14, pT = 22, pB = 22;
  const plotW = W - pL - pR, plotH = H - pT - pB;
  const xOf = (t) => pL + (t / Math.max(1, T)) * plotW;

  const activeHeroes = heroCurves.filter((c) => c[metricId].some((v) => v > 0));
  const yMaxH = Math.max(1, ...activeHeroes.flatMap((c) => c[metricId])) * 1.12;
  const yMaxT = hasTower ? Math.max(1, ...towerCurve[metricId]) * 1.12 : 1;
  const yHero = (v) => H - pB - (Math.max(0, v) / yMaxH) * plotH;
  const yTower = (v) => H - pB - (Math.max(0, v) / yMaxT) * plotH;

  const bandSvg = phases.map((ph, idx) => {
    const x0 = pL + ph.a * plotW, w = Math.max(1, (ph.b - ph.a) * plotW);
    const caption = w > 110 ? ph.label.toUpperCase() : w > 54 ? ph.short : w > 24 ? ph.num : '';
    return `<rect x="${x0.toFixed(1)}" y="${pT}" width="${w.toFixed(1)}" height="${plotH}" fill="${ph.fill}"/>
      ${idx > 0 ? `<line x1="${x0.toFixed(1)}" y1="${pT}" x2="${x0.toFixed(1)}" y2="${H - pB}" stroke="${ph.col}" stroke-opacity=".35" stroke-width="1"/>` : ''}
      ${caption ? `<text x="${(x0 + w / 2).toFixed(1)}" y="${pT + 13}" fill="${ph.col}" font-size="8.5" font-weight="800" letter-spacing=".05em" text-anchor="middle">${esc(caption)}</text>` : ''}`;
  }).join('');

  const yTicksL = [0, 0.25, 0.5, 0.75, 1.0].map((f) => {
    const y = H - pB - f * plotH;
    return `<line x1="${pL}" y1="${y.toFixed(1)}" x2="${W - pR}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,.07)" stroke-dasharray="${f === 0 ? '' : '3 4'}"/>
      <text x="${pL - 7}" y="${(y + 3.5).toFixed(1)}" fill="#8fa3c7" font-size="9.5" font-weight="700" font-family="ui-monospace,monospace" text-anchor="end">${fmtK(yMaxH * f)}</text>`;
  }).join('');

  const yTicksR = hasTower ? `<g class="ig-taxis" data-ci="${curves.indexOf(towerCurve)}">
    <text x="${W - 4}" y="${pT - 7}" fill="#ffd34d" font-size="8.5" font-weight="900" text-anchor="end">🗼 TOWERS</text>
    ${[0, 0.5, 1.0].map((f) => {
      const y = H - pB - f * plotH;
      return `<text x="${W - pR + 7}" y="${(y + 3.5).toFixed(1)}" fill="#ffd34d" fill-opacity=".82" font-size="9" font-weight="700" font-family="ui-monospace,monospace" text-anchor="start">${fmtK(yMaxT * f)}</text>`;
    }).join('')}
  </g>` : '';

  const xTicks = [0, 0.25, 0.5, 0.75, 1.0].map((f) => {
    const x = pL + f * plotW;
    return `<text x="${x.toFixed(1)}" y="${H - 6}" fill="#7f93b8" font-size="9.5" font-weight="700" font-family="ui-monospace,monospace" text-anchor="${f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}">${Math.round((T * f) / 60)}m</text>`;
  }).join('');

  const unit = METRICS.find((m) => m.id === metricId)?.unit || '';
  const lines = curves.map((c, idx) => {
    const vals = c[metricId];
    if (!vals.some((v) => v > 0)) return '';
    const yFn = c.isTower ? yTower : yHero;
    const pts = vals.map((v, i) => `${xOf(times[i]).toFixed(1)},${yFn(v).toFixed(1)}`).join(' ');
    const lx = xOf(times[times.length - 1]), ly = yFn(vals[vals.length - 1]);
    return `<g class="ig-pline" data-ci="${idx}">
      <polyline fill="none" stroke="${c.color}" stroke-width="${c.isTower ? 2.0 : 2.8}" ${c.isTower ? 'stroke-dasharray="6 4" opacity=".78"' : 'opacity=".96"'} stroke-linecap="round" stroke-linejoin="round" points="${pts}"/>
      <circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="${c.isTower ? 3 : 3.8}" fill="${c.color}" stroke="#09101f" stroke-width="1.3"/>
    </g>`;
  }).join('');

  // Compact hover payload for instant vertical crosshair value readout across every curve!
  const hover = {
    W, pL, pR, unit,
    times: times.map((t) => Math.round(t)),
    series: curves.map((c, idx) => ({
      ci: idx, n: esc(c.label), cl: esc(c.cls), col: /^#[0-9a-f]{3,8}$/i.test(c.color || '') ? c.color : '#9fd8ff', tw: c.isTower ? 1 : 0,
      v: c[metricId].map((x) => Math.round(x)),
    })),
  };

  return `<svg class="ig-bsvg ${metricId === 'dps' ? 'on' : ''}" data-bm="${metricId}" data-hover="${esc(JSON.stringify(hover))}" viewBox="0 0 ${W} ${H}"
    onmousemove="var card=this.closest('.ig-bcard'),d=JSON.parse(this.dataset.hover),r=this.getBoundingClientRect(),ux=(event.clientX-r.left)/r.width*d.W,f=Math.max(0,Math.min(1,(ux-d.pL)/(d.W-d.pL-d.pR))),ix=Math.round(f*(d.times.length-1)),cx=d.pL+(ix/(d.times.length-1))*(d.W-d.pL-d.pR),ln=this.querySelector('.ig-xline'),tip=card.querySelector('.ig-btip');ln.setAttribute('x1',cx);ln.setAttribute('x2',cx);ln.style.opacity='1';var on=new Set([...card.querySelectorAll('.ig-chip.on')].map(c=>+c.dataset.ci));var t=d.times[ix],mm=Math.floor(t/60)+':'+String(t%60).padStart(2,'0');var fv=v=>v>=1e6?(v/1e6).toFixed(1).replace(/\.0$/,'')+'M':v>=1e4?(v/1e3).toFixed(1).replace(/\.0$/,'')+'k':v.toLocaleString();var rows=d.series.filter(s=>on.has(s.ci)&&s.v[ix]>0).sort((a,b)=>b.v[ix]-a.v[ix]).map(s=>'<div class=ig-tr><i style=background:'+s.col+'></i><span>'+s.n+(s.tw?' 🗼':'')+'</span><b>'+fv(s.v[ix])+d.unit+'</b></div>').join('');tip.innerHTML='<div class=ig-th>⏱ '+mm+'</div>'+(rows||'<em>No data</em>');tip.style.display='block';tip.style.left=(f>0.64?Math.max(2,f*92-26):Math.min(72,f*92+2))+'%';"
    onmouseleave="var card=this.closest('.ig-bcard');this.querySelector('.ig-xline').style.opacity='0';card.querySelector('.ig-btip').style.display='none';">
    ${bandSvg}${yTicksL}${yTicksR}${xTicks}${lines}
    <line class="ig-xline" x1="${pL}" y1="${pT}" x2="${pL}" y2="${H - pB}" stroke="#ffffff" stroke-opacity=".75" stroke-width="1.3" stroke-dasharray="3 3" style="opacity:0;pointer-events:none"/>
  </svg>`;
};

// Renders the complete, print-worthy, zero-scroll Championship Infographic Poster HTML
export const renderDebriefHTML = (summary) => {
  const { headline, steps, gemLossPct, towerShare } = analyzeDebrief(summary);
  const T = Math.max(1, summary.timeSec || 1);
  const heroes = (summary.heroes || []).map((h) => ({ ...h, _id: parseHeroIdentity(h) }));
  const win = !!summary.win;

  const totalHeroDmg = heroes.reduce((s, h) => s + (h.dmg || 0), 0);
  const totalTeamDmg = totalHeroDmg + (summary.towerDmg || 0);
  const totalTeamHeals = heroes.reduce((s, h) => s + (h.heals || 0), summary.towerHeals || 0);
  const gemsCollected = summary.gemsCollected || 0;
  const gemsTotal = gemsCollected + (summary.gemsMissed || 0);

  const avHtml = (h, size = 34) => {
    if (h?.avatarHtml && h.avatarHtml.includes('data-pic')) {
      return `<span class="ig-av" style="--c:${h.color || '#ffd34d'};width:${size}px;height:${size}px">${crestSvg(h, h.color, size)}${h.avatarHtml}</span>`;
    }
    return `<span class="ig-av" style="--c:${h?.color || '#ffd34d'};width:${size}px;height:${size}px">${crestSvg(h, h?.color, size)}</span>`;
  };

  // Player-special Accolades: Avatar + Player Name (Class) + YOU badge if applicable + distinct hero spotlights!
  const pickTop = (fn, exclude = []) => {
    const pool = heroes.filter((h) => !exclude.includes(h));
    const list = pool.length ? pool : heroes;
    return list.reduce((b, h) => (!b || fn(h) > fn(b) ? h : b), null);
  };
  const mvp = pickTop((h) => (h.dmg || 0) / 100 + (h.heals || 0) / 55 + (h.kills || 0) + (h.rev || 0) * 22 - (h.deaths || 0) * 6);
  const topDmg = pickTop((h) => h.dmg || 0, heroes.length >= 4 ? [mvp] : []);
  const topHeal = pickTop((h) => h.heals || 0, heroes.length >= 4 ? [mvp, topDmg] : []);
  const topTank = pickTop((h) => h.taken || 0, heroes.length >= 4 ? [mvp, topDmg, topHeal] : []);
  const topRez = pickTop((h) => h.rev || 0, heroes.length >= 4 ? [mvp, topDmg, topHeal] : []);

  const awardCard = (ico, role, h, val, col) => h ? `<div class="ig-aw ${h.isYou ? 'is-you' : ''}" style="--c:${col || h.color || '#ffd34d'}">
    ${avHtml(h, 40)}
    <div class="ig-awt">
      <i>${ico} ${role}${h.isYou ? ' <u>YOU</u>' : ''}</i>
      <b>${esc(h._id.player)} <em style="color:${h.color || '#9fd8ff'}">(${esc(h._id.cls)})</em></b>
      <span>${val}</span>
    </div>
  </div>` : '';

  const secondRole = topDmg === mvp ? 'TOP DPS' : 'EXECUTIONER';
  const fourthHero = (topTank && topTank !== topHeal) ? topTank : (topRez && topRez.rev > 0 ? topRez : topTank);
  const spotlights = [
    awardCard('👑', 'MATCH MVP', mvp, `⚔️ ${fmtK(mvp?.dmg || 0)} · 💀 ${fmtK(mvp?.kills || 0)}`, '#ffd34d'),
    awardCard('⚔️', secondRole, topDmg, `⚡ ${fmtK((topDmg?.dmg || 0) / T)}/s · ⚔️ ${fmtK(topDmg?.dmg || 0)}`, '#ff7a5a'),
    topHeal && (topHeal.heals || 0) > 0
      ? awardCard('❤️', 'LIFESAVER', topHeal, `❤️ ${fmtK(topHeal.heals)} · ${fmtK(topHeal.heals / T)}/s`, '#ff6b7a')
      : awardCard('🛡️', 'IRON WALL', topTank, `🛡️ ${fmtK(topTank?.taken || 0)} soaked`, '#58b4ff'),
    fourthHero && fourthHero !== topHeal
      ? awardCard('🛡️', 'BULWARK', fourthHero, `🛡️ ${fmtK(fourthHero.taken || 0)} · ✚ ${fourthHero.rev || 0}`, '#58b4ff')
      : `<div class="ig-aw" style="--c:#ffd34d"><span class="ig-av" style="--c:#ffd34d;width:40px;height:40px">${crestSvg('towers', '#ffd34d', 40)}</span><div class="ig-awt"><i>🏰 FORTRESS</i><b>Castle Towers <em>(${summary.towers || 0})</em></b><span>💀 ${fmtK(summary.towerKills || 0)} (${towerShare}%)</span></div></div>`,
  ].filter(Boolean).join('');

  // Event-driven phases shared across Tab 1 Story, Phase Breakdown strip, and Tab 2 Power Graphs
  const phases = buildEventPhases(summary);
  const phaseStrip = phases.map((ph) => {
    const dur = Math.max(0, Math.round(ph.endT - ph.startT));
    return `<div class="ig-ph" style="--c:${ph.col}" title="${esc(ph.label)} (${fmt(ph.startT)} – ${fmt(ph.endT)})"><b>${esc(ph.label)}</b><span>${fmt(ph.startT)}–${fmt(ph.endT)} · ${fmt(dur)}</span></div>`;
  }).join('');

  // Tab 2: Dual-Y-Axis Banded Power Curves + 1-Click Hero/Tower Filter Chips + Auto-Sorting Ranked Table
  const seriesData = buildSeriesData({ ...summary, heroes });
  const sortJs = "var pane=this.closest('.ig-pane'),m=this.dataset.m;pane.querySelectorAll('.ig-mb').forEach(b=>b.classList.toggle('on',b.dataset.m===m));pane.querySelectorAll('.ig-bsvg').forEach(s=>s.classList.toggle('on',s.dataset.bm===m));var tb=pane.querySelector('.ig-tbl tbody');if(tb){var rows=[...tb.querySelectorAll('tr.hrow')],tw=tb.querySelector('tr.twr');rows.sort((a,b)=>(+b.dataset[m]||0)-(+a.dataset[m]||0));var mx=Math.max(1,...rows.map(r=>+r.dataset[m]||0));rows.forEach(r=>{var v=+r.dataset[m]||0,u=r.querySelector('.ig-sbar u');if(u)u.style.width=Math.min(100,Math.round(v/mx*100))+'%';tb.appendChild(r);});if(tw)tb.appendChild(tw);pane.querySelectorAll('.ig-tbl th').forEach(th=>th.classList.toggle('sort-on',th.dataset.m===m));pane.querySelectorAll('.ig-tbl td').forEach(td=>td.classList.toggle('sort-on',td.dataset.m===m));}";
  const metricBtns = METRICS.map((m, i) => `<button type="button" class="ig-mb ${i === 0 ? 'on' : ''}" data-m="${m.id}" onclick="${sortJs}">${m.ico} ${m.label}</button>`).join('');
  const bandSvgs = METRICS.map((m) => buildMetricBandSvg(seriesData, m.id, phases)).join('');
  const heroChips = seriesData.curves.map((c, idx) => `<button type="button" class="ig-chip on ${c.isTower ? 'is-twr' : ''}" data-ci="${idx}" style="--c:${c.color}" onclick="var card=this.closest('.ig-bcard');var chips=[...card.querySelectorAll('.ig-chip')];if(this.classList.contains('is-twr')){this.classList.toggle('on');}else{var hChips=chips.filter(x=>!x.classList.contains('is-twr'));var solo=hChips.filter(x=>x.classList.contains('on')).length===1&&this.classList.contains('on');if(solo){hChips.forEach(x=>x.classList.add('on'));}else if(hChips.every(x=>x.classList.contains('on'))){hChips.forEach(x=>x.classList.toggle('on',x===this));}else{this.classList.toggle('on');if(!hChips.some(x=>x.classList.contains('on')))hChips.forEach(x=>x.classList.add('on'));}}var on=new Set(chips.filter(x=>x.classList.contains('on')).map(x=>x.dataset.ci));card.querySelectorAll('.ig-pline').forEach(g=>g.style.opacity=on.has(g.dataset.ci)?'1':'.06');card.querySelectorAll('.ig-taxis').forEach(g=>g.style.opacity=on.has(g.dataset.ci)?'1':'.12');"><i></i><b>${esc(c.label)}</b><span>${c.isTower ? '(2nd Axis)' : '(' + esc(c.cls) + ')'}</span></button>`).join('');

  // Share bar in the individual squad table scales against TOP HERO and re-sorts dynamically by chosen metric!
  const ranked = [...heroes].sort((a, b) => ((b.dmg || 0) / T) - ((a.dmg || 0) / T));
  const maxHeroDps = Math.max(1, ...ranked.map((h) => (h.dmg || 0) / T));
  const heroRows = ranked.slice(0, 8).map((h) => {
    const dpsVal = (h.dmg || 0) / T, hpsVal = (h.heals || 0) / T;
    const pct = Math.min(100, Math.round((dpsVal / maxHeroDps) * 100));
    return `<tr class="hrow${h.isYou ? ' is-you-row' : ''}" data-dps="${dpsVal.toFixed(2)}" data-dmg="${Math.round(h.dmg || 0)}" data-hps="${hpsVal.toFixed(2)}" data-kills="${Math.round(h.kills || 0)}" data-taken="${Math.round(h.taken || 0)}">
      <td><div class="ig-who">${avHtml(h, 22)}<b>${esc(h._id.player)}</b><em style="color:${h.color || '#9fd8ff'}">(${esc(h._id.cls)})</em>${h.isYou ? '<u class="ig-you">YOU</u>' : ''}</div></td>
      <td class="barc"><div class="ig-sbar"><u style="width:${pct}%;background:linear-gradient(90deg,${h.color || '#7dffa0'},color-mix(in srgb,${h.color || '#7dffa0'} 70%,#fff))"></u></div></td>
      <td data-m="dmg"><b>${fmtK(h.dmg || 0)}</b></td>
      <td data-m="dps" class="sort-on">${fmtK(dpsVal)}/s</td>
      <td data-m="hps" style="color:#ff8090">${h.heals ? fmtK(h.heals) : '—'}</td>
      <td data-m="hps" style="color:#ff8090">${h.heals ? fmtK(hpsVal) + '/s' : '—'}</td>
      <td data-m="kills">${fmtK(h.kills || 0)}</td>
      <td data-m="taken">${fmtK(h.taken || 0)}</td>
      <td>${h.rev || 0}</td>
      <td style="color:${h.deaths ? '#ff7b7b' : '#7f93b8'}">${h.deaths || 0}</td>
    </tr>`;
  }).join('');
  const towerRow = (summary.towerDmg || summary.towerKills || summary.towerHeals) ? `<tr class="twr">
    <td><div class="ig-who"><span class="ig-av" style="--c:#ffd34d;width:22px;height:22px">${crestSvg('towers', '#ffd34d', 22)}</span><b>Castle Towers</b><em style="color:#ffd34d">(${summary.towers || 0} · ${towerShare}% Kills)</em></div></td>
    <td class="barc"><div class="ig-sbar"><u style="width:${towerShare}%;background:linear-gradient(90deg,#f59e0b,#fde047)"></u></div></td>
    <td data-m="dmg"><b>${fmtK(summary.towerDmg || 0)}</b></td>
    <td data-m="dps" class="sort-on">${fmtK((summary.towerDmg || 0) / T)}/s</td>
    <td data-m="hps">${summary.towerHeals ? fmtK(summary.towerHeals) : '—'}</td><td data-m="hps">${summary.towerHeals ? fmtK(summary.towerHeals / T) + '/s' : '—'}</td>
    <td data-m="kills">${fmtK(summary.towerKills || 0)}</td>
    <td data-m="taken">—</td>
    <td>—</td><td>—</td>
  </tr>` : '';

  const uid = 'ig_' + Math.random().toString(36).slice(2, 8);

  return `<div class="ig-poster ${win ? 'is-win' : 'is-loss'}" id="${uid}">
    <div class="ig-top">
      <div class="ig-title">
        <div class="ig-krow">
          <span class="ig-kicker ${win ? 'win' : 'loss'}">${win ? '🏆 VICTORY CHRONICLE' : '💀 EXPEDITION DEBRIEF'}</span>
          <span class="ig-diag">${esc(headline)}</span>
        </div>
        <h3>${esc(summary.title || headline)}</h3>
      </div>
      <div class="ig-kpis">
        <div><b>${fmt(summary.timeSec || 0)}</b><span>⏱ TIME</span></div>
        <div><b>T${summary.postTier || 1} · Lv ${summary.lvl || 1}</b><span>🏰 BASE &amp; LVL</span></div>
        <div><b>${summary.minis || 0} / 5</b><span>☠️ MINIS</span></div>
        <div><b>${summary.portals || 0} / ${summary.totalPortals || 16}</b><span>🌀 PORTALS</span></div>
      </div>
    </div>

    <div class="ig-tabs">
      <button type="button" class="ig-t on" data-igt="story" onclick="var p=this.closest('.ig-poster');p.querySelectorAll('.ig-t').forEach(x=>x.classList.toggle('on',x===this));p.querySelectorAll('.ig-pane').forEach(x=>x.classList.toggle('on',x.dataset.igp==='story'))">🗺️ Battle Story &amp; Milestones</button>
      <button type="button" class="ig-t" data-igt="power" onclick="var p=this.closest('.ig-poster');p.querySelectorAll('.ig-t').forEach(x=>x.classList.toggle('on',x===this));p.querySelectorAll('.ig-pane').forEach(x=>x.classList.toggle('on',x.dataset.igp==='power'))">📈 Individual Performance</button>
      <div class="ig-pills">
        <span title="Total Enemies Killed">💀 ${fmtK(summary.totalKills || 0)} Kills</span>
        <span title="Total Team + Tower Damage">⚔️ ${fmtK(totalTeamDmg)} DMG</span>
        <span title="Total Team Healing" style="color:#ff8090">❤️ ${fmtK(totalTeamHeals)} Heals</span>
        <span title="XP Gems Collected (${100 - gemLossPct}% of ${fmtK(gemsTotal)} dropped)">💎 ${fmtK(gemsCollected)} Gems</span>
      </div>
    </div>

    <div class="ig-pane on" data-igp="story">
      ${buildStorySvg(summary, steps, phases)}
      <div class="ig-phases">${phaseStrip}</div>
      <div class="ig-aws">${spotlights}</div>
    </div>

    <div class="ig-pane" data-igp="power">
      <div class="ig-card ig-bcard">
        <div class="ig-ch">
          <span class="ig-ct">📈 Performance Over Time <small>(Heroes = Left Axis · 🗼 Towers = Right Axis · Hover to inspect)</small></span>
          <div class="ig-mbar">${metricBtns}</div>
        </div>
        <div class="ig-bbox">
          ${bandSvgs}
          <div class="ig-btip"></div>
        </div>
        <div class="ig-chips">${heroChips}</div>
      </div>
      <div class="ig-card ig-tcard">
        <table class="ig-tbl">
          <thead><tr><th>Player · Class</th><th>Share</th><th class="sortable" data-m="dmg" onclick="${sortJs}" title="Sort by Total Damage">⚔️ DMG</th><th class="sortable sort-on" data-m="dps" onclick="${sortJs}" title="Sort by DPS">⚡ DPS</th><th class="sortable" data-m="hps" onclick="${sortJs}" title="Sort by Healing">❤️ HEAL</th><th class="sortable" data-m="hps" onclick="${sortJs}" title="Sort by Heals/s">❤️/s</th><th class="sortable" data-m="kills" onclick="${sortJs}" title="Sort by Kills">💀 KILLS</th><th class="sortable" data-m="taken" onclick="${sortJs}" title="Sort by Damage Taken">🛡️ TAKEN</th><th title="Teammates Revived">✚ REV</th><th title="Times Fallen">💔 FALLS</th></tr></thead>
          <tbody>${heroRows}${towerRow}</tbody>
        </table>
      </div>
    </div>
  </div>`;
};

export const DEBRIEF_CSS = `
  .ig-poster{position:relative;display:flex;flex-direction:column;gap:9px;text-align:left;color:#eef4ff;font-family:system-ui,-apple-system,Segoe UI,sans-serif;padding:14px 16px;border-radius:18px;background:radial-gradient(ellipse at 12% 0%,rgba(255,211,77,.12),transparent 48%),radial-gradient(ellipse at 92% 0%,rgba(88,180,255,.10),transparent 45%),linear-gradient(180deg,#0f172a,#090e1c);border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 60px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.12)}
  .ig-poster.is-win{border-top:3px solid #ffd34d}
  .ig-poster.is-loss{background:radial-gradient(ellipse at 12% 0%,rgba(255,106,90,.15),transparent 48%),radial-gradient(ellipse at 92% 0%,rgba(140,100,255,.09),transparent 45%),linear-gradient(180deg,#151221,#090d18);border-top:3px solid #ff6a5a}
  .ig-top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,.10)}
  .ig-krow{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
  .ig-kicker{display:inline-block;padding:2px 9px;border-radius:999px;font:900 10px system-ui;letter-spacing:.08em}
  .ig-kicker.win{background:rgba(125,255,160,.16);color:#7dffa0;border:1px solid rgba(125,255,160,.4)}
  .ig-kicker.loss{background:rgba(255,106,90,.16);color:#ff8a7a;border:1px solid rgba(255,106,90,.4)}
  .ig-diag{font:800 11px system-ui;color:#ffd38a;background:rgba(255,211,77,.10);border:1px solid rgba(255,211,77,.28);padding:2px 9px;border-radius:999px}
  .ig-title h3{margin:5px 0 0;font:900 21px/1.1 system-ui;letter-spacing:-.015em;color:#fff;text-shadow:0 2px 12px rgba(0,0,0,.4)}
  .ig-kpis{display:flex;gap:7px;flex-wrap:wrap}
  .ig-kpis div{padding:5px 11px;border-radius:11px;background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.11);text-align:center;min-width:74px}
  .ig-kpis b{display:block;font:900 15.5px/1.12 ui-monospace,monospace;color:#ffd34d}
  .ig-kpis span{font:800 8.5px system-ui;letter-spacing:.07em;color:#8fa3c7}
  .ig-tabs{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .ig-t{padding:6px 13px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#cfe0ff;font:800 12px system-ui;cursor:pointer;transition:.14s}
  .ig-t:hover{border-color:rgba(255,211,77,.5)}
  .ig-t.on{background:linear-gradient(135deg,#ffd34d,#f59e0b);color:#1a1100;border-color:#ffd34d;box-shadow:0 4px 14px rgba(255,211,77,.28)}
  .ig-pills{margin-left:auto;display:flex;gap:5px;flex-wrap:wrap}
  .ig-pills span{padding:4px 8.5px;border-radius:999px;background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.11);font:800 10.5px ui-monospace,monospace;color:#dce8ff;cursor:default}
  .ig-pane{display:none;flex-direction:column;gap:9px}
  .ig-pane.on{display:flex}
  .ig-card{background:rgba(7,12,24,.82);border:1px solid rgba(255,255,255,.10);border-radius:13px;padding:8px 10px}
  .ig-ch{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px}
  .ig-ct{font:900 12.5px system-ui;color:#eaf2ff;letter-spacing:-.01em}
  .ig-ct small{font:700 10px system-ui;color:#7f93b8;margin-left:5px}
  .ig-leg{display:inline-flex;align-items:center;gap:9px;font:700 10.5px system-ui;color:#9eb0d0}
  .ig-leg em{font-style:normal;color:#6f83a8;font-size:10px}
  .ig-leg i{display:inline-block;width:10px;height:3px;border-radius:2px;background:var(--c);margin-right:3px;vertical-align:middle}
  .ig-sbox,.ig-bbox{position:relative;width:100%}
  .ig-svg{width:100%;height:auto;display:block;cursor:crosshair}
  .ig-tip{display:none;position:absolute;top:6px;pointer-events:none;background:rgba(8,14,28,.95);border:1px solid rgba(255,211,77,.45);border-radius:9px;padding:5px 9px;font:700 10.5px system-ui;color:#eef4ff;box-shadow:0 8px 22px rgba(0,0,0,.55);white-space:nowrap;z-index:5}
  .ig-tip div{margin-top:2px;font:700 10px ui-monospace,monospace}
  .ig-btip{display:none;position:absolute;top:6px;pointer-events:none;min-width:168px;background:rgba(8,14,28,.96);border:1px solid rgba(88,180,255,.5);border-radius:10px;padding:6px 9px;font:700 10.5px system-ui;color:#eef4ff;box-shadow:0 10px 26px rgba(0,0,0,.6);z-index:5}
  .ig-th{font:900 10px ui-monospace,monospace;color:#ffd34d;margin-bottom:4px;border-bottom:1px solid rgba(255,255,255,.1);padding-bottom:2px}
  .ig-tr{display:flex;align-items:center;gap:5px;line-height:1.45}
  .ig-tr i{width:7px;height:7px;border-radius:50%;flex:none}
  .ig-tr span{flex:1;color:#cfe0ff;font-size:10px}
  .ig-tr b{font:800 10.5px ui-monospace,monospace;color:#fff}
  .ig-pin{cursor:default}
  .ig-phases{display:flex;gap:6px;flex-wrap:wrap}
  .ig-ph{flex:1 1 auto;min-width:96px;padding:5px 7px;border-radius:9px;background:color-mix(in srgb,var(--c,#94a3b8) 10%,rgba(10,16,30,.92));border:1px solid color-mix(in srgb,var(--c,#94a3b8) 34%,rgba(255,255,255,.08));border-top:2px solid var(--c,#94a3b8);display:flex;flex-direction:column;gap:1px}
  .ig-ph b{font:850 10px/1.15 system-ui;color:var(--c,#eef4ff);white-space:nowrap}
  .ig-ph span{font:700 9.5px/1.15 ui-monospace,monospace;color:#b8c8e6;white-space:nowrap}
  .ig-aws{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
  .ig-aw{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:12px;background:linear-gradient(135deg,color-mix(in srgb,var(--c,#ffd34d) 12%,rgba(14,22,40,.92)),rgba(10,16,30,.94));border:1px solid color-mix(in srgb,var(--c,#ffd34d) 34%,rgba(255,255,255,.08));border-left:3.5px solid var(--c,#ffd34d)}
  .ig-aw.is-you{box-shadow:0 0 0 1px rgba(255,211,77,.55),0 6px 18px rgba(255,211,77,.15)}
  .ig-av{position:relative;flex:none;border-radius:50%;display:grid;place-items:center;overflow:hidden;box-shadow:0 3px 10px rgba(0,0,0,.4)}
  .ig-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;border-radius:50%}
  .ig-av i[data-pic]{display:none}
  .ig-crest{display:block}
  .ig-awt{min-width:0;display:flex;flex-direction:column;line-height:1.2;gap:1px}
  .ig-awt i{font-style:normal;font:900 9.5px system-ui;color:var(--c,#ffd34d);letter-spacing:.06em;display:flex;align-items:center;gap:5px}
  .ig-awt i u,.ig-you{text-decoration:none;background:#ffd34d;color:#1a1100;font:900 8px system-ui;padding:1px 5px;border-radius:999px;letter-spacing:.05em}
  .ig-awt b{font:800 12.5px system-ui;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ig-awt em{font-style:normal;font-weight:700;font-size:11px;opacity:.92}
  .ig-awt span{font:800 10.8px ui-monospace,monospace;color:#bfd0ee;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ig-mbar{display:flex;gap:4px;flex-wrap:wrap}
  .ig-mb{padding:3px 9px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#b7c9e8;font:800 10.5px system-ui;cursor:pointer;transition:.12s}
  .ig-mb:hover{border-color:#58b4ff;color:#fff}
  .ig-mb.on{background:#34d399;color:#042014;border-color:#34d399}
  .ig-bsvg{display:none;width:100%;height:auto;cursor:crosshair}
  .ig-bsvg.on{display:block}
  .ig-pline,.ig-taxis{transition:opacity .15s}
  .ig-chips{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}
  .ig-chip{display:inline-flex;align-items:center;gap:4px;padding:2.5px 7px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#e5efff;font:700 10px system-ui;cursor:pointer;opacity:.35;transition:.12s}
  .ig-chip.on{opacity:1;border-color:color-mix(in srgb,var(--c) 55%,rgba(255,255,255,.15));background:color-mix(in srgb,var(--c) 14%,rgba(12,18,34,.9))}
  .ig-chip i{width:7px;height:7px;border-radius:50%;background:var(--c);display:inline-block}
  .ig-chip b{font-weight:800}
  .ig-chip span{color:#9eb0d0;font-size:9.5px}
  .ig-tcard{padding:5px 10px}
  .ig-tbl{width:100%;border-collapse:collapse;font:700 11px ui-monospace,monospace}
  .ig-tbl th,.ig-tbl td{padding:3px 6px;border-bottom:1px solid rgba(255,255,255,.06);text-align:right;white-space:nowrap}
  .ig-tbl th:first-child,.ig-tbl td:first-child{text-align:left;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
  .ig-tbl th{font:800 10px system-ui;color:#8fa3c7;letter-spacing:.03em}
  .ig-tbl th.sortable{cursor:pointer;transition:color .12s}
  .ig-tbl th.sortable:hover{color:#fff}
  .ig-tbl th.sort-on{color:#34d399;text-decoration:underline;text-underline-offset:3px}
  .ig-tbl td.sort-on{background:rgba(52,211,153,.09);color:#fff;font-weight:800}
  .ig-tbl td.barc{width:17%}.ig-tbl tr.twr{background:rgba(255,211,77,.055)}.ig-tbl tr.is-you-row{background:rgba(255,211,77,.07)}
  .ig-tbl tr:last-child td{border-bottom:0}
  .ig-who{display:inline-flex;align-items:center;gap:5.5px}
  .ig-who b{font:800 11.8px system-ui;color:#fff}
  .ig-who em{font-style:normal;font:700 10.5px system-ui;opacity:.9}
  .ig-sbar{position:relative;height:7px;border-radius:999px;background:rgba(255,255,255,.10);overflow:hidden}
  .ig-sbar u{display:block;height:100%;border-radius:999px;transition:width .2s ease}
`;

