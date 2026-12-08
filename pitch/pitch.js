// Pitch page logic: theme, live-stage controls, asset browser, idea cards, bubble chart, roadmap.
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const thumb = (n) => `img/${slug(n)}.webp`;

// ---------- theme ----------
const root = document.documentElement;
const setTheme = (t) => {
  root.dataset.theme = t;
  $('#theme').textContent = t === 'dark' ? '☀ Light' : '🌙 Dark';
  try { localStorage.setItem('siege-theme', t); } catch {}
};
let saved = 'light';
try { saved = localStorage.getItem('siege-theme') || 'light'; } catch {}
setTheme(saved);
$('#theme').onclick = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');

// ---------- live stage controls (demo.js exposes window.demo) ----------
const whenDemo = (fn) => { if (window.demo) fn(window.demo); };
const group = (attr, fn) => {
  $('#controls').querySelectorAll(`[${attr}]`).forEach((b) => b.addEventListener('click', () => {
    b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    whenDemo((d) => fn(d, b.getAttribute(attr)));
  }));
};
group('data-surge', (d, v) => d.surge(Number(v)));
group('data-hero', (d, v) => d.hero(v));
group('data-view', (d, v) => d.view(v));
let spin = true;
$('#spin').onclick = () => { spin = !spin; $('#spin').textContent = `Auto-orbit: ${spin ? 'on' : 'off'}`; whenDemo((d) => d.spin(spin)); };
$('#boss').onclick = () => whenDemo((d) => d.boss());

