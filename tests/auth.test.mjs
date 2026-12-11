// Automated tests for Guest cookie accounts, Passkey (WebAuthn) registration/login, Profile, Match History, Achievements & Open LAN Rooms.
// Run: node --test auth.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createAuthStore } from '../server/auth.mjs';

const PORT = 18600 + Math.floor(Math.random() * 600);
const base = `http://127.0.0.1:${PORT}`;
let proc;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hero-isle-accounts-test-'));

before(async () => {
  proc = spawn(process.execPath, [fileURLToPath(new URL('../server/serve.mjs', import.meta.url))], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', HERO_ISLE_DATA_DIR: dataDir, AUTO_UPDATE: '0' },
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

test('an unreadable profile database is preserved rather than replaced by an empty store', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hero-isle-store-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'accounts.json');
  for (const content of ['{', '{"users":null}', '{"users":[]}']) {
    fs.writeFileSync(file, content);
    assert.throws(() => createAuthStore(dir), /accounts\.json/);
    assert.equal(fs.readFileSync(file, 'utf8'), content);
  }
});

const cookieFrom = (r) => (r.headers.get('set-cookie') || '').split(';')[0];

test('profile changes require a same-site browser request', async () => {
  const me = await fetch(`${base}/api/auth/me`), cookie = cookieFrom(me);
  const { user } = await me.json();
  const update = await fetch(`${base}/api/profile`, {
    method: 'PATCH', headers: { Cookie: cookie, Origin: 'https://other.invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Different' }),
  });
  assert.equal(update.status, 403);
  const current = await (await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } })).json();
  assert.equal(current.user.name, user.name);
});

test('malformed sound selections do not erase a saved producer choice', async () => {
  const url = `${base}/api/sfx-picks`, headers = { 'Content-Type': 'application/json' };
  assert.equal((await fetch(url, { method: 'POST', headers, body: '{"bell":"keep"}' })).status, 200);
  for (const body of ['[]', '{"ignored-field":"keep"}']) {
    assert.equal((await fetch(url, { method: 'POST', headers, body })).status, 400);
  }
  assert.deepEqual((await (await fetch(url)).json()).picks, { bell: 'keep' });
});

test('guest cookie persists account, profile edits, match history, and unlocks achievements', async () => {
  const r1 = await fetch(`${base}/api/auth/me`);
  assert.equal(r1.status, 200);
  const cookie = cookieFrom(r1);
  assert.ok(cookie.startsWith('hi_sess='), 'issues signed HttpOnly guest session cookie');
  const d1 = await r1.json();
  assert.equal(d1.user.kind, 'guest');
  assert.equal(d1.achievements.length, 12);

  // Update display name & favorite hero using cookie
  const r2 = await fetch(`${base}/api/profile`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name: 'TestHero', favHero: 'Rogue_Hooded.glb', prefs: { gfx: 'comp', theme: 'light' } }),
  });
  assert.equal(r2.status, 200);
  const d2 = await r2.json();
  assert.equal(d2.user.name, 'TestHero');
  assert.equal(d2.user.favHero, 'Rogue_Hooded.glb');
  assert.equal(d2.user.prefs.gfx, 'comp');

  // Re-fetch with same cookie -> persists!
  const r3 = await fetch(`${base}/api/auth/me`, { headers: { Cookie: cookie } });
  const d3 = await r3.json();
  assert.equal(d3.user.id, d1.user.id);
  assert.equal(d3.user.name, 'TestHero');

  // Record a winning run with 120 kills, 60 tower kills, 1 warlord, 1 portal -> unlocks multiple achievements!
  const r4 = await fetch(`${base}/api/history`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ win: true, hero: 'Rogue', mode: 'LAN 120Hz', online: true, kills: 120, towerKills: 60, time: 185, level: 9, lords: 1, portals: 1, extracted: true }),
  });
  assert.equal(r4.status, 200);
  const d4 = await r4.json();
  const ids = d4.unlocked.map((a) => a.id);
  assert.ok(ids.includes('first_blood'));
  assert.ok(ids.includes('survivor'));
  assert.ok(ids.includes('slayer_100'));
  assert.ok(ids.includes('castle_warden'));
  assert.ok(ids.includes('lan_squad'));
  assert.equal(d4.user.history.length, 1);
});

