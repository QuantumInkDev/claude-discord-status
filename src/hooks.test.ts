import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:net';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * End-to-end tests for the hook scripts: run the real .mjs files the way Claude
 * runs them (a child process, JSON on stdin, CLAUDE_* in the environment) and
 * assert on what arrives at the daemon's socket.
 *
 * The hook payload shape used here matches the schema Claude Code 2.1.346
 * documents for each event: session_id, cwd, tool_name and tool_input are all
 * top-level keys. Reading tool_input from a nested `hook_input` — which no
 * Claude build has ever sent — is what kept file names out of Discord.
 */

const HOOKS_DIR = resolve(fileURLToPath(new URL('../hooks', import.meta.url)));

interface HookMessage {
  type: string;
  sessionId: string;
  payload: {
    appType?: string;
    project?: string;
    action?: string;
    actionCategory?: string;
    fileName?: string;
  };
}

let dataDir: string;
let server: Server;
let received: HookMessage[];

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'discord-status-test-'));
  received = [];

  server = createServer((socket) => {
    let buffer = '';
    socket.setEncoding('utf-8');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line.trim()) received.push(JSON.parse(line) as HookMessage);
      }
    });
  });

  await new Promise<void>((done) => {
    server.listen(join(dataDir, 'claude-discord-status.sock'), done);
  });
});

afterEach(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(dataDir, { recursive: true, force: true });
});

