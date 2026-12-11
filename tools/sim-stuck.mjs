// Headless "stuck mob" simulator: spawns portal mobs exactly like the game, walks them with a faithful copy of the client
// (fx-world roomAt/slideMove + fx-combat moveMob/stepToward/water rescue/separation) and the dedicated-server stepMob movement,
// and reports where and why mobs stop making progress (behind portals, coast, bridges, ramps, forests, buildings...).
//
// Run:   node tools/sim-stuck.mjs                      (before/after table, 12 seeds × center/post/roam, client + server movement)
//        node tools/sim-stuck.mjs --seeds 3 --from 6 --secs 90 --svg   (seeds 1222.., SVG heatmaps + stuck.json -> %TEMP%\heroisle-stuck\)
//        --only before|after  --mode client|server  --detail (hotspot tiles)  --trace N (last frames of N stuck mobs per category)
//        --fixes move,flank,sep,spawn,rescue,watchdog,srv   (which proposed fx-combat / server-sim patches the "after" run applies)
//        --before-flow <path>  (load an older sim/flow.js for the "before" run, e.g. a copy of the pre-fix file)
// "before" = the shipped movement code, "after" = the same code with the proposed fx-combat / server-sim patches applied.
// Divergences from the game: one hero (no tower fire / deaths), mobs "arrive" (retire) once in attack range, hero knockback is a
// random 2.4u shove inside 3.2u, fog visibility ~ 18u around the hero, separation is O(n²) instead of the spatial grid.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { generate, fromWorld, DIRS, canStep, isWalkable, hexDist, groundY, mulberry32 } from '../sim/world-gen.js';
import { MOB, pickMobType, dist } from '../sim/combat-rules.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const NSEEDS = +opt('seeds', 12), SECS = +opt('secs', 90), PER_PORTAL = +opt('per', 8), SVG = !!opt('svg', false), DETAIL = !!opt('detail', false);
const ONLY = opt('only', ''), MODE = opt('mode', ''), FLOW = opt('flow', ''), TRACE = +opt('trace', 0);
const OUT = path.join(os.tmpdir(), 'heroisle-stuck');
const BEFORE_FLOW = opt('before-flow', '');
const FIXES = new Set(String(opt('fixes', 'move,flank,sep,spawn,rescue,watchdog,srv')).split(','));
const FL_AFTER = await import(FLOW ? pathToFileURL(path.resolve(FLOW)).href : '../sim/flow.js');
const FL_BEFORE = BEFORE_FLOW ? await import(pathToFileURL(path.resolve(BEFORE_FLOW)).href) : FL_AFTER;
const { floodFrom } = FL_AFTER;
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- fx-world.js terrain helpers (verbatim logic)
const makeTerrain = (W) => {
  const tileAt = (x, z) => { const h = fromWorld(x, z); return W.map.get(h.q + ',' + h.r); };
  const bridgeSideDist = (t, x, z) => { const dv = DIRS[t.bdir], vx = 2 * dv[0] + dv[1], vz = 1.7320508 * dv[1]; return Math.abs((x - t.x) * vz - (z - t.z) * vx) / 2; };
  const walkAt = (x, z) => { const t = tileAt(x, z); if (!isWalkable(t)) return false; if (t.type !== 'bridge') return true; return bridgeSideDist(t, x, z) < 0.92; };
  const stepOk = (F, T, x, z) => (F.ramp || T.ramp) && F.type !== 'bridge' && T.type !== 'bridge' ? Math.abs(groundY(F, x, z) - groundY(T, x, z)) <= 0.2 : canStep(F, T);
  const roomAt = (x, z, fx, fz) => {
    const F = tileAt(fx, fz), C = tileAt(x, z);
    if (!walkAt(x, z)) return false;
    if (F && C && C !== F && !(hexDist(F.q, F.r, C.q, C.r) === 1 && stepOk(F, C, x, z))) return false;
    if (C?.type === 'bridge' || F?.type === 'bridge') {
      if (F?.type === 'bridge' && C === F && bridgeSideDist(F, x, z) < bridgeSideDist(F, fx, fz) + 0.01) return true;
      return [[0.24, 0], [-0.24, 0], [0, 0.24], [0, -0.24]].every(([a, b]) => {
        if (!walkAt(x + a, z + b)) return false;
        const T = tileAt(x + a, z + b);
        return !C || T === C || (hexDist(C.q, C.r, T.q, T.r) === 1 && stepOk(C, T, x + a, z + b));
      });
    }
    return [[0.42, 0], [-0.42, 0], [0, 0.42], [0, -0.42]].every(([a, b]) => {
      if (!walkAt(x + a, z + b)) return false;
      const T = tileAt(x + a, z + b);
      return !F || T === F || (hexDist(F.q, F.r, T.q, T.r) === 1 && stepOk(F, T, x + a, z + b));
    });
  };
  const slideMove = (x, z, dx, dz, st, who) => {
    const l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, pref = who?.sl || 1;
    for (const [a, f] of [[0, 1], [0.4, 0.95], [0.8, 0.8], [1.2, 0.6], [1.5, 0.45]]) {
      for (const sg of a ? [pref, -pref] : [1]) {
        const c = Math.cos(a * sg), s = Math.sin(a * sg), vx = ux * c - uz * s, vz = ux * s + uz * c, nx = x + vx * st * f, nz = z + vz * st * f;
        if (roomAt(nx, nz, x, z)) { if (who && a) who.sl = sg; return [nx, nz]; }
      }
    }
    for (const f of [0.5, 0.25]) if (roomAt(x + ux * st * f, z + uz * st * f, x, z)) return [x + ux * st * f, z + uz * st * f];
    return null;
  };
  // fx-combat clearLine
  const clearLine = (x0, z0, x1, z1) => {
    const d = dist(x0, z0, x1, z1), n = Math.ceil(d / 0.5); let prev = tileAt(x0, z0);
    for (let i = 1; i <= n; i++) {
      const x = lerp(x0, x1, i / n), z = lerp(z0, z1, i / n), T = tileAt(x, z);
      if (!isWalkable(T) || !walkAt(x, z)) return false;
      if (T !== prev) { if (!canStep(prev, T)) return false; prev = T; }
    }
    return true;
  };
  return { tileAt, walkAt, roomAt, slideMove, clearLine, bridgeSideDist };
};

