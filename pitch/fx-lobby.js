// Hero Isle · New Game lobby: one dark-glass screen for solo/bot runs, hosting and joining rooms, match setup, the squad roster
// (strict one-hero-per-squad locking across you, remote players and AI bots) and the live 3D hero preview + ability reel.
// Self-contained: fx-combat.js hands its hooks to createLobby(deps). The shared studio (one turntable + one reel renderer) is
// borrowed from deps.getStudio(), so opening the lobby never creates another WebGL context.

const SQUADS = [[1, 'Solo'], [2, 'Duo'], [4, 'Squad'], [6, 'Raid'], [8, 'Full Party']];
const DIFF_IDS = ['standard', 'heroic', 'nightmare'];
const ORDERS = [
  { id: 'full', ico: '⚔️', name: 'Full Auto', sub: 'Fight, gather, build & hunt', tip: 'Bots fight, harvest, build towers & walls, craft and raid camps on their own.' },
  { id: 'guard', ico: '🏰', name: 'Base Guard', sub: 'Guard & build base · no hunts', tip: 'Bots defend & upgrade the base and harvest nearby — they won’t roam off to hunt camps.' },
  { id: 'harvest', ico: '⛏️', name: 'Gatherers', sub: 'Fight & harvest · no building', tip: 'Bots fight and gather resources for you — they won’t build, craft or hunt camps.' },
  { id: 'follow', ico: '🛡️', name: 'Escort Only', sub: 'Stick to you & fight · nothing else', tip: 'Bots stay at your side and fight — they won’t gather, build or wander off.' },
];
const GROUPS = { Knight: ['🛡️', 'Tank', 'Vanguard', '#9fd8ff'], Ranger: ['🏹', 'Skirmisher', 'Ranger', '#9dffb8'], Mage: ['✨', 'Caster', 'Mage', '#c9a6ff'] };
const TABS = [['solo', '⚔️', 'Solo / With Bots', 'Offline · AI squad'], ['host', '🏠', 'Host Room', 'LAN 120Hz · Internet 30Hz'], ['join', '🔗', 'Join Room', 'Room code · open rooms']];
const NET_MODES = [['lan', '⚡ LAN', '120 Hz · same Wi-Fi'], ['internet', '🌐 Internet', '30 Hz · over the web']];
const STATS = ['HP', 'DMG', 'SPD', 'RNG'];
const SAVE_KEY = 'hi-lobby';
const JOIN_GRACE_MS = 1500; // a fresh joiner briefly shows the server's default hero before their real pick arrives

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

