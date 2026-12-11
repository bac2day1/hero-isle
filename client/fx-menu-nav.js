// Arrow keys + mouse wheel drive whichever menu is open on top; WASD always keeps walking the hero.
// Each menu is a definition { name, container, items, mode }:
//   mode 'select' - moving clicks the next item at once (the Build palette: the wheel cycles building type, RTS style)
//   mode 'focus'  - moving moves a gold focus ring, Enter / Space activates the ringed item (cards, buttons, lists)
// Arrows walk a grid spatially (Up/Down/Left/Right go to the nearest item that way, wrapping at the edges); the wheel steps in reading order.
// While a menu is active the arrows are swallowed in the capture phase, so they never reach the hero's key set.

const GOLD = '#ffd34d';
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const ACTIVATE = ['Enter', 'NumpadEnter', 'Space'];
const menus = [];
const held = new Set();
let cur = null, lastWheel = 0, wheelAcc = 0, frame = 0;

// Physically simulated spring as WAAPI keyframes (real overshoot and settle, not a timed ease).
export const springFrames = (from, to, fmt, { stiffness = 320, damping = 17, mass = 1, v0 = 0 } = {}) => {
  const frames = []; let x = from, v = v0, t = 0;
  const dt = 1 / 240, step = 1 / 60; let acc = 0;
  frames.push(fmt(x));
  while (t < 2.5) {
    const a = (-stiffness * (x - to) - damping * v) / mass; v += a * dt; x += v * dt; t += dt; acc += dt;
    if (acc >= step) { acc -= step; frames.push(fmt(x)); if (Math.abs(x - to) < 0.0015 * (Math.abs(to - from) || 1) && Math.abs(v) < 0.02) break; }
  }
  frames.push(fmt(to));
  return { frames, duration: Math.round(frames.length * step * 1000) };
};
export const springAnimate = (el, from, to, fmt, opts) => {
  if (!el?.animate) return null;
  const { frames, duration } = springFrames(from, to, fmt, opts);
  return el.animate(frames, { duration, delay: opts?.delay || 0, easing: 'linear', fill: 'backwards' });
};

const css = document.createElement('style');
css.textContent = `
.mn-focus{outline:2.5px solid ${GOLD} !important;outline-offset:2px !important;box-shadow:0 0 0 5px rgba(255,211,77,.18),0 0 22px rgba(255,211,77,.5) !important;scale:1.035;z-index:3}`;
document.head.appendChild(css);

const isTyping = (t) => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '') || t.isContentEditable);
const shown = (el) => {
  if (!el || !el.isConnected || !el.getClientRects().length) return false;
  const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none';
};
const usable = (el) => !el.disabled && !el.matches('[disabled],[hidden],[aria-disabled="true"]') && el.getClientRects().length > 0;

export const registerMenu = (def) => {
  const m = { prio: 0, mode: 'focus', wheel: 'auto', space: true, ...def, st: { sig: null, idx: -1, ring: false } };
  const i = menus.findIndex((x) => x.name === m.name); if (i >= 0) menus.splice(i, 1);
  menus.push(m); menus.sort((a, b) => b.prio - a.prio);
  return m;
};

const itemsOf = (m, root) => [...root.querySelectorAll(m.items)].filter((el) => usable(el) && !(m.skip && el.matches(m.skip)));
const findActive = () => {
  for (const m of menus) {
    if (m.when && !m.when()) continue;
    for (const root of document.querySelectorAll(m.container)) {
      if (!shown(root)) continue;
      const items = itemsOf(m, root); if (items.length) return { m, root, items };
    }
  }
  return null;
};

