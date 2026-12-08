// Hero Isle deep-dive: arena mock-up, run timeline, item picks, resource combos, competitive paths.
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const thumb = (n) => `img/${slug(n)}.webp`;
const mulberry = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pips = (n, c) => `<div class="pips" style="--c:${c}">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'f' : ''}"></i>`).join('')}</div>`;

// ---------- data ----------
const RES = [
  ['wood', 'Wood', 'Wood Log Stack'], ['stone', 'Stone', 'Stone Chunks Large'], ['iron', 'Iron', 'Iron Nugget Large'],
  ['gold', 'Gold', 'Gold Nugget Large'], ['gems', 'Gems', 'Gems Pile Large'], ['fuel', 'Fuel', 'Fuel A Barrels'],
];
const RIMG = Object.fromEntries(RES.map(([k, , img]) => [k, img]));
const RNAME = Object.fromEntries(RES.map(([k, n]) => [k, n]));

// pair key -> [name, effect, category, asset]
const COMBOS = {
  'wood+wood': ['Palisade', 'Cheap wall that funnels mobs into a lane.', 'Defense', 'Wall Straight'],
  'wood+stone': ['Gatehouse Wall', 'Sturdy wall with a gate your squad can pass.', 'Defense', 'Wall Straight Gate'],
  'wood+iron': ['Spike Carpet', 'Shreds anything that walks across it.', 'Defense', 'Floor Spikes Trap 2x2x1 Blue'],
  'wood+gold': ['Market Stall', 'Swap spare loot into the resource you lack.', 'Economy', 'Building Market Blue'],
  'wood+gems': ['Lantern Post', 'Burns back the fog and reveals portals in range.', 'Support', 'Torch Lit'],
  'wood+fuel': ['Bonfire Beacon', 'Rally point that heals the squad nearby.', 'Support', 'Campfire Base'],
  'stone+stone': ['Bulwark', 'Huge wall. Mobs go for it first.', 'Defense', 'Building Tower Base Blue'],
  'stone+iron': ['Cannon Tower', 'Steady ranged damage on a cooldown.', 'Defense', 'Building Tower Cannon Blue'],
  'stone+gold': ['Barracks', 'Trains 3 guards that patrol the wall.', 'Defense', 'Building Barracks Blue'],
  'stone+gems': ['Frost Tower', '2× slow on every mob in range.', 'Defense', 'Building Tower A Blue'],
  'stone+fuel': ['Boulder Catapult', 'Lobs boulders into big hordes from afar.', 'Offense', 'Building Tower Catapult Blue'],
  'iron+iron': ['Saw Gate', 'Spinning blades. Chops whole groups.', 'Defense', 'Saw Trap Blue'],
  'iron+gold': ['Blacksmith', 'Upgrades every tower around it.', 'Economy', 'Building Blacksmith Blue'],
  'iron+gems': ['Gravity Path', 'Glowing lane that drags mobs into your kill zone.', 'Defense', 'Hex Road A'],
  'iron+fuel': ['Bomb Cart', 'Rolls out and blasts a mob cluster.', 'Offense', 'Bomb A Blue'],
  'gold+gold': ['Mercenary Camp', 'Hires 2 fighters that follow your squad.', 'Support', 'Building Tent Blue'],
  'gold+gems': ['Healing Shrine', 'Revives a fallen squadmate.', 'Support', 'Building Shrine Blue'],
  'gold+fuel': ['Supply Drop', 'Calls in a crate of random resources.', 'Economy', 'Crate Large'],
  'gems+gems': ['Chain Lightning Spire', 'Zaps jump from mob to mob.', 'Offense', 'Building Tower B Blue'],
  'gems+fuel': ['Insta-Kill Screen', 'One huge blast wipes everything on screen. Rare.', 'Offense', 'Potion Huge Red'],
  'fuel+fuel': ['Flame Wall', 'Sets a long line of mobs on fire.', 'Offense', 'Cauldron'],
};
const HERO_POWERS = [
  ['Whirlwind', 'Spin slash hits everything around you.', 'Sword A'], ['Dash Strike', 'Blink forward and cut through a line.', 'Axe A'],
  ['Magnet Pulse', 'Pulls all loose gems and loot to you.', 'Gem Large'], ['Second Wind', 'Heal over time when hurt.', 'Potion Huge Blue'],
  ['Rally Cry', 'Squad moves and hits faster for 8 seconds.', 'Banner Blue'], ['Meteor', 'Call a big impact where you aim.', 'Staff A'],
];
const CATS = ['All', 'Defense', 'Offense', 'Support', 'Economy', 'Hero power'];
const CAT_COLOR = { Defense: 'var(--blue)', Offense: 'var(--red)', Support: 'var(--green)', Economy: '#c78a00', 'Hero power': '#7a62e8' };
const ITEMS = [
  ...Object.entries(COMBOS).map(([k, [name, fx, cat, img]]) => ({ name, fx, cat, img, rec: k.split('+') })),
  ...HERO_POWERS.map(([name, fx, img]) => ({ name, fx, cat: 'Hero power', img, rec: null })),
];
const recipeHtml = (rec) => rec ? rec.map((r) => `<img src="${thumb(RIMG[r])}" alt="${RNAME[r]}" title="${RNAME[r]}">`).join('<i>+</i>') : '<span class="xp">Kill XP</span>';

// ---------- phase captions ----------
const PHASES = [
  { k: 'Survive', top: 'MOBS FROM EVERY SIDE', goal: 'Stay alive in the middle.',
    pts: ['The squad starts in a tight ring. Mobs close in from all directions, with no walls yet.', 'Heroes auto-attack (survivor-style). Kills drop XP and loose resources.', 'First level-ups hand out the first picks.', 'Big early choice: where to plant the command post. Near which resource cluster?'],
    items: ['Sword A', 'Gem Large', 'Wood Log Stack'] },
  { k: 'Fortify', top: 'MOBS HIT THE GATES', goal: 'Turn the hub into a fort around your resources.',
    pts: ['Blueprints + resources become walls, towers and traps. Mobs now funnel to the gates.', 'Roles appear on their own: builders and fighters.', 'Surges every few minutes keep it tense. Fall behind and a wall breaks.', 'Hidden portals show as "?" in the fog. Someone needs to scout.'],
    items: ['Building Tower Cannon Blue', 'Building Tower A Blue', 'Wall Straight Gate', 'Saw Trap Blue'] },
  { k: 'Hunt', top: 'PORTALS SPAWN THE MOBS', goal: 'Send a hunting party out to push the danger back.',
    pts: ['The fort mostly runs itself. 2-4 players leave to find new resources, kill portals and take on bosses.', 'Destroying a portal stops mobs from that direction. A real reward for the risk.', 'Bosses drop chests with rare blueprints.', 'The tension: who stays to defend, who goes?'],
    items: ['Skeleton Golem', 'Chest Large Gold', 'Flag Blue', 'Gems Pile Large'] },
];

// ---------- arena ----------
const arena = $('#op-arena');
const C = 320;
const HEROES = ['Knight', 'Barbarian', 'Rogue', 'Ranger', 'Mage', 'Engineer', 'Druid', 'Paladin'];
const HCOL = ['#2d7ff9', '#ff5a3c', '#22b36b', '#ffc233', '#a463f2', '#18c2c9', '#ff7ab6', '#8a8f98'];
let phase = 0, seed = 4271, lullOn = false;

const pol = (a, r) => [C + Math.cos(a) * r, C + Math.sin(a) * r];
const img = (n, x, y, s, extra = '') => `<image href="${thumb(n)}" x="${(x - s / 2).toFixed(1)}" y="${(y - s / 2).toFixed(1)}" width="${s}" height="${s}" ${extra}/>`;
const txt = (t, x, y, extra = '') => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" ${extra}>${t}</text>`;

