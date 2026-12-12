// Online play: connect to the room server, lobby (room code, hero picks), and the message router.
// The host's browser runs the whole fight; guests send their moves and replay what the host reports (see api.net in fx-combat.js).
import { bus } from './fx-bus.js';
import { autonomy } from './fx-ai.js';
import { sfx } from './fx-core.js';
import { classLabel, heroIconSvg } from './fx-heroes.js';
import { TUNE_DEFAULTS, sanitizeTune, setTune } from '../sim/director.js';
import { RAID_PACE_SEC } from '../sim/progression.js';

export const initNet = (cx) => {
  const { ui, css, toast } = cx;
  const C = () => cx.combat(), N = () => C().net;
  const S = { ws: null, id: 0, host: false, hostId: 0, room: '', lastRoom: '', players: [], picks: {}, lobReady: new Set(), pings: {}, botSlots: [], len: RAID_PACE_SEC, diff: 'standard', team: 8, phase: 'off', ready: new Set(), ping: 0, running: false, msg: '', busy: false, seed: 0, t0: 0, reconnecting: false, reconnect: null, hostAway: false, dedicated: false, netMode: 'lan', simPing: 0, lanUrl: '' };
  fetch('/api/lan', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (d?.ips?.length) S.lanUrl = `http://${d.ips[0]}:${d.port}`;
  }).catch(() => {});
  const simHost = () => S.host && !S.dedicated;
  const authId = () => (S.dedicated ? 0 : S.hostId);
  const saved = () => { try { return localStorage.getItem('oz-name') || ''; } catch { return ''; } };
  S.name = saved() || 'Hero' + Math.floor(100 + Math.random() * 900);

  css.textContent += `
  .nt{position:absolute;inset:0;z-index:30;display:none;place-items:center;background:rgba(8,12,22,.86);pointer-events:auto;font-family:system-ui,sans-serif;color:#eaf2ff}
  .nt.on{display:grid}
  .nt-card{width:min(980px,96vw);max-height:94vh;overflow:auto;background:rgba(16,24,40,.97);border:1px solid rgba(255,255,255,.18);border-radius:18px;padding:18px 22px;box-shadow:0 20px 60px rgba(0,0,0,.6)}
  .nt h2{margin:0 0 4px;font:900 24px system-ui}.nt h3{margin:14px 0 6px;font:800 13px system-ui;letter-spacing:.08em;text-transform:uppercase;opacity:.7}
  .nt p{margin:4px 0;opacity:.8;font-size:14px}
  .nt input{background:#0c1424;border:1px solid rgba(255,255,255,.25);border-radius:9px;color:#fff;padding:8px 12px;font:700 16px system-ui;width:180px}
  .nt input.code{width:96px;text-transform:uppercase;letter-spacing:.2em;text-align:center}
  .nt-row{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0}
  .nt-btn{border:0;border-radius:10px;background:#ffd34d;color:#241a00;font:800 15px system-ui;padding:9px 18px;cursor:pointer}
  .nt-btn.alt{background:rgba(255,255,255,.12);color:#eaf2ff}.nt-btn[disabled]{opacity:.45;cursor:default}
  .nt-code{font:900 44px ui-monospace,monospace;letter-spacing:.18em;color:#7dffa0;margin:0 10px 0 0}
  .nt-err{color:#ff8a7a;font-weight:700;min-height:20px}
  .nt-pl{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
  .nt-p{display:flex;gap:8px;align-items:center;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:6px 10px;min-height:52px;--c:#9fd8ff}
  .nt-p img{width:42px;height:42px;border-radius:9px;object-fit:cover;background:#0c1424;border:2px solid var(--c)}
  .nt-p b{display:block;font-size:14px}.nt-p span{font-size:11px;opacity:.7}.nt-p.empty{opacity:.35;border-style:dashed}.nt-p.me{border-color:var(--c)}
  .nt-hero{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:7px}
  .nt-h{background:rgba(255,255,255,.06);border:2px solid transparent;border-radius:11px;padding:4px;text-align:center;cursor:pointer;font:700 11px system-ui;--c:#fff}
  .nt-h img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;background:#0c1424;display:block}
  .nt-h.on{border-color:var(--c);box-shadow:0 0 14px -2px var(--c)}.nt-h small{display:block;opacity:.65;font-weight:600}
  .nt-hud{position:absolute;left:10px;bottom:10px;z-index:4;font:700 12px system-ui;background:rgba(12,18,30,.78);border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:5px 10px;display:none;pointer-events:none;line-height:1.5}
  .nt-hud.on{display:block}.nt-hud i{font-style:normal;color:#7dffa0}.nt-hud u{text-decoration:none;opacity:.7}
  .nt-chat{position:absolute;left:50%;bottom:110px;transform:translateX(-50%);z-index:31;display:none;pointer-events:auto}
  .nt-chat input{width:360px}
  .nt-rename{pointer-events:auto;color:#eaf2ff;background:#152039;border:1px solid #63758f;border-radius:14px;padding:20px;font:700 15px system-ui}
  .nt-rename::backdrop{background:#080c16bb}.nt-rename label{display:block}.nt-rename input{display:block;margin:8px 0 14px;padding:8px;font:inherit;width:16em;max-width:70vw}
  @media(max-width:760px){.nt-pl{grid-template-columns:repeat(2,1fr)}.nt-code{font-size:32px}}`;
  const el = document.createElement('div'); el.className = 'nt'; ui.appendChild(el);
  const hud = document.createElement('div'); hud.className = 'nt-hud'; ui.appendChild(hud);
  const chat = document.createElement('div'); chat.className = 'nt-chat'; chat.innerHTML = '<input maxlength="80" placeholder="Say something to your team… (Enter)">'; ui.appendChild(chat);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cleanRoom = (r) => String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

  const roster = () => N().roster, heroOf = (f) => roster().find((r) => r.file === f), colorOf = (f) => heroOf(f)?.color || '#9fd8ff';
  const sendRaw = (payload) => { if (S.ws && S.ws.readyState === 1) S.ws.send(payload); };
  const send = (o) => {
    if (!S.ws || S.ws.readyState !== 1) return;
    const payload = o instanceof ArrayBuffer || ArrayBuffer.isView(o) ? o : JSON.stringify(o);
    if (S.simPing > 0) { const copy = payload instanceof ArrayBuffer ? payload.slice(0) : ArrayBuffer.isView(payload) ? payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength) : payload; setTimeout(() => sendRaw(copy), S.simPing * 0.5); }
    else sendRaw(payload);
  };
  const toPlayers = (o) => send({ ...o, to: 'all' });
  const nameOf = (id) => S.players.find((p) => p.id === id)?.name || 'Player';
  const rename = document.createElement('dialog'); rename.className = 'nt-rename'; rename.setAttribute('aria-label', 'Change room name');
  rename.innerHTML = '<form><label>Your name in this room<input required maxlength="16" autocomplete="off"></label><button class="nt-btn" type="submit">Save name</button> <button class="nt-btn alt" type="button">Cancel</button></form>';
  ui.appendChild(rename);
  const field = rename.querySelector('input');
  const editName = () => {
    if (S.phase !== 'lobby' || S.host || rename.open) return;
    field.value = nameOf(S.id); field.setCustomValidity(''); rename.showModal(); field.select();
  };
  field.oninput = () => field.setCustomValidity('');
  rename.querySelector('[type=button]').onclick = () => rename.close();
  rename.querySelector('form').onsubmit = (e) => {
    e.preventDefault();
    if (S.ws?.readyState !== 1) { field.setCustomValidity('Reconnect to the room first.'); field.reportValidity(); return; }
    send({ t: 'rename', name: field.value });
  };

  // ------------------------------------------------------------ connection
  // Each tab has a token; we also save it per room in localStorage when the tab closes or loses connection,
  // so reloading, closing & reopening a tab, or rejoining later reclaims the exact same seat and AI-covered hero
  // without kicking a second simultaneously open test tab on the same computer.
  const RECONNECT_MS = 60000;
  let memToken = '';
  const roomKey = (r) => 'oz-room-' + cleanRoom(r);
  const saveRoomToken = (room, closed = false) => {
    const c = cleanRoom(room);
    if (!c || !memToken) return;
    try { localStorage.setItem(roomKey(c), JSON.stringify({ token: memToken, aliveAt: Date.now(), closed })); } catch { /* private mode */ }
  };
  const clearRoomToken = (room) => {
    const c = cleanRoom(room);
    if (!c) return;
    try { localStorage.removeItem(roomKey(c)); } catch { /* private mode */ }
  };
  const tokenOf = (room = '') => {
    const c = cleanRoom(room);
    if (!memToken) {
      try { memToken = sessionStorage.getItem('oz-token') || ''; } catch { /* private mode: keep it in memory */ }
    }
    if (c) {
      try {
        const rec = JSON.parse(localStorage.getItem(roomKey(c)) || 'null');
        if (rec?.token && (rec.token === memToken || rec.closed || Date.now() - (rec.aliveAt || 0) >= 5000)) {
          memToken = rec.token;
          try { sessionStorage.setItem('oz-token', memToken); } catch { /* private mode */ }
        }
      } catch { /* ignore storage errors */ }
    }
    if (!memToken) {
      memToken = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
      try { sessionStorage.setItem('oz-token', memToken); } catch { /* private mode */ }
    }
    return memToken;
  };
  window.addEventListener('pagehide', () => { if (S.room && S.phase !== 'off') saveRoomToken(S.room, true); });
  window.addEventListener('beforeunload', () => { if (S.room && S.phase !== 'off') saveRoomToken(S.room, true); });
  const connect = (create, room, resume = false) => {
    if (S.ws) return; if (!resume) { S.msg = ''; S.busy = true; } render();
    const tok = tokenOf(create ? '' : room);
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?name=${encodeURIComponent(S.name)}&token=${tok}&${create ? 'create=1' : 'room=' + encodeURIComponent(room)}`;
    let ws; try { ws = new WebSocket(url); } catch { S.msg = 'Could not open a connection.'; S.busy = false; render(); return; }
    ws.binaryType = 'arraybuffer';
    S.ws = ws; let opened = false;
    ws.onopen = () => { opened = true; };
    ws.onmessage = (ev) => {
      const deliver = (data) => {
        if (S.ws !== ws) return;
        if (data instanceof ArrayBuffer) { N().applyBin?.(data, simHost(), authId()); return; }
        let m; try { m = JSON.parse(data); } catch { return; } onMsg(m);
      };
      if (S.simPing > 0) setTimeout(() => deliver(ev.data), S.simPing * 0.5);
      else deliver(ev.data);
    };
    ws.onclose = () => {
      if (S.ws !== ws) return; S.ws = null;
      // we were in a room: hold the seat and keep knocking instead of ending the run
      if (S.room && S.phase !== 'off') { saveRoomToken(S.room, true); scheduleRejoin(); return; }
      if (!opened && !S.msg) S.msg = 'Could not reach the game server. Is it running?'; else if (!S.msg && S.phase !== 'off') S.msg = 'Connection lost.';
      teardown();
    };
    ws.onerror = () => { if (!S.msg && !S.reconnecting) S.msg = 'Could not reach the game server.'; };
  };
  // retry with backoff for up to RECONNECT_MS; the world holds still meanwhile (see setPaused in fx-combat.js)
  const scheduleRejoin = () => {
    const rc = S.reconnect || (S.reconnect = { since: Date.now(), tries: 0 });
    S.reconnecting = true; S.msg = 'Connection lost. Holding your seat…'; N().setPaused?.(true); hudUpdate(); render();
    if (Date.now() - rc.since > RECONNECT_MS) {
      S.lastRoom = S.room || S.lastRoom;
      S.reconnect = null; S.reconnecting = false; S.msg = 'Connection lost — AI is holding your hero. Click Join to jump back in.';
      teardown(); return;
    }
    const wait = Math.min(3000, 300 * 2 ** rc.tries++);
    setTimeout(() => { if (S.reconnect === rc && !S.ws) connect(false, S.room, true); }, wait);
  };
  // back in the room: same id and hero; in-place reconnects just resync, while reloaded/reopened tabs bootstrap the live island
  const resumed = (m) => {
    const wasHost = S.host, ph = S.phase;
    S.reconnect = null; S.reconnecting = false; S.msg = ''; S.busy = false; S.hostAway = false;
    S.id = m.id; S.room = cleanRoom(m.room); S.lastRoom = S.room; S.players = m.players; S.hostId = m.host; S.host = m.host === m.id;
    S.dedicated = !!m.dedicated; if (m.netMode) S.netMode = m.netMode;
    if (m.picks) S.picks = m.picks; if (m.len) S.len = Number(m.len) || S.len; if (m.diff) { S.diff = m.diff; C().run.diff = m.diff; } if (m.team) { S.team = Number(m.team) || S.team; C().run.team = S.team; } if (m.running !== undefined) S.running = !!m.running;
    if (S.picks[S.id]) S.pick = S.picks[S.id];
    saveRoomToken(S.room, false);
    bus.online = true; bus.host = simHost(); bus.my = S.id; bus.out = send; N().setSender(send); N().begin({ host: simHost(), my: S.id, name: nameOf(S.id) });
    startPing();
    if (S.running || ph === 'run' || ph === 'loading') {
      const inThisRun = ph === 'run' && C().run.on && !C().run.allBots && (!m.seed || S.seed === m.seed);
      if (inThisRun) {
        if (!S.dedicated) {
          if (wasHost && !S.host) N().becomeGuest();
          else if (!wasHost && S.host) N().promote(S.players.filter((p) => !p.away).map((p) => p.id));
        }
        N().resumeSync();
        if (simHost()) N().resync(); else send({ t: 'resync', to: 'host' });
        toast('<b>Back in the fight</b>', '#7dffa0');
      } else {
        window.__attract?.stop?.();
        closeLobby(); window.__lobby?.close?.();
        S.phase = 'loading';
        if (S.dedicated) send({ t: 'rejoin' });
        else send({ t: 'want', f: S.picks[S.id] || S.pick || defaultPick(), to: 'host' });
      }
    } else {
      S.phase = 'lobby'; if (simHost()) bcastLobby();
    }
    hudUpdate(); render();
  };
  const teardown = () => {
    clearInterval(pingT); pingT = 0;
    const was = S.phase; S.phase = 'off'; S.id = 0; S.host = false; S.room = ''; S.players = []; S.picks = {}; S.busy = false; S.running = false; S.seed = 0; S.ready.clear(); S.reconnecting = false; S.reconnect = null; S.hostAway = false; S.dedicated = false; S.netMode = 'lan'; S.tune = null; prepping = false; prepSkip = false;
    bus.online = false; bus.host = false; bus.reset(); bus.out = null; N().end(); N().setSender(null); hud.classList.remove('on');
    if (was === 'run' || was === 'loading') { try { C().endRun(); } catch { /* run already over */ } }
    if (el.classList.contains('on') || was === 'run') { el.classList.add('on'); }
    render();
  };
  const leave = () => { clearRoomToken(S.room); S.lastRoom = ''; const w = S.ws; S.ws = null; S.reconnect = null; w?.close(); S.msg = ''; teardown(); close(); window.__combat.showPicker(); };

  const defaultPick = () => { const own = C().run.look; return own.Knight || roster()[0].file; };
  const bcastLobby = () => { if (S.host) toPlayers({ t: 'lob', picks: S.picks, len: S.len, team: S.team, diff: S.diff, running: S.running }); };

  const onMsg = (m) => {
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    const isFromHost = S.dedicated ? m.from === 0 : (!S.host && m.from === S.hostId);
    switch (m.t) {
      case 'hello':
        if ('from' in m) break;
        if (m.resumed) { resumed(m); break; }
        S.id = m.id; S.hostId = m.host; S.host = m.host === m.id; S.room = cleanRoom(m.room); S.lastRoom = S.room; S.players = m.players; S.phase = 'lobby'; S.busy = false; S.msg = '';
        S.dedicated = !!m.dedicated; S.netMode = m.netMode || 'lan';
        if (m.picks) S.picks = m.picks;
        S.lobReady = new Set(Array.isArray(m.lobReady) ? m.lobReady : []);
        S.pings = m.pings && typeof m.pings === 'object' ? { ...m.pings } : {};
        S.botSlots = Array.isArray(m.botSlots) ? m.botSlots.slice() : [];
        if (m.len) S.len = Number(m.len) || S.len; if (m.diff) { S.diff = m.diff; C().run.diff = m.diff; } if (m.team) { S.team = Number(m.team) || S.team; C().run.team = S.team; } S.running = !!m.running;
        saveRoomToken(S.room, false);
        bus.online = true; bus.host = simHost(); bus.my = S.id; bus.out = send; bus.reset(); N().setSender(send);
        S.pick = S.pick || defaultPick();
        if (simHost()) { S.picks = { [S.id]: S.pick }; S.len = C().run.len; S.team = C().run.team || 8; S.diff = C().run.diff || S.diff; }
        else send({ t: 'pick', f: S.pick, to: 'host' });
        if (S.dedicated && S.host && pendingCfg) {
          const pc = pendingCfg; pendingCfg = null;
          setCfg(pc);
        }
        startPing(); render(); break;
      case 'join': if ('from' in m) break; S.players = m.players; if (simHost()) { S.picks[m.id] ??= defaultPick(); bcastLobby(); } toast(`<b>${esc(m.name)}</b> joined`, '#7dffa0'); sfx.chime?.(); render(); break;
      case 'renamed': {
        if ('from' in m) break;
        const member = S.players.find((p) => p.id === m.id);
        if (member) member.name = m.name;
        if (m.id === S.id && rename.open) rename.close();
        render(); break;
      }
      case 'renameError': if (!('from' in m) && rename.open) { field.setCustomValidity(m.msg); field.reportValidity(); } break;
      case 'leave': {
        if ('from' in m) break;
        const who = nameOf(m.id); S.players = m.players; if (!m.wasHost) delete S.picks[m.id]; if (m.host) S.hostId = m.host;
        if (m.wasHost) {
          S.hostAway = false; N().setPaused?.(!!S.reconnecting);
          if (m.host === S.id && !S.host) {
            S.host = true; bus.host = simHost(); const ph = S.phase;
            if (!S.dedicated) {
              // S.running means a room run is in progress (the title-screen demo does not count)
              if (ph === 'loading') backToLobby(); else if (S.running) { S.phase = 'run'; N().promote(S.players.filter((p) => !p.away).map((p) => p.id)); }
              S.picks[S.id] ??= S.pick || defaultPick(); bcastLobby();
            }
            toast(`<b>${esc(who)}</b> (leader) left · <b>you</b> are the room leader now`, '#ffd34d');
          } else toast(`<b>${esc(who)}</b> (leader) left · <b>${esc(nameOf(m.host))}</b> leads the room now`, '#ffd34d');
        } else {
          if (simHost()) { N().dropRemote(m.id); bcastLobby(); } toast(`<b>${esc(who)}</b> left`, '#ff8a7a');
        }
        sfx.thud?.(); hudUpdate(); render(); break;
      }
      // someone dropped off or came back: in dedicated server mode the battle never pauses; server AI covers any dropped player seamlessly
      case 'presence': {
        if ('from' in m || m.id === S.id) break;
        const who = m.name || nameOf(m.id), p = S.players.find((x) => x.id === m.id); if (p) p.away = m.state === 'away';
        if (m.state === 'away') {
          if (!S.dedicated && m.id === S.hostId) { S.hostAway = true; N().setPaused?.(true); toast(`<b>${esc(who)}</b> (host) lost connection · holding the room…`, '#ffd34d'); }
          else { if (simHost()) N().cover?.(m.id); toast(`<b>${esc(who)}</b> lost connection · AI holds their hero until they return`, '#ffd34d'); }
        } else {
          if (!S.dedicated && m.id === S.hostId) { S.hostAway = false; N().setPaused?.(!!S.reconnecting); toast(`<b>${esc(who)}</b> (host) is back`, '#7dffa0'); }
          else { if (simHost()) N().uncover?.(m.id); toast(`<b>${esc(who)}</b> is back`, '#7dffa0'); }
        }
        hudUpdate(); render(); break;
      }
      case 'resync': if (simHost()) N().resync?.(); break;

      case 'promoted': {
        if ('from' in m) break;
        if (Array.isArray(m.players)) S.players = m.players;
        if (m.host) {
          S.hostId = m.host;
          S.host = m.host === S.id;
          bus.host = simHost();
          toast(S.host ? '<b>👑 You were promoted to Host!</b>' : `<b>👑 ${esc(nameOf(m.host))}</b> is now the room Host`, '#ffd34d');
          sfx.chime?.();
        }
        render(); break;
      }
      case 'closed': case 'error': if ('from' in m) break; S.msg = m.msg; { const w = S.ws; S.ws = null; w?.close(); } teardown(); break;
      case 'pong': if ('from' in m) break; S.ping = Math.round(performance.now() - m.ts); S.pings[S.id] = S.ping; N().setPing?.(S.ping); break;
      case 'pick': if (simHost() && heroOf(m.f)) { S.picks[m.from] = m.f; bcastLobby(); render(); } break;
      case 'lob':
        if (isFromHost) {
          S.picks = m.picks || {}; S.len = Number(m.len) || 180; S.running = !!m.running;
          if (m.host) { S.hostId = m.host; S.host = m.host === S.id; bus.host = simHost(); }
          if (Array.isArray(m.lobReady)) S.lobReady = new Set(m.lobReady);
          if (m.pings && typeof m.pings === 'object') S.pings = { ...m.pings };
          if (Array.isArray(m.botSlots)) S.botSlots = m.botSlots.slice();
          if (m.netMode) S.netMode = m.netMode;
          if (m.diff) { S.diff = m.diff; C().run.diff = m.diff; }
          if (m.team) { S.team = Number(m.team) || S.team; C().run.team = S.team; }
          render();
        }
        break;
      case 'skip':
        if (isFromHost && S.phase === 'loading') {
          if (prepping) prepSkip = true;
          else { S.phase = 'lobby'; open(); toast('The run started before you finished loading. Hit <b>Join the fight</b> to jump in.', '#ffd34d'); }
        }
        break;
      case 'prep': if (isFromHost) { S.tune = null; guestPrep(m); } break;
      case 'ready': if (simHost()) S.ready.add(m.from); break;
      case 'go': if (isFromHost) { S.tune = null; guestGo(m); } break;
      case 'late': if (isFromHost) guestLate(m); break;
      case 'want': if (simHost()) hostWant(m); break;
      case 's': if (isFromHost) N().apply(m); break;
      case 'pos': if (simHost()) N().input(m.from, m); break;
      case 'cast': if (simHost()) N().cast(m.from, m.i); break;
      case 'tg': if (simHost()) N().target(m.from, m.id); break;
      case 'rs': if (simHost()) N().respawnMe(m.from); break;
      case 'w':
        if (typeof m.k !== 'string') break;
        if (m.k.startsWith('ask:') ? simHost() : isFromHost) { if (m.kp && isFromHost) bus.record(m.k, m.d, m.key); bus.fire(m.k, m.d, m.from); }
        break;
      case 'chat': toast(`<b style="color:${colorOf(S.picks[m.from])}">${esc(nameOf(m.from))}</b>: ${esc(m.txt)}`, '#9fd8ff'); sfx.ping?.(1.3); break;
      case 'mping':
        if (Number.isFinite(m.x) && Number.isFinite(m.z)) {
          window.__mapPing?.(m.x, m.z, { kind: m.kind === 'dead' ? 'dead' : 'ping', label: m.label || nameOf(m.from), remote: true, ensureVisible: m.kind === 'dead' });
        }
        break;
      case 'back': if (isFromHost) backToLobby(); break;
      // Host Tuning panel values (already clamped by the server). The host's own panel owns its local TUNE, so it ignores the echo.
      case 'tune':
        if (!isFromHost || !m.tune || typeof m.tune !== 'object') break;
        S.tune = { ...TUNE_DEFAULTS, ...sanitizeTune(m.tune) };
        if (!S.host) setTune(S.tune);
        break;
    }
  };
  let pingT = 0, pendingCfg = null;
  const startPing = () => { clearInterval(pingT); pingT = setInterval(() => { send({ t: 'ping', ts: performance.now(), rtt: S.ping || 0 }); if (S.room && S.ws?.readyState === 1) saveRoomToken(S.room, false); hudUpdate(); }, 1500); };

  // ------------------------------------------------------------ starting a run
  const clsOf = (f) => heroOf(f).cls;
  const hostStart = async () => {
    if (!S.host || S.phase !== 'lobby') return;
    if (S.dedicated) {
      const botFiles = window.__lobby?.getBotFiles?.() || [];
      send({ t: 'start', botHunt: autonomy.hunt, team: S.team, diff: S.diff, botFiles });
      return;
    }
    S.phase = 'loading'; S.ready.clear(); S.seed = Math.floor(1000 + Math.random() * 9000); render();
    const guests = S.players.filter((p) => p.id !== S.id), R = C().run; R.len = S.len; R.team = Math.max(S.team || R.team || 8, Math.min(8, S.players.length));
    toPlayers({ t: 'prep', seed: S.seed, len: S.len });
    await N().loadSeed(S.seed);
    const t0 = performance.now(); while (guests.some((p) => !S.ready.has(p.id)) && performance.now() - t0 < 25000) await new Promise((r) => setTimeout(r, 100));
    const here = S.players.filter((p) => p.id === S.id || S.ready.has(p.id));
    const remotes = here.filter((p) => p.id !== S.id).map((p) => ({ nid: p.id, file: S.picks[p.id] || defaultPick(), name: p.name }));
    bus.reset(); N().begin({ host: true, my: S.id, name: nameOf(S.id) });
    const f = S.picks[S.id]; R.look[clsOf(f)] = f; S.running = true; closeLobby(); window.__lobby?.close?.();
    await C().startRun(clsOf(f), { remotes });
    const spots = {}; for (const r of remotes) spots[r.nid] = N().pos(r.nid);
    // only guests who finished loading are in the run; anyone still loading stays in the lobby and can use "Join the fight"
    const inRun = new Set(remotes.map((r) => r.nid));
    for (const r of remotes) send({ t: 'go', spots, picks: S.picks, to: r.nid });
    // a guest still loading at the cutoff goes back to the lobby, where "Join the fight" brings them in
    for (const p of guests) if (!inRun.has(p.id)) send({ t: 'skip', to: p.id });
    S.phase = 'run'; bcastLobby(); hudUpdate();
  };
  let prepping = false, prepSkip = false;
  const guestPrep = async (m) => {
    window.__attract?.stop?.();
    S.phase = 'loading'; S.len = m.len; C().run.len = m.len; S.running = true; prepping = true; prepSkip = false; render();
    await N().loadSeed(m.seed); S.seed = m.seed; prepping = false;
    if (prepSkip) { prepSkip = false; S.phase = 'lobby'; open(); toast('The run started before you finished loading. Hit <b>Join the fight</b> to jump in.', '#ffd34d'); return; }
    send({ t: 'ready', to: 'host' });
  };
  const guestGo = async (m) => {
    window.__attract?.stop?.();
    S.picks = m.picks; const f = S.picks[S.id] || S.pick || defaultPick(), R = C().run; R.look[clsOf(f)] = f; N().begin({ host: false, my: S.id, name: nameOf(S.id) }); closeLobby(); window.__lobby?.close?.();
    await C().startRun(clsOf(f), { ghost: true, spot: m.spots[S.id] || [0, 0] }); S.phase = 'run'; hudUpdate();
  };
  // someone arriving while a run is going: the host adds their hero and sends the world so far
  const hostWant = async (m) => {
    if (!S.host || S.phase !== 'run' || !C().run.on) return; S.picks[m.from] = m.f; const f = m.f;
    const P = await N().addRemote({ nid: m.from, file: f, name: nameOf(m.from) }); if (!P) return;
    send({ t: 'late', to: m.from, seed: S.seed, len: S.len, diff: S.diff, team: S.team, spot: N().pos(m.from), picks: S.picks, log: bus.log, time: C().run.t }); bcastLobby();
  };
  const guestLate = async (m) => {
    window.__attract?.stop?.();
    S.phase = 'loading'; S.picks = m.picks || S.picks; S.len = m.len || S.len; C().run.len = S.len;
    if (m.diff) { S.diff = m.diff; C().run.diff = m.diff; }
    if (m.team) { S.team = Number(m.team) || S.team; C().run.team = S.team; }
    render();
    if (S.seed !== m.seed) { await N().loadSeed(m.seed); S.seed = m.seed; }
    const f = S.picks[S.id] || S.pick || defaultPick(), R = C().run; R.look[clsOf(f)] = f; N().begin({ host: false, my: S.id, name: nameOf(S.id) }); closeLobby(); window.__lobby?.close?.();
    await C().startRun(clsOf(f), { ghost: true, spot: m.spot || [0, 0] }); bus.replay = true; for (const [t, d, k] of m.log || []) { bus.record(t, d, k); bus.fire(t, d); } bus.replay = false;
    S.phase = 'run'; N().resumeSync(); send({ t: 'resync', to: 'host' }); hudUpdate();
    if (m.rejoined) toast('<b>Back in the fight — took over your hero!</b>', '#7dffa0');
  };
  const backToLobby = () => { N().end(); N().begin({ host: simHost(), my: S.id, name: nameOf(S.id) }); try { C().endRun(); } catch { /* ok */ } S.phase = 'lobby'; S.running = false; bus.reset(); hud.classList.remove('on'); open(); };

  // end-of-run card: only the room leader decides what happens next
  N().onEnd((card) => {
    if (S.phase !== 'run') return;
    const go = card.querySelector('#cb-go'), nw = card.querySelector('#cb-new');
    if (!S.host) { go?.remove(); nw.textContent = 'Waiting for the leader…'; nw.disabled = true; nw.style.opacity = 0.5; return; }
    nw.textContent = 'Back to lobby'; nw.onclick = () => { card.style.display = 'none'; if (S.dedicated) { send({ t: 'back' }); } else { toPlayers({ t: 'back' }); backToLobby(); bcastLobby(); } };
  });

  // ------------------------------------------------------------ lobby screen
  const portrait = (f) => N().portrait(f);
  const heroTiles = () => roster().map((r) => `<div class="nt-h ${S.pick === r.file ? 'on' : ''}" data-f="${r.file}" style="--c:${r.color}"><img alt="" src="${portrait(r.file)}">${heroIconSvg(r.file, 20, r.color)}<b>${r.label}</b><small>${classLabel(r.cls)}</small></div>`).join('');
  const render = () => {
    if (rename.open && (S.phase !== 'lobby' || S.host || S.reconnecting)) rename.close();
    window.__lobby?.syncNet?.();
    if (!el.classList.contains('on')) return;
    if (S.phase === 'off') {
      const link = new URLSearchParams(location.search).get('join') || S.lastRoom || '';
      el.innerHTML = `<div class="nt-card"><h2>🌐 Play online</h2><p>Up to 8 players. Empty squad slots are filled by friendly AI heroes.</p>
        <h3>Your name</h3><div class="nt-row"><input id="nt-name" maxlength="14" value="${esc(S.name)}"></div>
        <h3>Start a room</h3><div class="nt-row"><button class="nt-btn" id="nt-new" ${S.busy ? 'disabled' : ''}>Create a room</button><span style="opacity:.7">You get a 4-letter code to share.</span></div>
        <h3>Join a friend</h3><div class="nt-row"><input class="code" id="nt-code" maxlength="4" placeholder="CODE" value="${esc(link)}"><button class="nt-btn" id="nt-join" ${S.busy ? 'disabled' : ''}>Join</button></div>
        <div class="nt-err">${esc(S.msg)}${S.busy ? 'Connecting…' : ''}</div><div class="nt-row"><button class="nt-btn alt" id="nt-back">← Back to solo</button></div></div>`;
      const nm = el.querySelector('#nt-name'); nm.oninput = () => { S.name = nm.value.trim() || S.name; try { localStorage.setItem('oz-name', S.name); } catch { /* private mode */ } };
      el.querySelector('#nt-new').onclick = () => connect(true);
      el.querySelector('#nt-join').onclick = () => { const c = el.querySelector('#nt-code').value.trim(); if (c.length === 4) connect(false, c); else { S.msg = 'Enter the 4-letter room code.'; render(); } };
      el.querySelector('#nt-back').onclick = () => { closeLobby(); };
      return;
    }
    const baseOrigin = S.lanUrl || location.origin;
    const link = `${baseOrigin}${location.pathname}?join=${S.room}`, slots = Array.from({ length: 8 }, (_, i) => S.players[i]);
    const status = S.phase === 'loading' ? 'Building the island…' : S.running ? 'A run is in progress.' : '';
    const srvTag = S.dedicated ? (S.netMode === 'lan' ? '⚡ Dedicated · Pure LAN (120 Hz)' : '🌐 Dedicated · Internet (30 Hz)') : (S.host ? 'Host' : 'Host: ' + esc(nameOf(S.hostId)));
    const DIFFS = [['cupcake', '🧁 Cupcake'], ['casual', '🌱 Casual'], ['standard', '⚔️ Standard'], ['heroic', '🔥 Heroic'], ['nightmare', '💀 Nightmare']];
    const targetTeam = Math.max(S.players.length, Math.min(8, Number(S.team) || 8));
    el.innerHTML = `<div class="nt-card"><div class="nt-row"><span class="nt-code">${esc(S.room)}</span><div><b>Room code</b><br><button class="nt-btn alt" id="nt-copy">Copy LAN invite</button> <small style="opacity:.68;margin-left:4px">${esc(link)}</small></div><div style="margin-left:auto;text-align:right;opacity:.85">${srvTag}<br>ping ${S.ping || '…'} ms</div></div>
      <h3>Players (${S.players.length}/${targetTeam} squad)</h3><div class="nt-pl">${slots.map((p, i) => { if (!p) return `<div class="nt-p empty"><span>${i < targetTeam ? 'AI fills slot' : 'Slot off'}</span></div>`; const f = S.picks[p.id]; return `<div class="nt-p ${p.id === S.id ? 'me' : ''}" style="--c:${colorOf(f)}"><img alt="" src="${f ? portrait(f) : ''}"><div>${f ? heroIconSvg(f, 22, colorOf(f)) : ''}<b>${esc(p.name)}</b><span>${p.id === S.hostId ? '👑 ' : ''}${f ? heroOf(f).label : '…'}</span></div></div>`; }).join('')}</div>
      <h3>Your hero</h3><div class="nt-hero">${heroTiles()}</div>
      ${!S.host && S.phase === 'lobby' ? '<button class="nt-btn alt" id="nt-rename">Change name</button>' : ''}
      <div class="nt-row" style="margin-top:12px">${S.host ? `<span style="opacity:.75">Squad</span>${[4, 6, 8].map((n) => `<button class="nt-btn ${targetTeam === n ? '' : 'alt'}" data-team="${n}">${n}×</button>`).join('')}<span style="opacity:.75;margin-left:6px">Difficulty</span>${DIFFS.map(([k, l]) => `<button class="nt-btn ${S.diff === k ? '' : 'alt'}" data-diff="${k}">${l}</button>`).join('')}${S.dedicated ? `<span style="opacity:.75;margin-left:6px">Net</span>${[['lan', '⚡ LAN 120Hz'], ['internet', '🌐 Net 30Hz']].map(([k, l]) => `<button class="nt-btn ${S.netMode === k ? '' : 'alt'}" data-mode="${k}">${l}</button>`).join('')}` : ''}` : `<span style="opacity:.75">${targetTeam}× squad · ${esc(S.diff)}</span>`}
        <span style="margin-left:auto"></span>${S.host && !S.running ? `<button class="nt-btn" id="nt-start" ${S.phase !== 'lobby' ? 'disabled' : ''}>Start the run</button>` : S.running ? `<button class="nt-btn" id="nt-late" ${S.phase !== 'lobby' ? 'disabled' : ''}>Join the fight</button>` : '<span style="opacity:.75">Waiting for leader…</span>'}<button class="nt-btn alt" id="nt-leave">Leave</button></div>
      <div class="nt-err" style="color:#ffd34d">${status}</div></div>`;
    el.querySelectorAll('.nt-h').forEach((t) => (t.onclick = () => { S.pick = t.dataset.f; if (simHost()) { S.picks[S.id] = S.pick; bcastLobby(); } else send({ t: 'pick', f: S.pick, to: 'host' }); render(); }));
    el.querySelectorAll('[data-team]').forEach((b) => (b.onclick = () => { setCfg({ team: +b.dataset.team }); }));
    el.querySelectorAll('[data-diff]').forEach((b) => (b.onclick = () => { setCfg({ diff: b.dataset.diff }); }));
    el.querySelectorAll('[data-mode]').forEach((b) => (b.onclick = () => { setCfg({ netMode: b.dataset.mode }); }));
    el.querySelector('#nt-start')?.addEventListener('click', hostStart);
    el.querySelector('#nt-rename')?.addEventListener('click', editName);
    el.querySelector('#nt-late')?.addEventListener('click', () => joinRunning(S.pick));
    el.querySelector('#nt-leave').onclick = leave;
    el.querySelector('#nt-copy').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Invite link copied', '#7dffa0'); } catch { prompt('Copy this link', link); } };
  };
  const open = (code) => {
    el.classList.add('on'); N().portrait(roster()[0].file); render();
    if (code && S.phase === 'off' && !S.ws) connect(false, code);
  };
  const closeLobby = () => { el.classList.remove('on'); };
  const close = () => { closeLobby(); };
  setInterval(() => { if (el.classList.contains('on') && S.phase !== 'off') { const act = document.activeElement; if (!act || act.tagName !== 'INPUT') render(); } }, 2500);

  // ------------------------------------------------------------ in-run bits: status chip and quick chat
  const hudUpdate = () => {
    if (S.phase !== 'run' && S.phase !== 'loading') { hud.classList.remove('on'); return; }
    hud.classList.add('on');
    const status = S.reconnecting ? '<b style="color:#ffd34d">RECONNECTING · seat held</b>' : S.hostAway ? '<b style="color:#ffd34d">HOST RECONNECTING · paused</b>' : '<i>●</i>';
    const modeTag = S.dedicated ? (S.netMode === 'lan' ? ' · ⚡ LAN 120Hz' : ' · 🌐 NET 30Hz') : '';
    hud.innerHTML = `${status} ROOM ${esc(S.room)}${modeTag} · ${S.players.filter((p) => !p.away).length} online · <u>${Number(S.ping) || '…'} ms</u><br><u>Enter: chat</u>`;
  };
  window.addEventListener('keydown', (e) => {
    const inp = chat.firstChild;
    if (e.target && e.target.tagName === 'INPUT' && e.target !== inp) { e.stopPropagation(); return; }
    if (e.key === 'Enter' && S.phase === 'run' && !chat.style.display.includes('block')) { chat.style.display = 'block'; inp.value = ''; inp.focus(); e.preventDefault(); e.stopPropagation(); }
    else if (document.activeElement === inp) {
      e.stopPropagation();
      if (e.key === 'Enter') { const t = inp.value.trim(); if (t) { toPlayers({ t: 'chat', txt: t }); toast(`<b style="color:${colorOf(S.picks[S.id])}">${esc(nameOf(S.id))}</b>: ${esc(t)}`, '#9fd8ff'); } chat.style.display = 'none'; inp.blur(); }
      else if (e.key === 'Escape') { chat.style.display = 'none'; inp.blur(); }
    }
  }, true);

  const pick = (f) => {
    if (!heroOf(f)) return;
    S.pick = f;
    if (simHost()) { S.picks[S.id] = f; bcastLobby(); }
    else send({ t: 'pick', f, to: 'host' });
    render();
  };
  const setCfg = (patch = {}) => {
    if (patch.len != null) { S.len = Number(patch.len) || S.len; C().run.len = S.len; }
    if (patch.diff) { S.diff = patch.diff; C().run.diff = S.diff; }
    if (patch.team != null) { const tm = Math.max(1, Math.min(8, Math.round(Number(patch.team) || S.team))); S.team = tm; C().run.team = tm; }
    if (patch.netMode) S.netMode = patch.netMode === 'internet' ? 'internet' : 'lan';
    if (patch.botSlots && Array.isArray(patch.botSlots)) S.botSlots = patch.botSlots.slice();
    if (S.phase === 'off') { pendingCfg = { ...(pendingCfg || {}), ...patch }; return; }
    if (!S.host || S.running) return;
    if (S.dedicated) send({ t: 'cfg', len: S.len, netMode: S.netMode, diff: S.diff, team: S.team, botSlots: S.botSlots, botFiles: window.__lobby?.getBotFiles?.() || [] });
    else bcastLobby();
    render();
  };
  const setReady = (on) => {
    if (S.phase !== 'lobby' || S.running) return;
    if (on) S.lobReady.add(S.id); else S.lobReady.delete(S.id);
    if (S.dedicated) send({ t: 'lobReady', on: !!on });
    render();
  };
  const promoteHost = (targetId) => {
    if (!S.host || S.phase !== 'lobby' || S.running) return;
    if (S.dedicated) send({ t: 'promote', id: targetId });
  };
  const joinRunning = (file) => {
    if (S.phase !== 'lobby' || !S.running) return;
    const f = (file && heroOf(file)) ? file : (S.pick || defaultPick());
    S.pick = f;
    send({ t: 'want', f, to: 'host' });
    S.phase = 'loading';
    closeLobby(); window.__lobby?.close?.();
    render();
  };
  const setNetMode = (mode) => { setCfg({ netMode: mode }); };
  const setSimLatency = (ms) => { S.simPing = Math.max(0, Math.min(300, Number(ms) || 0)); N().setPing?.(S.ping + S.simPing); return S.simPing; };
  // Host Tuning panel -> server room (dedicated: server applies & echoes) or relay guests (badge + local gather/build knobs)
  const sendTune = (tune, act) => {
    if (!S.host || S.phase === 'off') return false;
    const o = { t: 'tune' };
    if (tune) o.tune = sanitizeTune(tune);
    if (S.dedicated) { if (typeof act === 'string') o.act = act; send(o); return true; }
    if (o.tune) toPlayers(o);
    return false;
  };
  const sendMapPing = (x, z, kind = 'ping', label = '') => {
    if (S.phase !== 'run' && S.phase !== 'lobby') return;
    send({ t: 'mping', x: +Number(x).toFixed(2), z: +Number(z).toFixed(2), kind: kind === 'dead' ? 'dead' : 'ping', label: String(label || S.name || '').slice(0, 24) });
  };
  const api = {
    open, close: closeLobby, state: S, connect, hostStart, joinRunning, setCfg, setReady, promoteHost, sendMapPing, leave, send, sendTune, pick, editName, setNetMode, setSimLatency,
    get active() { return S.phase !== 'off'; },
    autoJoin: () => {
      const c = new URLSearchParams(location.search).get('join');
      if (!c) return false;
      if (window.__lobby) { window.__lobby.open({ step: 1, mode: 'join', code: c }); connect(false, c); return true; }
      open(c); return true;
    },
  };
  window.__net = api;
  return api;
};
