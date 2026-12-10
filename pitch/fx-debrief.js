// Print-worthy, compact, ZERO-SCROLL Infographic End-of-Game Story & Debrief Poster for Hero Isle.
// Pure analysis runs identically in browser & Node tests; poster tells the visual story via avatars, icons,
// shortened big numbers (23.4k), SVG Battle Story timeline, and a tabbed Squad & Power Benchmark deck.
import { TARGET_PACE } from './sim/progression.js';

export const fmtK = (n) => {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (Math.abs(v) >= 10000) return (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  if (Math.abs(v) >= 1000) return Math.round(v).toLocaleString();
  return String(Math.round(v));
};
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Pure root-cause analyzer: generates crisp icon-led chips (short, zero walls of text!) + milestone ribbon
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
    { id: 'postBuilt',  ico: '🏰', label: 'Outpost',  t: milestones.postBuilt ?? (postBuilt ? Math.min(timeSec, 120) : null), target: TARGET_PACE.postBuilt },
    { id: 'postTier2',  ico: '🛡️', label: 'T2 Keep',  t: milestones.postTier2 ?? (postTier >= 2 ? timeSec : null), target: TARGET_PACE.postTier2 },
    { id: 'firstMini',  ico: '👹', label: 'Mini',     t: milestones.firstMini ?? (minis > 0 ? timeSec : null), target: TARGET_PACE.firstMini },
    { id: 'postTier3',  ico: '👑', label: 'Citadel',  t: milestones.postTier3 ?? (postTier >= 3 ? timeSec : null), target: TARGET_PACE.postTier3 },
    { id: 'bossEngage', ico: '🌋', label: 'Colossus', t: milestones.bossEngage ?? null, target: TARGET_PACE.bossEngage },
    { id: 'bossDead',   ico: '🛸', label: 'Extract',  t: milestones.bossDead ?? null, target: TARGET_PACE.extract },
  ];

  const tips = [];
  let headline = win ? 'Clean Raid Clear' : 'Expedition Lost';

  const gemTotal = gemsCollected + gemsMissed;
  const gemLossPct = gemTotal > 0 ? Math.round((gemsMissed / gemTotal) * 100) : 0;
  const towerShare = totalKills > 0 ? Math.round((towerKills / totalKills) * 100) : 0;

  if (!win) {
    if (!postBuilt) {
      headline = 'No Command Post Built';
      tips.push('🏰 Drop Command Post in first 2m');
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
    tips.push(`👹 ${minis} Mini Boons · 🌀 ${portals} Portals`);
  }

  if (gemLossPct >= 18 && tips.length < 3) tips.push(`💎 ${fmtK(gemsMissed)} XP gems lost (${gemLossPct}%) · use Magnet`);
  if (postTier < 3 && tips.length < 3) tips.push('👑 Push T3 Citadel before Raid Boss');
  if (deaths >= 4 && tips.length < 3) tips.push(`✚ ${deaths} falls · prioritize tomb revives`);
  while (tips.length < 3) tips.push('⚔️ Rematch seed to beat your time');

  return { headline, steps, tips: tips.slice(0, 3), gemLossPct, towerShare };
};

