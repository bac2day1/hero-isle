// Builds data/atlas.json + atlas-img/ from the KayKit library catalog.
// Run from the pitch folder: node tools/build-atlas.mjs   (add --report to print group tables)
import fs from 'node:fs';
import path from 'node:path';

const LIB = process.env.KAYKIT_LIB || 'V:/repo/kaykit-library';
const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_JSON = path.join(ROOT, 'data', 'atlas.json');
const OUT_IMG = path.join(ROOT, 'atlas-img');
const REPORT = process.argv.includes('--report');
const MAX_MB = 25;

const catalog = JSON.parse(fs.readFileSync(`${LIB}/data/catalog.json`, 'utf8'));

const GROUPS = [
  { id: 'heroes', name: 'Heroes & characters', blurb: 'Rigged people we could field as defenders or player heroes.' },
  { id: 'enemies', name: 'Skeletons & big enemies', blurb: 'Skeletons, golems, mechs, monsters, orcs, werewolves.' },
  { id: 'siege', name: 'Towers & siege', blurb: 'Towers, cannons, catapults, bombs and projectiles.' },
  { id: 'walls', name: 'Walls, gates & portals', blurb: 'Walls, arches, arch gates, doors, shrines and fences.' },
  { id: 'traps', name: 'Traps & hazards', blurb: 'Spikes, saws, hammers, bear traps, levers, lava.' },
  { id: 'mines', name: 'Mines, ore & resources', blurb: 'Mines, pickaxes, drills, carts, gems, rocks, cliffs, wood.' },
  { id: 'buildings', name: 'Buildings', blurb: 'Castle, town hall, barracks, workshop, tavern and friends.' },
  { id: 'loot', name: 'Loot & containers', blurb: 'Chests, crates, barrels, coins, keys.' },
  { id: 'weapons', name: 'Weapons & gear', blurb: 'Swords, bows, staves, shields and armour bits.' },
  { id: 'terrain', name: 'Terrain & hex tiles', blurb: 'Hex tiles, ground, roads, water, platforms, stairs.' },
  { id: 'nature', name: 'Nature', blurb: 'Trees, bushes, grass, flowers, mushrooms.' },
  { id: 'props', name: 'Props & decor', blurb: 'Furniture, food, board-game pieces, signs and odds and ends.' },
  { id: 'vehicles', name: 'Vehicles & boats', blurb: 'Cars, wagons, ships and sleds.' },
  { id: 'other', name: 'Animations & other', blurb: 'Animation rigs and sample scenes.' },
];
const GNAME = Object.fromEntries(GROUPS.map((g) => [g.id, g.name]));

const COLOURS = new Set(['blue', 'red', 'green', 'yellow', 'neutral']);
const isColourToken = (t) => COLOURS.has(t) || /^color\d$/.test(t);

const words = (s) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const any = (set, list) => list.some((w) => set.has(w));
const startsWithAny = (toks, list) => toks.some((t) => list.some((w) => t.startsWith(w)));

const ENEMY_WORDS = ['skeleton', 'golem', 'werewolf', 'orc', 'necromancer', 'monster', 'monstrosity', 'mimic', 'clanker', '4gtn',
  'animatronic', 'clown', 'hoarder', 'mech', 'vampire'];
const FORTRESS_PACKS = /Dungeon|Medieval Hexagon|Prototype|Mixed Bag|Block Bits|Platformer/;

