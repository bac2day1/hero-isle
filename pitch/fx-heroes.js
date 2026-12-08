// The hero roster (13 heroes in 3 classes) and the little studio that draws their portraits and the live turntable in the hero picker.
// The studio is its own small scene with its own renderer, so it never touches the world scene or its post-processing.
import { THREE, char, equip } from './fx-core.js';
import { createReel } from './fx-reel.js';

const BOW = ['bow_withString.gltf', 'l', { rot: [0, 0, Math.PI] }];
// Distinct crisp vector icon per hero (used beside every hero's name & on the left of every hero's in-game color bar)
export const HERO_ICONS = {
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>',
  hammer: '<path d="M5 20l9-9" fill="none"/><rect x="11" y="3" width="10" height="7" rx="1.5" transform="rotate(45 16 6.5)"/>',
  axe: '<path d="M5 20L15 7" fill="none"/><path d="M11 4c4.5-2 8.5 0 9.5 4.2-3.2 1.2-6.5 1.2-8.5 0z"/>',
  bow: '<path d="M6 4c8 2 12 8 12 16M6 4v16c4-1 8-1 12 0" fill="none"/><path d="M5 12h13M15 9l3 3-3 3" fill="none"/>',
  xbow: '<path d="M3 9c6-4 12-4 18 0M12 5v15M9 17l3 3 3-3" fill="none"/><circle cx="12" cy="9" r="1.3"/>',
  knife: '<path d="M5 19L17 5l2 2-11 14zM4 20l3-1"/>',
  shuriken: '<path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z"/><circle cx="12" cy="12" r="2" fill="#0d1422"/>',
  bolt: '<path d="M13 2L5 14h6l-1 8 9-13h-6z"/>',
  hex: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" fill="none"/><path d="M12 8v5M12 16h.01" fill="none"/>',
  skull: '<path d="M12 3c-5 0-8 3-8 7 0 3 1.5 4.5 3 5.5V20h10v-4.5c1.5-1 3-2.5 3-5.5 0-4-3-7-8-7z"/><circle cx="9.2" cy="11" r="1.2" fill="#0d1422"/><circle cx="14.8" cy="11" r="1.2" fill="#0d1422"/>',
  star: '<path d="M12 2l2.9 6.2 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.2 1.3-6.6L2.5 9l6.6-.8z"/>',
  leaf: '<path d="M5 19C4 9 10 4 20 4c0 10-5 16-15 15zM5 19l9-9"/>',
  drop: '<path d="M12 3s7 7.5 7 12a7 7 0 0 1-14 0c0-4.5 7-12 7-12z"/>',
};
// stats are 1-5 pips: Health, Power, Speed, Reach
export const ROSTER = [
  { cls: 'Knight', file: 'Knight.glb', icon: 'shield', peak: 'All-Game Tank', label: 'Knight', title: 'Bulwark', tag: 'The wall that walks. Everything hits the shield first.', color: '#9fd8ff', weapons: [['sword_1handed.gltf', 'r', {}], ['shield_badge_color.gltf', 'l', {}]], pose: 'Melee_1H_Attack_Chop',
    passive: { name: 'Iron Guard', icon: 'bash', desc: 'Takes 20% less damage from everything and scales with the highest HP growth.' }, basic: 'Sword Sweep', kill: 'Steel sparks fly off every kill.', stats: [5, 3, 2, 1] },
  { cls: 'Knight', file: 'Paladin.glb', icon: 'hammer', peak: 'Team Support', label: 'Paladin', title: 'Lightbringer', tag: 'Hurls a returning sun-hammer and mends allies and castle walls.', color: '#ffd27a', weapons: [['paladin_hammer.gltf', 'r', {}], ['shield_round_color.gltf', 'l', {}]], pose: 'Melee_1H_Attack_Slice_Horizontal',
    passive: { name: 'Radiant Blows', icon: 'sun', desc: 'Kills heal 3% HP. Signature R: Holy Beacon heals nearby allies & castle structures.' }, basic: 'Holy Smite', kill: 'Golden light rises from the fallen.', stats: [5, 4, 2, 3] },
  { cls: 'Knight', file: 'Barbarian.glb', icon: 'axe', peak: 'Early Surge', label: 'Barbarian', title: 'Berserker', tag: 'Dominates early waves. Gets angrier with every scratch.', color: '#ff7a5a', weapons: [['axe_2handed.gltf', 'r', {}]], pose: 'Melee_2H_Attack_Chop',
    passive: { name: 'Bloodlust', icon: 'drop', desc: 'Swings up to 35% faster as HP drops; Whirlwind recharges 18% faster.' }, basic: 'Cleave', kill: 'Enemies burst bloody and the ground stays stained.', stats: [4, 5, 3, 2] },
  { cls: 'Ranger', file: 'Ranger.glb', icon: 'bow', peak: 'Early–Mid Skirmisher', label: 'Ranger', title: 'Pathfinder', tag: 'Fastest scout & gatherer. Kites the whole island.', color: '#9dffb8', weapons: [BOW], pose: 'Ranged_Bow_Release',
    passive: { name: 'Swift Stride', icon: 'wind', desc: '+15% move speed, 20% faster harvesting, and Volley recharges 18% faster.' }, basic: 'Quick Shot', kill: 'Leaves swirl off every kill.', stats: [2, 3, 5, 5] },
  { cls: 'Ranger', file: 'Marksman.glb', icon: 'xbow', peak: 'Late Carry', label: 'Marksman', title: 'Dead Eye', tag: 'Piercing crossbow carry that deletes Warlords and Bosses late.', color: '#ffd27a', weapons: [['crossbow_2handed.gltf', 'r', {}]], pose: 'Ranged_2H_Shoot',
    passive: { name: 'Steady Aim', icon: 'eye', desc: '+16% critical chance and +20% bonus damage to Warlords, Mini-Bosses & Boss.' }, basic: 'Heavy Bolt', kill: 'A white flash punctuates every kill.', stats: [2, 5, 2, 5] },
  { cls: 'Ranger', file: 'Rogue_Hooded.glb', icon: 'knife', peak: 'Mid Spiker', label: 'Hooded Rogue', title: 'Shade', tag: 'Rapid twin knives, smoke rolls, huge mid-game tempo.', color: '#b9a6d8', weapons: [['dagger.gltf', 'r', {}], ['dagger.gltf', 'l', {}]], pose: 'Melee_Dualwield_Attack_Chop',
    passive: { name: 'Vanish', icon: 'cloud', desc: 'Roll Back recharges twice as fast and leaves a blinding smoke cloud.' }, basic: 'Throwing Knives', kill: 'Smoke curls up from every kill.', stats: [2, 4, 5, 3] },
  { cls: 'Ranger', file: 'Ninja.glb', icon: 'shuriken', peak: 'Mid Spiker', label: 'Ninja', title: 'Blur', tag: 'Three-kunai fan shredder who slips past lethal hits.', color: '#8aa0ff', weapons: [['dagger.gltf', 'r', {}]], pose: 'Melee_1H_Attack_Stab',
    passive: { name: 'Afterimage', icon: 'wind', desc: 'Dodges 15% of all incoming hits and moves 10% faster.' }, basic: 'Kunai Fan', kill: 'Shadow ink splashes where they fall.', stats: [2, 4, 5, 3] },
  { cls: 'Mage', file: 'Mage.glb', icon: 'bolt', peak: 'Late Carry', label: 'Mage', title: 'Archmage', tag: 'Scales into an apocalyptic late-game Meteor & Nova powerhouse.', color: '#c9a6ff', weapons: [['staff.gltf', 'r', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Arcane Mastery', icon: 'star', desc: 'All abilities recharge 15% faster with steep late-game spell scaling.' }, basic: 'Arcane Bolt', kill: 'Violet sparks crackle off every kill.', stats: [1, 5, 2, 4] },
  { cls: 'Mage', file: 'Witch.glb', icon: 'hex', peak: 'Team Amplifier', label: 'Witch', title: 'Hexer', tag: 'Curses whole packs so your entire team and towers hit 25% harder.', color: '#7dffc8', weapons: [['wand.gltf', 'r', {}], ['spellbook_closed.gltf', 'l', {}]], pose: 'Ranged_Magic_Spellcasting',
    passive: { name: 'Withering Hex', icon: 'hex', desc: '+25% damage to slowed foes. Signature Q: Hex Nova amps ALL team & tower damage +25%.' }, basic: 'Hex Bolt', kill: 'Green bubbles pop where they fall.', stats: [2, 4, 2, 4] },
  { cls: 'Mage', file: 'Necromancer.glb', icon: 'skull', peak: 'Late Carry', label: 'Necromancer', title: 'Soul Reaper', tag: 'Harvests souls all match to become an unstoppable late-game titan.', color: '#8dff6a', weapons: [['Skeleton_Staff.gltf', 'r', {}]], pose: 'Ranged_Magic_Spellcasting',
    passive: { name: 'Soul Harvest', icon: 'skull', desc: 'Every kill stacks +1.5% damage (up to +45%) and restores 2 HP.' }, basic: 'Soul Bolt', kill: 'A soul drifts up out of every kill.', stats: [3, 5, 2, 4] },
  { cls: 'Mage', file: 'MagicalGirl.glb', icon: 'star', peak: 'Late Carry', label: 'Spark Mage', title: 'Starcaller', tag: 'Hyper-scaling chain-lightning crit carry for huge swarms.', color: '#ff8ad8', weapons: [['wand.gltf', 'r', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Starlight', icon: 'star', desc: '+12% critical chance. Star Chain leaps to a nearby enemy for 70% damage.' }, basic: 'Star Chain', kill: 'Star bursts pop off every kill.', stats: [1, 5, 3, 4] },
  { cls: 'Mage', file: 'Druid.glb', icon: 'leaf', peak: 'Team Support', label: 'Druid', title: 'Wildwarden', tag: 'Tanky healer-caster who roots, poisons, and blooms the whole squad.', color: '#9bd05a', weapons: [['druid_staff.gltf', 'r', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Verdant Bloom', icon: 'leaf', desc: 'Regens 1.5% HP/s. Signature R: Wild Bloom heals allies +22% HP while poisoning foes.' }, basic: 'Thorn Shot', kill: 'Falling leaves drift over the fallen.', stats: [5, 3, 2, 3] },
  { cls: 'Mage', file: 'Vampire.glb', icon: 'drop', peak: 'Mid Bruiser', label: 'Vampire', title: 'Blood Count', tag: 'Frontline drain-mage who drinks whole swarms dry.', color: '#ff5a7a', weapons: [['spellbook_open.gltf', 'l', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Blood Pact', icon: 'drop', desc: 'Heals 16% of basic damage. Signature Q: Blood Nova drains packs for 35% HP.' }, basic: 'Blood Bolt', kill: 'Crimson mist hangs where they fell.', stats: [4, 4, 3, 3] },
];
export const CLASSES = ['Knight', 'Ranger', 'Mage'];
export const classKey = (cls) => ROSTER.filter((r) => r.cls === cls);
export const heroByFile = (f) => ROSTER.find((r) => r.file === f) || ROSTER[0];
export const heroIconSvg = (fileOrObj, size = 14, colorOverride = null) => {
  const r = typeof fileOrObj === 'string' ? heroByFile(fileOrObj) : (fileOrObj || ROSTER[0]);
  const c = colorOverride || r.color || '#9fd8ff', p = HERO_ICONS[r.icon] || HERO_ICONS.shield;
  return `<svg class="hi-ico" width="${size}" height="${size}" viewBox="0 0 24 24" stroke="${c}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" fill="${c}" fill-opacity=".32" style="flex:0 0 auto;vertical-align:-2px">${p}</svg>`;
};
const _icoImgCache = new Map();
export const heroIconImg = (fileOrObj, colorOverride = null) => {
  const r = typeof fileOrObj === 'string' ? heroByFile(fileOrObj) : (fileOrObj || ROSTER[0]);
  const c = colorOverride || r.color || '#9fd8ff', key = (r.icon || 'shield') + '|' + c;
  let img = _icoImgCache.get(key);
  if (!img) {
    const p = HERO_ICONS[r.icon] || HERO_ICONS.shield;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="${c}" fill-opacity=".38">${p}</svg>`;
    img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    _icoImgCache.set(key, img);
  }
  return img;
};

export const createStudio = () => {
  const W = 200, Hh = 250, dpr = Math.min(2, window.devicePixelRatio || 1);
  const sr = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  sr.setPixelRatio(dpr); sr.setSize(W, Hh); sr.setClearColor(0x000000, 0); sr.toneMapping = THREE.ACESFilmicToneMapping; sr.toneMappingExposure = 1.05;
  sr.domElement.style.cssText = 'width:100%;height:100%;display:block;cursor:grab;touch-action:none';
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(27, W / Hh, 0.1, 30);
  cam.position.set(0, 0.7, 3.1); cam.lookAt(0, 0.52, 0);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x6a7a90, 1.9));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.6); key.position.set(2, 4, 3); sc.add(key);
  const rim = new THREE.DirectionalLight(0x9fc8ff, 1.6); rim.position.set(-3, 2, -2); sc.add(rim);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.07, 40), new THREE.MeshStandardMaterial({ color: 0x3a4660, roughness: 0.7 }));
  ped.position.y = -0.04; sc.add(ped);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.012, 8, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  band.position.y = 0.0; sc.add(band);

  const E = new Map(); let cur = null, running = false, rafId = 0, drag = null, spin = 0, yaw = 0.35, onReady = () => {};
  const reel = createReel(sc); window.__reel = reel;
  const tint = (e) => { band.material.color.set(e.r.color); ped.material.color.set(e.r.color).multiplyScalar(0.28); };
  const shot = (e) => {
    const prev = cur; for (const o of E.values()) o.c.wrap.visible = false;
    e.c.wrap.position.set(0, 0, 0); e.c.wrap.scale.setScalar(1);
    e.c.wrap.visible = true; e.c.wrap.rotation.y = 0.3; e.c.mixer.sleep = false; e.c.mixer.update(0.45); tint(e); sr.render(sc, cam); e.url = sr.domElement.toDataURL('image/png');
    for (const o of E.values()) o.c.wrap.visible = o === prev; if (prev) tint(prev);
    e.c.mixer.sleep = e !== prev;
  };
  let prepP = null;
  const prep = () => prepP ||= (async () => {
    for (const r of ROSTER) {
      try {
        const c = await char(r.file, 1.0); sc.add(c.wrap);
        for (const w of r.weapons) { try { await equip(c, ...w); } catch (err) { console.warn('weapon', w[0], err); } }
        c.wrap.visible = false; c.mixer.sleep = true; c.play('Idle_A', { fade: 0 });
        const e = { r, c, url: '' }; E.set(r.file, e); shot(e); onReady(r.file);
      } catch (err) { console.warn('hero failed', r.file, err); }
    }
  })();
  const frame = (now) => {
    rafId = requestAnimationFrame(frame); if (!cur) return;
    const t = now / 1000, c = cur.c;
    c.wrap.position.set(0, 0, 0); c.wrap.scale.setScalar(1); c.wrap.visible = true;
    if (!drag) spin += 0.0035; c.wrap.rotation.y = yaw + Math.sin(spin * 1.6) * 0.5;
    sr.render(sc, cam);
    reel.frame(now); // the reel moves the hero onto its own stage for a second render; the next frame puts it back
  };
  const dn = (ev) => { drag = { x: ev.clientX }; sr.domElement.setPointerCapture?.(ev.pointerId); sr.domElement.style.cursor = 'grabbing'; };
  const mv = (ev) => { if (drag) { yaw += (ev.clientX - drag.x) * 0.012; drag.x = ev.clientX; } };
  const up = () => { if (drag) { drag = null; sr.domElement.style.cursor = 'grab'; } };
  sr.domElement.addEventListener('pointerdown', dn); sr.domElement.addEventListener('pointermove', mv); sr.domElement.addEventListener('pointerup', up); sr.domElement.addEventListener('pointercancel', up);
  return {
    prep, W, Hh, canvas: sr.domElement, reel,
    url: (file) => E.get(file)?.url || '', ready: (file) => !!E.get(file),
    onReady: (fn) => { onReady = fn; },
    show: (file) => {
      const e = E.get(file); if (cur && cur !== e) { cur.c.wrap.visible = false; cur.c.mixer.sleep = true; }
      cur = e || null; reel.use(e || null); if (!e) return; e.c.wrap.visible = true; e.c.mixer.sleep = false; e.c.play('Idle_A', { fade: 0 }); tint(e);
    },
    start: () => { if (!running) { running = true; reel.start(); rafId = requestAnimationFrame(frame); } },
    stop: () => { running = false; reel.stop(); cancelAnimationFrame(rafId); if (cur) { cur.c.mixer.sleep = true; } },
  };
};
