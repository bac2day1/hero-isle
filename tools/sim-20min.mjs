// Dedicated 20-minute defense benchmark, starting with a built Outpost (not a raid or extraction test).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { BUILD_TYPES, createServerSim, upgCostFor } from '../sim/server-sim.js';
import { citadelGate, maxTowerLvlForPost, postUpCost } from '../sim/progression.js';
import { canStep, DIRS, flood, fromWorld, hexDist, isWalkable, mulberry32 } from '../sim/world-gen.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const roster = ['Knight', 'Ranger', 'Mage', 'Paladin', 'Barbarian', 'Marksman', 'Druid', 'Vampire'];
const key = (t) => `${t.q},${t.r}`;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const canPay = (stock, cost) => Object.entries(cost).every(([k, n]) => stock[k] >= n);
const harvestSec = { wood: 2.4, stone: 2.8, copper: 3.2, iron: 3.2, silver: 3.6, gold: 3.6 };
const loadSize = (k) => k === 'silver' || k === 'gold' ? 5 : 6;

function nextOrder(sim, skill, wave) {
  const alive = sim.builds.filter((b) => !b.dead);
  const guns = alive.filter((b) => b.type !== 'wall'), walls = alive.length - guns.length;
  const tier = sim.post.lvl, n = sim.players.length;
  const build = (type) => ({ kind: 'place', type, cost: BUILD_TYPES[type].cost });
  const promote = () => ({ kind: 'upost', cost: postUpCost(tier + 1, n) });
  if (skill === 'no_towers') return null;
  if (skill === 'sloppy' && guns.length + walls >= 3) return null;
  if (guns.length < 2) return build('arrow');
  if (walls < Math.min(3, guns.length - 1)) return build('wall');
  if (guns.length < Math.min(5, 2 + n)) return build('arrow');
  if (tier === 1) return skill === 'sloppy' ? null : promote();
  if (!guns.some((b) => b.type === 'cannon')) return build('cannon');
  if (!guns.some((b) => b.type === 'frost')) return build('frost');
  if (tier === 3 && !guns.some((b) => b.type === 'mortar')) return build('mortar');
  if (tier === 3 && !guns.some((b) => b.type === 'sanctuary')) return build('sanctuary');
  const cannons = guns.filter((b) => b.type === 'cannon').length;
  if (cannons < Math.max(2, Math.ceil(n / 2))) return build('cannon');
  const lv2 = guns.filter((b) => b.lvl >= 2).length;
  if (tier === 2 && citadelGate({ teamSize: n, lv2Towers: lv2, lanes: wave.lanes, wave: wave.n }).ok) return promote();
  if (walls < Math.max(3, n)) return build('wall');
  const upgrade = guns.filter((b) => b.lvl < maxTowerLvlForPost(tier)).sort((a, b) => a.lvl - b.lvl || Number(b.type === 'cannon') - Number(a.type === 'cannon'))[0];
  if (upgrade) return { kind: 'upgrade', id: upgrade.id, cost: upgCostFor(upgrade.type, upgrade.lvl) };
  if (tier === 2) return cannons < Math.max(3, n) ? build('cannon') : promote();
  if (guns.length < 12 + n * 2) return build(guns.length % 2 ? 'spire' : 'mortar');
  return null;
}

