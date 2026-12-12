// Static server for the pitch site and the game, plus the multiplayer relay (WebSocket at /ws).
// Run: node serve.mjs  ->  http://localhost:8095     (friends on your network: HOST=0.0.0.0 node serve.mjs)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { WebSocketServer } from 'ws';
import { createServerSim, NET_MODES, HERO_META, MT } from '../sim/server-sim.js';
import { RAID_PACE_SEC } from '../sim/progression.js';
import { DIFFICULTIES } from '../sim/mutators.js';
import { sanitizeTune, tuneDiff } from '../sim/director.js';
import { createNetCodec } from '../client/fx-net-bin.js';
import { MOB } from '../sim/combat-rules.js';
import { createAuthStore } from './auth.mjs';
import { createAutoUpdater, RESTART_EXIT_CODE, DEFAULT_CHECK_INTERVAL_MS } from './updater.mjs';

dotenv.config({ quiet: true });

const DEDICATED = process.env.DEDICATED !== '0';
const DEFAULT_NET_MODE = NET_MODES[process.env.NET_MODE] ? process.env.NET_MODE : 'lan';
const srvCodec = createNetCodec(MOB, MT);

const root = path.resolve(import.meta.dirname, '..');
const port = Number(process.env.PORT) || 8095;
const bindHost = process.env.HOST || '127.0.0.1';
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream',
  '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};
// Strict allow-list: only client-safe folders are ever served over HTTP (never server/, data/, tests/, tools/, node_modules/, .env, package.json)
const PUBLIC_TOP = new Set(['public', 'client', 'sim', 'labs', 'archive', 'assets', 'vendor', 'img', 'atlas-img']);
const BLOCKED_TOP = new Set(['server', 'tests', 'tools', 'data', 'node_modules', 'package.json', 'package-lock.json', 'serve.mjs', 'auth.mjs', 'launcher.mjs', 'updater.mjs', 'readme.md', 'start-lan.bat', 'start-lan.sh']);
const dataDir = path.resolve(process.env.HERO_ISLE_DATA_DIR || path.join(root, 'data'));
if (PUBLIC_TOP.has(path.relative(root, dataDir).split(path.sep)[0].toLowerCase())) {
  throw new Error('HERO_ISLE_DATA_DIR must be outside the public asset directories.');
}
const authStore = createAuthStore(dataDir);
const isPublicFile = (relPath) => {
  if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) return false;
  const parts = relPath.split(path.sep);
  if (parts.some((seg) => !seg || seg.startsWith('.'))) return false;
  const top = parts[0].toLowerCase();
  if (BLOCKED_TOP.has(top) || relPath.toLowerCase().endsWith('.test.mjs')) return false;
  if (!PUBLIC_TOP.has(top)) return false;
  return Boolean(types[path.extname(relPath).toLowerCase()]);
};
// Resolve clean top-level URLs (/play.html, /index.html, /fx.html, /pitch.css) into public/ or labs/ transparently
const resolvePublicFile = (target) => {
  const direct = path.resolve(root, '.' + target);
  const directRel = path.relative(root, direct);
  if (isPublicFile(directRel)) return { file: direct, relPath: directRel };
  // Never remap blocked or dot paths into public/labs
  const clean = target.replace(/^\/+/, '');
  if (!clean || clean.includes('..') || clean.startsWith('.')) return null;
  const top = clean.split('/')[0].toLowerCase();
  if (BLOCKED_TOP.has(top) || clean.toLowerCase().endsWith('.test.mjs')) return null;
  for (const base of ['public', 'labs', 'client', 'archive']) {
    const cand = path.resolve(root, base, clean);
    const candRel = path.relative(root, cand);
    if (isPublicFile(candRel) && fs.existsSync(cand) && fs.statSync(cand).isFile()) return { file: cand, relPath: candRel };
  }
  return null;
};

