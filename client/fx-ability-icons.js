// Hero Isle · ability & passive icon library.
// Every basic attack, Q/E/R ability and passive across all 13 heroes gets its own bold, 24x24 glyph that reads at 20-38px.
// Glyphs only use currentColor (inherited fill/stroke), so any wrapper can tint them: body shapes take the wrapper's soft fill
// (fill-opacity ~.44), `fill="none"` parts are pure strokes, and accents opt into a solid fill.
// Works inside fx-combat's existing `svg(k, c)` wrapper as well as the standalone renderAbilitySvg() below.

const f = (n) => +n.toFixed(2);
const SOLID = 'fill-opacity="1" stroke="none"';
const p = (d, a = '') => `<path d="${d}"${a ? ' ' + a : ''}/>`;
const line = (d, w) => p(d, `fill="none"${w ? ` stroke-width="${w}"` : ''}`);
const solid = (d) => p(d, SOLID);
const circ = (cx, cy, r, a = '') => `<circle cx="${cx}" cy="${cy}" r="${r}"${a ? ' ' + a : ''}/>`;
const ring = (cx, cy, r, w) => circ(cx, cy, r, `fill="none"${w ? ` stroke-width="${w}"` : ''}`);
const g = (attrs, inner) => `<g ${attrs}>${inner}</g>`;
const rot = (deg, inner, cx = 12, cy = 12) => g(`transform="rotate(${deg} ${cx} ${cy})"`, inner);
const spin = (n, inner, cx = 12, cy = 12, from = 0) => Array.from({ length: n }, (_, i) => rot(f(from + (360 / n) * i), inner, cx, cy)).join('');
// circle as a sub-path, used to punch see-through holes (eyes) with fill-rule="evenodd"
const hole = (cx, cy, r) => `M${f(cx - r)} ${f(cy)}a${r} ${r} 0 1 0 ${f(2 * r)} 0a${r} ${r} 0 1 0 ${f(-2 * r)} 0z`;
const star5 = (cx, cy, R, r = R * 0.46) => 'M' + Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5, d = i % 2 ? r : R;
  return `${f(cx + Math.cos(a) * d)} ${f(cy + Math.sin(a) * d)}`;
}).join('L') + 'Z';
// four-point twinkle with concave sides
const sparkle = (cx, cy, R, r = R * 0.3) => `M${f(cx)} ${f(cy - R)}Q${f(cx + r)} ${f(cy - r)} ${f(cx + R)} ${f(cy)}Q${f(cx + r)} ${f(cy + r)} ${f(cx)} ${f(cy + R)}Q${f(cx - r)} ${f(cy + r)} ${f(cx - R)} ${f(cy)}Q${f(cx - r)} ${f(cy - r)} ${f(cx)} ${f(cy - R)}Z`;
// head + cloaked shoulders silhouette centred on x (Afterimage copies)
const figD = (x) => `M${f(x)} 2.6a3.4 3.4 0 1 1 0 6.8 3.4 3.4 0 1 1 0-6.8zM${f(x - 5.2)} 19.2c0-5.2 2.3-8.2 5.2-8.2s5.2 3 5.2 8.2z`;
// a small dagger pointing up-right, placed and shrunk as a group
const knife = (tx, ty, s) => g(`transform="translate(${tx} ${ty}) scale(${s})" stroke-width="2.6"`,
  p('M6.9 11.9 19 2 9.1 14.1z') + line('M5.6 10.6l4.8 4.8') + line('M8 13 4.4 16.6', 3.2) + circ(3.8, 17.2, 1.4, SOLID));
const kunai = p('M12 3.5l2.2 6L12 12 9.8 9.5z') + line('M12 12v5.6', 2.2);

