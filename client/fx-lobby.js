// Hero Isle · 3-Step New Game & Multiplayer Lobby Wizard
// Step 1: Game & Network (Solo / Host Room / Join Room, Difficulty, Squad Size, AI Bot Orders)
// Step 2: Choose Your Hero (All 13 heroes, strict 1-per-game lock, live 3D turntable, ability reel & kit)
// Step 3: Squad & Launch (2-8 player party grid, customize/swap/shuffle AI bot heroes, launch!)
// Strict quality bar: zero scrolling, zero clipping, zero cut-off text across desktop viewports.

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
  { cls: 'Knight', ico: '🛡️', title: 'Tank · Vanguard', col: '#9fd8ff' },
  { cls: 'Ranger', ico: '🏹', title: 'Skirmisher · Ranger', col: '#9dffb8' },
  { cls: 'Mage',   ico: '✨', title: 'Caster · Mage', col: '#c9a6ff' },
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

/* STEP 3: Squad & Launch */
.lb-sq-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:9px}
.lb-sq-card{position:relative;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:13px;border:1.5px solid rgba(255,255,255,.12);background:rgba(255,255,255,.045);cursor:pointer;text-align:left;transition:border-color .14s,background .14s}
.lb-sq-card:hover{background:rgba(255,255,255,.08)}
.lb-sq-card.you{border-color:rgba(255,211,77,.55);background:linear-gradient(135deg,rgba(255,211,77,.14),rgba(255,211,77,.03));cursor:default}
.lb-sq-card.hum{border-color:rgba(255,106,136,.5);cursor:default}
.lb-sq-card.act{border-color:#67d8ff;background:linear-gradient(135deg,rgba(103,216,255,.18),rgba(103,216,255,.05));box-shadow:0 0 18px -6px #67d8ff}
.lb-sq-info{min-width:0;flex:1}
.lb-sq-info small{display:block;font:900 10px/1.1 system-ui;letter-spacing:.08em;text-transform:uppercase;color:#67d8ff}
.lb-sq-card.you .lb-sq-info small{color:#ffd34d}
.lb-sq-card.hum .lb-sq-info small{color:#ff8ea6}
.lb-sq-info b{display:block;font:850 14px/1.2 system-ui;color:#fff;margin-top:2px}
.lb-sq-info span{display:block;font:650 11px/1.15 system-ui;color:#9eb0d0}
.lb-sq-x{width:30px;height:30px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:rgba(0,0,0,.22);cursor:pointer;font:800 13px system-ui;flex:0 0 auto}
.lb-sq-x:hover{background:rgba(103,216,255,.22);border-color:#67d8ff}

.lb-bot-tray{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.lb-btile{position:relative;display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:11px;border:1.5px solid rgba(255,255,255,.11);background:rgba(255,255,255,.045);cursor:pointer;text-align:left;transition:border-color .14s,background .14s}
.lb-btile:hover{border-color:var(--c);background:rgba(255,255,255,.09)}
.lb-btile.cur{border-color:#67d8ff;background:rgba(103,216,255,.16);box-shadow:inset 0 0 0 1px #67d8ff}
.lb-btile.taken{opacity:.52}
.lb-btile.locked{opacity:.42;cursor:not-allowed}
.lb-btile b{display:block;font:800 12.5px/1.15 system-ui;color:#fff;white-space:nowrap}
.lb-btile small{display:block;font:700 10.5px/1.15 system-ui;color:#9eb0d0;white-space:nowrap}

/* Footer */
.lb-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.09);flex:0 0 auto}
.lb-msg{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;font:700 12.5px system-ui;color:#bfd0ee;text-align:center}
.lb-msg.warn{color:#ffd98a}
.lb-msg.ok{color:#9dffb8}
.lb-msg.err{color:#ff9a8a}
.lb-acts{display:flex;align-items:center;gap:8px;flex:0 0 auto}

@media (max-width:960px){
  .lb-s1-grid,.lb-s2{grid-template-columns:1fr}
  .lb-modes{grid-template-columns:1fr}
  .lb-orders,.lb-sq-grid{grid-template-columns:repeat(2,1fr)}
  .lb-bot-tray{grid-template-columns:repeat(3,1fr)}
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
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ my: L.my, bots: L.bots, mode: L.mode, netMode: L.netMode, name: L.name })); } catch {} };

  const L = {
    isOpen: false,
    step: 1,
    mode: saved.mode === 'host' || saved.mode === 'join' ? saved.mode : 'solo',
    netMode: saved.netMode === 'internet' ? 'internet' : 'lan',
    name: saved.name || '',
    code: '',
    rooms: [],
    my: byFile(saved.my) ? saved.my : ROSTER[0].file,
    bots: Array.isArray(saved.bots) ? saved.bots.filter((f) => f === null || byFile(f)) : [],
    activeBot: 0,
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
      id: p.id, name: p.name || 'Player', file: byFile(S.picks?.[p.id]) ? S.picks[p.id] : null,
    }));
  };
  const teamSize = () => Math.max(1, Math.min(8, Number(st8().team) || 4));
  const botCount = () => Math.max(0, teamSize() - 1 - remotePlayers().length);

  // Strict 1-hero-per-game uniqueness across YOU, remote friends, and all AI bots
  const normalizeBots = () => {
    const need = botCount();
    const used = new Set([L.my, ...remotePlayers().map((r) => r.file).filter(Boolean)]);
    while (L.bots.length < need) L.bots.push(null);
    if (L.bots.length > need) L.bots.length = need;
    for (let i = 0; i < need; i++) {
      if (L.bots[i] && used.has(L.bots[i])) L.bots[i] = null;
      if (L.bots[i]) used.add(L.bots[i]);
    }
    const order = ['Knight', 'Mage', 'Ranger'];
    for (let i = 0; i < need; i++) {
      if (L.bots[i]) continue;
      const prefCls = order[i % 3];
      const free = ROSTER.filter((r) => !used.has(r.file));
      const pool = free.filter((r) => r.cls === prefCls);
      const pick = (pool.length ? pool : free)[0];
      if (pick) { L.bots[i] = pick.file; used.add(pick.file); }
    }
    if (L.activeBot >= need) L.activeBot = Math.max(0, need - 1);
  };

  const ownerOf = (file) => {
    if (file === L.my) return { kind: 'you', label: 'YOU' };
    const rem = remotePlayers().find((r) => r.file === file);
    if (rem) return { kind: 'hum', label: rem.name };
    const bi = L.bots.indexOf(file);
    if (bi >= 0) return { kind: 'bot', idx: bi, label: 'Bot ' + (bi + 2 + remotePlayers().length) };
    return null;
  };

  const shuffleBots = () => {
    const need = botCount();
    const used = new Set([L.my, ...remotePlayers().map((r) => r.file).filter(Boolean)]);
    const free = ROSTER.filter((r) => !used.has(r.file)).map((r) => r.file);
    for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
    L.bots = free.slice(0, need);
    L.msg = { tone: 'ok', text: 'Shuffled all ' + need + ' bot heroes (all unique!).' };
    play('ping', 1.3);
    persist();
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
    if (own && own.kind === 'bot') {
      // Smoothly swap your hero with that bot so no two slots ever share the same hero!
      L.bots[own.idx] = L.my;
    }
    L.my = file;
    const r = byFile(file);
    deps.setLook?.(r.cls, r.file);
    if (inRoom()) netApi()?.pick?.(file);
    L.msg = { tone: 'ok', text: 'Selected ' + r.label + ' (' + r.title + ').' };
    play('ping', 1.25);
    persist();
    render();
  };

  const setBotHero = (botIdx, file) => {
    if (!byFile(file)) return;
    const own = ownerOf(file);
    if (own && (own.kind === 'you' || own.kind === 'hum')) {
      play('thud');
      L.msg = { tone: 'warn', text: byFile(file).label + ' is locked by ' + own.label + ' — pick a free hero.' };
      render();
      return;
    }
    if (own && own.kind === 'bot' && own.idx !== botIdx) {
      L.msg = { tone: 'warn', text: byFile(file).label + ' is taken by ' + own.label + '.', swap: { a: botIdx, b: own.idx, lbl: own.label } };
      play('thud');
      render();
      return;
    }
    L.bots[botIdx] = file;
    L.msg = { tone: 'ok', text: 'Assigned ' + byFile(file).label + ' to Bot ' + (botIdx + 2 + remotePlayers().length) + '.' };
    play('ping', 1.2);
    persist();
    render();
  };

  const deploy = () => {
    normalizeBots();
    const r = byFile(L.my) || ROSTER[0];
    deps.setLook?.(r.cls, r.file);
    persist();
    if (inRoom()) {
      if (NS()?.running) { close(); netApi()?.joinRunning?.(L.my); }
      else if (amHost()) { close(); netApi()?.hostStart?.(); }
      else { L.msg = { tone: 'warn', text: 'Waiting for the room host to launch…' }; render(); }
      return;
    }
    const botFiles = L.bots.filter(Boolean);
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

  const buildRoot = () => {
    if (mounted) return;
    mounted = true;
    root = document.createElement('div');
    root.className = 'lb';
    root.innerHTML = '<div class="lb-card" role="dialog" aria-modal="true" aria-label="New Expedition"></div>';
    (ui || document.body).appendChild(root);
    root.addEventListener('click', (e) => {
      if (e.target === root) { deps.onCancel?.(); return; }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      e.stopPropagation();
      const act = b.dataset.act, val = b.dataset.v;
      if (act === 'close') { deps.onCancel?.(); return; }
      if (act === 'step') { const n = +val; if (n === 3 && teamSize() <= 1) return; L.step = n; L.msg = null; play('ping', 1.15); render(); return; }
      if (act === 'mode') { if (inRoom()) return; L.mode = val; if (val === 'host' && !L.sizePicked) { deps.setTeam?.(8); normalizeBots(); } L.msg = null; play('ping', 1.15); persist(); if (val === 'join') fetchRooms(true); render(); return; }
      if (act === 'netmode') { L.netMode = val; netApi()?.setNetMode?.(val); persist(); play('ping', 1.1); render(); return; }
      if (act === 'host-create') {
        const net = netApi(); if (!net) { L.msg = { tone: 'err', text: 'Online service not ready yet.' }; render(); return; }
        net.state.name = L.name.trim() || net.state.name || 'Host';
        net.setCfg?.({ netMode: L.netMode, team: teamSize(), diff: st8().diff || 'standard' });
        net.connect(true);
        L.msg = { tone: 'ok', text: 'Creating ' + (L.netMode === 'lan' ? 'LAN 120Hz' : 'Internet 30Hz') + ' room…' };
        render(); return;
      }
      if (act === 'join-go') {
        const net = netApi(); const code = cleanCode(val || L.code);
        if (!net) { L.msg = { tone: 'err', text: 'Online service not ready yet.' }; render(); return; }
        if (code.length < 4) { L.msg = { tone: 'warn', text: 'Enter a 4-letter room code first.' }; play('thud'); render(); return; }
        net.state.name = L.name.trim() || net.state.name || 'Hero';
        net.connect(false, code);
        L.msg = { tone: 'ok', text: 'Joining room ' + code + '…' };
        render(); return;
      }
      if (act === 'leave-room') { netApi()?.leave?.(); L.msg = { tone: 'ok', text: 'Left room.' }; render(); return; }
      if (act === 'copy-link') {
        const code = NS()?.room || '';
        const link = location.origin + location.pathname + '?join=' + code + location.hash;
        navigator.clipboard?.writeText(link).then(() => { L.msg = { tone: 'ok', text: 'Invite link copied for room ' + code + '!' }; render(); }).catch(() => { prompt('Copy invite link:', link); });
        return;
      }
      if (act === 'diff') { deps.setDiff?.(val); if (amHost()) netApi()?.setCfg?.({ diff: val }); play('ping', 1.1); render(); return; }
      if (act === 'size') { L.sizePicked = true; deps.setTeam?.(+val); normalizeBots(); if (amHost()) netApi()?.setCfg?.({ team: +val }); play('ping', 1.15); render(); return; }
      if (act === 'join-fight') { deploy(); return; }
      if (act === 'order') { deps.setAutonomyPreset?.(val); play('ping', 1.15); render(); return; }
      if (act === 'pick-me') { setMyHero(val); return; }
      if (act === 'rename') { netApi()?.editName(); return; }
      if (act === 'sel-bot') { L.activeBot = +val; L.msg = null; play('ping', 1.1); render(); return; }
      if (act === 'pick-bot') { setBotHero(L.activeBot, val); return; }
      if (act === 'clear-bot') {
        const idx = +val;
        const used = new Set([L.my, ...remotePlayers().map((r) => r.file).filter(Boolean), ...L.bots]);
        const free = ROSTER.filter((r) => !used.has(r.file));
        if (free.length) { L.bots[idx] = free[Math.floor(Math.random() * free.length)].file; play('ping', 1.15); persist(); render(); }
        return;
      }
      if (act === 'swap-bots') {
        const [a, b2] = val.split(',').map(Number);
        [L.bots[a], L.bots[b2]] = [L.bots[b2], L.bots[a]];
        L.msg = { tone: 'ok', text: 'Swapped bot heroes cleanly!' };
        play('ping', 1.3); persist(); render(); return;
      }
      if (act === 'shuffle') { shuffleBots(); return; }
      if (act === 'next') {
        if (L.step === 1) { L.step = 2; L.msg = null; play('ping', 1.2); render(); return; }
        if (L.step === 2) { if (teamSize() <= 1) deploy(); else { L.step = 3; L.msg = null; play('ping', 1.2); render(); } return; }
        deploy(); return;
      }
      if (act === 'back') { if (L.step > 1) { L.step--; L.msg = null; play('ping', 1.0); render(); } return; }
      if (act === 'deploy') { deploy(); return; }
      if (act === 'ab-beat') { studio?.reel?.jump?.(+val); return; }
    });
    root.addEventListener('input', (e) => {
      if (e.target.id === 'lb-name') { L.name = e.target.value.slice(0, 16); persist(); }
      if (e.target.id === 'lb-code') { L.code = cleanCode(e.target.value); e.target.value = L.code; }
    });
    window.addEventListener('keydown', (e) => {
      if (!L.isOpen || document.querySelector('.nt-rename[open]')) return;
      if (e.key === 'Escape') { e.preventDefault(); deps.onCancel?.(); }
    });
  };

  const render = () => {
    if (!root || !L.isOpen) return;
    normalizeBots();
    const s = st8(), diff = s.diff || 'standard', sz = teamSize(), preset = autoPresetOf(s.autonomy);
    const S = NS(), liveRoom = inRoom(), rems = remotePlayers(), bCnt = botCount();
    const myHero = byFile(L.my) || ROSTER[0];
    const hasStep3 = sz > 1;
    if (L.step === 3 && !hasStep3) L.step = 2;

    // Step 1: Game & Network
    let netBoxHtml = '';
    if (L.mode === 'host') {
      if (liveRoom && amHost()) {
        const playersTxt = (S.players || []).map((p) => esc(p.name) + (p.id === S.id ? ' (Host)' : '')).join(' · ');
        netBoxHtml = `<div class="lb-netbox">
          <div class="lb-codechip"><span>ROOM</span><b>${esc(S.room || '----')}</b></div>
          <button type="button" class="lb-btn sm" data-act="copy-link">📋 Copy Invite Link</button>
          <div class="lb-seg">${NET_MODES.map(([id, lbl]) => `<button type="button" class="${S.netMode === id ? 'on' : ''}" data-act="netmode" data-v="${id}">${lbl}</button>`).join('')}</div>
          <div style="flex:1;font:700 12px system-ui;color:#cfe0ff">Connected: <b>${playersTxt || 'Just you'}</b></div>
          <button type="button" class="lb-btn sm red" data-act="leave-room">Leave</button>
        </div>`;
      } else {
        netBoxHtml = `<div class="lb-netbox">
          <div class="lb-fld"><label for="lb-name">Your Name</label><input id="lb-name" class="lb-in" value="${esc(L.name || S?.name || '')}" placeholder="Hero name"></div>
          <div class="lb-fld"><label>Server Tick</label><div class="lb-seg">${NET_MODES.map(([id, lbl]) => `<button type="button" class="${L.netMode === id ? 'on' : ''}" data-act="netmode" data-v="${id}">${lbl}</button>`).join('')}</div></div>
          <button type="button" class="lb-btn go" data-act="host-create" style="margin-left:auto">🏠 Create Room</button>
        </div>`;
      }
    } else if (L.mode === 'join') {
      if (liveRoom && !amHost()) {
        netBoxHtml = `<div class="lb-netbox">
          <div class="lb-codechip"><span>JOINED</span><b>${esc(S.room || '----')}</b></div>
          <div style="flex:1;font:700 12.5px system-ui;color:#9dffb8">${S.running ? 'Battle is in progress — jump in or retake your hero!' : 'Connected to host · Pick your hero in Step 2!'}</div>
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
          <button type="button" class="lb-btn go" data-act="join-go">🔗 Join</button>
          <div class="lb-rooms">${rmBtns}</div>
        </div>`;
      }
    }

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
      <div class="lb-s1-grid">
        <div>
          <div class="lb-sec-h"><h4>Difficulty</h4><small>${DIFF_INFO[diff]?.label || 'Standard'}</small></div>
          <div class="lb-diffs">${Object.entries(DIFF_INFO).map(([id, d]) => `<button type="button" class="lb-diff ${diff === id ? 'on' : ''}" data-act="diff" data-v="${id}" title="${esc(d.label + ' — ' + d.desc)}"><i>${d.ico}</i><b>${d.label}</b><span>${d.desc}</span></button>`).join('')}</div>
        </div>
        <div>
          <div class="lb-sec-h"><h4>Squad Size</h4><small>${sz}× Total Heroes</small></div>
          <div class="lb-sizes">${SQUADS.map(([n, nm, sub]) => `<button type="button" class="lb-sz ${sz === n ? 'on' : ''}" data-act="size" data-v="${n}"><b>${n}×</b><span>${nm}</span><small>${sub}</small></button>`).join('')}</div>
        </div>
      </div>
      ${sz > 1 ? `<div>
        <div class="lb-sec-h"><h4>AI Bot Orders</h4><small>${bCnt} AI Hero${bCnt === 1 ? '' : 'es'} in Squad</small></div>
        <div class="lb-orders">${ORDERS.map((o) => `<button type="button" class="lb-ord ${preset === o.id ? 'on' : ''}" data-act="order" data-v="${o.id}"><b><span>${o.ico}</span>${o.name}</b><span>${o.desc}</span></button>`).join('')}</div>
      </div>` : ''}
    </div>`;

    // Step 2: Choose Your Hero
    const tileHtml = (r) => {
      const own = ownerOf(r.file);
      const isMe = own?.kind === 'you';
      const isHum = own?.kind === 'hum';
      const isBot = own?.kind === 'bot';
      const rdy = studio?.ready?.(r.file);
      const tag = isMe ? '<span class="lb-tag you">YOU ✓</span>' : isHum ? `<span class="lb-tag hum">${esc(own.label)}</span>` : isBot ? `<span class="lb-tag bot">${esc(own.label)}</span>` : '';
      return `<button type="button" class="lb-tile ${isMe ? 'on' : ''} ${isHum ? 'taken' : ''} ${rdy ? '' : 'wait'}" style="--c:${r.color}" data-act="pick-me" data-v="${r.file}" title="${isHum ? 'Taken by ' + esc(own.label) : isBot ? 'Held by ' + esc(own.label) + ' (click to swap)' : r.label}">
        ${tag}
        <span class="lb-por"><img alt="" src="${rdy ? studio.url(r.file) : ''}"><span class="ico">${heroIconSvg(r, 22)}</span></span>
        <b>${esc(r.label)}</b>
      </button>`;
    };
    const abs = abRows(myHero);
    const metaOf = (a, i) => deps.abMeta ? deps.abMeta(myHero, a, i) : (a.cd + 's' + (a.range ? ' · ' + a.range + ' m range' : ''));
    const curBeat = abs[L.beat] || abs[0];

    const step2Html = `<div class="lb-pane ${L.step === 2 ? 'on' : ''}">
      ${guest() && S.phase === 'lobby' ? `<div class="lb-sec-h"><b>${esc(S.players.find(p => p.id === S.id)?.name)}</b><button type="button" class="lb-btn sm" data-act="rename">Change name</button></div>` : ''}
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
              <h3>${esc(myHero.label)}<em>${esc(myHero.title)}</em></h3>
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

    // Step 3: Squad & Launch
    const activeBotNum = L.activeBot + 2 + rems.length;
    const squadCards = [
      `<div class="lb-sq-card you">
        ${heroIconSvg(myHero, 34)}
        <div class="lb-sq-info"><small>YOU · LEADER</small><b>${esc(myHero.label)}</b><span>${esc(myHero.cls)} · ${esc(myHero.title)}</span></div>
      </div>`,
      ...rems.map((rem) => {
        const rh = byFile(rem.file) || ROSTER[0];
        return `<div class="lb-sq-card hum">
          ${heroIconSvg(rh, 34)}
          <div class="lb-sq-info"><small>PLAYER</small><b>${esc(rem.name)}</b><span>${esc(rh.label)} · Locked</span></div>
        </div>`;
      }),
      ...L.bots.map((bf, idx) => {
        const bh = byFile(bf) || ROSTER[0];
        const act = idx === L.activeBot;
        const num = idx + 2 + rems.length;
        return `<div class="lb-sq-card ${act ? 'act' : ''}" data-act="sel-bot" data-v="${idx}">
          ${heroIconSvg(bh, 34)}
          <div class="lb-sq-info"><small>BOT ${num}${act ? ' · PICKING' : ''}</small><b>${esc(bh.label)}</b><span>${esc(bh.cls)}</span></div>
          <button type="button" class="lb-sq-x" data-act="clear-bot" data-v="${idx}" title="Roll another random unique hero for Bot ${num}">🎲</button>
        </div>`;
      }),
    ].join('');

    const botTray = ROSTER.map((r) => {
      const own = ownerOf(r.file);
      const isCur = L.bots[L.activeBot] === r.file;
      const isLocked = own && (own.kind === 'you' || own.kind === 'hum');
      const isOtherBot = own && own.kind === 'bot' && own.idx !== L.activeBot;
      const sub = isCur ? 'Selected' : isLocked ? 'Taken · ' + own.label : isOtherBot ? 'Taken · ' + own.label : r.cls;
      return `<button type="button" class="lb-btile ${isCur ? 'cur' : ''} ${isLocked ? 'locked' : ''} ${isOtherBot ? 'taken' : ''}" style="--c:${r.color}" data-act="pick-bot" data-v="${r.file}" ${isLocked ? 'disabled' : ''}>
        ${heroIconSvg(r, 26)}
        <div style="min-width:0"><b>${esc(r.label)}</b><small>${esc(sub)}</small></div>
      </button>`;
    }).join('');

    const step3Html = `<div class="lb-pane ${L.step === 3 ? 'on' : ''}">
      <div>
        <div class="lb-sec-h">
          <h4>Your Squad Lineup (${sz} Unique Heroes)</h4>
          <div style="display:flex;align-items:center;gap:8px">
            <small>Click any Bot card below to customize its hero</small>
            ${bCnt > 0 ? '<button type="button" class="lb-btn sm" data-act="shuffle">🎲 Shuffle All Bots</button>' : ''}
          </div>
        </div>
        <div class="lb-sq-grid">${squadCards}</div>
      </div>
      ${bCnt > 0 ? `<div>
        <div class="lb-sec-h"><h4>Assign Hero to Bot ${activeBotNum}</h4><small>Each hero can only be picked once per game</small></div>
        <div class="lb-bot-tray">${botTray}</div>
      </div>` : ''}
    </div>`;

    const recap = `${DIFF_INFO[diff]?.label || 'Standard'} · ${sz}× Squad${sz > 1 ? ' · ' + (ORDERS.find((o) => o.id === preset)?.name || 'Full Auto') : ''}`;
    let msgHtml = `<div class="lb-msg">${esc(recap)}</div>`;
    if (L.msg) {
      const swapBtn = L.msg.swap ? `<button type="button" class="lb-btn sm go" data-act="swap-bots" data-v="${L.msg.swap.a},${L.msg.swap.b}">⇄ Swap with ${esc(L.msg.swap.lbl)}</button>` : '';
      msgHtml = `<div class="lb-msg ${L.msg.tone || ''}"><span>${esc(L.msg.text)}</span>${swapBtn}</div>`;
    }

    const leftBtn = L.step === 1
      ? '<button type="button" class="lb-btn" data-act="close">Cancel</button>'
      : '<button type="button" class="lb-btn" data-act="back">← Back</button>';
    const inRunningRoom = liveRoom && !!S?.running;
    const rightBtn = inRunningRoom
      ? `<button type="button" class="lb-btn go" data-act="deploy">⚔️ Join the Fight (${myHero.label})</button>`
      : L.step === 1
        ? '<button type="button" class="lb-btn go" data-act="next">Next: Choose Hero →</button>'
        : L.step === 2 && hasStep3
          ? `<button type="button" class="lb-btn hero" style="--c:${myHero.color}" data-act="next">Next: Squad &amp; Bots →</button>`
          : `<button type="button" class="lb-btn go" data-act="deploy" ${guest() ? 'disabled' : ''}>⚔️ ${guest() ? 'Waiting for Host…' : 'Launch Expedition (' + myHero.label + ')'}</button>`;

    const card = root.querySelector('.lb-card');
    card.innerHTML = `
      <div class="lb-head">
        <div class="lb-brand"><b>HERO ISLE</b><span>New Expedition</span></div>
        <div class="lb-steps" role="tablist">
          <button type="button" class="lb-step ${L.step === 1 ? 'on' : L.step > 1 ? 'done' : ''}" data-act="step" data-v="1"><i>${L.step > 1 ? '✓' : '1'}</i>Game &amp; Network</button>
          <button type="button" class="lb-step ${L.step === 2 ? 'on' : L.step > 2 ? 'done' : ''}" data-act="step" data-v="2"><i>${L.step > 2 ? '✓' : '2'}</i>Choose Hero</button>
          <button type="button" class="lb-step ${L.step === 3 ? 'on' : ''}" data-act="step" data-v="3" ${hasStep3 ? '' : 'hidden'}><i>3</i>Squad &amp; Launch</button>
        </div>
        <button type="button" class="lb-x" data-act="close" title="Close">✕</button>
      </div>
      ${step1Html}
      ${step2Html}
      ${step3Html}
      <div class="lb-foot">${leftBtn}${msgHtml}<div class="lb-acts">${rightBtn}</div></div>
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
      L.step = opts.step || 1;
      L.msg = null;
      L.beat = 0;
    }
    if (opts.mode) L.mode = opts.mode;
    if (opts.code) { L.code = cleanCode(opts.code); L.mode = 'join'; }
    L.isOpen = true;
    root.classList.add('on');
    attachStudio();
    normalizeBots();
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
    clearInterval(L.timer); L.timer = 0;
    root?.classList.remove('on');
    try { studio?.stop?.(); } catch {}
  };

  const syncNet = () => { if (L.isOpen) render(); };
  const getBotFiles = () => { normalizeBots(); return L.bots.filter(Boolean); };

  return { open, close, isOpen: () => L.isOpen, getBotFiles, syncNet };
};
