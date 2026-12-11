// Automatic GitHub updater for Hero Isle.
// Checks the configured git remote on a steady interval ONLY when no games are active,
// fast-forward pulls updates safely (never touching dirty local dev trees), runs npm install
// only when dependencies change, and restarts the server only when server/sim/package files change.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const execFileAsync = promisify(execFile);

export const RESTART_EXIT_CODE = 75;
export const DEFAULT_CHECK_INTERVAL_MS = 60_000;
const MIN_INTERVAL_MS = 10_000;
const IDLE_DEBOUNCE_MS = 3_000;
const GIT_TIMEOUT_MS = 25_000;
const NPM_TIMEOUT_MS = 180_000;

export function classifyChangedFiles(files) {
  const list = (files || []).map((f) => String(f || '').replace(/\\/g, '/').trim()).filter(Boolean);
  const needsInstall = list.some((f) => f === 'package.json' || f === 'package-lock.json');
  const needsRestart = needsInstall || list.some((f) => f.startsWith('server/') || f.startsWith('sim/'));
  return { files: list, needsInstall, needsRestart };
}

async function defaultRunGit(cwd, args, timeoutMs = GIT_TIMEOUT_MS) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
  return String(stdout || '').trim();
}

async function defaultRunNpmInstall(cwd, timeoutMs = NPM_TIMEOUT_MS) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? (process.env.ComSpec || 'cmd.exe') : 'npm';
  const args = isWin
    ? ['/d', '/s', '/c', 'npm install --no-audit --no-fund']
    : ['install', '--no-audit', '--no-fund'];
  const { stdout } = await execFileAsync(cmd, args, {
    cwd,
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env },
  });
  return String(stdout || '').trim();
}

