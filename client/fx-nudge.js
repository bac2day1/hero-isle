// The one "what now" system. A single resolver ranks every useful next step (P0 survive … P7 learn) and the HUD shows only the winner:
// one short strip under the top bar (icon · plain words · keycap), a lit 3D beacon standing on the target, and an edge arrow with the
// distance when the target is off-screen. Everything else (CP badge, lane ETA chips, build-window chip, hold-Z status card) hangs off the
// same data layer, which prefers the combat api (lanes / leaking / waveInfo / suggest* / postState / roles) and falls back to local estimates.
import { THREE, V, onTick, camera, sfx } from './fx-core.js';
import { buildPostFlow, canPassTerrain } from '../sim/flow.js';
import { DIRS, hexDist, RES, isWalkable } from '../sim/world-gen.js';
import { POST_COST } from './fx-economy.js';

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
// north is -z on the minimap (it always keeps north up)
export const compassOf = (dx, dz) => COMPASS[(Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) + 16) % 8];
const TONE = { red: '#ff5a4a', amber: '#ffb43a', gold: '#ffd34d', blue: '#7fd4ff', green: '#7dffa0', violet: '#c9a8ff' };
const ROLE_ICO = { build: '🏗', hold: '🛡', gather: '🪓', scout: '🧭' };
const ROLE_NAME = { build: 'Builder', hold: 'Hold', gather: 'Gatherer', scout: 'Scout' };
// lanes are named by their unique label ("W", "W2") when combat provides one, keyed by id everywhere
const laneName = (l) => l?.label || l?.compass || '';
const fmt = (s) => Math.floor(Math.max(0, s) / 60) + ':' + String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0');
const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
const an = (w) => (/^[AEIOU]/i.test(w) ? 'an ' : 'a ') + w;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const initNudge = ({ stage, ui, things, combat, econ, build, coach, world, toast }) => {
  const C = () => combat(), EC = () => econ(), BD = () => build(), Wd = () => world.W?.();
  const css = document.createElement('style');
  css.textContent = `
  .nx-top{position:absolute;left:50%;top:66px;transform:translateX(-50%);z-index:6;display:none;align-items:center;justify-content:center;flex-wrap:wrap;row-gap:6px;gap:8px;max-width:calc(100vw / var(--ui,1) - 2 * var(--mini-w,300px) - 44px);pointer-events:none;font-family:system-ui,sans-serif;--fs:20px}
  body.in-run .nx-top.on{display:flex}
  body.nx-placing .nx-top{display:none!important}
  .nx-strip{position:relative;display:inline-flex;align-items:center;gap:.5em;max-width:100%;min-width:0;flex:0 1 auto;padding:.32em .5em .32em .45em;border-radius:.75em;
    background:linear-gradient(180deg,rgba(24,34,54,.95),rgba(10,16,28,.95));border:2px solid var(--c,#ffd34d);color:#fff;font:800 var(--fs)/1.15 system-ui,sans-serif;
    box-shadow:0 .1em 0 rgba(0,0,0,.35),0 .45em 1.2em rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.12);pointer-events:auto;cursor:pointer;white-space:nowrap;text-shadow:0 1px 2px #000;transform-origin:50% 0}
  .nx-strip .ico{font-size:1.1em;line-height:1;filter:drop-shadow(0 1px 2px #000)}
  .nx-strip .tx{overflow:hidden;text-overflow:clip;min-width:0}
  .nx-strip.wrap{white-space:normal}.nx-strip.wrap .tx{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.15}
  .nx-strip .tx em{font-style:normal;color:var(--c,#ffd34d)}
  .nx-kc{display:inline-flex;align-items:center;justify-content:center;min-width:1.45em;height:1.45em;padding:0 .3em;box-sizing:border-box;border-radius:.3em;
    background:linear-gradient(180deg,#fff6cf,#ffd34d 58%,#eab01c);color:#241a00;font:900 .82em/1 system-ui,sans-serif;border:1px solid #fff3b0;border-bottom:.2em solid #a8740a;
    box-shadow:0 .12em .3em rgba(0,0,0,.55);text-shadow:none;flex:none}
  .nx-strip .ds{font:800 .68em ui-monospace,monospace;color:#bcd0f0;opacity:.9;flex:none}
  .nx-strip.p0{animation:nxRed 1.1s ease-in-out infinite}.nx-strip.p1{animation:nxAmb 1.4s ease-in-out infinite}
  @keyframes nxRed{50%{box-shadow:0 0 0 .18em rgba(255,90,74,.35),0 0 1.4em .2em rgba(255,90,74,.55),0 .45em 1.2em rgba(0,0,0,.5)}}
  @keyframes nxAmb{50%{box-shadow:0 0 0 .14em rgba(255,180,58,.28),0 0 1.1em .1em rgba(255,180,58,.45),0 .45em 1.2em rgba(0,0,0,.5)}}
  .nx-strip.done::after{content:'✓';position:absolute;right:-.6em;top:-.55em;width:1.2em;height:1.2em;border-radius:50%;background:#7dffa0;color:#06210f;font:900 .7em/1.2em system-ui;text-align:center;animation:nxDone .9s ease-out forwards}
  @keyframes nxDone{0%{transform:scale(.2)}35%{transform:scale(1.3)}100%{transform:scale(1);opacity:0}}
  .nx-chip{flex:none;display:inline-flex;align-items:center;gap:.35em;padding:.28em .6em;border-radius:999px;background:rgba(10,16,28,.9);border:1.5px solid var(--c,#9fd8ff);color:#eaf4ff;
    font:800 calc(var(--fs)*.68)/1 system-ui,sans-serif;white-space:nowrap;box-shadow:0 .3em .8em rgba(0,0,0,.45);pointer-events:auto}
  .nx-chip b{color:var(--c,#9fd8ff);font-variant-numeric:tabular-nums}
  .nx-chip.bw{animation:nxAmb 1.6s ease-in-out infinite}
  .nx-chip.role{cursor:pointer}
  .nx-edge{position:absolute;inset:0;pointer-events:none;z-index:6;overflow:hidden}
  .nx-arr{position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;gap:6px;padding:4px 10px 4px 4px;border-radius:999px;background:rgba(10,16,28,.9);
    border:2px solid var(--c,#ffd34d);color:#fff;font:800 14px/1 system-ui,sans-serif;white-space:nowrap;box-shadow:0 6px 16px rgba(0,0,0,.5)}
  .nx-arr i{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;background:var(--c,#ffd34d);color:#10141c;font:900 17px/1 system-ui;font-style:normal}
  .nx-arr.cp i{background:conic-gradient(var(--c) var(--p,100%),rgba(255,255,255,.14) 0);color:#fff;position:relative}
  .nx-arr.cp i::before{content:'';position:absolute;inset:4px;border-radius:50%;background:#101828}
  .nx-arr.cp i span{position:relative;font-size:14px}
  .nx-arr.eta{border-color:#ff7a5a;padding:3px 9px 3px 3px;font-size:13px}.nx-arr.eta i{background:#ff7a5a;width:24px;height:24px;font-size:14px}
  .nx-lbl{position:absolute;transform:translate(-50%,-100%);padding:3px 9px;border-radius:8px;background:rgba(10,16,28,.9);border:1.5px solid var(--c,#ffd34d);color:#fff;
    font:900 13px/1.1 system-ui,sans-serif;letter-spacing:.04em;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,.5);pointer-events:none}
  .nx-lbl small{display:block;font:700 10.5px system-ui;letter-spacing:0;opacity:.8}
  .nx-stat{position:absolute;left:50%;top:118px;transform:translateX(-50%);z-index:9;display:none;width:min(620px,calc(92vw / var(--ui,1)));padding:12px 14px 10px;border-radius:16px;
    background:linear-gradient(180deg,rgba(20,30,50,.96),rgba(9,14,26,.96));border:1.5px solid rgba(159,216,255,.45);box-shadow:0 18px 40px rgba(0,0,0,.6);color:#eaf2ff;font:600 13px/1.3 system-ui,sans-serif;pointer-events:none}
  .nx-stat.on{display:block;animation:nxPop .22s cubic-bezier(.3,1.5,.5,1)}
  @keyframes nxPop{from{transform:translateX(-50%) translateY(-10px) scale(.96);opacity:0}}
  .nx-stat h4{margin:0 0 8px;display:flex;justify-content:space-between;align-items:center;font:900 13px system-ui;letter-spacing:.08em;color:#9fd8ff}
  .nx-stat h4 span{font:800 12px system-ui;letter-spacing:0;color:#ffd34d}
  .nx-g{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .nx-c{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:11px;padding:8px 10px}
  .nx-c > b{display:block;font:900 11px system-ui;letter-spacing:.07em;color:#8fb2e0;margin-bottom:5px}
  .nx-r{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:2px 0;font:700 13px system-ui}
  .nx-r u{text-decoration:none;font:800 12px ui-monospace,monospace;color:#cfe0ff}
  .nx-bar{height:6px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:3px}.nx-bar i{display:block;height:100%;background:var(--c,#7dffa0)}
  .nx-ok{color:#7dffa0}.nx-no{color:#ff8a7a}
  body.nx-on .ec-bar .ec-goal,body.nx-on .ec-arrow{display:none!important}
  body.nx-placing .ec-bar .ec-goal{display:inline-flex!important}`;
  document.head.appendChild(css);

  const top = document.createElement('div'); top.className = 'nx-top';
  const roleChip = document.createElement('div'); roleChip.className = 'nx-chip role'; roleChip.style.display = 'none';
  const strip = document.createElement('div'); strip.className = 'nx-strip';
  const waveChip = document.createElement('div'); waveChip.className = 'nx-chip'; waveChip.style.display = 'none';
  top.append(roleChip, strip, waveChip);
  roleChip.addEventListener('click', (ev) => { ev.stopPropagation(); window.__squad?.showRoleCall?.(); });
  const edge = document.createElement('div'); edge.className = 'nx-edge';
  const arrEl = document.createElement('div'); arrEl.className = 'nx-arr'; arrEl.style.display = 'none';
  const cpEl = document.createElement('div'); cpEl.className = 'nx-arr cp'; cpEl.style.display = 'none';
  const lblEl = document.createElement('div'); lblEl.className = 'nx-lbl'; lblEl.style.display = 'none';
  const etaPool = [];
  const stat = document.createElement('div'); stat.className = 'nx-stat';
  edge.append(lblEl, arrEl, cpEl);
  stage.append(top, edge, stat);

  // ------------------------------------------------------------------ data layer (combat api first, local estimates second)
  const D = { lanesW: [], waveLanes: null, leakSeen: new Set(), walls: new Map(), leakCd: {}, wallN: {}, leakOn: null, nBuilt: 0, leaks: [], cpHist: [], flow: { key: '', d: new Map(), structAt: new Map() }, flowSig: '', paths: new Map(), sugg: new Map(), postSug: null, postSugW: null, stockSince: 0, lastWave: 0, run: null };
  let hooked = false;
  const hook = () => {
    const c = C(); if (hooked || !c?.onWorld) return; hooked = true;
    c.onWorld((type, d) => {
      if (type === 'wave') { D.waveLanes = (d.lanes || []).map(([x, z]) => ({ x, z })); D.lastWave = performance.now() / 1000; D.waveN = d.n; }
      if (type === 'reset') resetRun();
    });
  };
  const resetRun = () => { D.wallN = {}; D.leakCd = {}; D.leakOn = null; D.nBuilt = 0; D.walls = new Map(); D.waveLanes = null; D.leakSeen.clear(); D.leaks.length = 0; D.cpHist.length = 0; D.paths.clear(); D.sugg.clear(); D.flowSig = ''; D.stockSince = 0; G.cur = null; G.pinned = 0; };
  const post = () => EC()?.post;
  const postBuilt = () => !!post()?.built && !post().dead;
  const postXZ = () => { const p = post(); return p ? { x: p.t.x, z: p.t.z } : { x: 0, z: 0 }; };
  const portalTile = (x, z) => world.tileAt?.(x, z);

  // lanes: active assault lanes (the api, else the last wave's portals, else the two nearest lane portals as "expected")
  const lanes = () => {
    const c = C(), api = c?.lanes?.();
    if (Array.isArray(api) && api.length) return api;
    const W = Wd(); if (!W) return [];
    const P = postXZ(); let src = D.waveLanes;
    if (!src || !src.length) {
      src = (W.lanes || []).map((l) => W.portals?.[l.portal]).filter(Boolean).map((p) => W.map.get(p.q + ',' + p.r)).filter(Boolean)
        .sort((a, b) => dist(a.x, a.z, P.x, P.z) - dist(b.x, b.z, P.x, P.z)).slice(0, 2).map((t) => ({ x: t.x, z: t.z, guess: true }));
    }
    const now = performance.now() / 1000;
    return src.map((s) => {
      const t = portalTile(s.x, s.z), id = t ? `${t.q},${t.r}` : `${Math.round(s.x)},${Math.round(s.z)}`;
      const leaks20 = D.leaks.filter((k) => k.lane === id && now - k.t < 20).length;
      return { id, portalId: id, x: s.x, z: s.z, compass: compassOf(s.x - P.x, s.z - P.z), active: !s.guess, leaks20, mobs: 0 };
    }).map((l, i, all) => { const n = all.slice(0, i).filter((q) => q.compass === l.compass).length; return { ...l, label: n ? l.compass + (n + 1) : l.compass }; });
  };
  const waveInfo = () => {
    const c = C(), api = c?.waveInfo?.(); if (api) return api;
    const R = c?.run || c?.state?.R; const s = c?.waveShort?.() || ''; const m = /W(\d+)\s*·\s*(\d+):(\d\d)/.exec(s);
    if (!m || !R) return null;
    return { n: +m[1], nextAt: (R.t || 0) + (+m[2]) * 60 + (+m[3]), buildWindow: false, buildWindowLeft: 0, lanesChanged: false };
  };
  const postState = () => {
    const c = C(), api = c?.postState?.(); if (api) return api;
    const p = post(); if (!p) return null; const max = EC().postMax || 1;
    return { built: !!p.built, hp: p.hp ?? max, max, ratio: p.built ? Math.max(0, (p.hp ?? max) / max) : 1, x: p.t.x, z: p.t.z };
  };
  const laneOfXZ = (x, z, L) => { const P = postXZ(); const a = Math.atan2(x - P.x, z - P.z); let best = null, bd = 9; for (const l of L) { let d = Math.abs(Math.atan2(l.x - P.x, l.z - P.z) - a); if (d > Math.PI) d = 2 * Math.PI - d; if (d < bd) { bd = d; best = l; } } return best; };
  const trackLeaks = (L) => {
    const c = C(), p = post(); if (!c || !postBuilt()) return; const now = performance.now() / 1000;
    for (const m of c.mobs?.() || []) {
      if (m.state === 'dead' || m.lair || D.leakSeen.has(m.id)) continue;
      if (dist(m.x, m.z, p.t.x, p.t.z) < 6) { D.leakSeen.add(m.id); const l = laneOfXZ(m.x, m.z, L); D.leaks.push({ t: now, lane: l?.id || '?' }); }
    }
    if (!C()?.lanes) { const cnt = new Map(); for (const m of c.mobs?.() || []) { if (m.state === 'dead' || m.lair) continue; const l = laneOfXZ(m.x, m.z, L); if (l) cnt.set(l.id, (cnt.get(l.id) || 0) + 1); } for (const l of L) l.mobs = cnt.get(l.id) || 0; }
    if (D.leakSeen.size > 4000) D.leakSeen.clear();
    while (D.leaks.length && now - D.leaks[0].t > 30) D.leaks.shift();
    const ps = postState(); if (ps) { D.cpHist.push({ t: now, r: ps.ratio }); while (D.cpHist.length && now - D.cpHist[0].t > 20) D.cpHist.shift(); }
  };
  const leaking = (L) => {
    // urgent and rare: ≥6 mobs through one lane in 20 s AND the post lost ≥3% in that window; a lane that just got a tower/wall for its leak
    // gets 30 s to show the fix works; once raised, the alarm holds 6 s so it never flickers
    if (!postBuilt()) { D.leakOn = null; return null; }
    const now = performance.now() / 1000;
    const drop = D.cpHist.length ? Math.max(...D.cpHist.map((h) => h.r)) - D.cpHist[D.cpHist.length - 1].r : 0;
    const cand = L.filter((l) => l.active !== false && (l.leaks20 || 0) >= 6 && !((D.leakCd[l.id] || 0) > now)).sort((a, b) => b.leaks20 - a.leaks20)[0];
    if (cand && drop >= 0.03) { D.leakOn = { id: cand.id, at: now }; return cand; }
    if (D.leakOn && now - D.leakOn.at < 6 && !((D.leakCd[D.leakOn.id] || 0) > now)) { const l = L.find((q) => q.id === D.leakOn.id); if (l) return l; }
    D.leakOn = null; return null;
  };

  // the current mob route from every lane to the Command Post (shared with the build menu's chevrons)
  const structsNow = (extra) => {
    const p = post(); if (!p) return null;
    const out = [{ x: p.t.x, z: p.t.z }];
    for (const S of BD()?.list?.() || []) if (!S.dead) out.push({ x: S.x, z: S.z });
    for (const t of [].concat(extra || [])) out.push({ x: t.x, z: t.z });
    return out;
  };
  const walkFlow = (W, flow, from) => {
    const tileAt = world.tileAt; let F = tileAt(from.x, from.z); if (!F) return { tiles: [], sealed: null };
    const tiles = [F]; let sealed = null, v = flow.d.get(F.q + ',' + F.r);
    if (v === undefined) return { tiles: [], sealed: null };
    for (let i = 0; i < 400 && v > 0; i++) {
      let best = null, bd = v;
      for (let k = 0; k < 6; k++) { const n = W.map.get((F.q + DIRS[k][0]) + ',' + (F.r + DIRS[k][1])); if (!n || !canPassTerrain(F, n, k)) continue; const nv = flow.d.get(n.q + ',' + n.r); if (nv !== undefined && nv < bd) { bd = nv; best = n; } }
      if (!best) break; F = best; v = bd; tiles.push(F);
      if (!sealed && flow.structAt.get(F.q + ',' + F.r)) sealed = F;
    }
    return { tiles, sealed, cost: flow.d.get(tiles[0].q + ',' + tiles[0].r) };
  };
  // dry-run the post flow (optionally with one extra solid hex) and walk every lane; cheap enough to run on a hover change
  const routes = (L, extraTile) => {
    const W = Wd(), s = structsNow(extraTile); if (!W || !s) return [];
    const f = { key: '', d: new Map(), structAt: new Map() };
    buildPostFlow(W, s, world.tileAt, f, true);
    return L.map((l) => ({ lane: l, ...walkFlow(W, f, l) }));
  };
  const refreshPaths = (L) => {
    const s = structsNow(); if (!s) { D.paths.clear(); return; }
    const sig = s.map((p) => `${Math.round(p.x)},${Math.round(p.z)}`).join(';') + '|' + L.map((l) => l.id).join(',');
    if (sig === D.flowSig) return; D.flowSig = sig; D.paths.clear(); D.sugg.clear();
    for (const r of routes(L)) D.paths.set(r.lane.id, r);
  };
  const okTower = (t) => { const w = BD()?.why?.(t, 'arrow'); return w === '' || (typeof w === 'string' && w.startsWith('Need')); };
  const suggestTower = (lane) => {
    if (!lane) return null;
    const c = C(), api = c?.suggestTowerTile?.(lane.id); if (api) return api;
    if (D.sugg.has(lane.id)) return D.sugg.get(lane.id);
    const p = post(), r = D.paths.get(lane.id), W = Wd(); if (!p || !r || !W) return null;
    const on = new Set(r.tiles), rng = BD()?.TYPES?.arrow?.range || 9.5, taken = new Set([...D.sugg.values()].filter(Boolean).map((s) => s.q + ',' + s.r));
    let best = null, bs = -1e9;
    for (const pt of r.tiles) {
      const hd = hexDist(pt.q, pt.r, p.t.q, p.t.r); if (hd < 3 || hd > 9) continue;
      for (const [a, b] of DIRS) {
        const n = W.map.get((pt.q + a) + ',' + (pt.r + b)); if (!n || on.has(n) || taken.has(n.q + ',' + n.r) || !okTower(n)) continue;
        let cover = 0; for (const q of r.tiles) if (dist(q.x, q.z, n.x, n.z) < rng * 0.85) cover++;
        const s = cover - Math.abs(hexDist(n.q, n.r, p.t.q, p.t.r) - 6) * 1.5;
        if (s > bs) { bs = s; best = n; }
      }
    }
    const out = best ? { q: best.q, r: best.r, x: best.x, z: best.z, y: best.y, type: 'arrow' } : null;
    D.sugg.set(lane.id, out); return out;
  };
  // a castle-wall run across the lane, like the KayKit art: a straight run across the lane that zig-zags along the hex grid (it alternates two
  // directions 60° apart), anchored on ground mobs cannot cross at one end and leaving a gap at the other, so mobs walk round it; or two staggered
  // runs (anchored on opposite sides) forming a chicane. Never a ring. Must add ≥ 4 steps to the route and never seal it. 4–9 walls. Cached per layout.
  const wallSpot = (lane, maxN = 9) => {
    const key = lane.id + '|' + D.flowSig + '|' + maxN; if (D.walls.has(key)) return D.walls.get(key);
    const p = post(), r = D.paths.get(lane.id), W = Wd(), b = BD(); let best = null;
    if (p && r && W && b && r.tiles.length > 6) {
      const at = (t, k) => t && W.map.get((t.q + DIRS[((k % 6) + 6) % 6][0]) + ',' + (t.r + DIRS[((k % 6) + 6) % 6][1]));
      const dirOf = (a, z) => DIRS.findIndex(([dq, dr]) => a.q + dq === z.q && a.r + dr === z.r);
      const blocked = (t) => !t || !isWalkable(t) || t.solid; // water, mountain, a cliff the flow cannot climb, or a building: an anchor
      const okWall = (t) => { if (!t || t.solid) return false; const w = b.why?.(t, 'wall'); return w === '' || (typeof w === 'string' && w.startsWith('Need')); };
      // from a path hex, step across the lane alternating two directions; stop at anything we cannot build on
      const walk = (pt, d1, d2) => { const out = []; let t = pt; for (let i = 0; i < 9; i++) { const n = at(t, i % 2 ? d2 : d1); if (!okWall(n)) return { hexes: out, anchored: blocked(n) || n.lv !== t.lv }; out.push(n); t = n; } return { hexes: out, anchored: false }; };
      const crossings = [];
      for (let i = 1; i < r.tiles.length - 1; i++) {
        const pt = r.tiles[i], hd = hexDist(pt.q, pt.r, p.t.q, p.t.r); if (hd < 4 || hd > 9 || !okWall(pt)) continue;
        const k = dirOf(pt, r.tiles[i + 1]); if (k < 0) continue;
        const A = walk(pt, k + 1, k + 2), Bs = walk(pt, k - 1, k - 2); // the run is straight across the lane (60° zig-zag)
        crossings.push({ i, A, B: Bs, full: [...Bs.hexes.slice().reverse(), pt, ...A.hexes] });
      }
      // runs: from an anchored end across the path and 1-3 hexes past it (the far end stays open); where the lane is too wide to reach from an
      // anchor, a free-standing run centred on the path (mobs must walk round one of its ends)
      const runsOf = (c) => {
        const out = [], L = c.full, ip = c.B.hexes.length; // index of the path hex in L
        for (const past of [1, 2, 3]) {
          if (c.B.anchored) { const n = ip + 1 + past; if (n <= 9) out.push({ side: 'B', hexes: L.slice(0, n) }); }
          if (c.A.anchored) { const n = (L.length - ip) + past; if (n <= 9) out.push({ side: 'A', hexes: L.slice(Math.max(0, ip - past)).reverse() }); }
        }
        for (const n of [5, 7, 9]) for (const off of [0, -1, 1]) { const st = ip - Math.floor(n / 2) + off; if (st >= 0 && st + n <= L.length) out.push({ side: 'F', hexes: L.slice(st, st + n) }); }
        return out;
      };      const base = r.cost || r.tiles.length; let bs = -1e9, evals = 0; const dbg = D.wallDbg = { cross: crossings.length, anchA: crossings.filter((c) => c.A.anchored).length, anchB: crossings.filter((c) => c.B.anchored).length, lens: crossings.map((c) => c.full.length).join(','), sealed: 0, maxGain: -1 };
      const tryRun = (hexes) => {
        if (hexes.length < 4 || hexes.length > Math.min(9, maxN) || evals > 140) return; evals++;
        const r2 = routes([lane], hexes)[0]; if (!r2 || !(r2.cost < 250)) { dbg.sealed++; return; }
        const gain = r2.cost - base, sc = gain - 0.35 * hexes.length; dbg.maxGain = Math.max(dbg.maxGain, gain);
        if (gain >= 4 && sc > bs) { const t = hexes[0], n = hexes.length; bs = sc; best = { q: t.q, r: t.r, x: t.x, z: t.z, y: t.y, gain, left: n, line: hexes.slice(1).map((q) => ({ q: q.q, r: q.r })), mid: { x: hexes.reduce((a, q) => a + q.x, 0) / n, z: hexes.reduce((a, q) => a + q.z, 0) / n } }; }
      };
      const all = crossings.map((c) => ({ c, runs: runsOf(c) }));
      for (const { runs } of all) for (const ru of runs) tryRun(ru.hexes);
      // chicane: a short run from one side, and 2-3 hexes further down the lane a run from the other side
      for (let x = 0; x < all.length; x++) for (let y = x + 1; y < all.length; y++) {
        const gap = all[y].c.i - all[x].c.i; if (gap < 2 || gap > 3) continue;
        for (const r1 of all[x].runs) for (const r2 of all[y].runs) {
          if (r1.side === r2.side || r1.side === 'F' || r2.side === 'F' || r1.hexes.length + r2.hexes.length > 9 || r1.hexes.length < 2 || r2.hexes.length < 2) continue;
          if (r1.hexes.some((h) => r2.hexes.includes(h))) continue;
          tryRun([...r1.hexes, ...r2.hexes]);
        }
      }
    }
    if (D.walls.size > 40) D.walls.clear();
    D.walls.set(key, best); return best;
  };  const suggestPost = () => {
    const c = C(), api = c?.suggestPostTiles?.(); if (Array.isArray(api) && api.length) return api;
    const W = Wd(), e = EC(); if (!W || !e) return [];
    if (D.postSugW === W && D.postSug) return D.postSug;
    const near = (kind, t) => { let b = 1e9; for (const n of W.nodes || []) if (n.kind === kind && n.amount > 0) b = Math.min(b, hexDist(n.q, n.r, t.q, t.r)); return b; };
    const laneTiles = []; for (const l of W.lanes || []) for (const [q, r] of l.path || []) laneTiles.push([q, r]);
    const cands = [];
    for (const t of W.tiles) {
      const hd = hexDist(0, 0, t.q, t.r); if (hd > Math.max(6, (W.homeR || 9) - 2)) continue;
      if (e.placeWhy?.(t)) continue;
      let conv = 0; const seen = new Set(); for (const [q, r] of laneTiles) if (hexDist(q, r, t.q, t.r) <= 4) seen.add(q + ',' + r); conv = Math.min(4, Math.floor(seen.size / 3));
      cands.push({ t, score: conv * 2 - near('wood', t) * 0.6 - near('stone', t) * 0.6 - hd * 0.35 });
    }
    cands.sort((a, b) => b.score - a.score);
    D.postSug = cands.slice(0, 3).map(({ t, score }) => ({ q: t.q, r: t.r, x: t.x, z: t.z, y: t.y, score, why: 'near wood & stone' })); D.postSugW = W;
    return D.postSug;
  };
  const nearestNode = (kind) => {
    const W = Wd(), l = world.leader?.(); if (!W || !l) return null; let best = null, bd = 1e9;
    // only deposits F can actually work: the economy's found list (e.found, i.e. really seen); unknown ones are the scout goal's job
    const found = EC()?.nodes?.();
    if (Array.isArray(found)) { for (const e of found) { if (e.node.kind !== kind || !(e.node.amount > 0)) continue; const d = dist(e.t.x, e.t.z, l.x, l.z); if (d < bd) { bd = d; best = e.t; } } }
    else {
      const known = world.isKnown || (() => true);
      for (const n of W.nodes || []) { if (n.kind !== kind || !(n.amount > 0)) continue; const t = W.map.get(n.q + ',' + n.r); if (!t || !known(t.x, t.z)) continue; const d = dist(t.x, t.z, l.x, l.z); if (d < bd) { bd = d; best = t; } }
    }
    return best && { x: best.x, z: best.z, y: best.y };
  };
  // the nearest deposit of a kind close by that nobody has seen yet (opening fog): only its direction is given (no beacon on it)
  const nearbyUnseen = (kind, maxD = 16) => {
    const W = Wd(), l = world.leader?.(); if (!W || !l) return null; let best = null, bd = maxD;
    for (const n of W.nodes || []) { if (n.kind !== kind || !(n.amount > 0)) continue; const t = W.map.get(n.q + ',' + n.r); if (!t) continue; const d = dist(t.x, t.z, l.x, l.z); if (d < bd) { bd = d; best = t; } }
    return best && { x: best.x, z: best.z, y: best.y, compass: compassOf(best.x - l.x, best.z - l.z) };
  };
  const roles = () => {
    const c = C(), api = c?.roles?.(); if (Array.isArray(api) && api.length) return api;
    return window.__squad?.roles?.() || [];
  };
  const myRole = () => { const c = C(), r = roles(); const me = r.find((x) => x.P === c?.players?.[0]) || r[0]; return me || null; };
  const pendingPerks = () => {
    const u = window.__upgrades?.pendingPerks?.() ?? window.__upg?.pendingPerks?.();
    if (typeof u === 'number') return u;
    const el = document.querySelector('.up-callout'); if (!el || el.style.display === 'none' || !el.offsetParent) return 0;
    const m = /(\d+)\s*PERK/.exec(el.textContent || ''); return m ? +m[1] : 0;
  };
  const lackAll = (cost) => { const st = EC()?.stock || {}; return Object.keys(cost || {}).filter((q) => (st[q] || 0) < cost[q]).map((q) => ({ k: q, n: cost[q] - (st[q] || 0) })); };
  const mobsNearPost = (r = 25) => { const pp = post(); if (!pp) return 0; let n = 0; for (const m of C()?.mobs?.() || []) if (m.state !== 'dead' && !m.lair && dist(m.x, m.z, pp.t.x, pp.t.z) < r) n++; return n; };
  const lack = (cost) => { const st = EC()?.stock || {}; const k = Object.keys(cost).find((q) => (st[q] || 0) < cost[q]); return k ? { k, n: cost[k] - (st[k] || 0) } : null; };

  // ------------------------------------------------------------------ the resolver: every valid goal, most urgent first
  const S = { L: [], wave: null, leak: null };
  const resolve = () => {
    const c = C(), e = EC(), b = BD(), out = []; if (!c || !e) return out;
    const add = (g) => out.push(g);
    const p = post(), ps = postState(), me = world.leader?.(), role = myRole()?.role || 'build', L = S.L;
    if (c.dead) {
      const H = c.hero || {}, rt = Math.ceil(H.rt || 0), hasPost = !!post()?.built;
      add({ id: 'dead', prio: 0, icon: '💀', text: H.rezBy ? 'A teammate is reviving you…' : hasPost && rt < 900 ? `Respawning in ${fmt(rt)} — or a teammate can revive you` : 'Down — a teammate can revive you at your grave', short: hasPost && rt < 900 ? `Respawning in ${fmt(rt)}` : 'Down — wait for a revive', target: null, tone: 'red' });
      return out;
    }
    // ---- teammates down close by / Command Post in danger
    const rows = c.botStatus?.() || [];
    rows.forEach((r, i) => { if (i === 0 || !r.dead || !me) return; const d = dist(r.x, r.z, me.x, me.z); if (d < 26) add({ id: 'rez:' + i, prio: 0, icon: '💀', text: `Revive ${r.name} — stand at the grave 3 s`, short: `Revive ${r.name}`, target: null, tone: 'red' }); });
    // ---- Command Post low: repair it (H) when the stock covers it; else, unless a crowd is on it, fetch what the repair costs
    // (sitting on "defend it!" with nothing to do while it bled out for minutes lost solo runs)
    if (ps?.built && ps.ratio < 0.35) {
      const pct = Math.round(ps.ratio * 100), atPost = me && dist(me.x, me.z, ps.x, ps.z) < 3.2;
      const rc = b?.repairCost?.({ post: true, hp: ps.hp, max: ps.max, level: b.level || 1 }) || null, canFix = !!rc && Object.keys(rc).length > 0 && e.canPay(rc);
      // a crowd actually on the Post (within ~9 u, i.e. hitting it) is fought first; a trickle down the lane is not a reason to stand there
      const swarm = mobsNearPost(9) > 4, pTarget = { x: ps.x, z: ps.z, y: p?.t?.y };
      if (canFix) add({ id: 'cp-low:repair', prio: 0, icon: '🔧', text: `Command Post at ${pct}% — repair it (H)`, short: `Repair the Post (H) · ${pct}%`, key: 'H', target: atPost ? null : pTarget, label: 'REPAIR', near: true, tone: 'red' });
      else {
        add({ id: 'cp-low', prio: swarm ? 0 : 2.6, icon: '🏰', text: `Command Post at ${pct}% — defend it!`, short: `Post ${pct}% — defend it!`, key: null, target: null, tone: 'red' });
        const miss = rc ? lackAll(rc) : [];
        if (!swarm && miss.length && !e.carrying?.()) {
          const n0 = miss.map((m) => ({ m, n: nearestNode(m.k) })), pick = n0.find((q) => q.n) || n0[0];
          const k = pick.m.k, verb = k === 'wood' ? 'CHOP' : 'MINE';
          add({ id: 'repair-stock:' + k, prio: 0.9, icon: k === 'wood' ? '🪓' : '⛏', text: `Get ${miss.map((m) => `${m.n} ${RES[m.k].name.toLowerCase()}`).join(' · ')} to repair the Command Post (${pct}%)`, short: `Get ${miss.map((m) => `${m.n} ${RES[m.k].name.toLowerCase()}`).join(' · ')} to repair`, key: 'F', target: pick.n, label: verb, near: true, gather: k, tone: 'red' });
        }
      }
    }
    // ---- before the Command Post
    if (!p) {
      const s = suggestPost()[0];
      add({ id: 'cp-place', prio: 1.5, icon: '🏰', text: 'Place your Command Post', key: 'B', target: s ? { x: s.x, z: s.z, y: s.y } : null, label: 'GOOD SPOT', tone: 'gold' });
      return out;
    }
    if (!p.built) {
      if (e.carrying?.()) add({ id: 'cp-deliver', prio: 1.5, icon: '📦', text: 'Carry your load to the Command Post', target: { x: p.t.x, z: p.t.z, y: p.t.y }, label: 'DELIVER', tone: 'gold' });
      else if (e.siteReady?.()) add({ id: 'cp-build', prio: 1.5, icon: '🔨', text: 'Build the Command Post — walk to it', key: 'F', target: { x: p.t.x, z: p.t.z, y: p.t.y }, label: 'BUILD', tone: 'gold' });
      else { const k = lack(POST_COST); if (k) { const n = nearestNode(k.k), u = n ? null : nearbyUnseen(k.k), nm = RES[k.k].name.toLowerCase(), where = u ? ` — ${k.k === 'wood' ? 'trees' : 'rocks'} to the ${u.compass}` : ''; add({ id: 'cp-stock:' + k.k, prio: 1.5, icon: k.k === 'wood' ? '🪓' : '⛏', text: `${k.k === 'wood' ? 'Chop' : 'Mine'} ${k.n} more ${nm} for the Command Post${where}`, short: `${k.k === 'wood' ? 'Chop' : 'Mine'} ${k.n} ${nm} for the Post${u ? ' ' + u.compass : ''}`, key: n ? 'F' : null, target: n || u, dirOnly: !n && !!u, label: n ? (k.k === 'wood' ? 'CHOP' : 'MINE') : `${k.k === 'wood' ? 'TREES' : 'ROCKS'} ${u?.compass || ''}`.trim(), near: true, gather: k.k, tone: 'gold' }); } }
      return out;
    }
    // ---- a load in your hands always goes home first: nothing else is doable until it is delivered
    const carrying = !!e.carrying?.();
    if (carrying) add({ id: 'deliver', prio: 0.95, icon: '📦', text: 'Deliver your load to the Command Post', short: 'Deliver to the Command Post', key: 'F', target: { x: p.t.x, z: p.t.z, y: p.t.y }, label: 'DELIVER', near: true, tone: 'gold' });
    const arrow = b?.TYPES?.arrow, wallT = b?.TYPES?.wall, canArrow = arrow && e.canPay(arrow.cost);
    const list = (b?.list?.() || []).filter((s) => !s.dead), towersL = list.filter((s) => s.type !== 'wall'), towers = towersL.length;
    // the tower floor counts towers that actually stand (a placed site does not shoot)
    const builtL = towersL.filter((s) => s.built), builtT = builtL.length;
    const active = L.filter((l) => l.active !== false);
    const now = performance.now() / 1000;
    // a placed tower only rises while someone stands next to it
    const sites = list.filter((s) => !s.built);
    if (sites.length && me) { const s = sites.slice().sort((a, z) => dist(a.x, a.z, me.x, me.z) - dist(z.x, z.z, me.x, me.z))[0]; add({ id: 'site:' + s.id, prio: S.leak ? 1.1 : 2.2, icon: '🔨', text: `Stand by your ${s.name || 'building'} to build it`, short: `Stand by it to build`, target: { x: s.x, z: s.z, y: s.t?.y }, label: 'BUILD', near: true, tone: S.leak ? 'amber' : 'gold' }); }
    // ---- the next base tier: show it the moment it is affordable, and save for it once the tower floor is met
    const up = b?.postUp?.(), tier = b?.level || 1;
    const upName = up ? `${up.badge || 'T' + (tier + 1) + ' ' + (up.name || '')}`.trim() : '';
    let saving = false;
    // squads raise the Citadel on a fortified Keep (fx-build tierGate / sim citadelGate): say exactly what is missing and point at a tower to raise
    const gate = up && b?.tierGate ? b.tierGate() : { ok: true };
    if (up && !gate.ok && !gate.need) add({ id: 'up-gate-wave', prio: e.canPay(up.cost) ? 1.8 : 2.6, icon: '🏰', text: gate.text, short: `Citadel unlocks at wave ${(gate.waveLeft || 0) + ((Number(S.wave?.n) || 0))}`, target: null, tone: 'green' });
    if (up && !gate.ok && gate.need) {
      const lv1 = builtL.filter((s) => (s.level || 1) < 2 && s.type !== 'wall' && b.upgCost).map((s) => ({ s, c: b.upgCost(s), d: me ? dist(me.x, me.z, s.x, s.z) : 0 })).sort((A, Z) => A.d - Z.d);
      const ok = lv1.find((q) => e.canPay(q.c));
      if (ok) add({ id: 'up-tower:' + ok.s.id, prio: e.canPay(up.cost) ? 1.8 : 1.85, icon: '⬆', text: gate.text, short: `Upgrade ${gate.need} tower${gate.need > 1 ? 's' : ''} to Lv 2 (U)`, key: me && dist(me.x, me.z, ok.s.x, ok.s.z) < 2.8 ? 'U' : null, target: { x: ok.s.x, z: ok.s.z, y: ok.s.t?.y }, label: '⬆ LV 2', near: true, tone: 'green' });
      else if (lv1.length && !carrying) {
        const k = lack(lv1[0].c), n = k && nearestNode(k.k);
        if (k) add({ id: 'up-gate-stock:' + k.k, prio: 2.1, icon: '⛏', text: `${gate.text} — get ${k.n} ${RES[k.k].name.toLowerCase()}`, short: `Get ${k.n} ${RES[k.k].name.toLowerCase()} for a Lv 2 upgrade`, key: n ? 'F' : null, target: n, label: k.k === 'wood' ? 'CHOP' : 'MINE', near: true, gather: k.k, tone: 'green' });
      } else if (!lv1.length && towers < gate.want) add({ id: 'up-gate-tower', prio: 2.1, icon: '🏹', text: `${gate.text} — build ${gate.want - towers} more tower${gate.want - towers > 1 ? 's' : ''} first`, short: 'Build more towers for the Citadel', key: 'B', target: null, tone: 'green' });
    }
    if (up && gate.ok && e.canPay(up.cost)) add({ id: 'up-post', prio: 1.8, icon: '🏰', text: `Upgrade to ${upName}`, short: `Upgrade to ${upName}`, key: 'B', target: { x: p.t.x, z: p.t.z, y: p.t.y }, label: 'UPGRADE', tone: 'green' });
    else if (up) {
      const miss = lackAll(up.cost);
      // save for the tier only once the standing towers cover every active lane (min 3; at the Keep lanes + 2, min 6, like the Commander:
      // solo s1234 saved for the Citadel on 3-4 Lv 1-2 towers and lost the Post to waves 11-13) and the Post is above half;
      // metals are fetched once the lanes are covered
      const floor = tier >= 2 ? Math.max(6, active.length + 2) : Math.max(3, active.length);
      saving = builtT >= floor && !(ps?.built && ps.ratio < 0.5);
      if (!saving && !carrying && builtT >= active.length) {
        const me3 = world.leader?.(), dm = (q) => { const nn = nearestNode(q.k); return nn && me3 ? dist(nn.x, nn.z, me3.x, me3.z) : 1e9; };
        const km = miss.filter((q) => q.k !== 'wood' && q.k !== 'stone' && dm(q) < 1e9).sort((A, B) => dm(A) - dm(B))[0];
        if (km) { const n = nearestNode(km.k), nm = RES[km.k].name, cp = compassOf(n.x - p.t.x, n.z - p.t.z); add({ id: 'metal:' + km.k, prio: builtT < floor ? 2.5 : 2.35, icon: '⛏', text: `Mine ${nm} ${cp} — for the ${up.name || 'next tier'}`, short: `Mine ${nm} ${cp}`, key: 'F', target: n, label: 'MINE ' + nm.toUpperCase(), near: true, gather: km.k, tone: 'green' }); }
      }
      if (saving && miss.length && !carrying) {
        // fetch the nearest known resource that is still short; metals get a concrete "Mine Silver NE" line, wood/stone the savings list
        const dOf = (q) => { const nn = nearestNode(q.k), me2 = world.leader?.(); return nn && me2 ? dist(nn.x, nn.z, me2.x, me2.z) : 1e9; };
        const isMetal = (q) => q.k !== 'wood' && q.k !== 'stone', knownMetal = miss.filter((q) => isMetal(q) && dOf(q) < 1e9);
        const k = (knownMetal.length ? knownMetal : miss).slice().sort((A, B) => dOf(A) - dOf(B))[0], n = dOf(k) < 1e9 ? nearestNode(k.k) : null;
        const ml = miss.map((m) => `${m.n} ${RES[m.k].name.toLowerCase()}`).join(' · '), metal = k.k !== 'wood' && k.k !== 'stone';
        if (n) {
          const cp = compassOf(n.x - p.t.x, n.z - p.t.z), nm = RES[k.k].name;
          add({ id: 'save:' + tier + ':' + k.k, prio: 1.9, icon: metal ? '⛏' : '💰', text: metal ? `Mine ${nm} ${cp} — for the ${up.name || 'next tier'}` : `Save for ${up.name || 'the next tier'}: ${ml}`, short: metal ? `Mine ${nm} ${cp}` : `Save: ${ml}`, key: 'F', target: n, label: (metal ? 'MINE ' : k.k === 'wood' ? 'CHOP ' : 'MINE ') + nm.toUpperCase(), near: true, gather: k.k, tone: 'green' });
        }
        // a short resource nobody has found yet: scout toward where it should be (combat's scoutHint, when it exists)
        // the hint is pinned for 45 s per resource so the beacon and the compass word do not hop around while the player walks
        let sh = c.scoutHint?.(); const nowS = performance.now() / 1000;
        if (sh && D.scoutPin && D.scoutPin.kind === sh.kind && nowS - D.scoutPin.at < 45) sh = D.scoutPin.sh; else if (sh) D.scoutPin = { kind: sh.kind, sh, at: nowS };
        if (sh && sh.text && miss.some((m) => m.k === sh.kind)) add({ id: 'scout:' + sh.kind, prio: 1.95, icon: '🧭', text: sh.text, short: `Find ${RES[sh.kind]?.name || sh.kind} ${sh.compass || ''}`.trim(), target: Number.isFinite(sh.x) ? { x: sh.x, z: sh.z } : null, label: 'SCOUT', near: true, tone: 'blue' });
        else if (!n) add({ id: 'scout:' + k.k, prio: 1.95, icon: '🧭', text: `Find ${RES[k.k].name} — scout the fog (minimap)`, short: `Find ${RES[k.k].name}`, target: null, tone: 'blue' });
      }
    }
    // ---- a lane is genuinely leaking: walls if it already has towers, else a tower there, else gather what the tower costs
    const coveredBy = (lane) => { const r = D.paths.get(lane.id); if (!r) return 0; const rng = arrow?.range || 9.5; return towersL.filter((t) => r.tiles.some((q) => dist(q.x, q.z, t.x, t.z) < rng)).length; };
    const wallPair = wallT && e.canPay({ wood: (wallT.cost.wood || 0) * 2, stone: (wallT.cost.stone || 0) * 2 });
    // walls are suggested whenever the stone left after the line still pays for one Arrow Tower (towers come first), max 6 per lane
    const wallOk = (n) => { const wc = wallT?.cost || {}, st = e.stock || {}; return (st.wood || 0) >= (wc.wood || 0) * n && (st.stone || 0) - (wc.stone || 0) * n >= (arrow?.cost?.stone || 0); };
    const wallFor = (lane, prio, why) => { const left = 6 - (D.wallN[lane.id] || 0); if (!wallT || left < 4) return false; const w = wallSpot(lane, left); if (!w || !wallOk(w.left)) return false; add({ id: 'wall:' + lane.id, prio, icon: '🧱', text: `Wall the ${laneName(lane)} lane — ${w.left} walls add ${w.gain} steps${why}`, line: w.left, short: `Wall the ${laneName(lane)} lane`, key: b.open ? 'Enter' : 'B', target: { x: w.x, z: w.z, y: w.y }, label: '🧱 WALL HERE', hint: { q: w.q, r: w.r, x: w.x, z: w.z, y: w.y, type: 'wall', line: w.line }, peekAt: w.mid, tone: 'amber' }); return true; };
    if (S.leak && !sites.length) {
      const sg = suggestTower(S.leak), cov = coveredBy(S.leak);
      // a lane already under three towers does not need a fourth Arrow Tower at this tier: the next tier (Lv 2 towers, cannons) is the fix,
      // so its savings are not eaten (solo seed 2024 sat at T1 with 15 Arrow Towers, each leak alarm buying another one)
      const overBuilt = cov >= 3 && !!up;
      if (!(cov >= 2 && wallPair && wallFor(S.leak, 1, '')) && !overBuilt) {
        if (canArrow && sg) add({ id: 'leak:' + S.leak.id, prio: 1, icon: '🏹', text: `${laneName(S.leak)} lane leaking — build an Arrow Tower there`, short: `${laneName(S.leak)} leaking — build Arrow Tower`, key: b.open ? 'Enter' : 'B', target: { x: sg.x, z: sg.z, y: sg.y }, label: '🏹 BUILD HERE', hint: sg, tone: 'amber' });
        else if (arrow && !carrying) { const k = lack(arrow.cost); const n = k && nearestNode(k.k); add({ id: 'leakg:' + S.leak.id, prio: 1, icon: '🪓', text: `${laneName(S.leak)} lane is leaking — gather ${k ? k.n + ' ' + RES[k.k].name.toLowerCase() : 'wood'}`, short: `${laneName(S.leak)} leaking — get ${k ? k.n + ' ' + RES[k.k].name.toLowerCase() : 'wood'}`, key: 'F', target: n, label: k ? (k.k === 'wood' ? 'CHOP' : 'MINE') : '', near: true, gather: k?.k || 'wood', tone: 'amber' }); }
      }
    }
    // ---- mobs still reach the Command Post through a lane that already has towers: a short wall line makes them walk the long way
    // (≥3 through one lane in 20 s, or the Post under 80% with that lane leaking at all); even while saving, if the stone allows it
    if (!S.leak && !sites.length && wallT) {
      const cpHurt = !!(ps?.built && ps.ratio < 0.8);
      const cand = active.filter((l) => (l.leaks20 || 0) >= 3 || (cpHurt && (l.leaks20 || 0) >= 1)).sort((a, z) => (z.leaks20 || 0) - (a.leaks20 || 0));
      for (const lane of cand) if (coveredBy(lane) >= 1 && wallFor(lane, (lane.leaks20 || 0) >= 3 ? 1.85 : 2.05, ` (${lane.leaks20} got through)`)) break;
    }
    // ---- stock sitting idle while a tower would help (not while saving for the next tier); quick while a lane has no tower yet
    if (canArrow) { if (!D.stockSince) D.stockSince = now; } else D.stockSince = 0;
    if (!saving && canArrow && now - D.stockSince > (builtT === 0 ? 4 : builtT < active.length ? 5 : 20) && role !== 'gather') {
      const lane = active.slice().sort((a, z) => (coveredBy(a) ? 1 : 0) - (coveredBy(z) ? 1 : 0) || (z.leaks20 || 0) - (a.leaks20 || 0))[0] || L[0]; const sg = suggestTower(lane);
      if (sg) add({ id: 'spend:' + lane.id, prio: 2, icon: '🏹', text: `You can afford an Arrow Tower — guard ${laneName(lane)}`, short: `Build an Arrow Tower at ${laneName(lane)}`, key: b.open ? 'Enter' : 'B', target: { x: sg.x, z: sg.z, y: sg.y }, label: '🏹 BUILD HERE', hint: sg, tone: 'gold' });
    }
    if (!saving && !carrying && !canArrow && arrow && (role !== 'hold' || builtT < active.length) && towers < (tier >= 2 ? Math.max(6, active.length + 2) : Math.max(4, active.length))) { const k = lack(arrow.cost), n = k && nearestNode(k.k); if (k) add({ id: 'tower-stock:' + k.k, prio: 2.4, icon: k.k === 'wood' ? '🪓' : '⛏', text: `Gather ${k.n} ${RES[k.k].name.toLowerCase()} for an Arrow Tower`, short: `Get ${k.n} ${RES[k.k].name.toLowerCase()} for a tower`, key: 'F', target: n, label: k.k === 'wood' ? 'CHOP' : 'MINE', near: true, gather: k.k, tone: 'gold' }); }
    // ---- a lane keeps leaking (or the Post is sagging) and its towers can still be raised: upgrade the nearest one covering it
    if (tier >= 2 && b?.upgCost && !sites.length) {
      const cpSag = !!(ps?.built && ps.ratio < 0.7), maxLv = Math.min(3, tier);
      const lane = active.filter((l) => (l.leaks20 || 0) >= 3 || (cpSag && (l.leaks20 || 0) >= 1)).sort((a, z) => (z.leaks20 || 0) - (a.leaks20 || 0))[0];
      const r = lane && D.paths.get(lane.id), rng = arrow?.range || 9.5;
      const cand = r ? builtL.filter((s) => (s.level || 1) < maxLv && r.tiles.some((q) => dist(q.x, q.z, s.x, s.z) < rng) && e.canPay(b.upgCost(s))).map((s) => ({ s, d: me ? dist(me.x, me.z, s.x, s.z) : 0 })).sort((A, Z) => A.d - Z.d)[0] : null;
      if (cand) add({ id: 'up-tower:' + cand.s.id, prio: 1.7, icon: '⬆', text: `${laneName(lane)} lane leaking — upgrade its ${cand.s.name || 'tower'} to Lv ${(cand.s.level || 1) + 1}`, short: `Upgrade the ${laneName(lane)} tower (U)`, key: cand.d < 2.8 ? 'U' : null, target: { x: cand.s.x, z: cand.s.z, y: cand.s.t?.y }, label: `⬆ LV ${(cand.s.level || 1) + 1}`, near: true, tone: 'amber' });
    }
    // ---- top tier reached: Citadel towers on the most pressured lane, Lv 3 upgrades, then perks (never just "Hold")
    const maxTier = !!b && !up && (b.level || 1) >= 3;
    if (maxTier && !sites.length) {
      const T3 = ['spire', 'mortar', 'sanctuary'].filter((k) => b.TYPES?.[k]), n3 = (k) => builtL.filter((s) => s.type === k).length;
      const lane = active.slice().sort((a, z) => (z.leaks20 || 0) - (a.leaks20 || 0) || (z.mobs || 0) - (a.mobs || 0))[0] || L[0];
      const order = T3.slice().sort((A, Z) => n3(A) - n3(Z));
      const buy = order.find((k) => e.canPay(b.TYPES[k].cost)), sg = lane && suggestTower(lane);
      if (buy && sg) { const d = b.TYPES[buy]; add({ id: `spend:${buy}:${lane.id}`, prio: (lane.leaks20 || 0) >= 3 ? 1.6 : 2.0, icon: d.icon || '🏰', text: `Build ${an(d.name)} on the ${laneName(lane)} lane`, short: `Build ${an(d.name)} at ${laneName(lane)}`, key: b.open ? 'Enter' : 'B', target: { x: sg.x, z: sg.z, y: sg.y }, label: `${d.icon || ''} BUILD HERE`.trim(), hint: { ...sg, type: buy }, tone: 'gold' }); }
      const up3 = builtL.filter((s) => (s.level || 1) === 2 && b.upgCost && e.canPay(b.upgCost(s))).map((s) => ({ s, d: me ? dist(me.x, me.z, s.x, s.z) : 0 })).sort((A, Z) => A.d - Z.d)[0];
      if (up3) add({ id: 'up-tower:' + up3.s.id, prio: 2.2, icon: '⬆', text: `Upgrade your ${up3.s.name || 'tower'} to Lv 3`, short: `${up3.s.name || 'Tower'} → Lv 3 (U)`, key: up3.d < 2.8 ? 'U' : null, target: { x: up3.s.x, z: up3.s.z, y: up3.s.t?.y }, label: '⬆ LV 3', near: true, tone: 'green' });
      if (!buy && !up3 && !carrying && order.length) {
        // nothing affordable: fetch what the next Citadel tower lacks (the nearest known deposit of it)
        const k = lack(b.TYPES[order[0]].cost), n = k && nearestNode(k.k);
        if (k && n) add({ id: 't3-stock:' + k.k, prio: 2.45, icon: '⛏', text: `Get ${k.n} ${RES[k.k].name.toLowerCase()} for ${an(b.TYPES[order[0]].name)}`, short: `Get ${k.n} ${RES[k.k].name.toLowerCase()} for ${an(b.TYPES[order[0]].name)}`, key: 'F', target: n, label: k.k === 'wood' ? 'CHOP' : 'MINE', near: true, gather: k.k, tone: 'gold' });
      }
    }    // ---- portal / boss (api-only signals; the hunt layer may expose them)
    const seal = c.sealable?.() || window.__hunt?.sealable?.();
    if (seal) add({ id: 'seal', prio: 4, icon: '🌀', text: 'A portal is clear — seal it (F)', key: 'F', target: seal, label: 'SEAL', tone: 'violet' });
    const W = Wd(), t3 = list.filter((s) => s.built && s.type !== 'wall' && ['spire', 'sanctuary', 'mortar'].includes(s.type)).length;
    // combat's bossReady() → { ready, lvl, t3Towers, need } (a bare boolean is accepted too); fallback: team Lv ≥ 15 and ≥ 2 T3 towers
    const br = c.bossReady?.(), bossOk = br != null ? !!(typeof br === 'object' ? br.ready : br) : (c.hero?.lvl || 1) >= 15 && t3 >= 2;
    if ((b?.level || 1) >= 3 && W?.boss && bossOk) { const alive = rows.filter((r) => !r.dead).length / Math.max(1, rows.length); if (alive >= 0.6) { const t = W.map.get(W.boss.q + ',' + W.boss.r); add({ id: 'boss', prio: 5, icon: '♛', text: 'The boss is ready — rally the squad', key: 'F5', target: t && { x: t.x, z: t.z, y: t.y }, label: 'BOSS', tone: 'red' }); } }
    // ---- perks: real, but never louder than survival
    const pk = pendingPerks(); if (pk > 0) { const pp = postState(), calm = !S.leak && !(pp?.built && pp.ratio < 0.6) && (S.calm || mobsNearPost() <= 4); add({ id: 'perk', prio: (pk >= 3 || maxTier) && calm ? 2.3 : 6, icon: '⭐', text: `Pick ${pk} perk${pk > 1 ? 's' : ''}`, key: 'P', target: null, tone: 'gold' }); }
    // ---- role duty when nothing is burning
    if (role === 'gather' && !carrying) { const k = lack(arrow?.cost || { wood: 6, stone: 4 }) || { k: (e.stock.wood || 0) <= (e.stock.stone || 0) ? 'wood' : 'stone', n: 6 }; const n = nearestNode(k.k); add({ id: 'role-gather:' + k.k, prio: 6.5, icon: '🪓', text: `Gather ${k.k === 'wood' ? 'wood' : 'stone'} for the builders`, key: 'F', gather: k.k, target: n, label: k.k === 'wood' ? 'CHOP' : 'MINE', near: true, tone: 'blue' }); }
    if (role === 'hold') { const lane = L.find((l) => l.id === myRole()?.laneId) || active[0] || L[0]; const r = lane && D.paths.get(lane.id); const t = r?.tiles?.[Math.max(0, r.tiles.length - 7)]; if (t) add({ id: 'role-hold:' + lane.id, prio: 6.5, icon: '🛡', text: `Hold the ${laneName(lane)} lane`, target: { x: t.x, z: t.z, y: t.y }, label: 'HOLD', near: true, tone: 'blue' }); }
    // ---- learn the rest of the loop (the old coach steps), only when calm
    const tip = coach?.()?.nextStep?.(); if (tip) add({ id: 'learn:' + tip.id, prio: 7, icon: tip.icon, text: tip.text, key: tip.key, target: null, tone: 'blue' });
    // ---- default: what the next wave looks like
    if (S.wave && !out.length) { const lab = active.map((l) => laneName(l)).join(' + '); add({ id: 'hold', prio: 8, icon: '⚔', text: lab ? `Hold — next wave from ${lab}` : 'Hold the line', target: null, tone: 'blue' }); }
    if (!out.length && towers < 1) add({ id: 'first-tower', prio: 2.5, icon: '🏹', text: 'Build your first tower', key: 'B', target: null, tone: 'gold' });
    return out.sort((a, z) => a.prio - z.prio);
  };

  // ------------------------------------------------------------------ hysteresis: change at most every 4 s unless something more urgent shows up
  const G = { cur: null, at: 0, pinned: 0, key: '' };
  const choose = (list) => {
    const now = performance.now() / 1000, top0 = list[0] || null, cur = G.cur;
    if (!cur) { G.cur = top0; G.at = now; return top0 ? 'new' : ''; }
    const still = list.find((g) => g.id === cur.id);
    if (!still) { G.cur = top0; G.at = now; return top0 ? 'done' : 'gone'; }
    if (top0 && top0.id !== cur.id && (top0.prio < cur.prio || now - G.at >= 4) && (top0.prio <= cur.prio || now - G.at >= 8)) { G.cur = top0; G.at = now; return 'new'; }
    G.cur = still; return '';
  };

  // ------------------------------------------------------------------ the strip (springy entrance, text updates in place)
  const sp = { y: 0, vy: 0, s: 1, vs: 0 };
  // never cut words: if the full line does not fit, use the short wording, and if even that does not fit, wrap to two lines
  const fitText = (g) => {
    const tx = strip.querySelector('.tx'); if (!tx) return; strip.classList.remove('wrap');
    if (tx.scrollWidth <= tx.clientWidth + 1) return;
    if (g.short) { tx.textContent = g.short; if (tx.scrollWidth <= tx.clientWidth + 1) return; }
    strip.classList.add('wrap');
  };
  addEventListener('ui-scale', () => { G.key = ''; }); addEventListener('resize', () => { G.key = ''; });  const paint = (g, how) => {
    if (!g) { top.classList.remove('on'); return; }
    top.classList.add('on');
    const tone = TONE[g.tone] || TONE.gold, kc = g.key ? `<span class="nx-kc">${esc(g.key)}</span>` : '';
    const html = `<span class="ico">${g.icon}</span><span class="tx">${esc(g.text)}</span>${kc}<span class="ds"></span>`;
    const k = g.id + '|' + html;
    if (k !== G.key) { G.key = k; strip.innerHTML = html; fitText(g); strip.style.setProperty('--c', tone); strip.classList.toggle('p0', g.prio < 1 && g.tone === 'red'); strip.classList.toggle('p1', g.prio < 1.5 && g.tone === 'amber'); }
    if (how === 'new' || how === 'done') { sp.y = -16; sp.vy = 0; sp.s = 0.9; sp.vs = 0; if (how === 'done') { strip.classList.remove('done'); void strip.offsetWidth; strip.classList.add('done'); sfx.ping?.(1.4); } else if (g.prio <= 1) sfx.ping?.(0.8); }
  };
  strip.addEventListener('click', (ev) => {
    ev.stopPropagation(); const g = G.cur; if (!g?.key) return;
    if (g.id === 'cp-build') { EC().buildPost(); return; }
    if (g.key === 'B') { BD()?.open_?.(true); if (!BD()?.open) EC()?.startPlacing?.(); peekGoal(); return; }
    if (g.key === 'Enter') { BD()?.placeHint?.(); return; }
    window.dispatchEvent(new KeyboardEvent('keydown', { code: g.key.length === 1 ? 'Key' + g.key : g.key, key: g.key.toLowerCase(), bubbles: true }));
  });

  // ------------------------------------------------------------------ the lit 3D beacon: a thin light column, a hovering crystal pin that drops in on a spring, a ground pulse
  const bc = new THREE.Group(); bc.visible = false; bc.renderOrder = 4; bc.userData.keepInWorld = true;
  const colMat = new THREE.ShaderMaterial({
    uniforms: { c: { value: new THREE.Color(TONE.gold) }, a: { value: 0.55 }, t: { value: 0 } },
    vertexShader: 'varying float vy; void main(){ vy = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 c; uniform float a, t; varying float vy; void main(){ float k = pow(1.0 - vy, 1.4); float band = 0.8 + 0.2 * sin(vy * 22.0 - t * 5.0); gl_FragColor = vec4(mix(c, vec3(1.0), 0.35 * k) * 1.1, a * (0.25 + 0.75 * k) * band); }',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.13, 2.3, 12, 1, true), colMat); col.position.y = 1.15; bc.add(col);
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xffd34d, emissiveIntensity: 0.85, metalness: 0.25, roughness: 0.28 });
  const pin = new THREE.Group(); const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), pinMat); gem.scale.set(1, 1.55, 1); pin.add(gem);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 4), pinMat); tip.rotation.x = Math.PI; tip.position.y = -0.72; pin.add(tip); bc.add(pin);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const gring = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.95, 48).rotateX(-Math.PI / 2), ringMat); gring.position.y = 0.12; bc.add(gring);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false })); disc.rotation.y = Math.PI / 6; disc.position.y = 0.1; bc.add(disc);
  // a soft contact shadow under the hovering pin gives it weight on bright grass
  const shTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv); })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false })); shadow.position.y = 0.13; bc.add(shadow);
  things.add(bc);
  const bk = { x: 0, z: 0, y: 0, drop: 0, vd: 0, key: '' };
  const setBeacon = (g) => {
    const t = g?.target; if (!t || g.dirOnly) { bc.visible = false; return; }
    const k = Math.round(t.x * 4) + ',' + Math.round(t.z * 4);
    if (k !== bk.key) { bk.key = k; bk.drop = 3.2; bk.vd = 0; }
    bk.x = t.x; bk.z = t.z; bk.y = t.y ?? world.tileAt?.(t.x, t.z)?.y ?? 0;
    const c = new THREE.Color(TONE[g.tone] || TONE.gold); colMat.uniforms.c.value.copy(c); pinMat.color.copy(c); pinMat.emissive.copy(c); ringMat.color.copy(c); disc.material.color.copy(c);
    bc.visible = true;
  };

  // ------------------------------------------------------------------ screen helpers
  const pv = V();
  const toScreen = (x, y, z, sr) => { pv.set(x, y, z).project(camera); return { x: (pv.x * 0.5 + 0.5) * sr.width, y: (-pv.y * 0.5 + 0.5) * sr.height, behind: pv.z > 1, ndc: pv }; };
  // where an off-screen point meets the safe frame (keeps clear of the top bar, the squad panel, the minimap and the ability bar)
  // HUD panels count as off-screen: a beacon label under the minimap or the squad list is no use, so it becomes an edge arrow beside the panel
  const OBS_SEL = ['.ig-bar', '.wx-toast', '.wx-mini', '.hi-tray', '.sq-wrap.on', '.ig-minibar', '.cb-dock', '.cb-bar', '.bd-pal', '.up-callout', '.nx-top', '.rc-strip.on'];
  let obs = [];
  const readObs = (sr) => { obs = []; for (const q of OBS_SEL) for (const el of stage.querySelectorAll(q)) { const r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || getComputedStyle(el).display === 'none') continue; obs.push({ l: r.left - sr.left - 8, t: r.top - sr.top - 8, r: r.right - sr.left + 8, b: r.bottom - sr.top + 8 }); }
    // the bottom HUD band: the ability dock (abilities + docked gadgets), the perk chip beside it and the elite target frame above, grown a little up and sideways
    const Z = window.__uiZ || 1; let bl = 1e9, br = -1e9, bt = 1e9;
    for (const q of ['.cb-dock', '.cb-bar', '.up-hot', '.up-callout', '.cb-tgt']) for (const el of stage.querySelectorAll(q)) { const r = el.getBoundingClientRect(); if (r.width < 4 || getComputedStyle(el).display === 'none') continue; bl = Math.min(bl, r.left - sr.left); br = Math.max(br, r.right - sr.left); bt = Math.min(bt, r.top - sr.top); }
    if (bt < 1e9) obs.push({ l: bl - 40 * Z, r: br + 40 * Z, t: bt - 24 * Z, b: sr.height + 10 });
  };
  const hitObs = (x, y) => obs.find((o) => x > o.l && x < o.r && y > o.t && y < o.b);
  const pushOut = (x, y, sr, w0 = 130, h0 = 40) => {
    const Z = window.__uiZ || 1, w = w0 * Z, h = h0 * Z;
    const clash = (a, b) => obs.find((q) => a + w / 2 > q.l && a - w / 2 < q.r && b + h / 2 > q.t && b - h / 2 < q.b);
    const inFrame = (a, b) => a > w / 2 + 4 && a < sr.width - w / 2 - 4 && b > 64 * Z + h / 2 && b < sr.height - h / 2 - 4;
    const o = clash(x, y); if (!o) return [x, y];
    // try sliding out of the panel in each direction (and a little further), keep the closest spot that clears every panel
    let best = null, bd = 1e9;
    for (const q of obs) for (const [a, b] of [[q.l - w / 2 - 4, y], [q.r + w / 2 + 4, y], [x, q.b + h / 2 + 4], [x, q.t - h / 2 - 4]]) {
      if (!inFrame(a, b) || clash(a, b)) continue; const d = Math.hypot(a - x, b - y); if (d < bd) { bd = d; best = [a, b]; }
    }
    return best || [x, y];
  };
  const edgePoint = (x, y, z, sr, pad0 = 0) => {
    const Z = window.__uiZ || 1, pad = pad0 * Z;
    const s = toScreen(x, y, z, sr); let nx = s.ndc.x, ny = s.ndc.y; if (s.behind) { nx = -nx; ny = -ny; }
    const off = s.behind || nx < -0.9 || nx > 0.9 || ny < -0.86 || ny > 0.86;
    if (!off && !hitObs(s.x, s.y)) return { on: true, x: s.x, y: s.y };
    if (!off) { const [px, py] = pushOut(s.x, s.y, sr); return { on: false, x: px, y: py, ang: Math.atan2(s.y - py, s.x - px) }; }
    const cx = sr.width / 2, cy = sr.height / 2; let dx = nx * cx, dy = -ny * cy; const m = Math.max(Math.abs(dx) / (cx - 70 * Z - pad), Math.abs(dy) / (cy - 110 * Z - pad), 1e-6);
    dx /= m; dy /= m; let ex = cx + dx, ey = cy + dy;
    ey = Math.max(130 * Z + pad, Math.min(sr.height - 120 * Z - pad, ey));
    [ex, ey] = pushOut(ex, ey, sr);
    return { on: false, x: ex, y: ey, ang: Math.atan2(dy, dx) };
  };
  // edge elements zoom with the HUD; their screen px are divided by --ui
  const place = (el, x, y) => { const Z = window.__uiZ || 1; if (el._z !== Z) { el._z = Z; el.style.zoom = Z; } el.style.left = (x / Z) + 'px'; el.style.top = (y / Z) + 'px'; };
  const ARR = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
  const arrowCh = (a) => ARR[(Math.round(a / (Math.PI / 4)) + 8) % 8];

  // ------------------------------------------------------------------ camera help: acting on a goal whose spot is off-screen (or hidden under a HUD panel) glides the view
  // to frame the hero and the spot together while the build menu / placement is open, then glides back (walking cancels it)
  const peekGoal = () => {
    const g = G.cur; if (!g?.target || !S.off || !world.peek) return;
    const me = world.leader?.(); if (!me || dist(me.x, me.z, g.target.x, g.target.z) > 34) return;
    const holdFn = g.id === 'cp-place' ? () => !!EC()?.state?.placing : g.hint ? () => !!BD()?.open : null;
    if (!holdFn) return;
    // a wall line is framed whole (its middle, nearly centred); a single spot shares the frame with the hero
    const at = g.peekAt || g.target;
    setTimeout(() => { if (holdFn()) world.peek(at.x, at.z, { hold: holdFn, frame: g.peekAt ? 0.92 : 0.7 }); }, 30);
  };
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyB' && !e.repeat && document.body.classList.contains('in-run') && !/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '')) peekGoal(); });
  // ------------------------------------------------------------------ hold-Z battle status card (quick assessment)
  let statOn = false;
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyZ' && !e.repeat && document.body.classList.contains('in-run') && !/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '')) { statOn = true; paintStat(); stat.classList.add('on'); } });
  window.addEventListener('keyup', (e) => { if (e.code === 'KeyZ') { statOn = false; stat.classList.remove('on'); } });
  window.addEventListener('blur', () => { statOn = false; stat.classList.remove('on'); });
  const paintStat = () => {
    const c = C(), e = EC(), b = BD(); if (!c || !e) return;
    const ps = postState(), wi = S.wave, R = c.run || {};
    const lanesH = S.L.length ? S.L.map((l) => { const lk = l.leaks20 || 0, cl = lk >= 8 ? 'nx-no' : lk ? '' : 'nx-ok'; return `<div class="nx-r"><span>${l.active === false ? '◌' : '●'} <b>${laneName(l)}</b> lane</span><u class="${cl}">${lk ? lk + ' leaked' : 'holding'}${l.mobs ? ' · ' + l.mobs + ' mobs' : ''}</u></div>`; }).join('') : '<div class="nx-r"><span>No lanes yet</span></div>';
    const cpH = ps ? (ps.built ? `<div class="nx-r"><span>🏰 Command Post</span><u>${Math.round(ps.ratio * 100)}%</u></div><div class="nx-bar" style="--c:${ps.ratio < 0.35 ? TONE.red : ps.ratio < 0.7 ? TONE.amber : TONE.green}"><i style="width:${Math.round(ps.ratio * 100)}%"></i></div>` : '<div class="nx-r"><span>🏰 Command Post</span><u>site</u></div>') : '<div class="nx-r"><span>🏰 Command Post</span><u class="nx-no">not placed</u></div>';
    const items = [['🏹 Arrow Tower', b?.TYPES?.arrow?.cost], ['🧱 Wall', b?.TYPES?.wall?.cost]]; if (!post()?.built) items.unshift(['🏰 Command Post', POST_COST]);
    const up = post()?.built && b?.postRequirements();
    const costH = items.filter((i) => i[1]).map(([n, cost]) => { const ok = e.canPay(cost), lk = lackAll(cost); return `<div class="nx-r"><span>${n}</span><u class="${ok ? 'nx-ok' : 'nx-no'}">${ok ? 'ready' : 'need ' + lk.map((m) => `${m.n} ${RES[m.k].name.toLowerCase()}`).join(' · ')}</u></div>`; }).join('') + (up ? `<div class="nx-r"><span>🏰 ${up.name}</span><u class="${up.ready ? 'nx-ok' : 'nx-no'}">${up.ready ? 'ready' : 'locked'}</u></div><div>${Object.entries(up.cost).map(([k, n]) => `${RES[k].name} ${e.stock[k] || 0}/${n}`).join(' · ')}</div>${up.gate.progress ? `<div>${up.gate.progress}</div>` : ''}` : '');
    const rl = roles(); const sqH = rl.length ? rl.map((r) => `<div class="nx-r"><span>${ROLE_ICO[r.role] || '•'} ${esc(r.name)}</span><u>${ROLE_NAME[r.role] || r.role}${r.laneId ? ' ' + laneName(S.L.find((l) => l.id === r.laneId)) : ''}</u></div>`).join('') : '<div class="nx-r"><span>Solo</span></div>';
    const wv = wi ? (S.calm ? `BUILD WINDOW ${fmt(wi.buildWindowLeft)}` : `Wave ${wi.n + 1} in ${fmt(wi.nextAt - (R.t || 0))}`) : '';
    stat.innerHTML = `<h4>BATTLE STATUS <span>${wv}</span></h4><div class="nx-g"><div class="nx-c"><b>LANES</b>${lanesH}</div><div class="nx-c"><b>BASE</b>${cpH}</div><div class="nx-c"><b>CAN I BUILD?</b>${costH}</div><div class="nx-c"><b>SQUAD</b>${sqH}</div></div>`;
  };

  // ------------------------------------------------------------------ polling (4×/s) + per-frame motion
  let acc = 0, wasOn = false;
  const sr0 = { width: 1, height: 1 };
  onTick((dt) => {
    const c = C(), on = !!(c?.on && !c.run?.picking && !c.run?.over && document.body.classList.contains('in-run') && !c.extracted);
    if (!on) {
      if (wasOn) { top.classList.remove('on'); bc.visible = false; arrEl.style.display = cpEl.style.display = lblEl.style.display = 'none'; for (const x of etaPool) x.style.display = 'none'; document.body.classList.remove('nx-on', 'nx-urgent'); BD()?.setHint?.(null); }
      wasOn = false; return;
    }
    if (!wasOn) { hook(); if (D.run !== c.run) { D.run = c.run; resetRun(); } }
    wasOn = true;
    const sr = stage.getBoundingClientRect(); sr0.width = sr.width; sr0.height = sr.height;
    acc -= dt;
    if (acc <= 0) {
      acc = 0.25; readObs(sr);
      document.body.classList.add('nx-on'); document.body.classList.toggle('nx-ban', !!stage.querySelector('.cb-banner')); document.body.classList.toggle('nx-placing', !!EC()?.state?.placing);
      S.L = lanes(); S.wave = waveInfo(); trackLeaks(S.L); refreshPaths(S.L); S.leak = leaking(S.L);
      // a tower or wall just went down for the leaking lane: give that lane 30 s before it can alarm again
      { const nb = (BD()?.list?.() || []).length; if (nb > D.nBuilt && G.cur && /^(leak|wall):/.test(G.cur.id)) { const id = G.cur.id.split(':')[1]; D.leakCd[id] = performance.now() / 1000 + 30; if (/^wall:/.test(G.cur.id)) D.wallN[id] = (D.wallN[id] || 0) + (nb - D.nBuilt); } D.nBuilt = nb; }
      const list = resolve(), how = choose(list); paint(G.cur, how);
      document.body.classList.toggle('nx-urgent', !!G.cur && G.cur.prio <= 1.4);
      setBeacon(G.cur);
      // only touch the build hint when the strip's own suggestion changes
      { const hk = G.cur?.hint ? G.cur.id + ':' + G.cur.hint.q + ',' + G.cur.hint.r + ':' + (G.cur.hint.line?.length || 0) : ''; if (hk !== D.hintKey) { D.hintKey = hk; BD()?.setHint?.(G.cur?.hint ? { ...G.cur.hint, type: G.cur.hint.type || 'arrow' } : null); } }
      // the build menu is open on a goal whose spot is off-screen (or under a panel): glide over once per goal
      if (BD()?.open && G.cur?.hint && S.off && D.peekedFor !== G.cur.id && !world.peeking?.()) { D.peekedFor = G.cur.id; peekGoal(); }
      if (!BD()?.open) D.peekedFor = null;
      // role chip beside the strip once the role call has folded away
      const mr = myRole(); const rk = mr ? mr.role : '';
      if (mr && !window.__squad?.roleCallOpen?.()) { roleChip.style.display = ''; if (roleChip.dataset.k !== rk) { roleChip.dataset.k = rk; roleChip.style.setProperty('--c', '#9fd8ff'); roleChip.innerHTML = `${ROLE_ICO[mr.role] || ''} <b>${ROLE_NAME[mr.role] || mr.role}</b>`; roleChip.title = 'Your role — click to change'; } } else roleChip.style.display = 'none';
      // wave chip: build window, or the next wave's lanes when it is close
      const wi = S.wave, t = c.run?.t || 0;
      // the build window is only real when it is calm: time left and no wave still marching on the post (it can trail the spawn stream by a minute)
      const pp = post(), marching = pp ? (c.mobs?.() || []).reduce((n, m) => n + (m.state !== 'dead' && !m.lair && dist(m.x, m.z, pp.t.x, pp.t.z) < 25 ? 1 : 0), 0) : 0;
      S.calm = !!(wi?.buildWindow && (wi.buildWindowLeft || 0) >= 1 && marching <= 6);
      if (S.calm) { waveChip.style.display = ''; waveChip.className = 'nx-chip bw'; waveChip.style.setProperty('--c', TONE.amber); waveChip.innerHTML = `🔨 BUILD WINDOW <b>${fmt(wi.buildWindowLeft)}</b>`; }
      else if (wi && wi.nextAt - t <= 15 && wi.nextAt - t > 0) { const al = S.L.filter((l) => l.active !== false), lab = al.length > 3 ? al.length + ' lanes' : al.map((l) => laneName(l)).join(' + '); waveChip.style.display = ''; waveChip.className = 'nx-chip'; waveChip.style.setProperty('--c', '#ff7a5a'); waveChip.innerHTML = `⚔ Wave ${wi.n + 1}${lab ? ' · ' + lab : ''} · <b>${fmt(wi.nextAt - t)}</b>`; }
      else waveChip.style.display = 'none';
      if (statOn) paintStat();
    }
    // spring the strip in
    const d = Math.min(dt, 0.05); sp.vy += (-sp.y * 220 - sp.vy * 16) * d; sp.y += sp.vy * d; sp.vs += ((1 - sp.s) * 260 - sp.vs * 15) * d; sp.s += sp.vs * d;
    strip.style.transform = `translateY(${sp.y.toFixed(2)}px) scale(${sp.s.toFixed(3)})`;
    // beacon motion: drop in on a spring, bob, spin, pulse; fade out once the hero is standing on it
    const now = performance.now() / 1000, me = world.leader?.();
    if (bc.parent !== things) things.add(bc);
    if (bc.visible) {
      bk.vd += (-bk.drop * 90 - bk.vd * 9) * d; bk.drop += bk.vd * d;
      const near = me && dist(me.x, me.z, bk.x, bk.z) < (G.cur?.near ? 3.2 : 1.6);
      bc.position.set(bk.x, bk.y, bk.z); pin.position.y = 2.45 + Math.sin(now * 2.4) * 0.14 + bk.drop; pin.rotation.y = now * 1.4;
      colMat.uniforms.t.value = now; colMat.uniforms.a.value = near ? 0.15 : 0.8; shadow.scale.setScalar(0.75 + 0.12 * Math.sin(now * 2.4) - Math.min(0.3, bk.drop * 0.1));
      const k = (now * 0.8) % 1; gring.scale.setScalar(0.7 + k * 0.9); ringMat.opacity = (1 - k) * (near ? 0.2 : 0.7);
      pin.visible = !near; col.visible = !near;
    }
    // label over the beacon (leak beacon / CP spot), or the edge arrow when the target is off-screen
    const g = G.cur, tg = g?.target;
    if (tg && sr.width > 100) {
      const gy = tg.y ?? world.tileAt?.(tg.x, tg.z)?.y ?? 0, ep = edgePoint(tg.x, gy + 1.2, tg.z, sr), dd = me ? Math.round(dist(me.x, me.z, tg.x, tg.z)) : 0;
      S.off = !ep.on;
      if (ep.on) {
        arrEl.style.display = 'none';
        if (g.label && !(me && dist(me.x, me.z, tg.x, tg.z) < 2.2)) { lblEl.style.display = ''; lblEl.style.setProperty('--c', TONE[g.tone] || TONE.gold); const lh = `${esc(g.label)}`; if (lblEl.dataset.k !== lh) { lblEl.dataset.k = lh; lblEl.innerHTML = lh; } const lp = toScreen(tg.x, gy + 3.9 + bk.drop, tg.z, sr); const UZ = window.__uiZ || 1; let ly = lp.y - 8 * UZ; if (ly < 120 * UZ) ly = ep.y + 56 * UZ; const [lx, cy] = pushOut(lp.x, ly - 13 * UZ, sr, 130, 30); place(lblEl, lx, cy + 13 * UZ); } else lblEl.style.display = 'none';
      } else {
        lblEl.style.display = 'none'; arrEl.style.display = ''; arrEl.style.setProperty('--c', TONE[g.tone] || TONE.gold);
        const h = `<i>${arrowCh(ep.ang)}</i>${g.icon} ${dd} m`; if (arrEl.dataset.k !== h) { arrEl.dataset.k = h; arrEl.innerHTML = h; }
        place(arrEl, ep.x, ep.y);
      }
    } else { arrEl.style.display = 'none'; lblEl.style.display = 'none'; S.off = false; }
    // Command Post badge: off-screen and hurt (< 80%), an HP ring in the same pill language as the teammate SOS pointers
    const ps = postBuilt() ? postState() : null;
    if (ps && ps.ratio < 0.8 && sr.width > 100) {
      const ep = edgePoint(ps.x, 2.5, ps.z, sr, 4);
      if (!ep.on) {
        const dd = me ? Math.round(dist(me.x, me.z, ps.x, ps.z)) : 0, colr = ps.ratio < 0.5 ? TONE.red : TONE.amber;
        cpEl.style.display = ''; cpEl.style.setProperty('--c', colr); cpEl.style.setProperty('--p', Math.round(ps.ratio * 100) + '%'); cpEl.style.borderColor = colr;
        const h = `<i><span>🏰</span></i>${Math.round(ps.ratio * 100)}% · ${dd} m ${arrowCh(ep.ang)}`; if (cpEl.dataset.k !== h) { cpEl.dataset.k = h; cpEl.innerHTML = h; }
        // never stack on the objective arrow
        const UZ = window.__uiZ || 1; let y = ep.y; if (arrEl.style.display !== 'none' && Math.abs(parseFloat(arrEl.style.left) * UZ - ep.x) < 150 * UZ && Math.abs(parseFloat(arrEl.style.top) * UZ - y) < 44 * UZ) y += (y > sr.height / 2 ? -48 : 48) * UZ;
        place(cpEl, ep.x, y);
      } else cpEl.style.display = 'none';
    } else cpEl.style.display = 'none';
    // lane ETA chips at the screen edge (12 s before a wave until 5 s after it started)
    const wi = S.wave, t = c.run?.t || 0, left = wi ? wi.nextAt - t : 99, after = now - (D.lastWave || -99);
    // only a real countdown (0 < ETA ≤ 12 s), or a lane that just joined the assault ("NEW") for 5 s; more than 3 lanes collapse into the top wave chip
    const counting = left > 0 && left <= 12, fresh = after < 5 && !!wi?.lanesChanged;
    const etaLanes = counting ? S.L.filter((l) => l.active !== false) : fresh ? S.L.filter((l) => l.active !== false && !D.seenLanes?.has(l.id)) : [];
    if (!fresh && !counting && after > 6) D.seenLanes = new Set(S.L.map((l) => l.id));
    let n = 0;
    if (etaLanes.length && etaLanes.length <= 3 && sr.width > 100) {
      for (const l of etaLanes) {
        const ep = edgePoint(l.x, 1.5, l.z, sr, 8); if (ep.on) continue;
        let el = etaPool[n]; if (!el) { el = document.createElement('div'); el.className = 'nx-arr eta'; edge.appendChild(el); etaPool[n] = el; } n++;
        el.style.display = ''; const h = `<i>${arrowCh(ep.ang)}</i>${laneName(l)} · ${counting ? fmt(left) : 'NEW'}`; if (el.dataset.k !== h) { el.dataset.k = h; el.innerHTML = h; }
        place(el, ep.x, ep.y);
      }
    }
    for (let i = n; i < etaPool.length; i++) etaPool[i].style.display = 'none';
  });

  // toasts that only repeat what the strip already says are dropped
  const swallow = (html) => {
    const g = G.cur; if (!g) return false; const t = String(html);
    if (/COMMAND POST UNDER ATTACK/i.test(t) && (/^cp-low/.test(g.id) || cpEl.style.display !== 'none')) return true;
    if (/Choose your Command Post spot|Command Post site marked/i.test(t)) return true;
    if (/BUILD WINDOW/i.test(t)) return true; // the chip carries it (and only while it is really calm)
    return false;
  };
  const api = { dbg: () => D.wallDbg, wallSpot, resolve, lanes: () => S.L, paths: () => D.paths, routes, suggestTower, suggestPost, waveInfo: () => S.wave, leak: () => S.leak, current: () => G.cur, swallow, buildHint: () => G.cur?.hint || null, compassOf };
  window.__nudge = api;
  return api;
};
