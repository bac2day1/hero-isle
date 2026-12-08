// The hunt (roadmap step 6): things worth leaving the base for.
//  - Spawn portals can be sealed (stand close, no enemies near it, press F, hold still for 5 seconds). A sealed portal never spawns again.
//  - Supply chests lie around the map (F to open); cleared guard camps and mini-boss lairs drop a loot crate.
//  - Felling the boss in its lair wins the run.
// Loot is rolled in one place (`roll`) and applied in another (`applyLoot`), so a host can roll and every player can replay the result.
import { V, rand, onTick, sparks, ring, puff, debris, popText, sfx, explosion, shake, flash, inst, Spring, node, star, THREE } from './fx-core.js';
import { lightFan, lightColumn } from './fx-kit.js';
import { RES } from './world-gen.js';
import { bus } from './fx-bus.js';

const SEAL_TIME = 5, REACH = 3.4, CLEAR_R = 5.5;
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
  .ht-bar{transform:translate(-50%,-100%);width:150px;background:rgba(18,8,30,.92);border:1px solid #c070ff;border-radius:8px;padding:3px 7px 5px;font:800 11px system-ui,sans-serif;text-align:center;color:#fff}
  .ht-bar i{display:block;height:6px;border-radius:3px;background:linear-gradient(90deg,#8a3cff,#ffd9ff);margin-top:3px;width:var(--p,0%)}`;
  const ctxPos = V(), barPos = V();
  let ctxKey = '', ctxShow = false, barShow = false;
  const ctxEl = addChip('ht-ctx', '', '#ffd34d', ctxPos, () => ctxShow);
  const barEl = addChip('ht-bar', '<span></span><i></i>', '#c070ff', barPos, () => barShow);

  // ------------------------------------------------------------ loot
  const craftIds = () => UP()?.CRAFTS.map((c) => c.id) || [];
  const roll = (tier) => { // tier: 'chest' | 'camp' | 'mini'
    const spec = { res: {}, item: null, xp: 0 }, r = Math.random();
    const add = (k, n) => { spec.res[k] = (spec.res[k] || 0) + n; };
    if (tier === 'chest') {
      const kinds = ['wood', 'stone', 'copper', 'iron'];
      if (r < 0.5) { add(pickOf(kinds), int(3, 5)); add(pickOf(kinds), int(2, 4)); }
      else if (r < 0.78) { spec.item = pickOf(craftIds()); add(pickOf(kinds), 2); }
      else if (r < 0.93) spec.xp = 14;
      else { add('gold', 2); add('silver', 2); }
    } else {
      add(pickOf(['stone', 'copper', 'iron', 'silver', 'gold']), int(3, 5)); add(pickOf(METALS), 2); spec.xp = tier === 'mini' ? 24 : 10;
      if (tier === 'mini' || Math.random() < 0.5) spec.item = pickOf(craftIds());
    }
    if (!spec.item) delete spec.item; return spec;
  };
  // online: the host owns the rewards; a guest only replays the popups
  const applyLoot = (spec, x, z) => {
    let dy = 1.6; const say = (t, c) => { popText(V(x, gY(tileAt(x, z), x, z) + dy, z), t, { color: c, size: 0.42 }); dy += 0.55; }, g = guest();
    for (const k of Object.keys(spec.res || {})) { if (!g) EC().pay({ [k]: spec.res[k] }, 1); say(`+${spec.res[k]} ${RES[k].name}`, RES[k].color); }
    if (spec.item) { const d = UP().CRAFTS.find((c) => c.id === spec.item); if (d && (g || UP().grant(spec.item))) say(`${d.icon} ${d.name}`, d.color); }
    if (spec.xp) { if (!g) C().addXp(spec.xp); say(`+${spec.xp} team XP`, '#c9a6ff'); }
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
          popped = true; sq.k = 260; sq.to = 0; sq.x = 0.2; sq.v = -14; ls.to = -2.0; ls.k = 520; sfx.thud?.(); sfx.chime?.();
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
    if (c.ent) { const e = c.ent, st = e.stat || [], back = st[0] ? playOpen(st[0], c.x, c.z, st.slice(1)) : null; e.opened = true; e.stat = null; undone.push(() => { back?.(); e.opened = false; e.stat = st; }); }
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
  // ---- Extraction Finale: carry the Boss Core back to the Command Post beacon and hold for 6 seconds!
  const clearCore = () => {
    const cr = S.core; if (!cr) return;
    if (cr.orb) { things.remove(cr.orb); cr.orb.geometry?.dispose?.(); cr.orb.material?.dispose?.(); }
    if (cr.beam) { cr.beam.k = 0; things.remove(cr.beam.g); }
    S.core = null;
  };
  const startExtraction = (x, z, opener) => {
    clearCore();
    const y = gY(tileAt(x, z), x, z);
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 1), new THREE.MeshBasicMaterial({ color: 0xffe27a, toneMapped: false }));
    orb.position.set(x, y + 1.2, z); things.add(orb);
    const p = EC()?.post?.t || { x: 0, z: 0, y: 0 };
    const beam = lightColumn(things, { color: 0x9fd8ff, r: 1.6, h: 32, gain: 1.0 });
    beam.g.position.set(p.x, p.y || 0, p.z); beam.k = 1;
    S.core = { x, z, orb, beam, carrier: opener || null, hold: 0, zone: p, done: false };
    // trigger a final wave rush for the extraction climax
    C()?.attract?.wave?.();
    toast('<b style="color:#9fd8ff">CORE CLAIMED · EXTRACT AT THE COMMAND POST!</b> · Carry the Core into the light and hold for 6 seconds!', '#9fd8ff');
    sfx.chime?.();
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
    if (guest() && !src) { bus.ask('seal', { q: e.t.q, r: e.t.r }); sfx.ping?.(1); return; }
    e.closed = true; C().run.hunt.portals++; loot ||= { res: { [pickOf(METALS)]: 2 }, xp: 18 };
    bus.tell('seal', { q: e.t.q, r: e.t.r, loot }, true, 'seal:' + e.t.q + ',' + e.t.r);
    const p = e.t, y = gY(p, p.x, p.z); explosion(V(p.x, y + 1.4, p.z), 1.6, { color: 0xb070ff }); shake(0.7); sfx.boom?.(0.8); flash(V(p.x, y + 1.5, p.z), { color: 0xc080ff, k: 8, life: 0.35, dist: 8 });
    ring(V(p.x, y + 0.1, p.z), { r: 4, color: 0xc070ff, life: 0.8, mult: 3 }); debris(V(p.x, y + 1, p.z), { n: 26, speed: 7, size: 0.16, colors: [0x6a5a8a, 0x3a2a5a] });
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
  bus.on('ask:seal', (d) => { const e = getEnts().find((q) => q.kind === 'portal' && !q.closed && q.t.q === d.q && q.t.r === d.r); if (e) sealPortal(e, 'remote'); });
  bus.on('seal', (d) => { const e = getEnts().find((q) => q.kind === 'portal' && !q.closed && q.t.q === d.q && q.t.r === d.r); if (e) sealPortal(e, 'ev', d.loot); });

  // ------------------------------------------------------------ what the hero can do right now
  const targetNow = () => {
    const l = getLeader(); let best = null, bd = REACH;
    for (const e of getEnts()) { if (e.kind !== 'portal' || e.closed || !known(e)) continue; const d = Math.hypot(e.t.x - l.x, e.t.z - l.z); if (d < bd) { bd = d; best = { type: 'portal', e, x: e.t.x, z: e.t.z }; } }
    for (const c of chestsNow()) { const d = Math.hypot(c.x - l.x, c.z - l.z); if (d < Math.min(bd, 2.8)) { bd = d; best = { type: 'chest', c, x: c.x, z: c.z }; } }
    return best;
  };
  const act = () => {
    if (!live() || S.seal) return false; const t = targetNow(); if (!t) return false;
    if (EC().carrying()) { toast('<b>Your hands are full</b> · deliver or drop your load (G) first', '#ffb83a'); return true; }
    if (t.type === 'chest') { if (guest()) { bus.ask('chest', { x: t.c.x, z: t.c.z }); sfx.ping?.(1); } else openChest(t.c); return true; }
    if (C().mobsNear(t.x, t.z, CLEAR_R)) { sfx.thud?.(); toast('<b>Enemies are too close</b> · clear them away from the portal first', '#ff8a7a'); return true; }
    const l = getLeader(); S.seal = { e: t.e, t: 0, x: l.x, z: l.z, hp: C().state.H.hp }; sfx.ping?.(1); toast('<b>Sealing the portal…</b> hold still, do not take a hit', '#c070ff'); return true;
  };
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyF' || e.repeat || !active() || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (act()) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  const stopSeal = (msg) => { S.seal = null; barShow = false; if (msg) { toast(msg, '#ff8a7a'); sfx.thud?.(); } };
  onTick((dt) => {
    for (let i = fxs.length - 1; i >= 0; i--) if (!fxs[i].update(dt)) fxs.splice(i, 1);
    for (const d of drops) {
      if (!d.fell) continue;
      d.vy -= 26 * dt; d.o.position.y += d.vy * dt;
      if (d.o.position.y <= d.y) {
        d.o.position.y = d.y;
        if (d.vy < -4) { d.vy *= -0.32; shake(0.15); puff(V(d.x, d.y + 0.2, d.z), { size: 0.8, grow: 1.6, life: 0.6, color: 0xb0a080, rise: 0.3, a0: 0.4 }); debris(V(d.x, d.y + 0.3, d.z), { n: 6, speed: 3, size: 0.08 }); sfx.thud?.(); } else d.fell = false;
      }
    }
    // Extraction Core update: rides with carrier (or waits on ground if carrier falls), extracts after 6s at the Command Post beacon
    if (S.core && !S.core.done) {
      const cr = S.core, c = C();
      const ps = c?.players || [];
      if (cr.carrier && cr.carrier.H?.dead) { cr.carrier = null; toast('<b style="color:#ffb83a">CORE DROPPED!</b> · Pick it up and carry it to the Command Post!', '#ffb83a'); }
      if (!cr.carrier) {
        for (const P of ps) {
          if (P.H.dead) continue;
          const pe = P.host ? getLeader() : P.ent;
          if (pe && Math.hypot(pe.x - cr.x, pe.z - cr.z) < 2.2) { cr.carrier = P; sfx.chime?.(); popText(V(pe.x, gY(tileAt(pe.x, pe.z), pe.x, pe.z) + 2.3, pe.z), 'CARRYING CORE', { color: '#ffd34d', size: 0.45 }); break; }
        }
      }
      if (cr.carrier) {
        const pe = cr.carrier.host ? getLeader() : cr.carrier.ent;
        if (pe) { cr.x = pe.x; cr.z = pe.z; }
      }
      const cy = gY(tileAt(cr.x, cr.z), cr.x, cr.z);
      cr.orb.position.set(cr.x, cy + (cr.carrier ? 2.15 : 1.0) + Math.sin(performance.now() * 0.005) * 0.14, cr.z);
      cr.orb.rotation.y += dt * 3.2;
      if (Math.random() < dt * 10) sparks(cr.orb.position, { n: 1, speed: 1.5, color: 0xffe27a, mult: 5, life: 0.5, grav: -1, size: 0.55 });
      const zp = EC()?.post?.t || cr.zone;
      cr.zone = zp; cr.beam.g.position.set(zp.x, zp.y || 0, zp.z);
      if (cr.carrier && Math.hypot(cr.x - zp.x, cr.z - zp.z) < 4.5) {
        cr.hold += dt;
        barPos.set(zp.x, (zp.y || 0) + 4.4, zp.z); barShow = true;
        barEl.style.setProperty('--p', Math.min(100, cr.hold / 6 * 100) + '%');
        barEl.querySelector('span').textContent = `Extracting Core… ${Math.max(1, Math.ceil(6 - cr.hold))}s`;
        if (cr.hold >= 6) {
          cr.done = true; barShow = false;
          explosion(V(zp.x, (zp.y || 0) + 2, zp.z), 2.0, { color: 0x9fd8ff }); sfx.chime?.();
          C()?.victory?.('Core extracted! The Boss Golem is defeated and Hero Isle is yours.');
        }
      } else if (!S.seal) barShow = false;
    }
    if (!live()) { ctxShow = false; if (S.seal) stopSeal(); return; }
    const t = targetNow(), l = getLeader();
    if (S.seal) {
      const s = S.seal, st = C().state.H;
      if (Math.hypot(l.x - s.x, l.z - s.z) > 1.0) stopSeal('<b>Sealing broken</b> · you moved');
      else if (st.hp < s.hp - 0.5) stopSeal('<b>Sealing broken</b> · you took a hit');
      else if (C().mobsNear(s.e.t.x, s.e.t.z, CLEAR_R - 1.5)) stopSeal('<b>Sealing broken</b> · enemies reached the portal');
      else {
        s.hp = Math.max(s.hp, st.hp); s.t += dt; EC().animate('Interact', 0.3);
        barPos.set(s.e.t.x, gY(s.e.t, s.e.t.x, s.e.t.z) + 4.2, s.e.t.z); barShow = true; barEl.style.setProperty('--p', s.t / SEAL_TIME * 100 + '%'); barEl.querySelector('span').textContent = `Sealing… ${Math.ceil(SEAL_TIME - s.t)}s`;
        if (Math.random() < dt * 14) sparks(V(s.e.t.x + rand(-1, 1), 1 + rand(0, 1.8), s.e.t.z), { n: 3, speed: 2, color: 0xd9a6ff, mult: 5, life: 0.4 });
        if (s.t >= SEAL_TIME) { const e = s.e; stopSeal(); sealPortal(e); }
      }
    } else barShow = false;
    ctxShow = !!t && !S.seal;
    if (ctxShow) {
      ctxPos.set(t.x, gY(tileAt(t.x, t.z), t.x, t.z) + (t.type === 'portal' ? 4.2 : 1.9), t.z);
      const blocked = t.type === 'portal' && C().mobsNear(t.x, t.z, CLEAR_R), k = t.type + blocked;
      if (k !== ctxKey) { ctxKey = k; ctxEl.classList.toggle('no', blocked); ctxEl.innerHTML = t.type === 'chest' ? '<b>F · Open chest</b>' : blocked ? '<b>Spawn portal</b><small>Clear the enemies near it first</small>' : `<b>F · Seal portal</b><small>${SEAL_TIME}s · hold still · stops its spawns for good</small>`; }
    }
  });

  // ------------------------------------------------------------ rewards for clearing lairs
  const undone = []; let gen = 0; // portals and chests changed this run, so a new run on the same map puts them back
  const reset = () => {
    gen++; clearCore();
    for (const d of drops) { if (d.col) { d.col.k = 0; things.remove(d.col.g); } things.remove(d.o); } drops.length = 0; fxs.length = 0; S.seal = null; barShow = false; ctxShow = false; ctxKey = '';
    for (const u of undone) u(); undone.length = 0;
  };
  bus.on('bossfx', (d) => { const y = gY(tileAt(d.x, d.z), d.x, d.z); explosion(V(d.x, y + 2, d.z), 2.4, { color: 0xffb040 }); shake(1); sfx.boom?.(1); });
  C()?.onWorld?.((type, d) => {
    if (type === 'reset') reset();
    else if (type === 'lair') {
      if (d.kind === 'camp' || d.kind === 'mini') spawnDrop(d.x, d.z, d.kind);
      else if (d.kind === 'boss') {
        const y = gY(tileAt(d.x, d.z), d.x, d.z); explosion(V(d.x, y + 2, d.z), 2.4, { color: 0xffb040 }); shake(1); sfx.boom?.(1);
        emit('boss', { x: d.x, z: d.z }); bus.tell('bossfx', { x: d.x, z: d.z }, false);
        spawnDrop(d.x, d.z, 'boss');
      }
    }
  });

  return { roll, applyLoot, openChest, sealPortal, spawnDrop, act, target: targetNow, on: (f) => listeners.push(f), reset, drops: () => drops, chests: chestsNow, core: () => S.core, ents: getEnts, leader: getLeader };
};
