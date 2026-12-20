import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { getConfigPath, DEFAULT_DISCORD_APP_ID } from '../shared/constants.js';
import type { PluginConfig } from '../shared/types.js';

const DEFAULT_CONFIG: PluginConfig = {
  discordAppId: DEFAULT_DISCORD_APP_ID,
  enabled: true,
  showProjectName: true,
  showFileName: false,
  showElapsedTime: true,
  idleTimeoutSeconds: 300,
  buttons: [],
};

/** Result of reading the config file, keeping "missing" apart from "broken". */
export type ConfigReadResult =
  | { status: 'ok'; config: PluginConfig }
  | { status: 'missing' }
  | { status: 'invalid'; error: string };

/**
 * Read and parse the config file without falling back to defaults.
 *
 * The live reloader needs to tell a deleted file (use defaults) from a
 * half-written or mistyped one (keep the settings already in force). Falling
 * back to defaults on a parse error would briefly turn `showProjectName` back
 * on for someone who had switched it off.
 */
export function readConfigFile(configPath: string = getConfigPath()): ConfigReadResult {
  let raw: string;
  try {
    raw = readFileSync(configPath, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { status: 'missing' };
    const err = error instanceof Error ? error : new Error(String(error));
    return { status: 'invalid', error: err.message };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    return { status: 'invalid', error: `not valid JSON: ${err.message}` };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { status: 'invalid', error: 'must be a JSON object' };
  }

  return { status: 'ok', config: { ...DEFAULT_CONFIG, ...(parsed as Partial<PluginConfig>) } };
}

/** A fresh copy of the default config. */
export function defaultConfig(): PluginConfig {
  return { ...DEFAULT_CONFIG, buttons: [...DEFAULT_CONFIG.buttons] };
}

/** Load the plugin config from disk, merging with defaults */
export function loadConfig(configPath: string = getConfigPath()): PluginConfig {
  const result = readConfigFile(configPath);
  return result.status === 'ok' ? result.config : defaultConfig();
}

/** Save the plugin config to disk */
export function saveConfig(config: PluginConfig): void {
  const configPath = getConfigPath();

  try {
    mkdirSync(dirname(configPath), { recursive: true });
    writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf-8');
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    console.error(`Failed to save config: ${err.message}`);
  }
}

/** Validate that the config has a Discord App ID set */
export function validateConfig(config: PluginConfig): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!config.discordAppId) {
    errors.push('discordAppId is required. Create a Discord Application at https://discord.com/developers/applications');
  }

  if (config.buttons.length > 2) {
    errors.push('Discord allows a maximum of 2 buttons');
  }

  for (const button of config.buttons) {
    if (!button.label || !button.url) {
      errors.push('Each button must have a label and url');
    }
  }

  return { valid: errors.length === 0, errors };
}