/** Run a hook the way Claude does and return everything it sent to the daemon. */
async function runHook(
  hook: string,
  input: unknown,
  env: Record<string, string> = {},
): Promise<HookMessage[]> {
  const child = spawn(process.execPath, [join(HOOKS_DIR, hook)], {
    env: {
      ...process.env,
      CLAUDE_DISCORD_STATUS_DATA_DIR: dataDir,
      // Point the plugin root at an empty dir so session-start finds no built
      // daemon and skips spawning one — a real daemon would bind this socket
      // out from under the test server and talk to Discord for real.
      CLAUDE_PLUGIN_ROOT: dataDir,
      CLAUDE_DISCORD_STATUS_DEBUG: '',
      ...env,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  child.stdin.end(JSON.stringify(input));
  await new Promise<void>((done) => child.on('close', () => done()));

  // Give the socket a tick to deliver anything still in flight.
  await new Promise<void>((done) => setTimeout(done, 50));
  return received;
}

describe('post-tool-use hook', () => {
  it('reads tool_input from the top level of the payload', async () => {
    const messages = await runHook('post-tool-use.mjs', {
      session_id: 'session-1',
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      tool_input: { file_path: '/Users/dev/project/src/index.ts' },
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]?.payload.fileName).toBe('index.ts');
    expect(messages[0]?.payload.actionCategory).toBe('editing');
  });

  it('sends only the file name, never the path it came from', async () => {
    const messages = await runHook('post-tool-use.mjs', {
      session_id: 'session-1',
      hook_event_name: 'PostToolUse',
      tool_name: 'Write',
      tool_input: { file_path: '/Users/dev/clients/acme-secret-deal/notes.md' },
    });

    expect(messages[0]?.payload.fileName).toBe('notes.md');
    expect(JSON.stringify(messages[0])).not.toContain('acme-secret-deal');
  });

  it('reports a generic action and no file name when no path is present', async () => {
    const messages = await runHook('post-tool-use.mjs', {
      session_id: 'session-1',
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      tool_input: {},
    });

    expect(messages[0]?.payload.action).toBe('Editing a file');
    expect(messages[0]?.payload.fileName).toBeUndefined();
  });

  it('reports Bash as running a command, without the command itself', async () => {
    const messages = await runHook('post-tool-use.mjs', {
      session_id: 'session-1',
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'cat ~/.ssh/id_rsa' },
    });

    expect(messages[0]?.payload.action).toBe('Running a command');
    expect(JSON.stringify(messages[0])).not.toContain('id_rsa');
  });
});

describe('app type over the wire', () => {
  it('registers a Claude Desktop session as desktop', async () => {
    const messages = await runHook(
      'session-start.mjs',
      { session_id: 'session-1', cwd: '/Users/dev/project' },
      { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' },
    );

    const register = messages.find((m) => m.type === 'register');
    expect(register?.payload.appType).toBe('desktop');
    expect(register?.payload.project).toBe('project');
  });

  it('registers a Cowork / local agent session as cowork', async () => {
    const messages = await runHook(
      'session-start.mjs',
      { session_id: 'session-1', cwd: '/Users/dev/project' },
      { CLAUDE_CODE_ENTRYPOINT: 'local-agent' },
    );

    expect(messages.find((m) => m.type === 'register')?.payload.appType).toBe('cowork');
  });

  it('registers a terminal session as code', async () => {
    const messages = await runHook(
      'session-start.mjs',
      { session_id: 'session-1', cwd: '/Users/dev/project' },
      { CLAUDE_CODE_ENTRYPOINT: 'cli' },
    );

    expect(messages.find((m) => m.type === 'register')?.payload.appType).toBe('code');
  });

  it('carries the app type on updates, not just on registration', async () => {
    const messages = await runHook(
      'user-prompt-submit.mjs',
      { session_id: 'session-1', hook_event_name: 'UserPromptSubmit', prompt: 'hello' },
      { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop-3p' },
    );

    expect(messages[0]?.type).toBe('update');
    expect(messages[0]?.payload.appType).toBe('desktop');
  });
});

describe('daemon reachability', () => {
  it('spawns nothing and still registers when the daemon is reachable', async () => {
    const messages = await runHook('session-start.mjs', {
      session_id: 'session-1',
      cwd: '/Users/dev/project',
    });

    expect(messages.find((m) => m.type === 'register')).toBeDefined();
  });

  it('leaves an unrelated live process alone when a stale PID file points at it', async () => {
    const sleeper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], {
      stdio: 'ignore',
    });
    try {
      writeFileSync(join(dataDir, 'claude-discord-status.pid'), String(sleeper.pid));
      await new Promise<void>((done) => server.close(() => done()));
      await runHook('session-start.mjs', { session_id: 'session-1', cwd: '/Users/dev/project' });
      expect(sleeper.signalCode).toBeNull();
      expect(sleeper.exitCode).toBeNull();
    } finally {
      sleeper.kill();
    }
  });
});

describe('hook privacy', () => {
  it('does not forward the user prompt to the daemon', async () => {
    const messages = await runHook('user-prompt-submit.mjs', {
      session_id: 'session-1',
      hook_event_name: 'UserPromptSubmit',
      prompt: 'my secret deploy token is hunter2',
    });

    expect(messages[0]?.payload.action).toBe('Chatting with Claude');
    expect(JSON.stringify(messages[0])).not.toContain('hunter2');
  });

  it('does not forward the transcript path to the daemon', async () => {
    const messages = await runHook('session-start.mjs', {
      session_id: 'session-1',
      cwd: '/Users/dev/project',
      transcript_path: '/Users/dev/.claude/projects/-Users-dev-project/session-1.jsonl',
    });

    expect(JSON.stringify(messages)).not.toContain('.jsonl');
  });
});

describe('project name across platforms', () => {
  it('reports the last segment of a Windows path, not the whole path', async () => {
    // cwd.split('/').pop() returns a Windows path unchanged, so the old hook
    // reported 'C:\\Users\\dev\\my-project' as the project name.
    const messages = await runHook('cwd-changed.mjs', {
      session_id: 'session-1',
      hook_event_name: 'CwdChanged',
      cwd: 'C:\\Users\\dev\\my-project',
    });

    expect(messages[0]?.payload.project).toBe('my-project');
  });

  it('reports the last segment of a Unix path', async () => {
    const messages = await runHook('cwd-changed.mjs', {
      session_id: 'session-1',
      hook_event_name: 'CwdChanged',
      cwd: '/Users/dev/my-project',
    });

    expect(messages[0]?.payload.project).toBe('my-project');
  });
});

describe('waiting status', () => {
  it('shows waiting for input when Claude finishes its turn', async () => {
    const messages = await runHook('stop.mjs', {
      session_id: 'session-1',
      hook_event_name: 'Stop',
      stop_hook_active: false,
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]?.type).toBe('update');
    expect(messages[0]?.sessionId).toBe('session-1');
    expect(messages[0]?.payload.action).toBe('Waiting for input');
    expect(messages[0]?.payload.actionCategory).toBe('idle');
  });

  it('carries the app type on the stop update', async () => {
    const messages = await runHook(
      'stop.mjs',
      { session_id: 'session-1', hook_event_name: 'Stop' },
      { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' },
    );

    expect(messages[0]?.payload.appType).toBe('desktop');
  });

  it.each([
    ['permission_prompt', 'Waiting for approval'],
    ['elicitation_dialog', 'Waiting for an answer'],
    ['idle_prompt', 'Waiting for input'],
  ])('maps a %s notification to %j', async (notificationType, action) => {
    const messages = await runHook('notification.mjs', {
      session_id: 'session-1',
      hook_event_name: 'Notification',
      notification_type: notificationType,
      message: 'Claude needs your permission to use Bash',
    });

    expect(messages).toHaveLength(1);
    expect(messages[0]?.payload.action).toBe(action);
    expect(messages[0]?.payload.actionCategory).toBe('idle');
  });

  it.each([['auth_success'], ['something_new'], [undefined]])(
    'leaves presence alone for a %s notification',
    async (notificationType) => {
      const messages = await runHook('notification.mjs', {
        session_id: 'session-1',
        hook_event_name: 'Notification',
        notification_type: notificationType,
        message: 'Authenticated',
      });

      expect(messages).toHaveLength(0);
    },
  );

  it('does not forward the notification message', async () => {
    const messages = await runHook('notification.mjs', {
      session_id: 'session-1',
      hook_event_name: 'Notification',
      notification_type: 'permission_prompt',
      title: 'Permission needed',
      message: 'Claude needs your permission to run: rm -rf ~/acme-secret-deal',
    });

    const sent = JSON.stringify(messages);
    expect(sent).not.toContain('acme-secret-deal');
    expect(sent).not.toContain('Permission needed');
  });
});
