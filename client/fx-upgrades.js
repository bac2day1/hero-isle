// Step 4: the mini-metro layer. Every hero levels with the team and gets its own pick-1-of-3 perk draft each level,
// and the Command Post workshop turns resource combos into one-shot items: Nova Bomb, Gravity Well, War Banner, Mend Pulse, Overdrive.
// Effects take a position, so the multiplayer layer can replay any use on every machine (emit('perk' | 'craft')).
import { THREE, V, rand, onTick, spawn, after, sparks, debris, puff, ring, dome, popText, sfx, explosion, flash, shake, camera, stage, poolTex, hot, lightning, scorch } from './fx-core.js';
import { heroIconSvg } from './fx-heroes.js';
import { RES } from '../sim/world-gen.js';
import { bus } from './fx-bus.js';

export const PERKS = [
  { id: 'dmg',     name: 'Sharpened Steel',   icon: '⚔️', kind: 'hero', rarity: 'common',    desc: 'You hit 20% harder.', max: 5, up: (m) => { m.dmg *= 1.20; } },
  { id: 'hp',      name: 'Thick Skin',        icon: '🛡️', kind: 'hero', rarity: 'common',    desc: 'You have 25% more health.', max: 5, up: (m) => { m.hp *= 1.25; } },
  { id: 'cd',      name: 'Quick Hands',       icon: '⏱️', kind: 'hero', rarity: 'common',    desc: 'Your abilities recharge 12% faster.', max: 4, up: (m) => { m.cd *= 0.88; } },
  { id: 'crit',    name: 'Lucky Strikes',     icon: '🍀', kind: 'hero', rarity: 'common',    desc: '+10% chance to land a critical hit.', max: 4, up: (m) => { m.crit += 0.10; } },
  { id: 'spd',     name: 'Light Feet',        icon: '👟', kind: 'hero', rarity: 'common',    desc: 'You run 8% faster.', max: 3, up: (m) => { m.spd *= 1.08; } },
  { id: 'mag',     name: 'Gem Magnet',        icon: '🧲', kind: 'hero', rarity: 'common',    desc: 'Gems fly to you from 45% farther away.', max: 3, up: (m) => { m.magnet *= 1.45; } },
  { id: 'kh',      name: 'Blood Rush',        icon: '🩸', kind: 'hero', rarity: 'common',    desc: 'You heal 2 health per kill.', max: 3, up: (m) => { m.kh += 2; } },
  { id: 'res',     name: 'Second Wind',       icon: '💨', kind: 'hero', rarity: 'common',    desc: 'You get back up 25% sooner after falling.', max: 2, up: (m) => { m.respawn *= 0.75; } },
  { id: 'glass',   name: 'Glass Cannon',      icon: '💥', kind: 'hero', rarity: 'rare',      desc: 'You hit 30% harder, but take 15% more damage.', max: 2, up: (m) => { m.dmg *= 1.3; m.taken *= 1.15; } },
  { id: 'slayer',  name: 'Giant Slayer',      icon: '🗡️', kind: 'hero', rarity: 'rare',      desc: 'Warlords, mini-bosses and bosses take 25% more damage from you.', max: 3, up: (m) => { m.elite *= 1.25; } },
  { id: 'stone',   name: 'Stoneskin',         icon: '🪨', kind: 'hero', rarity: 'common',    desc: 'You take 8% less damage from everything.', max: 3, up: (m) => { m.taken *= 0.92; } },
  { id: 'rez',     name: 'Steady Hands',      icon: '✨', kind: 'hero', rarity: 'common',    desc: 'You bring fallen allies back 40% faster.', max: 2, up: (m) => { m.rez *= 1.4; } },
  // Specialized Rare & Legendary hero build paths (adds exciting luck, role specialization & replayability)
  { id: 'exec',    name: 'Executioner',       icon: '🪓', kind: 'hero', rarity: 'rare',      desc: 'Rare · +15% all damage & +25% bonus damage to elites/bosses.', max: 2, up: (m) => { m.dmg *= 1.15; m.elite *= 1.25; } },
  { id: 'vamp',    name: 'Vampiric Pact',     icon: '🦇', kind: 'hero', rarity: 'rare',      desc: 'Rare · Heal +5 HP per kill and gain +12% max health.', max: 2, up: (m) => { m.kh += 5; m.hp *= 1.12; } },
  { id: 'aegis',   name: 'Aegis Guard',       icon: '🛡️', kind: 'hero', rarity: 'rare',      desc: 'Rare · Take 14% less damage from everything & gain +20% max HP.', max: 2, up: (m) => { m.taken *= 0.86; m.hp *= 1.20; } },
  { id: 'hoard',   name: 'Gem Seeker',        icon: '💎', kind: 'hero', rarity: 'rare',      desc: 'Rare · +85% XP gem magnet range & +10% movement speed.', max: 2, up: (m) => { m.magnet *= 1.85; m.spd *= 1.10; } },
  { id: 'ward',    name: 'Battle Medic',      icon: '💚', kind: 'hero', rarity: 'rare',      desc: 'Rare · Revive fallen teammates 75% faster & gain +15% max HP.', max: 2, up: (m) => { m.rez *= 1.75; m.hp *= 1.15; } },
  { id: 'titan',   name: 'Titan Breaker',     icon: '👑', kind: 'hero', rarity: 'legendary', desc: 'Legendary · +45% Raid Boss & Mini-Boss damage + 12% crit chance!', max: 1, up: (m) => { m.elite *= 1.45; m.crit += 0.12; } },
  { id: 'frenzy',  name: 'Arcane Haste',      icon: '⚡', kind: 'hero', rarity: 'legendary', desc: 'Legendary · Abilities recharge 22% faster & +12% move speed!', max: 1, up: (m) => { m.cd *= 0.78; m.spd *= 1.12; } },
  // Ability perks: every hero's Q, E and R climb 4 ranks (rank 5 is the cap), then a 5th pick Ascends the ability: each cast repeats once.
  ...[0, 1, 2].flatMap((slot) => [
    { id: 'ab' + slot, kind: 'ability', slot, max: 4, up: (m) => { m.ab[slot]++; } },
    { id: 'up' + slot, kind: 'ascend', slot, max: 1, up: (m) => { m.up[slot] = 1; } },
  ]),
  { id: 'tdmg',    name: 'Heavy Bolts',       icon: '🔩', kind: 'base', rarity: 'common',    desc: 'Towers hit 20% harder.', max: 5, up: (m) => { m.towerDmg *= 1.2; } },
  { id: 'trate',   name: 'Rapid Fire',        icon: '🔥', kind: 'base', rarity: 'common',    desc: 'Towers shoot 15% faster.', max: 4, up: (m) => { m.towerRate *= 1.15; } },
  { id: 'trng',    name: 'Long Sight',        icon: '🔭', kind: 'base', rarity: 'common',    desc: 'Towers reach about one hex farther.', max: 3, up: (m) => { m.towerRange += 1.2; } },
  { id: 'bld',     name: 'Busy Hands',        icon: '🔨', kind: 'base', rarity: 'common',    desc: 'Everything builds 30% faster.', max: 3, up: (m) => { m.build *= 1.3; } },
  { id: 'post',    name: 'Hardened Post',     icon: '🏰', kind: 'base', rarity: 'rare',      desc: 'Command Post gains 500 health, fully repaired.', max: 3, post: 500, up: () => {} },
  { id: 'bastion', name: 'Citadel Architect', icon: '🏯', kind: 'base', rarity: 'legendary', desc: 'Legendary · All towers +25% damage, +15% fire rate & +35% build speed!', max: 2, up: (m) => { m.towerDmg *= 1.25; m.towerRate *= 1.15; m.build *= 1.35; } },
];

