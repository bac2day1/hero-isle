// Hero Isle · 3-Step New Game & Multiplayer Lobby Wizard
// Step 1: Game & Network (Host/Solo sets Play Mode, Name, Tick, Difficulty, Max Players, AI Bot Orders; Join Room joins & advances)
// Step 2: Choose Hero (All 13 heroes across Tank, Ranged, Caster; live 3D turntable, ability reel & kit)
// Step 3: Lobby (Unified party roster: players with hero, ping, ready, promote to host; remaining slots are Bots set to Random with Host click-to-pick overlay)
import { classLabel } from './fx-heroes.js';

const SQUADS = [
  [1, 'Solo', 'Just you'],
  [2, 'Duo', '1 ally'],
  [4, 'Squad', 'Classic 4×'],
  [6, 'Raid', 'Big team'],
  [8, 'Full Party', 'Max 8×'],
];
const DIFF_INFO = {
  cupcake:   { ico: '🧁', label: 'Cupcake',   desc: 'Half the horde — relaxed build & explore' },
  casual:    { ico: '🌱', label: 'Casual',    desc: 'Forgiving pace for new squads' },
  standard:  { ico: '⚔️', label: 'Standard',  desc: 'Balanced hordes & crisp progression' },
  heroic:    { ico: '🔥', label: 'Heroic',    desc: 'Tougher elites & faster waves' },
  nightmare: { ico: '💀', label: 'Nightmare', desc: 'Relentless swarms for pro squads' },
};
const ORDERS = [
  { id: 'full',    ico: '⚔️', name: 'Full Auto',   desc: 'Fight, gather, build defenses & hunt camps.' },
  { id: 'guard',   ico: '🏰', name: 'Base Guard',  desc: 'Defend & build the base; stay near home.' },
  { id: 'harvest', ico: '⛏️', name: 'Gatherers',   desc: 'Fight & gather resources; you handle building.' },
  { id: 'follow',  ico: '🛡️', name: 'Escort Only', desc: 'Stay by your side and fight; no gathering or building.' },
];
const GROUPS = [
  { cls: 'Knight', ico: '🛡️', title: 'Tank',   col: '#9fd8ff' },
  { cls: 'Ranger', ico: '🏹', title: 'Ranged', col: '#9dffb8' },
  { cls: 'Mage',   ico: '✨', title: 'Caster', col: '#c9a6ff' },
];
const NET_MODES = [
  ['lan', '⚡ LAN 120Hz'],
  ['internet', '🌐 Internet 30Hz'],
];
const STATS = [
  { label: 'HP',  col: '#4ade80' },
  { label: 'DMG', col: '#ff6b5a' },
  { label: 'SPD', col: '#38bdf8' },
  { label: 'RNG', col: '#facc15' },
];
const SAVE_KEY = 'hi-lobby-v2';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