// Generates a crisp infographic SVG Battle Story curve (Team HP + Post HP + Slays + Wave/Death/Phase pins)
const buildStorySvg = (tl = [], evs = [], totalSec = 60, win = true) => {
  const W = 820, H = 132, pL = 24, pR = 16, pT = 18, pB = 22;
  const T = Math.max(10, totalSec);
  const xOf = (t) => pL + (Math.min(T, t) / T) * (W - pL - pR);
  const yOf = (f) => H - pB - Math.max(0, Math.min(1, f)) * (H - pT - pB);
  const pts = tl.length >= 2 ? tl : [
    { t: 0, hp: 1, post: 1, k: 0 },
    { t: T * 0.25, hp: 0.92, post: 0.96, k: 0.14 },
    { t: T * 0.55, hp: 0.84, post: win ? 0.88 : 0.62, k: 0.48 },
    { t: T * 0.82, hp: win ? 0.78 : 0.44, post: win ? 0.82 : 0.25, k: 0.82 },
    { t: T, hp: win ? 0.86 : 0.05, post: win ? 0.80 : 0.0, k: 1.0 },
  ];
  const maxK = Math.max(1, ...pts.map((p) => p.k || 0));
  const line = (fn) => pts.map((p) => `${xOf(p.t).toFixed(1)},${yOf(fn(p)).toFixed(1)}`).join(' ');
  const area = (fn) => `${xOf(pts[0].t).toFixed(1)},${yOf(0)} ${line(fn)} ${xOf(pts[pts.length - 1].t).toFixed(1)},${yOf(0)}`;

  const marks = evs.slice(0, 16).map((e) => {
    const x = xOf(e.t);
    const col = e.kind === 'down' ? '#ff6a5a' : e.kind === 'boss' ? '#c48bff' : '#ffd34d';
    const ico = e.kind === 'down' ? '☠' : e.kind === 'boss' ? '🌋' : '▲';
    return `<line x1="${x.toFixed(1)}" y1="${pT}" x2="${x.toFixed(1)}" y2="${H - pB}" stroke="${col}" stroke-opacity=".28" stroke-dasharray="3 3"/><text x="${x.toFixed(1)}" y="${pT - 4}" fill="${col}" font-size="10" text-anchor="middle">${ico}</text>`;
  }).join('');

  return `<svg class="ig-svg" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="igHp" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7dffa0" stop-opacity=".28"/><stop offset="100%" stop-color="#7dffa0" stop-opacity="0"/></linearGradient>
      <linearGradient id="igPost" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#58b4ff" stop-opacity=".22"/><stop offset="100%" stop-color="#58b4ff" stop-opacity="0"/></linearGradient>
    </defs>
    ${marks}
    <polygon points="${area((p) => p.hp ?? 1)}" fill="url(#igHp)"/>
    <polygon points="${area((p) => p.post ?? 1)}" fill="url(#igPost)"/>
    <polyline fill="none" stroke="#ffd34d" stroke-width="1.8" stroke-dasharray="4 3" opacity=".85" points="${line((p) => (p.k || 0) / maxK)}"/>
    <polyline fill="none" stroke="#58b4ff" stroke-width="2.2" points="${line((p) => p.post ?? 1)}"/>
    <polyline fill="none" stroke="#7dffa0" stroke-width="2.6" points="${line((p) => p.hp ?? 1)}"/>
    <text x="${pL}" y="${H - 6}" fill="#8fa0c0" font-size="10" font-weight="700">0:00</text>
    <text x="${W / 2}" y="${H - 6}" fill="#8fa0c0" font-size="10" font-weight="700" text-anchor="middle">💚 Squad HP · 🏰 Post HP · ⚔️ Slay Pace</text>
    <text x="${W - pR}" y="${H - 6}" fill="#8fa0c0" font-size="10" font-weight="700" text-anchor="end">${fmt(T)}</text>
  </svg>`;
};

