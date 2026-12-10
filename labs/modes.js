// interactive diagrams for modes.html
const $ = (s) => document.querySelector(s);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const C = { red: 'var(--red)', blue: 'var(--blue)', green: 'var(--green)', yellow: 'var(--yellow)', ink: 'var(--ink)', muted: 'var(--muted)', line: 'var(--line)', soft: 'var(--soft)', card: 'var(--card)' };
const T = (x, y, s, o = '') => `<text x="${x}" y="${y}" style="fill:var(--ink);font:700 12px system-ui" ${o}>${s}</text>`;

// ---------- 1. eras ----------
const ERAS = [
  { n: 'Scramble', t: '0–5 min', th: 2, op: 1, foes: 'Skeleton Warriors swarm from every side.', verbs: 'Run, fight, grab the first 2 resources.', debate: 'Where do we plant the command post?', fresh: 'Command post, first items' },
  { n: 'Foothold', t: '5–12 min', th: 3, op: 3, foes: 'Mages and Rogues join. Mobs start to prefer weak walls.', verbs: 'Walls, towers, first helper bots, first lulls.', debate: 'Who guards, who harvests, who builds?', fresh: 'Walls, towers, bots' },
  { n: 'Expansion', t: '12–20 min', th: 4, op: 5, foes: 'Portals appear on the map. Elite banner carriers buff mobs nearby.', verbs: 'Hunting parties, second outpost, power lines between towers.', debate: 'Send a hunting party or stay safe?', fresh: 'Outposts, hunting, power lines' },
  { n: 'Siege', t: '20–28 min', th: 6, op: 6, foes: 'Diggers go under walls. Shield mobs need lightning. Rams hit gates.', verbs: 'Sensor towers, layered walls, traps, caster counters.', debate: 'Layered fort or mobile defence?', fresh: 'Counters, sensors, mobile units' },
  { n: 'Corruption', t: '28–38 min', th: 7, op: 8, foes: 'Purple corruption spreads from portals and eats buildings. Ore runs low.', verbs: 'Cleanse towers, relocate the base, hero evolutions.', debate: 'Hold our fort or move to fresh land?', fresh: 'Cleansing, relocation, evolutions' },
  { n: 'Final assault', t: '38–45 min', th: 9, op: 9, foes: 'A three-phase boss with Golem guards. Everything attacks at once.', verbs: 'Combined arms, caster sabotage, then extract.', debate: 'Who holds the line and who strikes the boss?', fresh: 'Boss phases, extraction' },
];
let era = 0;
const drawEras = () => {
  $('#eras').innerHTML = ERAS.map((e, i) => `<button class="chip ${i === era ? 'on' : ''}" data-i="${i}">${i + 1}. ${e.n} <small>${e.t}</small></button>`).join('');
  $('#eras').querySelectorAll('button').forEach((b) => { b.onclick = () => { era = +b.dataset.i; drawEras(); }; });
  const e = ERAS[era];
  $('#era-card').innerHTML = `<h3>Era ${era + 1}: ${e.n} <span class="tag b">${e.t}</span></h3><ul>
    <li><b>Mobs:</b> ${e.foes}</li><li><b>You can:</b> ${e.verbs}</li><li><b>Team argues about:</b> ${e.debate}</li><li><b>New this era:</b> ${e.fresh}</li></ul>`;
  const W = 420, H = 220, bw = 24, gap = 66;
  let s = `<line x1="20" y1="190" x2="${W - 10}" y2="190" style="stroke:var(--line)" stroke-width="2"/>`;
  ERAS.forEach((q, i) => {
    const x = 28 + i * gap, on = i === era;
    s += `<rect x="${x}" y="${190 - q.th * 16}" width="${bw}" height="${q.th * 16}" rx="5" style="fill:var(--red);opacity:${on ? 1 : .45}"/>`;
    s += `<rect x="${x + bw + 2}" y="${190 - q.op * 16}" width="${bw}" height="${q.op * 16}" rx="5" style="fill:var(--blue);opacity:${on ? 1 : .45}"/>`;
    s += T(x + bw - 4, 208, i + 1, `style="fill:var(--ink);font:${on ? 800 : 600} 12px system-ui"`);
  });
  $('#era-chart').innerHTML = s;
};
drawEras();

