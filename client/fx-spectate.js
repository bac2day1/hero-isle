// Live 8-bot demo mode for Hero Isle with a high free-roam tactical camera (WASD + full mouse orbit/pan/zoom).
// Mirrors the Option D slim top bar (zero-jitter tabular counters), minimap buttons (⤢ + i inventory), and Command Post party row.
import { THREE, V, scene, camera, controls, onTick } from './fx-core.js';
import { ROSTER, heroIconSvg } from './fx-heroes.js';
import { RES } from '../sim/world-gen.js';
import { RAID_PACE_SEC, postTierOf, heroCapForPost } from '../sim/progression.js';

const pickOf = (a) => a[Math.floor(Math.random() * a.length)];
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
const fmtN = (n) => (n >= 10000 ? (n / 1000).toFixed(1) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(Math.round(n)));

const SP_RES_TIP = {
  wood: 'Starter Walls, Arrow Towers, Helper Bots & Command Post',
  stone: 'Castle Walls, Towers & Fortress Tiers',
  copper: 'Frost Towers, Arcane Spires & Tier 2 - Keep',
  iron: 'Cannon Towers, Siege Catapults & Grand Citadel Upgrades',
  silver: 'Arcane Spires, Sanctuary Shrines & Tier 3 - Grand Citadel',
  gold: 'Elite Tier 3 Towers, Catapults & Grand Citadel',
};

