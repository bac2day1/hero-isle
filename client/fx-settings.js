// Settings: a gear button in the top-right corner, always on screen. Sound, music and volume, host bot autonomy controls, fullscreen, and return to live bot match.
import { S, GFX_PRESETS, getQuality, setQuality } from './fx-core.js';
import { bgm } from './fx-bgm.js';
import { autonomy, AUTONOMY_PRESETS, saveAutonomy, setAutonomyPreset, BOT_SKILLS, getBotSkillId, setBotSkill } from './fx-ai.js';

const CSS = `
.st-gear{position:absolute;top:10px;right:10px;z-index:8;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(12,18,30,.85);color:#fff;font:22px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.4);padding:0;line-height:1}
.st-gear:hover{background:rgba(30,40,64,.95)}
.st-panel{position:absolute;top:62px;right:10px;z-index:8;display:none;width:276px;max-height:calc(100vh - 80px);overflow-y:auto;gap:8px;background:rgba(12,18,30,.96);border:1px solid rgba(255,255,255,.18);border-radius:14px;padding:12px;color:#e9f0ff;font:700 13px system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)}
.st-panel.on{display:grid}
.st-panel h4{margin:4px 0 0;font:800 11px system-ui,sans-serif;letter-spacing:.1em;text-transform:uppercase;opacity:.6}
.st-panel button{background:#18223a;color:#e9f0ff;border:1px solid rgba(255,255,255,.14);border-radius:9px;padding:8px 10px;font:700 13px system-ui,sans-serif;cursor:pointer;text-align:left}
.st-panel button:hover{background:#22305a}
.st-panel label{display:grid;gap:4px}
.st-panel input[type=range]{width:100%}
.st-pre{display:grid;grid-template-columns:1fr 1fr;gap:5px}
.st-gfx{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
.st-gfx button{padding:5px 4px;font-size:11px;text-align:center}
.st-gfx button.on{background:#7dffa0;color:#0b1220;border-color:#7dffa0}
.st-pre button{padding:5px 7px;font-size:11px;text-align:center}
.st-pre button.on{background:#7dffa0;color:#0b1220;border-color:#7dffa0}
.st-chk{display:flex !important;align-items:center;justify-content:space-between;gap:8px;padding:5px 8px;border-radius:8px;background:rgba(255,255,255,.05);font:600 12px system-ui,sans-serif;cursor:pointer}
.st-chk input{accent-color:#7dffa0;width:15px;height:15px;margin:0}
`;

export const initSettings = ({ stage, leave }) => {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const gear = document.createElement('button'); gear.className = 'st-gear'; gear.title = 'Settings'; gear.textContent = '⚙';
  const panel = document.createElement('div'); panel.className = 'st-panel';
  const FLAGS = [
    ['harvest', '🪓 Gather & deliver resources'],
    ['build', '🏰 Build walls, towers & upgrades'],
    ['helpers', '🤖 Buy & manage helper bots'],
    ['craft', '⚗️ Craft & use workshop items'],
    ['hunt', '🧭 Scout fog, chests, camps & Boss'],
  ];
  panel.innerHTML = `<h4>Settings</h4>
    <button data-k="sound"></button>
    <button data-k="music"></button>
    <label>🎚 Music volume <b data-k="pct"></b><input data-k="vol" type="range" min="0" max="100" step="1"></label>
    <button data-k="fs"></button>
    <h4>Graphics (4K / FPS)</h4>
    <div class="st-gfx">${Object.entries(GFX_PRESETS).map(([id, p]) => `<button data-gfx="${id}">${p.label}</button>`).join('')}</div>
    <h4>Bot Skill / Micro Level</h4>
    <div class="st-pre">${Object.entries(BOT_SKILLS).map(([id, p]) => `<button data-sk="${id}">${p.label}</button>`).join('')}</div>
    <h4>Bot Autonomy (Host)</h4>
    <div class="st-pre">${Object.entries(AUTONOMY_PRESETS).map(([id, p]) => `<button data-pre="${id}">${p.label}</button>`).join('')}</div>
    ${FLAGS.map(([k, lbl]) => `<label class="st-chk"><span>${lbl}</span><input type="checkbox" data-au="${k}"></label>`).join('')}
    <button data-k="leave">⟲ Back to live bot match</button>`;
  stage.append(gear, panel);
  const q = (k) => panel.querySelector(`[data-k="${k}"]`);
  const paint = () => {
    q('sound').textContent = S.sound ? '🔊 SFX on' : '🔇 SFX off';
    q('music').textContent = bgm.on ? '🎵 Music on' : '🎵 Music off';
    q('vol').value = Math.round(bgm.vol * 100); q('pct').textContent = Math.round(bgm.vol * 100) + '%';
    q('fs').textContent = document.fullscreenElement ? '⛶ Exit fullscreen' : '⛶ Fullscreen';
    for (const [k] of FLAGS) { const el = panel.querySelector(`[data-au="${k}"]`); if (el) el.checked = !!autonomy[k]; }
    for (const [id, p] of Object.entries(AUTONOMY_PRESETS)) {
      const btn = panel.querySelector(`[data-pre="${id}"]`);
      if (btn) btn.classList.toggle('on', FLAGS.every(([k]) => !!autonomy[k] === !!p[k]));
    }
    const curGfx = getQuality();
    panel.querySelectorAll('[data-gfx]').forEach((b) => b.classList.toggle('on', b.dataset.gfx === curGfx));
    const curSk = getBotSkillId();
    panel.querySelectorAll('[data-sk]').forEach((b) => b.classList.toggle('on', b.dataset.sk === curSk));
  };
  gear.onclick = (e) => { e.stopPropagation(); panel.classList.toggle('on'); paint(); };
  q('sound').onclick = () => { S.sound = !S.sound; try { localStorage.setItem('sfxOn', JSON.stringify(S.sound)); } catch {} paint(); };
  q('music').onclick = () => { bgm.toggle(); paint(); };
  q('vol').oninput = (e) => { bgm.setVol(e.target.value / 100); paint(); };
  q('fs').onclick = () => { if (document.fullscreenElement) document.exitFullscreen?.(); else document.documentElement.requestFullscreen?.(); };
  q('leave').onclick = () => { panel.classList.remove('on'); leave(); };
  panel.querySelectorAll('[data-pre]').forEach((b) => { b.onclick = () => { setAutonomyPreset(b.dataset.pre); paint(); }; });
  panel.querySelectorAll('[data-gfx]').forEach((b) => { b.onclick = () => { setQuality(b.dataset.gfx); paint(); }; });
  panel.querySelectorAll('[data-sk]').forEach((b) => { b.onclick = () => { setBotSkill(b.dataset.sk); paint(); }; });
  panel.querySelectorAll('[data-au]').forEach((c) => { c.onchange = () => { autonomy[c.dataset.au] = c.checked; saveAutonomy(); paint(); }; });
  document.addEventListener('fullscreenchange', paint);
  return { paint };
};