const buildArena = () => {
  const R = mulberry(seed);
  const pc = (d) => (phase === 1 ? `class="pop" style="animation-delay:${d}ms"` : '');
  let g = `<defs>
    <radialGradient id="opfog"><stop offset=".5" stop-color="#1d2433" stop-opacity="0"/><stop offset="1" stop-color="#1d2433" stop-opacity=".8"/></radialGradient>
    <radialGradient id="opportal"><stop offset="0" stop-color="#ffb199"/><stop offset=".55" stop-color="#ff5a3c"/><stop offset="1" stop-color="#7a1b8f" stop-opacity=".1"/></radialGradient>
  </defs>`;
  g += `<circle cx="${C}" cy="${C}" r="316" fill="var(--soft)"/>`;
  g += `<circle cx="${C}" cy="${C}" r="165" fill="none" stroke="var(--line)" stroke-width="3" stroke-dasharray="6 8"/><circle cx="${C}" cy="${C}" r="316" fill="none" stroke="var(--line)" stroke-width="4"/>`;

  // terrain: hills and trees
  for (let i = 0; i < 3; i++) { const [x, y] = pol(R() * 6.283, 235 + R() * 50); g += img('Hill 12x12x4 Color1', x, y, 78, 'opacity=".9"'); }
  for (let i = 0; i < 22; i++) { const [x, y] = pol(R() * 6.283, 190 + R() * 110); g += img('Trees A Large', x, y, 30); }

  // resource nodes: two clusters, inner ring
  const a0 = R() * 6.283, order = [...RES].sort(() => R() - 0.5);
  const nodes = order.map(([k, n, im], i) => {
    const base = i < 3 ? a0 + (i - 1) * 0.55 : a0 + 3.14 + (i - 4) * 0.6 + (R() - 0.5) * 0.5;
    const [x, y] = pol(base + (R() - 0.5) * 0.25, 78 + R() * 45);
    return { k, n, im, x, y };
  });
  const post = pol(a0, 62);
  nodes.forEach((o) => { g += img('Rocks Gold', o.x, o.y + 6, 44, 'opacity=".55"') + img(o.im, o.x, o.y, 34) + txt(o.n, o.x, o.y + 28); });

  // fog
  g += `<circle cx="${C}" cy="${C}" r="316" fill="url(#opfog)" opacity="${[1, .7, .2][phase]}" pointer-events="none"/>`;

  // portals / boss angles
  const pa = R() * 6.283, portals = [0, 1, 2].map((i) => pa + i * 2.094 + (R() - 0.5) * 0.4), ba = pa + 1.05;

  // fort (phases 2, 3)
  if (phase >= 1) {
    g += `<circle cx="${C}" cy="${C}" r="165" fill="none" stroke="#7a8397" stroke-width="10" opacity=".35"/>`;
    for (let i = 0; i < 16; i++) {
      const a = i * 0.3927, gate = i % 4 === 0, [x, y] = pol(a, 165);
      g += img(gate ? 'Wall Straight Gate' : 'Wall Straight', x, y, 40, pc(i * 40));
    }
    for (let i = 0; i < 8; i++) { const [x, y] = pol(i * 0.785 + 0.39, 143); g += img(i % 2 ? 'Building Tower A Blue' : 'Building Tower Cannon Blue', x, y, 42, pc(500 + i * 60)); }
    for (let i = 0; i < 4; i++) { const [x, y] = pol(i * 1.571 + 0.2, 198); g += img(i % 2 ? 'Floor Spikes Trap 2x2x1 Blue' : 'Saw Trap Blue', x, y, 30, pc(900 + i * 80)); }
    g += txt('FORT WALL', ...pol(0.95, 182));
  } else {
    g += txt('HUB', C, C - 98, 'opacity=".7"');
  }

  // command post
  if (phase === 0) {
    g += `<circle class="pulse" cx="${post[0]}" cy="${post[1]}" r="22" fill="none" stroke="var(--red)" stroke-width="3" stroke-dasharray="5 5"/>` + txt('Best spot for command post', post[0], post[1] - 30, 'fill="var(--red)"');
  } else {
    g += img('Building Townhall Blue', post[0], post[1], 56, pc(0)) + txt('Command post', post[0], post[1] + 82);
  }

  // phase 3 extras
  if (phase === 2) {
    [0, 1, 2, 3].forEach((i) => { const [x, y] = pol(ba + 2.2 + i * 1.3, 232 + R() * 40); const rr = RES[Math.floor(R() * 6)]; g += `<g class="pulse">${img(rr[2], x, y, 30)}</g>` + txt('new find', x, y + 24, 'fill="var(--green)"'); });
    portals.forEach((a) => {
      const [x, y] = pol(a, 268);
      g += `<g><circle cx="${x}" cy="${y}" r="24" fill="url(#opportal)"/><circle class="spin" cx="${x}" cy="${y}" r="26" fill="none" stroke="#7a1b8f" stroke-width="4" stroke-dasharray="8 10"/></g>` + txt('Portal', x, y + 40, 'fill="var(--red)"');
    });
    const [bx, by] = pol(ba, 276);
    g += img('Skeleton Golem', bx, by, 62, 'class="pulse"') + img('Chest Large Gold', bx + 32, by + 18, 30) + txt('Boss + loot', bx, by + 44);
    const [px, py] = pol(portals[0], 200), [qx, qy] = pol(portals[0], 80);
    g += `<line x1="${qx}" y1="${qy}" x2="${px}" y2="${py}" stroke="var(--green)" stroke-width="3" stroke-dasharray="3 7" stroke-linecap="round"/>`;
    for (let i = 0; i < 4; i++) { const [x, y] = [px + (i % 2) * 22 - 11, py + Math.floor(i / 2) * 22 - 11]; g += `<circle cx="${x}" cy="${y}" r="13" fill="${HCOL[i]}"/>` + img(HEROES[i], x, y, 26); }
    g += txt('Hunting party', px, py + 34, 'fill="var(--green)"');
  } else if (phase === 1) {
    portals.forEach((a) => { const [x, y] = pol(a, 290); g += `<circle cx="${x}" cy="${y}" r="11" fill="var(--red)" opacity=".8"/>` + txt('?', x, y + 4, 'fill="#fff" stroke="none" font-size="13"'); });
  }

  // mobs
  const count = [40, 28, 15][phase];
  for (let i = 0; i < count; i++) {
    let sx, sy, ex, ey, ang;
    if (phase === 2) {
      ang = portals[i % 3]; [sx, sy] = pol(ang, 268); [ex, ey] = pol(ang + (R() - 0.5) * 0.4, 178);
    } else {
      ang = (i / count) * 6.283 + (R() - 0.5) * 0.2; [sx, sy] = pol(ang, 296 + R() * 12); [ex, ey] = pol(ang, phase === 0 ? 50 : 182);
    }
    const big = phase < 2 && i % 13 === 0, dur = 5 + R() * 4, q = Math.floor((((ang % 6.2832) + 6.2832) % 6.2832) / 1.5708);
    g += `<g class="mob" data-q="${q}" style="--dx:${(ex - sx).toFixed(1)}px;--dy:${(ey - sy).toFixed(1)}px;animation-duration:${dur.toFixed(1)}s;animation-delay:${(-R() * dur).toFixed(1)}s">${img(big ? 'Skeleton Golem' : i % 3 ? 'Skeleton Minion' : 'Skeleton Warrior', sx, sy, big ? 50 : 30)}</g>`;
  }

  // squad
  const squad = HEROES.map((h, i) => {
    if (phase === 0) return pol(i * 0.785, 30);
    if (phase === 1) return [post[0] + Math.cos(i * 0.785) * 52, post[1] + Math.sin(i * 0.785) * 52];
    return i < 4 ? null : [post[0] + Math.cos(i * 1.6) * 52, post[1] + Math.sin(i * 1.6) * 52];
  });
  squad.forEach((p, i) => { if (p) g += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="15" fill="${HCOL[i]}"/>` + img(HEROES[i], p[0], p[1], 28); });
  if (phase === 0) g += txt('Squad of 8', C, C + 52);

  g += txt(PHASES[phase].top, C, 24, 'font-size="13" fill="var(--red)"');
  arena.innerHTML = `<svg viewBox="0 0 640 640" role="img" aria-label="Hero Isle map mock-up, phase ${phase + 1}">${g}</svg>`;
};

const renderCaption = () => {
  const p = PHASES[phase];
  $('#op-cap').innerHTML = `<div class="k">Goal ${phase + 1} of 3</div><h3>${p.k}</h3><p class="goal">${p.goal}</p>
    <ul>${p.pts.map((x) => `<li>${x}</li>`).join('')}</ul>
    <div class="k">In play</div><div class="op-chips">${p.items.map((n) => `<img src="${thumb(n)}" alt="${n}" title="${n}">`).join('')}</div>
    <div class="op-next">${phase < 2 ? `<button class="pill" data-go="${phase + 1}">Next: ${PHASES[phase + 1].k} →</button>` : '<span class="muted small">Then it loops: new nodes, bigger surges, final boss.</span>'}</div>`;
  $('#op-cap').querySelectorAll('[data-go]').forEach((b) => b.onclick = () => setPhase(Number(b.dataset.go)));
};
const setPhase = (i) => {
  phase = i;
  $('#op-tabs').querySelectorAll('button').forEach((b, k) => b.classList.toggle('on', k === i));
  buildArena(); renderCaption();
};
PHASES.forEach((p, i) => { const b = el('button', '', `${i + 1} · ${p.k}`); b.onclick = () => setPhase(i); $('#op-tabs').appendChild(b); });
const seedLabel = () => { $('#op-seed').textContent = `#${seed.toString(16).toUpperCase()}`; };
$('#op-reroll').onclick = () => { seed = Math.floor(Math.random() * 65535) + 1; seedLabel(); buildArena(); };
// A lull: one side of the map goes quiet for a few seconds and one player is freed up.
const LULL_NAMES = ['North', 'East', 'South', 'West'];
$('#op-lull').onclick = () => {
  if (lullOn) return;
  lullOn = true;
  const q = Math.floor(Math.random() * 4), a1 = q * 1.5708, a2 = (q + 1) * 1.5708, mid = (a1 + a2) / 2;
  const svg = arena.querySelector('svg'), [x1, y1] = pol(a1, 316), [x2, y2] = pol(a2, 316), [lx, ly] = pol(mid, 215);
  arena.querySelectorAll(`.mob[data-q="${q}"]`).forEach((m) => m.classList.add('hush'));
  svg.insertAdjacentHTML('beforeend', `<g class="lullwedge"><path d="M${C} ${C}L${x1.toFixed(1)} ${y1.toFixed(1)}A316 316 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}Z" fill="var(--green)" fill-opacity=".2" stroke="var(--green)" stroke-width="3" stroke-dasharray="8 6"/>${txt('LULL', lx, ly - 6, 'font-size="16" fill="var(--green)"')}${txt('1 player is free to build or scout', lx, ly + 12)}</g>`);
  const b = $('#op-lull'); b.disabled = true; b.querySelector('small').textContent = `${LULL_NAMES[q]} is quiet`;
  setTimeout(() => {
    lullOn = false; b.disabled = false; b.querySelector('small').textContent = 'one side goes quiet';
    arena.querySelectorAll('.hush').forEach((m) => m.classList.remove('hush'));
    arena.querySelectorAll('.lullwedge').forEach((w) => w.remove());
  }, 8000);
};
seedLabel(); setPhase(0);

// ---------- run timeline ----------
const SEG = [['Survive', 0, 0.2, 'var(--red)'], ['Fortify', 0.2, 0.55, 'var(--blue)'], ['Hunt', 0.55, 0.9, 'var(--green)'], ['Finale', 0.9, 1, 'var(--yellow)']];
const BEATS = [[0.1, 'First level-up pick'], [0.18, 'Command post planted'], [0.3, 'First walls and towers up'], [0.45, 'Portals revealed by scouts'], [0.6, 'Hunting party leaves'], [0.75, 'First boss and loot chest'], [0.92, 'Final surge, then extract or win']];
const SURGES = [0.35, 0.52, 0.68, 0.82, 0.95];
let len = 22;
const threat = (x) => {
  const base = x < 0.22 ? 0.75 - (x / 0.22) * 0.4 : 0.35 + ((x - 0.22) / 0.78) * 0.5;
  return Math.min(1, base + SURGES.reduce((s, p) => s + 0.22 * Math.exp(-(((x - p) / 0.018) ** 2)), 0));
};
const renderTimeline = () => {
  const m = (p) => Math.round(p * len);
  const pts = []; for (let i = 0; i <= 100; i++) pts.push(`${i},${(38 - threat(i / 100) * 34).toFixed(1)}`);
  $('#op-timeline').innerHTML = `<div class="tl">${SEG.map(([n, a, b, c]) => `<div style="flex:${b - a};background:${c}"><b>${n}</b><span>min ${m(a)}–${m(b)}</span></div>`).join('')}</div>
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" class="threat" role="img" aria-label="Threat over time: high at the start, dips once the fort is up, then rises with surges"><polygon points="0,40 ${pts.join(' ')} 100,40" fill="var(--red)" opacity=".22"/><polyline points="${pts.join(' ')}" fill="none" stroke="var(--red)" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>
    <div class="tl-note"><span>Threat: starts overwhelming, dips when the fort holds, then rises with night-wave surges.</span></div>`;
  $('#op-beats').innerHTML = BEATS.map(([p, t]) => `<li><b>min ${m(p)}</b> ${t}</li>`).join('');
  $('#op-len').querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.l) === len));
};
[15, 22, 30].forEach((l) => { const b = el('button', '', `${l} min`); b.dataset.l = l; b.onclick = () => { len = l; renderTimeline(); }; $('#op-len').appendChild(b); });
renderTimeline();

