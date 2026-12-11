// Settings overlay: one near-full-screen panel for every player option. The ⚙ gear, the home menu's Settings tab and the O key all open
// this same panel, so there is one copy of every control. Built once, then only toggled and repainted. Everything applies instantly and
// is saved where it always was (localStorage keys, plus the account's gfx2 pref). Arrows / wheel / Enter come from fx-menu-nav.
import { S, GFX_PRESETS, getQuality, getTier, setQuality, sfx, audioCtx } from './fx-core.js';
import { bgm } from './fx-bgm.js';
import { autonomy, AUTONOMY_PRESETS, saveAutonomy, setAutonomyPreset, BOT_SKILLS, getBotSkillId, setBotSkill } from './fx-ai.js';
import { registerMenu, springAnimate, focusMenu } from './fx-menu-nav.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

// ------------------------------------------------------------------ effects volume: scales the synth + sample master bus (fx-core makes it at 0.5)
const SFXV_KEY = 'hi-sfx-vol', SFX_BASE = 0.5;
let sfxVol = (() => { const v = parseFloat(store.get(SFXV_KEY)); return Number.isFinite(v) ? clamp01(v) : 1; })();
const applySfxVol = () => { try { const { master } = audioCtx(); master.gain.value = SFX_BASE * Math.pow(sfxVol, 1.35); } catch { /* no audio */ } };
if (sfxVol !== 1) {
  // the audio context may only start inside a user gesture
  const once = () => { removeEventListener('pointerdown', once, true); removeEventListener('keydown', once, true); applySfxVol(); };
  addEventListener('pointerdown', once, true); addEventListener('keydown', once, true);
}

// ------------------------------------------------------------------ plain-language copy
const GFX_PLAIN = {
  auto: 'Best look that stays smooth', ultra: 'Sharpest, for strong PCs', high: 'Crisp on gaming PCs',
  balanced: 'Good looks, steady 60+ fps', perf: 'Lighter, for older PCs', low: 'Laptops and battery saving',
};
const SKILL_PLAIN = { rookie: ['🌱', 'Relaxed, slower reactions'], tactical: ['🧠', 'Smart and steady'], veteran: ['🎯', 'Quick dodges, sharp aim'], pro: ['⚡', 'Near-perfect reflexes'] };
const PRESET_PLAIN = {
  full: ['🌟', 'Gather, build, scout: everything'], guard: ['🏰', 'Stay home and build it up'], nobuild: ['🚫', 'Everything except building'],
  harvest: ['🪓', 'Only gather resources'], follow: ['🤝', 'Stay by your side'], combat: ['⚔️', 'Just fight, no chores'],
};
const FLAGS = [
  ['harvest', '🪓', 'Gather', 'Gather resources and deliver them home'],
  ['build', '🏰', 'Build', 'Build walls, towers and upgrades'],
  ['helpers', '🤖', 'Helpers', 'Buy and manage helper bots'],
  ['craft', '⚗️', 'Craft', 'Craft and use workshop items'],
  ['hunt', '🧭', 'Scout', 'Scout the fog, chests, camps and the Boss'],
];
const KEYMAP = [
  ['Move & fight', [[['W', 'A', 'S', 'D'], 'Walk (arrows work too)'], [['Click'], 'Walk to a spot'], [['Q', 'E', 'R'], 'Abilities (or 1 2 3)'], [['Tab'], 'Next target'], [['T'], 'Auto-cast on / off'], [['K'], 'Hold to get unstuck']]],
  ['Island & base', [[['F'], 'Gather / use'], [['G'], 'Drop what you carry'], [['B'], 'Build'], [['H', 'U', 'X'], 'Repair · upgrade · remove'], [['V'], 'Workshop'], [['6', '–', '0'], 'Use crafted items']]],
  ['Squad & map', [[['F1', '–', 'F5'], 'Squad orders'], [['C'], 'Bot order wheel'], [['Y'], 'Call bots back'], [['P'], 'Hero perks'], [['M'], 'Map: near · island · off'], [['Z'], 'Hold for battle status']]],
  ['Menus', [[['O'], 'Settings'], [['Esc'], 'Close / back'], [['Enter'], 'Chat (online)'], [['F9'], 'Host tuning']]],
];
const SECTIONS = [
  { id: 'gfx', ico: '🎨', name: 'Graphics', sub: 'Pick a look. Changes apply right away.', tip: 'Not sure? Auto lowers the quality by itself if the game slows down.' },
  { id: 'snd', ico: '🔊', name: 'Sound', sub: 'Effects and music, each with its own volume.', tip: 'Drag a bar, or use − and + for small steps.' },
  { id: 'keys', ico: '🎮', name: 'Controls', sub: 'Every key at a glance.', tip: 'Press O any time to open this menu.' },
  { id: 'squad', ico: '🤖', name: 'Squad', sub: 'How your bot teammates play.', tip: 'Give quick orders in a match with F1 to F5.' },
  { id: 'match', ico: '🌐', name: 'Match', sub: 'Your room and live tuning.', tip: 'Friends join with the 4-letter room code.' },
  { id: 'help', ico: '🛟', name: 'Help', sub: 'Check your setup or report a problem.', tip: 'Something odd? Copy a report and send it to the team.' },
];

