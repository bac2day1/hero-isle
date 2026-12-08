// Every level-up card in one place, with no game or graphics code in it, so the game and the cards page (cards.html) read the very same numbers.
// A draft is 3 cards drawn one after another. Each card's chance = base weight x level modifier for its group x class affinity x a small rank bonus.
export const GROUPS = {
  ability: { name: 'Ability rank-up', color: '#ff9a6a', note: 'Q, E or R climbs a rank: more damage, faster recharge.' },
  ascend: { name: 'Ascend', color: '#ffd34d', note: 'The final form of an ability at rank 5: every cast repeats.' },
  offense: { name: 'Offense', color: '#ff6a6a', note: 'Hit harder, crit more, recharge faster.' },
  defense: { name: 'Defense', color: '#6ab4ff', note: 'Live longer, heal on kills, get back up sooner.' },
  utility: { name: 'Utility', color: '#7dffa0', note: 'Move, collect and revive better.' },
  team: { name: 'Team build', color: '#c9a8ff', note: 'Shared by everyone: towers, building and the Command Post.' },
};

// kind: hero = only you, base = the whole team. w = base weight (how often it comes up compared with the others).
export const PERKS = [
  { id: 'dmg', name: 'Sharpened Steel', icon: '⚔️', kind: 'hero', grp: 'offense', w: 10, desc: 'You hit 12% harder.', max: 5, up: (m) => { m.dmg *= 1.12; } },
  { id: 'crit', name: 'Lucky Strikes', icon: '🍀', kind: 'hero', grp: 'offense', w: 8, desc: '+8% chance to land a critical hit.', max: 4, up: (m) => { m.crit += 0.08; } },
  { id: 'cd', name: 'Quick Hands', icon: '⏱️', kind: 'hero', grp: 'offense', w: 8, desc: 'Your abilities recharge 8% faster.', max: 4, up: (m) => { m.cd *= 0.92; } },
  { id: 'slayer', name: 'Giant Slayer', icon: '🗡️', kind: 'hero', grp: 'offense', w: 5, desc: 'Warlords, mini-bosses and bosses take 25% more damage from you.', max: 3, up: (m) => { m.elite *= 1.25; } },
  { id: 'glass', name: 'Glass Cannon', icon: '💥', kind: 'hero', grp: 'offense', w: 4, desc: 'You hit 30% harder, but take 15% more damage.', max: 2, up: (m) => { m.dmg *= 1.3; m.taken *= 1.15; } },
  { id: 'hp', name: 'Thick Skin', icon: '🛡️', kind: 'hero', grp: 'defense', w: 10, desc: 'You have 18% more health.', max: 5, up: (m) => { m.hp *= 1.18; } },
  { id: 'stone', name: 'Stoneskin', icon: '🪨', kind: 'hero', grp: 'defense', w: 7, desc: 'You take 8% less damage from everything.', max: 3, up: (m) => { m.taken *= 0.92; } },
  { id: 'kh', name: 'Blood Rush', icon: '🩸', kind: 'hero', grp: 'defense', w: 6, desc: 'You heal 2 health per kill.', max: 3, up: (m) => { m.kh += 2; } },
  { id: 'res', name: 'Second Wind', icon: '💨', kind: 'hero', grp: 'defense', w: 4, desc: 'You get back up 25% sooner after falling.', max: 2, up: (m) => { m.respawn *= 0.75; } },
  { id: 'spd', name: 'Light Feet', icon: '👟', kind: 'hero', grp: 'utility', w: 7, desc: 'You run 8% faster.', max: 3, up: (m) => { m.spd *= 1.08; } },
  { id: 'mag', name: 'Gem Magnet', icon: '🧲', kind: 'hero', grp: 'utility', w: 7, desc: 'Gems fly to you from 45% farther away.', max: 3, up: (m) => { m.magnet *= 1.45; } },
  { id: 'rez', name: 'Steady Hands', icon: '✨', kind: 'hero', grp: 'utility', w: 4, desc: 'You bring fallen allies back 40% faster.', max: 2, up: (m) => { m.rez *= 1.4; } },
  // Ability cards: every hero's Q, E and R climb 4 ranks (rank 5 is the cap), then a 5th pick Ascends the ability: each cast repeats once.
  ...[0, 1, 2].flatMap((slot) => [
    { id: 'ab' + slot, kind: 'ability', grp: 'ability', slot, w: 10, max: 4, up: (m) => { m.ab[slot]++; } },
    { id: 'up' + slot, kind: 'ascend', grp: 'ascend', slot, w: 16, max: 1, up: (m) => { m.up[slot] = 1; } },
  ]),
  { id: 'tdmg', name: 'Heavy Bolts', icon: '🔩', kind: 'base', grp: 'team', w: 6, desc: 'Towers hit 20% harder.', max: 5, up: (m) => { m.towerDmg *= 1.2; } },
  { id: 'trate', name: 'Rapid Fire', icon: '🔥', kind: 'base', grp: 'team', w: 6, desc: 'Towers shoot 15% faster.', max: 4, up: (m) => { m.towerRate *= 1.15; } },
  { id: 'trng', name: 'Long Sight', icon: '🔭', kind: 'base', grp: 'team', w: 5, desc: 'Towers reach about one hex farther.', max: 3, up: (m) => { m.towerRange += 1.2; } },
  { id: 'bld', name: 'Busy Hands', icon: '🔨', kind: 'base', grp: 'team', w: 5, desc: 'Everything builds 30% faster.', max: 3, up: (m) => { m.build *= 1.3; } },
  { id: 'post', name: 'Hardened Post', icon: '🏰', kind: 'base', grp: 'team', w: 4, desc: 'Command Post gains 400 health, fully repaired.', max: 3, post: 400, up: () => {} },
];

