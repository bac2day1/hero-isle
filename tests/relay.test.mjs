// Relay behaviour for dropped players, resumes, and host handover. Runs the real serve.mjs with short grace periods.
// Run: node --test relay.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { bus } from '../client/fx-bus.js';

const PORT = 18000 + Math.floor(Math.random() * 1000);
const base = `ws://127.0.0.1:${PORT}/ws`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let proc;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hero-isle-relay-test-'));

before(async () => {
  proc = spawn(process.execPath, [fileURLToPath(new URL('../server/serve.mjs', import.meta.url))], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', HERO_ISLE_DATA_DIR: dataDir, AUTO_UPDATE: '0', DEDICATED: '1', GUEST_GRACE_MS: '700', HOST_GRACE_MS: '400', HEARTBEAT_MS: '300' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((res, rej) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('Hero Isle')) res(); });
    proc.once('error', rej);
  });
});
after(async () => {
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    const closed = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill(); await closed;
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// A test client: collects JSON messages and lets a test wait for the next message that matches.
const connect = async (qs) => {
  const ws = new WebSocket(`${base}?${qs}`), msgs = [];
  let cur = 0;
  ws.on('message', (d, bin) => { if (!bin) msgs.push(JSON.parse(d.toString())); });
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  const next = async (pred, ms = 6000) => {
    const t0 = Date.now();
    for (;;) {
      while (cur < msgs.length) { const m = msgs[cur++]; if (pred(m)) return m; }
      if (Date.now() - t0 > ms) throw new Error('timed out waiting for a message');
      await sleep(15);
    }
  };
  return { ws, msgs, next };
};

const newRoom = async (token = 'host-token') => {
  const host = await connect(`create=1&name=Ann&token=${token}`);
  const hello = await host.next((m) => m.t === 'hello');
  return { host, room: hello.room };
};

test('players join, and a connected player is not timed out by heartbeats', async () => {
  const { host, room } = await newRoom('t-host-a');
  const guest = await connect(`room=${room}&name=Ben&token=t-guest-a`);
  const hello = await guest.next((m) => m.t === 'hello');
  assert.equal(hello.id, 2);
  assert.equal(hello.host, 1);
  assert.equal((await host.next((m) => m.t === 'join')).id, 2);
  await sleep(1000); // several heartbeat rounds with nobody dropping
  assert.equal(host.msgs.some((m) => m.t === 'presence' || m.t === 'leave'), false);
  host.ws.close(); guest.ws.close();
});

test('a dropped guest keeps their seat and resumes with the same id inside the grace period', async () => {
  const { host, room } = await newRoom('t-host-b');
  const guest = await connect(`room=${room}&name=Ben&token=t-guest-b`);
  await guest.next((m) => m.t === 'hello');
  await host.next((m) => m.t === 'join');
  guest.ws.close();
  const away = await host.next((m) => m.t === 'presence');
  assert.deepEqual([away.id, away.state], [2, 'away']);
  await sleep(150);
  const back = await connect(`room=${room}&name=Ben&token=t-guest-b`);
  const hello = await back.next((m) => m.t === 'hello');
  assert.equal(hello.id, 2);
  assert.equal(hello.resumed, true);
  assert.equal(hello.players.find((p) => p.id === 2).away, false);
  assert.equal((await host.next((m) => m.t === 'presence')).state, 'back');
  host.ws.close(); back.ws.close();
});

test('a guest renames only their own seat without losing their pick or reconnect identity', async (t) => {
  const { host, room } = await newRoom('name-host'); t.after(() => host.ws.close());
  const join = () => connect(`room=${room}&name=Original&token=name-guest`);
  const guest = await join(); t.after(() => guest.ws.close());
  const { id } = await guest.next(m => m.t === 'hello');
  guest.ws.send(JSON.stringify({ t: 'pick', f: 'Mage.glb' }));
  guest.ws.send(JSON.stringify({ t: 'rename', name: ' <>\t ' }));
  assert.ok((await guest.next(m => m.t === 'renameError')).msg);
  guest.ws.send(JSON.stringify({ t: 'rename', id: 1, name: '  <Bow> Hunter  ' }));
  for (const client of [host, guest]) assert.deepEqual(await client.next(m => m.t === 'renamed'), { t: 'renamed', id, name: 'Bow Hunter' });
  guest.ws.close(); await host.next(m => m.t === 'presence');
  const back = await join(); t.after(() => back.ws.close());
  const hello = await back.next(m => m.t === 'hello');
  assert.deepEqual(hello.players.map(p => p.name), ['Ann', 'Bow Hunter']);
  assert.equal(hello.picks[hello.id], 'Mage.glb');
});

test('a guest gone past the grace period is released, and a new connection gets a new seat', async () => {
  const { host, room } = await newRoom('t-host-c');
  const guest = await connect(`room=${room}&name=Ben&token=t-guest-c`);
  await guest.next((m) => m.t === 'hello');
  await host.next((m) => m.t === 'join');
  guest.ws.close();
  const leave = await host.next((m) => m.t === 'leave', 3000);
  assert.equal(leave.id, 2);
  assert.equal(leave.wasHost, 0);
  const again = await connect(`room=${room}&name=Ben&token=t-guest-c`);
  const hello = await again.next((m) => m.t === 'hello');
  assert.equal(hello.resumed, undefined);
  assert.equal(hello.id, 3);
  host.ws.close(); again.ws.close();
});

test('a wrong token never takes someone else\'s seat', async () => {
  const { host, room } = await newRoom('t-host-d');
  const guest = await connect(`room=${room}&name=Ben&token=t-guest-d`);
  await guest.next((m) => m.t === 'hello');
  await host.next((m) => m.t === 'join');
  guest.ws.close();
  await host.next((m) => m.t === 'presence');
  const intruder = await connect(`room=${room}&name=Eve&token=someone-else`);
  const hello = await intruder.next((m) => m.t === 'hello');
  assert.equal(hello.resumed, undefined);
  assert.equal(hello.id, 3);
  host.ws.close(); intruder.ws.close();
});

test('a host who returns inside their grace keeps the room', async () => {
  const { host, room } = await newRoom('t-host-e');
  const guest = await connect(`room=${room}&name=Ben&token=t-guest-e`);
  await guest.next((m) => m.t === 'hello');
  await host.next((m) => m.t === 'join');
  host.ws.close();
  assert.equal((await guest.next((m) => m.t === 'presence')).id, 1);
  await sleep(120);
  const back = await connect(`room=${room}&name=Ann&token=t-host-e`);
  const hello = await back.next((m) => m.t === 'hello');
  assert.equal(hello.resumed, true);
  assert.equal(hello.host, 1);
  assert.equal(guest.msgs.some((m) => m.t === 'leave'), false, 'no hand-over while the host is still inside the grace period');
  guest.ws.close(); back.ws.close();
});

test('when the host is gone past its grace, the longest-connected player takes the room; the old host can come back as a player', async () => {
  const { host, room } = await newRoom('t-host-f');
  const guest = await connect(`room=${room}&name=Ben&token=t-guest-f`);
  await guest.next((m) => m.t === 'hello');
  await host.next((m) => m.t === 'join');
  host.ws.close();
  const handover = await guest.next((m) => m.t === 'leave', 3000);
  assert.equal(handover.wasHost, 1);
  assert.equal(handover.host, 2);
  const back = await connect(`room=${room}&name=Ann&token=t-host-f`);
  const hello = await back.next((m) => m.t === 'hello');
  assert.equal(hello.resumed, true);
  assert.equal(hello.id, 1);
  assert.equal(hello.host, 2, 'the room stays with the new host');
  guest.ws.close(); back.ws.close();
});

test('a silent (frozen/sleeping) socket is terminated by heartbeat and starts its grace period', async () => {
  const { host, room } = await newRoom('t-host-g');
  const silent = new WebSocket(`${base}?room=${room}&name=Nap&token=t-guest-g`, { autoPong: false });
  await new Promise((res, rej) => { silent.once('open', res); silent.once('error', rej); });
  assert.equal((await host.next((m) => m.t === 'join')).id, 2);
  // heartbeat is 300ms; after two missed cycles the server terminates the socket and marks the player away
  const away = await host.next((m) => m.t === 'presence' && m.state === 'away', 2500);
  assert.equal(away.id, 2);
  // the seat is still held during grace, so reconnecting with the token resumes cleanly
  const back = await connect(`room=${room}&name=Nap&token=t-guest-g`);
  const hello = await back.next((m) => m.t === 'hello');
  assert.equal(hello.id, 2);
  assert.equal(hello.resumed, true);
  host.ws.close(); back.ws.close(); silent.terminate();
});

test('security: HTTP server blocks .env, server source, traversal, and survives malformed URLs', async () => {
  const httpBase = `http://127.0.0.1:${PORT}`;
  for (const p of ['/.env', '/.env.example', '/serve.mjs', '/server/serve.mjs', '/server/auth.mjs', '/package.json', '/tools/make-sfx.mjs', '/relay.test.mjs', '/tests/relay.test.mjs', '/..%2Fpitch-x/a.js']) {
    const r = await fetch(httpBase + p);
    assert.equal(r.status, 403, `expected 403 for ${p}, got ${r.status}`);
  }
  const bad = await fetch(httpBase + '/%E0%A4%A');
  assert.equal(bad.status, 400, 'malformed percent-encoding returns 400 instead of crashing');
  const ok = await fetch(httpBase + '/__ping');
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), 'ok');
});