function classify(a) {
  const toks = words(a.name);
  const t = new Set(toks);
  const n = a.name.toLowerCase();
  const cat = a.category;
  const ty = a.type;
  const pack = a.pack;

  if (cat === 'Scenes') return ['other', 'Sample scenes'];
  if (/Character Animations/.test(pack)) return ['other', 'Animation rigs'];

  if (cat === 'Characters') {
    if (/present/.test(n)) return ['loot', 'Presents & gifts'];
    if (any(t, ['golem'])) return ['enemies', 'Golems'];
    if (any(t, ['skeleton'])) return ['enemies', 'Skeletons'];
    if (any(t, ['mech', 'robot', 'clanker', '4gtn', 'animatronic'])) return ['enemies', 'Mechs & robots'];
    if (any(t, ['monster', 'monstrosity', 'werewolf', 'orc', 'necromancer', 'vampire', 'clown', 'hoarder'])) return ['enemies', 'Monsters & orcs'];
    if (any(t, ['mannequin', 'dummy', 'action'])) return ['heroes', 'Dummies & figures'];
    if (any(t, ['helper', 'farmer', 'protagonist', 'driver', 'hiker', 'survivalist', 'caveman'])) return ['heroes', 'Villagers & workers'];
    return ['heroes', 'Heroes & adventurers'];
  }
  if (/Skeletons/.test(pack)) return ['enemies', 'Skeleton gear'];
  if (any(t, ['golem', 'werewolf', 'orc', 'necromancer', 'monstrosity', 'mimic', 'monster']) || n === 'plant warrior') return ['enemies', 'Enemy gear & mimics'];

  if (ty === 'Board-game piece') return ['props', 'Board-game pieces'];
  if (any(t, ['signage'])) return ['props', 'Props'];
  if (any(t, ['platform'])) return ['terrain', 'Ground & platforms'];
  if (ty === 'Food & drink' || any(t, ['food', 'icecream'])) return ['props', 'Food & kitchen'];
  if (any(t, ['present', 'presents', 'gift'])) return ['loot', 'Presents & gifts'];
  if (any(t, ['target'])) return ['props', 'Props'];

  // traps before siege so "Floor Spikes Trap" and "Hammer Large Spikes" land here
  if (any(t, ['spikes', 'spike', 'saw', 'sawblade', 'beartrap', 'trap', 'lava', 'lever', 'landmine', 'caltrops', 'swiper'])
    || startsWithAny(toks, ['spikeb', 'spiker']) || /hammer large/.test(n)) {
    return ['traps', any(t, ['lever']) ? 'Levers & switches' : 'Traps & hazards'];
  }

  if (ty === 'Projectile' && !any(t, ['platform', 'signage'])) return ['siege', 'Projectiles & ammo'];
  if (any(t, ['cannon', 'catapult', 'mortar', 'turret', 'ballista', 'trebuchet', 'bomb', 'bombs',   'dynamite', 'tnt', 'cannonball', 'tower', 'watchtower', 'grenade', 'smokebomb'])) {
      const sub = any(t, ['tower', 'watchtower']) ? 'Towers' : any(t, ['bomb', 'bombs', 'dynamite', 'tnt', 'grenade', 'smokebomb']) ? 'Bombs' : 'Cannons & catapults';
    return ['siege', sub];
  }

  // loot and containers before ore so "Gems Chest" is loot
  if (any(t, ['chest', 'chests', 'crate', 'crates', 'barrel', 'barrels', 'keg', 'box', 'boxes', 'basket', 'coin', 'coins', 'treasure',
    'sack', 'key', 'keys', 'keyring', 'container', 'containers', 'loot', 'pallet']) || ty === 'Container') {
    if (any(t, ['coin', 'coins', 'key', 'keys', 'keyring', 'treasure'])) return ['loot', 'Coins & keys'];
    if (any(t, ['chest', 'chests'])) return ['loot', 'Chests'];
    return ['loot', 'Crates, barrels & boxes'];
  }

  if (any(t, ['stairs', 'stair', 'ramp'])) return ['terrain', 'Stairs & ramps'];

  // resources / mines
  if (any(t, ['mine', 'mines', 'mining']) && !any(t, ['landmine'])) return ['mines', 'Mine buildings & tunnels'];
  if (any(t, ['tunnel', 'drill'])) return ['mines', 'Mine buildings & tunnels'];
  if (any(t, ['pickaxe', 'pickaxes', 'shovel', 'wrench', 'anvil', 'mining', 'helmet']) && any(t, ['pickaxe', 'pickaxes', 'shovel', 'wrench', 'anvil', 'mining'])) return ['mines', 'Tools'];
  if (any(t, ['cart']) && !any(t, ['merchant'])) return ['mines', 'Carts'];
  if (any(t, ['gem', 'gems', 'crystal', 'crystals', 'diamond', 'ruby', 'emerald', 'sapphire', 'jewel', 'jewels'])) return ['mines', 'Gems & crystals'];
  if (any(t, ['ore', 'ores', 'nugget', 'nuggets', 'ingot', 'ingots'])
    || (/Resource Bits/.test(pack) && any(t, ['copper', 'iron', 'bar', 'bars', 'coal', 'gold', 'silver', 'metal', 'steel']))) return ['mines', 'Ore & metal'];
  if (any(t, ['rock', 'rocks', 'cliff', 'cliffs', 'boulder', 'boulders', 'stone', 'stones', 'pebble', 'pebbles', 'rubble', 'stalagmite', 'stalagmites'])
    && !any(t, ['fence', 'floor']) || ty === 'Rock & cliff') return ['mines', 'Rocks & cliffs'];
  if (any(t, ['wood', 'log', 'logs', 'plank', 'planks', 'lumber', 'timber', 'trunk', 'stump', 'bark'])
    && !any(t, ['wooden', 'woodland', 'fence', 'floor', 'chair', 'stool', 'toy'])) return ['mines', 'Wood & logs'];
  if (/Resource Bits/.test(pack)) return ['mines', 'Resource piles & bits'];
  if (any(t, ['mountain', 'mountains', 'hill', 'hills'])) return ['terrain', 'Hills & mountains'];

  // walls / gates / portals
  if (any(t, ['gate', 'gated', 'gates', 'gateway', 'portal', 'portals', 'arch', 'arches', 'arched', 'archway', 'shrine', 'portcullis', 'drawbridge'])) {
    return ['walls', any(t, ['shrine']) ? 'Shrines' : any(t, ['gate', 'gated', 'gates']) ? 'Gates' : any(t, ['portal', 'portals']) ? 'Portals' : 'Arches'];
  }
  if (any(t, ['wall', 'walls', 'barrier', 'fence', 'fences', 'doorway', 'door', 'doors', 'rampart', 'battlement', 'pillar', 'column'])) {
    if (any(t, ['door', 'doors', 'doorway'])) return ['walls', 'Doors'];
    if (any(t, ['fence', 'fences', 'barrier'])) return ['walls', 'Fences & barriers'];
    if (any(t, ['pillar', 'column'])) return ['walls', 'Pillars & columns'];
    return ['walls', FORTRESS_PACKS.test(pack) ? 'Fortress walls' : 'Interior & park walls'];
  }

  if (cat === 'Vehicles' || ty === 'Vehicle') return ['vehicles', 'Vehicles & boats'];

  if (any(t, ['building', 'castle', 'townhall', 'tent', 'dome', 'basemodule', 'structure', 'crypt', 'manor', 'lighthouse', 'vault', 'cargodepot', 'watertower'])
    || (ty === 'Building' && /City Builder|Holiday|Halloween|Platformer|Space Base|Prototype|Mystery|Medieval Hexagon/.test(pack))) {
    return ['buildings', 'Buildings'];
  }

  if (cat === 'Weapons' || ty === 'Melee weapon' || ty === 'Ranged weapon'
    || any(t, ['sword', 'axe', 'bow', 'crossbow', 'staff', 'wand', 'shield', 'helmet', 'armor', 'spear', 'halberd', 'dagger', 'mace', 'scythe', 'lance',
      'gun', 'rifle', 'pistol', 'minigun', 'knife', 'mallet'])) {
    return ['weapons', ty === 'Ranged weapon' ? 'Ranged' : ty === 'Melee weapon' ? 'Melee' : 'Gear & shields'];
  }

  if (cat === 'Terrain' || ty === 'Terrain' || ty === 'Water' || ty === 'Path & bridge' || any(t, ['hex', 'tile', 'tiles'])) {
    return ['terrain', ty === 'Water' ? 'Water' : ty === 'Path & bridge' ? 'Paths & bridges'
      : /Hexagon/.test(pack) ? (t.has('hex') ? 'Hex tiles' : 'Hex pack extras') : 'Ground & platforms'];
  }

  if (cat === 'Nature' || ty === 'Tree' || ty === 'Plant & foliage' || ty === 'Nature prop') {
    return ['nature', ty === 'Tree' ? 'Trees' : ty === 'Plant & foliage' ? 'Bushes, grass & flowers' : 'Nature bits'];
  }

  const sub = ty === 'Food & drink' ? 'Food & kitchen' : cat === 'Furniture' ? 'Furniture' : ty === 'Decor' ? 'Decor' : 'Props';
  return ['props', sub];
}

