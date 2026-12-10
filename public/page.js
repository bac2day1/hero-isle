// theme toggle shared by the sub-pages (same storage key as the pitch page)
(() => {
  const r = document.documentElement, b = document.getElementById('theme');
  let t = 'light'; try { t = localStorage.getItem('siege-theme') || 'light'; } catch (e) { /* storage blocked */ }
  const set = (x) => { r.dataset.theme = x; b.textContent = x === 'dark' ? '☀ Light' : '🌙 Dark'; try { localStorage.setItem('siege-theme', x); } catch (e) { /* storage blocked */ } };
  set(t); b.onclick = () => set(r.dataset.theme === 'dark' ? 'light' : 'dark');
})();