const server = http.createServer(async (req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400).end('bad request'); return; }
  if (rel === '/__ping') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': 2, 'Cache-Control': 'no-store' }).end('ok'); return; }
  if (rel === '/favicon.ico') { res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' }).end(); return; }
  // Live server health for the diag tools: aggregates only (no room codes, names or IPs — room codes grant entry)
  if (rel === '/__diag') {
    const mem = process.memoryUsage();
    const sims = [...rooms.values()].filter((r) => r.sim).map((r) => ({
      mode: r.netMode, diff: r.diff || 'standard', players: r.members.size, t: Math.round(r.sim.R?.t || 0),
      mobs: r.sim.mobs.reduce((n, m) => n + (m.state !== 'dead' ? 1 : 0), 0), towers: r.sim.builds.length,
      tickMsAvg: +(r.tickAvg || 0).toFixed(3), tickMsMax: +(r.tickMax || 0).toFixed(2),
    }));
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({
      up: Math.round(process.uptime()), node: process.version, rssMB: Math.round(mem.rss / 2 ** 20), heapMB: Math.round(mem.heapUsed / 2 ** 20),
      rooms: rooms.size, sims,
    }));
    return;
  }
  if (rel === '/api/lan') {
    const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
    const body = JSON.stringify({ ips, port });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }).end(body);
    return;
  }
  if (rel === '/api/sfx-picks') {
    const picksFile = path.join(dataDir, 'sfx-picks.json');
    if (req.method === 'GET') {
      let data = {};
      try { data = JSON.parse(fs.readFileSync(picksFile, 'utf8')); }
      catch (err) {
        if (err.code !== 'ENOENT') {
          console.error('[sfx] Cannot read saved picks:', err.code || 'invalid JSON');
          res.writeHead(500).end('cannot read saved picks'); return;
        }
      }
      const body = JSON.stringify(data);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }).end(body);
      return;
    }
    if (req.method === 'POST') {
      // Strict same-origin + JSON Content-Type guard (blocks cross-origin CSRF writes to sfx-picks.json)
      const origin = req.headers.origin || '';
      const host = req.headers.host || '';
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (!ct.includes('application/json') || (origin && (() => { try { return new URL(origin).host !== host; } catch { return true; } })())) {
        res.writeHead(403).end('forbidden'); return;
      }
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 16384) req.destroy(); });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            res.writeHead(400).end('expected an object'); return;
          }
          const clean = Object.create(null);
          for (const [k, v] of Object.entries(parsed).slice(0, 64)) {
            if (!/^[a-z0-9_]{1,40}$/.test(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            if (v === 'buy' || v === 'keep' || v === 'regen') {
              clean[k] = v;
            } else if (v && typeof v === 'object' && !Array.isArray(v)) {
              const st = (v.status === 'buy' || v.status === 'keep' || v.status === 'regen') ? v.status : 'keep';
              const pr = typeof v.prompt === 'string' ? v.prompt.trim().slice(0, 300) : '';
              const dur = Math.max(0.5, Math.min(10, Number(v.dur) || 1.0));
              const inf = Math.max(0.1, Math.min(1.0, Number(v.influence) || 0.3));
              const takes = Math.max(1, Math.min(4, Math.round(Number(v.takes) || 1)));
              clean[k] = { status: st, prompt: pr, dur: +dur.toFixed(1), influence: +inf.toFixed(2), takes };
            }
          }
          if (Object.keys(parsed).length && !Object.keys(clean).length) { res.writeHead(400).end('no valid picks'); return; }
          fs.mkdirSync(path.dirname(picksFile), { recursive: true });
          const out = { updatedAt: new Date().toISOString(), picks: clean };
          const tmp = picksFile + '.tmp';
          fs.writeFileSync(tmp, JSON.stringify(out, null, 2));
          fs.renameSync(tmp, picksFile);
          const body = JSON.stringify({ ok: true, count: Object.keys(clean).length, ...out });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }).end(body);
        } catch (err) {
          if (err.code) { console.error('[sfx] Save failed:', err.code); res.writeHead(500).end('save failed'); }
          else res.writeHead(400).end('bad json');
        }
      });
      return;
    }
  }
  if (rel === '/api/version') {
    const body = JSON.stringify(updater.getStatus());
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }).end(body);
    return;
  }
  if (rel === '/api/solo-heartbeat' && req.method === 'POST') {
    const origin = req.headers.origin || '';
    const host = req.headers.host || '';
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (!ct.includes('application/json') || (origin && (() => { try { return new URL(origin).host !== host; } catch { return true; } })())) {
      res.writeHead(403).end('forbidden'); return;
    }
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 2048) req.destroy(); });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(raw || '{}');
        const id = typeof parsed?.id === 'string' ? parsed.id.trim().slice(0, 64) : '';
        if (!id || !/^[a-zA-Z0-9_-]{4,64}$/.test(id)) { res.writeHead(400).end('bad id'); return; }
        const active = Boolean(parsed?.active);
        pruneSoloRuns();
        if (active) {
          if (soloRuns.size < 200 || soloRuns.has(id)) soloRuns.set(id, Date.now());
        } else {
          const had = soloRuns.delete(id);
          if (had && rooms.size === 0 && soloRuns.size === 0) updater.notifyIdle();
        }
        const body = JSON.stringify({ ok: true, soloRuns: soloRuns.size });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }).end(body);
      } catch { res.writeHead(400).end('bad json'); }
    });
    return;
  }
  if (rel === '/api/rooms') {
    const list = [...rooms.values()].map((r) => ({
      code: r.code, hostName: r.members.get(r.host)?.name || 'Leader',
      players: live(r).length, max: MAX, running: !!r.running, netMode: r.netMode || 'lan', dedicated: !!r.dedicated,
    }));
    const body = JSON.stringify(list);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }).end(body);
    return;
  }
  if (rel.startsWith('/api/')) {
    try { if (await authStore.handleHttp(req, res, rel)) return; }
    catch { res.writeHead(500).end('error'); return; }
    res.writeHead(404).end('not found'); return;
  }
  // lists hand-edited tiles dropped into assets/custom, so the lab can use them instead of the stock ones
  if (rel === '/__custom') { fs.readdir(path.join(root, 'assets', 'custom'), (e, names) => res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }).end(JSON.stringify(e ? [] : names.filter((n) => /\.(gltf|glb)$/.test(n))))); return; }
  const target = rel.endsWith('/') ? `${rel}index.html` : rel;
  const resolved = resolvePublicFile(target);
  if (!resolved) {
    // Return 403 for blocked/dot/traversal paths, 404 only for benign missing public files
    const clean = target.replace(/^\/+/, '');
    const ext = path.extname(clean).toLowerCase();
    const top = clean.split('/')[0].toLowerCase();
    const forbidden = !clean || clean.includes('..') || clean.split('/').some((s) => s.startsWith('.')) || BLOCKED_TOP.has(top) || clean.toLowerCase().endsWith('.test.mjs') || !types[ext];
    res.writeHead(forbidden ? 403 : 404).end(forbidden ? 'forbidden' : 'not found');
    return;
  }
  const { file } = resolved;
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404).end('not found'); return; }
    const size = stat.size, tag = `W/"${size}-${stat.mtimeMs}"`;
    const head = { 'Content-Type': types[path.extname(file).toLowerCase()], 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes', ETag: tag };
    if ((req.method === 'GET' || req.method === 'HEAD') && req.headers['if-none-match'] === tag) { res.writeHead(304, head).end(); return; }
    // audio needs byte ranges so the browser can learn the song length and seek
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let start = 0, end = size - 1;
    if (m) {
      start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
      if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
      if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; }
      head['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    res.writeHead(m ? 206 : 200, { ...head, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD' || !size) { res.end(); return; }
    const stream = fs.createReadStream(file, { start, end });
    res.once('close', () => stream.destroy());
    stream.on('error', (error) => res.destroy(error)).pipe(res);
  });
});

