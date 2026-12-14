#!/usr/bin/env node

/**
 * SessionStart hook — spawns daemon if not running, registers the session.
 */

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { sendMessage, readStdin, isDaemonReachable } from './lib/ipc-client.mjs';
import { getPluginDataDir, getPidPath } from './lib/paths.mjs';
import { detectAppType } from './lib/app-type.mjs';
import { extractProjectName } from './lib/presence.mjs';
import { debugLog } from './lib/debug-log.mjs';

/** PID of the daemon named by the lockfile, if that process is still alive. */
function livingDaemonPid() {
  const pidPath = getPidPath();
  if (!existsSync(pidPath)) return null;

  try {
    const pid = parseInt(readFileSync(pidPath, 'utf-8').trim(), 10);
    if (!Number.isInteger(pid)) return null;
    // Check if process is alive (signal 0 doesn't kill, just checks)
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

/**
 * Whether a daemon is up and able to receive messages.
 *
 * Being alive is not the same as being reachable: a daemon whose socket file
 * has gone away accepts nothing, so from a hook's point of view it is down.
 */
async function isDaemonRunning() {
  return livingDaemonPid() !== null && (await isDaemonReachable());
}

/**
 * Stop a daemon that is alive but unreachable, so a fresh one can take over.
 * Leaving it running would mean two clients on one Discord app, with the
 * unreachable one pinning whatever presence it last set.
 */
function retireUnreachableDaemon(log) {
  const pid = livingDaemonPid();
  if (pid === null) return;

  log(`Daemon ${pid} is alive but unreachable, retiring it`);
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // Already gone, or not ours to signal — spawning anyway is the best we can do.
  }
}

function spawnDaemon() {
  const hooksDir = dirname(new URL(import.meta.url).pathname);
  const pluginRoot = process.env.CLAUDE_PLUGIN_ROOT ?? dirname(hooksDir);
  const daemonScript = join(pluginRoot, 'dist', 'daemon', 'index.js');

  if (!existsSync(daemonScript)) {
    console.error(`[discord-status] Daemon not built. Run 'npm run build' in the plugin directory.`);
    return;
  }

  // Ensure data directory exists
  const dataDir = getPluginDataDir();
  mkdirSync(dataDir, { recursive: true });

  const child = spawn(process.execPath, [daemonScript], {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      CLAUDE_DISCORD_STATUS_DATA_DIR: dataDir,
    },
  });

  child.unref();
}

async function main() {
  const log = (msg) => debugLog('session-start', msg);
  const appType = detectAppType();

  log('Hook fired');
  log(`entrypoint=${process.env.CLAUDE_CODE_ENTRYPOINT ?? 'NOT SET'} appType=${appType}`);
  log(`CLAUDE_PLUGIN_ROOT=${process.env.CLAUDE_PLUGIN_ROOT ? 'set' : 'NOT SET'}`);
  log(`CLAUDE_PLUGIN_DATA=${process.env.CLAUDE_PLUGIN_DATA ? 'set' : 'NOT SET'}`);

  const input = await readStdin();

  // Spawn daemon if not running
  if (await isDaemonRunning()) {
    log('Daemon already running');
  } else {
    retireUnreachableDaemon(log);
    log('Daemon not running, spawning...');
    spawnDaemon();
    // Give daemon a moment to start
    await new Promise((resolve) => setTimeout(resolve, 1500));
    log(`Daemon running after spawn: ${await isDaemonRunning()}`);
  }

  const sessionId = input.session_id ?? `unknown-${Date.now()}`;
  const cwd = input.cwd ?? process.cwd();
  const project = extractProjectName(cwd);

  log('Sending register');

  await sendMessage({
    type: 'register',
    sessionId,
    timestamp: Date.now(),
    payload: {
      appType,
      project,
      action: 'Starting session',
      actionCategory: 'idle',
      ownerPid: process.ppid,
    },
  });

  log('Register sent successfully');

  // Output to stdout so Claude Code shows it in system-reminders
  console.log(`Discord Rich Presence: session ${sessionId} registered for project "${project}"`);
}

main().catch((err) => {
  debugLog('session-start', `ERROR: ${err.message}`);
  console.error(`Discord Rich Presence error: ${err.message}`);
});
