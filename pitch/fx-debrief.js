// Team Tactical Debrief & Root-Cause Strategy Engine for Hero Isle.
// Pure analysis runs identically in browser & Node tests; renders crisp visual milestone timeline + next-run plan on wipes & wins.
import { TARGET_PACE } from './sim/progression.js';

const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Pure root-cause analyzer: reads real match telemetry and generates an honest team debrief + 3 concrete next-run plays
export const analyzeDebrief = (d) => {
  const {
    win = false,
    timeSec = 0,
    postTier = 1,
    postBuilt = false,
    towers = 0,
    walls = 0,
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
    { id: 'postBuilt',  label: 'Outpost Built',  t: milestones.postBuilt ?? (postBuilt ? Math.min(timeSec, 120) : null), target: TARGET_PACE.postBuilt },
    { id: 'postTier2',  label: 'Tier 2 Keep',    t: milestones.postTier2 ?? (postTier >= 2 ? timeSec : null), target: TARGET_PACE.postTier2 },
    { id: 'firstMini',  label: 'Mini-Boss Boon', t: milestones.firstMini ?? (minis > 0 ? timeSec : null), target: TARGET_PACE.firstMini },
    { id: 'postTier3',  label: 'Tier 3 Citadel', t: milestones.postTier3 ?? (postTier >= 3 ? timeSec : null), target: TARGET_PACE.postTier3 },
    { id: 'bossEngage', label: 'Raid Boss',      t: milestones.bossEngage ?? null, target: TARGET_PACE.bossEngage },
    { id: 'bossDead',   label: 'Colossus Slain', t: milestones.bossDead ?? null, target: TARGET_PACE.extract },
  ];

  const tips = [];
  let headline = win ? 'Clean Raid Execution — Island Conquered!' : 'Expedition Lost — Tactical Review';

  const gemTotal = gemsCollected + gemsMissed;
  const gemLossPct = gemTotal > 0 ? Math.round((gemsMissed / gemTotal) * 100) : 0;
  const towerShare = totalKills > 0 ? Math.round((towerKills / totalKills) * 100) : 0;

  if (!win) {
    if (!postBuilt) {
      headline = 'Fell before establishing a Command Post';
      tips.push('Drop your Command Post (B) within the first 2 minutes near flat wood & stone veins so your squad gains a respawn anchor.');
      tips.push('Keep 1 hero gathering starter Wood (10) & Stone (5) while teammates peel early skeletons.');
    } else if (bossDeaths.cataclysm >= 2) {
      headline = 'Wiped to Raid Boss Line-of-Sight Cataclysm';
      tips.push('Keep 2–3 Obsidian Pillars standing in Phase 2 and sprint behind a pillar during the 4.5s Cataclysm channel.');
      tips.push('Bring a Paladin/Druid or craft Mend Pulse (V) to top off the squad right after pillars shatter.');
    } else if (bossDeaths.unsoaked_meteor >= 2) {
      headline = 'Unsoaked Astral Meteor wiped the Raid Squad';
      tips.push('In Boss Phase 3, stack ≥50% of living heroes inside the glowing Meteor Soak circle (F5 Rally makes AI bots stack with you!).');
      tips.push('Split DPS onto the 3 violet Power Crystals immediately so the boss stays shielded for less time.');
    } else if (towers < 4 && timeSec > 300) {
      headline = `Base overwhelmed — only ${towers} tower${towers === 1 ? '' : 's'} online`;
      tips.push('Build an open-path Arrow + Frost tower maze early so mobs walk through kill-boxes instead of reaching the Command Post.');
      tips.push('Never leave the Command Post unguarded until at least 4–5 upgraded towers can hold standard waves.');
    } else if (postTier < 2 && timeSec > 660) {
      headline = 'Stalled at Tier 1 Outpost — Hero Lv capped at 6';
      tips.push('Push out early for Copper & Iron veins (or clear a Guard Camp crate) to unlock Tier 2 Keep, Frost/Cannon towers & Hero Lv 7–12.');
      tips.push('Remember: you can advance tech either by mining outer veins OR hunting camps & mini-bosses for ore boons.');
    } else if (postTier < 3 && timeSec > 1350) {
      headline = 'Late waves outscaled Tier 2 defenses';
      tips.push('Hunt a Mini-Boss with ≥50% of your squad for Silver/Gold + a permanent Relic Boon, then upgrade to Tier 3 Grand Citadel.');
      tips.push('Place a Tier 3 Sanctuary Shrine inside your maze to passively heal heroes & mend walls/towers during prolonged sieges.');
    } else if (cause.toLowerCase().includes('command post')) {
      headline = 'Command Post breached under sustained onslaught';
      tips.push('Leave 1 open lane through your walls lined with Frost + Cannon + Arcane Spires so mobs take maximum tower fire without breaking walls.');
      tips.push('Repair damaged walls and keep 1 Sanctuary Shrine covering your choke point before pulling 60%+ of heroes to raid.');
    } else {
      headline = 'Squad fell during a high-pressure engagement';
      tips.push('Rally ≥50–60% of your squad before engaging Mini-Bosses, Portals, or the Obsidian Colossus to break Overwhelming Ward.');
      tips.push('Use F3 Defend when waves surge and F5 Rally when pushing into outer camps.');
    }
  } else {
    tips.push(`Castle Towers carried ${towerShare}% of total kills (${towerKills.toLocaleString()} mobs) — strong maze layout!`);
    tips.push(minis > 0 ? `Claimed ${minis} Mini-Boss dual boon${minis === 1 ? '' : 's'} and sealed ${portals} portal${portals === 1 ? '' : 's'} to fuel Citadel tech.` : 'Try hunting Mini-Bosses earlier next run for huge ore windfalls + permanent Relic Blessings.');
  }

  if (gemLossPct >= 18 && tips.length < 3) {
    tips.push(`${gemLossPct}% of dropped XP gems (${gemsMissed}) expired uncollected — assign a fast Ranger/Rogue with Gem Magnet to sweep battlefields!`);
  }
  if (postTier < 3 && tips.length < 3) {
    tips.push('Aim for Tier 3 Grand Citadel (Arcane Spire + Sanctuary Shrine + Siege Catapult) before committing most of the squad to the Raid Boss.');
  }
  if (deaths >= 4 && tips.length < 3) {
    tips.push(`${deaths} hero falls slowed tempo — grab Stoneskin/Aegis Guard or Battle Medic perks and revive at tombstones to avoid long respawn timers.`);
  }
  while (tips.length < 3) {
    tips.push('Experiment with different Hero Specialization perks (Titan Breaker, Citadel Architect, Vampiric Pact) or rematch this exact island seed!');
  }

  return { headline, steps, tips: tips.slice(0, 3), gemLossPct, towerShare };
};

