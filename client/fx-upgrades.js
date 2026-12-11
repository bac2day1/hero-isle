// Step 4: the mini-metro layer. Every hero levels with the team and gets its own pick-1-of-3 perk draft each level,
// and the Command Post workshop turns resource combos into one-shot items: Nova Bomb, Gravity Well, War Banner, Mend Pulse, Overdrive.
// Effects take a position, so the multiplayer layer can replay any use on every machine (emit('perk' | 'craft')).
import { THREE, V, rand, onTick, spawn, after, sparks, star, ground, getTier as gpuTier, gpuFx, poolGlow, debris, puff, ring, dome, popText, sfx, explosion, flash, shake, camera, stage, poolTex, hot, lightning, scorch, softRingTex } from './fx-core.js';
import { heroIconSvg } from './fx-heroes.js';
import { RES } from '../sim/world-gen.js';
import { bus } from './fx-bus.js';
import { lightColumn } from './fx-kit.js';
import { focusMenu, springAnimate } from './fx-menu-nav.js';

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
  ground.at = (x, z) => { try { return gy(x, z); } catch { return 0; } }; // every spark and debris chunk lands on the real terrain (fx-core floorAt)

  css.textContent += `
  .up-draft{display:none !important}
  .up-pktab{--c:#ff9a6a;display:none}
  .up-pktab.has-pts{--c:#ffd34d;animation:upPkPulse 1.6s ease-in-out infinite}
  .up-pktab.has-pts.open{animation:none}
  .up-pktab.has-pts .dk-b{box-shadow:0 0 0 2px #0b111d,0 0 12px rgba(255,211,77,.9)}
  @keyframes upPkPulse{0%,100%{box-shadow:0 6px 16px rgba(0,0,0,.45),0 0 6px rgba(255,211,77,.25)}50%{box-shadow:0 6px 16px rgba(0,0,0,.45),0 0 20px rgba(255,211,77,.7)}}
  /* compact chip docked at the left edge of the ability bar (the Next-Objective HUD owns the big call-to-action priority) */
  .up-callout{position:absolute;left:calc(50% - 250px);top:calc(100% - 70px);display:none;align-items:center;gap:7px;padding:5px 7px 5px 9px;border-radius:999px;pointer-events:auto;cursor:pointer;z-index:7;background:rgba(14,18,30,.9);border:1px solid rgba(255,211,77,.55);color:#ffe9a8;font:800 13.5px/1 system-ui,sans-serif;white-space:nowrap;transform:translate(-100%,-50%);transform-origin:100% 50%;animation:upChip 2.6s ease-in-out infinite}
  .up-callout.docked{left:-12px;top:50%}
  .up-callout:hover{border-color:#fff0a8;background:rgba(40,32,12,.94)}
  /* a backlog (3+) escalates: bigger, brighter gold, a count badge; a physical hop every ~8 s is driven from renderCallout */
  .up-callout.hot{padding:7px 10px 7px 11px;font-size:16px;color:#fff3cf;border:2px solid #ffd34d;background:linear-gradient(180deg,rgba(78,58,12,.96),rgba(30,22,6,.95));animation:upChipHot 1.8s ease-in-out infinite}
  .up-callout.hot .ic{font-size:18px}.up-callout.hot kbd{min-width:24px;height:24px;font-size:14px}
  .up-callout .ct{position:absolute;right:-7px;top:-9px;min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:999px;background:#ff5a3a;color:#fff;font:900 12px/20px system-ui,sans-serif;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.5),0 0 0 2px rgba(20,12,4,.9)}
  @keyframes upChipHot{0%,100%{box-shadow:0 4px 14px rgba(0,0,0,.5),0 0 6px rgba(255,211,77,.35)}50%{box-shadow:0 4px 14px rgba(0,0,0,.5),0 0 22px 4px rgba(255,211,77,.75)}}
  @keyframes upChip{0%,100%{box-shadow:0 4px 12px rgba(0,0,0,.45),0 0 0 rgba(255,211,77,0)}50%{box-shadow:0 4px 12px rgba(0,0,0,.45),0 0 12px rgba(255,211,77,.45)}}
  .up-callout .ic{font-style:normal;font-size:14px}
  .up-callout kbd{display:inline-grid;place-items:center;min-width:20px;height:20px;border-radius:5px;background:#ffd34d;color:#241a00;font:900 12px ui-monospace,Consolas,monospace;box-shadow:inset 0 -2px 0 rgba(120,76,0,.5)}
  .up-lvl{position:absolute;left:50%;top:19%;z-index:8;pointer-events:none;text-align:center;transform:translateX(-50%);white-space:nowrap}
  .up-lvl b{display:block;font:900 64px/1 system-ui,sans-serif;letter-spacing:.06em;background:linear-gradient(100deg,#a8740a 0%,#ffd34d 30%,#fff8d6 48%,#ffd34d 62%,#c48a12 100%);background-size:260% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 4px 0 #5a3a00) drop-shadow(0 10px 18px rgba(0,0,0,.6));animation:upSheen 1.4s .15s ease-out both}
  .up-lvl span{display:inline-block;margin-top:8px;padding:4px 14px;border-radius:999px;background:rgba(12,16,26,.78);border:1px solid rgba(255,211,77,.5);font:800 13px system-ui,sans-serif;color:#ffe9a8;letter-spacing:.04em}
  .up-lvl kbd{display:inline-block;margin:0 2px;padding:0 7px;border-radius:5px;background:#ffd34d;color:#241a00;font:900 12px ui-monospace,monospace;box-shadow:inset 0 -2px 0 rgba(120,76,0,.5)}
  @keyframes upSheen{from{background-position:100% 0}to{background-position:0 0}}
  .up-team{width:334px;padding:10px;display:none;flex-direction:column;gap:8px;font:600 11.5px system-ui,sans-serif;color:#e8eefc}
  .up-team h4{margin:0;font:900 12px system-ui,sans-serif;letter-spacing:.06em;color:#ffd34d;display:flex;justify-content:space-between;align-items:center}.up-team h4 span{opacity:.7;font-weight:700;cursor:pointer}
  .up-pickhdr{display:flex;justify-content:space-between;align-items:flex-start;gap:6px;font:800 11px system-ui;color:#7dffa0}
  .up-pickhdr .t{display:flex;flex-direction:column;gap:2px}
  .up-pickhdr .t b{font:900 17px/1 system-ui,sans-serif;letter-spacing:.08em;color:#ffd34d;text-shadow:0 0 12px rgba(255,211,77,.45)}
  .up-pickhdr .t small{font:700 10.5px/1.2 system-ui,sans-serif;color:#cfe8d6}
  .up-pickhdr div{display:flex;gap:4px}
  .up-pickhdr button{white-space:nowrap;padding:3px 8px;border-radius:999px;border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.07);color:#eef4ff;font:800 10px system-ui;cursor:pointer}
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
  /* Gadgets (6-0): a compact section docked inside the ability dock (fx-combat .cb-dock), right of Q E R; undocked it falls back beside the bar */
  .up-hot{left:calc(50% + 230px);bottom:30px;transform:none;display:none;flex-direction:column;align-items:flex-start;gap:5px;pointer-events:auto;z-index:4}
  .cb-dock > .up-hot{position:relative !important;left:auto !important;top:auto !important;bottom:auto !important;align-self:center;padding:0 0 0 18px;border-left:1px solid rgba(255,255,255,.12)}
  .up-hot h6{margin:0 0 0 1px;font:800 10px/1 system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#a9b8d6}
  .up-hot .row{display:flex;gap:7px}
  .up-slot{--c:#c9a8ff;position:relative;width:44px;height:44px;box-sizing:border-box;border-radius:10px;display:grid;place-items:center;cursor:pointer;user-select:none;
    background:radial-gradient(120% 100% at 50% 0%,color-mix(in srgb,var(--c) 22%,#141c2e),#0b111d);border:1.5px solid color-mix(in srgb,var(--c) 38%,transparent);
    box-shadow:inset 0 1px 0 rgba(255,255,255,.08),0 3px 8px rgba(0,0,0,.4);transition:transform .2s cubic-bezier(.3,1.7,.5,1),border-color .12s,box-shadow .15s}
  .up-slot svg{width:26px;height:26px;color:var(--c);filter:drop-shadow(0 2px 2px rgba(0,0,0,.5))}
  .up-slot:not(.has){border-color:rgba(255,255,255,.1);background:#0c121e}
  .up-slot:not(.has) svg{opacity:.32;filter:grayscale(.85)}
  .up-slot.has{border-color:color-mix(in srgb,var(--c) 75%,transparent)}
  .up-slot:hover{transform:translateY(-2px);border-color:var(--c);box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 6px 14px rgba(0,0,0,.5),0 0 12px -3px var(--c)}
  .up-slot:active{transform:translateY(1px) scale(.95);transition-duration:.06s}
  .up-slot kbd{position:absolute;left:-5px;top:-6px;min-width:16px;height:16px;padding:0 3px;box-sizing:border-box;display:grid;place-items:center;border-radius:4px;
    background:linear-gradient(180deg,#fff6cf,#ffd34d 58%,#eab01c);color:#241a00;font:900 10.5px/1 system-ui,sans-serif;border-bottom:1.5px solid #a8740a;box-shadow:0 1px 2px rgba(0,0,0,.5)}
  .up-slot:not(.has) kbd{filter:saturate(.35) brightness(.8)}
  .up-slot em{position:absolute;right:-5px;bottom:-6px;min-width:17px;height:17px;padding:0 4px;box-sizing:border-box;border-radius:999px;background:var(--c);color:#10141f;font:900 10.5px/17px system-ui,sans-serif;text-align:center;font-style:normal;box-shadow:0 0 0 2px #0b111d}
  .up-slot .tip{position:absolute;left:50%;bottom:calc(100% + 16px);width:230px;transform:translateX(-50%) translateY(4px);padding:8px 11px;border-radius:10px;background:rgba(10,16,28,.97);border:1px solid color-mix(in srgb,var(--c) 60%,transparent);
    color:#dfe8fa;font:500 12px/1.35 system-ui,sans-serif;text-align:left;box-shadow:0 12px 28px rgba(0,0,0,.55);opacity:0;pointer-events:none;transition:opacity .1s,transform .14s;z-index:6}
  .up-slot .tip b{display:flex;justify-content:space-between;gap:8px;font:800 13px system-ui,sans-serif;color:var(--c);margin-bottom:2px}.up-slot .tip b span{color:#ffd34d;font-weight:900}
  .up-slot .tip i{display:block;margin-top:5px;font-style:normal;font-weight:700;font-size:11px;opacity:.6}
  .up-slot:hover .tip{opacity:1;transform:translateX(-50%)}
  .up-tab{--c:#c9a8ff;display:none}
  .up-shop{width:296px;padding:9px;display:none;flex-direction:column;gap:6px}
  .up-shop h4{margin:0 2px;font:900 12px system-ui,sans-serif;letter-spacing:.06em;color:#c9a8ff;display:flex;justify-content:space-between;align-items:center}.up-shop h4 span{opacity:.65;font-weight:700;cursor:pointer}
  .up-shop .sub{margin:0 2px 2px;font:600 10.5px/1.3 system-ui;color:#9eb0d0}
  .up-craft{display:grid;grid-template-columns:28px 1fr auto;gap:1px 8px;align-items:center;padding:6px 8px;border-radius:10px;background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.08);font:600 10.8px/1.3 system-ui,sans-serif;color:#dfe6f6}
  .up-craft .ic{grid-row:1/3;font-size:20px;text-align:center}.up-craft b{font-size:12px;color:var(--c)}.up-craft p{grid-column:2/4;margin:2px 0 0;opacity:.75}
  .up-craft .cost{display:flex;gap:7px;flex-wrap:wrap;font:700 10.5px system-ui,sans-serif}.up-craft .cost .lack{color:#ff8a7a}
  .up-craft button{grid-row:1/3;grid-column:3;background:var(--c);color:#10141f;border:0;border-radius:8px;padding:5px 9px;font:900 10.5px system-ui,sans-serif;cursor:pointer}.up-craft button[disabled]{opacity:.35;cursor:default}`;
  const el = (cls, parent = ui) => { const d = document.createElement('div'); d.className = 'wx ' + cls; parent.appendChild(d); return d; };
  const draftEl = el('up-draft'), pkTab = el('up-pktab', cx.tray || ui), teamEl = el('hi-drawer up-team'), hotEl = el('up-hot'), tabEl = el('up-tab', cx.tray || ui), shopEl = el('hi-drawer up-shop');
  const calloutEl = el('up-callout');
  calloutEl.title = 'Open Hero Perks (P) and pick a perk';
  calloutEl.addEventListener('click', (e) => { e.stopPropagation(); setTeam(true); });
  pkTab.dataset.tip = 'Spend level-up points on perks & see your build'; pkTab.setAttribute('aria-label', 'Perks (P)');
  tabEl.dataset.tip = 'Craft one-shot battle gadgets for keys 6–0'; tabEl.setAttribute('aria-label', 'Gadgets (V)');
  tabEl.innerHTML = cx.tray?.btn ? cx.tray.btn('gadgets', 'Gadgets', 'V') : '<span class="dk-i">⚗️</span><span class="dk-k">V</span>';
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
      draftHtml = `<div class="up-pickhdr"><div class="t"><b>PICK 1 OF ${U.offer.length}</b><small>${U.pending} to pick · ↑↓ Enter · 1–3</small></div><div><button type="button" data-rr="1" ${rerollsLeft() > 0 ? '' : 'disabled'}>🎲 Reroll (${Math.max(0, rerollsLeft())})</button><button type="button" data-auto="1" title="Auto-pick best perks for remaining points">⚡ Auto${U.pending > 1 ? ' All' : ''}</button></div></div><div class="up-dlist">${cards}</div>`;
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
    // a fresh hand of cards is dealt in: each card springs in from the right, a beat after the one above it
    const dealKey = U.offer && U.pending > 0 ? U.offer.map((p) => p.id).join(',') + '|' + U.pending : '';
    if (dealKey && dealKey !== dealt) {
      teamEl.querySelectorAll('.up-card').forEach((card, i) => springAnimate(card, 0, 1, (s) => ({ transform: `translateX(${(1 - s) * 70}px) scale(${0.78 + 0.22 * s})`, opacity: Math.max(0, Math.min(1, s * 1.4)) }), { stiffness: 240, damping: 15, delay: 60 + i * 85 }));
      focusMenu('perks', 0);
    }
    dealt = dealKey;
  };
  let dealt = '';
  const setTeam = (v) => {
    if (v) window.__closeDrawers?.('perks');
    U.teamOpen = !!v;
    teamEl.style.display = U.teamOpen ? 'flex' : 'none';
    pkTab.classList.toggle('open', U.teamOpen);
    if (!U.teamOpen) dealt = '';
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
      // A real blast: a fireball at the hero, and a visible shock front of dust and embers that rolls out over the ground at the same
      // 30 u/s the kills travel, so every enemy dies the moment the wall reaches it (survivors are shoved outward). No screen-sized
      // additive dome: the old r17 glow ball whited out the whole view.
      const y = gy(x, z), c = V(x, y + 0.6, z), RMAX = 17, SPD = 30;
      flash(c, { color: 0xffe0a0, k: 70, life: 0.6, dist: 20 }); dome(c, { r: 4.5, color: 0xffb060, life: 0.45, mult: 2.6 });
      explosion(c, 1.6, { color: 0xff9a3a }); ring(V(x, y + 0.1, z), { r: 7, color: 0xffd08a, life: 0.6, mult: 2.4 });
      shake(0.9); sfx.boom?.(1);
      let t = 0, acc = 0; const lite = gpuTier() === 'low' || gpuTier() === 'perf';
      spawn({ update(dt) {
        t += dt; acc += dt; const R = Math.min(RMAX, 2 + SPD * t);
        if (acc >= 0.04) {
          acc = 0; const n = Math.round(R * (lite ? 0.9 : 1.6)), o = rand(0, 6.283);
          for (let i = 0; i < n; i++) {
            const a = o + (i / n) * 6.283, px = x + Math.cos(a) * R, pz = z + Math.sin(a) * R, py = gy(px, pz);
            puff(V(px, py + 0.2, pz), { size: 0.9 + R * 0.05, grow: 1.8, life: 1.0, color: i % 2 ? 0x7d6f54 : 0x988a6e, a0: 0.5, vel: V(Math.cos(a) * 4, 0.7, Math.sin(a) * 4) });
            if (i % 3 === 0) sparks(V(px, py + 0.2, pz), { n: 1, speed: 4, dir: V(Math.cos(a), 0.5, Math.sin(a)), cone: 0.3, color: 0xffb050, mult: 4, life: 0.6, grav: 9, size: 0.6 });
          }
        }
        return R < RMAX;
      } });
      if (!guest()) for (const m of mobsNear(x, z, RMAX)) {
        const d = Math.hypot(m.x - x, m.z - z) || 1;
        after(d / SPD, () => { if (m.state === 'dead') return; C()?.towerHit(m, m.d.elite ? m.hp * 0.34 : 99999, { quiet: true }); if (m.state !== 'dead') { const k = 9 * (1 - d / (RMAX + 2)); m.kx = (m.kx || 0) + (m.x - x) / d * k; m.kz = (m.kz || 0) + (m.z - z) / d * k; } });
      }
    },
    well(x, z) {
      // Real FX Lab 3D Gravity Well Tornado — tightened size & crisp 6.5s duration for maximum readability & spectacle!
      const y = gy(x, z), R = 4.6, FH = 3.8, DUR = 6.5;
      const funnelR = (h) => 0.38 + h * 0.54;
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

      // 48 physical 3D tumbling rocks/pebbles orbiting the tornado (light pebbles lift high, heavy rocks stay low)
      const NB = 48, bitGeo = new THREE.BoxGeometry(0.14, 0.075, 0.11), bitMat = new THREE.MeshStandardMaterial({ color: 0x9a907a, roughness: 0.9 });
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
    // WAR BANNER. Anticipation: it is hurled down from the sky, cloth streaming upward, its shadow tightening on the ground.
    // Climax: the spiked pole drives into the earth (dust skirt, clods, embers) and the whole banner whips on a damped spring.
    // Aftermath: the cloth flaps in a gusting wind (lit, real normals), and courage visibly flows from it to every hero while it stands;
    // when it expires it topples over under its own weight, thuds, and sinks away.
    banner(x0, z0) {
      const x = x0 + 1.6, z = z0 - 0.8, y = gy(x, z), g = new THREE.Group(), mast = new THREE.Group(); g.position.set(x, y, z); g.add(mast);
      const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 }), gold = new THREE.MeshStandardMaterial({ color: 0xffd34d, metalness: 0.6, roughness: 0.35, emissive: 0x6a4200, emissiveIntensity: 0.6 });
      const clothMat = new THREE.MeshStandardMaterial({ color: 0xd8342e, roughness: 0.75, side: THREE.DoubleSide, emissive: 0x3a0604, emissiveIntensity: 0.4 });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 3.4, 8), wood); pole.position.y = 1.7; pole.castShadow = true; mast.add(pole);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.6, 6), wood); bar.rotation.z = Math.PI / 2; bar.position.set(0.75, 3.33, 0); mast.add(bar);
      const cgeo = new THREE.PlaneGeometry(1.5, 0.95, 12, 6); cgeo.translate(0.75, 0, 0);
      const cloth = new THREE.Mesh(cgeo, clothMat); cloth.position.set(0, 2.83, 0); cloth.castShadow = true; mast.add(cloth);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.32, 8), gold); tip.position.y = 3.56; mast.add(tip);
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTex, color: 0x000000, transparent: true, opacity: 0, depthWrite: false }));
      shadow.position.set(x, y + 0.03, z); things.add(shadow);
      const H0 = 9; g.position.y = y + H0; things.add(g);
      const base = cgeo.attributes.position.array.slice();
      let vy = -6, t = 0, landed = false, tl = 0, pulse = 0.4, flow = 0, ember = 0;
      const sp = { ax: 0, az: 0, vx: 0, vz: 0 }, fall = { on: false, th: 0, w: 0, dir: rand(0, 6.283), thud: false, sink: 0 };
      if (!guest()) C().mods.surge = Math.max(C().mods.surge, 25); const fx = { dead: false };
      sfx.whoosh?.();
      const dispose = () => { things.remove(g); things.remove(shadow); g.traverse((o) => o.geometry?.dispose()); for (const m of [wood, gold, clothMat, shadow.material]) m.dispose(); shadow.geometry.dispose(); fx.dead = true; };
      spawn({ update(dt) {
        t += dt; if (fx.dead) return false;
        if (!landed) {
          vy -= 34 * dt; g.position.y += vy * dt;
          const h = Math.max(0, g.position.y - y) / H0; shadow.material.opacity = 0.55 * (1 - h); shadow.scale.setScalar(0.5 + 1.6 * h);
          if ((ember -= dt) <= 0) { ember = 0.03; gpuFx.emitGlow(x + rand(-0.1, 0.1), g.position.y + 3.4, z + rand(-0.1, 0.1), rand(-0.4, 0.4), 3 + rand(0, 2), rand(-0.4, 0.4), 0.45, 0.16, 0xffb050, 3, 0, 0.5, -0.5); }
          if (g.position.y <= y - 0.25) {
            landed = true; g.position.y = y - 0.25; things.remove(shadow);
            sp.vx = rand(-1, 1) * 5; sp.vz = rand(2.5, 4) * (Math.random() < 0.5 ? -1 : 1);
            shake(0.5); sfx.boom?.(0.45); sfx.thud?.();
            flash(V(x, y + 1.2, z), { color: 0xff6a4a, k: 14, life: 0.35, dist: 6 });
            ring(V(x, y, z), { r: 5.5, color: 0xffa07a, life: 0.6, mult: 1.6 });
            debris(V(x, y + 0.2, z), { n: 18, speed: 5.5, size: 0.13, colors: [0x6b4a2a, 0x4f3a24, 0x4f8f3a] });
            for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; puff(V(x + Math.cos(a) * 0.3, y + 0.15, z + Math.sin(a) * 0.3), { size: 0.55, grow: 2, life: 1.1, color: 0x8a7a5c, a0: 0.45, vel: V(Math.cos(a) * 2.6, 0.5, Math.sin(a) * 2.6) }); }
            sparks(V(x, y + 0.3, z), { n: 18, speed: 5, dir: V(0, 1, 0), cone: 0.9, color: 0xffc070, mult: 3.5, life: 0.8, grav: 12 });
          }
        } else if (!fall.on) {
          tl += dt;
          // the mast whips on a stiff damped spring after the slam
          sp.vx += (-140 * sp.ax - 5 * sp.vx) * dt; sp.vz += (-140 * sp.az - 5 * sp.vz) * dt; sp.ax += sp.vx * dt; sp.az += sp.vz * dt;
          mast.rotation.set(sp.ax * 0.1, 0, sp.az * 0.1);
          if (tl > 0.15 && (pulse -= dt) <= 0) {
            pulse = 2.2; poolGlow(V(x, y, z), 3.2, 1.1, 0.3, 0xff6a5a);
            for (const h of heroes()) { const hy = gy(h.x, h.z); if (Math.hypot(h.x - x, h.z - z) < 14) sparks(V(h.x, hy + 0.2, h.z), { n: 4, speed: 1.8, dir: V(0, 1, 0), cone: 0.4, color: 0xff9a8a, mult: 3.5, life: 0.7, grav: -1.5, size: 0.5 }); }
          }
          // courage flows from the banner to every hero while it stands: motes drift along to them
          if ((flow -= dt) <= 0) {
            flow = 0.35;
            for (const h of heroes()) {
              const hy = gy(h.x, h.z) + 1.1, L = Math.min(1.6, Math.max(0.5, Math.hypot(h.x - x, h.z - z) / 7)), sx = x + rand(0.2, 1.3), sy = y + 2.85 + rand(-0.3, 0.3);
              gpuFx.emitGlow(sx, sy, z, (h.x - sx) / L, (hy - sy) / L, (h.z - z) / L, L, 0.14, 0xff8a6a, 2.6, 0, 0, -0.3);
            }
          }
          if (t > 25) { fall.on = true; fall.w = 0.4; }
        } else {
          // toppling under its own weight, then a thud and it sinks away
          if (!fall.thud) {
            fall.w += 7 * Math.sin(Math.max(0.05, fall.th)) * dt; fall.th += fall.w * dt;
            if (fall.th >= Math.PI / 2 - 0.05) { fall.th = Math.PI / 2 - 0.05; fall.thud = true; sfx.thud?.(); const tx = x + Math.cos(fall.dir) * 2.6, tz = z + Math.sin(fall.dir) * 2.6; puff(V(tx, gy(tx, tz) + 0.15, tz), { size: 0.8, grow: 2, life: 1.2, color: 0x8a7a5c, a0: 0.45, rise: 0.4 }); debris(V(tx, gy(tx, tz) + 0.2, tz), { n: 6, speed: 3, size: 0.1 }); }
          } else { fall.sink += dt; g.position.y = y - 0.25 - fall.sink * fall.sink * 1.6; if (fall.sink > 1.0) { dispose(); return false; } }
          mast.rotation.set(Math.sin(fall.dir) * fall.th, 0, -Math.cos(fall.dir) * fall.th);
        }
        // cloth: streams upward while it falls; afterwards a travelling wave driven by a gusting wind, plus the mast's own whip
        const pa = cgeo.attributes.position, A = pa.array, gust = 0.7 + 0.3 * Math.sin(t * 0.9) * Math.sin(t * 2.3 + 1), whip = landed ? (sp.vx + sp.vz) * 0.05 : 0;
        for (let i = 0; i < A.length; i += 3) {
          const u = base[i] / 1.5, v = base[i + 1];
          if (!landed) { A[i] = base[i] * 0.55; A[i + 1] = v + u * 0.75 + Math.sin(t * 30 + u * 6) * 0.05; A[i + 2] = Math.sin(t * 22 - u * 7) * 0.12 * u; }
          else { A[i] = base[i] * (1 - 0.06 * u * gust); A[i + 1] = v - u * u * 0.12 * (1 - gust) + Math.sin(t * 5 - u * 4) * 0.035 * u; A[i + 2] = (Math.sin(t * 6.5 * gust - u * 5 + v * 1.5) * 0.2 * gust + whip) * u; }
        }
        pa.needsUpdate = true; cgeo.computeVertexNormals();
        return true;
      } });
      U.fx.push(fx);
    },
    // MEND PULSE. Anticipation: green light is drawn in from the air around you into your hands. Climax: it bursts, and a healing
    // orb flies along a high arc to every hero and every damaged structure (nearest first). Aftermath: each one is healed the
    // moment its orb lands (the HP really changes then), with a rising swirl on the target.
    mend(x, z) {
      sfx.chime?.(); const l = getLeader() || { x, z }, y0 = gy(l.x, l.z), c = V(l.x, y0 + 1.1, l.z), GREEN = 0x7dffa0;
      for (let i = 0; i < 26; i++) { const a = rand(0, 6.283), r = rand(1.2, 2.2), py = c.y + rand(-0.9, 0.9), L = rand(0.3, 0.45); gpuFx.emitGlow(c.x + Math.cos(a) * r, py, c.z + Math.sin(a) * r, -Math.cos(a) * r / L, (c.y - py) / L, -Math.sin(a) * r / L, L, 0.13, GREEN, 3, 0, 0, -0.5); }
      poolGlow(V(l.x, y0, l.z), 2.4, 0.9, 0.35, GREEN);
      const targets = [];
      for (const P of C().players) if (!P.H.dead) { const e = P.host ? getLeader() : P.ent; if (e) targets.push({ kind: 'hero', P, e, pos: () => V(e.x, gy(e.x, e.z) + 1.0, e.z) }); }
      for (const S of built()) targets.push({ kind: 'bld', S, pos: () => V(S.x, S.t.y + (S.def?.h || 1.5) * 0.6, S.z) });
      const post = EC()?.post; if (post?.built && !post.dead) targets.push({ kind: 'post', p: post, pos: () => V(post.t.x, post.t.y + 2, post.t.z) });
      for (const T of targets) T.d = T.pos().distanceTo(c);
      targets.sort((a, b) => a.d - b.d);
      after(0.42, () => {
        dome(c, { r: 1.1, color: GREEN, life: 0.3, mult: 1.8 }); ring(V(l.x, y0, l.z), { r: 2.8, color: GREEN, life: 0.6, mult: 2, dust: false });
        flash(c, { color: GREEN, k: 10, life: 0.4, dist: 5 }); sfx.ping?.(1.2);
        const orbs = targets.map((T, i) => ({ T, t: -Math.min(0.5, i * 0.012), dur: Math.max(0.35, Math.min(1.4, T.d / 11)), from: c.clone(), side: rand(-1, 1), done: false }));
        const busy = orbs.length > 30;
        let fr = 0;
        spawn({ update(dt) {
          fr++; let live = 0;
          for (const o of orbs) {
            if (o.done) continue; live++; o.t += dt; if (o.t < 0) continue;
            const u = Math.min(1, o.t / o.dur), to = o.T.pos(), mx = (o.from.x + to.x) / 2, mz = (o.from.z + to.z) / 2, my = Math.max(o.from.y, to.y) + 1.2 + o.T.d * 0.22;
            const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), cc = u * u, sw = Math.sin(Math.PI * u) * o.side * 0.6;
            const px = o.from.x * a + mx * b + to.x * cc + sw, py = o.from.y * a + my * b + to.y * cc, pz = o.from.z * a + mz * b + to.z * cc - sw;
            if (!busy || (fr & 1)) { gpuFx.emitGlow(px, py, pz, rand(-0.3, 0.3), rand(-0.2, 0.4), rand(-0.3, 0.3), 0.4, 0.12, GREEN, 2.6, 0, 1, -0.6); gpuFx.emitGlow(px, py, pz, 0, 0, 0, 0.05, 0.3, 0xd8ffe4, 2.4, 0, 0, 0); }
            if (u >= 1) {
              o.done = true; const T = o.T, yy = to.y;
              if (T.kind === 'hero') { const P = T.P; if (!P.H.dead) { const h = Math.round(P.H.max * 0.35); if (!guest()) P.H.hp = Math.min(P.H.max, P.H.hp + h); popText(V(to.x, yy + 1.4, to.z), '+' + h, { color: '#9dffb8', size: 0.35 }); } }
              else if (T.kind === 'bld') { if (!guest() && !T.S.dead) T.S.hp = Math.min(T.S.max, T.S.hp + T.S.max * 0.35); }
              else if (!guest() && !T.p.dead) T.p.hp = Math.min(EC().postMax, T.p.hp + EC().postMax * 0.35);
              const fy = T.kind === 'hero' ? gy(to.x, to.z) : (T.kind === 'bld' ? T.S.t.y : T.p.t.y);
              ring(V(to.x, fy, to.z), { r: T.kind === 'post' ? 3.4 : 1.8, color: GREEN, life: 0.6, mult: 2, dust: false });
              sparks(V(to.x, fy + 0.3, to.z), { n: 10, speed: 2.4, dir: V(0, 1, 0), cone: 0.45, color: 0x9dffb8, mult: 3.5, life: 1.0, grav: -1.5, size: 0.55 });
            }
          }
          return live > 0;
        } });
      });
    },
    // OVERDRIVE. Anticipation: crackling yellow energy is sucked into the hero, and the ground glows hot. Climax: bolts leap off the
    // hero and a charge wave runs out across the base, jolting each tower as it arrives (nearest first). Aftermath, for 20 s: towers
    // shed rising embers and the odd crackle, heroes carry a hot ground glow with sparks climbing their bodies; it sputters at the end
    // and the towers vent a puff of steam.
    drive(x, z) {
      const m = C().mods; if (!guest()) { m.drive = 20; C().reapply(); } sfx.zap?.(); const fx = { dead: false }, Y = 0xffe066;
      const l = getLeader() || { x, z }, y0 = gy(l.x, l.z), c = V(l.x, y0 + 1.0, l.z);
      for (let i = 0; i < 30; i++) { const a = rand(0, 6.283), r = rand(1.4, 2.6), py = c.y + rand(-0.8, 1.2), L = rand(0.25, 0.4); gpuFx.emitGlow(c.x + Math.cos(a) * r, py, c.z + Math.sin(a) * r, -Math.cos(a) * r / L, (c.y - py) / L, -Math.sin(a) * r / L, L, 0.1, Y, 3.5, 0, 0, -0.4, 0, 0, 0.03); }
      poolGlow(V(l.x, y0, l.z), 1.6, 0.8, 0.28, 0xffa020);
      let t = 0, hc = 0, tc = 0, zap = 0, burst = false; const shocked = new Set();
      spawn({ update(dt) {
        t += dt; if (fx.dead) return false;
        if (!burst && t >= 0.4) {
          burst = true; sfx.zap?.();
          for (let i = 0; i < 3; i++) { const a = rand(0, 6.283); lightning(c.clone(), V(c.x + Math.cos(a) * 1.3, c.y + rand(0.9, 1.8), c.z + Math.sin(a) * 1.3), { color: 0xffc830, thick: 0.045, segs: 6, branches: 0, glow: 0.35, life: 0.2 }); }
          flash(c, { color: 0xffb030, k: 8, life: 0.3, dist: 5 }); ring(V(l.x, y0, l.z), { r: 3.6, color: 0xffc040, life: 0.6, mult: 1.6 });
          sparks(c, { n: 26, speed: 6, color: 0xffc040, mult: 3.2, life: 0.8, grav: 10 });
        }
        if (burst) {
          // the charge wave reaches each tower at 22 u/s from the hero
          const R = (t - 0.4) * 22;
          for (const S of built()) {
            if (S.type === 'wall' || shocked.has(S)) continue;
            if (Math.hypot(S.x - l.x, S.z - l.z) > R) continue;
            shocked.add(S); const top = V(S.x, S.t.y + (S.def?.h || 1.5) + 0.2, S.z);
            lightning(top, V(S.x + rand(-0.8, 0.8), S.t.y + 0.1, S.z + rand(-0.8, 0.8)), { color: 0xffc830, thick: 0.05, segs: 6, branches: 0, glow: 0.4, life: 0.2 });
            sparks(top, { n: 10, speed: 4, color: Y, mult: 4, life: 0.6, grav: 10 });
          }
        }
        const end = t > 18 ? (t > 19.4 ? 0.15 : 0.5) : 1, on = Math.random() < end; // sputters at the end
        if ((tc -= dt) <= 0 && burst) {
          tc = 0.15;
          for (const S of built()) {
            if (S.type === 'wall' || !on) continue;
            const h = S.t.y + (S.def?.h || 1.5);
            gpuFx.emitGlow(S.x + rand(-0.35, 0.35), h, S.z + rand(-0.35, 0.35), rand(-0.2, 0.2), rand(0.8, 1.6), rand(-0.2, 0.2), rand(0.7, 1.1), 0.09, Math.random() < 0.5 ? Y : 0xffa040, 3, -0.6, 0.6, -0.4);
          }
          if ((zap -= 0.15) <= 0) { zap = rand(0.3, 0.7); const list = built().filter((S) => S.type !== 'wall'); const S = list[(Math.random() * list.length) | 0]; if (S && on) { const top = V(S.x, S.t.y + (S.def?.h || 1.5) + 0.1, S.z); lightning(top, top.clone().add(V(rand(-0.7, 0.7), rand(-0.9, -0.3), rand(-0.7, 0.7))), { color: 0xffc830, thick: 0.04, segs: 5, branches: 0, glow: 0.35, life: 0.16 }); } }
        }
        if ((hc -= dt) <= 0) {
          hc = 0.3;
          for (const h of heroes()) {
            const hy = gy(h.x, h.z); if (on) poolGlow(V(h.x, hy, h.z), 1.1, 0.6, 0.16, 0xffa020);
            for (let i = 0; i < (on ? 3 : 0); i++) { const a = rand(0, 6.283); gpuFx.emitGlow(h.x + Math.cos(a) * 0.35, hy + rand(0.1, 0.5), h.z + Math.sin(a) * 0.35, -Math.sin(a) * 0.5, rand(1.2, 2), Math.cos(a) * 0.5, 0.6, 0.08, Y, 3.2, 0, 0.4, -0.5); }
          }
        }
        if (t >= 20 || !C()?.on) {
          for (const S of built()) if (S.type !== 'wall') puff(V(S.x, S.t.y + (S.def?.h || 1.5) + 0.2, S.z), { size: 0.5, grow: 2, life: 1.2, color: 0xc8c8c8, a0: 0.35, rise: 1.2 });
          fx.dead = true; return false;
        }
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
  const burst = (n, R, r) => 'M' + Array.from({ length: n * 2 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / n, d = i % 2 ? r : R; return `${(12 + Math.cos(a) * d).toFixed(2)} ${(12 + Math.sin(a) * d).toFixed(2)}`; }).join('L') + 'Z';
  const GADGET_ICO = {
    nova: `<path d="${burst(8, 10.2, 4.4)}" fill-opacity=".45"/><circle cx="12" cy="12" r="2.6" fill-opacity="1" stroke="none"/>`,
    well: '<path d="M12 12.4a1.6 1.6 0 1 1 1.6-1.6 3.4 3.4 0 0 1-3.4 3.4 5 5 0 0 1-5-5 6.6 6.6 0 0 1 6.6-6.6 8.2 8.2 0 0 1 8.2 8.2 9.6 9.6 0 0 1-9.6 9.6" fill="none" stroke-width="2.2"/>',
    banner: '<path d="M6 21.5V2.8" fill="none" stroke-width="2.4"/><path d="M6 4h12l-3.2 4.2L18 12.4H6z" fill-opacity=".6"/>',
    mend: '<path d="M12 20.6s-8.2-5-8.2-10.6A4.5 4.5 0 0 1 12 7.4a4.5 4.5 0 0 1 8.2 2.6c0 5.6-8.2 10.6-8.2 10.6z" fill-opacity=".4"/><path d="M12 10.4v5.4M9.3 13.1h5.4" fill="none" stroke-width="2.3"/>',
    drive: '<path d="M13.6 2.4 4.8 13.6h6.3l-1.6 8 8.8-11.3h-6.4z" fill-opacity=".6"/>',
  };
  const gadgetSvg = (id) => `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="currentColor">${GADGET_ICO[id] || GADGET_ICO.nova}</svg>`;
  const dockHot = () => {
    // the gadgets ride inside the ability dock as its right-hand section; without a dock they stay a free-floating strip
    const dock = stage?.querySelector('.cb-dock');
    if (dock && hotEl.parentElement !== dock) dock.appendChild(hotEl);
    else if (!dock && hotEl.parentElement !== ui) ui.appendChild(hotEl);
  };
  const renderHot = () => {
    const key = CRAFTS.map((d) => have(d.id)).join(',') + unlocked(); if (renderHot.k === key) return; renderHot.k = key;
    dockHot();
    hotEl.innerHTML = `<h6>Gadgets</h6><div class="row">${CRAFTS.map((d, i) => { const n = have(d.id); return `<div class="up-slot ${n ? 'has' : ''}" data-id="${d.id}" style="--c:${d.color}" aria-label="${esc(d.name)} (${KEYNAME[i]})">${gadgetSvg(d.id)}<kbd>${KEYNAME[i]}</kbd>${n ? `<em>${n}</em>` : ''}<div class="tip"><b>${esc(d.name)}<span>${KEYNAME[i]}</span></b>${esc(d.desc)}<i>${n ? `${n} ready · press ${KEYNAME[i]} or click` : 'None yet · click to craft (V)'}</i></div></div>`; }).join('')}</div>`;
    hotEl.querySelectorAll('.up-slot').forEach((s) => { s.onclick = (e) => { e.stopPropagation(); if (have(s.dataset.id)) use(s.dataset.id); else setShop(true); }; });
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

  // ---------------------------------------------------------------- level-up moment (the local human only; AI heroes pick silently)
  // A tight, hero-sized moment (~1.1 s) that never covers the battlefield: a narrow gold shaft shoots up through the hero and thins fast,
  // three thin gold halos spring open at the feet (overshoot), sweep up the body and collapse into the chest with a small pop of light,
  // a low pressure wave kicks dust off the ground, and a warm point light (short range) lights the hero for a beat. Particles stay within
  // ~1.5 m and live < 0.7 s. On screen: a short springy "LEVEL N!" near the top, then a breathing callout until every perk is picked.
  // The column, halos and their materials are built once and reused by every level-up (no per-event materials or shader programs).
  const LV = { last: 0, titleT: 0, call: false, callKey: '', placeT: 0, pend: 0 };
  const cl01 = (v) => Math.max(0, Math.min(1, v));
  const LH = [{ R: 0.62, top: 0.42, d: 0 }, { R: 0.5, top: 0.8, d: 0.07 }, { R: 0.4, top: 1.18, d: 0.14 }];
  let LR = null;
  const levelRig = () => {
    if (LR) return LR;
    const col = lightColumn(things, { color: 0xffd070, r: 0.24, h: 2.3, gain: 0.5 });
    const geo = new THREE.PlaneGeometry(2.6, 2.6);
    const halos = LH.map(() => {
      const mat = new THREE.MeshBasicMaterial({ map: softRingTex, color: 0xffc040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      const m = new THREE.Mesh(geo, mat); m.visible = false; things.add(m);
      return { m, mat, s: 0, v: 0, y: 0, popped: false };
    });
    LR = { col, halos, t: 9, x: 0, z: 0, mote: 0, tip: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) };
    spawn({ update(dt) {
      const R = LR; if (R.t > 1.2) return true;
      R.t += dt; const t = R.t, h = getLeader(); if (h) { R.x = h.x; R.z = h.z; }
      const yy = gy(R.x, R.z);
      // shaft: snaps up in 0.12 s, then thins and fades exponentially; gone by ~0.8 s
      const grow = 1 - (1 - cl01(t / 0.12)) ** 3, w = 0.35 + 0.65 * Math.exp(-t * 5.5);
      R.col.g.position.set(R.x, yy, R.z); R.col.g.scale.set(w, Math.max(0.01, grow), w);
      R.col.k = t < 0.06 ? t / 0.06 : Math.exp(-(t - 0.06) * 5.2);
      if (R.col.k < 0.01) R.col.k = 0;
      // halos: radius is a spring that overshoots open, then snaps shut into the chest; the lift eases up the body
      for (let i = 0; i < 3; i++) {
        const H = R.halos[i], P = LH[i], u = t - P.d;
        if (u < 0) continue;
        const closing = u > 0.5, target = closing ? 0 : P.R, kS = closing ? 520 : 300;
        H.v += (-kS * (H.s - target) - (closing ? 30 : 11) * H.v) * dt; H.s += H.v * dt;
        const lift = 1 - (1 - cl01(u / 0.5)) ** 3, yT = closing ? 0.62 : 0.06 + lift * P.top;
        H.y += (yT - H.y) * cl01(dt * (closing ? 16 : 60));
        H.m.visible = H.s > 0.02;
        H.m.position.set(R.x, yy + H.y, R.z);
        H.m.scale.setScalar(Math.max(0.01, H.s));
        H.m.rotation.set(-Math.PI / 2 + Math.sin(u * 9 + i) * 0.1 * (1 - cl01(u / 0.6)), 0, H.m.rotation.z + dt * (2 + i));
        H.mat.color.setHex(0xffc040).multiplyScalar(0.9 + 0.8 * Math.exp(-u * 6) + (closing ? 0.5 * cl01((u - 0.5) / 0.15) : 0));
        H.mat.opacity = closing ? cl01(H.s / 0.12) : 1;
        if (closing && !H.popped && H.s < 0.1) {
          H.popped = true; R.tip.set(R.x, yy + 0.62, R.z);
          star(R.tip, { size: 0.32 + i * 0.06, color: 0xffe9a8, mult: 2.4, life: 0.32, v: R.up });
          sparks(R.tip, { n: 4 + i * 2, speed: 1.7, color: 0xffd98a, mult: 3.2, life: 0.4, grav: 5, size: 0.42 });
        }
      }
      // a few motes ride the shaft up while it is bright
      if (t < 0.45 && (R.mote += dt) > 0.03) {
        R.mote = 0; const a = Math.random() * 6.283, rr = 0.12 + Math.random() * 0.22;
        R.tip.set(R.x + Math.cos(a) * rr, yy + 0.1 + Math.random() * 0.3, R.z + Math.sin(a) * rr);
        sparks(R.tip, { n: 1, speed: 1.6, dir: R.up, cone: 0.15, color: 0xffe08a, mult: 3, life: 0.5, grav: -1.5, size: 0.34 });
      }
      if (t > 1.2) { R.col.k = 0; for (const H of R.halos) H.m.visible = false; }
      return true;
    } });
    return LR;
  };
  const levelMoment = () => {
    const l = getLeader(); if (!l || l.c?.wrap?.visible === false) return;
    const now = performance.now(); if (now - LV.last < 450) return; LV.last = now;
    const R = levelRig(), y0 = gy(l.x, l.z);
    if (R.col.g.parent !== things) things.add(R.col.g); // a run reset may have emptied the group
    R.t = 0; R.x = l.x; R.z = l.z; R.mote = 0;
    for (const H of R.halos) { H.s = 0.12; H.v = 0; H.y = 0.06; H.popped = false; if (H.m.parent !== things) things.add(H.m); }
    flash(V(l.x, y0 + 0.9, l.z), { color: 0xffd27a, k: 7, life: 0.45, dist: 3.2 });
    ring(V(l.x, y0 + 0.08, l.z), { r: 1.0, color: 0xffd34d, life: 0.42, mult: 1.6 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 6.283 + Math.random() * 0.5, sp = 1.1 + Math.random() * 0.6;
      puff(V(l.x + Math.cos(a) * 0.3, y0 + 0.08, l.z + Math.sin(a) * 0.3), { size: 0.22, grow: 1.7, life: 0.7, color: 0xb9ad8a, a0: 0.3, vel: V(Math.cos(a) * sp, 0.25, Math.sin(a) * sp) });
    }
    sparks(V(l.x, y0 + 0.25, l.z), { n: 10, speed: 3.4, dir: V(0, 1, 0), cone: 0.28, color: 0xffe08a, mult: 3.5, life: 0.5, grav: 11, size: 0.48 });
    sfx.whoosh?.();
  };  const titleEl = el('up-lvl'); titleEl.style.display = 'none';
  const showTitle = (lvl, perk) => {
    for (const a of titleEl.getAnimations()) a.cancel();
    clearTimeout(LV.titleT);
    titleEl.innerHTML = `<b>LEVEL ${lvl}!</b><span>${perk ? '⭐ New perk to pick · press <kbd>P</kbd>' : '⚔ +DMG · ♥ +HP · ⏱ Faster CDs'}</span>`;
    titleEl.style.display = 'block';
    springAnimate(titleEl, 0.2, 1, (s) => ({ transform: `translateX(-50%) translateY(${(1 - s) * -46}px) scale(${s})`, opacity: cl01(s * 1.6) }), { stiffness: 300, damping: 12 });
    LV.titleT = setTimeout(() => {
      const a = titleEl.animate([{ opacity: 1, transform: 'translateX(-50%) scale(1)' }, { opacity: 0, transform: 'translateX(-50%) translateY(-26px) scale(.86)' }], { duration: 320, easing: 'cubic-bezier(.5,0,.9,.4)', fill: 'forwards' });
      a.onfinish = () => { titleEl.style.display = 'none'; a.cancel(); };
    }, 1750);
  };
  // the combat layer's flat "LEVEL N" banner is replaced by the title above for the local hero
  const dropOldBanner = () => { for (const b of (stage || document).querySelectorAll('.cb-banner')) if (/^LEVEL \d+$/.test(b.querySelector('b')?.textContent || '')) b.remove(); };
  const placeCallout = () => {
    // docked: the chip lives inside the ability dock (its transformed box is the containing block), right edge 12px left of the bar and
    // vertically centred on it, so it follows the dock at every screen size and UI scale with no measuring
    const dock = stage?.querySelector('.cb-dock');
    if (dock) { if (calloutEl.parentElement !== dock) dock.appendChild(calloutEl); calloutEl.classList.add('docked'); }
    else if (calloutEl.classList.contains('docked')) { calloutEl.classList.remove('docked'); ui.appendChild(calloutEl); }
  };
  const renderCallout = (live, dt) => {
    const c = C(), st = me(), want = live && U.pending > 0 && !U.teamOpen && !!st && !st.ai && !c?.extracted && !c?.run?.over;
    if (!want) { if (LV.call) { LV.call = false; calloutEl.style.display = 'none'; } return; }
    const key = `${U.pending}|${(U.offer || []).map((p) => p.id).join(',')}`;
    if (key !== LV.callKey) {
      LV.callKey = key;
      const hot = U.pending >= 3; calloutEl.classList.toggle('hot', hot);
      calloutEl.innerHTML = `<i class="ic">⭐</i><span>${hot ? 'Pick perks' : `${U.pending} perk${U.pending > 1 ? 's' : ''}`}</span><kbd>P</kbd>${hot ? `<b class="ct">${U.pending}</b>` : ''}`;
    }
    if (!LV.call) {
      LV.call = true; calloutEl.style.display = 'flex'; placeCallout(); LV.placeT = 0.5;
      springAnimate(calloutEl, 0, 1, (s) => ({ transform: `translate(-100%,-50%) translateX(${(1 - s) * 18}px) scale(${0.7 + 0.3 * s})`, opacity: cl01(s * 1.4) }), { stiffness: 260, damping: 15, delay: 350 });
    }
    if ((LV.placeT -= dt) <= 0) { LV.placeT = 0.5; placeCallout(); }
    // backlog hop: lifted, then dropped back on a spring (slight squash on landing) every ~8 s
    if (U.pending >= 3 && (LV.hopT = (LV.hopT ?? 3) - dt) <= 0) { LV.hopT = 8; springAnimate(calloutEl, 1, 0, (s) => ({ transform: `translate(-100%,-50%) translateY(${(-14 * s).toFixed(2)}px) scale(${(1 + 0.08 * s).toFixed(3)}, ${(1 + 0.08 * s + (s < 0 ? 0.1 * s : 0)).toFixed(3)})` }), { stiffness: 320, damping: 11 }); }
  };

  // ---------------------------------------------------------------- every frame
  const clear = () => {
    U.stacks = {}; U.pending = 0; U.offer = null; U.inv = {}; U.level = 0; U.rerolled = 0; U.seq = 0; U.fresh = 0; setShop(false); setTeam(false); renderHot.k = ''; shopKey = '';
    LV.call = false; LV.callKey = ''; LV.pend = 0; calloutEl.style.display = 'none'; clearTimeout(LV.titleT); titleEl.style.display = 'none';
  };
  onTick((dt) => {
    const c = C(); if (!c) return; const live = !!c.on && active();
    const showHud = live && unlocked();
    // Dock icons stay ALWAYS visible when unlocked (never disappear when opening a drawer!)
    tabEl.style.display = showHud ? 'flex' : 'none';
    hotEl.style.display = showHud ? 'flex' : 'none';
    if (showHud && (U.ct = (U.ct || 0) - dt) <= 0) {
      // V badge: how many gadgets you could craft right now
      U.ct = 0.5; const n = CRAFTS.filter((d) => EC().canPay(d.cost) && have(d.id) < 9).length, k = String(n);
      if (tabEl.dataset.k !== k) { tabEl.dataset.k = k; if (cx.tray?.btn) tabEl.innerHTML = cx.tray.btn('gadgets', 'Gadgets', 'V', n || '', 'background:#c9a8ff;color:#1a0f2e'); }
    }
    // Single clean writer for Perks button — badge shows ONLY unspent points (zero flicker!)
    pkTab.style.display = live ? 'flex' : 'none';
    const pkKey = `${U.pending}|${U.teamOpen}`;
    if (pkTab.dataset.k !== pkKey) {
      pkTab.dataset.k = pkKey;
      pkTab.innerHTML = cx.tray?.btn ? cx.tray.btn('perks', 'Perks', 'P', U.pending > 0 ? '+' + U.pending : '') : `<span class="dk-i">⭐</span><span class="dk-k">P</span>${U.pending > 0 ? `<span class="dk-b">+${U.pending}</span>` : ''}`;
      pkTab.classList.toggle('has-pts', U.pending > 0);
      if (U.pending > LV.pend && live) springAnimate(pkTab, 1.5, 1, (s) => ({ scale: String(s) }), { stiffness: 380, damping: 10 });
      LV.pend = U.pending;
    }
    renderCallout(live, dt);
    if (!live) { if (U.teamOpen) setTeam(false); if (U.shopOpen) setShop(false); return; }
    if ((U.tt = (U.tt || 0) - dt) <= 0) { U.tt = 0.4; if (U.teamOpen) renderTeam(false); }
    if (U.shopOpen) { if (!unlocked()) setShop(false); else renderShop(false); }
    if (showHud) renderHot();
  });
  C()?.onWorld?.((type, d) => {
    if (type === 'reset') clear();
    else if (type === 'level') {
      U.level = d.lvl; const st = me();
      if (st && !st.ai) {
        U.pending = owed(st, d.lvl); if (U.pending > 0 && !U.offer) nextOffer(); else showDraft();
        if (C()?.on && active() && !C().extracted) { levelMoment(); showTitle(d.lvl, U.pending > 0); dropOldBanner(); }
      }
      aiCatchUp();
    }
  });

  const api = {
    PERKS, CRAFTS, gadgetSvg, stacks: () => U.stacks, inv: () => U.inv, craft, use, pick, apply: (id) => apply(id, C().my, true), fx: (id, x, z) => EFX[id]?.(x, z), clear, levelFx: () => { LV.last = 0; levelMoment(); }, pendingPerks: () => U.pending || 0,
    grant: (id) => { if (!CRAFTS.some((d) => d.id === id)) return false; U.inv[id] = Math.min(9, have(id) + 1); syncInv(); renderHot(); return true; },
    on: (f) => listeners.push(f), get offer() { return U.offer; }, get shop() { return U.shopOpen; }, setShop, setTeam,
  };
  window.__upgrades = api; // dev/test hook (FX checks, harnesses)
  return api;
};
