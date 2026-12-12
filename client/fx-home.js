// Hyper-polished props.html-inspired floating glass-pill Homepage, Account Manager (Guest cookie + Passkey + Google),
// Profile / Match History, 12 Achievements and Open LAN Rooms for Hero Isle. The Settings tab opens the shared settings overlay.
import { GFX_PRESETS, setQuality, migrateQuality, hasSavedQuality, sfx } from './fx-core.js';
import { ROSTER, heroIconSvg } from './fx-heroes.js';
import { openSettings } from './fx-settings.js';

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
  let user = null, achievements = [], googleClientId = '', leaderboard = [], histFilter = 'all', achSubTab = 'ach', activeTab = '', dark = false;

  const style = document.createElement('style');
  style.textContent = `
  .hm-nav{position:absolute;bottom:18px;left:50%;transform:translateX(-50%);z-index:12;display:none;align-items:center;gap:7px;flex-wrap:nowrap;justify-content:center;
    padding:6px 8px;border-radius:16px;background:linear-gradient(180deg,rgba(18,26,46,.95),rgba(9,14,26,.97));border:1px solid rgba(255,255,255,.15);color:#eaf2ff;
    font:700 13px system-ui,-apple-system,"Segoe UI",sans-serif;backdrop-filter:blur(10px);box-shadow:0 16px 40px rgba(0,0,0,.58),inset 0 1px 0 rgba(255,255,255,.09);pointer-events:auto;max-width:96vw}
  body.attract .hm-nav{display:flex}
  body.attract .cb-cta{display:none !important}
  .hm-nav button{min-height:38px;border:1px solid rgba(255,255,255,.13);border-radius:11px;background:rgba(255,255,255,.06);color:#eaf2ff;font:800 12.5px/1 system-ui,sans-serif;padding:0 14px;cursor:pointer;display:inline-flex;align-items:center;gap:7px;white-space:nowrap;transition:background .14s,border-color .14s,transform .12s,filter .14s}
  .hm-nav button:hover{background:rgba(255,255,255,.13);border-color:rgba(255,211,77,.5);transform:translateY(-1px)}
  .hm-nav button:active{transform:translateY(1px) scale(.98)}
  .hm-nav button.on{background:linear-gradient(180deg,rgba(255,211,77,.22),rgba(255,211,77,.08));border-color:rgba(255,211,77,.65);color:#fff}
  .hm-nav button.hm-play{background:linear-gradient(180deg,#ffe27a,#ffc533);color:#231700;border-color:transparent;font-weight:900;padding:0 20px;font-size:13.5px;box-shadow:0 6px 20px -6px #ffc533}
  .hm-nav button.hm-play:hover{filter:brightness(1.07);border-color:transparent}
  .hm-nav .hm-user{background:rgba(103,216,255,.1);border-color:rgba(103,216,255,.32);color:#dff4ff}
  .hm-nav .hm-user:hover{background:rgba(103,216,255,.18);border-color:#67d8ff}

  /* Unified Dark-Glass Overlays matching New Expedition (fx-lobby.js) */
  .hm-modal{position:absolute;inset:0;z-index:45;display:none;place-items:center;padding:12px;background:radial-gradient(120% 90% at 50% 0%,rgba(40,62,112,.38),rgba(4,7,14,.9));pointer-events:auto;font:500 13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#eaf2ff;-webkit-font-smoothing:antialiased}
  .hm-modal.on{display:grid}
  .hm-modal *{box-sizing:border-box}
  .hm-card{position:relative;width:min(1040px,96vw);max-height:92vh;display:flex;flex-direction:column;gap:14px;padding:16px 20px 18px;border-radius:20px;
    background:linear-gradient(180deg,rgba(18,26,46,.97),rgba(9,14,26,.98));border:1px solid rgba(255,255,255,.14);color:#eaf2ff;
    box-shadow:0 32px 96px rgba(0,0,0,.72),inset 0 1px 0 rgba(255,255,255,.09);animation:hmIn .18s ease-out;overflow:hidden}
  @keyframes hmIn{from{opacity:0;transform:translateY(8px) scale(.985)}to{opacity:1;transform:none}}
  .hm-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-bottom:11px;border-bottom:1px solid rgba(255,255,255,.09);flex:0 0 auto}
  .hm-brand{display:flex;flex-direction:column;line-height:1.05;flex:0 0 auto}
  .hm-brand b{font:900 10px/1 system-ui;letter-spacing:.22em;color:#ffd34d}
  .hm-brand span{font:900 19px/1.15 system-ui;letter-spacing:-.01em;color:#fff}
  .hm-tabs{display:flex;align-items:center;gap:5px;padding:4px;border-radius:14px;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.08)}
  .hm-tabbtn{display:inline-flex;align-items:center;gap:7px;min-height:36px;padding:0 14px;border-radius:10px;border:1px solid transparent;background:transparent;cursor:pointer;font:800 12.5px/1 system-ui;color:#9eb0d0;white-space:nowrap;transition:background .14s,border-color .14s,color .14s}
  .hm-tabbtn:hover{background:rgba(255,255,255,.06);color:#fff}
  .hm-tabbtn.on{background:linear-gradient(180deg,rgba(255,211,77,.24),rgba(255,211,77,.09));border-color:rgba(255,211,77,.65);color:#fff}
  .hm-x{width:36px;height:36px;border-radius:11px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#eaf2ff;cursor:pointer;font:800 15px system-ui;flex:0 0 auto;display:grid;place-items:center;transition:background .14s,border-color .14s}
  .hm-x:hover{background:rgba(255,106,90,.18);border-color:rgba(255,106,90,.48)}
  .hm-body{display:flex;flex-direction:column;gap:13px;overflow-y:auto;padding-right:2px;scrollbar-width:thin;scrollbar-color:rgba(255,211,77,.35) transparent}

  .hm-kpi{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:9px}
  .hm-stat{padding:11px 10px;border-radius:13px;background:rgba(255,255,255,.045);border:1px solid rgba(255,255,255,.1);text-align:center}
  .hm-stat b{display:block;font:900 20px/1.1 system-ui;color:#fff;font-variant-numeric:tabular-nums}
  .hm-stat.gold b{color:#ffd34d}
  .hm-stat.ok b{color:#7dffa0}
  .hm-stat span{display:block;font:750 10.5px/1.2 system-ui;letter-spacing:.04em;text-transform:uppercase;color:#8fa3c7;margin-top:4px}

  .hm-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .hm-box{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);border-radius:15px;padding:13px 15px}
  .hm-box h3{margin:0 0 8px;font:850 11px/1 system-ui;letter-spacing:.12em;text-transform:uppercase;color:#8fa3c7;display:flex;align-items:center;justify-content:space-between;gap:8px}
  .hm-sub{font:600 12px/1.35 system-ui;color:#9eb0d0;margin:0 0 9px}
  .hm-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .hm-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:0 13px;border-radius:10px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.07);color:#eaf2ff;font:800 12.5px/1 system-ui;cursor:pointer;white-space:nowrap;transition:background .14s,border-color .14s,filter .14s}
  .hm-btn:hover{background:rgba(255,255,255,.13);border-color:rgba(255,255,255,.28)}
  .hm-btn.gold{background:linear-gradient(180deg,#ffe27a,#ffc533);color:#231700;border-color:transparent;box-shadow:0 5px 16px -6px #ffc533}
  .hm-btn.ok{background:linear-gradient(180deg,rgba(125,255,160,.25),rgba(125,255,160,.1));border-color:rgba(125,255,160,.55);color:#9dffb8}
  .hm-btn.ok:hover{background:rgba(125,255,160,.28)}
  .hm-btn.alt{background:rgba(255,255,255,.05);color:#cfe0ff}
  .hm-btn.red{border-color:rgba(255,106,90,.45);background:rgba(255,106,90,.12);color:#ffd2cc}
  .hm-btn.sm{min-height:28px;padding:0 10px;font-size:11.5px;border-radius:8px}
  .hm-in{height:36px;padding:0 11px;border-radius:9px;border:1px solid rgba(255,255,255,.2);background:#0a1222;color:#fff;font:700 13px system-ui}
  .hm-in:focus{border-color:#ffd34d;outline:none}
  .hm-pkrow{display:flex;justify-content:space-between;align-items:center;font:700 12px system-ui;margin-top:7px;padding:6px 10px;border-radius:9px;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.08)}

  .hm-prog{display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:13px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1)}
  .hm-prog b{font:850 13px system-ui;color:#ffd34d;white-space:nowrap}
  .hm-prog-bar{flex:1;height:8px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden}
  .hm-prog-bar i{display:block;height:100%;background:linear-gradient(90deg,#ffd34d,#7dffa0);border-radius:99px;transition:width .25s ease}
  .hm-ach{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
  .hm-ac{display:flex;gap:11px;align-items:center;padding:11px 12px;border-radius:13px;background:rgba(255,255,255,.035);border:1.5px solid rgba(255,255,255,.09);opacity:.58;transition:border-color .14s,background .14s,opacity .14s}
  .hm-ac.got{opacity:1;background:linear-gradient(135deg,rgba(125,255,160,.14),rgba(255,211,77,.05));border-color:rgba(125,255,160,.5);box-shadow:0 0 18px -8px rgba(125,255,160,.55)}
  .hm-ac i{width:38px;height:38px;border-radius:10px;display:grid;place-items:center;background:rgba(0,0,0,.32);border:1px solid rgba(255,255,255,.1);font-style:normal;font-size:20px;flex:0 0 38px}
  .hm-ac.got i{border-color:rgba(125,255,160,.5);background:rgba(125,255,160,.14)}
  .hm-ac b{display:flex;align-items:center;gap:6px;font:850 13px/1.15 system-ui;color:#fff}
  .hm-ac.got b::after{content:"✓";padding:1px 5px;border-radius:99px;background:rgba(125,255,160,.2);color:#7dffa0;font:900 10px system-ui}
  .hm-ac small{display:block;font:600 11.5px/1.3 system-ui;color:#9eb0d0;margin-top:2px}

  .hm-tab{width:100%;border-collapse:collapse;font:650 12.5px system-ui;font-variant-numeric:tabular-nums}
  .hm-tab th{text-align:left;padding:7px 10px;font:850 10.5px system-ui;letter-spacing:.08em;text-transform:uppercase;color:#8fa3c7;border-bottom:1px solid rgba(255,255,255,.1)}
  .hm-tab td{text-align:left;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,.06);color:#e2ecff}
  .hm-tab tr:last-child td{border-bottom:none}
  .hm-tab tr:hover td{background:rgba(255,255,255,.04)}
  .hm-rank{display:inline-grid;place-items:center;min-width:26px;height:22px;padding:0 6px;border-radius:7px;background:rgba(255,255,255,.08);font:900 11px ui-monospace,monospace}
  .hm-rank.r1{background:rgba(255,211,77,.24);color:#ffd34d;border:1px solid rgba(255,211,77,.5)}
  .hm-rank.r2{background:rgba(206,220,242,.2);color:#e2ecff;border:1px solid rgba(206,220,242,.4)}
  .hm-rank.r3{background:rgba(235,148,88,.22);color:#ffb98a;border:1px solid rgba(235,148,88,.45)}
  .hm-msg{font:750 12px system-ui;min-height:17px;color:#7dffa0;margin-top:6px}
  .hm-msg.err{color:#ff8a7a}
  body.attract .cb-cta{bottom:16px !important}
  @media (max-width:860px){.hm-kpi{grid-template-columns:repeat(3,1fr)}.hm-grid{grid-template-columns:1fr}.hm-ach{grid-template-columns:repeat(2,1fr)}.hm-brand{display:none}}`;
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
      if (GFX_PRESETS[user.prefs?.gfx2]) setQuality(user.prefs.gfx2);
      else if (!hasSavedQuality() && user.prefs?.gfx && user.prefs.gfx !== 'high' && migrateQuality(user.prefs.gfx)) setQuality(user.prefs.gfx);
      paintNav();
    }
  };
  const paintNav = () => {
    const kindBadge = user?.kind === 'google' ? 'G' : user?.kind === 'passkey' ? '🔑' : '👤';
    const achN = user ? `${user.achievements.length}/${achievements.length || 12}` : '0/12';
    nav.innerHTML = `
      <button class="hm-play" data-tab="play">⚔ Start a Run</button>
      <button data-tab="profile" class="hm-user">${kindBadge} ${esc(user?.name || 'Guest')}</button>
      <button data-tab="ach" title="Achievements &amp; Leaderboard">🏆 ${achN}</button>`;
    nav.querySelectorAll('[data-tab]').forEach((b) => {
      b.classList.toggle('on', activeTab === b.dataset.tab);
      b.onclick = (e) => { e.stopPropagation(); openTab(b.dataset.tab); };
    });
  };

  const close = () => { activeTab = ''; modal.classList.remove('on'); paintNav(); };
  modal.onclick = (e) => { if (e.target === modal) close(); };
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && activeTab) { e.preventDefault(); close(); } });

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
    const got = new Set(user?.achievements || []);
    const achTotal = achievements.length || 12;
    const headTitle = activeTab === 'profile' ? 'Profile & Account' : achSubTab === 'lb' ? 'Server Leaderboard' : 'Achievements';
    const headerHtml = `<div class="hm-head">
      <div class="hm-brand"><b>HERO ISLE</b><span>${headTitle}</span></div>
      <div class="hm-tabs" role="tablist">
        <button type="button" class="hm-tabbtn${activeTab === 'profile' ? ' on' : ''}" data-nav="profile">👤 Profile</button>
        <button type="button" class="hm-tabbtn${activeTab === 'ach' && achSubTab === 'ach' ? ' on' : ''}" data-nav="ach">🏆 Achievements (${got.size}/${achTotal})</button>
        <button type="button" class="hm-tabbtn${activeTab === 'ach' && achSubTab === 'lb' ? ' on' : ''}" data-nav="lb">🏅 Leaderboard</button>
      </div>
      <button type="button" class="hm-x" id="hm-x" title="Close (Esc)">✕</button>
    </div>`;

    if (activeTab === 'profile') {
      const st = user?.stats || {}, hist = user?.history || [];
      const filtered = hist.filter((h) => histFilter === 'all' ? true : histFilter === 'wins' ? h.win : histFilter === 'dm' ? (h.dmRound || 0) > 0 : !!h.online);
      const acctLabel = user?.kind === 'google' ? `Google Account (${esc(user.email)})` : user?.kind === 'passkey' ? `Passkey Account (${user.passkeyCount} key${user.passkeyCount === 1 ? '' : 's'})` : 'Guest Account (saved via secure cookie)';
      const favR = ROSTER.find((r) => r.file === user?.favHero) || ROSTER[0];
      const pkRows = (user?.passkeys || []).map((p) => `<div class="hm-pkrow"><span>🔑 Key #${p.idx + 1} (${esc(p.tag)}…)</span><button type="button" class="hm-btn sm red" data-delpk="${p.idx}">Remove</button></div>`).join('');
      const histRows = filtered.length
        ? filtered.slice(0, 15).map((h) => `<tr><td>${h.win ? '🏆 Win' : '💀 Loss'}${h.dmRound ? ` · DM Rd ${h.dmRound}` : ''}</td><td>${esc(h.hero)}</td><td>${esc(h.mode)}</td><td>${fmt(h.time)}</td><td>${h.kills}${h.towerKills ? ` <small style="opacity:.65">(${h.towerKills} tw)</small>` : ''}</td><td>Lv ${h.level}</td></tr>`).join('')
        : '<tr><td colspan="6" style="opacity:.62;text-align:center;padding:14px">No matching runs yet — launch an expedition to build your match history!</td></tr>';
      card.innerHTML = `${headerHtml}<div class="hm-body">
        <div class="hm-kpi">
          <div class="hm-stat"><b>${st.runs || 0}</b><span>Runs Played</span></div>
          <div class="hm-stat ok"><b>${st.wins || 0}</b><span>Victories</span></div>
          <div class="hm-stat"><b>${(st.kills || 0).toLocaleString()}</b><span>Lifetime Kills</span></div>
          <div class="hm-stat gold"><b>${st.bosses || 0}</b><span>Bosses Felled</span></div>
          <div class="hm-stat"><b>${st.bestDmRound ? 'Rd ' + st.bestDmRound : '—'}</b><span>Best Death March</span></div>
          <div class="hm-stat gold"><b>${st.fastestWin ? fmt(st.fastestWin) : fmt(st.bestTime || 0)}</b><span>${st.fastestWin ? 'Fastest Extract' : 'Longest Run'}</span></div>
        </div>
        <div class="hm-grid">
          <div class="hm-box">
            <h3><span>Player Identity</span></h3>
            <p class="hm-sub">${acctLabel}</p>
            <div class="hm-row">
              <span id="hm-fav-ico" style="display:inline-grid;place-items:center">${heroIconSvg(favR, 34)}</span>
              <input class="hm-in" id="hm-nm" maxlength="16" value="${esc(user?.name || '')}" placeholder="Hero name" style="flex:1;min-width:110px">
              <select class="hm-in" id="hm-fav">${ROSTER.map((r) => `<option value="${r.file}" ${user?.favHero === r.file ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
              <button type="button" class="hm-btn gold" id="hm-save">Save</button>
            </div>
            <div class="hm-msg"></div>
          </div>
          <div class="hm-box">
            <h3><span>Passkey &amp; Google Account</span></h3>
            <p class="hm-sub">Guest history &amp; achievements carry over automatically when you link a Passkey or Google account.</p>
            <div class="hm-row">
              <button type="button" class="hm-btn ok" id="hm-pk-reg">🔑 Add Passkey</button>
              <button type="button" class="hm-btn" id="hm-pk-in">🔑 Sign in w/ Passkey</button>
              <button type="button" class="hm-btn alt" id="hm-g-in">${googleClientId ? 'G Sign in w/ Google' : 'G Google'}</button>
              ${user?.kind !== 'guest' ? '<button type="button" class="hm-btn red" id="hm-out">Sign out</button>' : ''}
            </div>
            ${pkRows}
          </div>
        </div>
        <div class="hm-box">
          <h3>
            <span>Match History (${filtered.length})</span>
            <span class="hm-row" style="gap:5px">
              ${[['all','All'],['wins','🏆 Wins'],['dm','☠ Death March'],['online','🌐 Online']].map(([k,l]) => `<button type="button" class="hm-btn sm ${histFilter === k ? 'ok' : 'alt'}" data-hf="${k}">${l}</button>`).join('')}
            </span>
          </h3>
          <table class="hm-tab"><tr><th>Result</th><th>Hero</th><th>Mode</th><th>Time</th><th>Kills</th><th>Level</th></tr>${histRows}</table>
        </div>
      </div>`;
      card.querySelector('#hm-fav')?.addEventListener('change', (e) => {
        const rr = ROSTER.find((r) => r.file === e.target.value) || ROSTER[0];
        const box = card.querySelector('#hm-fav-ico');
        if (box) box.innerHTML = heroIconSvg(rr, 34);
      });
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
      const pct = Math.round((got.size / Math.max(1, achTotal)) * 100);
      const lbRows = leaderboard.length
        ? leaderboard.map((r, i) => `<tr><td><span class="hm-rank ${i < 3 ? 'r' + (i + 1) : ''}">#${i + 1}</span></td><td><b>${esc(r.name)}</b></td><td>${r.wins} / ${r.runs}</td><td>${r.kills.toLocaleString()}</td><td>${r.bestDmRound ? '☠ Rd ' + r.bestDmRound : '—'}</td><td>${r.fastestWin ? fmt(r.fastestWin) : '—'}</td></tr>`).join('')
        : '<tr><td colspan="6" style="opacity:.62;text-align:center;padding:16px">No completed runs on this server yet — finish an expedition to claim #1!</td></tr>';
      card.innerHTML = `${headerHtml}<div class="hm-body">
        ${achSubTab === 'ach'
          ? `<div class="hm-prog"><b>🏆 ${got.size} / ${achTotal} Unlocked</b><div class="hm-prog-bar"><i style="width:${pct}%"></i></div><span style="font:800 12px ui-monospace,monospace;color:#9eb0d0">${pct}%</span></div>
             <div class="hm-ach">${achievements.map((a) => `<div class="hm-ac${got.has(a.id) ? ' got' : ''}"><i>${a.ico}</i><div><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></div></div>`).join('')}</div>`
          : `<div class="hm-box"><h3><span>Expedition Standings</span><small style="text-transform:none;letter-spacing:0;opacity:.75">Casual server standings from completed runs</small></h3><table class="hm-tab"><tr><th>Rank</th><th>Player</th><th>Wins / Runs</th><th>Total Slays</th><th>Death March Best</th><th>Fastest Clear</th></tr>${lbRows}</table></div>`}
      </div>`;
    }
    card.querySelectorAll('[data-nav]').forEach((b) => {
      b.onclick = async () => {
        const dest = b.dataset.nav;
        sfx.ping?.(1.1);
        if (dest === 'profile') { activeTab = 'profile'; await loadAccount(); renderTab(); }
        else if (dest === 'ach') { activeTab = 'ach'; achSubTab = 'ach'; await loadAccount(); renderTab(); }
        else if (dest === 'lb') {
          activeTab = 'ach'; achSubTab = 'lb';
          const r = await apiFetch('/api/leaderboard');
          if (r.ok && Array.isArray(r.data.leaderboard)) leaderboard = r.data.leaderboard;
          renderTab();
        }
      };
    });
    card.querySelector('#hm-x')?.addEventListener('click', close);
  };

  const openTab = async (tab) => {
    // settings live in the shared full-screen overlay (fx-settings-ui.js), the same one the in-game gear opens
    if (tab === 'settings') { if (activeTab) close(); openSettings(); return; }
    // Start a Run opens the unified New Expedition screen directly (Solo, Host Room, Join Room)
    if (tab === 'play') {
      if (activeTab) close();
      sfx.ping?.(1.1);
      window.__attract?.stop?.();
      combat()?.reset?.();
      combat()?.showPicker?.();
      return;
    }
    sfx.ping?.(1.1);
    activeTab = tab;
    modal.classList.add('on');
    if (tab === 'profile' || tab === 'ach') await loadAccount();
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
  const setTheme = (isDark) => {
    applyTheme(isDark); paintNav();
    if (user) apiFetch('/api/profile', { method: 'PATCH', body: JSON.stringify({ prefs: { theme: dark ? 'dark' : 'light' } }) });
  };
  return { openTab, close, recordRun, getUser: () => user, setTheme, isDark: () => dark };
};