// Renders the complete, print-worthy, zero-scroll Infographic Poster HTML (2 compact tabs: Story & Squad/Power)
export const renderDebriefHTML = (summary) => {
  const { headline, steps, tips, gemLossPct, towerShare } = analyzeDebrief(summary);
  const T = Math.max(1, summary.timeSec || 1);
  const heroes = summary.heroes || [];
  const win = !!summary.win;

  // Story Awards connecting Hero Avatars / Names directly to contributions (every role gets a moment to shine!)
  const pickTop = (fn) => heroes.reduce((b, h) => (!b || fn(h) > fn(b) ? h : b), null);
  const mvp = pickTop((h) => (h.dmg || 0) / 100 + (h.heals || 0) / 60 + (h.kills || 0) + (h.rev || 0) * 18 - (h.deaths || 0) * 6);
  const topDmg = pickTop((h) => h.dmg || 0);
  const topHeal = pickTop((h) => h.heals || 0);
  const topTank = pickTop((h) => h.taken || 0);

  const avHtml = (h) => h?.avatarHtml || `<span class="ig-av" style="--c:${h?.color || '#ffd34d'}">${esc((h?.name || '?').slice(0, 2).toUpperCase())}</span>`;
  const awardCard = (ico, role, h, val, col) => h ? `<div class="ig-aw" style="--c:${col || h.color || '#ffd34d'}">
    ${avHtml(h)}
    <div class="ig-awt"><i>${ico} ${role}</i><b>${esc(h.name)}</b><span>${val}</span></div>
  </div>` : '';

  const spotlights = [
    awardCard('👑', 'MVP', mvp, `${fmtK(mvp?.dmg || 0)} dmg · ${fmtK(mvp?.kills || 0)} kb`, '#ffd34d'),
    awardCard('⚔️', 'DPS', topDmg, `${fmtK((topDmg?.dmg || 0) / T)}/s`, '#ff7a5a'),
    topHeal && (topHeal.heals || 0) > 0
      ? awardCard('💚', 'HEALS', topHeal, `${fmtK(topHeal.heals)} (${fmtK(topHeal.heals / T)}/s)`, '#7dffa0')
      : awardCard('🛡️', 'WALL', topTank, `${fmtK(topTank?.taken || 0)} soaked`, '#58b4ff'),
    `<div class="ig-aw" style="--c:#ffd34d"><span class="ig-av" style="--c:#ffd34d">🗼</span><div class="ig-awt"><i>🏰 TOWERS</i><b>${summary.towers || 0} Built</b><span>${fmtK(summary.towerKills || 0)} (${towerShare}%)</span></div></div>`,
  ].filter(Boolean).join('');

  // Compact Squad & Power Matrix (icons only for headers — ZERO horizontal scroll, fits 8 heroes + Castle Towers!)
  const maxD = Math.max(1, summary.towerDmg || 0, ...heroes.map((h) => h.dmg || 0));
  const heroRows = heroes.slice(0, 8).map((h) => {
    const pct = Math.min(100, Math.round(((h.dmg || 0) / maxD) * 100));
    return `<tr>
      <td><div class="ig-who">${avHtml(h)}<span>${esc(h.name)}</span></div></td>
      <td class="barc"><div class="ig-bar"><u style="width:${pct}%;background:${h.color || '#7dffa0'}"></u></div></td>
      <td><b>${fmtK(h.dmg || 0)}</b></td>
      <td>${fmtK((h.dmg || 0) / T)}/s</td>
      <td style="color:#7dffa0">${h.heals ? fmtK(h.heals) : '—'}</td>
      <td style="color:#7dffa0">${h.heals ? fmtK(h.heals / T) + '/s' : '—'}</td>
      <td>${fmtK(h.kills || 0)}</td>
      <td>${h.rev || 0}</td>
      <td style="color:${h.deaths ? '#ff7b7b' : '#8fa0c0'}">${h.deaths || 0}</td>
    </tr>`;
  }).join('');
  const towerRow = (summary.towerDmg || summary.towerKills) ? `<tr class="twr">
    <td><div class="ig-who"><span class="ig-av" style="--c:#ffd34d">🗼</span><span>Castle Towers</span></div></td>
    <td class="barc"><div class="ig-bar"><u style="width:${Math.min(100, Math.round(((summary.towerDmg || 0) / maxD) * 100))}%;background:#ffd34d"></u></div></td>
    <td><b>${fmtK(summary.towerDmg || 0)}</b></td>
    <td>${fmtK((summary.towerDmg || 0) / T)}/s</td>
    <td>—</td><td>—</td>
    <td>${fmtK(summary.towerKills || 0)}</td>
    <td>—</td><td>—</td>
  </tr>` : '';

  const milestoneStrip = steps.map((s) => {
    const hit = s.t !== null && s.t !== undefined;
    const cls = hit ? (s.t <= s.target * 1.18 ? 'hit' : 'late') : 'miss';
    return `<div class="ig-ms ${cls}"><i>${s.ico}</i><b>${s.label}</b><span>${hit ? fmt(s.t) : '—'}</span></div>`;
  }).join('');

  const gemPct = Math.max(0, 100 - gemLossPct);
  const uid = 'ig_' + Math.random().toString(36).slice(2, 8);

  return `<div class="ig-poster" id="${uid}">
    <div class="ig-top">
      <div class="ig-title">
        <span class="ig-kicker ${win ? 'win' : 'loss'}">${win ? '🏆 VICTORY POSTER' : '💀 DEBRIEF POSTER'}</span>
        <h3>${esc(summary.title || headline)}</h3>
      </div>
      <div class="ig-kpis">
        <div><b>${fmt(summary.timeSec || 0)}</b><span>⏱ TIME</span></div>
        <div><b>${fmtK(summary.totalKills || 0)}</b><span>☠ SLAYS</span></div>
        <div><b>T${summary.postTier || 1} · Lv ${summary.lvl || 1}</b><span>🏰 POWER</span></div>
        <div><b>${towerShare}%</b><span>🗼 TOWERS</span></div>
      </div>
    </div>

    <div class="ig-tabs">
      <button type="button" class="ig-t on" data-igt="story" onclick="var p=this.closest('.ig-poster');p.querySelectorAll('.ig-t').forEach(x=>x.classList.toggle('on',x===this));p.querySelectorAll('.ig-pane').forEach(x=>x.classList.toggle('on',x.dataset.igp==='story'))">📖 Battle Story &amp; Timeline</button>
      <button type="button" class="ig-t" data-igt="power" onclick="var p=this.closest('.ig-poster');p.querySelectorAll('.ig-t').forEach(x=>x.classList.toggle('on',x===this));p.querySelectorAll('.ig-pane').forEach(x=>x.classList.toggle('on',x.dataset.igp==='power'))">📊 Squad &amp; Power Benchmark</button>
      <span class="ig-diag">${esc(headline)}</span>
    </div>

    <div class="ig-pane on" data-igp="story">
      <div class="ig-strip">${milestoneStrip}</div>
      ${buildStorySvg(summary.timeline, summary.events, summary.timeSec, win)}
      <div class="ig-aws">${spotlights}</div>
      <div class="ig-tips">${tips.map((t) => `<span>${esc(t)}</span>`).join('')}</div>
    </div>

    <div class="ig-pane" data-igp="power">
      <div class="ig-bench">
        <div><i>🗼</i><b>${towerShare}%</b><span>Tower Share</span><div class="ig-bar"><u style="width:${towerShare}%;background:#ffd34d"></u></div></div>
        <div><i>💎</i><b>${gemPct}%</b><span>XP Collected (${fmtK(summary.gemsCollected || 0)})</span><div class="ig-bar"><u style="width:${gemPct}%;background:#c48bff"></u></div></div>
        <div><i>👹</i><b>${summary.minis || 0} / 5</b><span>Mini-Bosses</span><div class="ig-bar"><u style="width:${Math.min(100, (summary.minis || 0) * 20)}%;background:#ff8a3a"></u></div></div>
        <div><i>🌀</i><b>${summary.portals || 0} / 6</b><span>Portals Sealed</span><div class="ig-bar"><u style="width:${Math.min(100, Math.round((summary.portals || 0) * 16.7))}%;background:#7dffa0"></u></div></div>
      </div>
      <table class="ig-tbl">
        <thead><tr><th>Hero</th><th></th><th title="Damage">⚔️</th><th title="DPS">⚡/s</th><th title="Healing">💚</th><th title="Heals/sec">💗/s</th><th title="Killing Blows">💀</th><th title="Revives">✚</th><th title="Falls">☠️</th></tr></thead>
        <tbody>${heroRows}${towerRow}</tbody>
      </table>
    </div>
  </div>`;
};