const LOBBY_CSS = `
.lb{position:absolute;inset:0;z-index:45;display:none;place-items:center;pointer-events:auto;padding:12px;background:radial-gradient(120% 90% at 50% 0%,rgba(40,62,112,.38),rgba(4,7,14,.9));font:500 13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#eaf2ff;-webkit-font-smoothing:antialiased}
.lb.on{display:grid !important}
.lb *{box-sizing:border-box}
.lb button{font:inherit;color:inherit}
.lb :focus-visible{outline:2px solid #ffd34d;outline-offset:2px}

.lb-card{position:relative;width:min(1120px,96vw);max-height:95vh;display:flex;flex-direction:column;gap:12px;padding:16px 20px;border-radius:20px;background:linear-gradient(180deg,rgba(18,26,46,.97),rgba(9,14,26,.98));border:1px solid rgba(255,255,255,.14);box-shadow:0 32px 96px rgba(0,0,0,.72),inset 0 1px 0 rgba(255,255,255,.09);animation:lbIn .18s ease-out}
@keyframes lbIn{from{opacity:0;transform:translateY(8px) scale(.985)}to{opacity:1;transform:none}}
@keyframes lbPulse{50%{opacity:.28}}

/* Header & Stepper */
.lb-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,.09);flex:0 0 auto}
.lb-brand{display:flex;flex-direction:column;line-height:1.05;flex:0 0 auto}
.lb-brand b{font:900 10px/1 system-ui;letter-spacing:.22em;color:#ffd34d}
.lb-brand span{font:900 19px/1.15 system-ui;letter-spacing:-.01em;color:#fff}

.lb-steps{display:flex;align-items:center;gap:6px;padding:4px;border-radius:14px;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.08)}
.lb-step{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:0 14px;border-radius:10px;border:1px solid transparent;background:transparent;cursor:pointer;font:800 12.5px/1 system-ui;color:#9eb0d0;white-space:nowrap;transition:background .14s,border-color .14s,color .14s}
.lb-step i{width:21px;height:21px;border-radius:50%;display:grid;place-items:center;font-style:normal;font:900 11px system-ui;background:rgba(255,255,255,.1);color:#cfe0ff;flex:0 0 auto}
.lb-step:hover{background:rgba(255,255,255,.06);color:#fff}
.lb-step.on{background:linear-gradient(180deg,rgba(255,211,77,.24),rgba(255,211,77,.09));border-color:rgba(255,211,77,.65);color:#fff}
.lb-step.on i{background:#ffd34d;color:#1b1200}
.lb-step.done i{background:#7dffa0;color:#062014}
.lb-step[hidden]{display:none}
.lb-x{width:36px;height:36px;border-radius:11px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);cursor:pointer;font:800 15px system-ui;flex:0 0 auto}
.lb-x:hover{background:rgba(255,106,90,.18);border-color:rgba(255,106,90,.48)}

/* Shared buttons & section headers */
.lb-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:0 16px;border-radius:11px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.07);font:800 13px/1 system-ui;cursor:pointer;white-space:nowrap;transition:background .14s,border-color .14s,filter .14s}
.lb-btn:hover{background:rgba(255,255,255,.13);border-color:rgba(255,255,255,.28)}
.lb-btn.go{background:linear-gradient(180deg,#ffe27a,#ffc533);color:#231700;border-color:transparent;box-shadow:0 6px 20px -6px #ffc533}
.lb-btn.go:hover{filter:brightness(1.07)}
.lb-btn.hero{background:linear-gradient(180deg,color-mix(in srgb,var(--c,#7dffa0) 88%,#fff),var(--c,#7dffa0));color:#0a1020;border-color:transparent;box-shadow:0 6px 20px -6px var(--c,#7dffa0)}
.lb-btn.red{border-color:rgba(255,106,90,.45);background:rgba(255,106,90,.12);color:#ffd2cc}
.lb-btn.sm{min-height:32px;padding:0 11px;font-size:12px;border-radius:9px}
.lb-btn[disabled]{opacity:.4;cursor:not-allowed;filter:none;box-shadow:none}
.lb-sec-h{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 7px}
.lb-sec-h h4{margin:0;font:850 11px/1 system-ui;letter-spacing:.12em;text-transform:uppercase;color:#8fa3c7}
.lb-sec-h small{font:700 11.5px system-ui;color:#9eb0d0}

/* Panes */
.lb-pane{display:none;flex-direction:column;gap:13px}
.lb-pane.on{display:flex}

/* STEP 1: Game & Network */
.lb-modes{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.lb-mode{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:14px;border:1.5px solid rgba(255,255,255,.11);background:rgba(255,255,255,.04);cursor:pointer;text-align:left;transition:background .14s,border-color .14s}
.lb-mode:hover{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.24)}
.lb-mode.on{background:linear-gradient(180deg,rgba(255,211,77,.18),rgba(255,211,77,.05));border-color:#ffd34d;box-shadow:0 0 20px -8px #ffd34d}
.lb-mode .e{font-size:24px;line-height:1;flex:0 0 auto}
.lb-mode b{display:block;font:850 14.5px/1.15 system-ui;color:#fff}
.lb-mode span{display:block;font:600 11.5px/1.3 system-ui;color:#a5b6d4;margin-top:2px}

.lb-netbox{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:10px 14px;border-radius:14px;background:rgba(88,180,255,.07);border:1px solid rgba(88,180,255,.28)}
.lb-fld{display:flex;flex-direction:column;gap:4px}
.lb-fld label{font:800 10px/1 system-ui;letter-spacing:.1em;text-transform:uppercase;color:#9eb0d0}
.lb-in{height:38px;padding:0 11px;border-radius:9px;border:1px solid rgba(255,255,255,.22);background:#0a1222;color:#fff;font:700 13.5px system-ui;width:154px}
.lb-in:focus{border-color:#ffd34d;outline:none}
.lb-in.code{width:110px;font:900 20px/1 ui-monospace,Consolas,monospace;letter-spacing:.22em;text-align:center;text-transform:uppercase}
.lb-codechip{display:inline-flex;align-items:center;gap:10px;padding:6px 14px;border-radius:11px;background:rgba(0,0,0,.35);border:1px solid rgba(255,211,77,.45)}
.lb-codechip b{font:900 22px/1 ui-monospace,Consolas,monospace;letter-spacing:.24em;color:#ffd34d}
.lb-rooms{display:flex;flex-wrap:wrap;gap:7px;align-items:center;flex:1}
.lb-rm{display:inline-flex;align-items:center;gap:8px;padding:6px 11px;border-radius:10px;border:1px solid rgba(125,255,160,.35);background:rgba(125,255,160,.09);cursor:pointer;font:750 12px system-ui;color:#eaf2ff}
.lb-rm:hover{background:rgba(125,255,160,.2)}
.lb-rm b{font-family:ui-monospace,monospace;color:#ffd34d}
.lb-seg{display:inline-flex;gap:4px;padding:3px;border-radius:11px;background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.09)}
.lb-seg button{min-height:34px;padding:0 11px;border-radius:8px;border:0;background:transparent;cursor:pointer;font:800 12px system-ui;color:#b8c8e6;white-space:nowrap}
.lb-seg button.on{background:rgba(125,255,160,.18);color:#7dffa0;box-shadow:inset 0 0 0 1px rgba(125,255,160,.5)}

.lb-s1-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.lb-diffs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.lb-diff{display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:3px;min-height:66px;padding:7px 5px;border-radius:12px;border:1.5px solid rgba(255,255,255,.11);background:rgba(255,255,255,.04);cursor:pointer;text-align:center;min-width:0;transition:background .14s,border-color .14s}
.lb-diff:hover{background:rgba(255,255,255,.08)}
.lb-diff.on{background:linear-gradient(180deg,rgba(255,211,77,.2),rgba(255,211,77,.05));border-color:#ffd34d}
.lb-diff i{font-style:normal;font-size:18px;line-height:1}
.lb-diff b{font:850 12.5px/1.1 system-ui;color:#fff;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.lb-diff span{font:600 10px/1.2 system-ui;color:#9eb0d0;overflow-wrap:anywhere}

.lb-sizes{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.lb-sz{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:66px;padding:8px 5px;border-radius:12px;border:1.5px solid rgba(255,255,255,.11);background:rgba(255,255,255,.04);cursor:pointer;text-align:center;transition:background .14s,border-color .14s}
.lb-sz:hover{background:rgba(255,255,255,.08)}
.lb-sz.on{background:linear-gradient(180deg,rgba(255,211,77,.2),rgba(255,211,77,.05));border-color:#ffd34d}
.lb-sz b{font:900 16px/1 system-ui;color:#fff}
.lb-sz span{font:750 11px/1.15 system-ui;color:#cfe0ff;white-space:nowrap}
.lb-sz small{font:600 10px/1.1 system-ui;color:#8fa3c7;white-space:nowrap}

.lb-orders{display:grid;grid-template-columns:repeat(4,1fr);gap:9px}
.lb-ord{display:flex;flex-direction:column;gap:4px;padding:10px 12px;border-radius:12px;border:1.5px solid rgba(255,255,255,.11);background:rgba(255,255,255,.04);cursor:pointer;text-align:left;transition:background .14s,border-color .14s}
.lb-ord:hover{background:rgba(255,255,255,.08)}
.lb-ord.on{background:linear-gradient(180deg,rgba(125,255,160,.18),rgba(125,255,160,.05));border-color:#7dffa0}
.lb-ord b{font:850 13.5px/1.15 system-ui;color:#fff;display:flex;align-items:center;gap:6px}
.lb-ord span{font:600 11px/1.32 system-ui;color:#9eb0d0}

/* STEP 2: Choose Your Hero */
.lb-s2{display:grid;grid-template-columns:1.08fr 1fr;gap:16px;align-items:start}
.lb-roster{display:flex;flex-direction:column;gap:9px}
.lb-grp h5{margin:0 0 5px;display:flex;align-items:center;gap:6px;font:850 10.5px/1 system-ui;letter-spacing:.09em;text-transform:uppercase;color:var(--gc)}
.lb-hrow{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}
.lb-hrow.c3{grid-template-columns:repeat(3,1fr)}
.lb-tile{position:relative;display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 4px;border-radius:12px;border:2px solid rgba(255,255,255,.08);background:rgba(255,255,255,.04);cursor:pointer;transition:transform .12s,border-color .12s,background .12s}
.lb-tile:hover{transform:translateY(-2px);border-color:rgba(255,255,255,.32);background:rgba(255,255,255,.08)}
.lb-tile.on{border-color:var(--c);background:linear-gradient(180deg,color-mix(in srgb,var(--c) 22%,rgba(255,255,255,.06)),rgba(255,255,255,.03));box-shadow:0 0 18px -5px var(--c)}
.lb-tile.taken{opacity:.52;cursor:not-allowed}
.lb-tile.taken:hover{transform:none;border-color:rgba(255,255,255,.12)}
.lb-por{position:relative;width:52px;height:52px;border-radius:10px;overflow:hidden;background:radial-gradient(ellipse at 50% 88%,color-mix(in srgb,var(--c) 44%,#18223a),#10182b 75%);flex:0 0 auto}
.lb-por img{position:absolute;left:50%;top:2%;height:118%;width:auto;transform:translateX(-50%);pointer-events:none}
.lb-por .ico{position:absolute;left:2px;bottom:2px;line-height:0;filter:drop-shadow(0 1px 2px #000)}
.lb-tile.wait .lb-por img{display:none}
.lb-tile.wait .lb-por .ico{left:50%;top:50%;bottom:auto;transform:translate(-50%,-50%) scale(1.65)}
.lb-tile b{font:800 11.5px/1.15 system-ui;color:#eef4ff;text-align:center;white-space:nowrap}
.lb-tag{position:absolute;top:-7px;right:-4px;padding:2px 6px;border-radius:99px;font:900 9px/1.1 system-ui;letter-spacing:.03em;box-shadow:0 2px 6px rgba(0,0,0,.5)}
.lb-tag.you{background:#ffd34d;color:#221600}
.lb-tag.bot{background:#67d8ff;color:#05202b}
.lb-tag.hum{background:#ff6a88;color:#29000f}

/* Right Showcase */
.lb-showcard{display:flex;flex-direction:column;gap:9px;padding:12px 14px;border-radius:16px;background:linear-gradient(135deg,color-mix(in srgb,var(--c,#9fd8ff) 11%,rgba(14,22,40,.92)),rgba(9,14,26,.95));border:1px solid color-mix(in srgb,var(--c,#9fd8ff) 32%,rgba(255,255,255,.1));border-left:3.5px solid var(--c,#9fd8ff)}
.lb-visuals{display:grid;grid-template-columns:136px 1fr;gap:10px}
.lb-stage{position:relative;height:142px;border-radius:12px;overflow:hidden;background:radial-gradient(ellipse at 50% 90%,color-mix(in srgb,var(--c,#789) 45%,#141c30),#0d1322);border:1px solid rgba(255,255,255,.11)}
.lb-stage .spin{position:absolute;bottom:5px;left:0;right:0;text-align:center;font:800 8.5px system-ui;letter-spacing:.14em;opacity:.48;pointer-events:none}
.lb-reelbox{display:flex;flex-direction:column;gap:5px}
.lb-reel-cv{position:relative;height:114px;border-radius:12px;overflow:hidden;background:radial-gradient(ellipse at 50% 80%,color-mix(in srgb,var(--c,#789) 24%,#0c1322),#070b16);border:1px solid rgba(255,255,255,.11)}
.lb-live{position:absolute;top:5px;left:6px;z-index:1;display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:5px;background:rgba(0,0,0,.5);font:900 8.5px system-ui;letter-spacing:.1em;pointer-events:none}
.lb-live i{width:6px;height:6px;border-radius:50%;background:#ff4d5e;animation:lbPulse 1.2s infinite}
.lb-cap{display:flex;align-items:center;gap:6px;font:800 12px system-ui}
.lb-cap .k{padding:2px 6px;border-radius:5px;font:900 9.5px system-ui;color:#0a1020;background:var(--kc,#ffd34d)}
.lb-pips{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
.lb-pips i{height:3px;border-radius:2px;background:rgba(255,255,255,.14)}
.lb-pips i.on{background:var(--c,#ffd34d)}

.lb-hero-hdr{display:flex;align-items:center;gap:10px}
.lb-hero-hdr h3{margin:0;font:900 17.5px/1.1 system-ui;color:#fff}
.lb-hero-hdr h3 em{font-style:normal;font-weight:700;font-size:12px;color:var(--c);margin-left:6px}
.lb-hero-hdr p{margin:2px 0 0;font:550 11.5px/1.3 system-ui;color:#bfd0ee}
.lb-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.lb-st small{display:flex;justify-content:space-between;font:850 10px system-ui;color:var(--sc,#9eb0d0);margin-bottom:3px}
.lb-st i{display:flex;gap:2px}
.lb-st u{flex:1;height:5px;border-radius:2px;background:rgba(255,255,255,.12)}
.lb-st u.f{background:var(--sc,var(--c));box-shadow:0 0 6px -1px var(--sc,var(--c))}
.lb-pass{display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:10px;background:rgba(0,0,0,.24);font:600 11px/1.3 system-ui;color:#dce8ff}
.lb-pass svg{width:20px;height:20px;flex:0 0 20px}
.lb-pass b{color:var(--c)}
.lb-abs{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.lb-ab{display:flex;gap:7px;align-items:flex-start;padding:6px 8px;border-radius:10px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.04);cursor:pointer;text-align:left}
.lb-ab:hover{background:rgba(255,255,255,.08)}
.lb-ab.hot{border-color:var(--c);background:rgba(255,255,255,.09)}
.lb-ab svg{width:20px;height:20px;flex:0 0 20px;margin-top:1px}
.lb-ab b{display:flex;align-items:center;gap:5px;font:850 11.5px/1.15 system-ui;color:#fff}
.lb-ab b em{font-style:normal;font:900 9px system-ui;padding:1px 5px;border-radius:4px;background:var(--c);color:#0a1020}
.lb-ab b u{text-decoration:none;font:650 9.5px ui-monospace,monospace;color:#9eb0d0;margin-left:auto}
.lb-ab span{display:block;font:550 10.5px/1.25 system-ui;color:#a9bbd9;margin-top:2px}

/* STEP 3: Unified Lobby */
.lb-lob-bar{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:9px 14px;border-radius:13px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.11)}
.lb-lob-bar.online{background:rgba(88,180,255,.08);border-color:rgba(88,180,255,.3)}
.lb-lob-meta{display:flex;align-items:center;flex-wrap:wrap;gap:8px;flex:1;font:750 12.5px system-ui;color:#cfe0ff}
.lb-pill{display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:8px;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.1);font:800 11.5px/1 system-ui;color:#dce8ff;white-space:nowrap}
.lb-pill.ok{border-color:rgba(125,255,160,.45);color:#9dffb8;background:rgba(125,255,160,.1)}
.lb-pill.gold{border-color:rgba(255,211,77,.5);color:#ffd34d;background:rgba(255,211,77,.12)}

.lb-roster-grid{display:grid;grid-template-columns:1fr;gap:8px}
.lb-roster-grid.two{grid-template-columns:repeat(2,minmax(0,1fr))}
.lb-row{display:flex;align-items:center;gap:11px;min-height:58px;padding:8px 12px;border-radius:13px;border:1.5px solid rgba(255,255,255,.11);background:rgba(255,255,255,.04);transition:background .14s,border-color .14s,transform .1s}
.lb-row.you{border-color:rgba(255,211,77,.55);background:linear-gradient(90deg,rgba(255,211,77,.14),rgba(255,211,77,.03))}
.lb-row.hum{border-color:rgba(103,216,255,.35);background:linear-gradient(90deg,rgba(103,216,255,.1),rgba(255,255,255,.03))}
.lb-row.bot{border-style:dashed;border-color:rgba(255,255,255,.18);background:rgba(255,255,255,.025)}
.lb-row.bot.picked{border-style:solid;border-color:color-mix(in srgb,var(--c,#67d8ff) 45%,rgba(255,255,255,.14));background:rgba(255,255,255,.045)}
.lb-row.bot.edit{cursor:pointer}
.lb-row.bot.edit:hover{border-color:#67d8ff;background:rgba(103,216,255,.1);transform:translateY(-1px)}
.lb-row-av{width:38px;height:38px;border-radius:11px;display:grid;place-items:center;background:rgba(0,0,0,.32);border:1px solid rgba(255,255,255,.12);font-size:20px;flex:0 0 38px}
.lb-row-main{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
.lb-row-top{display:flex;align-items:center;gap:6px;min-width:0}
.lb-row-top b{font:850 13.5px/1.15 system-ui;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-row-sub{font:700 11.5px/1.15 system-ui;color:#9eb0d0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-badge{display:inline-flex;align-items:center;gap:3px;padding:2px 6px;border-radius:6px;font:900 9.5px/1.1 system-ui;letter-spacing:.04em;text-transform:uppercase;flex:0 0 auto}
.lb-badge.host{background:rgba(255,211,77,.2);color:#ffd34d;border:1px solid rgba(255,211,77,.45)}
.lb-badge.you{background:#ffd34d;color:#1e1400}
.lb-badge.bot{background:rgba(103,216,255,.16);color:#8be4ff;border:1px solid rgba(103,216,255,.35)}
.lb-badge.away{background:rgba(255,106,90,.2);color:#ff9a8a;border:1px solid rgba(255,106,90,.4)}
.lb-row-end{display:flex;align-items:center;gap:7px;flex:0 0 auto}
.lb-ping{padding:3px 7px;border-radius:7px;font:800 11px/1 ui-monospace,monospace;background:rgba(0,0,0,.32);border:1px solid rgba(255,255,255,.1);color:#9eb0d0;white-space:nowrap}
.lb-ping.g{color:#7dffa0;border-color:rgba(125,255,160,.35)}
.lb-ping.y{color:#ffd34d;border-color:rgba(255,211,77,.35)}
.lb-ping.r{color:#ff8a7a;border-color:rgba(255,106,90,.4)}
.lb-rdy{padding:4px 8px;border-radius:8px;font:850 11px/1 system-ui;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#9eb0d0;white-space:nowrap}
.lb-rdy.on{background:rgba(125,255,160,.16);border-color:rgba(125,255,160,.5);color:#7dffa0}
.lb-edit-hint{font:800 11px/1 system-ui;color:#67d8ff;padding:4px 8px;border-radius:8px;background:rgba(103,216,255,.12);border:1px solid rgba(103,216,255,.3);white-space:nowrap}

/* Bot Hero Picker Overlay */
.lb-ov{position:absolute;inset:0;z-index:20;display:grid;place-items:center;padding:18px;border-radius:20px;background:rgba(5,9,18,.78);backdrop-filter:blur(6px);animation:lbIn .14s ease-out}
.lb-ov-card{width:min(820px,96%);display:flex;flex-direction:column;gap:12px;padding:16px 18px;border-radius:16px;background:linear-gradient(180deg,rgba(22,32,56,.99),rgba(11,17,32,.99));border:1.5px solid rgba(103,216,255,.45);box-shadow:0 24px 70px rgba(0,0,0,.78)}
.lb-ov-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,.1)}
.lb-ov-hd h3{margin:0;font:900 16px/1.1 system-ui;color:#fff}
.lb-ov-hd small{font:700 11.5px system-ui;color:#9eb0d0}
.lb-ov-rand{display:flex;align-items:center;gap:10px;padding:9px 13px;border-radius:12px;border:1.5px dashed rgba(103,216,255,.5);background:rgba(103,216,255,.09);cursor:pointer;text-align:left;transition:background .14s,border-color .14s}
.lb-ov-rand:hover,.lb-ov-rand.cur{border-style:solid;border-color:#67d8ff;background:rgba(103,216,255,.18)}
.lb-ov-rand i{font-style:normal;font-size:22px;line-height:1}
.lb-ov-rand b{display:block;font:850 13.5px/1.15 system-ui;color:#fff}
.lb-ov-rand span{display:block;font:650 11px/1.2 system-ui;color:#b8d4f0}
.lb-ov-grps{display:flex;flex-direction:column;gap:9px}
.lb-ov-g h5{margin:0 0 5px;font:850 10.5px/1 system-ui;letter-spacing:.09em;text-transform:uppercase;color:var(--gc)}
.lb-bot-tray{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}
.lb-bot-tray.c3{grid-template-columns:repeat(3,minmax(0,1fr))}
.lb-btile{position:relative;display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:11px;border:1.5px solid rgba(255,255,255,.11);background:rgba(255,255,255,.045);cursor:pointer;text-align:left;transition:border-color .14s,background .14s}
.lb-btile:hover{border-color:var(--c);background:rgba(255,255,255,.1)}
.lb-btile.cur{border-color:#67d8ff;background:rgba(103,216,255,.18);box-shadow:inset 0 0 0 1px #67d8ff}
.lb-btile.taken{opacity:.62}
.lb-btile.locked{opacity:.4;cursor:not-allowed}
.lb-btile b{display:block;font:800 12.5px/1.15 system-ui;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-btile small{display:block;font:700 10.5px/1.15 system-ui;color:#9eb0d0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* Footer */
.lb-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.09);flex:0 0 auto}
.lb-msg{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;font:700 12.5px system-ui;color:#bfd0ee;text-align:center}
.lb-msg.warn{color:#ffd98a}
.lb-msg.ok{color:#9dffb8}
.lb-msg.err{color:#ff9a8a}
.lb-acts{display:flex;align-items:center;gap:8px;flex:0 0 auto}

@media (max-width:960px){
  .lb-s1-grid,.lb-s2,.lb-roster-grid.two{grid-template-columns:1fr}
  .lb-modes{grid-template-columns:1fr}
  .lb-orders{grid-template-columns:repeat(2,1fr)}
  .lb-bot-tray,.lb-bot-tray.c3{grid-template-columns:repeat(2,1fr)}
  .lb-brand{display:none}
  .lb-card{overflow-y:auto}
}
`;