// Workers travel actual walkable hexes. The server must acknowledge the finite harvest before it can be delivered.
function stepWorker(sim, w, workers, nodes, drop, order, dt, pace, yieldMul) {
  const p = w.hero, W = sim.W;
  if (p.H.dead) { w.job = null; w.wait = 0; return; }
  const here = () => W.map.get(key(fromWorld(p.x, p.z)));
  const navigate = (to, tree) => {
    let k = key(to);
    if (!tree.dist.has(k)) return false;
    const route = [];
    while (tree.prev.has(k)) { route.push(W.map.get(k)); k = tree.prev.get(k); }
    w.job.route = route; return true;
  };
  if (!w.job) {
    if (!order || (w.wait -= dt) > 0) return;
    w.wait = 1;
    const need = Object.entries(order.cost).map(([k, v]) => [k, v - sim.stock[k] -
      workers.reduce((s, other) => s + (other.job?.node.kind === k ? other.job.load : 0), 0)])
      .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    if (!need.length) return;
    const t = here(), tree = flood(W, t.q, t.r);
    for (const [k] of need) {
      let node = null, best = Infinity;
      for (const nd of nodes.values()) {
        const d = tree.dist.get(key(nd));
        if (nd.kind === k && nd.amount > 0 && d < best) { node = nd; best = d; }
      }
      if (!node) continue;
      w.job = { node, load: Math.min(loadSize(k), node.amount), route: [], work: 0, carrying: false };
      navigate(node, tree); break;
    }
    if (!w.job) return;
  }
  const j = w.job, target = j.carrying ? drop : j.node, tile = here();
  // A new building or a respawn may have invalidated the remaining path.
  const next = j.route.at(-1);
  if (next && tile !== next && !canStep(tile, next)) {
    if (!navigate(target, flood(W, tile.q, tile.r))) { w.job = null; return; }
  }
  if (j.route.length) {
    const to = j.route.at(-1), d = distance(p, to), s = dt * 3.6 * pace * (j.carrying ? 0.82 : 1);
    if (d <= s) { p.x = to.x; p.z = to.z; j.route.pop(); }
    else { p.x += (to.x - p.x) * s / d; p.z += (to.z - p.z) * s / d; }
    return;
  }
  if (j.carrying) {
    if (distance(p, sim.post) <= 8.5) sim.onAsk('ask:dep', { k: j.node.kind, n: j.load }, p.nid);
    w.job = null; return;
  }
  j.work += dt * pace;
  if (j.work < harvestSec[j.node.kind]) return;
  const before = j.node.amount;
  if (before) sim.onAsk('ask:node', { q: j.node.q, r: j.node.r, n: Math.min(before, loadSize(j.node.kind)) }, p.nid);
  j.load = Math.round(Math.round((before - j.node.amount) * yieldMul) * (sim.players.length <= 2 ? 1.5 : 1));
  j.carrying = true;
  if (!j.load || !navigate(drop, flood(W, tile.q, tile.r))) w.job = null;
}

