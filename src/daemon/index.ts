import { writeFileSync, unlinkSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DiscordClient } from './discord-client.js';
import { SocketServer, SocketInUseError } from './socket-server.js';
import { StateManager } from './state-manager.js';
import { loadConfig, validateConfig } from './config.js';
import { ConfigWatcher } from './config-watcher.js';
import {
  getSocketPath,
  getPidPath,
  getConfigPath,
  DAEMON_IDLE_TIMEOUT_MS,
} from '../shared/constants.js';

/** The main daemon process that bridges Claude hooks → Discord Rich Presence */
async function main(): Promise<void> {
  const config = loadConfig();
  const { valid, errors } = validateConfig(config);

  if (!valid) {
    console.error('Configuration errors:');
    for (const error of errors) {
      console.error(`  - ${error}`);
    }
    process.exit(1);
  }

  const pidPath = getPidPath();
  const socketPath = getSocketPath();
  mkdirSync(dirname(pidPath), { recursive: true });
  mkdirSync(dirname(socketPath), { recursive: true });

  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let pruneInterval: ReturnType<typeof setInterval> | null = null;

  // Set up Discord client
  const discord = new DiscordClient({
    appId: config.discordAppId,
    onReady: () => {
      console.log('[daemon] Connected to Discord');
    },
    onDisconnected: () => {
      console.log('[daemon] Disconnected from Discord');
    },
    onError: (error) => {
      console.error(`[daemon] Discord error: ${error.message}`);
    },
  });

  // Set up state manager
  const stateManager = new StateManager(config, async (activity) => {
    if (activity) {
      await discord.setActivity(activity);
    } else {
      await discord.clearActivity();
    }
  });

  // Apply config.json edits without a restart
  const configWatcher = new ConfigWatcher({
    configPath: getConfigPath(),
    initial: config,
    onChange: (next) => {
      console.log('[daemon] Reloaded config.json');
      stateManager.updateConfig(next);
    },
    onWarning: (message) => {
      console.warn(`[daemon] ${message}`);
    },
  });

  // Set up socket server
  const socketServer = new SocketServer({
    socketPath,
    onMessage: (message) => {
      stateManager.handleMessage(message);
      resetIdleTimer();
    },
    onError: (error) => {
      console.error(`[daemon] Socket error: ${error.message}`);
    },
  });

  function resetIdleTimer(): void {
    if (idleTimer) {
      clearTimeout(idleTimer);
    }

    idleTimer = setTimeout(async () => {
      if (!stateManager.hasActiveSessions()) {
        console.log('[daemon] No active sessions, shutting down');
        await shutdown();
      }
    }, DAEMON_IDLE_TIMEOUT_MS);
  }

  async function shutdown(): Promise<void> {
    console.log('[daemon] Shutting down...');

    if (idleTimer) clearTimeout(idleTimer);
    if (pruneInterval) clearInterval(pruneInterval);

    configWatcher.stop();
    stateManager.destroy();
    await discord.clearActivity();
    await socketServer.stop();
    await discord.disconnect();

    removeOwnPidFile();

    process.exit(0);
  }

  /** Remove the PID file, but only while it still names this process. */
  function removeOwnPidFile(): void {
    try {
      if (readFileSync(pidPath, 'utf-8').trim() !== String(process.pid)) return;
      unlinkSync(pidPath);
    } catch {
      // Best effort
    }
  }

  // Handle graceful shutdown
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());

  // Start everything
  try {
    await socketServer.start();
    console.log(`[daemon] Socket server listening on ${socketPath}`);
  } catch (error) {
    if (error instanceof SocketInUseError) {
      // Another daemon already owns this socket.
      // It owns the socket and the PID file; leave both alone and step aside.
      console.log('[daemon] Another daemon won the socket, exiting');
      process.exit(0);
    }

    const err = error instanceof Error ? error : new Error(String(error));
    console.error(`[daemon] Failed to start socket server: ${err.message}`);
    process.exit(1);
  }

  // Claim the lockfile only now that the socket is ours. Writing it earlier let
  // a daemon that went on to lose the race overwrite the winner's PID.
  writeFileSync(pidPath, String(process.pid), 'utf-8');

  await discord.connect();

  configWatcher.start();

  // Prune dead/idle sessions every 10 seconds
  // Dead PID check catches sessions where Claude Code exited without firing SessionEnd
  pruneInterval = setInterval(() => {
    // If our socket disappeared and a replacement acquired it, retire
    // ourselves. Closing the old Unix listener would unlink its successor.
    try {
      const owner = readFileSync(pidPath, 'utf-8').trim();
      if (/^[1-9]\d*$/.test(owner) && owner !== String(process.pid)) process.exit(0);
    } catch {
      // A missing PID file alone does not establish a new owner.
    }
    stateManager.pruneDeadSessions();
    stateManager.pruneIdleSessions();
  }, 10_000);

  // Start idle timer
  resetIdleTimer();

  console.log('[daemon] Ready');
}

main().catch((error) => {
  console.error('[daemon] Fatal error:', error);
  process.exit(1);
});