export const createLobby = (deps) => {
  const { ui, css, ROSTER, heroIconSvg, getStudio, abRows, svg, sfx = {} } = deps;
  if (css && !css.textContent.includes('.lb-steps{')) css.textContent += LOBBY_CSS;

  const byFile = (f) => ROSTER.find((r) => r.file === f) || null;
  const play = (k, ...a) => { try { sfx[k]?.(...a); } catch {} };
  const st8 = () => { try { return deps.getState?.() || {}; } catch { return {}; } };
  const netApi = () => { try { return deps.getNet?.() || window.__net || null; } catch { return null; } };
  const NS = () => netApi()?.state || null;
  const inRoom = () => (NS()?.phase || 'off') !== 'off';
  const amHost = () => inRoom() && !!NS().host;
  const guest = () => inRoom() && !amHost();

  const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') || {}; } catch { return {}; } })();
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ my: L.my, mode: L.mode, netMode: L.netMode, name: L.name })); } catch {} };

  const L = {
    isOpen: false,
    step: 1,
    mode: saved.mode === 'host' || saved.mode === 'join' ? saved.mode : 'solo',
    netMode: saved.netMode === 'internet' ? 'internet' : 'lan',
    name: saved.name || '',
    code: '',
    rooms: [],
    my: byFile(saved.my) ? saved.my : ROSTER[0].file,
    // Each bot slot defaults to null (= Random); Host/Solo may optionally assign a specific hero via the Lobby overlay
    bots: [],
    pickBotIdx: -1,
    autoAdvanceJoin: false,
    msg: null,
    timer: 0,
    roomsAt: 0,
    beat: 0,
  };

  let root = null, studio = null, mounted = false;

  const autoPresetOf = (a) => {
    if (!a) return 'full';
    if (a.build && a.hunt) return 'full';
    if (a.build) return 'guard';
    if (a.harvest) return 'harvest';
    return 'follow';
  };
  const remotePlayers = () => {
    const S = NS();
    if (!S || S.phase === 'off') return [];
    return (S.players || []).filter((p) => p.id !== S.id).map((p) => ({
      id: p.id, name: p.name || 'Player', host: p.id === S.hostId, away: !!p.away,
      ready: !!S.lobReady?.has?.(p.id),
      ping: Number.isFinite(S.pings?.[p.id]) ? S.pings[p.id] : null,
      file: byFile(S.picks?.[p.id]) ? S.picks[p.id] : null,
    }));
  };
  const teamSize = () => Math.max(1, Math.min(8, Number((inRoom() ? NS()?.team : null) || st8().team) || 4));
  const botCount = () => Math.max(0, teamSize() - 1 - remotePlayers().length);
  const canEditBots = () => !inRoom() || amHost();

  // Keep L.bots length matched to botCount(), defaulting new/conflicting slots to null (Random)
  const syncBotSlots = () => {
    const need = botCount();
    if (guest() && Array.isArray(NS()?.botSlots)) {
      L.bots = Array.from({ length: need }, (_, i) => byFile(NS().botSlots[i]) ? NS().botSlots[i] : null);
      return;
    }
    const used = new Set([L.my, ...remotePlayers().map((r) => r.file).filter(Boolean)]);
    while (L.bots.length < need) L.bots.push(null);
    if (L.bots.length > need) L.bots.length = need;
    for (let i = 0; i < need; i++) {
      if (L.bots[i] && used.has(L.bots[i])) L.bots[i] = null;
      if (L.bots[i]) used.add(L.bots[i]);
    }
    if (L.pickBotIdx >= need) L.pickBotIdx = -1;
  };

  // Resolve any null (Random) bot slots into unique random unpicked heroes right at launch
  const resolveBotFiles = () => {
    syncBotSlots();
    const need = botCount();
    const used = new Set([L.my, ...remotePlayers().map((r) => r.file).filter(Boolean)]);
    const out = L.bots.slice(0, need);
    for (const f of out) if (f) used.add(f);
    const pool = ROSTER.filter((r) => !used.has(r.file)).map((r) => r.file);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    for (let i = 0; i < need; i++) {
      if (!out[i] && pool.length) out[i] = pool.shift();
    }
    return out.filter(Boolean);
  };

  const ownerOf = (file) => {
    if (file === L.my) return { kind: 'you', label: 'YOU' };
    const rem = remotePlayers().find((r) => r.file === file);
    if (rem) return { kind: 'hum', label: rem.name };
    const bi = L.bots.indexOf(file);
    if (bi >= 0) return { kind: 'bot', idx: bi, label: 'Bot ' + (bi + 2 + remotePlayers().length) };
    return null;
  };

  const pushBotSlots = () => {
    if (amHost()) netApi()?.setCfg?.({ botSlots: L.bots.slice() });
  };

  const resetBotsRandom = () => {
    const need = botCount();
    L.bots = Array(need).fill(null);
    L.pickBotIdx = -1;
    pushBotSlots();
    L.msg = { tone: 'ok', text: 'All bots reset to Random.' };
    play('ping', 1.2);
    render();
  };

  const fetchRooms = async (force) => {
    if (!force && performance.now() - L.roomsAt < 4000) return;
    L.roomsAt = performance.now();
    try {
      const r = await fetch('/api/rooms', { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      L.rooms = Array.isArray(d) ? d : (Array.isArray(d?.rooms) ? d.rooms : []);
      if (L.isOpen && L.step === 1 && L.mode === 'join') render();
    } catch {}
  };

  const setMyHero = (file) => {
    if (!byFile(file)) return;
    const own = ownerOf(file);
    if (own && own.kind === 'hum') {
      play('thud');
      L.msg = { tone: 'warn', text: byFile(file).label + ' is already locked by ' + own.label + '.' };
      render();
      return;
    }
    if (own && own.kind === 'bot' && canEditBots()) {
      // Clear that explicitly assigned bot back to Random so your pick never conflicts
      L.bots[own.idx] = null;
      pushBotSlots();
    }
    L.my = file;
    const r = byFile(file);
    deps.setLook?.(r.cls, r.file);
    if (inRoom()) netApi()?.pick?.(file);
    L.msg = { tone: 'ok', text: 'Selected ' + r.label + ' (' + classLabel(r.cls) + ' · ' + r.title + ').' };
    play('ping', 1.25);
    persist();
    render();
  };

  const setBotHero = (botIdx, file) => {
    if (!canEditBots() || botIdx < 0 || botIdx >= botCount()) return;
    if (file === null || file === 'random') {
      L.bots[botIdx] = null;
      L.pickBotIdx = -1;
      pushBotSlots();
      L.msg = { tone: 'ok', text: 'Bot ' + (botIdx + 2 + remotePlayers().length) + ' set to Random.' };
      play('ping', 1.15);
      render();
      return;
    }
    if (!byFile(file)) return;
    const own = ownerOf(file);
    if (own && (own.kind === 'you' || own.kind === 'hum')) {
      play('thud');
      L.msg = { tone: 'warn', text: byFile(file).label + ' is locked by ' + own.label + ' — pick another hero.' };
      render();
      return;
    }
    if (own && own.kind === 'bot' && own.idx !== botIdx) {
      // Swap smoothly with the other bot
      L.bots[own.idx] = L.bots[botIdx];
    }
    L.bots[botIdx] = file;
    L.pickBotIdx = -1;
    pushBotSlots();
    L.msg = { tone: 'ok', text: 'Assigned ' + byFile(file).label + ' to Bot ' + (botIdx + 2 + remotePlayers().length) + '.' };
    play('ping', 1.2);
    render();
  };

  const deploy = () => {
    const botFiles = resolveBotFiles();
    const r = byFile(L.my) || ROSTER[0];
    deps.setLook?.(r.cls, r.file);
    persist();
    if (inRoom()) {
      if (NS()?.running) { close(); netApi()?.joinRunning?.(L.my); }
      else if (amHost()) { close(); netApi()?.hostStart?.(); }
      else { L.msg = { tone: 'warn', text: 'Waiting for the room host to launch…' }; render(); }
      return;
    }
    close();
    deps.onStart?.({ cls: r.cls, file: r.file, botFiles });
  };

  const attachStudio = () => {
    if (!studio) studio = getStudio?.();
    if (!studio) return;
    studio.prep?.();
    studio.start?.();
    if (studio.reel) {
      studio.reel.onBeat = (i) => {
        L.beat = i;
        if (!L.isOpen || L.step !== 2) return;
        const r = byFile(L.my) || ROSTER[0], a = abRows(r)[i];
        if (!a) return;
        const cap = root?.querySelector('.lb-cap');
        if (cap) cap.innerHTML = `<span class="k" style="--kc:${i ? a.color : r.color}">${i ? a.key : 'AUTO'}</span><b>${esc(a.name)}</b>`;
        root?.querySelectorAll('.lb-pips i').forEach((p, j) => p.classList.toggle('on', j <= i));
        root?.querySelectorAll('.lb-ab').forEach((d, j) => d.classList.toggle('hot', j === i));
      };
    }
  };

  const mountStudioIntoStep2 = () => {
    if (!studio || !root || L.step !== 2) return;
    const stBox = root.querySelector('.lb-stage');
    const rlBox = root.querySelector('.lb-reel-cv');
    if (stBox && studio.canvas && studio.canvas.parentElement !== stBox) stBox.prepend(studio.canvas);
    if (rlBox && studio.reel?.canvas && studio.reel.canvas.parentElement !== rlBox) rlBox.prepend(studio.reel.canvas);
    if (studio.ready?.(L.my)) studio.show?.(L.my);
  };

  const hostRoomNow = (advance) => {
    const net = netApi(); if (!net) { L.msg = { tone: 'err', text: 'Online service not ready yet.' }; render(); return false; }
    net.state.name = L.name.trim() || net.state.name || 'Host';
    net.setCfg?.({ netMode: L.netMode, team: teamSize(), diff: st8().diff || 'standard', botSlots: L.bots.slice() });
    if (!inRoom()) net.connect(true);
    if (advance) L.step = 2;
    L.msg = { tone: 'ok', text: 'Room ready (' + (L.netMode === 'lan' ? 'LAN 120Hz' : 'Internet 30Hz') + ') · Choose your hero!' };
    play('ping', 1.2);
    render();
    return true;
  };

  const buildRoot = () => {
    if (mounted) return;
    mounted = true;
    root = document.createElement('div');
    root.className = 'lb';
    root.innerHTML = '<div class="lb-card" role="dialog" aria-modal="true" aria-label="New Expedition"></div>';
    (ui || document.body).appendChild(root);
    root.addEventListener('click', (e) => {
      if (e.target === root) { deps.onCancel?.(); return; }
      if (e.target.classList?.contains('lb-ov')) { L.pickBotIdx = -1; render(); return; }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      e.stopPropagation();
      const act = b.dataset.act, val = b.dataset.v;
      if (act === 'close') { deps.onCancel?.(); return; }
      if (act === 'ov-close') { L.pickBotIdx = -1; render(); return; }
      if (act === 'step') {
        const n = +val;
        if (n === 1 && guest()) return;
        L.step = n; L.pickBotIdx = -1; L.msg = null; play('ping', 1.15); render(); return;
      }
      if (act === 'mode') {
        if (inRoom()) return;
        L.mode = val;
        if (val === 'host' && !L.sizePicked) { deps.setTeam?.(8); syncBotSlots(); }
        L.msg = null; play('ping', 1.15); persist();
        if (val === 'join') fetchRooms(true);
        render(); return;
      }
      if (act === 'netmode') { L.netMode = val; netApi()?.setNetMode?.(val); persist(); play('ping', 1.1); render(); return; }
      if (act === 'host-create') { hostRoomNow(true); return; }
      if (act === 'join-go') {
        const net = netApi(); const code = cleanCode(val || L.code);
        if (!net) { L.msg = { tone: 'err', text: 'Online service not ready yet.' }; render(); return; }
        if (code.length < 4) { L.msg = { tone: 'warn', text: 'Enter a 4-letter room code first.' }; play('thud'); render(); return; }
        net.state.name = L.name.trim() || net.state.name || 'Hero';
        L.autoAdvanceJoin = true;
        net.connect(false, code);
        L.msg = { tone: 'ok', text: 'Joining room ' + code + '…' };
        render(); return;
      }
      if (act === 'leave-room') { netApi()?.leave?.(); L.pickBotIdx = -1; L.step = 1; L.msg = { tone: 'ok', text: 'Left room.' }; render(); return; }
      if (act === 'copy-link') {
        const code = NS()?.room || '';
        const link = location.origin + location.pathname + '?join=' + code + location.hash;
        navigator.clipboard?.writeText(link).then(() => { L.msg = { tone: 'ok', text: 'Invite link copied for room ' + code + '!' }; render(); }).catch(() => { prompt('Copy invite link:', link); });
        return;
      }
      if (act === 'diff') { deps.setDiff?.(val); if (amHost()) netApi()?.setCfg?.({ diff: val }); play('ping', 1.1); render(); return; }
      if (act === 'size') { L.sizePicked = true; deps.setTeam?.(+val); syncBotSlots(); if (amHost()) netApi()?.setCfg?.({ team: +val, botSlots: L.bots.slice() }); play('ping', 1.15); render(); return; }
      if (act === 'join-fight') { deploy(); return; }
      if (act === 'order') { deps.setAutonomyPreset?.(val); play('ping', 1.15); render(); return; }
      if (act === 'pick-me') { setMyHero(val); return; }
      if (act === 'rename') { netApi()?.editName(); return; }
      if (act === 'open-bot-pick') {
        if (!canEditBots()) return;
        L.pickBotIdx = +val; L.msg = null; play('ping', 1.15); render(); return;
      }
      if (act === 'pick-bot') { setBotHero(L.pickBotIdx, val === 'random' ? null : val); return; }
      if (act === 'reset-bots') { resetBotsRandom(); return; }
      if (act === 'toggle-ready') {
        const S = NS();
        const next = !S?.lobReady?.has?.(S.id);
        netApi()?.setReady?.(next);
        play('ping', next ? 1.3 : 0.95);
        render(); return;
      }
      if (act === 'promote') {
        const tid = +val;
        if (!amHost() || !tid) return;
        netApi()?.promoteHost?.(tid);
        L.pickBotIdx = -1;
        L.msg = { tone: 'ok', text: 'Host transferred!' };
        play('ping', 1.3);
        render(); return;
      }
      if (act === 'next') {
        if (L.step === 1) {
          if (L.mode === 'host' && !inRoom()) { hostRoomNow(true); return; }
          if (L.mode === 'join' && !inRoom()) {
            const code = cleanCode(L.code);
            if (code.length < 4) { L.msg = { tone: 'warn', text: 'Pick an open room or enter a 4-letter room code first.' }; play('thud'); render(); return; }
            const net = netApi();
            if (net) { net.state.name = L.name.trim() || net.state.name || 'Hero'; L.autoAdvanceJoin = true; net.connect(false, code); L.msg = { tone: 'ok', text: 'Joining room ' + code + '…' }; render(); }
            return;
          }
          L.step = 2; L.msg = null; play('ping', 1.2); render(); return;
        }
        if (L.step === 2) { L.step = 3; L.pickBotIdx = -1; L.msg = null; play('ping', 1.2); render(); return; }
        deploy(); return;
      }
      if (act === 'back') {
        if (L.step === 3) { L.step = 2; L.pickBotIdx = -1; L.msg = null; play('ping', 1.0); render(); return; }
        if (L.step === 2 && !guest()) { L.step = 1; L.msg = null; play('ping', 1.0); render(); return; }
        return;
      }
      if (act === 'deploy') { deploy(); return; }
      if (act === 'ab-beat') { studio?.reel?.jump?.(+val); return; }
    });
    root.addEventListener('input', (e) => {
      if (e.target.id === 'lb-name') { L.name = e.target.value.slice(0, 16); persist(); }
      if (e.target.id === 'lb-code') { L.code = cleanCode(e.target.value); e.target.value = L.code; }
    });
    window.addEventListener('keydown', (e) => {
      if (!L.isOpen || document.querySelector('.nt-rename[open]')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (L.pickBotIdx >= 0) { L.pickBotIdx = -1; render(); return; }
        deps.onCancel?.();
      }
    });
  };

  const pingBadge = (ms, isLocal) => {
    if (isLocal) return '<span class="lb-ping g">Local</span>';
    if (!Number.isFinite(ms)) return '<span class="lb-ping">… ms</span>';
    const cls = ms <= 40 ? 'g' : ms <= 95 ? 'y' : 'r';
    return `<span class="lb-ping ${cls}">${Math.round(ms)} ms</span>`;
  };

  const render = () => {
    if (!root || !L.isOpen) return;
    syncBotSlots();
    const s = st8(), diff = (inRoom() ? NS()?.diff : null) || s.diff || 'standard', sz = teamSize(), preset = autoPresetOf(s.autonomy);
    const S = NS(), liveRoom = inRoom(), rems = remotePlayers(), bCnt = botCount();
    const myHero = byFile(L.my) || ROSTER[0];
    const isGuest = guest();

    // Auto-advance newly joined guests straight into Step 2: Choose Hero
    if (L.autoAdvanceJoin && liveRoom) {
      L.autoAdvanceJoin = false;
      if (L.step === 1) L.step = 2;
    }

    // Step 1: Game & Network
    let netBoxHtml = '';
    if (L.mode === 'host') {
      if (liveRoom && amHost()) {
        const playersTxt = (S.players || []).map((p) => esc(p.name) + (p.id === S.id ? ' (Host)' : '')).join(' · ');
        netBoxHtml = `<div class="lb-netbox">
          <div class="lb-codechip"><span>ROOM</span><b>${esc(S.room || '----')}</b></div>
          <button type="button" class="lb-btn sm" data-act="copy-link">📋 Copy Invite</button>
          <div class="lb-seg">${NET_MODES.map(([id, lbl]) => `<button type="button" class="${S.netMode === id ? 'on' : ''}" data-act="netmode" data-v="${id}">${lbl}</button>`).join('')}</div>
          <div style="flex:1;font:700 12px system-ui;color:#cfe0ff">Connected: <b>${playersTxt || 'Just you'}</b></div>
          <button type="button" class="lb-btn sm red" data-act="leave-room">Leave</button>
        </div>`;
      } else {
        netBoxHtml = `<div class="lb-netbox">
          <div class="lb-fld"><label for="lb-name">Your Name</label><input id="lb-name" class="lb-in" value="${esc(L.name || S?.name || '')}" placeholder="Hero name"></div>
          <div class="lb-fld"><label>Server Tick</label><div class="lb-seg">${NET_MODES.map(([id, lbl]) => `<button type="button" class="${L.netMode === id ? 'on' : ''}" data-act="netmode" data-v="${id}">${lbl}</button>`).join('')}</div></div>
          <button type="button" class="lb-btn go" data-act="host-create" style="margin-left:auto">🏠 Create Room &amp; Choose Hero →</button>
        </div>`;
      }
    } else if (L.mode === 'join') {
      if (liveRoom && !amHost()) {
        netBoxHtml = `<div class="lb-netbox">
          <div class="lb-codechip"><span>JOINED</span><b>${esc(S.room || '----')}</b></div>
          <div style="flex:1;font:700 12.5px system-ui;color:#9dffb8">${S.running ? 'Battle is in progress — pick your hero or jump in!' : 'Connected to host · Choose your hero in Step 2!'}</div>
          ${S.running ? '<button type="button" class="lb-btn sm go" data-act="join-fight">⚔️ Join the Fight</button>' : ''}
          <button type="button" class="lb-btn sm red" data-act="leave-room">Leave Room</button>
        </div>`;
      } else {
        const rmBtns = L.rooms.length
          ? L.rooms.slice(0, 4).map((r) => `<button type="button" class="lb-rm" data-act="join-go" data-v="${esc(r.code)}"><b>${esc(r.code)}</b><span>${esc(r.hostName)} · ${r.players}/${r.max}${r.running ? ' · Live' : ''}</span></button>`).join('')
          : '<span style="opacity:.65;font-size:12px">No open rooms right now — enter a 4-letter code.</span>';
        netBoxHtml = `<div class="lb-netbox">
          <div class="lb-fld"><label for="lb-name">Your Name</label><input id="lb-name" class="lb-in" value="${esc(L.name || S?.name || '')}" placeholder="Hero name"></div>
          <div class="lb-fld"><label for="lb-code">Room Code</label><input id="lb-code" class="lb-in code" value="${esc(L.code)}" placeholder="ABCD" maxlength="4"></div>
          <button type="button" class="lb-btn go" data-act="join-go">🔗 Join Room</button>
          <div class="lb-rooms">${rmBtns}</div>
        </div>`;
      }
    }

    const showHostSettings = L.mode !== 'join' || amHost();
    const step1Html = `<div class="lb-pane ${L.step === 1 ? 'on' : ''}">
      <div>
        <div class="lb-sec-h"><h4>Play Mode</h4><small>${liveRoom ? 'Connected to Room ' + esc(S.room) : 'Choose Solo or Multiplayer'}</small></div>
        <div class="lb-modes">
          <button type="button" class="lb-mode ${L.mode === 'solo' ? 'on' : ''}" data-act="mode" data-v="solo"><span class="e">⚔️</span><div><b>Solo / With Bots</b><span>Launch instantly with up to 7 AI heroes</span></div></button>
          <button type="button" class="lb-mode ${L.mode === 'host' ? 'on' : ''}" data-act="mode" data-v="host"><span class="e">🏠</span><div><b>Host Room</b><span>LAN 120Hz or Internet 30Hz invite room</span></div></button>
          <button type="button" class="lb-mode ${L.mode === 'join' ? 'on' : ''}" data-act="mode" data-v="join"><span class="e">🔗</span><div><b>Join Room</b><span>Enter a 4-letter code or pick an open room</span></div></button>
        </div>
      </div>
      ${netBoxHtml}
      ${showHostSettings ? `<div class="lb-s1-grid">
        <div>
          <div class="lb-sec-h"><h4>Difficulty</h4><small>${DIFF_INFO[diff]?.label || 'Standard'}</small></div>
          <div class="lb-diffs">${Object.entries(DIFF_INFO).map(([id, d]) => `<button type="button" class="lb-diff ${diff === id ? 'on' : ''}" data-act="diff" data-v="${id}" title="${esc(d.label + ' — ' + d.desc)}"><i>${d.ico}</i><b>${d.label}</b><span>${d.desc}</span></button>`).join('')}</div>
        </div>
        <div>
          <div class="lb-sec-h"><h4>Max Players / Squad Size</h4><small>${sz}× Total Heroes</small></div>
          <div class="lb-sizes">${SQUADS.map(([n, nm, sub]) => `<button type="button" class="lb-sz ${sz === n ? 'on' : ''}" data-act="size" data-v="${n}"><b>${n}×</b><span>${nm}</span><small>${sub}</small></button>`).join('')}</div>
        </div>
      </div>
      ${sz > 1 ? `<div>
        <div class="lb-sec-h"><h4>AI Bot Orders</h4><small>Empty slots fill with Random bots · customize in Lobby</small></div>
        <div class="lb-orders">${ORDERS.map((o) => `<button type="button" class="lb-ord ${preset === o.id ? 'on' : ''}" data-act="order" data-v="${o.id}"><b><span>${o.ico}</span>${o.name}</b><span>${o.desc}</span></button>`).join('')}</div>
      </div>` : ''}` : ''}
    </div>`;

    // Step 2: Choose Your Hero (Tank · Ranged · Caster)
    const tileHtml = (r) => {
      const own = ownerOf(r.file);
      const isMe = own?.kind === 'you';
      const isHum = own?.kind === 'hum';
      const isBot = own?.kind === 'bot';
      const rdy = studio?.ready?.(r.file);
      const tag = isMe ? '<span class="lb-tag you">YOU ✓</span>' : isHum ? `<span class="lb-tag hum">${esc(own.label)}</span>` : isBot ? `<span class="lb-tag bot">${esc(own.label)}</span>` : '';
      return `<button type="button" class="lb-tile ${isMe ? 'on' : ''} ${isHum ? 'taken' : ''} ${rdy ? '' : 'wait'}" style="--c:${r.color}" data-act="pick-me" data-v="${r.file}" title="${isHum ? 'Taken by ' + esc(own.label) : isBot ? 'Held by ' + esc(own.label) + ' (click to take)' : r.label}">
        ${tag}
        <span class="lb-por"><img alt="" src="${rdy ? studio.url(r.file) : ''}"><span class="ico">${heroIconSvg(r, 22)}</span></span>
        <b>${esc(r.label)}</b>
      </button>`;
    };
    const abs = abRows(myHero);
    const metaOf = (a, i) => deps.abMeta ? deps.abMeta(myHero, a, i) : (a.cd + 's' + (a.range ? ' · ' + a.range + ' m range' : ''));
    const curBeat = abs[L.beat] || abs[0];

    const step2Html = `<div class="lb-pane ${L.step === 2 ? 'on' : ''}">
      ${isGuest && S.phase === 'lobby' ? `<div class="lb-sec-h"><b>${esc(S.players.find(p => p.id === S.id)?.name)} · Room ${esc(S.room)}</b><button type="button" class="lb-btn sm" data-act="rename">Change name</button></div>` : ''}
      <div class="lb-s2">
        <div class="lb-roster">
          ${GROUPS.map((g) => {
            const list = ROSTER.filter((r) => r.cls === g.cls);
            return `<div class="lb-grp" style="--gc:${g.col}">
              <h5>${g.ico} ${g.title}</h5>
              <div class="lb-hrow ${list.length <= 3 ? 'c3' : ''}">${list.map(tileHtml).join('')}</div>
            </div>`;
          }).join('')}
        </div>
        <div class="lb-showcard" style="--c:${myHero.color}">
          <div class="lb-visuals">
            <div class="lb-stage"></div>
            <div class="lb-reelbox">
              <div class="lb-reel-cv"><span class="lb-live"><i></i>ABILITY REEL</span></div>
              <div class="lb-cap"><span class="k" style="--kc:${L.beat ? curBeat.color : myHero.color}">${L.beat ? curBeat.key : 'AUTO'}</span><b>${esc(curBeat.name)}</b></div>
              <div class="lb-pips">${[0, 1, 2, 3].map((j) => `<i class="${j <= L.beat ? 'on' : ''}"></i>`).join('')}</div>
            </div>
          </div>
          <div class="lb-hero-hdr">
            ${heroIconSvg(myHero, 38)}
            <div>
              <h3>${esc(myHero.label)}<em>${esc(classLabel(myHero.cls))} · ${esc(myHero.title)}</em></h3>
              <p>${esc(myHero.tag)}</p>
            </div>
          </div>
          <div class="lb-stats">
            ${STATS.map((st, i) => `<div class="lb-st" style="--sc:${st.col}"><small><span>${st.label}</span><span>${myHero.stats[i]}/5</span></small><i>${[1, 2, 3, 4, 5].map((k) => `<u class="${k <= myHero.stats[i] ? 'f' : ''}"></u>`).join('')}</i></div>`).join('')}
          </div>
          <div class="lb-pass">${svg(myHero.passive.icon, myHero.color)}<div><b>${esc(myHero.passive.name)}:</b> ${esc(myHero.passive.desc)}</div></div>
          <div class="lb-abs">
            ${abs.map((a, i) => `<button type="button" class="lb-ab ${i === L.beat ? 'hot' : ''}" style="--c:${a.color}" data-act="ab-beat" data-v="${i}">
              ${svg(a.icon, a.color)}
              <div style="min-width:0;flex:1"><b>${esc(a.name)}<em>${a.key}</em><u>${metaOf(a, i)}</u></b><span>${esc(a.desc)}</span></div>
            </button>`).join('')}
          </div>
        </div>
      </div>
    </div>`;

    // Step 3: Unified Lobby
    const myName = liveRoom ? (S.players?.find((p) => p.id === S.id)?.name || L.name || S.name || 'You') : (L.name || 'You');
    const myReady = liveRoom ? !!S.lobReady?.has?.(S.id) : true;
    const myPing = liveRoom ? (Number.isFinite(S.ping) ? S.ping : S.pings?.[S.id]) : null;
    const humans = [
      { id: liveRoom ? S.id : 0, name: myName, isMe: true, host: !liveRoom || amHost(), away: false, ready: myReady, ping: myPing, hero: myHero },
      ...rems.map((rem) => ({ id: rem.id, name: rem.name, isMe: false, host: rem.host, away: rem.away, ready: rem.ready, ping: rem.ping, hero: byFile(rem.file) || ROSTER[0] })),
    ].sort((a, b) => (b.host ? 1 : 0) - (a.host ? 1 : 0));

    const readyHumans = humans.filter((h) => h.ready).length;
    const anyCustomBot = L.bots.some(Boolean);
    const orderName = ORDERS.find((o) => o.id === preset)?.name || 'Full Auto';
    const diffMeta = DIFF_INFO[diff] || DIFF_INFO.standard;

    const lobTopBar = liveRoom
      ? `<div class="lb-lob-bar online">
          <div class="lb-codechip"><span>ROOM</span><b>${esc(S.room || '----')}</b></div>
          <button type="button" class="lb-btn sm" data-act="copy-link">📋 Copy Invite</button>
          <div class="lb-lob-meta">
            <span class="lb-pill">${S.netMode === 'internet' ? '🌐 Internet 30Hz' : '⚡ LAN 120Hz'}</span>
            <span class="lb-pill">${diffMeta.ico} ${esc(diffMeta.label)}</span>
            <span class="lb-pill">👥 ${humans.length}/${sz} Players</span>
            ${sz > 1 ? `<span class="lb-pill">🤖 ${esc(orderName)}</span>` : ''}
            <span class="lb-pill ${readyHumans === humans.length ? 'ok' : ''}">✓ ${readyHumans}/${humans.length} Ready</span>
          </div>
          ${canEditBots() && anyCustomBot ? '<button type="button" class="lb-btn sm" data-act="reset-bots">🎲 Reset Bots</button>' : ''}
          <button type="button" class="lb-btn sm red" data-act="leave-room">Leave</button>
        </div>`
      : `<div class="lb-lob-bar">
          <div class="lb-lob-meta">
            <span class="lb-pill gold">⚔️ Solo Expedition</span>
            <span class="lb-pill">${diffMeta.ico} ${esc(diffMeta.label)}</span>
            <span class="lb-pill">👥 ${sz}× Squad</span>
            ${sz > 1 ? `<span class="lb-pill">🤖 ${esc(orderName)}</span>` : ''}
          </div>
          ${anyCustomBot ? '<button type="button" class="lb-btn sm" data-act="reset-bots">🎲 All Bots Random</button>' : ''}
        </div>`;

    const humanRows = humans.map((h) => {
      const canPromote = amHost() && !h.isMe && !h.away && !S?.running;
      const canRename = isGuest && h.isMe && S?.phase === 'lobby';
      return `<div class="lb-row ${h.isMe ? 'you' : 'hum'}">
        <div class="lb-row-av">${heroIconSvg(h.hero, 32)}</div>
        <div class="lb-row-main">
          <div class="lb-row-top">
            <b>${esc(h.name)}</b>
            ${h.isMe ? '<span class="lb-badge you">YOU</span>' : ''}
            ${h.host ? '<span class="lb-badge host">👑 Host</span>' : ''}
            ${h.away ? '<span class="lb-badge away">Away</span>' : ''}
            ${canRename ? '<button type="button" class="lb-btn sm" style="min-height:22px;padding:0 7px;font-size:10.5px" data-act="rename">✎</button>' : ''}
          </div>
          <div class="lb-row-sub">${esc(h.hero.label)} · ${esc(classLabel(h.hero.cls))}</div>
        </div>
        <div class="lb-row-end">
          ${pingBadge(h.ping, !liveRoom)}
          ${liveRoom ? `<span class="lb-rdy ${h.ready ? 'on' : ''}">${h.ready ? '✓ Ready' : 'Not Ready'}</span>` : '<span class="lb-rdy on">✓ Ready</span>'}
          ${canPromote ? `<button type="button" class="lb-btn sm" data-act="promote" data-v="${h.id}" title="Promote ${esc(h.name)} to room host">👑 Promote</button>` : ''}
        </div>
      </div>`;
    });

    const botRows = Array.from({ length: bCnt }, (_, idx) => {
      const bf = L.bots[idx] || null;
      const bh = bf ? byFile(bf) : null;
      const num = humans.length + idx + 1;
      const editable = canEditBots();
      return `<div class="lb-row bot ${bh ? 'picked' : ''} ${editable ? 'edit' : ''}" ${bh ? `style="--c:${bh.color}"` : ''} ${editable ? `data-act="open-bot-pick" data-v="${idx}" role="button" tabindex="0" title="Click to choose hero for Bot ${num}"` : ''}>
        <div class="lb-row-av">${bh ? heroIconSvg(bh, 32) : '🎲'}</div>
        <div class="lb-row-main">
          <div class="lb-row-top">
            <b>${bh ? esc(bh.label) : 'Random Hero'}</b>
            <span class="lb-badge bot">🤖 Bot ${num}</span>
          </div>
          <div class="lb-row-sub">${bh ? `${esc(classLabel(bh.cls))} · ${esc(bh.title)}` : 'Picks a unique hero on launch'}</div>
        </div>
        <div class="lb-row-end">
          ${editable ? `<span class="lb-edit-hint">${bh ? 'Change' : 'Choose'}</span>` : '<span class="lb-rdy on">AI Ready</span>'}
        </div>
      </div>`;
    });

    const step3Html = `<div class="lb-pane ${L.step === 3 ? 'on' : ''}">
      ${lobTopBar}
      <div>
        <div class="lb-sec-h">
          <h4>Party Roster (${sz} Slot${sz === 1 ? '' : 's'})</h4>
          <small>${bCnt > 0 ? (canEditBots() ? 'Empty slots are Random Bots — click any Bot row to pick its hero' : 'Empty slots fill with AI Bots') : 'Full human squad'}</small>
        </div>
        <div class="lb-roster-grid ${sz > 4 ? 'two' : ''}">${humanRows.join('')}${botRows.join('')}</div>
      </div>
    </div>`;

    // Overlay for Host/Solo to pick a hero for a specific Bot row
    let overlayHtml = '';
    if (L.step === 3 && L.pickBotIdx >= 0 && L.pickBotIdx < bCnt && canEditBots()) {
      const botSlotNum = humans.length + L.pickBotIdx + 1;
      const curFile = L.bots[L.pickBotIdx] || null;
      overlayHtml = `<div class="lb-ov">
        <div class="lb-ov-card" role="dialog" aria-label="Choose Hero for Bot ${botSlotNum}">
          <div class="lb-ov-hd">
            <div><h3>🤖 Choose Hero for Bot ${botSlotNum}</h3><small>Leave on Random or assign any unpicked hero</small></div>
            <button type="button" class="lb-x" data-act="ov-close" title="Close">✕</button>
          </div>
          <button type="button" class="lb-ov-rand ${!curFile ? 'cur' : ''}" data-act="pick-bot" data-v="random">
            <i>🎲</i>
            <div><b>Random Hero</b><span>Automatically picks a unique unpicked hero when the expedition launches</span></div>
          </button>
          <div class="lb-ov-grps">
            ${GROUPS.map((g) => {
              const list = ROSTER.filter((r) => r.cls === g.cls);
              return `<div class="lb-ov-g" style="--gc:${g.col}">
                <h5>${g.ico} ${g.title}</h5>
                <div class="lb-bot-tray ${list.length <= 3 ? 'c3' : ''}">
                  ${list.map((r) => {
                    const own = ownerOf(r.file);
                    const isCur = curFile === r.file;
                    const isLocked = own && (own.kind === 'you' || own.kind === 'hum');
                    const isOtherBot = own && own.kind === 'bot' && own.idx !== L.pickBotIdx;
                    const sub = isCur ? 'Selected' : isLocked ? 'Taken · ' + own.label : isOtherBot ? 'Swap · ' + own.label : r.title;
                    return `<button type="button" class="lb-btile ${isCur ? 'cur' : ''} ${isLocked ? 'locked' : ''} ${isOtherBot ? 'taken' : ''}" style="--c:${r.color}" data-act="pick-bot" data-v="${r.file}" ${isLocked ? 'disabled' : ''}>
                      ${heroIconSvg(r, 26)}
                      <div style="min-width:0"><b>${esc(r.label)}</b><small>${esc(sub)}</small></div>
                    </button>`;
                  }).join('')}
                </div>
              </div>`;
            }).join('')}
          </div>
        </div>
      </div>`;
    }

    const recap = `${diffMeta.label} · ${sz}× Squad${sz > 1 ? ' · ' + orderName : ''}`;
    let msgHtml = `<div class="lb-msg">${esc(recap)}</div>`;
    if (L.msg) {
      msgHtml = `<div class="lb-msg ${L.msg.tone || ''}"><span>${esc(L.msg.text)}</span></div>`;
    }

    const leftBtn = L.step === 1
      ? '<button type="button" class="lb-btn" data-act="close">Cancel</button>'
      : (L.step === 2 && isGuest)
        ? '<button type="button" class="lb-btn red" data-act="leave-room">Leave Room</button>'
        : `<button type="button" class="lb-btn" data-act="back">← ${L.step === 3 ? 'Choose Hero' : 'Game & Network'}</button>`;
    const inRunningRoom = liveRoom && !!S?.running;
    const readyToggleBtn = (L.step === 3 && liveRoom && !inRunningRoom)
      ? `<button type="button" class="lb-btn ${myReady ? 'hero' : ''}" style="--c:#7dffa0" data-act="toggle-ready">${myReady ? '✓ Ready' : 'Mark Ready'}</button>`
      : '';
    const rightBtn = inRunningRoom
      ? `<button type="button" class="lb-btn go" data-act="deploy">⚔️ Join the Fight (${myHero.label})</button>`
      : L.step === 1
        ? `<button type="button" class="lb-btn go" data-act="next">${L.mode === 'host' && !liveRoom ? 'Create Room & Choose Hero →' : L.mode === 'join' && !liveRoom ? 'Join & Choose Hero →' : 'Next: Choose Hero →'}</button>`
        : L.step === 2
          ? `<button type="button" class="lb-btn hero" style="--c:${myHero.color}" data-act="next">Next: Lobby →</button>`
          : `<button type="button" class="lb-btn go" data-act="deploy" ${isGuest ? 'disabled' : ''}>⚔️ ${isGuest ? 'Waiting for Host…' : 'Launch Expedition'}</button>`;

    const card = root.querySelector('.lb-card');
    card.innerHTML = `
      <div class="lb-head">
        <div class="lb-brand"><b>HERO ISLE</b><span>New Expedition</span></div>
        <div class="lb-steps" role="tablist">
          <button type="button" class="lb-step ${L.step === 1 ? 'on' : L.step > 1 ? 'done' : ''}" data-act="step" data-v="1" ${isGuest ? 'disabled' : ''}><i>${L.step > 1 ? '✓' : '1'}</i>Game &amp; Network</button>
          <button type="button" class="lb-step ${L.step === 2 ? 'on' : L.step > 2 ? 'done' : ''}" data-act="step" data-v="2"><i>${L.step > 2 ? '✓' : '2'}</i>Choose Hero</button>
          <button type="button" class="lb-step ${L.step === 3 ? 'on' : ''}" data-act="step" data-v="3"><i>3</i>Lobby</button>
        </div>
        <button type="button" class="lb-x" data-act="close" title="Close">✕</button>
      </div>
      ${step1Html}
      ${step2Html}
      ${step3Html}
      <div class="lb-foot">${leftBtn}${msgHtml}<div class="lb-acts">${readyToggleBtn}${rightBtn}</div></div>
      ${overlayHtml}
    `;
    if (L.step === 2) mountStudioIntoStep2();
  };

  const open = (opts = {}) => {
    buildRoot();
    const S = NS();
    if (!L.isOpen) {
      const s = st8();
      const roomPick = S && S.phase !== 'off' ? S.picks?.[S.id] || S.pick : null;
      if (byFile(roomPick)) L.my = roomPick;
      else if (!byFile(L.my)) L.my = byFile(s.look?.Knight) ? s.look.Knight : ROSTER[0].file;
      if (S && S.phase !== 'off') L.mode = S.host ? 'host' : 'join';
      L.step = opts.step || (guest() ? 2 : 1);
      L.pickBotIdx = -1;
      L.msg = null;
      L.beat = 0;
    }
    if (opts.mode) L.mode = opts.mode;
    if (opts.code) { L.code = cleanCode(opts.code); L.mode = 'join'; L.autoAdvanceJoin = true; }
    L.isOpen = true;
    root.classList.add('on');
    attachStudio();
    syncBotSlots();
    render();
    if (L.mode === 'join' && !inRoom()) fetchRooms(true);
    clearInterval(L.timer);
    L.timer = setInterval(() => {
      if (!L.isOpen) return;
      if (L.step === 1 && L.mode === 'join' && !inRoom()) fetchRooms(false);
    }, 3000);
  };

  const close = () => {
    if (!L.isOpen) return;
    L.isOpen = false;
    L.pickBotIdx = -1;
    clearInterval(L.timer); L.timer = 0;
    root?.classList.remove('on');
    try { studio?.stop?.(); } catch {}
  };

  const syncNet = () => { if (L.isOpen) render(); };
  const getBotFiles = () => resolveBotFiles();

  return { open, close, isOpen: () => L.isOpen, getBotFiles, syncNet };
};
