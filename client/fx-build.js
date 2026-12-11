// Stage B: walls and towers. A built Command Post unlocks the build palette (B). Placing a piece pays for it and drops a construction site;
// it only rises while a builder (your hero, later bots) stands close. Finished pieces are structures mobs can attack, and towers fight on their own.
// Every change to the shared world goes through emit() so the multiplayer layer can replay it on other machines.
import { THREE, V, rand, inst, onTick, spawn, after, sparks, debris, puff, ring, popText, sfx, explosion, flash, shake, scorch, star, trail, coldMist, iceSpikes, lightning } from './fx-core.js';
import { RES, hexDist, isWalkable, DIRS } from '../sim/world-gen.js';
import { bus } from './fx-bus.js';
import { createCastleBatcher } from './fx-castle-batch.js';
import { createModelPool } from './fx-gpu-fx.js';
import { POST_TIERS, TOWER_TIER, canBuildType, maxTowerLvlForPost, postTierOf } from '../sim/progression.js';

export const TYPES = {
  wall:      { name: 'Wall',           icon: '🧱', tier: 1, cost: { wood: 1, stone: 2 },                  hp: 520, need: 1.0, rad: 1.0, h: 1.5, tip: 'Tier 1 · Maze wall. Mobs walk around open paths and only chew walls if sealed off.' },
  arrow:     { name: 'Arrow Tower',    icon: '🏹', tier: 1, cost: { wood: 6, stone: 4 },                  hp: 380, need: 4.0, rad: 1.0, h: 3.2, file: 'building_tower_A_blue.gltf',        sc: 1.15, range: 9.5,  dmg: 15, rate: 1.05, tip: 'Tier 1 · Fast steady shots at incoming mobs.' },
  frost:     { name: 'Frost Tower',    icon: '❄️', tier: 2, cost: { stone: 8, copper: 3 },                hp: 400, need: 4.5, rad: 1.0, h: 3.4, file: 'building_tower_B_blue.gltf',        sc: 1.1,  range: 8.0,  dmg: 5,  rate: 0.75, tip: 'Tier 2 Keep · Chills crowds to half speed so towers shred them.' },
  cannon:    { name: 'Cannon',         icon: '💣', tier: 2, cost: { stone: 8, iron: 3 },                  hp: 440, need: 5.0, rad: 1.0, h: 3.0, file: 'building_tower_cannon_blue.gltf',   sc: 1.15, range: 10.5, dmg: 44, rate: 0.46, tip: 'Tier 2 Keep · Heavy splash shells that blast clustered waves.' },
  spire:     { name: 'Arcane Spire',   icon: '⚡', tier: 3, cost: { copper: 6, silver: 4, gold: 2 },      hp: 480, need: 5.5, rad: 1.0, h: 3.6, file: 'building_tower_B_yellow.gltf',      sc: 1.18, range: 11.5, dmg: 50, rate: 0.88, tip: 'Tier 3 Citadel · 6-target Chain Lightning that melts armored elites.' },
  sanctuary: { name: 'Sanctuary',      icon: '✨', tier: 3, cost: { stone: 12, silver: 4, gold: 2 },      hp: 560, need: 5.5, rad: 1.0, h: 2.8, file: 'building_shrine_yellow.gltf',       sc: 1.12, range: 9.0,  dmg: 0,  rate: 0.5,  tip: 'Tier 3 Citadel · Heals nearby heroes & repairs walls/towers within 9u.' },
  mortar:    { name: 'Siege Catapult', icon: '☄️', tier: 3, cost: { stone: 14, iron: 6, gold: 3 },        hp: 500, need: 6.0, rad: 1.0, h: 3.2, file: 'building_tower_catapult_yellow.gltf', sc: 1.15, range: 13.5, dmg: 82, rate: 0.30, tip: 'Tier 3 Citadel · Long-range flaming cluster boulders for choke points.' },
};
const ORDER = ['wall', 'arrow', 'frost', 'cannon', 'spire', 'sanctuary', 'mortar'];
const POST_UP = [null, POST_TIERS[2], POST_TIERS[3]];
const BUILD_R = 8, LVL_HP = [1, 1.65, 2.5], LVL_DMG = [1, 1.55, 2.35];

