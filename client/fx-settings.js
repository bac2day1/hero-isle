// Settings: the ⚙ gear in the top-right corner (always on screen) opens the full settings overlay (fx-settings-ui.js).
// This file also owns the global UI size (--ui), which the overlay's Graphics tab changes.
import { createSettingsOverlay } from './fx-settings-ui.js';

// ------------------------------------------------------------------ UI size: one number (--ui) scales every HUD panel with CSS zoom, so the whole HUD grows with the
// screen like a single picture. World-anchored chips, edge arrows and SOS pointers zoom too but are placed by script (their px are divided by the scale),
// and the 2D overlay canvas is left alone, so everything still lines up with the 3D world. Auto = fit to a 1920×1080 design, 0.85 … 2.
const UI_KEY = 'hi-ui-size';
export const UI_SIZES = [['auto', 'Auto'], ['0.9', '90%'], ['1', '100%'], ['1.15', '115%'], ['1.3', '130%'], ['1.5', '150%']];
const UI = { mode: 'auto', z: 1 };
try { const v = localStorage.getItem(UI_KEY); if (v && UI_SIZES.some(([k]) => k === v)) UI.mode = v; } catch { /* private mode */ }
export const uiAuto = (w = innerWidth, h = innerHeight) => { const s = Math.min(w / 1920, h / 1080); return s >= 1 ? Math.min(2, s) : Math.max(0.85, Math.min(1, s / 0.75)); };
const HUD_ROOTS = ['.ig-bar', '.ig-xp', '.ig-minibar', '.sq-wrap', '.sq-dock', '.tn', '.ig-tune', '.rc-strip', '.st-gear', '.nx-top', '.nx-stat', '.sp-bar', '.sp-xpbar', '.sp-status', '.sp-minibar', '.sp-new', '.sp-squad',
  '.hi-tray', '.wx-hud', '.wx-toasts', '.wx-keys', '.wx-mini', '.wx-plan', '.hi-spec-pill', '.ec-bar', '.cb-hint', '.cb-tgt', '.cb-boss', '.cb-run', '.cb-card', '.cb-rez', '.cb-xp', '.cb-dock', '.cb-bar', '.cb-cta', '.cb-banner',
  '.cb-raid-hud', '.rb-mech', '.bd-pal', '.bd-info', '.up-draft', '.up-team', '.up-hot', '.up-shop', '.up-callout', '.up-lvl', '.up-modal', '.bt-wheel', '.nt-hud', '.nt-chat', '.ht-ext', '.ht-channel'];
const applyUi = () => {
  // a manual size never zooms past what still fits: the top bar needs ~1320 CSS px and the right column ~760 px of height
  const want = UI.mode === 'auto' ? uiAuto() : Math.max(0.75, Math.min(2.5, Number(UI.mode) || 1)), fit = Math.min(innerWidth / 1320, innerHeight / 760);
  const z = UI.mode === 'auto' ? want : Math.max(0.75, Math.min(want, Math.max(1, fit))); UI.capped = z < want - 1e-3;
  const changed = Math.abs(z - UI.z) > 1e-3; UI.z = z; window.__uiZ = z;
  document.documentElement.style.setProperty('--ui', String(Math.round(z * 1000) / 1000));
  if (changed) window.dispatchEvent(new Event('ui-scale'));
};
export const uiZ = () => UI.z;
export const setUiSize = (mode) => { UI.mode = mode; try { localStorage.setItem(UI_KEY, mode); } catch { /* ignore */ } applyUi(); };
{
  const st = document.createElement('style');
  // drawers measure their height from the viewport; under zoom the viewport units grow too, so they are divided back
  // zoom compounds when nested (the ability bar sits inside the dock), so a root inside another root stays at 1
  const R = HUD_ROOTS.join(',');
  st.textContent = `:root{--ui:1}${R}{zoom:var(--ui)}:is(${R}) :is(${R}){zoom:1}
  .hi-drawer{max-height:calc(100vh / var(--ui) - var(--dock-bottom,324px) - 14px)!important}
  .cb.cb-card.debrief{width:min(1140px,calc(94vw / var(--ui)))!important;max-width:min(1140px,calc(94vw / var(--ui)))!important;max-height:calc(92vh / var(--ui))}
  .cb.cb-boss{width:min(460px,calc(54vw / var(--ui)))}`;
  document.head.appendChild(st);
  applyUi(); addEventListener('resize', applyUi);
  addEventListener('ui-scale', () => window.__settingsPaint?.());
}
const CSS = `
.st-gear{position:absolute;top:10px;right:10px;z-index:8;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(12,18,30,.85);color:#fff;font:22px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.4);padding:0;line-height:1;transition:background .15s,border-color .15s}
.st-gear:hover{background:rgba(30,40,64,.95);border-color:rgba(255,211,77,.6)}
`;

// One settings overlay for the whole game (fx-settings-ui.js): the gear, the home menu's Settings tab and the O key all open it.
let overlay = null;
export const openSettings = (tab) => overlay?.open(tab);
export const closeSettings = () => overlay?.close();
export const toggleSettings = () => overlay?.toggle();

export const initSettings = ({ stage, leave }) => {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const gear = document.createElement('button'); gear.className = 'st-gear'; gear.title = 'Settings (O)'; gear.textContent = '⚙';
  stage.append(gear);
  overlay = createSettingsOverlay({
    stage, leave,
    ui: { sizes: UI_SIZES, mode: () => UI.mode, z: () => UI.z, capped: () => !!UI.capped, set: setUiSize },
  });
  gear.onclick = (e) => { e.stopPropagation(); overlay.toggle(); };
  window.__settings = overlay;
  window.__settingsPaint = () => overlay.isOpen() && overlay.paint();
  return { paint: overlay.paint, open: overlay.open, close: overlay.close };
};