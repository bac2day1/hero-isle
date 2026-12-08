// Asset Atlas: loads data/atlas.json (built by tools/build-atlas.mjs) and renders the audit page.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => n.toLocaleString('en-US');
const IMG = 'atlas-img/';
const PAGE = 120;

// ---------- theme ----------
const root = document.documentElement;
const setTheme = (t) => {
  root.dataset.theme = t;
  $('#theme').textContent = t === 'dark' ? '\u2600 Light' : '\u{1F319} Dark';
  try { localStorage.setItem('siege-theme', t); } catch {}
};
let saved = 'light';
try { saved = localStorage.getItem('siege-theme') || 'light'; } catch {}
setTheme(saved);
$('#theme').onclick = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');

// ---------- state ----------
const state = { q: '', group: '', pack: '', shown: PAGE };
let data; let E; let byKey; let byName;

fetch('data/atlas.json').then((r) => r.json()).then((d) => {
  data = d;
  E = d.entries;
  E.forEach((e) => { e._s = `${e.name} ${e.pack} ${e.subgroup} ${e.variants.join(' ')} ${data.groups.find((g) => g.id === e.group).name}`.toLowerCase(); });
  byKey = new Map(E.map((e) => [`${e.name}|${e.pack}`, e]));
  byName = new Map();
  E.forEach((e) => { const k = e.name.toLowerCase(); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(e); });
  const p = new URLSearchParams(location.search);
  state.q = p.get('q') || '';
  state.group = p.get('g') || '';
  $('#at-q').value = state.q;
  renderLead(); renderStrip(); renderWrong(); renderPicks(); renderControls(); renderGrid();
}).catch((err) => {
  $('#at-lead').innerHTML = `<li>Could not load data/atlas.json (${esc(err.message)}). Run: node tools/build-atlas.mjs</li>`;
});

const group = (id) => data.groups.find((g) => g.id === id);
const sub = (id, name) => (group(id).subgroups[name] || 0);
const find = (re, gid) => E.filter((e) => re.test(e.name) && (!gid || e.group === gid));
const rawOf = (arr) => arr.reduce((s, e) => s + e.assets, 0);
const names = (arr, n = 5) => [...new Set(arr.map((e) => e.name))].slice(0, n).join(', ');
const existing = (list) => list.filter((n) => byName.has(n.toLowerCase()));

// ---------- top ----------
function renderLead() {
  const withColours = E.filter((e) => e.variants.length).length;
  $('#at-lead').innerHTML = [
    `<b>${fmt(data.source.assets)}</b> models in <b>${data.source.packs}</b> packs`,
    `<b>${fmt(E.length)}</b> distinct entries once colour copies are merged (${fmt(withColours)} have colour variants)`,
    `Every model sorted into <b>one</b> of ${data.groups.length} game roles`,
  ].map((t) => `<li>${t}</li>`).join('');
}

function renderStrip() {
  const total = `<li><button class="at-total" data-g="">All<b>${fmt(E.length)}</b></button></li>`;
  $('#at-strip').innerHTML = total + data.groups.map((g) => `<li><button data-g="${g.id}" title="${esc(g.blurb)} (${fmt(g.assets)} models)">${esc(g.name)}<b>${fmt(g.entries)}</b></button></li>`).join('');
  $('#at-strip').onclick = (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    setGroup(b.dataset.g);
    $('#at-browse').scrollIntoView({ behavior: 'smooth' });
  };
}