export const DEBRIEF_CSS = `
  .ig-poster{display:flex;flex-direction:column;gap:10px;text-align:left;color:#eef4ff;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
  .ig-top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,.12)}
  .ig-kicker{display:inline-block;padding:2px 9px;border-radius:999px;font:900 10px system-ui;letter-spacing:.08em}
  .ig-kicker.win{background:rgba(125,255,160,.18);color:#7dffa0;border:1px solid rgba(125,255,160,.4)}
  .ig-kicker.loss{background:rgba(255,106,90,.18);color:#ff8a7a;border:1px solid rgba(255,106,90,.4)}
  .ig-title h3{margin:4px 0 0;font:900 22px/1.1 system-ui;letter-spacing:-.01em;color:#fff}
  .ig-kpis{display:flex;gap:8px;flex-wrap:wrap}
  .ig-kpis div{padding:6px 12px;border-radius:11px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);text-align:center;min-width:78px}
  .ig-kpis b{display:block;font:900 17px/1.1 system-ui;color:#ffd34d}
  .ig-kpis span{font:800 9.5px system-ui;letter-spacing:.06em;color:#9eb0d0}
  .ig-tabs{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
  .ig-t{padding:6px 13px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#cfe0ff;font:800 12px system-ui;cursor:pointer}
  .ig-t.on{background:#ffd34d;color:#1d1400;border-color:#ffd34d}
  .ig-diag{margin-left:auto;font:800 12px system-ui;color:#ffb870;background:rgba(255,184,112,.12);border:1px solid rgba(255,184,112,.3);padding:4px 10px;border-radius:999px}
  .ig-pane{display:none;flex-direction:column;gap:9px}
  .ig-pane.on{display:flex}
  .ig-strip{display:grid;grid-template-columns:repeat(6,1fr);gap:6px}
  .ig-ms{padding:6px 7px;border-radius:10px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);display:flex;flex-direction:column;align-items:center;text-align:center;gap:1px}
  .ig-ms.hit{border-color:rgba(125,255,160,.45);background:rgba(125,255,160,.08)}
  .ig-ms.late{border-color:rgba(255,211,77,.45);background:rgba(255,211,77,.08)}
  .ig-ms.miss{opacity:.45}
  .ig-ms i{font-style:normal;font-size:15px;line-height:1}
  .ig-ms b{font:800 10.5px system-ui;color:#eef4ff}
  .ig-ms span{font:800 11px ui-monospace,monospace;color:#7dffa0}
  .ig-ms.late span{color:#ffd34d}.ig-ms.miss span{color:#ff8a7a}
  .ig-svg{width:100%;height:auto;max-height:132px;background:rgba(8,14,26,.7);border:1px solid rgba(255,255,255,.1);border-radius:12px;display:block}
  .ig-aws{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}
  .ig-aw{display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:11px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1);border-left:3.5px solid var(--c,#ffd34d)}
  .ig-av{flex:none;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:color-mix(in srgb,var(--c,#ffd34d) 22%,#0f172a);border:1.5px solid var(--c,#ffd34d);font:900 12px system-ui;color:#fff;overflow:hidden}
  .ig-av img{width:100%;height:100%;object-fit:cover;display:block}
  .ig-awt{min-width:0;display:flex;flex-direction:column;line-height:1.15}
  .ig-awt i{font-style:normal;font:800 9.5px system-ui;color:var(--c,#ffd34d);letter-spacing:.05em}
  .ig-awt b{font:800 12px system-ui;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ig-awt span{font:700 11px ui-monospace,monospace;color:#b8c7e4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ig-tips{display:flex;gap:6px;flex-wrap:wrap}
  .ig-tips span{flex:1;min-width:190px;padding:6px 10px;border-radius:9px;background:rgba(255,211,77,.09);border:1px solid rgba(255,211,77,.28);font:800 11.5px system-ui;color:#ffe699;text-align:center}
  .ig-bench{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}
  .ig-bench > div{padding:7px 10px;border-radius:10px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1)}
  .ig-bench i{font-style:normal;margin-right:4px}
  .ig-bench b{font:900 14px system-ui;color:#fff}
  .ig-bench span{display:block;font:700 10px system-ui;color:#9eb0d0;margin:1px 0 4px}
  .ig-bar{height:6px;border-radius:999px;background:rgba(255,255,255,.12);overflow:hidden}
  .ig-bar u{display:block;height:100%;border-radius:999px}
  .ig-tbl{width:100%;border-collapse:collapse;font:700 11.5px system-ui}
  .ig-tbl th,.ig-tbl td{padding:4px 6px;border-bottom:1px solid rgba(255,255,255,.07);text-align:right;white-space:nowrap}
  .ig-tbl th:first-child,.ig-tbl td:first-child{text-align:left}
  .ig-tbl th{font-size:12px;opacity:.82}
  .ig-tbl td.barc{width:20%}.ig-tbl tr.twr{background:rgba(255,211,77,.06)}
  .ig-who{display:inline-flex;align-items:center;gap:6px}.ig-who .ig-av{width:22px;height:22px;font-size:10px}
`;
