// Touch controls for phones and tablets: a thumb stick on the left, action buttons on the right.
// Everything is sent as the same key presses the keyboard uses, so no game code needed to change.
// Tapping the ground to walk, dragging to turn the camera and tapping the ability buttons already work with fingers.
export function initTouch(cx) {
  const { ui, css } = cx;
  const q = new URLSearchParams(location.search);
  let on = false, stick = null;
  const press = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }));
  const tap = (code) => { press(code, true); setTimeout(() => press(code, false), 60); };

  css.textContent += `
  .tc{position:absolute;z-index:6;display:none;user-select:none;-webkit-user-select:none;touch-action:none;pointer-events:auto;-webkit-tap-highlight-color:transparent}
  .tc-on.cb-xpon .tc-stick{display:block}.tc-on .wx-keys{display:none}
  .tc-stick{left:max(22px,env(safe-area-inset-left));bottom:max(24px,env(safe-area-inset-bottom));width:128px;height:128px;border-radius:50%;background:radial-gradient(circle,rgba(255,255,255,.1),rgba(20,30,50,.5));border:2px solid rgba(255,255,255,.35);box-shadow:0 4px 18px rgba(0,0,0,.4)}
  .tc-knob{position:absolute;left:50%;top:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#9fd8ff 60%,#4e86c2);box-shadow:0 3px 10px rgba(0,0,0,.5);transition:transform .08s}
  .tc-btns{right:max(14px,env(safe-area-inset-right));bottom:max(150px,env(safe-area-inset-bottom));display:none;gap:10px;flex-direction:column;align-items:flex-end}
  .tc-on.cb-xpon .tc-btns{display:flex}
  .tc-b{width:58px;height:58px;border-radius:50%;background:rgba(20,30,50,.72);border:2px solid rgba(255,255,255,.4);color:#fff;font:800 12px system-ui,sans-serif;display:grid;place-content:center;text-align:center;line-height:1.05;box-shadow:0 3px 12px rgba(0,0,0,.45)}
  .tc-b.big{width:74px;height:74px;font-size:15px;background:rgba(255,184,58,.88);color:#2a1a00;border-color:#fff}
  .tc-b:active{transform:scale(.92);filter:brightness(1.3)}
  .tc-b small{font:600 9px system-ui,sans-serif;opacity:.8}
  .tc-row{display:flex;gap:10px}
  .tc-small .wx-hud{display:none}
  .tc-small .cb-dock{transform:translateX(-50%) scale(.68);transform-origin:50% 100%;bottom:22px}
  .tc-small .ec-bar{transform:translateX(-50%) scale(.7);transform-origin:50% 0;top:4px}
  .tc-small .cb-run{transform:scale(.8);transform-origin:100% 0;right:6px;top:4px}
  .tc-small .wx-mini{top:50px;right:6px;--mw:118px;--mh:102px}
  .tc-small .up-hot{left:8px;top:8px;bottom:auto;transform:none}
  .tc-small .bd-pal{right:auto;left:10px}
  .tc-small .bd-tab{right:auto;bottom:auto;top:62px;left:8px;padding:5px 10px;font-size:12px}.tc-small .up-tab{top:98px;left:8px;padding:5px 10px;font-size:12px}.tc-small .bt-tab{top:134px;left:8px;padding:5px 10px;font-size:12px}.tc-small .up-pktab{top:170px;transform:none;left:8px;padding:5px 10px;font-size:12px}
  .tc-small .tc-stick{width:108px;height:108px;left:14px;bottom:26px}.tc-small .tc-knob{width:46px;height:46px;margin:-23px 0 0 -23px}
  .tc-small .tc-btns{right:10px;bottom:26px;top:auto;flex-direction:row-reverse;align-items:flex-end}
  .tc-small .tc-btns>.tc-row{flex-direction:column;gap:6px}
  .tc-small .tc-b{width:46px;height:46px;font-size:10px}.tc-small .tc-b.big{width:70px;height:70px;font-size:15px}`;

  const el = (cls, html, parent = ui) => { const d = document.createElement('div'); d.className = cls; if (html) d.innerHTML = html; parent.appendChild(d); return d; };
  const base = el('tc tc-stick'), knob = el('tc-knob', '', base);
  const btns = el('tc tc-btns');
  const mk = (cls, html, code) => { const b = el('tc-b ' + cls, html, btns); b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); tap(code); }); return b; };
  mk('big', 'USE<br><small>F</small>', 'KeyF');
  const row = el('tc-row', '', btns);
  const mkr = (html, code) => { const b = el('tc-b', html, row); b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); tap(code); }); };
  mkr('DROP<br><small>G</small>', 'KeyG'); mkr('TARGET<br><small>Tab</small>', 'Tab'); mkr('AUTO<br><small>T</small>', 'KeyT');
  { const b = el('tc-b', 'STUCK<br><small>hold</small>', row), off = () => press('KeyK', false);
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); press('KeyK', true); });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, off); }

  const held = new Set();
  const setDir = (dx, dy) => {
    const want = new Set(); const t = 0.38;
    if (dy < -t) want.add('KeyW'); if (dy > t) want.add('KeyS'); if (dx < -t) want.add('KeyA'); if (dx > t) want.add('KeyD');
    for (const c of [...held]) if (!want.has(c)) { held.delete(c); press(c, false); }
    for (const c of want) if (!held.has(c)) { held.add(c); press(c, true); }
  };
  const move = (e) => {
    if (!stick || e.pointerId !== stick) return; const r = base.getBoundingClientRect(), R = r.width / 2;
    let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R); const m = Math.hypot(dx, dy) || 1, k = Math.min(1, m / R);
    knob.style.transform = `translate(${(dx / m) * k * R * 0.62}px,${(dy / m) * k * R * 0.62}px)`; setDir((dx / m) * k, (dy / m) * k);
  };
  const end = (e) => { if (stick && e.pointerId === stick) { stick = null; knob.style.transform = ''; setDir(0, 0); } };
  base.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); stick = e.pointerId; base.setPointerCapture(e.pointerId); move(e); });
  base.addEventListener('pointermove', move); base.addEventListener('pointerup', end); base.addEventListener('pointercancel', end);

  const small = () => { const r = ui.parentElement.getBoundingClientRect(); ui.classList.toggle('tc-small', on && (r.height < 520 || r.width < 700)); };
  const enable = () => { if (on) return; on = true; ui.classList.add('tc-on'); small(); setInterval(small, 1000); };
  window.addEventListener('resize', small);
  if (q.get('touch') === '1' || matchMedia('(pointer:coarse)').matches) enable();
  window.addEventListener('touchstart', enable, { once: true, passive: true });
  return { enable, get on() { return on; } };
}
