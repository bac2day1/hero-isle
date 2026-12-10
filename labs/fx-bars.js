// Bars and name cards: heroes get crisp HTML name cards, buildings and mobs get thin camera-facing bars that only appear when useful.
import {
  THREE, S, rand, clamp, lerp, V, hot, scene, camera, stage, inst, char, onTick, spawn, after, sparks, ring, flash, puff,   explosion, popText, sfx, shake, debris, tint, handBone, wpos,
} from '../client/fx-core.js';
import { entomb } from '../client/fx-grave.js';

const GREEN = new THREE.Color(0x57d66b), AMBER = new THREE.Color(0xf2c744), RED = new THREE.Color(0xe5484d);
const hpColor = (f, out) => (f > 0.5 ? out.copy(AMBER).lerp(GREEN, (f - 0.5) * 2) : out.copy(RED).lerp(AMBER, f * 2));
const geo = new THREE.PlaneGeometry(1, 1); geo.translate(0.5, 0, 0);
const plane = (col, order) => { const m = new THREE.MeshBasicMaterial({ color: col, toneMapped: false, transparent: true, depthTest: false, depthWrite: false }); const o = new THREE.Mesh(geo, m); o.renderOrder = 900 + order; return o; };

// A flat bar: dark frame, pale "chip" that drains after a hit, and the coloured fill. Ticks mark every quarter on big bars.
class Bar {
  constructor(w, h, { color = null, ticks = false, pips = 0 } = {}) {
    this.w = w; this.h = h; this.fixed = color; this.g = new THREE.Group();
    this.back = plane(0x090c14, 0); this.back.scale.set(w + 0.05, h + 0.05, 1); this.back.position.x = -w / 2 - 0.025;
    this.chip = plane(0xfff0c0, 1); this.fill = plane(0xffffff, 2);
    this.g.add(this.back, this.chip, this.fill);
    for (const o of [this.chip, this.fill]) { o.scale.y = h; o.position.x = -w / 2; }
    this.ticks = [];
    if (ticks) for (const q of [0.25, 0.5, 0.75]) { const t = plane(0x090c14, 3); t.scale.set(0.012, h, 1); t.position.set(-w / 2 + w * q, 0, 0); this.g.add(t); this.ticks.push(t); }
    this.pips = [];
    for (let i = 0; i < pips; i++) { const p = plane(0xffd27a, 2); const pw = (w - 0.04 * (pips - 1)) / pips; p.scale.set(pw, h, 1); p.position.set(-w / 2 + i * (pw + 0.04), 0, 0); this.g.add(p); this.pips.push(p); }
    if (pips) { this.chip.visible = false; this.fill.visible = false; }
    this.shown = 1; this.chipV = 1; this.hold = 0; this.flashT = 0; this.alpha = 1; this.target = 1; this.col = new THREE.Color();
  }
  set(f) { f = clamp(f); if (f < this.target - 0.001) { this.hold = 0.45; this.flashT = 1; if (this.chipV < this.target) this.chipV = this.target; } else if (f > this.target + 0.001) this.flashT = 0.7; this.target = f; }
  update(dt, t = 0) {
    this.shown = this.target < this.shown ? this.target : lerp(this.shown, this.target, 1 - Math.exp(-dt * 7));
    this.hold -= dt; if (this.hold <= 0) this.chipV = Math.max(this.shown, this.chipV - dt * 0.8);
    this.chipV = Math.max(this.chipV, this.shown);
    this.fill.scale.x = Math.max(0.0001, this.w * this.shown); this.chip.scale.x = Math.max(0.0001, this.w * this.chipV);
    this.flashT = Math.max(0, this.flashT - dt * 5);
    const c = this.fixed ? this.col.set(this.fixed) : hpColor(this.shown, this.col);
    const low = !this.fixed && this.target < 0.25 && this.target > 0 ? 0.5 + 0.5 * Math.sin(S.time * 9) : 0;
    this.fill.material.color.copy(c).lerp(new THREE.Color(1, 1, 1), this.flashT * 0.8).lerp(new THREE.Color(1, 0.25, 0.25), low * 0.5);
    this.chip.material.opacity = this.alpha; this.fill.material.opacity = this.alpha; this.back.material.opacity = this.alpha * 0.85;
    for (const o of this.ticks) o.material.opacity = this.alpha * 0.8;
    for (const p of this.pips) p.material.opacity = this.alpha;
  }
  setPips(n) { this.pips.forEach((p, i) => { p.material.color.set(i < n ? 0xffd27a : 0x2a2f3c); }); }
  dispose() { this.g.traverse((o) => { if (o.material) o.material.dispose(); }); }
}

const hammerTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#241a12'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill(); x.lineWidth = 6; x.strokeStyle = '#ff9a3c'; x.stroke();
  x.save(); x.translate(64, 64); x.rotate(-0.7); x.fillStyle = '#c68642'; x.fillRect(-5, -26, 10, 62); x.fillStyle = '#c9d2de'; x.fillRect(-26, -38, 52, 22); x.fillStyle = '#8a97a8'; x.fillRect(-26, -26, 52, 6); x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();

export default async function bars(ctx) {
  const { scenes, setStep, wait, mkEnemy, hit, enemies } = ctx;
  const g = new THREE.Group(); scene.add(g); g.visible = false;
  const ui = document.createElement('div'); ui.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;display:none'; stage.appendChild(ui);
  const css = document.createElement('style');
  css.textContent = `
  .hc{position:absolute;transform:translate(-50%,-100%);width:108px;font:600 10px/1 system-ui,sans-serif;color:#fff;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))}
  .hc .top{display:flex;align-items:center;gap:4px;background:rgba(12,16,26,.86);border-radius:6px 6px 0 0;padding:3px 5px 3px 0;border-left:4px solid var(--team)}
  .hc .lv{background:var(--team);color:#0b0f18;font-weight:800;border-radius:0 5px 5px 0;padding:2px 4px;margin-left:-1px;font-size:9px}
  .hc .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;letter-spacing:.02em}
  .hc .ic{font-size:10px;opacity:.9}
  .hc .bxbar{position:relative;height:9px;background:#090c14;border-left:4px solid var(--team);overflow:hidden}
  .hc .bxbar i{position:absolute;left:0;top:0;bottom:0}
  .hc .bxbar .bxchip{background:#fff0c0}
  .hc .bxbar em{position:absolute;right:3px;top:0;font:700 7px/9px system-ui;font-style:normal;text-shadow:0 1px 1px #000}
  .hc .mp{height:5px;background:#090c14;border-left:4px solid var(--team);border-radius:0 0 0 0;overflow:hidden;position:relative}
  .hc .mp i{position:absolute;left:0;top:0;bottom:0;background:#4aa3ff}
  .hc .foot{height:2px;background:var(--team);opacity:.8;margin-left:0;border-radius:0 0 4px 4px}
  .hc.you{width:122px}.hc.you .nm{font-weight:800}
  .hc .you-t{position:absolute;left:50%;top:-11px;transform:translateX(-50%);font:800 8px/1 system-ui;background:#ffd34d;color:#241a12;border-radius:3px;padding:1px 4px;letter-spacing:.08em}
  .hc.low .top,.hc.low .bxbar{animation:lowp .7s ease-in-out infinite}
  @keyframes lowp{50%{box-shadow:inset 0 0 0 9px rgba(229,72,77,.55)}}
  .hc.down{filter:grayscale(1) drop-shadow(0 2px 3px rgba(0,0,0,.55));opacity:.85}
  .hc .rv{display:none;position:absolute;left:0;right:0;top:-1px;bottom:-3px;background:rgba(10,12,20,.8);border-radius:6px;text-align:center;font:800 10px/1.5 system-ui;color:#9fe3a8;padding-top:5px;box-sizing:border-box}
  .hc .rv small{display:block;font:600 8px/1.1 system-ui;color:#cfd8ea;letter-spacing:.05em}
  .hc.down .rv{display:block}
  .hud{position:absolute;left:10px;top:34px;width:178px;font:600 10px/1 system-ui,sans-serif;color:#fff;background:rgba(12,16,26,.78);border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:7px 8px;backdrop-filter:blur(3px)}
  .hud .r{display:flex;justify-content:space-between;margin-bottom:4px}.hud .b{height:12px;background:#090c14;border-radius:4px;position:relative;overflow:hidden;margin-bottom:5px}
  .hud .b i{position:absolute;left:0;top:0;bottom:0}.hud .b em{position:absolute;left:5px;top:0;font:800 9px/12px system-ui;font-style:normal;text-shadow:0 1px 1px #000}
  .hud .xp{height:3px;background:#090c14;border-radius:2px;overflow:hidden}.hud .xp i{display:block;height:100%;background:#c79bff}
  .boss{position:absolute;left:50%;top:8px;transform:translateX(-50%);width:240px;text-align:center;font:800 10px/1 system-ui;color:#fff;letter-spacing:.12em;text-shadow:0 1px 3px #000;display:none}
  .boss .b{height:11px;background:#090c14;border:2px solid #3a2a2a;border-radius:3px;position:relative;margin-top:3px;overflow:hidden}
  .boss .b i{position:absolute;left:0;top:0;bottom:0}.boss .b u{position:absolute;top:0;bottom:0;width:2px;background:#090c14}
  `;
  document.head.appendChild(css);

  // ---------------- heroes
  const TEAM = { blue: '#58a6ff', red: '#ff6a6a', gold: '#ffd34d' };
  const HEROES = [
    { name: 'GRTaylor', cls: '🛡', file: 'Knight.glb', h: 1.75, lvl: 7, max: 220, mp: 60, team: 'blue', x: -3.9, you: true },
    { name: 'Moonbow', cls: '🏹', file: 'Ranger.glb', h: 1.7, lvl: 6, max: 150, mp: 80, team: 'blue', x: -1.3 },
    { name: 'Arcana_Q', cls: '✦', file: 'Mage.glb', h: 1.7, lvl: 8, max: 120, mp: 160, team: 'blue', x: 1.3 },
    { name: 'BOT Pip', cls: '🤖', file: 'Rogue.glb', h: 1.65, lvl: 5, max: 140, mp: 90, team: 'gold', x: 3.9, bot: true },
  ];
  for (const H of HEROES) {
    H.c = await char(H.file, H.h); H.c.wrap.position.set(H.x, 0, 3.6); H.c.play('Idle_A'); g.add(H.c.wrap);
    H.hp = H.max; H.mpv = H.mp; H.shownHp = 1; H.chip = 1; H.shownMp = 1; H.hold = 0; H.downT = 0;
    const d = document.createElement('div'); d.className = 'hc' + (H.you ? ' you' : ''); d.style.setProperty('--team', TEAM[H.team]);
    d.innerHTML = `${H.you ? '<span class="you-t">YOU</span>' : ''}<div class="top"><span class="lv">${H.lvl}</span><span class="nm">${H.name}</span><span class="ic">${H.cls}</span></div><div class="bxbar"><i class="bxchip"></i><i class="bxfill"></i><em></em></div><div class="mp"><i></i></div><div class="foot"></div><div class="rv"></div>`;
    ui.appendChild(d); H.el = d; H.q = { chip: d.querySelector('.bxchip'), fill: d.querySelector('.bxfill'), em: d.querySelector('em'), mp: d.querySelector('.mp i'), rv: d.querySelector('.rv') };
  }
  const you = HEROES[0];
  const hud = document.createElement('div'); hud.className = 'hud'; hud.style.display = 'none';
  hud.innerHTML = `<div class="r"><b>${you.name}</b><span>LV ${you.lvl} 🛡</span></div><div class="b"><i class="bxchip" style="background:#fff0c0"></i><i class="bxfill"></i><em></em></div><div class="b" style="height:8px"><i class="mp" style="background:#4aa3ff"></i></div><div class="xp"><i style="width:62%"></i></div>`;
  stage.appendChild(hud);
  const hq = { chip: hud.querySelector('.bxchip'), fill: hud.querySelector('.bxfill'), em: hud.querySelector('.b em'), mp: hud.querySelector('.mp') };
  const col = new THREE.Color(), cssCol = (f) => '#' + hpColor(f, col).getHexString();

  const hurt = (H, n) => { if (H.downT > 0) return; H.hp = Math.max(0, H.hp - n); H.hold = 0.45; H.el.animate([{ transform: 'translate(-50%,-100%) scale(1.07)' }, { transform: 'translate(-50%,-100%) scale(1)' }], { duration: 160 }); popText(wp(H).add(V(0, 0.5, 0)), '-' + n, { color: '#ff6a6a', size: 0.6 }); sfx.thud(); sparks(wp(H), { n: 10, speed: 4, color: 0xff6a6a, mult: 5 }); H.c.play('Hit_A', { once: true, fade: 0.05 }); if (H.hp <= 0) fall(H); };
  const heal = (H, n) => { if (H.downT > 0) return; H.hp = Math.min(H.max, H.hp + n); popText(wp(H).add(V(0, 0.5, 0)), '+' + n, { color: '#7dffa0', size: 0.6 }); sfx.chime(); ring(V(H.x, 0.06, 3.6), { r: 1.3, color: 0x7dffa0, life: 0.5 }); sparks(wp(H), { n: 14, speed: 2.5, dir: V(0, 1, 0), cone: 0.5, color: 0x9dffb8, mult: 5, life: 1, grav: -1 }); };
  const spend = (H, n) => { H.mpv = Math.max(0, H.mpv - n); H.mflash = 1; sparks(wp(H).add(V(0.3, 0.2, 0)), { n: 8, speed: 3, color: 0x4aa3ff, mult: 6 }); sfx.zap(); };
  const wp = (H) => V(H.x, H.h * 0.8, 3.6);
  // The whole death: fall, get swallowed by the ground, tombstone with a hovering marker, wait for an ally's rez (or the timer), climb back out.
  const FALL_TIME = 30;
  const fall = (H) => {
    H.downT = FALL_TIME; H.gen = (H.gen || 0) + 1; const gen = H.gen; H.c.play('Death_A', { once: true, fade: 0.05 }); H.rez = 0; H.rescuer = null;
    after(1.0, () => { if (H.gen === gen && H.downT > 0 && !H.tomb) H.tomb = entomb(H.c.wrap); });
  };
  const backToLife = (H, hpK) => { H.downT = 0; H.rez = 0; H.rescuer = null; H.tomb = null; H.hp = Math.round(H.max * hpK); H.chip = H.hp / H.max; H.c.wrap.visible = true; H.c.wrap.position.y = 0; H.c.play('Idle_A', { fade: 0.2 }); };
  const reset = (H) => { H.gen = (H.gen || 0) + 1; H.tomb?.dispose(); H.tomb = null; H.c.wrap.visible = true; H.c.wrap.position.set(H.x, 0, 3.6); H.rez = 0; H.rescuer = null; H.downT = 0; };
  // an ally runs over, channels, and the hero climbs out
  const rescue = async (H, R) => {
    if (!H.tomb || H.downT <= 0 || H.rescuer) return; const gen = H.gen, T = H.tomb; R = R || HEROES.filter((x) => x !== H && x.downT <= 0).sort((a, b) => Math.abs(a.x - H.x) - Math.abs(b.x - H.x))[0]; if (!R) return;
    H.rescuer = R; while (T.state === 'sinking' && H.gen === gen) await wait(0.1); if (H.gen !== gen) return;
    const home = R.x, goal = H.x + (R.x > H.x ? 1.7 : -1.7), w = R.c.wrap;
    R.c.play('Running_A', { fade: 0.1 });
    while (Math.abs(R.x - goal) > 0.06 && H.gen === gen) { await wait(0.03); const d = goal - R.x, st = Math.sign(d) * Math.min(Math.abs(d), 5.2 * 0.03); R.x += st; w.position.x = R.x; w.rotation.y = Math.sign(d) * Math.PI / 2; }
    if (H.gen !== gen) { R.c.play('Idle_A'); return; }
    w.rotation.y = H.x > R.x ? Math.PI / 2 : -Math.PI / 2; R.c.play('Ranged_Magic_Spellcasting', { fade: 0.15 });
    const ch = T.channel(() => wpos(handBone(R.c, 'r'))), DUR = 3.2; let a = 0;
    while (a < DUR && H.gen === gen) { await wait(0.03); a += 0.03; H.rez = a / DUR; ch.set(H.rez); }
    if (H.gen !== gen) { ch.end(); R.c.play('Idle_A'); return; }
    R.c.play('Ranged_Magic_Shoot', { once: true, fade: 0.05 });
    await T.free({ onRise: () => { H.c.play('Spawn_Ground', { once: true, fade: 0.05 }); } });
    if (H.gen !== gen) return;
    backToLife(H, 0.4); H.c.play('Spawn_Ground', { once: true, fade: 0.05 }); after(1.2, () => { if (H.downT <= 0) H.c.play('Idle_A', { fade: 0.25 }); });
    popText(wp(H).add(V(0, 0.8, 0)), 'REVIVED', { color: '#9fe3a8', size: 0.6 });
    R.c.play('Running_A', { fade: 0.1 });
    while (Math.abs(R.x - home) > 0.06 && H.gen === gen) { await wait(0.03); const d = home - R.x; R.x += Math.sign(d) * Math.min(Math.abs(d), 5.2 * 0.03); w.position.x = R.x; w.rotation.y = Math.sign(d) * Math.PI / 2; }
    w.rotation.y = 0; R.c.play('Idle_A', { fade: 0.15 });
  };
  // the timer ran out and nobody came: the stone sinks away and the hero respawns (at base in the game; right here in the lab)
  const respawnNoRez = (H) => {
    const T = H.tomb; T?.crumble(); H.gen++; backToLife(H, 0.4); H.c.play('Spawn_Ground', { once: true, fade: 0.05 }); H.hold = 0;
    ring(V(H.x, 0.06, 3.6), { r: 2.4, color: 0xfff0a0, life: 0.7, mult: 3 }); flash(V(H.x, 1, 3.6), { color: 0xfff0a0, k: 6, life: 0.3, dist: 4 }); sfx.chime(); after(1.2, () => H.c.play('Idle_A', { fade: 0.25 }));
  };

  // ---------------- buildings
  const BLD = [];
  const addB = async (name, file, x, sc, hpMax, extra = {}) => {
    const o = await inst(file); o.scale.setScalar(sc); o.position.set(x, 0, -1.6); g.add(o); const bb = new THREE.Box3().setFromObject(o), top = bb.max.y;
    const b = { name, o, x, top, hp: hpMax, max: hpMax, bar: new Bar(1.35, 0.1, { ticks: true }), ...extra };
    b.bar.g.position.set(x, top + 0.3, -1.6); b.bar.g.visible = false; g.add(b.bar.g);
    if (extra.mana) { b.mbar = new Bar(1.35, 0.055, { color: 0x4aa3ff }); b.mbar.g.position.set(x, top + 0.19, -1.6); g.add(b.mbar.g); b.mbar.g.visible = false; b.mpv = 1; }
    if (extra.ammo) { b.abar = new Bar(1.35, 0.06, { pips: extra.ammo }); b.abar.g.position.set(x, top + 0.19, -1.6); g.add(b.abar.g); b.abar.g.visible = false; b.am = extra.ammo; b.abar.setPips(b.am); }
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: hammerTex, depthTest: false, transparent: true, toneMapped: false })); m.scale.setScalar(0.46); m.renderOrder = 950; m.position.set(x, top + 0.78, -1.6); m.visible = false; g.add(m); b.badge = m;
    b.show = 0; b.build = null; BLD.push(b); return b;
  };
  const cannon = await addB('Cannon tower', 'building_tower_cannon_blue.gltf', -4.6, 1.2, 300, { ammo: 5 });
  const wall = await addB('Wall', 'wall_straight.gltf', -2.5, 0.85, 400);
  const cata = await addB('Catapult tower', 'building_tower_catapult_blue.gltf', -0.5, 1.2, 300, { ammo: 3 });
  const mage = await addB('Frost tower', 'building_tower_A_blue.gltf', 1.7, 1.2, 260, { mana: true });
  const keep = await addB('Command keep', 'building_castle_blue.gltf', 4.7, 0.62, 900);
  // The wall keeps its one model. Damage shows as soot, a lean, a sag and stones knocked loose at its foot.
  const wb = new THREE.Box3().setFromObject(wall.o), wsz = wb.getSize(V()), rubble = new THREE.Group(); g.add(rubble);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x7b8088, roughness: 0.9, flatShading: true });
  let wallK = -1, rubbleN = 0;
  const wallLook = [{ tint: 1, lean: 0, sag: 0, chips: 0 }, { tint: 0.78, lean: 0.035, sag: 0.02, chips: 5 }, { tint: 0.58, lean: -0.07, sag: 0.07, chips: 12 }];
  const setWall = (k) => {
    const L = wallLook[k], w = wall.o; tint(w, L.tint); w.rotation.z = L.lean; w.position.y = -L.sag;
    if (k === wallK) return; const worse = k > wallK; wallK = k;
    if (!worse || k === 0) { rubble.clear(); rubbleN = 0; }
    for (; rubbleN < L.chips; rubbleN++) {
      const s = rand(0.06, 0.16), c = new THREE.Mesh(new THREE.BoxGeometry(s * rand(1, 1.6), s, s * rand(0.8, 1.4)), stoneMat); c.castShadow = true;
      c.position.set(wall.x + rand(-0.5, 0.5) * wsz.x, s * 0.5, -1.6 + wsz.z * 0.5 + rand(0.02, 0.28)); c.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3)); rubble.add(c);
    }
    if (worse && k > 0) { const p = V(wall.x, wsz.y * 0.5, -1.6 + wsz.z * 0.5); debris(p, { n: 14, speed: 3.5, colors: [0x7b8088, 0x5d626a], size: 0.1, life: 2.5, up: 1.2 }); puff(p, { size: 0.7, grow: 2.2, life: 1, color: 0x8a8070, rise: 0.5, a0: 0.5 }); shake(0.2); }
  };
  const frac = (b) => b.hp / b.max;
  const dmgB = (b, n) => {
    b.hp = Math.max(0, b.hp - n); b.show = 4; const p = V(b.x, b.top * 0.6, -1.6);
    puff(p, { size: 0.5, grow: 2, life: 0.8, color: 0x8a8070, rise: 0.5, a0: 0.4 }); sparks(p, { n: 8, speed: 4, color: 0xffd27a, mult: 5 }); sfx.thud(); shake(0.1);
    if (b === wall) setWall(frac(b) > 0.66 ? 0 : frac(b) > 0.33 ? 1 : 2);
  };
  const repairB = (b) => { b.hp = b.max; if (b === wall) setWall(0); ring(V(b.x, 0.06, -1.6), { r: 1.6, color: 0x9fd8ff, life: 0.6, mult: 2 }); sparks(V(b.x, b.top * 0.5, -1.6), { n: 14, speed: 3, dir: V(0, 1, 0), cone: 0.6, color: 0xd6efff, mult: 5, grav: -1 }); sfx.hammer?.(); b.show = 2.5; };

  // ---------------- mobs (the crowd) and a boss
  const crowd = [];
  const mkCrowd = async (n) => {
    clearCrowd();
    const files = ['Skeleton_Warrior.glb', 'Skeleton_Minion.glb', 'Skeleton_Rogue.glb'];
    for (let i = 0; i < n; i++) {
      const e = await mkEnemy(rand(-6.5, 6.5), rand(-10, -4.2), -Math.PI / 2, files[i % 3], 1.3, 3 + (i % 4)); e.c.wrap.rotation.y = -Math.PI / 2; g.add(e.c.wrap);
      e.bar = new Bar(0.8, 0.075); e.bar.alpha = 0; e.bar.g.visible = false; g.add(e.bar.g); e.shownT = 0; e.last = e.hp; e.elite = i % 15 === 0;
      if (e.elite) { e.hpMax = e.hp = 12; e.bar.w = 1.0; e.bar.back.scale.x = 1.05; e.last = 12; }
      crowd.push(e);
    }
  };
  const clearCrowd = () => { for (const e of crowd) { g.remove(e.c.wrap, e.bar.g); e.bar.dispose(); const i = enemies.indexOf(e); if (i >= 0) enemies.splice(i, 1); } crowd.length = 0; };
  const blast = () => {
    if (!crowd.length) return; const c = V(rand(-3, 3), 0, rand(-9, -5)); explosion(c.clone().setY(0.4), 1.2); sfx.boom(0.8); shake(0.4);
    ring(c.clone().setY(0.06), { r: 5, color: 0xffc070, life: 0.6, mult: 3 });
    for (const e of crowd) if (!e.dead && e.pos.distanceTo(c) < 3.2) hit(e, e.pos.clone().sub(c), { big: false, dmg: 4, hs: 0 });
  };
  const boss = { el: document.createElement('div'), hp: 1, shown: 1, chip: 1, hold: 0 };
  boss.el.className = 'boss'; boss.el.innerHTML = '☠ BONECRUSHER · LV 12<div class="b"><i class="bxchip" style="background:#fff0c0"></i><i class="bxfill"></i><u style="left:66%"></u><u style="left:33%"></u></div>'; stage.appendChild(boss.el);
  boss.q = { chip: boss.el.querySelector('.bxchip'), fill: boss.el.querySelector('.bxfill') };
  let bossMob = null;
  const callBoss = async () => {
    if (bossMob) { g.remove(bossMob.c.wrap, bossMob.bar.g); const i = enemies.indexOf(bossMob); if (i >= 0) enemies.splice(i, 1); }
    bossMob = await mkEnemy(0, -6.6, -Math.PI / 2, 'Skeleton_Golem.glb', 3.2, 40); bossMob.c.wrap.rotation.y = -Math.PI / 2; g.add(bossMob.c.wrap); bossMob.bar = new Bar(1, 0.1); bossMob.bar.g.visible = false; g.add(bossMob.bar.g);
    boss.hp = 1; boss.shown = 1; boss.chip = 1; boss.el.style.display = 'block'; ring(V(0, 0.06, -6.6), { r: 4, color: 0xff6a3a, life: 0.8, mult: 3 }); shake(0.5); sfx.boom(0.9);
  };
  const hitBoss = () => { if (!bossMob || bossMob.dead) return; bossMob.hpMax = 40; const k = 6; for (let i = 0; i < k; i++) { if (bossMob.hp > 1) bossMob.hp--; } boss.hold = 0.5; sparks(V(0, 2, -6.6), { n: 20, speed: 6, color: 0xffd27a, mult: 6 }); sfx.crack(); bossMob.sq.x = 0.1; };

  // ---------------- per-frame
  const proj = V(), tmp = V();
  const place = (el, wpos, w, h, dy) => { proj.copy(wpos).project(camera); el.style.left = ((proj.x * 0.5 + 0.5) * w) + 'px'; el.style.top = ((-proj.y * 0.5 + 0.5) * h + dy) + 'px'; };
  const scaleFor = (p) => clamp(camera.position.distanceTo(p) / 13, 0.7, 1.7);
  onTick((dt) => {
    if (!g.visible) { ui.style.display = 'none'; hud.style.display = 'none'; boss.el.style.display = 'none'; return; }
    ui.style.display = 'block'; hud.style.display = 'block'; if (bossMob) boss.el.style.display = 'block';
    const w = stage.clientWidth, h = stage.clientHeight;
    for (const H of HEROES) {
      H.hold -= dt; if (H.hold <= 0) H.chip = Math.max(H.hp / H.max, H.chip - dt * 0.8);
      const t = H.hp / H.max; H.chip = Math.max(H.chip, t); H.shownHp = t < H.shownHp ? t : lerp(H.shownHp, t, 1 - Math.exp(-dt * 7));
      H.mpv = Math.min(H.mp, H.mpv + dt * (H.mp * 0.04)); H.shownMp = H.mpv / H.mp < H.shownMp ? H.mpv / H.mp : lerp(H.shownMp, H.mpv / H.mp, 1 - Math.exp(-dt * 7)); H.mflash = Math.max(0, (H.mflash || 0) - dt * 4);
      const q = H.q; q.chip.style.width = (H.chip * 100) + '%'; q.fill.style.width = (H.shownHp * 100) + '%'; q.fill.style.background = cssCol(H.shownHp);
      q.em.textContent = Math.ceil(H.hp) + '/' + H.max; q.mp.style.width = (H.shownMp * 100) + '%'; q.mp.style.background = H.mflash > 0.1 ? '#bfe0ff' : '#4aa3ff';
      H.el.classList.toggle('low', t < 0.25 && t > 0); H.el.classList.toggle('down', H.downT > 0);
      if (H.downT > 0) {
        if (!H.rescuer) H.downT -= dt;
        const p = Math.round((H.rez || 0) * 100), buried = H.tomb && H.tomb.state !== 'sinking';
        q.rv.innerHTML = H.rescuer && H.rez > 0 ? `✚ REVIVING ${p}%<small>an ally is channeling</small>` : buried ? `☠ FALLEN · ${Math.max(0, Math.ceil(H.downT))}s<small>needs a rez · or respawns at base</small>` : '☠ FALLEN';
        q.rv.style.background = H.rez > 0 ? `linear-gradient(90deg,rgba(44,120,70,.92) ${p}%,rgba(10,12,20,.82) ${p}%)` : '';
        if (H.downT <= 0 && !H.rescuer) respawnNoRez(H);
      }
      place(H.el, tmp.set(H.x, (H.tomb && H.tomb.state !== 'sinking' ? H.tomb.top + 1.85 : H.h) + 0.25, 3.6), w, h, 0);
      if (H.you) { hq.chip.style.width = (H.chip * 100) + '%'; hq.fill.style.width = (H.shownHp * 100) + '%'; hq.fill.style.background = cssCol(H.shownHp); hq.em.textContent = Math.ceil(H.hp) + ' / ' + H.max; hq.mp.style.width = (H.shownMp * 100) + '%'; }
    }
    for (const b of BLD) {
      b.show = Math.max(0, b.show - dt); const f = frac(b), wanted = b.build !== null || f < 0.999 || b.show > 0 || b.pinned;
      b.bar.alpha = lerp(b.bar.alpha, wanted ? 1 : 0, 1 - Math.exp(-dt * 8)); const vis = b.bar.alpha > 0.02;
      for (const k of ['bar', 'mbar', 'abar']) if (b[k]) { b[k].g.visible = vis; b[k].alpha = b.bar.alpha; }
      const s = scaleFor(b.bar.g.position); b.bar.g.scale.setScalar(s); b.bar.g.quaternion.copy(camera.quaternion);
      if (b.mbar) { b.mbar.g.scale.setScalar(s); b.mbar.g.quaternion.copy(camera.quaternion); b.mbar.g.position.y = b.top + 0.3 - 0.11 * s; }
      if (b.abar) { b.abar.g.scale.setScalar(s); b.abar.g.quaternion.copy(camera.quaternion); b.abar.g.position.y = b.top + 0.3 - 0.11 * s; }
      b.bar.g.position.y = b.top + 0.3 * s;
      if (b.build !== null) { b.bar.fixed = 0x9fd8ff; b.bar.set(b.build); } else { b.bar.fixed = null; b.bar.set(f); }
      b.bar.update(dt); b.mbar?.update(dt); b.abar?.update(dt);
      const need = f < 0.35 && b.build === null; b.badge.visible = need; if (need) { const k = 0.46 + 0.05 * Math.max(0, Math.sin(S.time * 6)); b.badge.scale.setScalar(k * s); b.badge.position.y = b.top + 0.85 * s; b.badge.material.rotation = Math.sin(S.time * 6) * 0.12; }
      if (b.mbar) { b.mpv = Math.min(1, b.mpv + dt * 0.05); b.mbar.set(b.mpv); }
    }
    for (const e of [...crowd, ...(bossMob ? [bossMob] : [])]) {
      if (e.last !== e.hp) { if (e.hp < e.last) { e.bar.hold = 0.4; e.shownT = e === bossMob ? 0 : e.elite ? 99 : 2.6; } e.last = e.hp; }
      if (e === bossMob) { e.bar.g.visible = false; continue; }
      if (e.elite && !e.dead) e.shownT = Math.max(e.shownT, 99);
      e.shownT -= dt; const want = e.shownT > 0 && !e.dead ? 1 : 0; e.bar.alpha = lerp(e.bar.alpha, want, 1 - Math.exp(-dt * 10)); e.bar.g.visible = e.bar.alpha > 0.03;
      if (!e.bar.g.visible) continue;
      const s = scaleFor(e.pos); e.bar.g.scale.setScalar(s); e.bar.g.position.set(e.pos.x, e.pos.y + e.h + 0.28, e.pos.z); e.bar.g.quaternion.copy(camera.quaternion); e.bar.set(e.hp / e.hpMax); e.bar.update(dt);
    }
    if (bossMob) {
      const t = bossMob.hp / 40; boss.hold -= dt; if (boss.hold <= 0) boss.chip = Math.max(t, boss.chip - dt * 0.5); boss.chip = Math.max(boss.chip, t); boss.shown = t < boss.shown ? t : lerp(boss.shown, t, 0.1);
      boss.q.fill.style.width = (boss.shown * 100) + '%'; boss.q.fill.style.background = '#e5484d'; boss.q.chip.style.width = (boss.chip * 100) + '%';
    }
  });

  // ---------------- buttons
  const randHero = () => HEROES[Math.floor(rand(0, HEROES.length))];
  const nextHurt = () => { const H = HEROES.filter((x) => x.downT <= 0); return H[Math.floor(rand(0, H.length))]; };
  let zoomFar = false;
  scenes.bars = {
    group: g, title: 'Health bars and name cards',
    blurb: 'Bars have to read in a crowd without taking space. Heroes get name cards; buildings and mobs only show a bar when it matters.',
    cam: [[0, 7.4, 13.5], [0, 1.2, -0.5]],
    enter: () => { setStep(-1); },
    buttons: [
      ['— Heroes —'],
      ['💥 Hurt a hero', () => hurt(nextHurt(), Math.round(rand(25, 60)))],
      ['💚 Heal a hero', () => heal(randHero(), 50)],
      ['🔷 Spend energy', () => spend(randHero(), 40)],
      ['⚠ Low health (YOU)', () => { you.hp = Math.round(you.max * 0.18); you.hold = 0.45; you.downT = 0; }],
      ['☠ Knock out (full death)', () => { const H = HEROES[1]; if (H.downT > 0) return; hurt(H, 999); }, 'go'],
      ['✚ Ally revives (runs over, channels)', () => { const H = HEROES.find((x) => x.downT > 0); if (H) rescue(H); }, 'go'],
      ['⏱ Nobody came: timer runs out', () => { const H = HEROES.find((x) => x.downT > 0 && !x.rescuer); if (H) H.downT = 0.01; }],
      ['♻ Full health', () => HEROES.forEach((H) => { reset(H); H.hp = H.max; H.mpv = H.mp; H.c.play('Idle_A', { fade: 0.1 }); })],
      ['— Buildings —'],
      ['🔨 Damage buildings', () => { dmgB(cannon, 120); dmgB(wall, 250); dmgB(cata, 215); dmgB(mage, 90); dmgB(keep, 200); }, 'go'],
      ['🔧 Repair all', () => BLD.forEach(repairB)],
      ['🏗 Build progress', () => { const b = mage; b.build = 0; let a = 0; spawn({ update(dt) { a += dt; b.build = Math.min(1, a / 4); if (a >= 4) { b.build = null; b.show = 2; ring(V(b.x, 0.06, -1.6), { r: 2, color: 0x9fd8ff, life: 0.7, mult: 3 }); return false; } return true; } }); }],
      ['💣 Fire cannon (ammo)', () => { cannon.am = cannon.am > 0 ? cannon.am - 1 : 5; cannon.abar.setPips(cannon.am); cannon.show = 2.5; sfx.shot(); }],
      ['🔷 Cast frost (mana)', () => { mage.mpv = Math.max(0, mage.mpv - 0.35); mage.show = 2.5; sfx.ice(); }],
      ['📌 Pin all bars on/off', () => { const v = !BLD[0].pinned; BLD.forEach((b) => { b.pinned = v; }); }],
      ['— Crowd —'],
      ['👹 Spawn 60 mobs', () => mkCrowd(60), 'go'],
      ['💥 Blast the crowd', blast, 'go'],
      ['☠ Call the boss', callBoss], ['⚔ Hit the boss', hitBoss],
      ['🧹 Clear crowd', () => { clearCrowd(); if (bossMob) { g.remove(bossMob.c.wrap); bossMob = null; boss.el.style.display = 'none'; } }],
      ['— View —'],
      ['🔍 Zoom far / near', () => { zoomFar = !zoomFar; ctx.goCam?.(zoomFar ? [0, 15, 24] : [0, 7.4, 13.5], [0, 1.2, -0.5]); }],
    ],
    recipeTitle: 'Rules for bars in a crowd',
    recipe: [['Heroes: a card.', 'Level, name, class icon, health, energy. Team colour on the edge, YOU tag for the local player.'], ['Buildings: only when needed.', 'Hidden at full health. Appears on damage, build or selection. Hammer badge under 35%.'], ['Mobs: on hit only.', 'A thin bar for 2.6 seconds after damage. Elites keep theirs. Bosses get a top-of-screen bar with phase marks.'], ['Hits: chip it.', 'Bar drops at once, a pale chip drains after a beat, white flash on the fill.'], ['Heals and spend.', 'Heal fills smoothly with a green pulse; energy spend flickers pale blue and refills slowly.']],
    rules: ['Bars are drawn on top of everything so crowds never hide them, and keep a steady size on screen when you zoom.', 'Green to amber to red, plus a pulsing frame under 25%, so it works without reading numbers (colour-blind safe: the pulse and the shape carry the warning).', 'Knocked-out heroes grey out with a revive timer; allies can read it at a glance.'],
  };
}
