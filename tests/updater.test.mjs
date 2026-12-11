// Automated tests for Hero Isle's GitHub auto-updater, solo-run idle gating, and launcher restart flow.
// Run: node --test tests/updater.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { classifyChangedFiles, createAutoUpdater } from '../server/updater.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Hero Isle Test',
      GIT_AUTHOR_EMAIL: 'test@hero-isle.local',
      GIT_COMMITTER_NAME: 'Hero Isle Test',
      GIT_COMMITTER_EMAIL: 'test@hero-isle.local',
    },
  }).trim();
}

function makeGitFixture() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'hero-isle-upd-'));
  const remoteDir = path.join(base, 'remote.git');
  const authorDir = path.join(base, 'author');
  const serverDir = path.join(base, 'server');

  fs.mkdirSync(remoteDir);
  git(remoteDir, ['init', '--bare', '--initial-branch=main']);

  fs.mkdirSync(authorDir);
  git(authorDir, ['init', '--initial-branch=main']);
  git(authorDir, ['remote', 'add', 'origin', remoteDir]);

  fs.mkdirSync(path.join(authorDir, 'client'), { recursive: true });
  fs.mkdirSync(path.join(authorDir, 'server'), { recursive: true });
  fs.writeFileSync(path.join(authorDir, 'client', 'app.js'), 'export const v = 1;\n');
  fs.writeFileSync(path.join(authorDir, 'server', 'serve.mjs'), '// v1\n');
  fs.writeFileSync(path.join(authorDir, 'package.json'), '{"name":"fixture","version":"1.0.0"}\n');
  git(authorDir, ['add', '.']);
  git(authorDir, ['commit', '-m', 'Initial commit']);
  git(authorDir, ['push', '-u', 'origin', 'main']);

  git(base, ['clone', '--branch', 'main', remoteDir, serverDir]);

  const pushChange = (relPath, content, msg) => {
    const full = path.join(authorDir, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
    git(authorDir, ['add', relPath]);
    git(authorDir, ['commit', '-m', msg]);
    git(authorDir, ['push', 'origin', 'main']);
    return git(authorDir, ['rev-parse', 'HEAD']);
  };

  const cleanup = () => {
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
  };

  return { base, remoteDir, authorDir, serverDir, pushChange, cleanup };
}

test('classifyChangedFiles distinguishes static hot-updates, server restarts, and npm installs', () => {
  assert.deepEqual(classifyChangedFiles(['client/fx-world.js', 'public/play.html', 'assets/audio/sfx/boom.mp3']), {
    files: ['client/fx-world.js', 'public/play.html', 'assets/audio/sfx/boom.mp3'],
    needsInstall: false,
    needsRestart: false,
  });

  assert.deepEqual(classifyChangedFiles(['sim\\flow.js', 'client/fx-world.js']), {
    files: ['sim/flow.js', 'client/fx-world.js'],
    needsInstall: false,
    needsRestart: true,
  });

  assert.deepEqual(classifyChangedFiles(['server/serve.mjs']), {
    files: ['server/serve.mjs'],
    needsInstall: false,
    needsRestart: true,
  });

  assert.deepEqual(classifyChangedFiles(['package.json', 'client/fx-home.js']), {
    files: ['package.json', 'client/fx-home.js'],
    needsInstall: true,
    needsRestart: true,
  });
});

