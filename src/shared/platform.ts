import { basename } from 'node:path';
import type { AppType, ActionCategory } from './types.js';

/**
 * Entrypoint values Claude sets on `CLAUDE_CODE_ENTRYPOINT`, mapped to the app
 * they belong to. Mirrors `hooks/lib/app-type.mjs`, which is what actually runs
 * in the hooks; `src/shared/platform.test.ts` asserts the two agree.
 *
 * Anything absent here — `cli`, `sdk-ts`, `mcp`, `claude-vscode`, third-party
 * harnesses such as `t3-code` — is Claude Code and falls through to the default.
 */
export const ENTRYPOINT_APP_TYPES: Readonly<Record<string, AppType>> = Object.freeze({
  // Claude Code hosted inside the Claude Desktop app.
  'claude-desktop': 'desktop',
  'claude-desktop-3p': 'desktop',
  desktop_only: 'desktop',
  remote_desktop: 'desktop',

  // Cowork / local agent mode, and its cloud counterparts.
  'local-agent': 'cowork',
  local_agent: 'cowork',
  'claude-coworker': 'cowork',
  'claude-coworker-terminal': 'cowork',
  remote_cowork: 'cowork',
  remote_cowork_trigger: 'cowork',

  // Chat surfaces that can drive a session.
  'claude-in-slack': 'chat',
  claude_in_slack: 'chat',
  'claude-in-teams': 'chat',
  remote_mobile: 'chat',
});

/** The app type used when the entrypoint is unset or unrecognised. */
export const DEFAULT_APP_TYPE: AppType = 'code';

/**
 * Detect which Claude application is running.
 *
 * `CLAUDE_CODE_ENTRYPOINT` is the only app signal that survives into a hook
 * child process. `COWORK_SESSION` does not exist, and `CLAUDE_DESKTOP_*` is
 * stripped by Claude Desktop before it spawns children, so neither can be used.
 */
export function detectAppType(env: NodeJS.ProcessEnv = process.env): AppType {
  const entrypoint = env['CLAUDE_CODE_ENTRYPOINT'];
  if (!entrypoint) return DEFAULT_APP_TYPE;
  return ENTRYPOINT_APP_TYPES[entrypoint] ?? DEFAULT_APP_TYPE;
}

/**
 * Project name for a working directory.
 *
 * Splits on both separators: `'C:\\Users\\dev\\proj'.split('/')` yields the whole
 * string back, so a Unix-only split reports an entire Windows path as the
 * project name. Mirrors `hooks/lib/presence.mjs`.
 */
export function extractProjectName(cwd: string): string {
  const segments = String(cwd ?? '').split(/[/\\]/);
  const last = segments.filter(Boolean).pop();
  return last || 'Unknown Project';
}

/**
 * Map a tool name to what to show and how to badge it.
 *
 * `fileName` comes back separately from `action` so the daemon can leave it out
 * unless `showFileName` is on. Mirrors `hooks/lib/presence.mjs`.
 */
export function mapToolToAction(toolName: string, toolInput?: Record<string, unknown>): {
  action: string;
  category: ActionCategory;
  fileName?: string;
} {
  switch (toolName) {
    case 'Write':
    case 'Edit':
    case 'NotebookEdit': {
      const filePath = toolInput?.['file_path'];
      return {
        action: 'Editing a file',
        category: 'editing',
        fileName: typeof filePath === 'string' && filePath ? basename(filePath) : undefined,
      };
    }

    case 'Bash':
      return { action: 'Running a command', category: 'running' };

    case 'Read':
    case 'Glob':
    case 'Grep':
    case 'LS':
      return { action: 'Exploring codebase', category: 'exploring' };

    case 'Agent':
    case 'Task':
      return { action: 'Working with agents', category: 'running' };

    default:
      return { action: 'Working', category: 'idle' };
  }
}

/** Truncate a string to fit Discord's field limits */
export function truncate(str: string, maxLength: number = 128): string {
  if (str.length <= maxLength) return str;
  return str.slice(0, maxLength - 3) + '...';
}