// ---------- asset browser ----------
const stats = [
  ['4,517', 'unique 3D assets'], ['26', 'packs'], ['63', 'heroes and monsters'], ['131', 'shared animations'],
  ['4', 'team colours'], ['123', 'loot & resource props'],
];
$('#stats').innerHTML = stats.map(([b, s]) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`).join('');

const roles = {
  Heroes: ['Your playable cast. Every one can use every animation (slash, bow, spell, dodge, build, cheer…).', ['Knight', 'Barbarian', 'Rogue', 'Ranger', 'Mage', 'Engineer', 'Druid', 'Paladin', 'Ninja', 'Cleric', 'Witch', 'Magical Girl', 'Vampire', 'Superhero', 'Space Ranger', 'Marksman', 'Lorekeeper', 'Avian Swordsman', 'Toy Soldier', 'Combat Mech', 'Survivalist', 'Caveman', 'Hiker', 'Santa']],
  Enemies: ['Hordes, elites and bosses. The skeleton set even has awaken, death and resurrect animations.', ['Skeleton Minion', 'Skeleton Warrior', 'Skeleton Rogue', 'Skeleton Mage', 'Skeleton Golem', 'Necromancer', 'Werewolf Wolf', 'Werewolf Man', 'Orc Brute', 'Orc Raider', 'Monster', 'Monster Costume', 'Frost Golem', 'Monstrosity', 'Clown', 'Animatronic Creepy', 'Clanker', '4GTN', 'Black Knight', 'Plant Warrior', 'Robot One', 'Hoarder']],
  Towers: ['Defences in all four team colours. Tower, cannon, catapult, castle, barracks, walls and gates.', ['Building Tower A Blue', 'Building Tower B Blue', 'Building Tower Base Blue', 'Building Tower Cannon Blue', 'Building Tower Cannon Red', 'Building Tower Cannon Green', 'Building Tower Cannon Yellow', 'Building Tower Catapult Blue', 'Building Watchtower Blue', 'Building Castle Blue', 'Building Barracks Blue', 'Building Archeryrange Blue', 'Building Shrine Blue', 'Building Townhall Blue', 'Building Blacksmith Blue', 'Building Mine Blue', 'Building Tavern Blue', 'Building Market Blue', 'Wall Straight', 'Wall Straight Gate']],
  Traps: ['Placeable hazards and gadgets for physical, chain-reaction kills.', ['Saw Trap Blue', 'Floor Spikes Trap 2x2x1 Blue', 'Hammer Large Spikes Blue', 'Cannon Base Blue', 'Bomb A Blue', 'Beartrap A', 'Turret Base', 'Lever Wall Base A Blue', 'Smokebomb', 'Snowball Cannon', 'Chest Mimic', 'Catapult Blue Full', 'Clown Bomb', 'Cauldron', 'Potionstation']],
  Loot: ['Drops, currencies and upgrades: gems, gold, ore, wood, potions, fuel.', ['Gem Large', 'Gems Chest', 'Gold Bars', 'Gold Nugget Large', 'Money Pile Large', 'Wood Planks Stack Large', 'Iron Bars Stack Large', 'Parts Pile Large', 'Fuel A Barrels', 'Potion Huge Red', 'Potion Huge Blue']],
  Weapons: ['Hero loadouts and drop-able "weapon becomes a tower" items.', ['Sword A', 'Staff A', 'Bow A', 'Hammer A', 'Axe A', 'Halberd', 'Wand A', 'Scythe']],
  Maps: ['Hex lanes, coasts, rivers, plus ready scenes: sci-fi base, graveyard, dungeon, gingerbread village, city.', ['Medieval Land', 'Space Base', 'Prototype', 'Downtown', 'Gingerbread House', 'Hex Grass', 'Hex Road A', 'Hex Water', 'Trees A Large', 'Dropship', 'Landingpad Large', 'Drill Structure', 'Windturbine Tall', 'Mobile Base Command', 'Basemodule A', 'Dome', 'Space Farm Large', 'Coffin', 'Gravestone', 'Pumpkin Orange Jackolantern', 'Torch Lit', 'Wall Gated']],
};
const tabs = $('#tabs'); const thumbs = $('#thumbs');
const showTab = (k) => {
  tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
  const [desc, names] = roles[k];
  thumbs.innerHTML = `<p class="role" style="grid-column:1/-1">${desc}</p>` + names.map((n) => `<div class="th" title="${n}"><img loading="lazy" src="${thumb(n)}" alt="${n}"><span>${n.replace(/^Building /, '')}</span></div>`).join('');
};
Object.keys(roles).forEach((k) => { const b = el('button', '', `${k}<small>${roles[k][1].length}+</small>`); b.dataset.k = k; b.onclick = () => showTab(k); tabs.appendChild(b); });
showTab('Heroes');

// ---------- ideas ----------
const IDEAS = [
  { id: 'keep', name: 'Last Keep Standing', top: 'Top pick', tag: 'Battle royale meets tower defense.',
    tags: ['Battle royale', 'PvP', 'Esports', 'Streamer'], players: '16–24 players', len: '8–10 min',
    loop: ['Defend', 'Everyone guards a keep on one hex island while monster waves cross the map.', 'Leak', 'Anything you fail to kill walks on to the next keep. You are also someone else\'s problem.', 'Collapse', 'Each wave the tide eats the edge hexes. Last keep standing wins.'],
    clip: 'A giant golem you missed strolls into the streamer\'s keep, and the whole lobby sees who let it through.',
    assets: ['Building Castle Blue', 'Building Tower Cannon Red', 'Skeleton Golem', 'Hex Water', 'Building Tower Catapult Blue'],
    s: [5, 4, 2],
    more: ['Hex coasts and water tiles make a believable "shrinking island".', 'Hero fights leaks in the middle lanes (survivor-style) while towers hold the keep.', 'Free viewers: spectate any keep by link.', 'Hard part: lots of characters from many players at once; needs efficient crowd rendering.'] },
  { id: 'send', name: 'Send Wars', top: 'Top pick', tag: 'Real-time 1v1 / 2v2 duel. Kill it, and it\'s sent back at them.',
    tags: ['PvP', 'Esports'], players: '2–4 players', len: '4–6 min',
    loop: ['Build', 'Place towers on your lane, your hero holds the line.', 'Send', 'Spend gold to ship stronger monsters at your rival. Save or send? Bluff!', 'Duel', 'Both heroes meet on the middle bridge for a clutch fight.'],
    clip: 'A last-second all-in send breaks a 4-minute stalemate.',
    assets: ['Building Barracks Blue', 'Building Archeryrange Blue', 'Building Tower Cannon Red', 'Black Knight', 'Knight'],
    s: [3, 5, 3],
    more: ['Proven loop (Legion TD, Rush Royale) with something they lack: a controllable hero and visible fights.', 'Great fit for best-of-3 brackets and caster calls.', 'Blue vs red towers and barracks already exist.', 'Hard part: balance. Plan weeks of tuning.'] },
  { id: 'plant', name: 'Plant Your Weapon', top: 'Top pick (fastest to play)', tag: 'Survivor-style hero run where your weapons become towers.',
    tags: ['Co-op', 'Solo', 'Easy build'], players: '1–4 players', len: '12–15 min',
    loop: ['Fight', 'Auto-attack hero, grab gems, dodge the horde (Vampire Survivors feel).', 'Plant', 'Stick a weapon in the ground. It becomes a tower that keeps firing.', 'Evolve', 'Gems upgrade towers and merge them into bigger ones.'],
    clip: 'Four friends\' planted weapons form a perfect kill-circle around the boss.',
    assets: ['Knight', 'Sword A', 'Staff A', 'Gem Large', 'Skeleton Warrior'],
    s: [4, 2, 5],
    more: ['This is exactly what the live demo at the top does (minus planting).', 'Lowest risk: it\'s fun solo, so players never wait for a lobby.', 'Becomes the shared core every other mode reuses.', 'Hard part: making 200+ enemies feel great on weaker laptops.'] },
  { id: 'overlord', name: 'Overlord vs Heroes', tag: 'One player is the villain, four are heroes.',
    tags: ['Co-op', 'PvP', 'Streamer'], players: '1 vs 4', len: '8–12 min',
    loop: ['Scheme', 'The Necromancer spends mana to spawn skeleton waves and drop traps live.', 'Defend', 'Four heroes guard a treasure vault and race to rebuild towers.', 'Possess', 'Overlord can seize a boss and smash the walls himself.'],
    clip: 'The Overlord streamer\'s skeleton army rises out of the floor right behind the heroes.',
    assets: ['Necromancer', 'Skeleton Minion', 'Skeleton Mage', 'Chest Mimic', 'Skeleton Golem'],
    s: [5, 3, 2],
    more: ['Asymmetric games are great streaming material: villains get to act.', 'The skeleton set ships awaken / death / resurrect animations made for this.', 'Mimic chest = a built-in prank trap.', 'Hard part: giving the overlord a readable control UI.'] },
  { id: 'turret', name: 'Take The Turret', tag: 'Hop into any tower and aim it yourself.',
    tags: ['Co-op', 'Esports', 'PvP'], players: '2–4 players', len: '6–10 min',
    loop: ['Run', 'Hero races between towers.', 'Mount', 'Jump in: cannon, catapult, ballista, each with its own aim style.', 'Combo', 'Time shots with teammates for crit combos.'],
    clip: 'A perfect catapult lob lands the final hit on a boss across the map.',
    assets: ['Building Tower Catapult Blue', 'Cannon Base Blue', 'Turret Base', 'Ranger', 'Snowball Cannon'],
    s: [3, 4, 3],
    more: ['Adds real aim skill, which is great for esports.', 'Tower pieces, cannon bases and projectiles already modelled.', 'Hard part: lag-free aiming for shots that travel.'] },
  { id: 'night', name: 'Day Raid / Night Siege', tag: 'Raid the forest by day. Defend your base by night.',
    tags: ['Co-op', 'PvP', 'Solo'], players: '1–4 + async raiders', len: '10 min day + 3 min night',
    loop: ['Raid', 'Daytime survivor run: collect wood, iron, gold.', 'Build', 'Spend loot on towers and walls.', 'Defend', 'At night, monsters (and other players\' ghost raids) hit your base.'],
    clip: '"My base survived 3 nights vs a stranger\'s raid party."',
    assets: ['Trees A Large', 'Wood Planks Stack Large', 'Iron Bars Stack Large', 'Building Mine Blue', 'Werewolf Wolf'],
    s: [4, 2, 2],
    more: ['Forest pack has ~1,400 nature pieces to make every raid map different.', 'Async raids (saved bases) avoid needing everyone online at once.', 'Resource Bits has all the loot icons already.'] },
  { id: 'four', name: 'Four Kingdoms', tag: 'Blue, red, green, yellow: four teams in one arena.',
    tags: ['PvP', 'Esports', 'Streamer'], players: '8–16 (4 teams)', len: '8 min',
    loop: ['Hold', 'Each team guards a corner gate. Monsters spawn in the centre.', 'Sabotage', 'Spend points to curse a rival lane.', 'Alliance', 'Temporary pacts for boss waves. Betrayals allowed.'],
    clip: 'Two teams ally to kill a boss, then one turns on the other.',
    assets: ['Building Tower Cannon Blue', 'Building Tower Cannon Red', 'Building Tower Cannon Green', 'Building Tower Cannon Yellow', 'Building Townhall Blue'],
    s: [4, 5, 2],
    more: ['The art is already made for exactly 4 teams. No recolouring.', 'Fits team esports: 4 squads, a caster per lane.', 'Can be a ranked variant of Last Keep Standing.'] },
  { id: 'market', name: 'Black Market Waves', tag: 'Secret bids decide who gets hit by the next monster.',
    tags: ['PvP', 'Streamer', 'Easy build'], players: '4–8 players', len: '6 min',
    loop: ['Bid', 'Everyone secretly bids gold on a nasty monster.', 'Reveal', 'Highest bid sends it to a chosen rival.', 'Survive', 'Defend, then bluff again with what\'s left.'],
    clip: 'The reveal screen: everyone bids on the same player.',
    assets: ['Gold Bars', 'Money Pile Large', 'Clown', 'Orc Brute', 'Monstrosity'],
    s: [4, 3, 4],
    more: ['Social bluffing (poker-style) is perfect for friend groups and chat.', 'Cheap to build: a bid screen on top of the core game.', 'Great hook for private rooms.'] },
  { id: 'chat', name: 'Chat vs Hero', tag: 'A streamer is the hero. The audience is the horde.',
    tags: ['Streamer', 'Co-op', 'Esports'], players: '1 hero + hundreds', len: '10 min',
    loop: ['Vote', 'Viewers vote on the next monster, curse or boon.', 'Join', 'Or open a link and play as a skeleton for 30 seconds.', 'Fall', 'The hero tries to hold the line against a crowd.'],
    clip: '300 viewers join as skeletons at once, and the streamer is buried.',
    assets: ['Monster Costume', 'Clown', 'Skeleton Minion', 'Werewolf Man', 'Animatronic Creepy'],
    s: [5, 3, 3],
    more: ['Audience participation is the strongest known growth engine for streamers.', 'Start with voting only; add "join as a monster" later.', 'Hard part: server load from lots of simple viewer-players.'] },
  { id: 'hex', name: 'Hex Claim', tag: 'Territory-grab io game with towers.',
    tags: ['PvP', 'Solo'], players: '30–50', len: 'Open-ended',
    loop: ['Clear', 'Wipe a monster camp on a hex to claim it.', 'Fortify', 'Each owned hex gets a tower slot.', 'Raid', 'Steal hexes from neighbours.'],
    clip: 'A last-second tower flip steals the biggest player\'s hex.',
    assets: ['Hex Grass', 'Hex Road A', 'Building Tavern Blue', 'Building Mine Blue', 'Building Market Blue'],
    s: [3, 3, 2],
    more: ['Territory io games (territorial.io) prove players love this loop.', 'Hex tiles snap perfectly: map editor already exists.', 'Hard part: big persistent servers.'] },
  { id: 'chain', name: 'Kill Chain', tag: 'Rube Goldberg traps. Score by combo.',
    tags: ['Solo', 'Streamer', 'Easy build'], players: '1 (+ leaderboard)', len: '3 min',
    loop: ['Set', 'Place saws, hammers, bombs, spikes on the lane.', 'Trigger', 'Pull a lever and watch the physics play out.', 'Score', 'Bigger chain = bigger multiplier. Share the replay.'],
    clip: 'One bomb sets off five traps and 80 skeletons fly.',
    assets: ['Saw Trap Blue', 'Floor Spikes Trap 2x2x1 Blue', 'Hammer Large Spikes Blue', 'Bomb A Blue', 'Beartrap A'],
    s: [4, 2, 3],
    more: ['The Platformer pack has a whole trap kit with levers and platforms.', 'Replays and "watch this" GIFs sell themselves.', 'Matches your love of material, physical motion: things collide and have weight.'] },
  { id: 'daily', name: 'Daily Siege', boost: true, tag: 'One shared seed per day. Compare, brag, retry.',
    tags: ['Booster', 'Solo', 'Easy build'], players: 'Any mode', len: 'adds 0 min',
    loop: ['Same', 'Everyone gets the same map and waves today.', 'Share', 'Emoji result grid, Wordle-style.', 'Race', 'Ghost replays of friends.'],
    clip: 'A group chat full of emoji grids.',
    assets: ['Gem Large', 'Gems Chest', 'Knight', 'Skeleton Minion', 'Gold Bars'],
    s: [4, 2, 5],
    more: ['Adds a daily reason to come back and a share button to every mode.', 'Cheap: a fixed random seed plus a results card.'] },
  { id: 'boss', name: 'World Boss Night', boost: true, tag: 'The whole world fights one giant boss, for one hour.',
    tags: ['Booster', 'Co-op', 'Streamer'], players: 'Everyone online', len: '1 hr event',
    loop: ['Gather', 'Weekly event lobby opens.', 'Hit', 'Everyone\'s damage feeds one community HP bar.', 'Unlock', 'Beat it, and the whole world gets a cosmetic.'],
    clip: 'The community bar ticks to 1%: chat goes wild.',
    assets: ['Frost Golem', 'Monstrosity', '4GTN', 'Skeleton Golem', 'Clanker'],
    s: [4, 3, 4],
    more: ['Big bosses already exist: Frost Golem, Monstrosity, 4GTN, Skeleton Golem.', 'Creates a recurring "appointment" moment.'] },
  { id: 'season', name: 'Seasonal Takeovers', boost: true, tag: 'Halloween, Santa, gingerbread: reskin the battlefield.',
    tags: ['Booster', 'Easy build'], players: 'Any mode', len: 'adds 0 min',
    loop: ['Swap', 'Swap the map and enemy theme.', 'Event', 'Limited-time modifiers.', 'Return', 'Come back next year.'],
    clip: 'Santa fighting pumpkin-headed skeletons in a gingerbread village.',
    assets: ['Santa', 'Pumpkin Orange Jackolantern', 'Coffin', 'Gravestone', 'Torch Lit'],
    s: [3, 1, 5],
    more: ['Halloween, Holiday and Santa packs and a gingerbread scene already in the library.', 'Free content drops without new art.'] },
  { id: 'outpost', name: 'Hero Isle', top: 'New · your idea', link: '#outpost', tag: 'Survive in the middle, wall in a fort around resources, then hunt portals and bosses.',
    tags: ['Co-op', 'PvP', 'Esports', 'Solo'], players: '1–8 players', len: '15–30 min',
    loop: ['Survive', 'Mobs swarm from every side. The squad kites, levels up and finds a spot to plant a command post.', 'Fortify', 'Mini Metro-style picks and resource combos become walls, towers, traps and hero powers.', 'Hunt', 'A party leaves the fort to kill mob portals and bosses while the rest hold the walls.'],
    clip: 'Two squads race the same seed. One fort holds by a single wall while its hunters smash the last portal.',
    assets: ['Building Townhall Blue', 'Campfire Base', 'Gems Pile Large', 'Skeleton Golem', 'Chest Large Gold'],
    s: [4, 4, 2],
    more: ['Blends your favourites: survivor hordes, tower defense, hero co-op, Mini Metro picks.', 'Same-seed races make PvP fair and watchable.', 'Hard part: 8 players with mobs from every side is the heaviest crowd load of all ideas.'] },
];

const COLORS = { viral: 'var(--red)', esports: 'var(--blue)', ease: 'var(--green)' };
const pips = (n, c) => `<div class="pips" style="--c:${c}">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'f' : ''}"></i>`).join('')}</div>`;

