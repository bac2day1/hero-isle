// Hero Isle team play: jobs workload demo, lull rotation, helper bots.
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const thumb = (n) => `img/${slug(n)}.webp`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- jobs workload ----------
const JOBS = [
  { k: 'Defend the walls', img: 'Building Tower Cannon Blue', w: 0.34, bots: false },
  { k: 'Harvest resources', img: 'Wood Log Stack', w: 0.2, bots: true },
  { k: 'Build and upgrade', img: 'Hammer A', w: 0.2, bots: true },
  { k: 'Repair', img: 'Anvil', w: 0.1, bots: true },
  { k: 'Scout and hunt', img: 'Map', w: 0.16, bots: false },
];
const PRESETS = [['Solo + 3 bots', 1, 3], ['Trio', 3, 0], ['Squad of 8', 8, 0], ['8 + 4 bots', 8, 4]];
const BOT_CAP = 0.5, BOT_PRESSURE = 0.45, PRESSURE = 1.25;

const solve = (h, b) => {
  const D = PRESSURE * (h + BOT_PRESSURE * b);
  const need = JOBS.map((j) => D * j.w), cov = JOBS.map(() => 0), hum = JOBS.map(() => 0), bot = JOBS.map(() => 0);
  let idle = 0;
  const worst = (ok) => { let bi = -1, bv = 1e-9; JOBS.forEach((j, i) => { const u = need[i] - cov[i]; if (ok(j) && u > bv) { bv = u; bi = i; } }); return bi; };
  for (let n = 0; n < b; n++) {
    const i = worst((j) => j.bots);
    if (i < 0) { idle += BOT_CAP; continue; }
    const add = Math.min(BOT_CAP, need[i] - cov[i]); cov[i] += add; bot[i] += add; idle += BOT_CAP - add;
  }
  for (let n = 0; n < h * 4; n++) { const i = worst(() => true); if (i < 0) break; const add = Math.min(0.25, need[i] - cov[i]); cov[i] += add; hum[i] += add; }
  const covered = cov.reduce((s, v) => s + v, 0) / D;
  return { D, need, cov, hum, bot, idle, covered };
};

let jh = 3, jb = 0;
const renderJobs = () => {
  const r = solve(jh, jb);
  $('#jb-hn').textContent = jh; $('#jb-bn').textContent = jb;
  $('#jb-h').value = jh; $('#jb-b').value = jb;
  $('#jb-pre').querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.h) === jh && Number(b.dataset.b) === jb));
  $('#jb-rows').innerHTML = JOBS.map((j, i) => {
    const f = r.cov[i] / r.need[i], col = f >= 0.95 ? 'var(--green)' : f >= 0.65 ? 'var(--yellow)' : 'var(--red)';
    const who = [r.hum[i] > 0 ? `<span><img src="${thumb('Knight')}" alt="Humans">${r.hum[i].toFixed(1)}</span>` : '', r.bot[i] > 0 ? `<span><img src="${thumb('Clanker')}" alt="Bots">${r.bot[i].toFixed(1)}</span>` : ''].join('') || '<span class="muted">nobody</span>';
    return `<div class="jb-row"><img src="${thumb(j.img)}" alt=""><div class="jb-main"><b>${j.k}</b><div class="jb-bar"><i style="width:${Math.min(100, f * 100).toFixed(0)}%;background:${col}"></i></div></div><div class="jb-who">${who}</div><div class="jb-pct">${Math.round(f * 100)}%</div></div>`;
  }).join('');
  const c = Math.round(r.covered * 100);
  const [cls, msg] = c < 65 ? ['bad', 'Overrun. Too hard: add people or ease the pressure.'] : c <= 90 ? ['ok', 'A little too much to do. This is the feel to aim for.'] : ['meh', 'Too comfy. The game would turn up the pressure.'];
  $('#jb-sum').className = `op-sum ${cls}`;
  $('#jb-sum').innerHTML = `<b>${c}% of the work is covered</b><span>${msg}</span>${r.idle > 0.3 ? `<small>Extra bots are idle: bots can only do chores, so more of them stops helping.</small>` : '<small>Bots only do chores. Humans cover the fighting and scouting.</small>'}`;
};
PRESETS.forEach(([n, h, b]) => { const e = el('button', '', n); e.dataset.h = h; e.dataset.b = b; e.onclick = () => { jh = h; jb = b; renderJobs(); }; $('#jb-pre').appendChild(e); });
$('#jb-h').oninput = (e) => { jh = Number(e.target.value); renderJobs(); };
$('#jb-b').oninput = (e) => { jb = Number(e.target.value); renderJobs(); };
renderJobs();

