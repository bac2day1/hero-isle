// Live 8-bot demo mode for Hero Isle with a high free-roam tactical camera (WASD + full mouse orbit/pan/zoom).
// Top row bar displays live match stats, XP, resources, waves, and New Map beside Settings; compact translucent squad overlay sits on the left.
import { THREE, V, scene, camera, controls, onTick } from './fx-core.js';
import { ROSTER } from './fx-heroes.js';

const pickOf = (a) => a[Math.floor(Math.random() * a.length)];
const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

export const initSpectate = ({ combat, econ, build, bots, commander, world, stage }) => {
  let on = false, run = 0, restartTimer = 0, hudT = 0;
  const keys = new Set();
  const fwd = V(), right = V(), mv = V();
  const C = () => combat(), EC = () => econ, BD = () => build, BT = () => bots, Wd = world;

  const style = document.createElement('style');
  style.textContent = `
  .sp-bar{position:absolute;left:0;right:0;top:0;z-index:6;min-height:42px;display:none;flex-wrap:wrap;align-items:center;gap:5px 9px;
    padding:5px 48px 5px 10px;background:rgba(10,16,28,.82);border-bottom:1px solid rgba(159,216,255,.2);
    color:#eaf1ff;font:600 11px/1.1 system-ui,sans-serif;backdrop-filter:blur(6px);pointer-events:auto}
  body.attract .sp-bar{display:flex}
  .sp-badge{display:inline-flex;align-items:center;gap:5px;font:900 11px system-ui,sans-serif;letter-spacing:.07em;text-transform:uppercase;color:#7dffa0;white-space:nowrap}
  .sp-badge i{width:7px;height:7px;border-radius:50%;background:#7dffa0;box-shadow:0 0 8px #7dffa0;animation:sppulse 1.5s infinite}
  @keyframes sppulse{50%{opacity:.35}}
  .sp-sep{width:1px;height:14px;background:rgba(255,255,255,.16);flex:none}
  .sp-phase{color:#ffd34d;font-weight:800;white-space:nowrap;max-width:150px;overflow:hidden;text-overflow:ellipsis}
  .sp-lv{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
  .sp-xp{width:46px;height:5px;border-radius:4px;background:rgba(255,255,255,.16);overflow:hidden;display:inline-block}
  .sp-xp u{display:block;height:100%;background:linear-gradient(90deg,#2a9bd8,#7dffa0);width:0}
  .sp-kv{display:inline-flex;align-items:center;gap:7px;white-space:nowrap;opacity:.92}
  .sp-kv b{color:#fff;font-weight:800}
  .sp-res{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;font-weight:700}
  .sp-right{margin-left:auto;display:inline-flex;align-items:center;gap:8px;white-space:nowrap}
  .sp-wv{color:#ffb98a;font-weight:700}
  .sp-new{border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.1);color:#eaf1ff;border-radius:7px;padding:4px 8px;font:800 10.5px system-ui,sans-serif;cursor:pointer;white-space:nowrap}
  .sp-new:hover{background:rgba(125,255,160,.22);border-color:#7dffa0;color:#fff}

  .sp-squad{position:absolute;left:10px;top:64px;z-index:4;width:190px;display:none;flex-direction:column;gap:3px;
    background:rgba(10,16,28,.46);border:1px solid rgba(159,216,255,.16);border-radius:10px;padding:6px 7px;
    color:#eaf1ff;font:600 10px/1.15 system-ui,sans-serif;backdrop-filter:blur(4px);pointer-events:none}
  body.attract .sp-squad{display:flex}
  .sp-bot{display:grid;grid-template-columns:1fr auto;gap:1px 5px;padding:3px 5px;border-radius:6px;background:rgba(12,20,34,.42);border-left:2.5px solid var(--c,#9fd8ff)}
  .sp-bot.dead{opacity:.42}
  .sp-bot b{font:800 10px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sp-bot small{font:800 9.5px system-ui,sans-serif;color:var(--c,#9fd8ff)}
  .sp-bot em{font-style:normal;font:600 9px system-ui,sans-serif;opacity:.82;color:#cfe0ff;grid-column:1/3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .sp-hp{grid-column:1/3;height:3px;border-radius:2px;background:rgba(255,255,255,.16);overflow:hidden;margin:1px 0}
  .sp-hp u{display:block;height:100%;background:var(--c,#7dffa0);transition:width .2s}
  .sp-bot.low .sp-hp u{background:#ff5a4a}
  .sp-hint{font:600 9px system-ui,sans-serif;opacity:.6;text-align:center;padding-top:2px;border-top:1px solid rgba(255,255,255,.1)}
  body.attract .st-gear{top:5px;right:7px;width:32px;height:32px;font-size:16px}
  body.attract .wx-mini{top:64px !important}`;
  document.head.appendChild(style);

  const bar = document.createElement('div');
  bar.className = 'sp-bar';
  bar.innerHTML = `<span class="sp-badge"><i></i>HERO ISLE</span><span class="sp-sep"></span>
    <span class="sp-phase" data-f="phase">Starting…</span><span class="sp-sep"></span>
    <span class="sp-lv"><span data-f="seed">Seed 7</span> · <b data-f="lv">Lv 1</b> <span class="sp-xp"><u data-f="xp"></u></span></span><span class="sp-sep"></span>
    <span class="sp-kv"><span>Post <b data-f="post">—</b></span><span>Def <b data-f="def">0/0</b></span><span>Bots <b data-f="bots">0</b></span></span><span class="sp-sep"></span>
    <span class="sp-res" data-f="res"></span>
    <span class="sp-right">
      <span class="sp-kv"><b data-f="time">20:00</b><span data-f="kc">0 felled · 0 coming</span><span class="sp-wv" data-f="wv"></span></span>
      <button class="sp-new" data-a="new">🎲 New Map</button>
    </span>`;
  stage.appendChild(bar);

  const squadEl = document.createElement('div');
  squadEl.className = 'sp-squad';
  stage.appendChild(squadEl);

  const f = (k) => bar.querySelector(`[data-f="${k}"]`);
  bar.querySelector('[data-a="new"]').onclick = (e) => { e.stopPropagation(); start({ newSeed: true }); };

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
    controls.maxDistance = enable ? 120 : 24;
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
    f('phase').textContent = commander?.phase?.() || 'Playing';
    f('seed').textContent = `Seed ${Wd.seed?.() ?? 7}`;
    const H0 = c.hero || {};
    f('lv').textContent = `Lv ${H0.lvl || 1}`;
    f('xp').style.width = `${Math.min(100, Math.round(((H0.xp || 0) / Math.max(1, H0.need || 16)) * 100))}%`;
    f('post').textContent = p?.built ? `${Math.round((p.hp / Math.max(1, EC().postMax)) * 100)}%` : p ? 'Site' : 'None';
    const bList = BD()?.list?.() || [];
    const tw = bList.filter((s) => s.type !== 'wall' && !s.dead).length;
    const wl = bList.filter((s) => s.type === 'wall' && !s.dead).length;
    f('def').textContent = `${tw}/${wl}`;
    f('bots').textContent = String((BT()?.bots?.() || []).filter((b) => b.state !== 'dead').length);
    const resKeys = [['wood', '🪵'], ['stone', '🪨'], ['copper', '🟠'], ['iron', '⚙️'], ['silver', '🪙'], ['gold', '👑']];
    f('res').innerHTML = resKeys.filter(([k]) => (st[k] || 0) > 0 || k === 'wood' || k === 'stone').map(([k, ic]) => `<span>${ic}${st[k] || 0}</span>`).join('');
    const left = Math.max(0, (c.run.len || 1200) - (c.run.t || 0));
    f('time').textContent = `⏱ ${fmt(left)}`;
    f('kc').textContent = `${c.run.kills || 0} felled · ${c.comingCount?.() ?? 0} coming`;
    f('wv').textContent = c.waveText?.() || '';

    const botsNow = c.botStatus?.() || [];
    squadEl.innerHTML = botsNow.map((b) => {
      const pct = b.dead ? 0 : Math.max(0, Math.min(100, Math.round((b.hp / Math.max(1, b.max)) * 100)));
      return `<div class="sp-bot${b.dead ? ' dead' : ''}${pct < 35 ? ' low' : ''}" style="--c:${b.color}"><b>${b.name}</b><small>${b.dead ? 'DOWN' : pct + '%'}</small><div class="sp-hp"><u style="width:${pct}%"></u></div><em>${b.status}</em></div>`;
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
    // Start high up overlooking the battlefield, then hand full free-roam control to the viewer
    const l = Wd.leader?.();
    const cx = l?.x || 0, cz = l?.z || 0;
    camera.position.set(cx + 12, 44, cz + 36);
    controls.target.set(cx, 0.5, cz);
    controls.update();
    paintHud();
  };

  const stop = () => {
    clearTimeout(restartTimer);
    run++;
    on = false;
    keys.clear();
    document.body.classList.remove('attract');
    applySpectateCam(false);
    const c = C();
    c?.attract?.on(false);
    c?.attract?.onEnd(null);
  };

  return { start, stop, pose, active: () => on };
};