const card = (i, n) => {
  const a = el('article', 'idea');
  a.id = `idea-${i.id}`;
  const badge = i.top ? `<span class="badge">${i.top}</span>` : i.boost ? '<span class="badge boost">Viral booster</span>' : '';
  a.innerHTML = `
    <header>${badge}<span class="num">${String(n).padStart(2, '0')}</span><h3>${i.name}</h3><p class="tag">${i.tag}</p></header>
    <div class="strip">${i.assets.map((x) => `<img loading="lazy" src="${thumb(x)}" alt="${x}" title="${x}">`).join('')}</div>
    <div class="body">
      <div class="loop">${[0, 2, 4].map((k) => `<div><b>${i.loop[k]}</b>${i.loop[k + 1]}</div>`).join('')}</div>
      <div class="clip"><small>Clip moment</small>${i.clip}</div>
      <div class="scores">
        <div class="score"><span>Viral</span>${pips(i.s[0], COLORS.viral)}</div>
        <div class="score"><span>Esports</span>${pips(i.s[1], COLORS.esports)}</div>
        <div class="score"><span>Easy build</span>${pips(i.s[2], COLORS.ease)}</div>
      </div>
      <div class="meta"><span>👥 ${i.players}</span><span>⏱ ${i.len}</span></div>
      <details><summary>Why it works &amp; what's hard</summary><ul>${i.more.map((m) => `<li>${m}</li>`).join('')}</ul></details>
      ${i.link ? `<a class="deeplink" href="${i.link}">See the full deep-dive ↑</a>` : ''}
    </div>`;
  return a;
};