test('updater hot-pulls static changes without restart, restarts on server/sim changes, and installs on package.json changes', async () => {
  const fx = makeGitFixture();
  try {
    let installs = 0;
    const restarts = [];
    const updater = createAutoUpdater({
      root: fx.serverDir,
      enabled: true,
      minIntervalMs: 50,
      intervalMs: 60_000,
      initialDelayMs: 0,
      runNpmInstall: async () => { installs++; return 'ok'; },
      onRestart: (info) => { restarts.push(info); },
      log: () => {},
    });

    // Up to date check
    const r0 = await updater.checkNow();
    assert.equal(r0.ok, true);
    assert.equal(r0.updated, false);

    // 1) Static client update -> downloads, no npm install, no restart
    const sha1 = fx.pushChange('client/app.js', 'export const v = 2;\n', 'Client polish');
    const r1 = await updater.checkNow();
    assert.equal(r1.ok, true);
    assert.equal(r1.updated, true);
    assert.equal(r1.restarted, false);
    assert.equal(r1.needsInstall, false);
    assert.equal(r1.needsRestart, false);
    assert.equal(installs, 0);
    assert.equal(restarts.length, 0);
    assert.equal(updater.getStatus().commit, sha1);
    assert.equal(fs.readFileSync(path.join(fx.serverDir, 'client', 'app.js'), 'utf8').replace(/\r\n/g, '\n'), 'export const v = 2;\n');

    // 2) package.json update -> downloads, runs npm install, triggers restart
    const sha2 = fx.pushChange('package.json', '{"name":"fixture","version":"1.1.0"}\n', 'Bump dependency');
    const r2 = await updater.checkNow();
    assert.equal(r2.ok, true);
    assert.equal(r2.updated, true);
    assert.equal(r2.needsInstall, true);
    assert.equal(r2.needsRestart, true);
    assert.equal(r2.restarted, true);
    assert.equal(installs, 1);
    assert.equal(restarts.length, 1);
    assert.equal(restarts[0].to, sha2);

    updater.stop();
  } finally {
    fx.cleanup();
  }
});

test('updater waits while games are active, resumes on notifyIdle, and safely pauses on dirty or diverged trees', async () => {
  const fx = makeGitFixture();
  try {
    let busy = true;
    const updater = createAutoUpdater({
      root: fx.serverDir,
      enabled: true,
      minIntervalMs: 50,
      intervalMs: 60_000,
      initialDelayMs: 0,
      idleDebounceMs: 60,
      getActivity: () => ({ busy, rooms: busy ? 1 : 0, activeMatches: busy ? 1 : 0, soloRuns: 0 }),
      log: () => {},
    });

    const sha1 = fx.pushChange('client/app.js', 'export const v = 2;\n', 'Pushed during raid');

    // Active game -> must skip without pulling
    const rBusy = await updater.checkNow();
    assert.equal(rBusy.skipped, true);
    assert.equal(rBusy.reason, 'games_active');
    assert.notEqual(git(fx.serverDir, ['rev-parse', 'HEAD']), sha1);

    // Game finishes -> notifyIdle automatically pulls after debounce
    busy = false;
    updater.notifyIdle();
    const t0 = Date.now();
    while (updater.getStatus().commit !== sha1 && Date.now() - t0 < 5000) await sleep(50);
    assert.equal(updater.getStatus().commit, sha1);

    // Dirty working tree -> pauses safely without touching local edits
    fs.writeFileSync(path.join(fx.serverDir, 'client', 'app.js'), 'export const v = 999; // local wip\n');
    const sha2 = fx.pushChange('client/app.js', 'export const v = 3;\n', 'Remote edit while dirty');
    const rDirty = await updater.checkNow();
    assert.equal(rDirty.skipped, true);
    assert.equal(rDirty.reason, 'dirty_tree');
    assert.equal(updater.getStatus().autoUpdate.state, 'paused_dirty');
    assert.equal(fs.readFileSync(path.join(fx.serverDir, 'client', 'app.js'), 'utf8'), 'export const v = 999; // local wip\n');

    // Clean working tree -> resumes and pulls sha2
    git(fx.serverDir, ['checkout', '--', 'client/app.js']);
    const rClean = await updater.checkNow();
    assert.equal(rClean.updated, true);
    assert.equal(updater.getStatus().commit, sha2);

    // Local unpushed commit (diverged) -> pauses safely instead of overwriting
    fs.writeFileSync(path.join(fx.serverDir, 'client', 'local.js'), 'export const local = true;\n');
    git(fx.serverDir, ['add', 'client/local.js']);
    git(fx.serverDir, ['commit', '-m', 'Unpushed local work']);
    fx.pushChange('client/app.js', 'export const v = 4;\n', 'Diverged remote commit');
    const rDiv = await updater.checkNow();
    assert.equal(rDiv.skipped, true);
    assert.equal(rDiv.reason, 'diverged');
    assert.equal(updater.getStatus().autoUpdate.state, 'paused_diverged');

    updater.stop();
  } finally {
    fx.cleanup();
  }
});

