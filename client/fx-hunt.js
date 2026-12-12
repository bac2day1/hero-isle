// The hunt (roadmap step 6): things worth leaving the base for.
//  - Channel beside a portal to seal it; moving breaks the ritual and its reinforcements.
//  - Supply chests lie around the map (F to open); cleared guard camps and mini-boss lairs drop a loot crate.
//  - Felling the boss in its lair wins the run.
// Loot is rolled in one place (`roll`) and applied in another (`applyLoot`), so a host can roll and every player can replay the result.
import { V, rand, clamp, easeOut, onTick, spawn, sparks, ring, puff, debris, popText, sfx, explosion, shake, flash, inst, Spring, node, star, THREE, handBone, gpuFx } from './fx-core.js';
import { lightFan, lightColumn } from './fx-kit.js';
import { tremble, blob } from './fx-earth.js';
import { RES, hexDist, MID_RING, MAP_R } from '../sim/world-gen.js';
import { compass } from '../sim/combat-rules.js';
import { bus } from './fx-bus.js';
import { CHEST_REACH, rollSupplyChest, rollMiniCache } from '../sim/supply-chest.js';
import { startChannel, advanceChannel, brokeChannel, SEAL_REACH, SEAL_SECONDS } from '../sim/portal-channel.js';

const EXTRACT_R = 6.5, EXTRACT_CHARGE = 60;
const METALS = ['copper', 'iron', 'silver', 'gold'];
const pickOf = (a) => a[Math.floor(Math.random() * a.length)];
const int = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

