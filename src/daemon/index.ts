import { writeFileSync, unlinkSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DiscordClient } from './discord-client.js';
import { SocketServer, SocketInUseError } from './socket-server.js';
import { StateManager } from './state-manager.js';
import { loadConfig, validateConfig } from './config.js';
import { getSocketPath, getPidPath, DAEMON_IDLE_TIMEOUT_MS } from '../shared/constants.js';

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

  // Two SessionStart hooks firing at once used to race into two daemons, both
  // driving the same Discord app. Bail out if one is already up: the socket is
  // the authority, since the PID file can name a process that has been recycled.
  if (await SocketServer.isSocketLive(socketPath)) {
    console.log('[daemon] Another daemon is already running, exiting');
    process.exit(0);
  }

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
      // Lost the race to another daemon between the check above and binding.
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

  // Prune dead/idle sessions every 10 seconds
  // Dead PID check catches sessions where Claude Code exited without firing SessionEnd
  pruneInterval = setInterval(() => {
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