test('security: relay rejects cross-origin WebSocket upgrades and blocks guest spoofing', async () => {
  const { host, room } = await newRoom('t-host-sec');
  const guest = await connect(`room=${room}&name=Mallory&token=t-guest-sec`);
  await guest.next((m) => m.t === 'hello');
  await host.next((m) => m.t === 'join');

  // Cross-origin browser upgrade must be rejected with 403
  const status = await new Promise((res) => {
    const ws = new WebSocket(`${base}?room=${room}&name=Evil&token=evil`, { headers: { Origin: 'http://evil.example' } });
    ws.once('unexpected-response', (_, r) => res(r.statusCode));
    ws.once('open', () => { ws.close(); res(101); });
    ws.once('error', () => {});
  });

  test('LAN clients can revalidate a model or request its header without downloading the whole asset', async () => {
    const url = `http://127.0.0.1:${PORT}/assets/Knight.glb`;
    const head = await fetch(url, { method: 'HEAD' });
    assert.ok(Number(head.headers.get('content-length')) > 12);
    const cached = await fetch(url, { headers: { 'If-None-Match': head.headers.get('etag') } });
    assert.equal(cached.status, 304);
    const part = await fetch(url, { headers: { Range: 'bytes=0-3' } });
    assert.equal(part.status, 206);
    assert.equal(await part.text(), 'glTF');
    assert.equal(part.headers.get('content-range'), `bytes 0-3/${head.headers.get('content-length')}`);
  });
  assert.equal(status, 403, 'cross-origin WebSocket upgrade must be rejected');

  // Guest attempts to spoof server control frames, host snapshots, world writes, and binary OP_MOBS
  const before = host.msgs.length;
  guest.ws.send(JSON.stringify({ t: 'hello', to: 'all', room: '<img src=x onerror=alert(1)>', id: 1, host: 2, players: [] }));
  guest.ws.send(JSON.stringify({ t: 'closed', to: 'all', msg: 'kicked' }));
  guest.ws.send(JSON.stringify({ t: 's', to: 'all', ev: [{ e: 'banner', t: 'pwned' }] }));
  guest.ws.send(JSON.stringify({ t: 'w', to: 'all', k: 'inv', d: { bomb: '<svg onload=alert(1)>' } }));
  guest.ws.send(Buffer.from([1, 0, 1, 0, 0, 0, 0, 0])); // binary OP_MOBS (op=1) from guest
  // Valid chat message still works while spoofed frames are dropped
  guest.ws.send(JSON.stringify({ t: 'chat', txt: 'hi team' }));
  const got = await host.next((m) => m.t === 'chat');
  assert.equal(got.from, 2);
  const received = host.msgs.slice(before).map((m) => m.t);
  assert.deepEqual(received, ['chat'], 'all spoofed frames must be dropped by the relay');
  host.ws.close(); guest.ws.close();
});

