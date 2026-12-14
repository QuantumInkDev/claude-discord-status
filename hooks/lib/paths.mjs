/**
 * Where the plugin keeps its socket, PID lockfile, config and log.
 *
 * Deliberately NOT `CLAUDE_PLUGIN_DATA`. That variable is set only when the
 * hooks run as plugin hooks, and it carries a marketplace suffix:
 *
 *   plugin hook      → ~/.claude/plugins/data/claude-discord-status-<marketplace>
 *   settings.json    → (unset)
 *
 * A plugin registered both ways therefore resolved two different directories,
 * which meant two sockets, two daemons and two Discord RPC clients fighting over
 * the same application — and a config.json that only one of them could see.
 *
 * One fixed directory keeps a single daemon per machine however the hooks were
 * wired up. `CLAUDE_DISCORD_STATUS_DATA_DIR` overrides it for tests and for
 * anyone who needs the files somewhere else.
 */

import { homedir, platform } from 'node:os';
import { join } from 'node:path';

export const SOCKET_FILENAME = 'claude-discord-status.sock';
export const PID_FILENAME = 'claude-discord-status.pid';
export const CONFIG_FILENAME = 'config.json';

/** The plugin's data directory. */
export function getPluginDataDir() {
  const override = process.env.CLAUDE_DISCORD_STATUS_DATA_DIR;
  if (override) return override;
  return join(homedir(), '.claude', 'plugins', 'data', 'claude-discord-status');
}

/** Path to the IPC socket (named pipe on Windows). */
export function getSocketPath() {
  if (platform() === 'win32') {
    return '\\\\.\\pipe\\claude-discord-status';
  }
  return join(getPluginDataDir(), SOCKET_FILENAME);
}

/** Path to the PID lockfile. */
export function getPidPath() {
  return join(getPluginDataDir(), PID_FILENAME);
}

/** Path to the config file. */
export function getConfigPath() {
  return join(getPluginDataDir(), CONFIG_FILENAME);
}
