import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  detectAppType,
  extractProjectName,
  mapToolToAction,
  truncate,
  ENTRYPOINT_APP_TYPES,
} from './platform.js';
import type { AppType } from './types.js';
// @ts-expect-error -- plain JS module the hooks load at runtime; no types shipped.
import {
  detectAppType as hookDetectAppType,
  ENTRYPOINT_APP_TYPES as hookEntrypointAppTypes,
} from '../../hooks/lib/app-type.mjs';
// @ts-expect-error -- plain JS module the hooks load at runtime; no types shipped.
import {
  extractProjectName as hookExtractProjectName,
  mapToolToAction as hookMapToolToAction,
} from '../../hooks/lib/presence.mjs';
// @ts-expect-error -- plain JS module the hooks load at runtime; no types shipped.
import {
  getPluginDataDir as hookGetPluginDataDir,
  getSocketPath as hookGetSocketPath,
  getPidPath as hookGetPidPath,
  getConfigPath as hookGetConfigPath,
} from '../../hooks/lib/paths.mjs';
import {
  getPluginDataDir,
  getSocketPath,
  getPidPath,
  getConfigPath,
} from './constants.js';

describe('detectAppType', () => {
  // Entrypoint values observed in Claude Desktop 19.9903.1 / Claude Code 2.1.346.
  const cases: Array<[string, AppType]> = [
    // Claude Code hosted inside Claude Desktop.
    ['claude-desktop', 'desktop'],
    ['claude-desktop-3p', 'desktop'],
    ['desktop_only', 'desktop'],
    ['remote_desktop', 'desktop'],
    // Cowork / local agent mode.
    ['local-agent', 'cowork'],
    ['local_agent', 'cowork'],
    ['claude-coworker', 'cowork'],
    ['claude-coworker-terminal', 'cowork'],
    ['remote_cowork', 'cowork'],
    ['remote_cowork_trigger', 'cowork'],
    // Chat surfaces.
    ['claude-in-slack', 'chat'],
    ['claude_in_slack', 'chat'],
    ['claude-in-teams', 'chat'],
    ['remote_mobile', 'chat'],
    // Everything else is Claude Code.
    ['cli', 'code'],
    ['sdk-ts', 'code'],
    ['sdk-py', 'code'],
    ['mcp', 'code'],
    ['claude-vscode', 'code'],
    ['claude-code-github-action', 'code'],
    ['ssh-remote', 'code'],
    ['t3-code', 'code'],
  ];

  it.each(cases)('maps entrypoint %s to %s', (entrypoint, expected) => {
    expect(detectAppType({ CLAUDE_CODE_ENTRYPOINT: entrypoint })).toBe(expected);
  });

  it('falls back to "code" when the entrypoint is unset', () => {
    expect(detectAppType({})).toBe('code');
  });

  it('falls back to "code" when the entrypoint is empty', () => {
    expect(detectAppType({ CLAUDE_CODE_ENTRYPOINT: '' })).toBe('code');
  });

  it('falls back to "code" for an entrypoint it has never seen', () => {
    expect(detectAppType({ CLAUDE_CODE_ENTRYPOINT: 'some-future-host' })).toBe('code');
  });

  it('ignores COWORK_SESSION and CLAUDE_DESKTOP, which do not exist', () => {
    // Claude sets neither. COWORK_SESSION appears nowhere in any shipped
    // binary, and the real CLAUDE_DESKTOP_* family is stripped from the
    // environment Claude Desktop hands to child processes, so a hook can
    // never see it. Reading them is what made every Desktop session show up
    // as Claude Code.
    expect(detectAppType({ COWORK_SESSION: '1' })).toBe('code');
    expect(detectAppType({ CLAUDE_DESKTOP: '1' })).toBe('code');
  });

  it('reads process.env when no environment is passed', () => {
    const original = process.env['CLAUDE_CODE_ENTRYPOINT'];
    process.env['CLAUDE_CODE_ENTRYPOINT'] = 'claude-desktop';
    try {
      expect(detectAppType()).toBe('desktop');
    } finally {
      if (original === undefined) delete process.env['CLAUDE_CODE_ENTRYPOINT'];
      else process.env['CLAUDE_CODE_ENTRYPOINT'] = original;
    }
  });
});