const GOLD = '#ffd34d';
const CSS = `
.so-wrap{position:absolute;inset:0;z-index:120;display:none;place-items:center;pointer-events:auto;font-family:system-ui,'Segoe UI',sans-serif;color:#e9f0ff}
.so-wrap.on{display:grid}
.so-dim{position:absolute;inset:0;background:radial-gradient(ellipse 80% 75% at 50% 48%,rgba(6,10,20,.5) 0%,rgba(4,7,14,.8) 62%,rgba(2,4,9,.93) 100%);transition:opacity .18s}
.so-card{position:relative;zoom:var(--ui,1);width:min(1100px,calc(92vw / var(--ui,1)));height:min(720px,calc(88vh / var(--ui,1)));display:grid;grid-template-columns:232px 1fr;
  border-radius:24px;overflow:hidden;background:linear-gradient(165deg,rgba(20,30,50,.98) 0%,rgba(11,17,30,.98) 55%,rgba(8,12,22,.98) 100%);
  border:1px solid rgba(159,216,255,.2);box-shadow:0 30px 90px rgba(0,0,0,.62),inset 0 1px 0 rgba(255,255,255,.06);transition:opacity .18s}
.so-wrap.peek .so-dim,.so-wrap.peek .so-card{opacity:0}
.so-peek{position:absolute;left:50%;bottom:28px;transform:translateX(-50%);zoom:var(--ui,1);padding:10px 20px;border-radius:999px;background:rgba(10,16,28,.9);border:1.5px solid rgba(255,211,77,.55);font:800 15px system-ui,sans-serif;color:#ffd34d;opacity:0;pointer-events:none;transition:opacity .18s;white-space:nowrap}
.so-wrap.peek .so-peek{opacity:1}
.so-wrap button{font-family:inherit;color:inherit;cursor:pointer}
.so-wrap button:focus{outline:none}
.so-rail{position:relative;display:flex;flex-direction:column;gap:6px;padding:22px 14px 16px;background:linear-gradient(180deg,rgba(255,255,255,.035),rgba(255,255,255,.01));border-right:1px solid rgba(159,216,255,.1)}
.so-brand{display:flex;align-items:center;gap:10px;padding:0 10px 16px;font:900 21px/1 system-ui,sans-serif;letter-spacing:.02em}
.so-brand i{font-style:normal;color:${GOLD}}
.so-glow{position:absolute;left:14px;right:14px;top:0;height:52px;border-radius:999px;background:linear-gradient(90deg,rgba(255,211,77,.2),rgba(255,211,77,.06));border:1.5px solid rgba(255,211,77,.5);box-shadow:0 0 22px rgba(255,211,77,.14);pointer-events:none;opacity:0}
.so-tab{position:relative;display:flex;align-items:center;gap:11px;height:52px;padding:0 14px 0 10px;border:1.5px solid transparent;border-radius:999px;background:transparent;font:800 17px/1 system-ui,sans-serif;text-align:left;opacity:.78}
.so-tab:hover{opacity:1;background:rgba(255,255,255,.05)}
.so-tab.on{opacity:1;color:#fff}
.so-tab[hidden]{display:none}
.so-tab .n{flex:none;display:grid;place-items:center;width:27px;height:27px;border-radius:50%;background:rgba(255,255,255,.1);font:900 13.5px/1 system-ui,sans-serif;color:#cfe0ff}
.so-tab.on .n{background:${GOLD};color:#1c1400}
.so-tab .e{font-size:19px;width:24px;text-align:center}
.so-foot{margin-top:auto;display:grid;gap:6px}
.so-leave{height:44px;border-radius:999px;border:1.5px solid rgba(255,138,122,.35);background:rgba(255,106,90,.08);font:800 14.5px system-ui,sans-serif;color:#ffb3a6}
.so-leave:hover{background:rgba(255,106,90,.18)}
.so-leave[hidden]{display:none}
.so-main{display:grid;grid-template-rows:auto 1fr auto;min-width:0;min-height:0}
.so-head{display:flex;align-items:center;gap:14px;padding:22px 26px 12px}
.so-head h2{margin:0;font:900 28px/1.05 system-ui,sans-serif;letter-spacing:.01em}
.so-head p{margin:5px 0 0;font:600 14.5px/1.3 system-ui,sans-serif;color:rgba(233,240,255,.62)}
.so-saved{margin-left:auto;padding:7px 14px;border-radius:999px;background:rgba(125,255,160,.14);border:1px solid rgba(125,255,160,.4);color:#9dffb7;font:800 13.5px system-ui,sans-serif;opacity:0;transition:opacity .3s}
.so-saved.on{opacity:1;transition:opacity .08s}
.so-x{flex:none;width:44px;height:44px;border-radius:50%;border:1.5px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);font:700 18px/1 system-ui,sans-serif}
.so-wrap [hidden]{display:none!important}
.so-x:hover{background:rgba(255,255,255,.12)}
.so-body{position:relative;overflow-y:auto;overflow-x:hidden;padding:4px 26px 18px;scrollbar-width:thin;scrollbar-color:rgba(159,216,255,.25) transparent}
.so-sec{display:none;flex-direction:column;gap:12px}
.so-sec.on{display:flex}
.so-h{margin:6px 0 -2px;font:800 12.5px/1 system-ui,sans-serif;letter-spacing:.13em;text-transform:uppercase;color:rgba(233,240,255,.55);display:flex;align-items:center;gap:8px}
.so-h em{font-style:normal;letter-spacing:.06em;padding:3px 8px;border-radius:999px;background:rgba(159,216,255,.12);color:#9fd8ff;font-size:11px}
.so-grid{display:grid;gap:10px}
.so-grid.g2{grid-template-columns:repeat(2,minmax(0,1fr))}.so-grid.g3{grid-template-columns:repeat(3,minmax(0,1fr))}.so-grid.g4{grid-template-columns:repeat(4,minmax(0,1fr))}
.so-opt{position:relative;display:flex;align-items:center;gap:12px;min-height:76px;padding:12px 16px;border-radius:18px;border:1.5px solid rgba(159,216,255,.14);background:rgba(255,255,255,.035);text-align:left;min-width:0;transition:border-color .15s,background .15s}
.so-opt:hover{border-color:rgba(255,211,77,.45);background:rgba(255,255,255,.06)}
.so-opt .oi{flex:none;font-size:26px;width:34px;text-align:center}
.so-opt .ot{display:grid;gap:4px;min-width:0}
.so-opt b{font:800 16.5px/1.15 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.so-opt small{font:600 13px/1.3 system-ui,sans-serif;color:rgba(233,240,255,.64)}
.so-opt .ck{position:absolute;top:9px;right:10px;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:${GOLD};color:#1c1400;font:900 13px/1 system-ui,sans-serif;font-style:normal;opacity:0;transform:scale(.4);transition:opacity .15s,transform .25s cubic-bezier(.3,1.6,.5,1)}
.so-opt.on{border-color:${GOLD};background:linear-gradient(180deg,rgba(255,211,77,.17),rgba(255,211,77,.05));box-shadow:0 0 0 1px rgba(255,211,77,.25),0 10px 26px rgba(255,211,77,.1)}
.so-opt.on .ck{opacity:1;transform:scale(1)}
.so-opt.on small{color:rgba(255,236,180,.85)}
.so-opt .tag{margin-left:6px;padding:2px 7px;border-radius:999px;background:rgba(255,211,77,.18);color:${GOLD};font:800 11.5px system-ui,sans-serif;vertical-align:2px}
.so-opt.tall{min-height:150px;flex-direction:column;align-items:flex-start;justify-content:center;gap:10px;padding:18px 20px}
.so-opt.tall .oi{font-size:34px;width:auto}
.so-live{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 8px 8px 14px;border-radius:999px;background:rgba(255,255,255,.04);border:1px solid rgba(159,216,255,.12);font:700 14px system-ui,sans-serif;color:#cfe0ff}
.so-live span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46%}
.so-live .dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#7dffa0;margin-right:7px;vertical-align:1px;box-shadow:0 0 8px currentColor}
.so-live .dot.warn{background:${GOLD}}.so-live .dot.bad{background:#ff6a5a}
.so-live .sep{opacity:.35}
.so-live .so-pill{margin-left:auto}
.so-pills{display:flex;flex-wrap:wrap;gap:8px}
.so-pill{min-height:46px;padding:0 20px;border-radius:999px;border:1.5px solid rgba(159,216,255,.16);background:rgba(255,255,255,.045);font:800 15.5px system-ui,sans-serif;white-space:nowrap}
.so-pill:hover{border-color:rgba(255,211,77,.5)}
.so-pill.on{background:${GOLD};border-color:${GOLD};color:#1c1400;box-shadow:0 6px 18px rgba(255,211,77,.22)}
.so-pill.ghost{min-height:38px;padding:0 15px;font-size:14px}
.so-note{font:600 13px system-ui,sans-serif;color:rgba(255,211,77,.8);min-height:16px;margin-top:-4px}
.so-line{width:100%;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:14px;min-height:64px;padding:8px 10px 8px 18px;border-radius:18px;background:rgba(255,255,255,.035);border:1.5px solid rgba(159,216,255,.1)}
.so-line>span{display:grid;gap:3px}.so-line b{font:800 16px system-ui,sans-serif}.so-line small{font:600 13px system-ui,sans-serif;color:rgba(233,240,255,.6)}
.so-tg{text-align:left;font:inherit}
.so-tg:hover{border-color:rgba(255,211,77,.45)}
.so-sw{flex:none;position:relative;display:block;width:62px;height:36px;box-sizing:border-box;border-radius:999px;border:1.5px solid rgba(255,255,255,.16);background:rgba(255,255,255,.12);transition:background .2s,border-color .2s}
.so-sw i{position:absolute;top:4px;left:4px;width:25px;height:25px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.4);transform:translateX(0)}
.on>.so-sw{background:${GOLD};border-color:${GOLD}}
.on>.so-sw i{transform:translateX(26px)}
.so-chan{display:flex;flex-direction:column;gap:22px;padding:26px 24px;min-height:250px;border-radius:20px;background:rgba(255,255,255,.035);border:1.5px solid rgba(159,216,255,.12)}
.so-chan.off .so-sl{opacity:.45}
.so-ct{display:flex;align-items:center;gap:12px;width:100%;box-sizing:border-box;padding:8px 10px 8px 8px;border:1.5px solid transparent;border-radius:999px;background:transparent}.so-ct .big{font-size:38px}.so-ct b{font:900 22px system-ui,sans-serif;flex:1}
.so-sl{display:flex;align-items:center;gap:10px;transition:opacity .2s}
.so-step{flex:none;width:46px;height:46px;border-radius:50%;border:1.5px solid rgba(159,216,255,.18);background:rgba(255,255,255,.05);font:800 22px/1 system-ui,sans-serif}
.so-step:hover{border-color:rgba(255,211,77,.5)}
.so-track{position:relative;flex:1;height:46px;cursor:pointer;touch-action:none}
.so-track::before{content:'';position:absolute;left:13px;right:13px;top:50%;height:10px;margin-top:-5px;border-radius:999px;background:rgba(255,255,255,.12)}
.so-track u{position:absolute;left:13px;top:50%;height:10px;margin-top:-5px;border-radius:999px;background:linear-gradient(90deg,#c99a1e,${GOLD});width:calc((100% - 26px) * var(--f,.5))}
.so-track i{position:absolute;top:50%;left:calc(13px + (100% - 26px) * var(--f,.5));width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.5),0 0 0 5px rgba(255,211,77,.18)}
.so-pct{flex:none;width:54px;text-align:right;font:900 18px system-ui,sans-serif;font-variant-numeric:tabular-nums}
.so-now{font:700 14px system-ui,sans-serif;color:rgba(233,240,255,.62);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:38px;display:flex;align-items:center}
.so-keys{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.so-kc{padding:14px 18px;border-radius:18px;background:rgba(255,255,255,.035);border:1.5px solid rgba(159,216,255,.1)}
.so-kc h4{margin:0 0 8px;font:800 12.5px/1 system-ui,sans-serif;letter-spacing:.13em;text-transform:uppercase;color:rgba(255,211,77,.8)}
.so-kr{display:flex;align-items:center;gap:12px;min-height:33px;font:650 14.5px system-ui,sans-serif}
.so-kr .caps{flex:none;display:flex;gap:4px;width:132px;align-items:center}
.so-wrap kbd{display:inline-grid;place-items:center;min-width:28px;height:28px;padding:0 7px;box-sizing:border-box;border-radius:8px;background:linear-gradient(180deg,#2a3a5c,#1c2840);border:1px solid rgba(159,216,255,.28);border-bottom-width:3px;font:800 13px/1 system-ui,sans-serif;color:#fff}
.so-kr .caps span{opacity:.5;font-weight:800}
.so-chips{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}
.so-chip{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:50px;padding:0 10px 0 14px;border-radius:999px;border:1.5px solid rgba(159,216,255,.14);background:rgba(255,255,255,.035);font:800 14.5px system-ui,sans-serif;min-width:0}
.so-chip span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.so-chip i{flex:none;position:relative;width:38px;height:22px;border-radius:999px;background:rgba(255,255,255,.14);transition:background .2s}
.so-chip i::after{content:'';position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .25s cubic-bezier(.3,1.5,.5,1)}
.so-chip.on{border-color:rgba(255,211,77,.55)}.so-chip.on i{background:${GOLD}}.so-chip.on i::after{transform:translateX(16px)}
.so-room{display:flex;flex-direction:column;gap:12px;padding:20px;border-radius:20px;background:rgba(255,255,255,.035);border:1.5px solid rgba(159,216,255,.12)}
.so-code{font:900 44px/1 system-ui,sans-serif;letter-spacing:.2em;color:${GOLD}}
.so-room .rm{font:700 15px system-ui,sans-serif;color:rgba(233,240,255,.72)}
.so-room .so-pill{align-self:flex-start}
.so-info{display:flex;align-items:center;gap:12px;min-height:58px;padding:10px 26px;border-top:1px solid rgba(159,216,255,.1);background:rgba(0,0,0,.18)}
.so-info .t{flex:none;font:800 14.5px system-ui,sans-serif;color:${GOLD}}
.so-info .d{flex:1;min-width:0;font:600 14px/1.3 system-ui,sans-serif;color:rgba(233,240,255,.75);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.so-info .hk{flex:none;display:flex;align-items:center;gap:6px;font:700 12.5px system-ui,sans-serif;color:rgba(233,240,255,.5)}
.so-info .hk kbd{min-width:24px;height:24px;font-size:11.5px;border-bottom-width:2px;margin-left:6px}
@media (max-width:900px){.so-card{grid-template-columns:76px 1fr}.so-tab .l,.so-brand span,.so-leave span{display:none}.so-tab{padding:0;justify-content:center}.so-tab .n{display:none}.so-grid.g3,.so-grid.g4{grid-template-columns:repeat(2,minmax(0,1fr))}.so-chips{grid-template-columns:repeat(3,minmax(0,1fr))}.so-info .hk{display:none}}
`;

