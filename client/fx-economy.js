// Economy layer for the world scene (roadmap step 2): harvest a deposit, carry the load back, build the Command Post.
// Rules the player feels: carrying a load switches fighting off (so clear a safe line first), a hit interrupts harvesting,
// and the Command Post is a construction site that only finishes once the right materials have been carried to it.
import { THREE, V, rand, inst, onTick, spawn, sparks, debris, puff, ring, popText, sfx, explosion, flash, dome, shake, holdTool, dropTool, shatter, gpuFx, carryLoad, releaseLoad } from './fx-core.js';
import { RES, hexDist, isWalkable } from '../sim/world-gen.js';
import { bus } from './fx-bus.js';
import { TUNE } from '../sim/director.js';
import { POST_HP as POST_HP_RULE, postRegenPct, capPostHit } from '../sim/progression.js';

export const toolFile = (k) => (k === 'wood' ? 'axe_1handed.gltf' : 'pickaxe.gltf');
export const TOOL = {
  wood: { anim: 'Chopping', verb: 'Chopping', time: 2.4, prop: 'Wood_Log_Stack.gltf', sc: 0.42, n: 6 },
  stone: { anim: 'Pickaxing', verb: 'Mining', time: 2.8, prop: 'Stone_Chunks_Large.gltf', sc: 0.5, n: 6 },
  copper: { anim: 'Pickaxing', verb: 'Mining', time: 3.2, prop: 'Copper_Nuggets.gltf', sc: 0.9, n: 6 },
  iron: { anim: 'Pickaxing', verb: 'Mining', time: 3.2, prop: 'Iron_Nuggets.gltf', sc: 0.9, n: 6 },
  silver: { anim: 'Pickaxing', verb: 'Mining', time: 3.6, prop: 'Silver_Nuggets.gltf', sc: 0.9, n: 5 },
  gold: { anim: 'Pickaxing', verb: 'Mining', time: 3.6, prop: 'Gold_Nuggets.gltf', sc: 0.9, n: 5 },
  gems: { anim: 'Pickaxing', verb: 'Mining', time: 3.0, n: 4 },
};
export const POST_COST = { wood: 10, stone: 5 };
// chunk & dust colours per material for harvesting FX (debris/puff from fx-core: pooled, no new materials per spawn)
export const HARVEST_COL = { wood: [0x8a5a2a, 0x6b4423, 0xb07a3e], stone: [0x9aa3b0, 0x6d7683, 0xbfc5cc], copper: [0xd9733a, 0xa0522d, 0x6d7683], iron: [0x8c8f96, 0x5b5e66, 0x6d7683], silver: [0xd8dde6, 0xa9b0bb, 0x6d7683], gold: [0xffcf4a, 0xc9952a, 0x6d7683], gems: [0xb57cff, 0x7d4ad6, 0x6d7683] };
export const harvestDust = (k) => (k === 'wood' ? 0x9a7a52 : k === 'stone' ? 0xa8aab0 : (HARVEST_COL[k] || HARVEST_COL.stone)[0]);
// solo & duo squads have one real gatherer: each load carries 50% more so a duo is not strictly a worse solo
export const carryMulFor = (team) => ((team || 4) <= 2 ? 1.5 : 1);
const KEYS = Object.keys(RES).filter((k) => RES[k].use !== 'xp');