// ---------------------------------------------------------------- one simulated match
const runCase = ({ seed, scen, mode, fix: on }) => {
  const { floodFrom, buildPostFlow, nextBreachStep, stepTowardTile } = on ? FL_AFTER : FL_BEFORE;
  const fix = on && FIXES, F_ = (k) => !!on && FIXES.has(k);
  const rnd = mulberry32(seed * 977 + scen.length * 31 + (mode === 'server' ? 7 : 0));
  const rand = (a, b) => a + rnd() * (b - a);
  const W = generate(seed);
  for (const t of W.tiles) t.solid = false;
  const T = makeTerrain(W), { tileAt, walkAt, roomAt, slideMove, clearLine } = T;
  const walkSrv = (x, z) => isWalkable(tileAt(x, z));
  const portals = W.portals.map((p) => ({ t: W.map.get(p.q + ',' + p.r) }));
  // ---- structures + hero placement per scenario
  const reach0 = floodFrom(W, W.map.get('0,0'));
  const structs = [];
  let post = null;
  const hero = { x: 0, z: 0, flow: { key: '', d: new Map(), t: 0 } };
  const walkReach = W.tiles.filter((t) => isWalkable(t) && reach0.has(t.q + ',' + t.r));
  if (scen === 'post') {
    const pt = walkReach.slice().sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
    pt.solid = true; post = { x: pt.x, z: pt.z, rad: 1.5, post: true, t: pt }; structs.push(post);
    const ring = walkReach.filter((t) => hexDist(t.q, t.r, pt.q, pt.r) === 3 && t.type !== 'bridge' && !t.ramp);
    ring.forEach((t, i) => { if (i % 3 !== 2) { t.solid = true; structs.push({ x: t.x, z: t.z, rad: 1.0, t }); } });
    const ht = W.map.get((pt.q + 1) + ',' + pt.r); const h0 = isWalkable(ht) ? ht : walkReach.find((t) => hexDist(t.q, t.r, pt.q, pt.r) === 1 && isWalkable(t));
    hero.x = h0.x + 0.3; hero.z = h0.z;
  }
  const roam = scen === 'roam' ? walkReach.filter((t) => t.coast || hexDist(0, 0, t.q, t.r) >= 8) : null;
  const postFlow = { key: '', d: new Map(), structAt: new Map() };
  const refreshFlows = (force) => {
    // like fx-combat refreshFlowFor / server refreshHeroFlow: rebuilt on a new hero hex and at least once a second (new flow.d Map)
    const h = tileAt(hero.x, hero.z); const k = h.q + ',' + h.r;
    if (force || k !== hero.flow.key || hero.flow.t >= 1) { hero.flow.key = k; hero.flow.t = 0; hero.flow.d = floodFrom(W, h); }
    buildPostFlow(W, structs, tileAt, postFlow, force);
  };
  refreshFlows(true);
  const curFlow = () => hero.flow;
  const stepToward = (m, tx, tz, flow) => stepTowardTile(W, flow, tileAt, m, tx, tz, mode === 'server' ? () => false : clearLine);

  // ---- client moveMob (fx-combat.js) verbatim
  const moveMob = (m, dx, dz, sp, dt) => {
    m.mvb = '';
    const l0 = Math.hypot(dx, dz) || 1;
    const curT = tileAt(m.x, m.z);
    if (curT?.type === 'bridge') {
      const dv = DIRS[curT.bdir], vx = 2 * dv[0] + dv[1], vz = 1.7320508 * dv[1], vl = Math.hypot(vx, vz) || 1;
      const px = -vz / vl, pz = vx / vl, off = (m.x - curT.x) * px + (m.z - curT.z) * pz;
      if (Math.abs(off) > 0.1) { dx = dx / l0 - px * off * 1.4; dz = dz / l0 - pz * off * 1.4; }
    }
    const l = Math.hypot(dx, dz) || 1, st = sp * dt / l, nx = m.x + dx * st, nz = m.z + dz * st;
    if (roomAt(nx, nz, m.x, m.z)) { m.x = nx; m.z = nz; m.mvb = 'full'; return true; }
    if (F_('move')) {
      // PATCH moveMob: axis-only fallbacks must really advance, else fall through to the slide / wedge release
      const minAx = sp * dt * 0.3;
      if (Math.abs(dx * st) > minAx && roomAt(nx, m.z, m.x, m.z)) { m.x = nx; m.mvb = 'x'; return true; }
      if (Math.abs(dz * st) > minAx && roomAt(m.x, nz, m.x, m.z)) { m.z = nz; m.mvb = 'z'; return true; }
      const r = slideMove(m.x, m.z, dx, dz, st * l, m);
      if (r) { m.x = r[0]; m.z = r[1]; m.mvb = 'slide'; return true; }
      const Tm = tileAt(m.x, m.z);
      if (Tm && walkAt(m.x, m.z)) { const cx = Tm.x - m.x, cz = Tm.z - m.z, cl = Math.hypot(cx, cz); if (cl > 0.05) { const s2 = Math.min(cl, sp * dt); m.x += cx / cl * s2; m.z += cz / cl * s2; m.mvb = 'centre'; return true; } }
      return false;
    }
    if (roomAt(nx, m.z, m.x, m.z)) { m.x = nx; m.mvb = 'x'; return true; }
    if (roomAt(m.x, nz, m.x, m.z)) { m.z = nz; m.mvb = 'z'; return true; }
    const r = slideMove(m.x, m.z, dx, dz, st * l, m);
    if (r) { m.x = r[0]; m.z = r[1]; m.mvb = 'slide'; return true; }
    return false;
  };

  const mobs = []; let uid = 0;
  const addMob = (type, x, z, portal) => {
    const d = MOB[type];
    const m = { type, d, x, z, state: 'spawn', t: 0, kx: 0, kz: 0, rad: d.rad, id: ++uid, spMul: rand(0.86, 1.16), flank: rand(-1.55, 1.55), portal,
      hist: [], stuckAt: null, blocked: 0, rescues: 0, paths: {}, spawnX: x, spawnZ: z, arrived: false, uT: 0, tTick: 0, tAcc: 0, sx0: x, sz0: z };
    mobs.push(m); return m;
  };
  const spawnClient = (p, type) => {
    let sx = p.t.x, sz = p.t.z;
    for (let tries = 0; tries < 10; tries++) {
      const a = rand(0, 6.283), r = rand(1.2, 4.8);
      const cx0 = p.t.x + Math.cos(a) * r, cz0 = p.t.z + Math.sin(a) * r;
      const tt = tileAt(cx0, cz0);
      if (F_('spawn')) {
        // PATCH: only spawn where the mob can actually walk toward its goal (tile is on the current flow field)
        const fl = post ? postFlow : curFlow();
        if (tt && walkAt(cx0, cz0) && roomAt(cx0, cz0, cx0, cz0) && (!fl.d.size || fl.d.has(tt.q + ',' + tt.r)) && roomAt(cx0, cz0, p.t.x, p.t.z)) { sx = cx0; sz = cz0; break; }
      } else if (tt && tt.type !== 'water' && walkAt(cx0, cz0) && roomAt(cx0, cz0, p.t.x, p.t.z)) { sx = cx0; sz = cz0; break; }
    }
    return addMob(type, sx, sz, p);
  };
  const spawnServer = (p, type) => {
    let sx = p.t.x, sz = p.t.z;
    for (let tries = 0; tries < 6; tries++) {
      const a = rand(0, 6.283), r = F_('spawn') ? rand(1.2, 4.8) : rand(1.4, 5.2);
      const cx0 = p.t.x + Math.cos(a) * r, cz0 = p.t.z + Math.sin(a) * r;
      if (F_('spawn')) {
        const tt = tileAt(cx0, cz0), fl = post ? postFlow : curFlow();
        if (FL_AFTER.mobCanStand(W, p.t.x, p.t.z, cx0, cz0) && (!fl.d.size || fl.d.has(tt.q + ',' + tt.r))) { sx = cx0; sz = cz0; break; }
      } else if (walkSrv(cx0, cz0)) { sx = cx0; sz = cz0; break; }
    }
    return addMob(type, sx, sz, p);
  };

  // ---- per-mob "why" probe: which steering branch fed this mob
  const whyPath = (m, flow) => {
    const F = tileAt(m.x, m.z);
    if (!F) return 'off-map';
    if (!isWalkable(F)) return 'on-unwalkable';
    if (!flow.d.has(F.q + ',' + F.r)) return 'no-flow-tile';
    const v = flow._vecRef === flow.d ? flow._vec?.get(F) : undefined;
    if (v === null) return 'flow-local-min';
    if (v?.snap) return 'flow-snap';
    return 'flow-vec';
  };

  const updateClient = (m, dt) => {
    const dh = dist(m.x, m.z, hero.x, hero.z);
    // tiered AI: far / fogged mobs step every 3rd frame with a coarse dt (fx-combat updateMob)
    const vis = dh < 18;
    if (m.state === 'chase' && (!vis || dh > 36)) {
      m.tAcc += dt; m.tTick++;
      if (m.tTick % 3 !== (m.id % 3)) return;
      dt = Math.min(0.10, m.tAcc); m.tAcc = 0;
    } else if (m.tAcc) { dt = Math.min(0.10, dt + m.tAcc); m.tAcc = 0; }
    const sp = m.d.sp * m.spMul;
    if (m.kx || m.kz) { const k = Math.hypot(m.kx, m.kz); if (k > 0.05) { moveMob(m, m.kx, m.kz, k, dt); m.kx *= Math.exp(-7 * dt); m.kz *= Math.exp(-7 * dt); } else m.kx = m.kz = 0; }
    if (!walkAt(m.x, m.z)) {
      m.rescues++;
      if (F_('rescue')) {
        // PATCH water rescue: head for the nearest walkable hex on the mob's flow field (not the island centre)
        const n = FL_AFTER.nearestFlowTile(W, post ? postFlow : curFlow(), m.x, m.z);
        if (n) { const ix = n.x - m.x, iz = n.z - m.z, il = Math.hypot(ix, iz) || 1; let ok = false;
          for (const r of [0.8, 1.6, 2.6]) { if (r >= il) break; const rx = m.x + (ix / il) * r, rz = m.z + (iz / il) * r; if (walkAt(rx, rz) && tileAt(rx, rz) === n) { m.x = rx; m.z = rz; ok = true; break; } }
          if (!ok) { m.x = n.x; m.z = n.z; }
          m.kx = 0; m.kz = 0; }
      } else {
        const ix = -m.x, iz = -m.z, il = Math.hypot(ix, iz) || 1;
        for (const r of [0.8, 1.6, 2.6, 4.0]) { const rx = m.x + (ix / il) * r, rz = m.z + (iz / il) * r; if (walkAt(rx, rz)) { m.x = rx; m.z = rz; m.kx = 0; m.kz = 0; break; } }
      }
    }
    if (m.state === 'spawn') { m.t += dt; if (m.t > 1.3) m.state = 'chase'; return; }
    // chase targeting (fx-combat updateMob 'chase')
    let tS = null, breachTile = null;
    const heroNearPost = post && dist(hero.x, hero.z, post.x, post.z) <= 13.5;
    const pdPost = post ? dist(m.x, m.z, post.x, post.z) - post.rad : 1e9;
    const heroIntercept = (heroNearPost && dh <= 4.2) || (dh <= 2.2 && pdPost > 5.0);
    if (post && !heroIntercept) {
      if (pdPost <= m.d.rng + 0.28) tS = post;
      else { const br = nextBreachStep(W, postFlow, tileAt, m); if (br?.blocker) tS = br.blocker; else if (br?.tile) breachTile = br.tile; else tS = post; }
    }
    const tx = tS ? tS.x : breachTile ? breachTile.x : hero.x, tz = tS ? tS.z : breachTile ? breachTile.z : hero.z;
    const th = tS ? dist(m.x, m.z, tx, tz) - tS.rad : dh;
    const inRange = tS ? th <= m.d.rng + 0.2 : !breachTile && (m.d.ranged ? dh <= m.d.rng && clearLine(m.x, m.z, hero.x, hero.z) : dh <= m.d.rng + 0.18);
    if (inRange) { m.arrived = true; return; }
    const usePost = post && (breachTile || tS === post);
    const flow = usePost ? postFlow : curFlow();
    const [rawDx, rawDz] = usePost ? stepToward(m, post.x, post.z, postFlow) : stepToward(m, tx, tz, curFlow());
    const pk = whyPath(m, flow); m.paths[pk] = (m.paths[pk] || 0) + 1; m.lastPath = pk;
    const fl = m.flank || 0, flK = fl && dh > 3.5 && !(F_('flank') && m.flowExact) ? 0.26 : 0;
    const dx = rawDx - rawDz * fl * flK, dz = rawDz + rawDx * fl * flK;
    const ox = m.x, oz = m.z;
    const mv = moveMob(m, dx, dz, sp, dt); if (!mv) m.blocked++;
    if (TRACE) { (m.tr ||= []).push(`${ox.toFixed(3)},${oz.toFixed(3)} -> ${m.x.toFixed(3)},${m.z.toFixed(3)} raw(${rawDx.toFixed(2)},${rawDz.toFixed(2)}) fl=${(fl * flK).toFixed(2)} mv=${m.mvb || 0} ${pk} tgt=${usePost ? 'post' : tS ? 'struct' : 'hero'} dt=${dt.toFixed(3)} resc=${m.rescues}`); if (m.tr.length > 12) m.tr.shift(); }
    // PATCH: last-resort watchdog (sim/flow.js flowWatchdog)
    if (F_('watchdog') && FL_AFTER.flowWatchdog(W, flow, m, dt, walkAt)) m.unsticks = (m.unsticks || 0) + 1;
    // crowd separation (client)
    if (vis && dh < 26) {
      let sep = 0, sx = 0, sz = 0;
      for (const o of mobs) {
        if (o === m || o.arrived || sep >= 5) continue;
        const ddx = m.x - o.x, ddz = m.z - o.z, min = (m.rad + o.rad) * 1.06, d2 = ddx * ddx + ddz * ddz;
        if (d2 < min * min && d2 > 1e-6) { const dd = Math.sqrt(d2), push = (min - dd) / min; sx += (ddx / dd) * push; sz += (ddz / dd) * push; sep++; }
      }
      if (sep > 0) { const sl = Math.hypot(sx, sz); if (sl > 1e-4) { const step = Math.min(1.35 * dt, sl * 2.2 * dt), nx = m.x + (sx / sl) * step, nz = m.z + (sz / sl) * step;
        if (F_('sep') ? roomAt(nx, nz, m.x, m.z) : walkAt(nx, nz)) { m.x = nx; m.z = nz; } } }
    }
    // knockback from the hero's swings when close (pushes crowds around like real fights)
    if (dh < 3.2 && rnd() < dt * 1.2) { const a = Math.atan2(m.x - hero.x, m.z - hero.z); m.kx += Math.sin(a) * 2.4; m.kz += Math.cos(a) * 2.4; }
    void ox; void oz;
  };


  let tickNo = 0;
  const updateServer = (m, dt) => {
    if (m.state === 'spawn') { m.t += dt; if (m.t > 1.2) m.state = 'chase'; return; }
    if (m.kx || m.kz) { const k = Math.hypot(m.kx, m.kz); if (k > 0.05) { const nx = m.x + m.kx * dt, nz = m.z + m.kz * dt; if (F_('srv') ? FL_AFTER.mobCanStand(W, m.x, m.z, nx, nz) : walkSrv(nx, nz)) { m.x = nx; m.z = nz; } m.kx *= Math.exp(-7 * dt); m.kz *= Math.exp(-7 * dt); } else m.kx = m.kz = 0; }
    const dh = dist(m.x, m.z, hero.x, hero.z);
    let tS = null, breachTile = null;
    if (dh > 20 && !m.tS) { if (((tickNo + m.id) % 3) !== 0) return; dt *= 3; }
    const heroNearPost = post && dist(hero.x, hero.z, post.x, post.z) <= 13.5;
    const pdPost = post ? dist(m.x, m.z, post.x, post.z) - post.rad : 1e9;
    const heroIntercept = (heroNearPost && dh <= 4.2) || (dh <= 2.2 && pdPost > 5.0);
    if (post && !heroIntercept) {
      if (pdPost <= m.d.rng + 0.28) tS = post;
      else { const br = nextBreachStep(W, postFlow, tileAt, m); if (br?.blocker) tS = br.blocker; else if (br?.tile) breachTile = br.tile; else tS = post; }
    }
    const tx = tS ? tS.x : breachTile ? breachTile.x : hero.x, tz = tS ? tS.z : breachTile ? breachTile.z : hero.z;
    const th = tS ? dist(m.x, m.z, tx, tz) - tS.rad : dh;
    const inRange = tS ? th <= m.d.rng + 0.2 : !breachTile && dh <= m.d.rng + 0.18;
    if (inRange) { m.arrived = true; return; }
    const sp = m.d.sp;
    const usePost = post && (breachTile || tS === post), flow = usePost ? postFlow : curFlow();
    const [dx, dz] = usePost ? stepToward(m, post.x, post.z, postFlow) : stepToward(m, tx, tz, curFlow());
    const pk = whyPath(m, flow); m.paths[pk] = (m.paths[pk] || 0) + 1; m.lastPath = pk;
    const l = Math.hypot(dx, dz) || 1, nx = m.x + (dx / l) * sp * dt, nz = m.z + (dz / l) * sp * dt;
    if (F_('srv')) {
      // PATCH server stepMob: shared terrain-aware mover (levels, bridge axis, glide, wedge release)
      const ox = m.x, oz = m.z;
      if (!FL_AFTER.moveMobOnTerrain(W, m, dx, dz, sp * dt)) m.blocked++;
      if (TRACE) { (m.tr ||= []).push(`${ox.toFixed(3)},${oz.toFixed(3)} -> ${m.x.toFixed(3)},${m.z.toFixed(3)} dir(${dx.toFixed(2)},${dz.toFixed(2)}) ${pk} tgt=${usePost ? 'post' : tS ? 'struct' : 'hero'} dt=${dt.toFixed(3)} sl=${m.sl}`); if (m.tr.length > 12) m.tr.shift(); }
    } else if (walkSrv(nx, nz)) { m.x = nx; m.z = nz; }
    else if (walkSrv(nx, m.z)) m.x = nx;
    else if (walkSrv(m.x, nz)) m.z = nz;
    else m.blocked++;
    if (F_('watchdog') && FL_AFTER.flowWatchdog(W, flow, m, dt, walkSrv)) m.unsticks = (m.unsticks || 0) + 1;
    let sep = 0;
    for (const o of mobs) {
      if (o === m || o.arrived || sep >= 5) continue;
      const ddx = m.x - o.x, ddz = m.z - o.z, min = m.rad + o.rad, d2 = ddx * ddx + ddz * ddz;
      if (d2 < min * min && d2 > 1e-6) { const dd = Math.sqrt(d2), p = (min - dd) * 4 * dt, nx2 = m.x + (ddx / dd) * p, nz2 = m.z + (ddz / dd) * p;
        if (F_('srv') ? FL_AFTER.mobCanStand(W, m.x, m.z, nx2, nz2) : walkSrv(nx2, nz2)) { m.x = nx2; m.z = nz2; } sep++; }
    }
    if (dh < 3.2 && rnd() < dt * 1.2) { const a = Math.atan2(m.x - hero.x, m.z - hero.z); m.kx += Math.sin(a) * 2.4; m.kz += Math.cos(a) * 2.4; }
  };

  // ---- schedule: every portal trickles PER_PORTAL mobs over the first 40% of the run
  const sched = [];
  for (const p of portals) for (let i = 0; i < PER_PORTAL; i++) sched.push({ at: rand(0, SECS * 0.4), p });
  sched.sort((a, b) => a.at - b.at);
  const dt = 1 / 30; let t = 0, si = 0, nextRoam = 0, sampleT = 0;
  const WIN = 8, MINMOVE = 1.5;
  const stuck = [];
  while (t < SECS) {
    if (roam && t >= nextRoam) { nextRoam = t + 15; const h = roam[Math.floor(rnd() * roam.length)]; hero.x = h.x; hero.z = h.z; for (const m of mobs) m.hist.length = 0; }
    refreshFlows(false); hero.flow.t += dt;
    while (si < sched.length && sched[si].at <= t) { const { p } = sched[si++]; (mode === 'server' ? spawnServer : spawnClient)(p, pickMobType(0.5, rnd)); }
    tickNo++;
    for (const m of mobs) if (!m.arrived) (mode === 'server' ? updateServer : updateClient)(m, dt);
    t += dt; sampleT += dt;
    if (sampleT >= 1) {
      sampleT = 0;
      for (const m of mobs) {
        if (m.arrived || m.state !== 'chase') continue;
        m.hist.push([m.x, m.z]); if (m.hist.length > WIN + 1) m.hist.shift();
        if (m.stuckAt || m.hist.length <= WIN) continue;
        const [hx, hz] = m.hist[0];
        const tgt = post || hero, near = dist(m.x, m.z, tgt.x, tgt.z) < 6;
        if (!near && dist(m.x, m.z, hx, hz) < MINMOVE) m.stuckAt = { t, x: m.x, z: m.z, why: m.lastPath, blocked: m.blocked, rescues: m.rescues, tr: m.tr?.slice(-6) };
      }
    }
  }
  // ---- classify
  const portalTiles = portals.map((p) => p.t);
  for (const m of mobs) {
    if (!m.stuckAt) continue;
    const s = m.stuckAt, F = tileAt(s.x, s.z), nbs = F ? DIRS.map(([a, b]) => W.map.get((F.q + a) + ',' + (F.r + b))) : [];
    const nearPortal = Math.min(...portalTiles.map((p) => (F ? hexDist(F.q, F.r, p.q, p.r) : 99)));
    const near = (pred, r = 1) => F && W.tiles.some((x) => hexDist(x.q, x.r, F.q, F.r) <= r && pred(x));
    const flags = {
      bridge: near((x) => x.type === 'bridge', 1),
      portal: nearPortal <= 2,
      water: !F || !isWalkable(F) || nbs.some((n) => !n || n.type === 'water'),
      cliff: !!F && (!!F.ramp || nbs.some((n) => n && n.ramp) || nbs.some((n) => n && isWalkable(n) && n.lv !== F.lv) || nbs.some((n) => n && n.type === 'mountain')),
      building: nbs.some((n) => n && n.solid),
      forest: F?.type === 'forest',
    };
    const cat = flags.bridge ? 'bridge' : flags.portal ? 'portal' : flags.water ? 'coast' : flags.cliff ? 'ramp/cliff' : flags.building ? 'building' : flags.forest ? 'forest' : 'other';
    const fl = post ? postFlow : curFlow();
    stuck.push({ seed, scen, mode, cat, x: +s.x.toFixed(2), z: +s.z.toFixed(2), tile: F ? `${F.q},${F.r}` : '-', type: F?.type, lv: F?.lv, ramp: !!F?.ramp,
      flowed: !!(F && fl.d.has(F.q + ',' + F.r)), why: s.why, blocked: m.blocked, rescues: m.rescues, spawnTile: (() => { const st = tileAt(m.spawnX, m.spawnZ); return st ? `${st.q},${st.r}` : '-'; })(),
      spawnFlowed: (() => { const st = tileAt(m.spawnX, m.spawnZ); return !!(st && fl.d.has(st.q + ',' + st.r)); })(), portalD: nearPortal,
      tr: s.tr, ftile: F ? { x: +F.x.toFixed(2), z: +F.z.toFixed(2) } : null,
      nb: nbs.map((n) => (!n ? 'x' : n.type === 'water' ? 'w' : n.type === 'mountain' ? 'M' : n.type === 'bridge' ? 'b' + n.bdir : n.ramp ? 'r' + n.ramp.up : n.solid ? 'S' : String(n.lv))).join('') });
  }
  const total = mobs.length, arrived = mobs.filter((m) => m.arrived).length;
  return { W, mobs, stuck, total, arrived, post, hero, unsticks: mobs.reduce((s, m) => s + (m.unsticks || 0), 0) };
};