test('passkey registration upgrades guest account preserving history & allows passkey sign-in', async () => {
  const r0 = await fetch(`${base}/api/auth/me`);
  const cookie = cookieFrom(r0);
  const u0 = (await r0.json()).user;

  // Record a guest run first
  await fetch(`${base}/api/history`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ win: false, hero: 'Barbarian', kills: 42, time: 90, level: 4 }),
  });

  // Register a real ECDSA P-256 passkey
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const spkiB64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  const optR = await fetch(`${base}/api/auth/passkey/register/options`, { method: 'POST', headers: { Cookie: cookie } });
  assert.equal(optR.status, 200);
  const opt = await optR.json();
  assert.ok(opt.challenge);
  const credId = 'cred_' + Date.now();
  const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: opt.challenge, origin: base })).toString('base64url');
  const verR = await fetch(`${base}/api/auth/passkey/register/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ id: credId, clientDataJSON, publicKey: spkiB64, name: 'PasskeyHero' }),
  });
  assert.equal(verR.status, 200);
  const verD = await verR.json();
  assert.equal(verD.user.id, u0.id, 'preserves guest account ID');
  assert.equal(verD.user.kind, 'passkey');
  assert.equal(verD.user.history.length, 1, 'preserves guest match history');

  // Sign in from a brand-new cookie-less session with a real ECDSA signature + valid WebAuthn authenticatorData (rpIdHash + UP flag)
  const logOpt = await (await fetch(`${base}/api/auth/passkey/login/options`, { method: 'POST' })).json();
  assert.deepEqual(logOpt.allowCredentials, [], 'login options must not enumerate other users credential IDs');
  const loginCdBuf = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: logOpt.challenge, origin: base }));
  const rpHash = crypto.createHash('sha256').update(logOpt.rpId).digest();
  const authData = Buffer.concat([rpHash, Buffer.from([0x01, 0, 0, 0, 0])]);
  const sig = crypto.sign('sha256', Buffer.concat([authData, crypto.createHash('sha256').update(loginCdBuf).digest()]), privateKey);
  const logVer = await fetch(`${base}/api/auth/passkey/login/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: credId, clientDataJSON: loginCdBuf.toString('base64url'), authenticatorData: authData.toString('base64url'), signature: sig.toString('base64url') }),
  });
  assert.equal(logVer.status, 200);
  const logCookie = cookieFrom(logVer);
  const logD = await logVer.json();
  assert.equal(logD.user.id, u0.id);
  assert.equal(logD.user.name, 'PasskeyHero');

  // Omitted signature / authenticatorData MUST fail closed (401)
  const omitOpt = await (await fetch(`${base}/api/auth/passkey/login/options`, { method: 'POST' })).json();
  const omitCd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: omitOpt.challenge, origin: base }));
  const omitRes = await fetch(`${base}/api/auth/passkey/login/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: credId, clientDataJSON: omitCd.toString('base64url') }),
  });
  assert.equal(omitRes.status, 401, 'omitted passkey signature must be rejected');

  // A forged signature must be rejected (401)
  const badOpt = await (await fetch(`${base}/api/auth/passkey/login/options`, { method: 'POST' })).json();
  const badCd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: badOpt.challenge, origin: base }));
  const badRes = await fetch(`${base}/api/auth/passkey/login/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: credId, clientDataJSON: badCd.toString('base64url'), authenticatorData: authData.toString('base64url'), signature: Buffer.from('forged').toString('base64url') }),
  });
  assert.equal(badRes.status, 401, 'forged passkey signature must be rejected');

  // Missing UP flag in authenticatorData must be rejected (401)
  const upOpt = await (await fetch(`${base}/api/auth/passkey/login/options`, { method: 'POST' })).json();
  const upCd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: upOpt.challenge, origin: base }));
  const noUpData = Buffer.concat([rpHash, Buffer.from([0x00, 0, 0, 0, 0])]);
  const noUpSig = crypto.sign('sha256', Buffer.concat([noUpData, crypto.createHash('sha256').update(upCd).digest()]), privateKey);
  const upRes = await fetch(`${base}/api/auth/passkey/login/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: credId, clientDataJSON: upCd.toString('base64url'), authenticatorData: noUpData.toString('base64url'), signature: noUpSig.toString('base64url') }),
  });
  assert.equal(upRes.status, 401, 'missing UP flag must be rejected');

  // Remove passkey safely via DELETE /api/auth/passkey and check /api/leaderboard
  const lbR = await fetch(`${base}/api/leaderboard`);
  assert.equal(lbR.status, 200);
  const lbD = await lbR.json();
  assert.ok(Array.isArray(lbD.leaderboard) && lbD.leaderboard.length >= 1, 'leaderboard lists players with completed runs');
  assert.equal(lbD.leaderboard[0].email, undefined, 'leaderboard must not expose private emails');

  const delR = await fetch(`${base}/api/auth/passkey`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Cookie: logCookie },
    body: JSON.stringify({ idx: 0 }),
  });
  assert.equal(delR.status, 200);
  assert.equal((await delR.json()).user.passkeyCount, 0);

  // Logout must revoke previous session cookie server-side
  const outR = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { Cookie: logCookie } });
  assert.equal(outR.status, 200);
  const replayR = await fetch(`${base}/api/auth/me`, { headers: { Cookie: logCookie } });
  const replayD = await replayR.json();
  assert.notEqual(replayD.user.id, u0.id, 'revoked session cookie must not authenticate as logged-out user');
});

test('security: accounts.json, mixed-case paths & secret.key are blocked (403) and /api/rooms responds cleanly', async () => {
  for (const p of ['/data/accounts.json', '/Data/accounts.json', '/DATA/accounts.json', '/Package.json', '/data/secret.key', '/auth.mjs', '/Serve.mjs']) {
    const r = await fetch(base + p);
    assert.equal(r.status, 403, `expected 403 for ${p}, got ${r.status}`);
  }
  const roomsR = await fetch(`${base}/api/rooms`);
  assert.equal(roomsR.status, 200);
  assert.ok(Array.isArray(await roomsR.json()));
});
