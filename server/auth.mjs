// Server-side accounts (Guest cookie + WebAuthn Passkey + Google Sign-In), match history, and 12 achievements.
// Uses only Node.js built-in modules (node:crypto, node:fs, node:path). Never served statically over HTTP.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ACHIEVEMENTS = [
  { id: 'first_blood',   ico: '⚔️', name: 'First Blood',        desc: 'Finish your first Hero Isle run.' },
  { id: 'survivor',      ico: '🏆', name: 'Island Survivor',    desc: 'Win a match against the portal siege.' },
  { id: 'slayer_100',    ico: '💀', name: 'Century Slayer',     desc: 'Defeat 100 enemies in a single run.' },
  { id: 'slayer_1000',   ico: '☠️', name: 'Legion Breaker',     desc: 'Defeat 1,000 lifetime enemies across runs.' },
  { id: 'warlord_bane',  ico: '🪓', name: 'Warlord Bane',       desc: 'Bring down a siege Warlord.' },
  { id: 'castle_warden', ico: '🏰', name: 'Castle Warden',      desc: 'Score 50+ castle tower kills in one run.' },
  { id: 'portal_sealer', ico: '🌀', name: 'Rift Closer',        desc: 'Seal an enemy portal permanently.' },
  { id: 'boss_hunter',   ico: '🌋', name: 'Titan Toppler',      desc: 'Defeat a Mini-Boss or the Boss Golem.' },
  { id: 'core_extract',  ico: '🚀', name: 'Beam Me Up',         desc: 'Extract safely on the finale beam.' },
  { id: 'death_march',   ico: '🔥', name: 'Last Stand',         desc: 'Survive into Round 2+ of Death March.' },
  { id: 'lan_squad',     ico: '⚡', name: 'LAN Legend',         desc: 'Complete a dedicated-server multiplayer run.' },
  { id: 'veteran_10',    ico: '⭐', name: 'Hero Isle Veteran',  desc: 'Complete 10 total runs.' },
];

const COOKIE_NAME = 'hi_sess';
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s || ''), 'base64url');
const cleanStr = (s, n = 20) => String(s ?? '').replace(/[^\w .\-!?]/g, '').trim().slice(0, n);