// ---------- item delivery options ----------
const WAYS = [
  { t: 'A · Level-up picks', tag: 'Closest to Mini Metro and Survivor.io', pts: ['Kill XP fills a bar. Each level gives 3 random offers; pick 1.', 'Fast, no menus mid-fight.', 'Watch out: luck can feel unfair; needs a reroll token.'] },
  { t: 'B · Craft from resources', tag: 'Most strategy and discovery', pts: ['Gather nodes, combine any 2 resources at the command post.', 'Secret recipes create "I found it!" moments to share.', 'Watch out: more menus and hauling; slower to learn.'] },
  { t: 'C · Hybrid (test this first)', tag: 'My suggested starting point', rec: true, pts: ['Level-ups give random blueprints. Resources pay to place them.', 'Rare combos unlock secret blueprints (bosses drop some).', 'Picks keep the pace up; resources add the map and the hunt.'] },
  { t: 'Lulls (instead of pauses)', tag: 'Your "regroup moments" idea', pts: ['No one stops the game. One side goes quiet for ~10 seconds and frees 1 player.', 'That player places an item or does a quick job while others keep fighting.', 'Try 🌗 Call a lull on the map above, or see "Lulls instead of pauses" below.'] },
];
$('#op-ways').innerHTML = WAYS.map((w) => `<article class="tile${w.rec ? ' rec' : ''}">${w.rec ? '<span class="badge">Suggested</span>' : ''}<h3>${w.t}</h3><p class="tag">${w.tag}</p><ul>${w.pts.map((p) => `<li>${p}</li>`).join('')}</ul></article>`).join('');