test('dedicated server runs authoritative match loop, streams snapshots & binary OP_MOBS, and survives leader drop without pausing', async () => {
  const { host, room } = await newRoom('t-host-ded');
  const guest = await connect(`room=${room}&name=Ben&token=t-guest-ded`);
  const gHello = await guest.next((m) => m.t === 'hello');
  assert.equal(gHello.dedicated, true);
  assert.equal(gHello.netMode, 'lan');

  // Collect binary frames on guest
  let binMobs = 0;
  guest.ws.on('message', (d, bin) => { if (bin && d.length >= 8 && d[0] === 1 && d[2] === 0) binMobs++; });

  host.ws.send(JSON.stringify({ t: 'cfg', len: 180, netMode: 'lan' }));
  host.ws.send(JSON.stringify({ t: 'start' }));
  const pH = await host.next((m) => m.t === 'prep');
  const pG = await guest.next((m) => m.t === 'prep');
  assert.equal(pH.from, 0);
  assert.equal(pH.seed, pG.seed);

  host.ws.send(JSON.stringify({ t: 'ready' }));
  guest.ws.send(JSON.stringify({ t: 'ready' }));
  const goH = await host.next((m) => m.t === 'go');
  const goG = await guest.next((m) => m.t === 'go');
  assert.equal(goH.from, 0);
  assert.equal(goG.from, 0);

  // Authoritative snapshots + binary OP_MOBS stream from server (from === 0)
  const snap1 = await guest.next((m) => m.t === 's' && m.from === 0 && m.s);
  assert.equal(snap1.s.h.length, 8, 'default online room fills empty seats with AI up to an 8-hero squad');

  // Leader drops: server keeps ticking and streaming snapshots to guest without pausing!
  host.ws.close();
  await guest.next((m) => m.t === 'presence' && m.id === 1 && m.state === 'away');
  const snap2 = await guest.next((m) => m.t === 's' && m.from === 0 && m.s.r.t > snap1.s.r.t);
  assert.ok(snap2.s.r.t > snap1.s.r.t, 'match clock keeps advancing on dedicated server even while leader is away');
  assert.ok(binMobs > 0, 'guest received binary OP_MOBS frames stamped from server (0)');
  guest.ws.close();
});