describe('detectAppType parity with the hook implementation', () => {
  // The hooks run hooks/lib/app-type.mjs, not the compiled TypeScript. If the
  // two tables drift, Discord shows the wrong app and nothing else catches it.
  it('has the same entrypoint table as hooks/lib/app-type.mjs', () => {
    expect(hookEntrypointAppTypes).toEqual(ENTRYPOINT_APP_TYPES);
  });

  it('agrees with the hook implementation on every known entrypoint', () => {
    for (const entrypoint of Object.keys(hookEntrypointAppTypes)) {
      expect(hookDetectAppType({ CLAUDE_CODE_ENTRYPOINT: entrypoint })).toBe(
        detectAppType({ CLAUDE_CODE_ENTRYPOINT: entrypoint }),
      );
    }
  });

  it('agrees with the hook implementation on unknown and missing entrypoints', () => {
    for (const env of [{}, { CLAUDE_CODE_ENTRYPOINT: '' }, { CLAUDE_CODE_ENTRYPOINT: 'nope' }]) {
      expect(hookDetectAppType(env)).toBe(detectAppType(env));
    }
  });
});

describe('extractProjectName', () => {
  it('extracts the last directory segment', () => {
    expect(extractProjectName('/Users/dev/my-project')).toBe('my-project');
  });

  it('handles Windows-style paths', () => {
    expect(extractProjectName('C:\\Users\\dev\\my-project')).toBe('my-project');
  });

  it('returns "Unknown Project" for empty string', () => {
    expect(extractProjectName('')).toBe('Unknown Project');
  });
});

describe('mapToolToAction', () => {
  it('reports editing with the file name kept separate from the action', () => {
    // The action text must stay generic: the daemon adds the file name only
    // when showFileName is on, so baking it in here would leak it regardless.
    const result = mapToolToAction('Write', { file_path: '/src/index.ts' });
    expect(result.action).toBe('Editing a file');
    expect(result.fileName).toBe('index.ts');
    expect(result.category).toBe('editing');
  });

  it('reduces a path to its base name', () => {
    expect(mapToolToAction('Edit', { file_path: '/Users/dev/clients/acme/app.tsx' }).fileName).toBe(
      'app.tsx',
    );
  });

  it('reports no file name when the tool input has no path', () => {
    const result = mapToolToAction('Edit', {});
    expect(result.action).toBe('Editing a file');
    expect(result.fileName).toBeUndefined();
  });

  it('ignores a non-string file_path', () => {
    expect(mapToolToAction('Edit', { file_path: 42 }).fileName).toBeUndefined();
  });

  it.each([
    ['Bash', 'Running a command', 'running'],
    ['Read', 'Exploring codebase', 'exploring'],
    ['Glob', 'Exploring codebase', 'exploring'],
    ['Grep', 'Exploring codebase', 'exploring'],
    ['LS', 'Exploring codebase', 'exploring'],
    ['Agent', 'Working with agents', 'running'],
    ['Task', 'Working with agents', 'running'],
    ['SomethingNew', 'Working', 'idle'],
  ])('maps %s to %s', (tool, action, category) => {
    const result = mapToolToAction(tool);
    expect(result.action).toBe(action);
    expect(result.category).toBe(category);
  });

  it('never carries tool arguments into the action text', () => {
    const result = mapToolToAction('Bash', { command: 'echo $DEPLOY_TOKEN' });
    expect(JSON.stringify(result)).not.toContain('DEPLOY_TOKEN');
  });
});

