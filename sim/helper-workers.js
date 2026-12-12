import { DIRS, isWalkable, canStep } from './world-gen.js';
import { BOT_HP, HELPER_FILES, MAX_BOTS, botCost } from './shop.js';

const harvest = { wood: [3, 6], stone: [3.5, 6], copper: [4, 6], iron: [4, 6], silver: [4.5, 5], gold: [4.5, 5], gems: [3.75, 4] };
const idle = () => ({ role: 'auto' });

// Reuse the same search if a preferred job is unreachable (e.g. behind a sealed wall).
function routesFrom(W, from) {
  const prev = new Map([[from, null]]), open = [from];
  let head = 0;
  return to => {
    if (!from || !to) return null;
    const goals = isWalkable(to) ? [to] : DIRS.map(([q,r]) => W.map.get(`${to.q+q},${to.r+r}`)).filter(isWalkable);
    if (!goals.length) return null;
    let dest = goals.find(t => prev.has(t));
    while (!dest && head < open.length) {
      const t = open[head++];
      for (let k = 0; k < DIRS.length; k++) {
        const [dq, dr] = DIRS[k], n = W.map.get(`${t.q + dq},${t.r + dr}`);
        if (n && !prev.has(n) && canStep(t, n, k)) { prev.set(n, t); open.push(n); if (goals.includes(n)) dest = n; }
      }
    }
    if (!dest) return null;
    const path = [];
    for (let p = dest; p !== from; p = prev.get(p)) path.push(p);
    return path.reverse();
  };
}