// ---------- picks demo ----------
const load = [];
const offerCard = (it) => {
  const b = el('button', 'offer', `<img src="${thumb(it.img)}" alt=""><b>${it.name}</b><span class="cat" style="background:${CAT_COLOR[it.cat]}">${it.cat === 'Hero power' ? 'Hero power' : 'Blueprint'}</span><small>${it.fx}</small><div class="rc">${recipeHtml(it.rec)}</div>`);
  b.onclick = () => {
    if (load.length >= 6) { $('#op-pick-hint').textContent = 'Loadout full (6 slots). In the real game you would swap one out.'; return; }
    load.push(it); renderLoad(); $('#op-offers').innerHTML = '';
    $('#op-pick-hint').textContent = `Picked ${it.name}. Level up again for 3 new offers.`;
  };
  return b;
};
const renderLoad = () => {
  $('#op-slots').textContent = `${load.length}/6`;
  $('#op-load').innerHTML = load.length ? load.map((i) => `<span class="slot" title="${i.name}"><img src="${thumb(i.img)}" alt="${i.name}">${i.name}</span>`).join('') : '<span class="muted small">Empty. Level up to get your first pick.</span>';
};
$('#op-roll').onclick = () => {
  const pool = [...ITEMS].sort(() => Math.random() - 0.5).slice(0, 3);
  const box = $('#op-offers'); box.innerHTML = ''; pool.forEach((i) => box.appendChild(offerCard(i)));
  $('#op-pick-hint').textContent = 'Pick 1. The other two are gone for good.';
};
renderLoad();

