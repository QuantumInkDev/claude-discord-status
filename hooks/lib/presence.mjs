/**
 * Turning hook payloads into presence text.
 *
 * Mirrored by `src/shared/platform.ts`, which is what the daemon's tests cover;
 * `src/shared/platform.test.ts` asserts the two stay in step.
 */

import { basename } from 'node:path';

/**
 * Project name for a working directory.
 *
 * Splits on both separators: `'C:\\Users\\dev\\proj'.split('/')` yields the
 * whole string back, so a Unix-only split quietly reported the entire Windows
 * path as the project name.
 *
 * @param {string} cwd
 * @returns {string}
 */
export function extractProjectName(cwd) {
  const segments = String(cwd ?? '').split(/[/\\]/);
  const last = segments.filter(Boolean).pop();
  return last || 'Unknown Project';
}

/**
 * Map a tool name to what to show and how to badge it.
 *
 * `fileName` is returned separately from `action` so the daemon can leave it out
 * unless `showFileName` is on.
 *
 * @param {string} toolName
 * @param {Record<string, unknown>} [toolInput]
 * @returns {{ action: string, actionCategory: string, fileName?: string }}
 */
export function mapToolToAction(toolName, toolInput) {
  switch (toolName) {
    case 'Write':
    case 'Edit':
    case 'NotebookEdit': {
      const filePath = toolInput?.['file_path'];
      return {
        action: 'Editing a file',
        actionCategory: 'editing',
        fileName: typeof filePath === 'string' && filePath ? basename(filePath) : undefined,
      };
    }

    case 'Bash':
      return { action: 'Running a command', actionCategory: 'running' };

    case 'Read':
    case 'Glob':
    case 'Grep':
    case 'LS':
      return { action: 'Exploring codebase', actionCategory: 'exploring' };

    case 'Agent':
    case 'Task':
      return { action: 'Working with agents', actionCategory: 'running' };

    default:
      return { action: 'Working', actionCategory: 'idle' };
  }
}

/** Shown once Claude has finished its turn and the next move is the user's. */
export const WAITING_FOR_INPUT = Object.freeze({
  action: 'Waiting for input',
  actionCategory: 'idle',
});

/**
 * Map a Notification hook's `notification_type` to a waiting status.
 *
 * Only the types that mean "Claude is blocked on the user" change presence;
 * everything else (`auth_success`, unknown or missing types) returns null and
 * the hook sends nothing. The notification's `message` is never used: it can
 * name the tool or command waiting for approval.
 *
 * @param {unknown} notificationType
 * @returns {{ action: string, actionCategory: string } | null}
 */
export function mapNotificationToAction(notificationType) {
  switch (notificationType) {
    case 'permission_prompt':
      return { action: 'Waiting for approval', actionCategory: 'idle' };
    case 'elicitation_dialog':
      return { action: 'Waiting for an answer', actionCategory: 'idle' };
    case 'idle_prompt':
      return { ...WAITING_FOR_INPUT };
    default:
      return null;
  }
}