// ---------- corrections (all numbers come from the data) ----------
function renderWrong() {
  const heroes = group('heroes').entries;
  const monsterChars = E.filter((e) => e.group === 'enemies' && e.rigged);
  const gifts = E.filter((e) => e.type === 'Character').length;
  const mannequins = find(/^Mannequin/).length;
  const mines = group('mines');
  const tunnels = find(/^Tunnel/).length;
  const mineB = find(/^Building Mine$/)[0];
  const portalNamed = find(/portal/i).length;
  const gateParts = sub('walls', 'Gates') + sub('walls', 'Arches');
  const golems = monsterChars.filter((e) => /golem/i.test(e.name));
  const mechs = monsterChars.filter((e) => /mech|robot|clanker|4gtn|animatronic/i.test(e.name));
  const orcs = monsterChars.filter((e) => /orc/i.test(e.name));
  const wolves = monsterChars.filter((e) => /werewolf/i.test(e.name));
  const skels = monsterChars.filter((e) => /skeleton/i.test(e.name));
  const skelPack = rawOf(E.filter((e) => /Skeletons/.test(e.pack)));
  const towers = find(/tower/i, 'siege').length;
  const colourised = E.filter((e) => e.variants.length >= 4).length;

  const items = [
    `<b>Characters:</b> ${data.source.rigged} rigged models is the raw number, and it hides the split. Only <b>${heroes}</b> are hero or villager types; <b>${monsterChars.length}</b> are monsters or robots. The ${data.source.characters} in the Characters category also include ${mannequins} mannequins and ${gifts} gift boxes. <span class="at-eg">Heroes: ${existing(['Knight', 'Mage', 'Ranger', 'Rogue', 'Barbarian', 'Druid', 'Engineer']).join(', ')}.</span>`,
    `<b>Mines, ore and resources DO exist:</b> ${fmt(mines.entries)} entries (${fmt(mines.assets)} models). That is a mine building${mineB ? ` (${mineB.variants.length} colours)` : ''}, a drill, ${tunnels} tunnel pieces, ${sub('mines', 'Tools')} tools, ${sub('mines', 'Gems & crystals')} gem types, ${sub('mines', 'Ore & metal')} ore and metal piles, ${sub('mines', 'Rocks & cliffs')} rocks and cliffs, ${sub('mines', 'Wood & logs')} wood pieces. <span class="at-eg">${existing(['Building Mine', 'Drill Structure', 'Stone With Gold', 'Gold Nugget Large', 'Pickaxe', 'Gems Pile Large']).join(', ')}.</span>`,
    `<b>Portals and gates:</b> ${portalNamed ? `${portalNamed} models are named portal` : 'no model is literally named "portal"'}, but gate-style pieces do exist: ${gateParts} gate and arch types, ${sub('walls', 'Shrines')} shrines. <span class="at-eg">${existing(['Arch Gate', 'Arch Tall', 'Arch Wide', 'Wall Straight Gate', 'Shrine', 'Building Shrine']).join(', ')}.</span>`,
    `<b>Big enemies exist:</b> ${golems.length} golems (${names(golems)}), ${mechs.length} mechs and robots (${names(mechs, 4)}), ${orcs.length} orcs, ${wolves.length} werewolves, ${skels.length} skeleton fighters, plus ${skelPack} skeleton-pack models in total. <span class="at-eg">${existing(['Monstrosity', 'Necromancer', 'Monster', 'Vampire']).join(', ')}.</span>`,
    `<b>Siege kit is real:</b> ${towers} tower types, ${sub('siege', 'Cannons & catapults')} cannon and catapult pieces, ${sub('siege', 'Bombs')} bomb types and ${sub('siege', 'Projectiles & ammo')} projectile types. ${colourised} entries come in four or more colour variants.`,
    `<b>Loot is plentiful:</b> ${sub('loot', 'Chests')} chest types (Gems Chest included), ${sub('loot', 'Coins & keys')} coin and key types, ${sub('loot', 'Crates, barrels & boxes')} crates, barrels and boxes. A Chest Mimic exists as a monster.`,
    `<b>Counting trap:</b> colour copies are not extra assets. ${fmt(data.source.assets)} models fold into ${fmt(E.length)} real entries, so quote entries, not models.`,
  ];
  $('#at-wrong-list').innerHTML = items.map((t) => `<li>${t}</li>`).join('');
}

// ---------- best-fit picks ----------
function renderPicks() {
  $('#at-picks').innerHTML = data.picks.map((p) => `
    <div class="at-role"><h3>${esc(p.role)}</h3><p>${esc(p.note)}</p>
    <ul>${p.items.map((it) => {
      const e = byKey.get(`${it.name}|${it.pack}`);
      return `<li><button class="at-pick" data-k="${esc(it.name)}|${esc(it.pack)}" title="${esc(it.pack)}">${e && e.thumb ? `<img src="${IMG}${e.thumb}" alt="" width="34" height="34" loading="lazy">` : ''}<span>${esc(it.name)}</span></button></li>`;
    }).join('')}</ul></div>`).join('');
  $('#at-picks').onclick = (ev) => {
    const b = ev.target.closest('.at-pick');
    if (b && byKey.get(b.dataset.k)) openDetail(byKey.get(b.dataset.k));
  };
}