export const initEconomy = (cx) => {
  const { g, ui, css, things, toast, getLeader, getW, getEnts, tileAt, roomAt, walkTo, cancelWalk, keysDown, addChip, iconSvg, setItem, buildOn, groundHit, dom, combat, setSlow, camPos, addBuilding } = cx;
  const stock = Object.fromEntries(KEYS.map((k) => [k, 0]));
  const E = { carry: null, post: null, work: null, placing: false, ghost: null, ghostOk: false, job: 0, anim: false };
  const piles = [];
  let carryO = null, chipWork = null, chipCarry = null, chipSite = null, chipArrow = null, arrowOn = false, arrowKey = '', why = '';
  const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
  const L = () => getLeader();
  const C = () => combat();
  // every resource / world tag goes through combat's small fixed-size overlay text (world sprites balloon when the camera is close)
  const resPop = (x, y, z, n, label, color, key = null) => C()?.resPop?.(x, y, z, n, label, color, key);
  const guest = () => bus.online && !bus.host;
  css.textContent += `
  .ec-bar{left:50%;top:50px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:4px;z-index:5}
  .ec-goal{background:rgba(10,16,28,.86);border:1.5px solid var(--c,#ffd34d);border-radius:999px;padding:5px 14px;font:700 12px/1.2 system-ui,sans-serif;color:#fff;display:inline-flex;align-items:center;gap:8px;white-space:nowrap;backdrop-filter:blur(6px);box-shadow:0 6px 18px rgba(0,0,0,.38);pointer-events:auto}
  .ec-goal b{color:var(--c,#ffd34d);font-weight:900}
  .ec-goal u{display:none}
  .ec-row{display:flex;gap:6px;background:rgba(12,18,30,.8);border:1px solid rgba(255,255,255,.2);border-radius:12px;padding:5px 8px}
  .ec-res{display:flex;align-items:center;gap:4px;font:700 13px system-ui,sans-serif;min-width:44px;opacity:.5;transition:opacity .2s}.ec-res.on{opacity:1}.ec-res.pop{animation:ecpop .45s}
  @keyframes ecpop{40%{transform:scale(1.35);color:#9dffb8}}
  .ec-goal{background:rgba(12,18,30,.93);border:2px solid var(--c,#9fd8ff);border-radius:14px;padding:12px 22px;font:700 18px/1.35 system-ui,sans-serif;max-width:640px;text-align:center;pointer-events:auto;box-shadow:0 0 0 0 var(--c,#9fd8ff),0 10px 30px rgba(0,0,0,.5);animation:ecglow 1.8s ease-in-out infinite}
  .ec-goal.flash{animation:ecflash .9s ease-out,ecglow 1.8s ease-in-out .9s infinite}
  @keyframes ecglow{50%{box-shadow:0 0 22px 3px var(--c,#9fd8ff),0 10px 30px rgba(0,0,0,.5)}}
  @keyframes ecflash{0%{transform:scale(1.25);filter:brightness(1.8)}40%{transform:scale(.97)}100%{transform:scale(1);filter:none}}
  .ec-goal b{color:var(--c,#9fd8ff);font-size:20px}.ec-goal u{display:block;text-decoration:none;opacity:.78;font-weight:500;font-size:14px;margin-top:3px}
  .ec-btn{display:inline-block;margin-left:4px;border:0;border-radius:999px;background:#ffd34d;color:#241a00;font:800 12px system-ui,sans-serif;padding:4px 12px;cursor:pointer}
  .ec-arrow{transform:translate(-50%,-100%);font:900 26px system-ui,sans-serif;color:var(--c);text-shadow:0 2px 8px #000;text-align:center;line-height:1;animation:ecbob .8s ease-in-out infinite}.ec-arrow small{display:block;font:800 12px system-ui,sans-serif;letter-spacing:.06em;background:rgba(12,18,30,.88);border:1px solid var(--c);border-radius:7px;padding:2px 7px;margin-bottom:2px}
  @keyframes ecbob{50%{margin-top:-9px}}
  .ec-prog{transform:translate(-50%,-100%);width:84px;background:rgba(8,12,20,.88);border:1px solid rgba(255,255,255,.3);border-radius:7px;padding:3px 5px 4px;font:700 10px system-ui,sans-serif;text-align:center}
  .ec-prog i{display:block;height:5px;border-radius:3px;background:#ffd34d;margin-top:3px;width:var(--p,0%)}
  .ec-hp{transform:translate(-50%,-100%);width:78px;background:rgba(8,12,20,.8);border:1px solid #ff6a5a;border-radius:5px;padding:2px;font:800 10px system-ui,sans-serif;text-align:center}
  .ec-hp span{display:none}
  .ec-hp i{display:block;height:5px;border-radius:3px;background:#7dffa0;width:var(--p,100%)}.ec-hp.bad i{background:#ff5a4a}
  .ec-prog.bad i{background:#ff6a5a}
  .ec-carry{transform:translate(-50%,-100%);display:inline-flex;align-items:center;gap:5px;background:rgba(60,28,10,.9);border:1px solid #ffb83a;border-radius:999px;padding:3px 5px 3px 8px;font:700 12px/1 system-ui,sans-serif;white-space:nowrap;text-shadow:0 1px 2px #000}
  .ec-carry b,.ec-cl b{font:900 15px/1 system-ui,sans-serif}
  .ec-carry .dk,.ec-cl .dk{display:inline-flex;align-items:center;gap:3px;margin-left:3px;font:800 10.5px/1 system-ui,sans-serif;opacity:.9}
  .ec-carry kbd,.ec-cl kbd{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 4px;box-sizing:border-box;border-radius:5px;background:linear-gradient(180deg,#fff4c4,#ffd34d 60%,#f0b520);color:#241a00;font:900 11px/1 system-ui,sans-serif;border:1px solid #fff3b0;border-bottom:2px solid #a8740a;box-shadow:0 1px 4px rgba(0,0,0,.5);text-shadow:none}
  .ec-cl{display:inline-flex;align-items:center;gap:5px}
  .ec-site{transform:translate(-50%,-100%);background:rgba(12,18,30,.88);border:1px solid #9fd8ff;border-radius:8px;padding:4px 9px;font:700 11px system-ui,sans-serif;text-align:center;white-space:nowrap}
  .ec-site em{font-style:normal;display:block;opacity:.75;font-weight:500}
  .ec-site{width:max-content;min-width:168px;padding:7px 11px 8px;border-radius:12px;border:1.5px solid #9fd8ff;background:linear-gradient(180deg,rgba(18,28,46,.94),rgba(10,16,28,.94));box-shadow:0 8px 22px rgba(0,0,0,.45);text-align:left}
  .ec-site h5{margin:0 0 5px;font:900 12.5px system-ui,sans-serif;color:#ffd34d;letter-spacing:.03em}
  .ec-site .r{display:grid;grid-template-columns:18px 1fr auto 16px;align-items:center;gap:6px;font:700 12px system-ui,sans-serif;padding:1px 0}
  .ec-site .r b{font:900 13px ui-monospace,monospace;color:#ffb3a6}.ec-site .r.ok b{color:#7dffa0}.ec-site .r i{font-style:normal;color:#7dffa0;font-weight:900}
  .ec-site .nx{margin-top:6px;padding-top:5px;border-top:1px solid rgba(255,255,255,.15);font:800 12px/1.5 system-ui,sans-serif;color:#fff;white-space:nowrap}
  .ec-site.ready{border-color:#ffd34d;box-shadow:0 0 18px rgba(255,211,77,.45),0 8px 22px rgba(0,0,0,.45)}
  .hi-kc,.ec-site kbd{display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:24px;padding:0 6px;margin:0 3px;box-sizing:border-box;border-radius:6px;background:linear-gradient(180deg,#fff4c4,#ffd34d 60%,#f0b520);color:#241a00;font:900 14px/1 system-ui,sans-serif;border:1px solid #fff3b0;border-bottom:3px solid #a8740a;box-shadow:0 2px 6px rgba(0,0,0,.5);vertical-align:middle}
  .hi-pr{transform:translate(-50%,-100%);width:max-content;display:flex;align-items:center;gap:7px;padding:4px 12px 4px 5px;border-radius:999px;background:rgba(10,16,28,.92);border:1.5px solid var(--c,#ffd34d);font:800 14px system-ui,sans-serif;color:#fff;white-space:nowrap;text-shadow:0 1px 2px #000;box-shadow:0 6px 16px rgba(0,0,0,.45)}
  .hi-pr .hi-kc{width:30px;height:30px;font-size:17px;margin:0;animation:hikc 1.4s ease-in-out infinite}
  .hi-pr small{font:600 11px system-ui,sans-serif;opacity:.75;margin-left:2px}
  @keyframes hikc{0%,100%{transform:translateY(0);box-shadow:0 2px 6px rgba(0,0,0,.5),0 0 0 0 rgba(255,211,77,.0)}50%{transform:translateY(-1px) scale(1.07);box-shadow:0 2px 6px rgba(0,0,0,.5),0 0 14px 3px rgba(255,211,77,.65)}}`;
  const bar = document.createElement('div'); bar.className = 'wx ec-bar'; ui.appendChild(bar);
  const rowEl = document.createElement('div'); rowEl.className = 'ec-row'; bar.appendChild(rowEl);
  const goalEl = document.createElement('div'); goalEl.className = 'ec-goal'; bar.appendChild(goalEl);
  rowEl.innerHTML = KEYS.map((k) => `<div class="ec-res" data-k="${k}">${iconSvg(k, RES[k].color, 16)}<span>0</span></div>`).join('');
  const resEl = (k) => rowEl.querySelector(`[data-k="${k}"]`);

  // ---------------------------------------------------------------- helpers
  const prop = async (file) => { if (!file) return null; const o = await inst(file); cx.patchObj(o); return o; };
  const seen = new Set();
  const refreshStock = (flash_) => {
    if (flash_) seen.add(flash_);
    for (const k of KEYS) { const e = resEl(k); e.style.display = seen.has(k) ? '' : 'none'; e.querySelector('span').textContent = stock[k]; e.classList.toggle('on', stock[k] > 0); if (k === flash_) { e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); } }
    rowEl.style.display = seen.size ? '' : 'none';
  };
  const siteHtml = () => KEYS.filter((k) => POST_COST[k]).map((k) => `${iconSvg(k, RES[k].color, 12)}${Math.min(stock[k], POST_COST[k])}/${POST_COST[k]}`).join(' · ');
  const ents = () => getEnts();
  const portals = () => ents().filter((e) => e.kind === 'portal');
  const nodeEnt = (t) => ents().find((e) => e.kind === 'node' && e.t === t);
  const known = (e) => e.found || cx.revealAll();
  const tileQR = (q, r) => getW().map.get(q + ',' + r);
  const nodeAt = (q, r) => ents().find((e) => e.kind === 'node' && e.t.q === q && e.t.r === r);
  const updateNodeChip = (e) => {
    const b = e?.chip?.querySelector?.('.n-amt');
    if (!b || !e.node) return;
    const n = Math.max(0, Math.round(e.node.amount));
    b.textContent = String(n);
    b.style.color = n <= 4 ? '#ffb83a' : '#fff';
  };
  // ---- node life: every swing jolts the tree / rock, and a spent deposit goes out with weight (trees topple, rocks crack apart).
  // Items are posed straight into their instanced matrices (same layout setItem writes), so nothing is added to the scene.
  const _ip = new THREE.Vector3(), _iq = new THREE.Quaternion(), _iqy = new THREE.Quaternion(), _is = new THREE.Vector3(), _im = new THREE.Matrix4(), _iax = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0);
  const poseItem = (it, k, ax, az, ang, dy = 0) => {
    if (!it.refs) { setItem(it, k); return; }
    _iqy.setFromAxisAngle(_Y, it.ry || 0); _iax.set(ax, 0, az); if (ang) _iq.setFromAxisAngle(_iax, ang).multiply(_iqy); else _iq.copy(_iqy);
    const s = it.s * Math.max(0.0001, k); _is.set(s, s, s); _ip.set(it.x, it.y + dy, it.z); _im.compose(_ip, _iq, _is);
    for (const r of it.refs) { r.im.setMatrixAt(r.i, r.tmp.multiplyMatrices(_im, r.m)); r.im.instanceMatrix.needsUpdate = true; }
  };
  const itemAnims = [];
  const animItem = (it, a) => { for (let i = itemAnims.length - 1; i >= 0; i--) if (itemAnims[i].it === it) { if (itemAnims[i].kind !== 'jolt') return; itemAnims.splice(i, 1); } itemAnims.push({ it, t: 0, ...a }); };
  const fallDir = (t) => { const l = L(); let fx = t.x - (l ? l.x : t.x - 1), fz = t.z - (l ? l.z : t.z); const d = Math.hypot(fx, fz) || 1; return [fx / d, fz / d]; };
  const joltNode = (e) => { const [fx, fz] = fallDir(e.t), wood = e.node.kind === 'wood'; for (const it of e.t.decor || []) animItem(it, { kind: 'jolt', ax: fz, az: -fx, A: wood ? 0.07 : 0.018, k: e.node.spent ? 0.35 : 1 }); };
  const spendVis = (e) => {
    e.node.spent = true; updateNodeChip(e);
    const items = e.t.decor || [], [fx, fz] = fallDir(e.t), wood = e.node.kind === 'wood';
    if (!items.length) return;
    items.forEach((it, i) => {
      if (wood) { const a = Math.atan2(fx, fz) + (i ? rand(-0.6, 0.6) : rand(-0.15, 0.15)), dx = Math.sin(a), dz = Math.cos(a); animItem(it, { kind: 'topple', fx: dx, fz: dz, ax: dz, az: -dx, ang: 0.02, w: 0.35, delay: i * 0.18, hit: false, rest: 0 }); }
      else animItem(it, { kind: 'crack', delay: i * 0.08, burst: false, col: HARVEST_COL[e.node.kind] || HARVEST_COL.stone, nk: e.node.kind });
    });
  };
  const stepItems = (dt) => {
    for (let i = itemAnims.length - 1; i >= 0; i--) {
      const A = itemAnims[i], it = A.it; A.t += dt;
      if (A.kind === 'jolt') {
        const u = A.t, ang = A.A * Math.exp(-7 * u) * Math.sin(30 * u);
        if (u > 0.6) { poseItem(it, A.k, 0, 0, 0); itemAnims.splice(i, 1); } else poseItem(it, A.k, A.ax, A.az, ang, -Math.abs(ang) * 0.4);
      } else if (A.kind === 'topple') {
        if (A.t < A.delay) continue;
        const h = Math.max(0.6, it.s * 2.2);
        // the hinge gives: a creak and a crack at the stump (bark flies), then needles shake loose from the crown as it leans
        if (!A.creak) {
          A.creak = true; sfx.creak?.({ x: it.x, z: it.z }); sfx.crack?.({ x: it.x, z: it.z });
          for (let k = 0; k < 6; k++) { const sz = 0.04 * rand(0.8, 1.4); gpuFx.emitDebris(it.x + rand(-0.15, 0.15), it.y + 0.25, it.z + rand(-0.15, 0.15), -A.fx * rand(1, 2.5) + rand(-1, 1), rand(1.5, 3), -A.fz * rand(1, 2.5) + rand(-1, 1), sz * 0.6, sz * 0.6, sz * 2.4, rand(1.8, 2.6), k % 2 ? 0x6b4423 : 0x8a5a2a); }
        }
        if (A.rest === 0 && A.ang > 0.35 && Math.random() < 0.5) { const u = h * rand(0.6, 0.95), sa = Math.sin(A.ang), ca = Math.cos(A.ang); gpuFx.emitDebris(it.x + A.fx * u * sa + rand(-0.3, 0.3), it.y + u * ca, it.z + A.fz * u * sa + rand(-0.3, 0.3), rand(-0.8, 0.8), rand(-0.5, 0.5), rand(-0.8, 0.8), 0.07, 0.012, 0.05, rand(1.6, 2.4), Math.random() < 0.5 ? 0x4f8f3a : 0x3f7a30); }
        if (A.rest === 0) {
          // a hinge at the stump: gravity torque grows as it leans, so it creaks over slowly and then slams down
          A.w += (14 / h * Math.sin(A.ang) + 0.4) * dt; A.ang += A.w * dt;
          if (A.ang >= 1.48) {
            A.ang = 1.48; A.w = -A.w * 0.22;
            if (!A.hit) {
              A.hit = true; const gy = it.y + 0.08; sfx.thud?.({ x: it.x, z: it.z });
              for (let k = 0; k < 6; k++) { const u = (k + 0.5) / 6 * h; gpuFx.emitMatte(it.x + A.fx * u, gy, it.z + A.fz * u, rand(-0.6, 0.6), rand(0.2, 0.6), rand(-0.6, 0.6), rand(0.9, 1.4), 0.38 + u * 0.08, 0x9a8a68, -0.15, 2.2, 2.2, 0.46); }
              const cx2 = it.x + A.fx * h * 0.85, cz2 = it.z + A.fz * h * 0.85;
              for (let k = 0; k < 12; k++) { const sz = 0.06 * rand(0.8, 1.3); gpuFx.emitDebris(cx2 + rand(-0.4, 0.4), gy + 0.4, cz2 + rand(-0.4, 0.4), rand(-2.5, 2.5) + A.fx * 1.5, rand(2, 4.5), rand(-2.5, 2.5) + A.fz * 1.5, sz * 1.6, sz * 0.3, sz, rand(3, 5), k % 3 ? 0x4f8f3a : 0x6b9a3a); }
            } else if (Math.abs(A.w) < 0.25) { A.rest = A.t; A.w = 0; }
          }
          poseItem(it, 1, A.ax, A.az, A.ang);
        } else {
          // lies a moment, then the log sinks away and a stump / sapling springs back up where it stood
          const u = A.t - A.rest;
          if (u < 2.2) poseItem(it, 1, A.ax, A.az, 1.48);
          else if (u < 3.0) { const k = (u - 2.2) / 0.8; poseItem(it, 1 - k * k * 0.999, A.ax, A.az, 1.48, -k * 0.35); }
          else { const v = Math.min(1, (u - 3.0) / 0.5), e = 1 + 2.7 * (v - 1) ** 3 + 1.7 * (v - 1) ** 2; poseItem(it, 0.35 * Math.max(0.0001, e), 0, 0, 0); if (v >= 1) itemAnims.splice(i, 1); }
        }
      } else if (A.kind === 'crack') {
        if (A.t < A.delay) continue; const u = A.t - A.delay;
        if (u < 0.32) {
          // it strains: a shiver that grows, grit trickling off its faces
          const j = u / 0.32 * 0.03, a = rand(0, 6.283); poseItem(it, 1, Math.cos(a), Math.sin(a), rand(-j, j), rand(-j, j));
          if (Math.random() < 0.5) gpuFx.emitDebris(it.x + rand(-0.35, 0.35) * it.s, it.y + rand(0.3, 0.8) * Math.max(0.6, it.s), it.z + rand(-0.35, 0.35) * it.s, rand(-0.5, 0.5), 0.5, rand(-0.5, 0.5), 0.035, 0.03, 0.035, rand(1.2, 2), A.col[0]);
          continue;
        }
        if (!A.burst) {
          A.burst = true; const p = V(it.x, it.y + Math.max(0.3, it.s * 0.5), it.z), n = A.nk === 'stone' ? 14 : 11;
          for (let k = 0; k < n; k++) { const a = rand(0, 6.283), v = rand(2, 5), sz = 0.09 * rand(0.7, 1.4) * Math.max(0.7, it.s), shard = A.nk === 'gems'; gpuFx.emitDebris(p.x, p.y, p.z, Math.cos(a) * v, rand(2.5, 5.5), Math.sin(a) * v, shard ? sz * 0.5 : sz, shard ? sz * 1.6 : sz * rand(0.6, 1), shard ? sz * 0.5 : sz, rand(3, 4.5), A.col[k % A.col.length]); }
          puff(p, { size: 1.1 * Math.max(0.7, it.s), grow: 2.2, life: 1.3, color: harvestDust(A.nk), rise: 0.5, a0: 0.42 });
          // it splits: a few heavy slabs fall away from the core and skid, and a skirt of rock dust rolls out along the ground
          for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.283 + rand(-0.4, 0.4), v = rand(1.2, 2.4), sz = 0.2 * rand(0.8, 1.2) * Math.max(0.7, it.s); gpuFx.emitDebris(p.x + Math.cos(a) * 0.25, p.y, p.z + Math.sin(a) * 0.25, Math.cos(a) * v, rand(1, 2.2), Math.sin(a) * v, sz, sz * rand(0.5, 0.8), sz * rand(0.8, 1.2), rand(4, 5.5), A.col[k % A.col.length]); }
          for (let k = 0, n = 12; k < n; k++) { const a = (k / n) * 6.283 + rand(-0.25, 0.25), v = rand(2.2, 3.4); gpuFx.emitMatte(it.x + Math.cos(a) * 0.3, it.y + 0.12, it.z + Math.sin(a) * 0.3, Math.cos(a) * v, rand(0.2, 0.5), Math.sin(a) * v, rand(1.4, 2), rand(0.35, 0.5), harvestDust(A.nk), -0.1, 2.8, 2.2, 0.45); }
          if (A.nk !== 'stone') sparks(p, { n: A.nk === 'gems' ? 12 : 8, speed: 6, color: A.nk === 'gems' ? 0xd9b8ff : 0xffc070, mult: 4, life: 0.5, streak: 0.04, bounce: 0.35 });
          (A.nk === 'gems' ? sfx.shatter : sfx.crack)?.({ x: it.x, z: it.z });
        }
        // the rubble that is left settles on a short spring
        const v = u - 0.32, k = 0.35 + 0.3 * Math.exp(-9 * v) * Math.cos(22 * v);
        poseItem(it, k, 0, 0, 0); if (v > 0.8) { poseItem(it, 0.35, 0, 0, 0); itemAnims.splice(i, 1); }
      }
    }
  };
  // every swing lands on the node's face toward the hero and throws material-true chips back at the swinger
  const swingFx = (W_) => {
    const t = W_.e.t, k = W_.k, l = L(), dx = t.x - l.x, dz = t.z - l.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    const ix = t.x - ux * 0.35, iz = t.z - uz * 0.35, iy = l.c.wrap.position.y + (k === 'wood' ? 0.7 : 0.3), cols = HARVEST_COL[k] || HARVEST_COL.stone;
    for (let i = 0, n = k === 'wood' ? 5 : 4; i < n; i++) {
      const v = rand(2, 4), sz = (k === 'wood' ? 0.045 : 0.06) * rand(0.8, 1.3);
      const [sx, sy, sz2] = k === 'wood' ? [sz * 0.6, sz * 0.6, sz * 3] : k === 'gems' ? [sz * 0.5, sz * 1.8, sz * 0.5] : [sz, sz * rand(0.6, 1), sz * rand(0.8, 1.2)];
      gpuFx.emitDebris(ix, iy, iz, -ux * v + rand(-1.4, 1.4), rand(2, 4), -uz * v + rand(-1.4, 1.4), sx, sy, sz2, rand(1.6, 2.6), cols[i % cols.length]);
    }
    if (k !== 'wood') sparks(V(ix, iy + 0.1, iz), { n: k === 'stone' ? 2 : 5, speed: 5, dir: V(-ux, 0.6, -uz), cone: 0.6, color: k === 'gems' ? 0xd9b8ff : k === 'stone' ? 0xfff0d0 : 0xffc070, mult: 4, life: 0.32, streak: 0.04, bounce: 0.35 });
    puff(V(ix, iy - 0.05, iz), { size: 0.38, grow: 1.6, life: 0.6, color: harvestDust(k), rise: 0.25, a0: 0.3 });
    joltNode(W_.e);
  };
  // online: the host owns the stockpile and the deposits; every machine shows the host's numbers
  const syncNode = (e) => { updateNodeChip(e); bus.tell('node', { q: e.t.q, r: e.t.r, a: e.node.amount }, true, `node:${e.t.q},${e.t.r}`); };
  const quickClear = (t) => { for (const it of t.decor || []) setItem(it, 0.0001); t.type = 'grass'; };
  let lastSig = '';
  const syncStock = () => { if (!bus.online || !bus.host) return; const sig = KEYS.map((k) => stock[k]).join(','); if (sig !== lastSig) { lastSig = sig; bus.tell('stock', { ...stock }, true, 'stock'); } };
  bus.on('stock', (d) => { for (const k of KEYS) { stock[k] = d[k] || 0; if (stock[k] > 0) seen.add(k); } refreshStock(); checkSite(); });
  bus.on('node', (d) => { const e = nodeAt(d.q, d.r); if (!e) return; e.node.amount = d.a; updateNodeChip(e); if (d.a <= 0 && !e.node.spent) spendVis(e); });
  bus.on('ask:node', (d) => { if (!d || typeof d !== 'object') return; const e = nodeAt(d.q, d.r); if (!e) return; const rawN = Number(d.n); if (!Number.isFinite(rawN) || rawN <= 0) return; const n = Math.min(Math.min(20, rawN), e.node.amount); e.node.amount -= n; if (e.node.amount <= 0 && !e.node.spent) spendVis(e); syncNode(e); });
  bus.on('ask:xp', (d) => { const n = Number(d?.n); if (Number.isFinite(n) && n > 0) C()?.addXp?.(Math.min(40, Math.round(n))); });
  bus.on('ask:dep', (d) => { if (!d || typeof d !== 'object' || !KEYS.includes(d.k)) return; const n = Number(d.n); if (!Number.isFinite(n) || n <= 0) return; stock[d.k] += Math.min(40, Math.round(n)); refreshStock(d.k); checkSite(); });
  bus.on('ask:pay', (d) => {
    if (!d || typeof d !== 'object' || !d.c || typeof d.c !== 'object' || Array.isArray(d.c)) return;
    const c = d.c;
    // Guests may only spend (never mint positive resources via ask:pay) and every cost must be a positive finite number
    if (!Object.keys(c).every((k) => KEYS.includes(k) && Number.isFinite(c[k]) && c[k] >= 0 && c[k] <= 500 && stock[k] >= c[k])) return;
    for (const k of Object.keys(c)) stock[k] = Math.max(0, Math.round(stock[k] - c[k]));
    refreshStock(); checkSite();
  });
  bus.on('ask:post', (d) => { const t = tileQR(d.q, d.r); if (t && !E.post && !placeWhy(t)) placePost(t, 'remote'); });
  bus.on('post', (d) => { const t = tileQR(d.q, d.r); if (t && !E.post) placePost(t, 'ev'); });
  bus.on('ask:buildpost', () => { buildPost('remote'); });
  bus.on('postbuilt', () => { buildPost('ev'); });

  const placeWhy = (t) => {
    if (!t) return 'Point at the ground';
    if (!isWalkable(t) || t.type === 'bridge') return 'Needs dry, flat ground';
    if (t.ramp || t.lv > 0 || (t.type !== 'grass' && t.type !== 'forest')) return 'Needs flat grass or forest';
    if ((t.node && !t.node.spent && t.node.amount > 0) || t.portal || t.camp || t.poi || t.scenery || t.boss || t.mini) return 'Something is already here';
    if (!getW().flood.dist.has(t.q + ',' + t.r)) return 'Your hero cannot reach this spot';
    if (portals().some((p) => hexDist(p.t.q, p.t.r, t.q, t.r) < 6)) return 'Too close to a spawn portal';
    return '';
  };

  // ---------------------------------------------------------------- carrying
  const setCarryProp = async () => {
    if (carryO) { releaseLoad(carryO); things.remove(carryO); carryO = null; }
    if (!E.carry) return;
    const f = TOOL[E.carry.kind].prop; if (!f) return;
    const o = await prop(f); if (!E.carry) return; carryLoad(L().c, o); carryO = o;
  };
  const refreshHero = () => { const l = L(); l.was = null; setSlow(E.carry ? 0.82 : 1); };
  const carryLine = (kind, n, sz = 14) => `${iconSvg(kind, RES[kind].color, sz)}<b>${n}</b> ${RES[kind].name}<span class="dk"><kbd>G</kbd>drop</span>`;
  const takeLoad = (kind, n) => {
    E.carry = { kind, n }; seen.add(kind); refreshStock(); setCarryProp(); refreshHero(); sfx.thud?.();
    if (!chipCarry) { const pos = V(); chipCarry = { el: addChip('ec-carry', '', '#ffb83a', pos, () => !!E.carry), pos }; }
    chipCarry.el.innerHTML = carryLine(kind, n);
  };
  const dropLoad = (x, z, quiet) => {
    if (!E.carry) return;
    const c = E.carry, o = carryO; E.carry = null; carryO = null; const t = tileAt(x, z);
    if (o) { releaseLoad(o); things.add(o); o.scale.setScalar(TOOL[c.kind].sc); o.position.set(x, cx.gY(t, x, z), z); o.rotation.y = rand(0, 6.28); }
    piles.push({ kind: c.kind, n: c.n, o, x, z }); refreshHero();
    if (!quiet) { resPop(x, cx.gY(t, x, z) + 1.2, z, 0, 'DROPPED', '#ffb83a'); sfx.thud?.(); }
  };
  const pickPile = (p) => {
    piles.splice(piles.indexOf(p), 1); if (p.o) things.remove(p.o); takeLoad(p.kind, p.n); const l = L(); l.c.play('PickUp', { once: true, fade: 0.05 }); E.anim = 0.7; sfx.thud?.({ x: l.x, z: l.z });
  };

  // handing the load over at the Command Post (or its site)
  const deposit = () => {
    const c = E.carry, p = E.post; if (!c || !p) return false;
    E.carry = null; const l = L(), o = carryO; carryO = null; refreshHero(); if (o) { releaseLoad(o); things.add(o); }
    const from = V(l.x, 1, l.z), to = V(p.t.x, 1.6 + (p.built ? 1 : 0), p.t.z); let t = 0;
    spawn({ update(dt) { t += dt * 2.2; const k = Math.min(1, t); if (o) { o.position.lerpVectors(from, to, k); o.position.y += Math.sin(k * Math.PI) * 1.4; o.scale.multiplyScalar(1 - 0.02); } if (k >= 1) { if (o) things.remove(o); sparks(to, { n: 10, speed: 3, color: 0xffe08a, mult: 5, life: 0.35 }); return false; } return true; } });
    const me = E.job;
    setTimeout(() => {
      if (me !== E.job || E.post !== p) return;
      if (guest()) bus.ask('dep', { k: c.kind, n: c.n }); else { stock[c.kind] += c.n; refreshStock(c.kind); }
      resPop(p.t.x, p.t.y + 2.4, p.t.z, c.n, RES[c.kind].name, RES[c.kind].color, 'cp:' + c.kind); ring(V(p.t.x, p.t.y + 0.1, p.t.z), { r: 1.6, color: 0xffe08a, life: 0.4, mult: 3 }); (sfx.deposit || sfx.thud)?.({ x: p.t.x, z: p.t.z }); checkSite();
    }, 380);
    return true;
  };
  const nearPost = (r = 2.05) => E.post && dist(L().x, L().z, E.post.t.x, E.post.t.z) < r;

  // The built Command Post is the first thing mobs can attack: hp, a health bar, and a game over if it falls.
  const POST_HP = POST_HP_RULE, POST_SINK = 0.3; let postMax = POST_HP, chipHp = null, hpShow = false, postS = null; // POST_SINK buries the model's stone footing so the post stands on the grass hex itself
  // ---- Command Post construction and collapse: weight comes from dust and settling rubble (pooled), never from glow
  const DUSTK = [0x8a7d64, 0x9a8f7a, 0x7a6d58], RUBK = [0x8d8f96, 0x6d7683, 0x8a5a2a, 0x3f6fb0, 0xb7ae98];
  // while the scaffold climbs, dust rolls off the footing and grit trickles down its sides
  const raiseDust = (t, dur) => { let a = 0, acc = 0, on = true; spawn({ update(dt) { a += dt; acc += dt; while (acc > 0.06) { acc -= 0.06; const q = rand(0, 6.283), r = rand(1.1, 1.5); gpuFx.emitMatte(t.x + Math.cos(q) * r, t.y + 0.1, t.z + Math.sin(q) * r, Math.cos(q) * rand(0.4, 0.9), rand(0.2, 0.6), Math.sin(q) * rand(0.4, 0.9), rand(0.8, 1.2), 0.45, DUSTK[(a * 50 | 0) % 3], -0.1, 2, 2.2, 0.4); } return on && a < dur + 1; } }); return { stop() { on = false; } }; };
  // the post lands: a heavy dust skirt shoved out from under it, offcuts and pebbles settling, then the banner unfurls on a spring
  const settleFx = (p) => {
    const t = p.t; shake(0.25); sfx.thud?.({ x: t.x, z: t.z });
    for (let i = 0; i < 26; i++) { const q = (i / 26) * 6.283 + rand(-0.1, 0.1), v = rand(2.4, 3.8); gpuFx.emitMatte(t.x + Math.cos(q) * 1.3, t.y + 0.12, t.z + Math.sin(q) * 1.3, Math.cos(q) * v, rand(0.2, 0.6), Math.sin(q) * v, rand(1.3, 2), 0.6, DUSTK[i % 3], -0.1, 2.6, 2.4, 0.5); }
    for (let i = 0; i < 16; i++) { const q = rand(0, 6.283), v = rand(1.5, 3.5), sz = 0.07 * rand(0.8, 1.4), plank = i % 2; gpuFx.emitDebris(t.x + Math.cos(q) * 1.2, t.y + rand(0.4, 1.4), t.z + Math.sin(q) * 1.2, Math.cos(q) * v, rand(1.5, 3.5), Math.sin(q) * v, plank ? sz * 0.5 : sz, plank ? sz * 0.3 : sz * 0.8, plank ? sz * 3 : sz, rand(3, 5), plank ? 0x8a5a2a : 0x8d8f96); }
    const obj = p.obj; prop('flag_blue.gltf').then((fl) => {
      if (!fl || p.obj !== obj || p.dead) return; fl.position.set(0.95, 0.3, -0.75); obj.add(fl); const s0 = 1.15 / (obj.scale.x || 1); let a = 0, v = 0, k = 0.02;
      fl.scale.set(s0, 0.02 * s0, s0); sfx.whoosh?.({ x: t.x, z: t.z });
      spawn({ update(dt) { a += dt; v += ((1 - k) * 90 - v * 9) * Math.min(dt, 0.05); k += v * Math.min(dt, 0.05); fl.scale.set(s0 * (1 + (1 - k) * 0.15), Math.max(0.02, k) * s0, s0); if (a > 1.6) { fl.scale.setScalar(s0); return false; } return true; } });
    });
  };
  // the post comes down: a tall column of dark dust that keeps billowing, a ground skirt, and heavy rubble that settles
  const collapseDust = (t) => {
    for (let i = 0; i < 30; i++) { const q = (i / 30) * 6.283, v = rand(3.5, 6); gpuFx.emitMatte(t.x + Math.cos(q) * 1.4, t.y + 0.2, t.z + Math.sin(q) * 1.4, Math.cos(q) * v, rand(0.3, 0.9), Math.sin(q) * v, rand(1.8, 2.6), 0.9, DUSTK[i % 3], -0.1, 2.2, 2.6, 0.55); }
    for (let i = 0; i < 34; i++) { const q = rand(0, 6.283), v = rand(3, 8), sz = 0.12 * rand(0.7, 1.8); gpuFx.emitDebris(t.x + Math.cos(q) * 0.8, t.y + rand(0.8, 3), t.z + Math.sin(q) * 0.8, Math.cos(q) * v, rand(3, 8), Math.sin(q) * v, sz, sz * rand(0.5, 1), sz * rand(0.8, 1.6), rand(6, 9), RUBK[i % RUBK.length]); }
    let a = 0, acc = 0; spawn({ update(dt) { a += dt; acc += dt; const k = Math.max(0, 1 - a / 3.2); while (acc > 0.05) { acc -= 0.05; const q = rand(0, 6.283), r = rand(0, 1.8); gpuFx.emitMatte(t.x + Math.cos(q) * r, t.y + rand(0.3, 1.5), t.z + Math.sin(q) * r, rand(-0.4, 0.4), rand(1.6, 3.2) * (0.4 + k), rand(-0.4, 0.4), rand(2.6, 3.6), rand(0.9, 1.6), Math.random() < 0.5 ? 0x3a332c : 0x5a5046, -0.05, 0.9, 2.4, 0.5 * (0.3 + k)); } return a < 3.2; } });
  };  const postBlast = (p) => {
    p.dead = true; p.fall = 0; p.fx = 0; p.blown = false; const v = V(p.t.x, p.t.y + 1.2, p.t.z);
    explosion(v.clone().setY(p.t.y + 1.6), 0.7, { color: 0xff6a2a }); shake(0.8);
    for (let k = 0; k < 6; k++) puff(v.clone().add(V(rand(-1, 1), rand(0, 1), rand(-1, 1))), { size: 1.4, grow: 2.5, life: 1.6, color: 0x4a4038, rise: 1, a0: 0.6 });
    sparks(v, { n: 18, speed: 7, color: 0xffb050, mult: 4.5, life: 1, streak: 0.05, bounce: 0.4 }); sfx.boom?.(0.8);
  };
  let postWarnAt = 0;
  const postHit = (dmg) => {
    const p = E.post; if (!p || !p.built || p.dead || guest()) return;
    p.hp = Math.max(0, p.hp - capPostHit(p, dmg, performance.now() / 1000, postMax)); p.hurt = 0.2; p.hitAt = performance.now() / 1000;
    const now = performance.now() / 1000, l = L();
    if (p.hp > 0 && now - postWarnAt >= 12 && l && dist(l.x, l.z, p.t.x, p.t.z) > 24) { // out of sight of the (now 12+ hex) base
      postWarnAt = now;
      const pct = Math.max(1, Math.round((p.hp / Math.max(1, postMax)) * 100));
      toast(`<b style="color:#ff7a5a">⚠️ COMMAND POST UNDER ATTACK (${pct}%)!</b> · Return to defend or press <b>Y</b>!`, '#ff7a5a');
      sfx.horn?.();
    }
    if (p.hp <= 0) { postBlast(p); C()?.gameOver?.('Your Command Post was destroyed. Everything you built went with it.'); }
  };
  // the host reports the Command Post's health with every snapshot; guests copy it and play the same destruction
  bus.reg('post', () => (E.post?.built ? [Math.round(E.post.hp), postMax, E.post.dead ? 1 : 0] : undefined), ([hp, max, dead]) => {
    const p = E.post; if (!p || !p.built) return; postMax = max; if (hp < p.hp) p.hurt = 0.2; p.hp = hp; if (dead && !p.dead) postBlast(p);
  });
  const structures = () => {
    const p = E.post; if (!p || !p.built || p.dead) return [];
    return [postS ||= { get x() { return E.post.t.x; }, get z() { return E.post.t.z; }, rad: 1.5, get hp() { return E.post.hp; }, get max() { return postMax; }, hit: postHit, name: 'Command Post', post: true }];
  };

  // ---------------------------------------------------------------- Command Post: choose a spot, carry the materials, it builds itself
  // Ghost townhalls are the real model with cloned, see-through lit materials: one follows the cursor while choosing a spot, the other stands
  // on the marked site and visibly fills in from the ground up as materials are delivered.
  const POST_FILE = 'building_townhall_blue.gltf', POST_SC = 1.15, OK_C = new THREE.Color(0x58ff9a), BAD_C = new THREE.Color(0xff5a4a);
  const thMats = (o, f) => { const out = []; o.traverse((x) => { if (x.isMesh || x.isSkinnedMesh) { x.castShadow = false; x.receiveShadow = false; } if (!x.material) return; for (const m of [].concat(x.material)) { m.userData.gb = m.color ? m.color.clone() : null; f(m, x); m.needsUpdate = true; out.push(m); } }); return out; };
  const tintMats = (mats, col, mix) => { for (const m of mats) { if (m.color && m.userData.gb) m.color.copy(m.userData.gb).lerp(col, mix); if (m.emissive) m.emissive.copy(col); } };
  const thGhost = { obj: null, mats: [], p: null, ok: null };
  const loadThGhost = () => thGhost.p ||= inst(POST_FILE).then((o) => {
    cx.patchObj(o); o.scale.setScalar(POST_SC);
    thGhost.mats = thMats(o, (m, x) => { x.renderOrder = 3; m.transparent = true; m.opacity = 0.5; m.depthWrite = false; });
    thGhost.obj = o; return o;
  });
  const tintPlaceGhost = () => {
    const col = E.ghostOk ? 0x58ff9a : 0xff5a4a; E.ghost.children[0].material.color.set(col); E.ghost.userData.f.material.color.set(col);
    if (thGhost.obj && thGhost.ok !== E.ghostOk) { thGhost.ok = E.ghostOk; tintMats(thGhost.mats, E.ghostOk ? OK_C : BAD_C, 0.4); for (const m of thGhost.mats) m.opacity = E.ghostOk ? 0.55 : 0.4; }
    if (thGhost.obj) thGhost.obj.position.y = -POST_SINK - E.ghost.position.y;
  };
  const startPlacing = () => {
    if (E.post) { toast('<b>Command Post</b> already chosen', '#9fd8ff'); return; }
    E.placing = true; E.ghost ||= (() => {
      const pts = Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return V(Math.cos(a) * 1.12, 0.14, Math.sin(a) * 1.15); });
      const o = new THREE.Group(); o.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x58ff9a, toneMapped: false })));
      const f = new THREE.Mesh(new THREE.CircleGeometry(1.1, 6), new THREE.MeshBasicMaterial({ color: 0x58ff9a, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false })); f.rotation.x = -Math.PI / 2; f.rotation.z = Math.PI / 6; f.position.y = 0.13; o.add(f); o.userData.f = f; return o;
    })();
    things.add(E.ghost); { const l = L(), t = tileAt(l.x, l.z); E.ghost.position.set(t.x, t.y, t.z); why = placeWhy(t); E.ghostOk = !why; thGhost.ok = null; tintPlaceGhost(); }
    loadThGhost().then((o) => { if (!E.placing || !E.ghost) return; if (o.parent !== E.ghost) E.ghost.add(o); thGhost.ok = null; tintPlaceGhost(); });
    sfx.ping?.(1); toast('<b>Choose your Command Post spot</b> · click flat ground · right-click or Esc cancels', '#ffd34d');
  };
  const stopPlacing = () => { E.placing = false; if (E.ghost) things.remove(E.ghost); };
  const moveGhost = (e) => {
    if (!E.placing) return; const P = groundHit(e); if (!P) return; const t = tileAt(P.x, P.z);
    why = placeWhy(t); E.ghostOk = !why;
    E.ghost.position.set(t ? t.x : P.x, t ? t.y : 0, t ? t.z : P.z); tintPlaceGhost();
  };
  dom.addEventListener('pointermove', moveGhost);
  // right-click (released without dragging the camera) cancels choosing the spot; the browser menu stays away while choosing
  let rDown = null;
  dom.addEventListener('pointerdown', (e) => { if (e.button === 2) rDown = { x: e.clientX, y: e.clientY, m: 0 }; });
  dom.addEventListener('pointermove', (e) => { if (rDown) rDown.m = Math.max(rDown.m, Math.hypot(e.clientX - rDown.x, e.clientY - rDown.y)); });
  dom.addEventListener('pointerup', (e) => { if (e.button !== 2 || !rDown) return; const d = rDown; rDown = null; if (E.placing && d.m < 6 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) { stopPlacing(); sfx.ping?.(0.6); } });
  dom.addEventListener('contextmenu', (e) => { if (E.placing) e.preventDefault(); });
  // the site ghost: a solid lower part (clipped below the fill line) and a faint blueprint above it, with a glowing line where they meet
  const site = { root: null, p: null, solid: [], blue: [], below: new THREE.Plane(V(0, -1, 0), 0), above: new THREE.Plane(V(0, 1, 0), 0), k: 0, v: 0, y0: 0, y1: 3.6, line: null, t: null };
  const siteFill = () => { const ks = Object.keys(POST_COST); let have = 0, need = 0; for (const k of ks) { have += Math.min(stock[k], POST_COST[k]); need += POST_COST[k]; } return need ? have / need : 1; };
  const mkSiteGhost = (t) => {
    site.p ||= Promise.all([inst(POST_FILE), inst(POST_FILE)]).then(([a, b]) => {
      for (const o of [a, b]) { cx.patchObj(o); o.scale.setScalar(POST_SC); }
      site.solid = thMats(a, (m) => { m.clippingPlanes = [site.below]; if (m.emissive) { m.emissive.set(0xffc860); m.emissiveIntensity = 0.12; } });
      site.blue = thMats(b, (m, x) => { x.renderOrder = 3; m.clippingPlanes = [site.above]; m.transparent = true; m.opacity = 0.3; m.depthWrite = false; });
      tintMats(site.blue, new THREE.Color(0x8fd0ff), 0.55);
      site.line = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.03, 8, 64), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false })); site.line.rotation.x = Math.PI / 2;
      site.root = new THREE.Group(); site.root.add(a, b, site.line);
    });
    site.p.then(() => {
      if (!E.post || E.post.t !== t || E.post.built || building) return;
      site.t = t; site.root.position.set(t.x, -POST_SINK, t.z); things.add(site.root); site.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(site.root.children[0]); site.y0 = box.min.y + POST_SINK * 0.6; site.y1 = box.max.y;
      site.k = siteFill(); site.v = 0;
    });
  };
  const dropSiteGhost = () => { if (site.root) things.remove(site.root); site.t = null; };
  const placePost = async (t, src) => {
    if (src !== 'ev') {
      why = placeWhy(t); if (why) { sfx.thud?.(); toast(`<b>Can't build there</b> · ${why}`, '#ff8a7a'); return true; }
      if (guest()) { stopPlacing(); bus.ask('post', { q: t.q, r: t.r }); sfx.chime?.(); return true; }
    }
    if (E.post) return true;
    stopPlacing(); const me = ++E.job;
    const mine = E.post = { t, built: false, pad: null }; sfx.chime?.(); ring(V(t.x, t.y + 0.1, t.z), { r: 2.2, color: 0xffd34d, life: 0.6, mult: 3 });
    bus.tell('post', { q: t.q, r: t.r }, true, 'post');
    const pad = await prop('building_dirt.gltf'); if (pad) { pad.position.set(t.x, t.y, t.z); if (E.post === mine && !mine.built && !building) { things.add(pad); mine.pad = pad; } }
    const flag = await prop('flag_blue.gltf'); if (flag) { flag.position.set(t.x + 0.7, t.y, t.z - 0.6); flag.scale.setScalar(1.3); if (E.post === mine && !mine.built && !building) { things.add(flag); mine.flag = flag; } }
    chipSite = { el: addChip('ec-site', '', '#9fd8ff', V(t.x, t.y + 3.3, t.z), () => !!E.post && !E.post.built && !building) };
    siteKey = ''; refreshSiteChip(); mkSiteGhost(t);
    if (t.type === 'forest') { // a forest spot has to be cleared before anything can stand there
      if (src) quickClear(t);
      else { toast('Walking over to clear the trees…', '#9fd8ff'); const ok = await walkTo(t); if (me !== E.job || !E.post) return true;
        if (ok || dist(L().x, L().z, t.x, t.z) < 1.8) await clearTrees(t, me); }
    }
    toast('<b>Command Post site marked</b> · carry <b>10 wood</b> and <b>5 stone</b> to it', '#ffd34d');
    return true;
  };
  const clearTrees = async (t, me) => {
    const l = L(); E.anim = 99; l.c.play('Chopping', { fade: 0.1 }); holdTool(l.c, toolFile('wood')); const trees = (t.decor || []).slice();
    for (let k = 1; k <= 4; k++) {
      await new Promise((r) => setTimeout(r, 520)); if (me !== E.job) { E.anim = 0; dropTool(l.c); return; }
      sfx.hammer?.(); const p = V(t.x, 0.5, t.z); debris(p, { n: 10, speed: 4, colors: [0x4f8f3a, 0x6b4a2a], size: 0.12 }); puff(p, { size: 0.9, grow: 1.5, life: 1, color: 0x6e8a55, rise: 0.4 });
      for (const it of trees) setItem(it, 1 - k / 4 * 0.95);
    }
    for (const it of trees) setItem(it, 0.0001); t.type = 'grass'; sfx.thud?.(); resPop(t.x, (t.y || 0) + 1.8, t.z, 0, 'SPACE CLEARED', '#bfe6ff');
    E.anim = 0; l.was = null; dropTool(l.c);
  };
  let building = false;
  const siteReady = () => !!E.post && !E.post.built && KEYS.every((k) => stock[k] >= (POST_COST[k] || 0));
  // Materials arriving never start the build; the player decides when (F at the site, click it, or the banner button).
  let siteKey = '';
  const nextAction = () => {
    if (siteReady()) return E.carry ? 'Deliver it, then press <kbd>F</kbd> to build' : nearPost(2.35) ? 'Ready! Press <kbd>F</kbd> to build' : 'Ready! Walk here &amp; press <kbd>F</kbd>';
    if (E.carry) return 'Carry it here — press <kbd>F</kbd>';
    const k = KEYS.find((q) => POST_COST[q] && stock[q] < POST_COST[q]); if (!k) return '';
    return `${k === 'wood' ? 'Chop' : 'Mine'} ${POST_COST[k] - stock[k]} more ${RES[k].name} nearby`;
  };
  const refreshSiteChip = () => {
    if (!chipSite || !E.post || E.post.built) return;
    const rows = KEYS.filter((k) => POST_COST[k]).map((k) => { const have = Math.min(stock[k], POST_COST[k]), ok = have >= POST_COST[k]; return `<div class="r${ok ? ' ok' : ''}">${iconSvg(k, RES[k].color, 15)}<span>${RES[k].name}</span><b>${have}/${POST_COST[k]}</b><i>${ok ? '✓' : ''}</i></div>`; }).join('');
    const html = `<h5>🏰 Command Post</h5>${rows}<div class="nx">${nextAction()}</div>`;
    if (html === siteKey) return; siteKey = html; chipSite.el.innerHTML = html; chipSite.el.classList.toggle('ready', siteReady());
  };
  const checkSite = () => {
    const p = E.post; if (!p || p.built || building) return;
    const ready = siteReady();
    refreshSiteChip();
    if (ready && !p.told) { p.told = true; sfx.chime?.(); toast('<b>Materials ready</b> · walk to the site and press <b>F</b> (or click it) to build', '#ffd34d'); }
  };
  const buildPost = async (src) => {
    const p = E.post; if (!p || p.built || building) return;
    if (!src) {
      if (!siteReady() || C()?.dead) return;
      if (dist(L().x, L().z, p.t.x, p.t.z) > 2.35) { if (E.carry) { toast('<b>Hands full</b> · deliver or drop the load first', '#ffb83a'); return; } const me = ++E.job; const ok = await walkTo(p.t); if (me !== E.job || (!ok && dist(L().x, L().z, p.t.x, p.t.z) > 2.35)) return; }
      if (guest()) { bus.ask('buildpost'); return; }
    } else if ((src === 'remote' || src === 'ai') && !siteReady()) return;
    building = true; if (src !== 'ev') { for (const k of Object.keys(POST_COST)) stock[k] -= POST_COST[k]; refreshStock(); }
    if (chipSite) chipSite.el.style.display = 'none';
    if (p.pad) things.remove(p.pad); if (p.flag) things.remove(p.flag); dropSiteGhost();
    const l = L(); if (!src) { E.anim = 99; l.c.play('Hammering', { fade: 0.1 }); }
    const raising = raiseDust(p.t, 1.6);
    p.obj = await buildOn(p.t, 'building_townhall_blue.gltf', 5, 'COMMAND POST BUILT'); raising.stop(); p.obj.position.y = -POST_SINK; p.built = true; settleFx(p); p.hp = postMax; building = false; if (!src) { E.anim = 0; l.was = null; }
    bus.tell('postbuilt', {}, true, 'postbuilt');
    toast('<b>Command Post built</b> · deliveries now go into your stockpile, ready for walls and towers', '#7dffa0');
  };

  // ---------------------------------------------------------------- harvesting
  const cancelWork = (msg) => {
    if (!E.work) return; E.work = null; dropTool(L().c); chipWork?.el && (chipWork.el.style.display = 'none'); E.anim = 0; L().was = null; if (msg) toast(msg, '#ff8a7a');
  };
  const harvest = async (e) => {
    const t = e.t, k = e.node.kind, T = TOOL[k]; if (!T) return;
    if (E.carry) { toast('<b>Your hands are full</b> · deliver to the Command Post or drop it (G)', '#ffb83a'); sfx.thud?.(); return; }
    if (e.node.amount <= 0) { toast('That deposit is empty', '#ff8a7a'); return; }
    const me = ++E.job; cancelWork();
    // work from whichever side the hero comes from, stepping round to the nearest open ground if that side is blocked
    const l0 = L(); let ax = l0.x - t.x, az = l0.z - t.z; if (Math.hypot(ax, az) < 0.3) { ax = -Math.sin(l0.ry); az = -Math.cos(l0.ry); }
    const base = Math.atan2(ax, az); let sx = t.x, sz = t.z;
    for (const [r, da] of [0.6, 0.42, 0.25].flatMap((r) => [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1, Math.PI].map((a) => [r, a]))) {
      const x = t.x + Math.sin(base + da) * r, z = t.z + Math.cos(base + da) * r;
      if (roomAt(x, z, t.x, t.z)) { sx = x; sz = z; break; }
    }
    const ok = await walkTo(t); if (me !== E.job) return;
    if (!ok && dist(L().x, L().z, t.x, t.z) > 1.55) return;
    const l = L(); if (C()?.dead) return;
    E.work = { e, k, T, t: 0, got: 0, need: T.time, sx, sz }; E.anim = 99; l.c.play(T.anim, { fade: 0.12 }); l.ry = Math.atan2(t.x - l.x, t.z - l.z); holdTool(l.c, toolFile(k));
    if (!chipWork) { const pos = V(); chipWork = { el: addChip('ec-prog', '<span></span><i></i>', '#ffd34d', pos, () => !!E.work), pos }; }
  };
  // TUNE.gatherMul scales what one harvest yields; the deposit only shrinks by the base amount
  const yieldOf = (base) => (base > 0 ? Math.max(1, Math.round(base * (TUNE.gatherMul || 1))) : 0);
  const finishWork = async () => {
    const { e, k, T } = E.work, l = L(); E.work = null; E.anim = 0; dropTool(l.c); chipWork.el.style.display = 'none';
    const base = Math.min(T.n, e.node.amount), n = Math.round(yieldOf(base) * carryMulFor(C()?.run?.team)); e.node.amount -= base; (k === 'wood' ? sfx.hammer : sfx.clank)?.({ x: e.t.x, z: e.t.z });
    if (guest()) bus.ask('node', { q: e.t.q, r: e.t.r, n: base }); else syncNode(e);
    debris(V(e.t.x, l.c.wrap.position.y + 0.5, e.t.z), { n: 7, speed: 3.6, size: 0.12, colors: HARVEST_COL[k] || HARVEST_COL.stone }); puff(V(e.t.x, l.c.wrap.position.y + 0.3, e.t.z), { size: 0.6, grow: 1.6, life: 0.6, color: harvestDust(k), rise: 0.25, a0: 0.32 });
    if (k === 'gems') { if (guest()) bus.ask('xp', { n: n * 2 }); else C()?.addXp?.(n * 2); resPop(e.t.x, (e.t.y || 0) + 2, e.t.z, n * 2, 'team XP', '#c9a6ff', 'xp'); l.was = null; }
    else { takeLoad(k, n); l.c.play('PickUp', { once: true, fade: 0.05 }); E.anim = 0.6; }
    if (e.node.amount <= 0) { spendVis(e); toast(`<b>${RES[k].name} deposit cleared</b> · ground is now open to build!`, '#7dffa0'); }
  };

  // ---------------------------------------------------------------- input
  const tileClick = (t) => {
    if (E.placing) { placePost(t); return true; }
    if (!t) return false;
    if (E.post && t === E.post.t && !E.carry && siteReady()) { buildPost(); return true; }
    const e = nodeEnt(t);
    if (e && known(e)) { harvest(e); return true; }
    if (E.post && t === E.post.t && E.carry) { ++E.job; walkTo(t).then((ok) => { if (ok || nearPost(2.2)) deposit(); }); return true; }
    const p = piles.find((q) => tileAt(q.x, q.z) === t); if (p && !E.carry) { walkTo(t).then(() => { if (dist(L().x, L().z, p.x, p.z) < 1.5) pickPile(p); }); return true; }
    return false;
  };
  const interact = () => {
    const l = L(); if (C()?.dead) return;
    if (E.carry && nearPost()) { deposit(); return; }
    if (E.carry && nearPost(3.6)) { const me = ++E.job; walkTo(E.post.t).then((ok) => { if (me === E.job && E.carry && (ok || nearPost(2.2))) deposit(); }); return; }
    if (siteReady() && !E.carry && nearPost(2.35)) { buildPost(); return; }
    const p = piles.find((q) => dist(q.x, q.z, l.x, l.z) < 1.5); if (p && !E.carry) { pickPile(p); return; }
    if (E.carry) { toast('<b>Your hands are full</b> · walk to the Command Post' + (E.post ? '' : ' (press B to choose its spot first)'), '#ffb83a'); return; }
    let best = null, bd = 2.25; for (const e of ents()) if (e.kind === 'node' && known(e) && e.node.amount > 0) { const d = dist(e.t.x, e.t.z, l.x, l.z); if (d < bd) { bd = d; best = e; } }
    if (best) harvest(best); else toast('Nothing to harvest here · click a deposit (the icons on the map)', '#9fd8ff');
  };
  window.addEventListener('keydown', (e) => {
    if (!cx.active() || C()?.extracted || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.code === 'KeyF') { interact(); e.preventDefault(); }
    else if (e.code === 'KeyG' && E.carry && !C()?.dead) { dropLoad(L().x, L().z); }
    else if (e.code === 'KeyB' && (E.placing || !E.post)) { E.placing ? stopPlacing() : startPlacing(); }
    else if (e.code === 'Escape' && E.placing) stopPlacing();
  });

  // ---------------------------------------------------------------- every frame
  const goal = () => {
    if (E.carry) return ['#ffb83a', `<span class="ec-cl">${carryLine(E.carry.kind, E.carry.n)}</span>`];
    if (!E.post) return ['#ffd34d', `<b>🏰 Place Command Post</b> <button class="ec-btn" id="ec-b">Place · B</button>`];
    if (siteReady()) return ['#ffd34d', `<b>🏰 Command Post ready!</b> <button class="ec-btn" id="ec-build">Build · F</button>`];
    if (!E.post.built) return ['#9fd8ff', `<b>Stock Command Post</b> ${siteHtml()}`];
    // Once Command Post is built, stay out of the player's way — no ever-present flashing banner!
    return null;
  };
  // a bobbing arrow over the next thing to walk to
  const nextTarget = () => {
    const p = E.post; if (!p || p.built && !E.carry) return null;
    if (E.carry) return { x: p.t.x, z: p.t.z, y: p.t.y + 2.6, label: 'DELIVER HERE', c: '#ffb83a' };
    if (siteReady()) return { x: p.t.x, z: p.t.z, y: p.t.y + 2.6, label: 'BUILD HERE', c: '#ffd34d' };
    const need = KEYS.find((k) => POST_COST[k] && stock[k] < POST_COST[k]); if (!need) return null;
    const l = L(); let best = null, bd = 1e9;
    for (const e of ents()) if (e.kind === 'node' && e.node.kind === need && e.node.amount > 0 && known(e)) { const d = dist(e.t.x, e.t.z, l.x, l.z); if (d < bd) { bd = d; best = e; } }
    return best && { x: best.t.x, z: best.t.z, y: best.t.y + 2.2, label: (need === 'wood' ? 'CHOP' : 'MINE') + ' ' + RES[need].name.toUpperCase(), c: RES[need].color };
  };
  // the one "press F" prompt: whatever F would do right now, floating over the thing it acts on (fx-build may mute it when a building is closer)
  let promptChip = null, promptOn = false, promptMuted = false, promptKey = '', promptCand = null; const promptPos = V();
  const computePrompt = () => {
    const l = L(), p = E.post; if (!l || C()?.dead || E.placing || E.work || building || C()?.extracted) return null;
    const hd = (x, z) => dist(x, z, l.x, l.z);
    if (E.carry) {
      if (p && nearPost(3.6)) return { x: p.t.x, z: p.t.z, y: p.t.y + (p.built ? 3.3 : 1.5), d: 0, pri: true, html: `Deliver ${E.carry.n} ${RES[E.carry.kind].name}`, c: '#ffb83a' };
      return null;
    }
    if (siteReady() && nearPost(2.35)) return { x: p.t.x, z: p.t.z, y: p.t.y + 1.5, d: 0, pri: true, html: 'Build Command Post', c: '#ffd34d' };
    const pl = piles.find((q) => hd(q.x, q.z) < 1.5);
    if (pl) return { x: pl.x, z: pl.z, y: cx.gY(tileAt(pl.x, pl.z), pl.x, pl.z) + 1.3, d: hd(pl.x, pl.z), html: `Pick up ${pl.n} ${RES[pl.kind].name}`, c: RES[pl.kind].color };
    let best = null, bd = 2.25; for (const e of ents()) if (e.kind === 'node' && known(e) && e.node.amount > 0 && TOOL[e.node.kind]) { const d = hd(e.t.x, e.t.z); if (d < bd) { bd = d; best = e; } }
    if (best) { const k = best.node.kind; return { x: best.t.x, z: best.t.z, y: (best.t.y || 0) + 2.55, d: bd, node: best, html: `${k === 'wood' ? 'Chop' : 'Mine'} ${RES[k].name}`, c: RES[k].color }; }
    return null;
  };
  const tickPrompt = () => {
    promptCand = computePrompt(); const pc = promptCand;
    if (pc) {
      if (!promptChip) promptChip = addChip('hi-pr', '', '#ffd34d', promptPos, () => promptOn && !promptMuted && cx.active(), true);
      promptPos.set(pc.x, pc.y, pc.z); const key = pc.html + pc.c;
      if (key !== promptKey) { promptKey = key; promptChip.style.setProperty('--c', pc.c); promptChip.innerHTML = `<span class="hi-kc">F</span>${pc.html}`; }
    }
    promptOn = !!pc;
  };
  let goalKey = '';
  const lt = new THREE.Vector3();
  onTick((dt) => {
    syncStock();
    if (itemAnims.length) stepItems(Math.min(dt, 0.05));
    if (!cx.active()) return;
    const l = L(), c = C();
    if (E.anim > 0 && E.anim < 50) { E.anim -= dt; if (E.anim <= 0) { E.anim = 0; l.was = null; } }
    // harvesting
    if (E.work) {
      const W_ = E.work;
      if (keysDown() || c?.dead) cancelWork();
      else if (c && c.hero.hitT > 0.1 && c.on) cancelWork('<b>Interrupted!</b> · you were hit while harvesting');
      else {
        W_.t += dt; const f = Math.min(1, W_.t / W_.need), k = Math.min(1, dt * 7); l.x += (W_.sx - l.x) * k; l.z += (W_.sz - l.z) * k; l.ry = Math.atan2(W_.e.t.x - l.x, W_.e.t.z - l.z);
        if (W_.k !== 'gems') { // one "+1" per swing so the load visibly builds up
          const n = yieldOf(Math.min(W_.T.n, W_.e.node.amount)), want = f >= 1 ? n : Math.floor(f * n);
          while (W_.got < want) { W_.got++; resPop(l.x, l.c.wrap.position.y + 1.9, l.z, 1, RES[W_.k].name, RES[W_.k].color, 'h:' + W_.k); (W_.k === 'wood' ? sfx.hammer : sfx.clank)?.({ x: l.x, z: l.z }); swingFx(W_); }
        } else if ((W_.gt = (W_.gt || 0) + dt) >= 0.55) { W_.gt = 0; swingFx(W_); }
        const danger = c?.on && c.mobs().some((m) => m.state !== 'dead' && m.vis && dist(m.x, m.z, l.x, l.z) < 5);
        if (chipWork) { chipWork.pos.set(l.x, l.c.wrap.position.y + 1.7, l.z); chipWork.el.classList.toggle('bad', !!danger); chipWork.el.style.setProperty('--p', f * 100 + '%'); chipWork.el.querySelector('span').textContent = danger ? 'Enemies close!' : W_.T.verb + '…'; }
        if (Math.random() < dt * 1.2) { const p = e0(W_); puff(V(p.x, l.c.wrap.position.y + 0.2, p.z), { size: 0.35, grow: 1.4, life: 0.45, color: harvestDust(W_.k), rise: 0.2, a0: 0.28 }); }
        if (f >= 1) finishWork();
      }
    }
    // carried load rides in front of the hero
    if (chipCarry) chipCarry.pos.set(l.x, l.c.wrap.position.y + 1.7, l.z);
    if (E.carry && nearPost() && !building && !(c?.dead)) deposit();
    // goal banner (only shown during Command Post setup or while carrying — hidden cleanly once Post is built!)
    const g0 = goal();
    if (!g0 && !E.placing) {
      goalEl.style.display = 'none';
      goalKey = '';
    } else {
      goalEl.style.display = '';
      const [col, html] = g0 || ['#ffd34d', ''], key = col + html + (E.placing ? why : '');
      if (key !== goalKey) {
        goalKey = key; goalEl.style.setProperty('--c', col); goalEl.innerHTML = E.placing ? `<b>Place Command Post</b> ${why ? `<span style="color:#ff8a7a">${why}</span>` : 'Click flat ground · Esc'}` : html;
        const b = goalEl.querySelector('#ec-b'); if (b) b.onclick = (ev) => { ev.stopPropagation(); startPlacing(); };
        const bb = goalEl.querySelector('#ec-build'); if (bb) bb.onclick = (ev) => { ev.stopPropagation(); buildPost(); };
      }
    }
    tickPrompt();
    const nt0 = E.placing || building ? null : nextTarget();
    // the F prompt already sits over the node (or the post) the arrow would point at, so the arrow steps aside
    const nt = nt0 && promptCand && !promptMuted && dist(nt0.x, nt0.z, promptCand.x, promptCand.z) < 0.5 ? null : nt0;
    if (nt) {
      if (!chipArrow) { const pos = V(); chipArrow = { el: addChip('ec-arrow', '', '#fff', pos, () => !!arrowOn && cx.active(), true), pos }; }
      chipArrow.pos.set(nt.x, nt.y, nt.z); chipArrow.el.style.setProperty('--c', nt.c); if (arrowKey !== nt.label) { arrowKey = nt.label; chipArrow.el.innerHTML = `<small>${nt.label}</small>▼`; }
    }
    arrowOn = !!nt;
    // ghost townhalls: the cursor ghost breathes; the site ghost rises on a soft spring as materials land
    const now = performance.now() / 1000;
    if (E.placing && thGhost.obj) { const br = (E.ghostOk ? 0.32 : 0.45) + Math.sin(now * 2.6) * 0.18; for (const m of thGhost.mats) if (m.emissive) m.emissiveIntensity = br; }
    if (site.t && site.root?.parent && E.post && !E.post.built) {
      const tgt = siteFill(), ready = siteReady(), d = Math.min(dt, 0.05);
      site.v += ((tgt - site.k) * 38 - site.v * 6.5) * d; site.k += site.v * d;
      const k = Math.max(0, Math.min(1.02, site.k)), y = site.y0 + (site.y1 - site.y0) * k;
      site.below.constant = y; site.above.constant = -y;
      site.line.position.y = y - site.root.position.y; site.line.visible = k > 0.01 && k < 0.99; site.line.material.opacity = 0.65 + Math.sin(now * 5) * 0.25;
      const br = ready ? 0.55 + Math.sin(now * 3) * 0.3 : 0.28 + Math.sin(now * 2.2) * 0.14;
      for (const m of site.blue) { if (m.emissive) { m.emissive.set(ready ? 0xffd34d : 0x5fb4ff); m.emissiveIntensity = br; } }
      for (const m of site.solid) if (m.emissive) m.emissiveIntensity = ready ? 0.18 + Math.sin(now * 3) * 0.12 : 0.1;
      refreshSiteChip();
    }
    // Command Post health bar, shown once it has taken damage
    const P = E.post, hurtNow = !!(P && P.built && !P.dead && P.hp < postMax);
    if (hurtNow) {
      if (!chipHp) { const pos = V(); chipHp = { el: addChip('ec-hp', '<span></span><i></i>', '#ff6a5a', pos, () => hpShow && cx.active(), true), pos }; }
      chipHp.pos.set(P.t.x, P.t.y + 2.4, P.t.z); const pc = P.hp / postMax * 100; chipHp.el.style.setProperty('--p', pc + '%'); chipHp.el.querySelector('span').textContent = `Command Post ${Math.ceil(P.hp)}`; chipHp.el.classList.toggle('bad', pc < 35);
    }
    hpShow = hurtNow; if (P && P.hurt > 0) P.hurt -= dt;
    // calm self-repair (host/solo only; guests copy hp from the snapshot): 0.5%/s once nothing has hit it for 10 s, same as the server
    if (hurtNow && !guest() && C()?.run?.on) P.hp = Math.min(postMax, P.hp + postMax * postRegenPct(performance.now() / 1000 - (P.hitAt || 0), !!C()?.waveInfo?.()?.buildWindow) * dt);
    // the destroyed Command Post is torn apart by a chain of explosions, then goes up in one last blast and leaves smoking rubble
    if (P && P.dead && P.obj && P.fall < 4.4) {
      P.fall += dt; const k = Math.min(1, P.fall / 3.2), o = P.obj, sh = k * 0.05;
      if (!P.blown) {
        o.position.set(P.t.x + rand(-sh, sh), -POST_SINK + rand(0, sh), P.t.z + rand(-sh, sh)); o.rotation.z = Math.sin(P.fall * 30) * 0.015 * k + k * 0.05; o.rotation.x = Math.sin(P.fall * 23) * 0.01 * k;
        if ((P.fx -= dt) <= 0) {
          P.fx = 0.42 - 0.2 * k; const a = rand(0, 6.283), r = rand(0, 1.7), v = V(P.t.x + Math.cos(a) * r, P.t.y + rand(0.3, 3.2), P.t.z + Math.sin(a) * r);
          explosion(v, rand(0.22, 0.36), { color: Math.random() < 0.35 ? 0xff5a2a : 0xff9a3a, dirt: false });
          sparks(v, { n: 8, speed: 8, color: 0xffb050, mult: 4.5, life: 0.9, streak: 0.05, bounce: 0.4 }); sfx.boom?.(0.25 + 0.3 * k);
        }
        if (Math.random() < dt * 8) puff(V(P.t.x + rand(-1.3, 1.3), P.t.y + rand(1.5, 3.2), P.t.z + rand(-1.3, 1.3)), { size: rand(0.5, 0.9), grow: 1.6, life: 0.7, color: 0xff7a2a, fire: true, mult: 1.8, rise: 2, a0: 0.8 });
        if (Math.random() < dt * 10) puff(V(P.t.x + rand(-1.3, 1.3), P.t.y + rand(1.2, 3), P.t.z + rand(-1.3, 1.3)), { size: rand(0.8, 1.3), grow: 2.2, life: 1.6, color: 0x2e2924, rise: 1.4, a0: 0.5 });
        if (P.fall >= 3.1) {
          P.blown = true; const c = V(P.t.x, P.t.y + 1.2, P.t.z);
          explosion(c, 1.05, { color: 0xff7a2a }); flash(c, { color: 0xffb070, k: 10, life: 0.45, dist: 12 }); ring(V(P.t.x, P.t.y + 0.1, P.t.z), { r: 9, color: 0xd8b890, life: 1.1, mult: 1.8 }); collapseDust(P.t);
          P.rubble = shatter(o, { origin: V(P.t.x, P.t.y + 0.8, P.t.z), speed: 11, groundY: P.t.y, life: 30 }); sparks(c, { n: 24, speed: 12, color: 0xffb050, mult: 4, life: 1.4, streak: 0.05, bounce: 0.4 }); shake(0.9); sfx.boom?.(1);
        }
      } else if ((P.fx -= dt) <= 0) {
        P.fx = 0.1; const a = rand(0, 6.283), r = rand(0, 1.6);
        puff(V(P.t.x + Math.cos(a) * r, P.t.y + 0.3, P.t.z + Math.sin(a) * r), { size: rand(0.9, 1.5), grow: 2, life: 1.6, color: Math.random() < 0.3 ? 0xff7a2a : 0x2e2924, fire: Math.random() < 0.3, rise: 1.2, a0: 0.55 });
      }
    }
  });
  const e0 = (w) => ({ x: w.e.t.x + rand(-0.4, 0.4), z: w.e.t.z + rand(-0.4, 0.4) });

  const reset = () => {
    E.work = null; try { dropTool(L().c); } catch (e) { /* no hero yet */ } E.post?.rubble?.stop(); if (E.placing) stopPlacing(); dropSiteGhost(); promptOn = false; arrowOn = false; hpShow = false; siteKey = ''; E.carry = null; E.post = null; E.placing = false; E.anim = 0; ++E.job; building = false; if (carryO) { releaseLoad(carryO); carryO.parent?.remove(carryO); } carryO = null; piles.length = 0; chipWork = chipCarry = chipSite = null; goalKey = '';
    for (const k of KEYS) stock[k] = 0; seen.clear(); postMax = POST_HP; lastSig = ''; refreshStock(); setSlow(1);
  };
  refreshStock();
  return {
    carrying: () => !!E.carry, working: () => !!E.work || E.anim > 0, holding: () => !!E.carry,
    canPay: (c) => Object.keys(c).every((k) => stock[k] >= c[k]),
    pay: (c, sign = -1) => { if (guest()) { bus.ask('pay', { c, sign }); return; } for (const k of Object.keys(c)) { stock[k] = Math.max(0, stock[k] + sign * c[k]); seen.add(k); } refreshStock(); checkSite(); },
    animate: (name, sec) => { if (E.work || E.carry) return; const l = L(); if (E.anim <= 0) { l.c.play(name, { fade: 0.1 }); } E.anim = sec; },
    upgradePost: (hp, tier = null) => {
      postMax += hp;
      if (E.post) {
        E.post.hp = postMax;
        // Only evolve the 3D Castle visual when an explicit higher Command Post Tier (2 Keep / 3 Citadel) is granted
        if (tier != null && tier > (E.post.tier || 1)) {
          E.post.tier = tier;
          const file = tier >= 3 ? 'building_castle_yellow.gltf' : 'building_castle_blue.gltf';
          (async () => {
            try {
              const next = await inst(file);
              if (!E.post || E.post.dead) return;
              cx.patchObj(next);
              const t = E.post.t;
              next.position.set(t.x, -POST_SINK, t.z);
              next.scale.setScalar(tier >= 3 ? 1.12 : 1.05);
              if (E.post.obj) things.remove(E.post.obj);
              things.add(next);
              E.post.obj = next;
              // Tier 3 Grand Citadel gets an unmistakable hovering golden arcane crown crystal!
              if (tier >= 3) {
                const crown = new THREE.Mesh(
                  new THREE.OctahedronGeometry(0.45, 0),
                  new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xffb830, emissiveIntensity: 0.9, flatShading: true })
                );
                crown.position.set(0, 4.9, 0);
                next.add(crown);
                E.post.crown = crown;
              }
              ring(V(t.x, t.y + 0.15, t.z), { r: tier >= 3 ? 8.5 : 6.5, color: tier >= 3 ? 0xffd34d : 0x7fd8ff, life: 1.0, mult: 3.5 });
              sparks(V(t.x, t.y + 2.6, t.z), { n: tier >= 3 ? 65 : 40, speed: 8, color: tier >= 3 ? 0xffe48a : 0x9fd8ff, mult: 7, life: 1.1 });
            } catch {}
          })();
        }
      }
    },
    get postMax() { return postMax; },
    tileClick, reset, stock, dropOnDeath: (x, z) => { cancelWork(); dropLoad(x, z, true); },
    get post() { return E.post; }, structures, startPlacing, placePost, buildPost, placeWhy, siteReady, give: (n = 20) => { for (const k of KEYS) { stock[k] += n; seen.add(k); } refreshStock(); checkSite(); },
    mini: (c, mx, my) => { const p = E.post; if (!p) return; c.fillStyle = p.built ? '#58b4ff' : '#ffd34d'; c.strokeStyle = '#0b1220'; c.lineWidth = 3; c.beginPath(); c.rect(mx(p.t.x) - 10, my(p.t.z) - 10, 20, 20); c.fill(); c.stroke(); },
    get state() { return { carry: E.carry, work: !!E.work, post: E.post && { built: E.post.built }, stock: { ...stock }, piles: piles.length, placing: E.placing }; },
    dropLoad: () => dropLoad(L().x, L().z), harvest, interact,
    // bot loads dropped in a fight stay on the ground as a pile (anyone can pick it up) instead of vanishing back into the node
    dropPile: (kind, n, x, z) => {
      if (!(n > 0) || !RES[kind]) return null; const p = { kind, n, o: null, x, z, bot: true }; piles.push(p);
      prop(TOOL[kind]?.prop).then((o) => { if (!o) return; if (!piles.includes(p)) return; const t = tileAt(x, z); o.scale.setScalar(TOOL[kind].sc * 0.8); o.position.set(x, cx.gY(t, x, z), z); o.rotation.y = rand(0, 6.28); things.add(o); p.o = o; });
      return p;
    },
    piles: () => piles,
    takePile: (p) => { const i = piles.indexOf(p); if (i < 0) return null; piles.splice(i, 1); if (p.o) things.remove(p.o); return { kind: p.kind, n: p.n }; },
    // the F prompt: fx-build compares it with its building pill and mutes one so only one prompt shows
    prompt: () => (promptOn ? promptCand : null), mutePrompt: (v) => { promptMuted = !!v; },
    // helper bots: nodes they may work, and taking a load out of one (shrinks the deposit the same way the hero does)
    nodes: () => ents().filter((e) => e.kind === 'node' && e.node.kind !== 'gems' && TOOL[e.node.kind] && e.node.amount > 0 && known(e)),
    take: (e, want) => { const n = Math.min(want, e.node.amount); e.node.amount -= n; if (e.node.amount <= 0 && !e.node.spent) spendVis(e); syncNode(e); return n; },
    devHarvest: (kind) => { const l = L(); let best = null, bd = 1e9; for (const e of ents()) if (e.kind === 'node' && e.node.kind === kind && e.node.amount > 0) { const d = dist(e.t.x, e.t.z, l.x, l.z); if (d < bd) { bd = d; best = e; } } if (best) harvest(best); return best ? bd : null; },
  };
};