// ---------------------------------------------------------------- rooms: the host's browser runs the game, the server only passes messages around
// Connection trouble is expected on Wi-Fi and laptops that sleep, so nobody is dropped on the first hiccup:
//  - a player who disconnects keeps their seat (same id, same hero) for GUEST_GRACE_MS and can resume with their token
//  - the host keeps the room for HOST_GRACE_MS; if they haven't returned, the longest-connected player takes over
//  - dead sockets (no pong to a heartbeat ping) are closed, so a sleeping laptop shows up as "away" within seconds
const MAX = 8, MAX_ROOMS = 40, rooms = new Map(), joinMisses = new Map();
const GUEST_GRACE_MS = Number(process.env.GUEST_GRACE_MS) || 60000;
const HOST_GRACE_MS = Number(process.env.HOST_GRACE_MS) || 20000;
const HEARTBEAT_MS = Number(process.env.HEARTBEAT_MS) || 2000;
const HOST_ONLY_TYPES = new Set(['lob', 'prep', 'go', 'late', 'skip', 's', 'back', 'tune']);
const GUEST_TO_HOST_TYPES = new Set(['pick', 'ready', 'want', 'resync', 'pos', 'cast', 'tg', 'rs']);
const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 256 * 1024 });
server.on('upgrade', (req, sock, head) => {
  let pathname;
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { sock.destroy(); return; }
  if (pathname !== '/ws') { sock.destroy(); return; }
  // Reject cross-origin browser WebSocket hijacks while still permitting non-browser test clients with no Origin header
  if (req.headers.origin) {
    let originHost = '';
    try { originHost = new URL(req.headers.origin).host; } catch { originHost = ''; }
    if (!originHost || originHost !== req.headers.host) {
      sock.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      sock.destroy();
      return;
    }
  }
  // disable Nagle buffering so LAN binary frames flush immediately (sub-ms)
  sock.setNoDelay?.(true);
  wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws, req));
});
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const code = () => { for (;;) { const c = Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(0, ALPHABET.length)]).join(''); if (!rooms.has(c)) return c; } };
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const open = (m) => !!m && !!m.ws && m.ws.readyState === 1;
const roster = (r) => [...r.members.values()].map((m) => ({ id: m.id, name: m.name, host: m.id === r.host, away: !open(m) }));
const roomName = (s) => typeof s === 'string' ? s.replace(/[\r\n\t<>]/g, '').trim().slice(0, 16).trimEnd() : '';
const live = (r) => [...r.members.values()].filter(open);
const announce = (r, except, o) => {
  const text = JSON.stringify(o);
  for (const m of r.members.values()) if (m !== except && open(m)) m.ws.send(text);
};
const broadcastBin = (r, buf) => { for (const m of r.members.values()) if (open(m)) m.ws.send(buf, { binary: true }); };
const renameGuest = (room, member, value) => {
  const name = roomName(value);
  const msg = !name ? 'Enter a name with at least one visible character.' :
    member.id === room.host || room.sim?.players.some((p) => p.nid === member.id) ? 'Names can be changed by guests on hero select.' : '';
  if (msg) { send(member.ws, { t: 'renameError', msg }); return; }
  member.name = name;
  announce(room, null, { t: 'renamed', id: member.id, name });
};
const bcastLob = (r) => announce(r, null, {
  t: 'lob', from: 0, host: r.host, picks: r.picks, len: r.len, team: r.team, running: r.running,
  netMode: r.netMode, diff: r.diff || 'standard',
  lobReady: [...(r.lobReady || [])], pings: r.pings || {}, botSlots: r.botSlots || [],
});
const stopSim = (r) => {
  if (r.loop) { clearInterval(r.loop); r.loop = null; }
  if (r.prepTimer) { clearTimeout(r.prepTimer); r.prepTimer = null; }
  r.sim = null; r.running = false; r.ready.clear(); r.lobReady?.clear(); r.departed?.clear();
};
const launchSim = (r) => {
  if (!r.dedicated || r.sim || !r.running) return;
  if (r.prepTimer) { clearTimeout(r.prepTimer); r.prepTimer = null; }
  const readyMembers = live(r).filter((m) => r.ready.has(m.id));
  if (!readyMembers.length) { r.running = false; bcastLob(r); return; }
  const humans = readyMembers.map((m) => ({ nid: m.id, name: m.name, file: r.picks[m.id] || 'Knight.glb' }));
  const sim = createServerSim({
    seed: r.seed, len: r.len, netMode: r.netMode, diff: r.diff || 'standard', teamSize: r.team, botFiles: r.botFiles, humans, botHunt: r.botHunt,
    onWorldEvent: (ev) => announce(r, null, { ...ev, from: 0 }),
  });
  for (const m of live(r)) m.ws.isAlive = true; // synchronous world-gen pause must never falsely trip a heartbeat timeout
  r.sim = sim;
  const spots = sim.spots(), inRun = new Set(readyMembers.map((m) => m.id));
  for (const m of readyMembers) send(m.ws, { t: 'go', from: 0, spots, picks: r.picks });
  for (const m of live(r)) if (!inRun.has(m.id)) send(m.ws, { t: 'skip', from: 0 });
  bcastLob(r);
  const tickHz = Math.min(120, Math.max(30, Number(process.env.TICK_HZ) || sim.cfg.tickHz));
  const stepSec = 1 / tickHz, snapEvery = 1 / sim.cfg.snapHz;
  let last = performance.now(), acc = 0, snapAcc = 0;
  r.loop = setInterval(() => {
    if (!r.sim || !r.members.size) { stopSim(r); return; }
    const now = performance.now(), dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now; acc += dt; snapAcc += dt;
    let steps = 0;
    const t0 = performance.now();
    while (acc >= stepSec && steps < 4) { sim.step(stepSec); acc -= stepSec; steps++; }
    if (steps) {
      const ms = (performance.now() - t0) / steps;
      r.tickAvg = r.tickAvg ? r.tickAvg * 0.98 + ms * 0.02 : ms;
      r.tickMax = Math.max((r.tickMax || 0) * 0.995, ms);
    }
    if (snapAcc >= snapEvery) {
      snapAcc %= snapEvery; // keep the fractional interval; never burst-send missed snapshots
      const { json, bin } = sim.packSnapshot();
      announce(r, null, json);
      broadcastBin(r, bin);
    } else if (sim.hasUrgent) {
      const urg = sim.flushUrgent();
      if (urg) announce(r, null, urg);
    }
  }, Math.max(4, Math.floor(1000 / tickHz)));
};
// a guest's grace ran out: in the lobby their seat is released; mid-run their AI-covered hero stays in the fight so they can rejoin and take it back
const dropSeat = (r, m) => {
  if (r.members.get(m.id) !== m || open(m)) return;
  const wasHost = r.host === m.id;
  const pickFile = r.picks[m.id] || 'Knight.glb';
  r.members.delete(m.id);
  delete r.picks[m.id];
  r.lobReady?.delete(m.id);
  delete r.pings?.[m.id];
  if (!r.members.size) { stopSim(r); rooms.delete(r.code); updater.notifyIdle(); return; }
  if (r.sim && r.sim.hasPlayer(m.id)) {
    r.sim.cover(m.id);
    r.departed.set(m.id, { id: m.id, token: m.token, name: m.name, file: pickFile });
  } else if (r.sim) {
    r.sim.dropHuman(m.id);
  }
  if (wasHost) r.host = (live(r)[0] ?? [...r.members.values()][0]).id;
  announce(r, null, { t: 'leave', id: m.id, players: roster(r), host: r.host, wasHost: wasHost ? m.id : 0 });
  if (r.dedicated) bcastLob(r);
};
// the host's grace ran out: the longest-connected player takes the room; the old host can still come back as a player
const passHost = (r, m) => {
  if (r.host !== m.id || open(m)) return;
  const next = live(r)[0];
  if (!next) return;
  r.host = next.id;
  announce(r, null, { t: 'leave', id: m.id, players: roster(r), host: r.host, wasHost: m.id });
};
wss.on('connection', (ws, req) => {
  // Disable Nagle's algorithm so 120 Hz LAN packets flush immediately (<1ms latency!)
  ws._socket?.setNoDelay?.(true);
  if (updater.isApplying()) {
    send(ws, { t: 'error', msg: 'Server is installing an update — try again in a few seconds.' });
    ws.close();
    return;
  }
  const ip = req.socket?.remoteAddress || 'unknown';
  const q = new URL(req.url, 'http://x').searchParams, name = roomName(q.get('name')) || 'Player', token = (q.get('token') || '').slice(0, 64);
  let room = (q.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4), r = rooms.get(room), me;
  if (q.get('create')) {
    if (rooms.size >= MAX_ROOMS) { send(ws, { t: 'error', msg: 'Server room limit reached. Try again shortly.' }); ws.close(); return; }
    room = code();
    r = { code: room, host: null, next: 1, members: new Map(), departed: new Map(), dedicated: DEDICATED, netMode: DEFAULT_NET_MODE, diff: 'standard', len: RAID_PACE_SEC, team: MAX, botFiles: [], botSlots: [], picks: {}, lobReady: new Set(), pings: {}, running: false, seed: 0, sim: null, loop: null, ready: new Set(), prepTimer: null };
    rooms.set(room, r);
  }
  if (!r) {
    const now = Date.now(), rec = joinMisses.get(ip) || { n: 0, ts: now };
    if (now - rec.ts > 10000) { rec.n = 0; rec.ts = now; }
    rec.n++; joinMisses.set(ip, rec);
    send(ws, { t: 'error', msg: rec.n > 12 ? 'Too many invalid room codes. Wait a few seconds.' : 'That room code was not found. Check it with your host.' });
    ws.close(); return;
  }
  ws.isAlive = true; ws.on('pong', () => { ws.isAlive = true; }); ws.on('error', () => {});
  const seat = token && [...r.members.values()].find((m) => m.token === token);
  const departed = !seat && token && r.sim && [...r.departed.values()].find((d) => d.token === token && r.sim.hasPlayer(d.id));
  const sendReconnectState = (targetWs) => {
    if (!r.sim) return;
    const tn = r.sim.getTune(); if (Object.keys(tuneDiff(tn)).length) send(targetWs, { t: 'tune', from: 0, tune: tn });
    // These are current balances/roster/structure entries, not transactions. Never replay a payment or a gadget effect.
    for (const [k, d, key] of r.sim.worldLog) if (['post', 'postbuilt', 'stock', 'inv', 'bot', 'botx', 'b', 'seal'].includes(k))
      send(targetWs, { t: 'w', k, d, key, kp: 1, from: 0 });
  };
  const simMeta = (id) => r.sim ? { seed: r.seed, spot: r.sim.posOf(id), time: r.sim.R.t } : {};
  if (seat) {
    // a player coming back (or a second tab with the same token takes over): same id, same seat, same hero
    clearTimeout(seat.timer); clearTimeout(seat.hostTimer); seat.timer = seat.hostTimer = null;
    const wasAway = !open(seat);
    if (open(seat)) seat.ws.close();
    seat.ws = ws; me = seat;
    if (r.sim) r.sim.uncover(me.id);
    send(ws, { t: 'hello', id: me.id, room, host: r.host, players: roster(r), resumed: true, dedicated: r.dedicated, netMode: r.netMode, diff: r.diff || 'standard', team: r.team, picks: r.picks, lobReady: [...r.lobReady], pings: r.pings, botSlots: r.botSlots, len: r.len, running: r.running, ...simMeta(me.id) });
    sendReconnectState(ws);
    if (wasAway) announce(r, me, { t: 'presence', id: me.id, state: 'back', name: me.name });
  } else if (departed) {
    if (r.members.size >= MAX) { send(ws, { t: 'error', msg: 'That room is full (8 players).' }); ws.close(); return; }
    r.departed.delete(departed.id);
    me = { id: departed.id, name: departed.name, token: departed.token, ws, timer: null, hostTimer: null, n: 0, ts: Date.now() };
    r.members.set(me.id, me);
    r.picks[me.id] = departed.file;
    r.sim.uncover(me.id);
    send(ws, { t: 'hello', id: me.id, room, host: r.host, players: roster(r), resumed: true, dedicated: r.dedicated, netMode: r.netMode, diff: r.diff || 'standard', team: r.team, picks: r.picks, lobReady: [...r.lobReady], pings: r.pings, botSlots: r.botSlots, len: r.len, running: r.running, ...simMeta(me.id) });
    sendReconnectState(ws);
    announce(r, me, { t: 'join', id: me.id, name: me.name, players: roster(r) });
    announce(r, me, { t: 'presence', id: me.id, state: 'back', name: me.name });
    if (r.dedicated) bcastLob(r);
  } else {
    if (r.members.size >= MAX) { send(ws, { t: 'error', msg: 'That room is full (8 players).' }); ws.close(); return; }
    me = { id: r.next++, name, token, ws, timer: null, hostTimer: null, n: 0, ts: Date.now() };
    r.members.set(me.id, me); r.host ??= me.id;
    r.picks[me.id] ??= 'Knight.glb';
    send(ws, { t: 'hello', id: me.id, room, host: r.host, players: roster(r), dedicated: r.dedicated, netMode: r.netMode, diff: r.diff || 'standard', team: r.team, picks: r.picks, lobReady: [...r.lobReady], pings: r.pings, botSlots: r.botSlots, len: r.len, running: r.running });
    announce(r, me, { t: 'join', id: me.id, name, players: roster(r) });
    if (r.dedicated) bcastLob(r);
  }
  ws.on('message', (raw, isBinary) => {
    if (me.ws !== ws) return;
    const now = Date.now(); if (now - me.ts > 1000) { me.ts = now; me.n = 0; } if (++me.n > 360) return;
    const isHost = me.id === r.host;
    // Dedicated-server authoritative path: server owns simulation; every browser (including room leader) is a thin client
    if (r.dedicated) {
      if (isBinary && raw.length >= 3) {
        if (!r.sim) return;
        const op = raw[0], ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
        if (op === 2 && raw.length >= 10) { const p = srvCodec.decodePos(ab); r.sim.onPos(me.id, p.x, p.z, p.ry, p.ep); }
        else if (op === 3 && raw.length >= 4) {
          const c = srvCodec.decodeCast(ab); r.sim.onCast(me.id, c.i);
          if (r.sim.hasUrgent) { const urg = r.sim.flushUrgent(); if (urg) announce(r, null, urg); }
        }
        return;
      }
      let o; try { o = JSON.parse(raw); } catch { return; }
      if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.t !== 'string') return;
      if (o.t === 'ping') {
        if (Number.isFinite(o.rtt) && o.rtt >= 0 && o.rtt <= 9999) {
          const prev = r.pings[me.id];
          r.pings[me.id] = Math.round(o.rtt);
          if (!r.running && prev !== r.pings[me.id]) bcastLob(r);
        }
        send(ws, { t: 'pong', ts: Number(o.ts) || 0 });
        return;
      }
      switch (o.t) {
        case 'rename': renameGuest(r, me, o.name); break;
        case 'chat': announce(r, me, { t: 'chat', from: me.id, txt: String(o.txt ?? '').slice(0, 120) }); break;
        case 'mping': {
          const x = Number(o.x), z = Number(o.z);
          if (!Number.isFinite(x) || !Number.isFinite(z)) break;
          const kind = o.kind === 'dead' ? 'dead' : 'ping';
          const label = String(o.label ?? me.name ?? '').slice(0, 24);
          announce(r, me, { t: 'mping', from: me.id, x: +x.toFixed(2), z: +z.toFixed(2), kind, label });
          break;
        }
        case 'pick': if (typeof o.f === 'string' && Object.hasOwn(HERO_META, o.f)) { r.picks[me.id] = o.f; bcastLob(r); } break;
        case 'lobReady':
          if (r.running) break;
          if (o.on) r.lobReady.add(me.id); else r.lobReady.delete(me.id);
          bcastLob(r); break;
        case 'promote': {
          if (!isHost || r.running) break;
          const targetId = Math.round(Number(o.id));
          const target = r.members.get(targetId);
          if (!target || target.id === me.id || !open(target)) break;
          r.host = target.id;
          announce(r, null, { t: 'promoted', host: r.host, by: me.id, players: roster(r) });
          bcastLob(r);
          break;
        }
        case 'cfg':
          if (!isHost || r.running) break;
          if (typeof o.netMode === 'string' && Object.hasOwn(NET_MODES, o.netMode)) r.netMode = o.netMode;
          if (typeof o.diff === 'string' && Object.hasOwn(DIFFICULTIES, o.diff)) r.diff = o.diff;
          { const tm = Math.round(Number(o.team)); if (tm >= 1 && tm <= MAX) r.team = tm; }
          if (Array.isArray(o.botSlots)) r.botSlots = o.botSlots.slice(0, MAX).map((f) => (typeof f === 'string' && Object.hasOwn(HERO_META, f)) ? f : null);
          if (Array.isArray(o.botFiles)) r.botFiles = o.botFiles.filter((f) => typeof f === 'string' && Object.hasOwn(HERO_META, f)).slice(0, MAX);
          bcastLob(r); break;
        case 'start':
          if (!isHost || r.running) break;
          if (typeof o.diff === 'string' && Object.hasOwn(DIFFICULTIES, o.diff)) r.diff = o.diff;
          { const tm = Math.round(Number(o.team)); if (tm >= 1 && tm <= MAX) r.team = tm; }
          if (Array.isArray(o.botSlots)) r.botSlots = o.botSlots.slice(0, MAX).map((f) => (typeof f === 'string' && Object.hasOwn(HERO_META, f)) ? f : null);
          if (Array.isArray(o.botFiles)) r.botFiles = o.botFiles.filter((f) => typeof f === 'string' && Object.hasOwn(HERO_META, f)).slice(0, MAX);
          r.botHunt = o.botHunt !== false;
          r.running = true; r.seed = crypto.randomInt(1000, 9999); r.ready.clear(); r.lobReady.clear();
          announce(r, null, { t: 'prep', from: 0, seed: r.seed, len: r.len });
          r.prepTimer = setTimeout(() => launchSim(r), 25000);
          break;
        case 'ready':
          if (!r.running || r.sim) break;
          r.ready.add(me.id);
          if (live(r).every((m) => r.ready.has(m.id))) launchSim(r);
          break;
        case 'rejoin': {
          if (!r.sim) break;
          let rejoined = false;
          if (r.sim.hasPlayer(me.id)) {
            r.sim.uncover(me.id);
            rejoined = true;
          } else {
            const f = r.picks[me.id] || 'Knight.glb';
            r.picks[me.id] = f;
            r.sim.addHuman({ nid: me.id, name: me.name, file: f });
          }
          r.sim.requestResync();
          send(ws, { t: 'late', from: 0, seed: r.seed, len: r.len, diff: r.diff || 'standard', team: r.team, spot: r.sim.posOf(me.id), picks: r.picks, log: r.sim.worldLog, time: r.sim.R.t, rejoined });
          { const tn = r.sim.getTune(); if (Object.keys(tuneDiff(tn)).length) send(ws, { t: 'tune', from: 0, tune: tn }); }
          break;
        }
        case 'want': {
          if (!r.sim) break;
          let rejoined = false;
          if (r.sim.hasPlayer(me.id)) {
            r.sim.uncover(me.id);
            rejoined = true;
          } else {
            const depByName = [...r.departed.values()].find((d) => d.name.toLowerCase() === me.name.toLowerCase() && r.sim.hasPlayer(d.id));
            if (depByName && r.sim.takeoverBot(depByName.id, { nid: me.id, name: me.name })) {
              r.departed.delete(depByName.id);
              r.picks[me.id] = depByName.file;
              rejoined = true;
            } else {
              const f = (typeof o.f === 'string' && Object.hasOwn(HERO_META, o.f)) ? o.f : (r.picks[me.id] || 'Knight.glb');
              r.picks[me.id] = f;
              r.sim.addHuman({ nid: me.id, name: me.name, file: f });
            }
          }
          r.sim.requestResync();
          send(ws, { t: 'late', from: 0, seed: r.seed, len: r.len, diff: r.diff || 'standard', team: r.team, spot: r.sim.posOf(me.id), picks: r.picks, log: r.sim.worldLog, time: r.sim.R.t, rejoined });
          { const tn = r.sim.getTune(); if (Object.keys(tuneDiff(tn)).length) send(ws, { t: 'tune', from: 0, tune: tn }); }
          bcastLob(r); break;
        }
        case 'resync': r.sim?.requestResync(); break;
        case 'pos': r.sim?.onPos(me.id, o.x, o.z, o.ry, o.ep); break;
        case 'cast': r.sim?.onCast(me.id, o.i); break;
        case 'tg': r.sim?.onTarget(me.id, o.id); break;
        case 'rs': r.sim?.onRespawn(me.id); break;
        case 'w': if (typeof o.k === 'string' && o.k.startsWith('ask:') && o.d && typeof o.d === 'object' && !Array.isArray(o.d)) r.sim?.onAsk(o.k, o.d, me.id); break;
        case 'back': if (isHost) { stopSim(r); announce(r, null, { t: 'back', from: 0 }); bcastLob(r); } break;
        case 'tune': {
          // Host-only live Tuning panel: clamped knob patch and/or one allowlisted quick action, at most ~12 per second
          if (!isHost || !r.sim || now - (me.tuneMs || 0) < 80) break;
          me.tuneMs = now;
          if (o.tune && typeof o.tune === 'object' && !Array.isArray(o.tune)) {
            announce(r, null, { t: 'tune', from: 0, tune: r.sim.setTune(o.tune) });
          }
          if (typeof o.act === 'string' && r.sim.devAct(o.act.slice(0, 8)) && r.sim.hasUrgent) {
            const urg = r.sim.flushUrgent(); if (urg) announce(r, null, urg);
          }
          break;
        }
      }
      return;
    }
    // Legacy host-browser relay path (DEDICATED=0)
    // Zero-copy raw binary relay for high-frequency LAN gameplay frames: [op, target(0=all, 1=host, >1=id), from]
    if (isBinary && raw.length >= 3) {
      const op = raw[0], target = raw[1];
      // OP_MOBS (1) is strictly host-authoritative; OP_POS (2) & OP_CAST (3) go guest -> host only
      if (op === 1) { if (!isHost) return; }
      else if (op === 2 || op === 3) { if (isHost || target !== 1) return; }
      else return;
      raw[2] = me.id & 255;
      if (target === 0) {
        for (const m of r.members.values()) if (m !== me && open(m)) m.ws.send(raw, { binary: true });
      } else {
        const dest = r.members.get(target === 1 ? r.host : target);
        if (open(dest)) dest.ws.send(raw, { binary: true });
      }
      return;
    }
    let o; try { o = JSON.parse(raw); } catch { return; }
    if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.t !== 'string') return;
    if (o.t === 'ping') { send(ws, { t: 'pong', ts: Number(o.ts) || 0 }); return; }
    // Enforce role-based message allowlist (blocks server-control spoofing & guest host-impersonation)
    if (o.t === 'rename') { renameGuest(r, me, o.name); return; }
    const to = o.to; delete o.to;
    if (o.t === 'chat') {
      o.txt = String(o.txt ?? '').slice(0, 120); o.from = me.id;
      announce(r, me, o); return;
    }
    if (o.t === 'mping') {
      const x = Number(o.x), z = Number(o.z);
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      announce(r, me, { t: 'mping', from: me.id, x: +x.toFixed(2), z: +z.toFixed(2), kind: o.kind === 'dead' ? 'dead' : 'ping', label: String(o.label ?? me.name ?? '').slice(0, 24) });
      return;
    }
    if (o.t === 'w') {
      if (typeof o.k !== 'string') return;
      const isAsk = o.k.startsWith('ask:');
      if (isAsk) { if (isHost || !o.d || typeof o.d !== 'object' || Array.isArray(o.d)) return; o.from = me.id; const h = r.members.get(r.host); if (open(h)) send(h.ws, o); return; }
      if (!isHost) return;
      o.from = me.id;
      if (to === 'all') announce(r, me, o);
      else { const m = r.members.get(to); if (open(m)) send(m.ws, o); }
      return;
    }
    if (HOST_ONLY_TYPES.has(o.t)) {
      if (!isHost) return;
      // relay host runs the sim itself; guests only get the clamped knob values (for their badge & local gather/build)
      if (o.t === 'tune') o = { t: 'tune', tune: sanitizeTune(o.tune) };
      o.from = me.id;
      if (to === 'all') announce(r, me, o);
      else { const m = r.members.get(to); if (open(m)) send(m.ws, o); }
      return;
    }
    if (GUEST_TO_HOST_TYPES.has(o.t)) {
      if (isHost) return;
      o.from = me.id;
      const h = r.members.get(r.host);
      if (open(h)) send(h.ws, o);
      return;
    }
    // Any server-reserved ('hello', 'join', 'leave', 'presence', 'closed', 'error', 'pong') or unknown type is dropped
  });
  ws.on('close', () => {
    if (me.ws !== ws) return; // a newer connection already holds this seat
    me.ws = null;
    if (r.sim) r.sim.cover(me.id);
    announce(r, me, { t: 'presence', id: me.id, state: 'away', name: me.name });
    me.timer = setTimeout(() => dropSeat(r, me), GUEST_GRACE_MS);
    if (r.host === me.id) me.hostTimer = setTimeout(() => passHost(r, me), HOST_GRACE_MS);
  });
});
// Track active solo browser runs via lightweight heartbeats so auto-updates wait for solo runs too
const soloRuns = new Map();
const SOLO_TTL_MS = Math.max(5_000, Number(process.env.SOLO_HEARTBEAT_TTL_MS) || 45_000);
const pruneSoloRuns = () => {
  const cutoff = Date.now() - SOLO_TTL_MS;
  let removed = false;
  for (const [id, ts] of soloRuns) {
    if (ts < cutoff) { soloRuns.delete(id); removed = true; }
  }
  return removed;
};
const liveSoloCount = () => { pruneSoloRuns(); return soloRuns.size; };

