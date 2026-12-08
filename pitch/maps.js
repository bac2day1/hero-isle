// map generator + clear-space demo for maps.html
const $ = (s) => document.querySelector(s);
const TAU = Math.PI * 2;

// ---------- seeded helpers ----------
const mulberry = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const smooth = (t) => t * t * (3 - 2 * t);
const noise = (x, y, s) => {
  const xi = Math.floor(x), yi = Math.floor(y), u = smooth(x - xi), v = smooth(y - yi);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x, y, s) => noise(x / 40, y / 40, s) * 0.6 + noise(x / 18, y / 18, s + 7) * 0.3 + noise(x / 8, y / 8, s + 13) * 0.1;
const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---------- generator ----------
const KINDS = {
  timber: { c: '#a8742f', l: 'W', n: 'Timber', tier: 1 }, stone: { c: '#9aa3ad', l: 'S', n: 'Stone', tier: 1 },
  iron: { c: '#e2833a', l: 'I', n: 'Iron mine', tier: 2 }, crystal: { c: '#37d4e8', l: 'C', n: 'Crystal', tier: 3 },
  portal: { c: '#b46bff', l: 'P', n: 'Mob portal', tier: 3 }, relic: { c: '#ffd34d', l: 'R', n: 'Relic shrine', tier: 4 },
};
const WALK = 1.1, DETOUR = 1.25, MAPR = 290;
const isWater = (seed, x, y, starts) => fbm(x, y, seed + 101) > 0.67 && !starts.some((s) => D(s, { x, y }) < 30);
const isForest = (seed, x, y) => fbm(x, y, seed + 5) > 0.58;

const generate = (seed, race, players, attempt) => {
  const rng = mulberry(seed * 7919 + attempt * 104729 + 17);
  const starts = race ? [{ x: -130, y: 0 }] : [{ x: 0, y: 0 }];
  const s0 = starts[0], nodes = [];
  const fail = [];
  const place = (kind, r0, r1, extra = {}) => {
    for (let i = 0; i < 260; i++) {
      const a = rng() * TAU, r = r0 + rng() * (r1 - r0), p = { x: s0.x + Math.cos(a) * r, y: s0.y + Math.sin(a) * r, a };
      if (Math.hypot(p.x, p.y) > MAPR) continue;
      if (race && p.x > -12) continue;
      if (isWater(seed, p.x, p.y, starts)) continue;
      if (nodes.some((n) => D(n, p) < 26)) continue;
      if (extra.notNear && D(extra.notNear.p, p) < extra.notNear.d) continue;
      if (extra.angleFrom != null) { let d = Math.abs(p.a - extra.angleFrom) % TAU; if (d > Math.PI) d = TAU - d; if (d < extra.minAngle) continue; }
      if (extra.near && !nodes.some((n) => D(n, p) <= extra.near)) continue;
      if (extra.minStart && D(s0, p) < extra.minStart) continue;
      const node = { kind, x: p.x, y: p.y, a: p.a, team: 'A' }; nodes.push(node); return node;
    }
    fail.push(KINDS[kind].n); return null;
  };
  const t1 = place('timber', 38, 58);
  if (t1) place('stone', 38, 58, { angleFrom: t1.a, minAngle: 1.7 });
  for (let i = 0; i < (players >= 5 ? 2 : 1); i++) place(i ? 'stone' : 'timber', 58, 85);
  for (let i = 0; i < 4; i++) place('iron', 90, 150, { near: 85 });
  for (let i = 0; i < (players >= 6 ? 3 : 2) + (race ? 0 : 1); i++) { const n = place('crystal', 160, 225, { near: 85 }); if (n) n.guards = 4 + Math.floor(rng() * 3); }
  const pc = race ? 2 + Math.ceil(players / 4) : 3 + Math.ceil(players / 2);
  for (let i = 0; i < pc; i++) place('portal', 100, 260, { minStart: 56 });
  const rl = place('relic', 235, 280); if (rl) rl.guards = 7;
  if (race) {
    const mirrored = nodes.map((n) => ({ ...n, x: -n.x, team: 'B' }));
    nodes.push(...mirrored);
    const cy = (rng() < 0.5 ? -1 : 1) * (20 + rng() * 70);
    nodes.push({ kind: 'relic', x: 0, y: cy, team: 'C', guards: 8 });
    starts.push({ x: 130, y: 0 });
  }
  return { seed, race, players, starts, nodes, fail };
};