// ---- colour collapsing ----
function collapseKey(a) {
  const toks = a.name.replace(/\.gltf$/i, '').split(/\s+/);
  const kept = [];
  let colour = null;
  for (const tk of toks) {
    if (isColourToken(tk.toLowerCase())) colour = tk[0].toUpperCase() + tk.slice(1).toLowerCase();
    else kept.push(tk);
  }
  return { base: kept.join(' ') || a.name, colour };
}

const buckets = new Map();
for (const a of catalog.assets) {
  const [group, subgroup] = classify(a);
  const { base, colour } = collapseKey(a);
  const key = `${group}|${a.pack}|${base}`;
  let b = buckets.get(key);
  if (!b) { b = { name: base, pack: a.pack, group, subgroup, type: a.type, members: [] }; buckets.set(key, b); }
  b.members.push({ a, colour });
}

const entries = [];
for (const b of buckets.values()) {
  const colours = b.members.filter((m) => m.colour).map((m) => m.colour);
  const hasPlain = b.members.some((m) => !m.colour);
  const variants = [...new Set(colours)].sort();
  if (variants.length && hasPlain) variants.push('Neutral');
  const rep = b.members.find((m) => m.colour === 'Blue') || b.members.find((m) => !m.colour) || b.members[0];
  entries.push({
    name: b.name, pack: b.pack.replace(/^KayKit /, ''), group: b.group, subgroup: b.subgroup, type: b.type,
    rigged: !!rep.a.rigged, assets: b.members.length, variants, _id: rep.a.id,
  });
}
entries.sort((x, y) => GROUPS.findIndex((g) => g.id === x.group) - GROUPS.findIndex((g) => g.id === y.group)
  || x.subgroup.localeCompare(y.subgroup) || x.name.localeCompare(y.name));