export const initSpectate = ({ combat, econ, build, bots, commander, world, stage, iconSvg }) => {
  let on = false, run = 0, restartTimer = 0, hudT = 0;
  const keys = new Set();
  const fwd = V(), right = V(), mv = V();
  const C = () => combat(), EC = () => econ, BD = () => build, BT = () => bots, Wd = world;

  const style = document.createElement('style');
  style.textContent = `
  .sp-bar{position:absolute;left:0;right:0;top:0;z-index:8;height:50px;display:none;grid-template-columns:1fr auto 1fr;align-items:center;gap:14px;
    padding:0 104px 0 16px;background:linear-gradient(180deg,rgba(14,21,38,.94),rgba(9,14,26,.96));
    color:#eaf1ff;font:700 13.5px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums;backdrop-filter:blur(8px);pointer-events:none;overflow:visible}
  body.attract .sp-bar{display:grid}
  .sp-bar .hi-tip{margin:0}
  .sp-xpbar{position:absolute;left:0;right:0;top:50px;height:4px;z-index:7;display:none;background:rgba(10,16,28,.88);border-bottom:1px solid rgba(159,216,255,.22);pointer-events:none}
  body.attract .sp-xpbar{display:block}
  .sp-xpbar u{display:block;height:100%;width:0;background:linear-gradient(90deg,#2a9bd8,#7dffa0);transition:width .3s ease-out}
  .sp-status{position:absolute;left:50%;top:62px;transform:translateX(-50%);z-index:5;display:none;align-items:center;gap:6px;
    padding:5px 14px;border-radius:999px;background:rgba(10,16,28,.8);border:1px solid rgba(255,211,77,.35);
    color:#ffd34d;font:800 12px/1.1 system-ui,sans-serif;letter-spacing:.03em;backdrop-filter:blur(4px);pointer-events:none;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.35)}
  body.attract .sp-status{display:inline-flex}
  .sp-minibar{position:absolute;right:10px;top:64px;z-index:6;display:none;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;
    padding:5px 9px;border-radius:9px 9px 0 0;background:rgba(10,16,28,.84);border:1px solid rgba(159,216,255,.22);border-bottom:none;
    color:#eaf1ff;font:800 12px/1 system-ui,sans-serif;backdrop-filter:blur(4px);pointer-events:none;white-space:nowrap}
  body.attract .sp-minibar{display:flex}
  .sp-minibar .sp-wv{color:#ffb98a}
  .sp-badge{display:inline-flex;align-items:center;gap:9px;font:900 13.5px system-ui,sans-serif;letter-spacing:.07em;text-transform:uppercase;color:#7dffa0;white-space:nowrap;min-width:0}
  .sp-badge i{width:8px;height:8px;border-radius:50%;background:#4ade80;box-shadow:0 0 8px #4ade80;animation:sppulse 1.5s infinite;flex:none}
  @keyframes sppulse{50%{opacity:.35}}
  .sp-pill{display:inline-flex;align-items:center;gap:5px;font:850 11px system-ui;padding:5px 10px;border-radius:8px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:#ffd34d;letter-spacing:.04em}
  .sp-res{display:inline-flex;align-items:center;justify-content:center;gap:10px;white-space:nowrap;font-weight:700}
  .sp-res > span{display:inline-flex;align-items:center;gap:6px;padding:5px 9px;border-radius:8px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.07);font-size:14px;margin:0}
  .sp-res b{display:inline-block;min-width:2.8ch;text-align:right;color:#fff;font-weight:850;font-size:14px;font-variant-numeric:tabular-nums}
  .sp-right{display:inline-flex;align-items:center;justify-content:flex-end;gap:8px;white-space:nowrap}
  .sp-stat{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:9px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.11);font-size:14px;margin:0;transition:background .18s,border-color .18s,color .18s}
  .sp-stat b{display:inline-block;text-align:right;color:#fff;font-weight:850;font-size:14px;font-variant-numeric:tabular-nums}
  .sp-stat b.w-lv{min-width:3.8ch}
  .sp-stat b.w-kl{min-width:4.4ch}
  .sp-stat b.w-mb{min-width:3.6ch}
  .sp-stat.hot{border-color:rgba(255,110,90,.48);background:rgba(255,90,70,.16);color:#ffd2cc}
  .sp-stat.hot b{color:#ffd2cc}
  .sp-new{position:absolute;top:6px;right:54px;z-index:9;width:38px;height:38px;border-radius:50%;display:none;place-items:center;
    border:1px solid rgba(255,255,255,.28);background:rgba(12,18,30,.88);color:#fff;font:18px system-ui,sans-serif;cursor:pointer;padding:0;line-height:1;box-shadow:0 4px 14px rgba(0,0,0,.4);transition:background .12s,border-color .12s}
  body.attract .sp-new{display:grid}
  .sp-new:hover{background:rgba(30,48,68,.95);border-color:#7dffa0}

  .sp-squad{position:absolute;left:10px;top:64px;z-index:4;width:206px;display:none;flex-direction:column;gap:3px;
    background:rgba(10,16,28,.56);border:1px solid rgba(159,216,255,.18);border-radius:10px;padding:6px 7px;
    color:#eaf1ff;font:600 10px/1.15 system-ui,sans-serif;backdrop-filter:blur(4px);pointer-events:none}
  body.attract .sp-squad{display:flex}
  .sp-post{display:grid;grid-template-columns:1fr auto;gap:2px 6px;padding:4px 6px;border-radius:7px;background:rgba(22,30,48,.78);border:1px solid rgba(255,211,77,.38);border-left:3px solid #ffd34d;margin-bottom:2px}
  .sp-post.low{border-color:rgba(255,90,74,.75);border-left-color:#ff5a4a}
  .sp-post b{font:850 10.5px system-ui,sans-serif;color:#ffe699;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sp-post small{font:850 9.5px ui-monospace,monospace;color:#ffd34d;text-align:right}
  .sp-post .sp-psub{grid-column:1/3;display:flex;justify-content:space-between;font:700 9px system-ui,sans-serif;color:#b8c8e6;opacity:.88}
  .sp-bot{display:grid;grid-template-columns:1fr auto;gap:1px 5px;padding:3px 5px;border-radius:6px;background:rgba(12,20,34,.45);border-left:2.5px solid var(--c,#9fd8ff);pointer-events:auto;cursor:pointer;transition:background .12s}
  .sp-bot:hover{background:rgba(30,48,76,.75)}
  .sp-bot.dead{opacity:.58}
  .sp-bot.dead:hover{opacity:.95;background:rgba(80,20,28,.7)}
  .sp-bot b{font:800 10px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sp-bot small{font:800 9.5px system-ui,sans-serif;color:var(--c,#9fd8ff);text-align:right}
  .sp-bot em{font-style:normal;font:600 9px system-ui,sans-serif;opacity:.82;color:#cfe0ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sp-bot .sp-dpm{font:700 9px ui-monospace,Consolas,monospace;color:#8fa6cc;text-align:right;white-space:nowrap}
  .sp-hp{grid-column:1/3;height:3px;border-radius:2px;background:rgba(255,255,255,.16);overflow:hidden;margin:1px 0}
  .sp-hp u{display:block;height:100%;background:var(--c,#7dffa0);transition:width .2s}
  .sp-bot.low .sp-hp u{background:#ff5a4a}
  .sp-hint{font:600 9px system-ui,sans-serif;opacity:.62;text-align:center;padding-top:3px;border-top:1px solid rgba(255,255,255,.1)}
  body.attract .st-gear{top:6px;right:8px;width:38px;height:38px;font-size:19px}
  body.attract .wx-mini{top:88px !important;border-radius:0 0 10px 10px !important;border-color:rgba(159,216,255,.22) !important}`;
  document.head.appendChild(style);

  const bar = document.createElement('div');
  bar.className = 'sp-bar';
  bar.innerHTML = `<span class="sp-badge"><span class="hi-tip tip-l" style="display:inline-flex;align-items:center;gap:8px" data-tip="Live 8-Bot Demo — Click 🎲 to roll a brand-new island"><i></i><span data-f="title">HERO ISLE (#7)</span></span><span class="sp-pill">🤖 LIVE DEMO</span></span>
    <span class="sp-res" data-f="res"></span>
    <span class="sp-right">
      <span class="sp-stat hi-tip tip-r" data-f="lvW" data-tip="Team Level — Shared squad level unlocking stronger hero perks">⭐<b class="w-lv" data-f="lv">1</b></span>
      <span class="sp-stat hi-tip tip-r" data-tip="Enemies Defeated — Total monsters slain so far in this demo">💀<b class="w-kl" data-f="felled">0</b></span>
      <span class="sp-stat hi-tip tip-r" data-f="aliveW" data-tip="Enemies Alive — Active monsters currently attacking on the island">⚔<b class="w-mb" data-f="alive">0</b></span>
    </span>`;
  stage.appendChild(bar);

  const xpBar = document.createElement('div');
  xpBar.className = 'sp-xpbar';
  xpBar.innerHTML = `<u data-f="xp"></u>`;
  stage.appendChild(xpBar);

  const statusChip = document.createElement('div');
  statusChip.className = 'sp-status';
  statusChip.setAttribute('data-f', 'phase');
  statusChip.textContent = 'Starting…';
  stage.appendChild(statusChip);

  const miniBar = document.createElement('div');
  miniBar.className = 'sp-minibar';
  miniBar.innerHTML = `<span class="sp-wv hi-tip tip-r" data-f="wv" data-tip="Current Wave & countdown to the next assault">W1 · 0:42</span><span class="hi-tip tip-r" data-tip="Elapsed expedition time">⏱ <b data-f="time">0:00</b></span>`;
  stage.appendChild(miniBar);

  const newBtn = document.createElement('button');
  newBtn.className = 'sp-new';
  newBtn.title = 'New random map';
  newBtn.textContent = '🎲';
  newBtn.onclick = (e) => { e.stopPropagation(); start({ newSeed: true }); };
  stage.appendChild(newBtn);

  const squadEl = document.createElement('div');
  squadEl.className = 'sp-squad';
  stage.appendChild(squadEl);

  const f = (k) => (k === 'phase' ? statusChip : bar.querySelector(`[data-f="${k}"]`) || xpBar.querySelector(`[data-f="${k}"]`) || miniBar.querySelector(`[data-f="${k}"]`));
  const syncMiniBar = () => {
    const m = stage.querySelector('.wx-mini');
    if (m) miniBar.style.width = (m.getBoundingClientRect().width / (window.__uiZ || 1)) + 'px';
  };
  new ResizeObserver(syncMiniBar).observe(stage);

  // Free-roam camera keys (WASD / Arrows pan across the battlefield; Q/E adjust altitude)
  const CAM_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE']);
  window.addEventListener('keydown', (e) => {
    if (!on || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (CAM_KEYS.has(e.code)) { keys.add(e.code); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  const applySpectateCam = (enable) => {
    scene.fog.near = enable ? 150 : 70;
    scene.fog.far = enable ? 380 : 190;
    camera.far = enable ? 450 : 220;
    camera.updateProjectionMatrix();
    controls.minDistance = enable ? 8 : 2.2;
    controls.maxDistance = enable ? 170 : 32; // the 2x island needs ~170u to fit in view; 32 = the hero cam limit (fx-world HERO_ZOOM)
    controls.enablePan = enable;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.zoomToCursor = enable;
    controls.screenSpacePanning = false;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = enable ? 1.32 : 1.38;
    controls.mouseButtons = enable
      ? { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  };

  // Free-roam camera movement on every frame (no forced auto-lock fighting mouse/WASD)
  const pose = () => null;

  const stepFreeCam = (dt) => {
    if (!on || !keys.size) return;
    const fz = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const fx = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const fy = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
    const dist = camera.position.distanceTo(controls.target);
    const spd = Math.max(12, dist * 0.65) * dt;
    if (fx || fz) {
      fwd.copy(controls.target).sub(camera.position).setY(0);
      if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
      fwd.normalize();
      right.set(-fwd.z, 0, fwd.x);
      mv.set(0, 0, 0).addScaledVector(fwd, fz).addScaledVector(right, fx);
      if (mv.lengthSq() > 1e-4) {
        mv.normalize().multiplyScalar(spd);
        camera.position.add(mv);
        controls.target.add(mv);
      }
    }
    if (fy) {
      const nextY = Math.max(6, Math.min(95, camera.position.y + fy * spd));
      camera.position.y = nextY;
    }
  };

  const paintHud = () => {
    const c = C(), p = EC()?.post, st = EC()?.stock || {};
    if (!c) return;
    f('title').textContent = `HERO ISLE (#${Wd.seed?.() ?? 7})`;
    f('phase').textContent = commander?.phase?.() || 'Playing';
    const H0 = c.hero || {};
    const postTier = BD()?.level || 1, lvCap = heroCapForPost(postTier), tierInfo = postTierOf(postTier);
    f('lv').textContent = H0.lvl >= lvCap && postTier < 3 ? `${H0.lvl}/${lvCap}🔒` : String(H0.lvl || 1);
    f('xp').style.width = `${Math.min(100, Math.round(((H0.xp || 0) / Math.max(1, H0.need || 16)) * 100))}%`;
    const bList = BD()?.list?.() || [];
    const twN = bList.filter((s) => s.type !== 'wall' && !s.dead).length;
    const wlN = bList.filter((s) => s.type === 'wall' && !s.dead).length;
    const btN = (BT()?.bots?.() || []).filter((b) => b.state !== 'dead').length;
    const resKeys = ['wood', 'stone', 'copper', 'iron', 'silver', 'gold'];
    const resSig = resKeys.map((k) => st[k] || 0).join(',');
    if (f('res').dataset.sig !== resSig) {
      f('res').dataset.sig = resSig;
      f('res').innerHTML = resKeys.map((k) => {
        const n = st[k] || 0, r = RES[k], ico = iconSvg ? iconSvg(k, r.color, 18) : '';
        return `<span class="hi-tip" data-tip="${r.name} (${n}) — ${SP_RES_TIP[k]}" style="opacity:${n > 0 ? 1 : 0.45}">${ico}<b>${n}</b></span>`;
      }).join('');
    }
    const elapsed = Math.max(0, c.run.t || 0);
    f('time').textContent = fmt(elapsed);
    f('felled').textContent = fmtN(c.run.kills || 0);
    const aliveN = c.comingCount?.() ?? 0;
    f('alive').textContent = String(aliveN);
    f('aliveW')?.classList.toggle('hot', aliveN >= 200);
    f('wv').textContent = c.waveShort?.() || '';
    syncMiniBar();

    // Command Post pinned at top of the spectator squad list (mirroring live party frames)
    const pMax = Math.max(1, EC()?.postMax || 1);
    const pPct = p?.built && !p.dead ? Math.max(0, Math.min(100, Math.round((p.hp / pMax) * 100))) : 0;
    const postRow = `<div class="sp-post${p?.built && pPct < 35 ? ' low' : ''}">
      <b>🏰 ${p?.built ? tierInfo.badge : 'Command Post'}</b>
      <small>${p?.built ? (p.dead ? 'FALLEN' : pPct + '%') : p ? 'Building…' : 'Not built'}</small>
      <div class="sp-hp"><u style="width:${p?.built ? pPct : 0}%;background:${pPct < 35 ? '#ff5a4a' : '#ffd34d'}"></u></div>
      <div class="sp-psub"><span>🗼 ${twN} · 🧱 ${wlN}</span><span>🤖 ${btN} helper${btN === 1 ? '' : 's'}</span></div>
    </div>`;

    const botsNow = c.botStatus?.() || [];
    squadEl.innerHTML = postRow + botsNow.map((b, i) => {
      const pct = b.dead ? 0 : Math.max(0, Math.min(100, Math.round((b.hp / Math.max(1, b.max)) * 100)));
      const dpsTxt = b.dps >= 100 ? Math.round(b.dps) : b.dps >= 10 ? b.dps.toFixed(0) : b.dps.toFixed(1);
      const badge = b.extracted ? '✦ SAFE' : b.dead ? '💀 DOWN' : pct + '%';
      const ico = heroIconSvg(b.file, 13, b.extracted ? '#9fd8ff' : b.color);
      return `<div class="sp-bot${b.dead ? ' dead' : ''}${!b.extracted && pct < 35 ? ' low' : ''}" data-bi="${i}" style="--c:${b.extracted ? '#9fd8ff' : b.color}${b.extracted ? ';opacity:.78' : ''}"><b style="display:inline-flex;align-items:center;gap:4px">${ico}<span>${b.name}</span></b><small>${badge}</small><div class="sp-hp"><u style="width:${b.extracted ? 100 : pct}%"></u></div><em>${b.status}</em><span class="sp-dpm" title="Damage per second (damage uptime %)">${dpsTxt} (${b.up}%)</span></div>`;
    }).join('') + `<div class="sp-hint">WASD move · Drag orbit/pan · Wheel zoom</div>`;
    squadEl.querySelectorAll('.sp-bot').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        const b = botsNow[+el.dataset.bi];
        if (b && Number.isFinite(b.x) && Number.isFinite(b.z)) {
          window.__mapPing?.(b.x, b.z, { kind: b.dead ? 'dead' : 'ping', label: (b.dead ? '💀 ' : '') + b.name, ensureVisible: true, broadcast: false });
        }
      };
    });
  };

  onTick((dt) => {
    if (!on) return;
    stepFreeCam(dt);
    hudT -= dt;
    if (hudT <= 0) { hudT = 0.25; paintHud(); }
  });

  const start = async (o = {}) => {
    clearTimeout(restartTimer);
    const id = ++run;
    on = true;
    keys.clear();
    document.body.classList.add('attract');
    applySpectateCam(true);
    // Lock the high tactical camera BEFORE clouds & heroes spawn so the viewport never jerks from the close angle
    camera.position.set(12, 44, 36);
    controls.target.set(0, 0.5, 0);
    controls.update();
    window.fxBusy?.('Blanketing Hero Isle in clouds…');
    const c = C();
    c.attract.on(true);
    c.attract.prep(8, RAID_PACE_SEC);
    c.attract.onEnd(() => {
      if (!on || id !== run) return;
      clearTimeout(restartTimer);
      restartTimer = setTimeout(() => { if (on && id === run) start({ newSeed: true }); }, 5000);
    });
    if (o.newSeed && Wd.newSeed) {
      await Wd.newSeed(Math.floor(1000 + Math.random() * 9000));
      c.run.dirty = false;
    }
    if (!on || id !== run) return;
    const tanks = ROSTER.filter((r) => r.cls === 'Knight');
    const leadHero = pickOf(tanks);
    c.run.look.Knight = leadHero.file;
    await c.startRun('Knight', { allBots: true });
    if (!on || id !== run) return;
    const l = Wd.leader?.();
    const cx = l?.x || 0, cz = l?.z || 0;
    camera.position.set(cx + 12, 44, cz + 36);
    controls.target.set(cx, 0.5, cz);
    controls.update();
    paintHud();
    // Release the boot veil ONLY now that clouds are full and the high camera is locked — smooth fade straight into the drop beams!
    window.__bootHolding = false;
    window.fxBusy?.(null);
  };

  const stop = () => {
    clearTimeout(restartTimer);
    run++;
    on = false;
    keys.clear();
    document.body.classList.remove('attract');
    window.__bootHolding = false;
    window.fxBusy?.(null);
    applySpectateCam(false);
    const c = C();
    c?.attract?.on(false);
    c?.attract?.onEnd(null);
  };

  return { start, stop, pose, active: () => on };
};
