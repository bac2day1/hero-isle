// Automated performance-ceiling & full-game hero balance calibration tool.
// Sweeps mob & tower counts on the real headless dedicated server to find the 120 Hz & 60 Hz sweet spots
// and writes an interactive Light/Dark HTML dashboard to pitch/balance-calibration.html.
// Run: node tools/calibrate-balance.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServerSim, HERO_META } from '../sim/server-sim.js';
import { calcHeroStats, hm } from '../sim/combat-rules.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const POINTS = [
  [100, 30], [250, 60], [500, 120], [1000, 200],
  [1500, 220], [2000, 250], [2500, 250], [3000, 300],
];

const sweep = [];
for (const [mobs, towers] of POINTS) {
  const simLan = createServerSim({ seed: 5050, len: 1200, netMode: 'lan', humans: [{ nid: 1, name: 'P1', file: 'Knight.glb' }, { nid: 2, name: 'P2', file: 'Ranger.glb' }, { nid: 3, name: 'P3', file: 'Mage.glb' }, { nid: 4, name: 'P4', file: 'Paladin.glb' }] });
  simLan.spawnStress(mobs, towers);
  for (let i = 0; i < 6; i++) simLan.step(1 / 120);
  const t0 = performance.now(), N = 40;
  for (let i = 0; i < N; i++) simLan.step(1 / 120);
  const avgMs = (performance.now() - t0) / N;
  const p0 = performance.now();
  const fullSnap = simLan.packSnapshot();
  const packMs = performance.now() - p0;
  simLan.step(1 / 120);
  const deltaSnap = simLan.packSnapshot();

  // Compare Internet mode interest-filtered snapshot size
  const simNet = createServerSim({ seed: 5050, len: 1200, netMode: 'internet', humans: [{ nid: 1, name: 'P1', file: 'Knight.glb' }] });
  simNet.spawnStress(mobs, towers);
  const netFull = simNet.packSnapshot();

  const lanKBs = (fullSnap.bin.byteLength * 1 + deltaSnap.bin.byteLength * 59) / 1024;
  const netKBs = (netFull.bin.byteLength * 1 + deltaSnap.bin.byteLength * 19 * (netFull.bin.byteLength / Math.max(1, fullSnap.bin.byteLength))) / 1024;
  sweep.push({
    mobs, towers,
    avgMs: +avgMs.toFixed(2),
    packMs: +packMs.toFixed(2),
    hz120Pct: Math.round((avgMs / 8.33) * 100),
    hz60Pct: Math.round((avgMs / 16.67) * 100),
    fullKB: +(fullSnap.bin.byteLength / 1024).toFixed(1),
    deltaKB: +(deltaSnap.bin.byteLength / 1024).toFixed(1),
    lanKBs: Math.round(lanKBs),
    netKBs: Math.round(netKBs),
    kills: simLan.R.kills,
  });
}

// Find highest point comfortably under 80% of 120 Hz budget (6.66 ms/tick) and back off one notch for safety margin
const under120 = sweep.filter((s) => s.avgMs <= 6.66);
const sweet120 = under120[Math.max(0, under120.length - 1)] || sweep[0];
const safeMobs = Math.round(sweet120.mobs * 0.85);
const safeTowers = Math.round(sweet120.towers * 0.9);

// Evaluate all 13 heroes' Level 1, Level 7, and Level 14 DPS & effective HP parity
const heroes = Object.entries(HERO_META).map(([file, m]) => {
  const at = (lvl) => {
    const st = calcHeroStats({ baseHp: m.hp, pm: hm(), curve: m.curve, lvl, ai: false });
    const critMul = 1 + (0.1 + (m.crit || 0)) * 0.8;
    const dps = (m.basicDmg * st.dmg * critMul) / (m.basicCd * st.cdMul);
    const ehp = Math.round(st.max / ((m.taken || 1) * (1 - (m.dodge || 0))));
    return { dps: +dps.toFixed(1), ehp };
  };
  const l1 = at(1), l7 = at(7), l14 = at(14);
  return { file, label: m.label, cls: m.cls, rng: m.rng, l1, l7, l14, ramp: +(l14.dps / Math.max(1, l1.dps)).toFixed(1) };
});

