/**
 * Which Claude application a session belongs to.
 *
 * The only signal Claude Code reliably passes down to hook child processes is
 * `CLAUDE_CODE_ENTRYPOINT`. Earlier versions of this plugin looked for
 * `COWORK_SESSION` and `CLAUDE_DESKTOP`; neither of those exists. The
 * `CLAUDE_DESKTOP_*` family is real but Claude Desktop deliberately strips it
 * from the environment it hands to child processes, so it can never be read
 * from a hook.
 *
 * Entrypoint values below are taken from the entrypoint registry shipped in
 * Claude Desktop 19.9903.1 and Claude Code 2.1.346. Anything not listed —
 * `cli`, `sdk-ts`, `sdk-py`, `mcp`, `claude-vscode`, third-party harnesses such
 * as `t3-code` — falls through to `code`, which is the right default: those are
 * all Claude Code.
 *
 * @typedef {'code' | 'desktop' | 'cowork' | 'chat'} AppType
 */

/** @type {Readonly<Record<string, AppType>>} */
export const ENTRYPOINT_APP_TYPES = Object.freeze({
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
export const DEFAULT_APP_TYPE = 'code';

/**
 * Detect which Claude application is running.
 *
 * @param {Record<string, string | undefined>} [env] Environment to read from.
 * @returns {AppType}
 */
export function detectAppType(env = process.env) {
  const entrypoint = env['CLAUDE_CODE_ENTRYPOINT'];
  if (!entrypoint) return DEFAULT_APP_TYPE;
  return ENTRYPOINT_APP_TYPES[entrypoint] ?? DEFAULT_APP_TYPE;
}
