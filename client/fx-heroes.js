// The hero roster (13 heroes in 3 classes) and the little studio that draws their portraits and the live turntable in the hero picker.
// The studio is its own small scene with its own renderer, so it never touches the world scene or its post-processing.
import { THREE, char, equip } from './fx-core.js';
import { createReel } from './fx-reel.js';

const BOW = ['bow_withString.gltf', 'l', { rot: [0, 0, Math.PI] }];
// Each hero gets a filled crest medallion: a class-colored gradient rim, a dark glossy disc and a bold glyph filled with the same gradient.
// The glyphs are drawn on a 24-unit grid and scaled into the disc, so they stay readable at 13px on a nameplate and large in the picker.
export const HERO_GLYPHS = {
  shield: '<path fill-rule="evenodd" d="M12 2.4 19.8 5.5V11.6C19.8 16.5 16.7 19.9 12 21.6 7.3 19.9 4.2 16.5 4.2 11.6V5.5Z M10.5 6.3H13.5V9.9H17V12.9H13.5V17.7H10.5V12.9H7V9.9H10.5Z"/>',
  hammer: '<path d="M8.4 3.4h7.2a1.4 1.4 0 0 1 1.4 1.4v3.4a1.4 1.4 0 0 1-1.4 1.4H8.4A1.4 1.4 0 0 1 7 8.2V4.8a1.4 1.4 0 0 1 1.4-1.4Z"/><path d="M12 9.6V21.4M9.5 1.8h5" fill="none" stroke-width="2.6" stroke-linecap="round"/>',
  axe: '<path d="M10.7 2.2h2.6v19.4h-2.6z"/><path d="M10.7 5.1C8.3 5.1 5.3 3.3 3.1 2.3 1.5 5.6 1.5 10.6 3.1 13.9 5.3 12.9 8.3 11.1 10.7 11.1Z"/><path d="M13.3 5.1C15.7 5.1 18.7 3.3 20.9 2.3 22.5 5.6 22.5 10.6 20.9 13.9 18.7 12.9 15.7 11.1 13.3 11.1Z"/><circle cx="12" cy="8.1" r="1.4" fill="#0a1020"/><rect x="9.8" y="20.1" width="4.4" height="2" rx=".8"/>',
  bow: '<path d="M6.4 2.2C17.8 5.6 17.8 18.4 6.4 21.8" fill="none" stroke-width="2.6" stroke-linecap="round"/><path d="M6.4 2.2V21.8" fill="none" stroke="#0a1020" stroke-width=".8"/><path d="M3.2 12H18" fill="none" stroke-width="1.3"/><path d="M22 12 17.4 8.6V15.4Z"/>',
  target: '<circle cx="12" cy="12" r="9.4" fill="none" stroke-width="2.2"/><circle cx="12" cy="12" r="5.4" fill="none" stroke-width="2.2"/><circle cx="12" cy="12" r="1.9"/><path d="M12 12 20.6 3.4" fill="none" stroke-width="1.6"/><path d="M21.8 2.2 17.6 3 21 6.4Z"/>',
  knife: '<path d="M3.1 2.3C6.5 4.1 10.4 7.8 13.6 11.4L11.4 13.6C7.8 10.4 4.1 6.5 2.3 3.1Z"/><path d="M14.2 10.4 16.3 12.5 12.5 16.3 10.4 14.2Z"/><path d="M15.2 13.4 19.7 17.9 17.9 19.7 13.4 15.2Z"/><circle cx="19.5" cy="19.5" r="1.7"/><path d="M20.9 2.3C17.5 4.1 13.6 7.8 10.4 11.4L12.6 13.6C16.2 10.4 19.9 6.5 21.7 3.1Z"/><path d="M9.8 10.4 7.7 12.5 11.5 16.3 13.6 14.2Z"/><path d="M8.8 13.4 4.3 17.9 6.1 19.7 10.6 15.2Z"/><circle cx="4.5" cy="19.5" r="1.7"/>',
  shuriken: '<path d="M12 1.2C14.7 3.4 15.6 6.4 14.4 9.6L22.8 12C20.6 14.7 17.6 15.6 14.4 14.4L12 22.8C9.3 20.6 8.4 17.6 9.6 14.4L1.2 12C3.4 9.3 6.4 8.4 9.6 9.6Z"/><circle cx="12" cy="12" r="2.7" fill="#0a1020"/><circle cx="12" cy="12" r="4.1" fill="none" stroke="#0a1020" stroke-width=".9"/>',
  staff: '<path d="M10.4 22.2 13.4 9.6" fill="none" stroke-width="2.2" stroke-linecap="round"/><circle cx="14" cy="6.6" r="4.4"/><circle cx="14" cy="6.6" r="2" fill="#0a1020"/>',
  hat: '<path d="M13.4 1.8C14.4 6.6 16.6 12 18.4 16.4L21.4 17.9V20.4H2.6V17.9L5.8 16.4C7.6 11.8 10.4 6.4 13.4 1.8Z"/><path d="M5.6 15.9H18.8" fill="none" stroke="#0a1020" stroke-width="1.2"/>',
  skull: '<path d="M12 2.6C6.8 2.6 3.6 6.1 3.6 10.4c0 2.7 1.3 4.5 3.2 5.5V19.6c0 1.2.9 2 2 2h1.8v-2.4h1.8v2.4h2.4v-2.4h1.8v2.4c1.1 0 2-.8 2-2v-3.7c1.9-1 3.2-2.8 3.2-5.5 0-4.3-3.2-7.8-8.4-7.8Z"/><ellipse cx="8.9" cy="11.2" rx="2" ry="2.3" fill="#0a1020"/><ellipse cx="15.1" cy="11.2" rx="2" ry="2.3" fill="#0a1020"/><path d="M12 14.6 10.9 16.4H13.1Z" fill="#0a1020"/>',
  wand: '<path d="M11.4 22.2 12.6 22.2 13.6 9.8 10.4 9.8Z"/><path d="M12.2 1.2C12.7 4 14.1 5.5 16.9 6 14.1 6.5 12.7 8 12.2 10.8 11.7 8 10.3 6.5 7.5 6 10.3 5.5 11.7 4 12.2 1.2Z"/><circle cx="19.2" cy="2.4" r="1.2"/><circle cx="4.8" cy="3.6" r="1"/>',
  leaf: '<path d="M4 20.4C2.9 10.6 8.8 4.2 20.8 3.2 21.7 14.2 15.4 20.6 4 20.4Z"/><path d="M4.2 20.2 14.6 9.8" fill="none" stroke="#0a1020" stroke-width="1.3"/>',
  drop: '<path d="M12 2.4C12 2.4 19.6 10.6 19.6 15.4A7.6 7.6 0 0 1 4.4 15.4C4.4 10.6 12 2.4 12 2.4Z"/><path d="M8.4 14.8A3.6 3.6 0 0 0 11.6 18.2" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="1.5"/>',
};
const shade = (hex, to, k) => {
  const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16);
  const m = (s) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k);
  return '#' + [16, 8, 0].map((s) => m(s).toString(16).padStart(2, '0')).join('');
};
// stats are 1-5 pips: Health, Power, Speed, Reach
export const ROSTER = [
  { cls: 'Knight', file: 'Knight.glb', icon: 'shield', peak: 'All-Game Tank', label: 'Knight', title: 'Bulwark', tag: 'The wall that walks. Everything hits the shield first.', color: '#9fd8ff', weapons: [['sword_1handed.gltf', 'r', {}], ['shield_badge_color.gltf', 'l', {}]], pose: 'Melee_1H_Attack_Chop',
    passive: { name: 'Iron Guard', icon: 'bash', desc: 'Takes 20% less damage from everything and scales with the highest HP growth.' }, basic: 'Sword Sweep', kill: 'Steel sparks fly off every kill.', stats: [5, 3, 2, 1] },
  { cls: 'Knight', file: 'Paladin.glb', icon: 'hammer', peak: 'Team Support', label: 'Paladin', title: 'Lightbringer', tag: 'Hurls a returning sun-hammer and mends allies and castle walls.', color: '#ffd27a', weapons: [['paladin_hammer.gltf', 'r', {}], ['shield_round_color.gltf', 'l', {}]], pose: 'Melee_1H_Attack_Slice_Horizontal',
    passive: { name: 'Radiant Blows', icon: 'sun', desc: 'Kills heal 3% HP. Signature R: Holy Beacon heals nearby allies & castle structures.' }, basic: 'Holy Smite', kill: 'Golden light rises from the fallen.', stats: [5, 4, 2, 3] },
  { cls: 'Knight', file: 'Barbarian.glb', icon: 'axe', peak: 'Early Surge', label: 'Barbarian', title: 'Berserker', tag: 'Dominates early waves. Gets angrier with every scratch.', color: '#ff7a5a', weapons: [['axe_2handed.gltf', 'r', {}]], pose: 'Melee_2H_Attack_Chop',
    passive: { name: 'Bloodlust', icon: 'fang', desc: '+35% swing speed at low HP · −18% Whirlwind CD.' }, basic: 'Cleave', kill: 'Enemies burst bloody and stain the earth.', stats: [4, 5, 3, 2] },
  { cls: 'Ranger', file: 'Ranger.glb', icon: 'bow', peak: 'Early–Mid Skirmisher', label: 'Ranger', title: 'Pathfinder', tag: 'Fastest scout & gatherer. Kites the whole island.', color: '#9dffb8', weapons: [BOW], pose: 'Ranged_Bow_Release',
    passive: { name: 'Swift Stride', icon: 'wind', desc: '+15% move speed, 20% faster harvesting, and Volley recharges 18% faster.' }, basic: 'Quick Shot', kill: 'Leaves swirl off every kill.', stats: [2, 3, 5, 5] },
  { cls: 'Ranger', file: 'Marksman.glb', icon: 'target', peak: 'Late Carry', label: 'Marksman', title: 'Dead Eye', tag: 'Piercing crossbow carry that deletes Warlords and Bosses late.', color: '#ffd27a', weapons: [['crossbow_2handed.gltf', 'r', {}]], pose: 'Ranged_2H_Shoot',
    passive: { name: 'Steady Aim', icon: 'eye', desc: '+16% critical chance and +20% bonus damage to Warlords, Mini-Bosses & Boss.' }, basic: 'Heavy Bolt', kill: 'A white flash punctuates every kill.', stats: [2, 5, 2, 5] },
  { cls: 'Ranger', file: 'Rogue_Hooded.glb', icon: 'knife', peak: 'Mid Spiker', label: 'Rogue', title: 'Shade', tag: 'Rapid twin knives, smoke rolls, huge mid-game tempo.', color: '#b9a6d8', weapons: [['dagger.gltf', 'r', {}], ['dagger.gltf', 'l', {}]], pose: 'Melee_Dualwield_Attack_Chop',
    passive: { name: 'Vanish', icon: 'cloud', desc: 'Roll Back recharges twice as fast and leaves a blinding smoke cloud.' }, basic: 'Throwing Knives', kill: 'Smoke curls up from every kill.', stats: [2, 4, 5, 3] },
  { cls: 'Ranger', file: 'Ninja.glb', icon: 'shuriken', peak: 'Mid Spiker', label: 'Ninja', title: 'Blur', tag: 'Three-kunai fan shredder who slips past lethal hits.', color: '#8aa0ff', weapons: [['dagger.gltf', 'r', {}]], pose: 'Melee_1H_Attack_Stab',
    passive: { name: 'Afterimage', icon: 'ghost', desc: '15% dodge chance · +10% move speed.' }, basic: 'Kunai Fan', kill: 'Shadow ink splashes where they fall.', stats: [2, 4, 5, 3] },
  { cls: 'Mage', file: 'Mage.glb', icon: 'staff', peak: 'Late Carry', label: 'Mage', title: 'Archmage', tag: 'Scales into an apocalyptic late-game Meteor & Nova powerhouse.', color: '#c9a6ff', weapons: [['staff.gltf', 'r', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Arcane Mastery', icon: 'rune', desc: '−15% all cooldowns · steep spell scaling.' }, basic: 'Arcane Bolt', kill: 'Violet sparks crackle off every kill.', stats: [1, 5, 2, 4] },
  { cls: 'Mage', file: 'Witch.glb', icon: 'hat', peak: 'Team Amplifier', label: 'Witch', title: 'Hexer', tag: 'Curses whole packs so your entire team and towers hit 25% harder.', color: '#7dffc8', weapons: [['wand.gltf', 'r', {}], ['spellbook_closed.gltf', 'l', {}]], pose: 'Ranged_Magic_Spellcasting',
    passive: { name: 'Withering Hex', icon: 'hex', desc: '+25% damage to slowed foes. Signature Q: Hex Nova amps ALL team & tower damage +25%.' }, basic: 'Hex Bolt', kill: 'Green bubbles pop where they fall.', stats: [2, 4, 2, 4] },
  { cls: 'Mage', file: 'Necromancer.glb', icon: 'skull', peak: 'Late Carry', label: 'Necromancer', title: 'Soul Reaper', tag: 'Harvests souls all match to become an unstoppable late-game titan.', color: '#8dff6a', weapons: [['Skeleton_Staff.gltf', 'r', {}]], pose: 'Ranged_Magic_Spellcasting',
    passive: { name: 'Soul Harvest', icon: 'skull', desc: 'Every kill stacks +1.5% damage (up to +45%) and restores 2 HP.' }, basic: 'Soul Bolt', kill: 'A soul drifts up out of every kill.', stats: [3, 5, 2, 4] },
  { cls: 'Mage', file: 'MagicalGirl.glb', icon: 'wand', peak: 'Late Carry', label: 'Spark Mage', title: 'Starcaller', tag: 'Hyper-scaling chain-lightning crit carry for huge swarms.', color: '#ff8ad8', weapons: [['wand.gltf', 'r', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Starlight', icon: 'star', desc: '+12% critical chance. Star Chain leaps to a nearby enemy for 70% damage.' }, basic: 'Star Chain', kill: 'Star bursts pop off every kill.', stats: [1, 5, 3, 4] },
  { cls: 'Mage', file: 'Druid.glb', icon: 'leaf', peak: 'Team Support', label: 'Druid', title: 'Wildwarden', tag: 'Tanky healer-caster who roots, poisons, and blooms the whole squad.', color: '#9bd05a', weapons: [['druid_staff.gltf', 'r', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Verdant Bloom', icon: 'leaf', desc: 'Regens 1.5% HP/s. Signature R: Wild Bloom heals allies +22% HP while poisoning foes.' }, basic: 'Thorn Shot', kill: 'Falling leaves drift over the fallen.', stats: [5, 3, 2, 3] },
  { cls: 'Mage', file: 'Vampire.glb', icon: 'drop', peak: 'Mid Bruiser', label: 'Vampire', title: 'Blood Count', tag: 'Frontline drain-mage who drinks whole swarms dry.', color: '#ff5a7a', weapons: [['spellbook_open.gltf', 'l', {}]], pose: 'Ranged_Magic_Shoot',
    passive: { name: 'Blood Pact', icon: 'drop', desc: 'Heals 16% of basic damage. Signature Q: Blood Nova drains packs for 35% HP.' }, basic: 'Blood Bolt', kill: 'Crimson mist hangs where they fell.', stats: [4, 4, 3, 3] },
];
export const CLASSES = ['Knight', 'Ranger', 'Mage'];
export const CLASS_LABEL = { Knight: 'Tank', Ranger: 'Ranged', Mage: 'Caster' };
export const classLabel = (cls) => CLASS_LABEL[cls] || cls;
export const classKey = (cls) => ROSTER.filter((r) => r.cls === cls);
export const heroByFile = (f) => ROSTER.find((r) => r.file === f) || ROSTER[0];
// The crest medallion as inline SVG. Gradient ids include the color so differently tinted copies on one page never share a gradient.
let _emblemUid = 0;
export const heroEmblemMarkup = (r, c) => {
  const id = (r.icon || 'x') + (++_emblemUid), lt = shade(c, '#ffffff', 0.5), dk = shade(c, '#000000', 0.4), p = HERO_GLYPHS[r.icon] || HERO_GLYPHS.shield;
  return `<defs>
    <linearGradient id="rim${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${lt}"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${dk}"/></linearGradient>
    <radialGradient id="dsc${id}" cx=".5" cy=".36" r=".72"><stop offset="0" stop-color="#34497a"/><stop offset=".6" stop-color="#16203a"/><stop offset="1" stop-color="#070b16"/></radialGradient>
    <linearGradient id="gl${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${lt}"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${dk}"/></linearGradient>
  </defs>
  <circle cx="12" cy="12" r="11.9" fill="url(#rim${id})"/>
  <circle cx="12" cy="12" r="11.9" fill="none" stroke="${lt}" stroke-opacity=".7" stroke-width=".5"/>
  <circle cx="12" cy="12" r="10.3" fill="url(#dsc${id})"/>
  <circle cx="12" cy="12" r="10.3" fill="none" stroke="${c}" stroke-opacity=".75" stroke-width=".55"/>
  <ellipse cx="12" cy="6.4" rx="7" ry="3.2" fill="#fff" fill-opacity=".16"/>
  <g transform="translate(12 12) scale(.72) translate(-12 -12)" fill="url(#gl${id})" stroke="url(#gl${id})" stroke-width=".7" stroke-linejoin="round" stroke-linecap="round">${p}</g>`;
};
export const heroIconSvg = (fileOrObj, size = 14, colorOverride = null) => {
  const r = typeof fileOrObj === 'string' ? heroByFile(fileOrObj) : (fileOrObj || ROSTER[0]);
  const c = colorOverride || r.color || '#9fd8ff';
  return `<svg class="hi-ico" width="${size}" height="${size}" viewBox="0 0 24 24" style="flex:0 0 auto;vertical-align:-3px;overflow:visible">${heroEmblemMarkup(r, c)}</svg>`;
};
const _icoImgCache = new Map();
export const heroIconImg = (fileOrObj, colorOverride = null) => {
  const r = typeof fileOrObj === 'string' ? heroByFile(fileOrObj) : (fileOrObj || ROSTER[0]);
  const c = colorOverride || r.color || '#9fd8ff', key = (r.icon || 'shield') + '|' + c;
  let img = _icoImgCache.get(key);
  if (!img) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24">${heroEmblemMarkup(r, c)}</svg>`;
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