export const CRAFTS = [
  { id: 'nova', name: 'Nova Bomb', icon: '💥', color: '#ff9a4a', cost: { gold: 2, iron: 3 }, desc: 'Wipes every normal enemy near you. Warlords and bosses lose a third of their health.' },
  { id: 'well', name: 'Gravity Well', icon: '🌀', color: '#b080ff', cost: { stone: 3, silver: 2 }, desc: 'A 14-second whirlpool where you stand: drags enemies together and slows them to a crawl.' },
  { id: 'banner', name: 'War Banner', icon: '🚩', color: '#ff6a6a', cost: { wood: 6, copper: 3 }, desc: 'Plants a banner. The whole team hits 35% harder for 25 seconds.' },
  { id: 'mend', name: 'Mend Pulse', icon: '💚', color: '#7dffa0', cost: { copper: 2, silver: 2 }, desc: 'Heals every hero and repairs the post and every building by 35%.' },
  { id: 'drive', name: 'Overdrive', icon: '⚡', color: '#ffe066', cost: { iron: 3, gold: 1 }, desc: 'Towers shoot twice as fast and heroes recharge 30% faster for 20 seconds.' },
];
const HOTKEYS = ['Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'], KEYNAME = ['6', '7', '8', '9', '0'];

export const initUpgrades = (cx) => {
  const { things, toast, ui, css, combat, econ, build, iconSvg, getLeader, active, tileAt, gY } = cx;
  const C = () => combat(), EC = () => econ(), BD = () => build();
  const U = { stacks: {}, pending: 0, offer: null, t: 0, level: 0, rerolled: 0, inv: {}, shopOpen: false, teamOpen: false, fresh: 0, seq: 0, fx: [] };
  const guest = () => bus.online && !bus.host;
  const syncInv = () => bus.tell('inv', { ...U.inv }, true, 'inv');
  const listeners = [], emit = (type, d) => { for (const f of listeners) f(type, d); };
  const gy = (x, z) => gY(tileAt(x, z), x, z);

  css.textContent += `
  .up-draft{display:none !important}
  .up-pktab{background:rgba(12,18,30,.9);border:1px solid #ff9a6a;color:#ffb48a;cursor:pointer;display:none}
  .up-pktab.has-pts{border-color:#ffd34d;color:#ffd34d;box-shadow:0 0 10px rgba(255,211,77,.35)}
  .up-team{width:334px;padding:10px;display:none;flex-direction:column;gap:8px;font:600 11.5px system-ui,sans-serif;color:#e8eefc}
  .up-team h4{margin:0;font:900 12px system-ui,sans-serif;letter-spacing:.06em;color:#ffd34d;display:flex;justify-content:space-between;align-items:center}.up-team h4 span{opacity:.7;font-weight:700;cursor:pointer}
  .up-pickhdr{display:flex;justify-content:space-between;align-items:center;gap:6px;font:800 11px system-ui;color:#7dffa0}
  .up-pickhdr div{display:flex;gap:4px}
  .up-pickhdr button{padding:3px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.07);color:#eef4ff;font:800 10px system-ui;cursor:pointer}
  .up-pickhdr button:hover{border-color:#ffd34d}.up-pickhdr button[disabled]{opacity:.35;cursor:default}
  .up-dlist{display:flex;flex-direction:column;gap:6px}
  .up-card{padding:8px 10px;border-radius:11px;background:rgba(18,26,44,.94);border:1.5px solid var(--c,#7dffa0);cursor:pointer;display:grid;grid-template-columns:34px 1fr auto;gap:2px 9px;align-items:center;color:#e8eefc;transition:transform .1s,background .12s}
  .up-card:hover{transform:translateX(-2px);background:rgba(30,44,72,.98)}
  .up-card.asc{background:linear-gradient(135deg,rgba(70,52,10,.95),rgba(18,24,40,.96));box-shadow:0 0 14px rgba(255,211,77,.28)}
  .up-card .ic{grid-row:1/3;font-size:22px;line-height:1;text-align:center}
  .up-card .kb{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:7px;background:var(--c);color:#10141f;font:900 14px system-ui}
  .up-card b{font:800 12.5px system-ui;color:var(--c)}
  .up-card span{grid-column:2/4;font:600 11px/1.3 system-ui;color:#cfdcf4}
  .up-card kbd{grid-row:1;grid-column:3;background:#ffd34d;color:#241a00;border-radius:5px;padding:1px 6px;font:900 10px ui-monospace,monospace}
  .up-card u{grid-column:2/4;text-decoration:none;font:800 9.5px system-ui;opacity:.7;letter-spacing:.05em}
  .up-sec{padding:7px 9px;border-radius:10px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.09);display:flex;flex-direction:column;gap:5px}
  .up-sec h5{margin:0;font:900 10px system-ui;letter-spacing:.07em;color:#8fa3c7;text-transform:uppercase}
  .up-abs{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
  .up-ab{padding:5px 6px;border-radius:8px;background:rgba(12,18,32,.8);border:1px solid color-mix(in srgb,var(--c) 45%,transparent);text-align:center}
  .up-ab b{display:block;font:800 10.5px system-ui;color:var(--c);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .up-ab i{font-style:normal;font:800 10px ui-monospace,monospace;color:#ffd34d}
  .up-pk{display:flex;flex-wrap:wrap;gap:4px}.up-pk span{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);border-radius:7px;padding:2px 7px;font:700 10.5px system-ui,sans-serif;color:#e8f0ff}.up-pk span.base{border-color:rgba(106,180,255,.5);color:#bfe0ff}.up-pk em{opacity:.55;font-style:normal;font-size:11px}
  /* Gadgets Quickbar (6-0) sits cleanly TO THE RIGHT of the Hero QER Ability Bar — zero overlap! */
  .up-hot{left:calc(50% + 196px);bottom:34px;transform:none;display:none;gap:6px;pointer-events:auto;z-index:4;padding:14px 8px 6px;border-radius:12px;background:rgba(10,16,28,.82);border:1px solid rgba(201,168,255,.28)}
  .up-hot::before{content:"GADGETS · 6–0";position:absolute;left:8px;top:3px;font:800 8.5px system-ui;letter-spacing:.08em;color:#c9a8ff;opacity:.85}
  .up-slot{width:34px;height:34px;border-radius:8px;background:rgba(12,18,30,.92);border:1.5px solid var(--c);display:flex;align-items:center;justify-content:center;font-size:17px;position:relative;cursor:pointer;opacity:.38;transition:transform .1s}
  .up-slot.has{opacity:1;box-shadow:0 0 8px var(--c)}.up-slot.has:hover{transform:translateY(-2px)}
  .up-slot kbd{position:absolute;left:-3px;top:-6px;background:#ffd34d;color:#241a00;border-radius:4px;padding:0 3.5px;font:800 8.5px ui-monospace,monospace}
  .up-slot em{position:absolute;right:-4px;bottom:-5px;font:800 9.5px system-ui,sans-serif;background:var(--c);color:#10141f;border-radius:7px;padding:0 4.5px;font-style:normal}
  .up-tab{background:rgba(12,18,30,.9);border:1px solid #b080ff;color:#c9a8ff;cursor:pointer;display:none}
  .up-shop{width:296px;padding:9px;display:none;flex-direction:column;gap:6px}
  .up-shop h4{margin:0 2px;font:900 12px system-ui,sans-serif;letter-spacing:.06em;color:#c9a8ff;display:flex;justify-content:space-between;align-items:center}.up-shop h4 span{opacity:.65;font-weight:700;cursor:pointer}
  .up-shop .sub{margin:0 2px 2px;font:600 10.5px/1.3 system-ui;color:#9eb0d0}
  .up-craft{display:grid;grid-template-columns:28px 1fr auto;gap:1px 8px;align-items:center;padding:6px 8px;border-radius:10px;background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.08);font:600 10.8px/1.3 system-ui,sans-serif;color:#dfe6f6}
  .up-craft .ic{grid-row:1/3;font-size:20px;text-align:center}.up-craft b{font-size:12px;color:var(--c)}.up-craft p{grid-column:2/4;margin:2px 0 0;opacity:.75}
  .up-craft .cost{display:flex;gap:7px;flex-wrap:wrap;font:700 10.5px system-ui,sans-serif}.up-craft .cost .lack{color:#ff8a7a}
  .up-craft button{grid-row:1/3;grid-column:3;background:var(--c);color:#10141f;border:0;border-radius:8px;padding:5px 9px;font:900 10.5px system-ui,sans-serif;cursor:pointer}.up-craft button[disabled]{opacity:.35;cursor:default}`;
  const el = (cls, parent = ui) => { const d = document.createElement('div'); d.className = 'wx ' + cls; parent.appendChild(d); return d; };
  const draftEl = el('up-draft'), pkTab = el('up-pktab', cx.tray || ui), teamEl = el('hi-drawer up-team'), hotEl = el('up-hot'), tabEl = el('up-tab', cx.tray || ui), shopEl = el('hi-drawer up-shop');
  pkTab.title = 'Hero Perks (P) — spend level-up points & view your build';
  tabEl.title = 'Battle Gadgets (V) — craft 1-shot battlefield tools for keys 6–0';
  tabEl.innerHTML = '<span class="dk-i">⚗️</span><span class="dk-k">V</span>';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------------------------------------------------------- perk draft
  // Every hero drafts for itself: a human picks from 3 cards on their own screen, AI heroes pick by themselves (leaning on their class).
  // Hero perks are counted per hero; base perks (towers, building, the post) share one team count.
  const me = () => C()?.perkHero?.(C().my);
  const own = (p) => p.kind !== 'base';
  const left = (perks, p) => (p.kind === 'ascend' ? ((perks['ab' + p.slot] || 0) >= 4 ? 1 : 0) - (perks[p.id] || 0) : p.max - (own(p) ? perks[p.id] || 0 : U.stacks[p.id] || 0));
  const eligible = (st) => PERKS.filter((p) => left(st.perks, p) > 0 && (p.slot === undefined || st.abs?.[p.slot]));
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
  // What a card shows. Ability cards are named after the hero's own Q / E / R; the Ascended form repeats every cast at 80% power.
  const NODMG = ['Blink', 'Roll Back'], GOLD = '#ffd34d';
  const ASC = { Volley: 'Twin Volley', 'Roll Back': 'Double Roll', 'Arrow Storm': 'Twin Storm', 'Shield Bash': 'Shockwave Bash', Whirlwind: 'Double Whirl', 'Rally Cry': 'Rally Encore', 'Frost Nova': 'Twin Nova', Blink: 'Twin Blink', Meteor: 'Twin Meteor' };
  const rankOf = (perks, slot) => 1 + (perks['ab' + slot] || 0);
  const view = (p, st) => {
    if (p.slot === undefined) {
      const rarCol = p.rarity === 'legendary' ? GOLD : p.rarity === 'rare' ? '#62d4ff' : kindColor(p.kind);
      const rarTag = p.rarity === 'legendary' ? '👑 LEGENDARY · ' : p.rarity === 'rare' ? '★ RARE · ' : '';
      return { name: p.name, icon: p.icon, desc: p.desc, color: rarCol, asc: p.rarity === 'legendary', tag: `${rarTag}${p.kind === 'hero' ? `HERO LV ${(st?.perks[p.id] || 0) + 1}/${p.max}` : `TEAM LV ${(U.stacks[p.id] || 0) + 1}/${p.max}`}`, chip: p.icon + ((st?.perks[p.id] || U.stacks[p.id] || 0) > 1 ? ' ×' + (st?.perks[p.id] || U.stacks[p.id]) : '') };
    }
    const a = st?.abs?.[p.slot] || { name: 'Ability', key: 'QER'[p.slot], color: '#ff9a6a' }, r = rankOf(st?.perks || {}, p.slot);
    if (p.kind === 'ascend') return { name: '★ ' + (ASC[a.name] || 'Twin ' + a.name), icon: `<span class="kb">${a.key}</span>`, desc: `ASCENDED FORM of ${a.name}: every cast repeats 0.8 seconds later at 80% power.`, color: GOLD, tag: '★ ASCEND · FINAL FORM', chip: `★${a.key}`, asc: true, cur: '★ ' + (ASC[a.name] || 'Twin ' + a.name) };
    const nd = NODMG.includes(a.name), extra = a.name === 'Rally Cry' ? '+15% heal, +0.8s of bonus damage' : nd ? '' : '+18% damage';
    return { name: `${a.name} · Rank ${r + 1}`, icon: `<span class="kb">${a.key}</span>`, desc: `${[extra, '6% faster recharge'].filter(Boolean).join(' and ')}.`, color: a.color, tag: `${a.key} ABILITY · RANK ${r} → ${r + 1}${r + 1 >= 5 ? ' (MAX)' : ''}`, chip: `${a.key}·R${r}`, pips: [r + 1, 5], cur: `${a.name} · Rank ${r}` };
  };
  // Each draft is built from three slots: an ability card (always the Ascend card once it is unlocked), a card about your hero, and a wildcard.
  const roll = (st) => {
    const pool = eligible(st), of = (k) => pool.filter((p) => p.kind === k), out = [], add = (p) => { if (p && !out.includes(p)) out.push(p); };
    const asc = of('ascend'), ab = of('ability'), hero = of('hero'), base = of('base');
    add(asc.length ? pickOne(asc) : pickOne(ab)); add(pickOne(hero));
    const r = Math.random(), more = ab.filter((p) => !out.includes(p)), basePool = base.filter((p) => !out.includes(p));
    add(r < 0.45 && more.length ? pickOne(more) : r < 0.7 && basePool.length ? pickOne(basePool) : pickOne(hero.filter((p) => !out.includes(p))));
    for (let k = 0; out.length < 3 && k < 12; k++) add(pickOne(pool));
    return shuffle(out);
  };
  const BIAS = { Knight: { hp: 3, dmg: 2, kh: 2, res: 1.5, tdmg: 0.5, stone: 3, slayer: 1.5, rez: 1.5 }, Mage: { cd: 3, crit: 2, dmg: 1.5, mag: 1.5, glass: 2, rez: 1.5 }, Ranger: { spd: 3, crit: 2, dmg: 2, cd: 1.2, slayer: 2, glass: 1.5 } };
  // AI heroes lean on their class, invest in base tower/build perks early, and love finishing ability ascensions.
  const aiPick = (st) => {
    const pool = eligible(st), hasBase = !!EC()?.post?.built, baseCount = (U.stacks.tdmg || 0) + (U.stacks.trate || 0) + (U.stacks.bld || 0);
    const w = (p) => {
      let wt = p.kind === 'ascend' ? 14 : p.kind === 'ability' ? 3 + rankOf(st.perks, p.slot) * 2.2 : own(p) ? 4 : (hasBase && baseCount < 4 && (p.id === 'tdmg' || p.id === 'trate' || p.id === 'bld' || p.id === 'post') ? 3.5 : 1.2);
      return wt * (BIAS[st.cls]?.[p.id] || 1);
    };
    let r = Math.random() * pool.reduce((s, p) => s + w(p), 0);
    for (const p of pool) { r -= w(p); if (r <= 0) return p; }
    return pool[0];
  };
  const kindColor = (k) => (k === 'base' ? '#6ab4ff' : '#ff9a6a');
  const rerollsLeft = () => 2 + Math.floor(U.level / 5) - U.rerolled;
  const showDraft = () => { if (U.teamOpen) renderTeam(true); };
  const reroll = () => { const st = me(); if (!U.offer || !st || rerollsLeft() <= 0) return; U.rerolled++; U.offer = roll(st); renderTeam(true); };
  const nextOffer = () => {
    const st = me();
    if (U.pending > 0 && st && eligible(st).length) { U.offer = roll(st); } else { U.offer = null; U.pending = 0; }
    showDraft();
  };
  const autoPickAll = () => {
    const st = me(), c = C(); if (!st || !c) return;
    while (U.pending > 0 && eligible(st).length) {
      const p = aiPick(st); if (!p) break;
      if (guest()) { if (!apply(p.id, c.my)) break; bus.ask('pick', { id: p.id }); }
      else if (!choose(p.id, c.my)) break;
      U.pending--;
    }
    U.offer = null; renderTeam(true);
  };
  // Give hero n a perk. Hero perks change only that hero; base perks change the team. Returns false if the hero already has it maxed.
  const apply = (id, n, quiet) => {
    const p = PERKS.find((x) => x.id === id), c = C(), st = c?.perkHero?.(n); if (!p || !st || left(st.perks, p) <= 0) return false;
    st.perks[id] = (st.perks[id] || 0) + 1;
    if (own(p)) p.up(st.pm); else { U.stacks[id] = (U.stacks[id] || 0) + 1; p.up(c.mods); c.mods.stack = U.stacks; if (p.post) EC()?.upgradePost(p.post); }
    c.reapply(); renderTeam(true);
    if (n === c.my) {
      if (!quiet) { const l = getLeader(), v = view(p, st), col = p.kind === 'ascend' ? 0xffd34d : own(p) ? 0xffa070 : 0x70b8ff; ring(V(l.x, gy(l.x, l.z) + 0.1, l.z), { r: p.kind === 'ascend' ? 4.6 : 3.4, color: col, life: 0.7, mult: 3 }); sparks(V(l.x, gy(l.x, l.z) + 0.9, l.z), { n: p.kind === 'ascend' ? 50 : 24, speed: 5, color: col, mult: 6 }); sfx.chime?.(); toast(`${p.kind === 'ability' || p.kind === 'ascend' ? '' : p.icon + ' '}<b>${v.name}</b> · ${v.desc}`, v.color); }
    } else U.fresh++;
    return true;
  };
  // Online: a guest applies its own pick at once (so it feels instant) and tells the host, which tells everyone else.
  const choose = (id, n) => {
    if (!apply(id, n)) return false;
    emit('perk', { id, n }); bus.tell('perk', { id, n }, true, 'perk' + (++U.seq)); return true;
  };
  const pick = (i) => {
    const o = U.offer; if (!o || !o[i]) return; const c = C();
    if (guest()) { if (!apply(o[i].id, c.my)) return; bus.ask('pick', { id: o[i].id }); } else if (!choose(o[i].id, c.my)) return;
    U.pending--; nextOffer();
  };
  bus.on('ask:pick', (d, from) => {
    if (!d || typeof d !== 'object' || typeof d.id !== 'string') return;
    const st = C()?.perkHero?.(from);
    if (!st || owed(st, U.level) <= 0) return;
    if (PERKS.some((p) => p.id === d.id)) choose(d.id, from);
  });
  bus.on('perk', (d) => { if (guest() && d.n === C()?.my && !bus.replay) return; apply(d.id, d.n, bus.replay); });
  // every hero that has fewer picks than levels gained catches up (also covers late joiners and a new host's AI heroes)
  const owed = (st, lvl) => Math.max(0, lvl - 1 - Object.values(st.perks).reduce((s, v) => s + v, 0));
  const aiCatchUp = () => {
    if (guest() || !C()) return;
    for (const h of C().perkHeroes()) { if (!h.ai) continue; for (let k = owed(h, U.level); k > 0; k--) { const p = aiPick(h); if (!p) break; choose(p.id, h.n); } }
  };
  bus.on('promote', () => { for (const h of C().perkHeroes()) { Object.assign(h.pm, C().hm()); for (const p of PERKS) if (own(p)) for (let k = h.perks[p.id] || 0; k > 0; k--) p.up(h.pm); } C().reapply(); aiCatchUp(); });

  // ---------------------------------------------------------------- Simplified Perks Drawer (Choice + Clean Build Summary)
  let teamKey = '';
  const renderTeam = (force) => {
    if (!U.teamOpen) return;
    const c = C(); if (!c?.perkHeroes) return; const st = me();
    const key = `${U.pending}|${U.rerolled}|${(U.offer || []).map((p) => p.id).join(',')}|${JSON.stringify(st?.perks || {})}|${JSON.stringify(U.stacks)}`;
    if (!force && key === teamKey) return; teamKey = key;

    let draftHtml = '';
    if (U.offer && U.pending > 0 && st) {
      const cards = U.offer.map((p, i) => {
        const v = view(p, st);
        return `<div class="up-card${v.asc ? ' asc' : ''}" data-i="${i}" style="--c:${v.color}"><div class="ic">${v.icon}</div><b>${v.name}</b><kbd>${i + 1}</kbd><span>${v.desc}</span><u>${v.tag}</u></div>`;
      }).join('');
      draftHtml = `<div class="up-pickhdr"><span>✨ ${U.pending} POINT${U.pending > 1 ? 'S' : ''} TO SPEND · PICK 1 OF 3</span><div><button type="button" data-rr="1" ${rerollsLeft() > 0 ? '' : 'disabled'}>🎲 Reroll (${Math.max(0, rerollsLeft())})</button><button type="button" data-auto="1" title="Auto-pick best perks for remaining points">⚡ Auto${U.pending > 1 ? ' All' : ''}</button></div></div><div class="up-dlist">${cards}</div>`;
    }

    const abPills = (st?.abs || []).slice(0, 3).map((a, slot) => {
      const r = rankOf(st?.perks || {}, slot), asc = !!(st?.perks?.['up' + slot]);
      return `<div class="up-ab" style="--c:${asc ? '#ffd34d' : (a.color || '#9fd8ff')}"><b>${a.key} · ${esc(a.name)}</b><i>${asc ? '★ ASCENDED' : `Rank ${r}/5`}</i></div>`;
    }).join('');

    const myStats = st ? PERKS.filter((p) => p.kind === 'hero' && st.perks[p.id]).map((p) => {
      const n = st.perks[p.id];
      return `<span title="${esc(p.desc)}">${p.icon} ${esc(p.name)}${n > 1 ? ' ×' + n : ''}</span>`;
    }).join('') : '';

    const teamBase = PERKS.filter((p) => p.kind === 'base' && U.stacks[p.id]).map((p) => {
      const n = U.stacks[p.id];
      return `<span class="base" title="${esc(p.desc)}">${p.icon} ${esc(p.name)}${n > 1 ? ' ×' + n : ''}</span>`;
    }).join('');

    teamEl.innerHTML = `<h4>⭐ HERO PERKS · ${esc((st?.name || 'Hero').replace(/ · AI$/, ''))} <span data-x="1">P · Esc ✕</span></h4>
      ${draftHtml}
      <div class="up-sec"><h5>Ability Ranks</h5><div class="up-abs">${abPills || '<em>Loading…</em>'}</div></div>
      <div class="up-sec"><h5>Your Hero Perks</h5><div class="up-pk">${myStats || '<em>Level up to draft perks!</em>'}</div></div>
      <div class="up-sec"><h5>Team Castle Perks</h5><div class="up-pk">${teamBase || '<em>None yet</em>'}</div></div>`;

    teamEl.querySelector('[data-x]')?.addEventListener('click', (e) => { e.stopPropagation(); setTeam(false); });
    teamEl.querySelector('[data-rr]')?.addEventListener('click', (e) => { e.stopPropagation(); reroll(); });
    teamEl.querySelector('[data-auto]')?.addEventListener('click', (e) => { e.stopPropagation(); autoPickAll(); });
    teamEl.querySelectorAll('.up-card').forEach((card) => { card.onclick = (e) => { e.stopPropagation(); pick(+card.dataset.i); }; });
  };
  const setTeam = (v) => {
    if (v) window.__closeDrawers?.('perks');
    U.teamOpen = !!v;
    teamEl.style.display = U.teamOpen ? 'flex' : 'none';
    pkTab.classList.toggle('open', U.teamOpen);
    if (U.teamOpen) {
      U.fresh = 0;
      if (U.pending > 0 && !U.offer) nextOffer();
      renderTeam(true);
    }
  };
  pkTab.onclick = (e) => { e.stopPropagation(); setTeam(!U.teamOpen); };

  // ---------------------------------------------------------------- crafted items
  const heroes = () => (C()?.players || []).filter((P) => !P.H.dead).map((P) => (P.host ? getLeader() : P.ent)).filter(Boolean);
  const mobsNear = (x, z, r) => (C()?.mobs() || []).filter((m) => m.state !== 'dead' && m.state !== 'spawn' && Math.hypot(m.x - x, m.z - z) <= r);
  const built = () => (BD()?.list() || []).filter((S) => S.built && !S.dead);
  const EFX = {
    nova(x, z) {
      const y = gy(x, z), c = V(x, y + 0.6, z);
      flash(c, { color: 0xffe0a0, k: 140, life: 0.6, dist: 22 }); dome(c, { r: 17, color: 0xffb060, life: 0.7, mult: 3 }); ring(V(x, y + 0.1, z), { r: 18, color: 0xffd08a, life: 0.9, mult: 3 });
      after(0.12, () => ring(V(x, y + 0.1, z), { r: 12, color: 0xff8a40, life: 0.7, mult: 3 })); explosion(c, 1.6, { color: 0xff9a3a }); shake(0.9); sfx.boom?.(1);
      if (!guest()) for (const m of mobsNear(x, z, 17)) after(Math.hypot(m.x - x, m.z - z) / 30, () => { if (m.state !== 'dead') C()?.towerHit(m, m.d.elite ? m.hp * 0.34 : 99999, { quiet: true }); });
    },
    well(x, z) {
      // Real FX Lab 3D Gravity Well Tornado (matches fx-moments.js):
      // Glowing rune stone core + swirling dust/arcane funnel + 64 tumbling 3D rocks (light pebbles lift high, heavy rocks orbit low) + funnel lightning + outward burst!
      const y = gy(x, z), R = 6.0, FH = 5.4, DUR = 13.2;
      const funnelR = (h) => 0.45 + h * 0.62;
      const root = new THREE.Group(); root.position.set(x, y, z); things.add(root);

      // Glowing floating rune stone at tornado core + ground crater scorch
      const stone = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.24, 1),
        new THREE.MeshStandardMaterial({ color: 0x3a1a6a, emissive: 0xb070ff, emissiveIntensity: 2.2, roughness: 0.35 })
      );
      stone.position.y = 0.65; root.add(stone);
      scorch(V(x, y, z), 2.4, DUR + 2);
      flash(V(x, y + 0.9, z), { color: 0xa050ff, k: 14, life: 0.45, dist: 10 });
      shake(0.28); sfx.boom?.({ x, z }); sfx.charm?.({ x, z });
      for (let i = 0; i < 8; i++) {
        const a = rand(0, 6.283), r0 = rand(0.5, 2.8);
        puff(V(x + Math.cos(a) * r0, y + 0.2, z + Math.sin(a) * r0), { size: 1.1, grow: 1.8, life: 1.1, color: 0x7a6e88, rise: 1.5, drift: 0.6, a0: 0.35 });
      }

      // Swirling dust & glowing arcane funnel particles
      const mkPts = (n, tint, blending, k) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        geo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(n), 1));
        geo.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(n), 1));
        const mat = new THREE.ShaderMaterial({
          uniforms: { uTex: { value: poolTex }, uC: { value: new THREE.Color(tint) }, uK: { value: k }, uPx: { value: 600 } },
          vertexShader: 'attribute float aA; attribute float aS; varying float vA; uniform float uPx; void main(){ vA=aA; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=aS*uPx/max(0.1,-mv.z); gl_Position=projectionMatrix*mv; }',
          fragmentShader: 'uniform sampler2D uTex; uniform vec3 uC; uniform float uK; varying float vA; void main(){ float a=texture2D(uTex,gl_PointCoord).a*vA*uK; gl_FragColor=vec4(uC,a); }',
          transparent: true, depthWrite: false, blending, toneMapped: false,
        });
        const p = new THREE.Points(geo, mat); p.frustumCulled = false; root.add(p);
        const st = { p, geo, mat, n, h: new Float32Array(n), a: new Float32Array(n), j: new Float32Array(n), v: new Float32Array(n), s: new Float32Array(n) };
        for (let i = 0; i < n; i++) { st.h[i] = rand(0, FH); st.a[i] = rand(0, 6.3); st.j[i] = rand(0.55, 1.2); st.v[i] = rand(0.7, 1.6); st.s[i] = rand(0.6, 1.5); }
        return st;
      };
      const dust = mkPts(140, 0x6a5f78, THREE.NormalBlending, 0.24);
      const glow = mkPts(85, hot(0xb070ff, 1.6), THREE.AdditiveBlending, 0.9);
      const stepPts = (L, dt, open, size, speed) => {
        const pos = L.geo.attributes.position, aA = L.geo.attributes.aA, aS = L.geo.attributes.aS;
        for (let i = 0; i < L.n; i++) {
          L.h[i] += dt * L.v[i] * speed * (0.4 + open); if (L.h[i] > FH) { L.h[i] = 0; L.j[i] = rand(0.55, 1.2); }
          const h = L.h[i], r = funnelR(h) * L.j[i] + (1 - Math.min(1, h / 1.1)) * 1.4 * open;
          L.a[i] += dt * (2.2 + 7 / (r + 0.5));
          pos.setXYZ(i, Math.cos(L.a[i]) * r, h, Math.sin(L.a[i]) * r);
          aA.setX(i, Math.sin(Math.PI * Math.min(1, h / FH)) * open);
          aS.setX(i, size * L.s[i] * (0.6 + h * 0.18));
        }
        pos.needsUpdate = aA.needsUpdate = aS.needsUpdate = true;
        L.mat.uniforms.uPx.value = (stage?.clientHeight || 800) * (window.devicePixelRatio || 1) * 0.5 / Math.tan(camera.fov * Math.PI / 360);
      };

      // 64 physical 3D tumbling rocks/pebbles orbiting the tornado (light pebbles lift high, heavy rocks stay low)
      const NB = 64, bitGeo = new THREE.BoxGeometry(0.15, 0.08, 0.12), bitMat = new THREE.MeshStandardMaterial({ color: 0x9a907a, roughness: 0.9 });
      const bits = new THREE.InstancedMesh(bitGeo, bitMat, NB); bits.frustumCulled = false; root.add(bits);
      const ang = new Float32Array(NB), rad0 = new Float32Array(NB), hgt = new Float32Array(NB), spd = new Float32Array(NB), mass = new Float32Array(NB), rr = new Float32Array(NB);
      for (let i = 0; i < NB; i++) { ang[i] = rand(0, 6.3); rad0[i] = rr[i] = rand(0.9, 4.2); spd[i] = rand(0.8, 1.4); mass[i] = Math.pow(Math.random(), 1.4); }
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e0 = new THREE.Euler(), sc = V(1, 1, 1), pp = V();
      const sm = (k) => k * k * (3 - 2 * k), cl = (v) => Math.max(0, Math.min(1, v));

      let t = 0, released = false, burstT = 0; const fx = { dead: false };
      spawn({ update(dt) {
        t += dt;
        const open = released ? Math.max(0, 1 - burstT / 0.8) : Math.min(1, t / 1.1);
        stepPts(dust, dt, open, 1.2, 1.1);
        stepPts(glow, dt, open, 0.12, 1.8);
        if (!released) {
          stone.rotation.x += dt * 4.5; stone.rotation.y += dt * 6.2;
          stone.position.y = 0.65 + Math.sin(t * 5) * 0.22;
          const inward = sm(cl(t / 2.6));
          for (let i = 0; i < NB; i++) {
            const L = sm(cl((t - 0.15 - mass[i] * 1.8) / 1.4));
            const h = L * (FH * 0.9 - mass[i] * 2.2) + 0.1;
            const rBase = rad0[i] + (0.75 - rad0[i]) * inward;
            rr[i] = rBase + (funnelR(h) * (0.75 + mass[i] * 0.3) - rBase) * L;
            ang[i] += dt * spd[i] * (2 + 5 / (rr[i] + 0.5)) * (0.6 + 0.8 * L);
            hgt[i] = h;
          }
          // Crackling violet funnel lightning
          if (open > 0.3 && Math.random() < dt * 8 * open) {
            const h1 = rand(0.5, 4.0), h2 = h1 + rand(0.6, 1.4), a1 = rand(0, 6.3), a2 = a1 + rand(0.8, 2.0);
            lightning(
              V(x + Math.cos(a1) * funnelR(h1) * 0.85, y + h1, z + Math.sin(a1) * funnelR(h1) * 0.85),
              V(x + Math.cos(a2) * funnelR(h2) * 0.85, y + h2, z + Math.sin(a2) * funnelR(h2) * 0.85),
              { color: 0xc890ff, thick: 0.055 }
            );
          }
          // Pull mobs inward + swirl tangentially around the funnel while slowing them
          if (!guest()) for (const m of mobsNear(x, z, R)) {
            const dx = x - m.x, dz = z - m.z, d = Math.hypot(dx, dz) || 1, f = m.d.elite ? 0.38 : 1;
            const ux = dx / d, uz = dz / d;
            if (d > 0.85) { m.kx += (ux * 22 - uz * 10) * dt * f; m.kz += (uz * 22 + ux * 10) * dt * f; }
            else { m.kx += (-uz * 14) * dt * f; m.kz += (ux * 14) * dt * f; }
            m.slow = 0.28; m.slowT = 0.45;
          }
          if (t >= DUR) {
            // Climactic FX Lab outward burst: hurls all rubble & enemies out with a purple shockwave!
            released = true; burstT = 0; stone.visible = false;
            sfx.boom?.({ x, z }); sfx.shatter?.({ x, z }); shake(0.5);
            dome(V(x, y + 1.0, z), { r: 4.6, color: 0xb070ff, life: 0.45, mult: 3, power: 1.5 });
            flash(V(x, y + 1.2, z), { color: 0xc890ff, k: 12, life: 0.35, dist: 10 });
            sparks(V(x, y + 1.1, z), { n: 45, speed: 11, color: 0xd0a0ff, mult: 6, life: 0.9 });
            for (let i = 0; i < 10; i++) {
              const a = rand(0, 6.283), r0 = rand(0.4, 2.2);
              puff(V(x + Math.cos(a) * r0, y + rand(0.4, 2.6), z + Math.sin(a) * r0), { size: 1.3, grow: 2.4, life: 1.1, color: 0x8a7e98, rise: 0.8, drift: 2.8, a0: 0.4 });
            }
            if (!guest()) for (const m of mobsNear(x, z, R)) {
              const dx = m.x - x, dz = m.z - z, d = Math.hypot(dx, dz) || 0.01, f = m.d.elite ? 0.35 : 1;
              m.kx += (dx / d) * 18 * f; m.kz += (dz / d) * 18 * f;
              C()?.towerHit?.(m, m.d.elite ? 140 : 260, { quiet: true });
            }
            for (let i = 0; i < NB; i++) spd[i] = rand(5, 9);
          }
        } else {
          burstT += dt;
          for (let i = 0; i < NB; i++) {
            rr[i] += dt * spd[i] * 1.3;
            hgt[i] = Math.max(0.05, hgt[i] + dt * (2.2 * (1 - burstT) - 3 * burstT));
            ang[i] += dt * 0.8;
          }
          if (burstT > 0.85) {
            things.remove(root);
            stone.geometry.dispose(); stone.material.dispose();
            dust.geo.dispose(); dust.mat.dispose();
            glow.geo.dispose(); glow.mat.dispose();
            bitGeo.dispose(); bitMat.dispose();
            fx.dead = true; return false;
          }
        }
        for (let i = 0; i < NB; i++) {
          const s = 0.7 + mass[i] * 1.3;
          pp.set(Math.cos(ang[i]) * rr[i], hgt[i] + 0.1, Math.sin(ang[i]) * rr[i]);
          e0.set(ang[i] * 2, ang[i], ang[i] * 1.4); q.setFromEuler(e0); sc.setScalar(s);
          m4.compose(pp, q, sc); bits.setMatrixAt(i, m4);
        }
        bits.instanceMatrix.needsUpdate = true;
        return true;
      } });
      U.fx.push(fx);
    },
    banner(x0, z0) {
      const x = x0 + 1.6, z = z0 - 0.8, y = gy(x, z), g = new THREE.Group(); g.position.set(x, y, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 3.4, 8), new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 })); pole.position.y = 1.7; g.add(pole);
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.95, 10, 4), new THREE.MeshStandardMaterial({ color: 0xd8342e, roughness: 0.7, side: THREE.DoubleSide })); cloth.position.set(0.75, 2.85, 0); g.add(cloth);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffd34d, metalness: 0.8, roughness: 0.3, emissive: 0x805a00 })); tip.position.y = 3.45; g.add(tip);
      g.position.y = y + 7; things.add(g); const base = cloth.geometry.attributes.position.array.slice(); let vy = 0, t = 0, landed = false, pulse = 0;
      if (!guest()) C().mods.surge = Math.max(C().mods.surge, 25); const fx = { dead: false };
      spawn({ update(dt) {
        t += dt;
        if (!landed) { vy -= 30 * dt; g.position.y += vy * dt; if (g.position.y <= y) { g.position.y = y; landed = true; shake(0.2); sfx.boom?.(0.3); debris(V(x, y + 0.1, z), { n: 12, speed: 4, size: 0.1, colors: [0x6b4a2a, 0x4f8f3a] }); ring(V(x, y + 0.1, z), { r: 7, color: 0xff7a6a, life: 0.8, mult: 3 }); } }
        const pa = cloth.geometry.attributes.position, a = pa.array;
        for (let i = 0; i < a.length; i += 3) { const u = (base[i] + 0.75) / 1.5; a[i + 2] = Math.sin(t * 6 - u * 5) * 0.16 * u; a[i + 1] = base[i + 1] + Math.sin(t * 5 - u * 4) * 0.04 * u; } pa.needsUpdate = true;
        if (landed && (pulse -= dt) <= 0) { pulse = 2; ring(V(x, y + 0.1, z), { r: 6, color: 0xff8a7a, life: 0.9, mult: 2 }); }
        if (t > 25) { g.rotation.z += dt * 2.2; g.position.y -= dt * 0.4; if (t > 26) { things.remove(g); g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); fx.dead = true; return false; } }
        return true;
      } });
      for (const h of heroes()) sparks(V(h.x, gy(h.x, h.z) + 1, h.z), { n: 18, speed: 5, color: 0xff9a8a, mult: 6 });
      U.fx.push(fx);
    },
    mend(x, z) {
      sfx.chime?.(); const mendAt = (px, pz, py, s) => { const yy = py ?? gy(px, pz); ring(V(px, yy + 0.1, pz), { r: s, color: 0x7dffa0, life: 0.8, mult: 3 }); sparks(V(px, yy + 1, pz), { n: 14, speed: 3, dir: V(0, 1, 0), cone: 0.5, color: 0x9dffb8, mult: 6, life: 1, grav: -1 }); };
      for (const P of C().players) if (!P.H.dead) { const e = P.host ? getLeader() : P.ent; if (!e) continue; const h = Math.round(P.H.max * 0.35); if (!guest()) P.H.hp = Math.min(P.H.max, P.H.hp + h); mendAt(e.x, e.z, null, 3.2); popText(V(e.x, gy(e.x, e.z) + 2.4, e.z), '+' + h, { color: '#9dffb8', size: 0.35 }); }
      for (const S of built()) { if (!guest()) S.hp = Math.min(S.max, S.hp + S.max * 0.35); mendAt(S.x, S.z, S.t.y, 2.6); }
      const p = EC()?.post; if (p?.built && !p.dead) { if (!guest()) p.hp = Math.min(EC().postMax, p.hp + EC().postMax * 0.35); mendAt(p.t.x, p.t.z, p.t.y, 4.5); }
    },
    drive(x, z) {
      const m = C().mods; if (!guest()) { m.drive = 20; C().reapply(); } sfx.zap?.(); let t = 0, sp = 0; const fx = { dead: false };
      for (const h of heroes()) ring(V(h.x, gy(h.x, h.z) + 0.1, h.z), { r: 3.6, color: 0xffe066, life: 0.7, mult: 3 });
      spawn({ update(dt) {
        t += dt; if ((sp -= dt) <= 0) { sp = 0.22; for (const S of built()) if (S.type !== 'wall') sparks(V(S.x, S.t.y + S.def.h + 0.2, S.z), { n: 4, speed: 3.5, color: 0xffe066, mult: 7, life: 0.35, size: 0.8 }); for (const h of heroes()) sparks(V(h.x, gy(h.x, h.z) + 1.1, h.z), { n: 2, speed: 2.5, color: 0xfff0a0, mult: 7, life: 0.4, size: 0.7 }); }
        if (t >= 20 || !C()?.on) { fx.dead = true; return false; }
        return true;
      } });
      U.fx.push(fx);
    },
  };
  const have = (id) => (typeof id === 'string' && Object.hasOwn(U.inv, id) ? U.inv[id] : 0);
  const unlocked = () => !!EC()?.post?.built && !EC().post.dead;
  const costHtml = (c) => Object.keys(c).map((k) => `<span class="${EC().canPay({ [k]: c[k] }) ? '' : 'lack'}">${iconSvg(k, RES[k].color, 12)}${c[k]}</span>`).join('');
  const craft = (id, src) => {
    const d = CRAFTS.find((x) => x.id === id); if (!d || !unlocked() || !C()?.on || C().run.over) return false;
    if (!EC().canPay(d.cost) || have(id) >= 9) return false;
    if (guest()) { bus.ask('craft', { id }); sfx.chime?.(); return true; }
    EC().pay(d.cost); U.inv[id] = have(id) + 1; sfx.chime?.(); toast(`${d.icon} <b>${d.name}</b> crafted · press ${KEYNAME[CRAFTS.indexOf(d)]} to use it`, d.color); emit('craft', { id }); syncInv(); renderHot(); renderShop(true); return true;
  };
  const use = (id, src) => {
    const c = C(); if (!c?.on || c.run.over || typeof id !== 'string' || !Object.hasOwn(EFX, id) || !have(id)) return false;
    if (!src && c.dead) return false;
    const l = getLeader(), at = src || { x: l.x, z: l.z };
    if (guest()) { bus.ask('use', { id, x: at.x, z: at.z }); return true; }
    U.inv[id]--; EFX[id](at.x, at.z); emit('use', { id, x: at.x, z: at.z }); bus.tell('fx', { id, x: at.x, z: at.z }, false); syncInv(); renderHot(); return true;
  };
  bus.on('ask:craft', (d) => { if (d && typeof d.id === 'string') craft(d.id); });
  bus.on('ask:use', (d) => { if (d && typeof d.id === 'string' && Object.hasOwn(EFX, d.id) && Number.isFinite(d.x) && Number.isFinite(d.z)) use(d.id, { x: d.x, z: d.z }); });
  bus.on('inv', (d) => {
    const clean = {};
    if (d && typeof d === 'object') for (const c of CRAFTS) { const n = Math.max(0, Math.min(9, Number(d[c.id]) | 0)); if (n > 0) clean[c.id] = n; }
    U.inv = clean; renderHot.k = ''; renderHot(); if (U.shopOpen) renderShop(true);
  });
  bus.on('fx', (d) => { if (d && typeof d.id === 'string' && Object.hasOwn(EFX, d.id)) EFX[d.id](d.x, d.z); });
  const renderHot = () => {
    const key = CRAFTS.map((d) => have(d.id)).join(',') + unlocked(); if (renderHot.k === key) return; renderHot.k = key;
    hotEl.innerHTML = CRAFTS.map((d, i) => `<div class="up-slot ${have(d.id) ? 'has' : ''}" data-id="${d.id}" style="--c:${d.color}" title="${d.name}: ${d.desc}"><kbd>${KEYNAME[i]}</kbd>${d.icon}${have(d.id) ? `<em>${have(d.id)}</em>` : ''}</div>`).join('');
    hotEl.querySelectorAll('.up-slot').forEach((s) => { s.onclick = (e) => { e.stopPropagation(); use(s.dataset.id); }; });
  };
  let shopKey = '';
  const renderShop = (force) => {
    const key = CRAFTS.map((d) => d.id + (EC().canPay(d.cost) ? 1 : 0) + have(d.id)).join(); if (!force && key === shopKey) return; shopKey = key;
    shopEl.innerHTML = `<h4>⚗️ BATTLE GADGETS <span data-x="1">V · Esc ✕</span></h4><p class="sub">Craft 1-shot battlefield tools — trigger anytime with keys <b>6–0</b>.</p>` + CRAFTS.map((d, i) => `<div class="up-craft" style="--c:${d.color}"><div class="ic">${d.icon}</div><b>[${KEYNAME[i]}] ${d.name}${have(d.id) ? ` ×${have(d.id)}` : ''}</b><div class="cost">${costHtml(d.cost)}</div><button data-id="${d.id}" ${EC().canPay(d.cost) && have(d.id) < 9 ? '' : 'disabled'}>CRAFT</button><p>${d.desc}</p></div>`).join('');
    shopEl.querySelector('[data-x]')?.addEventListener('click', (e) => { e.stopPropagation(); setShop(false); });
    shopEl.querySelectorAll('button').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); craft(b.dataset.id); }; });
  };
  const setShop = (v) => {
    const next = !!(v && unlocked());
    if (next) window.__closeDrawers?.('gadgets');
    U.shopOpen = next;
    shopEl.style.display = U.shopOpen ? 'flex' : 'none';
    tabEl.classList.toggle('open', U.shopOpen);
    if (U.shopOpen) renderShop(true);
  };
  tabEl.onclick = (e) => { e.stopPropagation(); setShop(!U.shopOpen); };

  window.addEventListener('keydown', (e) => {
    const c = C(); if (!c?.on || c.extracted || !active() || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    // Number keys 1-4 pick a perk ONLY while the Perks drawer is open (never hijacking combat!)
    if (U.teamOpen && U.offer && U.pending > 0) {
      const i = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 }[e.code];
      if (i !== undefined) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) { if (i === 3) reroll(); else pick(i); } return; }
    }
    if (e.code === 'Escape' && !e.repeat && (U.teamOpen || U.shopOpen)) { setTeam(false); setShop(false); return; }
    if (e.code === 'KeyV' && !e.repeat) { setShop(!U.shopOpen); e.preventDefault(); return; }
    if ((e.code === 'KeyP' || e.code === 'KeyN') && !e.repeat) { setTeam(!U.teamOpen); e.preventDefault(); return; }
    const k = HOTKEYS.indexOf(e.code); if (k >= 0 && !e.repeat) use(CRAFTS[k].id);
  }, true);

  // ---------------------------------------------------------------- every frame
  const clear = () => {
    U.stacks = {}; U.pending = 0; U.offer = null; U.inv = {}; U.level = 0; U.rerolled = 0; U.seq = 0; U.fresh = 0; setShop(false); setTeam(false); renderHot.k = ''; shopKey = '';
  };
  onTick((dt) => {
    const c = C(); if (!c) return; const live = !!c.on && active();
    const showHud = live && unlocked();
    // Dock icons stay ALWAYS visible when unlocked (never disappear when opening a drawer!)
    tabEl.style.display = showHud ? 'flex' : 'none';
    hotEl.style.display = showHud ? 'flex' : 'none';
    // Single clean writer for Perks button — badge shows ONLY unspent points (zero flicker!)
    pkTab.style.display = live ? 'flex' : 'none';
    const pkKey = `${U.pending}|${U.teamOpen}`;
    if (pkTab.dataset.k !== pkKey) {
      pkTab.dataset.k = pkKey;
      pkTab.innerHTML = `<span class="dk-i">⭐</span><span class="dk-k">P</span>${U.pending > 0 ? `<span class="dk-b">+${U.pending}</span>` : ''}`;
      pkTab.classList.toggle('has-pts', U.pending > 0);
    }
    if (!live) { if (U.teamOpen) setTeam(false); if (U.shopOpen) setShop(false); return; }
    if ((U.tt = (U.tt || 0) - dt) <= 0) { U.tt = 0.4; if (U.teamOpen) renderTeam(false); }
    if (U.shopOpen) { if (!unlocked()) setShop(false); else renderShop(false); }
    if (showHud) renderHot();
  });
  C()?.onWorld?.((type, d) => {
    if (type === 'reset') clear();
    else if (type === 'level') {
      U.level = d.lvl; const st = me();
      if (st && !st.ai) { U.pending = owed(st, d.lvl); if (U.pending > 0 && !U.offer) nextOffer(); else showDraft(); }
      aiCatchUp();
    }
  });

  return {
    PERKS, CRAFTS, stacks: () => U.stacks, inv: () => U.inv, craft, use, pick, apply: (id) => apply(id, C().my, true), fx: (id, x, z) => EFX[id]?.(x, z), clear,
    grant: (id) => { if (!CRAFTS.some((d) => d.id === id)) return false; U.inv[id] = Math.min(9, have(id) + 1); syncInv(); renderHot(); return true; },
    on: (f) => listeners.push(f), get offer() { return U.offer; }, get shop() { return U.shopOpen; }, setShop, setTeam,
  };
};
