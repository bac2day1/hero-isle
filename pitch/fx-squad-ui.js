// Props.html-inspired floating glass-pill Squad Command Bar for Hero Isle.
// Lets the player command AI hero teammates with 1 click or F1-F5 (Auto, Focus Target, Defend Base, Gather & Build, Rally to Me),
// and click any individual AI teammate chip to lock/cycle their personal role (Auto / Defend / Gather / Rally).
import { onTick, sfx } from './fx-core.js';
import { heroIconSvg, ROSTER } from './fx-heroes.js';
import { SQUAD_MODES, squadCmd, setSquadMode, getHeroRole, cycleHeroRole } from './fx-ai.js';

const ROLE_BADGE = { auto: '', defend: '🛡', gather: '🪓', rally: '🧲' };

export const initSquadBar = ({ stage, combat, toast }) => {
  const style = document.createElement('style');
  style.textContent = `
  .sq-wrap{position:absolute;left:10px;top:52px;z-index:5;display:none;flex-direction:column;gap:6px;pointer-events:none;font-family:system-ui,sans-serif;max-width:340px}
  .sq-wrap.on{display:flex}
  .sq-bar{pointer-events:auto;display:flex;flex-wrap:wrap;gap:4px;padding:4px;background:rgba(10,16,28,.82);border:1px solid rgba(159,216,255,.22);border-radius:999px;backdrop-filter:blur(6px);box-shadow:0 6px 20px rgba(0,0,0,.35)}
  .sq-btn{display:inline-flex;align-items:center;gap:4px;border:1px solid transparent;border-radius:999px;background:rgba(255,255,255,.07);color:#dce8ff;font:700 11px system-ui,sans-serif;padding:4px 9px;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s}
  .sq-btn:hover{background:rgba(159,216,255,.16);border-color:rgba(159,216,255,.35)}
  .sq-btn.on{background:#7dffa0;color:#081610;border-color:#7dffa0}
  .sq-btn kbd{font:800 9px ui-monospace,monospace;opacity:.65;padding:0 2px}
  .sq-btn.on kbd{opacity:.85}
  .sq-list{pointer-events:auto;display:flex;flex-wrap:wrap;gap:4px}
  .sq-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 8px 3px 5px;border-radius:999px;background:rgba(10,16,28,.76);border:1px solid rgba(255,255,255,.16);color:#eaf2ff;font:700 11px system-ui,sans-serif;cursor:pointer;backdrop-filter:blur(4px);transition:border-color .12s}
  .sq-chip:hover{border-color:#ffd34d}
  .sq-chip.dead{opacity:.42}
  .sq-chip .hp{width:26px;height:4px;border-radius:999px;background:rgba(255,255,255,.16);overflow:hidden}
  .sq-chip .hp u{display:block;height:100%;background:var(--c,#7dffa0)}
  .sq-chip .rl{font-size:11px;line-height:1}
  body.attract .sq-wrap{display:none !important}`;
  document.head.appendChild(style);

  const wrap = document.createElement('div');
  wrap.className = 'sq-wrap';
  const bar = document.createElement('div');
  bar.className = 'sq-bar';
  const list = document.createElement('div');
  list.className = 'sq-list';
  wrap.append(bar, list);
  stage.appendChild(wrap);

  const issue = (id) => {
    setSquadMode(id);
    const m = SQUAD_MODES.find((x) => x.id === id);
    sfx.ping?.(1.18);
    if (m) toast?.(`<b>Squad: ${m.ico} ${m.label}</b> · ${m.tip}`, '#7dffa0');
    paintBar();
  };

  const paintBar = () => {
    bar.innerHTML = SQUAD_MODES.map((m) =>
      `<button class="sq-btn${squadCmd.mode === m.id ? ' on' : ''}" data-sq="${m.id}" title="${m.tip} (${m.key})">${m.ico} ${m.label} <kbd>${m.key}</kbd></button>`
    ).join('');
    bar.querySelectorAll('[data-sq]').forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); issue(b.dataset.sq); };
    });
  };
  paintBar();

  // F1-F5 hotkeys for instant mid-combat group commands
  window.addEventListener('keydown', (e) => {
    if (!wrap.classList.contains('on') || /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '')) return;
    const m = SQUAD_MODES.find((x) => x.key === e.code);
    if (m) { e.preventDefault(); issue(m.id); }
  });

  let acc = 0, lastSig = '';
  onTick((dt) => {
    acc -= dt; if (acc > 0) return; acc = 0.25;
    const c = combat();
    const show = !!(c?.on && !c.run.allBots && !c.run.over && !c.run.picking && c.players.some((p) => p.ai));
    wrap.classList.toggle('on', show);
    if (!show) return;
    const ais = c.players.filter((p) => p.ai);
    const sig = squadCmd.mode + '|' + ais.map((p) => `${p.id}:${Math.round((p.H.hp / Math.max(1, p.H.max)) * 20)}:${p.H.dead ? 1 : 0}:${getHeroRole(p)}`).join(',');
    if (sig === lastSig) return;
    lastSig = sig;
    list.innerHTML = '';
    for (const P of ais) {
      const f = P.ent?.file || c.run.look?.[P.H.name] || 'Knight.glb';
      const r = ROSTER.find((x) => x.file === f) || ROSTER[0];
      const pct = P.H.dead ? 0 : Math.max(0, Math.min(100, Math.round((P.H.hp / Math.max(1, P.H.max)) * 100)));
      const rl = getHeroRole(P);
      const chip = document.createElement('button');
      chip.className = 'sq-chip' + (P.H.dead ? ' dead' : '');
      chip.style.setProperty('--c', r.color);
      chip.title = `${r.label} · Role: ${rl.toUpperCase()} (click to cycle Auto / Defend / Gather / Rally)`;
      chip.innerHTML = `${heroIconSvg(r.file, 14, r.color)}<span>${r.label}</span><span class="hp"><u style="width:${pct}%"></u></span>${ROLE_BADGE[rl] ? `<span class="rl">${ROLE_BADGE[rl]}</span>` : ''}`;
      chip.onclick = (e) => {
        e.stopPropagation();
        const nxt = cycleHeroRole(P);
        sfx.ping?.(1.3);
        toast?.(`<b>${r.label}</b> locked to <b>${nxt.toUpperCase()}</b>`, r.color);
        lastSig = '';
      };
      list.appendChild(chip);
    }
  });

  return { issue, paintBar };
};
