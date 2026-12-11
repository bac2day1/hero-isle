// Purpose-built AAA In-Game HUD:
// - Unified 40px Top Bar + 4px Team XP progress line (always live — never stuck at zeros!)
// - Top-Right Minimap Wave & Match Timer header (snapped cleanly to minimap width)
// - Dual-State Top-Left Squad & Mission Frame (press L or click header to toggle Compact <-> Expanded)
import { onTick, sfx, camera, V } from './fx-core.js';
import { heroIconSvg } from './fx-heroes.js';
import { SQUAD_MODES, squadCmd, setSquadMode, getHeroRole, cycleHeroRole } from './fx-ai.js';
import { getDifficulty } from '../sim/mutators.js';
import { postTierOf, heroCapForPost } from '../sim/progression.js';
import { RES } from '../sim/world-gen.js';

const ROLE_BADGE = { auto: '', defend: '🛡', gather: '🪓', rally: '🧲' };
const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
const dirArrow = (dx, dz) => ARROWS[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8];
const statusIcon = (s = '', dead = false, pct = 100) => {
  if (dead) return '💀';
  if (pct < 35) return '⚠️';
  const t = s.toLowerCase();
  if (/reviv|heal|regroup/.test(t)) return '🏥';
  if (/fight|boss|warlord|kite|guard|portal|defend|hold/.test(t)) return '⚔️';
  if (/chop|mine|wood|stone|ore|deliver|gather|carry/.test(t)) return '🪵';
  if (/build|repair/.test(t)) return '🔨';
  if (/gem|chest/.test(t)) return '💎';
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
  .ig-bar{position:absolute;left:0;right:0;top:0;z-index:8;height:52px;display:none;align-items:center;justify-content:space-between;gap:14px;
    padding:0 58px 0 16px;background:rgba(10,16,28,.90);color:#eaf1ff;font:600 15px/1 system-ui,sans-serif;
    backdrop-filter:blur(8px);pointer-events:none;overflow:visible}
  body.in-run .ig-bar{display:flex}
  .ig-badge{display:inline-flex;align-items:center;gap:8px;font:900 14.5px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#7dffa0;white-space:nowrap;flex:none}
  .ig-badge i{width:8px;height:8px;border-radius:50%;background:#7dffa0;box-shadow:0 0 8px #7dffa0}
  .ig-diff{font:800 12.5px system-ui;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,.12);color:#ffd34d;margin-left:4px}
  .ig-ev{font:800 12.5px system-ui;padding:4px 10px;border-radius:999px;background:rgba(255,100,100,.24);border:1px solid rgba(255,120,120,.5);color:#ffd0d6;margin-left:6px;display:none}
  .ig-ev.on{display:inline-flex;align-items:center;gap:5px}
  .ig-center{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:14px;white-space:nowrap;min-width:0;overflow:visible}
  .ig-sep{width:1px;height:20px;background:rgba(255,255,255,.22);flex:none}
  .ig-kv{display:inline-flex;align-items:center;gap:12px;white-space:nowrap}
  .ig-kv > span{display:inline-flex;align-items:center;gap:5px;font-size:16.5px}
  .ig-kv b{color:#fff;font-weight:800;font-size:15.5px;font-variant-numeric:tabular-nums}
  .ig-res{display:inline-flex;align-items:center;gap:10px;white-space:nowrap;font-weight:700}
  .ig-res > span{display:inline-flex;align-items:center;gap:4px;font-size:15px}
  .ig-res b{color:#fff;font-weight:800;font-size:15px;font-variant-numeric:tabular-nums}
  .hi-tip{position:relative;pointer-events:auto;cursor:help;padding:5px 7px;margin:-5px -4px;border-radius:8px;transition:background .1s ease}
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
  .ig-xp{position:absolute;left:0;right:0;top:52px;height:5px;z-index:7;display:none;background:rgba(10,16,28,.88);border-bottom:1px solid rgba(159,216,255,.22);pointer-events:none}
  body.in-run .ig-xp{display:block}
  .ig-xp u{display:block;height:100%;width:0;background:linear-gradient(90deg,#2a9bd8,#7dffa0);transition:width .25s ease-out}

  .ig-minibar{position:absolute;right:10px;top:64px;z-index:6;display:none;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;
    padding:5px 9px;border-radius:9px 9px 0 0;background:rgba(10,16,28,.84);border:1px solid rgba(159,216,255,.22);border-bottom:none;
    color:#eaf1ff;font:800 12px/1 system-ui,sans-serif;pointer-events:none;white-space:nowrap}
  body.in-run .ig-minibar{display:flex}
  .ig-minibar .wv{color:#ffb98a}

  /* Dual-State Top-Left Party & Tactical Frame (Compact default <-> Expanded on click or L) */
  .sq-wrap{position:absolute;left:10px;top:64px;z-index:6;width:194px;display:none;flex-direction:column;gap:4px;pointer-events:none;font-family:system-ui,sans-serif;transition:width .16s ease}
  .sq-wrap.exp{width:262px}
  body.in-run .sq-wrap.on{display:flex}
  .sq-hdr{pointer-events:auto;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;border-radius:9px;background:rgba(10,16,28,.86);border:1px solid rgba(159,216,255,.22);color:#eaf2ff;cursor:pointer;user-select:none}
  .sq-hdr:hover{border-color:rgba(159,216,255,.45)}
  .sq-hdr b{font:900 10.5px system-ui;letter-spacing:.06em;color:#9fd8ff;display:inline-flex;align-items:center;gap:5px}
  .sq-hdr .st-pill{padding:1px 6px;border-radius:999px;background:rgba(125,255,160,.16);border:1px solid rgba(125,255,160,.4);color:#7dffa0;font:800 9.5px system-ui}
  .sq-hdr .tog{font:800 9.5px ui-monospace,monospace;color:#8fa3c7}
  .sq-bar{pointer-events:auto;display:none;grid-template-columns:repeat(5,1fr);gap:3px;padding:4px;background:rgba(10,16,28,.86);border:1px solid rgba(159,216,255,.22);border-radius:9px}
  .sq-wrap.exp .sq-bar.has-ai{display:grid}
  .sq-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;border:1px solid transparent;border-radius:7px;background:rgba(255,255,255,.06);color:#dce8ff;font:700 9px/1 system-ui,sans-serif;padding:4px 2px;cursor:pointer;white-space:nowrap;transition:background .12s,border-color .12s}
  .sq-btn:hover{background:rgba(159,216,255,.16);border-color:rgba(159,216,255,.35)}
  .sq-btn.on{background:#7dffa0;color:#081610;border-color:#7dffa0}
  .sq-btn i{font-style:normal;font-size:12px;line-height:1}
  .sq-btn kbd{font:800 8px ui-monospace,monospace;opacity:.75}
  .sq-list{pointer-events:auto;display:flex;flex-direction:column;gap:3px;background:rgba(10,16,28,.64);border:1px solid rgba(159,216,255,.16);border-radius:10px;padding:4px 5px}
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
  .sq-hint{font:600 9px system-ui;opacity:.65;text-align:center;padding-top:3px;border-top:1px solid rgba(255,255,255,.08);color:#9eb0d0}`;
  document.head.appendChild(style);

  // Unified Top HUD Bar (large readable stats + instant hover info popovers!)
  const topBar = document.createElement('div');
  topBar.className = 'ig-bar';
  topBar.innerHTML = `<span class="ig-badge"><i></i><span>HERO ISLE</span><span class="ig-diff hi-tip" data-f="diff" data-tip="Difficulty Tier — scales enemy health, damage & wave size">⚔ Standard</span><span class="ig-ev hi-tip" data-f="ev" data-tip="Active Island Event or Wave Mutator"></span></span>
    <div class="ig-center">
      <span class="ig-kv">
        <span class="hi-tip" data-f="postW" data-tip="Command Post — Fortress tier & health. Keep it alive to hold the island!">🏰<b data-f="post">—</b></span>
        <span class="hi-tip" data-f="lvW" data-tip="Team Level — Shared squad level. Upgrade Command Post to unlock higher caps (6 → 12 → 20)">⭐<b data-f="lv">1</b></span>
        <span class="hi-tip" data-f="baseW" data-tip="Fortifications Built — Active Towers (T) and Castle Walls (W). Press B to build">🗼<b data-f="base">0</b></span>
      </span>
      <span class="ig-sep"></span>
      <span class="ig-res" data-f="res"></span>
      <span class="ig-sep"></span>
      <span class="ig-kv">
        <span class="hi-tip" data-tip="Enemies Defeated — Total monsters slain by heroes and towers this run">💀<b data-f="kills">0</b></span>
        <span class="hi-tip" data-tip="Enemies Alive — Active monsters currently attacking or marching on the island">⚔<b data-f="alive">0</b></span>
      </span>
    </div>`;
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
  const bar = document.createElement('div');
  bar.className = 'sq-bar';
  const list = document.createElement('div');
  list.className = 'sq-list';
  const recBtn = document.createElement('button');
  recBtn.className = 'sq-rec';
  recBtn.type = 'button';
  recBtn.title = 'Squad Recall (Y) — Teleport all living AI teammates directly to your side (2:00 cooldown)';
  recBtn.onclick = (e) => { e.stopPropagation(); combat()?.recallBots?.(); };
  const goalBox = document.createElement('div');
  goalBox.className = 'sq-goal';
  const objBox = document.createElement('div');
  objBox.className = 'sq-obj';
  wrap.append(hdr, bar, list, recBtn, goalBox, objBox);
  const edgeLayer = document.createElement('div');
  edgeLayer.className = 'sq-edge';
  stage.append(topBar, xpLine, miniBar, wrap, edgeLayer);

  const toggleExpand = () => {
    expanded = !expanded;
    wrap.classList.toggle('exp', expanded);
    sfx.ping?.(expanded ? 1.15 : 0.92);
  };
  hdr.onclick = (e) => { e.stopPropagation(); toggleExpand(); };

  const f = (k) => topBar.querySelector(`[data-f="${k}"]`) || xpLine.querySelector(`[data-f="${k}"]`) || miniBar.querySelector(`[data-f="${k}"]`);
  const syncMini = () => {
    const m = stage.querySelector('.wx-mini');
    if (m) miniBar.style.width = m.getBoundingClientRect().width + 'px';
    window.__syncDock?.();
  };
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
    if (!active) { wrap.classList.remove('on'); return; }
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
      ? `Team Level ${H0.lvl} (Capped at ${lvCap} — Upgrade Command Post to Tier ${postTier + 1}!)`
      : `Team Level ${H0.lvl || 1} (${Math.round(H0.xp || 0)} / ${Math.round(H0.need || 22)} XP · Cap ${lvCap})`;
    f('xp').style.width = `${Math.min(100, Math.round(((H0.xp || 0) / Math.max(1, H0.need || 16)) * 100))}%`;
    const p = econ?.post, st = econ?.stock || {};
    f('post').textContent = p?.built ? `${postTierOf(postTier).badge} · ${Math.round((p.hp / Math.max(1, econ.postMax)) * 100)}%` : p ? 'Building…' : 'No Post';
    f('postW').dataset.tip = p?.built
      ? `Command Post (${postTierOf(postTier).badge}) — ${Math.ceil(p.hp)} / ${econ.postMax} HP · Defend it to hold the island!`
      : 'Command Post — Place & build your fortress (B) to unlock towers & higher hero levels';
    const bList = build?.list?.() || [];
    const twN = bList.filter((s) => s.type !== 'wall' && !s.dead).length;
    const wlN = bList.filter((s) => s.type === 'wall' && !s.dead).length;
    f('base').textContent = `${twN}T·${wlN}W`;
    f('baseW').dataset.tip = `Fortifications — ${twN} active Tower${twN === 1 ? '' : 's'} & ${wlN} Castle Wall${wlN === 1 ? '' : 's'} (Press B to build)`;
    const resKeys = ['wood', 'stone', 'copper', 'iron', 'silver', 'gold'];
    const resSig = resKeys.map((k) => st[k] || 0).join(',');
    if (f('res').dataset.sig !== resSig) {
      f('res').dataset.sig = resSig;
      f('res').innerHTML = resKeys.map((k) => {
        const n = st[k] || 0, r = RES[k], ico = iconSvg ? iconSvg(k, r.color, 19) : '';
        return `<span class="hi-tip" data-tip="${r.name} (${n}) — ${RES_TIP[k]}" style="opacity:${n > 0 ? 1 : 0.45}">${ico}<b>${n}</b></span>`;
      }).join('');
    }
    f('kills').textContent = fmtN(c.run.kills || 0);
    f('alive').textContent = String(c.comingCount?.() ?? 0);
    f('wv').textContent = c.waveShort?.() || 'W1';
    f('time').textContent = fmt(c.run.t || 0);

    // Always render Dual-State Top-Left Party & Tactical Frame during active run
    wrap.classList.add('on');
    const hasAi = c.players.some((q) => q.ai);
    bar.classList.toggle('has-ai', hasAi);
    const curMode = SQUAD_MODES.find((x) => x.id === squadCmd.mode) || SQUAD_MODES[0];
    hdr.innerHTML = `<b>⚔ SQUAD${hasAi ? ` <span class="st-pill">${curMode.ico} ${curMode.label}</span>` : ''}</b><span class="tog">${expanded ? '▾ L' : '▸ L'}</span>`;

    const rows = c.botStatus?.() || [];
    const meEnt = world?.leader?.() || { x: 0, z: 0 };
    const sr = stage.getBoundingClientRect(), pv = V();
    let sosHtml = '', sosGoal = '';
    list.innerHTML = '';
    c.players.forEach((P, idx) => {
      const b = rows[idx]; if (!b) return;
      const pct = b.dead ? 0 : Math.max(0, Math.min(100, Math.round((b.hp / Math.max(1, b.max)) * 100)));
      const dpsTxt = b.dps >= 100 ? Math.round(b.dps) : b.dps >= 10 ? b.dps.toFixed(0) : b.dps.toFixed(1);
      const isMe = idx === 0 && !P.ai;
      const rl = P.ai ? getHeroRole(P) : 'auto';
      const perksN = Object.values(P.perks || {}).reduce((s, v) => s + v, 0);
      const ent = P.host ? meEnt : P.ent;
      const dx = ent ? ent.x - meEnt.x : 0, dz = ent ? ent.z - meEnt.z : 0, dd = Math.round(Math.hypot(dx, dz));
      const locTxt = !isMe && dd >= 4 ? `${dirArrow(dx, dz)}${dd}u` : '';
      const actIco = isMe ? '⭐' : statusIcon(b.status, b.dead, pct);
      if (!isMe && (b.dead || pct < 35) && !sosGoal) {
        sosGoal = b.dead ? `🚨 Revive ${b.name} (${locTxt || 'nearby'})!` : `⚠️ Help ${b.name} (${pct}% · ${locTxt || 'nearby'})`;
      }
      // Screen-edge SOS arrow pointer when a downed or low-HP teammate is off-screen!
      if (!isMe && ent && (b.dead || pct < 40) && sr.width > 100) {
        pv.set(ent.x, 1.4, ent.z).project(camera);
        const off = pv.z > 1 || pv.x < -0.94 || pv.x > 0.94 || pv.y < -0.94 || pv.y > 0.94;
        if (off) {
          let nx = pv.z > 1 ? -pv.x : pv.x, ny = pv.z > 1 ? -pv.y : pv.y;
          const m = Math.max(Math.abs(nx), Math.abs(ny), 0.001);
          nx = (nx / m) * 0.88; ny = (ny / m) * 0.84;
          const sx = Math.round((nx * 0.5 + 0.5) * sr.width), sy = Math.round((-ny * 0.5 + 0.5) * sr.height);
          sosHtml += `<div class="sq-ptr${b.dead ? ' dead' : ''}" style="left:${sx}px;top:${sy}px;--c:${b.dead ? '#ff5a4a' : '#ffb83a'}">${b.dead ? '💀 REZ' : '⚠️'} ${b.name} · ${dd}u ${dirArrow(dx, dz)}</div>`;
        }
      }
      const btn = document.createElement('button');
      btn.className = `sq-row${isMe ? ' me' : ''}${b.dead ? ' dead' : ''}${!b.dead && pct < 35 ? ' low' : ''}`;
      btn.style.setProperty('--c', b.color);
      btn.title = isMe ? 'Your Hero' : `${b.name} — ${b.status} · Role: ${rl.toUpperCase()} (click to lock Auto / Defend / Gather / Rally)`;
      btn.innerHTML = `<b>${heroIconSvg(b.file, 14, b.color)}<span>${b.name}${isMe ? ' · YOU' : ''}${ROLE_BADGE[rl] ? ' ' + ROLE_BADGE[rl] : ''}</span><span class="act">${actIco}</span></b><small>${b.dead ? '💀 REZ' : pct + '%'}${locTxt ? `<span class="loc">${locTxt}</span>` : ''}</small><div class="hp"><u style="width:${pct}%"></u></div><div class="sq-sub"><em>${isMe ? 'Player' : b.status}</em><span>${dpsTxt}/s · Lv ${b.lvl || 1}${perksN ? ` · ${perksN}p` : ''}</span></div>`;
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
    edgeLayer.innerHTML = sosHtml;

    // Show Squad Recall button whenever AI hero bots are present in a player run!
    const showRecall = hasAi && !c.run.allBots && !c.run.ghost;
    recBtn.style.display = showRecall ? 'flex' : 'none';
    if (showRecall) {
      const cd = c.recallCd || 0;
      recBtn.classList.toggle('cd', cd > 0);
      recBtn.innerHTML = cd > 0
        ? `<span>⚡ Recall Bots</span><span style="font-family:ui-monospace,monospace">⏱ ${fmt(Math.ceil(cd))}</span>`
        : `<span>⚡ Recall Bots to Me</span><kbd>Y</kbd>`;
    }

    // Single calm Next-Objective compass line right below the squad list (never flashing mid-screen!)
    const postLow = p?.built && !p.dead && (p.hp / Math.max(1, econ.postMax)) < 0.5;
    let nextGoal = '';
    if (postLow) nextGoal = '🚨 Defend & Repair Command Post (H)!';
    else if (sosGoal) nextGoal = sosGoal;
    else if (!p) nextGoal = '🎯 Place Command Post (B)';
    else if (!p.built) nextGoal = '🎯 Gather Wood/Stone & Build Post (F)';
    else if (postTier === 1) nextGoal = twN < 4 ? `🎯 Build Towers (${twN}/4) · B` : '🎯 Mine Copper/Iron → T2 Keep (B)';
    else if (postTier === 2) nextGoal = (c.run.hunt?.minis || 0) < 1 ? '🎯 Hunt Mini-Boss & Mine Silver → T3 (B)' : '🎯 Upgrade → T3 Citadel (B)';
    else if (c.run.extract) nextGoal = '🎯 Hold Extraction Circle!';
    else nextGoal = '🎯 Rally Squad (F5) · Slay Colossus';
    goalBox.textContent = nextGoal;
    goalBox.classList.toggle('sos', postLow || !!sosGoal);

    if (expanded) {
      const hunt = c.run.hunt || {};
      const nextTier = postTier < 3 ? `Upgrade → ${postTierOf(postTier + 1).name} (B)` : 'Max Citadel (Lv 20)';
      objBox.innerHTML = `
        <div class="sq-obj-r"><span>🏰 Base Tier</span><b>${postTierOf(postTier).badge}</b></div>
        <div class="sq-obj-r"><span>🎯 Next Tech</span><b style="color:#7dffa0">${nextTier}</b></div>
        <div class="sq-obj-r"><span>☠️ Mini-Bosses</span><b>${hunt.minis || 0} / 5</b></div>
        <div class="sq-obj-r"><span>🌀 Portals Sealed</span><b>${hunt.portals || 0} / 6</b></div>
        <div class="sq-hint">${hasAi ? 'F1–F5 squad stance · Click hero to lock role · L to collapse' : 'Press L to collapse'}</div>`;
    }
  });

  return { issue, paintBar, toggleExpand };
};