const FILTERS = ['All', 'Battle royale', 'Co-op', 'PvP', 'Esports', 'Streamer', 'Solo', 'Easy build', 'Booster'];
let active = 'All', sortKey = 'n';
const render = () => {
  const grid = $('#grid'); grid.innerHTML = '';
  const list = IDEAS.map((x, idx) => ({ ...x, n: idx + 1 })).filter((x) => active === 'All' || x.tags.includes(active));
  const idx = { viral: 0, esports: 1, ease: 2 }[sortKey];
  if (idx != null) list.sort((a, b) => b.s[idx] - a.s[idx] || a.n - b.n);
  list.forEach((x) => grid.appendChild(card(x, x.n)));
  $('#filters').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.textContent === active));
};
FILTERS.forEach((f) => { const b = el('button', '', f); b.onclick = () => { active = f; render(); }; $('#filters').appendChild(b); });
$('#sort').onchange = (e) => { sortKey = e.target.value; render(); };
render();

// ---------- bubble chart ----------
const svg = $('#chart');
const W = 760, H = 460, L = 64, R = 24, T = 24, B = 54;
const X = (v) => L + ((v - 0.5) / 5) * (W - L - R);
const Y = (v) => H - B - ((v - 0.5) / 5) * (H - T - B);
let g = `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="var(--soft)" rx="14" opacity=".55"/>`;
for (let v = 1; v <= 5; v++) {
  g += `<line x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${H - B}" stroke="var(--line)"/><line y1="${Y(v)}" y2="${Y(v)}" x1="${L}" x2="${W - R}" stroke="var(--line)"/>`;
  g += `<text x="${X(v)}" y="${H - B + 18}" text-anchor="middle">${v}</text><text x="${L - 12}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
}
g += `<text x="${(L + W - R) / 2}" y="${H - 10}" text-anchor="middle">Easier to build →</text>`;
g += `<text transform="translate(16 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">More viral →</text>`;
g += `<text class="q" x="${W - R - 12}" y="${T + 22}" text-anchor="end">DREAM ZONE</text><text class="q" x="${L + 12}" y="${T + 22}">BIG SWINGS</text><text class="q" x="${W - R - 12}" y="${H - B - 12}" text-anchor="end">SAFE BETS</text>`;
const seen = {};
IDEAS.forEach((i, k) => {
  const key = `${i.s[2]}-${i.s[0]}`;
  const c = (seen[key] = (seen[key] || 0) + 1) - 1;
  const ang = c * 2.4 + 0.6, rad = c ? 40 + c * 6 : 0;
  const cx = X(i.s[2]) + Math.cos(ang) * rad, cy = Y(i.s[0]) + Math.sin(ang) * rad;
  const r = 9 + i.s[1] * 2.4;
  const col = i.boost ? 'var(--blue)' : i.top ? 'var(--red)' : '#7a62e8';
  g += `<g class="dot" data-id="${i.id}"><title>${i.name}</title><circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}" opacity=".92"/><text x="${cx}" y="${cy + 4}">${k + 1}</text><text class="lab" x="${cx}" y="${cy - r - 4}">${i.name}</text></g>`;
});
svg.innerHTML = g;
const jump = (id) => {
  active = 'All'; sortKey = 'n'; $('#sort').value = 'n'; render();
  const t = $(`#idea-${id}`); t.scrollIntoView({ behavior: 'smooth', block: 'center' });
  t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
};
svg.querySelectorAll('.dot').forEach((d) => {
  d.addEventListener('click', () => jump(d.dataset.id));
  d.addEventListener('mouseenter', () => d.parentNode.appendChild(d));
});
const legend = el('div', 'legend', IDEAS.map((i, k) => `<button data-id="${i.id}"><b style="background:${i.boost ? 'var(--blue)' : i.top ? 'var(--red)' : '#7a62e8'}">${k + 1}</b>${i.name}</button>`).join(''));
legend.querySelectorAll('button').forEach((b) => b.onclick = () => jump(b.dataset.id));
svg.parentNode.appendChild(legend);