export const initHunt = (cx) => {
  const { css, toast, addChip, getLeader, active, tileAt, gY, getEnts, things, patchObj } = cx;
  const C = () => cx.combat(), EC = () => cx.econ(), UP = () => cx.upg();
  const listeners = [], drops = [], fxs = [], S = { seal: null, core: null };
  const guest = () => bus.online && !bus.host;
  const emit = (type, d) => { for (const f of listeners) f(type, d); };
  const live = () => { const c = C(); return active() && !!c?.on && !c.run.over && !c.dead; };
  const known = (e) => e.found || cx.revealAll();

  css.textContent += `
  .ht-ctx{transform:translate(-50%,-100%);background:rgba(12,18,30,.92);border:1px solid var(--c,#ffd34d);border-radius:9px;padding:4px 10px;font:800 12px system-ui,sans-serif;text-align:center;white-space:nowrap;color:#fff}
  .ht-ctx small{display:block;font-weight:500;opacity:.75}.ht-ctx.no{border-color:#ff7a6a}
  .ht-ext{position:fixed;left:50%;top:62px;transform:translateX(-50%);z-index:18;display:none;align-items:center;gap:12px;padding:7px 16px 7px 10px;border-radius:999px;background:rgba(10,18,32,.9);border:1px solid rgba(159,216,255,.55);box-shadow:0 8px 28px rgba(0,0,0,.5);color:#eaf4ff;font:800 12px system-ui,sans-serif;pointer-events:none;backdrop-filter:blur(6px)}
  .ht-ext.on{display:flex}
  .ht-ext .rg{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(#bfe6ff var(--deg,0deg),rgba(255,255,255,.15) 0)}
  .ht-ext .rg b{width:30px;height:30px;border-radius:50%;background:#0c1628;display:grid;place-items:center;font:900 12px ui-monospace,monospace;color:#bfe6ff}
  .ht-ext .tx{display:flex;flex-direction:column;gap:1px}
  .ht-ext .tx small{font-weight:700;font-size:10px;opacity:.85;color:#ffd34d}`;
  const ctxPos = V();
  let ctxKey = '', ctxShow = false;
  const ctxEl = addChip('ht-ctx', '', '#ffd34d', ctxPos, () => ctxShow, true);
  const castBar = document.createElement('div');
  castBar.className = 'ht-channel'; castBar.hidden = true;
  castBar.innerHTML = '<strong>Channeling portal <b></b></strong><progress aria-label="Portal seal progress"></progress><span>Stand still · Moving interrupts</span>';
  const meter = castBar.querySelector('progress'), timeLeft = castBar.querySelector('b');
  meter.max = SEAL_SECONDS; document.body.appendChild(castBar);
  css.textContent += `.ht-channel{position:absolute;z-index:16;left:50%;bottom:clamp(150px,22vh,260px);transform:translateX(-50%);width:min(310px,78vw);padding:10px 16px;border-radius:12px;background:#1f142feb;color:#fff;font:650 15px system-ui;pointer-events:none}.ht-channel strong{display:flex;justify-content:space-between;font-size:18px}.ht-channel progress{display:block;width:100%;height:12px;accent-color:#e4a6ff;margin:5px 0}.ht-channel span{color:#eccdfc}
  .ht-sealbar{transform:translate(-50%,-100%);min-width:138px;padding:5px 8px;border-radius:10px;background:rgba(24,14,42,.92);border:1.5px solid #c994ff;box-shadow:0 6px 18px rgba(0,0,0,.55);color:#f3e6ff;font:800 11px/1.2 system-ui,sans-serif;pointer-events:none;white-space:nowrap}
  .ht-sealbar b{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:#f3e6ff}
  .ht-sealbar b em{font-style:normal;font-family:ui-monospace,monospace;color:#ffd34d}
  .ht-sealbar u{display:block;height:6px;margin-top:4px;border-radius:4px;background:rgba(255,255,255,.16);overflow:hidden}
  .ht-sealbar u i{display:block;height:100%;background:linear-gradient(90deg,#a86dff,#ffd34d);border-radius:4px;transition:width .1s linear}`;
  const sealChips = new Map();
  const hideSealFor = (e) => { const ch = e && sealChips.get(e); if (ch) { ch.show = false; ch.ttl = 0; } };
  const paintSealBar = (s, whoName) => {
    const e = s?.e, p = e?.t; if (!p) return;
    let ch = sealChips.get(e);
    if (!ch) {
      const pos = V();
      ch = { pos, show: false, key: '', ttl: 0 };
      ch.el = addChip('ht-sealbar', '', '#c994ff', pos, () => ch.show && active(), true);
      sealChips.set(e, ch);
    }
    const left = Math.max(0, Math.ceil(SEAL_SECONDS - s.t));
    const pct = Math.max(0, Math.min(100, Math.round((s.t / SEAL_SECONDS) * 100)));
    ch.pos.set(p.x, gY(p, p.x, p.z) + 4.35, p.z);
    ch.show = true;
    ch.ttl = 0.25;
    const k = `${whoName}|${left}|${pct}`;
    if (k !== ch.key) {
      ch.key = k;
      const safe = String(whoName || 'Ally').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      ch.el.innerHTML = `<b><span>🌀 ${safe}</span><em>${left}s</em></b><u><i style="width:${pct}%"></i></u>`;
    }
  };
  css.textContent += `body.boss-hud .ht-ext{top:auto;bottom:24%}`;
  const extHud = document.createElement('div');
  extHud.className = 'ht-ext';
  extHud.innerHTML = `<div class="rg"><b>60</b></div><div class="tx"><span>EXTRACTION CHARGING</span><small>0 / 0 heroes in zone</small></div>`;
  document.body.appendChild(extHud);

  // ------------------------------------------------------------ loot & dual boons (Hero Advancement + Tech Resource Boons)
  const craftIds = () => UP()?.CRAFTS.map((c) => c.id) || [];
  const roll = (tier) => { // tier: 'chest' | 'camp' | 'mini'
    if (tier === 'chest') return rollSupplyChest(cx.build?.()?.level || 1, craftIds());
    const spec = { res: {}, item: null, xp: 0, relic: false };
    const add = (k, n) => { spec.res[k] = (spec.res[k] || 0) + n; };
    if (tier === 'mini') {
      // Mini-Boss Dual Boon: major Tech Resource cache (accelerating Tier 2 Keep / Tier 3 Citadel) + Hero Relic Blessing + big XP!
      // always enough silver + gold that one mini-boss and the mid-ring nodes cover the Tier 3 Citadel (8 silver, 6 gold);
      // before the Keep stands the same cache pays Keep metals instead (a pre-T2 silver/gold haul let co-op squads rush the Citadel)
      Object.assign(spec, rollMiniCache(cx.build?.()?.level || 1));
      spec.item = pickOf(craftIds());
    } else {
      const keep = (cx.build?.()?.level || 1) >= 2;
      add(pickOf(keep ? ['stone', 'copper', 'iron', 'silver'] : ['stone', 'copper', 'iron']), int(4, 6)); add(pickOf(keep ? METALS : ['copper', 'iron']), 3); spec.xp = 16;
      if (Math.random() < 0.6) spec.item = pickOf(craftIds());
    }
    if (!spec.item) delete spec.item;
    if (!spec.relic) delete spec.relic;
    return spec;
  };
  // online: the host owns the rewards; a guest only replays the popups + crisp reward toast so you ALWAYS see what was inside!
  const applyLoot = (spec, x, z) => {
    const items = [], g = guest();
    for (const k of Object.keys(spec.res || {})) {
      if (!g) EC().pay({ [k]: spec.res[k] }, 1);
      items.push({ txt: `+${spec.res[k]} ${RES[k].name}`, col: RES[k].color });
    }
    if (spec.item) {
      const d = UP().CRAFTS.find((c) => c.id === spec.item);
      if (d && (g || UP().grant(spec.item))) items.push({ txt: `${d.icon} ${d.name}`, col: d.color });
    }
    if (spec.xp) {
      if (!g) C().addXp(spec.xp);
      items.push({ txt: `💎 +${spec.xp} Team XP`, col: '#c9a6ff' });
    }
    if (spec.relic && !g) {
      const rel = C().grantRelicBoon?.(x, z);
      if (rel) items.push({ txt: `${rel.ico} ${rel.name}`, col: '#ffd34d' });
    }
    // Stagger rising 3D text popups cleanly so every item is distinct & readable
    const gy0 = gY(tileAt(x, z), x, z);
    items.forEach((it, idx) => {
      setTimeout(() => popText(V(x, gy0 + 1.8 + idx * 0.55, z), it.txt, { color: it.col, size: 0.52 }), idx * 210);
    });
    if (items.length) {
      const summary = items.map((it) => `<span style="color:${it.col}">${it.txt}</span>`).join(' · ');
      toast(`<b>🎁 CHEST LOOT:</b> ${summary}`, '#ffd34d');
    }
    emit('loot', { spec, x, z });
  };
  const burst = (x, z, color = 0xffd34d) => {
    const y = gY(tileAt(x, z), x, z); sfx.chime?.(); ring(V(x, y + 0.1, z), { r: 2.2, color, life: 0.5, mult: 3 });
    sparks(V(x, y + 0.9, z), { n: 28, speed: 6, color, mult: 6, life: 0.9, grav: 8, dir: V(0, 1, 0), cone: 0.9 }); flash(V(x, y + 1, z), { color, k: 4, life: 0.2, dist: 5 });
  };

  // ------------------------------------------------------------ chests (map chests and dropped crates)
  // The same open as the boss chest in the lab: squash, snap, lid slams back, light pours out. Returns a function that puts the chest back as it was.
  const fanPool = [];
  const getFan = () => { let f = fanPool.find((q) => !q.busy); if (!f) { f = lightFan(things, { color: 0xffd070, n: 7, r: 0.5, h: 3.6, tilt: 0.45, gain: 0.6 }); fanPool.push(f); } f.busy = true; return f; };
  const playOpen = (o, x, z, extras = []) => {
    const lid = node(o, 'chest_large_lid') || node(o, 'chest_lid'), base = o.scale.clone(), rot = o.rotation.clone(), y0 = o.position.y, s = base.x / 1.2;
    const sq = new Spring(600, 10), ls = new Spring(420, 14), fan = getFan(); let t = 0, popped = false;
    o.rotation.x = o.rotation.z = 0; sq.to = 0.2;
    fan.g.position.set(x, y0 + 0.9 * s, z); fan.g.scale.setScalar(0.85);
    fxs.push({
      update(dt) {
        t += dt;
        if (!popped && t >= 0.2) {
          popped = true; sq.k = 260; sq.to = 0; sq.x = 0.2; sq.v = -14; ls.to = -2.0; ls.k = 520; (sfx.chest || sfx.thud)?.({ x, z }); setTimeout(() => sfx.coin?.({ x, z, val: 24 }), 320);
          const mouth = V(x, y0 + 0.9 * s, z); for (const e of extras) e.visible = false;
          flash(mouth, { color: 0xffe0a0, k: 10, life: 0.4, dist: 6 }); shake(0.25);
          sparks(mouth, { n: 34, speed: 4, color: 0xffd27a, mult: 6, grav: -1.5, life: 1.5, bounce: 0 });
          for (let i = 0; i < 14; i++) setTimeout(() => star(mouth.clone().add(V(rand(-0.3, 0.3), rand(0, 0.3), rand(-0.2, 0.2))), { size: rand(0.18, 0.4), color: 0xffe08a, v: V(rand(-0.3, 0.3), rand(0.8, 1.8), rand(-0.3, 0.3)), life: rand(0.6, 1.2) }), i * 50);
        }
        const q = sq.step(dt), shrink = t > 2.6 ? Math.max(0.05, 1 - (t - 2.6) / 0.8) : 1; o.scale.set(base.x * (1 + q * 0.5) * shrink, base.y * (1 - q) * shrink, base.z * (1 + q * 0.5) * shrink); if (lid) lid.rotation.x = ls.step(dt);
        fan.k = popped ? Math.min(1, (t - 0.2) * 1.3) * (t > 2.6 ? Math.max(0, 1 - (t - 2.6) / 0.8) : 1) : 0;
        if (t > 3.4) { o.visible = false; fan.k = 0; fan.busy = false; return false; }
        return true;
      },
    });
    return () => { o.scale.copy(base); o.rotation.copy(rot); o.position.y = y0; if (lid) lid.rotation.x = 0; fan.k = 0; fan.busy = false; };
  };
  const openChest = (c, spec, opener = null) => {
    if (c.opened) return; c.opened = true;
    const isBoss = c.tier === 'boss';
    spec ||= isBoss ? { res: { gold: 8, silver: 8 }, xp: 80 } : roll(c.tier || 'chest');
    bus.tell('chest', { x: c.x, z: c.z, spec }, true, 'chest:' + Math.round(c.x * 10) + ',' + Math.round(c.z * 10));
    if (c.ent) { const e = c.ent, st = e.stat || [], back = st[0] ? playOpen(st[0], c.x, c.z, st.slice(1)) : null; e.opened = true; e.stat = null; undone.push(() => { back?.(); e.opened = false; e.chestRef = null; e.stat = st; }); }
    if (c.drop) {
      if (c.col) { c.col.k = 0; things.remove(c.col.g); }
      playOpen(c.o, c.x, c.z);
    }
    applyLoot(spec, c.x, c.z); C().run.hunt.chests++; emit('chest', { x: c.x, z: c.z, spec });
    if (isBoss) startExtraction(c.x, c.z, opener);
  };
  const spawnDrop = async (x, z, tier) => {
    bus.tell('drop', { x, z, tier }, true, 'drop:' + Math.round(x * 10) + ',' + Math.round(z * 10));
    const isBoss = tier === 'boss';
    const o = await inst('chest_large.gltf'); patchObj(o); o.scale.setScalar(isBoss ? 0.62 : 0.3); const y = gY(tileAt(x, z), x, z);
    o.position.set(x, y + (isBoss ? 14 : 9), z); things.add(o);
    let col = null;
    if (isBoss) { col = lightColumn(things, { color: 0xffd27a, r: 0.9, h: 24, gain: 0.9 }); col.g.position.set(x, y, z); col.k = 1; }
    drops.push({ x, z, tier, o, y, vy: 0, fell: true, opened: false, drop: true, col });
    sfx.ping?.(isBoss ? 1.4 : 1);
    toast(isBoss ? '<b style="color:#ffd34d">LEGENDARY CHEST DROPPED!</b> · Open it to claim the XP and the Core!' : `<b>${tier === 'mini' ? 'Mini-boss' : 'Camp'} loot</b> dropped · press F to open it`, '#ffd34d');
  };
  // ---- Lab-accurate Extraction Finale (fx-boss.js):
  //  1) Core floats up from Boss Legendary Chest -> carrier brings it to Extract Point (large 6.5u glowing zone).
  //  2) 1-minute (60s) Charge = hardest all-out mob push in the game; ground pebbles shiver & hover, sky beam intensifies.
  //  3) At 0:00: Beam-Up lifts EVERYTHING in & around the zone; after ~1s ONLY heroes inside the zone accelerate into the sky,
  //     while mobs & lifted rubble drop back to earth one-by-one!
  //  4) Any heroes left outside enter the Timed Death March (escalating mob count, HP, and damage every round survived!).
  const makePoolTex = (() => {
    let t = null;
    return () => {
      if (t) return t;
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
      const gr = g.createRadialGradient(128, 128, 12, 128, 128, 126);
      gr.addColorStop(0, 'rgba(191,230,255,.52)');
      gr.addColorStop(0.65, 'rgba(140,210,255,.22)');
      gr.addColorStop(0.92, 'rgba(191,230,255,.58)');
      gr.addColorStop(0.97, 'rgba(220,245,255,.82)');
      gr.addColorStop(1, 'rgba(191,230,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
      t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
  })();
  const makeCoreObj = () => {
    const grp = new THREE.Group();
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 1), new THREE.MeshBasicMaterial({ color: 0xbfe9ff, toneMapped: false }));
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.045, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffe27a, toneMapped: false }));
    halo.rotation.x = Math.PI / 2.3;
    grp.add(gem, halo);
    grp.userData.halo = halo;
    return grp;
  };
  const clearCore = () => {
    const cr = S.core; if (!cr) return;
    if (cr.orb) { things.remove(cr.orb); cr.orb.traverse((m) => { m.geometry?.dispose?.(); m.material?.dispose?.(); }); }
    if (cr.beam) cr.beam.dispose?.();
    if (cr.pool) { things.remove(cr.pool); cr.pool.geometry?.dispose?.(); cr.pool.material?.dispose?.(); }
    extHud.classList.remove('on');
    S.core = null;
  };
  const startExtraction = (x, z, opener, chargeDur = EXTRACT_CHARGE) => {
    clearCore();
    const y = gY(tileAt(x, z), x, z);
    const orb = makeCoreObj();
    orb.position.set(x, y + 1.4, z); things.add(orb);
    const p = EC()?.post?.t || { x: 0, z: 0, y: gY(tileAt(0, 0), 0, 0) };
    const beam = lightColumn(things, { color: 0xbfe6ff, r: EXTRACT_R * 0.34, h: 36, gain: 0.28 });
    beam.g.position.set(p.x, p.y || 0, p.z); beam.k = 0.55;
    const pool = new THREE.Mesh(
      new THREE.PlaneGeometry(EXTRACT_R * 2.08, EXTRACT_R * 2.08).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: makePoolTex(), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    );
    pool.position.set(p.x, (p.y || 0) + 0.08, p.z);
    pool.renderOrder = 3;
    things.add(pool);
    S.core = {
      x, z, orb, beam, pool, carrier: opener || null, zone: p, r: EXTRACT_R,
      charging: false, charge: 0, chargeDur, tremT: 0, beaming: false, done: false,
    };
    toast('<b style="color:#9fd8ff">EXTRACT CORE CLAIMED!</b> · Carry the Core to the Extraction Zone to begin the 1-minute charge!', '#9fd8ff');
    sfx.chime?.(); sfx.rise?.();
  };
  const beginBeamUp = (cr) => {
    if (cr.beaming || cr.done) return;
    cr.beaming = true; cr.charging = false;
    extHud.classList.remove('on');
    const c = C(), zp = cr.zone, zy = zp.y || 0, zx = zp.x, zz = zp.z;
    c?.setExtraction?.(null);
    // from here on the Command Post no longer decides the run: only the last left-behind hero falling does
    c?.coreBeamed?.();
    (sfx.launch || sfx.rise)?.({ x: zx, z: zz }); shake(0.55);

    // 1. Pull EVERYTHING around the zone up: mobs + 28 lifted stones/rubble that lose grip & crash back down one by one!
    c?.liftMobsIn?.(zx, zz, cr.r + 3.5);
    // the zone's buildings rupture during the ascent: heroes go up, everything else is torn apart and falls
    cx.build?.()?.zoneRupture?.(zx, zz, cr.r, 2.9);
    const stones = [];
    const sGeo = new THREE.DodecahedronGeometry(0.28, 0);
    const sMat = new THREE.MeshStandardMaterial({ color: 0x7c7468, roughness: 0.9, flatShading: true });
    for (let i = 0; i < 26; i++) {
      const a = rand(0, 6.283), rr = Math.sqrt(Math.random()) * (cr.r + 2.2);
      const sx = zx + Math.cos(a) * rr, sz = zz + Math.sin(a) * rr, sy0 = gY(tileAt(sx, sz), sx, sz);
      const m = new THREE.Mesh(sGeo, sMat);
      m.position.set(sx, sy0 + 0.15, sz); m.scale.setScalar(rand(0.55, 1.45));
      things.add(m);
      stones.push({ m, x: sx, z: sz, y0: sy0, y: 0.15, vy: rand(2.8, 5.2), fa: 0.85 + rand(0, 1.05), spin: V(rand(-4, 4), rand(-4, 4), rand(-4, 4)), done: false });
    }
    let stA = 0;
    spawn({
      update(dt) {
        stA += dt; let alive = 0;
        for (const s of stones) {
          if (s.done) continue;
          alive++;
          if (stA < s.fa) { s.y += s.vy * dt; s.vy *= Math.max(0.2, 1 - dt * 0.55); }
          else { s.vy -= 22 * dt; s.y += s.vy * dt; }
          s.m.position.set(s.x, s.y0 + Math.max(0.08, s.y), s.z);
          s.m.rotation.x += s.spin.x * dt; s.m.rotation.y += s.spin.y * dt; s.m.rotation.z += s.spin.z * dt;
          if (stA >= s.fa && s.y <= 0.12) {
            s.done = true; things.remove(s.m);
            puff(V(s.x, s.y0 + 0.18, s.z), { size: 0.7, grow: 1.8, life: 0.9, color: 0x8a7a60, a0: 0.35 });
            if (Math.random() < 0.35) sfx.thud?.();
          }
        }
        if (!alive || stA > 5) { for (const s of stones) things.remove(s.m); sGeo.dispose(); sMat.dispose(); return false; }
        return true;
      },
    });

    // 2. Determine which living heroes are INSIDE the large marked Extraction Zone vs left behind!
    // Rule: if all living human players are already inside the Extraction Zone (or extracted), AI bots ALWAYS extract alongside them!
    const ps = c?.players || [];
    const livingHumans = ps.filter((P) => !P.ai && !P.extracted && !P.H.dead);
    const allHumansExtracting = livingHumans.every((P) => {
      const pe = P.host ? getLeader() : P.ent;
      return pe && Math.hypot(pe.x - zx, pe.z - zz) <= cr.r;
    });
    const inZone = [], stranded = [];
    let botSnapIdx = 0;
    for (const P of ps) {
      if (P.extracted) continue;
      if (P.H.dead) { continue; }
      const pe = P.host ? getLeader() : P.ent;
      const inside = pe && Math.hypot(pe.x - zx, pe.z - zz) <= cr.r;
      if (pe && (inside || (P.ai && allHumansExtracting))) {
        if (!inside) {
          const a = (botSnapIdx++ * 1.65) + 0.6, rr = Math.min(cr.r * 0.55, 2.8);
          pe.x = zx + Math.cos(a) * rr; pe.z = zz + Math.sin(a) * rr;
          const by = gY(tileAt(pe.x, pe.z), pe.x, pe.z);
          pe.c.wrap.position.set(pe.x, by, pe.z);
          ring(V(pe.x, by + 0.14, pe.z), { r: 1.8, color: 0x9fd8ff, life: 0.45, mult: 3 });
        }
        P.lifting = true;
        pe.c.play('Jump_Idle', { fade: 0.1 });
        inZone.push({ P, pe, x0: pe.x, y0: pe.c.wrap.position.y, z0: pe.z });
      } else {
        stranded.push(P);
      }
    }

    // 3. Skyward sparks & 2.9s Lab beam-up acceleration ONLY for heroes inside the zone!
    const zs = blob(V(zx, zy, zz), cr.r);
    let t = 0; const DUR = 2.9;
    spawn({
      update(dt) {
        t += dt; const k = clamp(t / DUR);
        const lift = Math.pow(k, 2.2) * 28;
        cr.beam.k = 0.85 + k * 0.55;
        if (Math.random() < dt * 32) {
          const p = zs(); p.y = zy + 0.2;
          sparks(p, { n: 2, speed: 6, dir: V(0, 1, 0), cone: 0.25, color: 0xd6efff, mult: 5, life: 1.2, grav: -3, size: 0.6 });
          puff(p, { size: 0.85, grow: 1.9, life: 1.4, color: 0x9a8e78, rise: 2.2, drift: 0.9, a0: 0.35 });
        }
        for (const h of inZone) {
          h.pe.c.wrap.position.set(h.x0, h.y0 + lift, h.z0);
          h.pe.c.wrap.scale.set(1 - k * 0.2, 1 + k * 0.5, 1 - k * 0.2);
          if (Math.random() < 0.5) sparks(V(h.x0, h.y0 + lift + 0.4, h.z0), { n: 1, speed: 1.2, dir: V(0, -1, 0), cone: 0.9, color: 0xd6efff, mult: 5, life: 0.8, grav: 0, size: 0.6 });
        }
        if (cr.orb) cr.orb.position.set(zx, zy + 2.2 + lift * 1.05, zz);
        if (t < DUR) return true;

        // Lift-off complete! Extracted heroes vanish safely; fade column; decide Full Victory vs Death March!
        const extractedNames = [];
        for (const h of inZone) {
          h.P.lifting = false; h.P.extracted = true;
          h.pe.c.wrap.scale.setScalar(1);
          h.pe.c.wrap.visible = false;
          extractedNames.push(h.pe.disp || h.P.H.name || 'Hero');
        }
        if (cr.orb) cr.orb.visible = false;
        flash(V(zx, zy + 8, zz), { color: 0xd6efff, k: 18, life: 0.45, dist: 16 });
        sfx.fanfare?.();
        let fk = 0;
        spawn({ update(d2) { fk += d2 / 1.5; if (cr.beam) cr.beam.k = 1.4 * Math.max(0, 1 - fk); if (cr.pool) cr.pool.material.opacity = 0.85 * Math.max(0, 1 - fk); if (fk >= 1) { clearCore(); return false; } return true; } });
        cr.done = true;

        const stillLeft = ps.filter((P) => !P.extracted && !P.H.dead);
        if (!stillLeft.length) {
          c?.victory?.(extractedNames.length ? `All ${extractedNames.length} heroes beamed to safety with the Boss Core!` : 'Extraction beam fired!');
        } else {
          c?.startDeathMarch?.(extractedNames);
          // If the local player just extracted while other players remain in Death March, immediately switch to Free-Roam Spectator Mode!
          if (c?.extracted) c?.onLocalExtracted?.();
        }
        return false;
      },
    });
  };
  // finds a chest by where it lies, whether or not this player has discovered it yet
  const chestAt = (x, z) => {
    for (const e of getEnts()) if (e.kind === 'chest' && !e.opened && Math.hypot(e.t.x - x, e.t.z - z) < 0.8) return e.chestRef ||= { x: e.t.x, z: e.t.z, ent: e, tier: 'chest' };
    return drops.find((d) => !d.opened && Math.hypot(d.x - x, d.z - z) < 0.8) || null;
  };
  bus.on('ask:chest', (d) => { const c = chestAt(d.x, d.z); if (c && !c.fell) openChest(c); });
  bus.on('chest', (d) => { const c = chestAt(d.x, d.z); if (c) openChest(c, d.spec); });
  bus.on('drop', (d) => { if (!drops.some((q) => Math.hypot(q.x - d.x, q.z - d.z) < 0.8)) spawnDrop(d.x, d.z, d.tier); });
  const chestsNow = () => {
    const out = []; for (const e of getEnts()) if (e.kind === 'chest' && !e.opened && known(e)) out.push(e.chestRef ||= { x: e.t.x, z: e.t.z, ent: e, tier: 'chest' });
    for (const d of drops) if (!d.opened && !d.fell) out.push(d); return out;
  };

  // ------------------------------------------------------------ sealing portals
  const sealPortal = (e, src, loot) => {
    if (e.closed) return;
    if (guest() && src !== 'ev') return;
    e.closed = true; if (!guest()) C().run.hunt.portals++; loot ||= { res: { gold: 3, silver: 4, iron: 4 }, xp: 40 };
    bus.tell('seal', { q: e.t.q, r: e.t.r, loot }, true, 'seal:' + e.t.q + ',' + e.t.r);
    const p = e.t, y = gY(p, p.x, p.z); (sfx.seal || sfx.boom)?.({ x: p.x, z: p.z }); flash(V(p.x, y + 1.5, p.z), { color: 0xc080ff, k: 8, life: 0.35, dist: 8 });
    debris(V(p.x, y + 1, p.z), { n: 20, speed: 4, size: 0.14, colors: [0x6a5a8a, 0x3a2a5a] });
    for (let k = 0; k < 5; k++) puff(V(p.x + rand(-1, 1), y + rand(0.2, 1.6), p.z + rand(-1, 1)), { size: 1.2, grow: 2.2, life: 1.4, color: 0x4a3a6a, rise: 0.8, a0: 0.5 });
    const gate = e.gate, g0 = { y: gate.position.y, sy: gate.scale.y, stat: e.stat };
    undone.push(() => { e.closed = false; gate.visible = true; gate.position.y = g0.y; gate.scale.y = g0.sy; gate.rotation.z = 0; gate.traverse((m) => { if (m.material?.uniforms) m.visible = true; }); e.stat = g0.stat; });
    gate.traverse((m) => { if (m.material?.uniforms) m.visible = false; });
    let t = 0; const sy = gate.scale.y; fxs.push({ update(dt) { t += dt; gate.position.y -= dt * 0.9 * Math.min(1, t * 2); gate.rotation.z = Math.sin(t * 8) * 0.04 * Math.exp(-t * 2); gate.scale.y = Math.max(0.05, sy * (1 - t * 0.7)); if (t > 1.4) { gate.visible = false; e.stat = null; return false; } return true; } });
    const left = getEnts().filter((q) => q.kind === 'portal' && !q.closed).length;
    toast(`<b style="color:#c9a6ff">PORTAL SEALED</b> · ${left ? `${left} still open` : 'the last one is shut'}`, '#c070ff');
    applyLoot(loot, p.x, p.z);
    if (!left) toast('<b>All portals sealed</b> · nothing new will come through. Find the boss in its lair.', '#ffd34d');
    emit('seal', { x: p.x, z: p.z });
  };
  const channels = new Map(), hand = V();
  const bySeat = (n) => C()?.players.find((p) => (p.nid ?? 0) === n);
  const bodyOf = (p) => p?.host ? getLeader() : p?.ent;
  const portalAt = (d) => getEnts().find((e) => e.kind === 'portal' && !e.closed && e.t.q === d.q && e.t.r === d.r);
  const showChannel = (d) => {
    const P = bySeat(d.n), body = bodyOf(P);
    if (d.reason) {
      channels.delete(d.n);
      if (body?.was === 'channel') body.was = null;
      if (d.n === bus.my) {
        S.seal = null; castBar.hidden = true;
        if (d.reason !== 'complete') toast(d.reason === 'unavailable' ? 'Cannot channel here · move closer or defend the active sealer' : 'Portal channel interrupted', '#ffab92');
      }
      return;
    }
    const e = portalAt(d); if (!e || !body) return;
    const s = { ...startChannel(body.x, body.z), e, fxIn: 0 };
    channels.set(d.n, s);
    if (d.n === bus.my) { S.seal = s; meter.value = 0; timeLeft.textContent = `${SEAL_SECONDS}s`; castBar.hidden = false; sfx.ping?.(1); }
  };
  const announce = (d) => { showChannel(d); bus.tell('channel', d, false); };
  bus.on('channel', showChannel);
  bus.on('ask:seal', (d, n) => {
    if (channels.has(n)) return;
    const P = bySeat(n), body = bodyOf(P), e = portalAt(d);
    const ok = C()?.on && !C().run.over && P && !P.ai && !P.H.dead && !P.extracted && e && body && Math.hypot(body.x - e.t.x, body.z - e.t.z) <= SEAL_REACH && ![...channels.values()].some((s) => s.e === e);
    announce(ok ? { n, q: d.q, r: d.r } : { n, reason: 'unavailable' });
  });
  bus.on('ask:cancelSeal', (_, n) => { if (channels.has(n)) announce({ n, reason: 'interrupted' }); });
  bus.on('seal', (d) => { const e = getEnts().find((q) => q.kind === 'portal' && !q.closed && q.t.q === d.q && q.t.r === d.r); if (e) sealPortal(e, 'ev', d.loot); });

  // ------------------------------------------------------------ what the hero can do right now
  const targetNow = () => {
    const l = getLeader(); let best = null, bd = SEAL_REACH;
    for (const e of getEnts()) { if (e.kind !== 'portal' || e.closed || !known(e)) continue; const d = Math.hypot(e.t.x - l.x, e.t.z - l.z); if (d < bd) { bd = d; best = { type: 'portal', e, x: e.t.x, z: e.t.z }; } }
    for (const c of chestsNow()) { const d = Math.hypot(c.x - l.x, c.z - l.z); if (d < Math.min(bd, CHEST_REACH)) { bd = d; best = { type: 'chest', c, x: c.x, z: c.z }; } }
    return best;
  };
  const channelArt = (s, body, dt) => {
    if (!body?.c.wrap.visible) return;
    if (body.was !== 'channel') { body.c.play('Ranged_Magic_Spellcasting_Long'); body.was = 'channel'; }
    const p = s.e.t, k = Math.min(1, s.t / SEAL_SECONDS);
    body.ry = Math.atan2(p.x - body.x, p.z - body.z);
    s.e.sealPing = performance.now() / 1000;
    if (s !== S.seal) paintSealBar(s, body.disp || body.name || 'Sealing');
    if ((s.fxIn = (s.fxIn || 0) - dt) > 0) return;
    s.fxIn = 0.065;
    const y = gY(p, p.x, p.z) + 1.5, bone = handBone(body.c, Math.random() < 0.5 ? 'l' : 'r');
    if (bone) bone.getWorldPosition(hand); else hand.set(body.x, body.c.wrap.position.y + 0.8, body.z);
    for (let i = 0; i < 3; i++) {
      const life = rand(0.32, 0.52), u = rand(0, 0.8), curl = Math.sin(Math.PI * u) * Math.sin(s.t * 6 + u * 9) * 0.18;
      const x = hand.x + (p.x - hand.x) * u + curl, z = hand.z + (p.z - hand.z) * u - curl, h = hand.y + (y - hand.y) * u + rand(0, 0.14);
      gpuFx.emitGlow(x, h, z, (p.x-x)/life, (y-h)/life + 0.45, (p.z-z)/life, life, rand(0.06, 0.14), i ? 0xb278ff : 0xffdfd4, 1.8 + k, 1.6, 0, -0.5);
    }
    gpuFx.emitMatte(p.x + rand(-0.45, 0.45), y - 0.7, p.z + rand(-0.45, 0.45), rand(-0.4, 0.4), rand(0.5, 1.5), rand(-0.4, 0.4), 0.85, 0.25 + 0.17*k, 0x754c87, -0.4, 1.3, 1.4, 0.45);
  };
  const act = () => {
    if (!live() || C()?.extracted || S.seal) return false; const t = targetNow(); if (!t) return false;
    if (EC().carrying()) { toast('<b>Your hands are full</b> · deliver or drop your load (G) first', '#ffb83a'); return true; }
    if (t.type === 'chest') { if (guest()) { bus.ask('chest', { x: t.c.x, z: t.c.z }); sfx.ping?.(1); } else openChest(t.c); return true; }
    cx.cancelWalk();
    bus.ask('seal', { q: t.e.t.q, r: t.e.t.r });
    return true;
  };
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyF' || e.repeat || !active() || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (act()) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // Keep watchtower: reaching Tier 2 reveals the nearest silver and gold in the mid ring (one of each is guaranteed there by world-gen),
  // so the Tier 3 Citadel never hinges on a lucky scouting trip to the rim. Same rule for humans, co-op bots and the all-bot commander.
  // the fog must really clear (the HUD and the minimap read the fog map, not e.found), so go through combat's fog control
  const revealAt = (x, z, r) => (cx.revealFog || C()?.revealFog)?.(x, z, r, 1);
  let towerSeen = 0;
  const keepWatchtower = () => {
    const c = C(), lvl = cx.build?.()?.level || 1;
    if (!c?.on) { towerSeen = 0; return; }
    if (lvl < 2 || towerSeen >= 2) { if (lvl < 2) towerSeen = 0; return; }
    towerSeen = 2;
    const post = EC()?.post?.t; if (!post) return;
    const lo = MID_RING[0](MAP_R) - 2, hi = MID_RING[1](MAP_R) + 2, spotted = [];
    for (const kind of ['silver', 'gold']) {
      const e = getEnts().filter((q) => q.kind === 'node' && q.node?.kind === kind && q.node.amount > 0).map((q) => ({ q, h: hexDist(0, 0, q.t.q, q.t.r) }))
        .filter((o) => o.h >= lo && o.h <= hi).sort((a, b) => Math.hypot(a.q.t.x - post.x, a.q.t.z - post.z) - Math.hypot(b.q.t.x - post.x, b.q.t.z - post.z))[0]?.q;
      if (!e) continue;
      revealAt(e.t.x, e.t.z, 7); e.found = true;
      spotted.push(`${RES[kind].name} (${compass(e.t.x - post.x, e.t.z - post.z)})`);
    }
    if (spotted.length) toast(`<b style="color:#d8dde6">🗼 KEEP WATCHTOWER</b> · spotted ${spotted.join(' and ')} in the mid ring — the Citadel's metals`, '#d8dde6');
  };
  // Command Post scouts: the moment the post is built, the nearest copper and iron are revealed (the Keep's metals), so a solo player
  // never stalls at T1 hunting for copper in the fog. Same mechanism and toast style as the Keep Watchtower.
  let cpScouted = false;
  const commandPostScouts = () => {
    const c = C(), post = EC()?.post;
    if (!c?.on || !post) { cpScouted = false; return; }
    if (cpScouted || !post.built) return;
    cpScouted = true;
    const spotted = [];
    for (const kind of ['copper', 'iron']) {
      const e = getEnts().filter((q) => q.kind === 'node' && q.node?.kind === kind && q.node.amount > 0)
        .sort((a, b) => Math.hypot(a.t.x - post.t.x, a.t.z - post.t.z) - Math.hypot(b.t.x - post.t.x, b.t.z - post.t.z))[0];
      if (!e) continue;
      revealAt(e.t.x, e.t.z, 6); e.found = true;
      spotted.push(`${RES[kind].name} (${compass(e.t.x - post.t.x, e.t.z - post.t.z)})`);
    }
    if (spotted.length) toast(`<b style="color:#ffcf8a">🔭 COMMAND POST SCOUTS</b> · spotted ${spotted.join(' and ')}`, '#ffcf8a');
  };
  onTick((dt) => {
    commandPostScouts();
    keepWatchtower();
    for (let i = fxs.length - 1; i >= 0; i--) if (!fxs[i].update(dt)) fxs.splice(i, 1);
    for (const d of drops) {
      if (!d.fell) continue;
      d.vy -= 26 * dt; d.o.position.y += d.vy * dt;
      if (d.o.position.y <= d.y) {
        d.o.position.y = d.y;
        if (d.vy < -4) { d.vy *= -0.32; shake(0.15); puff(V(d.x, d.y + 0.2, d.z), { size: 0.8, grow: 1.6, life: 0.6, color: 0xb0a080, rise: 0.3, a0: 0.4 }); debris(V(d.x, d.y + 0.3, d.z), { n: 6, speed: 3, size: 0.08 }); sfx.thud?.(); } else d.fell = false;
      }
    }
    // Extraction Core + 1-Minute All-Out Siege Charge + Lab Beam-Up update
    if (S.core && !S.core.done && !S.core.beaming) {
      const cr = S.core, c = C();
      const ps = c?.players || [];
      const zp = EC()?.post?.t || cr.zone;
      cr.zone = zp; const zy = zp.y || 0;
      cr.beam.g.position.set(zp.x, zy, zp.z);
      if (cr.pool) cr.pool.position.set(zp.x, zy + 0.08, zp.z);

      // Shimmering zone perimeter sparks so every player can read the exact 6.5u boundary!
      if (Math.random() < dt * (cr.charging ? 26 : 10)) {
        const a = rand(0, 6.283);
        sparks(V(zp.x + Math.cos(a) * cr.r, zy + 0.15, zp.z + Math.sin(a) * cr.r), { n: 1, speed: cr.charging ? 2.4 : 1.1, dir: V(0, 1, 0), cone: 0.2, color: 0xd6efff, mult: 5, life: 1.1, grav: -1.4, size: 0.55 });
      }

      if (!cr.charging) {
        if (cr.carrier && cr.carrier.H?.dead) { cr.carrier = null; toast('<b style="color:#ffb83a">CORE DROPPED!</b> · Pick it up and carry it to the Extraction Zone!', '#ffb83a'); }
        if (!cr.carrier) {
          for (const P of ps) {
            if (P.extracted || P.H.dead) continue;
            const pe = P.host ? getLeader() : P.ent;
            if (pe && Math.hypot(pe.x - cr.x, pe.z - cr.z) < 2.2) { cr.carrier = P; sfx.chime?.(); popText(V(pe.x, gY(tileAt(pe.x, pe.z), pe.x, pe.z) + 2.3, pe.z), 'CARRYING CORE', { color: '#8fdcff', size: 0.45 }); break; }
          }
        }
        if (cr.carrier) {
          const pe = cr.carrier.host ? getLeader() : cr.carrier.ent;
          if (pe) { cr.x = pe.x; cr.z = pe.z; }
        }
        const cy = gY(tileAt(cr.x, cr.z), cr.x, cr.z);
        cr.orb.position.set(cr.x, cy + (cr.carrier ? 2.3 : 1.1) + Math.sin(performance.now() * 0.005) * 0.12, cr.z);
        cr.orb.rotation.y += dt * 3.0;
        if (cr.orb.userData.halo) cr.orb.userData.halo.rotation.z += dt * 4;
        if (Math.random() < dt * 12) sparks(cr.orb.position, { n: 1, speed: 1.2, dir: V(0, -1, 0), cone: 0.8, color: 0x9fe0ff, mult: 5, life: 0.7, grav: 0.4, size: 0.5 });

        // Entering the Extraction Zone locks in the Core and begins the 1-minute all-out Siege Charge!
        if (cr.carrier && Math.hypot(cr.x - zp.x, cr.z - zp.z) <= cr.r - 0.5) {
          cr.charging = true; cr.charge = 0; cr.carrier = null;
          cr.x = zp.x; cr.z = zp.z;
          c?.setExtraction?.({ charging: true, left: cr.chargeDur, r: cr.r, zone: zp });
          const zs = blob(V(zp.x, zy, zp.z), cr.r);
          tremble(things, zs, { n: 44, dur: Math.min(12, cr.chargeDur), rise: 1, lift: 2.2, spread: 1.4, big: 0.45 });
          cr.tremT = 11.5;
          sfx.rise?.();
        }
      } else {
        // Charging (0 -> 60s): Core hovers in center of beam, ground trembles, mobs pour from EVERY portal!
        cr.charge += dt;
        const left = Math.max(0, cr.chargeDur - cr.charge), p = clamp(cr.charge / cr.chargeDur);
        if (c?.run?.extract) c.run.extract.left = left;
        cr.orb.position.set(zp.x, zy + 2.2 + Math.sin(performance.now() * 0.006) * 0.18 + p * 1.4, zp.z);
        cr.orb.rotation.y += dt * (3 + 7 * p);
        if (cr.orb.userData.halo) cr.orb.userData.halo.rotation.z += dt * (4 + 10 * p);
        cr.beam.k = 0.55 + p * 0.65;
        // the last twelve seconds: buildings inside the zone start to shake (they keep firing) and the ground heaves harder
        if (left <= 12) cx.build?.()?.zoneQuake?.(zp.x, zp.z, cr.r, 0.25 + 0.75 * (1 - left / 12));
        if ((cr.tremT -= dt) <= 0 && left > 1) {
          cr.tremT = 11.5;
          const zs = blob(V(zp.x, zy, zp.z), cr.r);
          tremble(things, zs, { n: 44, dur: Math.min(12, left + 1), rise: 1, lift: 2.2 + 1.8 * p, spread: 1.5, big: 0.45 });
        }
        if (Math.random() < dt * (8 + 44 * p * p)) {
          const zs = blob(V(zp.x, zy, zp.z), cr.r)(); zs.y = zy + 0.15;
          sparks(zs, { n: 1, speed: 1.4 + 3 * p, dir: V(0, 1, 0), cone: 0.3, color: 0xd6efff, mult: 5, life: 1.3, grav: -1.2 - 2 * p, size: 0.55 });
        }
        if (Math.random() < dt * (3 + 12 * p)) {
          const zs = blob(V(zp.x, zy, zp.z), cr.r)(); zs.y = zy + 0.15;
          puff(zs, { size: 0.75, grow: 1.6, life: 1.3, color: 0x9a8e78, rise: 0.6 + 1.5 * p, drift: 0.8, a0: 0.28 });
        }
        // Update lab radial countdown HUD
        const aliveList = ps.filter((P) => !P.extracted && !P.H.dead);
        const inCount = aliveList.filter((P) => { const pe = P.host ? getLeader() : P.ent; return pe && Math.hypot(pe.x - zp.x, pe.z - zp.z) <= cr.r; }).length;
        extHud.classList.add('on');
        extHud.querySelector('.rg').style.setProperty('--deg', `${(p * 360).toFixed(1)}deg`);
        extHud.querySelector('.rg b').textContent = String(Math.ceil(left));
        extHud.querySelector('.tx span').textContent = left <= 10 ? 'BEAM-UP IMMINENT · GET IN THE LIGHT!' : 'EXTRACTION CHARGING · HOLD THE ZONE';
        extHud.querySelector('.tx small').textContent = `${inCount} / ${aliveList.length} heroes inside zone · only heroes inside extract!`;
        if (cr.charge >= cr.chargeDur) beginBeamUp(cr);
      }
    } else {
      extHud.classList.remove('on');
    }
    for (const ch of sealChips.values()) {
      if (ch.show && (ch.ttl -= dt) <= 0) ch.show = false;
    }
    for (const [n, s] of channels) {
      const P = bySeat(n), body = bodyOf(P);
      if (!guest() || n === bus.my) {
        if (!P || P.ai || P.H.dead || P.extracted || !C().on || C().run.over || s.e.closed || brokeChannel(s, body.x, body.z)) {
          hideSealFor(s.e);
          if (guest()) { bus.ask('cancelSeal', {}); channels.delete(n); S.seal = null; castBar.hidden = true; if (body?.was === 'channel') body.was = null; }
          else announce({ n, reason: 'interrupted' });
          continue;
        }
      }
      if (guest()) s.t = Math.min(SEAL_SECONDS, s.t + dt);
      else if (advanceChannel(s, dt, C().teamSize(), (type) => C().spawnPortalGuard(s.e, type))) {
        hideSealFor(s.e);
        announce({ n, reason: 'complete' }); sealPortal(s.e); continue;
      }
      channelArt(s, body, dt);
      if (n !== bus.my) paintSealBar(s, body?.disp || body?.name || P?.name || 'Sealing');
      if (n === bus.my) { meter.value = s.t; timeLeft.textContent = `${Math.ceil(SEAL_SECONDS - s.t)}s`; }
    }
    if (!live()) { ctxShow = false; return; }
    const t = targetNow();
    ctxShow = !!t && !S.seal;
    if (ctxShow) {
      ctxPos.set(t.x, gY(tileAt(t.x, t.z), t.x, t.z) + (t.type === 'portal' ? 4.2 : 1.9), t.z);
      const k = t.type;
      if (k !== ctxKey) {
        ctxKey = k;
        ctxEl.classList.remove('no');
        ctxEl.innerHTML = t.type === 'chest'
          ? '<b>🎁 F · Open Treasure Chest</b>'
          : `<b>F · Channel portal · ${SEAL_SECONDS}s</b><small>Stand still. Allies defend against continuous reinforcements.</small>`;
      }
    }
  });

  // ------------------------------------------------------------ rewards for clearing lairs
  const undone = []; let gen = 0; // portals and chests changed this run, so a new run on the same map puts them back
  const reset = () => {
    gen++; clearCore(); channels.clear(); castBar.hidden = true;
    for (const ch of sealChips.values()) { ch.show = false; ch.key = ''; ch.ttl = 0; }
    for (const d of drops) { if (d.col) d.col.dispose?.(); things.remove(d.o); } drops.length = 0; fxs.length = 0; S.seal = null; ctxShow = false; ctxKey = '';
    for (const u of undone) u(); undone.length = 0;
  };
  bus.on('bossfx', (d) => { const y = gY(tileAt(d.x, d.z), d.x, d.z); explosion(V(d.x, y + 2, d.z), 2.4, { color: 0xffb040 }); shake(1); sfx.boom?.(1); });
  C()?.onWorld?.((type, d) => {
    if (type === 'reset') reset();
    else if (type === 'lair') {
      const rn = C()?.run;
      if (d.kind === 'mini' && rn?.milestones && !rn.milestones.firstMini) rn.milestones.firstMini = Math.round(rn.t);
      if (d.kind === 'boss' && rn?.milestones && !rn.milestones.bossDead) rn.milestones.bossDead = Math.round(rn.t);
      if (d.kind === 'camp' || d.kind === 'mini') spawnDrop(d.x, d.z, d.kind);
      else if (d.kind === 'boss') {
        const y = gY(tileAt(d.x, d.z), d.x, d.z); explosion(V(d.x, y + 2, d.z), 2.4, { color: 0xffb040 }); shake(1); sfx.boom?.(1);
        emit('boss', { x: d.x, z: d.z }); bus.tell('bossfx', { x: d.x, z: d.z }, false);
        spawnDrop(d.x, d.z, 'boss');
      }
    }
  });

  // Dev helper: trigger Extraction Siege & Beam-Up immediately (optionally leaving N heroes outside to test Death March!)
  const testExtract = (chargeSec = 6, leaveOutside = 0) => {
    const c = C(), p = EC()?.post?.t || { x: 0, z: 0, y: gY(tileAt(0, 0), 0, 0) };
    if (!c?.on) return { error: 'run not active' };
    const ps = c.players.filter((P) => !P.extracted && !P.H.dead);
    ps.forEach((P, i) => {
      const pe = P.host ? getLeader() : P.ent; if (!pe) return;
      const a = (i / Math.max(1, ps.length)) * 6.283;
      const rr = i < leaveOutside ? EXTRACT_R + 6.5 : 2.6;
      pe.x = p.x + Math.cos(a) * rr; pe.z = p.z + Math.sin(a) * rr;
      pe.c.wrap.position.set(pe.x, gY(tileAt(pe.x, pe.z), pe.x, pe.z), pe.z);
    });
    startExtraction(p.x, p.z, ps[ps.length - 1] || null, chargeSec);
    return { zone: [p.x, p.z], r: EXTRACT_R, chargeSec, leaveOutside, heroes: ps.length };
  };
  window.__testExtract = testExtract;
  return { roll, applyLoot, openChest, sealPortal, spawnDrop, act, target: targetNow, sealingPortal: () => S.seal, channeling: (n) => channels.has(n ?? 0), channelArt, on: (f) => listeners.push(f), reset, drops: () => drops, chests: chestsNow, core: () => S.core, ents: getEnts, leader: getLeader, testExtract };
};
