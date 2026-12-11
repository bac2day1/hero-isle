// Live 8-bot demo mode for Hero Isle with a high free-roam tactical camera (WASD + full mouse orbit/pan/zoom).
// Top row bar displays live match stats, XP, resources, waves, and New Map beside Settings; compact translucent squad overlay sits on the left.
import { THREE, V, scene, camera, controls, onTick } from './fx-core.js';
import { ROSTER, heroIconSvg } from './fx-heroes.js';
import { RES } from '../sim/world-gen.js';

const pickOf = (a) => a[Math.floor(Math.random() * a.length)];
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

const SP_RES_TIP = {
  wood: 'Starter Walls, Arrow Towers, Helper Bots & Outpost',
  stone: 'Castle Walls, Towers & Command Post Tiers',
  copper: 'Frost Towers, Arcane Spires & Tier 2 Keep',
  iron: 'Cannon Towers, Siege Catapults & Citadel Upgrades',
  silver: 'Arcane Spires, Sanctuary Shrines & Tier 3 Citadel',
  gold: 'Elite Tier 3 Towers, Catapults & Grand Citadel',
};

export const initSpectate = ({ combat, econ, build, bots, commander, world, stage, iconSvg }) => {
  let on = false, run = 0, restartTimer = 0, hudT = 0;
  const keys = new Set();
  const fwd = V(), right = V(), mv = V();
  const C = () => combat(), EC = () => econ, BD = () => build, BT = () => bots, Wd = world;

  const style = document.createElement('style');
  style.textContent = `
  .sp-bar{position:absolute;left:0;right:0;top:0;z-index:8;height:52px;display:none;align-items:center;
    padding:0 98px 0 16px;background:rgba(10,16,28,.88);
    color:#eaf1ff;font:600 15px/1 system-ui,sans-serif;backdrop-filter:blur(8px);pointer-events:auto;overflow:visible}
  body.attract .sp-bar{display:flex}
  .sp-center{position:absolute;left:50%;transform:translateX(-50%);display:inline-flex;align-items:center;gap:14px;white-space:nowrap}
  .sp-xpbar{position:absolute;left:0;right:0;top:52px;height:5px;z-index:7;display:none;background:rgba(10,16,28,.85);border-bottom:1px solid rgba(159,216,255,.22);pointer-events:none}
  body.attract .sp-xpbar{display:block}
  .sp-xpbar u{display:block;height:100%;width:0;background:linear-gradient(90deg,#2a9bd8,#7dffa0);transition:width .3s ease-out}
  .sp-status{position:absolute;left:50%;top:64px;transform:translateX(-50%);z-index:5;display:none;align-items:center;gap:6px;
    padding:5px 14px;border-radius:999px;background:rgba(10,16,28,.76);border:1px solid rgba(255,211,77,.35);
    color:#ffd34d;font:800 12px/1.1 system-ui,sans-serif;letter-spacing:.03em;backdrop-filter:blur(4px);pointer-events:none;white-space:nowrap;box-shadow:0 4px 14px rgba(0,0,0,.35)}
  body.attract .sp-status{display:inline-flex;top:64px}
  .sp-minibar{position:absolute;right:10px;top:64px;z-index:6;display:none;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;
    padding:5px 9px;border-radius:9px 9px 0 0;background:rgba(10,16,28,.78);border:1px solid rgba(159,216,255,.22);border-bottom:none;
    color:#eaf1ff;font:800 12px/1 system-ui,sans-serif;backdrop-filter:blur(4px);pointer-events:none;white-space:nowrap}
  body.attract .sp-minibar{display:flex}
  .sp-minibar .sp-wv{color:#ffb98a}
  .sp-badge{display:inline-flex;align-items:center;gap:8px;font:900 14.5px system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#7dffa0;white-space:nowrap}
  .sp-badge i{width:8px;height:8px;border-radius:50%;background:#7dffa0;box-shadow:0 0 8px #7dffa0;animation:sppulse 1.5s infinite}
  @keyframes sppulse{50%{opacity:.35}}
  .sp-sep{width:1px;height:20px;background:rgba(255,255,255,.22);flex:none}
  .sp-kv{display:inline-flex;align-items:center;gap:12px;white-space:nowrap}
  .sp-kv > span{display:inline-flex;align-items:center;gap:5px;font-size:16.5px}
  .sp-kv b{color:#fff;font-weight:800;font-size:15.5px;font-variant-numeric:tabular-nums}
  .sp-res{display:inline-flex;align-items:center;gap:10px;white-space:nowrap;font-weight:700}
  .sp-res > span{display:inline-flex;align-items:center;gap:4px;font-size:15px}
  .sp-res b{color:#fff;font-weight:800;font-size:15px;font-variant-numeric:tabular-nums}
  .sp-right{margin-left:auto;display:inline-flex;align-items:center;gap:9px;white-space:nowrap}
  .sp-new{position:absolute;top:7px;right:52px;z-index:9;width:38px;height:38px;border-radius:50%;display:none;place-items:center;
    border:1px solid rgba(255,255,255,.28);background:rgba(12,18,30,.88);color:#fff;font:19px system-ui,sans-serif;cursor:pointer;padding:0;line-height:1;box-shadow:0 4px 14px rgba(0,0,0,.4)}
  body.attract .sp-new{display:grid}
  .sp-new:hover{background:rgba(30,48,68,.95);border-color:#7dffa0}

  .sp-squad{position:absolute;left:10px;top:64px;z-index:4;width:186px;display:none;flex-direction:column;gap:3px;
    background:rgba(10,16,28,.44);border:1px solid rgba(159,216,255,.15);border-radius:10px;padding:6px 7px;
    color:#eaf1ff;font:600 10px/1.15 system-ui,sans-serif;backdrop-filter:blur(4px);pointer-events:none}
  body.attract .sp-squad{display:flex}
  .sp-bot{display:grid;grid-template-columns:1fr auto;gap:1px 5px;padding:3px 5px;border-radius:6px;background:rgba(12,20,34,.4);border-left:2.5px solid var(--c,#9fd8ff)}
  .sp-bot.dead{opacity:.42}
  .sp-bot b{font:800 10px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sp-bot small{font:800 9.5px system-ui,sans-serif;color:var(--c,#9fd8ff);text-align:right}
  .sp-bot em{font-style:normal;font:600 9px system-ui,sans-serif;opacity:.82;color:#cfe0ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sp-bot .sp-dpm{font:700 9px ui-monospace,Consolas,monospace;color:#8fa6cc;text-align:right;white-space:nowrap}
  .sp-hp{grid-column:1/3;height:3px;border-radius:2px;background:rgba(255,255,255,.16);overflow:hidden;margin:1px 0}
  .sp-hp u{display:block;height:100%;background:var(--c,#7dffa0);transition:width .2s}
  .sp-bot.low .sp-hp u{background:#ff5a4a}
  .sp-hint{font:600 9px system-ui,sans-serif;opacity:.58;text-align:center;padding-top:2px;border-top:1px solid rgba(255,255,255,.1)}
  body.attract .st-gear{top:7px;right:8px;width:38px;height:38px;font-size:19px}
  body.attract .wx-mini{top:88px !important;border-radius:0 0 10px 10px !important;border-color:rgba(159,216,255,.22) !important}`;
  document.head.appendChild(style);

  const bar = document.createElement('div');
  bar.className = 'sp-bar';
  bar.innerHTML = `<span class="sp-badge hi-tip tip-l" data-tip="Current Island Seed — Click 🎲 to roll a brand-new island"><i></i><span data-f="title">HERO ISLE (#7)</span></span>
    <div class="sp-center">
      <span class="sp-kv">
        <span class="hi-tip" data-f="postW" data-tip="Command Post Health — If the Command Post falls, the base is lost!">🏰<b data-f="post">—</b></span>
        <span class="hi-tip" data-f="lvW" data-tip="Team Level — Shared squad level unlocking stronger hero perks">⭐<b data-f="lv">1</b></span>
      </span>
      <span class="sp-sep"></span>
      <span class="sp-kv">
        <span class="hi-tip" data-tip="Towers — Active defensive towers firing at incoming waves">🗼<b data-f="tw">0</b></span>
        <span class="hi-tip" data-tip="Castle Walls — Funnel enemy hordes through tower kill-zones">🧱<b data-f="wl">0</b></span>
        <span class="hi-tip" data-tip="Helper Bots — Gather resources, finish sites & repair towers">🤖<b data-f="bots">0</b></span>
      </span>
      <span class="sp-sep"></span>
      <span class="sp-res" data-f="res"></span>
      <span class="sp-sep"></span>
      <span class="sp-kv">
        <span class="hi-tip" data-tip="Enemies Defeated — Total monsters slain so far in this match">☠<b data-f="felled">0</b></span>
        <span class="hi-tip" data-tip="Enemies Alive — Active monsters currently attacking on the island">⚔<b data-f="alive">0</b></span>
      </span>
    </div>`;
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
    f('lv').textContent = String(H0.lvl || 1);
    f('xp').style.width = `${Math.min(100, Math.round(((H0.xp || 0) / Math.max(1, H0.need || 16)) * 100))}%`;
    f('post').textContent = p?.built ? `${Math.round((p.hp / Math.max(1, EC().postMax)) * 100)}%` : p ? '…' : '—';
    const bList = BD()?.list?.() || [];
    f('tw').textContent = String(bList.filter((s) => s.type !== 'wall' && !s.dead).length);
    f('wl').textContent = String(bList.filter((s) => s.type === 'wall' && !s.dead).length);
    f('bots').textContent = String((BT()?.bots?.() || []).filter((b) => b.state !== 'dead').length);
    const resKeys = ['wood', 'stone', 'copper', 'iron', 'silver', 'gold'];
    const resSig = resKeys.map((k) => st[k] || 0).join(',');
    if (f('res').dataset.sig !== resSig) {
      f('res').dataset.sig = resSig;
      f('res').innerHTML = resKeys.map((k) => {
        const n = st[k] || 0, r = RES[k], ico = iconSvg ? iconSvg(k, r.color, 19) : '';
        return `<span class="hi-tip" data-tip="${r.name} (${n}) — ${SP_RES_TIP[k]}" style="opacity:${n > 0 ? 1 : 0.45}">${ico}<b>${n}</b></span>`;
      }).join('');
    }
    const elapsed = Math.max(0, c.run.t || 0);
    f('time').textContent = fmt(elapsed);
    f('felled').textContent = String(c.run.kills || 0);
    f('alive').textContent = String(c.comingCount?.() ?? 0);
    f('wv').textContent = c.waveShort?.() || '';
    syncMiniBar();

    const botsNow = c.botStatus?.() || [];
    squadEl.innerHTML = botsNow.map((b) => {
      const pct = b.dead ? 0 : Math.max(0, Math.min(100, Math.round((b.hp / Math.max(1, b.max)) * 100)));
      const dpsTxt = b.dps >= 100 ? Math.round(b.dps) : b.dps >= 10 ? b.dps.toFixed(0) : b.dps.toFixed(1);
      const badge = b.extracted ? '✦ SAFE' : b.dead ? 'DOWN' : pct + '%';
      const ico = heroIconSvg(b.file, 13, b.extracted ? '#9fd8ff' : b.color);
      return `<div class="sp-bot${b.dead ? ' dead' : ''}${!b.extracted && pct < 35 ? ' low' : ''}" style="--c:${b.extracted ? '#9fd8ff' : b.color}${b.extracted ? ';opacity:.78' : ''}"><b style="display:inline-flex;align-items:center;gap:4px">${ico}<span>${b.name}</span></b><small>${badge}</small><div class="sp-hp"><u style="width:${b.extracted ? 100 : pct}%"></u></div><em>${b.status}</em><span class="sp-dpm" title="Damage per second (damage uptime %)">${dpsTxt} (${b.up}%)</span></div>`;
    }).join('') + `<div class="sp-hint">WASD move · Drag orbit/pan · Wheel zoom</div>`;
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
    c.attract.prep(8, 1200);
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
