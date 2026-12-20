import { watchFile, unwatchFile, type Stats } from 'node:fs';
import { readConfigFile, validateConfig, defaultConfig } from './config.js';
import type { PluginConfig } from '../shared/types.js';

export interface ConfigWatcherOptions {
  configPath: string;
  /** The config the daemon started with. */
  initial: PluginConfig;
  /** Called with the new config whenever an effective change is applied. */
  onChange: (config: PluginConfig) => void;
  /** Called when a change is rejected or needs a restart. */
  onWarning?: (message: string) => void;
  /** How often to check the file, in milliseconds. */
  intervalMs?: number;
}

/** Outcome of one reload attempt, mainly for tests and logging. */
export type ReloadOutcome = 'applied' | 'unchanged' | 'rejected';

/**
 * Applies edits to config.json while the daemon runs, so a setting such as
 * `showProjectName: false` takes effect within seconds instead of after the
 * daemon's next restart.
 *
 * Polls with `fs.watchFile` rather than `fs.watch`: editors often save by
 * writing a temp file and renaming it over the original, which `fs.watch`
 * reports inconsistently across macOS, Linux and Windows, and polling also
 * notices a config file created after the daemon started.
 *
 * A file that does not parse or validate is ignored and the settings in force
 * stay. `discordAppId` cannot change on a live Discord connection, so a new ID
 * is reported and the rest of the change applied.
 */
export class ConfigWatcher {
  private current: PluginConfig;
  private watching = false;
  private readonly options: ConfigWatcherOptions;
  private readonly listener = (curr: Stats, prev: Stats): void => {
    if (curr.mtimeMs === prev.mtimeMs && curr.size === prev.size && curr.ino === prev.ino) return;
    this.reload();
  };

  constructor(options: ConfigWatcherOptions) {
    this.options = options;
    this.current = options.initial;
  }

  /** The config currently in force. */
  getConfig(): PluginConfig {
    return this.current;
  }

  start(): void {
    if (this.watching) return;
    this.watching = true;
    watchFile(
      this.options.configPath,
      { interval: this.options.intervalMs ?? 2000, persistent: false },
      this.listener,
    );
  }

  stop(): void {
    if (!this.watching) return;
    this.watching = false;
    unwatchFile(this.options.configPath, this.listener);
  }

  /** Re-read the file and apply it if it is valid and different. */
  reload(): ReloadOutcome {
    const warn = (message: string): void => this.options.onWarning?.(message);
    const result = readConfigFile(this.options.configPath);

    if (result.status === 'invalid') {
      warn(`Ignoring config.json change (${result.error}); keeping current settings`);
      return 'rejected';
    }

    const next = result.status === 'ok' ? result.config : defaultConfig();
    const { valid, errors } = validateConfig(next);
    if (!valid) {
      warn(`Ignoring config.json change (${errors.join('; ')}); keeping current settings`);
      return 'rejected';
    }

    if (next.discordAppId !== this.current.discordAppId) {
      warn('discordAppId changed; restart the daemon to use the new application');
      next.discordAppId = this.current.discordAppId;
    }

    if (JSON.stringify(next) === JSON.stringify(this.current)) return 'unchanged';

    this.current = next;
    this.options.onChange(next);
    return 'applied';
  }
}
