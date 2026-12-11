#!/usr/bin/env node
// Hero Isle — server CPU & network efficiency audit.
// Drives the real authoritative sim (sim/server-sim.js) headlessly for team size × net mode combos with enemies cranked,
// and measures per-tick CPU, snapshot bytes, event-loop lag, GC pauses and heap growth.
//   node tools/server-audit.mjs [--seconds 30] [--out file.json] [--html] [--url http://localhost:8095] [--realtime] [--teams 1,4,8]
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { performance, PerformanceObserver, monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

// ---------- args ----------
const argv = process.argv.slice(2);
const arg = (name, def) => { const i = argv.indexOf('--' + name); if (i < 0) return def; const v = argv[i + 1]; return v === undefined || v.startsWith('--') ? true : v; };
if (argv.includes('--help') || argv.includes('-h')) {
  console.log('Usage: node tools/server-audit.mjs [--seconds 30] [--out file.json] [--html] [--url http://localhost:8095] [--realtime] [--teams 1,4,8] [--modes lan,internet] [--no-stress]');
  process.exit(0);
}
const SECONDS = Math.max(2, Number(arg('seconds', 30)) || 30);
const OUT = path.resolve(String(arg('out', path.join(os.tmpdir(), 'heroisle-diag', `server-audit-${new Date().toISOString().replace(/[:.]/g, '-')}.json`))));
const HTML = !!arg('html', false);
const URL_ARG = arg('url', '');
const REALTIME = !!arg('realtime', false);
const TEAMS = String(arg('teams', '1,4,8')).split(',').map(Number).filter((n) => n >= 1 && n <= 8);
const MODES = String(arg('modes', 'lan,internet')).split(',').filter(Boolean);
const STRESS = !argv.includes('--no-stress');
const SEED = Number(arg('seed', 4242)) || 4242;

// ---------- console colors ----------
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const C = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const green = C('32'), yellow = C('33'), red = C('31'), dim = C('2'), bold = C('1'), cyan = C('36');
const light = (v) => (v === 'good' ? green('●') : v === 'warn' ? yellow('●') : v === 'bad' ? red('●') : dim('○'));

// ---------- stats helpers ----------
const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1) + 0.5))] : 0);
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const summarize = (arr) => {
  if (!arr.length) return { n: 0 };
  const s = Float64Array.from(arr).sort();
  let sum = 0; for (const v of s) sum += v;
  return { n: s.length, mean: r3(sum / s.length), p50: r3(pct(s, 0.5)), p95: r3(pct(s, 0.95)), p99: r3(pct(s, 0.99)), max: r3(s[s.length - 1]) };
};
const EDGES_MS = [0.25, 0.5, 1, 2, 4, 8, 16, 33, 50, 100];
const histogram = (arr, edges = EDGES_MS) => {
  const counts = new Array(edges.length + 1).fill(0);
  for (const v of arr) { let i = 0; while (i < edges.length && v >= edges[i]) i++; counts[i]++; }
  return { edges, counts };
};
const fmtBytes = (b) => (b >= 1e6 ? (b / 1e6).toFixed(2) + ' MB' : b >= 1e3 ? (b / 1e3).toFixed(1) + ' KB' : Math.round(b) + ' B');
const fmtRate = (bps) => { const bits = bps * 8; return bits >= 1e6 ? (bits / 1e6).toFixed(2) + ' Mbit/s' : (bits / 1e3).toFixed(0) + ' kbit/s'; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const yieldLoop = () => new Promise((r) => setImmediate(r));

// ---------- machine ----------
const cpus = os.cpus() || [];
const machine = {
  os: `${os.type()} ${os.release()} (${os.platform()}/${os.arch()})`,
  hostname: os.hostname(),
  cpuModel: cpus[0]?.model?.trim() || 'unknown',
  cpuMHz: cpus[0]?.speed || null,
  logicalCores: cpus.length,
  availableParallelism: os.availableParallelism?.() ?? cpus.length,
  ramGB: r2(os.totalmem() / 2 ** 30),
  freeRamGB: r2(os.freemem() / 2 ** 30),
  node: process.version,
  v8: process.versions.v8,
  loadavg: os.loadavg(),
  uptimeSec: Math.round(os.uptime()),
};

// ---------- sim import (defensive: another agent may be changing the file) ----------
let simMod;
try { simMod = await import(pathToFileURL(path.join(root, 'sim', 'server-sim.js')).href); }
catch (e) { console.error(red('Could not import sim/server-sim.js: ' + e.message)); process.exit(2); }
const createServerSim = simMod.createServerSim;
const NET_MODES = simMod.NET_MODES || { lan: { tickHz: 120, snapHz: 60 }, internet: { tickHz: 30, snapHz: 20 } };
const HERO_FILES = Object.keys(simMod.HERO_META || {}).length ? Object.keys(simMod.HERO_META) : ['Knight.glb', 'Ranger.glb', 'Mage.glb'];
if (typeof createServerSim !== 'function') { console.error(red('sim/server-sim.js no longer exports createServerSim')); process.exit(2); }

// ---------- GC observer ----------
const gcEvents = [];
let gcObs = null;
try {
  gcObs = new PerformanceObserver((list) => { for (const e of list.getEntries()) gcEvents.push({ t: e.startTime, ms: e.duration, kind: e.detail?.kind ?? e.kind ?? 0 }); });
  gcObs.observe({ entryTypes: ['gc'] });
} catch { gcObs = null; }
const GC_KIND = { 1: 'minor', 2: 'major', 4: 'incremental', 8: 'weakcb', 15: 'all' };

const liveMobs = (sim) => { const m = sim.mobs; if (!Array.isArray(m)) return 0; let n = 0; for (const x of m) if (x && x.state !== 'dead') n++; return n; };
const byteLen = (o) => Buffer.byteLength(typeof o === 'string' ? o : JSON.stringify(o));

// ---------- one scenario ----------
async function runScenario({ team, mode, seconds, stress = null, label }) {
  const cfg = NET_MODES[mode] || NET_MODES.lan;
  const tickHz = cfg.tickHz || 120, snapHz = cfg.snapHz || 60;
  const stepSec = 1 / tickHz, snapEvery = 1 / snapHz, budgetMs = 1000 / tickHz;
  const notes = [];
  let worldBytes = 0, worldMsgs = 0;
  const humans = Array.from({ length: team }, (_, i) => ({ nid: i + 1, name: 'Audit' + (i + 1), file: HERO_FILES[i % HERO_FILES.length] }));
  const tGen0 = performance.now();
  const sim = createServerSim({
    seed: SEED, len: 3600, netMode: mode, diff: 'standard', teamSize: team, humans,
    onWorldEvent: (ev) => { worldMsgs++; worldBytes += byteLen({ ...ev, from: 0 }); },
  });
  const worldGenMs = performance.now() - tGen0;
  const tuneWant = { spawnMul: 2, rampSec: 0, godMode: true };
  let tuneApplied = null;
  if (typeof sim.setTune === 'function') { try { tuneApplied = sim.setTune(tuneWant); } catch (e) { notes.push('setTune failed: ' + e.message); } }
  else notes.push('sim.setTune missing: enemies not cranked');
  // humans 2..N play as AI (they move & fight like real players); human 1 stays a remote client that shadows a squadmate,
  // so Internet interest-filtering still has a real human to centre on
  if (typeof sim.cover === 'function') for (let i = 2; i <= team; i++) sim.cover(i);
  if (stress && typeof sim.spawnStress === 'function') { try { const r = sim.spawnStress(stress.mobs, stress.towers); notes.push(`spawnStress → ${JSON.stringify(r)}`); } catch (e) { notes.push('spawnStress failed: ' + e.message); } }
  else if (stress) notes.push('sim.spawnStress missing');
  const hasPack = typeof sim.packSnapshot === 'function';
  if (!hasPack) notes.push('sim.packSnapshot missing: bytes estimated from JSON.stringify of players/mobs');

  const ticks = Math.round(seconds * tickHz);
  const stepMs = [], packMs = [], tickMs = [], jsonB = [], binKeyB = [], binDeltaB = [], urgentB = [];
  const mobSeries = [];
  let snapAcc = 0, msgs = 0, totalBytes = 0;
  const heap0 = process.memoryUsage();
  const gc0 = gcEvents.length;
  const eld = monitorEventLoopDelay({ resolution: 1 });
  eld.enable();
  const wall0 = performance.now();
  let follow = 0;
  for (let i = 0; i < ticks; i++) {
    // keep remote human #1 beside a squadmate (moves with the fight), like a real player would
    if (team > 1 && typeof sim.onPos === 'function' && Array.isArray(sim.players)) {
      const me = sim.players.find((p) => p.nid === 1), buddy = sim.players.find((p) => p.nid === 2);
      if (me && buddy && !me.H?.dead && (++follow % 6 === 0)) { try { sim.onPos(1, buddy.x + 0.8, buddy.z + 0.8, 0, me.ep || 0); } catch {} }
    }
    const a = performance.now();
    try { sim.step(stepSec); } catch (e) { notes.push(`step threw at tick ${i}: ${e.message}`); break; }
    const b = performance.now();
    stepMs.push(b - a);
    let pms = 0;
    snapAcc += stepSec;
    if (snapAcc >= snapEvery - 1e-9) {
      snapAcc -= snapEvery;
      const c = performance.now();
      if (hasPack) {
        const { json, bin, key } = sim.packSnapshot();
        const s = JSON.stringify(json); // serve.mjs send() stringifies once per client; bytes are the same for each
        pms = performance.now() - c;
        const jb = Buffer.byteLength(s), bb = bin?.byteLength || 0;
        jsonB.push(jb); (key ? binKeyB : binDeltaB).push(bb);
        totalBytes += jb + bb; msgs += 2;
      } else {
        const est = byteLen({ h: (sim.players || []).map((p) => [p.nid, p.x, p.z]), m: (sim.mobs || []).map((m) => [m.id, m.x, m.z, m.hp]) });
        pms = performance.now() - c; jsonB.push(est); totalBytes += est; msgs++;
      }
      packMs.push(pms);
    } else if (sim.hasUrgent && typeof sim.flushUrgent === 'function') {
      const c = performance.now();
      const u = sim.flushUrgent();
      if (u) { const ub = byteLen(u); urgentB.push(ub); totalBytes += ub; msgs++; }
      pms = performance.now() - c;
    }
    tickMs.push(b - a + pms);
    if (i % tickHz === 0) mobSeries.push({ t: Math.round(i / tickHz), live: liveMobs(sim), total: sim.mobs?.length ?? 0 });
    if (REALTIME) {
      const due = wall0 + (i + 1) * budgetMs, now = performance.now();
      if (due > now) await sleep(due - now); else if (i % 8 === 0) await yieldLoop();
    } else if (i % 4 === 3) await yieldLoop(); // let the event-loop monitor see the blocking chunks (like serve.mjs's setInterval)
  }
  const wallMs = performance.now() - wall0;
  eld.disable();
  const heap1 = process.memoryUsage();
  const gcs = gcEvents.slice(gc0);
  const simSec = stepMs.length / tickHz;
  totalBytes += worldBytes; msgs += worldMsgs;
  const perClientBps = simSec > 0 ? totalBytes / simSec : 0;
  const tickS = summarize(tickMs);
  const cpuPctOneCore = simSec > 0 ? (tickMs.reduce((a, b) => a + b, 0) / (simSec * 1000)) * 100 : 0;
  const eldMs = (v) => r3(v / 1e6);
  const res = {
    label, team, mode, tickHz, snapHz, budgetMs: r3(budgetMs), simSeconds: r2(simSec), wallSeconds: r2(wallMs / 1000), worldGenMs: r2(worldGenMs),
    realtime: REALTIME, tune: tuneApplied, stress,
    tickCpuMs: tickS, stepCpuMs: summarize(stepMs), packCpuMs: summarize(packMs), tickHistogram: histogram(tickMs),
    budgetPct: { p50: r2(tickS.p50 / budgetMs * 100), p95: r2(tickS.p95 / budgetMs * 100), p99: r2(tickS.p99 / budgetMs * 100), max: r2(tickS.max / budgetMs * 100) },
    overBudgetTicks: tickMs.filter((v) => v > budgetMs).length,
    slowestTicks: tickMs.map((ms, i) => ({ simT: r2(i / tickHz), ms: r2(ms) })).sort((a, b) => b.ms - a.ms).slice(0, 10)
      .map((s) => ({ ...s, liveMobs: mobSeries[Math.min(mobSeries.length - 1, Math.floor(s.simT))]?.live ?? null })),
    cpuPctOfOneCore: r2(cpuPctOneCore),
    roomsPerCoreEstimate: cpuPctOneCore > 0 ? Math.floor(100 / cpuPctOneCore * 0.7) : null,
    mobs: { peakLive: Math.max(0, ...mobSeries.map((m) => m.live)), endLive: liveMobs(sim), series: mobSeries },
    net: {
      encoder: hasPack ? 'sim.packSnapshot (real JSON + binary OP_MOBS wire format)' : 'ESTIMATE: JSON.stringify of positions',
      snapshots: jsonB.length, jsonBytes: summarize(jsonB), binKeyframeBytes: summarize(binKeyB), binDeltaBytes: summarize(binDeltaB),
      urgentMsgs: urgentB.length, urgentBytes: summarize(urgentB), worldEventMsgs: worldMsgs, worldEventBytes: worldBytes,
      msgsPerSecPerClient: r2(msgs / Math.max(1e-9, simSec)),
      bytesPerSecPerClient: Math.round(perClientBps), kbitPerSecPerClient: r2(perClientBps * 8 / 1000),
      bytesPerSecServerOut: Math.round(perClientBps * team), mbitPerSecServerOut: r2(perClientBps * team * 8 / 1e6),
    },
    eventLoopLagMs: { mean: eldMs(eld.mean), p50: eldMs(eld.percentile(50)), p99: eldMs(eld.percentile(99)), max: eldMs(eld.max) },
    gc: { count: gcs.length, totalMs: r2(gcs.reduce((a, g) => a + g.ms, 0)), maxMs: r2(Math.max(0, ...gcs.map((g) => g.ms))), major: gcs.filter((g) => g.kind === 2 || g.kind === 4).length, byKind: Object.fromEntries(Object.entries(gcs.reduce((o, g) => { const k = GC_KIND[g.kind] || String(g.kind); o[k] = (o[k] || 0) + 1; return o; }, {}))) },
    heapMB: { before: r2(heap0.heapUsed / 2 ** 20), after: r2(heap1.heapUsed / 2 ** 20), growth: r2((heap1.heapUsed - heap0.heapUsed) / 2 ** 20), rssAfter: r2(heap1.rss / 2 ** 20) },
    notes,
  };
  res.verdicts = verdictsFor(res);
  return res;
}

function verdictsFor(r) {
  const v = [];
  const p99 = r.budgetPct.p99, mx = r.budgetPct.max;
  v.push({ key: 'cpu', level: p99 > 100 ? 'bad' : p99 > 50 || mx > 200 ? 'warn' : 'good', text: `Tick CPU p99 ${r.tickCpuMs.p99} ms = ${p99}% of the ${r.budgetMs} ms budget (max ${r.tickCpuMs.max} ms)` });
  const kbps = r.net.kbitPerSecPerClient, lim = r.mode === 'internet' ? [300, 1000] : [3000, 10000];
  v.push({ key: 'net', level: kbps > lim[1] ? 'bad' : kbps > lim[0] ? 'warn' : 'good', text: `${fmtRate(r.net.bytesPerSecPerClient)} per client (${r.net.msgsPerSecPerClient} msgs/s), server out ${r.net.mbitPerSecServerOut} Mbit/s` });
  const lag = r.eventLoopLagMs.p99;
  v.push({ key: 'loop', level: lag > 50 ? 'bad' : lag > 16 ? 'warn' : 'good', text: `Event-loop lag p99 ${lag} ms (max ${r.eventLoopLagMs.max} ms)` });
  v.push({ key: 'gc', level: r.gc.maxMs > 50 ? 'bad' : r.gc.maxMs > 15 ? 'warn' : 'good', text: `GC ${r.gc.count}× (${r.gc.totalMs} ms total, worst ${r.gc.maxMs} ms), heap ${r.heapMB.growth >= 0 ? '+' : ''}${r.heapMB.growth} MB` });
  return v;
}

async function pingProbe(base) {
  const out = { url: base, samples: [], errors: 0 };
  const u = new URL('/__ping', base).href;
  for (let i = 0; i < 30; i++) {
    const t = performance.now();
    try { const r = await fetch(u, { cache: 'no-store' }); await r.text(); if (!r.ok) out.errors++; else out.samples.push(performance.now() - t); }
    catch (e) { out.errors++; out.lastError = e.message; if (out.errors > 5 && !out.samples.length) break; }
  }
  out.rttMs = summarize(out.samples);
  const diffs = out.samples.slice(1).map((v, i) => Math.abs(v - out.samples[i]));
  out.jitterMs = diffs.length ? r3(diffs.reduce((a, b) => a + b, 0) / diffs.length) : null;
  delete out.samples;
  try { const r = await fetch(new URL('/__diag', base).href, { cache: 'no-store' }); if (r.ok) out.live = await r.json(); } catch { /* older server without /__diag */ }
  return out;
}

// ---------- main ----------
const started = new Date();
console.log(bold(cyan('\n  Hero Isle · Server CPU & Network Audit')));
console.log(dim(`  ${machine.cpuModel} · ${machine.logicalCores} threads · ${machine.ramGB} GB RAM · Node ${machine.node} · ${machine.os}`));
console.log(dim(`  ${SECONDS}s of sim per scenario · ${REALTIME ? 'real-time pacing' : 'accelerated (back-to-back ticks)'} · spawnMul 2, no ramp, god mode\n`));

const scenarios = [];
for (const mode of MODES) for (const team of TEAMS) scenarios.push({ team, mode, seconds: SECONDS, label: `${team}p · ${mode}` });
if (STRESS) scenarios.push({ team: 8, mode: 'lan', seconds: Math.max(2, Math.min(10, SECONDS / 2)), stress: { mobs: 600, towers: 60 }, label: '8p · lan · STRESS 600 mobs + 60 towers' });

const results = [];
for (const s of scenarios) {
  process.stdout.write(dim(`  running ${s.label.padEnd(40)}`));
  const t0 = performance.now();
  let r;
  try { r = await runScenario(s); }
  catch (e) { r = { label: s.label, team: s.team, mode: s.mode, error: e.stack || String(e), verdicts: [{ key: 'run', level: 'bad', text: 'Scenario crashed: ' + e.message }] }; }
  results.push(r);
  process.stdout.write(dim(` ${((performance.now() - t0) / 1000).toFixed(1)}s\n`));
}
const ping = URL_ARG && URL_ARG !== true ? await pingProbe(String(URL_ARG)).catch((e) => ({ url: URL_ARG, error: e.message })) : null;
gcObs?.disconnect();

// overall verdict
const levels = results.flatMap((r) => (r.verdicts || []).map((v) => v.level));
const overall = levels.includes('bad') ? 'bad' : levels.includes('warn') ? 'warn' : 'good';
const report = {
  tool: 'hero-isle-server-audit', version: 1, startedAt: started.toISOString(), finishedAt: new Date().toISOString(),
  args: { seconds: SECONDS, realtime: REALTIME, teams: TEAMS, modes: MODES, seed: SEED, url: URL_ARG || null },
  machine, overall, scenarios: results, ping,
  notes: [
    REALTIME ? 'Real-time pacing: ticks scheduled like serve.mjs.' : 'Accelerated: ticks run back-to-back with a setImmediate yield every 4 ticks, so CPU/tick is exact but event-loop lag shows blocking chunks of ~4 ticks.',
    'Per-client bytes = every snapshot (JSON + binary mobs) + urgent event flushes + world events; every client receives the same broadcast.',
    'Humans 2..N are AI-covered so they move and fight; human 1 is a remote client shadowing a squadmate (team 1: stands at spawn).',
  ],
};

// console summary
console.log('');
console.log(bold('  Scenario'.padEnd(44) + 'tick p50/p99/max ms   budget p99   mobs   per-client     loop p99   GC max'));
for (const r of results) {
  if (r.error) { console.log(`  ${red('✖')} ${r.label.padEnd(40)} ${red(r.error.split('\n')[0])}`); continue; }
  const worst = r.verdicts.some((v) => v.level === 'bad') ? 'bad' : r.verdicts.some((v) => v.level === 'warn') ? 'warn' : 'good';
  const t = r.tickCpuMs;
  console.log(`  ${light(worst)} ${r.label.padEnd(40)} ${`${t.p50}/${t.p99}/${t.max}`.padEnd(20)} ${(r.budgetPct.p99 + '%').padEnd(12)} ${String(r.mobs.peakLive).padEnd(6)} ${fmtRate(r.net.bytesPerSecPerClient).padEnd(14)} ${(r.eventLoopLagMs.p99 + ' ms').padEnd(10)} ${r.gc.maxMs} ms`);
}
console.log('');
for (const r of results) for (const v of r.verdicts || []) if (v.level !== 'good') console.log(`  ${light(v.level)} ${r.label}: ${v.text}`);
if (ping) console.log(`  ${light(ping.error || ping.errors ? 'warn' : 'good')} /__ping ${ping.url}: ${ping.error ? ping.error : `RTT p50 ${ping.rttMs.p50} ms · p95 ${ping.rttMs.p95} ms · jitter ${ping.jitterMs} ms`}`);
console.log(`\n  Overall: ${light(overall)} ${overall === 'good' ? green('Server is efficient for these loads') : overall === 'warn' ? yellow('Some headroom concerns, see above') : red('Server problems found, see above')}`);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(dim(`\n  JSON  → ${OUT}`));
if (HTML) {
  const htmlPath = OUT.replace(/\.json$/i, '') + '.html';
  fs.writeFileSync(htmlPath, renderHtml(report));
  console.log(dim(`  HTML  → ${htmlPath}`));
}
console.log('');

// ---------- HTML report ----------
function renderHtml(rep) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dot = (l) => `<i class="dot ${l}"></i>`;
  const ok = rep.scenarios.filter((r) => !r.error);
  const maxBudget = Math.max(100, ...ok.map((r) => r.budgetPct.p99));
  const maxKbps = Math.max(1, ...ok.map((r) => r.net.kbitPerSecPerClient));
  const cards = rep.scenarios.map((r) => {
    if (r.error) return `<section class="card"><h3>${dot('bad')} ${esc(r.label)}</h3><pre>${esc(r.error)}</pre></section>`;
    const worst = r.verdicts.some((v) => v.level === 'bad') ? 'bad' : r.verdicts.some((v) => v.level === 'warn') ? 'warn' : 'good';
    const h = r.tickHistogram, hmax = Math.max(1, ...h.counts);
    const labels = ['<' + h.edges[0], ...h.edges.map((e, i) => (i < h.edges.length - 1 ? `${e}–${h.edges[i + 1]}` : `≥${e}`))];
    const spark = r.mobs.series.length > 1 ? (() => {
      const mx = Math.max(1, ...r.mobs.series.map((m) => m.live)), n = r.mobs.series.length;
      const pts = r.mobs.series.map((m, i) => `${(i / (n - 1) * 100).toFixed(1)},${(30 - m.live / mx * 28).toFixed(1)}`).join(' ');
      return `<svg viewBox="0 0 100 32" preserveAspectRatio="none" class="spark"><polyline points="${pts}"/></svg>`;
    })() : '';
    return `<section class="card ${worst}">
      <h3>${dot(worst)} ${esc(r.label)} <small>${r.tickHz} Hz tick · ${r.snapHz} Hz snapshots</small></h3>
      <div class="kpis">
        <div><b>${r.tickCpuMs.p50} / ${r.tickCpuMs.p99}</b><span>tick ms p50 / p99</span></div>
        <div><b>${r.cpuPctOfOneCore}%</b><span>of one CPU core</span></div>
        <div><b>${r.mobs.peakLive}</b><span>peak live enemies</span></div>
        <div><b>${fmtRate(r.net.bytesPerSecPerClient)}</b><span>per player</span></div>
      </div>
      <div class="bar"><u style="width:${Math.min(100, r.budgetPct.p99 / maxBudget * 100)}%" class="${r.budgetPct.p99 > 100 ? 'bad' : r.budgetPct.p99 > 50 ? 'warn' : 'good'}"></u><em>p99 tick uses ${r.budgetPct.p99}% of the ${r.budgetMs} ms budget</em></div>
      <div class="bar"><u style="width:${r.net.kbitPerSecPerClient / maxKbps * 100}%" class="net"></u><em>${r.net.kbitPerSecPerClient} kbit/s per player · ${r.net.mbitPerSecServerOut} Mbit/s server out</em></div>
      <div class="hist">${h.counts.map((c, i) => `<div title="${labels[i]} ms: ${c} ticks"><u style="height:${c ? Math.max(3, c / hmax * 100) : 0}%"></u><span>${labels[i]}</span></div>`).join('')}</div>
      ${spark ? `<div class="sparkbox"><span>enemies alive over time</span>${spark}</div>` : ''}
      <ul>${r.verdicts.map((v) => `<li>${dot(v.level)} ${esc(v.text)}</li>`).join('')}</ul>
      ${r.notes?.length ? `<details><summary>notes</summary><ul>${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''}
    </section>`;
  }).join('');
  const m = rep.machine;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hero Isle · Server Audit</title>
<script>(()=>{const s=localStorage.getItem('hi-diag-theme');document.documentElement.dataset.theme=s||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')})()</script>
<style>
:root{--bg:#f5f7fb;--card:#fff;--ink:#1b2333;--mute:#5d6b85;--line:#e3e8f2;--good:#1fa463;--warn:#e7a300;--bad:#e0453a;--acc:#3a7bff}
[data-theme=dark]{--bg:#0e1422;--card:#161f33;--ink:#e6ecff;--mute:#93a0bd;--line:#26314b;--acc:#7fb0ff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,Segoe UI,sans-serif;overflow-x:hidden}
header{padding:28px 24px 8px;max-width:1200px;margin:auto;display:flex;gap:16px;align-items:center;flex-wrap:wrap}
header h1{margin:0;font-size:26px;flex:1}header p{margin:4px 0 0;color:var(--mute);font-size:13px;width:100%}
button{background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:999px;padding:8px 14px;font:inherit;cursor:pointer}
main{max-width:1200px;margin:auto;padding:12px 24px 40px;display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px 18px;min-width:0;box-shadow:0 2px 10px rgba(0,0,0,.04)}
.card.bad{border-color:var(--bad)}.card.warn{border-color:var(--warn)}
h3{margin:0 0 10px;font-size:17px}h3 small{color:var(--mute);font-weight:500;font-size:12px;display:block;margin-top:2px}
.dot{display:inline-block;width:11px;height:11px;border-radius:50%;vertical-align:0}.dot.good{background:var(--good)}.dot.warn{background:var(--warn)}.dot.bad{background:var(--bad)}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px}.kpis div{background:var(--bg);border-radius:10px;padding:8px;text-align:center;min-width:0}
.kpis b{display:block;font-size:15px;word-break:break-word}.kpis span{font-size:11px;color:var(--mute)}
.bar{position:relative;height:22px;background:var(--bg);border-radius:8px;margin:6px 0;overflow:hidden}.bar u{position:absolute;inset:0 auto 0 0;border-radius:8px;opacity:.85}
.bar u.good{background:var(--good)}.bar u.warn{background:var(--warn)}.bar u.bad{background:var(--bad)}.bar u.net{background:var(--acc)}
.bar em{position:relative;font-style:normal;font-size:12px;padding:0 8px;line-height:22px;font-weight:600}
.hist{display:flex;gap:3px;height:80px;align-items:flex-end;margin:12px 0 22px}.hist div{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;position:relative;min-width:0}
.hist u{background:var(--acc);border-radius:4px 4px 0 0}.hist span{position:absolute;bottom:-17px;left:0;right:0;text-align:center;font-size:9px;color:var(--mute);white-space:nowrap;overflow:hidden}
.sparkbox span{font-size:11px;color:var(--mute)}.spark{width:100%;height:40px}.spark polyline{fill:none;stroke:var(--bad);stroke-width:1.2;vector-effect:non-scaling-stroke}
ul{padding-left:4px;list-style:none;margin:8px 0 0}li{margin:3px 0;font-size:13px}details{font-size:12px;color:var(--mute)}pre{white-space:pre-wrap;font-size:11px}
.machine{grid-column:1/-1}.machine .kpis{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
</style></head><body>
<header><h1>${dot(rep.overall)} Hero Isle · Server Audit</h1><button onclick="const d=document.documentElement;d.dataset.theme=d.dataset.theme==='dark'?'light':'dark';localStorage.setItem('hi-diag-theme',d.dataset.theme)">🌓 Theme</button>
<p>${esc(new Date(rep.startedAt).toLocaleString())} · ${rep.args.seconds}s sim per scenario · ${rep.args.realtime ? 'real-time' : 'accelerated'} · enemies ×2, no ramp, god mode</p></header>
<main>
<section class="card machine"><h3>🖥 Machine</h3><div class="kpis">
<div><b>${esc(m.cpuModel)}</b><span>CPU</span></div><div><b>${m.logicalCores}</b><span>threads</span></div><div><b>${m.ramGB} GB</b><span>RAM</span></div>
<div><b>${esc(m.node)}</b><span>Node</span></div><div><b>${esc(m.os)}</b><span>OS</span></div>
${rep.ping ? `<div><b>${rep.ping.error ? 'error' : rep.ping.rttMs.p50 + ' ms'}</b><span>/__ping p50 (${esc(rep.ping.url)})</span></div>` : ''}
</div></section>
${cards}
</main></body></html>`;
}