export function simulate20Min({ teamSize, skill, diff, seed, netMode = 'lan', tuning = {} }) {
  const nodes = new Map(), humans = roster.slice(0, teamSize).map((name, i) => ({ nid: i + 1, name, file: `${name}.glb` }));
  const sim = createServerSim({
    seed, len: 1200, netMode, diff, teamSize, humans, rng: mulberry32(seed),
    onWorldEvent: ({ k, d }) => { if (k === 'node') nodes.get(key(d)).amount = d.a; },
  });
  const tune = sim.setTune(tuning);
  for (const n of sim.W.nodes) if (Object.hasOwn(harvestSec, n.kind)) nodes.set(key(n), { ...n });
  const walk = sim.W.tiles.filter((t) => isWalkable(t) && !t.node && !t.ramp && t.type !== 'bridge')
    .sort((a, b) => distance(a, sim.players[0]) - distance(b, sim.players[0]));
  const post = walk.find((t) => sim.players.every((p) => distance(t, p) > 0.9) && distance(t, sim.players[0]) < 8);
  if (!post) throw new Error(`No starting site on seed ${seed}`);
  sim.onAsk('ask:post', post, 1); sim.onAsk('ask:buildpost', {}, 1);
  if (!sim.post?.built) throw new Error(`Outpost setup rejected on seed ${seed}`);
  const drop = walk.find((t) => t !== post && hexDist(t.q, t.r, post.q, post.r) === 1);
  if (!drop) throw new Error(`No delivery tile on seed ${seed}`);
  const sites = walk.filter((t) => {
    const d = hexDist(t.q, t.r, post.q, post.r);
    return d >= 2 && d <= 6 && !DIRS.some(([q, r]) => sim.W.map.get(`${t.q + q},${t.r + r}`)?.type === 'bridge');
  }).sort((a, b) => distance(a, post) - distance(b, post));
  const workers = sim.players.slice(0, Math.max(1, Math.ceil(teamSize / 2)))
    .map((hero) => ({ hero, job: null, wait: 0 }));
  for (const p of sim.players.slice(workers.length)) sim.cover(p.nid);
  const dt = 1 / sim.cfg.tickHz, pace = skill === 'pro' ? 1 : skill === 'sloppy' ? 0.45 : 0.7;
  const wave = { n: 0, lanes: 0 };
  let order, peakMobs = 0, win = null, reason = '', firstTower = null, keep = null, citadel = null;
  for (let tick = 0; !sim.R.over && tick <= sim.R.len * sim.cfg.tickHz + 1; tick++) {
    if (tick % sim.cfg.tickHz === 0) {
      order = nextOrder(sim, skill, wave);
      const builder = workers.find((w) => !w.hero.H.dead && distance(w.hero, post) <= 8.5)?.hero;
      if (order && builder && canPay(sim.stock, order.cost)) {
        if (order.kind === 'place') {
          const site = sites.find((t) => !t.solid && sim.players.every((p) => distance(p, t) > 1.1) &&
            sim.builds.every((b) => b.dead || distance(t, b) >= (order.type === 'wall' ? 2 : 3)));
          if (site) sim.onAsk('ask:b:place', { q: site.q, r: site.r, type: order.type }, builder.nid);
        } else sim.onAsk(`ask:b:${order.kind}`, { id: order.id }, builder.nid);
        order = nextOrder(sim, skill, wave);
      }
      if (firstTower === null && sim.builds.some((b) => b.type !== 'wall')) firstTower = Math.round(sim.R.t);
      if (keep === null && sim.post.lvl >= 2) keep = Math.round(sim.R.t);
      if (citadel === null && sim.post.lvl >= 3) citadel = Math.round(sim.R.t);
      for (const { hero: p } of workers) {
        const spent = Object.values(p.perks).reduce((a, b) => a + b, 0);
        if (spent < p.H.lvl - 1) {
          const perks = ['tdmg', 'trate', 'dmg', 'hp', 'crit', 'cd'];
          for (const id of perks.slice(spent % perks.length).concat(perks.slice(0, spent % perks.length))) {
            const prev = p.perks[id]; sim.onAsk('ask:pick', { id }, p.nid); if (p.perks[id] !== prev) break;
          }
        }
      }
      peakMobs = Math.max(peakMobs, sim.mobs.reduce((n, m) => n + (m.state !== 'dead'), 0));
    }
    for (const w of workers) {
      if (tick % Math.round(sim.cfg.tickHz / 2) === 0 && !w.hero.H.dead && !w.job?.carrying) {
        const p = w.hero, nearby = sim.mobs.some((m) => m.state !== 'dead' && m.state !== 'spawn' && distance(p, m) < p.meta.rng + 0.5);
        if (nearby) {
          sim.onCast(p.nid, 0);
          if (p.meta.cls === 'Knight') sim.onCast(p.nid, 1);
          if (p.meta.cls !== 'Knight' || p.H.hp < p.H.max * 0.7) sim.onCast(p.nid, 2);
        }
      }
      stepWorker(sim, w, workers, nodes, drop, order, dt, pace, tune.gatherMul);
    }
    sim.step(dt);
    if (sim.R.over || tick % sim.cfg.tickHz === 0) {
      const { s, ev } = sim.packSnapshot().json;
      if (s.wv) { wave.n = s.wv[0]; wave.lanes = s.wv[3].length; }
      for (const e of ev) if (e.e === 'end') { win = e.win; reason = e.gg || e.title; }
    }
  }
  if (win === null) throw new Error(`No authoritative outcome: seed ${seed}, ${teamSize}x ${skill}/${diff}`);
  return {
    seed, teamSize, skill, diff, tuning, tickHz: sim.cfg.tickHz, won: win, reason, survivedSec: Math.round(sim.R.t),
    survivedMin: +(sim.R.t / 60).toFixed(1), tier: sim.post.lvl, firstTower, keep, citadel,
    towers: sim.builds.filter((b) => b.type !== 'wall').length, walls: sim.builds.filter((b) => b.type === 'wall').length,
    lostBuildings: sim.builds.filter((b) => b.dead).length, upgraded: sim.builds.filter((b) => b.lvl > 1 && b.type !== 'wall').length,
    kills: sim.R.kills, towerKills: sim.R.towerKills, deaths: sim.R.deaths, lvl: sim.players[0].H.lvl,
    postHpPct: Math.round(100 * sim.post.hp / sim.post.max), peakMobs,
    savingFor: order?.type || order?.kind || null,
    short: Object.fromEntries(Object.entries(order?.cost || {}).filter(([k, v]) => v > sim.stock[k]).map(([k, v]) => [k, v - sim.stock[k]])),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { party: { type: 'boolean' }, trial: { type: 'string' }, fast: { type: 'boolean' }, seed: { type: 'string', default: '4040' } } });
  const seed = Number(values.seed);
  if (!Number.isSafeInteger(seed) || seed < 1 || seed > 0xffffffff) throw new Error('--seed requires a positive 32-bit integer');
  const party = [[8, 'pro', 'standard'], [8, 'no_towers', 'standard']];
  const matrix = values.party ? party : [
    ...[1, 2, 4, 6, 8].map((n) => [n, 'novice', n <= 2 ? 'casual' : 'standard']),
    [1, 'pro', 'standard'], [2, 'pro', 'standard'], [4, 'pro', 'standard'], ...party,
    [4, 'pro', 'heroic'], [6, 'pro', 'heroic'], [8, 'pro', 'nightmare'], [4, 'pro', 'nightmare'], [2, 'pro', 'nightmare'],
    [4, 'no_towers', 'standard'], [4, 'sloppy', 'standard'],
  ];
  const trials = { supplies: { gatherMul: 2 }, welcome: { rampSec: 600, gatherMul: 1.5, mobHp: 0.65 } };
  if (values.trial !== undefined && !Object.hasOwn(trials, values.trial)) throw new Error('--trial must be supplies or welcome');
  const tuning = trials[values.trial] || {};
  console.log(`Seed ${seed}. ${values.fast ? 30 : 120} Hz dedicated combat. ${values.trial ? `${values.trial} trial: ${JSON.stringify(tuning)}.` : 'Shipped tuning.'} HOLD = Outpost survived 20 minutes, not extraction.`);
  const results = matrix.map(([teamSize, skill, diff]) => {
    const r = simulate20Min({ teamSize, skill, diff, seed, netMode: values.fast ? 'internet' : 'lan', tuning });
    const shortage = Object.entries(r.short).map(([k, v]) => `${v} ${k}`).join(', ');
    console.log(`${teamSize}x ${skill}/${diff}: ${r.won ? 'HOLD' : 'LOSS'} ${r.survivedMin}m | T${r.tier} | ${r.towers} towers, ${r.walls} walls, ${r.upgraded} upgraded | ${r.reason}${!r.won && shortage ? ` Next order: ${r.savingFor}, short ${shortage}.` : ''}`);
    return r;
  });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  const report = values.party ? `party-${seed}-${results[0].tickHz}hz` : values.fast ? 'matrix-30hz' : 'matrix';
  fs.writeFileSync(path.join(root, 'data', `balance-${report}${values.trial ? '-' + values.trial : ''}.json`), JSON.stringify(results, null, 2));
  console.log(`${results.filter((r) => r.won).length}/${results.length} scenarios held. Includes deliberately weak controls; not a player win rate.`);
}