const ROLES = [
  { n: 'Defender', hero: 'Knight', pts: ['Holds a side of the wall.', 'Bonus: hits harder while guarding the fort.'] },
  { n: 'Runner', hero: 'Rogue', pts: ['Fast. Carries 2× resources and sees farther in the fog.', 'Finds nodes, scouts portals.'] },
  { n: 'Builder', hero: 'Engineer', pts: ['Builds and repairs about 2× faster.', 'Can place blueprints from farther away.'] },
  { n: 'Summoner', hero: 'Mage', pts: ['Spends mana to call short-lived helper spirits.', 'Gets the most out of bots.'] },
  { n: 'Talk to win', hero: 'Ranger', rec: true, pts: ['Quick pings, no voice needed: "Need iron", "West is cracking", "Going to hunt".', 'A team "needs" board shows shortages. The pace is tuned so you must call things out.'] },
];
$('#jb-roles').innerHTML = ROLES.map((r) => `<article class="tile${r.rec ? ' rec' : ''}"><div class="role-h"><img src="${thumb(r.hero)}" alt=""><h3>${r.n}</h3></div><ul>${r.pts.map((p) => `<li>${p}</li>`).join('')}</ul></article>`).join('')
  + '<article class="tile"><h3>Swap any time</h3><p class="tag">Jobs, not locked classes</p><ul><li>Any hero can do any job.</li><li>Matching your hero\'s strength gives about +30%, so smart min/maxing pays.</li></ul></article>';

// ---------- lull rotation ----------
const DIRS = { 4: ['North', 'East', 'South', 'West'], 8: ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'] };
const LULL_JOBS = ['plant a tower on the quiet side', 'rush the gold node', 'upgrade a wall', 'scout the fog edge', 'craft one combo at the command post', 'escort a hauler bot'];
const CYCLE = 60, SPEED = 3;
let sides = 4;
const lulls = () => { const slot = CYCLE / sides, len = sides === 4 ? 8 : 5; return DIRS[sides].map((d, i) => ({ d, a: i * slot + (slot - len) / 2, len })); };
const renderLullChart = () => {
  const L = lulls();
  $('#ll-chart').innerHTML = `<div class="ll-grid">${L.map((l) => `<div class="ll-row"><b>${l.d}</b><div class="ll-track"><i style="left:${(l.a / CYCLE) * 100}%;width:${(l.len / CYCLE) * 100}%"></i></div></div>`).join('')}<div class="ll-cursor" id="ll-cur"></div></div>`;
  $('#ll-n').querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.n) === sides));
};
[4, 8].forEach((n) => { const b = el('button', '', `${n} sides`); b.dataset.n = n; b.onclick = () => { sides = n; renderLullChart(); }; $('#ll-n').appendChild(b); });
renderLullChart();
setInterval(() => {
  const cur = $('#ll-cur'); if (!cur || document.hidden) return;
  const t = ((performance.now() / 1000) * SPEED) % CYCLE;
  cur.style.left = `calc(var(--off) + (100% - var(--off)) * ${t / CYCLE})`;
  const L = lulls(), i = L.findIndex((l) => t >= l.a && t < l.a + l.len);
  $('#ll-now').innerHTML = i < 0 ? '<b>All sides are pushing.</b> Everyone is busy.' : `<b>${L[i].d} is quiet.</b> One player is free to ${LULL_JOBS[i % LULL_JOBS.length]}. <span class="muted">(${Math.ceil(L[i].a + L[i].len - t)}s of game time left)</span>`;
}, 250);