const AUTO_UPDATE_ENABLED = process.env.AUTO_UPDATE === '1' || (process.env.AUTO_UPDATE !== '0' && !process.env.NODE_TEST_CONTEXT);
const AUTO_UPDATE_INTERVAL_MS = Number(process.env.AUTO_UPDATE_INTERVAL_MS) || DEFAULT_CHECK_INTERVAL_MS;
const AUTO_UPDATE_INITIAL_DELAY_MS = process.env.AUTO_UPDATE_INITIAL_DELAY_MS !== undefined
  ? Number(process.env.AUTO_UPDATE_INITIAL_DELAY_MS)
  : (process.env.HERO_ISLE_RESTARTED === '1' ? AUTO_UPDATE_INTERVAL_MS : 10_000);
const AUTO_UPDATE_ROOT = process.env.AUTO_UPDATE_ROOT ? path.resolve(process.env.AUTO_UPDATE_ROOT) : root;

let shuttingDown = false;
const closeServerGracefully = (onClosed) => {
  if (shuttingDown) return;
  shuttingDown = true;
  updater.stop();
  clearInterval(heartbeatTimer);
  clearInterval(soloPruneTimer);
  for (const r of rooms.values()) stopSim(r);
  for (const ws of wss.clients) { try { ws.close(1012, 'Server restarting for update'); } catch {} }
  let finishing = false;
  const finish = () => {
    if (finishing) return;
    finishing = true;
    authStore.flush().then(onClosed, (err) => {
      console.error('[accounts] Shutdown save failed:', err.code || err.message);
      process.exit(1);
    });
  };
  const forceTimer = setTimeout(finish, 3000);
  forceTimer.unref?.();
  wss.close(() => {
    server.close(() => {
      clearTimeout(forceTimer);
      finish();
    });
  });
};

