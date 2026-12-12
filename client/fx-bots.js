// Helper bots (roadmap step 5): small workers bought at the Command Post. Left alone they do whatever the base needs most
// (fix damaged pieces, finish building sites, then gather the resource you are lowest on). Anyone can send one somewhere with the order wheel (C).
// Bots do not fight, but they can be hurt: enemies that reach one chew on it, so a bot runs home when an enemy gets close (unless it was told to Defend,
// which makes it hold the spot you ordered it to and fix what it can reach). A bot that is lost has to be bought again; resting at the Command Post heals it.
// Shift-click queues a to-do; bots an ability summoned belong to that player only.
import { V, onTick, sparks, ring, popText, sfx, debris, holdTool, dropTool, carryLoad, releaseLoad } from './fx-core.js';
import { RES, DIRS, isWalkable, canStep, hexDist } from '../sim/world-gen.js';
import { TOOL, toolFile } from './fx-economy.js';
import { bus } from './fx-bus.js';
import { gaitRate, groundSpeed } from './ground-gait.js';

import { MAX_BOTS, BOT_HP, HELPER_FILES as FILES, botCost } from '../sim/shop.js';
export { MAX_BOTS, botCost };
const METAL = ['copper', 'iron', 'silver', 'gold'];
export const RES_ORDER_KEYS = ['wood', 'stone', 'copper', 'iron', 'silver', 'gold', 'gems'];
export const ORDERS = [
  { id: 'wood', icon: '🪓', name: 'Chop Wood', ord: { role: 'harvest', pref: 'wood', left: 3 } },
  { id: 'stone', icon: '⛏️', name: 'Mine Stone', ord: { role: 'harvest', pref: 'stone', left: 3 } },
  { id: 'copper', icon: '🟠', name: 'Mine Copper', ord: { role: 'harvest', pref: 'copper', left: 3 } },
  { id: 'iron', icon: '🔷', name: 'Mine Iron', ord: { role: 'harvest', pref: 'iron', left: 3 } },
  { id: 'silver', icon: '⚪', name: 'Mine Silver', ord: { role: 'harvest', pref: 'silver', left: 3 } },
  { id: 'gold', icon: '🟡', name: 'Mine Gold', ord: { role: 'harvest', pref: 'gold', left: 3 } },
  { id: 'res_gems', icon: '💜', name: 'Mine Gems', ord: { role: 'harvest', pref: 'gems', left: 3 } },
  { id: 'ore', icon: '🪙', name: 'Any Ore', ord: { role: 'harvest', pref: 'ore', left: 3 } },
  { id: 'gems', icon: '💎', name: 'XP Gems', ord: { role: 'gems', left: Infinity } },
  { id: 'build', icon: '🔨', name: 'Build sites', ord: { role: 'build', left: 2 } },
  { id: 'repair', icon: '🔧', name: 'Repair', ord: { role: 'repair', left: 3 } },
  { id: 'follow', icon: '🧭', name: 'Follow me', ord: { role: 'follow', left: Infinity } },
  { id: 'defend', icon: '🛡️', name: 'Defend here', ord: { role: 'defend', left: Infinity } },
  { id: 'auto', icon: '🤖', name: 'Auto', ord: { role: 'auto', left: Infinity } },
];
const TASK_ORDER_IDS = ['gems', 'build', 'repair', 'follow', 'defend', 'auto'];
const RES_ICON = { wood: '🪓', stone: '🪨', copper: '🟠', iron: '⚙️', silver: '⚪', gold: '🟡', gems: '💎', ore: '⛏️' };
const botTask = (b, iconSvg) => {
  if (b.state === 'dead') return { k: 'dead', icon: '💀', label: 'Lost' };
  const jt = b.job?.type || b.tjob || '';
  const rk = b.carry?.kind || b.job?.ref?.node?.kind || b.job?.ref?.kind || b.tkind || (b.ord?.role === 'harvest' ? b.ord.pref : '') || '';
  const resMeta = rk && RES[rk];
  const resGlyph = (sz = 13) => (resMeta && iconSvg ? iconSvg(rk, resMeta.color, sz) : (RES_ICON[rk] || '⛏️'));
  if (b.carry) return { k: 'del:' + rk, icon: `📦${resGlyph(12)}`, label: `Delivering ${resMeta ? resMeta.name : rk}` };
  if (jt === 'build' || b.ord?.role === 'build') return { k: 'build', icon: '🏗️', label: 'Building site' };
  if (jt === 'repair' || b.ord?.role === 'repair' || b.anim === 'Hammering') return { k: 'repair', icon: '🔧', label: 'Repairing' };
  if (jt === 'harvest' || b.ord?.role === 'harvest' || b.anim === 'Chopping' || b.anim === 'Pickaxing') {
    const k0 = rk || (b.anim === 'Chopping' ? 'wood' : 'ore');
    const nm = RES[k0]?.name || 'Ore';
    return { k: 'harv:' + k0, icon: k0 === 'wood' ? '🪓' : resGlyph(13), label: k0 === 'wood' ? 'Chopping Wood' : `Mining ${nm}` };
  }
  if (jt === 'gems' || b.ord?.role === 'gems') return { k: 'gems', icon: '💎', label: 'Collecting XP Gems' };
  if (jt === 'guard' || b.ord?.role === 'defend') return { k: 'defend', icon: '🛡️', label: 'Defending area' };
  if (jt === 'follow' || b.ord?.role === 'follow') return { k: 'follow', icon: '👣', label: 'Following hero' };
  if (jt === 'home') return { k: 'home', icon: '🏃', label: 'Returning to Post' };
  if (b.ord?.role === 'auto') return { k: 'auto', icon: '🤖', label: 'Auto' };
  return { k: 'idle', icon: '💤', label: 'Idle at Post' };
};
const auto = () => ({ role: 'auto', left: Infinity });
const key = (t) => t.q + ',' + t.r;