export const initBuild = (cx) => {
  const { things, toast, addChip, tileAt, groundHit, dom, getLeader, getW, setItem, evict, patchObj, gY, iconSvg, css, ui, combat, econ, active, keysDown } = cx;
  const C = () => combat(), EC = () => econ();
  const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
  const B = { open: false, sel: 'wall', list: [], next: 1, tile: null, why: '', msgT: 0 };
  const byTile = new Map(), rubble = new Map(), workers = [], listeners = [];
  const emit = (type, d) => { for (const f of listeners) f(type, d); bus.tell('b', { type, d }, type !== 'repair', type === 'upgrade' || type === 'postlvl' ? `${type}:${d.id ?? ''}` : null); };
  const guest = () => bus.online && !bus.host;
  const byId = (id) => B.list.find((S) => S.id === id);
  const tileQR = (d) => getW().map.get(d.q + ',' + d.r);
  const hitMob = (m, d, o) => { if (!guest()) C()?.towerHit(m, d, o); };

  css.textContent += `
  .bd-pal{width:292px;padding:9px;display:none;flex-direction:column;gap:5px;color:#eaf2ff}
  .bd-pal h4{margin:0 2px 2px;font:900 11.5px system-ui,sans-serif;letter-spacing:.06em;color:#ffd34d;display:flex;justify-content:space-between;align-items:center}.bd-pal h4 span{opacity:.65;font-weight:700;cursor:pointer}
  .bd-upbox{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;border-radius:10px;background:linear-gradient(135deg,rgba(255,211,77,.16),rgba(255,160,50,.08));border:1.5px solid rgba(255,211,77,.55);cursor:pointer;font:700 11px system-ui;color:#fff}
  .bd-upbox:hover{background:linear-gradient(135deg,rgba(255,211,77,.25),rgba(255,160,50,.14))}.bd-upbox.no{opacity:.55;border-color:rgba(255,255,255,.18)}
  .bd-upbox b{display:block;font:900 12px system-ui;color:#ffd34d}.bd-upbox small{display:block;font:600 10px system-ui;color:#cfe0ff;margin-top:1px}
  .bd-quick{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;border-radius:9px;background:rgba(125,255,160,.08);border:1px solid rgba(125,255,160,.3);font:700 10.5px system-ui;color:#cfe0ff}
  .bd-quick button{padding:4px 9px;border-radius:7px;border:0;background:#7dffa0;color:#081610;font:900 10.5px system-ui;cursor:pointer;white-space:nowrap}
  .bd-quick button[disabled]{opacity:.35;cursor:default}
  .bd-card{display:grid;grid-template-columns:28px 1fr;gap:1px 8px;align-items:center;padding:5.5px 8px;border-radius:9px;background:rgba(255,255,255,.055);border:1.5px solid transparent;cursor:pointer;font:600 11.5px system-ui,sans-serif}
  .bd-card.sel{border-color:#ffd34d;background:rgba(255,211,77,.14)}.bd-card.no{opacity:.52}.bd-card:hover{background:rgba(255,255,255,.11)}
  .bd-card .ic{grid-row:1/3;font-size:20px;text-align:center;position:relative}.bd-card .ic u{position:absolute;left:-4px;top:-6px;font:800 8.5px ui-monospace,monospace;text-decoration:none;background:#ffd34d;color:#241a00;border-radius:4px;padding:0 4px}
  .bd-card b{font-size:12.5px;color:#fff}.bd-cost{display:flex;gap:7px;flex-wrap:wrap;font:700 10.5px system-ui,sans-serif}.bd-cost .lack{color:#ff8a7a}
  .bd-msg{font:600 10.5px/1.35 system-ui,sans-serif;color:#b8c7e4;padding:3px 4px 1px;min-height:26px}.bd-msg.bad{color:#ff9a8a}
  .bd-tab{background:rgba(12,18,30,.9);border:1px solid #ffd34d;color:#ffd34d;cursor:pointer;display:none}
  .bd-bar{transform:translate(-50%,-100%);width:44px;background:rgba(8,12,20,.8);border:1px solid #ff6a5a;border-radius:5px;padding:2px;font:700 10px system-ui,sans-serif;text-align:center;white-space:nowrap}
  .bd-bar span{display:none}.bd-bar.site span{display:block;margin-bottom:2px}
  .bd-bar i{display:block;height:4px;border-radius:3px;background:#7dffa0;width:var(--p,100%)}.bd-bar.low i{background:#ff5a4a}.bd-bar.site{border-color:#ffd34d;width:96px;padding:2px 4px 3px}.bd-bar.site i{background:#ffd34d}
  .bd-ctx{transform:translate(-50%,-100%);display:flex;align-items:center;gap:7px;background:rgba(12,18,30,.9);border:1px solid #9fd8ff;border-radius:999px;padding:2px 9px;font:700 10px system-ui,sans-serif;white-space:nowrap}
  .bd-ctx em{font-style:normal;opacity:.7;font-weight:600}.bd-ctx .a{display:inline-flex;align-items:center;gap:2px}.bd-ctx .a i{width:7px;height:7px;border-radius:50%;display:inline-block;margin-right:2px}
  .bd-ctx kbd{background:#ffd34d;color:#241a00;border-radius:4px;padding:0 4px;font:800 9px system-ui,sans-serif;margin-right:2px}.bd-ctx .no{opacity:.45}`;
  const pal = document.createElement('div'); pal.className = 'wx hi-drawer bd-pal'; ui.appendChild(pal);
  const tab = document.createElement('div'); tab.className = 'wx bd-tab'; tab.title = 'Build & Upgrade Base (B) — place walls/towers, upgrade Command Post & buildings'; tab.innerHTML = '<span class="dk-i">🔨</span><span class="dk-k">B</span>'; (cx.tray || ui).appendChild(tab);
  tab.onclick = (e) => { e.stopPropagation(); setOpen(!B.open); };

  // ---------------------------------------------------------------- shared helpers
  const post = () => EC()?.post;
  const unlocked = () => !!post()?.built && !post().dead;
  const lvlPost = { v: 1 };
  const buildR = () => BUILD_R + (lvlPost.v - 1) * 3;
  const nbrs = (t) => DIRS.map(([a, b]) => getW().map.get((t.q + a) + ',' + (t.r + b))).filter(Boolean);
  const hexW = () => { const p = post(); const n = p && getW().map.get((p.t.q + 1) + ',' + p.t.r); return n ? dist(n.x, n.z, p.t.x, p.t.z) : 1.94; };
  const costHtml = (c) => Object.keys(c).map((k) => `<span class="${EC().canPay({ [k]: c[k] }) ? '' : 'lack'}">${iconSvg(k, RES[k].color, 12)}${c[k]}</span>`).join('');
  const RES_WHERE = {
    wood: 'Chop green forest trees nearby (click or press F)',
    stone: 'Mine grey stone boulders nearby (click or press F)',
    copper: 'Mine 🟠 Copper veins just outside camp or open Chests',
    iron: 'Mine ⚙️ Iron veins in mid-ring hills or clear Guard Camps',
    silver: 'Mine 🪙 Silver in outer highlands or slay a Mini-Boss',
    gold: 'Mine 👑 Gold near outer portals or slay Mini-Bosses / Bosses',
  };
  const costNeedHtml = (c) => Object.keys(c).map((k) => {
    const have = EC().stock[k] || 0, need = c[k], ok = have >= need;
    return `<span class="${ok ? '' : 'lack'}" title="${RES[k].name}: ${have} / ${need}">${iconSvg(k, RES[k].color, 12)}${have}/${need} ${RES[k].name}</span>`;
  }).join('');
  const missingTip = (c) => {
    const miss = Object.keys(c).find((k) => (EC().stock[k] || 0) < c[k]);
    return miss ? `🔍 Missing ${RES[miss].name}: ${RES_WHERE[miss]}` : '✅ Ready to upgrade — click now!';
  };
  const costText = (c) => Object.keys(c).map((k) => {
    const have = EC().stock[k] || 0, need = c[k], col = have >= need ? '#7dffa0' : '#ff8a7a';
    return `<span style="color:${col}">${iconSvg(k, RES[k].color, 11)}${have}/${need} ${RES[k].name}</span>`;
  }).join(' · ');
  const lack = (c) => Object.keys(c).filter((k) => !EC().canPay({ [k]: c[k] })).map((k) => `${c[k] - EC().stock[k]} more ${RES[k].name.toLowerCase()}`).join(' and ');
  const cloneMats = (o) => o.traverse((x) => { if (x.material) x.material = Array.isArray(x.material) ? x.material.map((m) => m.clone()) : x.material.clone(); });
  const prep = async (file, own) => { const o = await inst(file); if (own) cloneMats(o); patchObj(o); return o; };
  const castleBatch = createCastleBatcher(things, cx.applyFog);
  let arrowPool = null, ballPool = null, rockPool = null, activeTrails = 0;
  const turretNameOf = (type, def) => def.turret || (type === 'cannon' ? 'cannon_turret_blue' : null);
  const warm = (async () => {
    const [arrT, ballT, rockT] = await Promise.all([inst('arrow_bow.gltf'), inst('projectile_cannonball.gltf'), inst('projectile_catapult.gltf')]);
    arrowPool = createModelPool(things, arrT, 420, { baseScale: 0.6, applyFog: cx.applyFog });
    ballPool = createModelPool(things, ballT, 200, { baseScale: 1.3, applyFog: cx.applyFog });
    rockPool = createModelPool(things, rockT, 120, { baseScale: 1.45, applyFog: cx.applyFog });
    await Promise.all([
      castleBatch.ensure('wall_straight.gltf', { cap: 400 }),
      castleBatch.ensure('building_tower_base_blue.gltf', { cap: 260 }),
      ...Object.entries(TYPES).filter(([, d]) => d.file).map(([k, d]) => castleBatch.ensure(d.file, { cap: 200, turretName: turretNameOf(k, d) })),
    ]);
  })();

  // ---------------------------------------------------------------- can I build here?
  const why = (t, type) => {
    const p = post(); if (!unlocked()) return 'Build your Command Post first';
    if (!canBuildType(type, lvlPost.v)) {
      const req = TOWER_TIER[type] || 1;
      return `Requires Command Post Tier ${req} (${postTierOf(req).name})`;
    }
    if (!t) return 'Point at the ground';
    if (t.solid) return 'Something is built here';
    if (!isWalkable(t) || t.type === 'bridge') return 'Needs dry, flat ground';
    if (nbrs(t).some((n) => n.type === 'bridge')) return 'Leave bridge approaches clear (no building next to bridges)';
    if (t.ramp || (t.type !== 'grass' && t.type !== 'forest' && t.type !== 'hill')) return 'Needs flat grass, forest or raised ground (not a ramp)';
    if ((t.node && !t.node.spent && t.node.amount > 0) || t.portal || t.camp || t.poi || t.scenery || t.boss || t.mini) return 'Something is already here';
    if (!getW().flood.dist.has(t.q + ',' + t.r)) return 'Your team cannot reach this spot';
    if (hexDist(p.t.q, p.t.r, t.q, t.r) > buildR()) return `Too far from your Command Post (${buildR()} hexes max)`;
    if (cx.getEnts().some((e) => e.kind === 'portal' && hexDist(e.t.q, e.t.r, t.q, t.r) < 3)) return 'Too close to a spawn portal';
    const def = TYPES[type]; if (!EC().canPay(def.cost)) return `Need ${lack(def.cost)}`;
    return '';
  };

  // ---------------------------------------------------------------- building a site
  const mkSite = (t, type, id, instant = false) => {
    const def = TYPES[type];
    if (rubble.has(t)) clearRubble(t);
    if (t.type === 'forest' || (t.node && (t.node.spent || t.node.amount <= 0))) {
      for (const it of t.decor || []) setItem(it, 0.0001);
      if (t.type === 'forest') t.type = 'grass';
      debris(V(t.x, 0.5, t.z), { n: 10, speed: 4, colors: [0x4f8f3a, 0x6b4a2a], size: 0.12 });
    }
    const S = { id, type, def, t, x: t.x, z: t.z, rad: def.rad, hp: 0, max: def.hp, built: false, dead: false, prog: 0, vp: 0, level: 1, ready: false, cd: rand(0, 0.6), name: def.name, segs: [], hurt: 0, fixCd: 0, work: 0 };
    S.hit = (d) => hitS(S, d);
    t.solid = true; byTile.set(t, S); B.list.push(S); evict(t); C()?.refreshFlow?.();
    if (!instant) { sfx.thud?.({ x: t.x, z: t.z }); ring(V(t.x, t.y + 0.1, t.z), { r: 1.8, color: 0xffd34d, life: 0.5, mult: 3 }); mkVisual(S); }
    return S;
  };
  // src: nothing = this player's own click, 'remote' = the host carrying out another player's request
  const place = (t, type, src) => {
    const w = why(t, type); if (w) { if (!src) { sfx.thud?.(); setMsg(w, true, true); } return false; }
    if (guest() && !src) { bus.ask('b:place', { q: t.q, r: t.r, type }); sfx.ping?.(1); return true; }
    EC().pay(TYPES[type].cost);
    const S = mkSite(t, type, B.next++);
    emit('site', { id: S.id, type, q: t.q, r: t.r }); return true;
  };
  const clipSet = (o, pl) => o.traverse((x) => { if (x.material) for (const k of [].concat(x.material)) { k.clippingPlanes = pl ? [pl] : null; k.needsUpdate = true; } });
  // Outward castle wall orientation: perpendicular to the ray from the Command Post so battlements face OUT toward enemies
  const outwardAngle = (t) => {
    const p = post(); if (!p) return 0;
    const dx = t.x - p.t.x, dz = t.z - p.t.z;
    return -Math.atan2(dz, dx) + Math.PI / 2;
  };
  const wallGroup = (S) => {
    if (!S || S.type !== 'wall') return [S];
    const seen = new Set([S]), q = [S];
    for (let i = 0; i < q.length; i++) {
      for (const n of nbrs(q[i].t)) {
        const N = byTile.get(n);
        if (N && N.built && !N.dead && N.type === 'wall' && !seen.has(N)) { seen.add(N); q.push(N); }
      }
    }
    return q;
  };
  const ensurePillar = (S) => {
    if (S.pillar || S.pillarPending) return;
    S.pillarPending = true;
    castleBatch.add('building_tower_base_blue.gltf', S.x, S.t.y, S.z, outwardAngle(S.t), 0.56, 0.86, 0.56, { cap: 260 }).then((h) => {
      if (S.removed || S.dead) { h?.remove(); return; }
      S.pillar = h;
    });
  };
  const mkVisual = async (S) => {
    const { t, def } = S; await warm;
    const o = await prep(def.file || 'wall_straight.gltf', true), sc = await prep('building_scaffolding.gltf', true);
    if (S.removed) return;
    if (S.type === 'wall') { o.scale.set(0.95, 1.3, 1.19); o.rotation.y = outwardAngle(t); } else o.scale.setScalar(def.sc);
    o.position.set(t.x, t.y, t.z); sc.position.set(t.x, t.y, t.z); sc.scale.set(1, def.h / 3.2 + 0.25, 1); S.obj = o; S.sc = sc; things.add(o); things.add(sc);
    S.below = new THREE.Plane(V(0, -1, 0), t.y + 0.01); S.above = new THREE.Plane(V(0, 1, 0), -t.y - 0.01); clipSet(o, S.below); clipSet(sc, S.above); S.ready = true;
    if (S.fin) finish(S);
  };
  const baseScaleOf = (S) => {
    const mul = 1.05 ** (S.level - 1);
    return S.type === 'wall' ? [0.95 * mul, 1.3 * mul, 1.19 * mul] : [S.def.sc * mul, S.def.sc * mul, S.def.sc * mul];
  };
  const swapToBatch = (S) => {
    const file = S.def.file || 'wall_straight.gltf', ry = S.type === 'wall' ? outwardAngle(S.t) : 0;
    const [sx, sy, sz] = baseScaleOf(S);
    castleBatch.add(file, S.x, S.t.y, S.z, ry, sx, sy, sz, { cap: 200, turretName: turretNameOf(S.type, S.def) }).then((h) => {
      if (S.removed || S.dead) { h?.remove(); return; }
      S.batch = h;
      if (S.type === 'wall' && S.segs.length) h.setTransform(S.x, S.t.y, S.z, ry, 0, 0, 0);
      if (S.obj) { things.remove(S.obj); S.obj = null; }
    });
  };
  const finish = (S) => {
    const { t } = S; if (S.obj) clipSet(S.obj, null); if (S.sc) { things.remove(S.sc); S.sc = null; } S.built = true; S.hp = S.max; S.cd = 0.4;
    swapToBatch(S);
    sfx.boom?.(0.3); ring(V(t.x, t.y + 0.1, t.z), { r: 2.6, color: 0x9fd8ff, life: 0.6, mult: 3 }); flash(V(t.x, t.y + 1.2, t.z), { color: 0x9fd8ff, k: 7, life: 0.3, dist: 5 });
    popText(V(t.x, t.y + 2.2, t.z), S.name.toUpperCase() + ' BUILT', { color: '#bfe6ff', size: 0.3 });
    if (S.type === 'wall') joinWalls(S);
    C()?.refreshFlow?.(); emit('built', { id: S.id });
  };
  const joinWalls = (S) => {
    for (const n of nbrs(S.t)) {
      const N = byTile.get(n);
      if (N && N !== S && N.built && !N.dead && N.type === 'wall' && N.t.lv === S.t.lv) addSeg(S, N);
    }
  };
  const addSeg = (A, Bw) => {
    const dx = Bw.x - A.x, dz = Bw.z - A.z, len = Math.hypot(dx, dz), ang = -Math.atan2(dz, dx);
    const mx = (A.x + Bw.x) / 2, my = A.t.y, mz = (A.z + Bw.z) / 2, sx = len / 2 * 1.04;
    const segRec = { h: null, remove() { this.h?.remove(); this.h = null; } };
    A.segs.push(segRec); Bw.segs.push(segRec);
    castleBatch.add('wall_straight.gltf', mx, my, mz, ang, sx, 0.05, 1.22, { cap: 400 }).then((h) => {
      if (A.removed || Bw.removed || A.dead || Bw.dead) { h?.remove(); return; }
      segRec.h = h;
      let k = 0; spawn({ update(dt) { if (!segRec.h || !segRec.h.alive) return false; k = Math.min(1, k + dt * 4); segRec.h.setTransform(mx, my, mz, ang, sx, 1.28 * Math.max(0.05, k), 1.22); return k < 1; } });
    });
    // Anchor every joined wall node with a stone bastion pillar and hide raw stubs so the curtain reads as one seamless castle wall
    for (const W of [A, Bw]) {
      ensurePillar(W);
      if (W.obj) W.obj.visible = false;
      if (W.batch) W.batch.setTransform(W.x, W.t.y, W.z, outwardAngle(W.t), 0, 0, 0);
    }
  };

  // ---------------------------------------------------------------- damage, ruin, repair, upgrade, salvage
  const hitS = (S, d) => {
    if (!S.built || S.dead) return;
    // Connected castle walls reinforce each other: up to 20% damage reduction for a linked wall curtain
    const links = S.type === 'wall' ? Math.min(2, S.segs.length) : 0;
    S.hp -= d * (1 - links * 0.1); S.hurt = 0.15;
    const jx = rand(-0.04, 0.04), jz = rand(-0.04, 0.04);
    if (S.batch && !(S.type === 'wall' && S.segs.length)) { const [sx, sy, sz] = baseScaleOf(S); S.batch.setTransform(S.x + jx, S.t.y, S.z + jz, S.type === 'wall' ? outwardAngle(S.t) : 0, sx, sy, sz); S.shook = true; }
    else if (S.obj) { S.obj.position.x = S.x + jx; S.obj.position.z = S.z + jz; }
    if (S.hp <= 0) destroy(S);
  };
  const disposeGroup = (o) => { if (!o) return; o.traverse((m) => { m.geometry?.dispose?.(); for (const mt of [].concat(m.material || [])) mt?.dispose?.(); }); };
  const removeVisual = (S) => { S.removed = true; if (S.batch) { S.batch.remove(); S.batch = null; } if (S.obj) { things.remove(S.obj); S.obj = null; } if (S.sc) { things.remove(S.sc); S.sc = null; } if (S.pillar) { S.pillar.remove(); S.pillar = null; } for (const s of S.segs) s.remove(); S.segs.length = 0; if (S.orb) { things.remove(S.orb); disposeGroup(S.orb); S.orb = null; } if (S.rings) { things.remove(S.rings); disposeGroup(S.rings); S.rings = null; } };
  const unSolid = (S) => { byTile.delete(S.t); S.t.solid = false; B.list.splice(B.list.indexOf(S), 1); };
  const destroy = (S) => {
    S.dead = true; const { t } = S, v = V(t.x, t.y + 1, t.z);
    explosion(v, S.type === 'wall' ? 0.7 : 1.1, { color: 0xff9a3a, dirt: false }); debris(v, { n: S.type === 'wall' ? 14 : 24, speed: 7, size: 0.2, colors: [0x8a8f98, 0x6d7683, 0x6b4a2a] }); shake(S.type === 'wall' ? 0.2 : 0.45); (sfx.ruin || sfx.boom)?.({ x: S.x, z: S.z });
    for (let i = 0; i < 3; i++) puff(v.clone().add(V(rand(-0.6, 0.6), rand(0, 0.8), rand(-0.6, 0.6))), { size: 1, grow: 2, life: 1.3, color: 0x4a4038, rise: 0.8, a0: 0.5 });
    removeVisual(S); unSolid(S); C()?.refreshFlow?.(); emit('dead', { id: S.id });
    prep('building_destroyed.gltf').then((r) => { if (t.solid || rubble.has(t)) return; r.position.set(t.x, t.y, t.z); r.rotation.y = rand(0, 6.28); r.scale.setScalar(S.type === 'wall' ? 0.6 : 0.9); things.add(r); rubble.set(t, r); setTimeout(() => { if (rubble.get(t) === r) clearRubble(t); }, 30000); });
  };
  const clearRubble = (t) => { const r = rubble.get(t); if (r) { things.remove(r); rubble.delete(t); } };
  const missing = (S) => 1 - S.hp / S.max;
  const repairCost = (S) => { const c = {}, base = S.post ? { wood: 10, stone: 10 } : S.def.cost; for (const k of Object.keys(base)) { const n = Math.ceil(base[k] * 0.6 * missing(S) * S.level); if (n > 0) c[k] = n; } return c; };
  const upgCost = (S) => { const c = {}; for (const k of Object.keys(S.def.cost)) c[k] = Math.ceil(S.def.cost[k] * S.level); const a = S.type === 'wall' ? 1 : 2; if (S.level === 1) c.iron = (c.iron || 0) + a; else c.gold = (c.gold || 0) + a; return c; };
  const repairFx = (S) => {
    const grp = S.type === 'wall' ? wallGroup(S) : [S];
    for (const W of grp) {
      if (W.hp >= W.max - 1) continue;
      W.hp = W.max;
      sparks(V(W.x, W.t.y + 1, W.z), { n: W === S ? 14 : 8, speed: 3.5, color: 0x9dffb8, mult: 5, life: 0.5 });
    }
    popText(V(S.x, S.t.y + 2.2, S.z), grp.length > 1 ? 'WALL LINE REPAIRED' : 'REPAIRED', { color: '#9dffb8', size: 0.3 });
  };
  const healWallGroup = (S, amt) => {
    const grp = S.type === 'wall' ? wallGroup(S) : [S];
    const hurt = grp.filter((w) => w.hp < w.max - 0.5);
    if (!hurt.length) return;
    // primary segment gets full heal; connected damaged segments in the same wall curtain share 60% bonus cohesion heal
    S.hp = Math.min(S.max, S.hp + amt);
    for (const w of hurt) if (w !== S) w.hp = Math.min(w.max, w.hp + amt * 0.6);
  };
  const repair = (S, src) => {
    if (!S.built || S.dead || S.hp >= S.max - 1 || S.fixCd > 0) return;
    const c = repairCost(S); if (!EC().canPay(c)) { if (!src) { sfx.thud?.(); toast(`<b>Can't repair</b> · need ${lack(c)}`, '#ff8a7a'); } return; }
    S.fixCd = 0.8; sfx.hammer?.(); if (!src) EC().animate('Hammering', 0.7);
    if (guest() && !src) { bus.ask('b:repair', { id: S.id }); return; }
    EC().pay(c); repairFx(S); emit('repair', { id: S.id });
  };
  // upgraded towers wear glowing rings: a foot ring from level 2, floating spinning halos on top (one at level 2, two at level 3)
  const addRings = (S) => {
    if (!S.rings) { S.rings = new THREE.Group(); S.rings.position.set(S.x, S.t.y, S.z); things.add(S.rings); S.halos = []; const f = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.04, 10, 56), new THREE.MeshBasicMaterial({ color: 0xffd34d, toneMapped: false })); f.rotation.x = Math.PI / 2; f.position.y = 0.08; S.rings.add(f); S.foot = f;
      spawn({ update(dt) { if (S.removed || S.dead) return false; S.halos.forEach((p, i) => { p.rotation.y += dt * (0.9 + i * 0.5) * (i % 2 ? -1 : 1); }); return true; } }); }
    const col = S.level >= 3 ? 0xbfe4ff : 0xffd34d; S.foot.material.color.set(col);
    const i = S.halos.length, h = new THREE.Mesh(new THREE.TorusGeometry(1.15 + i * 0.12, 0.03, 10, 56), new THREE.MeshBasicMaterial({ color: col, toneMapped: false })), pv = new THREE.Group();
    h.rotation.x = Math.PI / 2; pv.add(h); pv.position.y = 0.7 + i * 0.5; pv.rotation.set(0.25 * (i % 2 ? -1 : 1), i * 1.7, 0.16 * (i % 2 ? 1 : -1)); S.rings.add(pv); S.halos.push(pv);
    if (S.level >= 3) S.halos.forEach((p) => p.children[0].material.color.set(col));
  };
  const lvlUp = (S) => {
    const old = S.max; S.level++; S.max = Math.round(S.def.hp * LVL_HP[S.level - 1]); S.hp += S.max - old;
    if (S.batch && !(S.type === 'wall' && S.segs.length)) { const [sx, sy, sz] = baseScaleOf(S); S.batch.setTransform(S.x, S.t.y, S.z, S.type === 'wall' ? outwardAngle(S.t) : 0, sx, sy, sz); }
    else if (S.obj) S.obj.scale.multiplyScalar(1.05);
    if (S.type !== 'wall' && !S.orb) { S.orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ color: 0xffd34d, toneMapped: false })); S.orb.position.set(S.x, S.t.y + S.def.h * 1.02 + 0.5, S.z); things.add(S.orb); }
    if (S.orb) S.orb.material.color.set(S.level === 3 ? 0xff7ad9 : 0xffd34d);
    if (S.type !== 'wall') addRings(S);
    (sfx.upgrade || sfx.thud)?.(S.type, { x: S.x, z: S.z }); ring(V(S.x, S.t.y + 0.1, S.z), { r: 3, color: 0xffd34d, life: 0.6, mult: 3 }); sparks(V(S.x, S.t.y + 1.5, S.z), { n: 20, speed: 5, color: 0xffe08a, mult: 6, life: 0.7 });
    popText(V(S.x, S.t.y + 2.6, S.z), `LEVEL ${S.level}`, { color: '#ffd34d', size: 0.4 });
  };
  const upgrade = (S, src) => {
    if (!S.built || S.dead || S.level >= 3) return;
    const maxAllowed = maxTowerLvlForPost(lvlPost.v);
    if (S.level >= maxAllowed) {
      if (!src) { sfx.thud?.(); toast(`<b>Requires Command Post Tier ${S.level + 1}</b> (${postTierOf(S.level + 1).name}) to upgrade to Lv ${S.level + 1}`, '#ffb83a'); }
      return;
    }
    const c = upgCost(S); if (!EC().canPay(c)) { if (!src) { sfx.thud?.(); toast(`<b>Can't upgrade</b> · need ${lack(c)}`, '#ff8a7a'); } return; }
    if (guest() && !src) { bus.ask('b:upgrade', { id: S.id }); return; }
    EC().pay(c); lvlUp(S); S.fixCd = 0.5; emit('upgrade', { id: S.id, level: S.level });
  };
  const goneFx = (S, full) => {
    S.dead = true; removeVisual(S); unSolid(S); sfx.thud?.(); puff(V(S.x, S.t.y + 0.6, S.z), { size: 1, grow: 2, life: 0.8, color: 0x8a8070, rise: 0.4, a0: 0.5 });
    popText(V(S.x, S.t.y + 1.8, S.z), full ? 'CANCELLED' : 'SALVAGED', { color: '#ffb83a', size: 0.3 }); C()?.refreshFlow?.();
  };
  const salvage = (S, src) => {
    if (S.dead) return; if (guest() && !src) { bus.ask('b:salvage', { id: S.id }); return; }
    const full = !S.built, c = {};
    for (const k of Object.keys(S.def.cost)) c[k] = Math.floor(S.def.cost[k] * (full ? 1 : 0.5)); EC().pay(c, 1);
    goneFx(S, full); emit('dead', { id: S.id, salvage: true, full });
  };
  const postLvlFx = () => {
    const p = post(), tier = postTierOf(lvlPost.v);
    sfx.chime?.(); ring(V(p.t.x, p.t.y + 0.1, p.t.z), { r: 6.5 + lvlPost.v * 1.5, color: 0xffd34d, life: 1.0, mult: 3.5 }); sparks(V(p.t.x, p.t.y + 2, p.t.z), { n: 55, speed: 8, color: 0xffe08a, mult: 6, life: 1.1 });
    popText(V(p.t.x, p.t.y + 3.6, p.t.z), `TIER ${lvlPost.v} · ${tier.name.toUpperCase()}`, { color: '#ffd34d', size: 0.5 });
    toast(`<b>🏰 Command Post → Tier ${lvlPost.v} ${tier.name}!</b> · ${tier.desc}`, '#7dffa0');
    C()?.onPostTierUp?.(lvlPost.v);
    renderPal(true);
  };
  const upgradePost = (src) => {
    const nx = POST_UP[lvlPost.v]; if (!nx || !unlocked()) return;
    if (!EC().canPay(nx.cost)) { if (!src) { sfx.thud?.(); toast(`<b>Need resources for Tier ${lvlPost.v + 1} ${nx.name}</b> · ${lack(nx.cost)}`, '#ff8a7a'); } return; }
    if (guest() && !src) { bus.ask('b:upost'); return; }
    EC().pay(nx.cost); lvlPost.v++; EC().upgradePost(nx.hpBonus || 1000, lvlPost.v); postLvlFx(); emit('postlvl', { v: lvlPost.v });
  };

  // ---------------------------------------------------------------- the palette and the ghost
  let palKey = '', ghost = null, rangeRing = null, zone = null;
  const setMsg = (m, bad, sticky) => { const el = pal.querySelector('.bd-msg'); if (el) { el.textContent = m; el.classList.toggle('bad', !!bad); } if (sticky) B.msgT = 2.5; };
  const defaultMsg = () => TYPES[B.sel]?.tip + ' Click a hex to place it, then stand close to build.';
  const upgradeableList = () => B.list.filter((S) => S.built && !S.dead && S.level < maxTowerLvlForPost(lvlPost.v) && EC().canPay(upgCost(S)));
  const renderPal = (force) => {
    const upgReady = upgradeableList();
    const sk = B.sel + '|' + lvlPost.v + '|' + upgReady.length + '|' + B.list.length + '|' + Object.values(EC().stock).join(',');
    if (!force && sk === palKey) return; palKey = sk;
    const up = POST_UP[lvlPost.v], curTier = postTierOf(lvlPost.v), maxLv = maxTowerLvlForPost(lvlPost.v);
    const postCard = up ? `<div class="bd-upbox${EC().canPay(up.cost) ? '' : ' no'}" data-k="post">
      <div style="flex:1"><b>🏰 Upgrade Base → T${lvlPost.v + 1} ${up.name}</b><small>${lvlPost.v === 1 ? 'Unlocks Frost, Cannon, Tower Lv 2 & Hero Lv 12' : 'Unlocks Spire, Shrine, Catapult, Lv 3 & Hero Lv 20'}</small><div class="bd-cost" style="margin-top:4px">${costNeedHtml(up.cost)}</div><small style="color:${EC().canPay(up.cost) ? '#7dffa0' : '#ffb870'};margin-top:3px">${missingTip(up.cost)}</small></div>
      <span style="font:900 11px ui-monospace;color:#ffd34d;flex:none">⬆ T${lvlPost.v + 1}</span>
    </div>` : '';
    const placedList = B.list.filter((S) => S.built && !S.dead);
    const nextCapLocked = placedList.find((S) => S.level < 3 && S.level >= maxLv);
    const nextNeed = placedList.find((S) => S.level < maxLv && !EC().canPay(upgCost(S)));
    const quickHint = upgReady.length
      ? `⬆ <b>${upgReady.length}</b> building${upgReady.length > 1 ? 's' : ''} ready to upgrade!`
      : nextNeed
        ? `⬆ ${nextNeed.name} Lv ${nextNeed.level + 1}: need ${lack(upgCost(nextNeed))}`
        : nextCapLocked
          ? `🔒 Upgrade Base to T${lvlPost.v + 1} above to unlock Lv ${maxLv + 1} towers`
          : `✅ All ${placedList.length} buildings at max Lv ${maxLv}`;
    const quickBar = placedList.length > 0 ? `<div class="bd-quick">
      <span>${quickHint}</span>
      <button type="button" data-qupg="1" ${upgReady.length ? '' : 'disabled'}>⬆ Upgrade</button>
    </div>` : '';
    pal.innerHTML = `<h4>🔨 BUILD &amp; UPGRADE · ${curTier.badge} <span data-x="1">B · Esc ✕</span></h4>${postCard}${quickBar}` + ORDER.map((k, i) => {
      const d = TYPES[k], req = d.tier || 1, locked = lvlPost.v < req, ok = !locked && EC().canPay(d.cost);
      const lockTag = locked ? `<span style="color:#ffb83a;font-size:10px;font-weight:800">🔒 Needs T${req} ${postTierOf(req).name}</span>` : costHtml(d.cost);
      return `<div class="bd-card${B.sel === k ? ' sel' : ''}${ok ? '' : ' no'}" data-k="${k}"><div class="ic"><u>${i + 1}</u>${d.icon}</div><b>${d.name}</b><div class="bd-cost">${lockTag}</div></div>`;
    }).join('') +
      `<div class="bd-msg">${defaultMsg()} · Stand near any building + <b>U</b> upgrade · <b>H</b> repair</div>`;
    pal.querySelector('[data-x]')?.addEventListener('click', (e) => { e.stopPropagation(); setOpen(false); });
    pal.querySelector('[data-qupg]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const cand = upgradeableList()[0];
      if (cand) { upgrade(cand); renderPal(true); }
    });
    for (const c of pal.querySelectorAll('.bd-card,.bd-upbox')) c.onclick = (e) => { e.stopPropagation(); choose(c.dataset.k); };
    if (B.open && ghost) updateGhost();
  };
  const choose = (k) => { if (k === 'post') { upgradePost(); return; } B.sel = k; renderPal(true); updateGhost(); };
  const mkGhost = () => {
    const pts = Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return V(Math.cos(a) * 1.12, 0.14, Math.sin(a) * 1.15); });
    ghost = new THREE.Group(); ghost.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x58ff9a, toneMapped: false })));
    const f = new THREE.Mesh(new THREE.CircleGeometry(1.1, 6), new THREE.MeshBasicMaterial({ color: 0x58ff9a, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false })); f.rotation.x = -Math.PI / 2; f.rotation.z = Math.PI / 6; f.position.y = 0.13; ghost.add(f); ghost.userData.f = f;
    rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false })); rangeRing.position.y = 0.16; ghost.add(rangeRing);
    zone = new THREE.Mesh(new THREE.RingGeometry(0.99, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false }));
  };
  const updateGhost = () => {
    if (!B.open) return; if (!ghost) mkGhost();
    const t = B.tile, def = TYPES[B.sel]; B.why = t ? why(t, B.sel) : 'Point at the ground'; const col = B.why ? 0xff5a4a : 0x58ff9a;
    ghost.visible = !!t; if (t) ghost.position.set(t.x, t.y, t.z);
    ghost.children[0].material.color.set(col); ghost.userData.f.material.color.set(col);
    rangeRing.visible = !!def.range; if (def.range) rangeRing.scale.setScalar(def.range + (B.sel === 'arrow' ? 0 : 0));
    if (post()) { zone.position.set(post().t.x, post().t.y + 0.15, post().t.z); zone.scale.setScalar(buildR() * hexW() + 0.9); }
    if (!B.msgT) setMsg(B.why || defaultMsg(), !!B.why);
  };
  const setOpen = (v) => {
    if (v && !unlocked()) return; if (v === B.open) return;
    if (v) window.__closeDrawers?.('build');
    B.open = v;
    tab.classList.toggle('open', B.open);
    if (v) { if (!ghost) mkGhost(); things.add(ghost); things.add(zone); renderPal(true); updateGhost(); sfx.ping?.(1); } else { if (ghost) { things.remove(ghost); things.remove(zone); } }
  };
  dom.addEventListener('pointermove', (e) => { if (!B.open) return; const P = groundHit(e); B.tile = P ? tileAt(P.x, P.z) : null; updateGhost(); });
  const tileClick = (t) => { if (!B.open || C()?.extracted) return false; B.tile = t; if (place(t, B.sel)) updateGhost(); return true; };
  window.addEventListener('keydown', (e) => {
    if (!active() || C()?.extracted || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyB' && !e.repeat && unlocked()) { setOpen(!B.open); e.preventDefault(); return; }
    if (B.open && /^Digit[1-5]$/.test(e.code)) { const n = +e.code.slice(5); if (n <= 4) choose(ORDER[n - 1]); else choose('post'); e.stopImmediatePropagation(); e.preventDefault(); return; }
    if (B.open && e.code === 'Escape' && !e.repeat) { setOpen(false); return; }
    if (e.repeat) return;
    const S = near(); if (!S) return;
    if (e.code === 'KeyH') repairAny(S); else if (e.code === 'KeyU') upgradeAny(S); else if (e.code === 'KeyX' && !S.post) salvage(S);
  }, true);
  const repairAny = (S, src) => {
    if (!S.post) return repair(S, src);
    const p = post(), miss = 1 - p.hp / EC().postMax; if (miss < 0.01) return; const c = repairCost({ post: true, level: lvlPost.v, def: null, ...{ hp: p.hp, max: EC().postMax } });
    if (!EC().canPay(c)) { if (!src) { sfx.thud?.(); toast(`<b>Can't repair</b> · need ${lack(c)}`, '#ff8a7a'); } return; }
    if (guest() && !src) { bus.ask('b:rpost'); sfx.hammer?.(); return; }
    EC().pay(c); p.hp = EC().postMax; postRepairFx(); emit('repair', { post: true });
  };
  const postRepairFx = () => { const p = post(); sfx.hammer?.(); sparks(V(p.t.x, p.t.y + 2, p.t.z), { n: 20, speed: 5, color: 0x9dffb8, mult: 5, life: 0.6 }); popText(V(p.t.x, p.t.y + 3, p.t.z), 'REPAIRED', { color: '#9dffb8', size: 0.35 }); };
  const upgradeAny = (S) => { if (S.post) upgradePost(); else upgrade(S); };

  // ---------------------------------------------------------------- the extraction zone: the beam takes the heroes and wrecks everything else
  // The last twelve seconds of the charge shake every building inside the zone (they keep firing). At beam-up each one ruptures at its own random
  // moment during the ascent: it tears into halves or quarters, the top pieces are flung into the light, and once the heroes are gone the lower husk
  // collapses onto its foundation and leaves a destroyed tower behind. The Command Post is the beacon at the centre and is never in the list.
  const quake = { on: false, x: 0, z: 0, r: 0, k: 0 };
  // a batched building is placed by its own transform; walls with joined segments are hidden stubs (scale 0) as in addSeg
  const placeBatch = (S, jx = 0, jz = 0, dr = 0) => {
    if (!S.batch) return;
    const hide = S.type === 'wall' && S.segs.length, [sx, sy, sz] = baseScaleOf(S);
    S.batch.setTransform(S.x + jx, S.t.y, S.z + jz, (S.type === 'wall' ? outwardAngle(S.t) : 0) + dr, hide ? 0 : sx, hide ? 0 : sy, hide ? 0 : sz);
  };
  const zoneQuake = (x, z, r, k) => { quake.on = true; quake.x = x; quake.z = z; quake.r = r; quake.k = k; };
  const zoneQuakeOff = () => {
    if (!quake.on) return; quake.on = false;
    for (const S of B.list) if (S.batch && S.built && !S.dead) placeBatch(S);
  };
  const pieceMats = (root) => {
    const mats = [];
    root.traverse((m) => {
      if (!m.material) return;
      m.material = Array.isArray(m.material) ? m.material.map((x) => { const c = x.clone(); mats.push(c); return c; }) : (() => { const c = m.material.clone(); mats.push(c); return c; })();
    });
    return mats;
  };
  // A piece is a clone of the building, cut by world-space planes. The planes are stored in the piece's own frame so they travel with it as it flies.
  const makePiece = (base, worldPlanes, sp, gy, cutY) => {
    const root = base.clone(true); const mats = pieceMats(root); things.add(root); root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert();
    return { root, mats, local: worldPlanes.map((p) => p.clone().applyMatrix4(inv)), husk: !!sp.husk, gy, off: sp.planes.some((p) => p.normal.y > 0.5) ? cutY - gy : 0, sp };
  };
  const applyCut = (piece) => {
    piece.root.updateMatrixWorld(true);
    const wp = piece.local.map((p) => p.clone().applyMatrix4(piece.root.matrixWorld));
    for (const m of piece.mats) m.clippingPlanes = wp;
  };
  const disposePiece = (piece) => { things.remove(piece.root); for (const m of piece.mats) m.dispose(); };
  const placeRubble = (t, S) => {
    prep('building_destroyed.gltf').then((r) => {
      if (t.solid || rubble.has(t)) return;
      r.position.set(t.x, t.y, t.z); r.rotation.y = rand(0, 6.28); r.scale.setScalar(S.type === 'wall' ? 0.6 : 0.9); things.add(r); rubble.set(t, r);
    });
  };
  const collapse = (piece, S, dur = 1.7) => {
    const r = piece.root, q0 = r.quaternion.clone(), t = S.t, a = rand(0, Math.PI * 2), axis = V(Math.cos(a), 0, Math.sin(a));
    let k = 0;
    spawn({ update(dt) {
      k = Math.min(1, k + dt / dur); const e = k * k;
      r.quaternion.copy(q0).premultiply(new THREE.Quaternion().setFromAxisAngle(axis, e * 1.05));
      r.position.y = t.y - e * 0.35;
      if (Math.random() < dt * 8) puff(V(S.x + rand(-0.8, 0.8), t.y + 0.4, S.z + rand(-0.8, 0.8)), { size: 0.9, grow: 2, life: 1.1, color: 0x8a8070, rise: 0.4, a0: 0.4 });
      applyCut(piece);
      if (k >= 1) { disposePiece(piece); sfx.thud?.(); placeRubble(t, S); return false; }
      return true;
    } });
  };
  const flingPiece = (piece, vel, spin) => {
    let age = 0, rest = false;
    spawn({ update(dt) {
      age += dt;
      const r = piece.root;
      if (!rest) {
        vel.y -= 18 * dt; r.position.addScaledVector(vel, dt);
        r.rotation.x += spin.x * dt; r.rotation.y += spin.y * dt; r.rotation.z += spin.z * dt;
        const floor = piece.gy - piece.off;
        if (r.position.y < floor) {
          r.position.y = floor;
          if (vel.y < -2.2) { vel.y *= -0.32; vel.x *= 0.55; vel.z *= 0.55; spin.multiplyScalar(0.5); }
          else { rest = true; vel.set(0, 0, 0); spin.set(0, 0, 0); }
        }
      }
      applyCut(piece);
      if (age > 6.5) { disposePiece(piece); return false; }
      return true;
    } });
  };
  // the building ruptures: its base is removed from the batch and replaced by real cut pieces
  const rupture = async (S, collapseIn) => {
    if (S.removed) return;
    const { t, def } = S;
    S.dead = true; C()?.refreshFlow?.();
    const base = await prep(def.file || 'wall_straight.gltf', true);
    if (S.removed) { base.traverse((m) => { for (const mt of [].concat(m.material || [])) mt?.dispose?.(); }); return; }
    const [sx, sy, sz] = baseScaleOf(S);
    base.position.set(S.x, t.y, S.z); base.scale.set(sx, sy, sz); base.rotation.y = S.type === 'wall' ? outwardAngle(t) : 0; base.updateMatrixWorld(true); things.add(base);
    removeVisual(S);
    if (B.list.includes(S)) unSolid(S);
    emit('dead', { id: S.id, zone: true });
    const box = new THREE.Box3().setFromObject(base), cutY = box.min.y + (box.max.y - box.min.y) * (0.34 + Math.random() * 0.26);
    const up = new THREE.Plane(V(0, 1, 0), -cutY), low = new THREE.Plane(V(0, -1, 0), cutY);
    let specs;
    if (Math.random() < 0.5) specs = [{ planes: [up], fly: 1 }, { planes: [low], husk: true }];
    else {
      const a = Math.random() * Math.PI, nx = Math.cos(a), nz = Math.sin(a);
      const pr = new THREE.Plane(V(nx, 0, nz), -(nx * S.x + nz * S.z)), pl = new THREE.Plane(V(-nx, 0, -nz), nx * S.x + nz * S.z);
      specs = [{ planes: [up, pr], fly: 1, dir: [nx, nz] }, { planes: [up, pl], fly: 1, dir: [-nx, -nz] }, { planes: [low, pr], fly: 0.6, dir: [nx, nz] }, { planes: [low, pl], husk: true }];
    }
    let husk = null;
    for (const sp of specs) {
      const piece = makePiece(base, sp.planes, sp, t.y, cutY);
      if (sp.husk) { husk = piece; continue; }
      const ang = sp.dir ? Math.atan2(sp.dir[1], sp.dir[0]) : Math.random() * 6.283, spd = rand(2.2, 4.2) * (sp.fly || 1);
      const vel = V(Math.cos(ang) * spd, rand(4.5, 7.5) * (sp.fly || 1), Math.sin(ang) * spd);
      flingPiece(piece, vel, V(rand(-6, 6), rand(-4, 4), rand(-6, 6)));
    }
    // the base itself is gone now: its pieces carry the look (materials only; geometry is shared with the pieces)
    things.remove(base); base.traverse((m) => { for (const mt of [].concat(m.material || [])) mt?.dispose?.(); });
    applyCut(husk); sfx.boom?.(0.5); shake(0.45);
    explosion(V(S.x, t.y + 1, S.z), 0.7, { color: 0xff9a3a, dirt: false }); debris(V(S.x, t.y + 1, S.z), { n: 18, speed: 6, size: 0.18, colors: [0x8a8f98, 0x6d7683, 0x6b4a2a] });
    for (let i = 0; i < 4; i++) puff(V(S.x + rand(-0.6, 0.6), t.y + rand(0.4, 2), S.z + rand(-0.6, 0.6)), { size: 1, grow: 2, life: 1.3, color: 0x4a4038, rise: 0.8, a0: 0.5 });
    after(Math.max(0.1, collapseIn), () => collapse(husk, S));
  };
  // Called the moment the beam starts: every building in the zone ruptures at a random point in the ascent and the husks collapse once the heroes are gone
  const zoneRupture = (x, z, r, ascent) => {
    zoneQuake(x, z, r, 1);
    const targets = B.list.filter((S) => !S.dead && dist(S.x, S.z, x, z) <= r + S.rad);
    for (const S of targets) {
      if (!S.built) { goneFx(S, true); continue; }
      const d = rand(0.2, Math.max(0.3, ascent - 0.7));
      after(d, () => rupture(S, ascent + rand(0.3, 1.0) - d));
    }
    after(ascent + 2.8, () => zoneQuakeOff());
  };

  // online: the host decides, everyone else asks; these replay what the host announced
  bus.on('ask:b:place', (d) => { const t = tileQR(d); if (t && TYPES[d.type]) place(t, d.type, 'remote'); });
  bus.on('ask:b:repair', (d) => { const S = byId(d.id); if (S) repair(S, 'remote'); });
  bus.on('ask:b:upgrade', (d) => { const S = byId(d.id); if (S) upgrade(S, 'remote'); });
  bus.on('ask:b:salvage', (d) => { const S = byId(d.id); if (S) salvage(S, 'remote'); });
  bus.on('ask:b:upost', () => upgradePost('remote'));
  bus.on('ask:b:rpost', () => { if (unlocked()) repairAny(postRef(), 'remote'); });
  bus.on('b', ({ type, d }) => {
    if (!d || typeof d !== 'object') return;
    const S = d.id != null ? byId(d.id) : null;
    if (type === 'site') { const t = tileQR(d); if (t && !S) mkSite(t, d.type, d.id); }
    else if (type === 'place') { const t = tileQR(d); if (t && !S && TYPES[d.type]) placeInstant(t, d.type, d.id); }
    else if (type === 'built') { if (S && !S.built) { if (S.ready) finish(S); else S.fin = true; } }
    else if (type === 'dead' || type === 'destroy' || type === 'salvage') { if (S && !S.dead) { if (d.salvage || type === 'salvage') goneFx(S, !!d.full); else destroy(S); } }
    else if (type === 'repair') { if (d.post) { if (post()) postRepairFx(); } else if (S) repairFx(S); }
    else if (type === 'upgrade') { const tgtLvl = d.level ?? d.lvl ?? 1; if (S) while (S.level < tgtLvl) lvlUp(S); }
    else if (type === 'postlvl') { while (lvlPost.v < d.v) { lvlPost.v++; EC().upgradePost(POST_UP[lvlPost.v - 1]?.hpBonus || 0, lvlPost.v); postLvlFx(); } }
  });
  // hp and construction progress ride in the host's snapshot
  bus.reg('bd', () => (B.list.length ? B.list.map((S) => [S.id, Math.round(S.prog * 100), Math.round(S.hp)]) : undefined), (arr) => {
    for (const [id, pg, hp] of arr) {
      const S = byId(id); if (!S || S.dead) continue;
      if (!S.built) { const p = pg / 100; if (p > S.prog + 0.001) S.wt = performance.now(); S.prog = Math.max(S.prog, p); }
      else { if (hp < S.hp - 0.5) { S.hurt = 0.15; if (S.obj) { S.obj.position.x = S.x + rand(-0.04, 0.04); S.obj.position.z = S.z + rand(-0.04, 0.04); } } S.hp = hp; }
    }
  });

  // ---------------------------------------------------------------- what the hero is standing next to (repair / upgrade / salvage prompt)
  let ctx = null;
  const near = () => {
    const l = getLeader(); let best = null, bd = 2.8; if (!unlocked()) return null;
    for (const S of B.list) { if (!S.built || S.dead) continue; const d = dist(l.x, l.z, S.x, S.z); if (d < bd) { bd = d; best = S; } }
    const p = post(); if (p && dist(l.x, l.z, p.t.x, p.t.z) < Math.min(bd, 3.2) - 0.01) return postRef();
    return best;
  };
  let pr = null; const postRef = () => (pr ||= { post: true, name: 'Command Post', get hp() { return post().hp; }, get max() { return EC().postMax; }, get level() { return lvlPost.v; }, get x() { return post().t.x; }, get z() { return post().t.z; }, t: { get y() { return post().t.y; } }, def: null });
  const ctxHtml = (S) => {
    const hurt = S.hp < S.max - 1, rc = hurt ? (S.post ? repairCost({ post: true, hp: S.hp, max: S.max, level: S.level }) : repairCost(S)) : null;
    const maxLv = maxTowerLvlForPost(lvlPost.v);
    const tierLocked = !S.post && S.level < 3 && S.level >= maxLv;
    const up = S.post ? (POST_UP[lvlPost.v] && POST_UP[lvlPost.v].cost) : (!tierLocked && S.level < 3 ? upgCost(S) : null);
    const row = (key, label, c) => `<span class="a ${!c || EC().canPay(c) ? '' : 'no'}"><kbd>${key}</kbd>${label}${c ? ' ' + costText(c) : ''}</span>`;
    const lockHtml = tierLocked ? `<span class="a no" style="color:#ffb83a">🔒 Upgrade Base → T${lvlPost.v + 1} (B)</span>` : '';
    return `<b>${S.name}</b><em>Lv ${S.level}${hurt ? ` · ${Math.ceil(S.hp)}/${S.max}` : ''}</em>` + (hurt ? row('H', 'Repair', rc) : '') + (up ? row('U', `Lv ${S.level + 1}`, up) : lockHtml) + (S.post ? '' : row('X', 'Salvage', null));
  };

  // ---------------------------------------------------------------- towers (O(1) spatial hash + instanced projectiles!)
  const mobsIn = (S, r) => {
    const c = C(); if (!c) return [];
    const out = [];
    if (c.queryMobs) c.queryMobs(S.x, S.z, r + 1.2, (m) => { if (m.vis && (m.state === 'chase' || m.state === 'atk' || m.state === 'slam') && dist(m.x, m.z, S.x, S.z) <= r + m.rad) out.push(m); });
    else for (const m of c.mobs() || []) if (m.vis && (m.state === 'chase' || m.state === 'atk' || m.state === 'slam') && dist(m.x, m.z, S.x, S.z) <= r + m.rad) out.push(m);
    return out;
  };
  const chest = (m) => V(m.x, gY(tileAt(m.x, m.z), m.x, m.z) + 0.7 * (m.sc || 1), m.z);
  const topOf = (S) => V(S.x, S.t.y + S.def.h * 0.85, S.z);
  const rangeOf = (S) => S.def.range + (S.level - 1) * 0.8 + (C()?.mods.towerRange || 0);
  const fireArrow = (S, m) => {
    const h = arrowPool?.alloc(); if (!h) return;
    const from = topOf(S), pos = from.clone(), useTr = activeTrails < 28;
    const tr = useTr ? (activeTrails++, trail({ color: S.level >= 2 ? 0xffd27a : 0xdfe8ff, width: 0.06, life: 0.22, mult: 2.5 })) : null;
    if (tr) tr.head.copy(from);
    h.setAim(pos.x, pos.y, pos.z, m.x, pos.y, m.z, 1); sfx.shot?.({ x0: S.x, z0: S.z, x1: m.x, z1: m.z, dur: 0.24 }); let life = 0;
    spawn({ update(dt) {
      life += dt; const to = chest(m), dx = to.x - pos.x, dy = to.y - pos.y, dz = to.z - pos.z, l = Math.hypot(dx, dy, dz);
      if (l < 0.5 || life > 1.2 || m.state === 'dead') { h.release(); if (tr) { tr.stop(); activeTrails--; } if (m.state !== 'dead') { sparks(to, { n: 4, speed: 4, color: 0xffe0a0, mult: 5, life: 0.25 }); hitMob(m, S.def.dmg * LVL_DMG[S.level - 1]); } return false; }
      const step = Math.min(1, 28 * dt / l);
      pos.x += dx * step; pos.y += dy * step; pos.z += dz * step;
      h.setAim(pos.x, pos.y, pos.z, to.x, to.y, to.z, 1);
      if (tr) tr.head.copy(pos);
      return true;
    } });
  };
  const fireCannon = (S, m) => {
    const h = ballPool?.alloc(); if (!h) return;
    const T = 0.85, from = topOf(S).add(V(0, 0.2, 0)), vx = (m.vx || 0) * T * 0.6, vz = (m.vz || 0) * T * 0.6, gx = m.x + vx, gz = m.z + vz, gy = gY(tileAt(gx, gz), gx, gz) + 0.2;
    const useTr = activeTrails < 28, tr = useTr ? (activeTrails++, trail({ color: 0xff8a30, width: 0.14, life: 0.35, mult: 2 })) : null;
    if (tr) tr.head.copy(from);
    let t = 0; sfx.shot?.({ x: S.x, z: S.z });
    if (S.batch) S.batch.setTurretYaw(Math.atan2(gx - S.x, gz - S.z));
    flash(from, { color: 0xffb050, k: 18, life: 0.18, dist: 7 }); star(from, { size: 1.0, color: 0xffd090, mult: 6, life: 0.18, v: V() });
    sparks(from, { n: 10, speed: 6, color: 0xffc070, mult: 6, life: 0.35 }); puff(from, { size: 0.5, grow: 2.2, life: 0.9, color: 0x9a9ea8, rise: 0.4, a0: 0.5 });
    spawn({ update(dt) {
      t += dt; const k = Math.min(1, t / T);
      const px = from.x + (gx - from.x) * k, py = from.y + (gy - from.y) * k + Math.sin(k * Math.PI) * 4, pz = from.z + (gz - from.z) * k;
      h.setPosRot(px, py, pz, t * 4, t * 3, 0, 1);
      if (tr) tr.head.set(px, py, pz);
      if (k < 1) return true;
      h.release(); if (tr) { tr.stop(); activeTrails--; }
      const v = V(gx, gy, gz); explosion(v.clone().setY(gy + 0.3), 1.05, { color: 0xff9a3a, dirt: false }); scorch(V(gx, gy - 0.1, gz), 1.4 + S.level * 0.25, 12); sfx.boom?.({ x: gx, z: gz }); shake(0.12);
      for (const e of mobsIn({ x: gx, z: gz }, 3.4)) { const dd = dist(e.x, e.z, gx, gz); hitMob(e, S.def.dmg * LVL_DMG[S.level - 1] * (1 - Math.min(0.45, dd / 6.8)), { quiet: true }); }
      return false;
    } });
  };
  const firePulse = (S, list) => {
    const p = V(S.x, S.t.y + 0.25, S.z), r = rangeOf(S);
    coldMist(p, r * 0.9, 8);
    for (const m of list.slice(0, 3)) iceSpikes(V(m.x, gY(tileAt(m.x, m.z), m.x, m.z), m.z), 1.2, 4);
    sparks(V(S.x, S.t.y + S.def.h, S.z), { n: 12, speed: 3.5, color: 0xcfefff, mult: 6, life: 0.65 }); sfx.ice?.({ x: S.x, z: S.z });
    for (const m of list) hitMob(m, S.def.dmg * LVL_DMG[S.level - 1], { slow: 0.5, slowT: 2.4, quiet: true });
  };
  // Tier 3 Arcane Spire: 6-target Chain Lightning that shreds swarms & melts elites!
  const fireSpire = (S, list) => {
    const top = V(S.x, S.t.y + S.def.h + 0.3, S.z);
    // Prefer elites first, then closest
    const first = list.find((m) => m.d?.elite) || list[0];
    const chain = [first];
    let cur = first;
    for (let jump = 0; jump < 5; jump++) {
      let nxt = null, bd = 5.6;
      for (const m of list) {
        if (chain.includes(m)) continue;
        const dd = dist(cur.x, cur.z, m.x, m.z);
        if (dd < bd) { bd = dd; nxt = m; }
      }
      if (!nxt) break;
      chain.push(nxt); cur = nxt;
    }
    let prev = top;
    const baseDmg = S.def.dmg * LVL_DMG[S.level - 1];
    chain.forEach((m, idx) => {
      const targetPos = V(m.x, gY(tileAt(m.x, m.z), m.x, m.z) + 0.8, m.z);
      lightning(prev, targetPos, { color: 0xb68aff, thick: idx === 0 ? 0.14 : 0.09, branches: idx === 0 ? 1 : 0 });
      const mul = (m.d?.elite ? 1.35 : 1) * Math.pow(0.84, idx);
      hitMob(m, baseDmg * mul, { quiet: idx > 0 });
      prev = targetPos;
    });
    sparks(top, { n: 8, speed: 4, color: 0xd0a6ff, mult: 6, life: 0.35 });
    sfx.zap?.({ x: S.x, z: S.z });
  };

  // Tier 3 Sanctuary Shrine: pulses a warm golden aura healing nearby heroes & repairing damaged walls/towers!
  const fireSanctuary = (S) => {
    const r = rangeOf(S);
    const c = C();
    let didWork = false;
    if (c?.players) {
      for (const P of c.players) {
        if (P.H.dead || P.H.hp >= P.H.max) continue;
        const pe = P.host ? getLeader() : P.ent;
        if (pe && dist(pe.x, pe.z, S.x, S.z) <= r) {
          P.H.hp = Math.min(P.H.max, P.H.hp + P.H.max * (0.05 + 0.015 * S.level));
          didWork = true;
        }
      }
    }
    for (const O of B.list) {
      if (!O.built || O.dead || O.hp >= O.max) continue;
      if (dist(O.x, O.z, S.x, S.z) <= r) {
        O.hp = Math.min(O.max, O.hp + O.max * (0.035 + 0.01 * S.level));
        didWork = true;
      }
    }
    const p = post();
    if (p?.built && !p.dead && p.hp < EC().postMax && dist(p.t.x, p.t.z, S.x, S.z) <= r) {
      p.hp = Math.min(EC().postMax, p.hp + EC().postMax * 0.006);
      didWork = true;
    }
    if (didWork) {
      ring(V(S.x, S.t.y + 0.2, S.z), { r, color: 0xffe07a, life: 0.85, mult: 3 });
      sparks(V(S.x, S.t.y + S.def.h, S.z), { n: 10, speed: 3.5, color: 0xfff0a0, mult: 6, life: 0.65 });
      sfx.charm?.({ x: S.x, z: S.z });
    }
  };

  // Tier 3 Siege Catapult: extreme-range parabolic flaming cluster boulder scorching choke points!
  const fireMortar = (S, tgt) => {
    if (!rockPool) return;
    const h = rockPool.alloc(); if (!h) return;
    const from = V(S.x, S.t.y + S.def.h + 0.4, S.z);
    const gx = tgt.x + (tgt.vx || 0) * 0.45, gz = tgt.z + (tgt.vz || 0) * 0.45;
    const gy = gY(tileAt(gx, gz), gx, gz);
    const T = Math.max(0.65, dist(from.x, from.z, gx, gz) / 14);
    const tr = activeTrails < 28 ? (activeTrails++, trail({ color: 0xff6a2a, width: 0.28, life: 0.45, mult: 3.5 })) : null;
    if (tr) tr.head.copy(from);
    let t = 0; sfx.boom?.(0.35);
    sparks(from, { n: 10, speed: 5, color: 0xff9a3a, mult: 6, life: 0.35 });
    spawn({ update(dt) {
      t += dt; const k = Math.min(1, t / T);
      const px = from.x + (gx - from.x) * k, py = from.y + (gy - from.y) * k + Math.sin(k * Math.PI) * 6.5, pz = from.z + (gz - from.z) * k;
      h.setPosRot(px, py, pz, t * 5, t * 4, 0, 1);
      if (tr) tr.head.set(px, py, pz);
      if (k < 1) return true;
      h.release(); if (tr) { tr.stop(); activeTrails--; }
      const dmg = S.def.dmg * LVL_DMG[S.level - 1];
      // Primary impact + 2 cluster bursts
      const spots = [[gx, gz, 3.2, 1.0], [gx + rand(-2, 2), gz + rand(-2, 2), 2.2, 0.55], [gx + rand(-2, 2), gz + rand(-2, 2), 2.2, 0.55]];
      spots.forEach(([sx, sz, rad, dm], idx) => {
        const sy = gY(tileAt(sx, sz), sx, sz);
        explosion(V(sx, sy + 0.35, sz), idx === 0 ? 1.25 : 0.75, { color: 0xff6a2a, dirt: idx === 0 });
        scorch(V(sx, sy - 0.1, sz), rad * 0.7, 14);
        for (const e of mobsIn({ x: sx, z: sz }, rad)) {
          const dd = dist(e.x, e.z, sx, sz);
          hitMob(e, dmg * dm * (1 - Math.min(0.45, dd / (rad * 2))), { quiet: idx > 0 });
        }
      });
      sfx.boom?.(0.6);
      const ldr = getLeader(); if (!ldr || dist(gx, gz, ldr.x, ldr.z) < 28) shake(0.18);
      return false;
    } });
  };

  const towerTick = (S, dt) => {
    S.cd -= dt; if (S.cd > 0) return;
    if (S.type === 'sanctuary') {
      S.cd = 1 / (S.def.rate * (C()?.mods.towerRate || 1));
      fireSanctuary(S);
      return;
    }
    const r = rangeOf(S), list = mobsIn(S, r); if (!list.length) { S.cd = 0.15; return; }
    list.sort((a, b) => dist(a.x, a.z, S.x, S.z) - dist(b.x, b.z, S.x, S.z));
    S.cd = 1 / (S.def.rate * (C()?.mods.towerRate || 1) * (C()?.mods.drive > 0 ? 2 : 1));
    if (S.type === 'arrow') fireArrow(S, list[0]);
    else if (S.type === 'cannon') {
      const sample = list.slice(0, 14);
      const best = sample.reduce((b, m) => { const n = mobsIn(m, 3.4).length; return n > b.n ? { m, n } : b; }, { m: list[0], n: 0 }).m;
      fireCannon(S, best);
    } else if (S.type === 'frost') firePulse(S, list);
    else if (S.type === 'spire') fireSpire(S, list);
    else if (S.type === 'mortar') {
      const sample = list.slice(0, 16);
      const best = sample.reduce((b, m) => { const n = mobsIn(m, 3.2).length; return n > b.n ? { m, n } : b; }, { m: list[0], n: 0 }).m;
      fireMortar(S, best);
    }
  };

  // Built-in Command Post Garrison Archer: shrugs off 2-4 early stragglers so the Post never falls cheaply,
  // while real waves still demand a proper tower maze & defenders!
  let postGarrisonCd = 0;
  const tickPostGarrison = (dt) => {
    const p = post();
    if (!p || !p.built || p.dead) return;
    postGarrisonCd -= dt;
    if (postGarrisonCd > 0) return;
    const list = mobsIn({ x: p.t.x, z: p.t.z }, 8.5);
    if (!list.length) { postGarrisonCd = 0.25; return; }
    list.sort((a, b) => dist(a.x, a.z, p.t.x, p.t.z) - dist(b.x, b.z, p.t.x, p.t.z));
    postGarrisonCd = 1.05;
    fireArrow({ x: p.t.x, z: p.t.z, t: p.t, level: lvlPost.v || 1, def: { h: 2.6, dmg: 14 } }, list[0]);
  };

  // ---------------------------------------------------------------- every frame
  const barPool = []; let ctxChip = null, ctxPos = V(), ctxShow = false, ctxKey = '';
  const getBar = (i) => { if (!barPool[i]) { const pos = V(), o = { pos, on: false }; o.el = addChip('bd-bar', '<span></span><i></i>', '#ff6a5a', pos, () => o.on); barPool[i] = o; } return barPool[i]; };
  onTick((dt) => {
    if (!active()) return;
    const c = C(), liveRun = !!c?.on && !c.run.over, l = getLeader();
    tab.style.display = unlocked() && c?.on ? 'flex' : 'none'; if (!unlocked() && B.open) setOpen(false);
    if (B.open) { renderPal(false); if (B.msgT > 0 && (B.msgT -= dt) <= 0) { B.msgT = 0; updateGhost(); } }
    pal.style.display = B.open ? 'flex' : 'none';
    // construction: any living hero (human or AI) and any builder bot standing close pushes a site along
    const ws = workers.map((f) => f()).filter(Boolean);
    if (liveRun && !guest()) {
      for (const P of c.players || []) {
        if (P.H.dead) continue;
        const e = P.host ? l : P.ent; if (!e) continue;
        ws.push({ x: e.x, z: e.z, rate: 1, hero: P.host && !P.ai });
      }
    }
    if (bus.online && bus.host) for (const r of C()?.net?.remotes?.() || []) ws.push({ x: r.x, z: r.z, rate: 1 });
    let heroWorks = false;
    for (const S of B.list) {
      S.fixCd -= dt; if (S.hurt > 0) S.hurt -= dt;
      if (S.shook && S.batch && S.built && S.hurt <= 0) { const [sx, sy, sz] = baseScaleOf(S); if (!(S.type === 'wall' && S.segs.length)) S.batch.setTransform(S.x, S.t.y, S.z, S.type === 'wall' ? outwardAngle(S.t) : 0, sx, sy, sz); S.shook = false; }
      // the extraction charge: buildings inside the zone shake harder as the beam nears, and keep working
      if (quake.on && S.batch && S.built && !S.dead && dist(S.x, S.z, quake.x, quake.z) <= quake.r + S.rad) { const tt = performance.now() / 1000, k = quake.k; placeBatch(S, Math.sin(tt * 37 + S.x) * 0.07 * k, Math.cos(tt * 31 + S.z) * 0.07 * k, Math.sin(tt * 23 + S.z) * 0.05 * k); }
      else if (S.obj && S.built && S.obj.position.x !== S.x && S.hurt <= 0) { S.obj.position.x = S.x; S.obj.position.z = S.z; }
      if (S.built || S.dead) continue; S.work = 0;
      if (!S.ready) continue;
      if (guest()) { // the host builds; this machine only shows the rising structure and the hammering
        S.work = performance.now() - (S.wt || 0) < 500 ? 1 : 0; const was = S.vp; S.vp += (S.prog - S.vp) * Math.min(1, dt * 10); const y = S.t.y + S.vp * (S.def.h + 0.1); S.below.constant = y; S.above.constant = -y;
        if (S.work > 0 && Math.floor(was * S.def.need * 2.2) !== Math.floor(S.vp * S.def.need * 2.2)) { sfx.hammer?.(); debris(V(S.x + rand(-0.5, 0.5), S.t.y + 0.4 + S.vp * S.def.h * 0.6, S.z + rand(-0.5, 0.5)), { n: 3, speed: 2.5, size: 0.08, colors: [0x8a5a2a, 0x9aa3b0] }); }
        if (S.work > 0 && liveRun && !c.dead && dist(l.x, l.z, S.x, S.z) < 2.4) heroWorks = true;
        continue;
      }
      for (const w of ws) if (dist(w.x, w.z, S.x, S.z) < 2.4) { S.work += w.rate * (C()?.mods.build || 1); if (w.hero) heroWorks = true; }
      if (S.work > 0) {
        const was = S.prog; S.prog = Math.min(1, S.prog + S.work * dt / S.def.need); const y = S.t.y + S.prog * (S.def.h + 0.1);
        S.below.constant = y; S.above.constant = -y;
        if (Math.floor(was * S.def.need * 2.2) !== Math.floor(S.prog * S.def.need * 2.2)) { sfx.hammer?.(); debris(V(S.x + rand(-0.5, 0.5), S.t.y + 0.4 + S.prog * S.def.h * 0.6, S.z + rand(-0.5, 0.5)), { n: 3, speed: 2.5, size: 0.08, colors: [0x8a5a2a, 0x9aa3b0] }); }
        if (S.prog >= 1) finish(S);
      }
    }
    if (heroWorks && !keysDown()) EC().animate('Hammering', 0.3);
    // towers + Command Post Garrison archer fight + flush instanced castle & projectile GPU buffers
    if (liveRun) {
      tickPostGarrison(dt);
      for (const S of B.list) if (S.built && !S.dead && S.type !== 'wall') towerTick(S, dt);
    }
    castleBatch.flush();
    arrowPool?.flush();
    ballPool?.flush();
    rockPool?.flush();
    for (const S of B.list) if (S.orb) S.orb.rotation.y += dt * 2;
    // health and progress bars: sites in progress, and damaged pieces close to the hero (the piece you stand next to shows its health in its action pill)
    let n = 0; const nearS = liveRun && !c.dead ? near() : null;
    for (const S of B.list) {
      if (n >= 8) break; const site = !S.built, hurt = S.built && S.hp < S.max - 1; if (!site && !hurt) continue; if (site && !S.ready) continue;
      if (hurt && (S === nearS || dist(S.x, S.z, l.x, l.z) > 20)) continue;
      const b = getBar(n++); b.pos.set(S.x, S.t.y + S.def.h + 0.5, S.z); b.on = true; const p = site ? S.prog : S.hp / S.max;
      b.el.classList.toggle('site', site); b.el.classList.toggle('low', !site && p < 0.35); b.el.style.setProperty('--p', p * 100 + '%'); b.el.style.borderColor = site ? '#ffd34d' : '#ff6a5a';
      b.el.querySelector('span').textContent = site ? (S.work > 0 ? `Building… ${Math.round(p * 100)}%` : 'Stand close to build') : `${S.name} ${Math.ceil(S.hp)}`;
    }
    for (let i = n; i < barPool.length; i++) barPool[i].on = false;
    // context prompt
    const S = nearS;
    if (S) {
      if (!ctxChip) { ctxChip = { el: addChip('bd-ctx', '', '#9fd8ff', ctxPos, () => ctxShow) }; }
      ctxPos.set(S.x, S.t.y + (S.post ? 2.7 : S.def.h + 1.3), S.z); const k = ctxHtml(S); if (k !== ctxKey) { ctxKey = k; ctxChip.el.innerHTML = k; }
    }
    ctxShow = !!S;
    if (B.open && ghost) { const t = B.tile; if (t && ghost.visible) { const k = 0.6 + Math.sin(performance.now() / 180) * 0.4; ghost.userData.f.material.opacity = 0.16 + 0.12 * k; } }
  });

  const reset = () => {
    for (const S of B.list) { removeVisual(S); S.t.solid = false; S.dead = true; } B.list.length = 0; byTile.clear();
    for (const t of [...rubble.keys()]) clearRubble(t);
    B.next = 1; lvlPost.v = 1; setOpen(false); palKey = ''; for (const b of barPool) b.on = false; ctxShow = false; quake.on = false;
  };
  const placeInstant = (t, type) => {
    if (!t || t.solid || !TYPES[type]) return null;
    const S = mkSite(t, type, B.next++, true);
    S.prog = 1; S.built = true; S.ready = true; S.hp = S.max; S.cd = rand(0, 0.5);
    swapToBatch(S);
    if (S.type === 'wall') joinWalls(S);
    return S;
  };
  const structures = () => B.list.filter((S) => S.built && !S.dead);
  return {
    tileClick, reset, structures, zoneQuake, zoneQuakeOff, zoneRupture, upgradePost, place, placeInstant, salvage, repair, repairAny, healWallGroup, wallGroup, upgrade, why, buildR, upgCost, repairCost, postUp: () => POST_UP[lvlPost.v], postRef, TYPES,
    get open() { return B.open; }, get level() { return lvlPost.v; }, list: () => B.list, open_: setOpen,
    on: (f) => listeners.push(f), addWorker: (f) => workers.push(f),
    mini: (c, mx, my) => { for (const S of B.list) { c.fillStyle = S.type === 'wall' ? '#b8c0cc' : S.type === 'frost' ? '#7fd8ff' : S.type === 'cannon' ? '#ffb060' : '#5aa8ff'; c.globalAlpha = S.built ? 1 : 0.45; const r = S.type === 'wall' ? 5 : 8; c.fillRect(mx(S.x) - r / 2, my(S.z) - r / 2, r, r); } c.globalAlpha = 1; },
  };
};