$('#ll-rules').innerHTML = [
  { t: 'Earned, not handed out', pts: ['Clear a side quickly and its lull arrives sooner.', 'Fail to hold it and the lull is skipped and the push grows.'] },
  { t: 'One free player at a time', pts: ['The free player does one big job: place a tower, craft a combo, rush a node, scout.', 'Everyone else keeps fighting. Nobody has to wait.'] },
  { t: 'Still a little too much', pts: ['While someone is away, other sides get slightly busier.', 'Teams that call "I\'ve got west, you take north" win.'] },
  { t: 'Solo players', pts: ['The lull is your window to build one big thing.', 'Bots keep chores going while you are away.'] },
].map((r) => `<article class="tile"><h3>${r.t}</h3><ul>${r.pts.map((p) => `<li>${p}</li>`).join('')}</ul></article>`).join('');

// ---------- bots ----------
const BOTS = [
  { n: 'Hauler', img: 'Clanker', job: 'Harvest', how: 'Buy at the command post (about 20 iron)', pts: ['Carries resources from nodes to the post, 3 at a time.', 'Slow, and mobs love to chase it.'] },
  { n: 'Builder', img: 'Robot One', job: 'Build', how: 'Buy at the command post (about 30 iron + gems)', pts: ['Builds blueprints a human placed, at half human speed.', 'Needs materials delivered first.'] },
  { n: 'Mender', img: '4GTN', job: 'Repair', how: 'Buy at the command post (about 25 stone)', pts: ['Repairs walls and towers. Uses a bit of stone each time.', 'Won\'t fight. Runs away when hit.'] },
  { n: 'Spirit helper', img: 'Mage', job: 'Any chore', how: 'A caster spends mana (lasts ~90 seconds)', pts: ['Temporary. Picks up the nearest chore.', 'Free to call, but ties up the caster\'s mana.'] },
];
$('#bt-types').innerHTML = BOTS.map((b) => `<article class="tile"><div class="role-h"><img src="${thumb(b.img)}" alt=""><div><h3>${b.n}</h3><span class="cat" style="background:var(--blue)">${b.job}</span></div></div><p class="tag">${b.how}</p><ul>${b.pts.map((p) => `<li>${p}</li>`).join('')}</ul></article>`).join('');

$('#bt-rules').innerHTML = [
  '<b>Half speed.</b> About half a human\'s pace, with small carry loads.',
  '<b>Chores only.</b> They haul, build and repair. They never pick a boss fight, choose targets or place items.',
  '<b>No secrets.</b> They only go where your team has already lit up the map. They can\'t find nodes or portals.',
  '<b>They can die.</b> Mobs chase them, so they need a safe route. Losing one costs resources.',
  '<b>Team cap.</b> Up to 2 per human, 6 total, each with a small upkeep so spamming bots isn\'t free.',
  '<b>Always labelled.</b> A clear BOT tag. Their work counts for the team; no bot kill or score goes on a human\'s scoreboard.',
].map((r) => `<li>${r}</li>`).join('');

$('#bt-ctrl').innerHTML = [
  { t: 'A · Order wheel', rec: true, tag: 'Anyone can order', pts: ['Hold a key near a thing: Repair, Harvest, Build, Follow.', 'Nearest free bot goes. Shared queue of 5, each order shows who gave it.', 'Watch out: conflicting orders (great for team talk).'] },
  { t: 'B · Owner only', tag: 'Whoever buys it, drives it', pts: ['Clear and simple. Players feel their bots are theirs.', 'Watch out: a busy defender can\'t spare the attention.'] },
  { t: 'C · Priority board', tag: 'Team sets 3 sliders', pts: ['Repair, Build, Harvest. Bots decide the rest.', 'Fewest clicks. Watch out: feels less hands-on and more "AI helps for free".'] },
  { t: 'D · Summoner\'s leash', tag: 'Casters command', pts: ['Bots follow the caster\'s target.', 'Makes casters the team\'s helpers. Watch out: ties bots to one role.'] },
].map((w) => `<article class="tile${w.rec ? ' rec' : ''}">${w.rec ? '<span class="badge">Suggested</span>' : ''}<h3>${w.t}</h3><p class="tag">${w.tag}</p><ul>${w.pts.map((p) => `<li>${p}</li>`).join('')}</ul></article>`).join('');