// The three hero classes. Ability cards are named after each hero's own Q / E / R, and the Ascended form gets its own name.
export const CLASSES = {
  Knight: { color: '#9fd8ff', heroes: ['Knight', 'Paladin', 'Barbarian'], ab: [['Shield Bash', 'Shockwave Bash'], ['Whirlwind', 'Double Whirl'], ['Rally Cry', 'Rally Encore']] },
  Ranger: { color: '#ffd27a', heroes: ['Ranger', 'Marksman', 'Hooded Rogue', 'Ninja'], ab: [['Volley', 'Twin Volley'], ['Roll Back', 'Double Roll'], ['Arrow Storm', 'Twin Storm']] },
  Mage: { color: '#c9a6ff', heroes: ['Mage', 'Witch', 'Necromancer', 'Spark Mage', 'Druid', 'Vampire'], ab: [['Frost Nova', 'Twin Nova'], ['Blink', 'Twin Blink'], ['Meteor', 'Twin Meteor']] },
};
export const ASC = Object.fromEntries(Object.values(CLASSES).flatMap((c) => c.ab));

// Class affinity: a multiplier on a card's weight for that class (1 = neutral). Everyone can still roll everything.
export const AFFINITY = {
  Knight: { hp: 1.8, stone: 1.8, kh: 1.5, res: 1.3, dmg: 1.2, slayer: 1.2, rez: 1.3, tdmg: 0.8 },
  Mage: { cd: 1.8, crit: 1.5, mag: 1.3, glass: 1.5, dmg: 1.2, rez: 1.3 },
  Ranger: { spd: 1.8, crit: 1.5, dmg: 1.3, cd: 1.2, slayer: 1.5, glass: 1.2 },
};

// Level modifiers: every level has a multiplier per group, so the draft changes character as the run goes on.
export const BANDS = [
  { from: 1, to: 3, name: 'Find your weapon', mods: { ability: 1.8, ascend: 0, offense: 1, defense: 1.2, utility: 1, team: 0.5 } },
  { from: 4, to: 6, name: 'Settle in', mods: { ability: 1.4, ascend: 1, offense: 1.1, defense: 1, utility: 1, team: 1.2 } },
  { from: 7, to: 9, name: 'Fortify', mods: { ability: 1, ascend: 1.5, offense: 1, defense: 1.1, utility: 1, team: 1.5 } },
  { from: 10, to: 99, name: 'Endgame', mods: { ability: 0.9, ascend: 2, offense: 1.2, defense: 1, utility: 0.8, team: 1 } },
];
// every 5th level is a power spike: ability and Ascend cards get a boost on top of the band
export const SPIKE = { every: 5, mods: { ability: 1.5, ascend: 1.6 } };
export const RANK_SNOWBALL = 0.1; // an ability that is already ranked up comes up a little more often (+10% per rank)
export const bandOf = (level) => BANDS.find((b) => level >= b.from && level <= b.to) || BANDS[BANDS.length - 1];
export const isSpike = (level) => level > 1 && level % SPIKE.every === 0;

// how many of a card can still be picked
export const remaining = (p, perks, stacks) => (p.kind === 'ascend' ? ((perks['ab' + p.slot] || 0) >= 4 ? 1 : 0) - (perks[p.id] || 0) : p.max - (p.kind === 'base' ? stacks[p.id] || 0 : perks[p.id] || 0));
export const eligibleCards = (perks, stacks, abs) => PERKS.filter((p) => remaining(p, perks, stacks) > 0 && (p.slot === undefined || abs?.[p.slot]));

export const parts = (p, { level = 1, cls = '', perks = {} } = {}) => {
  const b = bandOf(level).mods[p.grp] ?? 1, s = isSpike(level) ? SPIKE.mods[p.grp] ?? 1 : 1, a = AFFINITY[cls]?.[p.id] ?? 1;
  const r = p.kind === 'ability' ? 1 + RANK_SNOWBALL * (perks['ab' + p.slot] || 0) : 1;
  return { base: p.w, band: b, spike: s, affinity: a, rank: r };
};
export const weightOf = (p, ctx) => { const x = parts(p, ctx); return x.base * x.band * x.spike * x.affinity * x.rank; };

// Draw n different cards, one after another, each by its weight. `avoid` (the cards just shown) is only used when there are enough others left.
export const draw = (pool, ctx, n = 3, avoid = []) => {
  let left = pool.filter((p) => weightOf(p, ctx) > 0); const fresh = left.filter((p) => !avoid.includes(p)); if (fresh.length >= n) left = fresh;
  const out = [];
  while (out.length < n && left.length) {
    let r = Math.random() * left.reduce((s, p) => s + weightOf(p, ctx), 0), k = 0;
    for (; k < left.length - 1; k++) { r -= weightOf(left[k], ctx); if (r <= 0) break; }
    out.push(left.splice(k, 1)[0]);
  }
  return out;
};