// ---------- browse ----------
function renderControls() {
  const chips = [{ id: '', name: 'All', n: E.length }, ...data.groups.map((g) => ({ id: g.id, name: g.name, n: g.entries }))];
  $('#at-chips').innerHTML = chips.map((c) => `<button data-g="${c.id}">${esc(c.name)}<small>${fmt(c.n)}</small></button>`).join('');
  $('#at-chips').onclick = (ev) => { const b = ev.target.closest('button'); if (b) setGroup(b.dataset.g); };
  const packs = [...new Set(E.map((e) => e.pack))].sort();
  $('#at-pack').insertAdjacentHTML('beforeend', packs.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join(''));
  $('#at-pack').onchange = (ev) => { state.pack = ev.target.value; state.shown = PAGE; renderGrid(); };
  let t;
  $('#at-q').oninput = (ev) => { clearTimeout(t); t = setTimeout(() => { state.q = ev.target.value; state.shown = PAGE; renderGrid(); }, 120); };
  $('#at-more').onclick = () => { state.shown += PAGE; renderGrid(); };
  $('#at-grid').onclick = (ev) => {
    const b = ev.target.closest('.at-item');
    if (b) openDetail(visible[Number(b.dataset.i)]);
  };
  const g = data.thumbs.skipped ? data.note : '';
  $('#at-note').textContent = g;
}

function setGroup(id) { state.group = id; state.shown = PAGE; renderGrid(); }

let visible = [];
function filtered() {
  const toks = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  let list = E.filter((e) => (!state.group || e.group === state.group) && (!state.pack || e.pack === state.pack) && toks.every((t) => e._s.includes(t)));
  if (toks.length) {
    const score = (e) => { const n = e.name.toLowerCase(); return toks.every((t) => n.startsWith(t) || n.includes(` ${t}`)) ? 0 : toks.every((t) => n.includes(t)) ? 1 : 2; };
    list = list.map((e) => [score(e), e]).sort((a, b) => a[0] - b[0] || (b[1].rigged - a[1].rigged) || a[1].name.length - b[1].name.length).map((x) => x[1]);
  }
  return list;
}

function renderGrid() {
  document.querySelectorAll('#at-chips button').forEach((b) => b.classList.toggle('on', b.dataset.g === state.group));
  visible = filtered();
  const shown = visible.slice(0, state.shown);
  $('#at-count').textContent = `Showing ${fmt(shown.length)} of ${fmt(visible.length)} entries${state.group ? ` in ${group(state.group).name}` : ''}${state.q ? ` matching "${state.q}"` : ''}.`;
  $('#at-grid').innerHTML = shown.length ? shown.map((e, i) => `<li><button class="at-item" data-i="${i}" title="${esc(e.name)}">
      ${e.variants.length ? `<span class="at-var" title="${esc(e.variants.join(', '))}">&times;${e.variants.length}</span>` : ''}
      ${e.thumb ? `<img src="${IMG}${e.thumb}" alt="" width="120" height="120" loading="lazy" decoding="async">` : '<div style="aspect-ratio:1"></div>'}
      <span class="at-n">${esc(e.name)}</span><span class="at-p">${esc(e.pack)}</span></button></li>`).join('')
    : '<li class="at-empty" style="grid-column:1/-1">Nothing matches. Try a shorter word.</li>';
  $('#at-more').hidden = visible.length <= shown.length;
  $('#at-more').textContent = `Show more (${fmt(visible.length - shown.length)} left)`;
}

// ---------- detail dialog ----------
function openDetail(e) {
  if (!e) return;
  const others = (byName.get(e.name.toLowerCase()) || []).filter((o) => o !== e).map((o) => o.pack);
  if (e.thumb) $('#at-dimg').src = IMG + e.thumb;
  $('#at-dimg').alt = e.name;
  $('#at-dname').textContent = e.name;
  $('#at-dinfo').innerHTML = [
    ['Group', `${esc(group(e.group).name)} &rsaquo; ${esc(e.subgroup)}`],
    ['Pack', esc(e.pack)],
    ['Colours', e.variants.length ? `<span class="at-vars">${e.variants.map((v) => `<span>${esc(v)}</span>`).join('')}</span>` : 'Single look'],
    ['Models', `${e.assets} merged${e.rigged ? ', rigged (animatable)' : ''}`],
    ...(others.length ? [['Also in', esc(others.join(', '))]] : []),
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  const dlg = $('#at-dlg');
  if (!dlg.open) dlg.showModal();
}
$('#at-close').onclick = () => $('#at-dlg').close();
$('#at-dlg').addEventListener('click', (ev) => { if (ev.target === $('#at-dlg')) $('#at-dlg').close(); });
