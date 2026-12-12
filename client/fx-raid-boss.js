// AAA 4-Phase WoW-Style Raid Boss Controller for Hero Isle ("The Obsidian Colossus").
// 100% Physical FX Lab Art & Telegraphs (ZERO wireframe spheres or flat boxes!):
//   - Enclosed-Space Punishment: Fighting in cramped cliffs/walls triggers Cave-In Reverberation (+75% crush + falling boulders) — kite boss to open ground!
//   - Persistent 16s Volcanic Magma Pools: Every cleave/slam/unsoaked meteor scorches the floor with burning lava — forces continuous tank kiting!
//   - P1 (100-75%): Lethal Seismic Frontal Cleave + 3D Obsidian Monolith Pillar Eruptions (stay standing as physical cover)
//   - P2 (75-50%):  Lethal 92%-HP Line-of-Sight Cataclysm (hide behind pillars!) + Runic Warden adds
//   - P3 (50-25%):  Physical Orbiting Runic Shield (82% DR + 1.2%/s Boss Heal!) + 3 Destructible Power Crystals + Lethal Astral Meteor Soak (stack >=50%)
//   - P4 (25-0%):   Sweeping Erupting Volcanic Spike Fissures (physical earth spikes + molten plumes) + Molten Overdrive!
import { THREE, V, rand, lerp, inst, spawn, after, sparks, debris, chunks, puff, ring, dome, flash, shake, hitstop, scorch, lightning, sfx, setEmissive, poolGlow, flameBolt, explosion, trail, fireTrail, shatter } from './fx-core.js';
import { setSchool, tremble, spike, eruptCone, eruptField, blob } from './fx-earth.js';
import { lightColumn } from './fx-kit.js';
import { dist } from '../sim/combat-rules.js';
import { isBehindPillar, hideSpotBehindPillar, inRotatingFissure, evalMeteorSoak, calcEnclosureRatio } from '../sim/raid-math.js';
const CATACLYSM_RADIUS = 18;

