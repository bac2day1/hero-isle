// Economy layer for the world scene (roadmap step 2): harvest a deposit, carry the load back, build the Command Post.
// Rules the player feels: carrying a load switches fighting off (so clear a safe line first), a hit interrupts harvesting,
// and the Command Post is a construction site that only finishes once the right materials have been carried to it.
import { THREE, V, rand, inst, onTick, spawn, sparks, debris, puff, ring, popText, sfx, explosion, flash, dome, shake, holdTool, dropTool, shatter } from './fx-core.js';
import { pyro } from './fx-kit.js';
import { RES, hexDist, isWalkable } from '../sim/world-gen.js';
import { bus } from './fx-bus.js';

export const toolFile = (k) => (k === 'wood' ? 'axe_1handed.gltf' : 'pickaxe.gltf');
export const TOOL = {
  wood: { anim: 'Chopping', verb: 'Chopping', time: 2.4, prop: 'Wood_Log_Stack.gltf', sc: 0.42, n: 6 },
  stone: { anim: 'Pickaxing', verb: 'Mining', time: 2.8, prop: 'Stone_Chunks_Large.gltf', sc: 0.5, n: 6 },
  copper: { anim: 'Pickaxing', verb: 'Mining', time: 3.2, prop: 'Copper_Nuggets.gltf', sc: 0.9, n: 4 },
  iron: { anim: 'Pickaxing', verb: 'Mining', time: 3.2, prop: 'Iron_Nuggets.gltf', sc: 0.9, n: 4 },
  silver: { anim: 'Pickaxing', verb: 'Mining', time: 3.6, prop: 'Silver_Nuggets.gltf', sc: 0.9, n: 3 },
  gold: { anim: 'Pickaxing', verb: 'Mining', time: 3.6, prop: 'Gold_Nuggets.gltf', sc: 0.9, n: 3 },
  gems: { anim: 'Pickaxing', verb: 'Mining', time: 3.0, n: 4 },
};
export const POST_COST = { wood: 10, stone: 5 };
const KEYS = Object.keys(RES).filter((k) => RES[k].use !== 'xp');