// ---- thumbnails ----
fs.rmSync(OUT_IMG, { recursive: true, force: true });
fs.mkdirSync(OUT_IMG, { recursive: true });
fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
let bytes = 0;
let skipped = 0;
const perGroupCap = {};
for (const e of entries) {
  const src = `${LIB}/data/thumbs/v1/${e._id}.webp`;
  const size = fs.existsSync(src) ? fs.statSync(src).size : 0;
  if (!size || bytes + size > MAX_MB * 1024 * 1024) { e.thumb = null; skipped++; delete e._id; continue; }
  const file = `${e._id.slice(0, 12)}.webp`;
  fs.copyFileSync(src, path.join(OUT_IMG, file));
  bytes += size;
  e.thumb = file;
  delete e._id;
}

// ---- groups ----
const groups = GROUPS.map((g) => {
  const es = entries.filter((e) => e.group === g.id);
  const sub = {};
  for (const e of es) sub[e.subgroup] = (sub[e.subgroup] || 0) + 1;
  return { ...g, entries: es.length, assets: es.reduce((s, e) => s + e.assets, 0), subgroups: sub };
});

// ---- best-fit picks (names are verified against the data) ----
const PICK_SPECS = [
  { role: 'Resource nodes & mines', note: 'Things to dig, mine and harvest.', want: [
    'Building Mine', 'Drill Structure', 'Pickaxe', 'Pickaxe Gold', 'Gem Large', 'Gems Pile Large', 'Rocks Gold', 'Copper Bars Stack Large',
    'Iron Nugget Large', 'Wood Log Stack', 'Cart Full', 'Building Lumbermill'] },
  { role: 'Portal & gate pieces', note: 'Entrances the enemy waves could pour out of.', want: [
    'Arch Gate', 'Arch Tall', 'Arch Wide', 'Arch', 'Wall Straight Gate', 'Wall Gated', 'Wall Corner Gated', 'Fence Gate', 'Wooden Gate', 'Building Shrine',
    'Wall Archedwindow Gated'] },
  { role: 'Large enemy mobs', note: 'Big, scary things to throw at the walls.', want: [
    'Skeleton Golem', 'Frost Golem', 'Combat Mech', 'Monstrosity', 'Orc Brute', 'Werewolf Man', 'Necromancer', 'Skeleton Warrior', 'Orc Raider', 'Monster', 'Chest Mimic'] },
  { role: 'Siege & tower pieces', note: 'What our defenders build and the enemy fears.', want: [
    'Building Tower A', 'Building Tower Cannon', 'Building Tower Catapult', 'Building Tower Base', 'Building Watchtower', 'Cannon Base', 'Turret Base',
    'Projectile Cannonball', 'Projectile Catapult', 'Bomb A', 'Snowball Cannon', 'Catapult Full'] },
  { role: 'Loot chests', note: 'Rewards for clearing a wave.', want: [
    'Chest', 'Chest Gold', 'Chest Large', 'Chest Large Gold', 'Gems Chest', 'Gems Chest Empty', 'Coin Stack Large', 'Crate Large', 'Barrel Large', 'Key Gold'] },
  { role: 'Fortress walls', note: 'Build the perimeter.', want: [
    'Wall Straight', 'Wall Corner A Outside', 'Wall Corner B Outside', 'Wall Straight Gate', 'Wall Half', 'Wall Pillar', 'Wall Endcap',
    'Wall Broken', 'Wall Cracked', 'Wall Tsplit', 'Wall Corner', 'Wall Doorway'] },
];
const byName = new Map();
for (const e of entries) {
  const k = e.name.toLowerCase();
  if (!byName.has(k)) byName.set(k, []);
  byName.get(k).push(e);
}
const roleGroups = {
  'Resource nodes & mines': ['mines', 'buildings'], 'Portal & gate pieces': ['walls', 'buildings'], 'Large enemy mobs': ['enemies'],
  'Siege & tower pieces': ['siege', 'traps'], 'Loot chests': ['loot'], 'Fortress walls': ['walls'],
};
const picks = PICK_SPECS.map((p) => {
  const seen = new Set();
  const items = [];
  for (const w of p.want) {
    const hits = (byName.get(w.toLowerCase()) || []).filter((e) => roleGroups[p.role].includes(e.group));
    hits.sort((x, y) => (y.thumb ? 1 : 0) - (x.thumb ? 1 : 0));
    const e = hits[0];
    if (!e) { console.warn(`pick missing: ${p.role} -> ${w}`); continue; }
    const id = `${e.name}|${e.pack}`;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ name: e.name, pack: e.pack });
    if (items.length >= 10) break;
  }
  return { role: p.role, note: p.note, items };
});