export function createAutoUpdater({
  root,
  enabled = true,
  intervalMs = DEFAULT_CHECK_INTERVAL_MS,
  initialDelayMs = 10_000,
  idleDebounceMs = IDLE_DEBOUNCE_MS,
  minIntervalMs = MIN_INTERVAL_MS,
  remote = process.env.AUTO_UPDATE_REMOTE || 'origin',
  branch = process.env.AUTO_UPDATE_BRANCH || '',
  getActivity = () => ({ busy: false, rooms: 0, activeMatches: 0, soloRuns: 0 }),
  onRestart = () => {},
  onUpdated = () => {},
  runGit = defaultRunGit,
  runNpmInstall = defaultRunNpmInstall,
  log = (msg) => console.log(`[updater] ${msg}`),
} = {}) {
  const effectiveIntervalMs = Math.max(minIntervalMs, Number(intervalMs) || DEFAULT_CHECK_INTERVAL_MS);
  const startedAt = new Date().toISOString();

  const state = {
    enabled: Boolean(enabled),
    status: enabled ? 'starting' : 'disabled',
    remote,
    branch: branch || null,
    commit: null,
    shortSha: null,
    subject: null,
    startedAt,
    updatedAt: startedAt,
    lastCheckAt: null,
    lastUpdateAt: null,
    lastError: null,
    lastChangedFiles: 0,
    restarting: false,
  };

  let timer = null;
  let initialTimer = null;
  let idleTimer = null;
  let stopped = false;
  let checking = false;
  let applying = false;
  let deferredWhileBusy = false;
  let pendingRestartInfo = null;
  let lastLoggedPause = '';

  const logOnce = (key, msg) => {
    if (lastLoggedPause === key) return;
    lastLoggedPause = key;
    log(msg);
  };
  const clearLoggedPause = () => { lastLoggedPause = ''; };

  async function refreshGitMeta() {
    try {
      const sha = await runGit(root, ['rev-parse', 'HEAD']);
      const shortSha = sha.slice(0, 7);
      const subject = await runGit(root, ['log', '-1', '--pretty=%s']).catch(() => '');
      let activeBranch = branch;
      if (!activeBranch) {
        const b = await runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '');
        if (b && b !== 'HEAD') activeBranch = b;
      }
      state.commit = sha;
      state.shortSha = shortSha;
      state.subject = subject;
      if (activeBranch) state.branch = activeBranch;
      return true;
    } catch {
      return false;
    }
  }

  async function isCleanWorkingTree() {
    const out = await runGit(root, ['status', '--porcelain']);
    return out.length === 0;
  }

  async function hasRemote(name) {
    try {
      await runGit(root, ['remote', 'get-url', name]);
      return true;
    } catch {
      return false;
    }
  }

  async function checkNow({ force = false } = {}) {
    if (stopped || !state.enabled || checking || state.restarting) {
      return { ok: false, skipped: true, reason: 'already_busy_or_stopped' };
    }

    const act = getActivity();
    if (act.busy && !force) {
      deferredWhileBusy = true;
      state.status = pendingRestartInfo ? 'restart_pending' : 'waiting_for_idle';
      return { ok: true, skipped: true, reason: 'games_active' };
    }

    if (pendingRestartInfo) {
      const info = pendingRestartInfo;
      pendingRestartInfo = null;
      deferredWhileBusy = false;
      applying = true;
      state.restarting = true;
      state.status = 'restarting';
      log(`Now idle — restarting server to activate ${info.shortSha}…`);
      await Promise.resolve(onRestart(info));
      return { ok: true, updated: true, restarted: true, ...info };
    }

    checking = true;
    state.lastCheckAt = new Date().toISOString();
    try {
      if (!fs.existsSync(path.join(root, '.git'))) {
        state.status = 'no_git_repo';
        logOnce('no_git_repo', 'Auto-update inactive: this folder is not a git checkout.');
        return { ok: false, skipped: true, reason: 'no_git_repo' };
      }

      if (!state.commit) await refreshGitMeta();
      if (!state.branch) {
        state.status = 'detached_head';
        logOnce('detached_head', 'Paused: git HEAD is detached — set AUTO_UPDATE_BRANCH or check out a branch.');
        return { ok: false, skipped: true, reason: 'detached_head' };
      }

      if (!(await hasRemote(state.remote))) {
        state.status = 'no_remote';
        logOnce('no_remote', `Paused: git remote "${state.remote}" is not configured.`);
        return { ok: false, skipped: true, reason: 'no_remote' };
      }

      if (!(await isCleanWorkingTree())) {
        state.status = 'paused_dirty';
        logOnce('paused_dirty', 'Paused: local uncommitted changes detected — will auto-resume once the folder is clean.');
        return { ok: true, skipped: true, reason: 'dirty_tree' };
      }

      state.status = 'checking';
      await runGit(root, ['fetch', state.remote, state.branch, '--quiet']);

      // Re-check activity after network fetch in case a player started a room while fetching
      if (getActivity().busy && !force) {
        deferredWhileBusy = true;
        state.status = 'waiting_for_idle';
        return { ok: true, skipped: true, reason: 'became_busy_during_fetch' };
      }

      const localSha = await runGit(root, ['rev-parse', 'HEAD']);
      const remoteRef = `${state.remote}/${state.branch}`;
      const remoteSha = await runGit(root, ['rev-parse', remoteRef]);

      state.commit = localSha;
      state.shortSha = localSha.slice(0, 7);
      state.lastError = null;
      deferredWhileBusy = false;

      if (localSha === remoteSha) {
        clearLoggedPause();
        state.status = 'up_to_date';
        return { ok: true, updated: false, commit: localSha };
      }

      // Only fast-forward cleanly — never overwrite unpushed local commits or create merge conflicts
      let canFastForward = false;
      try {
        await runGit(root, ['merge-base', '--is-ancestor', localSha, remoteSha]);
        canFastForward = true;
      } catch {
        canFastForward = false;
      }
      if (!canFastForward) {
        state.status = 'paused_diverged';
        logOnce('paused_diverged', `Paused: local branch "${state.branch}" has unpushed or diverged commits vs ${remoteRef}.`);
        return { ok: true, skipped: true, reason: 'diverged' };
      }

      // Inspect changed files so we only run npm install / restart when actually needed
      const diffOut = await runGit(root, ['diff', '--name-only', `${localSha}..${remoteSha}`]);
      const diffFiles = diffOut ? diffOut.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
      const plan = classifyChangedFiles(diffFiles);

      // Final dirty + activity check right before touching disk
      if (!(await isCleanWorkingTree())) {
        state.status = 'paused_dirty';
        logOnce('paused_dirty', 'Paused: local uncommitted changes detected before applying update.');
        return { ok: true, skipped: true, reason: 'dirty_tree' };
      }
      if (getActivity().busy && !force) {
        deferredWhileBusy = true;
        state.status = 'waiting_for_idle';
        return { ok: true, skipped: true, reason: 'became_busy_before_pull' };
      }

      clearLoggedPause();
      applying = true;
      state.status = 'updating';
      log(`Update found on ${remoteRef} (${localSha.slice(0, 7)} → ${remoteSha.slice(0, 7)}, ${plan.files.length} file${plan.files.length === 1 ? '' : 's'}) — downloading…`);

      await runGit(root, ['pull', '--ff-only', state.remote, state.branch]);

      if (plan.needsInstall) {
        state.status = 'installing';
        log('Package dependencies changed — running npm install…');
        await runNpmInstall(root);
      }

      await refreshGitMeta();
      const nowIso = new Date().toISOString();
      state.updatedAt = nowIso;
      state.lastUpdateAt = nowIso;
      state.lastChangedFiles = plan.files.length;
      state.lastError = null;

      const info = {
        from: localSha,
        to: state.commit,
        shortSha: state.shortSha,
        subject: state.subject,
        files: plan.files,
        needsInstall: plan.needsInstall,
        needsRestart: plan.needsRestart,
      };
      onUpdated(info);

      if (plan.needsRestart) {
        if (getActivity().busy && !force) {
          // Extremely unlikely because applying=true blocks new rooms, but stay safe
          deferredWhileBusy = true;
          pendingRestartInfo = info;
          state.status = 'restart_pending';
          log('Update installed; holding restart until active game finishes.');
          return { ok: true, updated: true, restarted: false, ...info };
        }
        state.restarting = true;
        state.status = 'restarting';
        log(`Installed ${state.shortSha} ("${state.subject || 'update'}") — restarting server to activate server/sim changes…`);
        await Promise.resolve(onRestart(info));
        return { ok: true, updated: true, restarted: true, ...info };
      }

      state.status = 'up_to_date';
      log(`Hot-updated to ${state.shortSha} ("${state.subject || 'update'}") — static/client files live immediately, no restart needed.`);
      return { ok: true, updated: true, restarted: false, ...info };
    } catch (err) {
      const msg = String(err?.stderr || err?.message || err || 'Unknown updater error').trim().split(/\r?\n/)[0].slice(0, 240);
      state.lastError = msg;
      state.status = 'error';
      logOnce(`err:${msg}`, `Update check failed (will retry automatically): ${msg}`);
      return { ok: false, error: msg };
    } finally {
      if (!state.restarting) applying = false;
      checking = false;
    }
  }

  function notifyIdle() {
    if (stopped || !state.enabled || checking || state.restarting) return;
    if (getActivity().busy) return;
    const lastMs = state.lastCheckAt ? Date.parse(state.lastCheckAt) : 0;
    const overdue = !lastMs || (Date.now() - lastMs) >= effectiveIntervalMs;
    if (!deferredWhileBusy && !overdue) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      checkNow();
    }, idleDebounceMs);
    idleTimer.unref?.();
  }

  function start() {
    if (stopped) return;
    // Always load initial git SHA/branch for /api/version even when auto-update is disabled
    refreshGitMeta().then(() => {
      if (!state.enabled) return;
      log(`Watching ${state.remote}/${state.branch || 'main'} every ${Math.round(effectiveIntervalMs / 1000)}s while idle (current: ${state.shortSha || 'unknown'}).`);
    });
    if (!state.enabled) return;
    if (initialDelayMs > 0) {
      initialTimer = setTimeout(() => {
        initialTimer = null;
        checkNow();
      }, initialDelayMs);
      initialTimer.unref?.();
    }
    timer = setInterval(() => { checkNow(); }, effectiveIntervalMs);
    timer.unref?.();
  }

  function stop() {
    stopped = true;
    if (timer) { clearInterval(timer); timer = null; }
    if (initialTimer) { clearTimeout(initialTimer); initialTimer = null; }
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  }

  function getStatus() {
    const act = getActivity();
    return {
      commit: state.commit,
      shortSha: state.shortSha,
      subject: state.subject,
      branch: state.branch,
      startedAt: state.startedAt,
      updatedAt: state.updatedAt,
      autoUpdate: {
        enabled: state.enabled,
        state: state.status,
        intervalMs: effectiveIntervalMs,
        lastCheckAt: state.lastCheckAt,
        lastUpdateAt: state.lastUpdateAt,
        lastChangedFiles: state.lastChangedFiles,
        lastError: state.lastError,
        busy: Boolean(act.busy),
        activeRooms: Number(act.rooms) || 0,
        activeSoloRuns: Number(act.soloRuns) || 0,
      },
    };
  }

  return {
    start,
    stop,
    checkNow,
    notifyIdle,
    refreshGitMeta,
    isApplying: () => applying || state.restarting,
    getStatus,
  };
}
