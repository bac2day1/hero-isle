// Cross-platform supervisor for Hero Isle's dedicated server.
// Keeps server/serve.mjs attached to this terminal and automatically restarts it
// whenever the built-in GitHub auto-updater exits with RESTART_EXIT_CODE (75).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESTART_EXIT_CODE } from './updater.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serveScript = path.join(__dirname, 'serve.mjs');
const RESTART_DELAY_MS = 300;
const MAX_RAPID_FAILURES = 3;
const RAPID_WINDOW_MS = 5_000;

let child = null;
let shuttingDown = false;
let rapidFailures = 0;
let restartCount = 0;

function launch(restarted = false) {
  if (shuttingDown) return;
  const startedAt = Date.now();
  child = spawn(process.execPath, [serveScript, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: {
      ...process.env,
      HERO_ISLE_SUPERVISED: '1',
      HERO_ISLE_RESTARTED: restarted ? '1' : '0',
    },
  });

  child.on('exit', (code, signal) => {
    child = null;
    if (shuttingDown) {
      process.exit(0);
      return;
    }
    if (code === RESTART_EXIT_CODE) {
      restartCount++;
      rapidFailures = 0;
      console.log(`\n  ↻  Hero Isle updated — restarting server (#${restartCount})…\n`);
      setTimeout(() => launch(true), RESTART_DELAY_MS);
      return;
    }
    // Unexpected exit right after an auto-restart: guard against crash loops
    if (restarted && code && code !== 0 && Date.now() - startedAt < RAPID_WINDOW_MS) {
      rapidFailures++;
      if (rapidFailures >= MAX_RAPID_FAILURES) {
        console.error(`[launcher] Server exited immediately ${rapidFailures} times after update (code ${code}). Stopping restart loop.`);
        process.exit(code);
        return;
      }
    }
    process.exit(code ?? (signal ? 1 : 0));
  });

  child.on('error', (err) => {
    console.error(`[launcher] Failed to start server: ${err.message}`);
    process.exit(1);
  });
}

function forwardSignal(sig) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (child) {
    try { child.kill(sig); } catch {}
    // Force exit if child hangs on shutdown
    setTimeout(() => process.exit(0), 4000).unref();
  } else {
    process.exit(0);
  }
}

process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));
// An embedding parent (including the LAN integration test) owns the whole server lifetime.
if (process.connected) process.once('disconnect', () => forwardSignal('SIGTERM'));

launch(false);