// An item's identity survives a menu re-rendering its innerHTML (the lobby re-renders on every click);
// equal identities (Cancel and ✕ both "close") are told apart by their order.
const baseSig = (el) => {
  const d = el.dataset || {};
  const s = [d.act, d.v, d.i, d.k, d.tab, d.id, d.g, d.sk, d.pre, d.gfx, d.au, d.join, el.id].filter((x) => x !== undefined && x !== '').join('|');
  return s || (el.textContent || '').trim().slice(0, 48);
};
const sigsOf = (items) => { const seen = {}; return items.map((el) => { const b = baseSig(el); seen[b] = (seen[b] || 0) + 1; return b + '#' + seen[b]; }); };
const sigOf = (items, el) => sigsOf(items)[items.indexOf(el)];
const focusedEl = (A) => {
  const { st } = A.m; if (st.sig == null) return null;
  const i = sigsOf(A.items).indexOf(st.sig);
  if (i >= 0) return A.items[i];
  // the ringed item is gone (a wizard step changed): start again from the menu's current choice
  const n = initialEl(A); st.sig = sigOf(A.items, n); st.idx = A.items.indexOf(n); return n;
};
const initialEl = (A) => (A.m.current && A.items.find((el) => el.matches(A.m.current))) || A.items[0];
const paint = (A) => {
  const want = A && A.m.mode === 'focus' && A.m.st.ring ? focusedEl(A) : null;
  for (const el of document.querySelectorAll('.mn-focus')) if (el !== want) el.classList.remove('mn-focus');
  if (want && !want.classList.contains('mn-focus')) want.classList.add('mn-focus');
};
const setFocus = (A, el, bump) => {
  if (!el) return;
  const st = A.m.st; st.sig = sigOf(A.items, el); st.idx = A.items.indexOf(el); st.ring = true; paint(A);
  if (bump) springAnimate(el, 0.94, 1.035, (s) => ({ scale: String(s) }), { stiffness: 520, damping: 20 });
  reveal(el, A.root);
};
// vertical-only scroll into view (scrollIntoView would also slide overflow-x:hidden drawers sideways mid-animation)
const reveal = (el, root) => {
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(n).overflowY)) {
      const r = el.getBoundingClientRect(), p = n.getBoundingClientRect();
      if (r.top < p.top) n.scrollTop -= p.top - r.top + 8; else if (r.bottom > p.bottom) n.scrollTop += r.bottom - p.bottom + 8;
      return;
    }
    if (n === root) return;
  }
};

// nearest item in a direction; wraps to the far edge, and single rows/columns fall back to reading order
const spatial = (items, from, code) => {
  const [dx, dy] = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[code];
  const r0 = from.getBoundingClientRect(), x0 = r0.left + r0.width / 2, y0 = r0.top + r0.height / 2;
  const tol = (dx ? r0.width : r0.height) * 0.3;
  let best = null, bs = Infinity, back = null, bb = Infinity, backAlong = Infinity;
  const geo = items.map((el) => { const r = el.getBoundingClientRect(); return { el, x: r.left + r.width / 2, y: r.top + r.height / 2, r }; });
  // sideways offset counts only beyond the overlap of the two boxes, so the next row/column always beats a far-away nearer-diagonal item
  const gap = (r) => (dx ? Math.max(0, r.top - r0.bottom, r0.top - r.bottom) : Math.max(0, r.left - r0.right, r0.left - r.right));
  for (const g of geo) {
    if (g.el === from) continue;
    const along = (g.x - x0) * dx + (g.y - y0) * dy, across = gap(g.r) * 3 + (Math.abs((g.x - x0) * dy) + Math.abs((g.y - y0) * dx)) * 0.1;
    if (along > tol) { const s = along + across; if (s < bs) { bs = s; best = g.el; } }
    if (along < backAlong - 12) { backAlong = along; bb = across; back = g.el; } else if (Math.abs(along - backAlong) <= 12 && across < bb) { bb = across; back = g.el; }
  }
  if (best) return best;
  if (back && backAlong < -tol) return back;
  const i = items.indexOf(from), n = items.length, d = dx + dy > 0 ? 1 : -1;
  return items[(i + d + n) % n];
};

const step = (A, code, d) => {
  const { m, items } = A;
  if (m.mode === 'select') {
    const i = Math.max(0, items.findIndex((el) => el.matches(m.current || '.sel')));
    const dir = d ?? (code === 'ArrowUp' || code === 'ArrowLeft' ? -1 : 1);
    const next = items[(i + dir + items.length) % items.length];
    next?.click(); m.onStep?.(next);
    return;
  }
  const f = focusedEl(A);
  if (!m.st.ring || !f) { setFocus(A, f || initialEl(A), true); return; }
  const next = d !== undefined ? items[(items.indexOf(f) + d + items.length) % items.length] : spatial(items, f, code);
  setFocus(A, next, true); m.onStep?.(next);
};

const activate = (A) => {
  const el = focusedEl(A); if (!el) return;
  if (document.activeElement && document.activeElement !== document.body && A.root.contains(document.activeElement)) document.activeElement.blur?.();
  springAnimate(el, 0.9, 1.035, (s) => ({ scale: String(s) }), { stiffness: 600, damping: 16 });
  el.click(); A.m.onActivate?.(el); paint(sync());
};

// the hero must not keep walking on an arrow that went down before the menu took over
const releaseArrows = () => {
  for (const code of ARROWS) window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true }));
};

export const activeMenu = () => findActive();
export const focusMenu = (name, idx = 0) => {
  const A = findActive(); if (!A || A.m.name !== name) return false;
  setFocus(A, A.items[Math.max(0, Math.min(idx, A.items.length - 1))], true); return true;
};
export const blurMenu = (name) => { const m = menus.find((x) => x.name === name); if (m) { m.st.ring = false; m.st.sig = null; } paint(cur); };

