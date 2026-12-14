import { connect, createServer, type Server, type Socket } from 'node:net';
import { unlinkSync, existsSync, lstatSync } from 'node:fs';
import { platform } from 'node:os';
import type { HookMessage } from '../shared/types.js';

/** How long to wait for a probe connection before calling the socket dead */
const PROBE_TIMEOUT_MS = 500;

/** Thrown by start() when another daemon already owns the socket */
export class SocketInUseError extends Error {
  constructor(socketPath: string) {
    super(`Another daemon is already listening on ${socketPath}`);
    this.name = 'SocketInUseError';
  }
}

export interface SocketServerOptions {
  socketPath: string;
  onMessage: (message: HookMessage) => void;
  onError?: (error: Error) => void;
}

/**
 * NDJSON server over Unix domain socket (or named pipe on Windows).
 * Receives messages from hook scripts and forwards them to the StateManager.
 */
export class SocketServer {
  private server: Server | null = null;
  private connections = new Set<Socket>();
  private options: SocketServerOptions;

  constructor(options: SocketServerOptions) {
    this.options = options;
  }

  /**
   * Check whether something is already listening on the socket.
   *
   * A Unix socket file left behind by a crashed daemon looks identical to a
   * live one on disk, so liveness has to be probed by connecting to it.
   */
  static async isSocketLive(socketPath: string): Promise<boolean> {
    if (platform() !== 'win32' && !existsSync(socketPath)) return false;

    return new Promise((resolve) => {
      const probe = connect(socketPath);
      let settled = false;
      const settle = (live: boolean): void => {
        if (settled) return;
        settled = true;
        probe.destroy();
        resolve(live);
      };

      probe.once('connect', () => settle(true));
      probe.once('error', () => settle(false));
      probe.setTimeout(PROBE_TIMEOUT_MS, () => settle(false));
    });
  }

  /** Bind first. Checking for a listener before binding leaves a race where
   * another daemon can acquire the path between the probe and unlink. */
  async start(): Promise<void> {
    const path = this.options.socketPath;
    const server = createServer((socket) => this.handleConnection(socket));
    const bind = (): Promise<void> => new Promise((resolve, reject) => {
      const onError = (error: Error): void => {
        server.off('listening', onListening);
        reject(error);
      };
      const onListening = (): void => {
        server.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(path);
    });

    try {
      await bind();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
      if (platform() === 'win32' || !(await this.removeStaleSocket(path))) {
        throw new SocketInUseError(path);
      }
      try {
        await bind();
      } catch (retryError) {
        if ((retryError as NodeJS.ErrnoException).code === 'EADDRINUSE') {
          throw new SocketInUseError(path);
        }
        throw retryError;
      }
    }
    this.server = server;
    server.on('error', (error) => this.options.onError?.(error));
  }

  /** Only a refused connection to the same Unix socket permits cleanup.
   * Timeouts, permission errors and non-socket files must be left alone. */
  private async removeStaleSocket(path: string): Promise<boolean> {
    const before = lstatSync(path, { throwIfNoEntry: false });
    if (!before?.isSocket()) return false;
    const refused = await new Promise<boolean>((resolve) => {
      const probe = connect(path);
      const finish = (stale: boolean): void => {
        probe.destroy();
        resolve(stale);
      };
      probe.once('connect', () => finish(false));
      probe.once('error', (err: NodeJS.ErrnoException) => finish(err.code === 'ECONNREFUSED'));
      probe.setTimeout(PROBE_TIMEOUT_MS, () => finish(false));
    });
    if (!refused) return false;
    const current = lstatSync(path, { throwIfNoEntry: false });
    if (!current?.isSocket() || current.dev !== before.dev || current.ino !== before.ino) return false;
    unlinkSync(path);
    return true;
  }

  async stop(): Promise<void> {
    for (const conn of this.connections) conn.destroy();
    this.connections.clear();
    const server = this.server;
    if (!server) return;
    this.server = null;
    // Node unlinks the bound Unix socket during close. An additional unlink
    // could destroy a replacement that has already acquired the name.
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private handleConnection(socket: Socket): void {
    this.connections.add(socket);

    let buffer = '';

    socket.on('data', (chunk) => {
      buffer += chunk.toString();

      // Process complete NDJSON lines
      const lines = buffer.split('\n');
      // Keep the last incomplete line in the buffer
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        try {
          const message: unknown = JSON.parse(trimmed);
          if (isValidHookMessage(message)) {
            this.options.onMessage(message);
          }
        } catch {
          // Skip malformed JSON lines
        }
      }
    });

    socket.on('close', () => {
      this.connections.delete(socket);
    });

    socket.on('error', () => {
      this.connections.delete(socket);
    });
  }
}

/** Type guard for HookMessage */
function isValidHookMessage(value: unknown): value is HookMessage {
  if (typeof value !== 'object' || value === null) return false;

  const obj = value as Record<string, unknown>;
  return (
    typeof obj['type'] === 'string' &&
    ['register', 'update', 'deregister'].includes(obj['type'] as string) &&
    typeof obj['sessionId'] === 'string' &&
    typeof obj['timestamp'] === 'number' &&
    typeof obj['payload'] === 'object' &&
    obj['payload'] !== null
  );
}
