// Dev overlay: camera coordinates, look-at point, leader position, tile type, and fog under view. Hidden by default; toggle with ` (backtick).
import { camera, controls, onTick } from './fx-core.js';

export const initCoords = ({ stage, world }) => {
  const el = document.createElement('pre');
  el.style.cssText = 'position:absolute;left:10px;bottom:10px;z-index:9;margin:0;padding:6px 9px;background:rgba(8,12,20,.74);color:#bfe6ff;font:600 12px/1.45 ui-monospace,Consolas,monospace;border-radius:8px;pointer-events:none;white-space:pre;display:none';
  stage.appendChild(el);
  let on = false;
  addEventListener('keydown', (e) => { if (e.key === '`') { on = !on; el.style.display = on ? 'block' : 'none'; } });
  const f = (v) => v.toFixed(1);
  let acc = 0;
  onTick((dt) => {
    if (!on) return;
    acc += dt; if (acc < 0.1) return; acc = 0;
    const l = world.leader?.(); if (!l) return;
    const p = camera.position, t = controls.target, tile = world.tileAt(l.x, l.z), fog = world.known(t.x, t.z);
    el.textContent = [
      `CAMERA  x ${f(p.x)}  y ${f(p.y)}  z ${f(p.z)}`,
      `LOOKING x ${f(t.x)}  y ${f(t.y)}  z ${f(t.z)}`,
      `DISTANCE ${f(p.distanceTo(t))}`,
      `LEADER  x ${f(l.x)}  z ${f(l.z)}  ${tile ? tile.type : ''}`,
      `TILE    q ${tile ? tile.q : '-'}  r ${tile ? tile.r : '-'}`,
      `FOG under view ${fog.toFixed(2)}  (0 = cloud, 1 = clear)`,
    ].join('\n');
  });
};
