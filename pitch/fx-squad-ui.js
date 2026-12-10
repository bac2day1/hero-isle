// Purpose-built AAA In-Game HUD (matching the clean Demo Top Bar & Top-Left Squad Panel):
// - Unified 40px Top Bar + 4px Team XP progress line (Post HP, Team Level, Towers/Walls/Bots, Resources, Kills/Alive, Active Event/Mutator)
// - Top-Right Minimap Wave & Match Timer header (snapped cleanly to minimap width)
// - Top-Left Squad Panel: single-row F1-F5 Stance Bar (Auto / Focus / Defend / Gather / Rally) + clean vertical Hero Bars with 1-click per-bot role locks.
import { onTick, sfx } from './fx-core.js';
import { heroIconSvg, ROSTER } from './fx-heroes.js';
import { SQUAD_MODES, squadCmd, setSquadMode, getHeroRole, cycleHeroRole } from './fx-ai.js';
import { getDifficulty } from './sim/mutators.js';
import { postTierOf, heroCapForPost } from './sim/progression.js';

const ROLE_BADGE = { auto: '', defend: '🛡', gather: '🪓', rally: '🧲' };
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

export const initSquadBar = ({ stage, combat, econ, build, bots, world, toast }) => {
  const style = document.createElement('style');
  style.textContent = `
  .ig-bar{position:absolute;left:0;right:0;top:0;z-index:6;height:40px;display:none;align-items:center;
    padding:0 52px 0 12px;background:rgba(10,16,28,.86);color:#eaf1ff;font:600 11.5px/1 system-ui,sans-serif;
    backdrop-filter:blur(8px);pointer-events:none}
  body.in-run .ig-bar{display:flex}
  .ig-badge{display:inline-flex;align-items:center;gap:6px;font:900 11.5px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#7dffa0;white-space:nowrap}
  .ig-badge i{width:7px;height:7px;border-radius:50%;background:#7dffa0;box-shadow:0 0 8px #7dffa0}
  .ig-diff{font:800 10px system-ui;padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.1);color:#ffd34d;margin-left:2px}
  .ig-ev{font:800 10px system-ui;padding:2px 8px;border-radius:999px;background:rgba(255,100,100,.22);border:1px solid rgba(255,120,120,.45);color:#ffd0d6;margin-left:6px;display:none}
  .ig-ev.on{display:inline-flex;align-items:center;gap:4px}
  .ig-center{position:absolute;left:50%;transform:translateX(-50%);display:inline-flex;align-items:center;gap:10px;white-space:nowrap}
  .ig-sep{width:1px;height:14px;background:rgba(255,255,255,.18);flex:none}
  .ig-kv{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}
  .ig-kv span{display:inline-flex;align-items:center;gap:3px}.ig-kv b{color:#fff;font-weight:800}
  .ig-res{display:inline-flex;align-items:center;gap:7px;white-space:nowrap;font-weight:700}
  .ig-xp{position:absolute;left:0;right:0;top:40px;height:4px;z-index:6;display:none;background:rgba(10,16,28,.88);border-bottom:1px solid rgba(159,216,255,.18);pointer-events:none}
  body.in-run .ig-xp{display:block}
  .ig-xp u{display:block;height:100%;width:0;background:linear-gradient(90deg,#2a9bd8,#7dffa0);transition:width .25s ease-out}

  .ig-minibar{position:absolute;right:10px;top:52px;z-index:5;display:none;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;
    padding:5px 9px;border-radius:9px 9px 0 0;background:rgba(10,16,28,.82);border:1px solid rgba(159,216,255,.22);border-bottom:none;
    color:#eaf1ff;font:800 11px/1 system-ui,sans-serif;backdrop-filter:blur(4px);pointer-events:none;white-space:nowrap}
  body.in-run .ig-minibar{display:flex}
  .ig-minibar .wv{color:#ffb98a}

  .sq-wrap{position:absolute;left:10px;top:52px;z-index:5;width:206px;display:none;flex-direction:column;gap:5px;pointer-events:none;font-family:system-ui,sans-serif}
  body.in-run .sq-wrap.on{display:flex}
  .sq-bar{pointer-events:auto;display:grid;grid-template-columns:repeat(5,1fr);gap:3px;padding:4px;background:rgba(10,16,28,.82);border:1px solid rgba(159,216,255,.22);border-radius:10px;backdrop-filter:blur(6px)}
  .sq-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;border:1px solid transparent;border-radius:7px;background:rgba(255,255,255,.06);color:#dce8ff;font:700 9.5px/1 system-ui,sans-serif;padding:4px 2px;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s}
  .sq-btn:hover{background:rgba(159,216,255,.16);border-color:rgba(159,216,255,.35)}
  .sq-btn.on{background:#7dffa0;color:#081610;border-color:#7dffa0}
  .sq-btn i{font-style:normal;font-size:13px;line-height:1}
  .sq-btn kbd{font:800 8px ui-monospace,monospace;opacity:.7}
  .sq-list{pointer-events:auto;display:flex;flex-direction:column;gap:3px;background:rgba(10,16,28,.52);border:1px solid rgba(159,216,255,.16);border-radius:10px;padding:5px 6px;backdrop-filter:blur(4px)}
  .sq-row{display:grid;grid-template-columns:1fr auto;gap:1px 5px;padding:3px 5px;border-radius:6px;background:rgba(12,20,34,.52);border-left:2.5px solid var(--c,#9fd8ff);color:#eaf2ff;text-align:left;cursor:pointer;border-top:0;border-right:0;border-bottom:0;font:600 10px/1.15 system-ui,sans-serif}
  .sq-row:hover{background:rgba(30,48,78,.7)}
  .sq-row.me{background:rgba(255,211,77,.12);cursor:default}
  .sq-row.dead{opacity:.42}
  .sq-row b{font:800 10px system-ui;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sq-row small{font:800 9.5px system-ui;color:var(--c,#9fd8ff);text-align:right}
  .sq-row .hp{grid-column:1/3;height:3px;border-radius:2px;background:rgba(255,255,255,.16);overflow:hidden;margin:1px 0}
  .sq-row .hp u{display:block;height:100%;background:var(--c,#7dffa0);transition:width .2s}
  .sq-row.low .hp u{background:#ff5a4a}
  .sq-row em{font-style:normal;font:600 9px system-ui;opacity:.82;color:#cfe0ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sq-row .dps{font:700 9px ui-monospace,Consolas,monospace;color:#8fa6cc;text-align:right;white-space:nowrap}
  .sq-hint{font:600 8.5px system-ui;opacity:.55;text-align:center;padding-top:2px;border-top:1px solid rgba(255,255,255,.09);color:#cfe0ff}`;
  document.head.appendChild(style);

  // Unified Top HUD Bar
  const topBar = document.createElement('div');
  topBar.className = 'ig-bar';
  topBar.innerHTML = `<span class="ig-badge"><i></i><span>HERO ISLE</span><span class="ig-diff" data-f="diff">⚔ Standard</span><span class="ig-ev" data-f="ev"></span></span>
    <div class="ig-center">
      <span class="ig-kv"><span title="Command Post HP">🏰<b data-f="post">—</b></span><span title="Team Level">⭐<b data-f="lv">1</b></span></span>
      <span class="ig-sep"></span>
      <span class="ig-kv"><span title="Towers">🗼<b data-f="tw">0</b></span><span title="Walls">🧱<b data-f="wl">0</b></span><span title="Helper bots">🤖<b data-f="bots">0</b></span></span>
      <span class="ig-sep"></span>
      <span class="ig-res" data-f="res"></span>
      <span class="ig-sep"></span>
      <span class="ig-kv"><span title="Enemies defeated">☠<b data-f="kills">0</b></span><span title="Enemies alive">⚔<b data-f="alive">0</b></span></span>
    </div>`;
  const xpLine = document.createElement('div');
  xpLine.className = 'ig-xp';
  xpLine.innerHTML = '<u data-f="xp"></u>';
  const miniBar = document.createElement('div');
  miniBar.className = 'ig-minibar';
  miniBar.innerHTML = '<span class="wv" data-f="wv">W1 · 0:42</span><span>⏱ <b data-f="time">0:00</b></span>';

  const wrap = document.createElement('div');
  wrap.className = 'sq-wrap';
  const bar = document.createElement('div');
  bar.className = 'sq-bar';
  const list = document.createElement('div');
  list.className = 'sq-list';
  wrap.append(bar, list);
  stage.append(topBar, xpLine, miniBar, wrap);

  const f = (k) => topBar.querySelector(`[data-f="${k}"]`) || xpLine.querySelector(`[data-f="${k}"]`) || miniBar.querySelector(`[data-f="${k}"]`);
  const syncMini = () => { const m = stage.querySelector('.wx-mini'); if (m) miniBar.style.width = m.getBoundingClientRect().width + 'px'; };
  new ResizeObserver(syncMini).observe(stage);

  const issue = (id) => {
    setSquadMode(id);
    const m = SQUAD_MODES.find((x) => x.id === id);
    (sfx.squadFlag || sfx.ping)?.();
    if (m) toast?.(`<b>Squad: ${m.ico} ${m.label}</b> · ${m.tip}`, '#7dffa0');
    paintBar();
  };

  const paintBar = () => {
    bar.innerHTML = SQUAD_MODES.map((m) =>
      `<button class="sq-btn${squadCmd.mode === m.id ? ' on' : ''}" data-sq="${m.id}" title="${m.label} (${m.key}) — ${m.tip}"><i>${m.ico}</i><kbd>${m.key}</kbd></button>`
    ).join('');
    bar.querySelectorAll('[data-sq]').forEach((b) => {
      b.onclick = (e) => { e.stopPropagation(); issue(b.dataset.sq); };
    });
  };
  paintBar();

  window.addEventListener('keydown', (e) => {
    if (!document.body.classList.contains('in-run') || /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '')) return;
    const m = SQUAD_MODES.find((x) => x.key === e.code);
    if (m) { e.preventDefault(); issue(m.id); }
  });

  let acc = 0;
  onTick((dt) => {
    acc -= dt; if (acc > 0) return; acc = 0.25;
    const c = combat();
    const active = !!(c?.on && !c.run.allBots && !c.run.picking);
    if (!active) { wrap.classList.remove('on'); return; }
    syncMini();

    // Update unified Top Bar
    const df = getDifficulty(c.run.diff);
    f('diff').textContent = `${df.ico} ${df.label}`;
    const evEl = f('ev');
    const evTxt = c.run.event ? `${c.run.event.ico} ${c.run.event.title} ${Math.ceil(c.run.event.left)}s` : (c.run.mut ? `${c.run.mut.ico} ${c.run.mut.label}` : '');
    evEl.textContent = evTxt; evEl.classList.toggle('on', !!evTxt);
    const H0 = c.hero || {};
    const postTier = build?.level || 1;
    const lvCap = heroCapForPost(postTier);
    f('lv').textContent = H0.lvl >= lvCap && postTier < 3 ? `${H0.lvl}/${lvCap}🔒` : String(H0.lvl || 1);
    f('xp').style.width = `${Math.min(100, Math.round(((H0.xp || 0) / Math.max(1, H0.need || 16)) * 100))}%`;
    const p = econ?.post, st = econ?.stock || {};
    f('post').textContent = p?.built ? `${postTierOf(postTier).badge} · ${Math.round((p.hp / Math.max(1, econ.postMax)) * 100)}%` : p ? '…' : '—';
    const bList = build?.list?.() || [];
    f('tw').textContent = String(bList.filter((s) => s.type !== 'wall' && !s.dead).length);
    f('wl').textContent = String(bList.filter((s) => s.type === 'wall' && !s.dead).length);
    f('bots').textContent = String((bots?.bots?.() || []).filter((b) => b.state !== 'dead').length);
    const resKeys = [['wood', '🪵'], ['stone', '🪨'], ['copper', '🟠'], ['iron', '⚙️'], ['silver', '🪙'], ['gold', '👑']];
    f('res').innerHTML = resKeys.filter(([k]) => (st[k] || 0) > 0 || k === 'wood' || k === 'stone').map(([k, ic]) => `<span>${ic}${st[k] || 0}</span>`).join('');
    f('kills').textContent = String(c.run.kills || 0);
    f('alive').textContent = String(c.comingCount?.() ?? 0);
    f('wv').textContent = c.waveShort?.() || 'W1';
    f('time').textContent = fmt(c.run.t || 0);

    // Update Top-Left Squad Panel (shows when team > 1)
    const hasTeam = c.players.length > 1;
    wrap.classList.toggle('on', hasTeam);
    if (!hasTeam) return;
    const hasAi = c.players.some((q) => q.ai);
    bar.style.display = hasAi ? 'grid' : 'none';
    const rows = c.botStatus?.() || [];
    list.innerHTML = '';
    c.players.forEach((P, idx) => {
      const b = rows[idx]; if (!b) return;
      const pct = b.dead ? 0 : Math.max(0, Math.min(100, Math.round((b.hp / Math.max(1, b.max)) * 100)));
      const dpsTxt = b.dps >= 100 ? Math.round(b.dps) : b.dps >= 10 ? b.dps.toFixed(0) : b.dps.toFixed(1);
      const isMe = idx === 0 && !P.ai;
      const rl = P.ai ? getHeroRole(P) : 'auto';
      const btn = document.createElement('button');
      btn.className = `sq-row${isMe ? ' me' : ''}${b.dead ? ' dead' : ''}${!b.dead && pct < 35 ? ' low' : ''}`;
      btn.style.setProperty('--c', b.color);
      btn.title = isMe ? 'Your Hero' : `${b.name} · Role: ${rl.toUpperCase()} (click to cycle Auto / Defend / Gather / Rally)`;
      btn.innerHTML = `<b>${heroIconSvg(b.file, 13, b.color)}<span>${b.name}${isMe ? ' · YOU' : ''}${ROLE_BADGE[rl] ? ' ' + ROLE_BADGE[rl] : ''}</span></b><small>${b.dead ? 'DOWN' : pct + '%'}</small><div class="hp"><u style="width:${pct}%"></u></div><em>${isMe ? 'Player' : b.status}</em><span class="dps">${dpsTxt} dps</span>`;
      if (P.ai) {
        btn.onclick = (e) => {
          e.stopPropagation();
          const nxt = cycleHeroRole(P);
          sfx.ping?.(1.3);
          toast?.(`<b>${b.name}</b> locked to <b>${nxt.toUpperCase()}</b>`, b.color);
        };
      }
      list.appendChild(btn);
    });
    if (hasAi) {
      const hint = document.createElement('div');
      hint.className = 'sq-hint';
      hint.textContent = 'F1–F5 squad · Click hero to lock role';
      list.appendChild(hint);
    }
  });

  return { issue, paintBar };
};