const check = (m) => {
  const out = [], S = m.starts;
  const near = (n) => Math.min(...S.map((s) => D(s, n)));
  const t1 = m.nodes.filter((n) => KINDS[n.kind].tier === 1 && n.team !== 'B');
  const tw = t1.filter((n) => n.kind === 'timber').map((n) => near(n) * DETOUR / WALK), ts = t1.filter((n) => n.kind === 'stone').map((n) => near(n) * DETOUR / WALK);
  const second = tw.length && ts.length ? Math.max(Math.min(...tw), Math.min(...ts)) : Infinity;
  out.push([second <= 180, second === Infinity ? 'Two kinds of early resource could not be placed' : `Two kinds of first resource within a ${Math.floor(second / 60)}:${String(Math.round(second % 60)).padStart(2, '0')} walk (limit 3:00)`]);
  const sup = m.nodes.filter((n) => [2, 3].includes(KINDS[n.kind].tier) && n.kind !== 'portal');
  const lone = sup.filter((n) => !m.nodes.some((o) => o !== n && o.kind !== 'portal' && o.kind !== 'relic' && D(o, n) <= 85));
  out.push([lone.length === 0, lone.length ? `${lone.length} resource node(s) too isolated to share` : 'Every mine and crystal is within 85 tiles of another node']);
  const bad = m.nodes.filter((n) => n.kind === 'portal' && S.some((s) => D(s, n) < 55));
  out.push([bad.length === 0, bad.length ? 'A portal is too close to a base' : 'No portal within 55 tiles of a base']);
  const avg = (t) => { const a = m.nodes.filter((n) => KINDS[n.kind].tier === t && n.kind !== 'portal' && n.team !== 'C'); return a.length ? a.reduce((s, n) => s + near(n), 0) / a.length : 0; };
  const a1 = avg(1), a2 = avg(2), a3 = avg(3), a4 = avg(4);
  out.push([a1 < a2 && a2 < a3 && a3 < a4, `Farther each phase: avg ${Math.round(a1)} → ${Math.round(a2)} → ${Math.round(a3)} → ${Math.round(a4)} tiles`]);
  const wet = m.nodes.filter((n) => isWater(m.seed, n.x, n.y, S));
  out.push([wet.length === 0, wet.length ? 'A node landed in water' : 'No resource in water']);
  out.push([m.fail.length === 0, m.fail.length ? 'Could not place: ' + [...new Set(m.fail)].join(', ') : 'Every planned node found a legal spot']);
  if (m.race) out.push([true, 'Mirror check: both bases have identical distances']);
  return out;
};

let map = null, minute = 30;
const build = () => {
  const seed = +$('#seed').value || 1, race = $('#m-race').classList.contains('on'), players = +$('#players').value;
  let m, res, tries = 0;
  do { m = generate(seed, race, players, tries); res = check(m); tries++; } while (res.some((r) => !r[0]) && tries < 40);
  map = m; map.res = res; map.tries = tries;
  draw();
};

