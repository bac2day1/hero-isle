// Host Live Tuning panel (F9 or the 🎛 Tune pill in the top bar): a producer tool for dialing in balance while playing.
// Host only — Solo, the relay host (whose browser runs the sim), or the dedicated-server room host (server applies the knobs).
// Every change lasts for THIS MATCH ONLY: knobs snap back to defaults whenever a run starts or ends.
import { onTick, sfx } from './fx-core.js';
import { bus } from './fx-bus.js';
import { TUNE, TUNE_SPEC, TUNE_DEFAULTS, setTune, resetTune, tuneDiff, rampMul, rampSecFor } from '../sim/director.js';
import { getDifficulty } from '../sim/mutators.js';

const fmtT = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const pct = (v) => Math.round(v * 100) + '%';

const SECTIONS = [
  ['Horde', [
    ['spawnMul', '🌊', 'Spawn intensity', 'Enemy count, stream rate & crowd cap', 0.05, pct],
    ['rampSec', '⏳', 'Opening ramp', 'Time from a light trickle to full spawn power (3-min runs cap at 1:00)', 10, (v) => (v > 0 ? fmtT(v) : 'Off')],
    ['mobHp', '❤️', 'Enemy HP', 'Health of every enemy spawned from now on', 0.05, pct],
    ['mobDmg', '🗡️', 'Enemy damage', 'Enemy damage to heroes & buildings', 0.05, pct],
    ['mobSpeed', '💨', 'Enemy speed', 'Enemy move speed', 0.05, pct],
  ]],
  ['Heroes', [
    ['heroDmg', '⚔️', 'Hero damage', 'Damage dealt by heroes', 0.05, pct],
    ['heroCd', '⏱️', 'Cooldowns', 'Ability cooldown length — lower is faster', 0.05, pct],
    ['xpMul', '⭐', 'XP gain', 'Team XP gained', 0.05, pct],
  ]],
  ['Economy', [
    ['gatherMul', '🪓', 'Gather amount', 'Resources per harvest', 0.05, pct],
    ['buildMul', '🔨', 'Build speed', 'Construction speed', 0.05, pct],
  ]],
];
const PRESETS = [
  ['gentle', '🧁', 'Gentle', { spawnMul: 0.55, mobHp: 0.8, mobDmg: 0.5, mobSpeed: 0.9, xpMul: 1.2 }],
  ['normal', '⚔️', 'Normal', {}],
  ['spicy', '🌶️', 'Spicy', { spawnMul: 1.5, rampSec: 90, mobHp: 1.25, mobDmg: 1.3, mobSpeed: 1.12 }],
];
const ACTIONS = [
  ['wave', '⏭️', 'Next wave'],
  ['clear', '🧹', 'Clear enemies'],
  ['lord', '👹', 'Call Warlord'],
  ['res', '📦', '+50 resources'],
  ['xp', '⬆️', '+1 level'],
];

