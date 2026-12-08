// The hero roster (13 heroes in 3 classes) and the little studio that draws their portraits and the live turntable in the hero picker.
// The studio is its own small scene with its own renderer, so it never touches the world scene or its post-processing.
import { THREE, char, equip } from './fx-core.js';
import { createReel } from './fx-reel.js';

const BOW = ['bow_withString.gltf', 'l', { rot: [0, 0, Math.PI] }];
// stats are 1-5 pips: Health, Power, Speed, Reach
export const ROSTER = [
  { cls: 'Knight', file: 'Knight.glb', label: 'Knight', title: 'Bulwark', tag: 'The wall that walks. Everything hits the shield first.', color: '#9fd8ff', weapons: [['sword_1handed.gltf', 'r', {}], ['shield_badge_color.gltf', 'l', {}]], pose: 'Melee_1H_Attack_Chop',
    passive: { name: 'Iron Guard', icon: 'bash', desc: 'Takes 20% less damage from everything.' }, basic: 'Sword Sweep', kill: 'Steel sparks fly off every kill.', stats: [4, 3, 2, 1] },
  { cls: 'Knight', file: 'Paladin.glb', label: 'Paladin', title: 'Lightbringer', tag: 'A hammer blessed by the sun. The fallen leave light behind.', color: '#ffd27a', weapons: [['paladin_hammer.gltf', 'r', {}], ['shield_round_color.gltf', 'l', {}]], pose: 'Melee_1H_Attack_Slice_Horizontal',
    passive: { name: 'Radiant Blows', icon: 'sun', desc: 'Every kill heals 3% of your health.' }, basic: 'Holy Smite', kill: 'Golden light rises from the fallen.', stats: [4, 4, 2, 1] },
  { cls: 'Knight', file: 'Barbarian.glb', label: 'Barbarian', title: 'Berserker', tag: 'Gets angrier with every scratch. Leaves a mess.', color: '#ff7a5a', weapons: [['axe_2handed.gltf', 'r', {}]], pose: 'Melee_2H_Attack_Chop',
    passive: { name: 'Bloodlust', icon: 'drop', desc: 'Swings up to 35% faster as your health drops.' }, basic: 'Cleave', kill: 'Enemies burst bloody and the ground stays stained.', stats: [3, 5, 3, 2] },
  { cls: 'Ranger', file: 'Ranger.glb', label: 'Ranger', title: 'Pathfinder', tag: 'Never stops moving. Kites the whole map.', color: '#9dffb8', weapons: [BOW], pose: 'Ranged_Bow_Release',
    passive: { name: 'Swift Stride', icon: 'wind', desc: '12% faster on foot.' }, basic: 'Quick Shot', kill: 'Leaves swirl off every kill.', stats: [2, 3, 4, 5] },
  { cls: 'Ranger', file: 'Marksman.glb', label: 'Marksman', title: 'Dead Eye', tag: 'One heavy bolt, straight through the whole line.', color: '#ffd27a', weapons: [['crossbow_2handed.gltf', 'r', {}]], pose: 'Ranged_2H_Shoot',
    passive: { name: 'Steady Aim', icon: 'eye', desc: '12% more critical hits.' }, basic: 'Heavy Bolt', kill: 'A white flash punctuates every kill.', stats: [2, 5, 2, 5] },
  { cls: 'Ranger', file: 'Rogue_Hooded.glb', label: 'Hooded Rogue', title: 'Shade', tag: 'Daggers, smoke and a very short temper.', color: '#b9a6d8', weapons: [['dagger.gltf', 'r', {}], ['dagger.gltf', 'l', {}]], pose: 'Melee_Dualwield_Attack_Chop',
    passive: { name: 'Vanish', icon: 'cloud', desc: 'Roll Back recharges twice as fast and leaves a smoke cloud.' }, basic: 'Throwing Knives', kill: 'Smoke curls up from every kill.', stats: [2, 3, 5, 3] },
  { cls: 'Ranger', file: 'Ninja.glb', label: 'Ninja', title: 'Blur', tag: 'You will not see the hit that missed you.', color: '#8aa0ff', weapons: [['dagger.gltf', 'r', {}]], pose: 'Melee_1H_Attack_Stab',
    passive: { name: 'Afterimage', icon: 'wind', desc: 'Dodges 15% of all hits and moves 8% faster.' }, basic: 'Kunai Fan', kill: 'Shadow ink splashes where they fall.', stats: [1, 3, 5, 3] },
  { cls: 'Mage', file: 'Mage.glb', label: 'Mage', title: 'Archmage', tag: 'Pure arcane control. Abilities are always coming back.', color: '#c9a6ff', weapons: [['staff.gltf', 'r', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Arcane Mastery', icon: 'star', desc: 'Abilities recharge 10% faster.' }, basic: 'Arcane Bolt', kill: 'Violet sparks crackle off every kill.', stats: [1, 4, 2, 4] },
  { cls: 'Mage', file: 'Witch.glb', label: 'Witch', title: 'Hexer', tag: 'Slows them down, then finishes them.', color: '#7dffc8', weapons: [['wand.gltf', 'r', {}], ['spellbook_closed.gltf', 'l', {}]], pose: 'Ranged_Magic_Spellcasting',
    passive: { name: 'Withering Hex', icon: 'hex', desc: 'Deals 25% more damage to slowed enemies.' }, basic: 'Hex Bolt', kill: 'Green bubbles pop where they fall.', stats: [2, 3, 2, 4] },
  { cls: 'Mage', file: 'Necromancer.glb', label: 'Necromancer', title: 'Soul Reaper', tag: 'Every kill feeds the staff. The longer the fight, the worse it gets.', color: '#8dff6a', weapons: [['Skeleton_Staff.gltf', 'r', {}]], pose: 'Ranged_Magic_Spellcasting',
    passive: { name: 'Soul Harvest', icon: 'skull', desc: 'Each kill gives +1% damage (up to +25%) and 2 health.' }, basic: 'Soul Bolt', kill: 'A soul drifts up out of every kill.', stats: [3, 4, 2, 4] },
  { cls: 'Mage', file: 'MagicalGirl.glb', label: 'Spark Mage', title: 'Starcaller', tag: 'Bolts that leap from one enemy to the next.', color: '#ff8ad8', weapons: [['wand.gltf', 'r', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Starlight', icon: 'star', desc: '10% more critical hits. Star Chain jumps to a second enemy.' }, basic: 'Star Chain', kill: 'Star bursts pop off every kill.', stats: [1, 4, 3, 4] },
  { cls: 'Mage', file: 'Druid.glb', label: 'Druid', title: 'Wildwarden', tag: 'Tough as an old oak. Poison does the talking.', color: '#9bd05a', weapons: [['druid_staff.gltf', 'r', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Verdant Bloom', icon: 'leaf', desc: 'Regrows 1.5% of your health every second.' }, basic: 'Thorn Shot', kill: 'Falling leaves drift over the fallen.', stats: [5, 2, 2, 3] },
  { cls: 'Mage', file: 'Vampire.glb', label: 'Vampire', title: 'Blood Count', tag: 'Drinks the fight. Hard to put down.', color: '#ff5a7a', weapons: [['spellbook_open.gltf', 'l', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Blood Pact', icon: 'drop', desc: 'Heals for 16% of the damage your basic attack deals.' }, basic: 'Blood Bolt', kill: 'Crimson mist hangs where they fell.', stats: [4, 3, 3, 3] },
];
export const CLASSES = ['Knight', 'Ranger', 'Mage'];
export const classKey = (cls) => ROSTER.filter((r) => r.cls === cls);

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