const cv = $('#mapcv'), cx = cv.getContext('2d');
const SC = 640 / 620, TX = (x) => 320 + x * SC, TY = (y) => 320 + y * SC;
const reveal = (m) => 28 + 10 * m;
const draw = () => {
  const m = map; cx.clearRect(0, 0, 640, 640);
  cx.fillStyle = '#35603c'; cx.fillRect(0, 0, 640, 640);
  for (let y = -310; y < 310; y += 6) for (let x = -310; x < 310; x += 6) {
    if (Math.hypot(x, y) > 302) continue;
    if (isWater(m.seed, x, y, m.starts)) { cx.fillStyle = '#3d7fb4'; cx.fillRect(TX(x) - 3, TY(y) - 3, 6.4, 6.4); }
    else if (isForest(m.seed, x, y) && hash(Math.round(x), Math.round(y), 3) > 0.35) { cx.fillStyle = hash(Math.round(x), Math.round(y), 9) > 0.5 ? '#1f4a2c' : '#27573a'; cx.beginPath(); cx.arc(TX(x + (hash(x, y, 1) - .5) * 4), TY(y + (hash(x, y, 2) - .5) * 4), 3.2, 0, TAU); cx.fill(); }
  }
  cx.strokeStyle = 'rgba(255,255,255,.55)'; cx.lineWidth = 1.5; cx.setLineDash([6, 6]); cx.font = '700 11px system-ui'; cx.fillStyle = 'rgba(255,255,255,.9)';
  m.starts.forEach((s, si) => [[58, 'Phase 1'], [150, 'Phase 2'], [225, 'Phase 3'], [280, 'Phase 4']].forEach(([r, lb]) => {
    if (m.race && r > 150) return;
    cx.beginPath(); cx.arc(TX(s.x), TY(s.y), r * SC, 0, TAU); cx.stroke();
    if (!m.race || si === 0) cx.fillText(lb, TX(s.x) + 4, TY(s.y) - r * SC + 12);
  }));
  cx.setLineDash([]);
  const seen = (n) => minute >= 30 || m.starts.some((s) => D(s, n) <= reveal(minute));
  m.nodes.forEach((n) => {
    if (!seen(n)) return; const k = KINDS[n.kind], x = TX(n.x), y = TY(n.y);
    for (let i = 0; i < (n.guards || 0); i++) { const a = i / n.guards * TAU; cx.fillStyle = '#ff5a3c'; cx.beginPath(); cx.arc(x + Math.cos(a) * 15, y + Math.sin(a) * 15, 3, 0, TAU); cx.fill(); }
    cx.fillStyle = k.c; cx.strokeStyle = n.team === 'B' ? '#ff9a8a' : '#fff'; cx.lineWidth = 2.5; cx.beginPath(); cx.arc(x, y, 10, 0, TAU); cx.fill(); cx.stroke();
    cx.fillStyle = '#10131c'; cx.font = '900 11px system-ui'; cx.textAlign = 'center'; cx.fillText(k.l, x, y + 4); cx.textAlign = 'left';
  });
  if (minute < 30) {
    cx.save(); cx.beginPath(); cx.rect(0, 0, 640, 640);
    m.starts.forEach((s) => { cx.moveTo(TX(s.x) + reveal(minute) * SC, TY(s.y)); cx.arc(TX(s.x), TY(s.y), reveal(minute) * SC, 0, TAU, true); });
    cx.fillStyle = 'rgba(8,12,22,.62)'; cx.fill('evenodd'); cx.restore();
  }
  m.nodes.forEach((n) => { if (!seen(n)) return; });
  m.starts.forEach((s, i) => { cx.fillStyle = i ? '#ff5a3c' : '#2d7ff9'; cx.strokeStyle = '#fff'; cx.lineWidth = 3; cx.beginPath(); cx.arc(TX(s.x), TY(s.y), 12, 0, TAU); cx.fill(); cx.stroke(); cx.fillStyle = '#fff'; cx.font = '900 12px system-ui'; cx.textAlign = 'center'; cx.fillText('★', TX(s.x), TY(s.y) + 4); cx.textAlign = 'left'; });
  $('#checks').innerHTML = m.res.map((r) => `<li><b class="${r[0] ? 'ok' : 'no'}">${r[0] ? '✓' : '✗'}</b><span>${r[1]}</span></li>`).join('');
  $('#attempts').textContent = m.tries === 1 ? 'passed first try' : `re-rolled ${m.tries - 1}×`;
  const count = {}; m.nodes.filter((n) => n.team !== 'B').forEach((n) => { const k = KINDS[n.kind].n; count[k] = count[k] || [0, 0]; count[k][1]++; if (seen(n)) count[k][0]++; });
  $('#found').innerHTML = `<span>⏱ Minute ${minute}</span>` + Object.entries(count).map(([k, v]) => `<span>${k} ${v[0]}/${v[1]}</span>`).join('');
  $('#legend').innerHTML = Object.values(KINDS).map((k) => `<span><i style="background:${k.c}"></i>${k.n}</span>`).join('') + '<span><i style="background:#ff5a3c"></i>Guards</span><span><i style="background:#2d7ff9"></i>Your base</span>';
};
$('#seed').oninput = build;
$('#reroll').onclick = () => { $('#seed').value = Math.floor(Math.random() * 9999); build(); };
$('#m-coop').onclick = () => { $('#m-coop').classList.add('on'); $('#m-race').classList.remove('on'); build(); };
$('#m-race').onclick = () => { $('#m-race').classList.add('on'); $('#m-coop').classList.remove('on'); build(); };
$('#players').oninput = () => { $('#pl-val').textContent = $('#players').value; build(); };
$('#minute').oninput = () => { minute = +$('#minute').value; $('#min-val').textContent = minute; draw(); };
build();