export function createWorkers({ W, tileAt, nodes, explored, stock, structs, players, canPay, pay, gainXp, emitWorld }) {
  const bots = [];
  let serial = 0;
  const findOpen = (origin, offset = 0) => {
    const start = W.map.get(`${origin.q},${origin.r}`);
    if (!start) return null;
    const seen = new Set([`${start.q},${start.r}`]), q = [start];
    for (let i = 0; i < q.length && i < 120; i++) {
      const cur = q[i];
      for (let k = 0; k < DIRS.length; k++) {
        const [dq, dr] = DIRS[(k + offset) % DIRS.length];
        const nk = `${cur.q + dq},${cur.r + dr}`;
        if (seen.has(nk)) continue;
        seen.add(nk);
        const n = W.map.get(nk);
        if (!n) continue;
        if (isWalkable(n)) return n;
        q.push(n);
      }
    }
    return null;
  };
  const buy = (post) => {
    if (bots.length >= MAX_BOTS) return 'All six helper slots are occupied.';
    const cost = botCost(bots.length);
    if (!canPay(cost)) return 'Not enough materials to hire this helper.';
    const site = findOpen(post, bots.length);
    if (!site) return 'Leave a walkable tile beside the Command Post to hire a helper.';
    const id = ++serial, file = HELPER_FILES[(id - 1) % HELPER_FILES.length];
    const b = { id, file, x: site.x, z: site.z, ry: 0, hp: BOT_HP, ord: idle(), queue: [], wait: 0, anim: 'Idle_A' };
    pay(cost); bots.push(b);
    emitWorld('bot', { id, file, x: b.x, z: b.z, ry: b.ry }, true, 'bot' + id);
    return null;
  };
  const clearJob = (b) => { b.job = null; b.path = null; b.work = 0; b.anim = 'Idle_A'; };
  const order = (d, actor) => {
    if (typeof d.id !== 'string') return;
    if (d.id === 'build' || d.id === 'gems') {
      const reason = d.id === 'build' ? 'Online building sites finish on placement.' : 'Dropped XP is already collected for the squad.';
      emitWorld('shopResult', { n: actor.nid, reason }, false);
      return;
    }
    const pref = d.id === 'res_gems' ? 'gems' : d.id;
    const gathers = d.id !== 'gems' && (Object.hasOwn(harvest, pref) || pref === 'ore');
    if (!gathers && !['repair', 'auto', 'follow', 'defend'].includes(d.id)) return;
    for (const b of bots) {
      if (d.bid && d.bid !== b.id) continue;
      const o = { role: gathers ? 'harvest' : d.id, pref: gathers ? pref : null, left: 3, who: actor.nid, x: actor.x, z: actor.z };
      if (d.queue && b.ord.role !== 'auto') { if (b.queue.length < 3) b.queue.push(o); }
      else { b.ord = o; b.queue = []; b.wait = 0; clearJob(b); }
    }
  };
  const next = (b) => { b.ord = b.queue.shift() || idle(); };
  const plan = (b, post) => {
    const o = b.ord, near = (t) => Math.hypot(t.x - b.x, t.z - b.z);
    const route = routesFrom(W, tileAt(b.x, b.z));
    const start = (type, ref) => {
      const path = route(tileAt(ref.x, ref.z));
      if (!path) return false;
      b.path = path; b.job = { type, ref }; b.work = 0; return true;
    };
    if (b.carry) return start('deliver', post);
    if (['auto', 'repair', 'defend'].includes(o.role)) {
      const s = structs.filter(s => !s.dead && s.hp < s.max * (o.role === 'auto' ? 0.7 : 1) && (o.role !== 'defend' || Math.hypot(s.x - o.x, s.z - o.z) <= 12)).sort((a, c) => near(a) - near(c));
      for (const ref of s) if (start('repair', ref)) return true;
    }
    if (o.role === 'auto' || o.role === 'harvest') {
      const score = n => near(n) / 4 + (o.pref ? 0 : (stock[n.kind] || 0) + (n.kind === 'wood' || n.kind === 'stone' ? 0 : 10)) + bots.filter(w => w !== b && w.job?.ref === n).length * 8;
      const candidates = [...nodes.values()].filter(n => n.amount > 0 && explored[tileAt(n.x, n.z).i] && (!o.pref || (o.pref === 'ore' ? !['wood', 'stone', 'gems'].includes(n.kind) : o.pref === n.kind)));
      for (const { n } of candidates.map(n => ({ n, score: score(n) })).sort((a, c) => a.score - c.score)) if (start('harvest', n)) return true;
    }
    const who = o.role === 'follow' && players.find(p => p.nid === o.who);
    if (who || o.role === 'defend') { const ref = who || o; return near(ref) > 3 && start('hold', ref); }
    if (o.role !== 'auto') next(b);
    return near(post) > 4 && start('hold', post);
  };
  const step = (dt, post, mobGrid) => {
    if (!bots.length || !post?.built || post.dead) return;
    const exposed = players.every(p => p.H.dead);
    for (let i = bots.length - 1; i >= 0; i--) {
      const b = bots[i];
      if (exposed) mobGrid.query(b.x, b.z, 7, m => {
        if (m.state === 'dead' || m.state === 'idle' || m.state === 'spawn') return;
        if (Math.hypot(m.x - b.x, m.z - b.z) < (m.d.ranged ? 4.5 : m.d.rng + 0.8) + m.rad)
          b.hp -= m.d.dmg / m.d.cd * (m.d.ranged ? 0.4 : 0.55) * (b.ord.role === 'defend' ? 0.5 : 1) * dt;
      });
      if (b.hp <= 0) { bots.splice(i, 1); emitWorld('botx', { id: b.id }, true, 'bot' + b.id); continue; }
      if (!exposed && Math.hypot(b.x - post.x, b.z - post.z) < 5) b.hp = Math.min(BOT_HP, b.hp + 5 * dt);
      if (!b.job && ((b.wait -= dt) > 0 || !plan(b, post))) { if (b.wait <= 0) b.wait = 1.2; continue; }
      const t = b.path[0];
      if (t) {
        if (!isWalkable(t)) { clearJob(b); continue; }
        const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz), f = Math.min(1, dt * 4.1 / (d || 1));
        b.x += dx * f; b.z += dz * f; b.ry = Math.atan2(dx, dz); b.anim = 'Running_A';
        if (f === 1) b.path.shift();
        continue;
      }
      const { type, ref } = b.job;
      if (type === 'deliver') {
        const { kind, n } = b.carry;
        if (kind === 'gems') gainXp(n); else pay({ [kind]: n }, 1);
        b.carry = null; if (b.ord.role === 'harvest' && --b.ord.left <= 0) next(b);
      } else if (type === 'harvest' && ref.amount > 0) {
        b.anim = ref.kind === 'wood' ? 'Chopping' : 'Pickaxing';
        const [seconds, load] = harvest[ref.kind];
        if ((b.work += dt) < seconds) continue;
        const n = Math.min(ref.amount, load); ref.amount -= n; b.carry = { kind: ref.kind, n };
        emitWorld('node', { q: ref.q, r: ref.r, a: ref.amount }, true, `node:${ref.q},${ref.r}`);
      } else if (type === 'repair' && !ref.dead) {
        b.anim = 'Hammering'; ref.hp = Math.min(ref.max, ref.hp + ref.max * 0.13 * dt);
        if (ref.hp < ref.max) continue;
        if (b.ord.role === 'repair' && --b.ord.left <= 0) next(b);
      } else b.wait = 0.5;
      clearJob(b);
    }
  };
  const evict = (tile, openFor) => {
    for (const b of bots) {
      if (tileAt(b.x, b.z) !== tile && Math.hypot(b.x - tile.x, b.z - tile.z) >= 0.95) continue;
      const n = openFor ? openFor(b.x, b.z) : findOpen(tile);
      if (!n) continue;
      b.x = n.x; b.z = n.z; clearJob(b); b.wait = 0;
    }
  };
  const snapshot = () => bots.map(b => [b.id, +b.x.toFixed(2), +b.z.toFixed(2), +b.ry.toFixed(2), b.anim, b.carry?.kind || 0, b.carry?.n || 0, b.ord.role, Math.round(b.hp), b.ord.pref || 0, b.ord.x || 0, b.ord.z || 0, b.job?.type || 0, b.job?.ref?.kind || 0]);
  return { buy, order, step, evict, snapshot, bots };
}
