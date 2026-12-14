import { connect, createServer, type Server, type Socket } from 'node:net';
import { unlinkSync, existsSync } from 'node:fs';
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
  /** whether this server ever bound the socket, so stop() only cleans up its own */
  private hasBound = false;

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

  /**
   * Start listening for connections.
   *
   * @throws {SocketInUseError} if another daemon already owns the socket.
   * Binding regardless would unlink the live socket and silently hijack it,
   * leaving two daemons pushing different presence to the same Discord app.
   */
  async start(): Promise<void> {
    if (await SocketServer.isSocketLive(this.options.socketPath)) {
      throw new SocketInUseError(this.options.socketPath);
    }

    // Nothing is listening, so any socket file here is stale — clear it.
    if (existsSync(this.options.socketPath)) {
      try {
        unlinkSync(this.options.socketPath);
      } catch {
        // May fail on Windows named pipes — that's ok
      }
    }

    return new Promise((resolve, reject) => {
      this.server = createServer((socket) => {
        this.handleConnection(socket);
      });

      this.server.on('error', (error) => {
        this.options.onError?.(error);
        reject(error);
      });

      this.server.listen(this.options.socketPath, () => {
        this.hasBound = true;
        resolve();
      });
    });
  }

  /** Stop the server and close all connections */
  async stop(): Promise<void> {
    for (const conn of this.connections) {
      conn.destroy();
    }
    this.connections.clear();

    return new Promise((resolve) => {
      if (!this.server) {
        resolve();
        return;
      }

      this.server.close(() => {
        this.removeOwnSocketFile();
        resolve();
      });
    });
  }

  /**
   * Remove the socket file this server bound.
   *
   * Node unlinks the pipe itself inside `server.close()`, and it does so even
   * when a newer daemon has taken the path over — which is why two daemons must
   * never both bind it. `start()` is where that is prevented; this is only a
   * fallback for the case where Node left the file behind.
   */
  private removeOwnSocketFile(): void {
    if (!this.hasBound) return;
    this.hasBound = false;

    try {
      if (existsSync(this.options.socketPath)) {
        unlinkSync(this.options.socketPath);
      }
    } catch {
      // Best effort
    }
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