// ---------------------------------------------------------------- heatmap
const svgOf = (r, title) => {
  const { W } = r; const pts = W.tiles.map((t) => [t.x, t.z]); const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const x0 = Math.min(...xs) - 2, z0 = Math.min(...zs) - 2, w = Math.max(...xs) - x0 + 2, h = Math.max(...zs) - z0 + 2, S = 8;
  const col = (t) => (t.solid ? '#555' : t.type === 'water' ? '#2b5d8a' : t.type === 'mountain' ? '#6b6b6b' : t.type === 'bridge' ? '#c79a5a' : t.ramp ? '#d8c27a' : t.type === 'forest' ? '#2f6b34' : t.lv === 1 ? '#8bb36a' : '#a9cf7c');
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * S}" height="${h * S + 20}" font-family="sans-serif" font-size="12"><text x="4" y="14">${title}</text><g transform="translate(0,20)">`;
  for (const t of W.tiles) {
    const cx = (t.x - x0) * S, cz = (t.z - z0) * S, rr = 1.155 * S;
    const p = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 6 + i * Math.PI / 3; return `${(cx + Math.cos(a) * rr).toFixed(1)},${(cz + Math.sin(a) * rr).toFixed(1)}`; }).join(' ');
    s += `<polygon points="${p}" fill="${col(t)}" stroke="#0002" stroke-width="0.5"/>`;
    if (t.portal) s += `<circle cx="${cx}" cy="${cz}" r="${S * 0.7}" fill="none" stroke="#b040ff" stroke-width="2"/>`;
  }
  for (const m of r.stuck) s += `<circle cx="${(m.x - x0) * S}" cy="${(m.z - z0) * S}" r="3" fill="#ff2020" stroke="#000" stroke-width="0.5"/>`;
  s += `<circle cx="${(r.hero.x - x0) * S}" cy="${(r.hero.z - z0) * S}" r="4" fill="#00e0ff"/></g></svg>`;
  return s;
};