export const renderDebriefHTML = (summary) => {
  const { headline, steps, tips, gemLossPct, towerShare } = analyzeDebrief(summary);
  const timeline = steps.map((s) => {
    const hit = s.t !== null && s.t !== undefined;
    const onPace = hit && s.t <= s.target * 1.15;
    const cls = hit ? (onPace ? 'hit' : 'late') : 'miss';
    return `<div class="db-step ${cls}"><b>${esc(s.label)}</b><span>${hit ? fmt(s.t) : 'Not reached'}</span><small>Target ~${fmt(s.target)}</small></div>`;
  }).join('');

  return `<div class="db-box">
    <div class="db-head">
      <div><span class="db-kicker">${summary.win ? '🏆 RAID VICTORY DEBRIEF' : '📋 TEAM TACTICAL DEBRIEF'}</span><h4>${esc(headline)}</h4></div>
      <div class="db-badges">
        <span>🗼 Tower Share: <b>${towerShare}%</b></span>
        <span>💎 Gems Lost: <b style="color:${gemLossPct >= 18 ? '#ff8a7a' : '#7dffa0'}">${summary.gemsMissed || 0} (${gemLossPct}%)</b></span>
        <span>🏰 Peak Tier: <b>Tier ${summary.postTier || 1}</b></span>
      </div>
    </div>
    <div class="db-tl">${timeline}</div>
    <div class="db-plan">
      <b>⚡ Next-Run Strategy Checklist</b>
      <ul>${tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </div>
  </div>`;
};

export const DEBRIEF_CSS = `
  .db-box{margin:12px 0 14px;padding:14px 16px;border-radius:14px;background:rgba(16,24,42,.92);border:1px solid rgba(159,216,255,.28);text-align:left}
  .db-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px}
  .db-kicker{display:inline-block;font:800 10px system-ui;letter-spacing:.08em;color:#ffd34d;margin-bottom:2px}
  .db-head h4{margin:0;font:900 16px system-ui;color:#fff}
  .db-badges{display:flex;gap:8px;flex-wrap:wrap;font:700 11.5px system-ui;color:#cfe0ff}
  .db-badges span{padding:4px 9px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.14)}
  .db-tl{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:6px;margin-bottom:11px}
  .db-step{padding:7px 9px;border-radius:9px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);display:flex;flex-direction:column;gap:1px}
  .db-step.hit{border-color:rgba(125,255,160,.45);background:rgba(125,255,160,.08)}
  .db-step.late{border-color:rgba(255,211,77,.45);background:rgba(255,211,77,.08)}
  .db-step.miss{opacity:.55}
  .db-step b{font:800 11px system-ui;color:#eaf2ff}
  .db-step span{font:800 12px ui-monospace,monospace;color:#7dffa0}
  .db-step.late span{color:#ffd34d}
  .db-step.miss span{color:#ff8a7a}
  .db-step small{font:600 9.5px system-ui;opacity:.65}
  .db-plan{padding:10px 12px;border-radius:10px;background:rgba(255,211,77,.08);border:1px solid rgba(255,211,77,.28)}
  .db-plan b{display:block;font:800 12px system-ui;color:#ffd34d;margin-bottom:5px}
  .db-plan ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font:600 12px/1.38 system-ui;color:#eaf2ff}
`;