// ------------------------------------------------------------------ dedicated icons, one per ability / passive
const DEDICATED = {
  // Ranger (Q/E/R + basic) · Pathfinder passive
  quick_shot: line('M8.5 2.5c6.5 3.2 6.5 15.8 0 19', 2.2) + line('M8.5 2.5 4.5 12l4 9.5', 1.3) + line('M4.5 12H17.5') + solid('M22 12l-5.2-3.4v6.8z') + line('M4.5 12 2.4 9.6M4.5 12l-2.1 2.4', 1.6),
  volley: line('M12 21.4 5 6M12 21.4V6.4M12 21.4 19 6', 1.9) + solid('M3.9 3.7 6.6 5.2 3.4 6.8z') + solid('M12 2.4 14.1 6.4H9.9z') + solid('M20.1 3.7 17.4 5.2l3.2 1.6z') + circ(12, 21, 1.7, SOLID),
  roll_back: line('M5 12a7 7 0 1 0 7-7', 2.3) + solid('M8.2 5 12.6 1.9v6.2z') + circ(12, 12, 2.6, SOLID) + line('M2 19.6h3.2M3.2 22h3.6', 1.6),
  arrow_storm: p('M6.5 11.5h11a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.3-1A3.8 3.8 0 0 0 6.5 11.5z') + line('M7.5 13.8v4.6M12 13.8v6.2M16.5 13.8v4.6', 1.9) + solid('M5.8 18.2h3.4l-1.7 3z') + solid('M10.3 19.8h3.4L12 22.8z') + solid('M14.8 18.2h3.4l-1.7 3z'),
  swift_stride: p('M8.5 2.8h5.2v8.5l4.9 2.2c1.6.7 2.6 2.2 2.6 3.9v2.4H8.5z') + line('M8.5 16.6h12.6', 1.4) + line('M6 6.5H2.5M6 10.5H3.5M6 14.5H4.5', 1.9),

  // Knight
  sword_sweep: p('M8 14.2 17.8 4.4 20.6 3.4l-1 2.8-9.8 9.8z') + line('M6 12.4l5.6 5.6', 2.4) + line('M8.9 15.1 4.6 19.4', 2.4) + circ(3.7, 20.3, 1.5, SOLID) + line('M12.5 21.2A8.7 8.7 0 0 0 21.2 12.5', 2) + line('M14.6 17.6a5 5 0 0 0 3-3', 1.5),
  shield_bash: p('M10 3.2l6.5 2.6v5.6c0 4.2-2.7 7.3-6.5 9.2-3.8-1.9-6.5-5-6.5-9.2V5.8z') + circ(10, 11.2, 1.9, SOLID) + line('M19 6.8l2.6-1.6M19.6 12h3M19 17.2l2.6 1.6', 2),
  whirlwind: spin(3, p('M12 10.6C11.4 6.6 14 3.6 18.4 2.8c-1.7 2.9-2.3 5.7-3.9 8.6z')) + circ(12, 12, 2.2, SOLID),
  rally_cry: line('M5 21.5V2.6', 2.2) + p('M5 3.4h13.5l-3.2 4.6 3.2 4.6H5z') + line('M17 15.2v6.2M13.9 18.3h6.2', 2.3),
  iron_guard: p('M12 2.4l8 3.1v6.2c0 5-3.4 8.4-8 10.3-4.6-1.9-8-5.3-8-10.3V5.5z') + line('M12 6.2v12.2M7.6 10.4h8.8', 2.2),

  // Paladin
  holy_smite: rot(35, `<rect x="7" y="3" width="10" height="5.6" rx="1.4"/>` + line('M12 8.6V21.5', 2.4)) + solid(sparkle(5.4, 5.6, 3.4)),
  holy_beacon: p('M9.6 2.5h4.8l2.4 15.5H7.2z') + line('M12 6v6.4M9.4 8.6h5.2', 1.9) + `<ellipse cx="12" cy="18.6" rx="9" ry="3" fill="none" stroke-width="1.8"/>` + line('M3.6 9.5l2.6.9M20.4 9.5l-2.6.9M4.6 5l2.2 1.6M19.4 5l-2.2 1.6', 1.6),
  radiant_blows: p('M12 20s-7-4.3-7-9.2A3.8 3.8 0 0 1 12 8.5a3.8 3.8 0 0 1 7 2.3c0 4.9-7 9.2-7 9.2z') + line('M12 2v3M4.6 4.2l1.8 2M19.4 4.2l-1.8 2M1.8 11h2.4M19.8 11h2.4', 1.9),

  // Barbarian
  cleave: g('transform="translate(12.6 11) rotate(-32) scale(.86) translate(-12 -12)"', line('M9.5 1.8V22.4', 2.6) + p('M9.5 5C13 4 16.4 3.2 19 2.6c1.8 4.5 1.8 9.5 0 14-2.6-.6-6-1.4-9.5-2.4z')) + line('M2.6 14.2A10.5 10.5 0 0 0 13 22.2', 1.8) + line('M3.4 19.6l2.2-.6M7.6 22.4l.4-2.2', 1.6),
  earthshaker_leap: p('M2.5 21.5 6 15.5l2.5 3 3.5-6.2 3.5 6.2 2.5-3 3.5 6z') + line('M12 2.2v6.4', 2.4) + solid('M8.4 7.8h7.2L12 11.6z') + line('M4.5 10.2l2.2 1.4M19.5 10.2l-2.2 1.4', 1.8),
  bloodlust: line('M3.5 3.5h17', 2.2) + p('M5.5 3.5 8.5 13l3-9.5zM12.5 3.5l3 9.5 3-9.5z') + solid('M8.5 15s2.3 2.7 2.3 4.3a2.3 2.3 0 0 1-4.6 0c0-1.6 2.3-4.3 2.3-4.3z') + solid('M15.5 16.2s1.5 1.8 1.5 2.8a1.5 1.5 0 0 1-3 0c0-1 1.5-2.8 1.5-2.8z'),

  // Marksman
  heavy_bolt: p('M10.6 10h2.8v11.5h-2.8z') + line('M2.4 13C5 8.6 19 8.6 21.6 13', 2.2) + line('M2.4 13 12 16.8 21.6 13', 1.2) + line('M12 16.8V5.5', 2.2) + solid('M12 1.6 9.3 6h5.4z'),
  steady_aim: ring(12, 12, 7.6) + line('M12 1.8v5M12 17.2v5M1.8 12h5M17.2 12h5', 2.2) + circ(12, 12, 2.4, SOLID),

  // Rogue
  throwing_knives: knife(2.5, 0.5, 0.72) + knife(8, 7, 0.72) + line('M2.2 18.5l2.6-2.6M5.5 21.8l2.6-2.6', 1.6),
  shadowstep: `<ellipse cx="12" cy="18" rx="9" ry="3.6"/>` + `<ellipse cx="12" cy="18" rx="4.4" ry="1.5" ${SOLID}/>` + p('M12 2.2l2.3 3.6V14H9.7V5.8z') + line('M8 14.4h8', 2.4) + solid(sparkle(19, 7, 2.4)) + solid(sparkle(5, 9.5, 1.8)),
  vanish: p('M12 3C8 3 5.5 6.5 5.5 11v6h13v-6C18.5 6.5 16 3 12 3z', 'fill="none" stroke-width="1.9" stroke-dasharray="2.6 2.4"') + solid('M8.4 10.4l2.8 1-.3 1.1-2.7-.7zM15.6 10.4l-2.8 1 .3 1.1 2.7-.7z') + line('M2.5 20.5c1.6-1.6 3.2-1.6 4.8 0s3.2 1.6 4.8 0 3.2-1.6 4.8 0 3.2 1.6 4.6 0', 2),

  // Ninja
  kunai_fan: rot(-32, kunai, 12, 19.3) + kunai + rot(32, kunai, 12, 19.3) + ring(12, 19.3, 1.6, 1.7),
  afterimage: g('opacity=".3"', p(figD(6.6), 'fill="none"')) + g('opacity=".6"', p(figD(10.4), 'fill="none"')) + p(figD(15.2)) + line('M2 21.4h20', 1.6),

  // Mage
  arcane_bolt: p('M13.5 2 4.5 13.5h6l-1.5 8.5 10.5-13h-6.2z') + solid(sparkle(19.6, 3.6, 2.4)) + solid(sparkle(4.4, 4.6, 1.8)),
  frost_nova: spin(6, line('M12 12V3.2M9.4 4.6 12 7.2l2.6-2.6', 1.9)) + circ(12, 12, 2, SOLID),
  blink: circ(5.6, 12, 3.2, 'fill="none" stroke-width="1.6" stroke-dasharray="2 2"') + line('M10 12h5.2M13 9.2l2.8 2.8-2.8 2.8', 2.2) + circ(19.2, 12, 2.8) + line('M19.2 5.2v1.8M19.2 17v1.8', 1.6),
  meteor: circ(16.2, 7.8, 4.4) + circ(17.4, 6.6, 1.2, SOLID) + p('M12.6 11.4 2.6 21.4 8.2 21.6 14.4 13.2Z', 'opacity=".65"') + line('M10.4 7.2 5.4 12.2M17.2 14.2 12.2 19.2', 1.6),
  arcane_mastery: ring(12, 12, 9.6, 1.6) + p('M8.6 6h6.8L12 12l3.4 6H8.6L12 12z') + line('M7.6 6h8.8M7.6 18h8.8', 2.2) + circ(18.8, 5.2, 1.1, SOLID) + circ(5.2, 5.2, 1.1, SOLID) + circ(18.8, 18.8, 1.1, SOLID) + circ(5.2, 18.8, 1.1, SOLID),

  // Witch
  hex_bolt: p('M15.5 3.5 19.83 6v5L15.5 13.5 11.17 11V6z') + circ(15.5, 8.5, 1.8, SOLID) + line('M10.8 13.2C7 12.5 9.5 17.5 6.5 17.2S3.5 20 2.6 21.4', 2),
  hex_nova: ring(12, 12.4, 9.6, 1.7) + p('M12 4 17 19.4 3.9 9.9h16.2L7 19.4z', 'stroke-width="1.6"'),
  withering_hex: p('M12 2.5 20.23 7.25v9.5L12 21.5 3.77 16.75v-9.5z') + line('M12 12.2a1.4 1.4 0 0 1 1.4 1.4 2.8 2.8 0 0 1-2.8 2.8A4.2 4.2 0 0 1 6.4 12.2 5.6 5.6 0 0 1 12 6.6a5.6 5.6 0 0 1 4.4 2.1', 1.9),

  // Necromancer
  soul_bolt: p('M15.5 2.8a5.6 5.6 0 0 0-5.6 5.6c0 2 .9 3.4 2.2 4.2V15h6.8v-2.4c1.3-.8 2.2-2.2 2.2-4.2a5.6 5.6 0 0 0-5.6-5.6z' + hole(13.3, 9, 1.4) + hole(17.7, 9, 1.4), 'fill-rule="evenodd"') + line('M2.6 21.4l7-7M3 16.4l4-4M7.6 21l4-4', 1.8),
  soul_harvest: line('M16 2.6 9 21.6', 2.3) + p('M15.6 3.4C10.8 1.6 5.4 3.4 2.6 8.6c3.6-2.2 7.8-2.8 12.2-1.6z') + line('M10.9 16.4l3 1.1', 1.8) + p('M18.5 11.5c1.8 1.9 2.4 3.6 2.4 4.9a2.4 2.4 0 0 1-4.8 0c0-1.3.6-3 2.4-4.9z') + solid('M15.2 17.4c1.1 1.2 1.5 2.2 1.5 3a1.5 1.5 0 0 1-3 0c0-.8.4-1.8 1.5-3z'),
  soul_harvest_passive: p('M12 2c1 3 3.2 4.6 4.8 6.6 1.2 1.5 1.9 3.2 1.9 5a6.7 6.7 0 0 1-13.4 0c0-2.6 1.3-4.6 2.9-6 .2 1.6.9 2.7 2 3.3-.3-3.6.5-6.5 1.8-8.9z' + hole(9.6, 14.4, 1.5) + hole(14.4, 14.4, 1.5), 'fill-rule="evenodd"'),

  // Spark Mage
  star_chain: p(star5(6.5, 6.5, 4.4)) + p(star5(17.5, 17.5, 4.4)) + line('M9.6 10.2 12.8 10.4 11.2 13.6 14.4 13.8', 2),
  starfall_tempest: p(star5(8.8, 15.2, 5.4)) + line('M12.8 11.2 20.6 3.4M15.4 14.2l5.2-5.2M10 8.6l4.6-4.6', 1.9) + solid(star5(4.6, 4.6, 2.3)) + solid(sparkle(19.2, 19.2, 2.6)),
  starlight: p(sparkle(10.8, 13.2, 8.6, 2.6)) + solid(sparkle(18.8, 5.2, 3.2)),

  // Druid
  thorn_shot: p('M21.6 3.2 6.3 13.5 9.1 16.9z') + solid('M13.2 8.9 11 7.9l4.5-.6z') + solid('M14.7 10.7l.7 2.4 1.2-4.4z') + circ(4.2, 18.8, 1.5, SOLID) + circ(6.8, 21.4, 1.1, SOLID),
  wild_bloom: spin(5, `<ellipse cx="12" cy="6.6" rx="3.1" ry="4.4"/>`) + circ(12, 12, 2.6, SOLID),
  verdant_bloom: line('M12 21.4V10.5', 2.2) + p('M12 14.2C7.4 14.6 4.2 11.6 3.8 7c4.6-.4 7.8 2.6 8.2 7.2z') + p('M12 11.2c.2-4.6 3.4-7.8 8.2-8-.2 4.8-3.4 7.8-8.2 8z') + line('M6.5 21.4h11', 2.2) + line('M5.4 1.6v3.6M3.6 3.4h3.6', 1.7),

  // Vampire
  blood_bolt: g('transform="translate(2.6 0) rotate(-90 12 12)"', p('M12 4.5s5.5 6 5.5 9.5a5.5 5.5 0 0 1-11 0c0-3.5 5.5-9.5 5.5-9.5z')) + line('M16.6 8.6a3.4 3.4 0 0 1 3.4 3.4', 1.6) + line('M1.8 8.2h5M1.8 15.8h5M3.4 12h2', 2),
  blood_nova: spin(6, p('M12 2.4s2.7 3.1 2.7 5a2.7 2.7 0 0 1-5.4 0c0-1.9 2.7-5 2.7-5z')) + circ(12, 12, 2.4, SOLID),
  blood_pact: p('M5.8 3h12.4v3.6a6.2 6.2 0 0 1-12.4 0z') + solid('M6.8 6.6h10.4a5.2 5.2 0 0 1-10.4 0z') + line('M12 12.8v5.6', 2.4) + line('M7.8 20.6h8.4', 2.4),
};