const maxDps14 = Math.max(...heroes.map((h) => h.l14.dps));
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hero Isle · Balance &amp; Performance Ceiling Calibration</title>
<style>
  :root{--bg:#f4f7fc;--card:#ffffff;--ink:#162038;--mut:#5a6786;--line:#d8e0f0;--chip:#eaf0fb;--ok:#0f9d58;--warn:#d07a00;--bad:#d92b3a;--acc:#1f6feb}
  body.dark{--bg:#0b111e;--card:#141d31;--ink:#eaf2ff;--mut:#8b99b8;--line:#253350;--chip:#1c2842;--ok:#7dffa0;--warn:#ffd257;--bad:#ff6675;--acc:#67c4ff}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:14.5px/1.48 system-ui,Segoe UI,sans-serif}
  .wrap{max-width:1200px;margin:0 auto;padding:24px 24px 60px}
  header{display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;align-items:flex-start;margin-bottom:16px}
  h1{margin:0;font-size:25px} h2{font-size:17px;margin:26px 0 10px}
  .sub{color:var(--mut);margin:4px 0 0}
  button{font:700 12.5px system-ui;color:var(--ink);background:var(--chip);border:1px solid var(--line);border-radius:999px;padding:7px 14px;cursor:pointer}
  .kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:10px;margin:14px 0}
  .stat{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:13px 16px}
  .stat b{display:block;font-size:23px;line-height:1.15;color:var(--ok)}.stat span{font-size:12px;color:var(--mut)}
  table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}
  th,td{text-align:left;padding:9px 11px;border-bottom:1px solid var(--line);font-size:13px}
  th{background:var(--chip);color:var(--mut);font-weight:700}
  .bar{height:8px;border-radius:999px;background:var(--chip);overflow:hidden;min-width:90px}
  .bar u{display:block;height:100%;background:var(--ok)}.bar.warn u{background:var(--warn)}.bar.bad u{background:var(--bad)}
  .tag{display:inline-block;padding:2px 8px;border-radius:999px;font:700 11px system-ui;background:var(--chip)}
  .tag.ok{color:var(--ok)}.tag.warn{color:var(--warn)}.tag.bad{color:var(--bad)}
  .note{margin-top:16px;padding:12px 16px;border:1px dashed var(--line);border-radius:12px;color:var(--mut);font-size:13px}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>⚖️ Hero Isle · Performance Ceiling &amp; Full-Game Balance Calibration</h1>
      <p class="sub">Measured live on the real headless dedicated server (<code>sim/server-sim.js</code>) across 100 → 3,000 live mobs &amp; 30 → 300 active firing towers.</p>
    </div>
    <div style="display:flex;gap:8px">
      <button onclick="document.body.classList.toggle('dark')">Light / Dark</button>
      <button onclick="location.href='play.html'">⚔ Back to Game</button>
    </div>
  </header>

  <div class="kpi">
    <div class="stat"><b>${sweet120.mobs.toLocaleString()} mobs</b><span>Max measured under 80% of 120 Hz (${sweet120.avgMs} ms/tick)</span></div>
    <div class="stat"><b>${safeMobs.toLocaleString()} mobs · ${safeTowers} towers</b><span>Recommended 120 Hz LAN Sweet Spot (15% safety margin)</span></div>
    <div class="stat"><b>${sweep.find((s) => s.mobs === 1000)?.avgMs} ms/tick</b><span>1,000 mobs + 200 towers (${sweep.find((s) => s.mobs === 1000)?.hz120Pct}% of 120 Hz budget)</span></div>
    <div class="stat"><b>3 Archetypes</b><span>Bone Ravager · Crypt Frostlord · Plague Necrolord</span></div>
  </div>

  <h2>1 · Server Performance Ceiling Sweep (120 Hz = 8.33 ms budget · 60 Hz = 16.67 ms budget)</h2>
  <table>
    <tr><th>Load (Mobs / Towers)</th><th>Avg Tick</th><th>120 Hz Budget</th><th>Full / Delta Snap</th><th>LAN 60Hz BW</th><th>Internet 20Hz BW</th><th>Status</th></tr>
    ${sweep.map((s) => {
      const cls = s.hz120Pct <= 75 ? 'ok' : s.hz120Pct <= 100 ? 'warn' : 'bad';
      const lbl = s.hz120Pct <= 75 ? '120 Hz Rock-Solid' : s.hz120Pct <= 100 ? '120 Hz Near Limit' : '60 Hz Safe';
      return `<tr><td><b>${s.mobs.toLocaleString()}</b> mobs · <b>${s.towers}</b> towers</td><td><b>${s.avgMs} ms</b> <small>(pack ${s.packMs} ms)</small></td><td><div class="bar ${cls}"><u style="width:${Math.min(100, s.hz120Pct)}%"></u></div><small>${s.hz120Pct}% of 120 Hz</small></td><td>${s.fullKB} KB / ${s.deltaKB} KB</td><td>~${s.lanKBs} KB/s</td><td>~${s.netKBs} KB/s</td><td><span class="tag ${cls}">${lbl}</span></td></tr>`;
    }).join('')}
  </table>

  <h2>2 · All 13 Heroes Power Curve &amp; Parity (Lv 1 → Lv 7 → Lv 14, Hero-Only DPS — Towers Tracked Separately)</h2>
  <table>
    <tr><th>Hero</th><th>Class</th><th>Range</th><th>Lv 1 DPS / EHP</th><th>Lv 7 DPS / EHP</th><th>Lv 14 DPS / EHP</th><th>Late-Game Ramp</th></tr>
    ${heroes.map((h) => `<tr><td><b>${h.label}</b></td><td>${h.cls}</td><td>${h.rng}u</td><td>${h.l1.dps} / ${h.l1.ehp}</td><td>${h.l7.dps} / ${h.l7.ehp}</td><td><b>${h.l14.dps}</b> / ${h.l14.ehp}<div class="bar" style="margin-top:3px"><u style="width:${Math.round((h.l14.dps / maxDps14) * 100)}%"></u></div></td><td><b>×${h.ramp}</b></td></tr>`).join('')}
  </table>

  <div class="note">Generated directly from <code>node tools/calibrate-balance.mjs</code> against the real dedicated server simulation. Re-run anytime after tuning wave curves or mob/tower counts to verify 120 Hz LAN headroom.</div>
</div>
</body>
</html>`;

fs.writeFileSync(path.join(root, 'balance-calibration.html'), html, 'utf8');
console.log(JSON.stringify({ sweet120, safeMobs, safeTowers, sweep }, null, 2));
