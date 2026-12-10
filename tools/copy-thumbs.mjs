// Copies library thumbnails for the assets named on the pitch page into ./img as <slug>.webp
// Run: node tools/copy-thumbs.mjs
import fs from 'node:fs';
import path from 'node:path';

const LIB = process.env.KAYKIT_LIB || 'V:/repo/kaykit-library';
const OUT = path.resolve(import.meta.dirname, '..', 'img');
const catalog = JSON.parse(fs.readFileSync(`${LIB}/data/catalog.json`, 'utf8'));

export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const names = [
  // heroes
  'Knight', 'Mage', 'Ranger', 'Rogue', 'Barbarian', 'Engineer', 'Druid', 'Paladin', 'Ninja', 'Superhero', 'Space Ranger',
  'Vampire', 'Witch', 'Magical Girl', 'Cleric', 'Tiefling', 'Toy Soldier', 'Combat Mech', 'Survivalist', 'Caveman',
  'Marksman', 'Lorekeeper', 'Avian Swordsman', 'Hiker', 'Santa', 'Prototype Pete',
  // enemies
  'Skeleton Minion', 'Skeleton Warrior', 'Skeleton Rogue', 'Skeleton Mage', 'Skeleton Golem', 'Necromancer',
  'Werewolf Wolf', 'Werewolf Man', 'Orc Brute', 'Orc Raider', 'Monster', 'Frost Golem', 'Monstrosity', 'Clown',
  'Animatronic Creepy', 'Clanker', '4GTN', 'Black Knight', 'Plant Warrior', 'Monster Costume', 'Robot One', 'Hoarder',
  // towers and buildings
  'Building Tower A Blue', 'Building Tower B Blue', 'Building Tower Base Blue', 'Building Tower Cannon Blue',
  'Building Tower Catapult Blue', 'Building Watchtower Blue', 'Building Castle Blue', 'Building Barracks Blue',
  'Building Archeryrange Blue', 'Building Shrine Blue', 'Wall Straight', 'Wall Straight Gate', 'Building Tower Cannon Red',
  'Building Tower Cannon Green', 'Building Tower Cannon Yellow', 'Building Mine Blue', 'Building Blacksmith Blue',
  'Building Townhall Blue', 'Building Tavern Blue', 'Building Market Blue',
  // traps and gadgets
  'Saw Trap Blue', 'Floor Spikes Trap 2x2x1 Blue', 'Hammer Large Spikes Blue', 'Cannon Base Blue', 'Bomb A Blue',
  'Beartrap A', 'Turret Base', 'Lever Wall Base A Blue', 'Smokebomb', 'Snowball Cannon', 'Chest Mimic', 'Catapult Blue Full',
  'Clown Bomb', 'Cauldron', 'Potionstation',
  // loot
  'Gem Large', 'Gold Bars', 'Gems Chest', 'Potion Huge Red', 'Money Pile Large', 'Wood Planks Stack Large',
  'Iron Bars Stack Large', 'Gold Nugget Large', 'Fuel A Barrels', 'Parts Pile Large', 'Potion Huge Blue',
  // weapons
  'Sword A', 'Staff A', 'Bow A', 'Hammer A', 'Axe A', 'Halberd', 'Wand A', 'Scythe',
  // scenery / maps
  'Hex Grass', 'Hex Road A', 'Hex Water', 'Trees A Large', 'Dropship', 'Landingpad Large', 'Drill Structure',
  'Windturbine Tall', 'Coffin', 'Gravestone', 'Pumpkin Orange Jackolantern', 'Torch Lit', 'Wall Gated',
  'Mobile Base Command', 'Basemodule A', 'Dome', 'Space Farm Large',
  // outpost idea: camp, resource nodes, loot, terrain
  'Rocks Gold', 'Campfire Base', 'Building Tent Blue', 'Flag Blue', 'Chest Gold', 'Chest Large Gold', 'Crate Large',
  'Barrel Large', 'Post Skull', 'Anvil', 'Banner Blue', 'Fence Gate', 'Hill 12x12x4 Color1', 'Stone Chunks Large',
  'Copper Bars Stack Large', 'Iron Nugget Large', 'Gems Pile Large', 'Wood Log Stack', 'Stone Bricks Stack Large',
  'Food Pile Large', 'Skull', 'Map', 'Key Gold', 'Shield Round',
];
const scenes = ['Downtown', 'Gingerbread House', 'Medieval Land', 'Prototype', 'Space Base'];

fs.mkdirSync(OUT, { recursive: true });
const missing = [];
const take = (name, filter) => {
  const a = catalog.assets.find((x) => x.name.toLowerCase() === name.toLowerCase() && filter(x));
  const src = a && `${LIB}/data/thumbs/v1/${a.id}.webp`;
  if (!a || !fs.existsSync(src)) { missing.push(name); return; }
  fs.copyFileSync(src, path.join(OUT, `${slug(name)}.webp`));
};
for (const n of names) take(n, (x) => x.category !== 'Scenes');
for (const n of scenes) take(n, (x) => x.category === 'Scenes');
console.log('copied', names.length + scenes.length - missing.length, 'missing:', missing.join(', ') || 'none');
