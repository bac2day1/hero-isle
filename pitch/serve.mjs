// Static server for the pitch site and the game, plus the multiplayer relay (WebSocket at /ws).
// Run: node serve.mjs  ->  http://localhost:8095     (friends on your network: HOST=0.0.0.0 node serve.mjs)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';

const root = import.meta.dirname;
const port = Number(process.env.PORT) || 8095;
const bindHost = process.env.HOST || '127.0.0.1';
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
};

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(root, rel.endsWith('/') ? `${rel}index.html` : rel);
  if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
  if (rel === '/__ping') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': 2, 'Cache-Control': 'no-store' }).end('ok'); return; }
  // lists hand-edited tiles dropped into assets/custom, so the lab can use them instead of the stock ones
  if (rel === '/__custom') { fs.readdir(path.join(root, 'assets', 'custom'), (e, names) => res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }).end(JSON.stringify(e ? [] : names.filter((n) => /\.(gltf|glb)$/.test(n))))); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('not found'); return; }
    const head = { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' };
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
const MAX = 8, rooms = new Map();
const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
server.on('upgrade', (req, sock, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/ws') { sock.destroy(); return; }
  wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws, req));
});
const code = () => { for (;;) { const c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join(''); if (!rooms.has(c)) return c; } };
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const roster = (r) => [...r.members.values()].map((m) => ({ id: m.id, name: m.name, host: m.id === r.host }));
wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams, name = (q.get('name') || 'Player').slice(0, 16);
  let room = (q.get('room') || '').toUpperCase().slice(0, 4), r = rooms.get(room), id;
  if (q.get('create')) { room = code(); r = { code: room, host: null, next: 1, members: new Map() }; rooms.set(room, r); }
  if (!r) { send(ws, { t: 'error', msg: 'That room code was not found. Check it with your host.' }); ws.close(); return; }
  if (r.members.size >= MAX) { send(ws, { t: 'error', msg: 'That room is full (8 players).' }); ws.close(); return; }
  id = r.next++; const me = { id, name, ws, n: 0, ts: Date.now() }; r.members.set(id, me); r.host ??= id;
  send(ws, { t: 'hello', id, room, host: r.host, players: roster(r) });
  for (const m of r.members.values()) if (m.id !== id) send(m.ws, { t: 'join', id, name, players: roster(r) });
  ws.on('message', (raw, isBinary) => {
    const now = Date.now(); if (now - me.ts > 1000) { me.ts = now; me.n = 0; } if (++me.n > 360) return;
    // Zero-copy raw binary relay for high-frequency LAN gameplay frames: [op, target(0=all, 1=host, >1=id), from]
    if (isBinary && raw.length >= 3) {
      const target = raw[1];
      raw[2] = id & 255;
      if (target === 0) {
        for (const m of r.members.values()) if (m.id !== id && m.ws.readyState === 1) m.ws.send(raw, { binary: true });
      } else {
        const dest = r.members.get(target === 1 ? r.host : target);
        if (dest && dest.ws.readyState === 1) dest.ws.send(raw, { binary: true });
      }
      return;
    }
    let o; try { o = JSON.parse(raw); } catch { return; }
    if (o.t === 'ping') { send(ws, { t: 'pong', ts: o.ts }); return; }
    o.from = id; const to = o.to; delete o.to;
    if (to === 'all') { for (const m of r.members.values()) if (m.id !== id) send(m.ws, o); }
    else { const m = r.members.get(to === 'host' ? r.host : to); if (m) send(m.ws, o); }
  });
  ws.on('close', () => {
    r.members.delete(id);
    if (!r.members.size) { rooms.delete(r.code); return; }
    // the host dropped: the longest-staying player (lowest id) takes over, and their browser continues the fight
    const was = r.host; if (id === r.host) r.host = Math.min(...r.members.keys());
    for (const m of r.members.values()) send(m.ws, { t: 'leave', id, players: roster(r), host: r.host, wasHost: id === was ? id : 0 });
  });
});
server.listen(port, bindHost, () => console.log(`pitch on http://localhost:${port}  (game: /play.html)`));
