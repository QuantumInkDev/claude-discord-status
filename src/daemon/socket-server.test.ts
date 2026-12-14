import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SocketServer, SocketInUseError } from './socket-server.js';
import type { HookMessage } from '../shared/types.js';

let dir: string;
let socketPath: string;
let servers: SocketServer[];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'discord-status-socket-'));
  socketPath = join(dir, 'test.sock');
  servers = [];
});

afterEach(async () => {
  for (const server of servers) await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

function makeServer(onMessage: (m: HookMessage) => void = () => {}): SocketServer {
  const server = new SocketServer({ socketPath, onMessage });
  servers.push(server);
  return server;
}

describe('SocketServer single-instance guard', () => {
  it('reports a socket with no server as not live', async () => {
    expect(await SocketServer.isSocketLive(socketPath)).toBe(false);
  });

  it('reports a listening socket as live', async () => {
    await makeServer().start();
    expect(await SocketServer.isSocketLive(socketPath)).toBe(true);
  });

  it('refuses to bind over a live socket instead of hijacking it', async () => {
    const received: HookMessage[] = [];
    await makeServer((m) => received.push(m)).start();

    await expect(makeServer().start()).rejects.toBeInstanceOf(SocketInUseError);

    // The first server must still own the socket and still be receiving.
    expect(await SocketServer.isSocketLive(socketPath)).toBe(true);
  });

  it('lets just one of three simultaneous listeners take the socket', async () => {
    const results = await Promise.allSettled([makeServer().start(), makeServer().start(), makeServer().start()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toBeInstanceOf(SocketInUseError);
    }
    expect(await SocketServer.isSocketLive(socketPath)).toBe(true);
  });

  it('does not remove a regular file at the socket path', async () => {
    writeFileSync(socketPath, 'keep');
    await expect(makeServer().start()).rejects.toThrow();
    expect(statSync(socketPath).isFile()).toBe(true);
  });

  it('takes over a stale socket left by a crashed daemon', async () => {
    execFileSync(process.execPath, ['-e',
      "require('node:net').createServer().listen(process.argv[1], () => process.exit(0))",
      socketPath,
    ]);
    expect(statSync(socketPath).isSocket()).toBe(true);
    await expect(makeServer().start()).resolves.toBeUndefined();
  });

  it('leaves the socket alone when it never managed to bind', async () => {
    await makeServer().start();
    const liveInode = statSync(socketPath).ino;

    const loser = makeServer();
    await expect(loser.start()).rejects.toBeInstanceOf(SocketInUseError);
    await loser.stop();

    expect(existsSync(socketPath)).toBe(true);
    expect(statSync(socketPath).ino).toBe(liveInode);
  });

  it('frees the socket on stop so a replacement can bind', async () => {
    const first = makeServer();
    await first.start();
    await first.stop();

    expect(await SocketServer.isSocketLive(socketPath)).toBe(false);
    await expect(makeServer().start()).resolves.toBeUndefined();
  });
});
