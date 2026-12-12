// Stage B: walls and towers. A built Command Post unlocks the build palette (B). Placing a piece pays for it and drops a construction site;
// it only rises while a builder (your hero, later bots) stands close. Finished pieces are structures mobs can attack, and towers fight on their own.
// Every change to the shared world goes through emit() so the multiplayer layer can replay it on other machines.
import { THREE, V, rand, inst, onTick, spawn, after, sparks, debris, puff, ring, popText, sfx, explosion, flash, shake, scorch, star, trail, iceSpikes, lightning, camera, shatter, gpuFx, getTier, floorAt } from './fx-core.js';
import { TUNE } from '../sim/director.js';
import { RES, hexDist, isWalkable, DIRS } from '../sim/world-gen.js';
import { bus } from './fx-bus.js';
import { createCastleBatcher } from './fx-castle-batch.js';
import { createModelPool } from './fx-gpu-fx.js';
import { POST_TIERS, TOWER_TIER, canBuildType, maxTowerLvlForPost, postTierOf } from '../sim/progression.js';
import * as PROG from '../sim/progression.js';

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
const LVL_HP = [1, 1.65, 2.5], LVL_DMG = [1, 1.55, 2.35];
// tower behaviour numbers, shared by the firing code below and the stat cards so what players read is what towers do
const FXK = { splashR: 3.4, splashFall: 0.45, slow: 0.5, slowT: 2.4, chainJumps: 5, chainR: 5.6, chainFall: 0.84, eliteMul: 1.35, mortarR: 3.2, clusterR: 2.2, clusterMul: 0.55, healHero: [0.05, 0.015], healBuild: [0.035, 0.01], rangePerLvl: 0.8, wallLink: 0.1, wallLinkMax: 2 };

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
  const hitMob = (m, d, o, S) => {
    if (guest()) return; const h0 = m.hp;
    C()?.towerHit(m, d, o);
    if (S && Number.isFinite(h0) && Number.isFinite(m.hp)) { S.dealt = (S.dealt || 0) + Math.max(0, h0 - Math.max(0, m.hp)); if (h0 > 0 && m.hp <= 0) S.kills = (S.kills || 0) + 1; }
  };

  // ---------------------------------------------------------------- physical building FX kit
  // Everything here rides fx-core's GPU pools (glow, matte dust, instanced debris) and the castle batch transforms: no materials per effect.
  const fxQ = () => { const t = getTier(); return t === 'low' || t === 'perf' ? 0.5 : t === 'balanced' ? 0.8 : 1; };
  const cnt = (n) => Math.max(1, Math.round(n * fxQ()));
  // dust: earthy matte puffs pushed out along the ground that brake on the air (drag) and settle (slight positive gravity)
  const dustAt = (x, y, z, n, { r = 0.4, sp = 2.4, life = 1.6, size = 0.42, up = 0.35, cols = [0x8a7a5c, 0x9d8f72, 0x6e634f], a = 0.5, grav = -0.15, drag = 2.8 } = {}) => {
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * 6.283 + rand(-0.3, 0.3), s = sp * rand(0.6, 1.15);
      gpuFx.emitMatte(x + Math.cos(ang) * r, y + 0.1, z + Math.sin(ang) * r, Math.cos(ang) * s, up * rand(0.5, 1.4), Math.sin(ang) * s, life * rand(0.8, 1.25), size * rand(0.8, 1.25), cols[i % cols.length], grav, drag, 2.2, a * rand(0.8, 1.1));
    }
  };
  // hammer strike: hot streak sparks that skip off the ground, a puff of grit and a few chips
  const hammerHit = (x, y, z, ox, oz, { n = 6, col = 0xffd9a0 } = {}) => {
    const fl = floorAt(x, z);
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(oz, ox) + rand(-0.9, 0.9), sp = rand(2.5, 5.5);
      gpuFx.emitGlow(x, y, z, Math.cos(a) * sp, rand(1, 3.6), Math.sin(a) * sp, rand(0.35, 0.6), rand(0.1, 0.16), i % 3 ? col : 0xffffff, 3.2, 14, 0.4, -0.55, fl, 0.35, 0.035, 0.55);
    }
    gpuFx.emitMatte(x, y, z, ox * 0.6, 0.3, oz * 0.6, 0.9, 0.22, 0x9d8f72, -0.1, 3, 2, 0.4);
  };
  // Structure springs: every building carries a small damped spring pose (lift, squash/stretch and sway) that hits, construction,
  // level-ups, recoil and repairs kick. It is written straight into the batched instance transform; idle buildings cost nothing.
  const worldText = (v, text, color) => { const c = C(); if (c?.resPop) c.resPop(v.x, v.y, v.z, 0, text, color); else popText(v, text, { color, size: 0.3 }); };
  const kick = (S, { lift = 0, squash = 0, sway = 0, dir = null } = {}) => {
    if (!S || S.post) return;
    const P = S.pz ||= { y: 0, vy: 0, s: 0, vs: 0, x: 0, vx: 0, z: 0, vz: 0, on: false };
    P.vy += lift; P.vs += squash;
    if (sway) { const a = dir ?? rand(0, 6.283); P.vx += Math.cos(a) * sway; P.vz += Math.sin(a) * sway; }
    P.on = true;
  };
  const poseApply = (S, dx, dz, dy, kxz, ky) => {
    const ry = 0;
    if (S.type === 'wall' && S.wparts) { placeWall(S, dx, dy, dz, 0, kxz, ky); return; }
    const [sx, sy, sz] = baseScaleOf(S);
    if (S.batch) S.batch.setTransform(S.x + dx, S.t.y + dy, S.z + dz, ry, sx * kxz, sy * ky, sz * kxz);
    else if (S.obj && S.built) { S.obj.position.set(S.x + dx, S.t.y + dy, S.z + dz); S.obj.scale.set(sx * kxz, sy * ky, sz * kxz); }
    if (S.rings) S.rings.position.y = S.t.y + dy;
    if (S.orb) S.orb.position.y = S.t.y + S.def.h * 1.02 + 0.5 + dy;
  };
  const poseTick = (S, dt) => {
    const P = S.pz; if (!P || !P.on) return;
    const h = Math.min(dt, 1 / 30);
    P.vy += (-120 * P.y - 9 * P.vy) * h; P.y += P.vy * h;
    P.vs += (-260 * P.s - 11 * P.vs) * h; P.s += P.vs * h;
    P.vx += (-200 * P.x - 10 * P.vx) * h; P.x += P.vx * h;
    P.vz += (-200 * P.z - 10 * P.vz) * h; P.z += P.vz * h;
    P.s = Math.max(-0.35, Math.min(0.35, P.s));
    const e = Math.abs(P.y) + Math.abs(P.s) + Math.abs(P.x) + Math.abs(P.z) + 0.05 * (Math.abs(P.vy) + Math.abs(P.vs) + Math.abs(P.vx) + Math.abs(P.vz));
    if (e < 0.0015) { P.y = P.vy = P.s = P.vs = P.x = P.vx = P.z = P.vz = 0; P.on = false; poseApply(S, 0, 0, 0, 1, 1); return; }
    poseApply(S, P.x, P.z, P.y, 1 + P.s * 0.5, 1 - P.s);
  };
  // shared trims for upgraded towers (one material per colour for every tower, never one per level-up)
  const TRIM = { gold: new THREE.MeshBasicMaterial({ color: 0xffd34d, toneMapped: false }), ice: new THREE.MeshBasicMaterial({ color: 0xbfe4ff, toneMapped: false }), pink: new THREE.MeshBasicMaterial({ color: 0xff7ad9, toneMapped: false }),
    foot: new THREE.TorusGeometry(0.95, 0.04, 10, 56), halo: [0, 1, 2].map((i) => new THREE.TorusGeometry(1.15 + i * 0.12, 0.03, 10, 56)), orb: new THREE.OctahedronGeometry(0.16, 0) };
  let liveShatters = 0;
  // construction: each hammer beat lands on the rising edge (hot sparks, chips, a shiver through the scaffolding) and grit sifts
  // down off the fresh masonry while the work goes on
  const buildBeat = (S, p) => {
    sfx.hammer?.();
    const y = S.t.y + Math.max(0.3, p * (S.def.h + 0.1)), a = rand(0, 6.283), r = 0.72, x = S.x + Math.cos(a) * r, z = S.z + Math.sin(a) * r;
    hammerHit(x, y, z, Math.cos(a), Math.sin(a), { n: cnt(6) });
    debris(V(x, y, z), { n: 2, speed: 2.5, size: 0.08, colors: [0x8a5a2a, 0x9aa3b0] });
    S.scW = 1;
  };
  const buildTick = (S, p, dt) => {
    if (S.sc && S.scW > 0) { S.scW = Math.max(0, S.scW - dt * 2.5); S.sc.rotation.z = Math.sin(performance.now() * 0.045) * 0.02 * S.scW; S.sc.rotation.x = Math.cos(performance.now() * 0.037) * 0.012 * S.scW; }
    if ((S.dustT = (S.dustT || 0) - dt) > 0) return; S.dustT = 0.1 / fxQ();
    const y = S.t.y + p * (S.def.h + 0.1), a = rand(0, 6.283), r = rand(0.55, 0.8);
    gpuFx.emitMatte(S.x + Math.cos(a) * r, y, S.z + Math.sin(a) * r, Math.cos(a) * 0.35, 0.1, Math.sin(a) * 0.35, rand(0.9, 1.4), rand(0.14, 0.24), 0xa89a80, 1.6, 1.4, 2.2, 0.4);
    if (Math.random() < 0.3) dustAt(S.x, S.t.y, S.z, 2, { r: 0.8, sp: 0.8, life: 1.4, size: 0.35, up: 0.2, a: 0.35 });
  };

  css.textContent += `
  .bd-pal{width:292px;padding:9px;display:none;flex-direction:column;gap:5px;color:#eaf2ff;overflow:hidden}.bd-pal>*{flex:none}
  .bd-pal .bd-list{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column;gap:4px;padding-right:3px;scrollbar-gutter:stable;scrollbar-width:thin;scrollbar-color:rgba(255,211,77,.45) transparent}.bd-pal .bd-list>*{flex:none}
  .bd-pal h4{margin:0 2px 2px;font:900 11.5px system-ui,sans-serif;letter-spacing:.06em;color:#ffd34d;display:flex;justify-content:space-between;align-items:center}.bd-pal h4 span{opacity:.65;font-weight:700;cursor:pointer}
  .bd-upbox{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 9px;border-radius:10px;background:linear-gradient(135deg,rgba(255,211,77,.16),rgba(255,160,50,.08));border:1.5px solid rgba(255,211,77,.55);cursor:pointer;font:700 11px system-ui;color:#fff}
  .bd-upbox:hover{background:linear-gradient(135deg,rgba(255,211,77,.25),rgba(255,160,50,.14))}.bd-upbox.no{border-color:rgba(255,255,255,.28)}
  .bd-upbox b{display:block;font:900 11.5px system-ui;color:#ffd34d;margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.bd-upbox small{display:block;font:600 10px system-ui;color:#cfe0ff;margin-top:1px}
  .bd-quick{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;border-radius:9px;background:rgba(125,255,160,.08);border:1px solid rgba(125,255,160,.3);font:700 10.5px system-ui;color:#cfe0ff}
  .bd-quick button{padding:4px 9px;border-radius:7px;border:0;background:#7dffa0;color:#081610;font:900 10.5px system-ui;cursor:pointer;white-space:nowrap}
  .bd-quick button[disabled]{opacity:.35;cursor:default}
  .bd-card{display:grid;grid-template-columns:28px minmax(0,1fr);min-width:0;box-sizing:border-box;gap:1px 8px;align-items:center;padding:5.5px 8px;border-radius:9px;background:rgba(255,255,255,.055);border:1.5px solid transparent;cursor:pointer;font:600 11.5px system-ui,sans-serif}
  .bd-card.sel{border-color:#ffd34d;background:rgba(255,211,77,.14)}.bd-card.no{opacity:.52}.bd-card:hover{background:rgba(255,255,255,.11)}
  .bd-card .ic{grid-row:1/3;font-size:20px;text-align:center;position:relative}.bd-card .ic u{position:absolute;left:-4px;top:-6px;font:800 8.5px ui-monospace,monospace;text-decoration:none;background:#ffd34d;color:#241a00;border-radius:4px;padding:0 4px}
  .bd-card b{font-size:12.5px;color:#fff}.bd-cost{display:flex;gap:7px;flex-wrap:wrap;font:700 10.5px system-ui,sans-serif}.bd-cost .lack{color:#ff8a7a}
  .bd-card .ic{grid-row:1/4}.bd-card .hd{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:2px 6px;min-width:0}.bd-card .hd b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.bd-card .hd .bd-cost{flex-wrap:nowrap;gap:5px;flex:none;margin-left:auto}.bd-card .lkt{color:#ffb83a;font:800 10.5px system-ui,sans-serif;white-space:nowrap}
  .bd-card .role{font:700 10px system-ui,sans-serif;color:#ffd34d;opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .bd-card.lk{opacity:.5;filter:grayscale(.6)}.bd-card.lk .role{color:#c9cfd8}
  .bd-info{width:300px;padding:10px 12px 9px;border-radius:12px;background:linear-gradient(180deg,rgba(20,28,44,.97),rgba(10,15,26,.97));border:1.5px solid #ffd34d;box-shadow:0 10px 26px rgba(0,0,0,.5);display:none;color:#eaf2ff;z-index:40}
  .bd-info.locked{border-color:#7d8696}.bd-info.locked .st,.bd-info.locked table,.bd-info.locked .sp{filter:grayscale(1);opacity:.7}
  .bd-info h5{margin:0 0 4px;display:flex;justify-content:space-between;align-items:baseline;gap:8px;font:900 13.5px system-ui,sans-serif;color:#fff}.bd-info h5 em{font:800 10.5px system-ui;font-style:normal;color:#ffd34d;text-align:right}.bd-info h5 em.lk{color:#ffb83a}
  .bd-info p{margin:0 0 6px;font:600 11px/1.35 system-ui;color:#cfdcf2}
  .bd-info .st{display:grid;grid-template-columns:1fr 1fr 1fr;gap:3px 10px;font:800 11.5px system-ui;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,.05)}.bd-info .st span{display:block;font:700 9px system-ui;opacity:.62;letter-spacing:.04em;text-transform:uppercase}
  .bd-info .sp{margin:6px 0;font:700 10.5px/1.35 system-ui;color:#9fe0ff}
  .bd-info table{width:100%;border-collapse:collapse;font:700 10.5px system-ui;text-align:center}.bd-info th{font:800 8.5px system-ui;opacity:.6;text-transform:uppercase;padding-bottom:2px}.bd-info td{padding:2px 2px;border-top:1px solid rgba(255,255,255,.08)}
  .bd-info td:first-child{color:#ffd34d;text-align:left}.bd-info td.c{text-align:left;white-space:nowrap}.bd-info td.c span{display:inline-flex;align-items:center;margin-right:3px}.bd-info tr.lk td{opacity:.5}
  .bd-info .ft{margin-top:5px;font:600 9.5px system-ui;opacity:.6;text-align:center}
  .bd-need .ks{font:800 11px system-ui,sans-serif;color:#e8f0ff;opacity:.9}
  .bd-msg{font:600 10px/1.3 system-ui,sans-serif;color:#b8c7e4;padding:2px 4px 0;min-height:26px}.bd-msg.bad{color:#ff9a8a}
  .bd-pal{width:min(324px,calc(100vw / var(--ui,1) - 24px))}
  .bd-pal h4,.bd-card .hd b,.bd-upbox b{font-size:15px}
  .bd-pal h4 button{margin-left:auto;margin-right:8px;padding:4px 8px;border:1px solid #728298;border-radius:6px;background:#1a293e;color:white;font:700 13px system-ui;cursor:pointer}
  .bd-card .role,.bd-card .hd .bd-cost,.bd-card .lkt,.bd-upbox small,.bd-msg,.bd-quick,.bd-quick button{font-size:13px}
  .bd-card .ic{grid-row:1/3}.bd-card .hd .bd-cost{flex-wrap:wrap}
  .bd-tab{--c:#ffd34d;display:none}
  .bd-bar{transform:translate(-50%,-100%);width:56px;background:rgba(8,12,20,.88);border:1.5px solid rgba(255,255,255,.32);border-radius:6px;padding:2px;font:700 10px system-ui,sans-serif;text-align:center;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,.55)}
  .bd-bar.wall{width:44px;border-width:1px}
  .bd-bar span{display:none}.bd-bar.site span{display:block;margin-bottom:2px}
  .bd-bar u{display:block;height:6px;border-radius:3px;background:rgba(255,255,255,.14);overflow:hidden}.bd-bar.wall u{height:5px}
  .bd-bar i{display:block;height:100%;border-radius:3px;background:#7dffa0;width:var(--p,100%);transition:width .08s linear}.bd-bar.mid i{background:#ffd34d}.bd-bar.low{border-color:#ff5a4a;animation:bdLow .8s ease-in-out infinite}.bd-bar.low i{background:#ff5a4a}.bd-bar.hit i{background:#fff}
  @keyframes bdLow{50%{box-shadow:0 0 10px rgba(255,90,74,.75),0 3px 10px rgba(0,0,0,.55)}}
  .bd-bar.site{border-color:#ffd34d;width:96px;padding:2px 4px 3px}.bd-bar.site u{height:5px}.bd-bar.site i{background:#ffd34d}
  .bd-ctx{transform:translate(-50%,-100%);width:max-content}.bd-ctx{display:flex;flex-direction:column;align-items:center;gap:2px}.bd-ctx .in{gap:6px!important;padding:2px 8px 2px 5px!important;font:800 11.5px/1 system-ui,sans-serif!important;border-width:1px!important}.bd-ctx .in b{font-weight:900}.bd-ctx .in em{font:800 10px system-ui;opacity:.7;margin-left:-3px;padding:1px 4px;border-radius:4px;background:rgba(255,255,255,.1)}.bd-ctx kbd{min-width:18px!important;height:18px!important;padding:0 4px!important;font-size:11px!important;border-bottom-width:2px!important;margin-right:2px!important}.bd-ctx .nd{display:flex;gap:4px;padding:1px 6px;border-radius:999px;background:rgba(40,10,10,.82);border:1px solid rgba(255,120,100,.5);font:800 10.5px/1.3 system-ui,sans-serif;color:#ffb3a6}.bd-ctx .nd span{display:inline-flex;align-items:center;gap:1px}.bd-ctx .nd svg{margin-right:2px!important}.bd-ctx .in{display:flex;align-items:center;gap:9px;background:linear-gradient(180deg,rgba(18,28,46,.95),rgba(10,16,28,.95));border:1.5px solid #9fd8ff;border-radius:999px;padding:4px 13px 4px 12px;font:800 12px system-ui,sans-serif;white-space:nowrap;box-shadow:0 6px 16px rgba(0,0,0,.45);text-shadow:0 1px 2px #000}
  .bd-ctx em{font-style:normal;opacity:.75;font-weight:600;margin-left:-3px}.bd-ctx .dc{display:inline-flex;gap:5px;margin-left:2px}.bd-ctx .dc span{display:inline-flex;align-items:center;gap:1px}.bd-ctx .dc .lack{color:#ff8a7a;font-weight:900}.bd-ctx .a.no{opacity:.9}.bd-ctx .a{display:inline-flex;align-items:center;gap:3px}.bd-ctx .a i{width:7px;height:7px;border-radius:50%;display:inline-block;margin-right:2px}
  .bd-ctx kbd,.bd-sel kbd{display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:24px;padding:0 5px;box-sizing:border-box;margin-right:3px;border-radius:6px;background:linear-gradient(180deg,#fff4c4,#ffd34d 60%,#f0b520);color:#241a00;font:900 14px/1 system-ui,sans-serif;border:1px solid #fff3b0;border-bottom:3px solid #a8740a;box-shadow:0 2px 6px rgba(0,0,0,.5)}
  .bd-ctx .go kbd,.bd-sel .go kbd{animation:bdkc 1.4s ease-in-out infinite}
  @keyframes bdkc{50%{transform:translateY(-1px) scale(1.08);box-shadow:0 2px 6px rgba(0,0,0,.5),0 0 14px 3px rgba(255,211,77,.7)}}
  .bd-ctx .no,.bd-sel .no{opacity:.55}.bd-ctx .no kbd,.bd-sel .no kbd{background:linear-gradient(180deg,#c9ced8,#8d95a3);border-color:#d8dde6;border-bottom-color:#4e5562;color:#1b1f27}
  .bd-ctx .m,.bd-sel .m{font-style:normal;color:#ff9a8a;font-weight:800}
  .bd-seal{transform:translate(-50%,-100%);width:max-content;padding:4px 10px;border-radius:9px;background:rgba(70,10,10,.92);border:2px solid #ff4a3a;color:#fff;font:900 13px/1.15 system-ui,sans-serif;letter-spacing:.05em;text-align:center;box-shadow:0 0 16px rgba(255,74,58,.5);animation:bdSeal 1s ease-in-out infinite}.bd-seal small{display:block;font:700 11px system-ui;letter-spacing:0;opacity:.9}@keyframes bdSeal{50%{transform:translate(-50%,-100%) scale(1.06)}}
  .bd-need{transform:translate(-50%,-100%);width:max-content;display:flex;flex-direction:column;align-items:center;gap:2px;padding:3px 9px;border-radius:9px;background:rgba(10,16,28,.88);border:1.5px solid #ff6a5a;font:800 12px system-ui,sans-serif;white-space:nowrap;text-shadow:0 1px 2px #000;box-shadow:0 4px 12px rgba(0,0,0,.4)}
  .bd-need.ok{border-color:rgba(125,255,160,.7);padding:2px 8px;font-size:11px}.bd-need .ok{color:#9dffb8;display:flex;gap:7px;align-items:center}
  .bd-need .why{color:#ffb3a6}.bd-need .miss{display:flex;gap:8px;color:#ff8a7a}.bd-need .miss span{display:inline-flex;align-items:center;gap:2px}
  .bd-card .bd-cost small{color:#ff8a7a;font-weight:900;margin-left:1px}
  .bd-sel{transform:translate(-50%,-100%);width:max-content;min-width:190px;max-width:300px;padding:8px 11px 9px;border-radius:12px;background:linear-gradient(180deg,rgba(18,28,46,.95),rgba(10,16,28,.95));border:1.5px solid var(--c,#9fd8ff);box-shadow:0 8px 22px rgba(0,0,0,.5);font:700 11.5px system-ui,sans-serif;pointer-events:auto;text-shadow:0 1px 2px #000}
  .bd-sel h5{margin:0;display:flex;justify-content:space-between;align-items:baseline;gap:10px;font:900 13.5px system-ui,sans-serif;color:#fff}.bd-sel h5 em{font-style:normal;color:#ffd34d;font-size:12px}
  .bd-sel .hp{position:relative;height:9px;border-radius:5px;background:rgba(255,255,255,.12);margin:6px 0 3px;overflow:hidden}.bd-sel .hp i{position:absolute;inset:0 auto 0 0;width:var(--p);background:linear-gradient(90deg,#4fe08a,#9dffb8);border-radius:5px}.bd-sel .hp.low i{background:linear-gradient(90deg,#ff5a4a,#ff9a7a)}
  .bd-sel .hpt{font:700 10.5px system-ui;opacity:.8}
  .bd-sel .st{display:grid;grid-template-columns:1fr 1fr;gap:3px 12px;margin:6px 0;font:700 11.5px system-ui}.bd-sel .st span{opacity:.72;font-weight:600}
  .bd-sel .acts{display:flex;flex-direction:column;gap:4px;margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,.14)}
  .bd-sel .a{display:flex;align-items:center;gap:5px;cursor:pointer;border-radius:7px;padding:1px 3px}.bd-sel .a:hover{background:rgba(255,255,255,.08)}
  .bd-sel .role{font:700 10px system-ui;color:#ffd34d;opacity:.85;margin-top:1px}.bd-sel .tip{opacity:.6;font:600 10px system-ui;margin-top:5px;text-align:center}`;
  const pal = document.createElement('div'); pal.className = 'wx hi-drawer bd-pal'; ui.appendChild(pal);
  const tab = document.createElement('div'); tab.className = 'wx bd-tab'; tab.dataset.tip = 'Build walls & towers, upgrade the Command Post'; tab.setAttribute('aria-label', 'Build (B)'); tab.innerHTML = cx.tray?.btn ? cx.tray.btn('build', 'Build', 'B') : '<span class="dk-i">🔨</span><span class="dk-k">B</span>'; (cx.tray || ui).appendChild(tab);
  tab.onclick = (e) => { e.stopPropagation(); setOpen(!B.open); };

  // ---------------------------------------------------------------- shared helpers
  const post = () => EC()?.post;
  const unlocked = () => !!post()?.built && !post().dead;
  const lvlPost = { v: 1 };
  const buildR = () => postTierOf(lvlPost.v).buildR; // hexes from the Command Post per tier (12/15/18), the same table the server checks
  const nbrs = (t) => DIRS.map(([a, b]) => getW().map.get((t.q + a) + ',' + (t.r + b))).filter(Boolean);
  const hexW = () => { const p = post(); const n = p && getW().map.get((p.t.q + 1) + ',' + p.t.r); return n ? dist(n.x, n.z, p.t.x, p.t.z) : 1.94; };
  const costHtml = (c) => Object.keys(c).map((k) => { const short = c[k] - (EC().stock[k] || 0); return `<span class="${short > 0 ? 'lack' : ''}" title="${short > 0 ? `need ${short} more ${RES[k].name}` : RES[k].name}">${iconSvg(k, RES[k].color, 12)}${c[k]}${short > 0 ? `<small>−${short}</small>` : ''}</span>`; }).join('');
  const RES_WHERE = {
    wood: 'Chop green forest trees nearby (click or press F)',
    stone: 'Mine grey stone boulders nearby (click or press F)',
    copper: 'Mine 🟠 Copper veins just outside camp or open Chests',
    iron: 'Mine ⚙️ Iron veins in mid-ring hills or clear Guard Camps',
    silver: 'Mine 🪙 Silver in outer highlands or slay a Mini-Boss',
    gold: 'Mine 👑 Gold near outer portals or slay Mini-Bosses / Bosses',
  };
  const missingTip = (c) => {
    const miss = Object.keys(c).find((k) => (EC().stock[k] || 0) < c[k]);
    return miss ? `🔍 Missing ${RES[miss].name}: ${RES_WHERE[miss]}` : 'Materials collected';
  };
  const costText = (c) => Object.keys(c).map((k) => {
    const have = EC().stock[k] || 0, need = c[k], col = have >= need ? '#7dffa0' : '#ff8a7a';
    return `<span style="color:${col}">${iconSvg(k, RES[k].color, 11)}${have}/${need} ${RES[k].name}</span>`;
  }).join(' · ');
  const costMini = (c) => Object.keys(c).map((k) => `<span style="color:#cfe6ff">${iconSvg(k, RES[k].color, 12)}${c[k]}</span>`).join(' ');
  // compact cost with what's missing: icon + amount, or a red −N for each short resource
  const costDef = (c) => `<span class="dc" title="need ${lack(c)}">${Object.keys(c).map((k) => { const short = c[k] - (EC().stock[k] || 0); return short > 0 ? `<span class="lack">${iconSvg(k, RES[k].color, 12)}−${short}</span>` : `<span>${iconSvg(k, RES[k].color, 12)}${c[k]}</span>`; }).join('')}</span>`;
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
      ...WALL_FILES.map((f) => castleBatch.ensure(f, { cap: WALL_CAP })),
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
    if (guest() && (!src || src === 'chain')) { bus.ask('b:place', { q: t.q, r: t.r, type }); sfx.ping?.(1); return true; }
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
  // ---------------------------------------------------------------- castle-wall auto-tiling (KayKit Medieval Hexagon wall kit)
  // Every wall hex renders ONE piece picked from the set of hexes it connects to (walls on the same level, plus towers and the Command Post):
  // none → a small round tower · one → end cap (round tower + a half curtain reaching the shared hex edge) · two opposite → wall_straight ·
  // two 120° apart → wall_corner_A · two 60° apart → wall_corner_B · three or more → a tower hub with half curtains to each.
  // The kit pieces run from the hex centre to the middle of a hex edge (edge midpoint at 1.0 in kit units), so neighbouring pieces meet on
  // their shared edge and a chain reads as one curtain that zig-zags along the grid. Placing, losing or salvaging a wall re-tiles it and its neighbours.
  const WALL_TOWER = 'building_tower_base_blue.gltf', WALL_CAP = 360;
  const WALL_FILES = ['wall_straight.gltf', 'wall_corner_A_outside.gltf', 'wall_corner_A_inside.gltf', 'wall_corner_B_outside.gltf', 'wall_corner_B_inside.gltf', WALL_TOWER];
  // kit arm directions as atan2(z, x): straight 0/180°, corner A 180/−60°, corner B 180/−120° (measured from the .bin vertices). Battlements, also measured:
  // wall_straight carries them on its local +z face; *_outside corners on the convex side of the bend, *_inside corners on the concave side.
  const KIT_ARMS = { 'wall_straight.gltf': [Math.PI, 0], 'wall_corner_A_outside.gltf': [Math.PI, -Math.PI / 3], 'wall_corner_B_outside.gltf': [Math.PI, -2 * Math.PI / 3], 'wall_corner_A_inside.gltf': [Math.PI, -Math.PI / 3], 'wall_corner_B_inside.gltf': [Math.PI, -2 * Math.PI / 3] };
  let dirAngC = null;
  const dirAng = (k) => {
    if (!dirAngC) { const W = getW(), t = post()?.t || W?.tiles.find((q) => DIRS.every(([a, b]) => W.map.get((q.q + a) + ',' + (q.r + b)))); if (!t) return k * Math.PI / 3; dirAngC = DIRS.map(([a, b]) => { const n = W.map.get((t.q + a) + ',' + (t.r + b)); return n ? Math.atan2(n.z - t.z, n.x - t.x) : 0; }); }
    return dirAngC[k];
  };
  const uv = (k) => { const a = dirAng(k); return [Math.cos(a), Math.sin(a)]; };
  const angDiff = (a, b) => { let d = (a - b) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d); };
  // the rotation that lays a kit piece's two arms onto two world directions (for a corner there is exactly one)
  const armsRy = (file, b1, b2) => { const [a1, a2] = KIT_ARMS[file]; for (const [x, y] of [[b1, b2], [b2, b1]]) { const ry = a1 - x; if (angDiff(a2 - ry, y) < 0.2) return ry; } return a1 - b1; };
  // a straight piece along arm angle a, rotated so its battlements (local +z) face the side of N
  const straightRy = (a, N) => { const px = -Math.sin(a), pz = Math.cos(a), sg = px * N[0] + pz * N[1] >= 0 ? 1 : -1; return Math.PI / 2 - Math.atan2(pz * sg, px * sg); };
  // pieces (world offsets from the hex centre) for a wall whose connected directions are dirs (tw: those that are towers / the Command Post).
  // O = { N, entry }: N is the chain's outer side at this hex (battlements face it), entry the direction the chain arrives from
  const wallSpec = (dirs, lvl = 1, tw = [], O = { N: [0, 1], entry: -1 }) => {
    const s = hexW() / 2, mul = 1.05 ** (lvl - 1), sy = 1.18 * mul, sz = s * mul, N = O.N;
    const tower = (k = 1) => ({ file: WALL_TOWER, ox: 0, oz: 0, ry: 0, sx: 0.56 * k * mul, sy: 0.9 * k * mul, sz: 0.56 * k * mul });
    const half = (d, off, len, k = 1) => { const a = dirAng(d); return { file: 'wall_straight.gltf', ox: Math.cos(a) * off, oz: Math.sin(a) * off, ry: straightRy(a, N), sx: len, sy: sy * k, sz: sz * k }; };
    const stub = (d) => half(d, s * 0.5, s * 0.5 * mul);
    // the wall runs on into a tower: a collar bridges the strip between the hex edge and the tower's rim (no end cap on that side)
    const collar = (d) => { const e = s * 0.42; return half(d, s + e / 2, e / 2 + 0.04, 0.97); };
    const collars = tw.map(collar);
    if (!dirs.length) return [tower(1.05)];
    if (dirs.length === 1 && tw.includes(dirs[0])) { const a = dirAng(dirs[0]); return [{ file: 'wall_straight.gltf', ox: 0, oz: 0, ry: straightRy(a, N), sx: s * mul, sy, sz }, { ...tower(0.85), ox: -Math.cos(a) * s * 0.92, oz: -Math.sin(a) * s * 0.92 }, ...collars]; }
    if (dirs.length === 1) return [tower(1), stub(dirs[0])];
    if (dirs.length === 2) {
      const st = Math.min((dirs[1] - dirs[0] + 6) % 6, (dirs[0] - dirs[1] + 6) % 6), b1 = dirAng(dirs[0]), b2 = dirAng(dirs[1]);
      if (st === 3) return [{ file: 'wall_straight.gltf', ox: 0, oz: 0, ry: straightRy(b1, N), sx: s * mul, sy, sz }, ...collars];
      if (window.__wallKit === 'angled') { const e = s * (st === 2 ? 0.24 : 0.55); return [half(dirs[0], (s - e) / 2, (s + e) / 2 * mul), half(dirs[1], (s - e) / 2, (s + e) / 2 * mul, 1.004), ...collars]; }
      // battlements on the concave side of the bend → the *_inside piece, on the convex side → *_outside: so the parapet never changes face
      const [u1, u2] = [uv(dirs[0]), uv(dirs[1])], concave = N[0] * (u1[0] + u2[0]) + N[1] * (u1[1] + u2[1]) > 0;
      const file = `wall_corner_${st === 2 ? 'A' : 'B'}_${concave ? 'inside' : 'outside'}.gltf`;
      return [{ file, ox: 0, oz: 0, ry: armsRy(file, b1, b2), sx: s * mul, sy, sz }, ...collars];
    }
    return [tower(1.12), ...dirs.map((d) => { const q = stub(d), a = dirAng(d); return { ...q, ry: straightRy(a, N) }; }), ...collars];
  };
  // which directions a wall at t joins: walls (or, for previews, any hex isWall says is one) on the same level, towers, the Command Post
  const wallDirs = (t, isWall) => {
    const out = [], W = getW(), p = post(); out.tw = [];
    for (let k = 0; k < 6; k++) {
      const n = W.map.get((t.q + DIRS[k][0]) + ',' + (t.r + DIRS[k][1])); if (!n || n.lv !== t.lv) continue;
      const N = byTile.get(n);
      if (isWall ? isWall(n) : (N && N.type === 'wall' && N.built && !N.dead)) out.push(k);
      else if ((N && N.type !== 'wall' && N.built && !N.dead) || (p?.built && !p.dead && p.t === n)) { out.push(k); out.tw.push(k); }
    }
    return out;
  };
  // one outer side per connected wall chain: walk the chain once (DFS from an end), take each hex's direction of travel, and pick the side
  // (left or right of travel, the same for the whole chain) whose normals point away from the Command Post on average. Then the battlements
  // sit on one continuous face along every straight, turn and branch.
  const chainOf = (t0, isWall) => {
    const W = getW(), isW = (n) => (isWall ? isWall(n) : !!byTile.get(n) && byTile.get(n).type === 'wall' && byTile.get(n).built && !byTile.get(n).dead);
    const nb = (t) => { const o = []; for (let k = 0; k < 6; k++) { const n = W.map.get((t.q + DIRS[k][0]) + ',' + (t.r + DIRS[k][1])); if (n && n.lv === t.lv && isW(n)) o.push([k, n]); } return o; };
    const comp = [t0], seen = new Set([t0]);
    for (let i = 0; i < comp.length && comp.length < 400; i++) for (const [, n] of nb(comp[i])) if (!seen.has(n)) { seen.add(n); comp.push(n); }
    const start = comp.find((t) => nb(t).length <= 1) || t0, info = new Map(), stack = [[start, -1]];
    while (stack.length) { const [t, pd] = stack.pop(); if (info.has(t)) continue; info.set(t, { pd }); for (const [k, n] of nb(t)) if (!info.has(n)) stack.push([n, (k + 3) % 6]); }
    const p = post()?.t, travel = (t, I) => {
      const dirs = wallDirs(t, isWall), e = I.pd >= 0 ? I.pd : dirs.length === 2 ? (dirs.find((k) => dirs.tw.includes(k)) ?? dirs[0]) : -1;
      const out = dirs.filter((k) => k !== e); let x = 0, z = 0;
      if (e >= 0) { const u = uv(e); x -= u[0]; z -= u[1]; }
      if (out.length === 1 || (out.length && e < 0)) { const u = uv(out[0]); x += u[0]; z += u[1]; }
      const l = Math.hypot(x, z) || 1; return [x / l, z / l];
    };
    let sum = 0; for (const [t, I] of info) { I.tv = travel(t, I); if (p) sum += -I.tv[1] * (t.x - p.x) + I.tv[0] * (t.z - p.z); }
    const sg = sum >= 0 ? 1 : -1; for (const I of info.values()) I.N = [-I.tv[1] * sg, I.tv[0] * sg];
    return info;
  };
  const wallSpecAt = (t, isWall, lvl, chain) => { const d = wallDirs(t, isWall), I = (chain || chainOf(t, isWall)).get(t); return wallSpec(d, lvl, d.tw, I ? { N: I.N, entry: I.pd } : undefined); };  // lay a wall's pieces around its hex centre, with a pose (spring offset / quake jitter / squash) applied to the whole set
  const placeWall = (S, dx = 0, dy = 0, dz = 0, dr = 0, kxz = 1, ky = 1) => {
    if (!S.wparts) return; const c = Math.cos(dr), sn = Math.sin(dr);
    for (const q of S.wparts) { if (!q.h) continue; const ox = q.ox * c + q.oz * sn, oz = -q.ox * sn + q.oz * c; q.h.setTransform(S.x + ox * kxz + dx, S.t.y + dy, S.z + oz * kxz + dz, q.ry + dr, q.sx * kxz, q.sy * ky, q.sz * kxz); }
  };
  const wallMain = (S) => S.wparts?.[0] || wallSpecAt(S.t, null, S.level)[0];
  const retile = (S, force, chain) => {
    if (S.type !== 'wall' || !S.built || S.dead || S.removed) return;
    const dirs = wallDirs(S.t), parts = wallSpecAt(S.t, null, S.level, chain);
    S.links = dirs.filter((k) => { const n = getW().map.get((S.t.q + DIRS[k][0]) + ',' + (S.t.r + DIRS[k][1])); return byTile.get(n)?.type === 'wall'; }).length;
    const key = parts.map((q) => `${q.file}:${q.ry.toFixed(2)}:${q.ox.toFixed(2)}:${q.oz.toFixed(2)}:${q.sy.toFixed(2)}`).join('|');
    if (!force && key === S.wkey) return; S.wkey = key;
    const ver = (S.wver = (S.wver || 0) + 1), old = S.wparts || [];
    Promise.all(parts.map((q) => castleBatch.add(q.file, S.x + q.ox, S.t.y, S.z + q.oz, q.ry, q.sx, q.sy, q.sz, { cap: WALL_CAP }))).then((hs) => {
      if (ver !== S.wver || S.removed || S.dead) { for (const h of hs) h?.remove(); return; }
      for (const q of old) q.h?.remove(); // the old pieces go only once the new ones are in: no flicker, no leftovers
      S.wparts = parts.map((q, i) => ({ ...q, h: hs[i] })); placeWall(S);
      if (S.obj) { things.remove(S.obj); S.obj = null; }
    });
  };
  // a change anywhere in a chain can turn its outer side, so the whole chain is re-tiled (unchanged pieces are skipped by their key)
  const retileChain = (t, force) => { const ch = chainOf(t); for (const tt of ch.keys()) { const N = byTile.get(tt); if (N) retile(N, force && tt === t, ch); } };
  const retileNbrs = (t) => { for (const n of nbrs(t)) { const N = byTile.get(n); if (N && N.type === 'wall' && N.built && !N.dead) retileChain(n); } };
  const retileAround = (S) => { retileChain(S.t); retileNbrs(S.t); };  const mkVisual = async (S) => {
    const { t, def } = S; await warm;
    const o = await prep(S.type === 'wall' ? wallMain(S).file : def.file, true), sc = await prep('building_scaffolding.gltf', true);
    if (S.removed) return;
    if (S.type === 'wall') { const m = wallMain(S); o.scale.set(m.sx, m.sy, m.sz); o.rotation.y = m.ry; o.position.set(t.x + m.ox, t.y, t.z + m.oz); } else o.scale.setScalar(def.sc);
    if (S.type !== 'wall') o.position.set(t.x, t.y, t.z); sc.position.set(t.x, t.y, t.z); sc.scale.set(1, def.h / 3.2 + 0.25, 1); S.obj = o; S.sc = sc; things.add(o); things.add(sc);
    S.below = new THREE.Plane(V(0, -1, 0), t.y + 0.01); S.above = new THREE.Plane(V(0, 1, 0), -t.y - 0.01); clipSet(o, S.below); clipSet(sc, S.above); S.ready = true;
    if (S.fin) finish(S);
  };
  const baseScaleOf = (S) => {
    const mul = 1.05 ** (S.level - 1);
    return S.type === 'wall' ? [0.95 * mul, 1.3 * mul, 1.19 * mul] : [S.def.sc * mul, S.def.sc * mul, S.def.sc * mul];
  };
  const swapToBatch = (S) => {
    if (S.type === 'wall') { retile(S, true); return; }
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
    const { t } = S; if (S.obj) clipSet(S.obj, null); S.built = true; S.hp = S.max; S.cd = 0.4;
    // the scaffolding comes down: it sinks and folds into the ground while a few planks tumble off it
    if (S.sc) {
      const sc = S.sc, sy0 = sc.scale.y; S.sc = null; let k = 0;
      debris(V(t.x, t.y + S.def.h * 0.6, t.z), { n: cnt(8), speed: 3.5, size: 0.13, colors: [0x8a5a2a, 0x6b4a2a, 0xa0703a], up: 0.8 });
      spawn({ update(dt) { k = Math.min(1, k + dt / 0.45); sc.scale.y = sy0 * (1 - k * k); sc.position.y = t.y - k * 0.2; sc.rotation.z = Math.sin(k * 14) * 0.04 * (1 - k); if (k >= 1) { things.remove(sc); return false; } return true; } });
    }
    swapToBatch(S);
    // the finished moment: the building drops its last few cm onto its footing (spring squash + settle bounce), a skirt of dust rolls
    // out along the ground and a short warm light
    sfx.boom?.(0.3);
    kick(S, { lift: -2.2, squash: 2.2 });
    ring(V(t.x, t.y + 0.1, t.z), { r: 2.4, color: 0xffe2a8, life: 0.55, mult: 1.3 });
    dustAt(t.x, t.y, t.z, cnt(16), { r: 0.9, sp: 3.0, life: 2.0, size: 0.55, up: 0.3 });
    flash(V(t.x, t.y + 1.6, t.z), { color: 0xffe2b0, k: 5, life: 0.35, dist: 6 });
    if (S.type === 'wall') joinWalls(S); else retileNbrs(S.t); // a finished tower also becomes something walls join
    C()?.refreshFlow?.(); emit('built', { id: S.id });
  };
  const joinWalls = (S) => retileAround(S);

  // ---------------------------------------------------------------- damage, ruin, repair, upgrade, salvage
  const hitS = (S, d) => {
    if (!S.built || S.dead) return;
    // Connected castle walls reinforce each other: up to 20% damage reduction for a linked wall curtain
    const links = S.type === 'wall' ? Math.min(FXK.wallLinkMax, S.links || 0) : 0;
    S.hp -= d * (1 - links * FXK.wallLink); S.hurt = 0.15;
    // flinch: the blow squashes and rocks the building on its spring; heavy blows knock grit and chips off it
    const k = Math.min(1, Math.max(0.25, d / S.max * 9));
    kick(S, { squash: 1.1 * k, sway: 0.7 * k });
    if ((S.chipT || 0) < performance.now()) {
      S.chipT = performance.now() + 220; const a = rand(0, 6.283), hy = S.t.y + rand(0.4, Math.max(0.6, S.def.h * 0.7));
      hammerHit(S.x + Math.cos(a) * 0.6, hy, S.z + Math.sin(a) * 0.6, Math.cos(a), Math.sin(a), { n: 2, col: 0xffc890 });
      debris(V(S.x + Math.cos(a) * 0.6, hy, S.z + Math.sin(a) * 0.6), { n: k > 0.6 ? 3 : 1, speed: 3, size: 0.09, colors: [0x8a8f98, 0x6d7683] });
    }
    if (S.hp <= 0) destroy(S);
  };
  const removeVisual = (S) => { S.removed = true; if (S.wparts) { for (const q of S.wparts) q.h?.remove(); S.wparts = null; } S.wver = (S.wver || 0) + 1; if (S.batch) { S.batch.remove(); S.batch = null; } if (S.obj) { things.remove(S.obj); S.obj = null; } if (S.sc) { things.remove(S.sc); S.sc = null; } if (S.pillar) { S.pillar.remove(); S.pillar = null; } for (const s of S.segs) s.remove(); S.segs.length = 0; if (S.orb) { things.remove(S.orb); S.orb = null; } if (S.rings) { things.remove(S.rings); S.rings = null; } };
  // losing any piece re-tiles the walls around it (a gap in a curtain turns its neighbours into end caps)
  const unSolid = (S) => { byTile.delete(S.t); S.t.solid = false; B.list.splice(B.list.indexOf(S), 1); retileNbrs(S.t); };
  const destroy = (S) => {
    S.dead = true; const { t } = S, v = V(t.x, t.y + 1, t.z), tall = S.type === 'wall' ? 1.5 : S.def.h;
    (sfx.ruin || sfx.boom)?.({ x: S.x, z: S.z }); shake(S.type === 'wall' ? 0.2 : 0.45);
    unSolid(S); C()?.refreshFlow?.(); emit('dead', { id: S.id });
    // the collapse: the building itself breaks into its own textured chunks (shatter), a crack of grit, a dust column that climbs
    // and spreads, a skirt of dust rolling out along the ground, then the rubble settles into place as the chunks come to rest
    const wm = S.type === 'wall' ? wallMain(S) : null, file = wm ? wm.file : S.def.file;
    const [sx, sy, sz] = wm ? [wm.sx, wm.sy, wm.sz] : baseScaleOf(S), ry = wm ? wm.ry : 0;
    if (liveShatters < 4) {
      liveShatters++;
      prep(file, true).then((o) => {
        removeVisual(S);
        o.position.set(S.x, t.y, S.z); o.scale.set(sx, sy, sz); o.rotation.y = ry; things.add(o);
        const fx = shatter(o, { origin: V(S.x + rand(-0.3, 0.3), t.y + tall * 0.25, S.z + rand(-0.3, 0.3)), speed: 3.2, up: 0.42, life: 6.5, groundY: t.y, cells: S.type === 'wall' ? 3.5 : 5 });
        things.remove(o);
        after(6.7, () => { liveShatters--; fx.stop?.(); o.traverse((m) => { for (const mt of [].concat(m.material || [])) mt?.dispose?.(); }); });
      }).catch(() => { liveShatters--; removeVisual(S); });
    } else removeVisual(S);
    sparks(v, { n: cnt(14), speed: 5, color: 0xffc890, mult: 3, life: 0.6, size: 0.6, bounce: 0.35 });
    debris(v, { n: cnt(S.type === 'wall' ? 8 : 14), speed: 4.5, size: 0.16, colors: [0x8a8f98, 0x6d7683, 0x6b4a2a] });
    dustAt(S.x, t.y, S.z, cnt(18), { r: 0.6, sp: 3.6, life: 2.4, size: 0.7, up: 0.5, a: 0.6 });
    const nc = cnt(S.type === 'wall' ? 7 : 12);
    for (let i = 0; i < nc; i++) {
      const hk = i / nc, a = rand(0, 6.283), r = rand(0.1, 0.7);
      gpuFx.emitMatte(S.x + Math.cos(a) * r, t.y + 0.3 + hk * tall * 0.8, S.z + Math.sin(a) * r, Math.cos(a) * 0.5, rand(1.2, 2.4) * (0.6 + hk), Math.sin(a) * 0.5,
        rand(2.6, 3.6), rand(0.7, 1.0) * (0.8 + hk * 0.5), hk > 0.6 ? 0x8a8070 : hk > 0.3 ? 0x6e655a : 0x4a4038, -0.25, 1.1, 2.4, rand(0.55, 0.75));
    }
    after(0.55, () => placeRubble(t, S, true));
  };
  const clearRubble = (t) => { const r = rubble.get(t); if (r) { things.remove(r); rubble.delete(t); } };
  const missing = (S) => 1 - S.hp / S.max;
  const repairCost = (S) => { const c = {}, base = S.post ? { wood: 10, stone: 10 } : S.def.cost; for (const k of Object.keys(base)) { const n = Math.ceil(base[k] * 0.6 * missing(S) * S.level); if (n > 0) c[k] = n; } return c; };
  const upgCost = (S) => { const c = {}; for (const k of Object.keys(S.def.cost)) c[k] = Math.ceil(S.def.cost[k] * S.level); const a = S.type === 'wall' ? 1 : 2; if (S.level === 1) c.iron = (c.iron || 0) + a; else c.gold = (c.gold || 0) + a; return c; };
  const repairFx = (S) => {
    const grp = S.type === 'wall' ? wallGroup(S) : [S];
    let j = 0;
    for (const W of grp) {
      if (W.hp >= W.max - 1) continue;
      W.hp = W.max;
      // craftsmanship: a few hammer blows land around the building (hot sparks skip off the stone, grit puffs, it rings on its spring),
      // then the mended stone settles with a soft green-white glint
      const blows = W === S ? 3 : 2, d0 = Math.min(0.5, j++ * 0.06);
      for (let b = 0; b < blows; b++) after(d0 + b * 0.15, () => {
        if (W.dead) return; const a = rand(0, 6.283), hy = W.t.y + rand(0.35, Math.max(0.5, (W.def?.h || 1.5) * 0.75));
        hammerHit(W.x + Math.cos(a) * 0.62, hy, W.z + Math.sin(a) * 0.62, Math.cos(a), Math.sin(a), { n: cnt(7) });
        kick(W, { squash: 0.35, sway: 0.25, dir: a + Math.PI }); if (W === S && b > 0) sfx.hammer?.();
      });
      after(d0 + blows * 0.15 + 0.05, () => { if (!W.dead) sparks(V(W.x, W.t.y + 1, W.z), { n: cnt(W === S ? 10 : 5), speed: 2.2, color: 0x9dffb8, mult: 3, life: 0.6, grav: -1.5, size: 0.6, streak: 0, bounce: 0 }); });
    }
    worldText(V(S.x, S.t.y + 2.2, S.z), grp.length > 1 ? 'WALL LINE REPAIRED' : 'REPAIRED', '#9dffb8');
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
  // upgraded towers wear glowing rings: a foot ring from level 2, floating spinning halos on top (one at level 2, two at level 3).
  // New trims are forged in place: each halo drops from above and springs onto its orbit (scale overshoot), never just appears.
  const addRings = (S) => {
    if (!S.rings) { S.rings = new THREE.Group(); S.rings.position.set(S.x, S.t.y, S.z); things.add(S.rings); S.halos = []; const f = new THREE.Mesh(TRIM.foot, TRIM.gold); f.rotation.x = Math.PI / 2; f.position.y = 0.08; f.userData.g = 0; S.rings.add(f); S.foot = f;
      spawn({ update(dt) {
        if (S.removed || S.dead) return false;
        S.halos.forEach((p, i) => { p.rotation.y += dt * (0.9 + i * 0.5) * (i % 2 ? -1 : 1); });
        for (const p of [S.foot, ...S.halos]) {
          const u = p.userData; if (u.g >= 1) continue;
          u.g = Math.min(1, u.g + dt / 0.75); const e = u.g, sp = 1 + Math.sin(e * 9) * 0.35 * (1 - e) ** 2 - (1 - Math.min(1, e * 3)) * 0.9;
          p.scale.setScalar(Math.max(0.001, sp)); if (u.y0 != null) p.position.y = u.y0 + (1 - Math.min(1, e * 1.6)) ** 2 * 1.8;
        }
        return true;
      } }); }
    const lv3 = S.level >= 3, mat = lv3 ? TRIM.ice : TRIM.gold; S.foot.material = mat;
    const i = Math.min(2, S.halos.length), h = new THREE.Mesh(TRIM.halo[i], mat), pv = new THREE.Group();
    h.rotation.x = Math.PI / 2; pv.add(h); pv.position.y = 0.7 + i * 0.5; pv.rotation.set(0.25 * (i % 2 ? -1 : 1), i * 1.7, 0.16 * (i % 2 ? 1 : -1)); pv.userData = { g: 0, y0: pv.position.y }; pv.scale.setScalar(0.001); S.rings.add(pv); S.halos.push(pv);
    if (lv3) S.halos.forEach((p) => { p.children[0].material = mat; });
  };
  const lvlUp = (S) => {
    const old = S.max; S.level++; S.max = Math.round(S.def.hp * LVL_HP[S.level - 1]); S.hp += S.max - old;
    if (S.type === 'wall') retile(S, true);
    else if (S.batch) { const [sx, sy, sz] = baseScaleOf(S); S.batch.setTransform(S.x, S.t.y, S.z, 0, sx, sy, sz); }
    else if (S.obj) S.obj.scale.multiplyScalar(1.05);
    if (S.type !== 'wall' && !S.orb) { S.orb = new THREE.Mesh(TRIM.orb, TRIM.gold); S.orb.position.set(S.x, S.t.y + S.def.h * 1.02 + 0.5, S.z); things.add(S.orb); }
    if (S.orb) S.orb.material = S.level === 3 ? TRIM.pink : TRIM.gold;
    if (S.type !== 'wall') addRings(S);
    (sfx.upgrade || sfx.thud)?.(S.type, { x: S.x, z: S.z });
    // the tower gathers itself (squash), then surges up on its spring with a stretch and settles taller; sparks shower off the top,
    // a ring of dust rolls out from the footing and a warm light flares for a beat while the new trims fall into orbit
    const top = S.t.y + (S.def.h || 1.5), col = S.level >= 3 ? 0xbfe4ff : 0xffd34d;
    kick(S, { squash: 1.6, lift: -0.6 });
    after(0.13, () => {
      if (S.dead) return;
      kick(S, { lift: 4.2, squash: -3.4 });
      flash(V(S.x, top + 0.4, S.z), { color: col, k: 9, life: 0.45, dist: 7 });
      sparks(V(S.x, top, S.z), { n: cnt(26), speed: 6.5, dir: V(0, 1, 0), cone: 0.55, color: S.level >= 3 ? 0xd8f0ff : 0xffe08a, mult: 3.5, life: 1.0, size: 0.8, bounce: 0.35 });
      const n = cnt(16);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283, r = 0.85;
        gpuFx.emitGlow(S.x + Math.cos(a) * r, S.t.y + 0.2, S.z + Math.sin(a) * r, -Math.sin(a) * 1.6, rand(2.2, 3.4), Math.cos(a) * 1.6, rand(0.9, 1.3), 0.14, col, 2.4, -0.6, 1.4, -0.5);
      }
      ring(V(S.x, S.t.y + 0.1, S.z), { r: 2.6, color: 0xffe2a8, life: 0.6, mult: 1.4 });
      dustAt(S.x, S.t.y, S.z, cnt(12), { r: 0.9, sp: 2.6, life: 1.8, size: 0.5 });
    });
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
    worldText(V(S.x, S.t.y + 1.8, S.z), full ? 'CANCELLED' : 'SALVAGED', '#ffb83a'); C()?.refreshFlow?.();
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
    worldText(V(p.t.x, p.t.y + 3.6, p.t.z), `TIER ${lvlPost.v} · ${tier.name.toUpperCase()}`, '#ffd34d');
    toast(`<b>🏰 Command Post → Tier ${lvlPost.v} ${tier.name}!</b> · ${tier.desc}`, '#7dffa0');
    C()?.onPostTierUp?.(lvlPost.v); lblWatch.at = performance.now() / 1000;
    renderPal(true);
  };
  // the next base tier, priced for the squad when progression.js offers postUpCost(tier, teamSize) (fallback: the flat POST_UP table)
  const upAt = (lv) => { const b = POST_UP[lv]; if (!b) return null; const n = C()?.teamSize?.() || C()?.players?.length || 1, c = typeof PROG.postUpCost === 'function' ? PROG.postUpCost(lv + 1, n) : null; return c ? { ...b, cost: c } : b; };
  // the squad Citadel gate (sim/progression citadelGate): Lv 2 towers vs active lanes; { ok, need, want, text }
  const tierGate = () => {
    if (lvlPost.v !== 2) return { ok: true, need: 0, want: 0, text: '', progress: '' };
    const wave = C().waveInfo();
    return PROG.citadelGate({ teamSize: C().teamSize(), lv2Towers: B.list.filter((s) => s.built && !s.dead && s.type !== 'wall' && s.level >= 2).length, lanes: wave.activeLanes, wave: wave.n });
  };
  const postRequirements = () => {
    const up = upAt(lvlPost.v); if (!up) return null;
    const gate = tierGate();
    return { ...up, gate, ready: unlocked() && gate.ok && EC().canPay(up.cost) };
  };
  const upgradePost = (src) => {
    const nx = upAt(lvlPost.v); if (!nx || !unlocked()) return;
    const gt = tierGate(); if (!gt.ok) { if (!src) { sfx.thud?.(); toast(`<b>🔒 ${nx.name}</b> · ${gt.text}`, '#ffb83a'); } return; }
    if (!EC().canPay(nx.cost)) { if (!src) { sfx.thud?.(); toast(`<b>Need resources for Tier ${lvlPost.v + 1} ${nx.name}</b> · ${lack(nx.cost)}`, '#ff8a7a'); } return; }
    if (guest() && !src) { bus.ask('b:upost'); return; }
    EC().pay(nx.cost); lvlPost.v++; EC().upgradePost(nx.hpBonus || 1000, lvlPost.v); postLvlFx(); emit('postlvl', { v: lvlPost.v });
  };

  // ---------------------------------------------------------------- what each tower does: one set of numbers, derived from TYPES + the firing code (FXK, LVL_*, mods)
  const pct = (f) => Math.round(f * 1000) / 10;
  const towerStats = (type, lvl = 1) => {
    const d = TYPES[type], m = C()?.mods || {}, L = lvl - 1;
    const st = { type, lvl, hp: Math.round(d.hp * LVL_HP[L]), dmg: 0, rate: 0, range: 0, dps: 0, role: '', what: '', special: '', key: '' };
    if (d.range) { st.range = d.range + L * FXK.rangePerLvl + (m.towerRange || 0); st.rate = d.rate * (m.towerRate || 1); }
    if (d.dmg) { st.dmg = d.dmg * LVL_DMG[L] * (m.towerDmg || 1); st.dps = st.dmg * st.rate; }
    if (type === 'wall') { st.role = 'Maze wall · blocks paths'; st.what = 'Mobs walk around open routes and only chew walls when sealed in.'; st.special = `Joined walls link into a curtain: −${pct(FXK.wallLink)}% damage per link (max −${pct(FXK.wallLink * FXK.wallLinkMax)}%)`; }
    else if (type === 'arrow') { st.role = 'Single target · fast shots'; st.what = 'Fires a steady stream of arrows at the closest mob.'; st.special = 'Always targets the nearest enemy'; }
    else if (type === 'cannon') { st.role = 'Splash · heavy shells'; st.what = 'Lobs explosive shells at the biggest clump of mobs.'; st.special = `Blast radius ${FXK.splashR} m (edges take −${pct(FXK.splashFall)}%)`; }
    else if (type === 'frost') { st.role = 'Area pulse · slows'; st.what = 'Pulses frost through everything in range, chilling the whole crowd.'; st.special = `Hits every mob in range · slows ${pct(FXK.slow)}% for ${FXK.slowT}s`; }
    else if (type === 'spire') { st.role = `Chain lightning ×${FXK.chainJumps + 1}`; st.what = 'Lightning leaps from mob to mob, hunting elites first.'; st.special = `Jumps ${FXK.chainJumps}× within ${FXK.chainR} m (−${pct(1 - FXK.chainFall)}% per jump) · elites take ×${FXK.eliteMul}`; let k = 0; for (let i = 0; i <= FXK.chainJumps; i++) k += FXK.chainFall ** i; st.chainTotal = st.dmg * k; }
    else if (type === 'sanctuary') { st.role = 'Heals heroes & repairs'; st.what = 'A warm aura that patches up heroes and buildings nearby.'; st.heal = FXK.healHero[0] + FXK.healHero[1] * lvl; st.fix = FXK.healBuild[0] + FXK.healBuild[1] * lvl; st.special = `Every ${(1 / st.rate).toFixed(1)}s: heroes +${pct(st.heal)}% HP · buildings +${pct(st.fix)}% HP`; }
    else if (type === 'mortar') { st.role = 'Long range · cluster splash'; st.what = 'Hurls flaming boulders that burst into a cluster of blasts.'; st.special = `Main blast ${FXK.mortarR} m + 2 bursts ${FXK.clusterR} m at ${pct(FXK.clusterMul)}% damage`; }
    return st;
  };
  const f1 = (v) => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10);
  // the shared stat grid: palette detail panel, ghost chip and the selected-building card all read from it
  const statGrid = (st) => {
    if (st.type === 'wall') return `<div><span>HP</span> ${st.hp}</div><div><span>Damage</span> —</div>`;
    if (st.type === 'sanctuary') return `<div><span>Heal</span> ${pct(st.heal)}%/pulse</div><div><span>Pulse</span> ${f1(st.rate)}/s</div><div><span>Range</span> ${f1(st.range)} m</div><div><span>HP</span> ${st.hp}</div>`;
    return `<div><span>Damage</span> ${f1(st.dmg)}${st.type === 'spire' ? ` (×${FXK.chainJumps + 1}: ${Math.round(st.chainTotal)})` : ''}</div><div><span>Rate</span> ${f1(st.rate)}/s</div><div><span>DPS</span> ~${Math.round(st.dps)}${st.type === 'frost' || st.type === 'cannon' || st.type === 'mortar' ? ' each' : ''}</div><div><span>Range</span> ${f1(st.range)} m</div><div><span>HP</span> ${st.hp}</div>`;
  };
  const keyStats = (type) => {
    const st = towerStats(type, 1);
    if (type === 'wall') return `❤ ${st.hp} HP · blocks paths`;
    if (type === 'sanctuary') return `✚ ${pct(st.heal)}% heal · ◎ ${f1(st.range)} m`;
    return `⚔ ${f1(st.dmg)} × ${f1(st.rate)}/s · ◎ ${f1(st.range)} m`;
  };
  const tierForLvl = (type, lvl) => { for (let t = 1; t <= 3; t++) if (canBuildType(type, t) && maxTowerLvlForPost(t) >= lvl) return t; return 3; };
  const infoHtml = (type) => {
    const d = TYPES[type], st = towerStats(type, 1), req = TOWER_TIER[type] || d.tier || 1, locked = !canBuildType(type, lvlPost.v);
    const cost = (c) => Object.keys(c).map((k) => `<span>${iconSvg(k, RES[k].color, 11)}${c[k]}</span>`).join('');
    const rows = [1, 2, 3].map((lv) => {
      const s = towerStats(type, lv), t = tierForLvl(type, lv), c = lv === 1 ? d.cost : upgCost({ def: d, type, level: lv - 1 });
      const main = type === 'wall' ? '—' : type === 'sanctuary' ? `${pct(s.heal)}%` : f1(s.dmg);
      return `<tr class="${lvlPost.v >= t ? '' : 'lk'}"><td>Lv${lv}</td><td>${main}</td><td>${s.hp}</td><td>${s.range ? f1(s.range) : '—'}</td><td>Tier ${t}</td><td class="c">${cost(c)}</td></tr>`;
    }).join('');
    const build = d.need / ((C()?.mods.build || 1) * (TUNE.buildMul || 1));
    return `<h5><span>${d.icon} ${d.name}</span>${locked ? `<em class="lk">🔒 Unlocks at ${postTierOf(req).badge}</em>` : `<em>${st.role}</em>`}</h5>
      <p>${st.what}</p><div class="st">${statGrid(st)}<div><span>Build</span> ${f1(build)}s</div></div>
      <div class="sp">✦ ${st.special}</div>
      <table><tr><th></th><th>${type === 'sanctuary' ? 'Heal' : 'Dmg'}</th><th>HP</th><th>Rng</th><th>Base</th><th>Cost</th></tr>${rows}</table>
      <div class="ft">Lv2/Lv3 upgrades: stand near it and press <b>U</b>, or select it</div>`;
  };
  const postInfoHtml = () => {
    const up = postRequirements();
    if (!up) return '';
    const cost = (c) => Object.keys(c).map((k) => `<span>${iconSvg(k, RES[k].color, 11)}${c[k]}</span>`).join('');
    const unlocks = ORDER.filter((k) => (TOWER_TIER[k] || TYPES[k].tier || 1) === up.tier).map((k) => `${TYPES[k].icon} ${TYPES[k].name}`);
    const curT = postTierOf(lvlPost.v), nxT = postTierOf(up.tier);
    return `<h5><span>🏰 ${nxT.badge}</span><em style="color:${up.ready ? '#7dffa0' : '#ffd34d'}">${up.ready ? '✓ Ready to upgrade' : 'Upgrade Base'}</em></h5>
      <p>${up.desc}</p>
      <div class="st">
        <div><span>Base HP</span> +${up.hpBonus || 1000}</div>
        <div><span>Build Zone</span> ${curT.buildR} → ${nxT.buildR} hexes</div>
        <div><span>Tower Cap</span> Lv ${maxTowerLvlForPost(lvlPost.v)} → Lv ${maxTowerLvlForPost(up.tier)}</div>
        <div><span>Hero Cap</span> Lv ${curT.heroCap || '—'} → Lv ${nxT.heroCap || '—'}</div>
      </div>
      ${unlocks.length ? `<div class="sp">✦ Unlocks: ${unlocks.join(' · ')}</div>` : ''}
      ${up.gate.progress ? `<div class="sp" style="color:${up.gate.ok ? '#7dffa0' : '#ffb86c'}">⚑ ${up.gate.progress}</div>` : ''}
      <div class="ft">Cost: <span class="c" style="display:inline-flex;gap:6px;vertical-align:middle;margin-left:4px">${cost(up.cost)}</span></div>`;
  };
  const info = document.createElement('div'); info.className = 'wx bd-info'; ui.appendChild(info);
  const INF = { details: false, hover: null, kbdT: 0, key: '' };
  const showInfo = () => {
    const type = INF.hover === 'post' ? (INF.details ? 'post' : null) : (INF.details ? (INF.hover || B.sel) : null);
    if (!B.open || !type || pal.style.display === 'none') { info.style.display = 'none'; INF.key = ''; return; }
    if (INF.key !== type + palKey) {
      INF.key = type + palKey;
      if (type === 'post') {
        const html = postInfoHtml();
        if (!html) { info.style.display = 'none'; return; }
        info.innerHTML = html;
        info.classList.toggle('locked', !postRequirements()?.ready);
      } else {
        info.innerHTML = infoHtml(type);
        info.classList.toggle('locked', !canBuildType(type, lvlPost.v));
      }
    }
    info.style.display = 'block';
    const Z = window.__uiZ || 1, ir = info.getBoundingClientRect();
    const ur = ui.getBoundingClientRect(), pr = pal.getBoundingClientRect(), card = pal.querySelector(`[data-k="${type}"]`)?.getBoundingClientRect() || pr, w = ir.width, h = ir.height;
    const left = Math.max(8, pr.left - ur.left > w + 16 ? pr.left - ur.left - w - 10 : pr.right - ur.left + 10);
    const top = Math.max(8, Math.min(ur.height - h - 8, Math.min(card.top, pr.top + 40) - ur.top));
    // the panel zooms with the HUD (--ui): visual px measured above go back to its own CSS px
    info.style.left = (left / Z) + 'px'; info.style.top = (top / Z) + 'px';
  };

  // ---------------------------------------------------------------- the palette and the ghost
  let palKey = '', ghost = null, rangeRing = null, zone = null;
  const setMsg = (m, bad, sticky) => { const el = pal.querySelector('.bd-msg'); if (el) { el.textContent = m; el.classList.toggle('bad', !!bad); } if (sticky) B.msgT = 2.5; };
  const defaultMsg = () => 'Click ground to place · Shift to place several';
  const upgradeableList = () => B.list.filter((S) => S.built && !S.dead && S.level < maxTowerLvlForPost(lvlPost.v) && EC().canPay(upgCost(S)));
  const renderPal = (force) => {
    const upgReady = upgradeableList();
    const up = postRequirements(), curTier = postTierOf(lvlPost.v), maxLv = maxTowerLvlForPost(lvlPost.v);
    const sk = B.sel + '|' + lvlPost.v + '|' + C().teamSize() + '|' + (up?.gate.progress || '') + '|' + upgReady.length + '|' + B.list.length + '|' + Object.values(EC().stock).join(',');
    if (!force && sk === palKey) return; palKey = sk;
    const postCard = up ? `<div class="bd-upbox${up.ready ? '' : ' no'}" data-k="post" title="${up.desc} · ${missingTip(up.cost)}">
      <div style="flex:1;min-width:0"><b>🏰 Upgrade → ${postTierOf(up.tier).badge}</b><small>${costText(up.cost)}</small>${up.gate.progress ? `<small>${up.gate.progress}</small>` : ''}${up.gate.need ? '<small>Select a tower and press U to upgrade it.</small>' : ''}</div>
      <span style="font:900 10.5px ui-monospace;color:${up.ready ? '#7dffa0' : '#ffd34d'};flex:none">${up.ready ? '✓ Ready' : 'Locked'}</span>
    </div>` : '';
    const placedList = B.list.filter((S) => S.built && !S.dead);
    const nextCapLocked = placedList.find((S) => S.level < 3 && S.level >= maxLv);
    const nextNeed = placedList.find((S) => S.level < maxLv && !EC().canPay(upgCost(S)));
    const quickHint = upgReady.length
      ? `⬆ <b>${upgReady.length}</b> building${upgReady.length > 1 ? 's' : ''} ready to upgrade!`
      : nextNeed
        ? `⬆ ${nextNeed.name} Lv ${nextNeed.level + 1}: need ${lack(upgCost(nextNeed))}`
        : nextCapLocked
          ? `🔒 Upgrade to ${postTierOf(lvlPost.v + 1).badge} above to unlock Lv ${maxLv + 1} towers`
          : `✅ All ${placedList.length} buildings at max Lv ${maxLv}`;
    const quickBar = placedList.length > 0 ? `<div class="bd-quick">
      <span>${quickHint}</span>
      <button type="button" data-qupg="1" ${upgReady.length ? '' : 'disabled'}>⬆ Upgrade</button>
    </div>` : '';
    const keepScroll = pal.querySelector('.bd-list')?.scrollTop || 0;
    pal.innerHTML = `<h4>Build · ${curTier.badge} <button type="button" data-details aria-pressed="${INF.details}">${INF.details ? 'Hide stats' : 'Tower stats'}</button><span data-x="1">Esc ✕</span></h4>${postCard}${quickBar}<div class="bd-list">` + ORDER.map((k, i) => {
      const d = TYPES[k], req = d.tier || 1, locked = lvlPost.v < req, ok = !locked && EC().canPay(d.cost);
      const lockTag = locked ? `<span class="lkt" title="Unlocks at ${postTierOf(req).badge}">🔒 Tier ${req}</span>` : costHtml(d.cost);
      return `<div class="bd-card${B.sel === k ? ' sel' : ''}${ok ? '' : ' no'}${locked ? ' lk' : ''}" data-k="${k}"><div class="ic">${d.icon}</div><div class="hd"><b>${d.name}</b><div class="bd-cost">${lockTag}</div></div><div class="role">${towerStats(k, 1).role}</div></div>`;
    }).join('') +
      `</div><div class="bd-msg">${defaultMsg()}</div>`;
    const list = pal.querySelector('.bd-list'); list.scrollTop = keepScroll;
    pal.querySelector('[data-x]')?.addEventListener('click', (e) => { e.stopPropagation(); setOpen(false); });
    pal.querySelector('[data-details]').onclick = (e) => { e.stopPropagation(); INF.details = !INF.details; renderPal(true); showInfo(); };
    pal.querySelector('[data-qupg]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const cand = upgradeableList()[0];
      if (cand) { upgrade(cand); renderPal(true); }
    });
    // clicks come from the mouse or from fx-menu-nav stepping with arrows / wheel: either way the detail panel follows the selection
    for (const c of pal.querySelectorAll('.bd-card,.bd-upbox')) {
      c.onclick = (e) => { e.stopPropagation(); choose(c.dataset.k, true); };
      c.onmouseenter = () => { INF.hover = c.dataset.k; showInfo(); };
      c.onmouseleave = () => { if (INF.hover === c.dataset.k) INF.hover = null; showInfo(); };
    }
    if (B.open && ghost) updateGhost();
  };
  const choose = (k, kbd) => {
    if (k === 'post') { upgradePost(); return; } B.sel = k; if (kbd) { INF.kbdT = 3.5; INF.hover = null; } renderPal(true); updateGhost();
    const el = pal.querySelector('.bd-card.sel'); if (el && kbd) el.scrollIntoView({ block: 'nearest' });
    showInfo();
  };
  pal.addEventListener('mouseleave', () => { INF.hover = null; showInfo(); });
  const mkGhost = () => {
    const pts = Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return V(Math.cos(a) * 1.12, 0.14, Math.sin(a) * 1.15); });
    ghost = new THREE.Group(); ghost.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x58ff9a, toneMapped: false })));
    const f = new THREE.Mesh(new THREE.CircleGeometry(1.1, 6), new THREE.MeshBasicMaterial({ color: 0x58ff9a, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false })); f.rotation.x = -Math.PI / 2; f.rotation.z = Math.PI / 6; f.position.y = 0.13; ghost.add(f); ghost.userData.f = f;
    rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false })); rangeRing.position.y = 0.16; ghost.add(rangeRing);
    zone = new THREE.Mesh(new THREE.RingGeometry(0.99, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false }));
  };
  // the ghost building: a see-through copy of the real model (own cloned materials, one per type, cached), tinted by validity,
  // springing onto the hovered hex with a little drop so it feels like it has weight
  const GOOD_C = new THREE.Color(0x58ff9a), BAD_C = new THREE.Color(0xff5a4a);
  const ghostModels = new Map(), gsp = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, vs: 0, tile: null, shown: false };
  const ghostModel = (type) => {
    let g = ghostModels.get(type);
    if (!g) {
      g = { obj: null, inner: null, mats: [], ok: null }; ghostModels.set(type, g);
      const def = TYPES[type];
      prep(def.file || 'wall_straight.gltf', true).then((o) => {
        o.traverse((x) => {
          if (x.isMesh || x.isSkinnedMesh) { x.castShadow = false; x.receiveShadow = false; x.renderOrder = 3; }
          if (x.material) for (const m of [].concat(x.material)) { m.userData.gb = m.color ? m.color.clone() : null; m.transparent = true; m.opacity = 0.5; m.depthWrite = false; m.needsUpdate = true; g.mats.push(m); }
        });
        if (type === 'wall') o.scale.set(0.95, 1.3, 1.19); else o.scale.setScalar(def.sc);
        g.inner = o; g.obj = new THREE.Group(); g.obj.add(o);
      });
    }
    return g;
  };
  const tintGhost = (g, ok) => {
    if (g.ok === ok) return; g.ok = ok; const col = ok ? GOOD_C : BAD_C;
    for (const m of g.mats) { if (m.color && m.userData.gb) m.color.copy(m.userData.gb).lerp(col, 0.4); if (m.emissive) m.emissive.copy(col); m.opacity = ok ? 0.55 : 0.42; }
  };
  // wall ghosts preview the auto-tiled result: the piece the hovered hex would get, and how each neighbouring wall would change (their real
  // pieces hide while previewed). One pool of see-through kit pieces per channel ('cursor' = build menu, 'hint' = suggested wall line).
  const WG = { base: new Map(), ch: new Map(), prv: new Set() };
  const wgBase = (file) => { let b = WG.base.get(file); if (!b) { b = { obj: null }; WG.base.set(file, b); prep(file, true).then((o) => { o.traverse((x) => { if (x.isMesh || x.isSkinnedMesh) { x.castShadow = false; x.receiveShadow = false; x.renderOrder = 3; } }); b.obj = o; }); } return b; };
  const wgShow = (name, items, col, op) => {
    const C = WG.ch.get(name) || (WG.ch.set(name, { objs: [], mats: [], key: '' }), WG.ch.get(name));
    for (const o of C.objs) o.userData.used = false;
    let fresh = false;
    for (const it of items) {
      const b = wgBase(it.file); if (!b.obj) continue;
      let o = C.objs.find((q) => !q.userData.used && q.userData.file === it.file);
      if (!o) {
        o = b.obj.clone(true); o.userData.file = it.file; fresh = true;
        o.traverse((x) => { if (!x.material) return; const one = (m) => { const c = m.clone(); c.userData.gb = m.color ? m.color.clone() : null; c.transparent = true; c.depthWrite = false; C.mats.push(c); return c; }; x.material = Array.isArray(x.material) ? x.material.map(one) : one(x.material); });
        C.objs.push(o);
      }
      o.userData.used = true; if (!o.parent) things.add(o);
      o.position.set(it.x, it.y, it.z); o.rotation.y = it.ry; o.scale.set(it.sx, it.sy, it.sz);
    }
    for (const o of C.objs) if (!o.userData.used && o.parent) things.remove(o);
    const key = col ? col.getHexString() + op : C.key;
    if (col && (fresh || key !== C.key)) { C.key = key; for (const m of C.mats) { if (m.color && m.userData.gb) m.color.copy(m.userData.gb).lerp(col, 0.45); if (m.emissive) { m.emissive.copy(col); m.emissiveIntensity = 0.4; } m.opacity = op; } }
  };
  const wallAtBuilt = (n) => { const N = byTile.get(n); return !!N && N.type === 'wall' && N.built && !N.dead; };
  const specItems = (t, isWall, X = t.x, Y = t.y, Z = t.z, k = 1) => wallSpecAt(t, isWall, 1).map((q) => ({ file: q.file, x: X + q.ox * k, y: Y, z: Z + q.oz * k, ry: q.ry, sx: q.sx * k, sy: q.sy * k, sz: q.sz * k }));
  // neighbours previewed in their new shape: their real pieces shrink to nothing until the preview moves on
  const previewNbrs = (list) => {
    for (const S of [...WG.prv]) if (!list.includes(S)) { WG.prv.delete(S); placeWall(S); }
    for (const S of list) { WG.prv.add(S); placeWall(S, 0, 0, 0, 0, 0, 0); }
  };
  const wallGhostOff = () => { wgShow('cursor', []); previewNbrs([]); };  const hideGhostModels = (keep) => { for (const g of ghostModels.values()) if (g !== keep && g.obj?.parent) things.remove(g.obj); };
  const tickGhost = (dt) => {
    const isW = B.sel === 'wall', g = ghostModel(B.sel), t = B.tile; hideGhostModels(isW ? null : g);
    if (!isW) wallGhostOff();
    if (!g.obj) return;
    if (!t) { if (g.obj.parent) things.remove(g.obj); gsp.shown = false; if (isW) wallGhostOff(); return; }
    if (!isW && !g.obj.parent) { things.add(g.obj); gsp.shown = false; }
    if (!gsp.shown) { gsp.shown = true; gsp.x = t.x; gsp.z = t.z; gsp.y = t.y + 0.35; gsp.vx = gsp.vz = gsp.vy = 0; gsp.s = 0.82; gsp.vs = 0; gsp.tile = t; }
    if (gsp.tile !== t) { gsp.tile = t; gsp.vy += 2.2; }
    const d = Math.min(dt, 0.05), K = 260, D = 22;
    gsp.vx += ((t.x - gsp.x) * K - gsp.vx * D) * d; gsp.vz += ((t.z - gsp.z) * K - gsp.vz * D) * d; gsp.vy += ((t.y - gsp.y) * 170 - gsp.vy * 11) * d; gsp.vs += ((1 - gsp.s) * 200 - gsp.vs * 12) * d;
    gsp.x += gsp.vx * d; gsp.z += gsp.vz * d; gsp.y += gsp.vy * d; gsp.s += gsp.vs * d;
    g.obj.position.set(gsp.x, gsp.y, gsp.z); g.obj.scale.set(gsp.s, gsp.s * (1 + (gsp.vy * 0.012)), gsp.s);
    if (isW) {
      // the hovered hex as the piece it would become (on the spring), and every wall neighbour re-tiled around it
      const isWall = (n) => n === t || wallAtBuilt(n), col = B.why ? BAD_C : GOOD_C, items = specItems(t, isWall, gsp.x, gsp.y, gsp.z, gsp.s), nb = [];
      if (!B.why) for (const n of nbrs(t)) { const N = byTile.get(n); if (N && N.type === 'wall' && N.built && !N.dead && n.lv === t.lv) { nb.push(N); items.push(...specItems(n, isWall)); } }
      wgShow('cursor', items, col, B.why ? 0.42 : 0.55); previewNbrs(nb); return;
    }
    tintGhost(g, !B.why);
    const br = (B.why ? 0.45 : 0.3) + Math.sin(performance.now() / 1000 * 2.6) * 0.18;
    for (const m of g.mats) if (m.emissive) m.emissiveIntensity = br;
  };
  // the chip over the ghost: only what blocks placement (deficits in red, or the short reason); a tiny green cost line when it's fine
  let needChip = null, needKey = ''; const needPos = V();
  const SHORT_WHY = [[/^Too far/, 'Too far from your base'], [/bridge/, 'Too close to a bridge'], [/^Needs flat/, 'Not flat ground'], [/^Something is/, 'Spot is taken'], [/cannot reach/, "Your team can't reach this"], [/spawn portal/, 'Too close to a portal'], [/^Requires Command Post Tier (\d)/, '🔒 Upgrade base to Tier $1']];
  const shortWhy = (w) => { for (const [re, s] of SHORT_WHY) if (re.test(w)) return w.replace(/^.*$/, (m) => m.replace(re, s).replace(/\s*\(.*$/, '')); return w; };
  const needHtml = () => {
    const def = TYPES[B.sel], ks = Object.keys(def.cost), stl = `<div class="ks">${keyStats(B.sel)}</div>`;
    if (!B.why) return [true, `<div class="ok">${ks.map((k) => `<span>${iconSvg(k, RES[k].color, 13)}${def.cost[k]}</span>`).join('')}</div>${stl}`];
    const locked = !canBuildType(B.sel, lvlPost.v), miss = locked ? [] : ks.filter((k) => (EC().stock[k] || 0) < def.cost[k]);
    const reason = B.why.startsWith('Need ') ? '' : `<div class="why">${shortWhy(B.why)}</div>`;
    const deficit = miss.length ? `<div class="miss">${miss.map((k) => { const n = def.cost[k] - (EC().stock[k] || 0); return `<span title="need ${n} more ${RES[k].name}">${iconSvg(k, RES[k].color, 14)}−${n}${miss.length === 1 ? ` <small style="font-weight:600;opacity:.85">more ${RES[k].name}</small>` : ''}</span>`; }).join('')}</div>` : '';
    return [false, reason + deficit + stl];
  };
  const tickNeed = () => {
    if (!needChip) needChip = addChip('bd-need', '', '#ff6a5a', needPos, () => B.open && !!B.tile && gsp.shown && active(), true);
    const def = TYPES[B.sel]; needPos.set(gsp.x, gsp.y + (def.file ? def.h * 1.05 : 1.9) + 0.35, gsp.z);
    const [ok, html] = needHtml(), key = ok + html; if (key === needKey) return; needKey = key; needChip.innerHTML = html; needChip.classList.toggle('ok', ok);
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
    if (v) { window.__closeDrawers?.('build'); select(null); const h = HINT.h || window.__nudge?.buildHint?.(); if (h?.type && TYPES[h.type] && canBuildType(h.type, lvlPost.v)) B.sel = h.type; }
    B.open = v; if (!v) INF.details = false;
    tab.classList.toggle('open', B.open);
    if (v) { if (!ghost) mkGhost(); things.add(ghost); things.add(zone); renderPal(true); updateGhost(); sfx.ping?.(1); } else { if (ghost) { things.remove(ghost); things.remove(zone); } hideGhostModels(null); wallGhostOff(); gsp.shown = false; hidePreview(); }
  };
  dom.addEventListener('pointermove', (e) => { if (!B.open) return; const P = groundHit(e); B.tile = P ? tileAt(P.x, P.z) : null; updateGhost(); });
  // Shift held while clicking chains placements and keeps the palette open; a plain click places and closes it
  let shiftHeld = false;
  window.addEventListener('keydown', (e) => { if (e.key === 'Shift') shiftHeld = true; }, true);
  window.addEventListener('keyup', (e) => { if (e.key === 'Shift') shiftHeld = false; }, true);
  window.addEventListener('blur', () => { shiftHeld = false; });
  const tileClick = (t) => {
    if (C()?.extracted) return false;
    if (!B.open) return selectClick(t);
    B.tile = t; if (place(t, B.sel) && !shiftHeld) setOpen(false); else updateGhost(); return true;
  };
  // right-click (released without dragging the camera) cancels the palette or the selection
  let rDown = null;
  dom.addEventListener('pointerdown', (e) => { ptr = { x: e.clientX, y: e.clientY }; if (e.button === 2) rDown = { x: e.clientX, y: e.clientY, m: 0 }; });
  dom.addEventListener('pointermove', (e) => { if (rDown) rDown.m = Math.max(rDown.m, Math.hypot(e.clientX - rDown.x, e.clientY - rDown.y)); });
  dom.addEventListener('pointerup', (e) => {
    if (e.button !== 2 || !rDown) return; const d = rDown; rDown = null;
    if (d.m >= 6 || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 6) return;
    if (B.open) { setOpen(false); sfx.ping?.(0.6); } else if (SEL.S) select(null);
  });
  dom.addEventListener('contextmenu', (e) => { if (B.open || SEL.S) e.preventDefault(); });

  // ---------------------------------------------------------------- decision support (fx-nudge feeds it): a pale-blue suggested tower standing on its hex,
  // the mob route from every lane to the Command Post as marching chevrons (re-routed live around the hovered ghost), good tower hexes, and a SEALED marker
  const HINT = { h: null, models: new Map(), k: 0 };
  const HINT_C = new THREE.Color(0x8fd8ff);
  const hintModel = (type) => {
    let g = HINT.models.get(type);
    if (!g) {
      g = { obj: null, mats: [] }; HINT.models.set(type, g);
      prep(TYPES[type].file || 'wall_straight.gltf', true).then((o) => {
        o.traverse((x) => {
          if (x.isMesh || x.isSkinnedMesh) { x.castShadow = false; x.receiveShadow = false; x.renderOrder = 3; }
          if (x.material) for (const m of [].concat(x.material)) { if (m.color) m.color.lerp(HINT_C, 0.55); if (m.emissive) { m.emissive.copy(HINT_C); m.emissiveIntensity = 0.35; } m.transparent = true; m.opacity = 0.42; m.depthWrite = false; m.needsUpdate = true; g.mats.push(m); }
        });
        o.scale.setScalar(TYPES[type].sc || 1); g.obj = o;
      });
    }
    return g;
  };
  // a hint is one hex (a tower) or a short line of hexes (a wall line); every hex of the line gets its own pale ghost
  const hintClones = [], hintHexes = [];
  // every hex of a suggestion also gets a lit amber outline + soft fill on the ground, so a pale ghost line still reads on bright grass
  const hexMark = (i) => hintHexes[i] ||= (() => { const pts = Array.from({ length: 7 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return V(Math.cos(a) * 1.02, 0, Math.sin(a) * 1.05); }); const g = new THREE.Group(); g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffc24a, transparent: true, toneMapped: false }))); const f = new THREE.Mesh(new THREE.CircleGeometry(1.0, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffc24a, transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false })); f.rotation.y = Math.PI / 6; g.add(f); g.renderOrder = 2; return g; })();
  const clearHintObjs = () => { wgShow('hint', []); for (const g of HINT.models.values()) if (g.obj?.parent) things.remove(g.obj); for (const o of hintClones) if (o.parent) things.remove(o); for (const o of hintHexes) if (o.parent) things.remove(o); };
  const setHint = (h) => {
    const W = getW(), type = h?.type && TYPES[h.type] ? h.type : 'arrow';
    const ts = h ? [h, ...(h.line || [])].map((q) => W?.map.get(q.q + ',' + q.r)).filter((t, i, a) => t && a.indexOf(t) === i) : [];
    const nh = ts.length && unlocked() ? { t: ts[0], ts, type } : null;
    if (HINT.h && nh && HINT.h.type === nh.type && HINT.h.ts.length === nh.ts.length && HINT.h.ts.every((t, i) => t === nh.ts[i])) return;
    clearHintObjs(); HINT.h = nh; HINT.k = 0;
  };
  const tickHint = (dt) => {
    const h = HINT.h; if (!h) return;
    const open = h.ts.filter((t) => !t.solid && !byTile.get(t)); if (!open.length) { setHint(null); return; }
    if (h.type === 'wall') {
      const set = new Set(open), isWall = (n) => set.has(n) || wallAtBuilt(n), now = performance.now() / 1000;
      wgShow('hint', open.filter((t) => !(B.open && B.tile === t)).flatMap((t) => specItems(t, isWall)), HINT_C, 0.42 + 0.12 * Math.sin(now * 2.6));
      open.forEach((t, i) => { const m = hexMark(i); if (!m.parent) things.add(m); m.position.set(t.x, t.y + 0.13, t.z); const pk = 0.5 + 0.5 * Math.sin(now * 3 - i * 0.6); m.children[0].material.opacity = 0.55 + 0.4 * pk; m.children[1].material.opacity = 0.12 + 0.14 * pk; });
      for (let i = open.length; i < hintHexes.length; i++) if (hintHexes[i].parent) things.remove(hintHexes[i]);
      return;
    }
    const g = hintModel(h.type); if (!g.obj) return;
    HINT.k = Math.min(1, HINT.k + dt * 2.5); const now = performance.now() / 1000, s = (TYPES[h.type].sc || 1) * (0.86 + 0.14 * (1 - (1 - HINT.k) ** 3));
    for (const m of g.mats) { m.opacity = (h.type === 'wall' ? 0.5 : 0.3) + 0.16 * (0.5 + 0.5 * Math.sin(now * 2.6)); }
    let ci = 0;
    open.forEach((t, i) => {
      const o = i === 0 ? g.obj : (hintClones[ci] ||= g.obj.clone()), wasClone = i > 0; if (wasClone) ci++;
      if (B.open && B.tile === t) { if (o.parent) things.remove(o); return; } // the cursor ghost takes over the hex
      if (!o.parent) things.add(o);
      o.position.set(t.x, t.y + 0.04 + Math.sin(now * 2 + i * 0.7) * 0.04, t.z); o.scale.setScalar(s);
      if (h.type === 'wall') o.rotation.y = outwardAngle(t);
      const m = hexMark(i); if (!m.parent) things.add(m); m.position.set(t.x, t.y + 0.13, t.z); const pk = 0.5 + 0.5 * Math.sin(now * 3 - i * 0.6); m.children[0].material.opacity = 0.55 + 0.4 * pk; m.children[1].material.opacity = 0.12 + 0.14 * pk;
    });
    for (let i = open.length; i < hintHexes.length; i++) if (hintHexes[i].parent) things.remove(hintHexes[i]);
    for (let i = ci; i < hintClones.length; i++) if (hintClones[i].parent) things.remove(hintClones[i]);
  };
  // Enter on a suggestion places every open hex of it through the normal place() (costs, rules); stops when the stock runs out and says how far it got
  const placeHint = () => {
    const h = HINT.h; if (!h || !unlocked()) return false;
    if (!B.open) setOpen(true);
    B.sel = h.type; renderPal(true);
    const open = h.ts.filter((t) => !t.solid && !byTile.get(t)); let n = 0;
    for (const t of open) { if (!EC().canPay(TYPES[h.type].cost)) break; B.tile = t; if (place(t, h.type, n ? 'chain' : undefined)) n++; }
    if (n && open.length > 1) toast(`<b>${TYPES[h.type].icon} ${n} of ${open.length} ${TYPES[h.type].name}s placed</b>${n < open.length ? ` · need ${lack(Object.fromEntries(Object.entries(TYPES[h.type].cost).map(([k, v]) => [k, v * (open.length - n)])))} for the rest` : ' · stand close to build them'}`, n < open.length ? '#ffb83a' : '#7dffa0');
    if (n) { setOpen(false); if (n >= open.length) setHint(null); } else updateGhost();
    return n > 0;
  };  // chevrons: one pooled instanced mesh, coloured per route (amber = open route, red = sealed / breach)
  const PV = { mesh: null, routes: [], key: '', at: 0, ph: 0, kz: [], seal: null, sealChip: null, sealPos: V() };
  const CHEV_MAX = 480;
  const mkPreview = () => {
    const s = new THREE.Shape(); s.moveTo(-0.34, -0.2); s.lineTo(0, 0.12); s.lineTo(0.34, -0.2); s.lineTo(0.34, 0.02); s.lineTo(0, 0.34); s.lineTo(-0.34, 0.02); s.closePath();
    const geo = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
    PV.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }), CHEV_MAX);
    PV.mesh.frustumCulled = false; PV.mesh.renderOrder = 2; PV.mesh.count = 0;
    PV.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    PV.mesh.setColorAt(0, new THREE.Color());
    const pts = Array.from({ length: 7 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return V(Math.cos(a) * 1.0, 0, Math.sin(a) * 1.03); });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.95, toneMapped: false })));
      const f = new THREE.Mesh(new THREE.CircleGeometry(0.98, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.18, depthWrite: false, toneMapped: false })); f.rotation.y = Math.PI / 6; g.add(f);
      g.visible = false; PV.kz.push(g);
    }
    const sm = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.05, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false })); sm.rotation.y = Math.PI / 6; sm.visible = false; PV.seal = sm;
  };
  const hidePreview = () => { if (!PV.mesh) return; things.remove(PV.mesh); for (const g of PV.kz) things.remove(g); things.remove(PV.seal); PV.key = ''; PV.routes = []; };
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), YA = V(0, 1, 0), SC = V(1, 1, 1), P3 = V(), COL_OPEN = new THREE.Color(0xffc46a), COL_SEAL = new THREE.Color(0xff4a3a), COL_GHOST = new THREE.Color(0x9dffb8);
  const tickPreview = (dt) => {
    const N = window.__nudge; if (!N || !post()?.built) return;
    if (!PV.mesh) mkPreview();
    if (!PV.mesh.parent) { things.add(PV.mesh); for (const g of PV.kz) things.add(g); things.add(PV.seal); }
    const lanes = N.lanes() || [], t = B.tile, ghostOk = !!t && (!B.why || B.why.startsWith('Need'));
    const key = lanes.map((l) => l.id).join(',') + '|' + B.list.length + '|' + (ghostOk ? t.q + ',' + t.r : '-');
    PV.at -= dt;
    if (key !== PV.key && PV.at <= 0) {
      PV.key = key; PV.at = 0.08;
      const rs = ghostOk ? N.routes(lanes, t) : lanes.map((l) => N.paths().get(l.id)).filter(Boolean);
      PV.routes = rs.filter((r) => r.tiles?.length > 1).map((r) => {
        const pts = r.tiles.map((q) => V(q.x, q.y + 0.2, q.z)), cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
        return { pts, cum, sealed: (r.cost || 0) >= 250 ? r.sealed : null, ghost: ghostOk };
      });
      // good tower hexes (one per lane), never under the cursor ghost
      let i = 0;
      for (const l of lanes) { if (i >= PV.kz.length) break; const s = N.suggestTower(l); if (!s) continue; const g = PV.kz[i++]; g.visible = true; g.position.set(s.x, (s.y ?? getW().map.get(s.q + ',' + s.r)?.y ?? 0) + 0.14, s.z); g.userData.t = getW().map.get(s.q + ',' + s.r); }
      for (; i < PV.kz.length; i++) PV.kz[i].visible = false;
      const sealed = PV.routes.find((r) => r.sealed)?.sealed;
      PV.seal.visible = !!sealed; if (sealed) { PV.seal.position.set(sealed.x, sealed.y + 0.18, sealed.z); PV.sealPos.set(sealed.x, sealed.y + 1.7, sealed.z); }
    }
    // march the chevrons toward the Command Post
    PV.ph = (PV.ph + dt * 1.5) % 1.15; let n = 0;
    for (const r of PV.routes) {
      const L = r.cum[r.cum.length - 1], col = r.sealed ? COL_SEAL : r.ghost ? COL_GHOST : COL_OPEN; let j = r.pts.length - 1;
      for (let s = L - 0.6 - (1.15 - PV.ph); s > 0 && n < CHEV_MAX; s -= 1.15) {
        while (j > 1 && r.cum[j - 1] > s) j--;
        const a = r.pts[j - 1], b = r.pts[j], seg = r.cum[j] - r.cum[j - 1] || 1, k = (s - r.cum[j - 1]) / seg;
        P3.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
        Q.setFromAxisAngle(YA, Math.atan2(-(b.x - a.x), -(b.z - a.z)));
        const fade = Math.min(1, (L - s) / 3); SC.setScalar(0.75 + 0.25 * fade);
        M4.compose(P3, Q, SC); PV.mesh.setMatrixAt(n, M4); PV.mesh.setColorAt(n, col); n++;
        if (L - s > 70) break;
      }
    }
    PV.mesh.count = n; PV.mesh.instanceMatrix.needsUpdate = true; if (PV.mesh.instanceColor) PV.mesh.instanceColor.needsUpdate = true;
    const now = performance.now() / 1000;
    for (const g of PV.kz) if (g.visible) { const on = g.userData.t && B.tile === g.userData.t; g.children[0].material.opacity = on ? 0.3 : 0.65 + 0.3 * Math.sin(now * 3); g.children[1].material.opacity = on ? 0.05 : 0.14 + 0.08 * Math.sin(now * 3); }
    if (PV.seal.visible) PV.seal.material.opacity = 0.55 + 0.4 * Math.sin(now * 6);
    if (!PV.sealChip) PV.sealChip = addChip('bd-seal', '⛔ SEALED<small>they\'ll break through here</small>', '#ff4a3a', PV.sealPos, () => B.open && PV.seal?.visible && active(), true);
  };

  // ---------------------------------------------------------------- selecting a building: stats card, range overlay, highlight
  const SEL = { S: null, pos: V(), key: '', t: 0, ring: null, disc: null, hex: null, rim: null, rimType: '' };
  let ptr = null, selChip = null;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), box3 = new THREE.Box3(), hitV = V();
  const SEL_COL = { wall: 0xcfd6e2, arrow: 0x9fd8ff, frost: 0x7fe6ff, cannon: 0xffa050, spire: 0xc08aff, sanctuary: 0xffe07a, mortar: 0xff7a3a, post: 0x9fd8ff };
  const selType = (S) => (S.post ? 'post' : S.type);
  const selH = (S) => (S.post ? 3.6 : S.type === 'wall' ? 1.7 : S.def.h);
  const selRange = (S) => (S.post ? 8.5 : S.def?.range ? rangeOf(S) : 0);
  const pickBuilding = (t) => {
    let best = null, bt = Infinity;
    const cands = B.list.filter((S) => S.built && !S.dead);
    if (unlocked() && !EC()?.carrying?.()) cands.push(postRef());
    if (ptr) {
      const r = dom.getBoundingClientRect(); ndc.set(((ptr.x - r.left) / r.width) * 2 - 1, -((ptr.y - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
      for (const S of cands) {
        const w = S.post ? 1.25 : S.type === 'wall' ? 0.72 : 0.85;
        box3.min.set(S.x - w, S.t.y, S.z - w); box3.max.set(S.x + w, S.t.y + selH(S), S.z + w);
        if (ray.ray.intersectBox(box3, hitV)) { const d = hitV.distanceTo(ray.ray.origin); if (d < bt) { bt = d; best = S; } }
      }
    }
    if (!best && t) { const S = byTile.get(t); if (S && S.built && !S.dead) best = S; else if (unlocked() && t === post()?.t && !EC()?.carrying?.()) best = postRef(); }
    return best;
  };
  const selectClick = (t) => {
    const S = pickBuilding(t);
    if (S) { if (S !== SEL.S) { select(S); sfx.ping?.(0.9); } return true; }
    if (SEL.S) select(null);
    return false;
  };
  const mkSelVis = () => {
    SEL.ring = new THREE.Mesh(new THREE.RingGeometry(0.975, 1, 128).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    SEL.disc = new THREE.Mesh(new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false, toneMapped: false }));
    const pts = Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return V(Math.cos(a) * 1.08, 0, Math.sin(a) * 1.1); });
    SEL.hex = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, toneMapped: false }));
    SEL.ring.renderOrder = SEL.disc.renderOrder = 2;
  };
  // the highlight is an inverted-hull rim: a back-face shell of the same model, a touch bigger, glowing in the tower's colour
  const rims = new Map();
  const rimFor = (type) => {
    let r = rims.get(type);
    if (!r) {
      r = { obj: null }; rims.set(type, r);
      const file = type === 'post' ? null : TYPES[type].file || 'wall_straight.gltf';
      if (file) inst(file).then((o) => { const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }); o.traverse((x) => { if (x.material) { x.material = mat; x.castShadow = false; x.receiveShadow = false; } }); r.obj = o; r.mat = mat; });
    }
    return r;
  };
  const select = (S) => {
    SEL.S = S; SEL.key = ''; SEL.t = 0;
    if (!S) { for (const o of [SEL.ring, SEL.disc, SEL.hex]) if (o?.parent) things.remove(o); for (const r of rims.values()) if (r.obj?.parent) things.remove(r.obj); return; }
    if (!SEL.ring) mkSelVis();
    const col = SEL_COL[selType(S)] || 0x9fd8ff;
    for (const o of [SEL.ring, SEL.disc, SEL.hex]) { o.material.color.set(col); things.add(o); }
    SEL.hex.visible = !S.post; SEL.pop = 0;
    for (const r of rims.values()) if (r.obj?.parent) things.remove(r.obj);
  };
  const fmtN = (n) => (n >= 10000 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(Math.round(n)));
  const selHtml = (S, walkUp = false) => {
    const hurt = S.hp < S.max - 1, hpP = Math.max(0, S.hp / S.max), maxLv = maxTowerLvlForPost(lvlPost.v);
    let st = '';
    const curTier = postTierOf(lvlPost.v);
    if (S.post) st = `<div><span>Garrison</span> 14 dmg</div><div><span>Range</span> 8.5</div><div><span>Build Zone</span> ${curTier.buildR} hex</div><div><span>Tower Cap</span> Lv ${maxLv}</div>`;
    else if (S.type === 'wall') st = `<div><span>Linked</span> ${Math.max(0, wallGroup(S).length - 1)} walls</div><div><span>Armor</span> −${pct(Math.min(FXK.wallLinkMax, S.links || 0) * FXK.wallLink)}%</div>`;
    else {
      const ts = towerStats(S.type, S.level); ts.range = rangeOf(S);
      st = statGrid(ts);
      if (S.type !== 'sanctuary') st += `<div><span>Kills</span> ${guest() ? '—' : S.kills || 0}</div><div><span>Dealt</span> ${guest() ? '—' : fmtN(S.dealt || 0)}</div>`;
    }
    const rc = hurt ? (S.post ? repairCost({ post: true, hp: S.hp, max: S.max, level: S.level }) : repairCost(S)) : null;
    const tierLocked = !S.post && S.level < 3 && S.level >= maxLv;
    const next = S.post ? postRequirements() : null;
    const up = next?.cost || (!S.post && S.level < 3 ? upgCost(S) : null);
    const act = (key, label, cost) => { const ok = !cost || EC().canPay(cost); return `<div class="a ${ok ? (cost ? 'go' : '') : 'no'}" data-act="${key}"><kbd>${key}</kbd>${label}${cost ? ' ' + (ok ? costMini(cost) : `<span class="m">need ${lack(cost)}</span>`) : ''}</div>`; };
    const upLabel = next ? postTierOf(next.tier).badge : `Lv ${S.level + 1}`;
    const upgradeAction = up ? `<div class="a ${!tierLocked && (next ? next.ready : EC().canPay(up)) ? 'go' : 'no'}" data-act="U"><kbd>U</kbd>${upLabel}</div><div style="margin-top:2px">${costText(up)}</div>${tierLocked ? `<div style="color:#ffb86c;margin-top:2px">🔒 Requires ${postTierOf(S.level + 1).badge}</div>` : next?.gate.progress ? `<div style="color:${next.gate.ok ? '#7dffa0' : '#ffb86c'};margin-top:2px">${next.gate.progress}</div>` : ''}` : '<div class="a">★ Max level</div>';
    const acts = (hurt ? act('H', 'Repair', rc) : '') + upgradeAction + (S.post ? '' : act('X', 'Salvage (+50%)', null));
    const titleHtml = S.post ? `<h5>🏰 ${curTier.badge}</h5>` : `<h5>${S.name}<em>Lv ${S.level}</em></h5>`;
    return `${titleHtml}${S.post ? '' : `<div class="role">${towerStats(S.type, S.level).role}</div>`}<div class="hp${hpP < 0.35 ? ' low' : ''}" style="--p:${(hpP * 100).toFixed(1)}%"><i></i></div><div class="hpt">${Math.ceil(S.hp)} / ${S.max} HP</div><div class="st">${st}</div><div class="acts">${acts}</div>${walkUp ? '' : '<div class="tip">Esc / right-click to deselect</div>'}`;
  };
  const tickSel = (dt) => {
    const S = SEL.S; if (!S) return;
    if (B.open || (S.post ? !unlocked() : (S.dead || S.removed || !S.built))) { select(null); return; }
    const now = performance.now() / 1000, y0 = S.t.y, r = selRange(S), col = SEL_COL[selType(S)] || 0x9fd8ff;
    SEL.pop = Math.min(1, (SEL.pop || 0) + dt * 3.2); const e = 1 - Math.pow(1 - SEL.pop, 3) * Math.cos(SEL.pop * 4.2);
    SEL.ring.visible = SEL.disc.visible = r > 0;
    if (r > 0) { SEL.ring.position.set(S.x, y0 + 0.13, S.z); SEL.disc.position.set(S.x, y0 + 0.12, S.z); SEL.ring.scale.setScalar(r * e); SEL.disc.scale.setScalar(r * e); SEL.ring.material.opacity = 0.7 + Math.sin(now * 3) * 0.15; }
    SEL.hex.position.set(S.x, y0 + 0.14, S.z); SEL.hex.material.opacity = 0.75 + Math.sin(now * 4) * 0.2;
    // rim highlight (skip wall stubs hidden inside a joined curtain)
    const rt = selType(S), rim = rt === 'post' ? null : rimFor(rt);
    for (const [k, q] of rims) if (q !== rim && q.obj?.parent) things.remove(q.obj);
    if (rim?.obj) {
      const hide = S.type === 'wall'; // a wall's piece changes with its neighbours: the hex ring and range disc mark it instead
      if (hide) { if (rim.obj.parent) things.remove(rim.obj); }
      else {
        if (!rim.obj.parent) things.add(rim.obj);
        const [sx, sy, sz] = baseScaleOf(S); rim.obj.position.set(S.x, S.t.y - 0.02, S.z); rim.obj.rotation.y = S.type === 'wall' ? outwardAngle(S.t) : 0; rim.obj.scale.set(sx * 1.07, sy * 1.035, sz * 1.07);
        rim.mat.color.set(col); rim.mat.opacity = 0.4 + Math.sin(now * 3) * 0.15;
      }
    }
    if (!selChip) { selChip = addChip('bd-sel', '', '#9fd8ff', SEL.pos, () => !!SEL.S && !B.open && active(), true); selChip.addEventListener('click', selClick); selChip.addEventListener('pointerdown', (e) => e.stopPropagation()); }
    // the card sits beside the building, on the side away from the screen centre, so it never covers the fight or leaves the screen
    SEL.pos.set(S.x, S.t.y + selH(S) * 0.55, S.z);
    { const x = parseFloat(selChip.style.left) || 0, half = (selChip.parentElement?.clientWidth || innerWidth) / 2, side = x > half ? 'calc(-100% - 70px)' : '70px'; if (selChip.dataset.side !== side) { selChip.dataset.side = side; selChip.style.transform = `translate(${side},-50%)`; } }
    if ((SEL.t -= dt) <= 0) { SEL.t = 0.12; const html = selHtml(S); if (html !== SEL.key) { SEL.key = html; selChip.innerHTML = html; selChip.style.setProperty('--c', '#' + new THREE.Color(col).getHexString()); } }
  };
  const actOn = (S, code) => { if (code === 'KeyH') repairAny(S); else if (code === 'KeyU') upgradeAny(S); else if (code === 'KeyX' && !S.post) { salvage(S); if (SEL.S === S) select(null); } SEL.key = ''; SEL.t = 0; };
  window.addEventListener('keydown', (e) => {
    if (!active() || C()?.extracted || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyB' && !e.repeat && unlocked()) { setOpen(!B.open); e.preventDefault(); return; }
    if (B.open && /^Digit[1-5]$/.test(e.code)) { const n = +e.code.slice(5); if (n <= 4) choose(ORDER[n - 1], true); else choose('post'); e.stopImmediatePropagation(); e.preventDefault(); return; }
    if (B.open && e.code === 'Escape' && !e.repeat) { setOpen(false); return; }
    if (B.open && (e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat && HINT.h) { placeHint(); e.stopImmediatePropagation(); e.preventDefault(); return; }
    if (!B.open && SEL.S && e.code === 'Escape' && !e.repeat) { select(null); return; }
    if (e.repeat) return;
    const S = SEL.S || near(); if (!S) return;
    if (e.code === 'KeyH' || e.code === 'KeyU' || e.code === 'KeyX') actOn(S, e.code);
  }, true);
  const selClick = (e) => { const a = e.target.closest?.('[data-act]'); e.stopPropagation(); if (!a || !SEL.S) return; actOn(SEL.S, 'Key' + a.dataset.act); };
  const repairAny = (S, src) => {
    if (!S.post) return repair(S, src);
    const p = post(), miss = 1 - p.hp / EC().postMax; if (miss < 0.01) return; const c = repairCost({ post: true, level: lvlPost.v, def: null, ...{ hp: p.hp, max: EC().postMax } });
    if (!EC().canPay(c)) { if (!src) { sfx.thud?.(); toast(`<b>Can't repair</b> · need ${lack(c)}`, '#ff8a7a'); } return; }
    if (guest() && !src) { bus.ask('b:rpost'); sfx.hammer?.(); return; }
    EC().pay(c); p.hp = EC().postMax; postRepairFx(); emit('repair', { post: true });
  };
  const postRepairFx = () => { const p = post(); sfx.hammer?.(); sparks(V(p.t.x, p.t.y + 2, p.t.z), { n: 20, speed: 5, color: 0x9dffb8, mult: 5, life: 0.6 }); worldText(V(p.t.x, p.t.y + 3, p.t.z), 'REPAIRED', '#9dffb8'); };
  const upgradeAny = (S) => { if (S.post) upgradePost(); else upgrade(S); };

  // ---------------------------------------------------------------- the extraction zone: the beam takes the heroes and wrecks everything else
  // The last twelve seconds of the charge shake every building inside the zone (they keep firing). At beam-up each one ruptures at its own random
  // moment during the ascent: it tears into halves or quarters, the top pieces are flung into the light, and once the heroes are gone the lower husk
  // collapses onto its foundation and leaves a destroyed tower behind. The Command Post is the beacon at the centre and is never in the list.
  const quake = { on: false, x: 0, z: 0, r: 0, k: 0 };
  // a batched building is placed by its own transform; walls with joined segments are hidden stubs (scale 0) as in addSeg
  const placeBatch = (S, jx = 0, jz = 0, dr = 0) => {
    if (S.type === 'wall') { placeWall(S, jx, 0, jz, dr); return; }
    if (!S.batch) return;
    const [sx, sy, sz] = baseScaleOf(S);
    S.batch.setTransform(S.x + jx, S.t.y, S.z + jz, dr, sx, sy, sz);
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
  const placeRubble = (t, S, settle = false) => {
    prep('building_destroyed.gltf').then((r) => {
      if (t.solid || rubble.has(t)) return;
      const sc = S.type === 'wall' ? 0.6 : 0.9;
      r.position.set(t.x, t.y, t.z); r.rotation.y = rand(0, 6.28); r.scale.setScalar(sc); things.add(r); rubble.set(t, r);
      if (!settle) return;
      setTimeout(() => { if (rubble.get(t) === r) clearRubble(t); }, 30000);
      // the heap piles up as the chunks land and then slumps: it grows out of the ground, overshoots and sinks onto its spring
      let age = 0, y = -0.5, vy = 2.5;
      spawn({ update(dt) {
        if (rubble.get(t) !== r) return false;
        age += dt; const d = Math.min(dt, 1 / 30); vy += (-90 * y - 7 * vy) * d; y += vy * d;
        const g = Math.min(1, age / 0.35); r.scale.set(sc * (0.6 + 0.4 * g) * (1 - y * 0.3), sc * (0.35 + 0.65 * g) * (1 + y * 0.6), sc * (0.6 + 0.4 * g) * (1 - y * 0.3)); r.position.y = t.y + Math.min(0, y * 0.3);
        if (age > 1.6) { r.scale.setScalar(sc); r.position.y = t.y; return false; }
        return true;
      } });
      dustAt(t.x, t.y, t.z, cnt(8), { r: 0.8, sp: 1.6, life: 1.8, size: 0.5, up: 0.25, a: 0.45 });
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
    const wm = S.type === 'wall' ? wallMain(S) : null, base = await prep(wm ? wm.file : def.file, true);
    if (S.removed) { base.traverse((m) => { for (const mt of [].concat(m.material || [])) mt?.dispose?.(); }); return; }
    const [sx, sy, sz] = wm ? [wm.sx, wm.sy, wm.sz] : baseScaleOf(S);
    base.position.set(S.x + (wm?.ox || 0), t.y, S.z + (wm?.oz || 0)); base.scale.set(sx, sy, sz); base.rotation.y = wm ? wm.ry : 0; base.updateMatrixWorld(true); things.add(base);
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
      else { if (hp < S.hp - 0.5) { S.hurt = 0.15; kick(S, { squash: Math.min(1, Math.max(0.25, (S.hp - hp) / S.max * 9)), sway: 0.5 }); } S.hp = hp; }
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
    const next = S.post ? postRequirements() : null;
    const up = next?.cost || (!S.post && !tierLocked && S.level < 3 ? upgCost(S) : null);
    // compact battlefield pill: key + one word per action; what you lack shows as a small second row only when it cannot be paid
    const act = (key, label, c) => { const ok = !c || EC().canPay(c); return `<span class="a ${ok ? 'go' : 'no'}"${c ? ` title="${Object.keys(c).map((k) => `${c[k]} ${RES[k].name}`).join(' · ')}"` : ''}><kbd>${key}</kbd>${label}</span>`; };
    const SHORT = { arrow: 'Arrow', frost: 'Frost', cannon: 'Cannon', spire: 'Spire', sanctuary: 'Shrine', mortar: 'Mortar', wall: 'Wall' };
    const head = S.post ? '' : `<b>${SHORT[S.type] || S.name}</b><em>${S.level}</em>`;
    const acts = (hurt ? act('H', 'Fix', rc) : '') + (next && !next.ready ? `<span class="a no">🔒T${next.tier}</span>` : up ? act('U', S.post ? `↑T${lvlPost.v + 1}` : `↑Lv${S.level + 1}`, up) : tierLocked ? '<span class="a no">🔒T' + (lvlPost.v + 1) + '</span>' : '') + (S.post ? '' : act('X', 'Scrap', null));
    const need = up && !EC().canPay(up) ? up : rc && !EC().canPay(rc) ? rc : null;
    let row2 = '';
    if (need) {
      const miss = Object.keys(need).map((k) => [k, need[k] - (EC().stock[k] || 0)]).filter(([, n]) => n > 0), tip = miss.map(([k, n]) => `${n} ${RES[k].name}`).join(' · ');
      row2 = S.post ? `<div class="nd">Need ${tip}</div>` : miss.length <= 3 ? `<div class="nd" title="need ${tip}">${miss.map(([k, n]) => `<span>${iconSvg(k, RES[k].color, 11)}${n}</span>`).join('')}</div>` : `<div class="nd" title="need ${tip}"><span>need ${miss.reduce((a, [, n]) => a + n, 0)} res</span></div>`;
    }
    return `<div class="in">${head}${acts}</div>${next?.gate.progress && !next.ready ? `<div class="in">${next.gate.progress}</div>` : ''}${row2}`;  };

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
  const rangeOf = (S) => S.def.range + (S.level - 1) * FXK.rangePerLvl + (C()?.mods.towerRange || 0);
  const fireArrow = (S, m) => {
    const h = arrowPool?.alloc(); if (!h) return;
    const from = topOf(S), pos = from.clone(), rp = from.clone(), useTr = activeTrails < 28;
    const tr = useTr ? (activeTrails++, trail({ color: S.level >= 2 ? 0xffd27a : 0xdfe8ff, width: 0.05, life: 0.07, mult: 1.8 })) : null;
    if (tr) tr.head.copy(from);
    h.setAim(pos.x, pos.y, pos.z, m.x, pos.y, m.z, 1); sfx.shot?.({ x0: S.x, z0: S.z, x1: m.x, z1: m.z, dur: 0.24 }); let life = 0;
    // the snap: the string lets go with a flick of pale fibres off the bow
    const t0 = chest(m), d0 = Math.max(1, Math.hypot(t0.x - from.x, t0.z - from.z)), lift = Math.min(1.3, d0 * 0.09), ax = (t0.x - from.x) / d0, az = (t0.z - from.z) / d0;
    gpuFx.emitGlow(from.x, from.y, from.z, ax * 3 + rand(-1, 1), rand(0.5, 1.5), az * 3 + rand(-1, 1), 0.18, 0.1, 0xfff2d0, 2.2, 6, 2, -0.6, 0, 0, 0.03);
    gpuFx.emitGlow(from.x, from.y, from.z, -ax * 1.5 + rand(-1, 1), rand(0.5, 1.5), -az * 1.5 + rand(-1, 1), 0.16, 0.08, 0xfff2d0, 2, 6, 2, -0.6, 0, 0, 0.03);
    spawn({ update(dt) {
      life += dt; const to = chest(m), dx = to.x - pos.x, dy = to.y - pos.y, dz = to.z - pos.z, l = Math.hypot(dx, dy, dz);
      if (l < 0.5 || life > 1.2 || m.state === 'dead') {
        h.release(); if (tr) { tr.stop(); activeTrails--; }
        if (m.state !== 'dead') {
          // impact: splinters and a spit of sparks off the armour along the arrow's line
          const ux = dx / (l || 1), uz = dz / (l || 1);
          sparks(to, { n: 4, speed: 4, dir: V(ux, 0.5, uz), cone: 0.6, color: 0xffe0a0, mult: 3, life: 0.3, size: 0.6 });
          gpuFx.emitDebris(to.x, to.y, to.z, ux * 2 + rand(-1, 1), rand(1.5, 3), uz * 2 + rand(-1, 1), 0.05, 0.03, 0.14, 1.2, 0x8a5a2a);
          hitMob(m, S.def.dmg * LVL_DMG[S.level - 1], undefined, S);
        }
        return false;
      }
      const step = Math.min(1, 28 * dt / l);
      pos.x += dx * step; pos.y += dy * step; pos.z += dz * step;
      // a real flight arc: the shaft rides a shallow parabola over the homing line and noses down into the target
      const p = Math.min(1, Math.max(0, 1 - Math.hypot(to.x - pos.x, to.z - pos.z) / d0)), ay = pos.y + 4 * lift * p * (1 - p);
      const px = rp.x, py = rp.y, pz = rp.z; rp.set(pos.x, ay, pos.z);
      h.setAim(rp.x, rp.y, rp.z, rp.x * 2 - px, rp.y * 2 - py, rp.z * 2 - pz, 1);
      if (tr) tr.head.copy(rp);
      return true;
    } });
  };
  const fireCannon = (S, m) => {
    const h = ballPool?.alloc(); if (!h) return;
    const T = 0.85, from = topOf(S).add(V(0, 0.2, 0)), vx = (m.vx || 0) * T * 0.6, vz = (m.vz || 0) * T * 0.6, gx = m.x + vx, gz = m.z + vz, gy = gY(tileAt(gx, gz), gx, gz) + 0.2;
    const useTr = activeTrails < 28, tr = useTr ? (activeTrails++, trail({ color: 0xff8a30, width: 0.12, life: 0.16, mult: 1.8 })) : null;
    if (tr) tr.head.copy(from);
    let t = 0; sfx.shot?.({ x: S.x, z: S.z });
    if (S.batch) S.batch.setTurretYaw(Math.atan2(gx - S.x, gz - S.z));
    // muzzle blast: a short hot flash, a cone of sparks and a bank of smoke thrown forward that brakes on the air and rolls up;
    // the tower recoils on its spring away from the shot
    const mdx = gx - S.x, mdz = gz - S.z, ml = Math.hypot(mdx, mdz) || 1, ux = mdx / ml, uz = mdz / ml;
    flash(from, { color: 0xffb050, k: 12, life: 0.15, dist: 6 }); star(from, { size: 0.7, color: 0xffd090, mult: 3.5, life: 0.12, v: V() });
    sparks(from, { n: cnt(9), speed: 7, dir: V(ux, 0.55, uz), cone: 0.3, color: 0xffc070, mult: 3.5, life: 0.35, size: 0.7 });
    for (let i = 0, n = cnt(6); i < n; i++) { const sp = rand(2.5, 5.5); gpuFx.emitMatte(from.x + ux * 0.3, from.y, from.z + uz * 0.3, ux * sp + rand(-0.8, 0.8), rand(0.6, 1.4), uz * sp + rand(-0.8, 0.8), rand(1.1, 1.6), rand(0.3, 0.45), i % 2 ? 0xa4a6ae : 0x83858e, -0.35, 3.2, 2.6, 0.5); }
    kick(S, { squash: 0.55, sway: 0.9, dir: Math.atan2(-uz, -ux) });
    let smokeT = 0;
    spawn({ update(dt) {
      t += dt; const k = Math.min(1, t / T);
      const px = from.x + (gx - from.x) * k, py = from.y + (gy - from.y) * k + Math.sin(k * Math.PI) * 4, pz = from.z + (gz - from.z) * k;
      h.setPosRot(px, py, pz, t * 4, t * 3, 0, 1);
      if (tr) tr.head.set(px, py, pz);
      if ((smokeT -= dt) <= 0) { smokeT = 0.05 / fxQ(); gpuFx.emitMatte(px, py, pz, 0, 0.3, 0, 0.7, 0.16, 0x9a9ca4, -0.2, 1.5, 2.4, 0.3); }
      if (k < 1) return true;
      h.release(); if (tr) { tr.stop(); activeTrails--; }
      // a routine shell: a compact fireball that throws real dirt, a thin scorch; no camera shake beyond the blast's own
      const v = V(gx, gy, gz); explosion(v.clone().setY(gy + 0.25), 0.6, { color: 0xff9a3a, dirt: true }); scorch(V(gx, gy - 0.1, gz), 0.9 + S.level * 0.2, 10); sfx.boom?.({ x: gx, z: gz });
      for (const e of mobsIn({ x: gx, z: gz }, FXK.splashR)) { const dd = dist(e.x, e.z, gx, gz); hitMob(e, S.def.dmg * LVL_DMG[S.level - 1] * (1 - Math.min(FXK.splashFall, dd / (FXK.splashR * 2))), { quiet: true }, S); }
      return false;
    } });
  };
  // Frost: cold air spills off the crown and sinks (it is heavier than the air around it), a carpet of frost mist creeps out over the
  // ground to the tower's reach and glitters where it settles, and every chilled mob is rimed: ice crystals bite up around its feet
  // and frost smokes off its body.
  const firePulse = (S, list) => {
    const r = rangeOf(S), gy0 = S.t.y + 0.12, top = S.t.y + S.def.h;
    for (let i = 0, n = cnt(7); i < n; i++) { const a = (i / n) * 6.283 + rand(-0.3, 0.3), sp = rand(0.8, 1.6); gpuFx.emitMatte(S.x + Math.cos(a) * 0.5, top, S.z + Math.sin(a) * 0.5, Math.cos(a) * sp, -0.2, Math.sin(a) * sp, rand(1.0, 1.4), rand(0.3, 0.45), 0xe8f7ff, 2.6, 1.2, 2.2, 0.32); }
    for (let i = 0, n = cnt(14); i < n; i++) {
      const a = (i / n) * 6.283 + rand(-0.2, 0.2), reach = r * rand(0.55, 0.95), drag = 1.4, sp = reach * drag * 1.1;
      gpuFx.emitMatte(S.x + Math.cos(a) * 0.6, gy0, S.z + Math.sin(a) * 0.6, Math.cos(a) * sp, 0.05, Math.sin(a) * sp, rand(1.8, 2.5), rand(0.55, 0.85), i % 3 ? 0xdff4ff : 0xc4e8fb, -0.02, drag, 2.0, 0.3);
    }
    for (let i = 0, n = cnt(10); i < n; i++) { const a = rand(0, 6.283), d = Math.sqrt(rand(0.04, 1)) * r * 0.9, x = S.x + Math.cos(a) * d, z = S.z + Math.sin(a) * d; gpuFx.emitGlow(x, floorAt(x, z) + 0.08, z, 0, 0.05, 0, rand(0.9, 1.6), rand(0.06, 0.1), 0xe8fbff, 2.2, 0, 0, -0.4); }
    let spikes = 0, rimed = 0;
    for (const m of list) {
      if (rimed++ >= 12) break;
      const y = gY(tileAt(m.x, m.z), m.x, m.z), bh = 0.9 * (m.sc || 1);
      // one small crystal bite per tower every couple of seconds: a dozen frost towers otherwise carpet the field in lingering shards
      if (!spikes && !(S.spkAt > performance.now())) { spikes++; S.spkAt = performance.now() + 2200; iceSpikes(V(m.x, y, m.z), { n: 4, r: 0.5 * (m.sc || 1), h: 0.42, delay: 0.02 }); }
      for (let i = 0; i < 2; i++) gpuFx.emitMatte(m.x + rand(-0.25, 0.25), y + rand(0.2, bh), m.z + rand(-0.25, 0.25), rand(-0.2, 0.2), 0.25, rand(-0.2, 0.2), rand(0.9, 1.3), 0.22, 0xeaf8ff, -0.1, 1.5, 2.2, 0.4);
      gpuFx.emitGlow(m.x + rand(-0.2, 0.2), y + rand(0.3, bh), m.z + rand(-0.2, 0.2), 0, 0.2, 0, rand(0.6, 1.0), 0.08, 0xdff6ff, 2.4, 0, 0, -0.4);
    }
    sfx.ice?.({ x: S.x, z: S.z });
    for (const m of list) hitMob(m, S.def.dmg * LVL_DMG[S.level - 1], { slow: FXK.slow, slowT: FXK.slowT, quiet: true }, S);
  };
  // Tier 3 Arcane Spire: 6-target Chain Lightning that shreds swarms & melts elites!
  const fireSpire = (S, list) => {
    const top = V(S.x, S.t.y + S.def.h + 0.3, S.z);
    // Prefer elites first, then closest
    const first = list.find((m) => m.d?.elite) || list[0];
    const chain = [first];
    let cur = first;
    for (let jump = 0; jump < FXK.chainJumps; jump++) {
      let nxt = null, bd = FXK.chainR;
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
      lightning(prev, targetPos, { color: 0xb68aff, thick: idx === 0 ? 0.14 : 0.09, branches: idx === 0 ? 1 : 0, glow: idx === 0 ? 0.6 : 0.45 });
      // where the arc bites: a spit of violet sparks that skitter off the ground and a crackle of tiny motes
      sparks(targetPos, { n: idx === 0 ? 5 : 3, speed: 4, color: 0xd0a6ff, mult: 3, life: 0.35, size: 0.55, bounce: 0.4 });
      if (idx === 0) flash(targetPos, { color: 0xb68aff, k: 5, life: 0.16, dist: 5 });
      const mul = (m.d?.elite ? FXK.eliteMul : 1) * Math.pow(FXK.chainFall, idx);
      hitMob(m, baseDmg * mul, { quiet: idx > 0 }, S);
      prev = targetPos;
    });
    sparks(top, { n: 6, speed: 3, color: 0xd0a6ff, mult: 3, life: 0.3, size: 0.6 });
    sfx.zap?.({ x: S.x, z: S.z });
  };

  // Tier 3 Sanctuary Shrine: pulses a warm golden aura healing nearby heroes & repairing damaged walls/towers!
  const fireSanctuary = (S) => {
    const r = rangeOf(S);
    const c = C();
    let didWork = false; const flows = [];
    if (c?.players) {
      for (const P of c.players) {
        if (P.H.dead || P.H.hp >= P.H.max) continue;
        const pe = P.host ? getLeader() : P.ent;
        if (pe && dist(pe.x, pe.z, S.x, S.z) <= r) {
          const restored = Math.min(P.H.max - P.H.hp, P.H.max * (FXK.healHero[0] + FXK.healHero[1] * S.level));
          P.H.hp += restored; c.run.towerHeals = (c.run.towerHeals || 0) + restored;
          didWork = true; if (flows.length < 8) flows.push(pe.x, gY(tileAt(pe.x, pe.z), pe.x, pe.z) + 0.9, pe.z, 1);
        }
      }
    }
    for (const O of B.list) {
      if (!O.built || O.dead || O.hp >= O.max) continue;
      if (dist(O.x, O.z, S.x, S.z) <= r) {
        O.hp = Math.min(O.max, O.hp + O.max * (FXK.healBuild[0] + FXK.healBuild[1] * S.level));
        didWork = true; if (O !== S && flows.length < 32) flows.push(O.x, O.t.y + Math.min(1.4, (O.def?.h || 1.5) * 0.5), O.z, 0);
      }
    }
    const p = post();
    if (p?.built && !p.dead && p.hp < EC().postMax && dist(p.t.x, p.t.z, S.x, S.z) <= r) {
      p.hp = Math.min(EC().postMax, p.hp + EC().postMax * 0.006);
      didWork = true;
    }
    if (didWork) {
      // the shrine breathes out: a soft warm swell along the ground (no dust: it is a blessing, not a blast), motes welling up out of
      // the shrine, and the heal itself visibly flows: streams of light arc from the shrine and land on each hero and mended building,
      // where they bloom into a little upward shimmer
      for (let i = 0, n = cnt(26), y0 = S.t.y + 0.15; i < n; i++) { const a = (i / n) * 6.283 + rand(-0.1, 0.1), sp = r * 2.2 * rand(0.85, 1.0); gpuFx.emitGlow(S.x + Math.cos(a) * 0.6, y0, S.z + Math.sin(a) * 0.6, Math.cos(a) * sp, 0.15, Math.sin(a) * sp, rand(0.9, 1.1), rand(0.3, 0.42), 0xffe07a, 1.0, 0, 2.2, -0.35); }
      const top = S.t.y + S.def.h * 0.8;
      for (let i = 0, n = cnt(10); i < n; i++) { const a = rand(0, 6.283), rr = rand(0.2, 0.8); gpuFx.emitGlow(S.x + Math.cos(a) * rr, S.t.y + 0.3, S.z + Math.sin(a) * rr, Math.cos(a) * 0.3, rand(1.6, 2.8), Math.sin(a) * 0.3, rand(0.9, 1.4), rand(0.1, 0.16), 0xfff0a0, 2.2, -0.4, 1.0, -0.4); }
      for (let f = 0; f < flows.length; f += 4) {
        const tx = flows[f], ty = flows[f + 1], tz = flows[f + 2], hero = flows[f + 3], col = hero ? 0xfff0a0 : 0xc8ffb0, G = 7;
        for (let i = 0, n = cnt(hero ? 7 : 4); i < n; i++) {
          const L = rand(0.45, 0.7), sx = S.x + rand(-0.25, 0.25), sz = S.z + rand(-0.25, 0.25), ex = tx + rand(-0.2, 0.2), ez = tz + rand(-0.2, 0.2);
          gpuFx.emitGlow(sx, top, sz, (ex - sx) / L, (ty - top) / L + 0.5 * G * L, (ez - sz) / L, L, rand(0.11, 0.17), col, 2.4, G, 0, -0.3);
        }
        after(0.55, () => { for (let i = 0, n = cnt(hero ? 6 : 4); i < n; i++) gpuFx.emitGlow(tx + rand(-0.3, 0.3), ty - 0.5 + rand(0, 0.6), tz + rand(-0.3, 0.3), 0, rand(1.0, 1.8), 0, rand(0.5, 0.8), 0.1, col, 2.4, -0.5, 1.2, -0.4); });
      }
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
    const tr = activeTrails < 28 ? (activeTrails++, trail({ color: 0xff6a2a, width: 0.2, life: 0.2, mult: 2.2 })) : null;
    if (tr) tr.head.copy(from);
    let t = 0; sfx.boom?.(0.35);
    // the throw: the catapult heaves (stretch + lurch toward the target), its footing kicks up dust and the boulder leaves trailing embers
    const ax = gx - S.x, az = gz - S.z, al = Math.hypot(ax, az) || 1;
    kick(S, { squash: -1.2, sway: 1.2, dir: Math.atan2(az / al, ax / al) });
    dustAt(S.x, S.t.y, S.z, cnt(6), { r: 0.7, sp: 2, life: 1.4, size: 0.45 });
    sparks(from, { n: cnt(8), speed: 4, dir: V(ax / al, 1, az / al), cone: 0.5, color: 0xff9a3a, mult: 3.5, life: 0.4, size: 0.7 });
    const dmg = S.def.dmg * LVL_DMG[S.level - 1], H = 6.5;
    const posAt = (k, o) => { o.x = from.x + (gx - from.x) * k; o.y = from.y + (gy - from.y) * k + 4 * H * k * (1 - k); o.z = from.z + (gz - from.z) * k; return o; };
    const land = (sx, sz, rad, dm, size, idx) => {
      const sy = gY(tileAt(sx, sz), sx, sz);
      explosion(V(sx, sy + 0.3, sz), size, { color: 0xff6a2a, dirt: idx === 0 });
      scorch(V(sx, sy - 0.1, sz), rad * 0.6, 12);
      for (const e of mobsIn({ x: sx, z: sz }, rad)) { const dd = dist(e.x, e.z, sx, sz); hitMob(e, dmg * dm * (1 - Math.min(0.45, dd / (rad * 2))), { quiet: idx > 0 }, S); }
    };
    // Cluster split: on the way down the boulder cracks apart in the air (a burst of sparks and grit); two fragments peel off on their
    // own ballistic arcs and land a beat after the main stone, each with its own smaller blast
    const SPLIT = 0.62, P = { x: 0, y: 0, z: 0 }, Q = { x: 0, y: 0, z: 0 };
    let split = false, emberT = 0;
    const fragment = (sx, sz) => {
      const fh = rockPool.alloc(); const p0 = { x: P.x, y: P.y, z: P.z }, k0 = SPLIT, vx0 = (gx - from.x) / T, vz0 = (gz - from.z) / T;
      const vy0 = ((gy - from.y) + 4 * H * (1 - 2 * k0)) / T, TT = T * (1 - k0) + rand(0.08, 0.2), sy = gY(tileAt(sx, sz), sx, sz);
      // horizontal velocity lands it on its spot; vertical follows gravity from the parent's motion at the split
      const fvx = (sx - p0.x) / TT, fvz = (sz - p0.z) / TT, G = Math.max(2, 2 * (p0.y + vy0 * TT - sy) / (TT * TT));
      let ft = 0;
      spawn({ update(dt) {
        ft = Math.min(TT, ft + dt);
        const x = p0.x + fvx * ft, y = p0.y + vy0 * ft - 0.5 * G * ft * ft, z = p0.z + fvz * ft;
        fh?.setPosRot(x, y, z, ft * 9, ft * 7, 0, 0.5);
        if (Math.random() < 0.5) gpuFx.emitGlow(x, y, z, rand(-0.4, 0.4), rand(0, 0.6), rand(-0.4, 0.4), 0.4, 0.14, 0xff8a30, 2.6, 0, 1.5, -0.4);
        if (ft < TT) return true;
        fh?.release(); land(sx, sz, FXK.clusterR, FXK.clusterMul, 0.5, 1); return false;
      } });
    };
    spawn({ update(dt) {
      t += dt; const k = Math.min(1, t / T);
      posAt(k, P);
      h.setPosRot(P.x, P.y, P.z, t * 5, t * 4, 0, 1);
      if (tr) tr.head.set(P.x, P.y, P.z);
      if ((emberT -= dt) <= 0) { emberT = 0.045 / fxQ(); posAt(Math.max(0, k - 0.02), Q); gpuFx.emitMatte(Q.x, Q.y, Q.z, rand(-0.3, 0.3), 0.4, rand(-0.3, 0.3), rand(0.8, 1.2), 0.24, 0x4a4542, -0.3, 1.2, 2.4, 0.45); gpuFx.emitGlow(P.x, P.y, P.z, rand(-1, 1), rand(-0.5, 1), rand(-1, 1), 0.45, 0.12, 0xffa040, 2.8, 3, 0.8, -0.5); }
      if (!split && k >= SPLIT) {
        split = true;
        sparks(V(P.x, P.y, P.z), { n: cnt(12), speed: 5, color: 0xffa040, mult: 3.5, life: 0.5, size: 0.7 });
        debris(V(P.x, P.y, P.z), { n: cnt(4), speed: 3, size: 0.1, colors: [0x6d7683, 0x4a4542] });
        fragment(gx + rand(-2, 2), gz + rand(-2, 2)); fragment(gx + rand(-2, 2), gz + rand(-2, 2));
      }
      if (k < 1) return true;
      h.release(); if (tr) { tr.stop(); activeTrails--; }
      land(gx, gz, FXK.mortarR, 1.0, 0.95, 0);
      sfx.boom?.(0.6);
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
      const best = sample.reduce((b, m) => { const n = mobsIn(m, FXK.splashR).length; return n > b.n ? { m, n } : b; }, { m: list[0], n: 0 }).m;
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
  const BAR_MAX = 32, barPool = [], barList = []; let ctxChip = null, ctxPos = V(), ctxShow = false, ctxKey = ''; const lblWatch = { built: false, at: -99 };
  const getBar = (i) => { if (!barPool[i]) { const pos = V(), o = { pos, on: false }; o.el = addChip('bd-bar', '<span></span><u><i></i></u>', '#ff6a5a', pos, () => o.on && active(), true); barPool[i] = o; } return barPool[i]; };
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
      // the extraction charge: buildings inside the zone shake harder as the beam nears, and keep working
      if (quake.on && S.batch && S.built && !S.dead && dist(S.x, S.z, quake.x, quake.z) <= quake.r + S.rad) { const tt = performance.now() / 1000, k = quake.k; placeBatch(S, Math.sin(tt * 37 + S.x) * 0.07 * k, Math.cos(tt * 31 + S.z) * 0.07 * k, Math.sin(tt * 23 + S.z) * 0.05 * k); }
      else if (S.pz?.on && S.built && !S.dead) poseTick(S, dt);
      if (S.built || S.dead) continue; S.work = 0;
      if (!S.ready) continue;
      if (guest()) { // the host builds; this machine only shows the rising structure and the hammering
        S.work = performance.now() - (S.wt || 0) < 500 ? 1 : 0; const was = S.vp; S.vp += (S.prog - S.vp) * Math.min(1, dt * 10); const y = S.t.y + S.vp * (S.def.h + 0.1); S.below.constant = y; S.above.constant = -y;
        if (S.work > 0 && Math.floor(was * S.def.need * 2.2) !== Math.floor(S.vp * S.def.need * 2.2)) buildBeat(S, S.vp);
        if (S.work > 0) buildTick(S, S.vp, dt);
        if (S.work > 0 && liveRun && !c.dead && dist(l.x, l.z, S.x, S.z) < 2.4) heroWorks = true;
        continue;
      }
      for (const w of ws) if (dist(w.x, w.z, S.x, S.z) < 2.4) { S.work += w.rate * (C()?.mods.build || 1) * (TUNE.buildMul || 1); if (w.hero) heroWorks = true; }
      if (S.work > 0) {
        const was = S.prog; S.prog = Math.min(1, S.prog + S.work * dt / S.def.need); const y = S.t.y + S.prog * (S.def.h + 0.1);
        S.below.constant = y; S.above.constant = -y;
        if (Math.floor(was * S.def.need * 2.2) !== Math.floor(S.prog * S.def.need * 2.2)) buildBeat(S, S.prog);
        buildTick(S, S.prog, dt);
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
    // health and progress bars: sites in progress, and all damaged towers/walls (selected piece already shows HP in its stats card)
    const nearS = liveRun && !c.dead ? near() : null;
    barList.length = 0;
    for (const S of B.list) {
      if (S.dead) continue;
      const site = !S.built, hurt = S.built && S.hp < S.max - 1;
      if (!site && !hurt) continue;
      if (site && !S.ready) continue;
      if (hurt && S === SEL.S) continue;
      barList.push(S);
    }
    if (barList.length > 1) {
      // sites first, then damaged towers (lowest HP% first), then damaged walls (lowest HP% first)
      const rank = (S) => (!S.built ? 0 : S.type === 'wall' ? 2 : 1);
      barList.sort((a, b) => (rank(a) - rank(b)) || ((a.hp / Math.max(1, a.max)) - (b.hp / Math.max(1, b.max))));
    }
    const n = Math.min(BAR_MAX, barList.length);
    for (let i = 0; i < n; i++) {
      const S = barList[i], site = !S.built, b = getBar(i);
      b.pos.set(S.x, S.t.y + S.def.h + 0.5, S.z); b.on = true;
      const p = Math.max(0, Math.min(1, site ? S.prog : S.hp / Math.max(1, S.max)));
      b.el.classList.toggle('site', site);
      b.el.classList.toggle('wall', !site && S.type === 'wall');
      b.el.classList.toggle('mid', !site && p >= 0.35 && p < 0.6);
      b.el.classList.toggle('low', !site && p < 0.35);
      b.el.classList.toggle('hit', !site && S.hurt > 0);
      b.el.style.setProperty('--p', (p * 100).toFixed(1) + '%');
      b.el.querySelector('span').textContent = site ? (S.work > 0 ? `Building… ${Math.round(p * 100)}%` : 'Stand close to build') : `${S.name} ${Math.ceil(S.hp)}`;
    }
    for (let i = n; i < barPool.length; i++) barPool[i].on = false;
    // context prompt: only one "press a key" prompt on screen — the building pill or the economy's F prompt, whichever is closer
    // (a delivery / build-post prompt always wins); the selected building already shows its own card
    const S = nearS && !B.open && nearS !== SEL.S && !(SEL.S?.post && nearS.post) ? nearS : null, ep = EC()?.prompt?.();
    const showCtx = !!S && !(ep && (ep.pri || ep.d < dist(l.x, l.z, S.x, S.z)));
    EC()?.mutePrompt?.(showCtx);
    if (showCtx) {
      if (!ctxChip) {
        ctxChip = { el: addChip('bd-sel', '', '#9fd8ff', ctxPos, () => ctxShow && active(), true), S: null };
        ctxChip.el.addEventListener('click', (e) => { const a = e.target.closest?.('[data-act]'); e.stopPropagation(); if (a && ctxChip.S) actOn(ctxChip.S, 'Key' + a.dataset.act); });
        ctxChip.el.addEventListener('pointerdown', (e) => e.stopPropagation());
      }
      ctxChip.S = S;
      const col = SEL_COL[selType(S)] || 0x9fd8ff;
      ctxPos.set(S.x, S.t.y + selH(S) * 0.55, S.z);
      { const x = parseFloat(ctxChip.el.style.left) || 0, half = (ctxChip.el.parentElement?.clientWidth || innerWidth) / 2, side = x > half ? 'calc(-100% - 70px)' : '70px'; if (ctxChip.el.dataset.side !== side) { ctxChip.el.dataset.side = side; ctxChip.el.style.transform = `translate(${side},-50%)`; } }
      const k = selHtml(S, true);
      if (k !== ctxKey) { ctxKey = k; ctxChip.el.innerHTML = k; ctxChip.el.style.setProperty('--c', '#' + new THREE.Color(col).getHexString()); }
    }
    ctxShow = showCtx;
    if (B.open) { INF.kbdT = Math.max(0, INF.kbdT - dt); showInfo(); } else if (info.style.display !== 'none') showInfo();
    tickHint(dt); if (B.open) tickPreview(dt);
    if (B.open && ghost) { tickGhost(dt); tickNeed(); const t = B.tile; if (t && ghost.visible) { const k = 0.6 + Math.sin(performance.now() / 180) * 0.4; ghost.userData.f.material.opacity = 0.16 + 0.12 * k; } }
    tickSel(dt);
  });

  const reset = () => {
    for (const S of B.list) { removeVisual(S); S.t.solid = false; S.dead = true; } B.list.length = 0; byTile.clear();
    for (const t of [...rubble.keys()]) clearRubble(t);
    B.next = 1; lvlPost.v = 1; setOpen(false); select(null); palKey = ''; for (const b of barPool) b.on = false; ctxShow = false; quake.on = false; setHint(null); hidePreview();
  };
  const placeInstant = (t, type, id = null) => {
    if (!t || t.solid || !TYPES[type]) return null;
    const sid = id ?? B.next++;
    B.next = Math.max(B.next, sid + 1);
    const S = mkSite(t, type, sid, true);
    S.prog = 1; S.built = true; S.ready = true; S.hp = S.max; S.cd = rand(0, 0.5);
    swapToBatch(S);
    if (S.type === 'wall') joinWalls(S);
    return S;
  };
  const structures = () => B.list.filter((S) => S.built && !S.dead);
  return {
    setHint, placeHint, pick: (k) => choose(k), hint: () => HINT.h,
    tileClick, reset, structures, zoneQuake, zoneQuakeOff, zoneRupture, upgradePost, tierGate, postRequirements, place, placeInstant, salvage, repair, repairAny, healWallGroup, wallGroup, upgrade, why, buildR, upgCost, repairCost, postUp: () => upAt(lvlPost.v), postRef, TYPES,
    get open() { return B.open; }, get level() { return lvlPost.v; }, list: () => B.list, open_: setOpen,
    on: (f) => listeners.push(f), addWorker: (f) => workers.push(f),
    mini: (c, mx, my) => { for (const S of B.list) { c.fillStyle = S.type === 'wall' ? '#b8c0cc' : S.type === 'frost' ? '#7fd8ff' : S.type === 'cannon' ? '#ffb060' : '#5aa8ff'; c.globalAlpha = S.built ? 1 : 0.45; const r = S.type === 'wall' ? 5 : 8; c.fillRect(mx(S.x) - r / 2, my(S.z) - r / 2, r, r); } c.globalAlpha = 1; },
  };
};
