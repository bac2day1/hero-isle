// Static server for the pitch site and the game, plus the multiplayer relay (WebSocket at /ws).
// Run: node serve.mjs  ->  http://localhost:8095     (friends on your network: HOST=0.0.0.0 node serve.mjs)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

const root = path.resolve(import.meta.dirname);
const port = Number(process.env.PORT) || 8095;
const bindHost = process.env.HOST || '127.0.0.1';
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream',
  '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};
const BLOCKED_TOP = new Set(['node_modules', 'tools', 'package.json', 'package-lock.json', 'serve.mjs']);
const isPublicFile = (relPath) => {
  if (!relPath || relPath.startsWith('..') || path.isAbsolute(relPath)) return false;
  const parts = relPath.split(path.sep);
  if (parts.some((seg) => !seg || seg.startsWith('.'))) return false;
  if (BLOCKED_TOP.has(parts[0]) || relPath.endsWith('.test.mjs')) return false;
  return Boolean(types[path.extname(relPath).toLowerCase()]);
};

const server = http.createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400).end('bad request'); return; }
  if (rel === '/__ping') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': 2, 'Cache-Control': 'no-store' }).end('ok'); return; }
  // lists hand-edited tiles dropped into assets/custom, so the lab can use them instead of the stock ones
  if (rel === '/__custom') { fs.readdir(path.join(root, 'assets', 'custom'), (e, names) => res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }).end(JSON.stringify(e ? [] : names.filter((n) => /\.(gltf|glb)$/.test(n))))); return; }
  const target = rel.endsWith('/') ? `${rel}index.html` : rel;
  const file = path.resolve(root, '.' + target);
  const relPath = path.relative(root, file);
  if (!isPublicFile(relPath)) { res.writeHead(403).end('forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    const head = { 'Content-Type': types[path.extname(file).toLowerCase()], 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
    // audio needs byte ranges so the browser can learn the song length and seek
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const a = m[1] === '' ? Math.max(0, data.length - Number(m[2])) : Number(m[1]), b = m[1] === '' || m[2] === '' ? data.length - 1 : Math.min(Number(m[2]), data.length - 1);
      if (a > b) { res.writeHead(416, { 'Content-Range': `bytes */${data.length}` }).end(); return; }
      res.writeHead(206, { ...head, 'Content-Range': `bytes ${a}-${b}/${data.length}`, 'Content-Length': b - a + 1 });
      res.end(data.subarray(a, b + 1)); return;
    }
    res.writeHead(200, { ...head, 'Content-Length': data.length });
    res.end(data);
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
const HOST_ONLY_TYPES = new Set(['lob', 'prep', 'go', 'late', 'skip', 's', 'back']);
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
const live = (r) => [...r.members.values()].filter(open);
const announce = (r, except, o) => { for (const m of r.members.values()) if (m !== except && open(m)) send(m.ws, o); };
// a guest's grace ran out: their seat is released
const dropSeat = (r, m) => {
  if (r.members.get(m.id) !== m || open(m)) return;
  const wasHost = r.host === m.id;
  r.members.delete(m.id);
  if (!r.members.size) { rooms.delete(r.code); return; }
  if (wasHost) r.host = (live(r)[0] ?? [...r.members.values()][0]).id;
  announce(r, null, { t: 'leave', id: m.id, players: roster(r), host: r.host, wasHost: wasHost ? m.id : 0 });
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
  const ip = req.socket?.remoteAddress || 'unknown';
  const q = new URL(req.url, 'http://x').searchParams, name = (q.get('name') || 'Player').replace(/[\r\n\t<>]/g, '').slice(0, 16) || 'Player', token = (q.get('token') || '').slice(0, 64);
  let room = (q.get('room') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4), r = rooms.get(room), me;
  if (q.get('create')) {
    if (rooms.size >= MAX_ROOMS) { send(ws, { t: 'error', msg: 'Server room limit reached. Try again shortly.' }); ws.close(); return; }
    room = code(); r = { code: room, host: null, next: 1, members: new Map() }; rooms.set(room, r);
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
  if (seat) {
    // a player coming back (or a second tab with the same token takes over): same id, same seat, same hero
    clearTimeout(seat.timer); clearTimeout(seat.hostTimer); seat.timer = seat.hostTimer = null;
    const wasAway = !open(seat);
    if (open(seat)) seat.ws.close();
    seat.ws = ws; me = seat;
    send(ws, { t: 'hello', id: me.id, room, host: r.host, players: roster(r), resumed: true });
    if (wasAway) announce(r, me, { t: 'presence', id: me.id, state: 'back', name: me.name });
  } else {
    if (r.members.size >= MAX) { send(ws, { t: 'error', msg: 'That room is full (8 players).' }); ws.close(); return; }
    me = { id: r.next++, name, token, ws, timer: null, hostTimer: null, n: 0, ts: Date.now() };
    r.members.set(me.id, me); r.host ??= me.id;
    send(ws, { t: 'hello', id: me.id, room, host: r.host, players: roster(r) });
    announce(r, me, { t: 'join', id: me.id, name, players: roster(r) });
  }
  ws.on('message', (raw, isBinary) => {
    if (me.ws !== ws) return;
    const now = Date.now(); if (now - me.ts > 1000) { me.ts = now; me.n = 0; } if (++me.n > 360) return;
    const isHost = me.id === r.host;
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
    const to = o.to; delete o.to;
    if (o.t === 'chat') {
      o.txt = String(o.txt ?? '').slice(0, 120); o.from = me.id;
      announce(r, me, o); return;
    }
    if (o.t === 'w') {
      if (typeof o.k !== 'string') return;
      const isAsk = o.k.startsWith('ask:');
      if (isAsk) { if (isHost) return; o.from = me.id; const h = r.members.get(r.host); if (open(h)) send(h.ws, o); return; }
      if (!isHost) return;
      o.from = me.id;
      if (to === 'all') announce(r, me, o);
      else { const m = r.members.get(to); if (open(m)) send(m.ws, o); }
      return;
    }
    if (HOST_ONLY_TYPES.has(o.t)) {
      if (!isHost) return;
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
    announce(r, me, { t: 'presence', id: me.id, state: 'away', name: me.name });
    me.timer = setTimeout(() => dropSeat(r, me), GUEST_GRACE_MS);
    if (r.host === me.id) me.hostTimer = setTimeout(() => passHost(r, me), HOST_GRACE_MS);
  });
});
// heartbeat: a socket that stopped answering pings is terminated, which starts its grace period
setInterval(() => { for (const ws of wss.clients) { if (ws.isAlive === false) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, HEARTBEAT_MS).unref();
server.listen(port, bindHost, () => console.log(`pitch on http://localhost:${port}  (game: /play.html)`));