// order demo
const map = $('#bt-map');
const at = (img, x, y, s, cls = '') => `<img class="${cls}" src="${thumb(img)}" alt="" style="left:${x}%;top:${y}%;width:${s}px">`;
map.innerHTML = `${at('Building Townhall Blue', 50, 48, 64)}<span class="bm-l" style="left:50%;top:26%">Command post</span>
  ${at('Wall Straight', 20, 24, 56)}<span class="bm-l bad" id="bm-wall" style="left:20%;top:44%">Wall 30%</span>
  ${at('Gems Pile Large', 80, 26, 50)}<span class="bm-l" id="bm-node" style="left:80%;top:45%">Gems: 0 hauled</span>
  <img id="bm-bp" class="ghost" src="${thumb('Building Tower A Blue')}" alt="" style="left:78%;top:76%;width:54px"><span class="bm-l" id="bm-bpl" style="left:78%;top:94%">Blueprint (waiting)</span>`;
const botState = [
  { order: 'Repair', n: 'Mender', img: '4GTN', to: [26, 34], home: [36, 74], q: [] },
  { order: 'Harvest', n: 'Hauler', img: 'Clanker', to: [74, 36], home: [50, 78], q: [] },
  { order: 'Build', n: 'Builder', img: 'Robot One', to: [68, 70], home: [64, 74], q: [] },
];
botState.forEach((b) => { map.insertAdjacentHTML('beforeend', `<div class="bm-bot" id="bot-${b.n}" style="left:${b.home[0]}%;top:${b.home[1]}%"><img src="${thumb(b.img)}" alt=""><i>BOT</i></div>`); b.el = $(`#bot-${b.n}`); });
const log = (t) => { const li = el('li', '', t); $('#bt-log').prepend(li); while ($('#bt-log').children.length > 4) $('#bt-log').lastChild.remove(); };
const WHO = ['Knight', 'Rogue', 'Mage', 'Ranger', 'Engineer', 'Druid'];
const effect = (o, done) => {
  if (o === 'Repair') { $('#bm-wall').textContent = done ? 'Wall 100%' : 'Wall 30%'; $('#bm-wall').classList.toggle('bad', !done); }
  if (o === 'Harvest') $('#bm-node').textContent = done ? 'Gems: 3 hauled' : 'Gems: 0 hauled';
  if (o === 'Build') { $('#bm-bp').classList.toggle('ghost', !done); $('#bm-bpl').textContent = done ? 'Tower built (slowly)' : 'Blueprint (waiting)'; }
};
const run = async (b) => {
  b.busy = true; b.el.style.left = `${b.to[0]}%`; b.el.style.top = `${b.to[1]}%`;
  await sleep(1900); b.el.classList.add('work'); await sleep(3000); b.el.classList.remove('work'); effect(b.order, true);
  b.el.style.left = `${b.home[0]}%`; b.el.style.top = `${b.home[1]}%`;
  await sleep(1900); b.busy = false; log(`${b.n} is back and free`);
  setTimeout(() => { if (!b.busy) effect(b.order, false); }, 2000);
  if (b.q.length) { b.q.shift(); log('Queued order starts'); run(b); }
};
botState.forEach((b) => {
  const btn = el('button', '', `${{ Repair: '🔧', Harvest: '⛏', Build: '🏗' }[b.order]} ${b.order}`);
  btn.onclick = () => {
    const who = WHO[Math.floor(Math.random() * WHO.length)];
    if (!b.busy) { log(`${who} ordered: ${b.order}. ${b.n} is on the way`); run(b); return; }
    if (botState.reduce((s, x) => s + x.q.length, 0) >= 5) { log('Queue full (5). Wait for a bot to free up'); return; }
    b.q.push(who); log(`${who} ordered: ${b.order}. ${b.n} is busy, order waits (${b.q.length} in line)`);
  };
  $('#bt-btns').appendChild(btn);
});
log('Tap an order. Watch the bot walk, work, and walk back.');