// ---------- 2. race ----------
const hordeP = (t) => 24 + 56 * Math.exp(-(((t - 36) / 24) ** 2));
const raceP = (side, t) => {
  if (side === 'rival') return clamp((0.1 * hordeP(t) + (t < 50 ? 0 : (t - 50) * 1.75)) / 100) * 100;
  return hordeP(t) * ({ N: 1, S: 0.92, W: 0.85 }[side]);
};
const SIDES = [['N', 'North', C.blue], ['S', 'South', C.green], ['W', 'West', C.yellow], ['rival', 'Rival side', C.red]];
const drawRace = () => {
  const t = +$('#race-slider').value, mins = Math.round(t * 0.25 * 60);
  $('#race-t').textContent = `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
  const x0 = 34, x1 = 405, y0 = 205, y1 = 20, X = (v) => x0 + (v / 100) * (x1 - x0), Y = (v) => y0 - (v / 100) * (y0 - y1);
  let s = `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y0}" style="stroke:var(--line)" stroke-width="2"/><line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y1}" style="stroke:var(--line)" stroke-width="2"/>`;
  s += `<rect x="${X(50)}" y="${y1}" width="${X(100) - X(50)}" height="${y0 - y1}" style="fill:var(--red);opacity:.07"/>` + T(X(50) + 4, y1 + 12, 'the ebb → rival era', 'style="fill:var(--red);font:800 11px system-ui"');
  SIDES.forEach(([k, name, col]) => {
    let d = '';
    for (let i = 0; i <= 100; i += 2) d += `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(raceP(k, i)).toFixed(1)}`;
    s += `<path d="${d}" fill="none" style="stroke:${col}" stroke-width="${k === 'rival' ? 4 : 2.5}" stroke-linecap="round"/>`;
    s += `<circle cx="${X(t)}" cy="${Y(raceP(k, t))}" r="5" style="fill:${col}"/>`;
  });
  s += `<line x1="${X(t)}" y1="${y0}" x2="${X(t)}" y2="${y1}" style="stroke:var(--ink)" stroke-dasharray="4 4" opacity=".5"/>`;
  s += T(6, 24, 'danger', 'style="fill:var(--muted);font:700 11px system-ui"');
  $('#race-chart').innerHTML = s;
  $('#race-kpi').innerHTML = SIDES.map(([k, n, col]) => `<span style="border-left:6px solid ${col}">${n} ${Math.round(raceP(k, t))}</span>`).join('');
  const ph = t < 45 ? ['Shielded flank', 'Mobs attack North, South and West. The rival side is quiet because the rival is soaking up part of the horde.', 'Build economy, towers, find the first resources.']
    : t < 62 ? ['The ebb', 'The horde is beaten back. An alarm fires: your quiet side is now the one that matters.', 'Start the rival-facing wall, gates and watchtowers.']
      : t < 85 ? ['Fortify and scout', 'Rival scouts and probes start to show up. A rival radar shows army size.', 'Trap fields, decoys, siege prep, hero sorties.']
        : ['Strike window', 'Both forts can now attack. The first to break the other core wins.', 'Catapults, heroes, caster sabotage on their portals.'];
  $('#race-card').innerHTML = `<h3>${ph[0]}</h3><ul><li>${ph[1]}</li><li><b>Do now:</b> ${ph[2]}</li></ul>`;
};
$('#race-slider').oninput = drawRace; drawRace();

// ---------- 3. portal states ----------
const PS = {
  hostile: { name: 'Hostile', col: '#ff5a3c', dir: 1, note: 'Spawns mobs that march at the fort.', tag: 'r' },
  paused: { name: 'Paused', col: '#3da5ff', dir: 0, note: 'Frozen for 8–10 s. Mobs stop spawning.', tag: 'b' },
  charmed: { name: 'Charmed', col: '#ff6fd0', dir: -1, note: 'Mobs fight for you for 6–8 s, then snap back.', tag: 'y' },
  backlash: { name: 'Backlash', col: '#ffd34d', dir: 2, note: 'A shockwave pushes the caster and nearby allies back.', tag: 'g' },
};
let ps = 'hostile'; const dots = [];
for (let i = 0; i < 7; i++) dots.push({ x: 300 - i * 24, y: 110 + ((i * 37) % 60) });
const drawPortalCard = () => {
  $('#portal-card').innerHTML = `<h3>Portal state</h3><div class="chips">${Object.entries(PS).map(([k, v]) => `<button class="chip ${k === ps ? 'on' : ''}" data-k="${k}">${v.name}</button>`).join('')}</div>
    <ul><li><b>${PS[ps].name}:</b> ${PS[ps].note}</li><li>Colour is the signal: red hostile, blue paused, pink charmed, gold backlash.</li></ul>`;
  $('#portal-card').querySelectorAll('button').forEach((b) => { b.onclick = () => { ps = b.dataset.k; drawPortalCard(); }; });
};
drawPortalCard();
setInterval(() => {
  const st = PS[ps]; let s = `<rect x="0" y="195" width="420" height="45" style="fill:var(--soft)"/>`;
  s += `<rect x="22" y="120" width="40" height="70" rx="6" style="fill:var(--blue);opacity:.8"/>` + T(22, 112, 'Your fort');
  s += `<ellipse cx="350" cy="140" rx="36" ry="62" fill="none" style="stroke:${st.col}" stroke-width="10"/><ellipse cx="350" cy="140" rx="28" ry="52" style="fill:${st.col};opacity:.35"/>`;
  s += T(318, 220, st.name, 'style="fill:var(--ink);font:800 14px system-ui"');
  dots.forEach((d, i) => {
    if (st.dir === 1) d.x -= 2.2; else if (st.dir === -1) d.x += 2.2; else if (st.dir === 2) d.x += (d.x < 330 ? 1 : 0);
    if (d.x < 70) d.x = 330 - (i % 3) * 8; if (d.x > 392) d.x = 330 - (i % 3) * 8;
    s += `<circle cx="${d.x}" cy="${d.y}" r="9" style="fill:${st.dir === -1 ? '#ff6fd0' : 'var(--ink)'}" opacity="${st.dir === 0 ? .45 : 1}"/>`;
  });
  s += `<circle cx="150" cy="95" r="12" style="fill:#b46bff"/>` + T(124, 80, 'Caster');
  if (ps === 'charmed' || ps === 'paused') s += `<line x1="162" y1="98" x2="316" y2="130" style="stroke:${st.col}" stroke-width="3" stroke-dasharray="6 4"/>`;
  $('#portal-chart').innerHTML = s;
}, 60);

// ---------- 4. betrayal ----------
const BS = [
  ['Final boss falls', 'The arena shakes. Everyone is exhausted and the horde is thinned.', [70, 70]],
  ['Relic drops', 'The extract item rolls out of a huge chest. Whoever touches it first becomes the carrier.', [70, 70]],
  ['Carry (slow, loud, glowing)', 'The carrier is visible on everyone\'s map and the horde rages at them.', [150, 150]],
  ['The gate opens', 'An Arch Gate opens at the far edge for 3 minutes. Friends can throw the relic across gaps.', [250, 205]],
  ['Extract or fight', 'Reach the gate to win the relic. Or take it from the carrier if you chose betrayal.', [352, 222]],
];
let bs = 0;
const drawBetraySteps = () => {
  $('#betray-steps').innerHTML = BS.map((b, i) => `<div class="st ${i === bs ? 'on' : ''}" data-i="${i}"><b>${i + 1}</b><div><strong>${b[0]}</strong><p>${b[1]}</p></div></div>`).join('');
  $('#betray-steps').querySelectorAll('.st').forEach((d) => { d.onclick = () => { bs = +d.dataset.i; drawBetraySteps(); drawBetray(); }; });
};
const drawBetray = () => {
  const p = BS[bs][2];
  let s = `<rect x="0" y="0" width="420" height="260" rx="12" style="fill:var(--soft)"/>`;
  s += `<path d="M70 70 C 120 80, 130 150, 150 150 S 230 190, 250 205 S 330 225, 352 222" fill="none" style="stroke:var(--line)" stroke-width="12" stroke-linecap="round"/>`;
  s += `<circle cx="70" cy="70" r="34" style="fill:var(--red);opacity:.25"/>` + T(34, 122, 'Boss arena');
  s += `<rect x="338" y="196" width="28" height="42" rx="6" style="fill:${bs >= 3 ? 'var(--green)' : 'var(--muted)'}"/>` + T(318, 190, bs >= 3 ? 'Arch Gate: OPEN' : 'Arch Gate: sealed');
  if (bs >= 2) for (let i = 0; i < 8; i++) { const a = i * 0.8 + Date.now() / 900; s += `<circle cx="${p[0] + Math.cos(a) * (46 + (i % 3) * 8)}" cy="${p[1] + Math.sin(a) * (30 + (i % 2) * 10)}" r="5" style="fill:var(--red)"/>`; }
  s += `<circle cx="${p[0]}" cy="${p[1]}" r="${bs >= 1 ? 20 : 0}" style="fill:var(--yellow);opacity:.4"/><circle cx="${p[0]}" cy="${p[1]}" r="10" style="fill:var(--yellow);stroke:var(--ink)" stroke-width="2"/>` + T(p[0] - 18, p[1] - 26, bs >= 1 ? 'Relic' : '');
  $('#betray-chart').innerHTML = s;
};
drawBetraySteps(); drawBetray(); setInterval(() => { if (bs >= 2) drawBetray(); }, 200);

// ---------- 5. royale ----------
const PAL = ['#2d7ff9', '#ff5a3c', '#22b36b', '#ffc233', '#b46bff', '#ff6fd0', '#18b8c9', '#8a7a5c'];
let team = [0, 1, 2, 3, 4, 5, 6, 7];
const drawRoy = () => {
  const cx = 210, cy = 160, R = 120, pts = team.map((_, i) => [cx + Math.cos(i / 8 * 6.2832 - 1.5708) * R, cy + Math.sin(i / 8 * 6.2832 - 1.5708) * R]);
  let s = `<circle cx="${cx}" cy="${cy}" r="${R - 18}" style="fill:var(--soft)"/>` + T(cx - 44, cy + 4, 'Horde tide', 'style="fill:var(--muted);font:800 13px system-ui"');
  let fronts = 0;
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8, same = team[i] === team[j]; if (!same) fronts++;
    s += `<line x1="${pts[i][0]}" y1="${pts[i][1]}" x2="${pts[j][0]}" y2="${pts[j][1]}" style="stroke:${same ? 'var(--green)' : 'var(--red)'}" stroke-width="${same ? 6 : 3}" ${same ? '' : 'stroke-dasharray="6 6"'} stroke-linecap="round"/>`;
  }
  pts.forEach((p, i) => { s += `<g data-i="${i}" style="cursor:pointer"><circle cx="${p[0]}" cy="${p[1]}" r="22" style="fill:${PAL[team[i]]};stroke:var(--ink)" stroke-width="3"/>` + T(p[0] - 4, p[1] + 5, i + 1, 'style="fill:#fff;font:900 14px system-ui;pointer-events:none"') + '</g>'; });
  $('#roy-chart').innerHTML = s;
  $('#roy-chart').querySelectorAll('g[data-i]').forEach((g) => { g.onclick = () => { const i = +g.dataset.i; team[i] = (team[i] + 1) % 8; drawRoy(); }; });
  const teams = new Set(team).size;
  const verdict = fronts <= 2 ? 'Two clear sides: easy to read, big fights.' : fronts <= 4 ? 'A few hot borders: proxy battles and charm raids.' : fronts <= 6 ? 'Lots of borders: pacts will break.' : 'Total chaos: expect betrayals everywhere.';
  $('#roy-card').innerHTML = `<h3>${teams} team${teams > 1 ? 's' : ''}, ${fronts} hot border${fronts === 1 ? '' : 's'}</h3><ul><li>${verdict}</li>
    <li><b>Tap a seat</b> to change its colour; same colour next to each other = allies (green).</li><li>Red dashed lines are where the proxy battles happen.</li>
    <li>Allies share vision and a resource line. Breaking a pact costs reputation.</li></ul>`;
};
$('#roy-solo').onclick = () => { team = [0, 1, 2, 3, 4, 5, 6, 7]; drawRoy(); };
$('#roy-pairs').onclick = () => { team = [0, 0, 1, 1, 2, 2, 3, 3]; drawRoy(); };
$('#roy-two').onclick = () => { team = [0, 0, 0, 0, 1, 1, 1, 1]; drawRoy(); };
$('#roy-rand').onclick = () => { team = team.map(() => Math.floor(Math.random() * 4)); drawRoy(); };
drawRoy();

// ---------- 6. overlord ----------
const FX0 = 135, FX1 = 285, FY0 = 110, FY1 = 220, TILE = 20;
const WS = [
  { n: 'Broken wall', x: 210, y: 110, real: true }, { n: 'Open gate', x: 285, y: 165, real: true },
  { n: 'Lone tower', x: 100, y: 70, real: true }, { n: 'Mine outpost', x: 360, y: 60, real: true },
  { n: 'Harvester bots', x: 50, y: 285, real: true }, { n: 'Supply cart', x: 380, y: 300, real: true },
];
const dist = (p) => Math.max(0, FX0 - p.x, p.x - FX1, FY0 - p.y, p.y - FY1) / TILE;
let decoy = false, ward = false, dread = 100, msg = 'Pick a sight range and summon at a weak spot.';
const list = () => WS.concat(decoy ? [{ n: 'Decoy gap', x: 60, y: 180, real: false }] : []);
const sight = () => (ward ? 1 : +$('#ov-slider').value);
const drawOv = () => {
  const r = sight() * TILE; $('#ov-val').textContent = `${sight()} tile${sight() > 1 ? 's' : ''}${ward ? ' (blinded)' : ''}`;
  let s = `<rect x="0" y="0" width="420" height="330" rx="12" style="fill:var(--soft)"/>`;
  s += `<rect x="${FX0 - r}" y="${FY0 - r}" width="${FX1 - FX0 + 2 * r}" height="${FY1 - FY0 + 2 * r}" rx="${r + 8}" style="fill:var(--yellow);opacity:.22"/>`;
  s += `<rect x="${FX0}" y="${FY0}" width="${FX1 - FX0}" height="${FY1 - FY0}" rx="8" style="fill:var(--card);stroke:var(--ink)" stroke-width="8"/>` + T(184, 170, '? fort ?', 'style="fill:var(--muted);font:800 15px system-ui"');
  let seen = 0;
  list().forEach((p) => { if (dist(p) <= sight()) { seen++; s += `<circle cx="${p.x}" cy="${p.y}" r="10" style="fill:${p.real ? 'var(--red)' : 'var(--yellow)'};stroke:var(--ink)" stroke-width="2"/>` + T(p.x - 28, p.y - 16, p.n); } });
  $('#ov-chart').innerHTML = s;
  $('#ov-kpi').innerHTML = `<span>👁 Weak spots seen: ${seen}</span><span>⚡ Dread: ${Math.round(dread)}</span>`;
  $('#ov-card').innerHTML = `<h3>${msg}</h3><ul><li>The overlord never sees inside the walls.</li><li>Seeing farther costs Dread income in the real game.</li><li>Decoys cost the defenders materials; wards cost mana.</li></ul>`;
};
$('#ov-slider').oninput = drawOv;
$('#ov-decoy').onclick = () => { decoy = !decoy; $('#ov-decoy').classList.toggle('on', decoy); drawOv(); };
$('#ov-ward').onclick = () => { ward = !ward; $('#ov-ward').classList.toggle('on', ward); drawOv(); };
$('#ov-summon').onclick = () => {
  const v = list().filter((p) => dist(p) <= sight());
  if (dread < 25) { msg = 'Not enough Dread. Wait for it to fill.'; return drawOv(); }
  if (!v.length) { msg = 'Nothing visible to target.'; return drawOv(); }
  const p = v[Math.floor(Math.random() * v.length)]; dread -= 25;
  msg = p.real ? `Summoned at ${p.n}: the defenders scramble!` : 'Summoned at the decoy: wasted Dread!'; drawOv();
};
setInterval(() => { if (dread < 100) { dread = Math.min(100, dread + 2); drawOv(); } }, 500);
drawOv();
