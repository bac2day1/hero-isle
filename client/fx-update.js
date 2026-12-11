// Lightweight client companion for Hero Isle's GitHub auto-updater:
// 1. Reports when a Solo run is active so the server never updates mid-run.
// 2. Polls /api/version gently and shows a subtle "Update ready — Refresh" toast
//    ONLY on menus, lobbies, or debrief (never interrupting active combat).

const POLL_VERSION_MS = 45_000;
const SOLO_HEARTBEAT_MS = 15_000;
const STATE_CHECK_MS = 2_000;

const sessionId = (typeof crypto !== 'undefined' && crypto.randomUUID)
  ? crypto.randomUUID()
  : `solo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

let initialCommit = null;
let pendingUpdate = null;
let dismissedSha = null;
let lastSoloSent = false;
let lastSoloHeartbeatAt = 0;
let toastEl = null;

function isInActiveMatch() {
  const c = window.__combat;
  if (!c?.on) return false;
  if (c.state?.R?.over) return false;
  if (window.__attract?.active?.()) return false;
  return true;
}

function isSoloRunActive() {
  return isInActiveMatch() && !window.__net?.active;
}

function sendSoloStatus(active, useBeacon = false) {
  const payload = JSON.stringify({ id: sessionId, active: Boolean(active) });
  if (useBeacon && navigator.sendBeacon) {
    try {
      navigator.sendBeacon('/api/solo-heartbeat', new Blob([payload], { type: 'application/json' }));
      return;
    } catch {}
  }
  fetch('/api/solo-heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: useBeacon,
    cache: 'no-store',
  }).catch(() => {});
}

function tickSoloHeartbeat() {
  const active = isSoloRunActive();
  const now = Date.now();
  if (active && (!lastSoloSent || now - lastSoloHeartbeatAt >= SOLO_HEARTBEAT_MS)) {
    lastSoloSent = true;
    lastSoloHeartbeatAt = now;
    sendSoloStatus(true);
  } else if (!active && lastSoloSent) {
    lastSoloSent = false;
    lastSoloHeartbeatAt = 0;
    sendSoloStatus(false);
  }
}

function ensureStyles() {
  if (document.getElementById('hi-update-style')) return;
  const st = document.createElement('style');
  st.id = 'hi-update-style';
  st.textContent = `
    .hi-upd-toast{position:fixed;top:14px;left:50%;transform:translateX(-50%) translateY(-16px);z-index:200;display:flex;align-items:center;gap:10px;padding:8px 10px 8px 14px;border-radius:999px;background:rgba(13,20,36,.88);color:#e8f2ff;border:1px solid rgba(125,255,160,.36);box-shadow:0 10px 30px rgba(0,0,0,.38);backdrop-filter:blur(10px);font:600 13px/1.2 system-ui,sans-serif;opacity:0;pointer-events:none;transition:opacity .25s ease,transform .25s ease;max-width:min(92vw,460px)}
    .hi-upd-toast.show{opacity:1;transform:translateX(-50%) translateY(0);pointer-events:auto}
    [data-theme="light"] .hi-upd-toast{background:rgba(255,255,255,.94);color:#142038;border-color:rgba(22,163,74,.38);box-shadow:0 10px 28px rgba(15,23,42,.16)}
    .hi-upd-dot{width:8px;height:8px;border-radius:50%;background:#7dffa0;box-shadow:0 0 10px rgba(125,255,160,.8);flex:none}
    [data-theme="light"] .hi-upd-dot{background:#16a34a;box-shadow:0 0 8px rgba(22,163,74,.45)}
    .hi-upd-txt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .hi-upd-btn{appearance:none;border:0;border-radius:999px;padding:6px 12px;background:linear-gradient(135deg,#58b4ff,#7dffa0);color:#091322;font:800 12px/1 system-ui,sans-serif;cursor:pointer;white-space:nowrap;transition:transform .12s ease,filter .12s ease}
    .hi-upd-btn:hover{filter:brightness(1.06);transform:translateY(-1px)}
    .hi-upd-x{appearance:none;border:0;background:transparent;color:inherit;opacity:.62;font:700 15px/1 system-ui,sans-serif;padding:4px 6px;cursor:pointer;border-radius:999px}
    .hi-upd-x:hover{opacity:1;background:rgba(255,255,255,.1)}
    [data-theme="light"] .hi-upd-x:hover{background:rgba(15,23,42,.08)}
  `;
  document.head.appendChild(st);
}

function renderToast() {
  const shouldShow = Boolean(
    pendingUpdate &&
    pendingUpdate.commit !== dismissedSha &&
    !isInActiveMatch()
  );
  if (!shouldShow) {
    if (toastEl) toastEl.classList.remove('show');
    return;
  }
  ensureStyles();
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'hi-upd-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    toastEl.innerHTML = `<span class="hi-upd-dot"></span><span class="hi-upd-txt"></span><button type="button" class="hi-upd-btn">Refresh</button><button type="button" class="hi-upd-x" aria-label="Dismiss update notice" title="Dismiss">×</button>`;
    toastEl.querySelector('.hi-upd-btn').addEventListener('click', () => location.reload());
    toastEl.querySelector('.hi-upd-x').addEventListener('click', () => {
      dismissedSha = pendingUpdate?.commit || null;
      toastEl?.classList.remove('show');
    });
    document.body.appendChild(toastEl);
  }
  const txt = toastEl.querySelector('.hi-upd-txt');
  const label = pendingUpdate.shortSha ? `New update ready (${pendingUpdate.shortSha})` : 'New update ready';
  txt.textContent = label;
  toastEl.title = pendingUpdate.subject ? `Latest update: ${pendingUpdate.subject}` : 'A new Hero Isle update is ready.';
  requestAnimationFrame(() => toastEl?.classList.add('show'));
}

async function pollVersion() {
  if (document.hidden) return;
  try {
    const r = await fetch('/api/version', { cache: 'no-store' });
    if (!r.ok) return;
    const data = await r.json();
    if (!data?.commit) return;
    if (!initialCommit) {
      initialCommit = data.commit;
      return;
    }
    if (data.commit !== initialCommit) {
      pendingUpdate = {
        commit: data.commit,
        shortSha: data.shortSha || data.commit.slice(0, 7),
        subject: data.subject || '',
      };
      renderToast();
    }
  } catch {
    // Server may be mid-restart (~1s); next poll will pick up the new version cleanly
  }
}

pollVersion();
setInterval(pollVersion, POLL_VERSION_MS);
setInterval(() => {
  tickSoloHeartbeat();
  renderToast();
}, STATE_CHECK_MS);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) pollVersion();
});

const clearSoloOnLeave = () => {
  if (lastSoloSent) {
    lastSoloSent = false;
    sendSoloStatus(false, true);
  }
};
window.addEventListener('pagehide', clearSoloOnLeave);
window.addEventListener('beforeunload', clearSoloOnLeave);
