// Step 4: the mini-metro layer. Every hero levels with the team and gets its own pick-1-of-3 perk draft each level,
// and the Command Post workshop turns resource combos into one-shot items: Nova Bomb, Gravity Well, War Banner, Mend Pulse, Overdrive.
// Effects take a position, so the multiplayer layer can replay any use on every machine (emit('perk' | 'craft')).
import { THREE, V, rand, onTick, spawn, after, sparks, debris, puff, ring, dome, popText, sfx, explosion, flash, shake } from './fx-core.js';
import { heroIconSvg } from './fx-heroes.js';
import { RES } from './world-gen.js';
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
  .up-draft{left:50%;top:25%;transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:8px;pointer-events:auto;z-index:4}
  .up-draft h4{margin:0;font:800 13px system-ui,sans-serif;letter-spacing:.1em;color:#7dffa0;text-shadow:0 2px 8px #000}.up-draft h4 small{color:#ffd34d;margin-left:8px;font-weight:700}
  .up-cards{display:flex;gap:10px}
  .up-card{width:170px;padding:12px 12px 10px;border-radius:14px;background:rgba(12,18,30,.93);border:2px solid var(--c,#7dffa0);cursor:pointer;display:flex;flex-direction:column;gap:5px;font:600 12px/1.35 system-ui,sans-serif;color:#e8eefc;position:relative;transition:transform .12s,background .12s;box-shadow:0 8px 22px rgba(0,0,0,.45)}
  .up-card:hover{transform:translateY(-4px);background:rgba(28,40,64,.97)}
  .up-card.asc{background:linear-gradient(160deg,rgba(60,46,8,.96),rgba(14,18,30,.95));box-shadow:0 0 22px rgba(255,211,77,.45),0 8px 22px rgba(0,0,0,.45)}
  .up-card .kb{display:inline-grid;place-items:center;width:34px;height:34px;border-radius:9px;background:var(--c);color:#10141f;font:900 19px system-ui,sans-serif}
  .up-card .pips{font-style:normal;letter-spacing:2px;font-size:11px;color:var(--c)}.up-card .pips s{text-decoration:none;opacity:.3}
  .up-rr{background:rgba(12,18,30,.9);color:#e8eefc;border:1px solid rgba(255,255,255,.3);border-radius:99px;padding:4px 14px;font:700 12px system-ui,sans-serif;cursor:pointer}.up-rr[disabled]{opacity:.4;cursor:default}.up-rr kbd{background:#ffd34d;color:#241a00;border-radius:4px;padding:0 5px;margin-left:4px}
  .up-card .ic{font-size:30px;line-height:1}.up-card b{font-size:14px;color:var(--c)}.up-card u{text-decoration:none;font:700 10px system-ui,sans-serif;opacity:.65;letter-spacing:.06em}
  .up-card kbd{position:absolute;right:8px;top:8px;background:#ffd34d;color:#241a00;border-radius:5px;padding:0 6px;font:800 11px system-ui,sans-serif}
  .up-t{display:block;width:200px;height:4px;border-radius:3px;background:rgba(255,255,255,.15);overflow:hidden}.up-t i{display:block;height:100%;background:#7dffa0;width:var(--p,100%)}
  .up-pktab{left:10px;bottom:14px;background:rgba(12,18,30,.88);border:1px solid #ff9a6a;border-radius:999px;padding:6px 13px;font:800 12px system-ui,sans-serif;display:none;cursor:pointer;pointer-events:auto;z-index:5;color:#ffb48a;backdrop-filter:blur(6px)}
  .up-pktab.new{animation:uppk 1s ease-in-out infinite}@keyframes uppk{50%{box-shadow:0 0 14px #ff9a6a}}
  .up-team{left:50%;top:50%;transform:translate(-50%,-50%);width:min(460px,92%);max-height:86%;overflow:auto;background:rgba(12,18,30,.96);border:1px solid rgba(255,255,255,.22);border-radius:16px;padding:12px 14px;display:none;flex-direction:column;gap:6px;pointer-events:auto;z-index:6;box-shadow:0 14px 44px rgba(0,0,0,.6);font:600 12px system-ui,sans-serif;color:#e8eefc}
  .up-team h4{margin:0 0 2px;font:800 13px system-ui,sans-serif;letter-spacing:.08em;color:#ffb48a;display:flex;justify-content:space-between;align-items:center}.up-team h4 span{opacity:.6;font-weight:600;cursor:pointer}
  .up-hr{display:grid;grid-template-columns:128px 1fr;gap:6px;align-items:center;padding:6px 8px;border-radius:10px;background:rgba(255,255,255,.06);border-left:4px solid var(--c,#888)}
  .up-hr.me{background:rgba(255,211,77,.1)}.up-hr b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.up-hr i{font-style:normal;font-size:10px;opacity:.65;letter-spacing:.05em}
  .up-pk{display:flex;flex-wrap:wrap;gap:4px}.up-pk span{background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:1px 6px;font:700 12px system-ui,sans-serif;cursor:default}.up-pk span.base{border-color:#6ab4ff}.up-pk em{opacity:.5;font-style:normal}
  .up-hot{left:50%;transform:translateX(-50%);bottom:22px;display:none;gap:7px;pointer-events:auto;z-index:3}
  .up-slot{width:36px;height:36px;border-radius:9px;background:rgba(12,18,30,.88);border:2px solid var(--c);display:flex;align-items:center;justify-content:center;font-size:18px;position:relative;cursor:pointer;opacity:.4;transition:transform .1s}
  .up-slot.has{opacity:1;box-shadow:0 0 10px var(--c)}.up-slot.has:hover{transform:translateY(-3px)}
  .up-slot kbd{position:absolute;left:-3px;top:-7px;background:#ffd34d;color:#241a00;border-radius:4px;padding:0 4px;font:800 9px system-ui,sans-serif}
  .up-slot em{position:absolute;right:-4px;bottom:-6px;font:800 10px system-ui,sans-serif;background:var(--c);color:#10141f;border-radius:7px;padding:0 5px;font-style:normal}
  .up-tab{left:10px;bottom:52px;background:rgba(12,18,30,.88);border:1px solid #b080ff;border-radius:999px;padding:6px 13px;font:800 12px system-ui,sans-serif;display:none;cursor:pointer;pointer-events:auto;z-index:5;color:#c9a8ff;backdrop-filter:blur(6px)}
  .up-shop{left:12px;bottom:56px;width:262px;background:rgba(12,18,30,.94);border:1px solid rgba(255,255,255,.2);border-radius:14px;padding:8px;display:none;flex-direction:column;gap:5px;pointer-events:auto;z-index:7;backdrop-filter:blur(8px)}
  .up-shop h4{margin:0 2px 2px;font:800 12px system-ui,sans-serif;letter-spacing:.08em;color:#c9a8ff;display:flex;justify-content:space-between}.up-shop h4 span{opacity:.6;font-weight:600}
  .up-craft{display:grid;grid-template-columns:30px 1fr auto;gap:1px 8px;align-items:center;padding:6px 8px;border-radius:10px;background:rgba(255,255,255,.06);border:2px solid transparent;font:600 11px/1.3 system-ui,sans-serif;color:#dfe6f6}
  .up-craft .ic{grid-row:1/3;font-size:22px;text-align:center}.up-craft b{font-size:13px;color:var(--c)}.up-craft p{grid-column:2/4;margin:2px 0 0;opacity:.75}
  .up-craft .cost{display:flex;gap:7px;flex-wrap:wrap;font:700 11px system-ui,sans-serif}.up-craft .cost .lack{color:#ff8a7a}
  .up-craft button{grid-row:1/3;grid-column:3;background:var(--c);color:#10141f;border:0;border-radius:8px;padding:5px 9px;font:800 11px system-ui,sans-serif;cursor:pointer}.up-craft button[disabled]{opacity:.35;cursor:default}`;
  const el = (cls, parent = ui) => { const d = document.createElement('div'); d.className = 'wx ' + cls; parent.appendChild(d); return d; };
  const draftEl = el('up-draft'), pkTab = el('up-pktab', cx.tray || ui), teamEl = el('up-team'), hotEl = el('up-hot'), tabEl = el('up-tab', cx.tray || ui), shopEl = el('up-shop');
  tabEl.textContent = '⚗️ Workshop · V';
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
  const showDraft = () => {
    const o = U.offer; if (!o) { draftEl.style.display = 'none'; return; }
    draftEl.style.display = 'flex'; const st = me();
    const cards = o.map((p, i) => { const v = view(p, st); return `<div class="up-card${v.asc ? ' asc' : ''}" data-i="${i}" style="--c:${v.color}"><kbd>${i + 1}</kbd><div class="ic">${v.icon}</div><b>${v.name}</b>${v.pips ? `<em class="pips">${'●'.repeat(v.pips[0])}<s>${'●'.repeat(v.pips[1] - v.pips[0])}</s></em>` : ''}<span>${v.desc}</span><u>${v.tag}</u></div>`; }).join('');
    draftEl.innerHTML = `<h4>LEVEL ${U.level} · PICK A PERK FOR ${esc((st?.name || 'YOUR HERO').toUpperCase())}${U.pending > 1 ? `<small>+${U.pending - 1} more waiting</small>` : ''}</h4><div class="up-cards">${cards}</div><div class="up-t"><i></i></div><button class="up-rr" ${rerollsLeft() > 0 ? '' : 'disabled'}>🎲 Reroll · ${Math.max(0, rerollsLeft())} left <kbd>4</kbd></button>`;
    draftEl.querySelectorAll('.up-card').forEach((c) => { c.onclick = (e) => { e.stopPropagation(); pick(+c.dataset.i); }; });
    draftEl.querySelector('.up-rr').onclick = (e) => { e.stopPropagation(); reroll(); };
  };
  const reroll = () => { const st = me(); if (!U.offer || !st || rerollsLeft() <= 0) return; U.rerolled++; U.offer = roll(st); showDraft(); };
  const nextOffer = () => {
    const st = me();
    if (U.pending > 0 && st && eligible(st).length) { U.offer = roll(st); U.t = 25; } else { U.offer = null; U.pending = 0; }
    showDraft();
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

  // ---------------------------------------------------------------- who picked what
  const HC = ['#ffb83a', '#6ab4ff', '#7dffa0', '#ff8a7a', '#c9a8ff', '#6fe3d6', '#ffd0f0', '#d0e07a'];
  let teamKey = '';
  const renderTeam = (force) => {
    const c = C(); if (!c?.perkHeroes) return; const hs = c.perkHeroes(), mine = hs.find((h) => h.me);
    pkTab.textContent = `⭐ Perks · N${mine ? '  ' + Object.values(mine.perks).reduce((s, v) => s + v, 0) : ''}`;
    if (!U.teamOpen) return;
    const key = hs.map((h) => h.n + h.name + JSON.stringify(h.perks)).join('|') + JSON.stringify(U.stacks); if (!force && key === teamKey) return; teamKey = key;
    const chips = (h) => { const l = PERKS.filter((p) => h.perks[p.id]).map((p) => { const v = view(p, h); return `<span class="${p.kind}" ${v.asc ? 'style="border-color:#ffd34d;color:#ffd34d"' : ''} title="${esc(v.cur || v.name)}${own(p) && !v.cur ? ' ×' + h.perks[p.id] : ''} · ${esc(v.desc)}">${v.chip}</span>`; }).join(''); return l || '<em>no picks yet</em>'; };
    teamEl.innerHTML = `<h4>⭐ WHAT EVERYONE PICKED <span>N to close ✕</span></h4>` + hs.map((h, i) => `<div class="up-hr ${h.me ? 'me' : ''}" style="--c:${HC[i % HC.length]}"><div>${heroIconSvg(h.file, 22, HC[i % HC.length])}<b>${esc(h.name.replace(/ · AI$/, ''))}</b><i>${esc(h.cls)}${h.ai ? ' · AI' : ''}${h.me ? ' · YOU' : ''}</i></div><div class="up-pk">${chips(h)}</div></div>`).join('')
      + `<div class="up-hr" style="--c:#6ab4ff"><div><b>Team</b><i>SHARED BUILD PERKS</i></div><div class="up-pk">${PERKS.filter((p) => U.stacks[p.id]).map((p) => `<span class="base" title="${p.name} ×${U.stacks[p.id]} · ${esc(p.desc)}">${p.icon}${U.stacks[p.id] > 1 ? ' ×' + U.stacks[p.id] : ''}</span>`).join('') || '<em>no picks yet</em>'}</div></div>`;
    teamEl.querySelector('h4 span').onclick = (e) => { e.stopPropagation(); setTeam(false); };
  };
  const setTeam = (v) => { U.teamOpen = v; teamEl.style.display = v ? 'flex' : 'none'; if (v) { U.fresh = 0; renderTeam(true); } };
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
      const y = gy(x, z) + 0.2, R = 5.6, g = new THREE.Group(); g.position.set(x, y, z);
      const mk = (a, b, col, op) => { const m = new THREE.Mesh(new THREE.RingGeometry(a, b, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); m.rotation.x = -Math.PI / 2; g.add(m); return m; };
      const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 40), new THREE.MeshBasicMaterial({ color: 0x1a0a30, transparent: true, opacity: 0.45, depthWrite: false })); disc.rotation.x = -Math.PI / 2; g.add(disc);
      const rings = [mk(R * 0.86, R * 0.92, 0xb080ff, 0.8), mk(R * 0.55, R * 0.6, 0x8a60ff, 0.7), mk(R * 0.25, R * 0.3, 0xd0b0ff, 0.9)];
      g.scale.setScalar(0.05); things.add(g); sfx.charm?.(); ring(V(x, y, z), { r: R + 1, color: 0xc0a0ff, life: 0.6, mult: 3 });
      let t = 0, sp = 0; const fx = { dead: false };
      spawn({ update(dt) {
        t += dt; sp -= dt; const k = Math.min(1, t / 0.4), out = t > 13.2 ? Math.max(0, (14 - t) / 0.8) : 1; g.scale.setScalar(Math.max(0.01, k * out));
        rings.forEach((r, i) => { r.rotation.z += dt * (1.6 + i * 1.4) * (i % 2 ? -1 : 1); }); disc.rotation.z -= dt;
        if (sp <= 0) { sp = 0.05; const a = rand(0, 6.28), r = rand(R * 0.6, R); sparks(V(x + Math.cos(a) * r, y + 0.2, z + Math.sin(a) * r), { n: 1, speed: 4, dir: V(-Math.cos(a), 0.1, -Math.sin(a)), cone: 0.15, color: 0xc8a8ff, mult: 6, life: 0.6, grav: 0, size: 0.9 }); }
        if (!guest()) for (const m of mobsNear(x, z, R)) { const d = Math.hypot(m.x - x, m.z - z) || 1, f = m.d.elite ? 0.4 : 1; if (d > 0.7) { m.kx += (x - m.x) / d * 24 * dt * f; m.kz += (z - m.z) / d * 24 * dt * f; } m.slow = 0.3; m.slowT = 0.4; }
        if (t >= 14) { things.remove(g); g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); fx.dead = true; return false; }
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
    shopEl.innerHTML = `<h4>⚗️ WORKSHOP <span>V to close</span></h4>` + CRAFTS.map((d, i) => `<div class="up-craft" style="--c:${d.color}"><div class="ic">${d.icon}</div><b>${d.name}${have(d.id) ? ` ×${have(d.id)}` : ''}</b><div class="cost">${costHtml(d.cost)}</div><button data-id="${d.id}" ${EC().canPay(d.cost) && have(d.id) < 9 ? '' : 'disabled'}>CRAFT</button><p>${d.desc}</p></div>`).join('');
    shopEl.querySelectorAll('button').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); craft(b.dataset.id); }; });
  };
  const setShop = (v) => { U.shopOpen = v && unlocked(); shopEl.style.display = U.shopOpen ? 'flex' : 'none'; if (U.shopOpen) { if (BD()?.open) BD().open_(false); renderShop(true); } };
  tabEl.onclick = (e) => { e.stopPropagation(); setShop(true); };

  window.addEventListener('keydown', (e) => {
    const c = C(); if (!c?.on || !active() || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (U.offer) { const i = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 }[e.code]; if (i !== undefined) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) { if (i === 3) reroll(); else pick(i); } return; } }
    if (e.code === 'KeyV' && !e.repeat) { setShop(!U.shopOpen); return; }
    if (e.code === 'KeyN' && !e.repeat) { setTeam(!U.teamOpen); return; }
    const k = HOTKEYS.indexOf(e.code); if (k >= 0 && !e.repeat) use(CRAFTS[k].id);
  }, true);

  // ---------------------------------------------------------------- every frame
  const clear = () => {
    U.stacks = {}; U.pending = 0; U.offer = null; U.inv = {}; U.level = 0; U.rerolled = 0; U.seq = 0; U.fresh = 0; setShop(false); setTeam(false); draftEl.style.display = 'none'; renderHot.k = ''; shopKey = '';
  };
  onTick((dt) => {
    const c = C(); if (!c) return; const live = !!c.on && active();
    const showHud = live && unlocked(); tabEl.style.display = showHud && !U.shopOpen && !BD()?.open ? 'block' : 'none'; hotEl.style.display = showHud ? 'flex' : 'none';
    const mine = me(), taken = mine ? Object.values(mine.perks).reduce((s, v) => s + v, 0) : 0;
    pkTab.textContent = `⭐ Perks · N${taken ? ' (' + taken + ')' : ''}`;
    pkTab.style.display = live && (taken > 0 || U.fresh > 0) ? 'block' : 'none'; pkTab.classList.toggle('new', U.fresh > 0 && !U.teamOpen); draftEl.style.visibility = live ? 'visible' : 'hidden';
    if (!live) { if (U.teamOpen) setTeam(false); return; }
    if ((U.tt = (U.tt || 0) - dt) <= 0) { U.tt = 0.4; renderTeam(false); }
    if (U.shopOpen) { if (!unlocked()) setShop(false); else if (BD()?.open) setShop(false); else renderShop(false); }
    if (showHud) renderHot();
    if (U.offer && !c.run.over) { U.t -= dt; const bar = draftEl.querySelector('.up-t'); if (bar) bar.style.setProperty('--p', Math.max(0, U.t / 25) * 100 + '%'); if (U.t <= 0) pick(Math.floor(Math.random() * U.offer.length)); }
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
