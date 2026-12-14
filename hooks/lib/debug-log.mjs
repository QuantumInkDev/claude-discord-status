/**
 * Opt-in debug logging for the hooks.
 *
 * Off unless CLAUDE_DISCORD_STATUS_DEBUG is set, because the log lives on disk
 * indefinitely and anything written here is a record of what the user was doing.
 * Callers pass derived facts (a session id, an app type, whether the daemon was
 * already up) — never raw hook payloads, which carry transcript paths, prompts
 * and tool arguments.
 */

import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getPluginDataDir } from './paths.mjs';

const LOG_FILENAME = 'hook-debug.log';
const MAX_LOG_BYTES = 256 * 1024;

function logPath() {
  return join(getPluginDataDir(), LOG_FILENAME);
}

/** Whether debug logging is switched on. */
export function debugEnabled() {
  const flag = process.env.CLAUDE_DISCORD_STATUS_DEBUG;
  return flag !== undefined && flag !== '' && flag !== '0' && flag !== 'false';
}

/** Roll the log over to `.1` once it passes MAX_LOG_BYTES, keeping one old copy. */
function rotateIfNeeded(file) {
  try {
    if (existsSync(file) && statSync(file).size > MAX_LOG_BYTES) {
      renameSync(file, `${file}.1`);
    }
  } catch {
    /* best effort — never block the hook */
  }
}

/**
 * Append one line to the debug log. No-op unless debugging is enabled.
 *
 * @param {string} scope Hook name, e.g. 'session-start'.
 * @param {string} message Non-sensitive, derived detail.
 */
export function debugLog(scope, message) {
  if (!debugEnabled()) return;

  const file = logPath();
  try {
    mkdirSync(join(file, '..'), { recursive: true });
    rotateIfNeeded(file);
    appendFileSync(file, `[${new Date().toISOString()}] ${scope}: ${message}\n`);
  } catch {
    /* best effort — never block the hook */
  }
}
