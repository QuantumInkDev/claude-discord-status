import { homedir, platform } from 'node:os';
import { join } from 'node:path';

/** Default Discord Application ID for the official claude-discord-status plugin */
export const DEFAULT_DISCORD_APP_ID = '1488323365642047630';

/** Rate limit: Discord allows 1 presence update per 15 seconds */
export const DISCORD_RATE_LIMIT_MS = 15_000;

/** How long the daemon stays alive with no active sessions */
export const DAEMON_IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

/** How long before a session is considered idle (no updates) */
export const SESSION_IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

/** Socket filename */
export const SOCKET_FILENAME = 'claude-discord-status.sock';

/** PID lockfile filename */
export const PID_FILENAME = 'claude-discord-status.pid';

/** Config filename */
export const CONFIG_FILENAME = 'config.json';

/**
 * The plugin's data directory: socket, PID lockfile, config and log.
 *
 * Deliberately NOT `CLAUDE_PLUGIN_DATA`. That variable is set only when the
 * hooks run as plugin hooks, and it carries a marketplace suffix
 * (`.../claude-discord-status-<marketplace>`), so a plugin registered both as a
 * plugin and in settings.json resolved two directories — two sockets, two
 * daemons, two Discord clients, and a config.json only one of them could read.
 *
 * Mirrors `hooks/lib/paths.mjs`; the two are checked against each other in
 * `src/shared/platform.test.ts`.
 */
export function getPluginDataDir(): string {
  const override = process.env['CLAUDE_DISCORD_STATUS_DATA_DIR'];
  if (override) return override;
  return join(homedir(), '.claude', 'plugins', 'data', 'claude-discord-status');
}

/** Get the socket path based on platform */
export function getSocketPath(): string {
  if (platform() === 'win32') {
    // Windows named pipe
    return '\\\\.\\pipe\\claude-discord-status';
  }

  return join(getPluginDataDir(), SOCKET_FILENAME);
}

/** Get the PID file path */
export function getPidPath(): string {
  return join(getPluginDataDir(), PID_FILENAME);
}

/** Get the config file path */
export function getConfigPath(): string {
  return join(getPluginDataDir(), CONFIG_FILENAME);
}

/** Discord asset keys for each app type */
export const APP_ASSETS: Record<string, { largeImageKey: string; largeImageText: string }> = {
  code: { largeImageKey: 'claude_code', largeImageText: 'Claude Code' },
  desktop: { largeImageKey: 'claude_desktop', largeImageText: 'Claude Desktop' },
  cowork: { largeImageKey: 'claude_cowork', largeImageText: 'Claude Cowork' },
  chat: { largeImageKey: 'claude_chat', largeImageText: 'Claude Chat' },
};

/** Small image keys for action categories */
export const ACTION_ASSETS: Record<string, { smallImageKey: string; smallImageText: string }> = {
  editing: { smallImageKey: 'action_edit', smallImageText: 'Editing' },
  running: { smallImageKey: 'action_run', smallImageText: 'Running' },
  exploring: { smallImageKey: 'action_explore', smallImageText: 'Exploring' },
  chatting: { smallImageKey: 'action_chat', smallImageText: 'Chatting' },
  idle: { smallImageKey: 'action_idle', smallImageText: 'Idle' },
};