// ------------------------------------------------------------------ generic glyphs (passive defaults and shared symbols)
const GENERIC = {
  star: p('M12 2l2.9 6.2 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.2 1.3-6.6L2.5 9l6.6-.8z'),
  skull: p('M12 3c-5 0-8 3-8 7 0 3 1.5 4.5 3 5.5V20h10v-4.5c1.5-1 3-2.5 3-5.5 0-4-3-7-8-7z' + hole(9, 11, 1.6) + hole(15, 11, 1.6), 'fill-rule="evenodd"') + line('M10 20v-3M14 20v-3'),
  leaf: p('M5 19C4 9 10 4 20 4c0 10-5 16-15 15z') + line('M5 19l9-9'),
  drop: p('M12 3s7 7.5 7 12a7 7 0 0 1-14 0c0-4.5 7-12 7-12z'),
  hex: line('M12 3l8 4.5v9L12 21l-8-4.5v-9z') + line('M12 8v5') + circ(12, 16.5, 1.3, SOLID),
  eye: line('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z') + circ(12, 12, 3),
  sun: circ(12, 12, 4.5) + line('M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2'),
  wind: line('M3 8h11a3 3 0 1 0-3-3M3 13h16a3 3 0 1 1-3 3M3 18h7'),
  cloud: p('M7 18a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.5 1A3.5 3.5 0 0 1 17 18z'),
  book: p('M4 5c4-1 6 0 8 2 2-2 4-3 8-2v13c-4-1-6 0-8 2-2-2-4-3-8-2z') + line('M12 7v13'),
  ghost: p('M14 4a7 7 0 0 1 7 7v9l-2.3-1.6L16.4 20l-2.4-1.6L11.6 20V11a7 7 0 0 1 2.4-7z') + p('M8 7a7 7 0 0 0-5 6.5V20M5.5 9.5v9', 'fill="none" opacity=".55"'),
  rune: ring(12, 12, 9) + line('M12 5l5 12H7z') + circ(12, 13, 2),
  fang: p('M4 4h16l-3 6-2-2-3 12-3-12-2 2z'),
  // hero emblem keys from fx-heroes ROSTER, so any of them can also be drawn in this style
  shield: p('M12 2.6l8 3v6c0 5-3.4 8.4-8 10.2-4.6-1.8-8-5.2-8-10.2v-6z'),
  target: ring(12, 12, 9) + ring(12, 12, 5) + circ(12, 12, 1.8, SOLID),
  shuriken: p('M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z' + hole(12, 12, 1.8), 'fill-rule="evenodd"'),
  staff: line('M6.5 21.5 15.2 6.8', 2.4) + circ(17, 4.6, 2.6) + line('M13 4.2l-1.6-1.4M21.4 8.6l-1.4-1.2', 1.6),
  hat: p('M6.5 18.5 12.4 3l3.2 4.6-1.6.8 3.5 10.1z') + `<ellipse cx="12" cy="19" rx="9.5" ry="2.4"/>`,
  wand: line('M4 20 14.5 9.5', 2.4) + solid(sparkle(17.5, 6.5, 4.4)),
};