// ---------- resource mixer + catalog ----------
let sel = [];
const order = RES.map(([k]) => k);
const key = (a, b) => [a, b].sort((x, y) => order.indexOf(x) - order.indexOf(y)).join('+');
const resBox = $('#op-res');
RES.forEach(([k, n, im]) => { const b = el('button', 'res', `<img src="${thumb(im)}" alt=""><span>${n}</span>`); b.dataset.k = k; b.onclick = () => { sel = sel.length === 2 ? [k] : [...sel, k]; paintMix(); }; resBox.appendChild(b); });
const paintMix = () => {
  resBox.querySelectorAll('button').forEach((b) => b.classList.toggle('on', sel.includes(b.dataset.k)));
  const out = $('#op-mixout');
  if (sel.length < 2) { out.innerHTML = `<p class="muted">${sel.length ? `${RNAME[sel[0]]} + ? Click a second resource (same one twice works too).` : 'Click two resources to see what they build.'}</p>`; return; }
  const [name, fx, cat, im] = COMBOS[key(sel[0], sel[1])];
  out.innerHTML = `<div class="mix-res"><img src="${thumb(im)}" alt=""><div><span class="cat" style="background:${CAT_COLOR[cat]}">${cat}</span><h3>${name}</h3><p>${fx}</p><div class="rc">${recipeHtml(sel)}</div></div></div>`;
};
paintMix();