describe('presence helper parity with the hook implementation', () => {
  it.each([
    '/Users/dev/my-project',
    'C:\\Users\\dev\\my-project',
    '/Users/dev/my-project/',
    '',
    '/',
  ])('extracts the same project name from %j', (cwd) => {
    expect(hookExtractProjectName(cwd)).toBe(extractProjectName(cwd));
  });

  it.each(['Write', 'Edit', 'NotebookEdit', 'Bash', 'Read', 'Glob', 'Grep', 'LS', 'Agent', 'Task', 'Nope'])(
    'maps %s the same way',
    (tool) => {
      const input = { file_path: '/src/index.ts' };
      const fromHook = hookMapToolToAction(tool, input) as {
        action: string;
        actionCategory: string;
        fileName?: string;
      };
      const fromDaemon = mapToolToAction(tool, input);

      expect(fromHook.action).toBe(fromDaemon.action);
      expect(fromHook.actionCategory).toBe(fromDaemon.category);
      expect(fromHook.fileName).toBe(fromDaemon.fileName);
    },
  );
});

describe('truncate', () => {
  it('returns short strings unchanged', () => {
    expect(truncate('hello', 128)).toBe('hello');
  });

  it('truncates long strings with ellipsis', () => {
    const long = 'a'.repeat(200);
    const result = truncate(long, 128);
    expect(result.length).toBe(128);
    expect(result.endsWith('...')).toBe(true);
  });

  it('handles exact length', () => {
    const exact = 'a'.repeat(128);
    expect(truncate(exact, 128)).toBe(exact);
  });
});

describe('data directory resolution', () => {
  const vars = ['CLAUDE_DISCORD_STATUS_DATA_DIR', 'CLAUDE_PLUGIN_DATA'] as const;
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = Object.fromEntries(vars.map((v) => [v, process.env[v]]));
    for (const v of vars) delete process.env[v];
  });

  afterEach(() => {
    for (const v of vars) {
      if (saved[v] === undefined) delete process.env[v];
      else process.env[v] = saved[v];
    }
  });

  it('ignores CLAUDE_PLUGIN_DATA', () => {
    // Honouring it split the plugin across two directories depending on whether
    // the hooks were registered as a plugin or in settings.json.
    const withoutIt = getPluginDataDir();
    process.env['CLAUDE_PLUGIN_DATA'] = '/tmp/claude-discord-status-marketplace-suffixed';
    expect(getPluginDataDir()).toBe(withoutIt);
    expect(hookGetPluginDataDir()).toBe(withoutIt);
  });

  it('resolves to one fixed directory under the home directory', () => {
    expect(getPluginDataDir()).toBe(
      join(homedir(), '.claude', 'plugins', 'data', 'claude-discord-status'),
    );
  });

  it('honours CLAUDE_DISCORD_STATUS_DATA_DIR', () => {
    process.env['CLAUDE_DISCORD_STATUS_DATA_DIR'] = '/tmp/somewhere-else';
    expect(getPluginDataDir()).toBe('/tmp/somewhere-else');
    expect(hookGetPluginDataDir()).toBe('/tmp/somewhere-else');
  });

  it('resolves every path the same way as hooks/lib/paths.mjs', () => {
    for (const dir of [undefined, '/tmp/somewhere-else']) {
      if (dir === undefined) delete process.env['CLAUDE_DISCORD_STATUS_DATA_DIR'];
      else process.env['CLAUDE_DISCORD_STATUS_DATA_DIR'] = dir;

      expect(hookGetPluginDataDir()).toBe(getPluginDataDir());
      expect(hookGetSocketPath()).toBe(getSocketPath());
      expect(hookGetPidPath()).toBe(getPidPath());
      expect(hookGetConfigPath()).toBe(getConfigPath());
    }
  });

  it('puts the socket, lockfile and config in that one directory', () => {
    process.env['CLAUDE_DISCORD_STATUS_DATA_DIR'] = '/tmp/one-place';
    expect(getPidPath()).toBe('/tmp/one-place/claude-discord-status.pid');
    expect(getConfigPath()).toBe('/tmp/one-place/config.json');
    // The socket is a named pipe on Windows, so only assert it off Windows.
    if (process.platform !== 'win32') {
      expect(getSocketPath()).toBe('/tmp/one-place/claude-discord-status.sock');
    }
  });
});