// The original fx-combat keys, pointed at their upgraded dedicated art so old `icon:` values still render the right thing.
const LEGACY_ALIAS = {
  bow: 'quick_shot', roll: 'roll_back', storm: 'arrow_storm', slash: 'sword_sweep', bash: 'shield_bash', whirl: 'whirlwind', rally: 'rally_cry',
  bolt: 'arcane_bolt', nova: 'frost_nova', axe: 'cleave', hammer: 'holy_smite', xbow: 'heavy_bolt', knife: 'throwing_knives',
};

export const ABILITY_ICONS = { ...GENERIC, ...DEDICATED };
for (const [k, to] of Object.entries(LEGACY_ALIAS)) ABILITY_ICONS[k] = DEDICATED[to];

// Exact ability / basic-attack names -> dedicated icon key.
export const ABILITY_ICON_BY_NAME = {
  // basic attacks
  'Quick Shot': 'quick_shot', 'Sword Sweep': 'sword_sweep', 'Arcane Bolt': 'arcane_bolt', 'Holy Smite': 'holy_smite', 'Cleave': 'cleave',
  'Heavy Bolt': 'heavy_bolt', 'Throwing Knives': 'throwing_knives', 'Kunai Fan': 'kunai_fan', 'Hex Bolt': 'hex_bolt', 'Soul Bolt': 'soul_bolt',
  'Star Chain': 'star_chain', 'Thorn Shot': 'thorn_shot', 'Blood Bolt': 'blood_bolt',
  // class kits
  'Volley': 'volley', 'Roll Back': 'roll_back', 'Arrow Storm': 'arrow_storm',
  'Shield Bash': 'shield_bash', 'Whirlwind': 'whirlwind', 'Rally Cry': 'rally_cry',
  'Frost Nova': 'frost_nova', 'Blink': 'blink', 'Meteor': 'meteor',
  // hero signatures
  'Holy Beacon': 'holy_beacon', 'Hex Nova': 'hex_nova', 'Wild Bloom': 'wild_bloom', 'Blood Nova': 'blood_nova', 'Earthshaker Leap': 'earthshaker_leap',
  'Shadowstep': 'shadowstep', 'Soul Harvest': 'soul_harvest', 'Starfall Tempest': 'starfall_tempest',
  // passives (the Necromancer passive shares its name with the R ability; see PASSIVE_ICON_BY_NAME)
  'Iron Guard': 'iron_guard', 'Radiant Blows': 'radiant_blows', 'Bloodlust': 'bloodlust', 'Swift Stride': 'swift_stride', 'Steady Aim': 'steady_aim',
  'Vanish': 'vanish', 'Afterimage': 'afterimage', 'Arcane Mastery': 'arcane_mastery', 'Withering Hex': 'withering_hex', 'Soul Harvest (passive)': 'soul_harvest_passive',
  'Starlight': 'starlight', 'Verdant Bloom': 'verdant_bloom', 'Blood Pact': 'blood_pact',
};