// ---------- roadmap ----------
const STEPS = [
  ['Step 1', 'Greybox the core', 'S', 'var(--green)', ['Hex map, 1 hero, 200 skeletons, 3 tower types.', 'Evolve the live scene above into a playable build.', 'Goal: is it fun for 5 minutes alone?']],
  ['Step 2', 'Co-op: Plant Your Weapon', 'M', 'var(--blue)', ['Up to 4 friends join by link.', 'Gems, weapon planting, boss every 4 waves.', 'First shareable clips.']],
  ['Step 3', 'Pick one competitive mode', 'L', 'var(--red)', ['Last Keep Standing (bigger buzz) or Send Wars (deeper esports).', 'Same core, new rules layer.', 'Ranked ladder, spectator link.']],
  ['Step 4', 'Boosters', 'S', 'var(--yellow)', ['Daily Siege, share cards, replays.', 'World Boss Night event.', 'Seasonal reskins from existing packs.']],
];
$('#steps').innerHTML = STEPS.map(([k, t, sz, c, li]) => `<div class="step" style="--c:${c}"><span class="size" title="Rough effort: S small, M medium, L large">${sz}</span><div class="k">${k}</div><h3>${t}</h3><ul>${li.map((x) => `<li>${x}</li>`).join('')}</ul></div>`).join('');
