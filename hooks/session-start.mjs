#!/usr/bin/env node

/**
 * SessionStart hook — spawns daemon if not running, registers the session.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { sendMessage, readStdin, isDaemonReachable } from './lib/ipc-client.mjs';
import { getPluginDataDir } from './lib/paths.mjs';
import { detectAppType } from './lib/app-type.mjs';
import { extractProjectName } from './lib/presence.mjs';
import { debugLog } from './lib/debug-log.mjs';

// A PID may have been recycled. Probe the socket and let the daemon arbitrate
// ownership. A hook must never signal a process identified by a PID file.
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
  if (await isDaemonReachable()) {
    log('Daemon already running');
  } else {
    log('Daemon not running, spawning...');
    spawnDaemon();
    // Give daemon a moment to start
    await new Promise((resolve) => setTimeout(resolve, 1500));
    log(`Daemon running after spawn: ${await isDaemonReachable()}`);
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