const LOBBY_CSS = `
.lb{position:absolute;inset:0;z-index:45;display:none;place-items:center;pointer-events:auto;background:radial-gradient(120% 90% at 50% 0%,rgba(40,62,112,.34),rgba(4,7,14,.8));backdrop-filter:blur(6px) saturate(1.1);font:500 13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#eaf2ff;-webkit-font-smoothing:antialiased}
.lb.on{display:grid !important}
.lb *{box-sizing:border-box}
.lb button{font:inherit;color:inherit}
.lb :focus-visible{outline:2px solid #ffd34d;outline-offset:2px}
.lb-card{position:relative;width:min(1140px,95vw);height:min(700px,90vh);display:flex;flex-direction:column;gap:10px;padding:14px 18px;border-radius:20px;background:linear-gradient(180deg,rgba(22,31,54,.95),rgba(10,15,28,.97));border:1px solid rgba(255,255,255,.12);box-shadow:0 30px 90px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.08);overflow:hidden;animation:lbIn .22s ease-out}
@keyframes lbIn{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}
@keyframes lbPulse{50%{opacity:.25}}
@keyframes lbNope{20%,60%{transform:translateX(-4px)}40%,80%{transform:translateX(4px)}}
.lb-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:0 16px;border-radius:11px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);font:800 13.5px/1 system-ui;cursor:pointer;white-space:nowrap;transition:background .14s,border-color .14s,transform .1s,box-shadow .14s}
.lb-btn:hover{background:rgba(255,255,255,.13);border-color:rgba(255,255,255,.26)}
.lb-btn:active{transform:translateY(1px)}
.lb-btn.go{background:linear-gradient(180deg,#ffe27a,#ffc533);color:#2a1d00;border-color:transparent;box-shadow:0 6px 20px -8px #ffc533}
.lb-btn.go:hover{filter:brightness(1.07)}
.lb-btn.hero{background:linear-gradient(180deg,color-mix(in srgb,var(--c) 92%,#fff),var(--c));color:#0a1020;border-color:transparent;box-shadow:0 6px 22px -8px var(--c)}
.lb-btn.warn{border-color:rgba(255,211,77,.5);background:rgba(255,211,77,.12)}
.lb-btn.red{border-color:rgba(255,106,90,.45);background:rgba(255,106,90,.1)}
.lb-btn[disabled]{opacity:.42;cursor:not-allowed;filter:none;box-shadow:none}
.lb-cta{min-height:48px;padding:0 22px;font-size:15px;border-radius:13px}
.lb-lab{font:800 10.5px/1 system-ui;letter-spacing:.12em;text-transform:uppercase;opacity:.62}
.lb-head{display:flex;align-items:center;gap:14px;flex:0 0 auto}
.lb-brand{display:flex;flex-direction:column;line-height:1.05;min-width:132px}
.lb-brand b{font:900 11px/1 system-ui;letter-spacing:.24em;color:#ffd34d}
.lb-brand span{font:900 23px/1.15 system-ui;letter-spacing:-.01em}
.lb-tabs{display:flex;gap:6px;padding:4px;border-radius:14px;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.08);margin:0 auto}
.lb-tab{position:relative;display:flex;align-items:center;gap:10px;min-height:46px;padding:0 16px;border-radius:10px;border:1px solid transparent;background:transparent;cursor:pointer;text-align:left;transition:background .15s,border-color .15s}
.lb-tab .e{font-size:20px;line-height:1}
.lb-tab b{display:block;font:850 14px/1.1 system-ui}
.lb-tab small{display:block;font:600 11px/1.25 system-ui;opacity:.6}
.lb-tab:hover{background:rgba(255,255,255,.06)}
.lb-tab.on{background:linear-gradient(180deg,rgba(255,211,77,.22),rgba(255,211,77,.07));border-color:rgba(255,211,77,.6);box-shadow:0 0 18px -6px #ffd34d}
.lb-tab .live{position:absolute;top:6px;right:7px;width:8px;height:8px;border-radius:50%;background:#7dffa0;box-shadow:0 0 8px #7dffa0;animation:lbPulse 1.4s infinite}
.lb-x{flex:0 0 44px;height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);cursor:pointer;font:800 16px system-ui}
.lb-x:hover{background:rgba(255,106,90,.16);border-color:rgba(255,106,90,.4)}
.lb-net{flex:0 0 auto;display:flex;align-items:center;gap:14px;min-height:74px;padding:9px 14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09)}
.lb-net[hidden]{display:none}
.lb-fld{display:flex;flex-direction:column;gap:5px;flex:0 0 auto}
.lb-in{height:40px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,255,255,.2);background:#0b1322;color:#fff;font:700 14px system-ui;width:150px}
.lb-in:focus{border-color:#ffd34d;outline:none;box-shadow:0 0 0 3px rgba(255,211,77,.18)}
.lb-in[disabled]{opacity:.6}
.lb-in.code{width:118px;font:900 22px/1 ui-monospace,Consolas,monospace;letter-spacing:.28em;text-align:center;text-transform:uppercase;padding:0 4px 0 10px}
.lb-row{display:flex;gap:6px;align-items:center}
.lb-seg{display:flex;padding:3px;gap:3px;border-radius:12px;background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.07)}
.lb-seg button{min-height:38px;padding:0 12px;border-radius:9px;border:0;background:transparent;cursor:pointer;font:800 12.5px/1.1 system-ui;display:flex;flex-direction:column;justify-content:center;align-items:flex-start}
.lb-seg button small{font:600 10px/1.2 system-ui;opacity:.65}
.lb-seg button:hover{background:rgba(255,255,255,.07)}
.lb-seg button.on{background:#67d8ff;color:#04202c}
.lb-seg button.on small{opacity:.8}
.lb-seg button[aria-disabled=true]{cursor:not-allowed}
.lb-note{margin:0;font:600 12px/1.35 system-ui;opacity:.7;flex:1;min-width:0}
.lb-err{color:#ff9a8a;font-weight:700}
.lb-code{display:flex;flex-direction:column;gap:3px;flex:0 0 auto}
.lb-code b{font:900 34px/1 ui-monospace,Consolas,monospace;letter-spacing:.16em;color:#7dffa0;text-shadow:0 0 18px rgba(125,255,160,.35)}
.lb-copy{display:flex;flex-direction:column;gap:4px}
.lb-copy .lb-btn{min-height:36px;padding:0 12px;font-size:12.5px;justify-content:flex-start}
.lb-people{display:flex;flex-direction:column;gap:6px;min-width:0;flex:1}
.lb-people>div{display:flex;gap:6px;flex-wrap:wrap;max-height:58px;overflow:hidden}
.lb-pp{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px 0 4px;border-radius:99px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.1);font:750 12px system-ui;max-width:180px}
.lb-pp span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-pp.me{border-color:rgba(255,211,77,.55)}
.lb-pp.away{opacity:.5}
.lb-rooms{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.lb-rooms .lb-row{justify-content:space-between}
.lb-ref{min-height:36px !important;padding:0 10px !important;font-size:12px !important}
.lb-rl{display:flex;gap:8px;overflow-x:auto;padding-bottom:3px;scrollbar-width:thin;min-height:50px;align-items:center}
.lb-room{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:5px 5px 5px 12px;border-radius:12px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);min-height:48px}
.lb-room b{font:900 16px/1 ui-monospace,Consolas,monospace;letter-spacing:.14em;color:#7dffa0}
.lb-room div{display:flex;flex-direction:column;font:700 12px/1.25 system-ui;max-width:150px}
.lb-room div span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-room small{font:650 10.5px/1.2 system-ui;opacity:.65}
.lb-room .lb-btn{min-height:38px;padding:0 14px}
.lb-empty{font:600 12px system-ui;opacity:.6}
.lb-squad{flex:0 0 auto;display:flex;align-items:stretch;gap:8px;min-height:54px}
.lb-sq-lab{display:flex;flex-direction:column;justify-content:center;padding:0 12px;border-radius:12px;background:rgba(0,0,0,.26);border:1px solid rgba(255,255,255,.07);min-width:86px}
.lb-sq-lab b{font:900 20px/1.05 system-ui}
.lb-sq-lab em{font:700 11px/1.1 system-ui;font-style:normal;opacity:.7}
.lb-slots{flex:1;min-width:0;display:grid;grid-template-columns:repeat(var(--n),minmax(0,230px));gap:6px}
.lb-slot{position:relative;display:flex;align-items:stretch;min-width:0;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.11);--hl:#ffd34d;transition:border-color .15s,box-shadow .15s,background .15s}
.lb-slot-main{flex:1;min-width:0;display:flex;align-items:center;gap:8px;padding:0 8px;border:0;background:transparent;cursor:pointer;text-align:left;min-height:52px;border-radius:12px}
.lb-slot-main:hover{background:rgba(255,255,255,.05)}
.lb-slot-main .hi-ico,.lb-slot-main .dice{flex:0 0 auto}
.lb-slot-main .dice{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;border:1px dashed rgba(255,255,255,.35);font-size:15px}
.lb-slot-tx{min-width:0;display:flex;flex-direction:column;gap:1px}
.lb-slot-tx b{font:900 10.5px/1.1 system-ui;letter-spacing:.05em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-slot-tx span{font:750 13px/1.2 system-ui;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-slot.k-you{border-color:rgba(255,211,77,.4)}
.lb-slot.k-you .lb-slot-tx b{color:#ffd34d}
.lb-slot.k-human .lb-slot-tx b{color:#ff9db0}
.lb-slot.k-bot .lb-slot-tx b{color:#67d8ff}
.lb-slot.k-ai{border-style:dashed;opacity:.65}
.lb-slot.auto{border-style:dashed}
.lb-slot.auto .lb-slot-tx span{opacity:.65;font-style:italic}
.lb-slot.k-bot{--hl:#67d8ff}
.lb-slot.act{border-color:var(--hl);background:linear-gradient(180deg,rgba(255,255,255,.1),rgba(255,255,255,.03));box-shadow:inset 0 0 0 1px var(--hl),0 0 20px -6px var(--hl)}
.lb-slot.dup{border-color:#ff6a5a;box-shadow:inset 0 0 0 1px #ff6a5a}
.lb-slot .pk{position:absolute;top:-7px;right:8px;padding:2px 7px;border-radius:99px;background:var(--hl);color:#06111f;font:900 9px/1.2 system-ui;letter-spacing:.06em;pointer-events:none}
.lb-slot-x{flex:0 0 34px;min-height:36px;border:0;border-left:1px solid rgba(255,255,255,.08);background:transparent;cursor:pointer;border-radius:0 12px 12px 0;opacity:.7;font:800 13px system-ui}
.lb-slot-x:hover{background:rgba(255,106,90,.18);opacity:1}
.lb-shuf{min-height:52px !important;flex:0 0 auto}
.lb-body{flex:1;min-height:0;display:grid;grid-template-columns:248px minmax(0,1fr) 336px;gap:14px}
.lb-col{min-height:0;min-width:0;display:flex;flex-direction:column;gap:10px}
.lb-setup{overflow-y:auto;scrollbar-width:thin;gap:12px}
.lb-sec h4{margin:0 0 6px;display:flex;justify-content:space-between;align-items:baseline;gap:6px;font:800 10.5px/1.1 system-ui;letter-spacing:.12em;text-transform:uppercase;opacity:.65}
.lb-sec h4 em{font-style:normal;letter-spacing:.02em;text-transform:none;font-weight:700}
.lb-pills{display:grid;gap:5px}
.lb-pill{min-height:40px;border-radius:10px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);cursor:pointer;font:800 12.5px/1.1 system-ui;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:4px 3px;text-align:center;transition:background .14s,border-color .14s}
.lb-pill small{font:650 9.5px/1.05 system-ui;opacity:.72}
.lb-pill:hover{background:rgba(255,255,255,.1)}
.lb-pill.on{background:linear-gradient(180deg,rgba(255,211,77,.24),rgba(255,211,77,.08));border-color:#ffd34d;box-shadow:inset 0 0 0 1px #ffd34d;color:#fff}
.lb-pill[aria-disabled=true],.lb-ord[aria-disabled=true]{opacity:.38;cursor:not-allowed}
.lb-tip{margin:6px 0 0;font:600 11.5px/1.35 system-ui;opacity:.75;min-height:2.7em}
.lb-orders{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.lb-ord{min-height:64px;text-align:left;display:flex;flex-direction:column;justify-content:center;gap:3px;padding:7px 9px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);cursor:pointer;transition:background .14s,border-color .14s}
.lb-ord b{display:flex;gap:6px;align-items:center;font:850 13px/1.1 system-ui}
.lb-ord span{font:600 10.5px/1.25 system-ui;opacity:.72}
.lb-ord:hover{background:rgba(255,255,255,.1)}
.lb-ord.on{border-color:#7dffa0;background:linear-gradient(180deg,rgba(125,255,160,.18),rgba(125,255,160,.05));box-shadow:inset 0 0 0 1px #7dffa0}
.lb-ord.dim:not(.on){opacity:.55}
.lb-gh{display:flex;align-items:center;gap:8px;min-height:36px;flex:0 0 auto}
.lb-who{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px 0 4px;border-radius:99px;background:rgba(255,255,255,.07);border:1px solid var(--hl,#ffd34d);font:850 12.5px system-ui;white-space:nowrap;flex:0 0 auto}
.lb-gh .s{font:600 11.5px/1.2 system-ui;opacity:.6;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-gh .lb-btn{min-height:36px;padding:0 12px;font-size:12.5px}
.lb-grid{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:8px 6px;flex:0 0 auto}
.lb-grp{min-width:0}
.lb-grp h5{margin:0 0 6px;display:flex;align-items:center;gap:6px;font:850 11px/1 system-ui;letter-spacing:.08em;text-transform:uppercase;color:var(--gc);padding-bottom:5px;border-bottom:2px solid;border-image:linear-gradient(90deg,var(--gc),transparent) 1;white-space:nowrap;overflow:hidden}
.lb-grp h5 em{font-style:normal;opacity:.6;font-weight:700;letter-spacing:.04em}
.lb-tiles{display:grid;grid-template-columns:repeat(var(--k),minmax(0,1fr));gap:6px}
.lb-tile{position:relative;display:flex;flex-direction:column;gap:4px;padding:4px 4px 5px;border-radius:12px;border:2px solid rgba(255,255,255,.06);background:rgba(255,255,255,.045);cursor:pointer;min-width:0;min-height:36px;transition:transform .12s,border-color .12s,background .12s,box-shadow .12s}
.lb-tile:hover{transform:translateY(-2px);border-color:rgba(255,255,255,.3);background:rgba(255,255,255,.08)}
.lb-por{position:relative;display:block;aspect-ratio:1;border-radius:8px;overflow:hidden;background:radial-gradient(ellipse at 50% 88%,color-mix(in srgb,var(--c) 42%,#18223a),#111a2e 72%)}
.lb-por img{position:absolute;left:50%;top:2%;height:118%;width:auto;transform:translateX(-50%);pointer-events:none}
.lb-por .ico{position:absolute;left:3px;bottom:3px;line-height:0;filter:drop-shadow(0 1px 2px #000);transition:transform .2s}
.lb-tile.wait img{display:none}
.lb-tile.wait .ico{left:50%;top:50%;bottom:auto;transform:translate(-50%,-50%) scale(1.9)}
.lb-tile>b{font:800 11.5px/1.1 system-ui;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-tile.mine{border-color:var(--c);background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,.03));box-shadow:0 0 18px -4px var(--c)}
.lb-tile.mine::after{content:'✓';position:absolute;top:-7px;right:-7px;width:20px;height:20px;border-radius:50%;background:var(--c);color:#0a1020;font:900 12px/20px system-ui;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,.5)}
.lb-tile.focus:not(.mine){border-color:rgba(255,255,255,.45)}
.lb-tile.taken{cursor:not-allowed}
.lb-tile.taken:hover{transform:none;border-color:rgba(255,255,255,.14)}
.lb-tile.taken .lb-por{filter:grayscale(.85) brightness(.5)}
.lb-tile.taken>b{opacity:.5}
.lb-tile.nope{animation:lbNope .32s}
.lb-tile.rand .lb-por{display:grid;place-items:center;font-size:26px;background:radial-gradient(circle at 50% 40%,rgba(255,211,77,.22),#111a2e 72%)}
.lb-badge{position:absolute;top:8px;left:50%;transform:translateX(-50%);z-index:2;max-width:calc(100% - 8px);padding:3px 6px;border-radius:99px;font:900 9.5px/1 system-ui;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 6px rgba(0,0,0,.55);pointer-events:none}
.lb-badge.k-you{background:#ffd34d;color:#241a00}
.lb-badge.k-bot{background:#67d8ff;color:#04202c}
.lb-badge.k-human{background:#ff6a88;color:#2a0010}
.lb-detail{flex:1;min-height:0;display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:14px;background:linear-gradient(135deg,rgba(255,255,255,.06),rgba(255,255,255,.02));border:1px solid rgba(255,255,255,.09);border-left:3px solid var(--c);overflow:hidden}
.lb-dh{display:flex;gap:10px;align-items:flex-start;min-width:0}
.lb-dh>div{min-width:0;flex:1}
.lb-dh small{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font:800 10.5px/1.2 system-ui;letter-spacing:.1em;text-transform:uppercase;color:var(--c)}
.lb-peak{padding:2px 7px;border-radius:99px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:#eaf2ff;letter-spacing:.04em;text-transform:none;font-weight:750}
.lb-dh h3{margin:3px 0 2px;font:900 19px/1.1 system-ui}
.lb-dh h3 em{font-style:normal;font-weight:650;font-size:13px;opacity:.65;margin-left:6px}
.lb-dh p{margin:0;font:550 12px/1.32 system-ui;opacity:.8;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.lb-taken{flex:0 0 auto;align-self:flex-start;padding:4px 9px;border-radius:99px;font:900 10.5px/1.1 system-ui;letter-spacing:.04em;background:rgba(255,106,136,.16);border:1px solid rgba(255,106,136,.5);color:#ffc2cf}
.lb-taken.k-bot{background:rgba(103,216,255,.14);border-color:rgba(103,216,255,.5);color:#bdefff}
.lb-taken.k-you{background:rgba(255,211,77,.14);border-color:rgba(255,211,77,.5);color:#ffe9a6}
.lb-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.lb-st{display:flex;flex-direction:column;gap:4px}
.lb-st small{display:flex;justify-content:space-between;font:850 10px/1 system-ui;letter-spacing:.1em;opacity:.7}
.lb-st i{display:flex;gap:2px}
.lb-st u{flex:1;height:6px;border-radius:2px;background:rgba(255,255,255,.12)}
.lb-st u.f{background:var(--c);box-shadow:0 0 6px -1px var(--c)}
.lb-pass{display:flex;gap:9px;align-items:flex-start;padding:7px 9px;border-radius:10px;background:rgba(0,0,0,.22);min-height:0}
.lb-pass svg{width:24px;height:24px;flex:0 0 24px}
.lb-pass b{display:block;font:850 12.5px/1.25 system-ui}
.lb-pass b em{font-style:normal;opacity:.55;font-weight:650}
.lb-pass span{font:550 11.5px/1.32 system-ui;opacity:.82;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.lb-show{display:grid;grid-template-columns:150px minmax(0,1fr);gap:10px;flex:0 0 auto}
.lb-stage{position:relative;height:188px;border-radius:14px;overflow:hidden;background:radial-gradient(ellipse at 50% 90%,color-mix(in srgb,var(--c,#789) 45%,#141c30),#0d1322);border:1px solid rgba(255,255,255,.1)}
.lb-stage .ld{position:absolute;inset:0;display:none;place-items:center;text-align:center;font:700 11.5px/1.4 system-ui;opacity:.75;padding:10px}
.lb-stage.wait .ld{display:grid}
.lb-stage.wait canvas{visibility:hidden}
.lb-stage .spin{position:absolute;bottom:6px;left:0;right:0;text-align:center;font:800 9px/1 system-ui;letter-spacing:.14em;opacity:.45;pointer-events:none}
.lb-reelbox{display:flex;flex-direction:column;gap:6px;min-width:0}
.lb-reel-cv{position:relative;aspect-ratio:260/146;border-radius:12px;overflow:hidden;background:radial-gradient(ellipse at 50% 80%,color-mix(in srgb,var(--c,#789) 22%,#0c1322),#070b16);border:1px solid rgba(255,255,255,.1)}
.lb-live{position:absolute;top:6px;left:7px;z-index:1;display:flex;align-items:center;gap:4px;padding:2px 6px;border-radius:5px;background:rgba(0,0,0,.45);font:900 8.5px/1.2 system-ui;letter-spacing:.12em;pointer-events:none}
.lb-live i{width:6px;height:6px;border-radius:50%;background:#ff4d5e;animation:lbPulse 1.2s infinite}
.lb-cap{display:flex;align-items:center;gap:7px;min-height:24px;font:800 12.5px/1.2 system-ui;min-width:0}
.lb-cap b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb-cap .k{flex:0 0 auto;padding:3px 7px;border-radius:6px;font:900 10px/1.1 system-ui;color:#0a1020;background:var(--kc)}
.lb-pips{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
.lb-pips i{height:4px;border-radius:2px;background:rgba(255,255,255,.12);transition:background .2s}
.lb-pips i.on{background:var(--c,#ffd34d)}
.lb-abs{flex:1;min-height:0;display:flex;flex-direction:column;gap:5px;overflow-y:auto;scrollbar-width:thin}
.lb-ab{display:flex;gap:9px;align-items:flex-start;text-align:left;padding:6px 9px;border-radius:10px;border:1px solid rgba(255,255,255,.07);background:rgba(255,255,255,.035);cursor:pointer;min-height:40px;transition:background .15s,border-color .15s,box-shadow .15s}
.lb-ab:hover{background:rgba(255,255,255,.07)}
.lb-ab svg{flex:0 0 24px;width:24px;height:24px;margin-top:1px}
.lb-ab>span{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
.lb-ab b{display:flex;align-items:center;gap:6px;font:850 12.5px/1.2 system-ui;min-width:0}
.lb-ab b em{font-style:normal;font:900 9.5px/1.2 system-ui;padding:2px 5px;border-radius:5px;background:var(--c);color:#0a1020}
.lb-ab b u{text-decoration:none;font:650 10.5px/1.2 system-ui;opacity:.6;margin-left:auto;white-space:nowrap}
.lb-ab .d{font:550 11px/1.3 system-ui;opacity:.76;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.lb-ab.hot{border-color:var(--c);background:rgba(255,255,255,.08);box-shadow:inset 3px 0 0 var(--c)}
.lb-foot{flex:0 0 auto;display:flex;align-items:center;gap:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.08)}
.lb-msg{flex:1;min-width:0;display:flex;align-items:center;gap:8px;min-height:48px}
.lb-msg .t{min-width:0;font:600 13px/1.32 system-ui;opacity:.9;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.lb-msg.hint .t{opacity:.95;color:#d8e6ff}
.lb-msg.warn .t{color:#ffd9a0}
.lb-msg.ok .t{color:#b8ffcb}
.lb-msg.err .t{color:#ff9a8a}
.lb-msg .lb-btn{min-height:36px;padding:0 12px;font-size:12.5px;flex:0 0 auto}
.lb-acts{display:flex;gap:8px;flex:0 0 auto;align-items:center}
@media (max-width:1080px){.lb-body{grid-template-columns:224px minmax(0,1fr) 300px}.lb-show{grid-template-columns:132px minmax(0,1fr)}.lb-stage{height:166px}.lb-tab small{display:none}.lb-brand{min-width:0}}
@media (max-width:900px),(max-height:600px){
  .lb-card{height:auto;max-height:94vh;overflow-y:auto}
  .lb-body{flex:0 0 auto;display:flex;flex-direction:column;gap:14px}
  .lb-col,.lb-detail,.lb-setup,.lb-abs{flex:0 0 auto;min-height:auto;overflow:visible}
  .lb-head,.lb-net,.lb-squad{flex-wrap:wrap}
  .lb-brand{display:none}
  .lb-tabs{margin:0;flex:1}
  .lb-tab{flex:1;padding:0 10px}
  .lb-slots{grid-template-columns:repeat(auto-fill,minmax(122px,1fr));flex-basis:100%}
  .lb-show{grid-template-columns:150px minmax(0,1fr)}
  .lb-foot{flex-wrap:wrap}
}`;