export function createAuthStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'accounts.json');
  const keyPath = path.join(dataDir, 'secret.key');

  let secret;
  if (fs.existsSync(keyPath)) secret = fs.readFileSync(keyPath, 'utf8').trim();
  if (!secret || secret.length < 32) {
    secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyPath, secret, { mode: 0o600 });
  }

  let db = { users: {} };
  if (fs.existsSync(dbPath)) {
    try { db = JSON.parse(fs.readFileSync(dbPath, 'utf8')); }
    catch { throw new Error('Cannot read accounts.json. Restore the account store before restarting.'); }
    if (!db?.users || typeof db.users !== 'object' || Array.isArray(db.users))
      throw new Error('Invalid accounts.json. Restore the account store before restarting.');
  }

  let saveTimer = null, saving = null, dirty = false;
  const flush = () => {
    clearTimeout(saveTimer); saveTimer = null;
    if (saving) return saving;
    saving = (async () => {
      const tmp = dbPath + '.tmp';
      while (dirty) {
        dirty = false;
        await fs.promises.writeFile(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
        await fs.promises.rename(tmp, dbPath);
      }
    })().catch((err) => { dirty = true; throw err; }).finally(() => { saving = null; });
    return saving;
  };
  const save = () => {
    dirty = true;
    if (saveTimer || saving) return;
    saveTimer = setTimeout(() => {
      flush().catch((err) => console.error('[accounts] Save failed:', err.code || err.message));
    }, 150);
  };

  const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
  const signToken = (u) => {
    const uid = typeof u === 'string' ? u : u.id;
    const rec = typeof u === 'string' ? db.users[u] : u;
    const ver = rec?.sessionVersion || 1;
    const exp = Date.now() + SESSION_TTL_MS;
    const payload = `${uid}.${ver}.${exp}`;
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${sig}`;
  };
  const verifyToken = (tok) => {
    if (!tok || typeof tok !== 'string') return null;
    const parts = tok.split('.');
    if (parts.length !== 4) return null;
    const [uid, verStr, expStr, sig] = parts;
    const ver = Number(verStr), exp = Number(expStr);
    if (!uid || !Number.isInteger(ver) || !Number.isFinite(exp) || exp < Date.now()) return null;
    const payload = `${uid}.${verStr}.${expStr}`;
    const want = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const a = Buffer.from(sig, 'utf8'), b = Buffer.from(want, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const rec = db.users[uid];
    if (!rec || (rec.sessionVersion || 1) !== ver) return null;
    return uid;
  };
  const parseCookies = (req) => {
    const out = {};
    for (const part of String(req.headers.cookie || '').split(';')) {
      const i = part.indexOf('=');
      if (i > 0) {
        try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch {}
      }
    }
    return out;
  };
  const setCookieHeader = (u) => `${COOKIE_NAME}=${encodeURIComponent(signToken(u))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
  const clearCookieHeader = () => `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

  const mkUser = (name = '') => {
    const id = 'u_' + crypto.randomBytes(8).toString('hex');
    const u = {
      id,
      sessionVersion: 1,
      kind: 'guest', // 'guest' | 'passkey' | 'google'
      name: cleanStr(name, 16) || 'Hero' + crypto.randomInt(100, 999),
      email: '',
      avatar: '',
      favHero: 'Knight.glb',
      prefs: { theme: 'light', gfx: 'high', gfx2: 'auto', len: 180, team: 4, netMode: 'lan' },
      stats: { runs: 0, wins: 0, kills: 0, towerKills: 0, lords: 0, portals: 0, bosses: 0, bestTime: 0, bestDmRound: 0, fastestWin: 0 },
      achievements: [],
      history: [],
      passkeys: [], // [{ id, pubKey, createdAt }]
      googleSub: '',
      createdAt: Date.now(),
    };
    db.users[id] = u;
    save();
    return u;
  };

  const publicUser = (u) => ({
    id: u.id, kind: u.kind, name: u.name, email: u.email, avatar: u.avatar,
    favHero: u.favHero, prefs: u.prefs, stats: u.stats,
    achievements: u.achievements, history: u.history,
    passkeyCount: (u.passkeys || []).length,
    passkeys: (u.passkeys || []).map((p, idx) => ({ idx, tag: String(p.id || '').slice(0, 10), createdAt: p.createdAt || 0 })),
    hasGoogle: !!u.googleSub,
  });

  const evalAchievements = (u, run) => {
    const have = new Set(u.achievements || []);
    const add = (id) => { if (!have.has(id)) { have.add(id); unlocked.push(ACHIEVEMENTS.find((a) => a.id === id)); } };
    const unlocked = [];
    if (u.stats.runs >= 1) add('first_blood');
    if (run.win) add('survivor');
    if ((run.kills || 0) >= 100) add('slayer_100');
    if (u.stats.kills >= 1000) add('slayer_1000');
    if ((run.lords || 0) >= 1) add('warlord_bane');
    if ((run.towerKills || 0) >= 50) add('castle_warden');
    if ((run.portals || 0) >= 1) add('portal_sealer');
    if ((run.minis || 0) >= 1 || (run.bosses || 0) >= 1) add('boss_hunter');
    if (run.extracted) add('core_extract');
    if ((run.dmRound || 0) >= 2) add('death_march');
    if (run.online) add('lan_squad');
    if (u.stats.runs >= 10) add('veteran_10');
    u.achievements = [...have];
    return unlocked.filter(Boolean);
  };

  const getOrCreate = (req) => {
    const cookies = parseCookies(req);
    const uid = verifyToken(cookies[COOKIE_NAME]);
    if (uid && db.users[uid]) return { user: db.users[uid], fresh: false };
    return { user: mkUser(), fresh: true };
  };

  // Pending WebAuthn challenges (5-minute TTL)
  const challenges = new Map(); // challenge -> { uid, kind, ts, rpId }
  const pruneChallenges = () => { const now = Date.now(); for (const [k, v] of challenges) if (now - v.ts > 300000) challenges.delete(k); };
  const readJsonBody = (req, maxBytes = 32768) => new Promise((res, rej) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; if (raw.length > maxBytes) { rej(new Error('too_large')); req.destroy(); } });
    req.on('end', () => { try { res(raw ? JSON.parse(raw) : {}); } catch { rej(new Error('bad_json')); } });
    req.on('error', rej);
  });
  const sendJson = (res, status, obj, extraHeaders = {}) => {
    const body = JSON.stringify(obj);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body), ...extraHeaders });
    res.end(body);
  };

  const handleHttp = async (req, res, pathname) => {
    const method = req.method || 'GET';
    const googleClientId = process.env.GOOGLE_CLIENT_ID || '';
    if (method !== 'GET' && method !== 'HEAD') {
      let sameHost = true;
      if (req.headers.origin) {
        try { sameHost = new URL(req.headers.origin).host === req.headers.host; }
        catch { sameHost = false; }
      }
      if (!sameHost || req.headers['sec-fetch-site'] === 'cross-site') {
        sendJson(res, 403, { error: 'foreign origin' }); return true;
      }
    }

    if (pathname === '/api/auth/config' && method === 'GET') {
      sendJson(res, 200, { googleClientId, passkeyReady: true, achievements: ACHIEVEMENTS });
      return true;
    }

    if (pathname === '/api/leaderboard' && method === 'GET') {
      // Public sanitized server leaderboard for Wins, Total Slays, Fastest Clear & Death March High Scores
      const rows = Object.values(db.users)
        .filter((u) => (u.stats?.runs || 0) > 0)
        .map((u) => ({
          name: u.name,
          favHero: u.favHero,
          runs: u.stats.runs || 0,
          wins: u.stats.wins || 0,
          kills: u.stats.kills || 0,
          bosses: u.stats.bosses || 0,
          bestDmRound: u.stats.bestDmRound || 0,
          fastestWin: u.stats.fastestWin || 0,
          achCount: (u.achievements || []).length,
        }))
        .sort((a, b) => (b.wins - a.wins) || (b.bestDmRound - a.bestDmRound) || (b.kills - a.kills))
        .slice(0, 15);
      sendJson(res, 200, { leaderboard: rows });
      return true;
    }

    if (pathname === '/api/auth/passkey' && method === 'DELETE') {
      let body = {}; try { body = await readJsonBody(req); } catch { sendJson(res, 400, { error: 'bad json' }); return true; }
      const { user } = getOrCreate(req);
      const idx = Number(body.idx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= (user.passkeys || []).length) {
        sendJson(res, 400, { error: 'invalid passkey index' }); return true;
      }
      user.passkeys.splice(idx, 1);
      if (!user.passkeys.length && !user.googleSub) user.kind = 'guest';
      save();
      sendJson(res, 200, { user: publicUser(user) });
      return true;
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const { user, fresh } = getOrCreate(req);
      sendJson(res, 200, { user: publicUser(user), achievements: ACHIEVEMENTS, googleClientId }, fresh ? { 'Set-Cookie': setCookieHeader(user.id) } : {});
      return true;
    }

    if (pathname === '/api/auth/guest' && method === 'POST') {
      let body = {}; try { body = await readJsonBody(req); } catch { sendJson(res, 400, { error: 'bad json' }); return true; }
      const { user } = getOrCreate(req);
      if (body.name) user.name = cleanStr(body.name, 16) || user.name;
      save();
      sendJson(res, 200, { user: publicUser(user) }, { 'Set-Cookie': setCookieHeader(user.id) });
      return true;
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const cookies = parseCookies(req);
      const prevUid = verifyToken(cookies[COOKIE_NAME]);
      if (prevUid && db.users[prevUid]) {
        db.users[prevUid].sessionVersion = (db.users[prevUid].sessionVersion || 1) + 1;
        save();
      }
      const guest = mkUser();
      sendJson(res, 200, { user: publicUser(guest) }, { 'Set-Cookie': setCookieHeader(guest) });
      return true;
    }

    if (pathname === '/api/profile' && (method === 'PATCH' || method === 'POST')) {
      let body = {}; try { body = await readJsonBody(req); } catch { sendJson(res, 400, { error: 'bad json' }); return true; }
      const { user, fresh } = getOrCreate(req);
      if (typeof body.name === 'string') { const n = cleanStr(body.name, 16); if (n) user.name = n; }
      if (typeof body.favHero === 'string' && /^[A-Za-z0-9_]+\.glb$/.test(body.favHero)) user.favHero = body.favHero;
      if (body.prefs && typeof body.prefs === 'object') {
        if (['light', 'dark'].includes(body.prefs.theme)) user.prefs.theme = body.prefs.theme;
        if (['comp', 'high', 'ultra'].includes(body.prefs.gfx)) user.prefs.gfx = body.prefs.gfx;
        if (['auto', 'ultra', 'high', 'balanced', 'perf', 'low'].includes(body.prefs.gfx2)) user.prefs.gfx2 = body.prefs.gfx2;
        if ([180, 1200].includes(Number(body.prefs.len))) user.prefs.len = Number(body.prefs.len);
        if (Number(body.prefs.team) >= 1 && Number(body.prefs.team) <= 8) user.prefs.team = Math.round(Number(body.prefs.team));
        if (['lan', 'internet'].includes(body.prefs.netMode)) user.prefs.netMode = body.prefs.netMode;
      }
      save();
      sendJson(res, 200, { user: publicUser(user) }, fresh ? { 'Set-Cookie': setCookieHeader(user.id) } : {});
      return true;
    }

    if (pathname === '/api/history' && method === 'POST') {
      let body = {}; try { body = await readJsonBody(req); } catch { sendJson(res, 400, { error: 'bad json' }); return true; }
      const { user, fresh } = getOrCreate(req);
      const timeSec = Math.max(0, Math.min(10800, Math.round(Number(body.time) || 0)));
      const maxKills = Math.max(200, timeSec * 25);
      const kills = Math.max(0, Math.min(maxKills, Number(body.kills) | 0));
      const entry = {
        ts: Date.now(),
        win: !!body.win,
        hero: cleanStr(body.hero || 'Knight', 20),
        mode: cleanStr(body.mode || 'Solo', 20),
        online: !!body.online,
        kills,
        towerKills: Math.max(0, Math.min(kills, Number(body.towerKills) | 0)),
        time: timeSec,
        level: Math.max(1, Math.min(20, Number(body.level) | 0)),
        lords: Math.max(0, Math.min(60, Number(body.lords) | 0)),
        portals: Math.max(0, Math.min(6, Number(body.portals) | 0)),
        minis: Math.max(0, Math.min(5, Number(body.minis) | 0)),
        bosses: Math.max(0, Math.min(1, Number(body.bosses) | 0)),
        extracted: !!body.extracted,
        dmRound: Math.max(0, Math.min(50, Number(body.dmRound) | 0)),
      };
      user.stats.runs++;
      if (entry.win) user.stats.wins++;
      user.stats.kills += entry.kills;
      user.stats.towerKills += entry.towerKills;
      user.stats.lords += entry.lords;
      user.stats.portals += entry.portals;
      user.stats.bosses += entry.minis + entry.bosses;
      user.stats.bestTime = Math.max(user.stats.bestTime || 0, entry.time);
      user.stats.bestDmRound = Math.max(user.stats.bestDmRound || 0, entry.dmRound || 0);
      if (entry.win && entry.time > 0) {
        user.stats.fastestWin = user.stats.fastestWin ? Math.min(user.stats.fastestWin, entry.time) : entry.time;
      }
      user.history.unshift(entry);
      if (user.history.length > 40) user.history.length = 40;
      const unlocked = evalAchievements(user, entry);
      save();
      sendJson(res, 200, { user: publicUser(user), unlocked }, fresh ? { 'Set-Cookie': setCookieHeader(user.id) } : {});
      return true;
    }

    // ---- WebAuthn Passkey registration & sign-in ----
    const validRpOrigin = (origin, rpId) => {
      try {
        const u = new URL(origin);
        if (u.hostname !== rpId) return false;
        return u.protocol === 'https:' || (u.protocol === 'http:' && (rpId === 'localhost' || rpId === '127.0.0.1' || /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(rpId)));
      } catch { return false; }
    };
    const parseHostRpId = (req) => {
      const h = String(req.headers.host || 'localhost').split(':')[0].trim().toLowerCase();
      return /^[a-z0-9.-]+$/.test(h) ? h : 'localhost';
    };

    if (pathname === '/api/auth/passkey/register/options' && method === 'POST') {
      pruneChallenges();
      const { user, fresh } = getOrCreate(req);
      const rpId = parseHostRpId(req);
      const challenge = b64u(crypto.randomBytes(32));
      challenges.set(challenge, { uid: user.id, kind: 'reg', ts: Date.now(), rpId });
      sendJson(res, 200, {
        challenge,
        rp: { name: 'Hero Isle', id: rpId },
        user: { id: b64u(user.id), name: user.name, displayName: user.name },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'preferred' },
        timeout: 60000,
      }, fresh ? { 'Set-Cookie': setCookieHeader(user) } : {});
      return true;
    }

    if (pathname === '/api/auth/passkey/register/verify' && method === 'POST') {
      let body = {}; try { body = await readJsonBody(req); } catch { sendJson(res, 400, { error: 'bad json' }); return true; }
      const { user } = getOrCreate(req);
      let cd;
      try { cd = JSON.parse(unb64u(body.clientDataJSON).toString('utf8')); } catch { sendJson(res, 400, { error: 'invalid clientDataJSON' }); return true; }
      const ch = challenges.get(cd.challenge);
      if (!ch || ch.kind !== 'reg' || ch.uid !== user.id || cd.type !== 'webauthn.create' || Date.now() - ch.ts > 300000) {
        if (ch) challenges.delete(cd.challenge);
        sendJson(res, 400, { error: 'invalid or expired passkey challenge' }); return true;
      }
      if (!validRpOrigin(cd.origin, ch.rpId)) {
        challenges.delete(cd.challenge);
        sendJson(res, 403, { error: 'passkey origin mismatch' }); return true;
      }
      challenges.delete(cd.challenge);
      const credId = String(body.id || '').slice(0, 256);
      const pubKey = String(body.publicKey || '').slice(0, 1024);
      if (!credId || !pubKey) { sendJson(res, 400, { error: 'missing credential id or public key' }); return true; }
      try {
        crypto.createPublicKey({ key: unb64u(pubKey), format: 'der', type: 'spki' });
      } catch {
        sendJson(res, 400, { error: 'invalid SPKI public key' }); return true;
      }
      // Enforce global credential uniqueness across all users
      const owner = Object.values(db.users).find((u) => (u.passkeys || []).some((p) => p.id === credId));
      if (owner && owner.id !== user.id) {
        sendJson(res, 409, { error: 'passkey already registered to another account' }); return true;
      }
      user.passkeys ||= [];
      if (!user.passkeys.some((p) => p.id === credId)) {
        user.passkeys.push({ id: credId, pubKey, createdAt: Date.now() });
      }
      if (user.kind === 'guest') user.kind = 'passkey';
      if (body.name) user.name = cleanStr(body.name, 16) || user.name;
      save();
      sendJson(res, 200, { user: publicUser(user) }, { 'Set-Cookie': setCookieHeader(user) });
      return true;
    }

    if (pathname === '/api/auth/passkey/login/options' && method === 'POST') {
      pruneChallenges();
      const rpId = parseHostRpId(req);
      const challenge = b64u(crypto.randomBytes(32));
      challenges.set(challenge, { uid: null, kind: 'auth', ts: Date.now(), rpId });
      // Use discoverable credentials (empty allowCredentials) to avoid enumerating other users' credential IDs
      sendJson(res, 200, { challenge, rpId, allowCredentials: [], timeout: 60000, userVerification: 'preferred' });
      return true;
    }

    if (pathname === '/api/auth/passkey/login/verify' && method === 'POST') {
      let body = {}; try { body = await readJsonBody(req); } catch { sendJson(res, 400, { error: 'bad json' }); return true; }
      let cd;
      const cdRaw = unb64u(body.clientDataJSON);
      try { cd = JSON.parse(cdRaw.toString('utf8')); } catch { sendJson(res, 400, { error: 'invalid clientDataJSON' }); return true; }
      const ch = challenges.get(cd.challenge);
      if (!ch || ch.kind !== 'auth' || cd.type !== 'webauthn.get' || Date.now() - ch.ts > 300000) {
        if (ch) challenges.delete(cd.challenge);
        sendJson(res, 400, { error: 'invalid or expired passkey challenge' }); return true;
      }
      if (!validRpOrigin(cd.origin, ch.rpId)) {
        challenges.delete(cd.challenge);
        sendJson(res, 403, { error: 'passkey origin mismatch' }); return true;
      }
      challenges.delete(cd.challenge);
      const credId = String(body.id || '');
      const found = Object.values(db.users).find((u) => (u.passkeys || []).some((p) => p.id === credId));
      if (!found) { sendJson(res, 401, { error: 'Passkey not recognized on this server.' }); return true; }
      const pkRec = found.passkeys.find((p) => p.id === credId);
      // Fail closed: require stored SPKI public key, authenticatorData, and valid cryptographic signature
      if (!pkRec?.pubKey || typeof body.authenticatorData !== 'string' || !body.authenticatorData || typeof body.signature !== 'string' || !body.signature) {
        sendJson(res, 401, { error: 'Missing passkey cryptographic assertion.' }); return true;
      }
      try {
        const authData = unb64u(body.authenticatorData);
        if (authData.length < 37) { sendJson(res, 401, { error: 'Invalid authenticatorData length.' }); return true; }
        const wantRpHash = crypto.createHash('sha256').update(ch.rpId).digest();
        if (!crypto.timingSafeEqual(authData.subarray(0, 32), wantRpHash)) {
          sendJson(res, 401, { error: 'Passkey RP ID hash mismatch.' }); return true;
        }
        if ((authData[32] & 0x01) === 0) {
          sendJson(res, 401, { error: 'Passkey User Present flag missing.' }); return true;
        }
        const clientHash = crypto.createHash('sha256').update(cdRaw).digest();
        const signed = Buffer.concat([authData, clientHash]);
        const keyObj = crypto.createPublicKey({ key: unb64u(pkRec.pubKey), format: 'der', type: 'spki' });
        const ok = crypto.verify('sha256', signed, keyObj, unb64u(body.signature));
        if (!ok) { sendJson(res, 401, { error: 'Invalid passkey cryptographic signature.' }); return true; }
      } catch {
        sendJson(res, 401, { error: 'Passkey signature verification failed.' }); return true;
      }
      sendJson(res, 200, { user: publicUser(found) }, { 'Set-Cookie': setCookieHeader(found) });
      return true;
    }

    // ---- Google Sign-In (verifies ID token via Google tokeninfo when GOOGLE_CLIENT_ID is configured) ----
    if (pathname === '/api/auth/google' && method === 'POST') {
      if (!googleClientId) {
        sendJson(res, 501, { error: 'Google Sign-In needs GOOGLE_CLIENT_ID set in pitch/.env on the server.' });
        return true;
      }
      let body = {}; try { body = await readJsonBody(req); } catch { sendJson(res, 400, { error: 'bad json' }); return true; }
      const idToken = String(body.credential || '');
      if (!idToken) { sendJson(res, 400, { error: 'missing credential' }); return true; }
      let info;
      try {
        const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken));
        if (!r.ok) throw new Error('google_reject');
        info = await r.json();
      } catch {
        sendJson(res, 401, { error: 'Could not verify Google token.' }); return true;
      }
      const issOk = info.iss === 'accounts.google.com' || info.iss === 'https://accounts.google.com';
      const verified = info.email_verified === 'true' || info.email_verified === true;
      if (info.aud !== googleClientId || !issOk || !verified || !info.sub) {
        sendJson(res, 401, { error: 'Google token audience, issuer, or verification mismatch.' }); return true;
      }
      let account = Object.values(db.users).find((u) => u.googleSub === info.sub);
      if (!account) {
        // Only upgrade current session in-place if it is a pure guest account with no linked passkey/Google identity
        const { user } = getOrCreate(req);
        account = (user.kind === 'guest' && !user.googleSub && !(user.passkeys?.length)) ? user : mkUser();
        account.googleSub = info.sub;
        account.kind = 'google';
      }
      account.email = String(info.email || '').slice(0, 80);
      account.avatar = String(info.picture || '').slice(0, 240);
      if (info.given_name || info.name) account.name = cleanStr(info.given_name || info.name, 16) || account.name;
      save();
      sendJson(res, 200, { user: publicUser(account) }, { 'Set-Cookie': setCookieHeader(account) });
      return true;
    }

    return false;
  };

  return { handleHttp, flush, ACHIEVEMENTS, clearCookieHeader };
}