test('a stocked Command Post finishes over LAN and unlocks the first tower', async (t) => {
  const { host } = await newRoom('post-builder');
  t.after(() => host.ws.terminate());
  const send = (o) => host.ws.send(JSON.stringify(o));
  const client = { ...bus, online: true, host: false, out: send };
  send({ t: 'start' });
  await host.next((m) => m.t === 'prep');
  send({ t: 'ready' });
  await host.next((m) => m.t === 'go');
  client.ask('post', { q: 0, r: 0 });
  await host.next((m) => m.k === 'post');
  client.ask('dep', { k: 'wood', n: 10 });
  client.ask('dep', { k: 'stone', n: 5 });
  await host.next((m) => m.k === 'stock' && m.d.wood === 10 && m.d.stone === 5);
  client.ask('buildpost');
  await host.next((m) => m.k === 'postbuilt');
  client.ask('dep', { k: 'wood', n: 6 });
  client.ask('dep', { k: 'stone', n: 4 });
  client.ask('b:place', { type: 'arrow', q: 1, r: 0 });
  const placed = await host.next((m) => m.k === 'b' && m.d.type === 'place');
  assert.equal(placed.d.d.type, 'arrow');
});

test('a guest purchase reaches both seats and reconnect restores the workshop without replaying gadget use', async (t) => {
  const { host, room } = await newRoom('shop-host'); t.after(() => host.ws.terminate());
  const join = () => connect(`room=${room}&name=Guest&token=shop-guest`);
  const guest = await join(); t.after(() => guest.ws.terminate());
  await guest.next(m => m.t === 'hello');
  host.ws.send(JSON.stringify({ t: 'start' }));
  for (const c of [host, guest]) { await c.next(m => m.t === 'prep'); c.ws.send(JSON.stringify({ t: 'ready' })); }
  await guest.next(m => m.t === 'go');
  const ask = (c, k, d = {}) => c.ws.send(JSON.stringify({ t: 'w', k: 'ask:' + k, d }));
  ask(host, 'post', { q: 0, r: 0 }); ask(host, 'buildpost');
  for (const [k,n] of Object.entries({ wood: 8, stone: 4, copper: 2, silver: 2 })) ask(host, 'dep', { k, n });
  await guest.next(m => m.k === 'stock' && m.d.silver === 2);
  ask(guest, 'buy'); ask(guest, 'craft', { id: 'mend' });
  for (const c of [host, guest]) {
    assert.equal((await c.next(m => m.k === 'bot')).d.id, 1);
    assert.equal((await c.next(m => m.k === 'inv')).d.mend, 1);
  }
  guest.ws.close(); await host.next(m => m.t === 'presence' && m.state === 'away');
  ask(host, 'use', { id:'mend' });
  await host.next(m => m.k === 'fx');
  const back = await join(); t.after(() => back.ws.terminate());
  assert.ok((await back.next(m => m.t === 'hello')).resumed);
  await back.next(m => m.k === 'inv' && m.d.mend === 0);
  assert.ok(back.msgs.some(m => m.k === 'bot' && m.d.id === 1));
  assert.ok(!back.msgs.some(m => m.k === 'fx'));
});