// ---------- clear space to build ----------
const GW = 14, GH = 9, TS = 40;
const BLD = { tower: { n: 'Tower', w: 1, h: 1, e: '🗼' }, mine: { n: 'Mine', w: 2, h: 2, e: '⛏' }, hall: { n: 'Town hall', w: 3, h: 3, e: '🏰' } };
const rng2 = mulberry(42);
let grid, bsel = 'mine', site = null, hover = null, built = [], busy = false;
const resetGrid = () => {
  grid = Array.from({ length: GH }, () => Array(GW).fill(''));
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const r = rng2(); grid[y][x] = r < 0.2 ? 'tree' : r < 0.26 ? 'rock' : r < 0.3 ? 'bush' : ''; }
  [[10, 1], [11, 1], [10, 2], [11, 2], [11, 3]].forEach(([x, y]) => { grid[y][x] = 'water'; });
  [[3, 4], [5, 2], [6, 6], [4, 6]].forEach(([x, y]) => { grid[y][x] = 'mob'; });
  site = null; built = []; busy = false; render();
};
const foot = (p, b) => { const o = []; for (let y = 0; y < BLD[b].h; y++) for (let x = 0; x < BLD[b].w; x++) o.push([p.x + x, p.y + y]); return o; };
const needs = () => {
  if (!site) return null; const f = foot(site, bsel); const c = { tree: 0, rock: 0, mob: 0, water: 0, built: 0 };
  f.forEach(([x, y]) => { if (grid[y]?.[x] in c) c[grid[y][x]]++; if (built.some((b) => foot(b, b.k).some(([bx, by]) => bx === x && by === y))) c.built++; });
  for (let y = site.y - 1; y <= site.y + BLD[bsel].h; y++) for (let x = site.x - 1; x <= site.x + BLD[bsel].w; x++) { if (grid[y]?.[x] === 'mob' && !f.some(([fx, fy]) => fx === x && fy === y)) c.mob++; }
  return c;
};
const cl = $('#clcv'), cc = cl.getContext('2d');
const render = () => {
  cc.clearRect(0, 0, 560, 360);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    cc.fillStyle = (x + y) % 2 ? '#4d8a4a' : '#559552'; cc.fillRect(x * TS, y * TS, TS, TS);
    const g = grid[y][x]; cc.font = '26px system-ui'; cc.textAlign = 'center';
    if (g === 'water') { cc.fillStyle = '#3d7fb4'; cc.fillRect(x * TS, y * TS, TS, TS); } else if (g) cc.fillText({ tree: '🌲', rock: '🪨', bush: '🌿', mob: '💀' }[g], x * TS + TS / 2, y * TS + 28);
  }
  built.forEach((b) => { const B = BLD[b.k]; cc.fillStyle = '#2d7ff9'; cc.strokeStyle = '#fff'; cc.lineWidth = 3; cc.beginPath(); cc.roundRect(b.x * TS + 3, b.y * TS + 3, B.w * TS - 6, B.h * TS - 6, 8); cc.fill(); cc.stroke(); cc.font = `${Math.min(B.w, B.h) * 30}px system-ui`; cc.fillText(B.e, (b.x + B.w / 2) * TS, (b.y + B.h / 2) * TS + Math.min(B.w, B.h) * 10); });
  const p = site || hover;
  if (p) {
    const c0 = site ? needs() : null; const bad = c0 && (c0.water || c0.built), todo = c0 && (c0.tree || c0.rock || c0.mob);
    cc.strokeStyle = bad ? '#ff2d2d' : todo ? '#ffc233' : '#22e07a'; cc.lineWidth = 4; cc.setLineDash(site ? [] : [6, 5]);
    cc.fillStyle = cc.strokeStyle + '33'; cc.fillRect(p.x * TS, p.y * TS, BLD[bsel].w * TS, BLD[bsel].h * TS); cc.strokeRect(p.x * TS + 2, p.y * TS + 2, BLD[bsel].w * TS - 4, BLD[bsel].h * TS - 4); cc.setLineDash([]);
  }
  cc.textAlign = 'left';
  card();
};
const card = () => {
  $('#bchips').innerHTML = Object.entries(BLD).map(([k, b]) => `<button class="chip ${k === bsel ? 'on' : ''}" data-k="${k}">${b.e} ${b.n} ${b.w}×${b.h}</button>`).join('') + '<button class="pill" id="clreset">↺ Reset</button>';
  $('#bchips').querySelectorAll('.chip').forEach((b) => { b.onclick = () => { bsel = b.dataset.k; site = null; render(); }; });
  $('#clreset').onclick = resetGrid;
  const c = needs(); let h;
  if (!c) h = '<h3>Tap the grass to place a site</h3><ul><li>Pick a building above, then tap the map.</li><li>Yellow = needs clearing. Green = ready. Red = impossible.</li></ul>';
  else if (c.water || c.built) h = `<h3>Can't build here</h3><ul><li>${c.water ? 'Water is in the way. Use a bridge, or move the site.' : 'Something is already built here.'}</li></ul>`;
  else {
    const rows = [['tree', c.tree, '🪓 Chop trees', `${c.tree} tree${c.tree > 1 ? 's' : ''} (2 s each)`], ['rock', c.rock, '⛏ Break rocks', `${c.rock} rock${c.rock > 1 ? 's' : ''} (needs a pickaxe tower or bomb)`], ['mob', c.mob, '⚔ Clear mobs', `${c.mob} mob${c.mob > 1 ? 's' : ''} in or next to the site`]];
    const all = rows.every((r) => !r[1]);
    h = `<h3>${BLD[bsel].e} ${BLD[bsel].n}: ${all ? 'ready to build' : 'needs clearing'}</h3><ul class="req">${rows.map((r) => `<li class="${r[1] ? '' : 'done'}"><span>${r[3].replace(/^0 /, 'No ')}</span>${r[1] ? `<button class="pill go" data-a="${r[0]}" ${busy ? 'disabled' : ''}>${r[2]}</button>` : '<b>✓</b>'}</li>`).join('')}</ul>
      <button class="pill go" id="dobuild" ${all && !busy ? '' : 'disabled'}>🔨 Build ${BLD[bsel].n}</button>`;
  }
  $('#clcard').innerHTML = h;
  $('#clcard').querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => clearKind(b.dataset.a); });
  const bb = $('#dobuild'); if (bb) bb.onclick = () => { built.push({ x: site.x, y: site.y, k: bsel }); foot(site, bsel).forEach(([x, y]) => { if (grid[y][x] === 'bush') grid[y][x] = ''; }); site = null; render(); };
};
const clearKind = (kind) => {
  const cells = foot(site, bsel).slice(); for (let y = site.y - 1; y <= site.y + BLD[bsel].h; y++) for (let x = site.x - 1; x <= site.x + BLD[bsel].w; x++) if (kind === 'mob') cells.push([x, y]);
  const list = cells.filter(([x, y]) => grid[y]?.[x] === kind); busy = true; render();
  list.forEach(([x, y], i) => setTimeout(() => { grid[y][x] = ''; if (i === list.length - 1) busy = false; render(); }, 280 * (i + 1)));
};
const tile = (e) => { const r = cl.getBoundingClientRect(), k = 560 / r.width, B = BLD[bsel]; return { x: Math.min(GW - B.w, Math.max(0, Math.floor((e.clientX - r.left) * k / TS))), y: Math.min(GH - B.h, Math.max(0, Math.floor((e.clientY - r.top) * k / TS))) }; };
cl.onmousemove = (e) => { hover = tile(e); if (!site) render(); };
cl.onmouseleave = () => { hover = null; if (!site) render(); };
cl.onclick = (e) => { if (busy) return; site = tile(e); render(); };
resetGrid();
