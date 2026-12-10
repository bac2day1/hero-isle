// Shared Hero Isle companion navigation & unified Light/Dark theme switcher (Light default, zero horizontal scroll).
// Automatically highlights the current page and keeps every dashboard cohesive with the props.html pill aesthetic.
const LINKS = [
  ['index.html',               '🏰 Home'],
  ['play.html',                '▶ Play Now'],
  ['showcase-lab.html',        '🎛 Showcase Lab'],
  ['morning-report.html',      '☀️ Report'],
  ['balance-calibration.html', '⚖️ Balance'],
  ['sfx-shopping-list.html',   '🔊 SFX Pack'],
  ['architecture-plan.html',   '⚡ Server'],
  ['audit-report.html',        '🛡️ Audit'],
];

const KEY = 'hi-theme';
const applyTheme = (dark) => {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.body.classList.toggle('dark', dark);
  document.body.classList.toggle('light', !dark);
  try { localStorage.setItem(KEY, dark ? 'dark' : 'light'); } catch {}
  const btn = document.getElementById('hi-nav-theme');
  if (btn) btn.textContent = dark ? '☀ Light' : '🌙 Dark';
};

const style = document.createElement('style');
style.textContent = `
html,body{max-width:100%;overflow-x:clip}
.hi-nav{position:sticky;top:0;z-index:50;display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:9px 18px;
  background:rgba(248,250,255,.92);border-bottom:1px solid #d8e0f0;backdrop-filter:blur(10px);font:700 13px system-ui,Segoe UI,sans-serif}
body.dark .hi-nav{background:rgba(11,17,30,.92);border-color:#253350}
.hi-nav .brand{font:900 14px system-ui;letter-spacing:.06em;margin-right:6px;color:#162038;text-decoration:none}
body.dark .hi-nav .brand{color:#eaf2ff}
.hi-nav a.p{text-decoration:none;color:#4a5878;background:rgba(20,34,64,.06);border:1px solid transparent;border-radius:999px;padding:5px 12px;white-space:nowrap;transition:background .12s,border-color .12s}
body.dark .hi-nav a.p{color:#b6c6e4;background:rgba(255,255,255,.07)}
.hi-nav a.p:hover{border-color:#1f6feb;color:#162038}
body.dark .hi-nav a.p:hover{color:#fff}
.hi-nav a.p.cta{background:linear-gradient(180deg,#ffe066,#ffc832);color:#221600 !important;font-weight:900}
.hi-nav a.p[aria-current="page"]{background:#162038;color:#fff}
body.dark .hi-nav a.p[aria-current="page"]{background:#7dffa0;color:#061a0e}
.hi-nav .th{margin-left:auto;border:1px solid #cdd7ec;background:rgba(20,34,64,.06);color:#162038;border-radius:999px;padding:5px 12px;font:700 12px system-ui;cursor:pointer}
body.dark .hi-nav .th{border-color:#2a3a5e;background:rgba(255,255,255,.08);color:#eaf2ff}`;
document.head.appendChild(style);

const cur = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
const nav = document.createElement('nav');
nav.className = 'hi-nav';
nav.innerHTML = `<a class="brand" href="index.html">HERO ISLE</a>` +
  LINKS.map(([href, label]) => `<a class="p${href === 'play.html' ? ' cta' : ''}" href="${href}"${cur === href ? ' aria-current="page"' : ''}>${label}</a>`).join('') +
  `<button class="th" id="hi-nav-theme" type="button">🌙 Dark</button>`;
document.body.prepend(nav);

const savedDark = (() => { try { return localStorage.getItem(KEY) === 'dark'; } catch { return false; } })();
applyTheme(savedDark);
document.getElementById('hi-nav-theme').onclick = () => applyTheme(!document.body.classList.contains('dark'));
