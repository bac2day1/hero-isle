// Purpose-built AAA In-Game HUD:
// - Unified 40px Top Bar + 4px Team XP progress line (always live — never stuck at zeros!)
// - Top-Right Minimap Wave & Match Timer header (snapped cleanly to minimap width)
// - Dual-State Top-Left Squad & Mission Frame (press L or click header to toggle Compact <-> Expanded)
import { onTick, sfx, camera, V } from './fx-core.js';
import { heroIconSvg } from './fx-heroes.js';
import { SQUAD_MODES, squadCmd, setSquadMode, getHeroRole, cycleHeroRole, heroStrengthOf, botBudget } from './fx-ai.js';
import { getDifficulty } from '../sim/mutators.js';
import { postTierOf, heroCapForPost } from '../sim/progression.js';
import { RES } from '../sim/world-gen.js';
import { initTuning } from './fx-tuning.js';

const ROLE_BADGE = { auto: '', defend: '🛡', gather: '🪓', rally: '🧲' };
const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
const dirArrow = (dx, dz) => ARROWS[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8];
const statusIcon = (s = '', dead = false, pct = 100) => {
  if (dead) return '💀';
  if (pct < 35) return '⚠️';
  const t = s.toLowerCase();
  if (/extract|beam/.test(t)) return '🛸';
  if (/reviv/.test(t)) return '✚';
  if (/heal|retreat|flee|regroup|rest/.test(t)) return '🏃';
  if (/colossus|raid boss/.test(t)) return '🌋';
  if (/mini|warlord|wookar|boss/.test(t)) return '👹';
  if (/portal|seal/.test(t)) return '🌀';
  if (/defend|guard|hold|peel|flank|cover/.test(t)) return '🛡️';
  if (/dodg/.test(t)) return '💨';
  if (/focus|target/.test(t)) return '🎯';
  if (/fight|attack|kite|combat|slay|camp/.test(t)) return '⚔️';
  if (/repair|fix/.test(t)) return '🔧';
  if (/build|site|post/.test(t)) return '🏗️';
  if (/deliver|carry/.test(t)) return '📦';
  if (/wood|chop/.test(t)) return '🪓';
  if (/stone/.test(t)) return '🪨';
  if (/copper/.test(t)) return '🟠';
  if (/iron/.test(t)) return '⚙️';
  if (/silver/.test(t)) return '⚪';
  if (/gold/.test(t)) return '🟡';
  if (/chest|cache|loot/.test(t)) return '🎁';
  if (/gem/.test(t)) return '💎';
  if (/mine|ore|gather|harvest/.test(t)) return '⛏️';
  if (/scout|explor|fog/.test(t)) return '🔭';
  if (/follow|rally|escort|with me/.test(t)) return '🤝';
  return '🧭';
};
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const fmtN = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(Math.round(n || 0)));

const RES_TIP = {
  wood: 'Starter Walls, Arrow Towers, Helper Bots & Outpost',
  stone: 'Castle Walls, Towers & Command Post Tiers',
  copper: 'Frost Towers, Arcane Spires & Tier 2 Keep',
  iron: 'Cannon Towers, Siege Catapults & Citadel Upgrades',
  silver: 'Arcane Spires, Sanctuary Shrines & Tier 3 Citadel',
  gold: 'Elite Tier 3 Towers, Catapults & Grand Citadel',
};