// Passive names -> icon key (disambiguates "Soul Harvest", which is both a passive and an R ability).
export const PASSIVE_ICON_BY_NAME = {
  'Iron Guard': 'iron_guard', 'Radiant Blows': 'radiant_blows', 'Bloodlust': 'bloodlust', 'Swift Stride': 'swift_stride', 'Steady Aim': 'steady_aim',
  'Vanish': 'vanish', 'Afterimage': 'afterimage', 'Arcane Mastery': 'arcane_mastery', 'Withering Hex': 'withering_hex', 'Soul Harvest': 'soul_harvest_passive',
  'Starlight': 'starlight', 'Verdant Bloom': 'verdant_bloom', 'Blood Pact': 'blood_pact',
};

// Resolves an icon key or an exact ability/passive name to a key in ABILITY_ICONS (null when unknown).
export const abilityIconKey = (keyOrName, passive = false) => {
  if (keyOrName == null) return null;
  const s = String(keyOrName);
  if (passive && PASSIVE_ICON_BY_NAME[s]) return PASSIVE_ICON_BY_NAME[s];
  if (Object.prototype.hasOwnProperty.call(ABILITY_ICONS, s)) return s;
  return ABILITY_ICON_BY_NAME[s] || PASSIVE_ICON_BY_NAME[s] || null;
};

