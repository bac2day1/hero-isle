// Hyper-polished props.html-inspired floating glass-pill Homepage, Account Manager (Guest cookie + Passkey + Google),
// Profile / Match History, 12 Achievements, Open LAN Rooms, and Host/Player Settings for Hero Isle.
import { S, GFX_PRESETS, getQuality, setQuality, sfx } from './fx-core.js';
import { ROSTER, heroIconSvg } from './fx-heroes.js';
import { bgm } from './fx-bgm.js';
import { autonomy, AUTONOMY_PRESETS, saveAutonomy, setAutonomyPreset, BOT_SKILLS, getBotSkillId, setBotSkill } from './fx-ai.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const b64uToBuf = (s) => {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer;
};
const bufToB64u = (buf) => {
  let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const initHome = ({ stage, combat, net, toast }) => {
  let user = null, achievements = [], googleClientId = '', openRooms = [], leaderboard = [], histFilter = 'all', achSubTab = 'ach', activeTab = '', dark = false;

  const style = document.createElement('style');
  style.textContent = `
  .hm-nav{position:absolute;bottom:16px;left:50%;transform:translateX(-50%);z-index:12;display:none;align-items:center;gap:5px;flex-wrap:nowrap;justify-content:center;
    padding:6px 8px;border-radius:999px;background:rgba(248,250,255,.94);border:1.5px solid rgba(20,34,64,.16);color:#142038;
    font:700 12.5px system-ui,sans-serif;backdrop-filter:blur(10px);box-shadow:0 12px 34px rgba(8,14,28,.36);pointer-events:auto;max-width:96vw}
  body.attract .hm-nav{display:flex}
  body.attract .cb-cta{display:none !important}
  .hm-nav.dark{background:rgba(12,18,32,.94);border-color:rgba(159,216,255,.45);color:#eaf2ff}
  .hm-nav button{border:1px solid transparent;border-radius:999px;background:rgba(20,34,64,.07);color:inherit;font:700 12px system-ui,sans-serif;padding:7px 12px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
  .hm-nav.dark button{background:rgba(255,255,255,.08)}
  .hm-nav button:hover{border-color:#2678ff}
  .hm-nav button.on{background:rgba(20,34,64,.16);border-color:rgba(20,34,64,.35)}
  .hm-nav.dark button.on{background:rgba(159,216,255,.18);border-color:rgba(159,216,255,.55);color:#fff}
  .hm-nav button.hm-play,.hm-nav.dark button.hm-play{background:linear-gradient(180deg,#ffe066,#ffc832);color:#221600;border-color:#ffdb58;font-weight:900;padding:8px 18px;font-size:13.5px;box-shadow:0 4px 14px rgba(255,200,50,.4)}
  .hm-nav button.hm-play:hover,.hm-nav.dark button.hm-play:hover{filter:brightness(1.06)}
  .hm-nav .hm-user{background:rgba(38,120,255,.12);border-color:rgba(38,120,255,.28)}
  .hm-nav.dark .hm-user{background:rgba(125,255,160,.14);border-color:rgba(125,255,160,.32)}

  .hm-modal{position:absolute;inset:0;z-index:26;display:none;place-items:center;background:rgba(8,14,26,.55);backdrop-filter:blur(6px);pointer-events:auto;font-family:system-ui,sans-serif}
  .hm-modal.on{display:grid}
  .hm-card{width:min(920px,95vw);max-height:86vh;overflow-y:auto;border-radius:20px;padding:clamp(14px,3vw,24px);background:#f7f9fe;color:#142038;border:1.5px solid #d5dff2;box-shadow:0 24px 70px rgba(0,0,0,.45)}
  .hm-card.dark{background:#111a2e;color:#eaf2ff;border-color:#263658}
  .hm-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px}
  .hm-top h2{margin:0;font-size:21px}
  .hm-close{margin-left:auto;border:1px solid rgba(120,140,180,.35);background:transparent;color:inherit;border-radius:999px;padding:5px 13px;font:700 12px system-ui;cursor:pointer}
  .hm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
  .hm-box{background:#fff;border:1px solid #dbe3f3;border-radius:14px;padding:14px 16px}
  .hm-card.dark .hm-box{background:#18233c;border-color:#27385a}
  .hm-box h3{margin:0 0 8px;font-size:14px;text-transform:uppercase;letter-spacing:.06em;opacity:.7}
  .hm-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}
  .hm-btn{border:0;border-radius:10px;background:#1f6feb;color:#fff;font:700 13px system-ui;padding:8px 14px;cursor:pointer}
  .hm-btn.gold{background:#ffd34d;color:#221600;font-weight:800}
  .hm-btn.ok{background:#0f9d58;color:#fff}
  .hm-btn.alt{background:rgba(120,140,180,.18);color:inherit}
  .hm-btn:hover{filter:brightness(1.06)}
  .hm-in{border:1px solid rgba(120,140,180,.4);background:rgba(120,140,180,.08);color:inherit;border-radius:9px;padding:7px 11px;font:700 14px system-ui}
  .hm-in.code{width:96px;text-transform:uppercase;letter-spacing:.18em;text-align:center}
  .hm-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:12px}
  .hm-stat{background:#fff;border:1px solid #dbe3f3;border-radius:12px;padding:10px 12px;text-align:center}
  .hm-card.dark .hm-stat{background:#18233c;border-color:#27385a}
  .hm-stat b{display:block;font-size:20px;line-height:1.1}.hm-stat span{font-size:11px;opacity:.7}
  .hm-ach{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:9px}
  .hm-ac{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;background:#fff;border:1px solid #dbe3f3;opacity:.52}
  .hm-card.dark .hm-ac{background:#18233c;border-color:#27385a}
  .hm-ac.got{opacity:1;border-color:#0f9d58;box-shadow:0 0 0 1px rgba(15,157,88,.25)}
  .hm-ac i{font-style:normal;font-size:22px}.hm-ac b{display:block;font-size:13px}.hm-ac small{display:block;font-size:11.5px;opacity:.75}
  .hm-tab{width:100%;border-collapse:collapse;font-size:12.5px}
  .hm-tab th,.hm-tab td{text-align:left;padding:7px 8px;border-bottom:1px solid rgba(120,140,180,.2)}
  .hm-room{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:10px;background:rgba(120,140,180,.1);margin:5px 0}
  .hm-msg{font-size:12.5px;font-weight:700;min-height:18px;color:#0f9d58;margin-top:6px}
  .hm-msg.err{color:#d92b3a}
  body.attract .cb-cta{bottom:16px !important}`;
  document.head.appendChild(style);

  const nav = document.createElement('div'); nav.className = 'hm-nav';
  const modal = document.createElement('div'); modal.className = 'hm-modal';
  const card = document.createElement('div'); card.className = 'hm-card';
  modal.appendChild(card);
  stage.append(nav, modal);

  const apiFetch = async (url, opt = {}) => {
    const r = await fetch(url, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opt });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  };

  const applyTheme = (isDark) => {
    dark = !!isDark;
    nav.classList.toggle('dark', dark);
    card.classList.toggle('dark', dark);
    try { localStorage.setItem('hi_ui_theme', dark ? 'dark' : 'light'); } catch {}
  };
  applyTheme((() => { try { return localStorage.getItem('hi_ui_theme') === 'dark'; } catch { return false; } })());

  const loadAccount = async () => {
    const { ok, data } = await apiFetch('/api/auth/me');
    if (ok && data.user) {
      user = data.user;
      achievements = data.achievements || [];
      googleClientId = data.googleClientId || '';
      if (user.name && net()) net().state.name = user.name;
      if (user.prefs?.gfx && GFX_PRESETS[user.prefs.gfx]) setQuality(user.prefs.gfx);
      paintNav();
    }
  };
  const refreshRooms = async () => {
    try { const r = await fetch('/api/rooms', { cache: 'no-store' }); openRooms = await r.json(); } catch { openRooms = []; }
  };

  const paintNav = () => {
    const kindBadge = user?.kind === 'google' ? 'G' : user?.kind === 'passkey' ? '🔑' : '👤';
    const achN = user ? `${user.achievements.length}/${achievements.length || 12}` : '0/12';
    nav.innerHTML = `
      <button class="hm-play" data-tab="play">⚔ Start a Run</button>
      <button data-tab="profile" class="hm-user">${kindBadge} ${esc(user?.name || 'Guest')}</button>
      <button data-tab="ach" title="Achievements">🏆 ${achN}</button>
      <button data-tab="settings" title="Host &amp; Player Settings">⚙ Settings</button>
      <button data-sfx="1" title="SFX Shopping List">🔊 SFX</button>
      <button data-theme="1" title="Toggle light / dark menus">${dark ? '☀ Light' : '🌙 Dark'}</button>`;
    nav.querySelectorAll('[data-tab]').forEach((b) => {
      b.classList.toggle('on', activeTab === b.dataset.tab);
      b.onclick = (e) => { e.stopPropagation(); openTab(b.dataset.tab); };
    });
    nav.querySelector('[data-sfx]').onclick = (e) => { e.stopPropagation(); window.open('sfx-shopping-list.html', '_blank'); };
    nav.querySelector('[data-theme]').onclick = (e) => {
      e.stopPropagation();
      applyTheme(!dark);
      paintNav();
      if (user) apiFetch('/api/profile', { method: 'PATCH', body: JSON.stringify({ prefs: { theme: dark ? 'dark' : 'light' } }) });
    };
  };

  const close = () => { activeTab = ''; modal.classList.remove('on'); paintNav(); };
  modal.onclick = (e) => { if (e.target === modal) close(); };

  const setMsg = (txt, err = false) => { const m = card.querySelector('.hm-msg'); if (m) { m.textContent = txt; m.classList.toggle('err', err); } };

  const registerPasskey = async () => {
    if (!window.PublicKeyCredential) { setMsg('This browser does not support Passkeys.', true); return; }
    setMsg('Opening passkey prompt…');
    const opt = await apiFetch('/api/auth/passkey/register/options', { method: 'POST' });
    if (!opt.ok) { setMsg(opt.data.error || 'Passkey setup failed.', true); return; }
    try {
      const pk = opt.data;
      const cred = await navigator.credentials.create({
        publicKey: {
          ...pk,
          challenge: b64uToBuf(pk.challenge),
          user: { ...pk.user, id: b64uToBuf(pk.user.id) },
        },
      });
      const ver = await apiFetch('/api/auth/passkey/register/verify', {
        method: 'POST',
        body: JSON.stringify({
          id: cred.id,
          clientDataJSON: bufToB64u(cred.response.clientDataJSON),
          publicKey: cred.response.getPublicKey ? bufToB64u(cred.response.getPublicKey()) : '',
          name: user?.name,
        }),
      });
      if (!ver.ok) { setMsg(ver.data.error || 'Could not verify passkey.', true); return; }
      user = ver.data.user;
      toast?.('<b>🔑 Passkey registered!</b> Your profile & history are now protected.', '#7dffa0');
      renderTab();
    } catch (e) { setMsg(e?.name === 'NotAllowedError' ? 'Passkey prompt cancelled.' : String(e?.message || 'Passkey failed.'), true); }
  };

  const loginPasskey = async () => {
    if (!window.PublicKeyCredential) { setMsg('This browser does not support Passkeys.', true); return; }
    setMsg('Waiting for passkey…');
    const opt = await apiFetch('/api/auth/passkey/login/options', { method: 'POST' });
    if (!opt.ok) { setMsg('Could not start passkey sign-in.', true); return; }
    try {
      const pk = opt.data;
      const cred = await navigator.credentials.get({
        publicKey: {
          challenge: b64uToBuf(pk.challenge),
          rpId: pk.rpId,
          timeout: pk.timeout,
          userVerification: pk.userVerification,
          allowCredentials: (pk.allowCredentials || []).map((c) => ({ type: 'public-key', id: b64uToBuf(c.id) })),
        },
      });
      const ver = await apiFetch('/api/auth/passkey/login/verify', {
        method: 'POST',
        body: JSON.stringify({
          id: cred.id,
          clientDataJSON: bufToB64u(cred.response.clientDataJSON),
          authenticatorData: bufToB64u(cred.response.authenticatorData),
          signature: bufToB64u(cred.response.signature),
        }),
      });
      if (!ver.ok) { setMsg(ver.data.error || 'Passkey sign-in failed.', true); return; }
      user = ver.data.user;
      if (net()) net().state.name = user.name;
      toast?.(`<b>Welcome back, ${esc(user.name)}!</b>`, '#7dffa0');
      renderTab();
    } catch (e) { setMsg(e?.name === 'NotAllowedError' ? 'Passkey sign-in cancelled.' : String(e?.message || 'Passkey sign-in failed.'), true); }
  };

  const renderTab = () => {
    paintNav();
    if (!activeTab) return;
    if (activeTab === 'play') {
      const roomsHtml = openRooms.length
        ? openRooms.map((r) => `<div class="hm-room"><div><b>${esc(r.code)}</b> · ${esc(r.hostName)} · ${r.players}/${r.max} players · ${r.netMode === 'lan' ? '⚡ LAN 120Hz' : '🌐 Internet 30Hz'} ${r.running ? '(in progress)' : '(lobby)'}</div><button class="hm-btn ok" data-join="${esc(r.code)}">Join</button></div>`).join('')
        : '<div style="opacity:.65;font-size:13px">No open LAN rooms yet — host one and share the 4-letter code!</div>';
      card.innerHTML = `<div class="hm-top"><h2>⚔ Play Hero Isle</h2><button class="hm-close" id="hm-x">Close</button></div>
        <div class="hm-grid">
          <div class="hm-box">
            <h3>Solo / Co-Op with Smart AI</h3>
            <p style="margin:4px 0 10px;opacity:.78;font-size:13px">Pick your hero, squad size (1–8), and AI autonomy. Command your team with F1–F5.</p>
            <div class="hm-row"><button class="hm-btn gold" id="hm-solo">⚔ Pick Hero &amp; Deploy</button></div>
          </div>
          <div class="hm-box">
            <h3>Dedicated Server · Host or Join</h3>
            <p style="margin:4px 0 10px;opacity:.78;font-size:13px">Server runs authoritative 120 Hz LAN / 30 Hz Internet physics so every browser stays 144+ FPS.</p>
            <div class="hm-row">
              <button class="hm-btn" id="hm-host">⚡ Host Dedicated Game</button>
              <input class="hm-in code" id="hm-code" maxlength="4" placeholder="CODE">
              <button class="hm-btn ok" id="hm-join">Join</button>
            </div>
          </div>
        </div>
        <div class="hm-box" style="margin-top:12px">
          <h3>Open LAN Rooms on This Server</h3>
          ${roomsHtml}
        </div>`;
      card.querySelector('#hm-solo').onclick = () => { close(); window.__attract?.stop?.(); combat()?.reset?.(); combat()?.showPicker?.(); };
      card.querySelector('#hm-host').onclick = () => { close(); window.__attract?.stop?.(); combat()?.reset?.(); net()?.open?.(); net()?.connect?.(true); };
      card.querySelector('#hm-join').onclick = () => { const c = card.querySelector('#hm-code').value.trim().toUpperCase(); if (c.length === 4) { close(); window.__attract?.stop?.(); combat()?.reset?.(); net()?.open?.(c); } };
      card.querySelectorAll('[data-join]').forEach((b) => (b.onclick = () => { close(); window.__attract?.stop?.(); combat()?.reset?.(); net()?.open?.(b.dataset.join); }));
    } else if (activeTab === 'profile') {
      const st = user?.stats || {}, hist = user?.history || [];
      const filtered = hist.filter((h) => histFilter === 'all' ? true : histFilter === 'wins' ? h.win : histFilter === 'dm' ? (h.dmRound || 0) > 0 : !!h.online);
      const acctLabel = user?.kind === 'google' ? `Google Account (${esc(user.email)})` : user?.kind === 'passkey' ? `Passkey Account (${user.passkeyCount} key${user.passkeyCount === 1 ? '' : 's'})` : 'Guest Account (saved via secure cookie)';
      const pkRows = (user?.passkeys || []).map((p) => `<div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-top:5px;padding:4px 8px;border-radius:8px;background:rgba(120,140,180,.12)"><span>🔑 Key #${p.idx + 1} (${esc(p.tag)}…)</span><button class="hm-btn alt" style="padding:2px 8px;font-size:11px" data-delpk="${p.idx}">Remove</button></div>`).join('');
      const histRows = filtered.length
        ? filtered.slice(0, 15).map((h) => `<tr><td>${h.win ? '🏆 Win' : '💀 Loss'}${h.dmRound ? ` · DM Rd ${h.dmRound}` : ''}</td><td>${esc(h.hero)}</td><td>${esc(h.mode)}</td><td>${fmt(h.time)}</td><td>${h.kills}${h.towerKills ? ` <small style="opacity:.65">(${h.towerKills} tw)</small>` : ''}</td><td>Lv ${h.level}</td></tr>`).join('')
        : '<tr><td colspan="6" style="opacity:.65">No matching runs yet — jump into an expedition to build your history!</td></tr>';
      card.innerHTML = `<div class="hm-top"><h2>👤 Profile &amp; Account</h2><button class="hm-close" id="hm-x">Close</button></div>
        <div class="hm-kpi">
          <div class="hm-stat"><b>${st.runs || 0}</b><span>Runs Played</span></div>
          <div class="hm-stat"><b>${st.wins || 0}</b><span>Victories</span></div>
          <div class="hm-stat"><b>${st.kills || 0}</b><span>Lifetime Kills</span></div>
          <div class="hm-stat"><b>${st.bosses || 0}</b><span>Bosses Felled</span></div>
          <div class="hm-stat"><b>${st.bestDmRound ? 'Rd ' + st.bestDmRound : '—'}</b><span>Best Death March</span></div>
          <div class="hm-stat"><b>${st.fastestWin ? fmt(st.fastestWin) : fmt(st.bestTime || 0)}</b><span>${st.fastestWin ? 'Fastest Extract' : 'Longest Run'}</span></div>
        </div>
        <div class="hm-grid">
          <div class="hm-box">
            <h3>Player Identity</h3>
            <div style="font-size:12px;opacity:.75;margin-bottom:6px">${acctLabel}</div>
            <div class="hm-row">
              <input class="hm-in" id="hm-nm" maxlength="16" value="${esc(user?.name || '')}">
              <select class="hm-in" id="hm-fav">${ROSTER.map((r) => `<option value="${r.file}" ${user?.favHero === r.file ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
              <button class="hm-btn ok" id="hm-save">Save</button>
            </div>
            <div class="hm-msg"></div>
          </div>
          <div class="hm-box">
            <h3>Passkey &amp; Google Account</h3>
            <p style="margin:4px 0 8px;font-size:12.5px;opacity:.75">Guest history &amp; achievements carry over automatically when you add a Passkey or Google account.</p>
            <div class="hm-row">
              <button class="hm-btn" id="hm-pk-reg">🔑 Add Passkey</button>
              <button class="hm-btn alt" id="hm-pk-in">🔑 Sign in w/ Passkey</button>
              <button class="hm-btn alt" id="hm-g-in">${googleClientId ? 'G Sign in w/ Google' : 'G Google (set GOOGLE_CLIENT_ID)'}</button>
              ${user?.kind !== 'guest' ? '<button class="hm-btn alt" id="hm-out">Sign out</button>' : ''}
            </div>
            ${pkRows}
          </div>
        </div>
        <div class="hm-box" style="margin-top:12px">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:8px">
            <h3 style="margin:0">Match History (${filtered.length})</h3>
            <div class="hm-row" style="gap:4px">
              ${[['all','All'],['wins','🏆 Wins'],['dm','☠ Death March'],['online','🌐 LAN/Online']].map(([k,l]) => `<button class="hm-btn ${histFilter === k ? 'ok' : 'alt'}" style="padding:3px 9px;font-size:11px" data-hf="${k}">${l}</button>`).join('')}
            </div>
          </div>
          <table class="hm-tab"><tr><th>Result</th><th>Hero</th><th>Mode</th><th>Time</th><th>Kills</th><th>Level</th></tr>${histRows}</table>
        </div>`;
      card.querySelectorAll('[data-hf]').forEach((b) => { b.onclick = () => { histFilter = b.dataset.hf; renderTab(); }; });
      card.querySelectorAll('[data-delpk]').forEach((b) => {
        b.onclick = async () => {
          const r = await apiFetch('/api/auth/passkey', { method: 'DELETE', body: JSON.stringify({ idx: Number(b.dataset.delpk) }) });
          if (r.ok) { user = r.data.user; toast?.('Passkey removed from account', '#ffd34d'); renderTab(); }
        };
      });
      card.querySelector('#hm-save').onclick = async () => {
        const name = card.querySelector('#hm-nm').value.trim(), favHero = card.querySelector('#hm-fav').value;
        const r = await apiFetch('/api/profile', { method: 'PATCH', body: JSON.stringify({ name, favHero }) });
        if (r.ok) { user = r.data.user; if (net()) net().state.name = user.name; paintNav(); setMsg('Profile saved to your account!'); }
      };
      card.querySelector('#hm-pk-reg').onclick = registerPasskey;
      card.querySelector('#hm-pk-in').onclick = loginPasskey;
      card.querySelector('#hm-g-in').onclick = () => {
        if (!googleClientId) { setMsg('Add GOOGLE_CLIENT_ID=... to pitch/.env and restart serve.mjs to enable Google Sign-In.', true); return; }
        if (window.google?.accounts?.id) {
          window.google.accounts.id.initialize({
            client_id: googleClientId,
            callback: async (resp) => {
              const r = await apiFetch('/api/auth/google', { method: 'POST', body: JSON.stringify({ credential: resp.credential }) });
              if (r.ok) { user = r.data.user; if (net()) net().state.name = user.name; toast?.(`<b>Signed in with Google as ${esc(user.name)}</b>`, '#7dffa0'); renderTab(); }
              else setMsg(r.data.error || 'Google sign-in failed.', true);
            },
          });
          window.google.accounts.id.prompt();
        } else {
          const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
          s.onload = () => card.querySelector('#hm-g-in')?.click();
          document.head.appendChild(s);
          setMsg('Loading Google Identity Services…');
        }
      };
      card.querySelector('#hm-out')?.addEventListener('click', async () => {
        const r = await apiFetch('/api/auth/logout', { method: 'POST' });
        if (r.ok) { user = r.data.user; toast?.('Switched to a fresh Guest profile', '#ffd34d'); renderTab(); }
      });
    } else if (activeTab === 'ach') {
      const got = new Set(user?.achievements || []);
      const lbRows = leaderboard.length
        ? leaderboard.map((r, i) => `<tr><td><b>#${i + 1}</b></td><td>${esc(r.name)}</td><td>${r.wins} / ${r.runs}</td><td>${r.kills.toLocaleString()}</td><td>${r.bestDmRound ? '☠ Rd ' + r.bestDmRound : '—'}</td><td>${r.fastestWin ? fmt(r.fastestWin) : '—'}</td></tr>`).join('')
        : '<tr><td colspan="6" style="opacity:.65">No completed runs on this server yet — finish an expedition to claim #1!</td></tr>';
      card.innerHTML = `<div class="hm-top">
          <h2>${achSubTab === 'ach' ? `🏆 Achievements (${got.size} / ${achievements.length})` : '🏅 Server Leaderboard'}</h2>
          <div class="hm-row" style="gap:6px">
            <button class="hm-btn ${achSubTab === 'ach' ? 'ok' : 'alt'}" data-asub="ach">🏆 Achievements</button>
            <button class="hm-btn ${achSubTab === 'lb' ? 'ok' : 'alt'}" data-asub="lb">🏅 Leaderboard</button>
          </div>
          <button class="hm-close" id="hm-x">Close</button>
        </div>
        ${achSubTab === 'ach'
          ? `<div class="hm-ach">${achievements.map((a) => `<div class="hm-ac${got.has(a.id) ? ' got' : ''}"><i>${a.ico}</i><div><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></div></div>`).join('')}</div>`
          : `<div class="hm-box"><table class="hm-tab"><tr><th>Rank</th><th>Player</th><th>Wins / Runs</th><th>Total Slays</th><th>Death March Best</th><th>Fastest Clear</th></tr>${lbRows}</table></div>`}`;
      card.querySelectorAll('[data-asub]').forEach((b) => {
        b.onclick = async () => {
          achSubTab = b.dataset.asub;
          if (achSubTab === 'lb') {
            const r = await apiFetch('/api/leaderboard');
            if (r.ok && Array.isArray(r.data.leaderboard)) leaderboard = r.data.leaderboard;
          }
          renderTab();
        };
      });
    } else if (activeTab === 'settings') {
      const curGfx = getQuality();
      card.innerHTML = `<div class="hm-top"><h2>⚙ Host &amp; Player Settings</h2><button class="hm-close" id="hm-x">Close</button></div>
        <div class="hm-grid">
          <div class="hm-box">
            <h3>Graphics (4K / 144 Hz)</h3>
            <div class="hm-row">${Object.entries(GFX_PRESETS).map(([k, p]) => `<button class="hm-btn ${curGfx === k ? 'ok' : 'alt'}" data-g="${k}">${p.label}</button>`).join('')}</div>
            <h3 style="margin-top:12px">Audio</h3>
            <div class="hm-row">
              <button class="hm-btn ${S.sound ? 'ok' : 'alt'}" id="hm-sfx">${S.sound ? '🔊 SFX On' : '🔇 SFX Off'}</button>
              <button class="hm-btn ${bgm.on ? 'ok' : 'alt'}" id="hm-bgm">${bgm.on ? '🎵 Music On' : '🎵 Music Off'}</button>
              <input type="range" id="hm-vol" min="0" max="100" value="${Math.round(bgm.vol * 100)}">
            </div>
          </div>
          <div class="hm-box">
            <h3>Host Bot Autonomy</h3>
            <div class="hm-row">${Object.entries(AUTONOMY_PRESETS).map(([id, p]) => `<button class="hm-btn alt" data-au="${id}">${p.label}</button>`).join('')}</div>
            <h3 style="margin-top:12px">Bot Skill / Micro Level</h3>
            <div class="hm-row">${Object.entries(BOT_SKILLS).map(([id, p]) => `<button class="hm-btn ${getBotSkillId() === id ? 'ok' : 'alt'}" data-sk="${id}">${p.label}</button>`).join('')}</div>
            <h3 style="margin-top:12px">Interface Theme</h3>
            <div class="hm-row">
              <button class="hm-btn ${!dark ? 'ok' : 'alt'}" id="hm-lt">☀ Light Mode</button>
              <button class="hm-btn ${dark ? 'ok' : 'alt'}" id="hm-dk">🌙 Dark Mode</button>
            </div>
          </div>
        </div>`;
      card.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => { setQuality(b.dataset.g); apiFetch('/api/profile', { method: 'PATCH', body: JSON.stringify({ prefs: { gfx: b.dataset.g } }) }); renderTab(); }));
      card.querySelector('#hm-sfx').onclick = () => { S.sound = !S.sound; try { localStorage.setItem('sfxOn', JSON.stringify(S.sound)); } catch {} renderTab(); };
      card.querySelector('#hm-bgm').onclick = () => { bgm.toggle(); renderTab(); };
      card.querySelector('#hm-vol').oninput = (e) => bgm.setVol(e.target.value / 100);
      card.querySelectorAll('[data-au]').forEach((b) => (b.onclick = () => { setAutonomyPreset(b.dataset.au); saveAutonomy(); toast?.(`Bot autonomy: <b>${AUTONOMY_PRESETS[b.dataset.au].label}</b>`, '#7dffa0'); }));
      card.querySelectorAll('[data-sk]').forEach((b) => (b.onclick = () => { setBotSkill(b.dataset.sk); toast?.(`Bot skill: <b>${BOT_SKILLS[b.dataset.sk].label}</b>`, '#7dffa0'); renderTab(); }));
      card.querySelector('#hm-lt').onclick = () => { applyTheme(false); renderTab(); };
      card.querySelector('#hm-dk').onclick = () => { applyTheme(true); renderTab(); };
    }
    card.querySelector('#hm-x')?.addEventListener('click', close);
  };

  const openTab = async (tab) => {
    sfx.ping?.(1.1);
    activeTab = tab;
    modal.classList.add('on');
    if (tab === 'play') await refreshRooms();
    else if (tab === 'profile' || tab === 'ach') await loadAccount();
    renderTab();
  };

  // Record finished human matches automatically and pop unlocked achievement toasts
  const recordRun = async (summary) => {
    const r = await apiFetch('/api/history', { method: 'POST', body: JSON.stringify(summary) });
    if (r.ok && r.data.user) {
      user = r.data.user;
      paintNav();
      for (const a of r.data.unlocked || []) {
        sfx.chime?.();
        toast?.(`<b>🏆 Achievement Unlocked: ${esc(a.name)}</b> · ${esc(a.desc)}`, '#ffd34d');
      }
    }
  };

  paintNav();
  loadAccount();
  return { openTab, close, recordRun, getUser: () => user };
};