export const initSquadBar = ({ stage, combat, econ, build, bots, world, toast, iconSvg }) => {
  const style = document.createElement('style');
  style.textContent = `
  .ig-bar{position:absolute;left:0;right:0;top:0;z-index:8;height:50px;display:none;grid-template-columns:1fr auto 1fr;align-items:center;gap:14px;
    padding:0 104px 0 16px;background:linear-gradient(180deg,rgba(14,21,38,.94),rgba(9,14,26,.96));color:#eaf1ff;font:700 13.5px/1 system-ui,sans-serif;
    font-variant-numeric:tabular-nums;backdrop-filter:blur(8px);pointer-events:none;overflow:visible}
  body.in-run .ig-bar{display:grid}
  .ig-badge{display:inline-flex;align-items:center;gap:9px;font:900 13.5px system-ui,sans-serif;letter-spacing:.07em;text-transform:uppercase;color:#7dffa0;white-space:nowrap;min-width:0}
  .ig-badge i{width:8px;height:8px;border-radius:50%;background:#4ade80;box-shadow:0 0 8px #4ade80;flex:none}
  .ig-badge .hi-tip{margin:0}
  .ig-diff{display:inline-flex;align-items:center;gap:5px;font:850 11.5px system-ui;padding:5px 10px;border-radius:8px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:#ffd34d;letter-spacing:.04em}
  .ig-ev{font:850 11.5px system-ui;padding:5px 10px;border-radius:8px;background:rgba(255,96,96,.18);border:1px solid rgba(255,120,120,.4);color:#ffb3ad;letter-spacing:.04em;display:none}
  .ig-ev.on{display:inline-flex;align-items:center;gap:5px}
  .ig-res{display:inline-flex;align-items:center;justify-content:center;gap:10px;white-space:nowrap;font-weight:700}
  .ig-res > span{display:inline-flex;align-items:center;gap:6px;padding:5px 9px;border-radius:8px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.07);font-size:14px;margin:0}
  .ig-res b{display:inline-block;min-width:2.8ch;text-align:right;color:#fff;font-weight:850;font-size:14px;font-variant-numeric:tabular-nums}
  .ig-right{display:inline-flex;align-items:center;justify-content:flex-end;gap:8px;white-space:nowrap}
  .ig-stat{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:9px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.11);font-size:14px;margin:0;transition:background .18s,border-color .18s,color .18s}
  .ig-stat b{display:inline-block;text-align:right;color:#fff;font-weight:850;font-size:14px;font-variant-numeric:tabular-nums}
  .ig-stat b.w-lv{min-width:3.8ch}
  .ig-stat b.w-kl{min-width:4.4ch}
  .ig-stat b.w-mb{min-width:3.6ch}
  .ig-stat.hot{border-color:rgba(255,110,90,.48);background:rgba(255,90,70,.16);color:#ffd2cc}
  .ig-stat.hot b{color:#ffd2cc}
  .hi-tip{position:relative;pointer-events:auto;cursor:help;padding:5px 7px;margin:-5px -4px;border-radius:8px;transition:background .1s ease}
  .ig-bar .hi-tip{margin:0}
  .hi-tip:hover{background:rgba(159,216,255,.15)}
  .hi-tip::after{content:attr(data-tip);position:absolute;left:50%;top:calc(100% + 9px);transform:translateX(-50%) translateY(-4px);
    padding:7px 11px;border-radius:9px;background:rgba(10,16,28,.97);border:1px solid rgba(159,216,255,.42);color:#eef4ff;
    font:600 12.5px/1.35 system-ui,sans-serif;letter-spacing:0;text-transform:none;white-space:nowrap;
    box-shadow:0 10px 26px rgba(0,0,0,.58);opacity:0;pointer-events:none;z-index:99;transition:opacity .07s ease,transform .07s ease}
  .hi-tip::before{content:'';position:absolute;left:50%;top:calc(100% + 3px);transform:translateX(-50%);
    border:6px solid transparent;border-bottom-color:rgba(159,216,255,.42);opacity:0;pointer-events:none;z-index:99;transition:opacity .07s ease}
  .hi-tip:hover::after{opacity:1;transform:translateX(-50%) translateY(0)}
  .hi-tip:hover::before{opacity:1}
  .hi-tip.tip-l::after{left:0;transform:translateY(-4px)}.hi-tip.tip-l:hover::after{transform:translateY(0)}
  .hi-tip.tip-r::after{left:auto;right:0;transform:translateY(-4px)}.hi-tip.tip-r:hover::after{transform:translateY(0)}
  .hi-tip[data-tip=""]::after,.hi-tip[data-tip=""]::before{display:none}
  .ig-xp{position:absolute;left:0;right:0;top:50px;height:4px;z-index:7;display:none;background:rgba(10,16,28,.88);border-bottom:1px solid rgba(159,216,255,.22);pointer-events:none}
  body.in-run .ig-xp{display:block}
  .ig-xp u{display:block;height:100%;width:0;background:linear-gradient(90deg,#2a9bd8,#7dffa0);transition:width .25s ease-out}

  .ig-minibar{position:absolute;right:10px;top:64px;z-index:6;display:none;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;
    padding:5px 9px;border-radius:9px 9px 0 0;background:rgba(10,16,28,.84);border:1px solid rgba(159,216,255,.22);border-bottom:none;
    color:#eaf1ff;font:800 12px/1 system-ui,sans-serif;pointer-events:none;white-space:nowrap}
  body.in-run .ig-minibar{display:flex}
  .ig-minibar .wv{color:#ffb98a}

  /* Dual-State Top-Left Party & Tactical Frame (Compact default <-> Expanded on click or L) */
  .sq-wrap{position:absolute;left:10px;top:64px;z-index:6;width:206px;display:none;flex-direction:column;gap:4px;pointer-events:none;font-family:system-ui,sans-serif;transition:width .16s ease}
  .sq-wrap.exp{width:262px}
  body.in-run .sq-wrap.on{display:flex}
  .sq-hdr{pointer-events:auto;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;border-radius:9px;background:rgba(10,16,28,.86);border:1px solid rgba(159,216,255,.22);color:#eaf2ff;cursor:pointer;user-select:none}
  .sq-hdr:hover{border-color:rgba(159,216,255,.45)}
  .sq-hdr b{font:900 10.5px system-ui;letter-spacing:.06em;color:#9fd8ff;display:inline-flex;align-items:center;gap:5px}
  .sq-hdr .st-pill{padding:1px 6px;border-radius:999px;background:rgba(125,255,160,.16);border:1px solid rgba(125,255,160,.4);color:#7dffa0;font:800 9.5px system-ui}
  .sq-hdr .tog{font:800 9.5px ui-monospace,monospace;color:#8fa3c7}
  /* Bot Control Bar docked right above the B · P · V · C tray — matches .hi-tray's exact beveled glass, SVG glyph & gold keycap craft */
  .sq-dock{position:absolute;right:10px;top:var(--botbar-top,276px);z-index:8;display:none;flex-direction:column;gap:6px;padding:0;box-sizing:border-box;
    pointer-events:none;font-family:system-ui,sans-serif;color:#eef4ff}
  body.in-run .sq-dock.has-ai{display:flex}
  .sq-combo{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;pointer-events:auto}
  .sq-cbtn{--c:#7dffa0;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-width:0;min-height:54px;padding:9px 3px 6px;
    border-radius:12px;cursor:pointer;user-select:none;text-align:center;color:#eef4ff;font:800 11px/1.1 system-ui,sans-serif;
    background:linear-gradient(180deg,color-mix(in srgb,var(--c) 14%,#162033),#0b111d 88%);
    border:1.5px solid color-mix(in srgb,var(--c) 44%,transparent);
    box-shadow:0 6px 16px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.09);
    transition:transform .22s cubic-bezier(.3,1.7,.5,1),border-color .12s,box-shadow .15s,background .15s}
  .sq-cbtn:hover,.sq-cbtn:focus-visible{transform:translateY(-2px);border-color:var(--c);outline:none;
    box-shadow:0 10px 22px rgba(0,0,0,.5),0 0 14px -4px var(--c),inset 0 1px 0 rgba(255,255,255,.14)}
  .sq-cbtn:active{transform:translateY(1px) scale(.96);transition-duration:.06s}
  .sq-cbtn.on{background:linear-gradient(180deg,color-mix(in srgb,var(--c) 36%,#162033),color-mix(in srgb,var(--c) 12%,#0b111d));
    border-color:var(--c);box-shadow:0 0 0 1.5px var(--c),0 8px 20px rgba(0,0,0,.5),0 0 16px -4px var(--c)}
  .sq-cbtn .sq-i{display:block;width:22px;height:22px;color:var(--c);filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))}
  .sq-cbtn .sq-i svg{display:block;width:100%;height:100%}
  .sq-cbtn span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-shadow:0 1px 2px rgba(0,0,0,.6)}
  .sq-cbtn kbd,.sq-spell kbd{position:absolute;left:5px;top:5px;min-width:18px;height:17px;padding:0 3.5px;box-sizing:border-box;display:grid;place-items:center;border-radius:5px;
    background:linear-gradient(180deg,#fff6cf,#ffd34d 58%,#eab01c);color:#241a00;font:900 9.5px/1 system-ui,sans-serif;border-bottom:2px solid #a8740a;box-shadow:0 1px 3px rgba(0,0,0,.55)}
  .sq-acts{display:grid;grid-template-columns:1fr 1fr;gap:6px;pointer-events:auto}
  .sq-spell,.sq-tog{--c:#7fd4ff;position:relative;overflow:hidden;min-height:38px;display:flex;align-items:center;justify-content:center;gap:6px;padding:6px 10px;border-radius:11px;
    font:800 11.5px/1 system-ui,sans-serif;color:#eef4ff;cursor:pointer;white-space:nowrap;text-shadow:0 1px 2px rgba(0,0,0,.55);
    background:linear-gradient(180deg,color-mix(in srgb,var(--c) 16%,#162033),#0b111d 88%);
    border:1.5px solid color-mix(in srgb,var(--c) 48%,transparent);
    box-shadow:0 6px 16px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.09);
    transition:transform .22s cubic-bezier(.3,1.7,.5,1),border-color .12s,box-shadow .15s,background .15s,opacity .15s}
  .sq-spell{padding-left:28px}
  .sq-spell kbd{top:50%;transform:translateY(-50%);left:6px;min-width:19px;height:19px;font-size:10.5px}
  .sq-spell:not(.cd):hover,.sq-tog:hover{transform:translateY(-2px);border-color:var(--c);
    box-shadow:0 10px 22px rgba(0,0,0,.5),0 0 14px -4px var(--c),inset 0 1px 0 rgba(255,255,255,.15)}
  .sq-spell:not(.cd):active,.sq-tog:active{transform:translateY(1px) scale(.96);transition-duration:.06s}
  .sq-spell.cd{opacity:.68;--c:#6f83a8;background:linear-gradient(180deg,#121a2a,#090e19);border-color:rgba(255,255,255,.16);color:#9eb0d0;cursor:not-allowed}
  .sq-spell .cdbar{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,rgba(127,212,255,.26),rgba(127,212,255,.12));pointer-events:none;transition:width .25s linear}
  .sq-spell > *:not(.cdbar){position:relative;z-index:1}
  .sq-spell .sq-si,.sq-tog .sq-si{display:block;width:16px;height:16px;color:var(--c);flex:none;filter:drop-shadow(0 1px 2px rgba(0,0,0,.55))}
  .sq-spell .sq-si svg,.sq-tog .sq-si svg{display:block;width:100%;height:100%}
  .sq-tog{--c:#ffb83a}
  .sq-tog .dot{width:7px;height:7px;border-radius:50%;background:#5c6e8e;box-shadow:inset 0 1px 2px rgba(0,0,0,.6);flex:none;transition:background .14s,box-shadow .14s}
  .sq-tog.on{background:linear-gradient(180deg,color-mix(in srgb,var(--c) 34%,#162033),color-mix(in srgb,var(--c) 12%,#0b111d));
    border-color:var(--c);color:#fff2c6;box-shadow:0 0 0 1.5px var(--c),0 8px 20px rgba(0,0,0,.5),0 0 14px -4px var(--c)}
  .sq-tog.on .dot{background:#ffd34d;box-shadow:0 0 8px #ffd34d}
  .sq-card{position:absolute;right:calc(100% + 8px);top:0;z-index:9;width:214px;display:none;pointer-events:none;padding:8px 10px;border-radius:10px;background:rgba(10,16,28,.97);border:1px solid rgba(159,216,255,.42);box-shadow:0 10px 26px rgba(0,0,0,.58);color:#eef4ff;font:600 11px/1.35 system-ui,sans-serif}
  .sq-card.on{display:block}
  .sq-card b{display:flex;align-items:center;justify-content:space-between;gap:6px;font:900 12.5px system-ui;color:#fff}
  .sq-card kbd{font:800 9.5px ui-monospace,monospace;padding:2px 5px;border-radius:4px;background:#ffd34d;color:#1b1200}
  .sq-card p{margin:4px 0 3px}
  .sq-card small{font:700 9.5px system-ui;color:#7dffa0}
  .sq-ack{pointer-events:none;display:none;padding:5px 8px;border-radius:9px;background:rgba(10,26,20,.94);border:1px solid rgba(125,255,160,.6);color:#dfffea;font:600 10.5px/1.3 system-ui,sans-serif}
  .sq-ack b{color:#7dffa0;font-weight:900;white-space:nowrap}
  .sq-ack.on{display:block;animation:sqAck 3.2s ease forwards}
  @keyframes sqAck{0%{opacity:0;transform:translateY(-4px)}8%{opacity:1;transform:none}82%{opacity:1}100%{opacity:0}}
  .sq-list{pointer-events:auto;display:flex;flex-direction:column;gap:3px;background:rgba(10,16,28,.64);border:1px solid rgba(159,216,255,.16);border-radius:10px;padding:4px 5px}
  .sq-post{display:grid;grid-template-columns:1fr auto;gap:2px 5px;padding:4.5px 6px 5px;margin-bottom:2px;border-radius:7px;background:linear-gradient(90deg,rgba(255,211,77,.14),rgba(12,20,34,.82));border-left:3px solid var(--c,#ffd34d);border-bottom:1px solid rgba(255,211,77,.2);color:#fff6d6;text-align:left;font:600 10px/1.15 system-ui,sans-serif}
  .sq-post.warn{border-left-color:#ffb83a}
  .sq-post.low{background:linear-gradient(90deg,rgba(255,90,74,.24),rgba(42,14,18,.88));border-left-color:#ff5a4a;border-bottom-color:rgba(255,90,74,.38)}
  .sq-post.hurt{box-shadow:inset 0 0 0 1px rgba(255,90,74,.75)}
  .sq-post.dead{background:rgba(90,22,22,.68);border-left-color:#ff5a4a;color:#ffd0cc}
  .sq-post.unbuilt{background:rgba(12,20,34,.54);border-left-color:#7d8ea8;border-bottom-color:rgba(159,216,255,.14);color:#b7c6df}
  .sq-post b{font:800 10.5px system-ui;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sq-post small{font:800 9.5px ui-monospace,monospace;font-variant-numeric:tabular-nums;color:var(--c,#ffd34d);text-align:right;white-space:nowrap}
  .sq-post.dead small,.sq-post.low small{color:#ff7a70}
  .sq-post.unbuilt small{color:#8fa3c7}
  .sq-post .hp{grid-column:1/3;height:5px;border-radius:3px;background:rgba(255,255,255,.15);overflow:hidden;margin:1.5px 0 1px}
  .sq-post .hp u{display:block;height:100%;background:linear-gradient(90deg,#f5b935,#7dffa0);transition:width .2s}
  .sq-post.warn .hp u{background:linear-gradient(90deg,#e67e22,#ffd34d)}
  .sq-post.low .hp u,.sq-post.dead .hp u{background:linear-gradient(90deg,#d8342a,#ff6a5a)}
  .sq-post.unbuilt .hp u{background:rgba(255,211,77,.45)}
  .sq-row{display:grid;grid-template-columns:1fr auto;gap:2px 5px;padding:3.5px 6px;border-radius:7px;background:rgba(12,20,34,.68);border-left:3px solid var(--c,#9fd8ff);color:#eaf2ff;text-align:left;cursor:pointer;border-top:0;border-right:0;border-bottom:0;font:600 10px/1.15 system-ui,sans-serif}
  .sq-row:hover{background:rgba(28,44,72,.82)}
  .sq-row.me{background:rgba(255,211,77,.12)}
  .sq-row.dead{background:rgba(90,22,22,.55);border-left-color:#ff5a4a}
  .sq-row b{font:800 10.5px system-ui;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sq-row small{font:800 9.5px ui-monospace,monospace;color:var(--c,#9fd8ff);text-align:right;white-space:nowrap}
  .sq-row.dead small{color:#ff7a70}
  .sq-row .hp{grid-column:1/3;height:3.5px;border-radius:2px;background:rgba(255,255,255,.14);overflow:hidden;margin:1px 0}
  .sq-row .hp u{display:block;height:100%;background:var(--c,#7dffa0);transition:width .2s}
  .sq-row.low .hp u{background:#ff5a4a}
  .sq-sub{grid-column:1/3;display:none;justify-content:space-between;align-items:center;gap:4px;font:700 9.5px ui-monospace,monospace;color:#9eb0d0;margin-top:1px}
  .sq-wrap.exp .sq-sub{display:flex}
  .sq-sub em{font-style:normal;font-family:system-ui;color:#cfe0ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sq-obj{pointer-events:auto;display:none;flex-direction:column;gap:4px;padding:6px 8px;border-radius:9px;background:rgba(10,16,28,.82);border:1px solid rgba(159,216,255,.18);color:#cfe0ff;font:700 10.5px system-ui}
  .sq-wrap.exp .sq-obj{display:flex}
  .sq-obj-r{display:flex;justify-content:space-between;align-items:center;gap:6px}
  .sq-obj-r b{color:#ffd34d;font-family:ui-monospace,monospace}
  .sq-goal{pointer-events:auto;padding:5px 8px;border-radius:9px;background:rgba(10,16,28,.84);border:1px solid rgba(255,211,77,.35);color:#ffe89a;font:800 10.5px/1.25 system-ui;letter-spacing:.01em}
  .sq-goal.sos{background:rgba(105,20,24,.92);border-color:#ff6a5a;color:#ffd8d4}
  .sq-rec{pointer-events:auto;width:100%;display:none;align-items:center;justify-content:space-between;gap:6px;padding:5px 9px;border-radius:9px;background:linear-gradient(135deg,rgba(88,180,255,.2),rgba(125,255,160,.12));border:1px solid rgba(127,212,255,.55);color:#dff4ff;font:800 10.5px system-ui;cursor:pointer;transition:background .12s,opacity .12s}
  .sq-rec:hover{background:linear-gradient(135deg,rgba(88,180,255,.32),rgba(125,255,160,.2))}
  .sq-rec.cd{opacity:.58;background:rgba(14,22,38,.82);border-color:rgba(255,255,255,.18);color:#9eb0d0;cursor:default}
  .sq-rec kbd{background:#ffd34d;color:#1b1200;border-radius:4px;padding:1px 5px;font:900 9.5px ui-monospace,monospace}
  .sq-row .act{font-size:11px;line-height:1;opacity:.92}
  .sq-row .loc{font:700 9px ui-monospace,monospace;color:#8fa6cc;margin-left:3px}
  .sq-edge{position:absolute;inset:0;pointer-events:none;z-index:7;overflow:hidden}
  .sq-ptr{position:absolute;transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;background:rgba(12,18,30,.92);border:1.5px solid var(--c,#ff6a5a);color:#fff;font:800 10.5px system-ui;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.55)}
  .sq-ptr.dead{background:rgba(125,20,24,.95);border-color:#ff5a4a}
  .sq-hint{font:600 9px system-ui;opacity:.65;text-align:center;padding-top:3px;border-top:1px solid rgba(255,255,255,.08);color:#9eb0d0}
  /* hero & command post hover card beside the party frame, gallery-card style */
  .sq-hc{position:absolute;left:calc(100% + 8px);top:0;z-index:9;width:296px;box-sizing:border-box;display:none;flex-direction:column;gap:8px;padding:11px 12px 10px;pointer-events:auto;
    border-radius:14px;background:linear-gradient(180deg,rgba(24,32,52,.98),rgba(10,15,26,.98));border:1px solid rgba(255,211,77,.32);border-top:2px solid var(--c,#ffd34d);
    box-shadow:0 16px 40px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.06);color:#e8eefc;font:600 11.5px/1.3 system-ui,sans-serif;transform-origin:0 20px}
  .sq-hc.on{display:flex;animation:sqHcIn .22s cubic-bezier(.3,1.6,.5,1)}
  .sq-hc .mtbl{display:flex;flex-direction:column;gap:3px}
  .sq-hc .mrow{position:relative;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4.5px 7px;border-radius:8px;background:rgba(12,18,32,.78);border:1px solid rgba(255,255,255,.08);cursor:help;transition:background .12s,border-color .12s}
  .sq-hc .mrow:hover{background:rgba(28,42,70,.92);border-color:rgba(255,211,77,.48)}
  .sq-hc .mrow .ml{display:inline-flex;align-items:center;gap:6px;font:700 11px system-ui;color:#dbe7ff;min-width:0}
  .sq-hc .mrow .ml i{font-style:normal;font-size:13px;line-height:1}
  .sq-hc .mrow .mv{display:inline-flex;align-items:center;gap:4px;font:900 10.5px ui-monospace,monospace;color:#7dffa0;white-space:nowrap}
  .sq-hc .mrow .mv .mb{color:#8fa3c7;font-weight:700}
  .sq-hc .mrow .mv .ma{color:#7dffa0}
  .sq-hc .mrow .mv.neg,.sq-hc .mrow .mv.neg .ma{color:#ff8a7a}.sq-hc .mrow .mv.gold,.sq-hc .mrow .mv.gold .ma{color:#ffd34d}.sq-hc .mrow .mv.dim{color:#8fa3c7;font-weight:700}
  .sq-hc .mrow .mtip{display:none;position:absolute;left:calc(100% + 8px);top:50%;transform:translateY(-50%);min-width:200px;max-width:270px;z-index:20;padding:7px 9px;border-radius:9px;
    background:rgba(8,14,26,.98);border:1px solid rgba(255,211,77,.48);box-shadow:0 10px 26px rgba(0,0,0,.68);pointer-events:none}
  .sq-hc .mrow:hover .mtip{display:flex;flex-direction:column;gap:4px}
  .sq-hc .mtip small{font:800 9px system-ui;letter-spacing:.08em;text-transform:uppercase;color:#8fa3c7}
  .sq-hc .mtip div{display:flex;justify-content:space-between;align-items:center;gap:8px;font:700 10.8px system-ui;color:#eef4ff}
  .sq-hc .mtip div em{font-style:normal;font:800 10px ui-monospace,monospace;color:#ffd34d;white-space:nowrap}
  @keyframes sqHcIn{from{opacity:0;transform:translateX(-8px) scale(.96)}to{opacity:1;transform:none}}
  .sq-hc .hd{display:flex;align-items:center;gap:9px}
  .sq-hc .em{flex:none;width:38px;height:38px;border-radius:10px;display:grid;place-items:center;background:radial-gradient(circle at 50% 35%,color-mix(in srgb,var(--c) 38%,#18223a),#0d1424);border:1.5px solid color-mix(in srgb,var(--c) 70%,transparent)}
  .sq-hc .nmw{flex:1;min-width:0}.sq-hc .nmw b{display:block;font:900 15px/1.15 system-ui,sans-serif;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sq-hc .nmw small{display:block;font:700 11px system-ui,sans-serif;color:var(--c);letter-spacing:.02em}
  .sq-hc .lv{flex:none;padding:3px 8px;border-radius:999px;background:#ffd34d;color:#241a00;font:900 11.5px/1 system-ui,sans-serif}
  .sq-hc .hpb{position:relative;height:14px;border-radius:7px;background:rgba(255,255,255,.1);overflow:hidden}
  .sq-hc .hpb u{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#3fcf6e,#7dffa0)}.sq-hc .hpb.low u{background:linear-gradient(90deg,#d8342a,#ff6a5a)}
  .sq-hc .hpb span{position:absolute;inset:0;text-align:center;font:800 10.5px/14px system-ui,sans-serif;text-shadow:0 1px 2px #000}
  .sq-hc .st{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
  .sq-hc .st div{padding:4px 0 3px;border-radius:8px;background:rgba(255,255,255,.05);text-align:center}
  .sq-hc .st b{display:block;font:900 14px/1.1 system-ui,sans-serif;color:#fff;font-variant-numeric:tabular-nums}.sq-hc .st span{font:700 9.5px system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#8fa3c7}
  .sq-hc .ps{display:flex;gap:8px;align-items:flex-start;padding:6px 8px;border-radius:9px;background:color-mix(in srgb,var(--c) 11%,#0d1322);border:1px solid color-mix(in srgb,var(--c) 35%,transparent)}
  .sq-hc .ps svg{flex:none;width:20px;height:20px;margin-top:1px}.sq-hc .ps b{display:block;font:800 12px system-ui,sans-serif;color:var(--c)}.sq-hc .ps span{font:500 11px/1.3 system-ui,sans-serif;color:#cfdcf4}
  .sq-hc h6{margin:2px 0 -3px;font:800 9.5px system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#8fa3c7}
  .sq-hc .abs{display:flex;flex-direction:column;gap:3px}
  .sq-hc .ab{display:grid;grid-template-columns:22px 1fr auto auto 46px;align-items:center;gap:7px;padding:3px 6px 3px 4px;border-radius:8px;background:rgba(255,255,255,.04)}
  .sq-hc .ab svg{width:20px;height:20px}.sq-hc .ab b{font:700 11.5px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sq-hc .ab kbd{min-width:17px;height:17px;padding:0 3px;box-sizing:border-box;display:grid;place-items:center;border-radius:4px;background:linear-gradient(180deg,#fff6cf,#ffd34d 58%,#eab01c);color:#241a00;font:900 10px/1 system-ui,sans-serif;border-bottom:1.5px solid #a8740a}
  .sq-hc .ab kbd.no{background:none;border:0}
  .sq-hc .pp{display:flex;gap:2px}.sq-hc .pp i{width:6px;height:4px;border-radius:2px;background:rgba(255,255,255,.14)}.sq-hc .pp i.f{background:var(--c)}.sq-hc .pp.up i{background:#ffd34d}
  .sq-hc .ac{justify-self:end;display:inline-flex;align-items:center;gap:4px;font:800 10px system-ui,sans-serif;color:#7f8fac}
  .sq-hc .ac.on{color:#ffd98a}.sq-hc .ac.on::before{content:"";width:7px;height:7px;border-radius:50%;background:radial-gradient(circle,#fffbe8 0,#ffd34d 45%,rgba(255,211,77,0) 75%);box-shadow:0 0 6px 1px rgba(255,211,77,.65)}
  .sq-hc .ac.held{color:#ffb38a}
  .sq-hc .pk{display:flex;flex-wrap:wrap;gap:4px}.sq-hc .pk span{padding:2px 7px;border-radius:7px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.12);font:700 10.5px system-ui,sans-serif;color:#e8f0ff;white-space:nowrap}
  .sq-hc .pk span.base{border-color:rgba(106,180,255,.45);color:#bfe0ff}.sq-hc .pk em{font-style:normal;color:#ffd34d;font-weight:900}.sq-hc .pk .none{background:none;border:0;padding:0;color:#7f8fac;font-weight:600}
  .sq-hc .gd{display:flex;gap:6px}.sq-hc .gd span{position:relative;width:28px;height:28px;border-radius:8px;display:grid;place-items:center;background:color-mix(in srgb,var(--c) 16%,#0d1322);border:1px solid color-mix(in srgb,var(--c) 55%,transparent);color:var(--c)}
  .sq-hc .gd span.no{opacity:.35;filter:grayscale(.8)}.sq-hc .gd svg{width:18px;height:18px}.sq-hc .gd em{position:absolute;right:-4px;bottom:-5px;min-width:14px;height:14px;padding:0 3px;box-sizing:border-box;border-radius:999px;background:var(--c);color:#10141f;font:900 9.5px/14px system-ui,sans-serif;text-align:center;font-style:normal}
  .sq-hc .ft{display:flex;justify-content:space-between;gap:8px;padding-top:6px;border-top:1px solid rgba(255,255,255,.08);font:600 10.5px system-ui,sans-serif;color:#9eb0d0}.sq-hc .ft b{color:#e8eefc;font-weight:800}`;
  document.head.appendChild(style);

  // Option D Minimal Slim Top HUD Bar (3 anchored grid zones, locked tabular digit widths, zero duplicates)
  const topBar = document.createElement('div');
  topBar.className = 'ig-bar';
  topBar.innerHTML = `<span class="ig-badge"><i></i><span>HERO ISLE</span><span class="ig-diff hi-tip tip-l" data-f="diff" data-tip="Difficulty Tier — scales enemy health, damage & wave size">⚔ Standard</span><span class="ig-ev hi-tip tip-l" data-f="ev" data-tip="Active Island Event or Wave Mutator"></span></span>
    <span class="ig-res" data-f="res"></span>
    <span class="ig-right">
      <span class="ig-stat hi-tip tip-r" data-f="lvW" data-tip="Team Level — Shared squad level. Upgrade Command Post to unlock higher caps (8 → 12 → Uncapped)">⭐<b class="w-lv" data-f="lv">1</b></span>
      <span class="ig-stat hi-tip tip-r" data-tip="Enemies Defeated — Total monsters slain by heroes and towers this run">💀<b class="w-kl" data-f="kills">0</b></span>
      <span class="ig-stat hi-tip tip-r" data-f="aliveW" data-tip="Enemies Alive — Active monsters currently attacking or marching on the island">⚔<b class="w-mb" data-f="alive">0</b></span>
    </span>`;
  const xpLine = document.createElement('div');
  xpLine.className = 'ig-xp';
  xpLine.innerHTML = '<u data-f="xp"></u>';
  const miniBar = document.createElement('div');
  miniBar.className = 'ig-minibar';
  miniBar.innerHTML = '<span class="wv hi-tip tip-r" data-f="wv" data-tip="Current Wave & countdown to the next assault">W1 · 0:42</span><span class="hi-tip tip-r" data-tip="Elapsed expedition time">⏱ <b data-f="time">0:00</b></span>';

  const wrap = document.createElement('div');
  wrap.className = 'sq-wrap';
  let expanded = false;
  const hdr = document.createElement('div');
  hdr.className = 'sq-hdr';
  hdr.title = 'Click or press L to toggle Compact / Expanded Squad & Objectives view';
  const ack = document.createElement('div');
  ack.className = 'sq-ack';
  ack.setAttribute('role', 'status');
  const list = document.createElement('div');
  list.className = 'sq-list';
  const hc = document.createElement('div');
  hc.className = 'sq-hc';
  wrap.append(hdr, ack, list, hc);

  // Bot Control Bar above the B · P · V · C dock: 4-way Stance Combo Toggle + Recall spell (w/ CD) + Pause Build toggle
  const botDock = document.createElement('div');
  botDock.className = 'sq-dock';
  botDock.setAttribute('role', 'toolbar');
  botDock.setAttribute('aria-label', 'Bot controls');
  const bar = document.createElement('div');
  bar.className = 'sq-combo';
  bar.setAttribute('role', 'radiogroup');
  bar.setAttribute('aria-label', 'Squad stance');
  const actsRow = document.createElement('div');
  actsRow.className = 'sq-acts';
  const recBtn = document.createElement('button');
  recBtn.className = 'sq-spell';
  recBtn.type = 'button';
  recBtn.title = 'Recall (Y) — Teleport all living AI teammates directly to your side (2:00 cooldown)';
  recBtn.onclick = (e) => { e.stopPropagation(); if (!recBtn.classList.contains('cd')) combat()?.recallBots?.(); };
  const spendBtn = document.createElement('button');
  spendBtn.type = 'button'; spendBtn.className = 'sq-tog';
  spendBtn.title = 'Toggle Pause Build — pause all bot building & spending (including repairs). Heroes still fight and gather.';
  spendBtn.onclick = (e) => { e.stopPropagation(); botBudget.frozen = !botBudget.frozen; sfx.ping?.(botBudget.frozen ? 0.9 : 1.15); acc = 0; };
  const card = document.createElement('div');
  card.className = 'sq-card';
  actsRow.append(recBtn, spendBtn);
  botDock.append(bar, actsRow, card);

  const edgeLayer = document.createElement('div');
  edgeLayer.className = 'sq-edge';
  stage.append(topBar, xpLine, miniBar, wrap, botDock, edgeLayer);
  // Host Live Tuning panel (F9 / 🎛 Tune pill, host only)
  initTuning({ stage, combat, econ, toast, mountBtn: topBar.querySelector('.ig-badge') });

  const toggleExpand = () => {
    expanded = !expanded;
    wrap.classList.toggle('exp', expanded);
    sfx.ping?.(expanded ? 1.15 : 0.92);
  };
  hdr.onclick = (e) => { e.stopPropagation(); toggleExpand(); };

  const f = (k) => topBar.querySelector(`[data-f="${k}"]`) || xpLine.querySelector(`[data-f="${k}"]`) || miniBar.querySelector(`[data-f="${k}"]`);
  const syncMini = () => {
    const m = stage.querySelector('.wx-mini');
    if (m) miniBar.style.width = (m.getBoundingClientRect().width / (window.__uiZ || 1)) + 'px';
    window.__syncDock?.();
  };
  new ResizeObserver(syncMini).observe(stage);

  const issue = (id) => {
    if (squadCmd.mode === id && id !== 'focus') { showAck(SQUAD_MODES.find((x) => x.id === id)); return; }
    setSquadMode(id);
    (sfx.squadFlag || sfx.ping)?.();
    if (!squadCmd.listeners) showAck(SQUAD_MODES.find((x) => x.id === id));
    paintBar();
  };

  // Squad orders: icon + plain label + keycap; "With Me" gets its own wide, lit row (it's the one players hunt for to raid together)
  const escA = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const modeDesc = (m) => m.desc || m.tip || '';
  let ackT = 0;
  const showAck = (m) => {
    if (!m) return;
    ack.innerHTML = `<b>${m.ico} ${escA(m.label)}</b> — ${escA(modeDesc(m))}`;
    ack.classList.remove('on'); void ack.offsetWidth; ack.classList.add('on');
    clearTimeout(ackT); ackT = setTimeout(() => ack.classList.remove('on'), 3200);
  };
  const COMBO_IDS = ['auto', 'defend', 'gather', 'rally'];
  const COMBO_COL = { auto: '#7dffa0', defend: '#6ab4ff', gather: '#ffb83a', rally: '#7fd4ff' };
  const BOT_SVG = {
    auto:   '<path d="M5 19L19 5M14 5h5v5M5 5l6.5 6.5M12.5 12.5L19 19M5 14v5h5" fill="none"/>',
    defend: '<path d="M12 2.8 19.4 5.8V11.8c0 4.6-3 7.8-7.4 9.4-4.4-1.6-7.4-4.8-7.4-9.4V5.8Z"/>',
    gather: '<path d="M14.5 4.2 19.8 9.5l-2.6 2.6-5.3-5.3Z"/><path d="M13 8.5 4.5 17a1.5 1.5 0 0 0 2.1 2.1l8.5-8.5" fill="none"/>',
    rally:  '<path d="M6 3.2V21M6 4.4h11.8l-2.8 4.2 2.8 4.2H6"/>',
    recall: '<path d="M13.6 2.4 5.2 13.4h6l-1.4 8.2 9-11.2h-6Z"/>',
    pause:  '<rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/>',
    build:  '<path d="M14 5.5 18.5 10l-2.3 2.3L11.7 7.8Z"/><path d="M12.5 9 4.5 17a1.5 1.5 0 0 0 2.1 2.1l8-8" fill="none"/>',
  };
  const botSvg = (id) => `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="currentColor" fill-opacity=".3">${BOT_SVG[id] || BOT_SVG.auto}</svg>`;
  const showCard = (b) => {
    const m = SQUAD_MODES.find((x) => x.id === b?.dataset.sq);
    if (!m) { card.classList.remove('on'); return; }
    card.innerHTML = `<b>${m.ico} ${escA(m.label)}<kbd>${escA(m.key)}</kbd></b><p>${escA(modeDesc(m))}</p><small>${squadCmd.mode === m.id ? '● Active stance' : `Click or press ${escA(m.key)}`}</small>`;
    card.classList.add('on');
  };
  const paintBar = () => {
    card.classList.remove('on');
    const items = COMBO_IDS.map((id) => SQUAD_MODES.find((x) => x.id === id)).filter(Boolean);
    bar.innerHTML = items.map((m) =>
      `<button type="button" class="sq-cbtn${squadCmd.mode === m.id ? ' on' : ''}" style="--c:${COMBO_COL[m.id] || '#7dffa0'}" data-sq="${m.id}" role="radio" aria-checked="${squadCmd.mode === m.id}" aria-label="${escA(m.label)} (${escA(m.key)}): ${escA(modeDesc(m))}"><kbd>${escA(m.key)}</kbd><span class="sq-i">${botSvg(m.id)}</span><span>${escA(m.label)}</span></button>`
    ).join('');
    bar.querySelectorAll('[data-sq]').forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); const id = b.dataset.sq; issue(id); showCard(bar.querySelector(`[data-sq="${id}"]`)); };
      b.onmouseenter = b.onfocus = () => showCard(b);
      b.onmouseleave = b.onblur = () => card.classList.remove('on');
    });
  };
  paintBar();
  squadCmd.listeners?.push((mode) => { paintBar(); showAck(SQUAD_MODES.find((x) => x.id === mode)); acc = 0; });

  // ------------------------------------------------------------------ hero & command post hover card beside the party frame
  let hcMode = 'none', hcIdx = -1, hcKey = '', hcHideT = 0;
  const hcPips = (n, up) => `<span class="pp${up ? ' up' : ''}">${[0, 1, 2, 3, 4].map((q) => `<i${q < n ? ' class="f"' : ''}></i>`).join('')}</span>`;
  const renderHcMods = (rows, emptyMsg) => {
    if (!rows?.length) return `<span class="none">${escA(emptyMsg)}</span>`;
    return `<div class="mtbl">${rows.map((m, idx) => {
      const dim = !m.sources?.length ? ' dim' : '';
      const valHtml = m.baseTxt && m.augTxt && m.baseTxt !== m.augTxt
        ? `<span class="mb">${escA(m.baseTxt)}</span><span class="ma">${escA(m.augTxt)}</span>`
        : escA(m.val);
      return `<div class="mrow" data-mi="${idx}"><span class="ml"><i>${m.icon}</i>${escA(m.label)}</span><span class="mv ${m.tone || ''}${dim}">${valHtml}</span></div>`;
    }).join('')}</div>`;
  };
  const bindHcModTips = (rows, baseObj) => {
    const U = window.__upgrades;
    if (!U?.showModTip) return;
    hc.querySelectorAll('.mrow').forEach((row) => {
      const m = rows[+row.dataset.mi]; if (!m) return;
      const baseHint = m.label === 'Max Health' && baseObj ? `Base ${baseObj.max} → ${baseObj.nowMax} HP`
        : m.label === 'Basic Damage' && baseObj ? `Base ${baseObj.dmg} → ${baseObj.nowDmg} DMG`
        : m.label === 'Crit Chance' && baseObj ? `Base ${baseObj.crit}% → ${m.baseTxt}`
        : m.label === 'Damage Taken' && baseObj ? `Base ${baseObj.taken}% → ${m.baseTxt}`
        : m.label === 'Move Speed' && baseObj ? `Base ${baseObj.spd}% → ${m.baseTxt}` : '';
      row.onmouseenter = () => U.showModTip(row, U.modTipHtml(m, baseHint), 'right');
      row.onmouseleave = () => U.hideModTip?.();
    });
  };
  const paintHc = () => {
    const c = combat(), U = window.__upgrades;
    if (!c?.on || hcMode === 'none') { if (hc.classList.contains('on')) { hc.classList.remove('on'); U?.hideModTip?.(); } hcKey = ''; return; }
    if (hcMode === 'post') {
      const p = econ?.post, pMax = Math.max(1, econ?.postMax || 1), pTier = build?.level || 1, tInfo = postTierOf(pTier);
      const pDead = !!p?.dead || (p?.built && p.hp <= 0), pHp = p?.built && !pDead ? Math.ceil(p.hp) : 0;
      const pPct = p?.built && !pDead ? Math.max(0, Math.min(100, Math.round((p.hp / pMax) * 100))) : 0;
      const bList = build?.list?.() || [], twN = bList.filter((s) => s.type !== 'wall' && !s.dead).length, wlN = bList.filter((s) => s.type === 'wall' && !s.dead).length;
      const cap = heroCapForPost(pTier), capTxt = Number.isFinite(cap) ? `Lv ${cap}` : 'Uncapped';
      const castleRows = U?.castleModifiers?.() || [];
      const html = `<div class="hd"><span class="em" style="font-size:21px">🏰</span><div class="nmw"><b>${escA(tInfo.name)}</b><small>${escA(tInfo.badge)} · ${p?.built ? (pDead ? 'Destroyed' : 'Active Fortress') : p ? 'Under Construction' : 'Not Placed Yet'}</small></div><span class="lv">Tier ${pTier}</span></div>`
        + `<div class="hpb${pPct < 35 ? ' low' : ''}"><u style="width:${pPct}%"></u><span>${!p ? 'NOT BUILT' : !p.built ? 'BUILDING…' : pDead ? 'FALLEN' : `${pHp} / ${Math.round(pMax)}`}</span></div>`
        + `<div class="st"><div><b>${twN}</b><span>Towers</span></div><div><b>${wlN}</b><span>Walls</span></div><div><b>${capTxt}</b><span>Hero Cap</span></div></div>`
        + `<h6>Castle Stats &amp; Perk Modifiers</h6>${renderHcMods(castleRows, 'No castle modifiers yet')}`
        + `<div class="ft"><span>Hover any modifier for source perks</span><span>Press <b>B</b> to build</span></div>`;
      hc.style.setProperty('--c', '#ffd34d');
      if (html !== hcKey) { hcKey = html; hc.innerHTML = html; bindHcModTips(castleRows, null); }
      if (!hc.classList.contains('on')) hc.classList.add('on');
      hc.style.top = '0px';
      return;
    }
    const d = hcIdx >= 0 ? c?.heroCard?.(hcIdx) : null;
    if (!d) { if (hc.classList.contains('on')) { hc.classList.remove('on'); U?.hideModTip?.(); } hcKey = ''; return; }
    const P = c.players[hcIdx], b = (c.botStatus?.() || [])[hcIdx] || {};
    const pct = d.dead ? 0 : Math.max(0, Math.min(100, Math.round((d.hp / Math.max(1, d.max)) * 100)));
    const n1 = (v) => (v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(0) : v.toFixed(1));
    const ab = (a) => `<div class="ab" style="--c:${a.color}">${a.ico}<b>${escA(a.name)}</b><kbd>${escA(a.key)}</kbd>${hcPips(a.rank, a.up)}<span class="ac${a.auto ? (a.held ? ' held' : ' on') : ''}">${!a.smart ? 'manual' : a.held ? 'paused' : a.auto ? 'auto' : 'off'}</span></div>`;
    const statMods = U?.heroModifiers ? U.heroModifiers({ pm: P?.pm || {}, perks: d.perks || {}, abs: d.ab || [], base: d.base }) : [];
    const inv = d.me && U?.inv ? U.inv() : null;
    const gad = inv && U.CRAFTS ? U.CRAFTS.map((g) => { const n = inv[g.id] || 0; return `<span class="${n ? '' : 'no'}" style="--c:${g.color}">${U.gadgetSvg ? U.gadgetSvg(g.id) : g.icon}${n ? `<em>${n}</em>` : ''}</span>`; }).join('') : '';
    const role = P?.ai ? getHeroRole(P) : '';
    const foot = d.me ? '<span>Click: ping on map</span><span>Hover a modifier for perks</span>' : `<span>${escA(b.status || 'Ready')}</span><span>Click: ping${P?.ai ? ` · R-click: <b>${escA(role)}</b>` : ''}</span>`;
    const subCls = [d.cls, d.archetype && d.archetype !== d.cls ? d.archetype : '', d.role].filter(Boolean).join(' · ');
    const html = `<div class="hd"><span class="em">${heroIconSvg(d.file, 26, d.color)}</span><div class="nmw"><b>${escA(d.name)}${d.me && !/^you$/i.test(d.name) ? ' <small style="display:inline;color:#ffd34d">· YOU</small>' : ''}</b><small>${escA(subCls)}</small></div><span class="lv">Lv ${d.lvl || 1}</span></div>`
      + `<div class="hpb${pct < 35 ? ' low' : ''}"><u style="width:${pct}%"></u><span>${d.dead ? 'DOWN' : `${Math.ceil(d.hp)} / ${Math.round(d.max)}`}</span></div>`
      + `<div class="st"><div><b>${fmtN(d.dealt)}</b><span>Damage</span></div><div><b>${n1(d.dps)}</b><span>DPS</span></div><div><b>${d.kills}</b><span>Kills</span></div></div>`
      + (d.passive ? `<div class="ps">${d.passive.ico}<div><b>${escA(d.passive.name)}</b><span>${escA(d.passive.desc)}</span></div></div>` : '')
      + `<h6>Abilities</h6><div class="abs"><div class="ab" style="--c:${d.color}">${d.basic.ico}<b>${escA(d.basic.name)}</b><kbd class="no"></kbd><span></span><span class="ac">basic</span></div>${d.ab.map(ab).join('')}</div>`
      + `<h6>Stats &amp; Augments</h6>${renderHcMods(statMods, 'No stat modifiers yet')}`
      + (gad ? `<h6>Gadgets</h6><div class="gd">${gad}</div>` : '')
      + `<div class="ft">${foot}</div>`;
    hc.style.setProperty('--c', d.color);
    if (html !== hcKey) { hcKey = html; hc.innerHTML = html; bindHcModTips(statMods, d.base); }
    if (!hc.classList.contains('on')) hc.classList.add('on');
    // beside the hovered row, kept on screen
    const row = list.querySelector(`.sq-row[data-i="${hcIdx}"]`);
    const Z = window.__uiZ || 1, maxTop = stage.clientHeight / Z - 64 - hc.offsetHeight - 12;
    hc.style.top = Math.max(0, Math.min(maxTop, row ? row.offsetTop - 12 : 0)) + 'px';
  };
  const scheduleHcHide = () => { clearTimeout(hcHideT); hcHideT = setTimeout(() => { hcMode = 'none'; hcIdx = -1; paintHc(); }, 120); };
  const cancelHcHide = () => { clearTimeout(hcHideT); };
  list.addEventListener('pointermove', (e) => {
    cancelHcHide();
    const postRow = e.target.closest?.('.sq-post');
    if (postRow) {
      if (hcMode !== 'post') { hcMode = 'post'; hcIdx = -1; hc.classList.remove('on'); void hc.offsetWidth; paintHc(); }
      return;
    }
    const r = e.target.closest?.('.sq-row');
    const i = r && r.dataset.i !== undefined ? +r.dataset.i : -1;
    if (i >= 0) {
      if (hcMode !== 'hero' || i !== hcIdx) { hcMode = 'hero'; hcIdx = i; hc.classList.remove('on'); void hc.offsetWidth; paintHc(); }
    }
  });
  list.addEventListener('pointerleave', scheduleHcHide);
  hc.addEventListener('pointerenter', cancelHcHide);
  hc.addEventListener('pointerleave', scheduleHcHide);

  window.addEventListener('keydown', (e) => {
    if (!document.body.classList.contains('in-run') || /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyL' && !e.repeat) { e.preventDefault(); toggleExpand(); return; }
    if (combat()?.extracted) return;
    if (e.code === 'KeyY' && !e.repeat) { e.preventDefault(); combat()?.recallBots?.(); return; }
    const m = SQUAD_MODES.find((x) => x.key === e.code);
    if (m) { e.preventDefault(); issue(m.id); }
  });

  let acc = 0;
  onTick((dt) => {
    acc -= dt; if (acc > 0) return; acc = 0.25;
    const c = combat();
    const active = !!(c?.on && !c.run.picking && document.body.classList.contains('in-run'));
    if (!active) { wrap.classList.remove('on'); botDock.classList.remove('has-ai'); return; }
    syncMini();

    // Always populate Top Bar live (works in standard play, co-op, AND Raid Boss demo!)
    const df = getDifficulty(c.run.diff);
    f('diff').textContent = `${df.ico} ${df.label}`;
    f('diff').dataset.tip = `${df.label} Difficulty — ${df.tip}`;
    const evEl = f('ev');
    const evTxt = c.run.event ? `${c.run.event.ico} ${c.run.event.title} ${Math.ceil(c.run.event.left)}s` : (c.run.mut ? `${c.run.mut.ico} ${c.run.mut.label}` : '');
    evEl.textContent = evTxt; evEl.classList.toggle('on', !!evTxt);
    evEl.dataset.tip = c.run.event ? `${c.run.event.title} — ${c.run.event.sub}` : (c.run.mut ? `${c.run.mut.label} Wave — ${c.run.mut.tip}` : '');
    const H0 = c.hero || {};
    const postTier = build?.level || 1;
    const lvCap = heroCapForPost(postTier);
    f('lv').textContent = H0.lvl >= lvCap && postTier < 3 ? `${H0.lvl}/${lvCap}🔒` : String(H0.lvl || 1);
    f('lvW').dataset.tip = H0.lvl >= lvCap && postTier < 3
      ? `Team Level ${H0.lvl} (Capped at ${lvCap} — Upgrade to ${postTierOf(postTier + 1).badge}!)`
      : `Team Level ${H0.lvl || 1} (${Math.round(H0.xp || 0)} / ${Math.round(H0.need || 22)} XP · ${Number.isFinite(lvCap) ? 'Cap ' + lvCap : 'Uncapped until extraction'})`;
    f('xp').style.width = `${Math.min(100, Math.round(((H0.xp || 0) / Math.max(1, H0.need || 16)) * 100))}%`;
    const p = econ?.post, st = econ?.stock || {};
    const resKeys = ['wood', 'stone', 'copper', 'iron', 'silver', 'gold'];
    const resSig = resKeys.map((k) => st[k] || 0).join(',');
    if (f('res').dataset.sig !== resSig) {
      f('res').dataset.sig = resSig;
      f('res').innerHTML = resKeys.map((k) => {
        const n = st[k] || 0, r = RES[k], ico = iconSvg ? iconSvg(k, r.color, 18) : '';
        return `<span class="hi-tip" data-tip="${r.name} (${n}) — ${RES_TIP[k]}" style="opacity:${n > 0 ? 1 : 0.45}">${ico}<b>${n}</b></span>`;
      }).join('');
    }
    f('kills').textContent = fmtN(c.run.kills || 0);
    const aliveN = c.comingCount?.() ?? 0;
    f('alive').textContent = String(aliveN);
    f('aliveW')?.classList.toggle('hot', aliveN >= 200);
    f('wv').textContent = c.waveShort?.() || 'W1';
    f('time').textContent = fmt(c.run.t || 0);

    // Always render Dual-State Top-Left Party Frame & Right-Side Bot Control Bar during active run
    wrap.classList.add('on');
    const hasAi = c.players.some((q) => q.ai || q.seatAI);
    const prevDock = botDock.classList.contains('has-ai');
    botDock.classList.toggle('has-ai', hasAi);
    if (hasAi !== prevDock) window.__syncDock?.();
    const curMode = SQUAD_MODES.find((x) => x.id === squadCmd.mode) || SQUAD_MODES[0];
    hdr.innerHTML = `<b>⚔ SQUAD${hasAi ? ` <span class="st-pill">${curMode.ico} ${curMode.label}</span>` : ''}</b><span class="tog">${expanded ? '▾ L' : '▸ L'}</span>`;

    const rows = c.botStatus?.() || [];
    const meEnt = world?.leader?.() || { x: 0, z: 0 };
    const sr = stage.getBoundingClientRect(), pv = V();
    let sosHtml = '', sosGoal = '';
    list.innerHTML = '';

    // Command Post status row pinned to the top of the party frames
    const postMax = Math.max(1, econ?.postMax || 1);
    const tierInfo = postTierOf(postTier);
    const postEl = document.createElement('div');
    if (p?.built) {
      const pDead = !!p.dead || p.hp <= 0;
      const pHp = pDead ? 0 : Math.ceil(p.hp);
      const pPct = pDead ? 0 : Math.max(0, Math.min(100, Math.round((p.hp / postMax) * 100)));
      const pCol = pDead || pPct < 35 ? '#ff5a4a' : pPct < 60 ? '#ffb83a' : '#ffd34d';
      const pdx = p.t ? p.t.x - meEnt.x : 0, pdz = p.t ? p.t.z - meEnt.z : 0, pdd = Math.round(Math.hypot(pdx, pdz));
      const pLoc = p.t && pdd >= 6 ? `${dirArrow(pdx, pdz)}${pdd} m` : '';
      postEl.className = `sq-post${pDead ? ' dead' : pPct < 35 ? ' low' : pPct < 60 ? ' warn' : ''}${!pDead && p.hurt > 0 ? ' hurt' : ''}`;
      postEl.style.setProperty('--c', pCol);
      postEl.title = pDead ? 'Command Post destroyed' : `Command Post (${tierInfo.badge}) — ${pHp} / ${Math.round(postMax)} HP (${pPct}%)`;
      postEl.innerHTML = `<b>🏰 <span>Command Post</span>${!pDead && pPct < 35 ? '<span class="act">⚠️</span>' : ''}</b><small>${pDead ? '💀 FALLEN' : `${pHp}/${Math.round(postMax)}`}</small><div class="hp"><u style="width:${pPct}%"></u></div><div class="sq-sub"><em>${tierInfo.badge}</em><span>${pPct}%${pLoc ? ` · ${pLoc}` : ''}</span></div>`;
    } else if (p) {
      const prog = Math.max(0, Math.min(100, Math.round((p.prog || 0) * 100)));
      postEl.className = 'sq-post unbuilt';
      postEl.title = 'Command Post — Under construction';
      postEl.innerHTML = `<b>🏰 <span>Command Post</span></b><small>Building…</small><div class="hp"><u style="width:${Math.max(12, prog)}%"></u></div><div class="sq-sub"><em>Construction site</em><span>Deliver materials</span></div>`;
    } else {
      postEl.className = 'sq-post unbuilt';
      postEl.title = 'Command Post — Press B to place your fortress';
      postEl.innerHTML = `<b>🏰 <span>Command Post</span></b><small>Not built</small><div class="hp"><u style="width:0%"></u></div><div class="sq-sub"><em>No fortress yet</em><span>Press B to place</span></div>`;
    }
    list.appendChild(postEl);

    c.players.forEach((P, idx) => {
      const b = rows[idx]; if (!b) return;
      const pct = b.dead ? 0 : Math.max(0, Math.min(100, Math.round((b.hp / Math.max(1, b.max)) * 100)));
      const dpsTxt = b.dps >= 100 ? Math.round(b.dps) : b.dps >= 10 ? b.dps.toFixed(0) : b.dps.toFixed(1);
      const isMe = idx === 0 && !P.ai;
      const rl = P.ai ? getHeroRole(P) : 'auto';
      const perksN = Object.values(P.perks || {}).reduce((s, v) => s + v, 0);
      const ent = P.host ? meEnt : P.ent;
      const dx = ent ? ent.x - meEnt.x : 0, dz = ent ? ent.z - meEnt.z : 0, dd = Math.round(Math.hypot(dx, dz));
      const locTxt = !isMe && dd >= 4 ? `${dirArrow(dx, dz)}${dd} m` : '';
      const actIco = isMe ? '⭐' : statusIcon(b.status, b.dead, pct);
      if (!isMe && (b.dead || pct < 35) && !sosGoal) {
        sosGoal = b.dead ? `🚨 Revive ${b.name} (${locTxt || 'nearby'})!` : `⚠️ Help ${b.name} (${pct}% · ${locTxt || 'nearby'})`;
      }
      // Screen-edge SOS pointer for low-HP teammates off-screen (fallen teammates get the richer revive badges drawn by fx-combat.js)
      if (!isMe && ent && !b.dead && pct < 40 && sr.width > 100) {
        pv.set(ent.x, 1.4, ent.z).project(camera);
        const off = pv.z > 1 || pv.x < -0.94 || pv.x > 0.94 || pv.y < -0.94 || pv.y > 0.94;
        if (off) {
          let nx = pv.z > 1 ? -pv.x : pv.x, ny = pv.z > 1 ? -pv.y : pv.y;
          const m = Math.max(Math.abs(nx), Math.abs(ny), 0.001);
          nx = (nx / m) * 0.88; ny = (ny / m) * 0.84;
          const sx = Math.round((nx * 0.5 + 0.5) * sr.width), sy = Math.round((-ny * 0.5 + 0.5) * sr.height);
          sosHtml += `<div class="sq-ptr" style="zoom:${window.__uiZ || 1};left:${sx / (window.__uiZ || 1)}px;top:${sy / (window.__uiZ || 1)}px;--c:#ffb83a">⚠️ ${b.name} · ${dd} m ${dirArrow(dx, dz)}</div>`;
        }
      }
      const btn = document.createElement('button');
      btn.className = `sq-row${isMe ? ' me' : ''}${b.dead ? ' dead' : ''}${!b.dead && pct < 35 ? ' low' : ''}`;
      btn.style.setProperty('--c', b.color);
      btn.dataset.i = idx;
      btn.setAttribute('aria-label', b.dead ? `${b.name} is fallen — click to ping location on minimap` : `${b.name} — click to ping on minimap${P.ai ? ` · right-click to change role (${rl})` : ''}`);
      btn.innerHTML = `<b>${heroIconSvg(b.file, 14, b.color)}<span>${b.name}${isMe && !/^you$/i.test(b.name) ? ' · YOU' : ''}${ROLE_BADGE[rl] ? ' ' + ROLE_BADGE[rl] : ''}</span><span class="act" title="${escA(isMe ? 'You' : b.status)}">${actIco}</span></b><small>${b.dead ? '💀 REZ' : pct + '%'}${locTxt ? `<span class="loc">${locTxt}</span>` : ''}</small><div class="hp"><u style="width:${pct}%"></u></div><div class="sq-sub"><em>${isMe ? 'Player' : b.status}</em><span>${dpsTxt}/s · Lv ${b.lvl || 1}${perksN ? ` · ${perksN}p` : ''}</span></div>`;
      btn.onclick = (e) => {
        e.stopPropagation();
        const px = b.dead ? (P.H.tomb?.pos?.x ?? b.x ?? ent?.x) : (ent?.x ?? b.x);
        const pz = b.dead ? (P.H.tomb?.pos?.z ?? b.z ?? ent?.z) : (ent?.z ?? b.z);
        if (Number.isFinite(px) && Number.isFinite(pz)) {
          window.__mapPing?.(px, pz, { kind: b.dead ? 'dead' : 'ping', label: (b.dead ? '💀 ' : '') + b.name, ensureVisible: true, broadcast: false });
        }
      };
      if (P.ai) {
        btn.oncontextmenu = (e) => {
          e.preventDefault();
          e.stopPropagation();
          const nxt = cycleHeroRole(P);
          sfx.ping?.(1.3);
          toast?.(`<b>${b.name}</b> locked to <b>${nxt.toUpperCase()}</b>`, b.color);
        };
      }
      list.appendChild(btn);
    });
    edgeLayer.innerHTML = sosHtml;
    if (hcMode !== 'none') paintHc();

    // Update Recall spell (with cooldown progress) and Pause Build toggle in the Bot Control Bar
    const showActs = hasAi && !c.run.allBots && !c.run.ghost;
    actsRow.style.display = showActs ? 'grid' : 'none';
    if (showActs) {
      const cd = c.recallCd || 0, cdPct = cd > 0 ? Math.min(100, Math.round((cd / 120) * 100)) : 0;
      recBtn.classList.toggle('cd', cd > 0);
      recBtn.disabled = cd > 0;
      recBtn.innerHTML = cd > 0
        ? `<span class="cdbar" style="width:${cdPct}%"></span><kbd>Y</kbd><span class="sq-si">${botSvg('recall')}</span><span>${fmt(Math.ceil(cd))}</span>`
        : `<kbd>Y</kbd><span class="sq-si">${botSvg('recall')}</span><span>Recall</span>`;
      const paused = !!botBudget.frozen;
      spendBtn.classList.toggle('on', paused);
      spendBtn.setAttribute('aria-pressed', String(paused));
      spendBtn.innerHTML = `<span class="dot"></span><span class="sq-si">${botSvg(paused ? 'pause' : 'build')}</span><span>${paused ? 'Paused' : 'Pause Build'}</span>`;
    }

    // the "what now" line lives in the Next strip (fx-nudge.js); this panel stays a roster
    void sosGoal;
  });

  // ------------------------------------------------------------------ Internal squad role assignments (used by AI teammates; no Role Call banner)
  const RC_NEXT = { build: 'hold', hold: 'gather', gather: 'scout', scout: 'build' }, RC_AI = { build: 'auto', hold: 'defend', gather: 'gather', scout: 'auto' };
  const RC_PAT = ['build', 'hold', 'gather', 'hold', 'build', 'hold', 'gather', 'hold'];
  const RC = { run: null, map: new Map(), laneSig: '' };
  const laneList = () => window.__nudge?.lanes?.() || [];
  const autoAssign = (c) => {
    RC.map.clear(); const ps = c.players || [], n = ps.length, want = RC_PAT.slice(0, Math.max(1, n)), rows = c.botStatus?.() || [], fileOf = (P) => rows[ps.indexOf(P)]?.file;
    const free = ps.slice();
    const take = (P, role) => { RC.map.set(P, { role }); free.splice(free.indexOf(P), 1); want.splice(want.indexOf(role), 1); };
    // the local player gets the job that matters most for the squad size: building
    if (ps[0] && !ps[0].ai) take(ps[0], 'build');
    const stat = { hold: 'tank', gather: 'scout', build: 'support', scout: 'scout' };
    while (want.length && free.length) {
      const role = want[0], k = stat[role];
      const best = free.slice().sort((a, b) => (heroStrengthOf(fileOf(b))[k] || 0) - (heroStrengthOf(fileOf(a))[k] || 0))[0];
      take(best, role);
    }
    for (const P of free) RC.map.set(P, { role: 'hold' });
    spreadLanes();
  };
  const spreadLanes = () => { const L = laneList(); let i = 0; for (const [, r] of RC.map) if (r.role === 'hold') r.laneId = L.length ? L[i++ % L.length].id : undefined; };
  const rolesNow = () => {
    const c = combat(); if (!c?.on) return [];
    const rows = c.botStatus?.() || [];
    return (c.players || []).map((P, i) => ({ P, name: rows[i]?.name || P.name || 'Hero', role: RC.map.get(P)?.role || 'build', laneId: RC.map.get(P)?.laneId, file: rows[i]?.file, color: rows[i]?.color, me: i === 0 && !P.ai }));
  };
  const setRole = (P, role) => {
    const c = combat(); if (c?.setRole) c.setRole(P, role);
    const r = RC.map.get(P) || {}; r.role = role; RC.map.set(P, r); spreadLanes();
    if (P.ai && !c?.setRole) squadCmd.roles.set(P, RC_AI[role]);
  };
  const cycleRole = (P) => { const cur = (combat()?.roles?.() || rolesNow()).find((x) => x.P === P)?.role || 'build'; setRole(P, RC_NEXT[cur] || 'build'); sfx.ping?.(1.25); };
  onTick(() => {
    const c = combat();
    if (!c?.on || c.run.picking) return;
    if (RC.run !== c.run) { RC.run = c.run; autoAssign(c); }
    if (RC.map.size !== (c.players || []).length) { const had = new Map(RC.map); autoAssign(c); for (const [P, r] of had) if (c.players.includes(P)) RC.map.set(P, r); }
    if (!RC.laneSig || RC.laneSig !== laneList().map((l) => l.id).join()) { RC.laneSig = laneList().map((l) => l.id).join(); spreadLanes(); }
  });

  return { issue, paintBar, toggleExpand, roles: () => rolesNow(), setRole, cycleRole, roleCallOpen: () => false, showRoleCall: () => {} };
};