const updater = createAutoUpdater({
  root: AUTO_UPDATE_ROOT,
  enabled: AUTO_UPDATE_ENABLED,
  intervalMs: AUTO_UPDATE_INTERVAL_MS,
  initialDelayMs: AUTO_UPDATE_INITIAL_DELAY_MS,
  idleDebounceMs: process.env.AUTO_UPDATE_IDLE_DEBOUNCE_MS ? Number(process.env.AUTO_UPDATE_IDLE_DEBOUNCE_MS) : undefined,
  minIntervalMs: process.env.AUTO_UPDATE_MIN_INTERVAL_MS ? Number(process.env.AUTO_UPDATE_MIN_INTERVAL_MS) : undefined,
  getActivity: () => {
    const soloCount = liveSoloCount();
    let activeMatches = 0;
    for (const r of rooms.values()) if (r.running || r.sim) activeMatches++;
    return { rooms: rooms.size, activeMatches, soloRuns: soloCount, busy: rooms.size > 0 || soloCount > 0 };
  },
  onRestart: () => {
    closeServerGracefully(() => {
      if (process.env.HERO_ISLE_SUPERVISED === '1') {
        process.exit(RESTART_EXIT_CODE);
      } else {
        // Fallback when launched directly via `node server/serve.mjs` without launcher.mjs
        const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
          detached: true,
          stdio: 'inherit',
          env: { ...process.env, HERO_ISLE_RESTARTED: '1' },
        });
        child.unref();
        process.exit(0);
      }
    });
  },
});

// heartbeat: a socket that stopped answering pings is terminated, which starts its grace period
const heartbeatTimer = setInterval(() => { for (const ws of wss.clients) { if (ws.isAlive === false) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, HEARTBEAT_MS);
heartbeatTimer.unref();

// prune expired solo run heartbeats and wake the updater if the last solo run just timed out
const soloPruneTimer = setInterval(() => {
  if (pruneSoloRuns() && rooms.size === 0 && soloRuns.size === 0) updater.notifyIdle();
}, Math.min(10_000, Math.max(1_000, Math.floor(SOLO_TTL_MS / 3))));
soloPruneTimer.unref();

process.on('SIGINT', () => closeServerGracefully(() => process.exit(0)));
process.on('SIGTERM', () => closeServerGracefully(() => process.exit(0)));

server.listen(port, bindHost, () => {
  console.log(`Hero Isle server listening on http://localhost:${port}  (play: /play.html)`);
  updater.start();
});