// ---------------------------------------------------------------- run matrix
const CATS = ['portal', 'coast', 'bridge', 'ramp/cliff', 'forest', 'building', 'other'];
const seeds = Array.from({ length: NSEEDS }, (_, i) => 1000 + (i + +opt('from', 0)) * 37);
const scens = ['center', 'post', 'roam'];
const modes = MODE ? [MODE] : ['client', 'server'];
const variants = ONLY ? [ONLY] : ['before', 'after'];
if (SVG) fs.mkdirSync(OUT, { recursive: true });
const summary = {};
const allStuck = [];
for (const v of variants) for (const mode of modes) {
  const row = { variant: v, mode, mobs: 0, arrived: 0, stuck: 0, unsticks: 0 }; for (const c of CATS) row[c] = 0;
  const perSeed = [];
  for (const seed of seeds) {
    let sStuck = 0;
    for (const scen of scens) {
      const r = runCase({ seed, scen, mode, fix: v === 'after' });
      row.mobs += r.total; row.arrived += r.arrived; row.stuck += r.stuck.length; row.unsticks += r.unsticks; sStuck += r.stuck.length;
      for (const s of r.stuck) { row[s.cat]++; allStuck.push({ variant: v, ...s }); }
      if (SVG && r.stuck.length) fs.writeFileSync(path.join(OUT, `${v}-${mode}-${scen}-${seed}.svg`), svgOf(r, `${v} ${mode} ${scen} seed ${seed}: ${r.stuck.length} stuck`));
    }
    perSeed.push(sStuck);
  }
  row.perSeed = perSeed.join(' ');
  summary[v + '/' + mode] = row;
}
console.log(`Hero Isle stuck-mob sim · ${NSEEDS} seeds × ${scens.join('/')} · ${PER_PORTAL} mobs per portal · ${SECS}s · flow=${FLOW || 'sim/flow.js'}`);
console.table(Object.values(summary).map(({ perSeed, ...r }) => r));
for (const [k, r] of Object.entries(summary)) console.log(`${k} stuck per seed: ${r.perSeed}`);
// root-cause breakdown: which steering branch held the stuck mobs
const by = (f) => { const o = {}; for (const s of allStuck) { const k = s.variant + '/' + s.mode + ' ' + f(s); o[k] = (o[k] || 0) + 1; } return o; };
console.log('\nstuck by steering branch:', by((s) => s.why));
console.log('stuck on tiles missing from the flow field:', by((s) => (s.flowed ? 'flowed' : 'NO-FLOW') + (s.spawnFlowed ? '' : ' (spawned off-flow)')));
if (DETAIL) {
  const hot = {}; for (const s of allStuck) { const k = `${s.variant}/${s.mode} seed ${s.seed} ${s.scen} tile ${s.tile} ${s.cat} ${s.type} lv${s.lv} nb[${s.nb}] flowed=${s.flowed} why=${s.why}`; hot[k] = (hot[k] || 0) + 1; }
  console.log('\nhotspot tiles (count):'); for (const [k, n] of Object.entries(hot).sort((a, b) => b[1] - a[1]).slice(0, 60)) console.log(String(n).padStart(4), k);
}
if (TRACE) {
  const shown = {};
  for (const s of allStuck) { if ((shown[s.cat] = (shown[s.cat] || 0) + 1) > TRACE) continue;
    console.log(`\n[${s.variant}/${s.mode}] seed ${s.seed} ${s.scen} ${s.cat} tile ${s.tile} (${s.type} lv${s.lv}) centre ${JSON.stringify(s.ftile)} nb[${s.nb}] at ${s.x},${s.z}`);
    for (const l of s.tr || []) console.log('   ', l); }
}
if (SVG) { fs.writeFileSync(path.join(OUT, 'stuck.json'), JSON.stringify(allStuck, null, 1)); console.log('\nheatmaps + stuck.json ->', OUT); }
