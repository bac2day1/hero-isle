// The rest of the loop, taught one step at a time through the Next strip (fx-nudge.js shows it only when nothing more urgent is up).
// Each step finishes by itself the moment the player does the thing, and the list never comes back once it was done.
// tip() stays for old callers and is quiet: the strip is the single place a "what now" appears.
export function initCoach(cx) {
  const KEY = 'oz_coach_done';
  const T = { run: null, crafted: false, done: false };
  try { T.done = localStorage.getItem(KEY) === '1'; } catch (e) { /* private mode: it just shows again next time */ }
  // a step is only worth the strip when it can be done now without eating what the next base tier still needs
  const spare = (cost) => { const e = cx.econ?.(), up = cx.build?.()?.postUp?.()?.cost || {}; if (!e || !cost) return false; return Object.keys(cost).every((k) => (e.stock[k] || 0) - cost[k] >= (up[k] || 0)); };
  const hunted = (r) => !!r && (r.camps || 0) + (r.minis || 0) + (r.portals || 0) + (r.chests || 0) > 0;
  const steps = [
    { id: 'craft', icon: '⚗', text: 'Craft a power-up in the Workshop', key: 'V', done: () => T.crafted, useful: () => (cx.upg()?.CRAFTS || []).some((r) => spare(r.cost)) },
    { id: 'bot', icon: '🤖', text: 'Hire a helper bot', key: 'C', done: () => cx.bots().bots().length > 0, useful: () => { const c = cx.bots()?.cost?.(); return !!c && spare(c); } },
    { id: 'hunt', icon: '🗺', text: 'Clear a camp, chest or portal (minimap)', key: null, done: () => hunted(cx.combat()?.run?.hunt) },
  ];
  const nextStep = () => {
    if (T.done) return null;
    const c = cx.combat(); if (!c?.on) return null;
    if (c.run !== T.run) { T.run = c.run; T.crafted = false; }
    // only once the base is up and holding: at least one finished tower
    if (!cx.build()?.structures?.().some((s) => s.type !== 'wall')) return null;
    if (!T.crafted && Object.values(cx.upg().inv()).some((n) => n > 0)) T.crafted = true;
    const s = steps.find((x) => !x.done());
    if (s) return !s.useful || s.useful() ? s : null;
    T.done = true; try { localStorage.setItem(KEY, '1'); } catch (e) { /* ignore */ }
    cx.toast('<b style="color:#7dffa0">Tutorial done</b> · you know the whole loop. Now survive.', '#7dffa0');
    return null;
  };
  return { tip: () => null, nextStep, reset: () => { T.done = false; try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } } };
}