let cat = 'All';
const renderItems = () => {
  $('#op-items').innerHTML = ITEMS.filter((i) => cat === 'All' || i.cat === cat).map((i) => `<div class="item"><img src="${thumb(i.img)}" alt=""><div><b>${i.name}</b><span class="cat" style="background:${CAT_COLOR[i.cat]}">${i.cat}</span><p>${i.fx}</p><div class="rc">${recipeHtml(i.rec)}</div></div></div>`).join('');
  $('#op-cats').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.textContent === cat));
};
CATS.forEach((c) => { const b = el('button', '', c); b.onclick = () => { cat = c; renderItems(); }; $('#op-cats').appendChild(b); });
renderItems();

// ---------- competitive paths ----------
const PATHS = [
  { n: 'Co-op for 2–8', tag: 'Everyone vs the horde, harder in eras', pts: ['One shared fort that grows through 6 eras. Late game adds new enemy behaviours and hero evolutions, not just bigger numbers.', 'Result card: "Our fort survived to era 5".'], s: [4, 2, 4], p: '2–8', l: '25–45 min' },
  { n: 'Same-seed race', tag: 'Two teams, same map, too busy to fight early', best: true, pts: ['Both teams get a mirrored map. Each team\'s horde is busy with the nearest fort, so the rival side starts quiet.', 'Later the horde is beaten back: fortify the side facing the rival team, then attack.'], s: [3, 5, 3], p: '2 × 4', l: '30 min' },
  { n: 'Sabotage portals', tag: 'Casters can pause or charm portals', pts: ['A witch, mage or summoner channels on a portal to pause it, or charm its mobs to help the team for a while.', 'Counter play: ward stones and a resistance bar.'], s: [4, 4, 2], p: '2–8', l: '25–30 min' },
  { n: 'Betrayal hour', tag: 'The extraction at the end is hard to survive', pts: ['Beat the final boss. It drops a powerful relic that a slow, glowing carrier must take to the gate.', 'A "friends only" switch keeps it co-op.'], s: [5, 3, 3], p: '4–8', l: '25–30 min' },
  { n: 'Shrinking-horde royale', tag: '8 players: team up, betray or start your own team', pts: ['Everyone spawns solo. Pairs can ally, charter a team or betray. Fronts open wherever neighbours are on different teams.', 'Proxy battles through the horde, shrinking safe zones.'], s: [5, 4, 1], p: '8', l: '20–30 min' },
  { n: 'Overlord', tag: '1 player sees past your walls and summons mobs', pts: ['The Overlord can see a little beyond each team\'s walls (never inside) and spends Dread to exploit weak spots.', 'Teams counter with decoys and ward stones.'], s: [4, 3, 2], p: '1 vs 7', l: '20–30 min' },
];
$('#op-paths').innerHTML = PATHS.map((p, i) => `<article class="idea path">
  <header>${p.best ? '<span class="badge">Best first PvP</span>' : ''}<span class="num">${String(i + 1).padStart(2, '0')}</span><h3>${p.n}</h3><p class="tag">${p.tag}</p></header>
  <div class="body"><ul class="pts">${p.pts.map((x) => `<li>${x}</li>`).join('')}</ul>
  <div class="scores"><div class="score"><span>Viral</span>${pips(p.s[0], 'var(--red)')}</div><div class="score"><span>Esports</span>${pips(p.s[1], 'var(--blue)')}</div><div class="score"><span>Easy build</span>${pips(p.s[2], 'var(--green)')}</div></div>
  <div class="meta"><span>👥 ${p.p}</span><span>⏱ ${p.l}</span></div></div></article>`).join('');
$('#op-rec').innerHTML = `<h3>My suggested order</h3><ul>
  <li><b>1.</b> Co-op for 2–8 first (eras 1–3). It is the core every other path reuses.</li>
  <li><b>2.</b> Portal charm/pause next. It adds a caster role and fuels later modes.</li>
  <li><b>3.</b> Same-seed race as the first competitive mode, then the Betrayal switch.</li>
  <li><b>4.</b> Overlord and Royale are bigger bets for later. <a href="modes.html">Full design pages</a>.</li></ul>`;