export const initRaidBoss = (cx) => {
  const { g, ui, css, tileAt, gY, walkAt, getW, banner, toast, floater, spawnAtBoss, hurtHeroByBoss, players, posOf } = cx;
  // telegraph hooks from the combat layer: filling danger decals (+ the local hero's 'get out' vignette & arrow), boss callouts, wind-up spring kick
  const addDanger = cx.addDanger || (() => ({ fill: 0, end() {} })), callout = cx.callout || (() => {}), windKick = cx.windKick || (() => {});

  css.textContent += `
  .rb-mech{position:absolute;left:50%;top:114px;transform:translateX(-50%);z-index:8;display:none;align-items:center;gap:10px;
    padding:6px 16px;border-radius:999px;background:rgba(16,10,24,.92);border:1.5px solid var(--c,#ff7a3a);color:#fff;
    font:800 12.5px/1.1 system-ui,sans-serif;box-shadow:0 8px 26px rgba(0,0,0,.55);pointer-events:none;white-space:nowrap;backdrop-filter:blur(6px)}
  .rb-mech.on{display:inline-flex}
  .rb-mech b{color:var(--c,#ffd34d)}
  .rb-mech u{text-decoration:none;display:inline-block;width:64px;height:6px;border-radius:999px;background:rgba(255,255,255,.16);overflow:hidden}
  .rb-mech u i{display:block;height:100%;background:var(--c,#ff7a3a);width:var(--p,100%)}`;
  const mechEl = document.createElement('div');
  mechEl.className = 'wx rb-mech';
  ui.appendChild(mechEl);

  const S = {
    gen: 0,
    boss: null,
    pillars: [],
    crystals: [],
    pools: [],
    orbitals: [],
    cataclysm: null,
    soak: null,
    fissure: null,
    cleavePending: null,
    cleaveCd: 7.5,
    pillarCd: 11,
    cataCd: 10,
    soakCd: 12,
    shieldDone: false,
    vulnerableT: 0,
    enclosedWarnT: 0,
    enclosure: 0,
    enclAcc: 0,
  };

  let rockTpl = null, gemTpl = null;
  const ensureModels = async () => {
    if (!rockTpl) {
      try { rockTpl = await inst('rock_single_A.gltf'); } catch {}
    }
    if (!gemTpl) {
      try { gemTpl = await inst('Gem_Large.gltf'); } catch {}
    }
  };
  ensureModels();

  const gy = (x, z) => gY(tileAt(x, z), x, z);

  const showMech = (txt, col = '#ff7a3a', pct = null) => {
    mechEl.style.setProperty('--c', col);
    mechEl.innerHTML = pct === null
      ? `<b>${txt}</b>`
      : `<b>${txt}</b><u><i style="--p:${Math.max(0, Math.min(100, pct)).toFixed(0)}%"></i></u>`;
    mechEl.classList.add('on');
  };
  const hideMech = () => mechEl.classList.remove('on');

  const disposeObj = (o) => {
    if (!o) return;
    g.remove(o);
    o.traverse?.((ch) => {
      ch.geometry?.dispose?.();
      if (Array.isArray(ch.material)) ch.material.forEach((m) => m?.dispose?.());
      else ch.material?.dispose?.();
    });
  };
  const clearPillars = (shatterFx = false) => {
    for (const p of S.pillars) {
      if (shatterFx && !p.dead && p.obj) {
        // the blast breaks the monolith along its own faces: chunks of the real rock hurl away from the Colossus, tumble and settle
        const y = gy(p.x, p.z), o = p.obj, bx = S.boss ? S.boss.x : p.x, bz = S.boss ? S.boss.z : p.z;
        shatter(o, { origin: V(bx, y + 1.2, bz), speed: 8, up: 0.8, life: 6, groundY: y, cells: 4 });
        debris(V(p.x, y + 1.4, p.z), { n: 12, speed: 7, size: 0.22, colors: [0x2a2430, 0x453b4e, 0xff6a2a] });
        puff(V(p.x, y + 0.8, p.z), { size: 1.6, grow: 2.4, life: 1.6, color: 0x3a3240, a0: 0.55 });
        ring(V(p.x, y, p.z), { r: 2.4, color: 0xff6a2a, life: 0.5, mult: 1.6 });
        after(6.5, () => disposeObj(o));
      } else if (p.obj) disposeObj(p.obj);
      p.dead = true;
    }
    S.pillars.length = 0;
  };

  const clearCrystals = () => {
    for (const c of S.crystals) { if (c.obj) disposeObj(c.obj); c.dead = true; }
    S.crystals.length = 0;
    for (const o of S.orbitals) disposeObj(o);
    S.orbitals.length = 0;
  };

  const clearSoakFx = () => {
    if (S.soak?.meteor) { disposeObj(S.soak.meteor); S.soak.meteor = null; }
    if (S.soak?.tr) { S.soak.tr.stop(); S.soak.tr = null; }
    if (S.soak?.col) { S.soak.col.dispose?.(); S.soak.col = null; }
  };

  const endZones = () => {
    for (const z of [S.cleavePending?.zone, S.cataclysm?.zone, S.soak?.zone, S.pulse?.zone, S.fissure?.zone]) z?.end();
    S.pulse = null;
    if (S.boss) S.boss.windK = 0;
  };
  const reset = () => {
    endZones();
    S.gen++;
    clearPillars(false);
    clearCrystals();
    clearSoakFx();
    S.pools.length = 0;
    S.boss = null; S.cataclysm = null; S.soak = null; S.fissure = null; S.cleavePending = null;
    S.cleaveCd = 7.5; S.pillarCd = 11; S.cataCd = 10; S.soakCd = 12;
    S.shieldDone = false; S.vulnerableT = 0; S.enclosedWarnT = 0; S.enclosure = 0; S.enclAcc = 0;
    hideMech();
  };

  // A phase change is a big event: the Colossus roars (spring kick), a shock ring of dust and embers rolls out from its feet, rubble
  // jumps, and its new colour flares hot and settles back to the phase glow.
  const phaseBurst = (boss, col) => {
    const y = gy(boss.x, boss.z), c = V(boss.x, y, boss.z);
    windKick(boss);
    ring(c, { r: 9, color: col, life: 0.8, mult: 2.4 });
    dome(V(boss.x, y + 1.6, boss.z), { r: 3.4, color: col, life: 0.5, mult: 2.4 });
    debris(V(boss.x, y + 0.4, boss.z), { n: 22, speed: 8, size: 0.24, colors: [0x2a2430, 0x453b4e, 0x5a4c60] });
    sparks(V(boss.x, y + 1.8, boss.z), { n: 30, speed: 7, color: col, mult: 4, life: 1.2, grav: 9 });
    flash(V(boss.x, y + 2.5, boss.z), { color: col, k: 26, life: 0.5, dist: 14 });
    shake(0.8); hitstop(160);
    let t = 0; const g0 = boss.phaseGlow;
    spawn({ update(dt) {
      t += dt; if (S.boss !== boss || boss.phaseGlow !== g0 || boss.state === 'dead') return false;
      setEmissive(boss.c?.wrap, boss.phaseCol, g0 * (1 + 2.2 * Math.exp(-t * 3) * (0.8 + 0.2 * Math.sin(t * 40))));
      if (t > 1.6) { setEmissive(boss.c?.wrap, boss.phaseCol, g0); return false; }
      return true;
    } });
  };
  const spawnMagmaPool = (x, z, r = 3.2, dur = 16) => {
    const y = gy(x, z);
    scorch(V(x, y - 0.04, z), r * 0.95, dur);
    ring(V(x, y + 0.1, z), { r, color: 0xff5a1a, life: 0.65, mult: 3.2 });
    S.pools.push({ x, z, r, left: dur, tickAcc: 0 });
    if (S.pools.length > 7) S.pools.shift();
  };

  const spawnObsidianPillar = (x, z) => {
    const y = gy(x, z);
    let obj;
    if (rockTpl) {
      obj = rockTpl.clone();
      obj.scale.set(1.65, 3.35, 1.65);
      obj.traverse((m) => {
        if (m.isMesh && m.material) {
          m.material = m.material.clone();
          m.material.color?.setHex(0x21192a);
          m.material.emissive?.setHex(0x882208);
          m.material.emissiveIntensity = 0.55;
          m.material.roughness = 0.72;
        }
      });
    } else {
      obj = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.35, 0),
        new THREE.MeshStandardMaterial({ color: 0x221a2a, emissive: 0x7a1e08, emissiveIntensity: 0.5, flatShading: true })
      );
      obj.scale.set(1.0, 2.4, 1.0);
    }
    obj.position.set(x, y - 2.4, z);
    obj.userData.targetY = y; obj.userData.t = 0; obj.userData.rz = obj.rotation.z;
    g.add(obj);
    setSchool('earth');
    spike(g, V(x, y, z), { h: 2.5, w: 1.2, hold: 0.4 });
    scorch(V(x, y - 0.04, z), 2.0, 18);
    debris(V(x, y + 0.6, z), { n: 16, speed: 6, size: 0.18, colors: [0x2a2430, 0xff6a2a] });
    ring(V(x, y, z), { r: 2.8, color: 0xff6a2a, life: 0.55, mult: 1.4 });
    sfx.thud?.();
    S.pillars.push({ x, z, r: 1.3, obj, dead: false });
  };

  const spawnShieldCrystals = (boss, squadCount) => {
    clearCrystals();
    const count = squadCount <= 1 ? 2 : 3;
    const hpEach = Math.round(4200 + squadCount * 1650);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.4;
      const cx0 = boss.x + Math.cos(a) * 7.2, cz0 = boss.z + Math.sin(a) * 7.2;
      const y = gy(cx0, cz0);
      let obj;
      if (gemTpl) {
        obj = gemTpl.clone();
        obj.scale.setScalar(2.7);
        obj.traverse((m) => {
          if (m.isMesh && m.material) {
            m.material = m.material.clone();
            m.material.color?.setHex(0x9b5cff);
            m.material.emissive?.setHex(0xc88aff);
            m.material.emissiveIntensity = 0.95;
          }
        });
      } else {
        obj = new THREE.Mesh(
          new THREE.OctahedronGeometry(1.05, 0),
          new THREE.MeshStandardMaterial({ color: 0xa66eff, emissive: 0xc88aff, emissiveIntensity: 0.95, flatShading: true })
        );
      }
      obj.position.set(cx0, y + 1.5, cz0);
      g.add(obj);
      ring(V(cx0, y + 0.2, cz0), { r: 2.5, color: 0xb874ff, life: 0.9, mult: 3.5 });
      S.crystals.push({ x: cx0, z: cz0, hp: hpEach, max: hpEach, obj, dead: false, id: i + 1 });
    }
    // 4 physical orbiting runic crystal monoliths around the Colossus (zero lo-fi wireframe!)
    for (let i = 0; i < 4; i++) {
      let orb;
      if (gemTpl) {
        orb = gemTpl.clone();
        orb.scale.set(0.95, 1.85, 0.95);
        orb.traverse((m) => {
          if (m.isMesh && m.material) {
            m.material = m.material.clone();
            m.material.color?.setHex(0x8844ff);
            m.material.emissive?.setHex(0xc07cff);
            m.material.emissiveIntensity = 1.0;
          }
        });
      } else {
        orb = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.55, 0),
          new THREE.MeshStandardMaterial({ color: 0x9b5cff, emissive: 0xc48bff, emissiveIntensity: 1.0, flatShading: true })
        );
      }
      orb.userData.ang = (i / 4) * Math.PI * 2;
      g.add(orb);
      S.orbitals.push(orb);
    }
    dome(V(boss.x, gy(boss.x, boss.z), boss.z), { r: 3.6, color: 0xb874ff, life: 1.1, mult: 3.2 });
    banner('RUNIC BULWARK', '#c48bff', `Boss shielded (82% DR) & HEALING! Shatter all ${count} Power Crystals!`);
    sfx.gong?.();
  };

  const hitNearbyCrystal = (x, z, radius, dmg) => {
    let hit = false;
    for (const c of S.crystals) {
      if (c.dead) continue;
      if (dist(x, z, c.x, c.z) <= radius + 1.35) {
        c.hp -= dmg;
        hit = true;
        const y = gy(c.x, c.z);
        sparks(V(c.x, y + 1.3, c.z), { n: 6, speed: 4.5, color: 0xd0a0ff, mult: 6, life: 0.35 });
        floater?.(c.x, y + 2.3, c.z, String(Math.round(dmg)), '#d0a0ff', 1.15);
        if (c.hp <= 0) {
          c.dead = true;
          if (c.obj) { const o = c.obj; shatter(o, { speed: 6, up: 1, life: 4, groundY: y, cells: 3 }); after(4.5, () => g.remove(o)); }
          ring(V(c.x, y + 0.2, c.z), { r: 3.8, color: 0xd0a0ff, life: 0.75, mult: 3.5 });
          debris(V(c.x, y + 1.2, c.z), { n: 22, speed: 8, size: 0.18, colors: [0x9b5cff, 0xffffff] });
          sfx.shatter?.();
          const left = S.crystals.filter((q) => !q.dead).length;
          if (left === 0) {
            for (const o of S.orbitals) g.remove(o);
            S.orbitals.length = 0;
            S.vulnerableT = 5.5;
            if (S.boss) {
              S.boss.stun = Math.max(S.boss.stun || 0, 5.0);
              dome(V(S.boss.x, gy(S.boss.x, S.boss.z), S.boss.z), { r: 5.5, color: 0x7dffa0, life: 0.8, mult: 3.5 });
              banner('SHIELD SHATTERED!', '#7dffa0', 'Obsidian Colossus stunned & vulnerable (+45% DMG) for 5.5s!');
              (sfx.bossSlam || sfx.boom)?.({ x: S.boss.x, z: S.boss.z }); shake(0.55);
            }
          } else {
            toast?.(`<b>Power Crystal shattered!</b> · ${left} remaining`, '#c48bff');
          }
        }
      }
    }
    return hit;
  };

  const isShielded = () => S.crystals.some((c) => !c.dead);
  const dmgTakenMul = () => (isShielded() ? 0.18 : S.vulnerableT > 0 ? 1.45 : 1.0);
  const phaseFloorRatio = (boss) => {
    if (!boss || !boss.d?.boss) return 0;
    if (boss.phase < 2) return 0.749;
    if (boss.phase < 3) return 0.499;
    if (boss.phase < 4) return 0.249;
    return 0;
  };

  const livingInArena = (boss) => {
    const out = [];
    for (const P of players()) {
      if (P.H.dead || P.extracted) continue;
      const pe = posOf(P);
      if (pe && dist(pe.x, pe.z, boss.x, boss.z) <= 26) out.push({ P, x: pe.x, z: pe.z });
    }
    return out;
  };

  const triggerCaveInBonus = (boss, living) => {
    if (S.enclosure < 0.35) return 1.0;
    for (const h of living.slice(0, 4)) {
      const hy = gy(h.x, h.z);
      debris(V(h.x, hy + 4.2, h.z), { n: 10, speed: 6, size: 0.22, colors: [0x3c3742, 0x625a6a] });
      puff(V(h.x, hy + 0.3, h.z), { size: 1.0, grow: 1.9, life: 0.8, color: 0x4b4550, a0: 0.45 });
    }
    if (S.enclosedWarnT <= 0) {
      S.enclosedWarnT = 9;
      toast?.('<b>🪨 CRAMPED SPACE · CAVE-IN (+75% DMG)!</b> · Kite the Colossus out into an open meadow!', '#ff7a5a');
    }
    return 1.75;
  };

  // Triggered every frame for the active Raid Boss (when engaged in combat)
  const tick = (boss, dt, runState) => {
    if (!boss || boss.state === 'dead' || boss.state === 'idle' || boss.state === 'return') {
      if (boss && boss.state !== 'dead') boss.windK = 0;
      if (S.boss === boss && (!boss || boss.state === 'dead')) reset();
      else hideMech();
      return;
    }
    S.boss = boss;
    if (runState?.milestones && !runState.milestones.bossEngage) runState.milestones.bossEngage = Math.round(runState.t);
    const ratio = boss.hp / Math.max(1, boss.max);
    const living = livingInArena(boss);
    if (!living.length) { boss.windK = 0; hideMech(); return; }
    // The Colossus visibly winds up for every big move: leans back, lifts and glows hotter as the fill reaches the rim
    {
      const slamK = boss.state === 'slam' && !boss.hit ? (boss.windK || 0) : 0;
      let wk = 0, wc = 0xff7a2a;
      if (S.cleavePending) wk = 1 - S.cleavePending.left / 1.65;
      if (S.cataclysm) { const k = S.cataclysm.t / S.cataclysm.dur; if (k > wk) { wk = k; wc = 0xff3a12; } }
      if (S.pulse) { const k = 1 - S.pulse.left / S.pulse.dur; if (k > wk) { wk = k; wc = 0x62d4ff; } }
      if (slamK >= wk) { boss.windK = slamK; boss.windCol = 0xff4a1a; } else { boss.windK = Math.min(1, Math.max(0, wk)); boss.windCol = wc; }
    }

    // Smoothly rise newly erupted 3D Obsidian Pillars out of the earth
    // (a heavy damped spring: it punches up through the ground, overshoots a little and settles with a shudder)
    for (const p of S.pillars) {
      const u = p.obj?.userData;
      if (p.dead || !u || u.t > 1.4) continue;
      u.t += dt; const e = Math.exp(-u.t * 8);
      p.obj.position.y = u.targetY - 2.4 * e * Math.cos(u.t * 12.5);
      p.obj.rotation.z = u.rz + 0.07 * e * Math.sin(u.t * 33);
    }
    // Check enclosed-space penalty & update persistent Volcanic Magma Pools!
    if (S.enclosedWarnT > 0) S.enclosedWarnT -= dt;
    if ((S.enclAcc -= dt) <= 0) {
      S.enclAcc = 1.2;
      S.enclosure = calcEnclosureRatio(getW?.(), tileAt, boss.x, boss.z, 7.5);
    }
    for (let i = S.pools.length - 1; i >= 0; i--) {
      const pl = S.pools[i]; pl.left -= dt;
      if (pl.left <= 0) { S.pools.splice(i, 1); continue; }
      const py = gy(pl.x, pl.z);
      if (Math.random() < dt * 10) {
        const a = rand(0, 6.283), rr = Math.sqrt(Math.random()) * pl.r * 0.9;
        puff(V(pl.x + Math.cos(a) * rr, py + 0.18, pl.z + Math.sin(a) * rr), { size: 0.75, grow: 1.5, life: 0.85, color: 0xff5a1a, fire: true, mult: 3.5, rise: 1.1, a0: 0.55 });
      }
      pl.tickAcc += dt;
      if (pl.tickAcc >= 0.65) {
        pl.tickAcc = 0;
        for (const h of living) if (dist(h.x, h.z, pl.x, pl.z) <= pl.r) hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.085), boss, 'magma_pool');
      }
    }

    // 4-Phase transitions: 100-75% (P1), 75-50% (P2), 50-25% (P3), 25-0% (P4)
    if (boss.phase < 2 && ratio <= 0.75) {
      boss.phase = 2; boss.phaseCol = 0xff7a2a; boss.phaseGlow = 0.34;
      setEmissive(boss.c?.wrap, boss.phaseCol, boss.phaseGlow);
      if (runState?.milestones) runState.milestones.bossP2 = Math.round(runState.t);
      banner('PHASE 2 · CATACLYSM', '#ff8a3a', 'Hide behind Obsidian Pillars during Cataclysm · Kite out of magma!');
      sfx.rumble?.(); phaseBurst(boss, 0xff7a2a);
      const start = rand(0, 6.283);
      for (let i = 0; i < 36 && S.pillars.filter((p) => !p.dead).length < 3; i++) {
        const a = start + i * 2.4, r = 5 + i % 4, px = boss.x + Math.cos(a) * r, pz = boss.z + Math.sin(a) * r;
        if (walkAt(px, pz)) spawnObsidianPillar(px, pz);
      }
      spawnAtBoss?.(boss, ['warrior', 'warrior', 'mage', 'mage']);
      S.cataCd = 7;
    } else if (boss.phase < 3 && ratio <= 0.50) {
      boss.phase = 3; boss.phaseCol = 0xb85cff; boss.phaseGlow = 0.42;
      setEmissive(boss.c?.wrap, boss.phaseCol, boss.phaseGlow);
      if (runState?.milestones) runState.milestones.bossP3 = Math.round(runState.t);
      phaseBurst(boss, 0xb85cff);
      if (!S.shieldDone) { S.shieldDone = true; spawnShieldCrystals(boss, living.length); }
      S.soakCd = 9;
    } else if (boss.phase < 4 && ratio <= 0.25) {
      boss.phase = 4; boss.phaseCol = 0xff2a2a; boss.phaseGlow = 0.60;
      setEmissive(boss.c?.wrap, boss.phaseCol, boss.phaseGlow);
      if (runState?.milestones) runState.milestones.bossP4 = Math.round(runState.t);
      banner('PHASE 4 · MOLTEN OVERDRIVE', '#ff4a4a', 'Erupting Magma Fissure Waves! Weave between volcanic spokes!');
      sfx.gong?.(); phaseBurst(boss, 0xff2a2a);
      S.fissure = { ang: 0, tickAcc: 0, spikeAcc: 0, tip: 0 };
      // the rotating spokes are the danger: the local hero gets the red edge + a sidestep arrow whenever a spoke is about to sweep them
      S.fissure.zone = addDanger({
        x: boss.x, z: boss.z, r: 12.5, visual: false, label: 'SIDESTEP THE FISSURE!',
        follow: () => S.boss && { x: S.boss.x, z: S.boss.z },
        test: (x, z) => !!S.fissure && !!S.boss && inRotatingFissure(S.boss.x, S.boss.z, x, z, S.fissure.ang, 3, 12.5, 1.15),
        exit: (x, z) => {
          if (!S.boss || !S.fissure) return null;
          const bx = S.boss.x, bz = S.boss.z, d = Math.max(3.2, dist(bx, bz, x, z)), a = Math.atan2(z - bz, x - bx) - 0.6; // slip in behind the sweep: the spoke is moving away from there
          return [bx + Math.cos(a) * d, bz + Math.sin(a) * d];
        },
      });
      S.fissure.zone.fill = 0.6;
      callout(boss, '🌋 MOLTEN OVERDRIVE', '#ff4a4a', 2.2);
      spawnAtBoss?.(boss, ['warrior', 'rogue', 'mage', 'warlord']);
    }

    if (S.vulnerableT > 0) S.vulnerableT = Math.max(0, S.vulnerableT - dt);

    // Animate physical orbiting Runic Monoliths + Boss Shield Regeneration (+1.2% HP/s while crystals live!)
    const by = gy(boss.x, boss.z);
    if (isShielded()) {
      boss.hp = Math.min(boss.max * 0.65, boss.hp + boss.max * 0.012 * dt);
      for (const orb of S.orbitals) {
        orb.userData.ang += dt * 1.9;
        const a = orb.userData.ang;
        orb.position.set(boss.x + Math.cos(a) * 2.9, by + 2.2 + Math.sin(a * 2) * 0.35, boss.z + Math.sin(a) * 2.9);
        orb.rotation.y += dt * 2.6;
      }
      if (Math.random() < dt * 2.2) dome(V(boss.x, by, boss.z), { r: 3.2, color: 0xb874ff, life: 0.45, mult: 2.2 });
    }
    for (const c of S.crystals) {
      if (c.dead || !c.obj) continue;
      c.obj.rotation.y += dt * 2.4;
      if (Math.random() < dt * 6) {
        lightning(V(c.x, gy(c.x, c.z) + 1.4, c.z), V(boss.x, by + 2.1, boss.z), { color: 0xc080ff, thick: 0.10, segs: 6 });
      }
      for (const h of living) {
        if (dist(h.x, h.z, c.x, c.z) <= 8.5 && Math.random() < dt * 2.8) {
          hitNearbyCrystal(c.x, c.z, 1.5, Math.max(90, (h.P.H.dmg || 1) * 24));
          break;
        }
      }
    }

    // ---- Active Lethal Line-of-Sight Cataclysm (92% max HP if exposed; visible emerald safe zones behind every pillar!) ----
    if (S.cataclysm) {
      S.cataclysm.t += dt;
      const { x: blastX, z: blastZ } = S.cataclysm;
      const left = Math.max(0, S.cataclysm.dur - S.cataclysm.t);
      if (S.cataclysm.zone) S.cataclysm.zone.fill = Math.min(1, S.cataclysm.t / S.cataclysm.dur);
      showMech(`CATACLYSM · Get out or take cover · ${left.toFixed(1)}s`, '#ff5a2a', (left / S.cataclysm.dur) * 100);
      // Paint glowing emerald safe-shadow beacons behind every standing Obsidian Pillar so players read cover instantly!
      if (!S.cataclysm.safePainted) {
        S.cataclysm.safePainted = true;
        for (const p of S.pillars) {
          if (p.dead) continue;
          const spot = hideSpotBehindPillar(blastX, blastZ, p);
          const sy = gy(spot.x, spot.z);
          ring(V(spot.x, sy + 0.16, spot.z), { r: 2.1, color: 0x7dffa0, life: S.cataclysm.dur, mult: 3.5 });
          sparks(V(spot.x, sy + 0.4, spot.z), { n: 12, speed: 2.4, dir: V(0, 1, 0), cone: 0.4, color: 0x7dffa0, mult: 6, life: 1.0 });
        }
      }
      if (Math.random() < dt * 24) {
        const a = rand(0, 6.283), rr = rand(2.5, 11);
        const px = boss.x + Math.cos(a) * rr, pz = boss.z + Math.sin(a) * rr;
        sparks(V(px, by + 0.4, pz), { n: 2, speed: 6, dir: V(boss.x - px, 2, boss.z - pz), cone: 0.25, color: 0xff6a2a, mult: 7, life: 0.5 });
        puff(V(boss.x + rand(-1.5, 1.5), by + 1.4, boss.z + rand(-1.5, 1.5)), { size: 0.9, grow: 1.8, life: 0.65, color: 0xff5a1a, fire: true, mult: 3.5, rise: 1.6, a0: 0.5 });
      }
      if (S.cataclysm.t >= S.cataclysm.dur) {
        S.cataclysm.zone?.end(); windKick(boss);
        S.cataclysm = null;
        const crush = triggerCaveInBonus(boss, living);
        setSchool('fire');
        const centre = V(blastX, gy(blastX, blastZ), blastZ);
        eruptField(g, centre, 13.5, centre, { hold: 0.75 });
        explosion(centre, 1.8, { color: 0xff5a2a, dirt: true });
        flash(centre.clone().add(V(0, 3, 0)), { color: 0xff8a3a, k: 30, life: 0.4, dist: 22 });
        shake(0.85); hitstop(160); (sfx.bossSlam || sfx.boom)?.({ x: boss.x, z: boss.z });
        for (const h of livingInArena(centre)) {
          if (dist(h.x, h.z, blastX, blastZ) > CATACLYSM_RADIUS) continue;
          const hy = gy(h.x, h.z);
          if (isBehindPillar(blastX, blastZ, h.x, h.z, S.pillars)) {
            ring(V(h.x, hy + 0.15, h.z), { r: 1.8, color: 0x7dffa0, life: 0.65, mult: 3.5 });
            floater?.(h.x, hy + 1.9, h.z, 'SHIELDED!', '#7dffa0', 1.3);
          } else {
            lightning(V(boss.x, by + 2.4, boss.z), V(h.x, hy + 1.0, h.z), { color: 0xff5a2a, thick: 0.16, branches: 1 });
            hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.92 * crush), boss, 'cataclysm');
          }
        }
        clearPillars(true);
        S.pillarCd = 6;
      }
      return;
    }

    // ---- Active Lethal Astral Meteor Soak (Physical Descending Sky Meteor + Light Column!) ----
    if (S.soak) {
      S.soak.t += dt;
      const sk = S.soak, left = Math.max(0, sk.dur - sk.t), k = Math.min(1, sk.t / sk.dur);
      if (sk.zone) sk.zone.fill = k;
      const ev = evalMeteorSoak(sk.x, sk.z, sk.r, living);
      const sy = gy(sk.x, sk.z);
      const col = ev.passed ? '#7dffa0' : '#ffd34d';
      showMech(`☄️ METEOR SOAK (${ev.insideCount}/${ev.need} heroes) · ${left.toFixed(1)}s`, col, (left / sk.dur) * 100);
      if (sk.meteor) {
        const my = lerp(sy + 36, sy + 0.4, k * k);
        sk.meteor.position.set(sk.x, my, sk.z);
        sk.meteor.rotation.y += dt * 4;
        if (sk.tr) sk.tr.head.set(sk.x, my, sk.z);
      }
      if (sk.col) sk.col.k = 0.55 + k * 0.65;
      if (Math.random() < dt * 24) {
        const a = rand(0, 6.283);
        sparks(V(sk.x + Math.cos(a) * sk.r, sy + 0.25, sk.z + Math.sin(a) * sk.r), { n: 2, speed: 3.6, dir: V(0, 1, 0), cone: 0.2, color: ev.passed ? 0x7dffa0 : 0xffb83a, mult: 7, life: 0.55 });
      }
      if (sk.t >= sk.dur) {
        sk.zone?.end();
        clearSoakFx();
        S.soak = null;
        setSchool('fire');
        explosion(V(sk.x, sy + 0.5, sk.z), 2.1, { color: 0xff6a20 });
        dome(V(sk.x, sy + 0.6, sk.z), { r: sk.r * 1.3, color: ev.passed ? 0xffb83a : 0xff4a2a, life: 0.6, mult: 3.0 });
        debris(V(sk.x, sy + 0.4, sk.z), { n: 26, speed: 9, size: 0.3, colors: [0x241612, 0x3a2a24, 0xff5a1a] });
        (sfx.bossSlam || sfx.boom)?.({ x: sk.x, z: sk.z }); shake(0.85); hitstop(160);
        if (ev.passed) {
          toast?.('<b>☄️ Astral Meteor Soaked!</b> · Squad split the impact cleanly!', '#7dffa0');
          spawnMagmaPool(sk.x, sk.z, 2.2, 10);
          for (const h of ev.inside) hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.26), boss, 'soak');
        } else {
          const crush = triggerCaveInBonus(boss, living);
          toast?.('<b>💥 METEOR UNSOAKED!</b> · Catastrophic volcanic shockwave!', '#ff4a4a');
          spawnMagmaPool(sk.x, sk.z, 4.8, 18);
          for (const h of living) hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.85 * crush), boss, 'unsoaked_meteor');
        }
      }
    }

    // ---- Phase 4 Dense Erupting Volcanic Spike Fissures (Molten Cracks + Smoke + Spoke-Tip Flashes!) ----
    if (S.fissure && boss.phase >= 4) {
      S.fissure.ang += dt * 0.42;
      S.fissure.tickAcc += dt;
      S.fissure.spikeAcc += dt;
      if (S.fissure.spikeAcc >= 0.26) {
        S.fissure.spikeAcc = 0; S.fissure.tip++;
        setSchool('fire');
        for (let spoke = 0; spoke < 3; spoke++) {
          const a = S.fissure.ang + spoke * ((Math.PI * 2) / 3);
          for (let rr = 3.0; rr <= 12.2; rr += 1.85) {
            const fx = boss.x + Math.cos(a) * rr, fz = boss.z + Math.sin(a) * rr, fy = gy(fx, fz);
            spike(g, V(fx, fy, fz), { h: 1.65, w: 1.05, hold: 0.22 });
            poolGlow(V(fx, fy + 0.05, fz), 1.5, 0.55, 0.6, 0xff5a1a);
            puff(V(fx, fy + 0.35, fz), { size: 0.85, grow: 1.7, life: 0.65, color: rr > 8 ? 0x2a1008 : 0xff5a1a, fire: rr <= 8, mult: 3.8, rise: 1.5, a0: 0.55 });
          }
          // one spoke-tip light per wave, rotating (three at once took the whole 4-light flash pool every quarter second)
          if (spoke === S.fissure.tip % 3) { const tx = boss.x + Math.cos(a) * 12.2, tz = boss.z + Math.sin(a) * 12.2; flash(V(tx, gy(tx, tz) + 0.8, tz), { color: 0xff7a2a, k: 12, life: 0.2, dist: 8 }); }
        }
      }
      if (S.fissure.tickAcc >= 0.40) {
        S.fissure.tickAcc = 0;
        for (const h of living) {
          if (inRotatingFissure(boss.x, boss.z, h.x, h.z, S.fissure.ang, 3, 12.5, 1.15)) {
            hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.22), boss, 'fissure');
          }
        }
      }
    }

    // Live Mechanic Banner Strip
    if (!S.soak) {
      if (isShielded()) showMech(`🔮 RUNIC BULWARK (HEALING!) · SHATTER ${S.crystals.filter((c) => !c.dead).length} CRYSTALS`, '#c48bff');
      else if (S.vulnerableT > 0) showMech(`⚡ BOSS EXPOSED (+45% DMG) · ${S.vulnerableT.toFixed(1)}s`, '#7dffa0', (S.vulnerableT / 5.5) * 100);
      else if (S.enclosure >= 0.35) showMech('🪨 CRAMPED SPACE (+75% CRUSH!) · KITE BOSS TO OPEN GROUND', '#ff7a5a');
      else if (boss.phase >= 4) showMech('🌋 ERUPTING MAGMA FISSURES · WEAVE BETWEEN SPOKES!', '#ff4a4a');
      else hideMech();
    }

    // ---- Mechanic Cooldowns ----
    // 1. Obsidian Pillar Eruption (Phase 1 & 2 — creates physical cover for Cataclysm!)
    S.pillarCd -= dt;
    if (S.pillarCd <= 0 && S.pillars.filter((p) => !p.dead).length < 3) {
      S.pillarCd = 19;
      const picks = living.slice(0, 3);
      for (const h of picks) {
        const a = Math.atan2(h.z - boss.z, h.x - boss.x);
        const px = boss.x + Math.cos(a) * Math.max(4.5, Math.min(8.5, dist(boss.x, boss.z, h.x, h.z)));
        const pz = boss.z + Math.sin(a) * Math.max(4.5, Math.min(8.5, dist(boss.x, boss.z, h.x, h.z)));
        if (walkAt(px, pz)) spawnObsidianPillar(px, pz);
      }
    }

    // 2. Lethal Seismic Frontal Cleave (Real Erupting Volcanic Cone Wedge + Chunks + Magma Pool + Cave-In Crush!)
    if (S.cleavePending) {
      S.cleavePending.left -= dt;
      if (S.cleavePending.zone) S.cleavePending.zone.fill = Math.min(1, 1 - S.cleavePending.left / 1.65);
      if (S.cleavePending.left <= 0) {
        const { x: cx0, z: cz0, ang: cAng } = S.cleavePending;
        S.cleavePending.zone?.end(); windKick(boss);
        S.cleavePending = null;
        const cy = gy(cx0, cz0);
        const crush = triggerCaveInBonus(boss, living);
        setSchool('earth');
        eruptCone(g, V(boss.x, cy, boss.z), cAng, 0.55, 1.5, 7.6, { speed: 18 });
        ring(V(cx0, cy + 0.15, cz0), { r: 4.8, color: 0xff8a3a, life: 0.6, mult: 3.8 });
        chunks(V(cx0, cy + 0.3, cz0), V(0, 1, 0), { n: 18, speed: 10, colors: [0x2a2230, 0x524658, 0xff6a2a] });
        spawnMagmaPool(cx0, cz0, 3.2, 16);
        (sfx.bossSlam || sfx.boom)?.({ x: cx0, z: cz0 }); shake(0.6);
        for (const h of livingInArena(boss)) {
          if (dist(h.x, h.z, cx0, cz0) <= 4.2) hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.62 * crush), boss, 'cleave');
        }
      }
    }
    S.cleaveCd -= dt;
    if (S.cleaveCd <= 0 && !S.cleavePending) {
      S.cleaveCd = boss.phase >= 4 ? 7.0 : 10.5;
      const fwdX = Math.sin(boss.ry || 0), fwdZ = Math.cos(boss.ry || 0);
      const cx0 = boss.x + fwdX * 4.2, cz0 = boss.z + fwdZ * 4.2, cy = gy(cx0, cz0);
      setSchool('earth');
      tremble(g, () => { const p = blob(V(cx0, cy, cz0), 3.8)(); p.y = cy; return p; }, { n: 26, dur: 1.65, lift: 0.85 });
      S.cleavePending = { x: cx0, z: cz0, ang: Math.atan2(fwdX, fwdZ), left: 1.65 };
      S.cleavePending.zone = addDanger({ x: cx0, z: cz0, r: 4.2, col: 0xff5a1a });
      callout(boss, '⚠ SEISMIC CLEAVE', '#ff8a3a', 1.65);
    }

    // 3. Phase 2+ Line-of-Sight Cataclysm & Multi-Elemental Raid Powers (Fire from Heaven / Glacial Freeze / Mind Tether!)
    if (boss.phase >= 2 && S.pillars.some((p) => !p.dead)) {
      S.cataCd -= dt;
      if (S.cataCd <= 0) {
        S.cataCd = 24;
        const x = boss.x, z = boss.z;
        S.cataclysm = { x, z, t: 0, dur: 4.5, safePainted: false };
        // the whole arena fills red; only the shadow behind a pillar is safe
        S.cataclysm.zone = addDanger({
          x, z, r: CATACLYSM_RADIUS, col: 0xff3a12, label: 'LEAVE THE BLAST OR TAKE COVER!',
          test: (hx, hz) => dist(hx, hz, x, z) <= CATACLYSM_RADIUS && !isBehindPillar(x, z, hx, hz, S.pillars),
          exit: (hx, hz) => {
            const dx = hx-x, dz = hz-z, d0 = Math.hypot(dx,dz), edge = CATACLYSM_RADIUS + 0.6;
            let best = [x + (d0 ? dx/d0 : 1)*edge, z + (d0 ? dz/d0 : 0)*edge], bd = dist(hx,hz,...best);
            for (const p of S.pillars) { if (p.dead) continue; const sp = hideSpotBehindPillar(x, z, p), d = dist(hx, hz, sp.x, sp.z); if (d < bd) { bd = d; best = [sp.x, sp.z]; } }
            return best;
          },
        });
        callout(boss, '⚠ CATACLYSM · HIDE!', '#ff5a2a', 4.5);
        sfx.rumble?.();
      }
    }
    if (boss.phase >= 2 && !S.cataclysm && !S.soak) {
      S.elemCd = (S.elemCd ?? 8.5) - dt;
      if (S.elemCd <= 0) {
        S.elemCd = boss.phase >= 4 ? 10.5 : 13.5;
        const pickElem = boss.phase === 2 ? (Math.random() < 0.55 ? 'fire' : 'ice') : (['fire', 'ice', 'void'][Math.floor(Math.random() * 3)]);
        const gId = S.gen;
        if (pickElem === 'fire' && cx.dropBurningMeteor) {
          toast?.('<b style="color:#ff7a3a">☄️ COLOSSUS: BRIMSTONE RAIN!</b> · Dodge the falling craggy meteors!', '#ff7a3a');
          callout(boss, '☄ BRIMSTONE RAIN', '#ff7a3a', 1.8);
          living.slice(0, 4).forEach((h, idx) => {
            const tx = h.x + rand(-1.2, 1.2), tz = h.z + rand(-1.2, 1.2);
            let wt = idx * 0.32;
            spawn({ update(dt2) {
              if (gId !== S.gen || !S.boss || S.boss.state === 'dead') return false;
              wt -= dt2; if (wt > 0) return true;
              cx.dropBurningMeteor(tx, tz, { r: 3.0, fallDur: 1.35, sc: 1.1, friendly: false, active: () => gId === S.gen && S.boss === boss && boss.state !== 'dead', onImpact: (ix, iz) => {
                if (gId !== S.gen) return;
                spawnMagmaPool(ix, iz, 2.5, 10);
                for (const h2 of livingInArena(boss)) if (dist(h2.x, h2.z, ix, iz) <= 3.1) hurtHeroByBoss?.(h2.P, Math.round(h2.P.H.max * 0.34), boss, 'brimstone');
              } });
              return false;
            } });
          });
        } else if (pickElem === 'ice') {
          toast?.('<b style="color:#62d4ff">❄️ COLOSSUS: GLACIAL PULSE!</b> · Move >7.5u out or behind cover!', '#62d4ff');
          callout(boss, '❄ GLACIAL PULSE', '#7fe8ff', 1.5);
          S.pulse = { left: 1.5, dur: 1.5 };
          S.pulse.zone = addDanger({
            x: boss.x, z: boss.z, r: 7.4, col: 0x2aa8ff, label: 'GET OUT OF THE FROST!',
            follow: () => S.boss && { x: S.boss.x, z: S.boss.z },
            test: (x, z) => !!S.boss && dist(x, z, S.boss.x, S.boss.z) <= 7.4 && !isBehindPillar(S.boss.x, S.boss.z, x, z, S.pillars),
          });
          let wt = 1.5;
          spawn({ update(dt2) {
            if (gId !== S.gen || !S.boss || S.boss.state === 'dead') return false;
            wt -= dt2;
            if (S.pulse) { S.pulse.left = Math.max(0, wt); S.pulse.zone.fill = Math.min(1, 1 - wt / 1.5); }
            if (wt > 0) return true;
            S.pulse?.zone.end(); S.pulse = null; windKick(boss);
            ring(V(boss.x, by + 0.16, boss.z), { r: 7.4, color: 0x62d4ff, life: 0.7, mult: 3.8 });
            sfx.ice?.({ x: boss.x, z: boss.z });
            for (const h2 of livingInArena(boss)) {
              if (dist(h2.x, h2.z, boss.x, boss.z) <= 7.4 && !isBehindPillar(boss.x, boss.z, h2.x, h2.z, S.pillars)) {
                h2.P.H.lock = Math.max(h2.P.H.lock, 2.0);
                hurtHeroByBoss?.(h2.P, Math.round(h2.P.H.max * 0.24), boss, 'glacial_pulse');
                floater?.(h2.x, gy(h2.x, h2.z) + 1.9, h2.z, '❄️ FROZEN!', '#7fe8ff', 1.25);
              }
            }
            return false;
          } });
        } else if (pickElem === 'void' && living.length) {
          const h0 = living[Math.floor(Math.random() * living.length)];
          toast?.('<b style="color:#c87bff">🧠 COLOSSUS: VOID TETHER!</b> · Target sprint >11u away to break!', '#c87bff');
          callout(boss, '🧠 VOID TETHER', '#c87bff', 1.8);
          let vt = 0, arcAcc = 0;
          spawn({ update(dt2) {
            if (gId !== S.gen || !S.boss || S.boss.state === 'dead' || h0.P.H.dead) return false;
            const pe = posOf(h0.P); if (!pe) return false;
            vt += dt2; arcAcc += dt2;
            if (dist(boss.x, boss.z, pe.x, pe.z) > 11) {
              floater?.(pe.x, gy(pe.x, pe.z) + 1.9, pe.z, '✦ SNAPPED!', '#7dffa0', 1.2);
              return false;
            }
            if (arcAcc >= 0.12) {
              arcAcc = 0;
              lightning(V(boss.x, by + 2.2, boss.z), V(pe.x, gy(pe.x, pe.z) + 1.1, pe.z), { color: 0xc87bff, thick: 0.1 });
            }
            if (vt >= 1.8) {
              h0.P.H.lock = Math.max(h0.P.H.lock, 2.2);
              hurtHeroByBoss?.(h0.P, Math.round(h0.P.H.max * 0.26), boss, 'void_tether');
              floater?.(pe.x, gy(pe.x, pe.z) + 1.9, pe.z, '🧠 CHARMED!', '#e08aff', 1.25);
              return false;
            }
            return true;
          } });
        }
      }
    }

    // 4. Phase 3+ Astral Meteor Soak (Sculpted Craggy Burning Basalt Meteor + Light Column!)
    if (boss.phase >= 3 && !S.soak) {
      S.soakCd -= dt;
      if (S.soakCd <= 0) {
        S.soakCd = 20;
        const pick = living[Math.floor(Math.random() * living.length)];
        const sx = (boss.x + pick.x) * 0.5, sz = (boss.z + pick.z) * 0.5, sy = gy(sx, sz);
        const meteor = new THREE.Group();
        const rockG = new THREE.IcosahedronGeometry(1.15, 2);
        const pos = rockG.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const px = pos.getX(i), py2 = pos.getY(i), pz = pos.getZ(i);
          const n = 0.8 + 0.36 * Math.abs(Math.sin(px * 4.1 + py2 * 3.2) * Math.cos(pz * 3.7 - px * 2.1));
          pos.setXYZ(i, px * n, py2 * n, pz * n);
        }
        rockG.computeVertexNormals();
        meteor.add(new THREE.Mesh(rockG, new THREE.MeshStandardMaterial({ color: 0x241612, emissive: 0xff4510, emissiveIntensity: 1.5, roughness: 0.9, flatShading: true })));
        meteor.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.92, 1), new THREE.MeshBasicMaterial({ color: 0xffbb3a })));
        meteor.position.set(sx, sy + 36, sz);
        g.add(meteor);
        const tr = fireTrail({ size: 0.85, color: 0xff6a10 });
        tr.head.set(sx, sy + 36, sz);
        const col = lightColumn(g, { pos: V(sx, sy, sz), r: 1.3, h: 28, color: 0xffb83a, gain: 0.42 });
        S.soak = { x: sx, z: sz, r: 4.0, t: 0, dur: 4.0, meteor, tr, col };
        // a gold "stack here" decal (safe to stand in); heroes outside get a gold arrow pointing in
        S.soak.zone = addDanger({ x: sx, z: sz, r: 4.0, col: 0xffc83a, want: true, label: 'STACK HERE!' });
        callout(boss, '☄ METEOR · STACK UP!', '#ffd34d', 4.0);
        setSchool('fire');
        tremble(g, () => { const p = blob(V(sx, sy, sz), 4.0)(); p.y = sy; return p; }, { n: 20, dur: 3.9, lift: 0.55 });
        sfx.horn?.();
      }
    }
  };

  // Smart AI Raid Directive: executes pillars, soaks, crystals, magma avoidance & kiting!
  const aiDirective = (P, pos) => {
    const boss = S.boss;
    if (!boss || boss.state === 'dead' || !pos || dist(pos.x, pos.z, boss.x, boss.z) > 28) return null;
    if (S.cataclysm) {
      const zone = S.cataclysm.zone;
      if (!zone.test(pos.x, pos.z)) return { x: pos.x, z: pos.z, label: 'Clear of Cataclysm' };
      const [x,z] = zone.exit(pos.x, pos.z);
      return { x, z, label: 'Escaping Cataclysm!' };
    }
    if (S.soak) return { x: S.soak.x, z: S.soak.z, label: 'Soaking Astral Meteor!' };
    const crys = S.crystals.filter((c) => !c.dead).sort((a, b) => dist(pos.x, pos.z, a.x, a.z) - dist(pos.x, pos.z, b.x, b.z))[0];
    if (crys) return { x: crys.x, z: crys.z, label: 'Breaking Power Crystal!' };
    const inPool = S.pools.find((pl) => dist(pos.x, pos.z, pl.x, pl.z) <= pl.r + 0.4);
    if (inPool) {
      const dx = pos.x - inPool.x, dz = pos.z - inPool.z, l = Math.hypot(dx, dz) || 1;
      return { x: inPool.x + (dx / l) * (inPool.r + 2.2), z: inPool.z + (dz / l) * (inPool.r + 2.2), label: 'Dodging magma pool!' };
    }
    return null;
  };

  const api = { tick, reset, hitNearbyCrystal, isShielded, dmgTakenMul, phaseFloorRatio, aiDirective, state: S };
  window.__raid = api; // dev/test hook (FX checks)
  return api;
};