export const initEconomy = (cx) => {
  const { g, ui, css, things, toast, getLeader, getW, getEnts, tileAt, roomAt, walkTo, cancelWalk, keysDown, addChip, iconSvg, setItem, buildOn, groundHit, dom, combat, setSlow, camPos, addBuilding } = cx;
  const stock = Object.fromEntries(KEYS.map((k) => [k, 0]));
  const E = { carry: null, post: null, work: null, placing: false, ghost: null, ghostOk: false, job: 0, anim: false };
  const piles = [];
  let carryO = null, chipWork = null, chipCarry = null, chipSite = null, chipArrow = null, arrowOn = false, arrowKey = '', why = '';
  const dist = (a, b, c, d) => Math.hypot(a - c, b - d);
  const L = () => getLeader();
  const C = () => combat();
  const guest = () => bus.online && !bus.host;
  css.textContent += `
  .ec-bar{left:50%;top:50px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:4px;z-index:5}
  .ec-goal{background:rgba(10,16,28,.86);border:1.5px solid var(--c,#ffd34d);border-radius:999px;padding:5px 14px;font:700 12px/1.2 system-ui,sans-serif;color:#fff;display:inline-flex;align-items:center;gap:8px;white-space:nowrap;backdrop-filter:blur(6px);box-shadow:0 6px 18px rgba(0,0,0,.38);pointer-events:auto}
  .ec-goal b{color:var(--c,#ffd34d);font-weight:900}
  .ec-goal u{display:none}
  .ec-row{display:flex;gap:6px;background:rgba(12,18,30,.8);border:1px solid rgba(255,255,255,.2);border-radius:12px;padding:5px 8px}
  .ec-res{display:flex;align-items:center;gap:4px;font:700 13px system-ui,sans-serif;min-width:44px;opacity:.5;transition:opacity .2s}.ec-res.on{opacity:1}.ec-res.pop{animation:ecpop .45s}
  @keyframes ecpop{40%{transform:scale(1.35);color:#9dffb8}}
  .ec-goal{background:rgba(12,18,30,.93);border:2px solid var(--c,#9fd8ff);border-radius:14px;padding:12px 22px;font:700 18px/1.35 system-ui,sans-serif;max-width:640px;text-align:center;pointer-events:auto;box-shadow:0 0 0 0 var(--c,#9fd8ff),0 10px 30px rgba(0,0,0,.5);animation:ecglow 1.8s ease-in-out infinite}
  .ec-goal.flash{animation:ecflash .9s ease-out,ecglow 1.8s ease-in-out .9s infinite}
  @keyframes ecglow{50%{box-shadow:0 0 22px 3px var(--c,#9fd8ff),0 10px 30px rgba(0,0,0,.5)}}
  @keyframes ecflash{0%{transform:scale(1.25);filter:brightness(1.8)}40%{transform:scale(.97)}100%{transform:scale(1);filter:none}}
  .ec-goal b{color:var(--c,#9fd8ff);font-size:20px}.ec-goal u{display:block;text-decoration:none;opacity:.78;font-weight:500;font-size:14px;margin-top:3px}
  .ec-btn{display:inline-block;margin-left:4px;border:0;border-radius:999px;background:#ffd34d;color:#241a00;font:800 12px system-ui,sans-serif;padding:4px 12px;cursor:pointer}
  .ec-arrow{transform:translate(-50%,-100%);font:900 26px system-ui,sans-serif;color:var(--c);text-shadow:0 2px 8px #000;text-align:center;line-height:1;animation:ecbob .8s ease-in-out infinite}.ec-arrow small{display:block;font:800 12px system-ui,sans-serif;letter-spacing:.06em;background:rgba(12,18,30,.88);border:1px solid var(--c);border-radius:7px;padding:2px 7px;margin-bottom:2px}
  @keyframes ecbob{50%{margin-top:-9px}}
  .ec-prog{transform:translate(-50%,-100%);width:84px;background:rgba(8,12,20,.88);border:1px solid rgba(255,255,255,.3);border-radius:7px;padding:3px 5px 4px;font:700 10px system-ui,sans-serif;text-align:center}
  .ec-prog i{display:block;height:5px;border-radius:3px;background:#ffd34d;margin-top:3px;width:var(--p,0%)}
  .ec-hp{transform:translate(-50%,-100%);width:78px;background:rgba(8,12,20,.8);border:1px solid #ff6a5a;border-radius:5px;padding:2px;font:800 10px system-ui,sans-serif;text-align:center}
  .ec-hp span{display:none}
  .ec-hp i{display:block;height:5px;border-radius:3px;background:#7dffa0;width:var(--p,100%)}.ec-hp.bad i{background:#ff5a4a}
  .ec-prog.bad i{background:#ff6a5a}
  .ec-carry{transform:translate(-50%,-100%);background:rgba(60,28,10,.9);border:1px solid #ffb83a;border-radius:8px;padding:3px 8px;font:700 11px system-ui,sans-serif;text-align:center;white-space:nowrap}
  .ec-carry small{display:block;font-weight:500;opacity:.85}
  .ec-site{transform:translate(-50%,-100%);background:rgba(12,18,30,.88);border:1px solid #9fd8ff;border-radius:8px;padding:4px 9px;font:700 11px system-ui,sans-serif;text-align:center;white-space:nowrap}
  .ec-site em{font-style:normal;display:block;opacity:.75;font-weight:500}`;
  const bar = document.createElement('div'); bar.className = 'wx ec-bar'; ui.appendChild(bar);
  const rowEl = document.createElement('div'); rowEl.className = 'ec-row'; bar.appendChild(rowEl);
  const goalEl = document.createElement('div'); goalEl.className = 'ec-goal'; bar.appendChild(goalEl);
  rowEl.innerHTML = KEYS.map((k) => `<div class="ec-res" data-k="${k}">${iconSvg(k, RES[k].color, 16)}<span>0</span></div>`).join('');
  const resEl = (k) => rowEl.querySelector(`[data-k="${k}"]`);

  // ---------------------------------------------------------------- helpers
  const prop = async (file) => { if (!file) return null; const o = await inst(file); cx.patchObj(o); return o; };
  const seen = new Set();
  const refreshStock = (flash_) => {
    if (flash_) seen.add(flash_);
    for (const k of KEYS) { const e = resEl(k); e.style.display = seen.has(k) ? '' : 'none'; e.querySelector('span').textContent = stock[k]; e.classList.toggle('on', stock[k] > 0); if (k === flash_) { e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); } }
    rowEl.style.display = seen.size ? '' : 'none';
  };
  const siteHtml = () => KEYS.filter((k) => POST_COST[k]).map((k) => `${iconSvg(k, RES[k].color, 12)}${Math.min(stock[k], POST_COST[k])}/${POST_COST[k]}`).join(' · ');
  const ents = () => getEnts();
  const portals = () => ents().filter((e) => e.kind === 'portal');
  const nodeEnt = (t) => ents().find((e) => e.kind === 'node' && e.t === t);
  const known = (e) => e.found || cx.revealAll();
  const tileQR = (q, r) => getW().map.get(q + ',' + r);
  const nodeAt = (q, r) => ents().find((e) => e.kind === 'node' && e.t.q === q && e.t.r === r);
  const updateNodeChip = (e) => {
    const b = e?.chip?.querySelector?.('.n-amt');
    if (!b || !e.node) return;
    const n = Math.max(0, Math.round(e.node.amount));
    b.textContent = String(n);
    b.style.color = n <= 4 ? '#ffb83a' : '#fff';
  };
  const spendVis = (e) => { e.node.spent = true; updateNodeChip(e); for (const it of e.t.decor || []) setItem(it, 0.35); };
  // online: the host owns the stockpile and the deposits; every machine shows the host's numbers
  const syncNode = (e) => { updateNodeChip(e); bus.tell('node', { q: e.t.q, r: e.t.r, a: e.node.amount }, true, `node:${e.t.q},${e.t.r}`); };
  const quickClear = (t) => { for (const it of t.decor || []) setItem(it, 0.0001); t.type = 'grass'; };
  let lastSig = '';
  const syncStock = () => { if (!bus.online || !bus.host) return; const sig = KEYS.map((k) => stock[k]).join(','); if (sig !== lastSig) { lastSig = sig; bus.tell('stock', { ...stock }, true, 'stock'); } };
  bus.on('stock', (d) => { for (const k of KEYS) { stock[k] = d[k] || 0; if (stock[k] > 0) seen.add(k); } refreshStock(); checkSite(); });
  bus.on('node', (d) => { const e = nodeAt(d.q, d.r); if (!e) return; e.node.amount = d.a; updateNodeChip(e); if (d.a <= 0 && !e.node.spent) spendVis(e); });
  bus.on('ask:node', (d) => { if (!d || typeof d !== 'object') return; const e = nodeAt(d.q, d.r); if (!e) return; const rawN = Number(d.n); if (!Number.isFinite(rawN) || rawN <= 0) return; const n = Math.min(Math.min(20, rawN), e.node.amount); e.node.amount -= n; if (e.node.amount <= 0 && !e.node.spent) spendVis(e); syncNode(e); });
  bus.on('ask:xp', (d) => { const n = Number(d?.n); if (Number.isFinite(n) && n > 0) C()?.addXp?.(Math.min(40, Math.round(n))); });
  bus.on('ask:dep', (d) => { if (!d || typeof d !== 'object' || !KEYS.includes(d.k)) return; const n = Number(d.n); if (!Number.isFinite(n) || n <= 0) return; stock[d.k] += Math.min(40, Math.round(n)); refreshStock(d.k); checkSite(); });
  bus.on('ask:pay', (d) => {
    if (!d || typeof d !== 'object' || !d.c || typeof d.c !== 'object' || Array.isArray(d.c)) return;
    const c = d.c;
    // Guests may only spend (never mint positive resources via ask:pay) and every cost must be a positive finite number
    if (!Object.keys(c).every((k) => KEYS.includes(k) && Number.isFinite(c[k]) && c[k] >= 0 && c[k] <= 500 && stock[k] >= c[k])) return;
    for (const k of Object.keys(c)) stock[k] = Math.max(0, Math.round(stock[k] - c[k]));
    refreshStock(); checkSite();
  });
  bus.on('ask:post', (d) => { const t = tileQR(d.q, d.r); if (t && !E.post && !placeWhy(t)) placePost(t, 'remote'); });
  bus.on('post', (d) => { const t = tileQR(d.q, d.r); if (t && !E.post) placePost(t, 'ev'); });
  bus.on('ask:buildpost', () => { buildPost('remote'); });
  bus.on('postbuilt', () => { buildPost('ev'); });

  const placeWhy = (t) => {
    if (!t) return 'Point at the ground';
    if (!isWalkable(t) || t.type === 'bridge') return 'Needs dry, flat ground';
    if (t.ramp || t.lv > 0 || (t.type !== 'grass' && t.type !== 'forest')) return 'Needs flat grass or forest';
    if ((t.node && !t.node.spent && t.node.amount > 0) || t.portal || t.camp || t.poi || t.scenery || t.boss || t.mini) return 'Something is already here';
    if (!getW().flood.dist.has(t.q + ',' + t.r)) return 'Your hero cannot reach this spot';
    if (portals().some((p) => hexDist(p.t.q, p.t.r, t.q, t.r) < 6)) return 'Too close to a spawn portal';
    return '';
  };

  // ---------------------------------------------------------------- carrying
  const setCarryProp = async () => {
    if (carryO) { things.remove(carryO); carryO = null; }
    if (!E.carry) return;
    const f = TOOL[E.carry.kind].prop; if (!f) return;
    const o = await prop(f); if (!E.carry) return; o.scale.setScalar(TOOL[E.carry.kind].sc); things.add(o); carryO = o;
  };
  const refreshHero = () => { const l = L(); l.was = null; setSlow(E.carry ? 0.82 : 1); };
  const takeLoad = (kind, n) => {
    E.carry = { kind, n }; seen.add(kind); refreshStock(); setCarryProp(); refreshHero(); sfx.thud?.();
    if (!chipCarry) { const pos = V(); chipCarry = { el: addChip('ec-carry', '', '#ffb83a', pos, () => !!E.carry), pos }; }
    chipCarry.el.innerHTML = `${iconSvg(kind, RES[kind].color, 13)}Carrying ${n} ${RES[kind].name}<small>No fighting while you carry · G: drop</small>`;
  };
  const dropLoad = (x, z, quiet) => {
    if (!E.carry) return;
    const c = E.carry, o = carryO; E.carry = null; carryO = null; const t = tileAt(x, z);
    if (o) { o.position.set(x, cx.gY(t, x, z), z); o.rotation.y = rand(0, 6.28); }
    piles.push({ kind: c.kind, n: c.n, o, x, z }); refreshHero();
    if (!quiet) { popText(V(x, cx.gY(t, x, z) + 1.2, z), 'DROPPED', { color: '#ffb83a', size: 0.5 }); sfx.thud?.(); }
  };
  const pickPile = (p) => {
    piles.splice(piles.indexOf(p), 1); if (p.o) things.remove(p.o); takeLoad(p.kind, p.n); const l = L(); l.c.play('PickUp', { once: true, fade: 0.05 }); E.anim = 0.7; sfx.thud?.({ x: l.x, z: l.z });
  };

  // handing the load over at the Command Post (or its site)
  const deposit = () => {
    const c = E.carry, p = E.post; if (!c || !p) return false;
    E.carry = null; const l = L(), o = carryO; carryO = null; refreshHero();
    const from = V(l.x, 1, l.z), to = V(p.t.x, 1.6 + (p.built ? 1 : 0), p.t.z); let t = 0;
    spawn({ update(dt) { t += dt * 2.2; const k = Math.min(1, t); if (o) { o.position.lerpVectors(from, to, k); o.position.y += Math.sin(k * Math.PI) * 1.4; o.scale.multiplyScalar(1 - 0.02); } if (k >= 1) { if (o) things.remove(o); sparks(to, { n: 10, speed: 3, color: 0xffe08a, mult: 5, life: 0.35 }); return false; } return true; } });
    const me = E.job;
    setTimeout(() => {
      if (me !== E.job || E.post !== p) return;
      if (guest()) bus.ask('dep', { k: c.kind, n: c.n }); else { stock[c.kind] += c.n; refreshStock(c.kind); }
      popText(V(p.t.x, 2.4, p.t.z), `+${c.n} ${RES[c.kind].name}`, { color: RES[c.kind].color, size: 0.6 }); ring(V(p.t.x, p.t.y + 0.1, p.t.z), { r: 1.6, color: 0xffe08a, life: 0.4, mult: 3 }); (sfx.deposit || sfx.thud)?.({ x: p.t.x, z: p.t.z }); checkSite();
    }, 380);
    return true;
  };
  const nearPost = (r = 2.05) => E.post && dist(L().x, L().z, E.post.t.x, E.post.t.z) < r;

  // The built Command Post is the first thing mobs can attack: hp, a health bar, and a game over if it falls.
  const POST_HP = 1200, POST_SINK = 0.3; let postMax = POST_HP, chipHp = null, hpShow = false, postS = null; // POST_SINK buries the model's stone footing so the post stands on the grass hex itself
  const postBlast = (p) => {
    p.dead = true; p.fall = 0; p.fx = 0; p.blown = false; const v = V(p.t.x, p.t.y + 1.2, p.t.z);
    explosion(v.clone().setY(p.t.y + 1.6), 1.6, { color: 0xff6a2a }); shake(0.8);
    for (let k = 0; k < 6; k++) puff(v.clone().add(V(rand(-1, 1), rand(0, 1), rand(-1, 1))), { size: 1.4, grow: 2.5, life: 1.6, color: 0x4a4038, rise: 1, a0: 0.6 });
    sparks(v, { n: 30, speed: 7, color: 0xffb050, mult: 6, life: 1 }); sfx.boom?.(0.8);
  };
  let postWarnAt = 0;
  const postHit = (dmg) => {
    const p = E.post; if (!p || !p.built || p.dead || guest()) return;
    p.hp = Math.max(0, p.hp - dmg); p.hurt = 0.2;
    const now = performance.now() / 1000, l = L();
    if (p.hp > 0 && now - postWarnAt >= 12 && l && dist(l.x, l.z, p.t.x, p.t.z) > 15) {
      postWarnAt = now;
      const pct = Math.max(1, Math.round((p.hp / Math.max(1, postMax)) * 100));
      toast(`<b style="color:#ff7a5a">⚠️ COMMAND POST UNDER ATTACK (${pct}%)!</b> · Return to defend or press <b>Y</b>!`, '#ff7a5a');
      sfx.horn?.();
    }
    if (p.hp <= 0) { postBlast(p); C()?.gameOver?.('Your Command Post was destroyed. Everything you built went with it.'); }
  };
  // the host reports the Command Post's health with every snapshot; guests copy it and play the same destruction
  bus.reg('post', () => (E.post?.built ? [Math.round(E.post.hp), postMax, E.post.dead ? 1 : 0] : undefined), ([hp, max, dead]) => {
    const p = E.post; if (!p || !p.built) return; postMax = max; if (hp < p.hp) p.hurt = 0.2; p.hp = hp; if (dead && !p.dead) postBlast(p);
  });
  const structures = () => {
    const p = E.post; if (!p || !p.built || p.dead) return [];
    return [postS ||= { get x() { return E.post.t.x; }, get z() { return E.post.t.z; }, rad: 1.5, get hp() { return E.post.hp; }, get max() { return postMax; }, hit: postHit, name: 'Command Post', post: true }];
  };

  // ---------------------------------------------------------------- Command Post: choose a spot, carry the materials, it builds itself
  const startPlacing = () => {
    if (E.post) { toast('<b>Command Post</b> already chosen', '#9fd8ff'); return; }
    E.placing = true; E.ghost ||= (() => {
      const pts = Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return V(Math.cos(a) * 1.12, 0.14, Math.sin(a) * 1.15); });
      const o = new THREE.Group(); o.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x58ff9a, toneMapped: false })));
      const f = new THREE.Mesh(new THREE.CircleGeometry(1.1, 6), new THREE.MeshBasicMaterial({ color: 0x58ff9a, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false })); f.rotation.x = -Math.PI / 2; f.rotation.z = Math.PI / 6; f.position.y = 0.13; o.add(f); o.userData.f = f; return o;
    })();
    things.add(E.ghost); { const l = L(), t = tileAt(l.x, l.z); E.ghost.position.set(t.x, t.y, t.z); why = placeWhy(t); E.ghostOk = !why; E.ghost.children[0].material.color.set(why ? 0xff5a4a : 0x58ff9a); E.ghost.userData.f.material.color.set(why ? 0xff5a4a : 0x58ff9a); }
    sfx.ping?.(1); toast('<b>Choose your Command Post spot</b> · click flat ground · Esc cancels', '#ffd34d');
  };
  const stopPlacing = () => { E.placing = false; if (E.ghost) things.remove(E.ghost); };
  const moveGhost = (e) => {
    if (!E.placing) return; const P = groundHit(e); if (!P) return; const t = tileAt(P.x, P.z);
    why = placeWhy(t); E.ghostOk = !why; const col = E.ghostOk ? 0x58ff9a : 0xff5a4a;
    E.ghost.position.set(t ? t.x : P.x, t ? t.y : 0, t ? t.z : P.z); E.ghost.children[0].material.color.set(col); E.ghost.userData.f.material.color.set(col);
  };
  dom.addEventListener('pointermove', moveGhost);
  const placePost = async (t, src) => {
    if (src !== 'ev') {
      why = placeWhy(t); if (why) { sfx.thud?.(); toast(`<b>Can't build there</b> · ${why}`, '#ff8a7a'); return true; }
      if (guest()) { stopPlacing(); bus.ask('post', { q: t.q, r: t.r }); sfx.chime?.(); return true; }
    }
    if (E.post) return true;
    stopPlacing(); const me = ++E.job;
    const mine = E.post = { t, built: false, pad: null }; sfx.chime?.(); ring(V(t.x, t.y + 0.1, t.z), { r: 2.2, color: 0xffd34d, life: 0.6, mult: 3 });
    bus.tell('post', { q: t.q, r: t.r }, true, 'post');
    const pad = await prop('building_dirt.gltf'); if (pad) { pad.position.set(t.x, t.y, t.z); if (E.post === mine && !mine.built && !building) { things.add(pad); mine.pad = pad; } }
    const flag = await prop('flag_blue.gltf'); if (flag) { flag.position.set(t.x + 0.7, t.y, t.z - 0.6); flag.scale.setScalar(1.3); if (E.post === mine && !mine.built && !building) { things.add(flag); mine.flag = flag; } }
    chipSite = { el: addChip('ec-site', '', '#9fd8ff', V(t.x, t.y + 2.2, t.z), () => !!E.post && !E.post.built) };
    chipSite.el.innerHTML = `<b>Command Post site</b><em>${siteHtml()}</em>`;
    if (t.type === 'forest') { // a forest spot has to be cleared before anything can stand there
      if (src) quickClear(t);
      else { toast('Walking over to clear the trees…', '#9fd8ff'); const ok = await walkTo(t); if (me !== E.job || !E.post) return true;
        if (ok || dist(L().x, L().z, t.x, t.z) < 1.8) await clearTrees(t, me); }
    }
    toast('<b>Command Post site marked</b> · carry <b>10 wood</b> and <b>5 stone</b> to it', '#ffd34d');
    return true;
  };
  const clearTrees = async (t, me) => {
    const l = L(); E.anim = 99; l.c.play('Chopping', { fade: 0.1 }); holdTool(l.c, toolFile('wood')); const trees = (t.decor || []).slice();
    for (let k = 1; k <= 4; k++) {
      await new Promise((r) => setTimeout(r, 520)); if (me !== E.job) { E.anim = 0; dropTool(l.c); return; }
      sfx.hammer?.(); const p = V(t.x, 0.5, t.z); debris(p, { n: 10, speed: 4, colors: [0x4f8f3a, 0x6b4a2a], size: 0.12 }); puff(p, { size: 0.9, grow: 1.5, life: 1, color: 0x6e8a55, rise: 0.4 });
      for (const it of trees) setItem(it, 1 - k / 4 * 0.95);
    }
    for (const it of trees) setItem(it, 0.0001); t.type = 'grass'; sfx.thud?.(); popText(V(t.x, 1.8, t.z), 'SPACE CLEARED', { color: '#bfe6ff', size: 0.6 });
    E.anim = 0; l.was = null; dropTool(l.c);
  };
  let building = false;
  const siteReady = () => !!E.post && !E.post.built && KEYS.every((k) => stock[k] >= (POST_COST[k] || 0));
  // Materials arriving never start the build; the player decides when (F at the site, click it, or the banner button).
  const checkSite = () => {
    const p = E.post; if (!p || p.built || building) return;
    const ready = siteReady();
    if (chipSite) chipSite.el.innerHTML = ready ? `<b>Ready to build</b><em>Press F here or click</em>` : `<b>Command Post site</b><em>${siteHtml()}</em>`;
    if (ready && !p.told) { p.told = true; sfx.chime?.(); toast('<b>Materials ready</b> · walk to the site and press <b>F</b> (or click it) to build', '#ffd34d'); }
  };
  const buildPost = async (src) => {
    const p = E.post; if (!p || p.built || building) return;
    if (!src) {
      if (!siteReady() || C()?.dead) return;
      if (dist(L().x, L().z, p.t.x, p.t.z) > 2.35) { if (E.carry) { toast('<b>Hands full</b> · deliver or drop the load first', '#ffb83a'); return; } const me = ++E.job; const ok = await walkTo(p.t); if (me !== E.job || (!ok && dist(L().x, L().z, p.t.x, p.t.z) > 2.35)) return; }
      if (guest()) { bus.ask('buildpost'); return; }
    } else if ((src === 'remote' || src === 'ai') && !siteReady()) return;
    building = true; if (src !== 'ev') { for (const k of Object.keys(POST_COST)) stock[k] -= POST_COST[k]; refreshStock(); }
    if (chipSite) chipSite.el.style.display = 'none';
    if (p.pad) things.remove(p.pad); if (p.flag) things.remove(p.flag);
    const l = L(); if (!src) { E.anim = 99; l.c.play('Hammering', { fade: 0.1 }); }
    p.obj = await buildOn(p.t, 'building_townhall_blue.gltf', 5, 'COMMAND POST BUILT'); p.obj.position.y = -POST_SINK; p.built = true; p.hp = postMax; building = false; if (!src) { E.anim = 0; l.was = null; }
    bus.tell('postbuilt', {}, true, 'postbuilt');
    toast('<b>Command Post built</b> · deliveries now go into your stockpile, ready for walls and towers', '#7dffa0');
  };

  // ---------------------------------------------------------------- harvesting
  const cancelWork = (msg) => {
    if (!E.work) return; E.work = null; dropTool(L().c); chipWork?.el && (chipWork.el.style.display = 'none'); E.anim = 0; L().was = null; if (msg) toast(msg, '#ff8a7a');
  };
  const harvest = async (e) => {
    const t = e.t, k = e.node.kind, T = TOOL[k]; if (!T) return;
    if (E.carry) { toast('<b>Your hands are full</b> · deliver to the Command Post or drop it (G)', '#ffb83a'); sfx.thud?.(); return; }
    if (e.node.amount <= 0) { toast('That deposit is empty', '#ff8a7a'); return; }
    const me = ++E.job; cancelWork();
    // work from whichever side the hero comes from, stepping round to the nearest open ground if that side is blocked
    const l0 = L(); let ax = l0.x - t.x, az = l0.z - t.z; if (Math.hypot(ax, az) < 0.3) { ax = -Math.sin(l0.ry); az = -Math.cos(l0.ry); }
    const base = Math.atan2(ax, az); let sx = t.x, sz = t.z;
    for (const [r, da] of [0.6, 0.42, 0.25].flatMap((r) => [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1, Math.PI].map((a) => [r, a]))) {
      const x = t.x + Math.sin(base + da) * r, z = t.z + Math.cos(base + da) * r;
      if (roomAt(x, z, t.x, t.z)) { sx = x; sz = z; break; }
    }
    const ok = await walkTo(t); if (me !== E.job) return;
    if (!ok && dist(L().x, L().z, t.x, t.z) > 1.55) return;
    const l = L(); if (C()?.dead) return;
    E.work = { e, k, T, t: 0, got: 0, need: T.time, sx, sz }; E.anim = 99; l.c.play(T.anim, { fade: 0.12 }); l.ry = Math.atan2(t.x - l.x, t.z - l.z); holdTool(l.c, toolFile(k));
    if (!chipWork) { const pos = V(); chipWork = { el: addChip('ec-prog', '<span></span><i></i>', '#ffd34d', pos, () => !!E.work), pos }; }
  };
  const finishWork = async () => {
    const { e, k, T } = E.work, l = L(); E.work = null; E.anim = 0; dropTool(l.c); chipWork.el.style.display = 'none';
    const n = Math.min(T.n, e.node.amount); e.node.amount -= n; (k === 'wood' ? sfx.hammer : sfx.clank)?.({ x: e.t.x, z: e.t.z });
    if (guest()) bus.ask('node', { q: e.t.q, r: e.t.r, n }); else syncNode(e);
    debris(V(l.x, l.c.wrap.position.y + 0.4, l.z), { n: 8, speed: 3, size: 0.1 });
    if (k === 'gems') { if (guest()) bus.ask('xp', { n: n * 2 }); else C()?.addXp?.(n * 2); popText(V(e.t.x, 2, e.t.z), `+${n * 2} team XP`, { color: '#c9a6ff', size: 0.6 }); l.was = null; }
    else { takeLoad(k, n); l.c.play('PickUp', { once: true, fade: 0.05 }); E.anim = 0.6; }
    if (e.node.amount <= 0) { spendVis(e); toast(`<b>${RES[k].name} deposit cleared</b> · ground is now open to build!`, '#7dffa0'); }
  };

  // ---------------------------------------------------------------- input
  const tileClick = (t) => {
    if (E.placing) { placePost(t); return true; }
    if (!t) return false;
    if (E.post && t === E.post.t && !E.carry && siteReady()) { buildPost(); return true; }
    const e = nodeEnt(t);
    if (e && known(e)) { harvest(e); return true; }
    if (E.post && t === E.post.t && E.carry) { ++E.job; walkTo(t).then((ok) => { if (ok || nearPost(2.2)) deposit(); }); return true; }
    const p = piles.find((q) => tileAt(q.x, q.z) === t); if (p && !E.carry) { walkTo(t).then(() => { if (dist(L().x, L().z, p.x, p.z) < 1.5) pickPile(p); }); return true; }
    return false;
  };
  const interact = () => {
    const l = L(); if (C()?.dead) return;
    if (E.carry && nearPost()) { deposit(); return; }
    if (siteReady() && !E.carry && nearPost(2.35)) { buildPost(); return; }
    const p = piles.find((q) => dist(q.x, q.z, l.x, l.z) < 1.5); if (p && !E.carry) { pickPile(p); return; }
    if (E.carry) { toast('<b>Your hands are full</b> · walk to the Command Post' + (E.post ? '' : ' (press B to choose its spot first)'), '#ffb83a'); return; }
    let best = null, bd = 2.25; for (const e of ents()) if (e.kind === 'node' && known(e) && e.node.amount > 0) { const d = dist(e.t.x, e.t.z, l.x, l.z); if (d < bd) { bd = d; best = e; } }
    if (best) harvest(best); else toast('Nothing to harvest here · click a deposit (the icons on the map)', '#9fd8ff');
  };
  window.addEventListener('keydown', (e) => {
    if (!cx.active() || C()?.extracted || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.code === 'KeyF') { interact(); e.preventDefault(); }
    else if (e.code === 'KeyG' && E.carry && !C()?.dead) { dropLoad(L().x, L().z); }
    else if (e.code === 'KeyB' && (E.placing || !E.post)) { E.placing ? stopPlacing() : startPlacing(); }
    else if (e.code === 'Escape' && E.placing) stopPlacing();
  });

  // ---------------------------------------------------------------- every frame
  const goal = () => {
    if (E.carry) return ['#ffb83a', `<b>Carrying ${E.carry.n} ${RES[E.carry.kind].name}</b>`];
    if (!E.post) return ['#ffd34d', `<b>🏰 Place Command Post</b> <button class="ec-btn" id="ec-b">Place · B</button>`];
    if (siteReady()) return ['#ffd34d', `<b>🏰 Command Post ready!</b> <button class="ec-btn" id="ec-build">Build · F</button>`];
    if (!E.post.built) return ['#9fd8ff', `<b>Stock Command Post</b> ${siteHtml()}`];
    // Once Command Post is built, stay out of the player's way — no ever-present flashing banner!
    return null;
  };
  // a bobbing arrow over the next thing to walk to
  const nextTarget = () => {
    const p = E.post; if (!p || p.built && !E.carry) return null;
    if (E.carry) return { x: p.t.x, z: p.t.z, y: p.t.y + 2.6, label: 'DELIVER HERE', c: '#ffb83a' };
    if (siteReady()) return { x: p.t.x, z: p.t.z, y: p.t.y + 2.6, label: 'BUILD HERE', c: '#ffd34d' };
    const need = KEYS.find((k) => POST_COST[k] && stock[k] < POST_COST[k]); if (!need) return null;
    const l = L(); let best = null, bd = 1e9;
    for (const e of ents()) if (e.kind === 'node' && e.node.kind === need && e.node.amount > 0 && known(e)) { const d = dist(e.t.x, e.t.z, l.x, l.z); if (d < bd) { bd = d; best = e; } }
    return best && { x: best.t.x, z: best.t.z, y: best.t.y + 2.2, label: (need === 'wood' ? 'CHOP' : 'MINE') + ' ' + RES[need].name.toUpperCase(), c: RES[need].color };
  };
  let goalKey = '';
  const lt = new THREE.Vector3();
  onTick((dt) => {
    syncStock();
    if (!cx.active()) return;
    const l = L(), c = C();
    if (E.anim > 0 && E.anim < 50) { E.anim -= dt; if (E.anim <= 0) { E.anim = 0; l.was = null; } }
    // harvesting
    if (E.work) {
      const W_ = E.work;
      if (keysDown() || c?.dead) cancelWork();
      else if (c && c.hero.hitT > 0.1 && c.on) cancelWork('<b>Interrupted!</b> · you were hit while harvesting');
      else {
        W_.t += dt; const f = Math.min(1, W_.t / W_.need), k = Math.min(1, dt * 7); l.x += (W_.sx - l.x) * k; l.z += (W_.sz - l.z) * k; l.ry = Math.atan2(W_.e.t.x - l.x, W_.e.t.z - l.z);
        if (W_.k !== 'gems') { // one "+1" per swing so the load visibly builds up
          const n = Math.min(W_.T.n, W_.e.node.amount), want = f >= 1 ? n : Math.floor(f * n);
          while (W_.got < want) { W_.got++; popText(V(l.x + rand(-0.3, 0.3), l.c.wrap.position.y + 1.9, l.z), `+1 ${RES[W_.k].name}`, { color: RES[W_.k].color, size: 0.5 }); (W_.k === 'wood' ? sfx.hammer : sfx.clank)?.({ x: l.x, z: l.z }); }
        }
        const danger = c?.on && c.mobs().some((m) => m.state !== 'dead' && m.vis && dist(m.x, m.z, l.x, l.z) < 5);
        if (chipWork) { chipWork.pos.set(l.x, l.c.wrap.position.y + 1.7, l.z); chipWork.el.classList.toggle('bad', !!danger); chipWork.el.style.setProperty('--p', f * 100 + '%'); chipWork.el.querySelector('span').textContent = danger ? 'Enemies close!' : W_.T.verb + '…'; }
        if (Math.random() < dt * 5) { const p = e0(W_); debris(V(p.x, 0.4, p.z), { n: 2, speed: 2.2, size: 0.08, colors: W_.k === 'wood' ? [0x8a5a2a, 0x4f8f3a] : [0x9aa3b0, 0x6d7683] }); }
        if (f >= 1) finishWork();
      }
    }
    // carried load rides in front of the hero
    if (carryO && E.carry) { carryO.position.set(l.x + Math.sin(l.ry) * 0.34, l.c.wrap.position.y + 0.62, l.z + Math.cos(l.ry) * 0.34); carryO.rotation.y = l.ry; }
    if (chipCarry) chipCarry.pos.set(l.x, l.c.wrap.position.y + 1.7, l.z);
    if (E.carry && nearPost() && !building && !(c?.dead)) deposit();
    // goal banner (only shown during Command Post setup or while carrying — hidden cleanly once Post is built!)
    const g0 = goal();
    if (!g0 && !E.placing) {
      goalEl.style.display = 'none';
      goalKey = '';
    } else {
      goalEl.style.display = '';
      const [col, html] = g0 || ['#ffd34d', ''], key = col + html + (E.placing ? why : '');
      if (key !== goalKey) {
        goalKey = key; goalEl.style.setProperty('--c', col); goalEl.innerHTML = E.placing ? `<b>Place Command Post</b> ${why ? `<span style="color:#ff8a7a">${why}</span>` : 'Click flat ground · Esc'}` : html;
        const b = goalEl.querySelector('#ec-b'); if (b) b.onclick = (ev) => { ev.stopPropagation(); startPlacing(); };
        const bb = goalEl.querySelector('#ec-build'); if (bb) bb.onclick = (ev) => { ev.stopPropagation(); buildPost(); };
      }
    }
    const nt = E.placing || building ? null : nextTarget();
    if (nt) {
      if (!chipArrow) { const pos = V(); chipArrow = { el: addChip('ec-arrow', '', '#fff', pos, () => !!arrowOn), pos }; }
      chipArrow.pos.set(nt.x, nt.y, nt.z); chipArrow.el.style.setProperty('--c', nt.c); if (arrowKey !== nt.label) { arrowKey = nt.label; chipArrow.el.innerHTML = `<small>${nt.label}</small>▼`; }
    }
    arrowOn = !!nt;
    // Command Post health bar, shown once it has taken damage
    const P = E.post, hurtNow = !!(P && P.built && !P.dead && P.hp < postMax);
    if (hurtNow) {
      if (!chipHp) { const pos = V(); chipHp = { el: addChip('ec-hp', '<span></span><i></i>', '#ff6a5a', pos, () => hpShow), pos }; }
      chipHp.pos.set(P.t.x, P.t.y + 2.4, P.t.z); const pc = P.hp / postMax * 100; chipHp.el.style.setProperty('--p', pc + '%'); chipHp.el.querySelector('span').textContent = `Command Post ${Math.ceil(P.hp)}`; chipHp.el.classList.toggle('bad', pc < 35);
    }
    hpShow = hurtNow; if (P && P.hurt > 0) P.hurt -= dt;
    // the destroyed Command Post is torn apart by a chain of explosions, then goes up in one last blast and leaves smoking rubble
    if (P && P.dead && P.obj && P.fall < 4.4) {
      P.fall += dt; const k = Math.min(1, P.fall / 3.2), o = P.obj, sh = k * 0.05;
      if (!P.blown) {
        o.position.set(P.t.x + rand(-sh, sh), -POST_SINK + rand(0, sh), P.t.z + rand(-sh, sh)); o.rotation.z = Math.sin(P.fall * 30) * 0.015 * k + k * 0.05; o.rotation.x = Math.sin(P.fall * 23) * 0.01 * k;
        if ((P.fx -= dt) <= 0) {
          P.fx = 0.34 - 0.22 * k; const a = rand(0, 6.283), r = rand(0, 1.7), v = V(P.t.x + Math.cos(a) * r, P.t.y + rand(0.3, 3.2), P.t.z + Math.sin(a) * r);
          explosion(v, rand(0.45, 0.85), { color: Math.random() < 0.35 ? 0xff5a2a : 0xff9a3a, dirt: false });
          sparks(v, { n: 16, speed: 8, color: 0xffb050, mult: 6, life: 0.9 }); sfx.boom?.(0.25 + 0.3 * k);
        }
        if (Math.random() < dt * 14) puff(V(P.t.x + rand(-1.3, 1.3), P.t.y + rand(1.5, 3.2), P.t.z + rand(-1.3, 1.3)), { size: rand(0.7, 1.2), grow: 1.6, life: 0.7, color: 0xff7a2a, fire: true, mult: 3, rise: 2, a0: 0.8 });
        if (P.fall >= 3.1) {
          P.blown = true; const c = V(P.t.x, P.t.y + 1.2, P.t.z);
          explosion(c, 3, { color: 0xff7a2a }); explosion(c.clone().setY(P.t.y + 3), 2, { color: 0xffb050, dirt: false }); flash(c, { color: 0xffd08a, k: 120, life: 0.6, dist: 20 }); dome(c, { r: 7, color: 0xffa040, life: 0.7, mult: 3 }); ring(V(P.t.x, P.t.y + 0.1, P.t.z), { r: 11, color: 0xffc070, life: 1, mult: 3 });
          P.rubble = shatter(o, { origin: V(P.t.x, P.t.y + 0.8, P.t.z), speed: 11, groundY: P.t.y, life: 30 }); sparks(c, { n: 90, speed: 15, color: 0xffb050, mult: 6, life: 1.4 }); shake(0.9); sfx.boom?.(1);
          pyro(V(P.t.x, P.t.y, P.t.z), { reach: 4.5, alive: () => !!E.post && E.post === P });
        }
      } else if ((P.fx -= dt) <= 0) {
        P.fx = 0.1; const a = rand(0, 6.283), r = rand(0, 1.6);
        puff(V(P.t.x + Math.cos(a) * r, P.t.y + 0.3, P.t.z + Math.sin(a) * r), { size: rand(0.9, 1.5), grow: 2, life: 1.6, color: Math.random() < 0.3 ? 0xff7a2a : 0x2e2924, fire: Math.random() < 0.3, rise: 1.2, a0: 0.55 });
      }
    }
  });
  const e0 = (w) => ({ x: w.e.t.x + rand(-0.4, 0.4), z: w.e.t.z + rand(-0.4, 0.4) });

  const reset = () => {
    E.work = null; try { dropTool(L().c); } catch (e) { /* no hero yet */ } E.post?.rubble?.stop(); E.carry = null; E.post = null; E.placing = false; E.anim = 0; ++E.job; building = false; carryO = null; piles.length = 0; chipWork = chipCarry = chipSite = null; goalKey = '';
    for (const k of KEYS) stock[k] = 0; seen.clear(); postMax = POST_HP; lastSig = ''; refreshStock(); setSlow(1);
  };
  refreshStock();
  return {
    carrying: () => !!E.carry, working: () => !!E.work || E.anim > 0, holding: () => !!E.carry,
    canPay: (c) => Object.keys(c).every((k) => stock[k] >= c[k]),
    pay: (c, sign = -1) => { if (guest()) { bus.ask('pay', { c, sign }); return; } for (const k of Object.keys(c)) { stock[k] = Math.max(0, stock[k] + sign * c[k]); seen.add(k); } refreshStock(); checkSite(); },
    animate: (name, sec) => { if (E.work || E.carry) return; const l = L(); if (E.anim <= 0) { l.c.play(name, { fade: 0.1 }); } E.anim = sec; },
    upgradePost: (hp, tier = null) => {
      postMax += hp;
      if (E.post) {
        E.post.hp = postMax;
        // Only evolve the 3D Castle visual when an explicit higher Command Post Tier (2 Keep / 3 Citadel) is granted
        if (tier != null && tier > (E.post.tier || 1)) {
          E.post.tier = tier;
          const file = tier >= 3 ? 'building_castle_yellow.gltf' : 'building_castle_blue.gltf';
          (async () => {
            try {
              const next = await inst(file);
              if (!E.post || E.post.dead) return;
              cx.patchObj(next);
              const t = E.post.t;
              next.position.set(t.x, -POST_SINK, t.z);
              next.scale.setScalar(tier >= 3 ? 1.12 : 1.05);
              if (E.post.obj) things.remove(E.post.obj);
              things.add(next);
              E.post.obj = next;
              // Tier 3 Grand Citadel gets an unmistakable hovering golden arcane crown crystal!
              if (tier >= 3) {
                const crown = new THREE.Mesh(
                  new THREE.OctahedronGeometry(0.45, 0),
                  new THREE.MeshStandardMaterial({ color: 0xffd34d, emissive: 0xffb830, emissiveIntensity: 0.9, flatShading: true })
                );
                crown.position.set(0, 4.9, 0);
                next.add(crown);
                E.post.crown = crown;
              }
              ring(V(t.x, t.y + 0.15, t.z), { r: tier >= 3 ? 8.5 : 6.5, color: tier >= 3 ? 0xffd34d : 0x7fd8ff, life: 1.0, mult: 3.5 });
              sparks(V(t.x, t.y + 2.6, t.z), { n: tier >= 3 ? 65 : 40, speed: 8, color: tier >= 3 ? 0xffe48a : 0x9fd8ff, mult: 7, life: 1.1 });
            } catch {}
          })();
        }
      }
    },
    get postMax() { return postMax; },
    tileClick, reset, stock, dropOnDeath: (x, z) => { cancelWork(); dropLoad(x, z, true); },
    get post() { return E.post; }, structures, startPlacing, placePost, buildPost, placeWhy, siteReady, give: (n = 20) => { for (const k of KEYS) { stock[k] += n; seen.add(k); } refreshStock(); checkSite(); },
    mini: (c, mx, my) => { const p = E.post; if (!p) return; c.fillStyle = p.built ? '#58b4ff' : '#ffd34d'; c.strokeStyle = '#0b1220'; c.lineWidth = 3; c.beginPath(); c.rect(mx(p.t.x) - 10, my(p.t.z) - 10, 20, 20); c.fill(); c.stroke(); },
    get state() { return { carry: E.carry, work: !!E.work, post: E.post && { built: E.post.built }, stock: { ...stock }, piles: piles.length, placing: E.placing }; },
    dropLoad: () => dropLoad(L().x, L().z), harvest, interact,
    // helper bots: nodes they may work, and taking a load out of one (shrinks the deposit the same way the hero does)
    nodes: () => ents().filter((e) => e.kind === 'node' && e.node.kind !== 'gems' && TOOL[e.node.kind] && e.node.amount > 0 && known(e)),
    take: (e, want) => { const n = Math.min(want, e.node.amount); e.node.amount -= n; if (e.node.amount <= 0) { e.node.spent = true; for (const it of e.t.decor || []) setItem(it, 0.35); } syncNode(e); return n; },
    devHarvest: (kind) => { const l = L(); let best = null, bd = 1e9; for (const e of ents()) if (e.kind === 'node' && e.node.kind === kind && e.node.amount > 0) { const d = dist(e.t.x, e.t.z, l.x, l.z); if (d < bd) { bd = d; best = e; } } if (best) harvest(best); return best ? bd : null; },
  };
};