// one place notices a menu opening or closing: a closed menu forgets its ring, an opening one releases arrows the hero was walking on
const sync = () => {
  const A = findActive();
  if (A?.m !== cur?.m) {
    if (cur) { cur.m.st.ring = false; cur.m.st.sig = null; }
    if (A && held.size) { held.clear(); releaseArrows(); }
  }
  cur = A; return A;
};

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
  const arrow = ARROWS.includes(e.code);
  if (!arrow && !ACTIVATE.includes(e.code)) return;
  const A = sync();
  if (!A) return;
  if (arrow) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (held.size) { held.clear(); releaseArrows(); }
    step(A, e.code); return;
  }
  if (A.m.mode !== 'focus' || !A.m.st.ring || (e.code === 'Space' && !A.m.space)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!e.repeat) activate(A);
}, true);
// arrows that reach here belong to the hero (no menu swallowed them); remember them so a menu opening can release them
window.addEventListener('keydown', (e) => { if (ARROWS.includes(e.code) && !isTyping(e.target)) held.add(e.code); }, true);
window.addEventListener('keyup', (e) => { if (ARROWS.includes(e.code)) held.delete(e.code); }, true);
window.addEventListener('blur', () => held.clear());

const scrollsWithin = (el, root) => {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 2) { const o = getComputedStyle(n).overflowY; if (o === 'auto' || o === 'scroll') return true; }
    if (n === root) break;
  }
  return false;
};
window.addEventListener('wheel', (e) => {
  if (e.ctrlKey) return;
  const A = sync(); if (!A) return;
  const { m, root } = A, t = e.target instanceof Element ? e.target : null;
  const area = t && (m.wheelArea ? t.closest(m.wheelArea) : t.closest(m.container));
  let take = false;
  if (area && root.contains(area) && m.wheel !== false) take = m.wheel === true || !!m.wheelArea || !scrollsWithin(t, root);
  else if (m.wheelGlobal && !(t && t.closest('.hi-drawer,.lb,.hm-modal,.so-wrap') && !root.contains(t))) take = true;
  if (!take) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const dy = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  const now = performance.now();
  if (now - lastWheel > 260) wheelAcc = 0;
  wheelAcc += e.deltaMode === 1 ? dy * 33 : dy;
  if (Math.abs(wheelAcc) < 40 || now - lastWheel < 70) return;
  const d = wheelAcc > 0 ? 1 : -1; wheelAcc = 0; lastWheel = now;
  step(A, null, d);
}, { capture: true, passive: false });

// moving the mouse over an item carries the ring there, so keys continue from where the pointer is
// (pointermove, not pointerover: a drawer opening under a resting cursor must not steal the ring)
let lastHover = null;
document.addEventListener('pointermove', (e) => {
  if (e.target === lastHover) return; lastHover = e.target;
  if (!cur || cur.m.mode !== 'focus' || !cur.m.st.ring || !(e.target instanceof Element)) return;
  const A = sync(); if (!A) return;
  const el = e.target.closest(A.m.items); if (!el || !A.items.includes(el)) return;
  A.m.st.sig = sigOf(A.items, el); A.m.st.idx = A.items.indexOf(el); paint(A);
}, true);

// keep the ring on the right element through re-renders; reset a menu's ring when it closes; release held arrows as a menu opens
const loop = () => {
  requestAnimationFrame(loop);
  if (++frame % 4 && !(cur && cur.m.st.ring)) return;
  paint(sync());
};
requestAnimationFrame(loop);

// ---------------------------------------------------------------- the game's menus
registerMenu({ name: 'lobby', prio: 50, container: '.lb.on .lb-card', items: 'button, [data-act]', current: '.lb-pane.on .on, .lb-pane.on .cur, .lb-btn.go' });
registerMenu({ name: 'home-modal', prio: 40, container: '.hm-modal.on .hm-card', items: 'button', current: '.hm-btn.gold, .hm-btn.ok', wheel: 'auto' });
// 'settings' (prio 70, the full-screen overlay) registers itself in fx-settings-ui.js: its rail previews sections as the ring walks it
registerMenu({ name: 'end-card', prio: 30, container: '.cb-card.debrief', items: 'button', current: '#cb-rematch, .cb-btn' });
registerMenu({ name: 'perks', prio: 22, container: '.up-team', items: '.up-card', wheelArea: '.up-dlist' });
registerMenu({ name: 'build', prio: 20, container: '.bd-pal', items: '.bd-card', mode: 'select', current: '.sel', wheelGlobal: true });
registerMenu({ name: 'home-nav', prio: 10, container: 'body.attract .hm-nav', items: 'button', current: '.hm-play' });

window.__menuNav = { registerMenu, focusMenu, blurMenu, activeMenu, springFrames, menus };
