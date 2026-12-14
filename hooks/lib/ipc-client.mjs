/**
 * Shared IPC client for hook scripts.
 * Connects to the daemon's Unix socket and sends NDJSON messages.
 */

import { connect } from 'node:net';
import { getSocketPath } from './paths.mjs';

const CONNECT_TIMEOUT_MS = 2000;

/**
 * Check whether a daemon is actually listening on the socket.
 *
 * The PID file is not enough on its own: Node unlinks the socket file inside
 * `server.close()`, so a daemon can outlive its own socket and then sit there
 * holding stale presence while every hook quietly fails to reach it.
 *
 * @returns {Promise<boolean>}
 */
export function isDaemonReachable() {
  return new Promise((resolve) => {
    const socket = connect(getSocketPath());
    let settled = false;
    const settle = (reachable) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(reachable);
    };

    socket.setTimeout(CONNECT_TIMEOUT_MS);
    socket.once('connect', () => settle(true));
    socket.once('timeout', () => settle(false));
    socket.once('error', () => settle(false));
  });
}

/**
 * Send a message to the daemon. Fails silently if daemon isn't running.
 * @param {object} message - The HookMessage to send
 * @returns {Promise<void>}
 */
export function sendMessage(message) {
  return new Promise((resolve) => {
    const socketPath = getSocketPath();
    const payload = JSON.stringify(message) + '\n';

    const socket = connect(socketPath, () => {
      socket.write(payload, () => {
        socket.end();
        resolve();
      });
    });

    socket.setTimeout(CONNECT_TIMEOUT_MS);

    socket.on('timeout', () => {
      socket.destroy();
      resolve(); // Fail silently
    });

    socket.on('error', () => {
      resolve(); // Fail silently — daemon may not be running
    });
  });
}

/**
 * Read JSON from stdin (hook input from Claude Code).
 * @returns {Promise<object>}
 */
export function readStdin() {
  return new Promise((resolve, reject) => {
    let data = '';

    process.stdin.setEncoding('utf-8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => {
      try {
        resolve(JSON.parse(data));
      } catch {
        resolve({});
      }
    });
    process.stdin.on('error', reject);

    // If no stdin after 1s, resolve with empty object
    setTimeout(() => {
      if (!data) resolve({});
    }, 1000);
  });
}