export const createLobby = (deps) => {
  const { ui, css, ROSTER, CLASSES, heroIconSvg, getStudio, abRows, svg, DIFF_LIST = [], sfx = {} } = deps;
  if (css && !css.textContent.includes('.lb-card{')) css.textContent += LOBBY_CSS;

  const byFile = (f) => ROSTER.find((r) => r.file === f) || null;
  const label = (f) => byFile(f)?.label || 'Hero';
  const play = (k, ...a) => { try { sfx[k]?.(...a); } catch { /* audio not ready */ } };
  const st8 = () => { try { return deps.getState?.() || {}; } catch { return {}; } };
  const netApi = () => { try { return deps.getNet?.() || window.__net || null; } catch { return null; } };
  const NS = () => netApi()?.state || null;
  const phase = () => NS()?.phase || 'off';
  const inRoom = () => phase() !== 'off';
  const amHost = () => inRoom() && !!NS().host;
  const simHost = () => amHost() && !NS().dedicated;
  const guest = () => inRoom() && !amHost();

  const L = {
    isOpen: false, built: false, mode: 'solo', active: 0, focus: null, my: null, bots: [], netPref: 'lan', name: '',
    msg: null, hint: '', code: '', rooms: [], roomsErr: '', roomsBusy: false, roomsAt: 0, seen: new Map(),
    timer: 0, sig: '', lastPhase: 'off', applied: '', shown: null, readyN: -1, beat: 0, prevBots: 0,
  };
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (s && typeof s === 'object') {
      if (byFile(s.my)) L.my = s.my;
      if (Array.isArray(s.bots)) L.bots = s.bots.slice(0, 7).map((f) => (byFile(f) ? f : null));
      if (s.netPref === 'internet' || s.netPref === 'lan') L.netPref = s.netPref;
    }
  } catch { /* private mode */ }
  try { L.name = localStorage.getItem('oz-name') || ''; } catch { /* private mode */ }
  const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ my: L.my, bots: L.bots, netPref: L.netPref })); } catch { /* private mode */ } };

  // ------------------------------------------------------------------ squad model: you, remote humans, then bots (strictly one hero per slot)
  const humans = () => {
    const S = NS(); if (!S || S.phase === 'off') return [];
    const now = Date.now();
    return (S.players || []).filter((p) => p.id !== S.id).map((p) => {
      if (!L.seen.has(p.id)) L.seen.set(p.id, now);
      const fresh = now - L.seen.get(p.id) < JOIN_GRACE_MS, f = S.picks?.[p.id];
      return { id: p.id, name: String(p.name || 'Player'), file: !fresh && byFile(f) ? f : null, host: p.id === S.hostId, away: !!p.away };
    });
  };
  const teamN = () => Math.max(1, Math.min(8, Math.round(+st8().team || 1)));
  const botCount = () => (guest() ? 0 : Math.max(0, teamN() - 1 - humans().length));
  const slots = () => {
    const S = NS(), room = inRoom();
    const list = [{ kind: 'you', key: 'you', tag: room && amHost() ? '👑 YOU' : 'YOU', name: 'You', file: L.my, editable: true }];
    for (const h of humans()) list.push({ kind: 'human', key: 'h' + h.id, id: h.id, tag: `P${list.length + 1} · ${h.host ? '👑 ' : ''}${h.name}`, name: h.name, file: h.file, editable: false, away: h.away });
    const n = botCount();
    for (let i = 0; i < n; i++) { const no = list.length + 1; list.push({ kind: 'bot', key: 'b' + i, bi: i, tag: `BOT ${no}`, name: `Bot ${no}`, file: L.bots[i] || null, editable: true }); }
    if (room && !amHost() && S) list.push({ kind: 'ai', key: 'ai', tag: 'AI', name: 'AI', file: null, editable: false });
    return list;
  };
  const slotByKey = (k) => slots().find((s) => s.key === k) || null;
  const whoName = (s) => (s.kind === 'you' ? 'you' : s.name);
  const activeSlot = (ss = slots()) => { let a = ss[L.active]; if (!a || !a.editable) { L.active = 0; a = ss[0]; } return a; };

  // class-balanced random pick among free heroes (ties broken randomly so shuffles feel fresh)
  const autoPick = (taken, cls) => {
    const free = ROSTER.filter((r) => !taken.has(r.file)); if (!free.length) return null;
    let pool = cls ? free.filter((r) => r.cls === cls) : [];
    if (!pool.length) {
      const cnt = Object.fromEntries(CLASSES.map((c) => [c, 0]));
      for (const f of taken) { const r = byFile(f); if (r && r.cls in cnt) cnt[r.cls]++; }
      const order = CLASSES.map((c) => [c, cnt[c] + Math.random() * 0.5]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
      for (const c of order) { pool = free.filter((r) => r.cls === c); if (pool.length) break; }
      if (!pool.length) pool = free;
    }
    return pool[Math.floor(Math.random() * pool.length)].file;
  };
  // humans claim first; bots that collide with a human (or each other) quietly move to a free hero
  const normalize = () => {
    const n = botCount(), hs = humans(), taken = new Set(hs.map((h) => h.file).filter(Boolean));
    if (L.my) taken.add(L.my);
    let changed = false;
    for (let i = 0; i < n; i++) {
      let f = L.bots[i];
      if (f && taken.has(f)) {
        const h = hs.find((x) => x.file === f), nf = autoPick(taken, byFile(f)?.cls);
        if (h && i < L.prevBots) flash(`<b>${esc(h.name)}</b> picked <b>${esc(label(f))}</b> — Bot ${i + 2 + hs.length} switched to <b>${esc(label(nf))}</b>.`, 'warn');
        f = nf; L.bots[i] = f; changed = true;
      } else if (f === undefined || (f !== null && !byFile(f))) { f = autoPick(taken); L.bots[i] = f; changed = true; }
      if (f) taken.add(f);
    }
    L.prevBots = n;
    const ss = slots(); if (L.active >= ss.length || !ss[L.active]?.editable) L.active = 0;
    if (changed) save();
  };
  const getBotFiles = () => {
    normalize();
    const n = botCount(), taken = new Set([L.my, ...humans().map((h) => h.file)].filter(Boolean)), out = [];
    for (let i = 0; i < n; i++) { let f = L.bots[i]; if (!f || taken.has(f)) f = autoPick(taken); if (f) { taken.add(f); out.push(f); } }
    return out;
  };
  const dupes = () => {
    const seen = new Map(), out = [];
    for (const s of slots()) { if (!s.file || s.kind === 'ai') continue; if (seen.has(s.file)) out.push([seen.get(s.file), s]); else seen.set(s.file, s); }
    return out;
  };

  // ------------------------------------------------------------------ net helpers (all optional: the lobby works without window.__net)
  const bcastLobby = () => {
    const n = netApi(), S = n?.state; if (!S || !simHost()) return;
    try { n.send?.({ t: 'lob', picks: S.picks, len: S.len, running: S.running, diff: S.diff, netMode: S.netMode, to: 'all' }); } catch { /* socket closing */ }
  };
  const netPick = (f) => {
    const n = netApi(), S = n?.state; if (!S) return;
    S.pick = f; if (S.phase === 'off') return;
    if (typeof n.pick === 'function') { n.pick(f); return; }
    if (simHost()) { S.picks = { ...(S.picks || {}), [S.id]: f }; bcastLobby(); } else { try { n.send?.({ t: 'pick', f, to: 'host' }); } catch { /* socket closing */ } }
  };
  const applyNetMode = (m) => {
    L.netPref = m; save();
    const n = netApi(), S = n?.state; if (!S || S.phase === 'off' || !S.host) return;
    if (typeof n.setNetMode === 'function') { n.setNetMode(m); return; }
    S.netMode = m;
    if (S.dedicated) { try { n.send?.({ t: 'cfg', len: S.len, netMode: m, diff: S.diff }); } catch { /* socket closing */ } } else bcastLobby();
  };
  const applyDiff = (id) => {
    try { deps.setDiff?.(id); } catch { /* combat not ready */ }
    const n = netApi(), S = n?.state; if (!S || S.phase === 'off' || !S.host) return;
    S.diff = id;
    if (S.dedicated) { try { n.send?.({ t: 'cfg', len: S.len, netMode: S.netMode, diff: id }); } catch { /* socket closing */ } } else bcastLobby();
  };
  const setName = (v) => {
    L.name = String(v || '').trim().slice(0, 14);
    const S = NS(); if (S && L.name && S.phase === 'off') S.name = L.name;
    try { if (L.name) localStorage.setItem('oz-name', L.name); } catch { /* private mode */ }
  };
  const myName = () => NS()?.name || L.name || 'Hero';
  const roomLink = () => { const S = NS(); return `${S?.lanUrl || location.origin}${location.pathname}?join=${S?.room || ''}`; };

  // ------------------------------------------------------------------ messages (status strip) + hover hints
  const flash = (html, tone = 'info', acts = []) => { L.msg = { html, tone, acts, t: Date.now() }; if (L.isOpen) renderFoot(); };
  const actBtn = (a) => `<button class="lb-btn ${a.cls || ''}" data-act="${a.act}"${a.k ? ` data-k="${esc(a.k)}"` : ''}${a.b ? ` data-b="${esc(a.b)}"` : ''}>${a.label}</button>`;

  // ------------------------------------------------------------------ actions
  const setMy = (f) => {
    L.my = f; const r = byFile(f);
    if (r) { try { deps.setLook?.(r.cls, r.file); } catch { /* combat not ready */ } }
    netPick(f); save();
  };
  const assign = (s, f) => { if (s.kind === 'you') setMy(f); else if (s.kind === 'bot') { L.bots[s.bi] = f; save(); } };
  const nope = (f) => { const t = root?.querySelector(`.lb-tile[data-f="${window.CSS?.escape ? window.CSS.escape(f) : f}"]`); if (t) { t.classList.remove('nope'); void t.offsetWidth; t.classList.add('nope'); } };
  const blocked = (act, other, r) => {
    play('thud');
    nope(r.file);
    if (other.kind === 'human') { flash(`🔒 <b>${esc(r.label)}</b> is locked by <b>${esc(other.name)}</b> — human players keep their pick. Choose another hero.`, 'err'); return; }
    if (other.kind === 'bot') {
      const acts = [{ act: 'swap', k: act.key, b: other.key, label: `⇄ Swap with ${other.name}`, cls: 'warn' }, { act: 'slot', k: other.key, label: `🔄 Change ${other.name}` }, { act: 'clear', k: other.key, label: `✕ Clear ${other.name}` }];
      flash(`<b>${esc(r.label)}</b> is already taken by <b>${esc(other.name)}</b> — swap, change or clear ${esc(other.name)} first.`, 'warn', acts);
      return;
    }
    // the active slot is a bot and the hero is yours
    const acts = act.file ? [{ act: 'swap', k: act.key, b: 'you', label: `⇄ Trade: you take ${esc(label(act.file))}`, cls: 'warn' }, { act: 'slot', k: 'you', label: '↩ Back to my hero' }] : [{ act: 'slot', k: 'you', label: '↩ Back to my hero' }];
    flash(`<b>${esc(r.label)}</b> is <b>your</b> hero — pick a different hero for ${esc(act.name)}${act.file ? ', or trade with it' : ''}.`, 'warn', acts);
  };
  const pickHero = (f) => {
    const r = byFile(f); if (!r) return;
    const ss = slots(), act = activeSlot(ss);
    L.focus = f;
    if (act.file === f) { flash(`<b>${esc(r.label)}</b> is already ${act.kind === 'you' ? 'your hero' : esc(act.name) + '’s hero'}.`, 'ok'); renderAll(); return; }
    const other = ss.find((s) => s !== act && s.file === f && s.kind !== 'ai');
    if (other) { renderAll(); blocked(act, other, r); return; }
    const prev = act.file;
    assign(act, f); play('ping', 1.2);
    flash(`${act.kind === 'you' ? 'You' : esc(act.name)} → <b>${esc(r.label)}</b>${prev ? ` · <b>${esc(label(prev))}</b> is free again` : ''}.`, 'ok');
    renderAll();
  };
  const randomHero = () => {
    const ss = slots(), act = activeSlot(ss), taken = new Set(ss.filter((s) => s !== act && s.file).map((s) => s.file));
    if (act.file) taken.add(act.file);
    const f = autoPick(taken); if (f) pickHero(f);
  };
  const swap = (ak, bk) => {
    const a = slotByKey(ak), b = slotByKey(bk); if (!a || !b || !a.editable || !b.editable || a === b || !b.file) return;
    const fb = b.file; let give = a.file;
    if (!give) {
      if (b.kind === 'you') { flash(`${esc(a.name)} has no hero to trade — pick a free hero for it instead.`, 'warn'); return; }
      const taken = new Set(slots().filter((s) => s.key !== a.key && s.key !== b.key && s.file).map((s) => s.file)); taken.add(fb);
      give = autoPick(taken, byFile(fb)?.cls);
    }
    // the bot side first so your own pick (and its net broadcast) lands last
    if (a.kind === 'you') { assign(b, give); assign(a, fb); } else { assign(a, fb); assign(b, give); }
    L.focus = fb; play('ping', 1.4);
    flash(`Swapped: ${a.kind === 'you' ? 'you' : esc(a.name)} → <b>${esc(label(fb))}</b> · ${b.kind === 'you' ? 'you' : esc(b.name)} → <b>${esc(label(give))}</b>.`, 'ok');
    renderAll();
  };
  const selectSlot = (k) => {
    const ss = slots(), i = ss.findIndex((s) => s.key === k), s = ss[i]; if (!s) return;
    if (s.kind === 'human') { flash(`🔒 <b>${esc(s.name)}</b> picks their own hero${s.file ? ` (<b>${esc(label(s.file))}</b>)` : ''} — it stays locked for everyone else.`, 'info'); return; }
    if (s.kind === 'ai') { flash('The room host sets the AI bots — empty seats fill with unique heroes nobody picked.', 'info'); return; }
    L.active = i; if (s.file) L.focus = s.file; play('ping', 1.05);
    L.msg = null; renderAll();
  };
  const clearBot = (k) => {
    const s = slotByKey(k); if (!s || s.kind !== 'bot') return;
    const prev = s.file; L.bots[s.bi] = null; save(); play('ping', 0.9);
    flash(prev ? `${esc(s.name)} released <b>${esc(label(prev))}</b> — it’s free on the grid. ${esc(s.name)} auto-picks a free hero at deploy.` : `${esc(s.name)} will auto-pick a free hero at deploy.`, 'ok', [{ act: 'slot', k: s.key, label: `🔄 Pick for ${s.name}` }]);
    renderAll();
  };
  const shuffleBots = () => {
    const n = botCount(); if (!n) { flash('No AI bots in this squad — pick Duo or bigger to add bots.', 'warn'); return; }
    const taken = new Set([L.my, ...humans().map((h) => h.file)].filter(Boolean)), got = [];
    for (let i = 0; i < n; i++) { const f = autoPick(taken); L.bots[i] = f; if (f) { taken.add(f); got.push(label(f)); } }
    save(); play('ping', 1.3);
    const act = activeSlot(); if (act.kind === 'bot' && act.file) L.focus = act.file;
    flash(`🎲 Shuffled ${n} bot${n > 1 ? 's' : ''}: <b>${got.map(esc).join(', ')}</b>.`, 'ok');
    renderAll();
  };
  const setMode = (m) => {
    if (inRoom()) {
      const cur = amHost() ? 'host' : 'join';
      if (m !== cur) {
        const why = m === 'solo' ? 'play solo' : m === 'host' ? 'host your own room' : 'join another room';
        flash(`You’re in room <b>${esc(NS().room)}</b>. Leave it first to ${why}.`, 'warn', [{ act: 'leave', label: '🚪 Leave room', cls: 'red' }]);
        return;
      }
    }
    if (L.mode === m) return;
    L.mode = m; L.msg = null; play('ping', 1.1);
    if (m === 'join') fetchRooms(true);
    renderAll();
  };
  const hostRoom = () => {
    const n = netApi(); if (!n?.connect) { flash('Online play isn’t ready yet — start the game server (start-lan.bat) to host rooms.', 'err'); return; }
    const S = n.state; if (S) { S.pick = L.my; if (L.name) S.name = L.name; S.msg = ''; }
    L.applied = ''; n.connect(true); flash('Opening your room…', 'info'); renderAll();
  };
  const joinRoom = (code) => {
    const c = cleanCode(code ?? L.code); if (c.length !== 4) { flash('Type the 4-letter room code your friend shared.', 'warn'); root?.querySelector('#lb-code')?.focus(); return; }
    const n = netApi(); if (!n?.connect) { flash('Online play isn’t ready yet — the game server must be running to join rooms.', 'err'); return; }
    const S = n.state; if (S) { S.pick = L.my; if (L.name) S.name = L.name; S.msg = ''; }
    L.code = c; n.connect(false, c); flash(`Joining room <b>${esc(c)}</b>…`, 'info'); renderAll();
  };
  const leaveRoom = () => { const n = netApi(); try { n?.leave?.(); } catch { /* already gone */ } L.msg = null; if (L.isOpen) renderAll(); };
  const copyText = async (text, what) => {
    try { await navigator.clipboard.writeText(text); flash(`${what} copied: <b>${esc(text)}</b>`, 'ok'); play('ping', 1.5); } catch { try { window.prompt(`Copy the ${what.toLowerCase()}`, text); } catch { /* blocked */ } }
  };
  const startSolo = () => {
    const r = byFile(L.my); if (!r) { flash('Pick your hero first.', 'warn'); return; }
    try { deps.setLook?.(r.cls, r.file); } catch { /* combat not ready */ }
    const botFiles = getBotFiles(); botFiles.forEach((f, i) => { L.bots[i] = f; }); save();
    play('ping', 1.6); close();
    deps.onStart?.({ cls: r.cls, file: r.file, botFiles });
  };
  const startHost = () => {
    const n = netApi(), S = NS(); if (!n || !S || !S.host || S.phase !== 'lobby') return;
    const d = dupes();
    if (d.length) { const [a, b] = d[0]; flash(`Two seats share <b>${esc(label(a.file))}</b> (${esc(whoName(a))} & ${esc(whoName(b))}) — every hero can only be picked once.`, 'err'); return; }
    const r = byFile(L.my); if (!r) { flash('Pick your hero first.', 'warn'); return; }
    try { deps.setLook?.(r.cls, r.file); } catch { /* combat not ready */ }
    netPick(r.file);
    const botFiles = getBotFiles(); botFiles.forEach((f, i) => { L.bots[i] = f; }); save();
    play('ping', 1.6);
    if (typeof deps.onHostStart === 'function') deps.onHostStart({ cls: r.cls, file: r.file, botFiles }); else n.hostStart?.();
    renderAll();
  };
  const lateJoin = () => {
    const n = netApi(), S = NS(); if (!n || !S || S.phase !== 'lobby' || !S.running) return;
    netPick(L.my);
    try { n.send?.({ t: 'want', f: L.my, to: 'host' }); } catch { return; }
    S.phase = 'loading'; play('ping', 1.6); renderAll();
  };
  const cta = () => {
    if (L.mode === 'solo') return startSolo();
    if (!inRoom()) return L.mode === 'host' ? hostRoom() : joinRoom();
    if (amHost() && !NS().running) return startHost();
    return lateJoin();
  };
  const cancel = () => { close(); try { deps.onCancel?.(); } catch { /* ignore */ } };

  // a guest who joined with a hero an earlier player already holds yields to a free hero of the same class
  const resolveMine = () => {
    const S = NS(); if (!S || S.phase === 'off' || !L.my) return;
    const clash = humans().find((h) => h.file === L.my); if (!clash || !(clash.id < S.id)) return;
    const taken = new Set(humans().map((h) => h.file).filter(Boolean)); for (let i = 0; i < botCount(); i++) if (L.bots[i]) taken.add(L.bots[i]);
    const old = label(L.my), nf = autoPick(taken, byFile(L.my)?.cls); if (!nf) return;
    setMy(nf); L.focus = nf;
    flash(`<b>${esc(clash.name)}</b> already had <b>${esc(old)}</b> — you’re now <b>${esc(label(nf))}</b>. Pick any free hero.`, 'warn');
  };

  // ------------------------------------------------------------------ open rooms list (/api/rooms)
  const fetchRooms = async (force) => {
    if (L.roomsBusy || (!force && Date.now() - L.roomsAt < 3000)) return;
    L.roomsBusy = true; L.roomsAt = Date.now();
    try {
      const r = await fetch('/api/rooms', { cache: 'no-store' }); if (!r.ok) throw new Error('rooms ' + r.status);
      const d = await r.json(); L.rooms = Array.isArray(d) ? d.filter((x) => x && cleanCode(x.code).length === 4) : []; L.roomsErr = '';
    } catch { L.rooms = []; L.roomsErr = 'Room server unreachable — type a code to join directly.'; }
    L.roomsBusy = false; L.roomsAt = Date.now();
    if (L.isOpen) renderNet();
  };

  // ------------------------------------------------------------------ DOM
  let root = null, E = {};
  const build = () => {
    if (L.built) return; L.built = true;
    root = document.createElement('div'); root.className = 'lb';
    root.innerHTML = `<div class="lb-card" role="dialog" aria-modal="true" aria-label="New game">
      <header class="lb-head"><div class="lb-brand"><b>HERO ISLE</b><span>New Game</span></div><nav class="lb-tabs" role="tablist" aria-label="Play mode"></nav><button class="lb-x" data-act="cancel" aria-label="Close" title="Close (Esc)">✕</button></header>
      <section class="lb-net" aria-label="Multiplayer room" hidden></section>
      <section class="lb-squad" aria-label="Squad roster"></section>
      <div class="lb-body">
        <aside class="lb-col lb-setup" aria-label="Match setup"></aside>
        <main class="lb-col lb-mid"><div class="lb-gh"></div><div class="lb-grid" role="group" aria-label="Heroes"></div><div class="lb-detail"></div></main>
        <aside class="lb-col lb-right" aria-label="Hero preview">
          <div class="lb-show"><div class="lb-stage wait"><div class="ld">Summoning heroes…</div><div class="spin">DRAG TO SPIN</div></div>
            <div class="lb-reelbox"><div class="lb-reel-cv"><div class="lb-live"><i></i>ABILITY REEL</div></div><div class="lb-cap"></div><div class="lb-pips"><i></i><i></i><i></i><i></i></div></div></div>
          <div class="lb-abs"></div>
        </aside>
      </div>
      <footer class="lb-foot"><div class="lb-msg" role="status" aria-live="polite"></div><div class="lb-acts"></div></footer>
    </div>`;
    (ui || document.body).appendChild(root);
    const q = (s) => root.querySelector(s);
    E = { card: q('.lb-card'), tabs: q('.lb-tabs'), net: q('.lb-net'), squad: q('.lb-squad'), setup: q('.lb-setup'), gh: q('.lb-gh'), grid: q('.lb-grid'), detail: q('.lb-detail'), right: q('.lb-right'), stage: q('.lb-stage'), reel: q('.lb-reel-cv'), cap: q('.lb-cap'), pips: q('.lb-pips'), abs: q('.lb-abs'), msg: q('.lb-msg'), acts: q('.lb-acts') };

    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b || !root.contains(b)) return;
      const { act, k, b: kb, f, v } = b.dataset;
      if (b.disabled) return;
      switch (act) {
        case 'cancel': cancel(); break;
        case 'tab': setMode(v); break;
        case 'hero': pickHero(f); break;
        case 'rand': randomHero(); break;
        case 'slot': selectSlot(k); break;
        case 'clear': clearBot(k); break;
        case 'swap': swap(k, kb); break;
        case 'shuffle': shuffleBots(); break;
        case 'diff': if (b.getAttribute('aria-disabled') === 'true') { flash('The room host sets the difficulty.', 'info'); break; } applyDiff(v); play('ping', 1.1); renderAll(); break;
        case 'team': {
          if (b.getAttribute('aria-disabled') === 'true') { flash(guest() ? 'The room host sets the squad size.' : `${humans().length + 1} players are already in the room — the squad can’t be smaller.`, 'info'); break; }
          try { deps.setTeam?.(+v); } catch { /* combat not ready */ }
          play('ping', 1.1); normalize(); renderAll(); break;
        }
        case 'order': if (b.getAttribute('aria-disabled') === 'true') { flash('The room host gives the AI bots their orders.', 'info'); break; } try { deps.setAutonomyPreset?.(v); } catch { /* ignore */ } L.preset = v; play('ping', 1.1); renderAll(); break;
        case 'netmode': if (b.getAttribute('aria-disabled') === 'true') { flash('The room host picks the network mode.', 'info'); break; } applyNetMode(v); play('ping', 1.1); renderAll(); break;
        case 'host': hostRoom(); break;
        case 'join': joinRoom(k); break;
        case 'refresh': fetchRooms(true); break;
        case 'leave': leaveRoom(); break;
        case 'copy-code': copyText(NS()?.room || '', 'Room code'); break;
        case 'copy-link': copyText(roomLink(), 'Join link'); break;
        case 'beat': E.studio?.reel?.jump?.(+v); break;
        case 'cta': cta(); break;
        case 'retry': renderAll(); break;
      }
    });
    root.addEventListener('input', (e) => {
      const t = e.target;
      if (t.id === 'lb-name') setName(t.value);
      else if (t.id === 'lb-code') {
        const c = cleanCode(t.value); if (t.value !== c) t.value = c; L.code = c;
        const jb = root.querySelector('[data-act="join"]:not([data-k])'); if (jb) jb.disabled = c.length !== 4;
        renderFoot();
      }
    });
    // fx-net swallows keydown on inputs at window capture, so Enter-to-join rides the form's implicit submit instead
    root.addEventListener('submit', (e) => { e.preventDefault(); if (e.target.dataset.form === 'join') joinRoom(); });
    root.addEventListener('keydown', (e) => {
      const inInput = e.target?.tagName === 'INPUT';
      if (e.key === 'Escape') { e.stopPropagation(); if (inInput) e.target.blur(); else cancel(); return; }
      if (inInput) e.stopPropagation();
    });
    const hintAt = (el) => { const h = el?.closest?.('[data-hint]'), txt = h && root.contains(h) ? h.dataset.hint : ''; if (txt !== L.hint) { L.hint = txt; renderFoot(); } };
    root.addEventListener('pointerover', (e) => hintAt(e.target));
    root.addEventListener('pointerleave', () => hintAt(null));
    root.addEventListener('focusin', (e) => hintAt(e.target));
  };

  // re-render a section only when its markup changed, keeping keyboard focus and the caret in inputs
  const put = (el, html) => {
    if (!el || el._h === html) return;
    const a = document.activeElement, mine = a && el.contains(a);
    const key = mine ? a.id || [a.dataset.act, a.dataset.k, a.dataset.f, a.dataset.v].join('|') : '';
    const s0 = mine && a.id ? a.selectionStart : null, s1 = mine && a.id ? a.selectionEnd : null;
    el.innerHTML = html; el._h = html;
    if (!key) return;
    const n = a.id ? el.querySelector('#' + a.id) : [...el.querySelectorAll('[data-act]')].find((x) => [x.dataset.act, x.dataset.k, x.dataset.f, x.dataset.v].join('|') === key);
    if (n) { n.focus({ preventScroll: true }); if (s0 != null) { try { n.setSelectionRange(s0, s1); } catch { /* not a text input */ } } }
  };

  const renderTabs = () => {
    const live = inRoom() ? (amHost() ? 'host' : 'join') : '';
    put(E.tabs, TABS.map(([id, e, b, s]) => `<button class="lb-tab ${L.mode === id ? 'on' : ''}" role="tab" aria-selected="${L.mode === id}" data-act="tab" data-v="${id}"><span class="e">${e}</span><span><b>${b}</b><small>${s}</small></span>${live === id ? '<i class="live" title="Connected"></i>' : ''}</button>`).join(''));
  };

  const netSeg = (dis) => {
    const S = NS(), cur = inRoom() ? (S?.netMode || L.netPref) : L.netPref;
    return `<div class="lb-fld"><span class="lb-lab">Network</span><div class="lb-seg" role="radiogroup" aria-label="Network mode">${NET_MODES.map(([id, b, s]) => `<button role="radio" aria-checked="${cur === id}" class="${cur === id ? 'on' : ''}" data-act="netmode" data-v="${id}"${dis ? ' aria-disabled="true"' : ''} data-hint="${id === 'lan' ? 'LAN · 120 Hz: lowest latency for players on the same Wi-Fi / network.' : 'Internet · 30 Hz: bandwidth-friendly updates for friends playing over the web.'}"><span>${b}</span><small>${s}</small></button>`).join('')}</div></div>`;
  };
  const peopleHtml = () => {
    const S = NS(); if (!S) return '';
    const ps = S.players || [];
    return `<div class="lb-people"><span class="lb-lab">Players ${ps.length}/8 · ${Number(S.ping) ? S.ping + ' ms' : '… ms'}${S.dedicated ? ' · dedicated server' : ''}</span><div>${ps.map((p) => { const f = S.picks?.[p.id]; return `<span class="lb-pp ${p.id === S.id ? 'me' : ''} ${p.away ? 'away' : ''}" title="${esc(p.name)}${f && byFile(f) ? ' · ' + esc(label(f)) : ''}">${f && byFile(f) ? heroIconSvg(f, 18) : '<i style="width:18px"></i>'}<span>${p.id === S.hostId ? '👑 ' : ''}${esc(p.name)}${p.id === S.id ? ' (you)' : ''}${p.away ? ' · away' : ''}</span></span>`; }).join('')}</div></div>`;
  };
  const roomsHtml = () => {
    const list = L.rooms.length ? L.rooms.map((r) => {
      const code = cleanCode(r.code), full = (+r.players || 0) >= (+r.max || 8), lan = (r.netMode || 'lan') === 'lan';
      return `<div class="lb-room"><b>${esc(code)}</b><div><span>${esc(r.hostName || 'Leader')}</span><small>${+r.players || 0}/${+r.max || 8} · ${r.running ? '⚔️ in game' : '🟢 lobby'} · ${lan ? '⚡ LAN 120Hz' : '🌐 NET 30Hz'}</small></div><button class="lb-btn ${full ? '' : 'go'}" data-act="join" data-k="${esc(code)}" ${full ? 'disabled title="Room is full"' : `title="Join room ${esc(code)}"`}>${full ? 'Full' : 'Join'}</button></div>`;
    }).join('') : `<span class="lb-empty">${L.roomsErr ? `<span class="lb-err">${esc(L.roomsErr)}</span>` : L.roomsBusy && !L.roomsAt ? 'Looking for rooms…' : 'No open rooms yet — ask a friend to host, or host your own.'}</span>`;
    return `<div class="lb-rooms"><div class="lb-row"><span class="lb-lab">Open rooms ${L.rooms.length ? '· ' + L.rooms.length : ''}</span><button class="lb-btn lb-ref" data-act="refresh" title="Refresh room list">⟳ Refresh</button></div><div class="lb-rl">${list}</div></div>`;
  };
  const renderNet = () => {
    if (L.mode === 'solo') { E.net.hidden = true; put(E.net, ''); return; }
    E.net.hidden = false;
    const n = netApi(), S = n?.state;
    if (!n || !S) {
      put(E.net, `<p class="lb-note"><b>Online play is warming up.</b> Rooms need the Hero Isle server running (<code>start-lan.bat</code> / <code>npm start</code>). You can still play solo with bots.</p><button class="lb-btn" data-act="retry">⟳ Check again</button>`);
      return;
    }
    const err = S.msg && !inRoom() ? `<span class="lb-err">${esc(S.msg)}</span>` : '';
    const nameF = `<div class="lb-fld"><label class="lb-lab" for="lb-name">Your name</label><input id="lb-name" class="lb-in" maxlength="14" autocomplete="off" spellcheck="false" value="${esc(L.name || S.name || '')}" placeholder="Hero"></div>`;
    if (!inRoom()) {
      if (L.mode === 'host') {
        put(E.net, `${netSeg(false)}${nameF}<button class="lb-btn go lb-cta" data-act="host" ${S.busy ? 'disabled' : ''}>${S.busy ? '⏳ Opening…' : '🏠 Open Room'}</button><p class="lb-note">${err || 'You get a 4-letter code to share. Friends pick their own heroes; open seats are filled by your AI bots.'}</p>`);
      } else {
        put(E.net, `${nameF}<div class="lb-fld"><label class="lb-lab" for="lb-code">Room code</label><form class="lb-row" data-form="join"><input id="lb-code" class="lb-in code" maxlength="4" placeholder="ABCD" autocomplete="off" spellcheck="false" autocapitalize="characters" value="${esc(L.code)}"><button type="button" class="lb-btn go" data-act="join" ${S.busy || L.code.length !== 4 ? 'disabled' : ''}>${S.busy ? '⏳' : 'Join'}</button></form></div>${err ? `<p class="lb-note">${err}</p>` : ''}${roomsHtml()}`);
      }
      return;
    }
    const host = amHost(), status = S.reconnecting ? '<span class="lb-err">Reconnecting · seat held…</span>' : '';
    put(E.net, `<div class="lb-code"><span class="lb-lab">Room code</span><b>${esc(S.room)}</b></div><div class="lb-copy"><button class="lb-btn" data-act="copy-code">⧉ Copy Code</button><button class="lb-btn" data-act="copy-link">🔗 Copy Join Link</button></div>${netSeg(!host)}${peopleHtml()}${status}<button class="lb-btn red" data-act="leave">🚪 Leave</button>`);
  };

  const renderSquad = () => {
    const ss = slots(), act = activeSlot(ss), d = new Set(dupes().flatMap(([a, b]) => [a.key, b.key]));
    const n = botCount(), team = guest() ? ss.length : teamN();
    const sq = SQUADS.find(([k]) => k === team)?.[1] || 'Squad';
    const chip = (s) => {
      const r = byFile(s.file), act_ = s === act, auto = s.kind === 'bot' && !s.file;
      const line2 = s.kind === 'ai' ? 'Host’s bots fill seats' : r ? r.label : auto ? '🎲 Auto pick' : 'Choosing…';
      const ico = r ? heroIconSvg(r, 30) : '<span class="dice">🎲</span>';
      const tip = s.kind === 'you' ? 'Your hero — click to pick for yourself' : s.kind === 'human' ? `${s.name} picks their own hero (locked)` : s.kind === 'bot' ? `${s.name}: click to pick its hero${r ? ' (now ' + r.label + ')' : ''}` : 'AI fills empty seats';
      return `<div class="lb-slot k-${s.kind} ${act_ ? 'act' : ''} ${auto ? 'auto' : ''} ${d.has(s.key) ? 'dup' : ''}" style="${r ? `--c:${r.color}` : ''}">
        <button class="lb-slot-main" data-act="slot" data-k="${s.key}" title="${esc(tip)}" aria-pressed="${act_}">${ico}<span class="lb-slot-tx"><b>${esc(s.tag)}${s.away ? ' · away' : ''}</b><span>${esc(line2)}</span></span></button>
        ${s.kind === 'bot' && s.file ? `<button class="lb-slot-x" data-act="clear" data-k="${s.key}" title="Clear ${esc(s.name)}’s hero (auto-pick at deploy)" aria-label="Clear ${esc(s.name)}’s hero">✕</button>` : ''}
        ${act_ && ss.length > 1 ? '<i class="pk">PICKING</i>' : ''}${d.has(s.key) ? '<i class="pk" style="--hl:#ff6a5a;right:auto;left:8px">DUPLICATE</i>' : ''}</div>`;
    };
    put(E.squad, `<div class="lb-sq-lab"><span class="lb-lab">Squad</span><b>${team}×</b><em>${esc(sq)}${n ? ` · ${n} bot${n > 1 ? 's' : ''}` : ''}</em></div>
      <div class="lb-slots" style="--n:${Math.max(ss.length, 4)}">${ss.map(chip).join('')}</div>
      <button class="lb-btn lb-shuf" data-act="shuffle" ${n ? '' : 'disabled'} title="${n ? 'Give every bot a random unique hero' : 'No bots in this squad'}">🎲 Shuffle Bots</button>`);
  };

  const currentPreset = () => {
    const s = st8(); if (ORDERS.some((o) => o.id === s.presetId)) return s.presetId;
    if (L.preset) return L.preset;
    const a = s.autonomy; if (!a) return 'full';
    return a.build && a.hunt ? 'full' : a.build ? 'guard' : a.harvest ? 'harvest' : 'follow';
  };
  const renderSetup = () => {
    const S = NS(), g = guest(), dl = DIFF_LIST.filter((d) => DIFF_IDS.includes(d.id)), diffs = dl.length ? dl : DIFF_LIST;
    const dcur = g ? S?.diff || 'standard' : st8().diff, dsel = diffs.find((d) => d.id === dcur);
    const humansN = humans().length + 1, team = teamN(), n = botCount(), preset = currentPreset(), ord = ORDERS.find((o) => o.id === preset);
    const dTip = (d) => `${d.ico} ${d.label} — ${d.tip}${d.hp ? ` · foes HP ×${(+d.hp).toFixed(2)} · DMG ×${(+d.dmg).toFixed(2)}` : ''}`;
    put(E.setup, `<div class="lb-sec"><h4>Difficulty ${g ? '<em>host’s choice</em>' : ''}</h4><div class="lb-pills" style="grid-template-columns:repeat(${diffs.length},1fr)" role="radiogroup" aria-label="Difficulty">${diffs.map((d) => `<button class="lb-pill ${dcur === d.id ? 'on' : ''}" role="radio" aria-checked="${dcur === d.id}" data-act="diff" data-v="${d.id}" title="${esc(d.tip)}" data-hint="${esc(dTip(d))}"${g ? ' aria-disabled="true"' : ''}><span>${d.ico} ${esc(d.label)}</span></button>`).join('')}</div><p class="lb-tip">${dsel ? esc(dsel.tip) + (dsel.hp ? ` · foes HP ×${(+dsel.hp).toFixed(2)}, DMG ×${(+dsel.dmg).toFixed(2)}` : '') : ''}</p></div>
      <div class="lb-sec"><h4>Squad Size ${inRoom() && !g ? `<em>${humansN} human${humansN > 1 ? 's' : ''}</em>` : g ? '<em>host’s choice</em>' : ''}</h4><div class="lb-pills" style="grid-template-columns:repeat(5,1fr)" role="radiogroup" aria-label="Squad size">${SQUADS.map(([k, l]) => { const dis = g || k < humansN; return `<button class="lb-pill ${!g && team === k ? 'on' : ''}" role="radio" aria-checked="${!g && team === k}" data-act="team" data-v="${k}" title="${l} (${k}×)" data-hint="${esc(`${l} · ${k} hero${k > 1 ? 'es' : ''}: you${k > 1 ? ` + ${k - 1} teammate${k > 2 ? 's' : ''} (humans first, AI bots fill the rest)` : ' alone'}`)}"${dis ? ' aria-disabled="true"' : ''}><span>${k}×</span><small>${l}</small></button>`; }).join('')}</div></div>
      <div class="lb-sec"><h4>AI Bot Orders <em>${g ? 'host’s choice' : n ? `${n} bot${n > 1 ? 's' : ''}` : 'no bots'}</em></h4><div class="lb-orders" role="radiogroup" aria-label="AI bot orders">${ORDERS.map((o) => `<button class="lb-ord ${preset === o.id ? 'on' : ''} ${n ? '' : 'dim'}" role="radio" aria-checked="${preset === o.id}" data-act="order" data-v="${o.id}" title="${esc(o.tip)}" data-hint="${esc(`${o.ico} ${o.name}: ${o.tip}`)}"${g ? ' aria-disabled="true"' : ''}><b><span>${o.ico}</span>${o.name}</b><span>${o.sub}</span></button>`).join('')}</div><p class="lb-tip">${n || g ? esc(ord?.tip || '') : 'Solo run — pick Duo or bigger to bring AI bot heroes.'}</p></div>`);
  };

  const tileHtml = (r, ss, act) => {
    const owner = ss.find((s) => s.file === r.file && s.kind !== 'ai'), mine = owner === act, other = owner && !mine ? owner : null;
    const kind = other ? (other.kind === 'human' ? 'human' : other.kind) : '';
    const badge = other ? (other.kind === 'you' ? 'YOU' : other.kind === 'bot' ? other.tag : `🔒 ${other.tag}`) : mine && act.kind !== 'you' ? act.tag : '';
    const hint = other ? (other.kind === 'human' ? `🔒 ${r.label} is locked by ${other.name} (human player).` : other.kind === 'you' ? `${r.label} is your hero — click to trade it with ${act.name}.` : `${r.label} is taken by ${other.name} — click for Swap / Change / Clear options.`) : mine ? `${r.label} · ${act.kind === 'you' ? 'your hero' : act.name + '’s hero'}` : `${r.label} · ${r.title} — ${r.tag}`;
    const aria = `${r.label}${other ? `, taken by ${other.kind === 'you' ? 'you' : other.name}` : mine ? ', selected' : ''}`;
    const cls = ['lb-tile', mine ? 'mine' : '', other ? 'taken' : '', L.focus === r.file ? 'focus' : '', E.studio?.ready?.(r.file) ? '' : 'wait'].join(' ');
    return `<button class="${cls}" data-act="hero" data-f="${esc(r.file)}" style="--c:${r.color}" aria-pressed="${mine}" aria-disabled="${!!other}" aria-label="${esc(aria)}" data-hint="${esc(hint)}">
      <span class="lb-por"><img alt="" data-por="${esc(r.file)}"><span class="ico">${heroIconSvg(r, 22)}</span></span><b>${esc(r.label)}</b>${badge ? `<i class="lb-badge k-${other ? kind : act.kind}">${esc(badge)}</i>` : ''}</button>`;
  };
  const renderGrid = () => {
    const ss = slots(), act = activeSlot(ss), counts = CLASSES.map((c) => ROSTER.filter((r) => r.cls === c).length);
    const cols = Math.max((counts[0] || 0) + (counts[1] || 0), (counts[2] || 0) + 1, 1);
    const grp = (c) => { const [ico, nm, sub, gc] = GROUPS[c] || ['◆', c, '', '#9fd8ff'], list = ROSTER.filter((r) => r.cls === c); return `<div class="lb-grp" style="grid-column:span ${list.length};--gc:${gc};--k:${list.length}"><h5>${ico} ${nm} <em>/ ${sub}</em></h5><div class="lb-tiles">${list.map((r) => tileHtml(r, ss, act)).join('')}</div></div>`; };
    const rand = `<div class="lb-grp" style="grid-column:span 1;--gc:#ffd34d;--k:1"><h5>🎲 <em>Any</em></h5><div class="lb-tiles"><button class="lb-tile rand" data-act="rand" style="--c:#ffd34d" aria-label="Random free hero" data-hint="🎲 Give ${act.kind === 'you' ? 'yourself' : esc(act.name)} a random free hero."><span class="lb-por">🎲</span><b>Random</b></button></div></div>`;
    put(E.grid, CLASSES.map(grp).join('') + rand);
    E.grid.style.setProperty('--cols', cols);
    const r = byFile(act.file), hl = act.kind === 'bot' ? '#67d8ff' : '#ffd34d';
    put(E.gh, `<span class="lb-lab">Picking for</span><span class="lb-who" style="--hl:${hl}">${r ? heroIconSvg(r, 22) : '<span style="width:22px;text-align:center">🎲</span>'}${esc(act.kind === 'you' ? 'YOU' : act.tag)}</span><span class="s">${act.kind === 'you' ? 'Every hero joins the squad once — taken heroes are locked.' : `Choose ${esc(act.name)}’s hero · it’s released the moment you pick another.`}</span>${act.kind !== 'you' ? '<button class="lb-btn" data-act="slot" data-k="you">↩ Back to my hero</button>' : ''}`);
    fillPortraits();
  };

  const abMeta = (r, a, idx) => {
    if (typeof deps.abMeta === 'function') { try { return deps.abMeta(r, a, idx) || ''; } catch { /* fall back */ } }
    const cd = Number(a.cd), rng = Number(a.range);
    return [Number.isFinite(cd) && cd > 0 ? (idx === 0 ? `${+cd.toFixed(2)}s` : `${+cd.toFixed(1)}s CD`) : '', Number.isFinite(rng) && rng > 0 ? `${rng}u` : ''].filter(Boolean).join(' · ');
  };
  const rowsOf = (r) => { try { return abRows?.(r) || []; } catch { return []; } };
  const renderDetail = () => {
    const r = byFile(L.focus) || byFile(L.my) || ROSTER[0]; if (!r) return;
    const ss = slots(), act = activeSlot(ss), owner = ss.find((s) => s.file === r.file && s.kind !== 'ai' && s !== act);
    const g = GROUPS[r.cls] || ['', r.cls, ''];
    const takenTag = owner ? `<span class="lb-taken k-${owner.kind}">${owner.kind === 'you' ? 'YOUR HERO' : owner.kind === 'human' ? '🔒 ' + esc(owner.name) : 'TAKEN · ' + esc(owner.tag)}</span>` : '';
    const st = (r.stats || []).slice(0, 4);
    [E.detail, E.right, E.stage, E.reel].forEach((el) => el.style.setProperty('--c', r.color));
    put(E.detail, `<div class="lb-dh">${heroIconSvg(r, 42)}<div><small>${esc(r.cls)} · ${esc(g[1])}${r.peak ? `<span class="lb-peak">${esc(r.peak)}</span>` : ''}</small><h3>${esc(r.label)}<em>${esc(r.title || '')}</em></h3><p>${esc(r.tag || '')}</p></div>${takenTag}</div>
      <div class="lb-stats">${STATS.map((n, i) => `<div class="lb-st" title="${n} ${st[i] || 0}/5"><small><span>${n}</span><span>${st[i] || 0}/5</span></small><i>${[1, 2, 3, 4, 5].map((k) => `<u class="${k <= (st[i] || 0) ? 'f' : ''}"></u>`).join('')}</i></div>`).join('')}</div>
      ${r.passive ? `<div class="lb-pass">${svg ? svg(r.passive.icon, r.color) : ''}<div><b>${esc(r.passive.name)} <em>· passive</em></b><span>${esc(r.passive.desc)}</span></div></div>` : ''}`);
    const rows = rowsOf(r);
    put(E.abs, rows.map((a, i) => `<button class="lb-ab ${i === L.beat ? 'hot' : ''}" data-act="beat" data-v="${i}" style="--c:${a.color || r.color}" title="Play ${esc(a.name)} in the ability reel">${svg ? svg(a.icon, a.color || r.color) : ''}<span><b><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.name)}</span><em>${esc(a.key || (i ? 'QER'[i - 1] : 'AUTO'))}</em><u>${esc(abMeta(r, a, i))}</u></b><span class="d">${esc(a.desc || '')}</span></span></button>`).join(''));
    syncStudio();
  };

  const renderFoot = () => {
    if (!E.msg) return;
    const S = NS(), ss = slots(), act = activeSlot(ss), r = byFile(L.my);
    let tone = 'info', html, acts = [];
    if (L.hint) { tone = 'hint'; html = esc(L.hint); } else if (L.msg) { tone = L.msg.tone; html = L.msg.html; acts = L.msg.acts || []; } else if (inRoom()) {
      html = S.phase === 'loading' ? '🏝️ Building the island… everyone is loading in.' : S.running ? 'A run is in progress — jump in whenever you’re ready.' : amHost() ? `Room <b>${esc(S.room)}</b> · share the code, then start when your squad is set. Heroes picked by anyone are locked for everyone else.` : `Room <b>${esc(S.room)}</b> · pick a free hero — the host starts the run.`;
    } else if (L.mode === 'host') html = 'Open a room, share the code — friends join from their <b>🔗 Join Room</b> tab.';
    else if (L.mode === 'join') html = 'Type the 4-letter code or click <b>Join</b> on an open room.';
    else html = act.kind === 'you' ? 'Pick your hero — each hero can be in the squad only once. Click a bot slot above to choose its hero.' : `Picking for <b>${esc(act.name)}</b> — choose any free hero, or ✕ to let it auto-pick.`;
    put(E.msg, `<span class="t">${html}</span>${acts.map(actBtn).join('')}`);
    E.msg.className = 'lb-msg ' + tone;

    let label_ = '', dis = false, cls = 'go';
    const team = teamN(), sq = SQUADS.find(([k]) => k === team)?.[1] || 'Squad';
    if (L.mode === 'solo') { label_ = r ? `⚔️ Deploy ${r.label} · ${team > 1 ? `${sq} ${team}×` : 'Solo'}` : 'Pick a hero'; dis = !r; if (r) cls = 'hero'; }
    else if (!netApi()?.state) { label_ = 'Online unavailable'; dis = true; }
    else if (!inRoom()) { if (L.mode === 'host') { label_ = S?.busy ? '⏳ Opening…' : '🏠 Open Room'; dis = !!S?.busy; } else { label_ = S?.busy ? '⏳ Joining…' : L.code.length === 4 ? `🔗 Join ${L.code}` : '🔗 Join Room'; dis = !!S?.busy || L.code.length !== 4; } }
    else if (S.phase === 'loading') { label_ = '⏳ Building the island…'; dis = true; }
    else if (S.running) { label_ = '⚔️ Join the fight'; dis = S.phase !== 'lobby'; }
    else if (amHost()) { const hn = humans().length + 1, bn = botCount(); label_ = `▶ Start Run · ${hn} player${hn > 1 ? 's' : ''}${bn ? ` + ${bn} bot${bn > 1 ? 's' : ''}` : ''}`; dis = dupes().length > 0 || !r; }
    else { label_ = '⏳ Waiting for host…'; dis = true; cls = ''; }
    put(E.acts, `<button class="lb-btn" data-act="cancel">Not yet</button><button class="lb-btn lb-cta ${cls}" data-act="cta" ${dis ? 'disabled' : ''} style="${cls === 'hero' && r ? `--c:${r.color}` : ''}">${esc(label_)}</button>`);
  };

  const renderAll = () => {
    if (!L.isOpen) return;
    normalize();
    renderTabs(); renderNet(); renderSquad(); renderSetup(); renderGrid(); renderDetail(); renderFoot();
  };

  // ------------------------------------------------------------------ studio (shared turntable + ability reel; never a second renderer)
  const onBeat = (i) => {
    L.beat = i;
    const r = byFile(L.focus) || byFile(L.my), a = r ? rowsOf(r)[i] : null; if (!a || !E.cap) return;
    E.cap.innerHTML = `<span class="k" style="--kc:${i ? a.color || r.color : r.color}">${esc(a.key || (i ? 'QER'[i - 1] : 'AUTO'))}</span><b>${esc(a.name)}</b>`;
    E.abs.querySelectorAll('.lb-ab').forEach((d, j) => d.classList.toggle('hot', j === i));
    E.pips.querySelectorAll('i').forEach((p, j) => p.classList.toggle('on', j <= i));
  };
  const attachStudio = () => {
    let s = E.studio;
    if (!s) { try { s = getStudio?.() || null; } catch { s = null; } E.studio = s; }
    if (!s) { E.stage.querySelector('.ld').textContent = '3D preview unavailable'; return; }
    try { s.prep?.(); } catch { /* assets still loading */ }
    if (s.canvas && s.canvas.parentNode !== E.stage) E.stage.prepend(s.canvas);
    if (s.reel?.canvas && s.reel.canvas.parentNode !== E.reel) E.reel.prepend(s.reel.canvas);
    if (s.reel) s.reel.onBeat = onBeat;
    try { s.start?.(); } catch { /* ignore */ }
    L.shown = null; L.readyN = -1; syncStudio();
  };
  const fillPortraits = () => {
    const s = E.studio; if (!s || !root) return;
    root.querySelectorAll('img[data-por]').forEach((img) => {
      const f = img.dataset.por; if (img.getAttribute('src') || !s.ready?.(f)) return;
      const u = s.url?.(f); if (u) { img.src = u; img.closest('.lb-tile')?.classList.remove('wait'); }
    });
  };
  const syncStudio = () => {
    const s = E.studio; if (!s || !L.isOpen) return;
    let n = 0; for (const r of ROSTER) if (s.ready?.(r.file)) n++;
    // the studio has a single onReady slot owned by fx-combat, so poll: a new portrait may also mean the old picker re-showed its hero
    if (n !== L.readyN) { L.readyN = n; fillPortraits(); L.shown = null; }
    const f = L.focus || L.my, ok = !!(f && s.ready?.(f));
    if (ok && L.shown !== f) { s.show(f); L.shown = f; }
    E.stage.classList.toggle('wait', !ok);
    if (!ok) E.stage.querySelector('.ld').textContent = n ? `Summoning ${label(f)}…` : 'Summoning heroes…';
  };

  // ------------------------------------------------------------------ live sync with the room (polled; fx-net can also call syncNet())
  const netSig = () => {
    const S = NS(); if (!S) return 'none';
    return JSON.stringify([S.phase, S.room, S.id, S.host, S.hostId, !!S.busy, S.msg || '', S.netMode, S.diff, !!S.running, !!S.dedicated, !!S.reconnecting, (S.players || []).map((p) => [p.id, p.name, !!p.away]), S.picks || {}, [...L.seen.entries()].filter(([, t]) => Date.now() - t < JOIN_GRACE_MS + 600).length]);
  };
  const tick = (force) => {
    if (!L.isOpen) return;
    const S = NS(), ph = S?.phase || 'off';
    if (ph === 'run' && L.lastPhase !== 'run') { L.lastPhase = ph; close(); return; }
    L.lastPhase = ph;
    if (ph !== 'off') {
      L.mode = S.host ? 'host' : 'join';
      // a freshly opened room takes the host's chosen network mode and difficulty
      if (S.host && ph === 'lobby' && L.applied !== S.room) {
        L.applied = S.room;
        if (S.netMode !== L.netPref) applyNetMode(L.netPref);
        const d = st8().diff; if (d && S.diff !== d) applyDiff(d);
        netPick(L.my);
      }
      const ids = new Set((S.players || []).map((p) => p.id)); for (const id of L.seen.keys()) if (!ids.has(id)) L.seen.delete(id);
    } else { L.applied = ''; L.seen.clear(); }
    if (L.msg && !L.msg.acts?.length && Date.now() - L.msg.t > 9000) { L.msg = null; renderFoot(); }
    const sig = netSig();
    if (force || sig !== L.sig) { L.sig = sig; resolveMine(); renderAll(); } else if (L.mode !== 'solo') { renderNet(); renderFoot(); }
    if (L.mode === 'join' && ph === 'off') fetchRooms(false);
    syncStudio();
  };

  // ------------------------------------------------------------------ public API
  const open = (opts = {}) => {
    build();
    const S = NS(), qs = (() => { try { return cleanCode(new URLSearchParams(location.search).get('join')); } catch { return ''; } })();
    if (!L.isOpen) {
      const s = st8();
      const roomPick = S && S.phase !== 'off' ? S.picks?.[S.id] || S.pick : null;
      L.my = byFile(roomPick) ? roomPick : byFile(L.my) ? L.my : byFile(s.look?.Knight) ? s.look.Knight : ROSTER[0].file;
      if (!L.name) L.name = S?.name || '';
      L.mode = S && S.phase !== 'off' ? (S.host ? 'host' : 'join') : qs ? 'join' : L.mode || 'solo';
      L.code = qs || L.code; L.active = 0; L.focus = L.my; L.msg = null; L.hint = ''; L.sig = ''; L.lastPhase = S?.phase || 'off'; L.beat = 0;
      L.prevBots = botCount();
    }
    if (opts.mode && TABS.some(([id]) => id === opts.mode) && !(S && S.phase !== 'off')) L.mode = opts.mode;
    if (opts.code) { L.code = cleanCode(opts.code); if (!(S && S.phase !== 'off')) L.mode = 'join'; }
    const wasOpen = L.isOpen; L.isOpen = true; root.classList.add('on');
    if (!wasOpen) { attachStudio(); clearInterval(L.timer); L.timer = setInterval(() => tick(false), 500); }
    tick(true);
    if (L.mode === 'join' && !inRoom()) fetchRooms(true);
    if (opts.code && opts.autoJoin && !inRoom()) joinRoom(opts.code);
    if (!wasOpen) setTimeout(() => { if (L.isOpen && !root.contains(document.activeElement)) root.querySelector('.lb-cta:not([disabled])')?.focus({ preventScroll: true }); }, 60);
  };
  const close = () => {
    if (!L.isOpen) return;
    L.isOpen = false; clearInterval(L.timer); L.timer = 0; L.hint = '';
    root?.classList.remove('on');
    try { E.studio?.stop?.(); } catch { /* ignore */ }
    if (E.studio?.reel && E.studio.reel.onBeat === onBeat) E.studio.reel.onBeat = () => {};
  };
  const syncNet = () => { if (L.isOpen) tick(true); };

  return { open, close, isOpen: () => L.isOpen, getBotFiles, syncNet };
};