export const initBots = (cx) => {
  const { ui, css, toast, addChip, iconSvg, getLeader, active, tileAt, gY, getW, makeBot } = cx;
  const C = () => cx.combat(), EC = () => cx.econ(), BD = () => cx.build();
  const bots = [], pool = [], listeners = [], chips = [], black = new WeakMap(), pending = new Map();
  let gen = 0, wheelOpen = false, wheelKey = '', buying = 0, nextId = 0, sel = 0, preloaded = false; // sel: the bot id the wheel commands (0 = whichever bot fits best)
  const preloadHelpers = () => {
    if (preloaded) return;
    preloaded = true;
    const me = gen;
    for (const f of FILES) {
      if (pool.some((p) => p.file === f) || bots.some((b) => b.file === f)) continue;
      makeBot(f).then((c0) => {
        if (me !== gen) return;
        c0.wrap.visible = false; c0.mixer.sleep = true; pool.push({ file: f, c: c0 });
      }).catch(() => {});
    }
  };
  const guest = () => bus.online && !bus.host;
  // whoever gave a bot its order is the one "follow me" follows (the host's own hero when the order came from the host)
  const fp = (b) => { const w = b.ord?.who; if (w != null && w !== bus.my) { const r = C()?.net?.remotes?.().find((q) => q.nid === w); if (r) return r; } return getLeader(); };
  const emit = (type, d) => { for (const f of listeners) f(type, d); };
  const live = () => { const c = C(); return active() && !!c?.on && !c.run.over && !!EC()?.post?.built && !EC().post.dead; };
  const postTile = () => EC()?.post?.t;

  css.textContent += `
  .bt-tab{--c:#6fe3d6;display:none}
  .bt-chip{transform:translate(-50%,-100%);background:rgba(12,18,30,.85);border:1px solid #6fe3d6;border-radius:8px;padding:1px 6px;font:800 11px system-ui,sans-serif;white-space:nowrap}
  .bt-chip.sel{background:#6fe3d6;color:#0b1220;box-shadow:0 0 12px #6fe3d6}
  .bt-wheel{width:392px;padding:12px;display:none;flex-direction:column;gap:9px;color:#eaf2ff;font:600 11.5px system-ui,sans-serif}
  .bt-hd{display:flex;justify-content:space-between;align-items:center;font:900 12.5px system-ui;color:#6fe3d6;letter-spacing:.06em}
  .bt-hd [data-x]{opacity:.68;font-weight:700;cursor:pointer;padding:2px 6px;border-radius:6px}.bt-hd [data-x]:hover{opacity:1;background:rgba(255,255,255,.1)}
  .bt-o.buy{width:100%;min-height:46px;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border-radius:12px;
    border:1.5px solid #ffd34d;background:linear-gradient(135deg,rgba(255,211,77,.18),rgba(255,211,77,.06));color:#fff;font:800 13px system-ui;cursor:pointer;text-align:left;
    box-shadow:inset 0 1px 0 rgba(255,255,255,.14),0 3px 10px rgba(0,0,0,.28);transition:transform .12s ease,background .14s ease,box-shadow .14s ease,border-color .14s ease}
  .bt-o.buy:not(.no):hover{transform:translateY(-2px);background:linear-gradient(135deg,rgba(255,211,77,.3),rgba(255,211,77,.12));box-shadow:0 8px 20px -6px rgba(255,211,77,.55),inset 0 1px 0 rgba(255,255,255,.22)}
  .bt-o.buy:not(.no):active{transform:translateY(1px) scale(.985);box-shadow:inset 0 2px 6px rgba(0,0,0,.45)}
  .bt-o.buy.no{opacity:.46;border-color:rgba(255,255,255,.18);background:rgba(255,255,255,.04);cursor:not-allowed}
  .bt-o.buy small{font:700 11px system-ui;color:#ffd34d;display:block;margin-top:1px}
  .bt-o.buy kbd{padding:3px 7px;border-radius:6px;background:rgba(255,211,77,.2);border:1px solid rgba(255,211,77,.45);color:#ffd34d;font:900 11px ui-monospace,monospace}
  .bt-ros{display:flex;gap:6px;flex-wrap:wrap}
  .bt-r{min-height:36px;display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:10px;border:1.5px solid rgba(255,255,255,.18);background:rgba(18,28,46,.92);color:#fff;font:800 11.5px system-ui;cursor:pointer;
    transition:transform .1s ease,border-color .12s ease,background .12s ease,box-shadow .12s ease}
  .bt-r:hover{transform:translateY(-1px);border-color:#6fe3d6;background:rgba(30,48,74,.96);box-shadow:0 4px 12px -4px rgba(111,227,214,.45)}
  .bt-r:active{transform:translateY(1px) scale(.97)}
  .bt-r.sel{border-color:#ffd34d;background:linear-gradient(135deg,rgba(255,211,77,.24),rgba(60,48,10,.92));box-shadow:0 0 12px -3px rgba(255,211,77,.5)}
  .bt-r.dead{opacity:.42;cursor:not-allowed}
  .bt-r b{color:#6fe3d6}.bt-r.sel b{color:#ffd34d}.bt-r .ic{display:inline-flex;align-items:center;font-size:15px;line-height:1}.bt-r small{opacity:.82;font-weight:800;color:#ffd34d}
  .bt-r u{display:inline-block;width:28px;height:5px;border-radius:3px;background:rgba(255,255,255,.18);overflow:hidden;vertical-align:middle}.bt-r u i{display:block;height:100%;background:#7dffa0}
  .bt-sec{display:flex;align-items:center;justify-content:space-between;font:850 10px system-ui;letter-spacing:.08em;text-transform:uppercase;color:#8fa3c7;margin-top:2px}
  .bt-grid{display:grid;gap:7px}
  .bt-rgrid{grid-template-columns:repeat(4,1fr)}
  .bt-tgrid{grid-template-columns:repeat(3,1fr)}
  .bt-o.ord{position:relative;min-height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:8px 6px 7px;border-radius:12px;
    border:1.5px solid rgba(255,255,255,.16);background:linear-gradient(180deg,rgba(255,255,255,.085),rgba(255,255,255,.035));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.08),0 2px 6px rgba(0,0,0,.24);
    color:#eaf2ff;font:800 11.5px/1.1 system-ui;cursor:pointer;text-align:center;
    transition:transform .12s cubic-bezier(.2,.8,.3,1),border-color .14s ease,background .14s ease,box-shadow .14s ease}
  .bt-o.ord:hover{transform:translateY(-2px);border-color:#6fe3d6;background:linear-gradient(180deg,rgba(111,227,214,.22),rgba(111,227,214,.08));
    box-shadow:0 8px 18px -6px rgba(111,227,214,.55),inset 0 1px 0 rgba(255,255,255,.18)}
  .bt-o.ord:active{transform:translateY(1px) scale(.96);box-shadow:inset 0 2px 6px rgba(0,0,0,.45)}
  .bt-o.ord:focus-visible,.bt-r:focus-visible,.bt-o.buy:focus-visible{outline:2px solid #ffd34d;outline-offset:1px}
  .bt-o.ord.act{border-color:#7dffa0;background:linear-gradient(180deg,rgba(125,255,160,.22),rgba(125,255,160,.07));box-shadow:0 0 14px -4px rgba(125,255,160,.55)}
  .bt-o.ord b{font-size:24px;line-height:1;display:grid;place-items:center;transition:transform .12s ease}
  .bt-o.ord:hover b{transform:scale(1.1)}
  .bt-o.ord span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
  .bt-o.ord i{position:absolute;top:5px;right:6px;padding:1px 5px;border-radius:5px;background:rgba(0,0,0,.38);border:1px solid rgba(255,255,255,.14);font:800 9.5px/1.2 ui-monospace,monospace;color:#cfe0ff;font-style:normal}
  .bt-o.res{min-height:66px;border-color:color-mix(in srgb,var(--rc,#6fe3d6) 42%,rgba(255,255,255,.14));background:linear-gradient(180deg,color-mix(in srgb,var(--rc,#6fe3d6) 15%,rgba(255,255,255,.04)),rgba(12,18,32,.86))}
  .bt-o.res:hover{border-color:var(--rc,#6fe3d6);background:linear-gradient(180deg,color-mix(in srgb,var(--rc,#6fe3d6) 28%,rgba(20,30,52,.94)),color-mix(in srgb,var(--rc,#6fe3d6) 10%,rgba(12,18,32,.92)));
    box-shadow:0 8px 18px -6px color-mix(in srgb,var(--rc,#6fe3d6) 65%,transparent),inset 0 1px 0 rgba(255,255,255,.18)}
  .bt-o.res.act{border-color:var(--rc,#6fe3d6);box-shadow:0 0 16px -4px color-mix(in srgb,var(--rc,#6fe3d6) 70%,transparent),inset 0 0 0 1px var(--rc,#6fe3d6)}
  .bt-wheel.nobots .bt-grid{opacity:.48}
  .bt-hp{display:block;height:4px;margin:2px -3px 1px;border-radius:2px;background:rgba(0,0,0,.55);overflow:hidden}.bt-hp i{display:block;height:100%;background:#7dffa0}
  .bt-st{font:700 11px system-ui;color:#9eb0d0;text-align:center;padding-top:2px}`;
  const wheel = document.createElement('div'); wheel.className = 'wx hi-drawer bt-wheel'; ui.appendChild(wheel);
  const tab = document.createElement('div'); tab.className = 'wx bt-tab'; tab.dataset.tip = 'Hire helper bots to chop, mine, build & repair'; tab.setAttribute('aria-label', 'Bots (C)');
  tab.innerHTML = cx.tray?.btn ? cx.tray.btn('bots', 'Bots', 'C') : '<span class="dk-i">🤖</span><span class="dk-k">C</span>';
  (cx.tray || ui).appendChild(tab); tab.onclick = (e) => { e.stopPropagation(); setWheel(!wheelOpen); };
  const costTxt = (c) => Object.keys(c).map((k) => `${c[k]} ${RES[k].name.toLowerCase()}`).join(', ');
  const TASK_SHORT = { gems: 'XP Gems', build: 'Build', repair: 'Repair', follow: 'Follow', defend: 'Defend', auto: 'Auto' };
  const TASK_ICON = { gems: '💎', build: '🏗️', repair: '🔧', follow: '👣', defend: '🛡️', auto: '🤖' };
  const taskOrders = TASK_ORDER_IDS.map((id) => ORDERS.find((o) => o.id === id)).filter(Boolean);
  wheel.innerHTML = `<div class="bt-hd"><span>🤖 HELPER BOTS</span><span data-x="1">C · Esc ✕</span></div><button type="button" class="bt-o buy" data-o="buy"><span><b class="bt-bt"></b><small class="bt-bc"></small></span><kbd class="bt-bk">9</kbd></button><div class="bt-ros"></div><div class="bt-sec"><span>⛏️ Gather Resources</span><small>Discovered deposits</small></div><div class="bt-grid bt-rgrid"></div><div class="bt-sec"><span>⚙️ Base &amp; Squad Orders</span><small>Keys 1–6</small></div><div class="bt-grid bt-tgrid">${taskOrders.map((o, i) => `<button type="button" class="bt-o ord" data-o="${o.id}" title="${o.name} (${i + 1})"><i>${i + 1}</i><b>${TASK_ICON[o.id] || o.icon}</b><span>${TASK_SHORT[o.id] || o.name}</span></button>`).join('')}</div><div class="bt-st"></div>`;
  const buyBtn = wheel.querySelector('.buy'), buyTitle = buyBtn.querySelector('.bt-bt'), buyCostEl = buyBtn.querySelector('.bt-bc'), buyKbd = buyBtn.querySelector('.bt-bk'), stEl = wheel.querySelector('.bt-st'), rosEl = wheel.querySelector('.bt-ros'), rGrid = wheel.querySelector('.bt-rgrid');
  let buyKey = '', rosKey = '', resKey = '';
  wheel.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target.closest('[data-x]')) { setWheel(false); return; }
    const r = e.target.closest('[data-b]'); if (r) { setSel(+r.dataset.b); return; }
    const b = e.target.closest('[data-o]'); if (!b) return; if (b.dataset.o === 'buy') buy(); else order(b.dataset.o, { queue: e.shiftKey });
  });
  const setSel = (id) => { sel = id; wheelKey = ''; rosKey = ''; sfx.ping?.(1.2); paintWheel(); };
  // [ ] or the left/right arrows step through the bots: 0 = "any bot", then each bot by number
  const stepSel = (d) => { const ids = [0, ...bots.filter((b) => b.state !== 'dead').map((b) => b.id)], i = Math.max(0, ids.indexOf(sel)); setSel(ids[(i + d + ids.length) % ids.length]); };
  const paintWheel = () => {
    const n = bots.length, nEff = n + buying, c = botCost(Math.min(nEff, MAX_BOTS - 1)), full = nEff >= MAX_BOTS, ok = !full && EC()?.canPay(c);
    if (sel && !bots.some((b) => b.id === sel && b.state !== 'dead')) sel = 0;
    const foundCounts = {};
    for (const e of EC()?.nodes?.() || []) {
      const rk = e.node?.kind;
      if (rk && (e.node?.amount || 0) > 0) foundCounts[rk] = (foundCounts[rk] || 0) + 1;
    }
    const foundList = RES_ORDER_KEYS.filter((rk) => foundCounts[rk] > 0);
    const bKey = nEff + '|' + ok + '|' + full;
    if (bKey !== buyKey) {
      buyKey = bKey;
      buyBtn.classList.toggle('no', !ok);
      buyTitle.textContent = full ? `🤖 Max Bots Reached (${Math.min(nEff, MAX_BOTS)}/${MAX_BOTS})` : `➕ Hire Helper Bot (${nEff}/${MAX_BOTS})`;
      buyCostEl.textContent = full ? '' : costTxt(c);
      buyKbd.style.display = full ? 'none' : '';
    }
    const k = n + '|' + buying + '|' + ok + '|' + sel + '|' + foundList.map((rk) => rk + ':' + foundCounts[rk]).join(',') + '|' + bots.map((b) => b.id + botTask(b, iconSvg).k + b.ord.role + (b.ord.pref || '') + b.queue.length + Math.round(b.hp / BOT_HP * 10) + b.state).join();
    if (k === wheelKey) return; wheelKey = k;
    wheel.classList.toggle('nobots', n === 0);
    const nextRosKey = n + '|' + buying + '|' + sel + '|' + bots.map((b) => b.id + botTask(b, iconSvg).k + b.queue.length + Math.round(b.hp / BOT_HP * 10) + b.state).join();
    if (nextRosKey !== rosKey) {
      rosKey = nextRosKey;
      const pendingPills = buying > 0 ? Array.from({ length: buying }, () => '<span class="bt-r" style="opacity:.75;cursor:default"><b>⏳</b>Hiring…</span>').join('') : '';
      rosEl.innerHTML = (n || buying) ? `<button type="button" class="bt-r ${sel ? '' : 'sel'}" data-b="0"><b>★</b>All</button>` + bots.map((b) => { const tk = botTask(b, iconSvg); return `<button type="button" class="bt-r ${sel === b.id ? 'sel' : ''} ${b.state === 'dead' ? 'dead' : ''}" data-b="${b.id}" title="Bot #${b.id} — ${tk.label}"><b>#${b.id}</b><span class="ic">${tk.icon}</span><u><i style="width:${Math.round(b.hp / BOT_HP * 100)}%"></i></u>${b.queue.length ? `<small>+${b.queue.length}</small>` : ''}</button>`; }).join('') + pendingPills : '';
    }
    const activeBots = sel ? bots.filter((b) => b.id === sel && b.state !== 'dead') : bots.filter((b) => b.state !== 'dead');
    const activeRes = new Set(activeBots.filter((b) => b.ord.role === 'harvest' && b.ord.pref).map((b) => b.ord.pref));
    const activeTask = new Set(activeBots.map((b) => b.ord.role));
    const nextResKey = foundList.map((rk) => rk + ':' + foundCounts[rk] + ':' + (activeRes.has(rk) ? 1 : 0)).join(',');
    if (nextResKey !== resKey) {
      resKey = nextResKey;
      rGrid.innerHTML = foundList.length
        ? foundList.map((rk) => {
            const oid = rk === 'gems' ? 'res_gems' : rk, meta = RES[rk] || { name: rk, color: '#6fe3d6' };
            const ico = iconSvg ? iconSvg(rk, meta.color, 26) : '⛏️';
            const isAct = activeRes.has(rk);
            return `<button type="button" class="bt-o ord res${isAct ? ' act' : ''}" data-o="${oid}" style="--rc:${meta.color}" title="Send ${sel ? 'Bot #' + sel : 'all bots'} to gather ${meta.name} (${foundCounts[rk]} found)"><i>${foundCounts[rk]}</i><b>${ico}</b><span>${meta.name}</span></button>`;
          }).join('')
        : '<div style="grid-column:1/-1;opacity:.65;font-size:11px;padding:8px 4px;text-align:center">Explore the island to reveal deposits!</div>';
    }
    wheel.querySelectorAll('.bt-tgrid [data-o]').forEach((btn) => { btn.classList.toggle('act', activeBots.length > 0 && activeTask.has(btn.dataset.o)); });
    stEl.textContent = n ? `${sel ? 'Commanding Bot #' + sel : 'Commanding All ' + n + ' Bots'} · Shift-click to queue` : 'Hire a helper bot above to automate gathering, building & repairs';
  };
  const setWheel = (on) => {
    const next = !!(on && live());
    if (next) window.__closeDrawers?.('bots');
    wheelOpen = next;
    wheel.style.display = wheelOpen ? 'flex' : 'none';
    tab.classList.toggle('open', wheelOpen);
    wheelKey = '';
    if (wheelOpen) paintWheel();
  };

  // ------------------------------------------------------------ walking over the hex grid
  const nbr = (t, k) => getW().map.get((t.q + DIRS[k][0]) + ',' + (t.r + DIRS[k][1]));
  const walkNear = (t) => { if (isWalkable(t)) return t; for (let k = 0; k < 6; k++) { const n = nbr(t, k); if (n && isWalkable(n)) return n; } return null; };
  const route = (a, goal) => {
    const prev = new Map([[key(a), null]]), q = [a];
    for (let i = 0; i < q.length && i < 6000; i++) {
      const t = q[i];
      if (goal(t)) { const out = []; for (let c = t; c; c = prev.get(key(c))) out.push(c); return out.reverse(); }
      for (let k = 0; k < 6; k++) { const n = nbr(t, k); if (!n || prev.has(key(n)) || !canStep(t, n, k)) continue; prev.set(key(n), t); q.push(n); }
    }
    return null;
  };
  const beside = (T) => (isWalkable(T) ? (t) => t === T : (t) => isWalkable(t) && hexDist(t.q, t.r, T.q, T.r) === 1);
  const setAnim = (b, name, o) => { if (b.anim !== name) { b.anim = name; b.c.play(name, { fade: 0.15, ...o }); } };

  // ------------------------------------------------------------ what a bot can do
  const heal = (S, amt) => {
    if (S.post) { const p = EC().post; p.hp = Math.min(EC().postMax, p.hp + amt); }
    else if (S.type === 'wall' && BD().healWallGroup) BD().healWallGroup(S, amt);
    else S.hp = Math.min(S.max, S.hp + amt);
  };
  const hurtList = () => [...(EC().structures() || []), ...(BD().structures() || [])];
  const busyOn = (b, type, ref) => bots.some((o) => o !== b && o.job?.type === type && o.job.ref === ref);
  const ok = (b, ref) => !(black.get(b)?.get(ref) > performance.now());
  const pickRepair = (b, frac, anchor) => {
    let best = null, bd = 1e9;
    for (const S of hurtList()) { if (S.hp >= S.max * frac - 1 || !ok(b, S) || busyOn(b, 'repair', S)) continue; if (anchor && Math.hypot(S.x - anchor.x, S.z - anchor.z) > 12) continue; const d = Math.hypot(S.x - b.x, S.z - b.z); if (d < bd) { bd = d; best = S; } }
    return best && { type: 'repair', ref: best };
  };
  const pickBuild = (b) => {
    let best = null, bd = 1e9;
    for (const S of BD().list()) { if (S.built || S.dead || !S.ready || !ok(b, S)) continue; const crowd = bots.filter((o) => o !== b && o.job?.ref === S).length; if (crowd >= 2) continue; const d = Math.hypot(S.x - b.x, S.z - b.z) + crowd * 6; if (d < bd) { bd = d; best = S; } }
    return best && { type: 'build', ref: best };
  };
  const pickHarvest = (b, pref) => {
    const st = EC().stock; let best = null, bs = 1e9;
    for (const e of EC().nodes()) {
      const k = e.node.kind; if (pref === 'ore' ? !METAL.includes(k) : pref && pref !== k) continue; if (!ok(b, e)) continue;
      const crowd = bots.filter((o) => o !== b && o.job?.ref === e).length; if (crowd >= 2) continue;
      const s = (pref ? 0 : st[k] + (METAL.includes(k) ? 10 : 0)) + Math.hypot(e.t.x - b.x, e.t.z - b.z) / 4 + crowd * 8;
      if (s < bs) { bs = s; best = e; }
    }
    return best && { type: 'harvest', ref: best };
  };

  const dropProp = (b) => { if (b.prop) { releaseLoad(b.prop); b.prop.parent?.remove(b.prop); b.prop = null; } };
  const loadProp = (b, kind) => TOOL[kind]?.prop && cx.inst(TOOL[kind].prop).then((o) => { cx.patchObj(o); if (!b.carry || b.carry.kind !== kind || b.prop || bots.indexOf(b) < 0) return; carryLoad(b.c, o); b.prop = o; });
  const nextOrder = (b) => { b.ord = b.queue.shift() || auto(); };
  const goal = (b, T, tail) => {
    const here = tileAt(b.x, b.z); if (!here) return false;
    const p = route(isWalkable(here) ? here : walkNear(here) || here, beside(T)); if (!p) return false;
    b.path = p.slice(1).map((t) => ({ x: t.x, z: t.z, t }));
    if (tail && p.length > 1) { const l = p[p.length - 1], f = p[p.length - 2], d = Math.hypot(f.x - l.x, f.z - l.z) || 1; if (isWalkable(T) && l === T) b.path.push({ x: l.x + (f.x - l.x) / d * 0.52, z: l.z + (f.z - l.z) / d * 0.52 }); }
    return true;
  };
  const pickGem = (b, maxR = 26) => {
    const gs = C()?.gems?.() || [];
    let best = null, bd = maxR;
    for (const p of gs) {
      if (p.st < 1) continue;
      const d = Math.hypot(p.x - b.x, p.z - b.z);
      if (d < bd && !C()?.mobsNear?.(p.x, p.z, 4.5)) { bd = d; best = p; }
    }
    return best && { type: 'gem', ref: best, x: best.x, z: best.z };
  };
  const start = (b, j) => {
    b.job = j; b.t = 0; let T = null, tail = false;
    if (j.type === 'harvest') { T = j.ref.t; tail = true; } else if (j.type === 'build' || j.type === 'repair') T = tileAt(j.ref.x, j.ref.z);
    else if (j.type === 'gem') T = tileAt(j.x, j.z);
    else if (j.type === 'deliver' || j.type === 'home') T = postTile();
    else if (j.type === 'follow') { const l = fp(b); T = tileAt(l.x, l.z); }
    else if (j.type === 'guard') T = tileAt(b.ord.x, b.ord.z);
    if (!T || !goal(b, T, tail)) { if (j.ref) { (black.get(b) || black.set(b, new Map()).get(b)).set(j.ref, performance.now() + 20000); } b.job = null; b.state = 'idle'; b.t = 0; return; }
    b.state = 'go';
  };
  // an awake enemy close to a bot (sleeping camp guards and enemies still rising from a portal do not count)
  const heroesDown = () => C().players.length > 0 && C().players.every((P) => P.H.dead);
  const threat = (b, r) => { const c = C(); if (!c?.mobs || !heroesDown()) return null; let best = null, bd = r * r; for (const m of c.mobs()) { if (m.state === 'dead' || m.state === 'spawn' || m.state === 'idle') continue; const d = (m.x - b.x) ** 2 + (m.z - b.z) ** 2; if (d < bd) { bd = d; best = m; } } return best; };
  const think = (b) => {
    b.path = []; if (b.carry) { start(b, { type: 'deliver' }); return; }
    const o = b.ord; let j = null;
    if (o.role !== 'defend' && threat(b, 8)) { b.state = 'idle'; b.t = 0; b.job = { type: 'home' }; start(b, b.job); return; }
    if (o.role === 'follow') j = { type: 'follow' };
    else if (o.role === 'defend') j = pickRepair(b, 1, o) || { type: 'guard' };
    else if (o.role === 'gems') j = pickGem(b, 42);
    else {
      if (o.role === 'repair' || o.role === 'auto') j = pickRepair(b, o.role === 'auto' ? 0.7 : 1);
      if (!j && (o.role === 'build' || o.role === 'auto')) j = pickBuild(b);
      const st = EC()?.stock;
      const starved = !st || (st.wood || 0) < 14 || (st.stone || 0) < 10;
      if (!j && o.role === 'auto' && !starved) j = pickGem(b, 18);
      if (!j && (o.role === 'harvest' || o.role === 'auto')) j = pickHarvest(b, o.pref || (starved ? ((st?.wood || 0) <= (st?.stone || 0) ? 'wood' : 'stone') : null));
    }
    if (!j) { if (o.role !== 'auto' && o.role !== 'gems') { popText(V(b.x, b.y + 1.6, b.z), 'NOTHING TO DO', { color: '#9fd8ff', size: 0.3 }); nextOrder(b); } b.state = 'idle'; b.t = 0; b.job = { type: 'home' }; start(b, b.job); return; }
    start(b, j);
  };
  const arrive = (b) => {
    const j = b.job; b.path = [];
    if (!j) { b.state = 'idle'; return; }
    b.t = 0; b.tick = 0;
    if (j.type === 'gem') {
      C()?.collectGemsNear?.(b.x, b.z, 3.8);
      b.state = 'think'; return;
    }
    if (j.type === 'deliver') {
      const k = b.carry.kind, n = b.carry.n; EC().pay({ [k]: n }, 1); b.carry = null; dropProp(b); const p = EC().post;
      const rp = C()?.resPop; if (rp) rp(p.t.x, p.t.y + 2.6, p.t.z, n, RES[k].name, RES[k].color, 'cp:' + k); else popText(V(p.t.x, p.t.y + 2.6, p.t.z), `+${n} ${RES[k].name}`, { color: RES[k].color, size: 0.45 }); ring(V(p.t.x, p.t.y + 0.1, p.t.z), { r: 1.6, color: 0xffe08a, life: 0.4, mult: 3 }); sfx.chime?.();
      if (b.ord.role === 'harvest' && --b.ord.left <= 0) nextOrder(b); b.state = 'think'; return;
    }
    if (j.type === 'home') { b.state = 'idle'; return; }
    if (j.type === 'follow' || j.type === 'guard') { b.state = 'hold'; return; }
    b.state = 'work'; const r = j.ref, x = r.x ?? r.t.x, z = r.z ?? r.t.z; b.ry = Math.atan2(x - b.x, z - b.z);
    setAnim(b, j.type === 'harvest' ? TOOL[r.node.kind].anim : 'Hammering');
  };

  const near = (b) => { const l = getLeader(); return Math.hypot(l.x - b.x, l.z - b.z) < 14; };
  const work = (b, dt) => {
    const j = b.job; b.t += dt; b.tick -= dt;
    if (j.type === 'harvest') {
      const e = j.ref, T = TOOL[e.node.kind];
      if (e.node.amount <= 0) { b.state = 'think'; return; }
      if (b.tick <= 0) { b.tick = 0.85; debris(V(e.t.x, e.t.y + 0.8, e.t.z), { n: 4, speed: 2.5, size: 0.07 }); if (near(b)) sfx.hammer?.(); }
      if (b.t >= T.time * 1.25) {
        const n = EC().take(e, T.n); if (n <= 0) { b.state = 'think'; return; }
        b.carry = { kind: e.node.kind, n }; b.anim = null; sparks(V(b.x, b.y + 1, b.z), { n: 8, speed: 2.5, color: 0xffe08a, mult: 4, life: 0.35 });
        loadProp(b, e.node.kind);
        b.state = 'think';
      }
    } else if (j.type === 'repair') {
      const S = j.ref; if ((!S.post && (S.dead || !S.built)) || (S.post && EC().post?.dead)) { b.state = 'think'; return; }
      heal(S, S.max * 0.13 * dt);
      if (b.tick <= 0) { b.tick = 0.7; sparks(V(S.x, (S.t?.y ?? 0) + 1.2, S.z), { n: 4, speed: 2, color: 0x9dffb8, mult: 4, life: 0.4 }); if (near(b)) sfx.hammer?.(); }
      if (S.hp >= S.max - 1) { popText(V(S.x, (S.t?.y ?? 0) + 2.4, S.z), 'FIXED', { color: '#9dffb8', size: 0.3 }); if (b.ord.role === 'repair' && --b.ord.left <= 0) nextOrder(b); b.state = 'think'; }
    } else if (j.type === 'build') {
      const S = j.ref; if (S.built || S.dead) { if (S.built && b.ord.role === 'build' && --b.ord.left <= 0) nextOrder(b); b.state = 'think'; }
    }
  };

  // ------------------------------------------------------------ online: guests only show the host's bots
  const puppet = (b, dt) => {
    if (b.tx === undefined) return;
    const k = Math.min(1, dt * 10); b.x += (b.tx - b.x) * k; b.z += (b.tz - b.z) * k;
    let da = b.try - b.ry; da = Math.atan2(Math.sin(da), Math.cos(da)); b.ry += da * Math.min(1, dt * 12);
    const clip = b.tanim || 'Idle_A';
    if (clip !== 'Running_A' && clip !== 'Idle_A') setAnim(b, clip);
  };
  bus.reg('bots', () => {
    if (guest()) return undefined;
    const a = bots.filter((b) => !b.spawning && b.state !== 'dead').map((b) => [b.id, +b.x.toFixed(2), +b.z.toFixed(2), +b.ry.toFixed(2), b.anim || 'Idle_A', b.carry ? b.carry.kind : 0, b.carry ? b.carry.n : 0, b.ord.role, Math.round(b.hp), b.ord.pref || 0, b.ord.x ?? 0, b.ord.z ?? 0, b.job?.type || 0, b.job?.ref?.node?.kind || b.job?.ref?.kind || 0]);
    return a.length ? a : undefined;
  }, (a) => {
    for (const [id, x, z, ry, anim, ck, cn, role, hp, pref, ax, az, jt, jk] of a) {
      const b = bots.find((q) => q.id === id); if (!b || b.state === 'dead') continue;
      b.tx = x; b.tz = z; b.try = ry; b.tanim = anim; b.tjob = jt || ''; b.tkind = jk || ''; b.ord = { role, left: Infinity, pref: pref || undefined, x: ax, z: az }; if (hp < b.hp - 0.5) hitFx(b); b.hp = hp;
      if (!ck) { if (b.carry) { b.carry = null; dropProp(b); } } else if (!b.carry) { b.carry = { kind: ck, n: cn }; loadProp(b, ck); } else b.carry.n = cn;
    }
  });
  bus.on('bot', (d) => {
    const bid = Number(d?.id) | 0;
    if (!bid || bid <= 0 || !FILES.includes(d?.file) || !Number.isFinite(d?.x) || !Number.isFinite(d?.z)) return;
    if (pending.has(bid) || bots.some((q) => q.id === bid)) return;
    const token = {}; pending.set(bid, token);
    spawnBot(bid, d.file, d.x, d.z, Number(d.ry) || 0, null, token).finally(() => { if (pending.get(bid) === token) pending.delete(bid); });
  });
  bus.on('botx', (d) => { pending.delete(d.id); const b = bots.find((q) => q.id === d.id); if (b) lose(b); });
  // the old host left and this browser now runs the game: take over the bots that were only copies
  bus.on('promote', () => { for (const b of bots) { b.owner = null; if (b.state === 'puppet') { b.state = 'think'; b.path = []; b.job = null; b.anim = null; b.queue = []; delete b.tx; } } });
  bus.on('ask:buy', () => buy());
  bus.on('ask:order', (d, from) => { if (ORDERS.some((o) => o.id === d.id)) order(d.id, { queue: !!d.queue, by: from, pick: Number.isInteger(d.bid) ? d.bid : 0, at: Number.isFinite(d.x) && Number.isFinite(d.z) ? d : null }); });

  // ------------------------------------------------------------ getting hurt (the host decides; guests only see the bar and the loss)
  const hitFx = (b) => { sparks(V(b.x, b.y + 0.9, b.z), { n: 5, speed: 3, color: 0xff6a5a, mult: 5, life: 0.25 }); if (Math.hypot(getLeader().x - b.x, getLeader().z - b.z) < 14) sfx.thud?.(); };
  const lose = (b) => {
    if (b.state === 'dead') return; b.state = 'dead'; b.dead = 0; b.job = null; b.path = []; b.carry = null; dropProp(b); b.c.play('Death_A', { once: true, fade: 0.05 }); b.anim = 'Death_A';
    sparks(V(b.x, b.y + 0.9, b.z), { n: 14, speed: 4, color: 0xff6a5a, mult: 5, life: 0.5 }); popText(V(b.x, b.y + 1.8, b.z), `BOT ${b.id} LOST`, { color: '#ff6a5a', size: 0.4 }); sfx.thud?.();
    toast(`<b>Bot ${b.id} was lost</b> · buy another at the Command Post (C)`, '#ff8a7a'); emit('lost', { id: b.id });
  };
  // enemies swing at whatever is within reach; a bot resting beside the Command Post slowly heals
  const hurtBots = (dt) => {
    const ms = heroesDown() ? C().mobs() : [], pt = postTile();
    for (const b of bots) {
      if (b.spawning || b.state === 'dead' || b.state === 'puppet') continue;
      let dps = 0;
      for (const m of ms) { if (m.state === 'dead' || m.state === 'spawn' || m.state === 'idle') continue; const d = m.d, reach = (d.ranged ? 4.5 : d.rng + 0.8) + m.rad; if ((m.x - b.x) ** 2 + (m.z - b.z) ** 2 < reach * reach) dps += d.dmg / d.cd * (d.ranged ? 0.4 : 0.55); }
      if (dps > 0) {
        b.hp -= dps * (b.ord.role === 'defend' ? 0.5 : 1) * dt; b.hurtT = (b.hurtT || 0) - dt; if (b.hurtT <= 0) { b.hurtT = 0.5; hitFx(b); }
        if (b.hp <= 0) { lose(b); bus.tell('botx', { id: b.id }, true, 'bot' + b.id); }
      } else if (b.hp < BOT_HP && pt && Math.hypot(pt.x - b.x, pt.z - b.z) < 5) b.hp = Math.min(BOT_HP, b.hp + 5 * dt);
    }
  };

  // ------------------------------------------------------------ per frame
  const slotChip = (i) => chips[i] ||= (() => { const pos = V(), el = addChip('bt-chip', '', '#6fe3d6', pos, () => !!bots[i] && active(), true); return { el, pos, k: '' }; })();
  onTick((dt0) => {
    const dt = Math.min(dt0, 0.05), on = live();
    tab.style.display = on ? 'flex' : 'none';
    if (on) {
      preloadHelpers();
      const k = bots.length + '|' + wheelOpen;
      if (tab.dataset.k !== k) {
        tab.dataset.k = k;
        tab.innerHTML = cx.tray?.btn ? cx.tray.btn('bots', 'Bots', 'C', bots.length || '', 'background:#6fe3d6;color:#05201c') : `<span class="dk-i">🤖</span><span class="dk-k">C</span>${bots.length ? `<span class="dk-b" style="background:#6fe3d6">${bots.length}</span>` : ''}`;
      }
    } else if (wheelOpen) setWheel(false);
    if (wheelOpen) paintWheel();
    if (!active()) return;
    if (on && !guest()) hurtBots(dt);
    bots.forEach((b, i) => {
      if (b.spawning) return;
      if (b.state === 'dead') { if (b.c.__tool || b.c.__held) dropTool(b.c); b.dead += dt; b.c.wrap.position.set(b.x, b.y, b.z); const ch = slotChip(i); if (ch.k !== 'x') { ch.k = 'x'; ch.el.innerHTML = '💀'; } ch.pos.set(b.x, b.y + 1.2, b.z); return; }
      if (on) {
        if (!guest() && b.state !== 'puppet' && b.ord.role !== 'defend' && b.job?.type !== 'deliver' && b.job?.type !== 'home' && (b.state === 'go' || b.state === 'work' || b.state === 'hold') && (b.thr = (b.thr || 0) - dt) <= 0) { b.thr = 0.3; if (threat(b, 6)) b.state = 'think'; }
        if (guest()) puppet(b, dt);
        else if (b.state === 'think') think(b);
        else if (b.state === 'idle') { b.t += dt; if (b.t > 1.2) b.state = 'think'; }
        else if (b.state === 'hold') {
          b.t += dt;
          if (b.job?.type === 'guard') { if (b.ord.role !== 'defend' || b.t > 1.5) b.state = 'think'; }
          else { const l = fp(b); if (b.job?.type === 'follow' && b.t > 0.6) { b.t = 0; if (Math.hypot(l.x - b.x, l.z - b.z) > 3.4) start(b, { type: 'follow' }); } if (b.ord.role !== 'follow') b.state = 'think'; }
        } else if (b.state === 'go') {
          let m = b.path[0]; if (m?.t && !isWalkable(m.t)) { b.state = 'think'; m = null; }
          if (m) {
            const dx = m.x - b.x, dz = m.z - b.z, d = Math.hypot(dx, dz), st = 4.1 * dt; const a = Math.atan2(dx, dz);
            let da = a - b.ry; da = Math.atan2(Math.sin(da), Math.cos(da)); b.ry += da * Math.min(1, dt * 14);
            if (d <= st) { b.x = m.x; b.z = m.z; b.path.shift(); } else { b.x += dx / d * st; b.z += dz / d * st; }
            if (b.job?.type === 'follow' && Math.hypot(fp(b).x - b.x, fp(b).z - b.z) < 2.6) { b.path = []; }
          }
          C()?.collectGemsNear?.(b.x, b.z, 2.8);
          if (!b.path.length && b.state === 'go') arrive(b);
        } else if (b.state === 'work') work(b, dt);
        if (b.state === 'idle' || b.state === 'hold') setAnim(b, 'Idle_A');
      } else setAnim(b, 'Idle_A');
      if (on && (guest() ? !b.tanim || b.tanim === 'Running_A' || b.tanim === 'Idle_A' : b.state === 'go' || b.state === 'think' || b.state === 'hold' || b.state === 'idle')) {
        const w = b.c.wrap, speed = groundSpeed(b.x - w.position.x, b.z - w.position.z, dt);
        setAnim(b, speed ? 'Running_A' : 'Idle_A');
        if (speed) b.c.setPlaySpeed(gaitRate(b.anim, speed, b.c.gaitScale * w.scale.x, b.c.large));
      }
      const ty = gY(tileAt(b.x, b.z), b.x, b.z); b.y += (ty - b.y) * Math.min(1, dt * 12);
      b.c.wrap.position.set(b.x, b.y, b.z); b.c.wrap.rotation.y = b.ry;
      const want = b.anim === 'Chopping' ? toolFile('wood') : b.anim === 'Pickaxing' ? toolFile('stone') : null;
      if (want) holdTool(b.c, want); else if (b.c.__tool || b.c.__held) dropTool(b.c);
      const ch = slotChip(i), hpq = Math.round(b.hp / BOT_HP * 10), tk = botTask(b, iconSvg), k = `${i + 1}${tk.k}${b.carry ? b.carry.n : ''}|${hpq}|${sel === b.id}`; ch.pos.set(b.x, b.y + 1.55, b.z);
      if (k !== ch.k) { ch.k = k; ch.el.classList.toggle('sel', sel === b.id); ch.el.innerHTML = `${b.id} ${tk.icon}${b.carry ? ` <small>${b.carry.n} ${RES[b.carry.kind].name}</small>` : ''}${hpq < 10 ? `<span class="bt-hp"><i style="width:${hpq * 10}%;background:${hpq < 4 ? '#ff6a5a' : '#7dffa0'}"></i></span>` : ''}`; }
    });
    for (const b of bots.filter((q) => q.state === 'dead' && q.dead > 1.8)) { b.c.wrap.visible = false; b.c.mixer.sleep = true; pool.push({ file: b.file, c: b.c }); bots.splice(bots.indexOf(b), 1); }
  });

  // ------------------------------------------------------------ buying and ordering
  const openSpawnTile = (pt, offset = 0) => {
    if (!pt) return null;
    const seen = new Set([key(pt)]), q = [pt];
    for (let i = 0; i < q.length && i < 120; i++) {
      const cur = q[i];
      for (let k = 0; k < 6; k++) {
        const n = nbr(cur, (k + offset) % 6);
        if (!n) continue;
        const nk = key(n);
        if (seen.has(nk)) continue;
        seen.add(nk);
        if (isWalkable(n)) return n;
        q.push(n);
      }
    }
    return pt;
  };
  const loadBotMesh = async (file) => {
    const ch = pool.findIndex((p) => p.file === file);
    if (ch >= 0) return { file, c0: pool.splice(ch, 1)[0].c };
    try { return { file, c0: await makeBot(file) }; } catch {}
    // Fallback to any pooled helper model or another valid helper file so a single failed asset never breaks hiring
    if (pool.length) { const p = pool.pop(); return { file: p.file, c0: p.c }; }
    for (const alt of FILES) {
      if (alt === file) continue;
      try { return { file: alt, c0: await makeBot(alt) }; } catch {}
    }
    return null;
  };
  const spawnBot = async (id, file, x, z, ry, by, puppetBot) => {
    const me = gen, t = tileAt(x, z), loaded = await loadBotMesh(file);
    if (!loaded) return null;
    const { file: actualFile, c0 } = loaded;
    if (me !== gen || (puppetBot && pending.get(id) !== puppetBot)) { c0.wrap.visible = false; c0.mixer.sleep = true; pool.push({ file: actualFile, c: c0 }); return null; }
    c0.wrap.visible = true; c0.mixer.sleep = false;
    const b = { id, owner: by, file: actualFile, c: c0, x, z, y: gY(t, x, z), ry, ord: auto(), queue: [], job: null, path: [], state: 'idle', t: 0, tick: 0, carry: null, prop: null, anim: null, spawning: true, hp: BOT_HP, dead: 0 }; nextId = Math.max(nextId, id);
    bots.push(b); bots.sort((p, q) => p.id - q.id); c0.wrap.position.set(b.x, b.y, b.z); b.c.play('Spawn_Ground', { once: true, fade: 0.05 }); sfx.chime?.();
    ring(V(x, b.y + 0.1, z), { r: 1.6, color: 0x6fe3d6, life: 0.5, mult: 3 }); sparks(V(x, b.y + 0.8, z), { n: 16, speed: 4, color: 0x9ffff2, mult: 5, life: 0.5 });
    popText(V(x, b.y + 1.8, z), `BOT ${b.id} READY`, { color: '#6fe3d6', size: 0.4 }); toast(`<b>Bot ${b.id} joined (Auto)</b> · working automatically; press C to reassign`, '#6fe3d6');
    setTimeout(() => { if (me === gen) { b.spawning = false; if (b.state !== 'dead') { b.anim = null; b.ord = b.ord || auto(); b.state = puppetBot ? 'puppet' : 'think'; } } }, 450);
    if (wheelOpen) { buyKey = ''; rosKey = ''; wheelKey = ''; paintWheel(); }
    return b;
  };
  const buy = async (by = null) => {
    if (!live()) return false;
    const n = bots.length + buying;
    if (n >= MAX_BOTS) { toast('<b>Bot limit</b> · six helpers is the most one base can feed', '#ffb83a'); return false; }
    const c = botCost(n); if (!EC().canPay(c)) { sfx.thud?.(); toast(`<b>Not enough</b> · a bot costs ${costTxt(c)}`, '#ff8a7a'); return false; }
    if (guest()) { bus.ask('buy'); sfx.ping?.(1.1); return true; }
    EC().pay(c); buying++;
    if (wheelOpen) { buyKey = ''; rosKey = ''; wheelKey = ''; paintWheel(); }
    let spawned = false;
    try {
      const i = n, id = nextId + 1, file = FILES[(id - 1) % FILES.length], pt = postTile(), t = openSpawnTile(pt, i);
      if (!t) { toast('<b>No room near Command Post</b> · clear a nearby tile to hire a helper', '#ff8a7a'); return false; }
      const b = await spawnBot(id, file, t.x, t.z, Math.atan2(pt.x - t.x, pt.z - t.z), by);
      if (!b) { toast('<b>Could not spawn helper bot</b> · resources refunded', '#ff8a7a'); return false; }
      spawned = true;
      bus.tell('bot', { id: b.id, file: b.file, x: t.x, z: t.z, ry: b.ry }, true, 'bot' + b.id); emit('buy', { id: b.id, by }); return true;
    } finally {
      if (!spawned) EC().pay(c, 1);
      buying--;
      if (wheelOpen) { buyKey = ''; rosKey = ''; wheelKey = ''; paintWheel(); }
    }
  };
  const order = (id, { queue = false, by = null, bot = null, at = null, pick = sel } = {}) => {
    const o = ORDERS.find((x) => x.id === id); if (!o || !live()) return null;
    const mine = bots.filter((b) => !b.spawning && b.state !== 'dead' && (b.owner === null || b.owner === by)); if (!mine.length) { toast('<b>No bots to command</b> · open the wheel (C) and buy one in the middle', '#ffb83a'); return null; }
    const l = at || getLeader(), dl = (b) => Math.hypot(b.x - l.x, b.z - l.z);
    if (guest()) { bus.ask('order', { id, queue, x: l.x, z: l.z, bid: pick }); sfx.ping?.(1); return null; }
    const chosen = bot || (pick ? mine.find((b) => b.id === pick) : null);
    if (pick && !chosen) { toast(`<b>Bot ${pick} isn't available</b>`, '#ffb83a'); return null; }
    // When "★ All" (pick === 0) is selected, assign the command to EVERY living helper bot!
    const targets = chosen ? [chosen] : mine;
    const spot = o.ord.role === 'defend' ? { x: l.x, z: l.z } : {};
    for (const b of targets) {
      if (queue && b.ord.role !== 'auto') {
        if (b.queue.length < 3) b.queue.push({ ...o.ord, ...spot, who: by });
      } else {
        b.ord = { ...o.ord, ...spot, who: by }; b.queue = []; b.state = 'think';
      }
      popText(V(b.x, b.y + 1.9, b.z), `${o.icon} ${o.name.toUpperCase()}`, { color: '#6fe3d6', size: 0.34 });
      emit('order', { id: b.id, order: id, queue, by });
    }
    sfx.ping?.(1);
    wheelKey = '';
    if (wheelOpen) paintWheel();
    toast(`<b>${targets.length > 1 ? `All ${targets.length} Bots` : `Bot ${targets[0].id}`}</b> · ${o.icon} ${o.name}${queue ? ' (queued)' : ''}`, '#6fe3d6');
    return targets[0];
  };

  window.addEventListener('keydown', (e) => {
    if (!active() || C()?.extracted || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyC' && !e.repeat) { if (live()) { setWheel(!wheelOpen); e.preventDefault(); } return; }
    if (!wheelOpen) return;
    if (e.code === 'Escape') { setWheel(false); e.preventDefault(); e.stopImmediatePropagation(); return; }
    const step = { BracketLeft: -1, ArrowLeft: -1, BracketRight: 1, ArrowRight: 1 }[e.code];
    if (step) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) stepSel(step); return; }
    const m = /^Digit([1-9])$/.exec(e.code); if (!m) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat) return;
    const n = +m[1]; if (n === 9) buy(); else { order(TASK_ORDER_IDS[n - 1], { queue: e.shiftKey }); if (!e.shiftKey) setWheel(false); }
  }, true);

  const reset = () => {
    gen++; for (const b of bots) { dropProp(b); b.c.wrap.visible = false; b.c.mixer.sleep = true; pool.push({ file: b.file, c: b.c }); }
    bots.length = 0; pending.clear(); nextId = 0; sel = 0; setWheel(false);
  };
  C()?.onWorld?.((type) => { if (type === 'reset') reset(); });
  for (let i = 0; i < MAX_BOTS; i++) BD().addWorker(() => { const b = bots[i]; return b && b.state === 'work' && b.job?.type === 'build' ? { x: b.x, z: b.z, rate: 0.8 } : null; });

  const evict = (t, findOpen, onTile) => {
    for (const b of bots) {
      if (b.state === 'dead') continue;
      const hit = onTile ? onTile(b.x, b.z) : tileAt(b.x, b.z) === t;
      if (!hit) continue;
      const n = findOpen(b.x, b.z);
      if (!n) continue;
      b.x = n.x; b.z = n.z; b.y = gY(n, n.x, n.z);
      b.c?.wrap?.position.set(b.x, b.y, b.z);
      if (b.state !== 'puppet') { b.path = []; b.job = null; if (!b.spawning) b.state = 'think'; }
      ring(V(b.x, b.y + 0.1, b.z), { r: 0.9, color: 0x6fe3d6, life: 0.35, mult: 2 });
    }
  };
  return {
    ORDERS, buy, order, reset, evict, bots: () => bots, cost: () => botCost(bots.length), on: (f) => listeners.push(f), setWheel, get open() { return wheelOpen; },
    mini: (c, mx, my) => { c.fillStyle = '#6fe3d6'; c.strokeStyle = '#0b1220'; c.lineWidth = 2; for (const b of bots) { c.beginPath(); c.arc(mx(b.x), my(b.z), 4, 0, 6.3); c.fill(); c.stroke(); } },
  };
};