const SW = '<span class="so-sw"><i></i></span>';
const slider = (k, tip) => `<div class="so-sl" data-sl="${k}"><button class="so-step" data-k="${k}:-" data-tip="${esc(tip)}" aria-label="Quieter">−</button><div class="so-track" data-track="${k}" data-tip="${esc(tip)}"><u></u><i></i></div><button class="so-step" data-k="${k}:+" data-tip="${esc(tip)}" aria-label="Louder">+</button><b class="so-pct" data-r="${k}">0%</b></div>`;
const opt = (k, ico, name, desc, tip) => `<button class="so-opt" data-k="${k}" data-tip="${esc(name)}|${esc(tip || desc)}"><span class="oi">${ico}</span><span class="ot"><b>${name}</b><small>${desc}</small></span><i class="ck">✓</i></button>`;
const splitLabel = (label) => { const m = String(label).match(/^(\S+)\s+(.*)$/); return m ? [m[1], m[2]] : ['', label]; };
// "ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x2206) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 3080"
const gpuPlain = (s) => {
  const m = String(s || '').match(/ANGLE \([^,]*,\s*(.+?)(?:\s*\(0x[0-9a-f]+\))?\s*(?:Direct3D|OpenGL|Vulkan|Metal|,|\))/i);
  return (m ? m[1] : String(s || 'Unknown')).replace(/\((R|TM)\)/gi, '').replace(/\s+/g, ' ').trim().slice(0, 48) || 'Unknown';
};

