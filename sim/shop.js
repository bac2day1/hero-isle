export const MAX_BOTS = 6;
export const BOT_HP = 60;
export const HELPER_FILES = ['Helper_A.glb', 'Engineer.glb', 'Farmer_A.glb', 'Helper_B.glb', 'Farmer_B.glb', 'Robot_One.glb'];
export const botCost = (n) => { const c = { wood: 8 + 4 * n, stone: 4 + 3 * n }; if (n >= 2) c.copper = n - 1; return c; };

export const CRAFTS = [
  { id: 'nova', name: 'Nova Bomb', icon: '💥', color: '#ff9a4a', cost: { gold: 2, iron: 3 }, desc: 'Wipes every normal enemy near you. Warlords and bosses lose a third of their health.' },
  { id: 'well', name: 'Gravity Well', icon: '🌀', color: '#b080ff', cost: { stone: 3, silver: 2 }, desc: 'A 6.5-second whirlpool where you stand: drags enemies together and slows them to a crawl.' },
  { id: 'banner', name: 'War Banner', icon: '🚩', color: '#ff6a6a', cost: { wood: 6, copper: 3 }, desc: 'Plants a banner. The whole team hits 35% harder for 25 seconds.' },
  { id: 'mend', name: 'Mend Pulse', icon: '💚', color: '#7dffa0', cost: { copper: 2, silver: 2 }, desc: 'Heals every hero and repairs the post and every building by 35%.' },
  { id: 'drive', name: 'Overdrive', icon: '⚡', color: '#ffe066', cost: { iron: 3, gold: 1 }, desc: 'Towers shoot twice as fast and heroes recharge 30% faster for 20 seconds.' },
];
