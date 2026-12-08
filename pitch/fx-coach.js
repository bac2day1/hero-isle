// A short coach that takes over the goal card once the Command Post is up: tower, power-up, bot, hunt.
// Each step finishes by itself the moment the player does the thing, and it never comes back once the whole list was done.
export function initCoach(cx) {
  const KEY = 'oz_coach_done';
  const T = { run: null, crafted: false, done: false };
  try { T.done = localStorage.getItem(KEY) === '1'; } catch (e) { /* private mode: it just shows again next time */ }
  const hunted = (r) => !!r && (r.camps || 0) + (r.minis || 0) + (r.portals || 0) + (r.chests || 0) > 0;
  const steps = [
    ['#ffd34d', 'Step 3 · Build your first tower', 'Press <b>B</b>, pick a tower, then click flat ground near the post. Towers keep fighting while you are away.', () => cx.build().structures().length > 0],
    ['#c9a8ff', 'Step 4 · Craft a power-up', 'Press <b>V</b> to open the Workshop and craft one. Use it from the number row (6 to 0) when a wave piles up.', () => T.crafted],
    ['#6fe3d6', 'Step 5 · Hire a helper bot', 'Press <b>C</b>, buy a bot and give it a job (harvest, build or repair). Anyone on the team can give orders.', () => cx.bots().bots().length > 0],
    ['#ff9a4a', 'Step 6 · Go hunting', 'Watch the minimap for a guard camp, chest or portal. Clear the enemies around it, then press <b>F</b> to open or seal it.', () => hunted(cx.combat()?.run?.hunt)],
  ];
  const tip = () => {
    if (T.done) return null;
    const c = cx.combat(); if (!c) return null;
    if (c.run !== T.run) { T.run = c.run; T.crafted = false; }
    if (!T.crafted && Object.values(cx.upg().inv()).some((n) => n > 0)) T.crafted = true;
    const s = steps.find((x) => !x[3]());
    if (s) return [s[0], `<b>${s[1]}</b><u>${s[2]}</u>`];
    T.done = true; try { localStorage.setItem(KEY, '1'); } catch (e) { /* ignore */ }
    cx.toast('<b style="color:#7dffa0">Tutorial done</b> · you know the whole loop. Now survive.', '#7dffa0');
    return null;
  };
  return { tip, reset: () => { T.done = false; try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } } };
}