test('all eight LAN seats enter the same island and receive advancing world and crowd updates', async (t) => {
  const { host, room } = await newRoom('eight-host');
  const seats = [host], frames = new Map();
  t.after(() => { for (const seat of seats) seat.ws.terminate(); });
  for (let i = 2; i <= 8; i++) {
    const guest = await connect(`room=${room}&name=Seat${i}&token=eight-${i}`);
    seats.push(guest);
    assert.equal((await guest.next((m) => m.t === 'hello')).id, i);
  }
  for (const s of seats) s.ws.on('message', (d, bin) => {
    if (bin && d[0] === 1) frames.set(s, (frames.get(s) || 0) + 1);
  });
  host.ws.send(JSON.stringify({ t: 'start' }));
  const preps = await Promise.all(seats.map((s) => s.next((m) => m.t === 'prep')));
  assert.equal(new Set(preps.map((m) => m.seed)).size, 1);
  for (const s of seats) s.ws.send(JSON.stringify({ t: 'ready' }));
  await Promise.all(seats.map(async (s) => {
    await s.next((m) => m.t === 'go');
    const a = await s.next((m) => m.t === 's' && m.s);
    const b = await s.next((m) => m.t === 's' && m.s?.r.t > a.s.r.t + 0.2);
    assert.deepEqual(b.s.h.map((h) => h[0]), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.ok(frames.get(s) > 1, 'this seat receives binary crowd frames');
  }));
});

test('3 humans in an online room get 5 AI bots (8 total) and host squad config is honored', async (t) => {
  const { host, room } = await newRoom('three-host'); t.after(() => host.ws.terminate());
  const p2 = await connect(`room=${room}&name=Ben&token=three-2`); t.after(() => p2.ws.terminate());
  const p3 = await connect(`room=${room}&name=Cara&token=three-3`); t.after(() => p3.ws.terminate());
  await p2.next((m) => m.t === 'hello');
  await p3.next((m) => m.t === 'hello');
  host.ws.send(JSON.stringify({ t: 'start' }));
  for (const c of [host, p2, p3]) { await c.next((m) => m.t === 'prep'); c.ws.send(JSON.stringify({ t: 'ready' })); }
  await host.next((m) => m.t === 'go');
  const snap = await host.next((m) => m.t === 's' && m.s?.hs);
  assert.equal(snap.s.hs.length, 8, '3 humans + 5 AI bots = 8 heroes');
  assert.equal(snap.s.hs.filter((h) => !h.ai).length, 3, '3 human heroes');
  assert.equal(snap.s.hs.filter((h) => h.ai).length, 5, '5 AI bot heroes');

  // Custom squad size (6) + chosen bot files
  const { host: h2, room: r2 } = await newRoom('custom-host'); t.after(() => h2.ws.terminate());
  h2.ws.send(JSON.stringify({ t: 'cfg', team: 6, botFiles: ['Vampire.glb', 'Druid.glb'] }));
  const lob = await h2.next((m) => m.t === 'lob' && m.team === 6);
  assert.equal(lob.team, 6);
  h2.ws.send(JSON.stringify({ t: 'start' }));
  await h2.next((m) => m.t === 'prep');
  h2.ws.send(JSON.stringify({ t: 'ready' }));
  await h2.next((m) => m.t === 'go');
  const snap2 = await h2.next((m) => m.t === 's' && m.s?.hs);
  assert.equal(snap2.s.hs.length, 6, 'custom 6-hero squad honored');
  assert.ok(snap2.s.hs.some((h) => h.ai && h.f === 'Vampire.glb'));
  assert.ok(snap2.s.hs.some((h) => h.ai && h.f === 'Druid.glb'));
});

test('a disconnected player can rejoin after grace and take back over the AI bot that took their place', async (t) => {
  const { host, room } = await newRoom('rejoin-host'); t.after(() => host.ws.terminate());
  const p2 = await connect(`room=${room}&name=Ben&token=rejoin-ben`); t.after(() => p2.ws.terminate());
  await p2.next((m) => m.t === 'hello');
  p2.ws.send(JSON.stringify({ t: 'pick', f: 'Mage.glb' }));
  await host.next((m) => m.t === 'lob' && m.picks?.[2] === 'Mage.glb');
  host.ws.send(JSON.stringify({ t: 'start' }));
  for (const c of [host, p2]) { await c.next((m) => m.t === 'prep'); c.ws.send(JSON.stringify({ t: 'ready' })); }
  await p2.next((m) => m.t === 'go');
  const beforeDrop = await host.next((m) => m.t === 's' && m.s?.hs);
  assert.equal(beforeDrop.s.hs.find((h) => h.n === 2)?.ai, 0);

  // Player 2 disconnects and stays gone past GUEST_GRACE_MS (700ms in test env)
  p2.ws.close();
  await host.next((m) => m.t === 'presence' && m.id === 2 && m.state === 'away');
  const coveredSnap = await host.next((m) => m.t === 's' && m.s?.hs?.some((h) => h.n === 2 && h.ai === 1));
  assert.equal(coveredSnap.s.hs.find((h) => h.n === 2)?.f, 'Mage.glb', 'AI bot took over Ben\'s Mage');
  await host.next((m) => m.t === 'leave' && m.id === 2, 3000);
  // Hero stays alive in the match as an AI bot after grace expires!
  const postGrace = await host.next((m) => m.t === 's' && m.s?.h?.some((h) => h[0] === 2));
  assert.ok(postGrace.s.h.some((h) => h[0] === 2), 'AI bot still holds Ben\'s hero past grace');

  // Rejoin with same token (e.g. reopened tab): reclaims exact seat 2 and gets full late-join bootstrap via rejoin
  const back = await connect(`room=${room}&name=Ben&token=rejoin-ben`); t.after(() => back.ws.terminate());
  const hello = await back.next((m) => m.t === 'hello');
  assert.equal(hello.resumed, true);
  assert.equal(hello.id, 2);
  assert.equal(hello.picks[2], 'Mage.glb');
  back.ws.send(JSON.stringify({ t: 'rejoin' }));
  const late = await back.next((m) => m.t === 'late');
  assert.equal(late.rejoined, true);
  assert.equal(late.picks[2], 'Mage.glb');
  const backSnap = await host.next((m) => m.t === 's' && m.s?.hs?.some((h) => h.n === 2 && h.ai === 0));
  assert.equal(backSnap.s.hs.find((h) => h.n === 2)?.ai, 0, 'Ben took back control from the AI bot');

  // Disconnect again past grace, then rejoin from a totally new browser/token with the same name via want
  back.ws.close();
  await host.next((m) => m.t === 'leave' && m.id === 2, 3000);
  const fresh = await connect(`room=${room}&name=Ben&token=fresh-browser-token`); t.after(() => fresh.ws.terminate());
  const freshHello = await fresh.next((m) => m.t === 'hello');
  assert.equal(freshHello.running, true);
  fresh.ws.send(JSON.stringify({ t: 'want', f: 'Ranger.glb' }));
  const freshLate = await fresh.next((m) => m.t === 'late');
  assert.equal(freshLate.rejoined, true, 'fresh browser matched departed hero by name');
  assert.equal(freshLate.picks[freshHello.id], 'Mage.glb', 'took over the departed Mage bot rather than spawning a brand-new hero');
  const afterTakeover = await host.next((m) => m.t === 's' && m.s?.hs?.some((h) => h.n === freshHello.id && h.ai === 0 && h.f === 'Mage.glb'));
  assert.equal(afterTakeover.s.hs.length, 8, 'squad stays at 8 with no duplicate hero');
});