test('end-to-end launcher + serve.mjs gates on solo runs and rooms, hot-updates static files, and auto-restarts on server changes', async () => {
  const fx = makeGitFixture();
  const PORT = 19200 + Math.floor(Math.random() * 500);
  const base = `http://127.0.0.1:${PORT}`;
  const launcherPath = fileURLToPath(new URL('../server/launcher.mjs', import.meta.url));
  let proc;

  const waitForJson = async (url, pred, timeoutMs = 15_000) => {
    const t0 = Date.now();
    let last = null;
    while (Date.now() - t0 < timeoutMs) {
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (r.ok) {
          last = await r.json();
          if (pred(last)) return last;
        }
      } catch {}
      await sleep(120);
    }
    throw new Error(`Timed out waiting for ${url}; last=${JSON.stringify(last)}`);
  };

  try {
    proc = spawn(process.execPath, [launcherPath], {
      env: {
        ...process.env,
        PORT: String(PORT),
        HOST: '127.0.0.1',
        HERO_ISLE_DATA_DIR: path.join(fx.base, 'data'),
        AUTO_UPDATE: '1',
        AUTO_UPDATE_ROOT: fx.serverDir,
        AUTO_UPDATE_MIN_INTERVAL_MS: '150',
        AUTO_UPDATE_INTERVAL_MS: '350',
        AUTO_UPDATE_INITIAL_DELAY_MS: '150',
        AUTO_UPDATE_IDLE_DEBOUNCE_MS: '100',
        GUEST_GRACE_MS: '250',
        HOST_GRACE_MS: '200',
        HEARTBEAT_MS: '10000',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });

    const v0 = await waitForJson(`${base}/api/version`, (d) => Boolean(d.commit));
    const initialStartedAt = v0.startedAt;

    // 1) Active Solo run blocks update until solo heartbeat clears
    const hbOn = await fetch(`${base}/api/solo-heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'solo_test_1', active: true }),
    });
    assert.equal(hbOn.status, 200);

    const staticSha = fx.pushChange('client/app.js', 'export const v = 2;\n', 'Static skin tweak');
    await sleep(900);
    const vStillOld = await (await fetch(`${base}/api/version`)).json();
    assert.equal(vStillOld.commit, v0.commit, 'must NOT update while solo run is active');
    assert.equal(vStillOld.autoUpdate.activeSoloRuns, 1);

    // End solo run -> hot-updates WITHOUT restarting server
    const hbOff = await fetch(`${base}/api/solo-heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'solo_test_1', active: false }),
    });
    assert.equal(hbOff.status, 200);

    const vStatic = await waitForJson(`${base}/api/version`, (d) => d.commit === staticSha);
    assert.equal(vStatic.startedAt, initialStartedAt, 'static-only update must NOT restart the server');

    // 2) Active multiplayer room blocks server/sim update until room closes, then launcher auto-restarts serve.mjs
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?create=1&name=Host&token=tok1`);
    const hello = await new Promise((res, rej) => {
      ws.once('error', rej);
      ws.once('message', (d) => res(JSON.parse(d.toString())));
    });
    assert.equal(hello.t, 'hello');

    const serverSha = fx.pushChange('server/serve.mjs', '// v2 server change\n', 'Server tick tweak');
    await sleep(900);
    const vBlocked = await (await fetch(`${base}/api/version`)).json();
    assert.equal(vBlocked.commit, staticSha, 'must NOT pull or restart while a room is open');
    assert.equal(vBlocked.autoUpdate.activeRooms, 1);

    // Leave room -> after short guest grace, room closes -> updater pulls & launcher restarts server on same port!
    ws.close();
    const vRestarted = await waitForJson(
      `${base}/api/version`,
      (d) => d.commit === serverSha && d.startedAt !== initialStartedAt,
      20_000,
    );
    assert.equal(vRestarted.commit, serverSha);
    assert.notEqual(vRestarted.startedAt, initialStartedAt, 'server/sim change must trigger a full server restart');
    assert.equal(vRestarted.autoUpdate.activeRooms, 0);

    const ping = await fetch(`${base}/__ping`);
    assert.equal(await ping.text(), 'ok');
  } finally {
    if (proc?.connected) {
      const closed = new Promise((resolve) => proc.once('exit', resolve));
      proc.disconnect();
      await closed;
    }
    fx.cleanup();
  }
});
