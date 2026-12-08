// shopping list for research.html
const ITEMS = [
  // cat, name, price (number), priceNote, fit 1-5, licence text, licence class, why, default checked
  ['art', 'KayKit Resource Bits', 0, 'free', 5, 'CC0', 'ok', 'Same art style. Ore, logs and gems for the resource loop.', 1],
  ['art', 'dglopez Low Poly Mining & Cave', 4.5, '$4.50+', 4, 'Game use OK, no resale', 'maybe', '100 models: mine entrances, carts, crystals. Free 30-model sample first.', 1],
  ['art', 'Stan the Golem (Shyr)', 0, 'free or $2 tip', 4, 'CC0', 'ok', 'A big boss-style monster. Needs a model conversion step.', 1],
  ['art', 'Quaternius Ultimate Monsters', 0, 'free', 3, 'CC0', 'ok', '50 animated monsters for variety beyond skeletons.', 1],
  ['art', 'Quaternius Dragon', 0, 'free', 3, 'CC0', 'ok', 'A flying boss candidate.', 0],
  ['art', 'Kenney Tower Defense, Graveyard, Mini Dungeon kits', 0, 'free', 3, 'CC0', 'ok', 'Extra towers, tombs and props. Flatter style, so use sparingly.', 0],
  ['art', 'Quaternius Fantasy Props and Nature MegaKits', 0, 'free', 3, 'CC0 (free part)', 'ok', 'More trees, bushes and rocks for the clear-space mechanic.', 0],
  ['art', 'KayKit Complete bundle', 150, '$150', 5, 'Per KayKit terms', 'ok', 'Only if the free packs run short.', 0],
  ['fx', 'Kenney Particle, Smoke and Splat packs', 0, 'free', 4, 'CC0', 'ok', 'Soft sprites for sparks, smoke and blood splats.', 1],
  ['fx', 'three.quarks + postprocessing', 0, 'free', 5, 'MIT / Zlib', 'ok', 'Physics-driven particles plus bloom. The backbone of every effect.', 1],
  ['fx', 'game-icons.net', 0, 'free', 3, 'CC BY 3.0 (credit needed)', 'maybe', 'Thousands of icons for abilities and the Mini Metro-style items.', 0],
  ['snd', 'Sonniss GDC audio archive', 0, 'free', 4, 'Royalty-free (web wording unclear)', 'maybe', 'Huge pro library: explosions, impacts, whooshes.', 1],
  ['snd', 'Sonniss Magic Spells bundle', 71, '$71', 5, 'Cleared for web', 'ok', 'Casts, charges and impacts. Epic spell sound.', 1],
  ['snd', 'Epic Stock Media Spells Vol 2', 21, '$21', 4, 'Royalty-free', 'ok', 'Extra spell layers.', 0],
  ['snd', 'Kenney RPG, Impact, Interface and Sci-fi audio', 0, 'free', 3, 'CC0', 'ok', 'Clean clicks, hits and UI blips.', 1],
  ['snd', 'Tallbeard music loops', 0, 'free', 3, 'CC0', 'ok', 'Battle music loops for each era.', 0],
];

const $ = (s) => document.querySelector(s);
const money = (n) => '$' + (Number.isInteger(n) ? n : n.toFixed(2));
const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);

document.querySelectorAll('.shop').forEach((ul) => {
  ul.innerHTML = ITEMS.map((it, i) => ({ it, i })).filter((o) => o.it[0] === ul.dataset.cat).map(({ it, i }) => `
    <li class="item ${it[8] ? 'on' : ''}" data-i="${i}">
      <input type="checkbox" id="c${i}" ${it[8] ? 'checked' : ''} aria-label="Add ${it[1]}">
      <label for="c${i}"><h3>${it[1]}</h3>
        <p>${it[7]}</p>
        <p><span class="fit" title="Fit with KayKit">${stars(it[4])}</span> <span class="lic ${it[6]}">${it[5]}</span></p></label>
      <div class="price">${it[3]}</div>
    </li>`).join('');
});

const update = () => {
  let sum = 0, n = 0;
  document.querySelectorAll('.item').forEach((li) => {
    const on = li.querySelector('input').checked; li.classList.toggle('on', on);
    if (on) { sum += ITEMS[li.dataset.i][2]; n++; }
  });
  $('#total').innerHTML = `<span><b>${money(sum)}</b> total</span><span>${n} items picked</span><span>Starter set is about $75.50</span>`;
};
document.addEventListener('change', (e) => { if (e.target.matches('.item input')) update(); });
update();
