// 4-Phase WoW-Style Raid Boss Controller for Hero Isle ("The Obsidian Colossus").
// 100% physical 3D FX Lab art & telegraphs (zero flat circles):
//   P1 (100-75%): Seismic Frontal Cleave + 3D Obsidian Pillar Eruptions (pillars stay standing as cover)
//   P2 (75-50%):  Line-of-Sight Cataclysm (hide behind pillars!) + Runic Warden adds
//   P3 (50-25%):  Runic Shield (80% DR) + 3 Destructible Power Crystals + Astral Meteor Soak (stack >=50% squad)
//   P4 (25-0%):   Rotating Magma Fissure Lanes + Molten Overdrive burn!
import { THREE, V, rand, inst, sparks, debris, puff, ring, dome, flash, shake, scorch, lightning, sfx, setEmissive } from './fx-core.js';
import { setSchool, tremble, spike, eruptField, blob } from './fx-earth.js';
import { dist } from './sim/combat-rules.js';
import { isBehindPillar, hideSpotBehindPillar, inRotatingFissure, evalMeteorSoak } from './sim/raid-math.js';

export const initRaidBoss = (cx) => {
  const { g, ui, css, tileAt, gY, walkAt, banner, toast, floater, spawnAtBoss, hurtHeroByBoss, hurtBossDirect, players, posOf } = cx;

  css.textContent += `
  .rb-mech{position:absolute;left:50%;top:96px;transform:translateX(-50%);z-index:8;display:none;align-items:center;gap:10px;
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
    boss: null,
    pillars: [],   // [{ x, z, r, obj, dead }]
    crystals: [],  // [{ x, z, hp, max, obj, dead }]
    cataclysm: null, // { t, dur }
    soak: null,      // { x, z, r, t, dur }
    fissure: null,   // { ang, dur, tickAcc, group }
    cleavePending: null, // frame-tracked { x, z, left } — zero orphan setTimeout leaks!
    cleaveCd: 9,
    pillarCd: 14,
    cataCd: 12,
    soakCd: 15,
    shieldDone: false,
    vulnerableT: 0,
    shieldMesh: null,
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

  const clearPillars = (shatterFx = false) => {
    for (const p of S.pillars) {
      if (p.obj) g.remove(p.obj);
      if (shatterFx && !p.dead) {
        const y = gy(p.x, p.z);
        debris(V(p.x, y + 1.4, p.z), { n: 18, speed: 7, size: 0.22, colors: [0x2a2430, 0x453b4e, 0xff6a2a] });
        puff(V(p.x, y + 0.8, p.z), { size: 1.4, grow: 2.2, life: 1.0, color: 0x3a3240, a0: 0.5 });
      }
      p.dead = true;
    }
    S.pillars.length = 0;
  };

  const clearCrystals = () => {
    for (const c of S.crystals) { if (c.obj) g.remove(c.obj); c.dead = true; }
    S.crystals.length = 0;
    if (S.shieldMesh) { g.remove(S.shieldMesh); S.shieldMesh = null; }
  };

  const clearFissure = () => {
    if (S.fissure?.group) { g.remove(S.fissure.group); S.fissure.group = null; }
    S.fissure = null;
  };

  const makeFissureMeshes = (boss) => {
    const grp = new THREE.Group();
    const ribGeo = new THREE.BoxGeometry(10.8, 0.24, 0.72);
    const ribMat = new THREE.MeshBasicMaterial({ color: 0xff5a1a, transparent: true, opacity: 0.78, toneMapped: false });
    const coreGeo = new THREE.BoxGeometry(10.6, 0.30, 0.24);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.92, toneMapped: false });
    for (let i = 0; i < 3; i++) {
      const arm = new THREE.Group();
      const rib = new THREE.Mesh(ribGeo, ribMat); rib.position.x = 6.2;
      const core = new THREE.Mesh(coreGeo, coreMat); core.position.x = 6.2;
      arm.add(rib, core);
      arm.rotation.y = -(i * ((Math.PI * 2) / 3));
      grp.add(arm);
    }
    grp.position.set(boss.x, gy(boss.x, boss.z) + 0.14, boss.z);
    g.add(grp);
    return grp;
  };

  const reset = () => {
    clearPillars(false);
    clearCrystals();
    clearFissure();
    S.boss = null; S.cataclysm = null; S.soak = null; S.cleavePending = null;
    S.cleaveCd = 9; S.pillarCd = 14; S.cataCd = 12; S.soakCd = 15;
    S.shieldDone = false; S.vulnerableT = 0;
    hideMech();
  };

  const spawnObsidianPillar = (x, z) => {
    const y = gy(x, z);
    let obj;
    if (rockTpl) {
      obj = rockTpl.clone();
      obj.scale.set(1.55, 3.1, 1.55);
      obj.traverse((m) => {
        if (m.isMesh && m.material) {
          m.material = m.material.clone();
          m.material.color?.setHex(0x272030);
          m.material.emissive?.setHex(0x661a08);
          m.material.emissiveIntensity = 0.45;
        }
      });
    } else {
      obj = new THREE.Mesh(
        new THREE.CylinderGeometry(0.95, 1.25, 3.4, 7),
        new THREE.MeshStandardMaterial({ color: 0x261e2e, emissive: 0x5a1808, emissiveIntensity: 0.4, flatShading: true })
      );
      obj.position.y = 1.7;
    }
    obj.position.set(x, y, z);
    g.add(obj);
    setSchool('earth');
    spike(g, V(x, y, z), { h: 2.2, w: 1.1, hold: 0.35 });
    debris(V(x, y + 0.5, z), { n: 12, speed: 5, size: 0.16, colors: [0x2a2430, 0xff6a2a] });
    sfx.thud?.();
    S.pillars.push({ x, z, r: 1.2, obj, dead: false });
  };

  const spawnShieldCrystals = (boss, squadCount) => {
    clearCrystals();
    const count = squadCount <= 1 ? 2 : 3;
    const hpEach = Math.round(1600 + squadCount * 750);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + 0.4;
      const cx0 = boss.x + Math.cos(a) * 6.8, cz0 = boss.z + Math.sin(a) * 6.8;
      const y = gy(cx0, cz0);
      let obj;
      if (gemTpl) {
        obj = gemTpl.clone();
        obj.scale.setScalar(2.4);
        obj.traverse((m) => {
          if (m.isMesh && m.material) {
            m.material = m.material.clone();
            m.material.color?.setHex(0x9b5cff);
            m.material.emissive?.setHex(0xb874ff);
            m.material.emissiveIntensity = 0.85;
          }
        });
      } else {
        obj = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.95, 0),
          new THREE.MeshStandardMaterial({ color: 0xa66eff, emissive: 0xb874ff, emissiveIntensity: 0.9, flatShading: true })
        );
      }
      obj.position.set(cx0, y + 1.35, cz0);
      g.add(obj);
      ring(V(cx0, y + 0.2, cz0), { r: 2.2, color: 0xb874ff, life: 0.8, mult: 3 });
      S.crystals.push({ x: cx0, z: cz0, hp: hpEach, max: hpEach, obj, dead: false, id: i + 1 });
    }
    S.shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.5, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xa060ff, transparent: true, opacity: 0.24, wireframe: true, toneMapped: false })
    );
    S.shieldMesh.position.set(boss.x, gy(boss.x, boss.z) + 1.8, boss.z);
    g.add(S.shieldMesh);
    banner('RUNIC BULWARK', '#c48bff', `Boss shielded (80% DR)! Shatter all ${count} glowing Power Crystals!`);
    sfx.gong?.();
  };

  // Called when any hero or ability deals damage near crystals — lets heroes attack & shatter crystals cleanly!
  const hitNearbyCrystal = (x, z, radius, dmg) => {
    let hit = false;
    for (const c of S.crystals) {
      if (c.dead) continue;
      if (dist(x, z, c.x, c.z) <= radius + 1.25) {
        c.hp -= dmg;
        hit = true;
        const y = gy(c.x, c.z);
        sparks(V(c.x, y + 1.2, c.z), { n: 5, speed: 4, color: 0xd0a0ff, mult: 6, life: 0.3 });
        floater?.(c.x, y + 2.2, c.z, String(Math.round(dmg)), '#d0a0ff', 1.15);
        if (c.hp <= 0) {
          c.dead = true;
          if (c.obj) g.remove(c.obj);
          ring(V(c.x, y + 0.2, c.z), { r: 3.4, color: 0xd0a0ff, life: 0.7, mult: 3.5 });
          debris(V(c.x, y + 1.1, c.z), { n: 18, speed: 7, size: 0.16, colors: [0x9b5cff, 0xffffff] });
          sfx.shatter?.();
          const left = S.crystals.filter((q) => !q.dead).length;
          if (left === 0) {
            if (S.shieldMesh) { g.remove(S.shieldMesh); S.shieldMesh = null; }
            S.vulnerableT = 5.0;
            if (S.boss) {
              S.boss.stun = Math.max(S.boss.stun || 0, 4.5);
              banner('SHIELD SHATTERED!', '#7dffa0', 'Obsidian Colossus stunned & vulnerable (+40% DMG) for 5s — BURN!');
              sfx.boom?.(0.8); shake(0.5);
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
  const dmgTakenMul = () => (isShielded() ? 0.20 : S.vulnerableT > 0 ? 1.40 : 1.0);

  const livingInArena = (boss) => {
    const out = [];
    for (const P of players()) {
      if (P.H.dead || P.extracted) continue;
      const pe = posOf(P);
      if (pe && dist(pe.x, pe.z, boss.x, boss.z) <= 24) out.push({ P, x: pe.x, z: pe.z });
    }
    return out;
  };

  // Triggered every frame for the active Raid Boss (when engaged in combat)
  const tick = (boss, dt, runState) => {
    if (!boss || boss.state === 'dead' || boss.state === 'idle' || boss.state === 'return') {
      if (S.boss === boss && (!boss || boss.state === 'dead')) reset();
      else hideMech();
      return;
    }
    S.boss = boss;
    if (runState?.milestones && !runState.milestones.bossEngage) runState.milestones.bossEngage = Math.round(runState.t);
    const ratio = boss.hp / Math.max(1, boss.max);
    const living = livingInArena(boss);
    if (!living.length) { hideMech(); return; }

    // 4-Phase transitions: 100-75% (P1), 75-50% (P2), 50-25% (P3), 25-0% (P4)
    if (boss.phase < 2 && ratio <= 0.75) {
      boss.phase = 2; boss.phaseCol = 0xff7a2a; boss.phaseGlow = 0.30;
      setEmissive(boss.c?.wrap, boss.phaseCol, boss.phaseGlow);
      if (runState?.milestones) runState.milestones.bossP2 = Math.round(runState.t);
      banner('PHASE 2 · CATACLYSM', '#ff8a3a', 'Hide behind Obsidian Pillars during Cataclysm · Runic Wardens incoming!');
      sfx.rumble?.(); shake(0.5);
      // Ensure at least 2 pillars exist immediately for LoS cover
      while (S.pillars.filter((p) => !p.dead).length < 2) {
        const a = rand(0, 6.283);
        spawnObsidianPillar(boss.x + Math.cos(a) * 6.2, boss.z + Math.sin(a) * 6.2);
      }
      spawnAtBoss?.(boss, ['warrior', 'warrior', 'mage']);
      S.cataCd = 10;
    } else if (boss.phase < 3 && ratio <= 0.50) {
      boss.phase = 3; boss.phaseCol = 0xb85cff; boss.phaseGlow = 0.38;
      setEmissive(boss.c?.wrap, boss.phaseCol, boss.phaseGlow);
      if (runState?.milestones) runState.milestones.bossP3 = Math.round(runState.t);
      if (!S.shieldDone) { S.shieldDone = true; spawnShieldCrystals(boss, living.length); }
      S.soakCd = 12;
    } else if (boss.phase < 4 && ratio <= 0.25) {
      boss.phase = 4; boss.phaseCol = 0xff2a2a; boss.phaseGlow = 0.55;
      setEmissive(boss.c?.wrap, boss.phaseCol, boss.phaseGlow);
      if (runState?.milestones) runState.milestones.bossP4 = Math.round(runState.t);
      banner('PHASE 4 · MOLTEN OVERDRIVE', '#ff4a4a', 'Rotating Lava Fissures! Weave between spokes and finish the Colossus!');
      sfx.gong?.(); shake(0.65);
      clearFissure();
      S.fissure = { ang: 0, dur: 999, tickAcc: 0, group: makeFissureMeshes(boss) };
      spawnAtBoss?.(boss, ['warrior', 'rogue', 'mage']);
    }

    if (S.vulnerableT > 0) S.vulnerableT = Math.max(0, S.vulnerableT - dt);

    // Animate Power Crystals & Lightning Tethers to Boss
    if (S.shieldMesh) {
      S.shieldMesh.position.set(boss.x, gy(boss.x, boss.z) + 1.8, boss.z);
      S.shieldMesh.rotation.y += dt * 1.4;
    }
    for (const c of S.crystals) {
      if (c.dead || !c.obj) continue;
      c.obj.rotation.y += dt * 2.2;
      if (Math.random() < dt * 5) {
        lightning(V(c.x, gy(c.x, c.z) + 1.3, c.z), V(boss.x, gy(boss.x, boss.z) + 2.0, boss.z), { color: 0xb874ff, thick: 0.08, segs: 6 });
      }
      // Passive proximity damage from heroes actively fighting near crystal so melee & ranged both crack crystals naturally
      for (const h of living) {
        if (dist(h.x, h.z, c.x, c.z) <= 8.5 && Math.random() < dt * 2.5) {
          hitNearbyCrystal(c.x, c.z, 1.5, Math.max(45, (h.P.H.dmg || 1) * 18));
          break;
        }
      }
    }

    // ---- Active Cataclysm Channel (Phase 2+: Hide behind Obsidian Pillars!) ----
    if (S.cataclysm) {
      S.cataclysm.t += dt;
      const left = Math.max(0, S.cataclysm.dur - S.cataclysm.t);
      showMech(`🔥 CATACLYSM · HIDE BEHIND A PILLAR! · ${left.toFixed(1)}s`, '#ff5a2a', (left / S.cataclysm.dur) * 100);
      if (Math.random() < dt * 18) {
        const a = rand(0, 6.283), rr = rand(2, 10);
        sparks(V(boss.x + Math.cos(a) * rr, gy(boss.x, boss.z) + 0.5, boss.z + Math.sin(a) * rr), { n: 2, speed: 5, color: 0xff6a2a, mult: 6, life: 0.5 });
      }
      if (S.cataclysm.t >= S.cataclysm.dur) {
        S.cataclysm = null;
        const by = gy(boss.x, boss.z);
        setSchool('fire');
        eruptField(g, V(boss.x, by, boss.z), 12, V(boss.x, by, boss.z), { hold: 0.65 });
        dome(V(boss.x, by, boss.z), { r: 15, color: 0xff5a2a, life: 0.7, mult: 3.5 });
        flash(V(boss.x, by + 2.5, boss.z), { color: 0xff8a3a, k: 24, life: 0.35, dist: 18 });
        shake(0.8); sfx.boom?.(0.95);
        for (const h of living) {
          if (isBehindPillar(boss.x, boss.z, h.x, h.z, S.pillars)) {
            floater?.(h.x, gy(h.x, h.z) + 1.8, h.z, 'SHIELDED!', '#7dffa0', 1.25);
          } else {
            hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.68), boss, 'cataclysm');
          }
        }
        clearPillars(true);
        S.pillarCd = 7; // Raise fresh pillars soon
      }
      return;
    }

    // ---- Active Astral Meteor Soak (Phase 3+: Stack >=50% squad inside!) ----
    if (S.soak) {
      S.soak.t += dt;
      const sk = S.soak, left = Math.max(0, sk.dur - sk.t);
      const ev = evalMeteorSoak(sk.x, sk.z, sk.r, living);
      const col = ev.passed ? '#7dffa0' : '#ffd34d';
      showMech(`☄️ METEOR SOAK (${ev.insideCount}/${ev.need} heroes) · ${left.toFixed(1)}s`, col, (left / sk.dur) * 100);
      if (Math.random() < dt * 20) {
        const a = rand(0, 6.283);
        sparks(V(sk.x + Math.cos(a) * sk.r, gy(sk.x, sk.z) + 0.25, sk.z + Math.sin(a) * sk.r), { n: 2, speed: 3.2, dir: V(0, 1, 0), cone: 0.2, color: ev.passed ? 0x7dffa0 : 0xffb83a, mult: 6, life: 0.55 });
      }
      if (sk.t >= sk.dur) {
        S.soak = null;
        const sy = gy(sk.x, sk.z);
        setSchool('fire');
        eruptField(g, V(sk.x, sy, sk.z), sk.r, V(sk.x, sy, sk.z), { hold: 0.4 });
        scorch(V(sk.x, sy - 0.05, sk.z), sk.r, 12);
        sfx.boom?.(0.8); shake(0.5);
        if (ev.passed) {
          toast?.(`<b>☄️ Astral Meteor Soaked!</b> · Squad split the blast cleanly!`, '#7dffa0');
          for (const h of ev.inside) hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.22), boss, 'soak');
        } else {
          toast?.(`<b>💥 Meteor Unsoaked!</b> · Raid-wide volcanic shockwave!`, '#ff5a4a');
          for (const h of living) hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.58), boss, 'unsoaked_meteor');
        }
      }
    }

    // ---- Phase 4 Rotating Magma Fissure Lanes (with physical 3D glowing magma ribs!) ----
    if (S.fissure && boss.phase >= 4) {
      S.fissure.ang += dt * 0.36;
      S.fissure.tickAcc += dt;
      if (S.fissure.group) {
        S.fissure.group.position.set(boss.x, gy(boss.x, boss.z) + 0.14, boss.z);
        S.fissure.group.rotation.y = -S.fissure.ang;
      }
      if (Math.random() < dt * 24) {
        const spoke = Math.floor(Math.random() * 3);
        const a = S.fissure.ang + spoke * ((Math.PI * 2) / 3);
        const rr = rand(2.2, 11.5);
        const fx = boss.x + Math.cos(a) * rr, fz = boss.z + Math.sin(a) * rr;
        sparks(V(fx, gy(fx, fz) + 0.2, fz), { n: 2, speed: 3.2, dir: V(0, 1, 0), cone: 0.25, color: 0xff5a1a, mult: 7, life: 0.45, size: 0.7 });
      }
      if (S.fissure.tickAcc >= 0.45) {
        S.fissure.tickAcc = 0;
        for (const h of living) {
          if (inRotatingFissure(boss.x, boss.z, h.x, h.z, S.fissure.ang, 3, 12, 1.05)) {
            hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.14), boss, 'fissure');
          }
        }
      }
    }

    // Status banner when no countdown mechanic is running
    if (!S.soak) {
      if (isShielded()) showMech(`🔮 RUNIC SHIELD (80% DR) · SHATTER ${S.crystals.filter((c) => !c.dead).length} POWER CRYSTALS`, '#c48bff');
      else if (S.vulnerableT > 0) showMech(`⚡ BOSS VULNERABLE (+40% DMG) · ${S.vulnerableT.toFixed(1)}s`, '#7dffa0', (S.vulnerableT / 5) * 100);
      else if (boss.phase >= 4) showMech('🌋 MOLTEN OVERDRIVE · DODGE ROTATING LAVA SPOKES!', '#ff4a4a');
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

    // 2. Seismic Frontal Cleave (frame-tracked timer — zero orphan setTimeout leaks on boss death/reset!)
    if (S.cleavePending) {
      S.cleavePending.left -= dt;
      if (S.cleavePending.left <= 0) {
        const { x: cx0, z: cz0 } = S.cleavePending;
        S.cleavePending = null;
        const cy = gy(cx0, cz0);
        setSchool('earth');
        spike(g, V(cx0, cy, cz0), { h: 2.6, w: 1.4, hold: 0.45 });
        sfx.boom?.(0.55); shake(0.35);
        for (const h of livingInArena(boss)) {
          if (dist(h.x, h.z, cx0, cz0) <= 3.8) hurtHeroByBoss?.(h.P, Math.round(h.P.H.max * 0.34), boss, 'cleave');
        }
      }
    }
    S.cleaveCd -= dt;
    if (S.cleaveCd <= 0 && !S.cleavePending) {
      S.cleaveCd = boss.phase >= 4 ? 8.5 : 12.5;
      const fwdX = Math.sin(boss.ry || 0), fwdZ = Math.cos(boss.ry || 0);
      const cx0 = boss.x + fwdX * 4.0, cz0 = boss.z + fwdZ * 4.0;
      const cy = gy(cx0, cz0);
      setSchool('earth');
      tremble(g, () => { const p = blob(V(cx0, cy, cz0), 3.4)(); p.y = cy; return p; }, { n: 22, dur: 1.7, lift: 0.65 });
      S.cleavePending = { x: cx0, z: cz0, left: 1.7 };
    }

    // 3. Phase 2+ Line-of-Sight Cataclysm
    if (boss.phase >= 2 && S.pillars.some((p) => !p.dead)) {
      S.cataCd -= dt;
      if (S.cataCd <= 0) {
        S.cataCd = 28;
        S.cataclysm = { t: 0, dur: 4.5 };
        sfx.rumble?.();
      }
    }

    // 4. Phase 3+ Astral Meteor Soak
    if (boss.phase >= 3 && !S.soak) {
      S.soakCd -= dt;
      if (S.soakCd <= 0) {
        S.soakCd = 24;
        const pick = living[Math.floor(Math.random() * living.length)];
        const sx = (boss.x + pick.x) * 0.5, sz = (boss.z + pick.z) * 0.5;
        S.soak = { x: sx, z: sz, r: 3.8, t: 0, dur: 4.0 };
        ring(V(sx, gy(sx, sz) + 0.15, sz), { r: 3.8, color: 0xffd34d, life: 4.0, mult: 3.2 });
        sfx.horn?.();
      }
    }
  };

  // Smart AI Raid Directive: tells AI teammates exactly how to execute WoW raid mechanics!
  const aiDirective = (P, pos) => {
    const boss = S.boss;
    if (!boss || boss.state === 'dead' || !pos || dist(pos.x, pos.z, boss.x, boss.z) > 26) return null;
    // 1. Highest priority: Hide behind nearest Obsidian Pillar during Cataclysm!
    if (S.cataclysm && S.pillars.some((p) => !p.dead)) {
      const bestP = S.pillars.filter((p) => !p.dead).sort((a, b) => dist(pos.x, pos.z, a.x, a.z) - dist(pos.x, pos.z, b.x, b.z))[0];
      if (bestP) {
        const spot = hideSpotBehindPillar(boss.x, boss.z, bestP);
        return { x: spot.x, z: spot.z, label: 'Hiding behind pillar!' };
      }
    }
    // 2. Stack inside Astral Meteor Soak!
    if (S.soak) {
      return { x: S.soak.x, z: S.soak.z, label: 'Soaking Astral Meteor!' };
    }
    // 3. Focus-fire Power Crystals when Boss is Shielded!
    const crys = S.crystals.filter((c) => !c.dead).sort((a, b) => dist(pos.x, pos.z, a.x, a.z) - dist(pos.x, pos.z, b.x, b.z))[0];
    if (crys) {
      return { x: crys.x, z: crys.z, label: 'Breaking Power Crystal!' };
    }
    return null;
  };

  return { tick, reset, hitNearbyCrystal, isShielded, dmgTakenMul, aiDirective, state: S };
};