export const initTuning = ({ stage, combat, econ, toast, mountBtn }) => {
  const net = () => window.__net;
  const netOn = () => !!(net()?.active && bus.online);
  const dedicated = () => netOn() && !!net().state.dedicated;
  const isHost = () => !bus.online || bus.host || (dedicated() && !!net().state.host);
  const inRun = () => { const c = combat(); return !!(c?.on && c.run?.on && !c.run.picking && document.body.classList.contains('in-run')); };

  const style = document.createElement('style');
  style.textContent = `
  .tn{position:absolute;right:218px;top:62px;z-index:14;width:568px;max-width:calc(100% - 20px);display:none;flex-direction:column;box-sizing:border-box;
    background:rgba(10,16,28,.94);border:1px solid rgba(255,211,77,.42);border-radius:14px;box-shadow:0 18px 46px rgba(0,0,0,.62);backdrop-filter:blur(8px);
    color:#eaf2ff;font:600 11px/1.2 system-ui,sans-serif;pointer-events:auto;user-select:none;overflow:visible}
  .tn.on{display:flex}
  @media(max-width:900px){.tn{right:10px;width:calc(100% - 20px)}}
  .tn-hd{display:flex;align-items:center;gap:6px;padding:7px 9px 7px 12px;cursor:grab;border-bottom:1px solid rgba(255,255,255,.08);border-radius:13px 13px 0 0;background:linear-gradient(135deg,rgba(255,211,77,.14),rgba(255,160,50,.04))}
  .tn-hd:active{cursor:grabbing}
  .tn-hd b{font:900 11.5px system-ui;letter-spacing:.07em;color:#ffd34d;flex:1;white-space:nowrap}
  .tn-hd em{font:800 9px system-ui;font-style:normal;padding:2px 7px;border-radius:999px;background:rgba(159,216,255,.14);color:#9fd8ff;letter-spacing:.04em}
  .tn-ib{border:0;background:rgba(255,255,255,.08);color:#cfe0ff;width:22px;height:22px;border-radius:7px;cursor:pointer;font:800 12px system-ui;display:grid;place-items:center;padding:0}
  .tn-ib:hover{background:rgba(255,255,255,.18);color:#fff}
  .tn-bd{padding:8px 10px 9px;display:flex;flex-direction:column;gap:7px}
  .tn.min .tn-bd{display:none}
  .tn-top{display:grid;grid-template-columns:1.15fr 1fr;gap:7px;align-items:stretch}
  .tn-statbox{display:flex;flex-direction:column;gap:5px;justify-content:space-between}
  .tn-live{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
  .tn-live span{display:flex;flex-direction:column;align-items:center;gap:1px;padding:3px 2px;border-radius:7px;background:rgba(255,255,255,.05);font:700 8.5px system-ui;color:#8fa3c7;text-transform:uppercase;letter-spacing:.04em;white-space:nowrap;overflow:hidden}
  .tn-live b{font:900 11.5px ui-monospace,monospace;color:#fff;text-transform:none;letter-spacing:0}
  .tn-ramp{display:flex;align-items:center;gap:6px;font:700 9.5px system-ui;color:#b8c7e4}
  .tn-ramp u{flex:1;height:5px;border-radius:4px;background:rgba(255,255,255,.1);overflow:hidden;position:relative}
  .tn-ramp u i{position:absolute;left:0;top:0;bottom:0;width:var(--p,0%);background:linear-gradient(90deg,#7dffa0,#ffd34d,#ff7a4a);border-radius:4px;transition:width .25s}
  .tn-ramp b{font:900 10px ui-monospace,monospace;color:#ffd34d;min-width:58px;text-align:right}
  .tn-togs{display:grid;grid-template-columns:1.35fr 1fr;gap:5px}
  .tn-pause{border:1.5px solid rgba(255,211,77,.55);background:rgba(255,211,77,.1);color:#ffe89a;border-radius:10px;padding:6px 8px;font:900 11.5px/1.15 system-ui;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;letter-spacing:.02em}
  .tn-pause:hover{background:rgba(255,211,77,.18)}
  .tn-pause.on{background:#ff6a5a;border-color:#ff8a7a;color:#1d0503;box-shadow:0 0 16px -4px #ff6a5a}
  .tn-pause small{font:700 9px system-ui;opacity:.8}
  .tn-row{display:flex;gap:5px;flex-wrap:nowrap}
  .tn-pill{flex:1;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);color:#dce8ff;border-radius:999px;padding:4.5px 6px;font:800 10.5px system-ui;cursor:pointer;white-space:nowrap}
  .tn-pill:hover{background:rgba(159,216,255,.16);border-color:rgba(159,216,255,.4)}
  .tn-pill.on{background:#ffd34d;border-color:#ffd34d;color:#241a00}
  .tn-pill[disabled]{opacity:.4;cursor:default}
  .tn-cols{display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:start}
  .tn-col{display:flex;flex-direction:column;gap:4px}
  .tn-sec{font:900 9.5px system-ui;letter-spacing:.1em;text-transform:uppercase;color:#8fa3c7;margin:1px 2px 0;display:flex;justify-content:space-between}
  .tn-k{display:grid;grid-template-columns:16px 1fr auto 16px;align-items:center;gap:1px 5px;padding:3.5px 6px 4px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid transparent}
  .tn-k.chg{border-color:rgba(255,211,77,.45);background:rgba(255,211,77,.07)}
  .tn-k > i{font-style:normal;font-size:11.5px;text-align:center}
  .tn-k > b{font:800 10.5px system-ui;color:#eaf2ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tn-k > code{font:900 10.5px ui-monospace,monospace;color:#9eb0d0;min-width:36px;text-align:right}
  .tn-k.chg > code{color:#ffd34d}
  .tn-k > button{border:0;background:none;color:#ffd34d;cursor:pointer;font:900 11.5px system-ui;padding:0;visibility:hidden}
  .tn-k.chg > button{visibility:visible}
  .tn-tr{grid-column:1/5;position:relative;height:14px}
  .tn-tr s{position:absolute;top:2px;width:2px;height:10px;margin-left:-1px;background:rgba(255,255,255,.35);border-radius:1px;left:var(--d);pointer-events:none}
  .tn-tr input{position:absolute;inset:0;width:100%;margin:0;-webkit-appearance:none;appearance:none;background:transparent;cursor:pointer}
  .tn-tr input::-webkit-slider-runnable-track{height:4.5px;border-radius:4px;background:linear-gradient(90deg,#ffd34d 0 var(--p),rgba(255,255,255,.13) var(--p) 100%)}
  .tn-tr input::-moz-range-track{height:4.5px;border-radius:4px;background:linear-gradient(90deg,#ffd34d 0 var(--p),rgba(255,255,255,.13) var(--p) 100%)}
  .tn-tr input::-webkit-slider-thumb{-webkit-appearance:none;width:13px;height:13px;margin-top:-4.2px;border-radius:50%;background:#fff;border:2px solid #ffd34d;box-shadow:0 1px 4px rgba(0,0,0,.6)}
  .tn-tr input::-moz-range-thumb{width:10px;height:10px;border-radius:50%;background:#fff;border:2px solid #ffd34d}
  .tn-god{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:6px 6px;border-radius:10px;background:rgba(255,255,255,.05);cursor:pointer;border:1.5px solid rgba(255,255,255,.14)}
  .tn-god:hover{background:rgba(255,255,255,.09);border-color:rgba(125,255,160,.4)}
  .tn-god.on{border-color:rgba(125,255,160,.7);background:rgba(125,255,160,.14)}
  .tn-god b{font:850 10.5px system-ui;white-space:nowrap}
  .tn-god u{width:30px;height:15px;border-radius:999px;background:rgba(255,255,255,.18);position:relative;text-decoration:none;flex:none}
  .tn-god u::after{content:'';position:absolute;left:2px;top:2px;width:11px;height:11px;border-radius:50%;background:#cfe0ff;transition:left .12s}
  .tn-god.on u{background:#7dffa0}.tn-god.on u::after{left:17px;background:#081610}
  .tn-acts{display:grid;grid-template-columns:repeat(5,1fr);gap:5px}
  .tn-act{border:1px solid rgba(159,216,255,.24);background:rgba(159,216,255,.08);color:#dce8ff;border-radius:9px;padding:5px 4px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:5px;font:800 10px/1 system-ui;white-space:nowrap}
  .tn-act i{font-style:normal;font-size:13px}
  .tn-act:hover{background:rgba(159,216,255,.2);border-color:rgba(159,216,255,.55)}
  .tn-act:active{transform:scale(.96)}
  .tn-ft{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:2px;border-top:1px solid rgba(255,255,255,.07)}
  .tn-copy{border:0;border-radius:999px;background:#ffd34d;color:#241a00;font:900 10.5px system-ui;padding:5px 12px;cursor:pointer;white-space:nowrap}
  .tn-copy:hover{filter:brightness(1.08)}
  .tn-ft small{font:600 9.5px/1.2 system-ui;color:#8fa3c7}
  .tn-badge{position:absolute;left:50%;top:62px;transform:translateX(-50%);z-index:7;display:none;align-items:center;gap:6px;padding:3px 11px;border-radius:999px;background:rgba(10,16,28,.86);border:1px solid rgba(255,211,77,.5);color:#ffe89a;font:800 10.5px system-ui;white-space:nowrap;pointer-events:none}
  .tn-badge.on{display:inline-flex}
  .tn-badge.inl{position:static;transform:none;margin-left:4px;padding:4px 10px;font:800 11px system-ui;letter-spacing:0;text-transform:none}
  .tn-badge.host{pointer-events:auto;cursor:pointer}
  .tn-badge.paused{border-color:#ff6a5a;color:#ffd0c8}
  .ig-tune{position:absolute;top:7px;right:54px;z-index:9;width:38px;height:38px;border-radius:50%;padding:0;margin:0;
    border:1px solid rgba(255,255,255,.25);background:rgba(12,18,30,.85);color:#ffd34d;font:18px/1 system-ui,sans-serif;
    box-shadow:0 4px 14px rgba(0,0,0,.4);cursor:pointer;display:none;align-items:center;justify-content:center;pointer-events:auto;
    transition:background .15s,border-color .15s,box-shadow .15s}
  .ig-tune.on{display:inline-flex}
  .ig-tune:hover,.ig-tune.open{background:rgba(30,40,64,.95);border-color:rgba(255,211,77,.75);box-shadow:0 4px 16px rgba(255,211,77,.28)}
  .ig-tune.open{background:rgba(255,211,77,.22);border-color:#ffd34d}
  .ig-tune .tdot{position:absolute;top:2px;right:2px;width:8px;height:8px;border-radius:50%;background:#ffd34d;box-shadow:0 0 6px #ffd34d;display:none;pointer-events:none}
  .ig-tune.tuned .tdot{display:block}`;
  document.head.appendChild(style);

  const el = document.createElement('div');
  el.className = 'tn';
  const rowHtml = ([k, ico, label, tip]) => {
    const [, lo, hi] = TUNE_SPEC[k];
    return `<div class="tn-k" data-k="${k}" title="${tip}"><i>${ico}</i><b>${label}</b><code></code><button type="button" data-reset="${k}" title="Reset to default">↺</button>
      <div class="tn-tr"><s style="--d:${((TUNE_DEFAULTS[k] - lo) / (hi - lo)) * 100}%"></s><input type="range" min="${lo}" max="${hi}" step="any" data-k="${k}"></div></div>`;
  };
  const [hordeSec, heroSec, econSec] = SECTIONS;
  el.innerHTML = `<div class="tn-hd" title="Drag to move · double-click to collapse"><b>🎛️ HOST TUNING</b><em data-f="mode">LOCAL</em><button type="button" class="tn-ib" data-f="min" title="Collapse">▾</button><button type="button" class="tn-ib" data-f="x" title="Close (F9 / Esc)">✕</button></div>
  <div class="tn-bd">
    <div class="tn-top">
      <div class="tn-statbox">
        <div class="tn-live"><span>Time<b data-f="t">0:00</b></span><span>Wave<b data-f="wv">—</b></span><span>Alive<b data-f="alive">0</b></span><span data-f="dfw">Diff<b data-f="df">⚔️</b></span></div>
        <div class="tn-ramp" title="Bar = opening ramp progress · number = spawn volume right now"><span>Spawn power</span><u><i data-f="rbar"></i></u><b data-f="ramp">100%</b></div>
      </div>
      <div class="tn-togs">
        <button type="button" class="tn-pause" data-f="pause"></button>
        <div class="tn-god" data-f="god" title="Heroes take no damage"><b>🛡️ God mode</b><u></u></div>
      </div>
    </div>
    <div class="tn-row">${PRESETS.map(([id, ico, label]) => `<button type="button" class="tn-pill" data-preset="${id}">${ico} ${label}</button>`).join('')}<button type="button" class="tn-pill" data-f="resetAll" title="Every knob back to default (also un-pauses)">↺ Reset all</button></div>
    <div class="tn-cols">
      <div class="tn-col">
        <div class="tn-sec"><span>${hordeSec[0]}</span></div>
        ${hordeSec[1].map(rowHtml).join('')}
      </div>
      <div class="tn-col">
        <div class="tn-sec"><span>${heroSec[0]}</span></div>
        ${heroSec[1].map(rowHtml).join('')}
        <div class="tn-sec" style="margin-top:4px"><span>${econSec[0]}</span></div>
        ${econSec[1].map(rowHtml).join('')}
      </div>
    </div>
    <div class="tn-acts">${ACTIONS.map(([id, ico, label]) => `<button type="button" class="tn-act" data-act="${id}"><i>${ico}</i><span>${label}</span></button>`).join('')}</div>
    <div class="tn-ft"><button type="button" class="tn-copy" data-f="copy">📋 Copy settings</button><small>This match only — resets on new run · <b>F9</b> toggles</small></div>
  </div>`;
  const badge = document.createElement('div');
  badge.className = 'tn-badge';
  stage.append(el);
  const q = (s) => el.querySelector(s);
  const F = (k) => el.querySelector(`[data-f="${k}"]`);
  const ROWS = SECTIONS.flatMap(([, rows]) => rows);
  const rowEls = Object.fromEntries(ROWS.map((r) => [r[0], { row: q(`.tn-k[data-k="${r[0]}"]`), inp: q(`input[data-k="${r[0]}"]`), out: q(`.tn-k[data-k="${r[0]}"] code`), fmt: r[5], step: r[4] }]));

  // Keep game hotkeys, camera zoom & click-to-move from reacting to the panel
  for (const ev of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'wheel', 'touchstart']) {
    el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    badge.addEventListener(ev, (e) => { if (badge.classList.contains('host')) e.stopPropagation(); }, { passive: true });
  }

  let btn = null;
  btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'ig-tune'; btn.innerHTML = '🎛️<i class="tdot"></i>';
  btn.title = 'Host Live Tuning (F9) — pause spawns, dial enemy & hero knobs for this match';
  btn.setAttribute('aria-label', 'Host Live Tuning (F9)');
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.onclick = (e) => { e.stopPropagation(); toggle(); };
  stage.appendChild(btn);
  if (mountBtn) { badge.classList.add('inl'); mountBtn.appendChild(badge); } else stage.append(badge);

  // ---- network sync (dedicated host: server applies knobs; relay host: guests just mirror the values)
  let netT = 0, netDirty = false;
  const queueNet = () => {
    if (netT) { netDirty = true; return; }
    if (netOn()) net().sendTune?.({ ...TUNE });
    netT = setTimeout(() => { netT = 0; if (netDirty) { netDirty = false; queueNet(); } }, 140);
  };
  const apply = (patch) => { setTune(patch); queueNet(); paint(); };

  const paint = () => {
    for (const [k, r] of Object.entries(rowEls)) {
      const [, lo, hi] = TUNE_SPEC[k], v = TUNE[k];
      if (+r.inp.value !== v) r.inp.value = v;
      r.inp.style.setProperty('--p', ((v - lo) / (hi - lo)) * 100 + '%');
      r.out.textContent = r.fmt(v);
      r.row.classList.toggle('chg', Math.abs(v - TUNE_DEFAULTS[k]) > 1e-9);
    }
    const p = F('pause');
    p.classList.toggle('on', TUNE.paused);
    p.innerHTML = TUNE.paused ? '▶ Resume spawns <small>· portals on hold</small>' : '⏸ Pause spawns <small>· fight keeps running</small>';
    F('god').classList.toggle('on', TUNE.godMode);
    for (const [id, , , preset] of PRESETS) {
      const want = { ...TUNE_DEFAULTS, ...preset };
      el.querySelector(`[data-preset="${id}"]`).classList.toggle('on', ROWS.every(([k]) => Math.abs(TUNE[k] - want[k]) < 1e-9));
    }
    btn?.classList.toggle('open', el.classList.contains('on'));
  };

  const lastVal = {};
  for (const [k, r] of Object.entries(rowEls)) {
    r.inp.addEventListener('input', () => {
      const v = Math.round(+r.inp.value / r.step) * r.step;
      if (v !== lastVal[k]) { lastVal[k] = v; apply({ [k]: +v.toFixed(3) }); }
    });
    r.inp.addEventListener('change', () => r.inp.blur());
    r.inp.addEventListener('pointerup', () => setTimeout(() => r.inp.blur(), 0));
    r.inp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [, lo, hi] = TUNE_SPEC[k], dir = e.deltaY < 0 ? 1 : -1;
      apply({ [k]: +Math.min(hi, Math.max(lo, Math.round(TUNE[k] / r.step) * r.step + dir * r.step)).toFixed(3) });
    }, { passive: false });
    r.inp.addEventListener('dblclick', () => apply({ [k]: TUNE_DEFAULTS[k] }));
  }
  el.querySelectorAll('[data-reset]').forEach((b) => (b.onclick = () => { apply({ [b.dataset.reset]: TUNE_DEFAULTS[b.dataset.reset] }); sfx.ping?.(0.9); }));
  F('pause').onclick = () => { apply({ paused: !TUNE.paused }); sfx.ping?.(TUNE.paused ? 0.8 : 1.2); toast?.(TUNE.paused ? '<b>⏸ Spawns paused</b> · the fight keeps running' : '<b>▶ Spawns resumed</b>', '#ffd34d'); };
  F('god').onclick = () => { apply({ godMode: !TUNE.godMode }); sfx.ping?.(1.1); };
  el.querySelectorAll('[data-preset]').forEach((b) => (b.onclick = () => {
    const preset = PRESETS.find((p) => p[0] === b.dataset.preset)[3];
    apply({ ...TUNE_DEFAULTS, paused: TUNE.paused, godMode: TUNE.godMode, ...preset });
    sfx.ping?.(1.05);
  }));
  F('resetAll').onclick = () => { apply({ ...TUNE_DEFAULTS }); sfx.ping?.(0.9); };

  // ---- quick actions (dedicated host asks the server; Solo / relay host drives the local sim)
  const levelUp = (c) => {
    const H = c.hero, lvl0 = H?.lvl || 1;
    for (let i = 0; i < 4 && H && H.lvl === lvl0; i++) c.addXp?.(Math.max(1, Math.ceil((H.need || 22) - (H.xp || 0)) + 1));
    if (H && H.lvl === lvl0) toast?.('<b>Level capped</b> · upgrade the Command Post tier to go higher', '#ffd34d');
  };
  const LOCAL_ACTS = {
    wave: (c) => (c.devNextWave ? c.devNextWave() : c.attract?.wave?.()),
    clear: (c) => (c.devClearMobs ? c.devClearMobs() : toast?.('Clear enemies needs the latest combat build', '#ff8a7a')),
    lord: (c) => c.callWarlord?.(),
    res: () => econ?.give?.(50),
    xp: (c) => levelUp(c),
  };
  el.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => {
    const c = combat(); if (!c || !isHost()) return;
    if (dedicated()) net().sendTune?.(null, b.dataset.act);
    else LOCAL_ACTS[b.dataset.act]?.(c);
    sfx.ping?.(1.15);
  }));

  // ---- copy the producer's numbers (only what differs from default) so they can be baked in
  const copyText = async (txt) => {
    try { await navigator.clipboard.writeText(txt); return true; } catch { /* fall back below */ }
    const ta = document.createElement('textarea'); ta.value = txt; ta.style.cssText = 'position:fixed;left:-9999px;opacity:0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); return ok;
  };
  const curDiff = () => (netOn() ? net().state.diff : combat()?.run?.diff) || 'standard';
  F('copy').onclick = async () => {
    const c = combat();
    const txt = JSON.stringify({ diff: curDiff(), len: c?.run?.len || 0, t: Math.round(c?.run?.t || 0), tune: tuneDiff(TUNE) });
    const ok = await copyText(txt);
    F('copy').textContent = ok ? '✅ Copied!' : '⚠️ Copy failed';
    setTimeout(() => { F('copy').textContent = '📋 Copy settings'; }, 1400);
    toast?.(ok ? `<b>📋 Tuning copied</b> · <code>${txt.replace(/[<>&]/g, '')}</code>` : 'Clipboard blocked — see console', ok ? '#7dffa0' : '#ff8a7a');
    if (!ok) console.info('[tuning]', txt);
  };

  // ---- open / close / drag / collapse
  const open = () => {
    if (!isHost() || !inRun()) return false;
    // dock just left of the minimap column (unless the producer dragged it somewhere)
    const mini = stage.querySelector('.wx-mini');
    if (!el.style.left && mini && stage.clientWidth > 900) el.style.right = Math.round(stage.getBoundingClientRect().right - mini.getBoundingClientRect().left + 8) + 'px';
    el.classList.add('on'); paint(); refresh(); sfx.ping?.(1.2); return true;
  };
  const close = () => { if (!el.classList.contains('on')) return; el.classList.remove('on'); paint(); sfx.ping?.(0.9); };
  const toggle = () => (el.classList.contains('on') ? close() : open());
  F('x').onclick = close;
  const setMin = (v) => { el.classList.toggle('min', v); F('min').textContent = v ? '▸' : '▾'; };
  F('min').onclick = () => setMin(!el.classList.contains('min'));
  badge.addEventListener('click', () => { if (badge.classList.contains('host')) open(); });
  const hd = q('.tn-hd');
  hd.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) setMin(!el.classList.contains('min')); });
  hd.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const sr = stage.getBoundingClientRect(), r = el.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
    const mv = (ev) => {
      const x = Math.min(sr.width - r.width - 4, Math.max(4, ev.clientX - sr.left - ox));
      const y = Math.min(sr.height - 40, Math.max(56, ev.clientY - sr.top - oy));
      el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.right = 'auto';
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'F9' && !e.repeat) {
      if (!el.classList.contains('on') && !(isHost() && inRun())) return;
      e.preventDefault(); e.stopImmediatePropagation(); toggle(); return;
    }
    if (e.key === 'Escape' && el.classList.contains('on')) { e.preventDefault(); e.stopImmediatePropagation(); close(); }
  }, true);

  // ---- live readouts (~4 Hz) + match-only lifetime
  const refresh = () => {
    const c = combat(); if (!c?.run) return;
    const R = c.run, df = getDifficulty(curDiff());
    F('t').textContent = fmtT(R.t || 0);
    const ws = c.waveShort?.() || '';
    F('wv').textContent = (/^W(\d+)/.exec(ws)?.[1]) || (ws.split(' ')[0] || '—');
    F('wv').parentElement.title = ws;
    F('alive').textContent = String(c.comingCount?.() ?? 0);
    F('df').textContent = df.ico; F('dfw').title = `${df.label} — ${df.tip}`;
    const ramp = rampMul(R.t || 0, R.len || 180, TUNE), vol = ramp * TUNE.spawnMul * (df.vol ?? 1);
    F('rbar').style.setProperty('--p', Math.round(ramp * 100) + '%');
    const T = rampSecFor(R.len || 180, TUNE);
    F('ramp').textContent = TUNE.paused ? '⏸ HELD' : `${pct(vol)}${ramp < 0.999 && T > 0 ? ` · ${fmtT(Math.max(0, T - (R.t || 0)))}` : ''}`;
    F('mode').textContent = dedicated() ? 'SERVER' : netOn() ? 'RELAY HOST' : 'SOLO';
  };
  const paintBadge = () => {
    const host = isHost(), active = inRun();
    const remote = netOn() && !host ? net().state.tune : null;
    const t = host ? TUNE : remote;
    const tuned = !!t && Object.keys(tuneDiff(t)).length > 0;
    // host: the Tune pill itself shows "tuned"; the badge is only a loud reminder for held spawns / god mode
    const on = active && !!t && !el.classList.contains('on') && (host ? (t.paused || t.godMode) : tuned);
    if (btn) btn.classList.toggle('tuned', host && tuned);
    badge.classList.toggle('on', on);
    badge.classList.toggle('host', on && host);
    badge.classList.toggle('paused', !!t?.paused);
    if (on) badge.textContent = host ? [t.paused && '⏸ Spawns paused', t.godMode && '🛡️ God mode'].filter(Boolean).join(' · ') : `🎛️ Host tuning${t.paused ? ' · ⏸ spawns paused' : ''}${t.godMode ? ' · 🛡️ god' : ''}`;
  };
  const newMatch = () => {
    resetTune();
    const remote = netOn() && !isHost() ? net().state.tune : null;
    if (remote) setTune(remote);
    for (const k of Object.keys(lastVal)) delete lastVal[k];
    paint();
  };
  let acc = 0, wasOn = false, lastT = 0;
  onTick((dt) => {
    const c = combat(), on = !!c?.run?.on, t = c?.run?.t || 0;
    if (on !== wasOn || (on && t + 2 < lastT)) newMatch();
    wasOn = on; lastT = t;
    acc -= dt; if (acc > 0) return; acc = 0.25;
    const host = isHost(), active = inRun();
    btn?.classList.toggle('on', host && active);
    if (el.classList.contains('on') && (!host || !active)) close();
    if (el.classList.contains('on')) refresh();
    paintBadge();
  });
  paint();

  const api = { open, close, toggle, isHost, get isOpen() { return el.classList.contains('on'); } };
  window.__tuning = api;
  return api;
};