const out = {
  generated: new Date().toISOString(),
  source: {
    assets: catalog.assetCount, packs: catalog.packCount,
    rigged: catalog.assets.filter((a) => a.rigged).length,
    characters: catalog.assets.filter((a) => a.category === 'Characters').length,
  },
  collapsedEntries: entries.length,
  thumbs: { copied: entries.length - skipped, skipped, megabytes: +(bytes / 1048576).toFixed(2), capMegabytes: MAX_MB },
  note: skipped ? `Thumbnail cap of ${MAX_MB} MB reached: ${skipped} entries have no image.` : 'Every collapsed entry has a thumbnail; no cap was needed.',
  groups,
  picks,
  entries,
};
fs.writeFileSync(OUT_JSON, JSON.stringify(out));

console.log(`assets ${catalog.assets.length} -> entries ${entries.length}; thumbs ${out.thumbs.copied} (${out.thumbs.megabytes} MB), skipped ${skipped}`);
for (const g of groups) console.log(`${g.name.padEnd(28)} entries ${String(g.entries).padStart(5)}  assets ${String(g.assets).padStart(5)}`);
if (REPORT) {
  for (const g of groups) {
    console.log(`\n## ${g.name}`);
    console.log(Object.entries(g.subgroups).map(([k, v]) => `${k}:${v}`).join(' | '));
    const sample = entries.filter((e) => e.group === g.id).map((e) => `${e.name}${e.variants.length ? '*' : ''}`);
    console.log(sample.slice(0, process.argv.includes('--all') ? 9999 : 60).join(', '));
  }
}