export const createSettingsOverlay = ({ stage, leave, ui }) => {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const wrap = document.createElement('div'); wrap.className = 'so-wrap';
  const tierOpts = Object.entries(GFX_PRESETS).map(([id, p]) => { const [ico, name] = splitLabel(p.label); return opt('gfx:' + id, ico, name, GFX_PLAIN[id] || p.desc, `${GFX_PLAIN[id] || ''}. ${p.desc}`); }).join('');
  wrap.innerHTML = `<div class="so-dim"></div><div class="so-peek">👁 Peeking at the game</div>
  <div class="so-card" role="dialog" aria-label="Settings">
    <aside class="so-rail"><div class="so-glow"></div>
      <div class="so-brand"><i>⚙</i><span>Settings</span></div>
      ${SECTIONS.map((s) => `<button class="so-tab" data-tab="${s.id}" data-tip="${esc(s.name)}|${esc(s.sub)}"><span class="n"></span><span class="e">${s.ico}</span><span class="l">${s.name}</span></button>`).join('')}
      <div class="so-foot"><button class="so-leave" data-k="leave" data-tip="Leave match|End this match and return to the live bot match">🚪 <span>Leave match</span></button></div>
    </aside>
    <section class="so-main">
      <header class="so-head"><div><h2 data-r="title"></h2><p data-r="sub"></p></div><span class="so-saved" data-r="saved">✓ Saved</span><button class="so-x" data-k="close" data-tip="Close|Back to the game (Esc)" aria-label="Close">✕</button></header>
      <div class="so-body">
        <div class="so-sec" data-sec="gfx">
          <div class="so-h">Picture quality</div>
          <div class="so-grid g3">${tierOpts}</div>
          <div class="so-live"><span data-r="gpu"></span><span class="sep">·</span><span data-r="fps"></span><span class="sep">·</span><span data-r="res"></span>
            <button class="so-pill ghost" data-k="peek" data-tip="Peek|Hold to see the game without this menu">👁 Peek</button></div>
          <div class="so-h">Text &amp; menu size</div>
          <div class="so-pills">${ui.sizes.map(([k, l]) => `<button class="so-pill" data-k="ui:${k}" data-tip="${k === 'auto' ? 'Auto|Fits your screen size' : esc(l) + '|Bigger or smaller buttons and text'}">${l}</button>`).join('')}</div>
          <div class="so-note" data-r="uinote"></div>
          <div class="so-grid g2">
            <button class="so-line so-tg" data-k="fs" role="switch" data-tip="Fullscreen|Fill the whole screen (F11 works too)"><span><b>⛶ Fullscreen</b><small>Fill the whole screen</small></span>${SW}</button>
            <div class="so-line"><span><b>Home menu colors</b><small>Lobby and profile cards</small></span><div class="so-pills"><button class="so-pill ghost" data-k="theme:light" data-tip="Light|Bright home menus">☀ Light</button><button class="so-pill ghost" data-k="theme:dark" data-tip="Dark|Dark home menus">🌙 Dark</button></div></div>
          </div>
        </div>
        <div class="so-sec" data-sec="snd">
          <div class="so-grid g2">
            <div class="so-chan" data-ch="sfx">
              <button class="so-ct so-tg" data-k="sfx" role="switch" data-tip="Sound effects|Hits, spells, building and alerts"><span class="big">🔊</span><b>Sound effects</b>${SW}</button>
              ${slider('sfxv', 'Effects volume|How loud hits, spells and alerts are')}
              <button class="so-pill ghost" data-k="test" data-tip="Test|Play a short sound at this volume">▶ Test sound</button>
            </div>
            <div class="so-chan" data-ch="mus">
              <button class="so-ct so-tg" data-k="mus" role="switch" data-tip="Music|Background songs"><span class="big">🎵</span><b>Music</b>${SW}</button>
              ${slider('musv', 'Music volume|How loud the background songs are')}
              <div class="so-now" data-r="now"></div>
            </div>
          </div>
        </div>
        <div class="so-sec" data-sec="keys">
          <div class="so-keys">${KEYMAP.map(([h, rows]) => `<div class="so-kc"><h4>${h}</h4>${rows.map(([caps, t]) => `<div class="so-kr"><span class="caps">${caps.map((c) => (c === '–' ? '<span>–</span>' : `<kbd>${c}</kbd>`)).join('')}</span><span>${t}</span></div>`).join('')}</div>`).join('')}</div>
        </div>
        <div class="so-sec" data-sec="squad">
          <div class="so-h">Bot skill</div>
          <div class="so-grid g4">${Object.entries(BOT_SKILLS).map(([id, p]) => opt('sk:' + id, (SKILL_PLAIN[id] || ['🤖'])[0], p.label, (SKILL_PLAIN[id] || [, ''])[1])).join('')}</div>
          <div class="so-h">What bots do on their own <em>Host</em></div>
          <div class="so-grid g3">${Object.entries(AUTONOMY_PRESETS).map(([id, p]) => opt('pre:' + id, (PRESET_PLAIN[id] || ['🤖'])[0], p.label, (PRESET_PLAIN[id] || [, ''])[1], `${(PRESET_PLAIN[id] || [, ''])[1]}. Applies to bots in games you host.`)).join('')}</div>
          <div class="so-chips">${FLAGS.map(([k, ico, l, tip]) => `<button class="so-chip" data-k="au:${k}" data-tip="${esc(l)}|${esc(tip)}"><span>${ico} ${l}</span><i></i></button>`).join('')}</div>
        </div>
        <div class="so-sec" data-sec="match">
          <div class="so-grid g2">
            <div class="so-room"><div class="so-h" style="margin:0">Room</div><div class="so-code" data-r="code">SOLO</div><div class="rm" data-r="room"></div>
              <button class="so-pill ghost" data-k="invite" data-tip="Invite|Copy a link friends can open to join this room">🔗 Copy invite link</button></div>
            ${opt('tune', '🎛️', 'Tune this match', 'Pause spawns, change enemy and hero strength. F9 also opens it.', 'Host only. Changes last for this match.').replace('so-opt', 'so-opt tall')}
          </div>
        </div>
        <div class="so-sec" data-sec="help">
          <div class="so-grid g3">
            ${opt('diag', '🩺', 'Health Check', 'Test connection, graphics and sound', 'Opens a check-up page in a new tab').replace('so-opt', 'so-opt tall')}
            ${opt('report', '📋', 'Copy problem report', 'PC and game details to paste', 'Nothing is sent anywhere. Paste it in a message to the team.').replace('so-opt', 'so-opt tall')}
            ${opt('tips', '💡', 'Show tips again', 'Replay the step-by-step hints', 'The hint strip teaches the game loop one step at a time').replace('so-opt', 'so-opt tall')}
          </div>
        </div>
      </div>
      <footer class="so-info"><span class="t" data-r="it"></span><span class="d" data-r="id"></span><span class="hk"><kbd>↑</kbd><kbd>↓</kbd> move<kbd>Enter</kbd> pick<kbd>Esc</kbd> close</span></footer>
    </section>
  </div>`;
  stage.appendChild(wrap);

  const card = wrap.querySelector('.so-card'), dim = wrap.querySelector('.so-dim'), glow = wrap.querySelector('.so-glow');
  const R = (k) => wrap.querySelector(`[data-r="${k}"]`), K = (k) => wrap.querySelector(`[data-k="${k}"]`), all = (sel) => wrap.querySelectorAll(sel);
  const tabs = [...all('.so-tab')];
  let sec = 'gfx', open = false, liveT = 0, glowY = null, hoverEl = null, ringEl = null, savedT = 0;
  let presetId = store.get('hi_bot_autonomy_preset');

  const inRun = () => document.body.classList.contains('in-run');
  const matchShown = () => !!window.__net?.active || (inRun() && !!window.__tuning?.isHost?.());
  const visibleTabs = () => tabs.filter((t) => !t.hidden);
  const savePref = (prefs) => fetch('/api/profile', { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefs }) }).catch(() => {});

  const saved = (txt = '✓ Saved') => {
    const el = R('saved'); el.textContent = txt; el.classList.add('on');
    springAnimate(el, 0.7, 1, (s) => ({ transform: `scale(${s})` }), { stiffness: 520, damping: 18 });
    clearTimeout(savedT); savedT = setTimeout(() => el.classList.remove('on'), 1400);
  };
  const tip = (el) => {
    const s = SECTIONS.find((x) => x.id === sec);
    const [t, d] = (el?.dataset?.tip || `💡 Tip|${s.tip}`).split('|');
    R('it').textContent = d ? t : s.name; R('id').textContent = d || t;
  };

  // ---------------------------------------------------------------- paint: classes and text only, never rebuilds
  const setOn = (el, on) => { if (el && el.classList.contains('on') !== !!on) { el.classList.toggle('on', !!on); el.setAttribute?.('aria-checked', String(!!on)); } };
  const setSlider = (k, v) => {
    const tr = wrap.querySelector(`[data-track="${k}"]`); tr.style.setProperty('--f', v.toFixed(3));
    R(k).textContent = Math.round(v * 100) + '%';
  };
  const paint = () => {
    const q = getQuality();
    for (const id of Object.keys(GFX_PRESETS)) setOn(K('gfx:' + id), id === q);
    const autoB = K('gfx:auto')?.querySelector('b');
    if (autoB) autoB.innerHTML = 'Auto' + (q === 'auto' ? `<span class="tag">→ ${esc(splitLabel(GFX_PRESETS[getTier()].label)[1])}</span>` : '<span class="tag">Best</span>');
    const mode = ui.mode(), z = ui.z();
    for (const [k, l] of ui.sizes) {
      const b = K('ui:' + k); setOn(b, k === mode);
      b.textContent = k === 'auto' ? (mode === 'auto' ? `Auto · ${Math.round(z * 100)}%` : 'Auto') : l;
    }
    R('uinote').textContent = ui.capped() ? `Shrunk to ${Math.round(z * 100)}% so everything fits this window` : '';
    setOn(K('fs'), !!document.fullscreenElement);
    const dark = !!window.__home?.isDark?.();
    setOn(K('theme:light'), !dark); setOn(K('theme:dark'), dark);
    setOn(K('sfx'), S.sound); wrap.querySelector('[data-ch="sfx"]').classList.toggle('off', !S.sound); setSlider('sfxv', sfxVol);
    setOn(K('mus'), bgm.on); wrap.querySelector('[data-ch="mus"]').classList.toggle('off', !bgm.on); setSlider('musv', bgm.vol);
    const sk = getBotSkillId();
    for (const id of Object.keys(BOT_SKILLS)) setOn(K('sk:' + id), id === sk);
    const match = (p) => FLAGS.every(([k]) => !!autonomy[k] === !!p[k]);
    const curPre = presetId && AUTONOMY_PRESETS[presetId] && match(AUTONOMY_PRESETS[presetId]) ? presetId : Object.keys(AUTONOMY_PRESETS).find((id) => match(AUTONOMY_PRESETS[id]));
    for (const id of Object.keys(AUTONOMY_PRESETS)) setOn(K('pre:' + id), id === curPre);
    for (const [k] of FLAGS) setOn(K('au:' + k), !!autonomy[k]);
    K('leave').hidden = !inRun();
    K('tune').hidden = !(inRun() && window.__tuning?.isHost?.());
    tabs.find((t) => t.dataset.tab === 'match').hidden = !matchShown();
    visibleTabs().forEach((t, i) => { const n = t.querySelector('.n'); if (n.textContent !== String(i + 1)) n.textContent = String(i + 1); });
    paintLive();
  };
  // live readouts (2x a second while open): fps / GPU / picture size, now playing, room
  const paintLive = () => {
    if (sec === 'gfx') {
      const i = window.__gfx?.info?.() || {}, fps = Math.round(1 / (S.gap || 1));
      R('gpu').textContent = '🖥 ' + gpuPlain(i.gpu);
      R('fps').innerHTML = `<i class="dot ${fps < 30 ? 'bad' : fps < 50 ? 'warn' : ''}"></i>${fps} fps`;
      R('res').textContent = i.w ? `${i.w}×${i.h} picture` : '';
    } else if (sec === 'snd') {
      const now = (window.fxBgm?.playing || []).filter((x) => x.g > 0).pop();
      R('now').textContent = bgm.on ? (now ? '♪ ' + now.t : '♪ Starting…') : 'Music is off';
    } else if (sec === 'match') {
      const n = window.__net, st = n?.state;
      if (n?.active && st) {
        R('code').textContent = st.room || '····';
        const ppl = (st.players || []).length;
        R('room').textContent = [`${ppl} player${ppl === 1 ? '' : 's'}`, st.ping ? `${Math.round(st.ping)} ms` : '', st.netMode === 'internet' ? '🌐 Internet' : '⚡ LAN', st.host ? 'You are the host' : ''].filter(Boolean).join(' · ');
        K('invite').hidden = !st.room;
      } else { R('code').textContent = 'SOLO'; R('room').textContent = 'Just you and your bots'; K('invite').hidden = true; }
    }
  };

  // ---------------------------------------------------------------- sections, rail glow, motion
  // Motion is decoration only: below 30 fps it is skipped, and whatever is still in flight is snapped to its end shortly after. On a busy GPU
  // frames arrive late and WAAPI animations sit pending on their first (faded / old-position) keyframe; that must never stick on screen.
  let settleT = 0;
  const smooth = () => (S.gap || 0) < 1 / 30;
  const settle = (ms = 950) => {
    clearTimeout(settleT);
    settleT = setTimeout(() => { for (const a of wrap.getAnimations({ subtree: true })) if (a.playState !== 'finished') a.finish(); }, ms);
  };
  const moveGlow = (animate) => {
    const t = tabs.find((x) => x.dataset.tab === sec); if (!t) return;
    const y = t.offsetTop; glow.style.height = t.offsetHeight + 'px'; glow.style.opacity = '1';
    if (animate && glowY !== null && Math.abs(glowY - y) > 1) springAnimate(glow, glowY, y, (v) => ({ transform: `translateY(${v}px)` }), { stiffness: 380, damping: 26 });
    glow.style.transform = `translateY(${y}px)`; glowY = y;
  };
  const flyIn = (els, { dx = 0, dy = 16, delay = 0, gap = 32 } = {}) => els.forEach((el, i) => {
    const d = delay + i * gap;
    springAnimate(el, 1, 0, (k) => ({ transform: `translate(${dx * k}px,${dy * k}px)` }), { stiffness: 340, damping: 22, delay: d });
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: d, fill: 'backwards', easing: 'ease-out' });
  });
  const show = (id, animate = true) => {
    if (!SECTIONS.some((s) => s.id === id)) return;
    animate = animate && smooth();
    const changed = id !== sec; sec = id;
    const s = SECTIONS.find((x) => x.id === id);
    R('title').textContent = `${s.ico} ${s.name}`; R('sub').textContent = s.sub;
    for (const t of tabs) setOn(t, t.dataset.tab === id);
    for (const el of all('.so-sec')) el.classList.toggle('on', el.dataset.sec === id);
    wrap.querySelector('.so-body').scrollTop = 0;
    tip(null); paint(); moveGlow(animate);
    if (animate && (changed || !open)) flyIn([...wrap.querySelector(`.so-sec[data-sec="${id}"]`).children], { delay: 10 });
        settle();
  };
  const step = (d) => { const v = visibleTabs(), i = v.findIndex((t) => t.dataset.tab === sec); show(v[(i + d + v.length) % v.length].dataset.tab); };

  // ---------------------------------------------------------------- actions
  let blipT = 0;
  const setSfxVol = (v) => {
    sfxVol = clamp01(Math.round(v * 100) / 100); store.set(SFXV_KEY, String(sfxVol)); applySfxVol(); paint();
    const now = performance.now(); if (S.sound && now - blipT > 140) { blipT = now; sfx.ping?.(1.2); }
  };
  const setMusVol = (v) => { bgm.setVol(clamp01(Math.round(v * 100) / 100)); paint(); };
  const copy = async (txt) => {
    try { await navigator.clipboard.writeText(txt); return true; } catch { /* insecure origin: fall back */ }
    const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ } ta.remove(); return ok;
  };
  const report = () => {
    const i = window.__gfx?.info?.() || {}, st = window.__net?.state || {};
    return ['Hero Isle problem report', `Time: ${new Date().toISOString()}`, `Page: ${location.href}`, `Browser: ${navigator.userAgent}`,
      `Screen: ${screen.width}×${screen.height} @${devicePixelRatio}x · window ${innerWidth}×${innerHeight} · UI ${Math.round(ui.z() * 100)}% (${ui.mode()})`,
      `GPU: ${i.gpu} (${i.gpuClass})`, `Graphics: ${i.q} → ${i.tier} · ${i.w}×${i.h} · ${Math.round(1 / (S.gap || 1))} fps · ${(S.cpu || 0).toFixed(1)} ms cpu · gpu ${i.gpuMs} ms`,
      `Sound: effects ${S.sound ? 'on' : 'off'} ${Math.round(sfxVol * 100)}% · music ${bgm.on ? 'on' : 'off'} ${Math.round(bgm.vol * 100)}%`,
      `Match: ${inRun() ? 'in a run' : 'menu'} · online ${window.__net?.active ? `${st.room} ${st.netMode} ping ${st.ping}` : 'no'}`].join('\n');
  };
  const act = (b, kb) => {
    const k = b.dataset.k; if (!k) return;
    const [a, v] = k.split(':');
    if (a === 'close') return close();
    if (a === 'leave') { close(); leave?.(); return; }
    if (a === 'gfx') { setQuality(v); savePref({ gfx2: v }); paint(); saved(); return; }
    if (a === 'ui') { ui.set(v); paint(); saved(); return; }
    if (a === 'fs') { if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.().catch(() => {}); return; }
    if (a === 'theme') { window.__home?.setTheme?.(v === 'dark'); paint(); saved(); return; }
    if (a === 'sfx') { S.sound = !S.sound; store.set('sfxOn', JSON.stringify(S.sound)); if (S.sound) { applySfxVol(); sfx.ping?.(1.2); } paint(); saved(); return; }
    if (a === 'mus') { bgm.toggle(); paint(); saved(); return; }
    if (a === 'sfxv') { setSfxVol(sfxVol + (v === '+' ? 0.05 : -0.05)); saved(); return; }
    if (a === 'musv') { setMusVol(bgm.vol + (v === '+' ? 0.05 : -0.05)); saved(); return; }
    if (a === 'test') { const was = S.sound; S.sound = true; applySfxVol(); sfx.chime?.(); S.sound = was; return; }
    if (a === 'peek') { if (kb) { wrap.classList.add('peek'); setTimeout(() => wrap.classList.remove('peek'), 1500); } return; }
    if (a === 'sk') { setBotSkill(v); paint(); saved(); return; }
    if (a === 'pre') { setAutonomyPreset(v); presetId = v; store.set('hi_bot_autonomy_preset', v); paint(); saved(); return; }
    if (a === 'au') { autonomy[v] = !autonomy[v]; saveAutonomy(); paint(); saved(); return; }
    if (a === 'tune') { close(); window.__tuning?.open?.(); return; }
    if (a === 'invite') { const c = window.__net?.state?.room; if (c) copy(`${location.origin}${location.pathname}?join=${c}`).then((ok) => saved(ok ? '✓ Link copied' : 'Copy failed')); return; }
    if (a === 'diag') { window.open('/diag.html', '_blank', 'noopener'); return; }
    if (a === 'report') { copy(report()).then((ok) => saved(ok ? '✓ Report copied' : 'Copy failed')); return; }
    if (a === 'tips') { window.__coach?.reset?.(); saved('✓ Tips are back'); }
  };
  wrap.addEventListener('click', (e) => {
    if (e.target === dim) return close();
    const t = e.target.closest('.so-tab'); if (t) { show(t.dataset.tab); return; }
    const b = e.target.closest('button[data-k]'); if (b) act(b, e.detail === 0);
  });
  // a spring kick on the switch knob so toggles feel physical
  wrap.addEventListener('click', (e) => {
    const b = e.target.closest('.so-tg')?.querySelector('.so-sw'); if (!b) return;
    const on = b.parentElement.classList.contains('on'), knob = b.querySelector('i');
    springAnimate(knob, on ? 0 : 26, on ? 26 : 0, (x) => ({ transform: `translateX(${x}px)` }), { stiffness: 520, damping: 20 });
  });
  wrap.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  wrap.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); });
  wrap.addEventListener('pointerover', (e) => { const el = e.target.closest('[data-tip]'); if (el && el !== hoverEl) { hoverEl = el; tip(el); } });
  // fx-menu-nav carries a visible ring to the hovered item; remember where it is so the next arrow knows where it came from
  wrap.addEventListener('pointermove', () => { const f = wrap.querySelector('.mn-focus'); if (f) ringEl = f; });
  // peek: hold to see the game
  K('peek').addEventListener('pointerdown', (e) => { if (e.button === 0) wrap.classList.add('peek'); });
  addEventListener('pointerup', () => wrap.classList.remove('peek'), true);
  addEventListener('pointercancel', () => wrap.classList.remove('peek'), true);
  // slider tracks: click or drag
  for (const tr of all('.so-track')) {
    const k = tr.dataset.track, setFrom = (e) => {
      const r = tr.getBoundingClientRect(), pad = 13 * r.width / (tr.offsetWidth || r.width), v = clamp01((e.clientX - r.left - pad) / (r.width - 2 * pad));
      if (k === 'sfxv') setSfxVol(v); else setMusVol(v);
    };
    tr.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; tr.setPointerCapture(e.pointerId); setFrom(e); });
    tr.addEventListener('pointermove', (e) => { if (tr.hasPointerCapture(e.pointerId)) setFrom(e); });
    tr.addEventListener('pointerup', () => saved());
  }

  // ---------------------------------------------------------------- open / close
  const releaseHeld = () => { for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyK', 'KeyZ']) window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })); };
  const openIt = (tab) => {
    if (open) { if (tab) show(tab); return; }
    releaseHeld(); document.activeElement?.blur?.(); ringEl = null;
    wrap.classList.remove('peek'); wrap.classList.add('on');
    paint();
    const want = tab && SECTIONS.some((s) => s.id === tab) ? tab : (tabs.find((t) => t.dataset.tab === sec)?.hidden ? 'gfx' : sec);
    glowY = null; show(want, true); open = true;
    if (smooth()) {
      dim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
      springAnimate(card, 0.93, 1, (s) => ({ transform: `scale(${s})` }), { stiffness: 300, damping: 21 });
      card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
      flyIn(visibleTabs(), { dx: -34, dy: 0, delay: 60, gap: 40 });
      settle(1100);
    }
    clearInterval(liveT); liveT = setInterval(() => { if (open) paintLive(); }, 500);
    sfx.ping?.(1.1);
  };
  const close = () => {
    if (!open) return; open = false; clearInterval(liveT); clearTimeout(settleT);
    for (const x of wrap.getAnimations({ subtree: true })) x.cancel();
    const hide = () => { if (!open) wrap.classList.remove('on', 'peek'); };
    if (!smooth()) { hide(); return; }
    setTimeout(hide, 220); // the fade may never get a frame on a stalled GPU; the panel must not linger and eat clicks
    const a = card.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.965)' }], { duration: 140, easing: 'cubic-bezier(.4,0,1,1)' });
    dim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in' });
    a.onfinish = hide;
  };
  const isOpen = () => open;
  document.addEventListener('fullscreenchange', () => open && paint());

  // ---------------------------------------------------------------- keys: arrows / Enter / wheel are fx-menu-nav's; everything else is swallowed while open
  registerMenu({
    name: 'settings', prio: 70, container: '.so-wrap.on .so-card', items: 'button[data-k], .so-tab', current: '.so-tab.on', skip: '[hidden]',
    onStep: (el) => {
      const prev = ringEl || tabs.find((t) => t.dataset.tab === sec); ringEl = el; tip(el);
      if (!el.classList.contains('so-tab')) return;
      // walking down the rail previews each section; arriving from the content lands back on the open tab instead of jumping sections
      if (prev?.classList?.contains('so-tab')) show(el.dataset.tab);
      else if (el.dataset.tab !== sec) { const i = visibleTabs().findIndex((t) => t.dataset.tab === sec); focusMenu('settings', i); ringEl = visibleTabs()[i]; tip(ringEl); }
    },
  });
  addEventListener('resize', () => { if (open) moveGlow(false); });
  addEventListener('ui-scale', () => { if (open) { paint(); moveGlow(false); } });

  const focusTab = () => { const v = visibleTabs(), i = v.findIndex((t) => t.dataset.tab === sec); if (focusMenu('settings', i)) ringEl = v[i]; };
  // Tab / number keys jump sections; a visible keyboard ring jumps with them so only one tab ever looks picked
  const ringFollows = () => { if (wrap.querySelector('.mn-focus')) focusTab(); };
  const goTab = (n) => { const t = visibleTabs()[n]; if (t) { show(t.dataset.tab); ringFollows(); } };
  const stepTab = (d) => { step(d); ringFollows(); };
  inst = { open: openIt, close, toggle: () => (open ? close() : openIt()), isOpen, paint, show, step: stepTab, goTab, focusTab };
  return inst;
};

// Registered when the module loads (after fx-menu-nav's own listener, before any game system's), so while the panel is open no key
// reaches the game: arrows / Enter already went to fx-menu-nav, the rest is swallowed here. O opens it from anywhere.
let inst = null;
addEventListener('keydown', (e) => {
  if (!inst) return;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;
  if (!inst.isOpen()) {
    if (e.code === 'KeyO' && !e.repeat && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); inst.open(); }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.code === 'F11' || e.code === 'F12') return;
  e.stopImmediatePropagation(); e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'Escape' || e.code === 'KeyO') inst.close();
  else if (e.code === 'Tab') inst.step(e.shiftKey ? -1 : 1);
  else if (/^Digit[1-9]$/.test(e.code)) inst.goTab(+e.code.slice(5) - 1);
  else if (['Enter', 'NumpadEnter', 'Space'].includes(e.code)) inst.focusTab();
}, true);