const safeColor = (c) => (typeof c === 'string' && /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([\d\s.,%]+\))$/i.test(c.trim()) ? c.trim() : '#fff');

// Standalone <svg> for an icon key or ability/passive name, tinted through currentColor.
export const renderAbilitySvg = (keyOrName, color = '#fff', size = 24, opts = {}) => {
  const k = abilityIconKey(keyOrName, !!opts.passive) || 'star', px = Math.max(1, +size || 24);
  const cls = opts.cls ? ` class="${String(opts.cls).replace(/[^\w -]/g, '')}"` : '';
  return `<svg${cls} viewBox="0 0 24 24" width="${px}" height="${px}" style="color:${safeColor(color)}" fill="currentColor" fill-opacity=".44" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ABILITY_ICONS[k]}</svg>`;
};

// Rewrites `icon` on every {name, icon} object reachable from the given roots (kits, signature abilities, hero variants, ROSTER)
// so existing render paths pick up the dedicated art; objects found under a `passive` key use the passive table.
export const applyAbilityIcons = (...roots) => {
  const seen = new WeakSet();
  const walk = (o, isPassive, depth) => {
    if (!o || typeof o !== 'object' || seen.has(o) || depth > 6) return;
    seen.add(o);
    if (typeof o.name === 'string' && typeof o.icon === 'string') {
      const k = isPassive ? PASSIVE_ICON_BY_NAME[o.name] : ABILITY_ICON_BY_NAME[o.name];
      if (k) o.icon = k;
    }
    for (const key of Object.keys(o)) { const v = o[key]; if (v && typeof v === 'object') walk(v, key === 'passive', depth + 1); }
  };
  for (const r of roots) walk(r, false, 0);
  return roots[0];
};
