import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigWatcher } from './config-watcher.js';
import { loadConfig, readConfigFile, defaultConfig } from './config.js';
import type { PluginConfig } from '../shared/types.js';

let dir: string;
let configPath: string;

function writeConfig(value: unknown): void {
  writeFileSync(configPath, typeof value === 'string' ? value : JSON.stringify(value), 'utf-8');
}

function makeWatcher(initial: PluginConfig = loadConfig(configPath)) {
  const onChange = vi.fn<(config: PluginConfig) => void>();
  const onWarning = vi.fn<(message: string) => void>();
  const watcher = new ConfigWatcher({ configPath, initial, onChange, onWarning, intervalMs: 50 });
  return { watcher, onChange, onWarning };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'discord-status-config-'));
  configPath = join(dir, 'config.json');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('readConfigFile', () => {
  it('reports a missing file as missing, not as an error', () => {
    expect(readConfigFile(configPath)).toEqual({ status: 'missing' });
  });

  it('reports unparseable JSON as invalid', () => {
    writeConfig('{ "showProjectName": false,');
    expect(readConfigFile(configPath).status).toBe('invalid');
  });

  it('reports a non-object as invalid', () => {
    writeConfig('[]');
    expect(readConfigFile(configPath).status).toBe('invalid');
  });

  it('merges a valid file over the defaults', () => {
    writeConfig({ showProjectName: false });
    const result = readConfigFile(configPath);
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.config.showProjectName).toBe(false);
      expect(result.config.showElapsedTime).toBe(true);
    }
  });

  it('leaves loadConfig falling back to defaults, as before', () => {
    writeConfig('not json');
    expect(loadConfig(configPath)).toEqual(defaultConfig());
  });
});

describe('ConfigWatcher.reload', () => {
  it('applies a changed setting', () => {
    const { watcher, onChange } = makeWatcher();
    writeConfig({ showProjectName: false });

    expect(watcher.reload()).toBe('applied');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0].showProjectName).toBe(false);
    expect(watcher.getConfig().showProjectName).toBe(false);
  });

  it('does nothing when the effective config is the same', () => {
    writeConfig({ showProjectName: false });
    const { watcher, onChange } = makeWatcher();
    writeConfig({ showProjectName: false });

    expect(watcher.reload()).toBe('unchanged');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the current settings when the file is half-written', () => {
    writeConfig({ showProjectName: false });
    const { watcher, onChange, onWarning } = makeWatcher();
    writeConfig('{ "showProjectName": fal');

    expect(watcher.reload()).toBe('rejected');
    expect(onChange).not.toHaveBeenCalled();
    expect(watcher.getConfig().showProjectName).toBe(false);
    expect(onWarning.mock.calls[0]?.[0]).toContain('keeping current settings');
  });

  it('keeps the current settings when the file fails validation', () => {
    const { watcher, onChange, onWarning } = makeWatcher();
    writeConfig({
      buttons: [
        { label: 'A', url: 'https://a.example' },
        { label: 'B', url: 'https://b.example' },
        { label: 'C', url: 'https://c.example' },
      ],
    });

    expect(watcher.reload()).toBe('rejected');
    expect(onChange).not.toHaveBeenCalled();
    expect(onWarning.mock.calls[0]?.[0]).toContain('2 buttons');
  });

  it('returns to the defaults when the file is deleted', () => {
    writeConfig({ showElapsedTime: false });
    const { watcher, onChange } = makeWatcher();
    unlinkSync(configPath);

    expect(watcher.reload()).toBe('applied');
    expect(onChange.mock.calls[0]?.[0]).toEqual(defaultConfig());
  });

  it('keeps the connected discordAppId and asks for a restart', () => {
    const { watcher, onChange, onWarning } = makeWatcher();
    const originalId = watcher.getConfig().discordAppId;
    writeConfig({ discordAppId: '999', enabled: false });

    expect(watcher.reload()).toBe('applied');
    expect(onChange.mock.calls[0]?.[0].discordAppId).toBe(originalId);
    expect(onChange.mock.calls[0]?.[0].enabled).toBe(false);
    expect(onWarning.mock.calls[0]?.[0]).toContain('restart');
  });

  it('reports only the restart when discordAppId is the sole change', () => {
    const { watcher, onChange, onWarning } = makeWatcher();
    writeConfig({ discordAppId: '999' });

    expect(watcher.reload()).toBe('unchanged');
    expect(onChange).not.toHaveBeenCalled();
    expect(onWarning).toHaveBeenCalledTimes(1);
  });
});

describe('ConfigWatcher.start', () => {
  it('picks up an edit to the file on disk', async () => {
    writeConfig({ showProjectName: true });
    const { watcher, onChange } = makeWatcher();
    watcher.start();
    try {
      // Let the first poll record a baseline, then change size and mtime.
      await new Promise((done) => setTimeout(done, 150));
      writeConfig({ showProjectName: false, showFileName: true });
      await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 3000, interval: 50 });
      expect(watcher.getConfig().showFileName).toBe(true);
    } finally {
      watcher.stop();
    }
  });

  it('picks up a config file created after the daemon started', async () => {
    const { watcher, onChange } = makeWatcher();
    watcher.start();
    try {
      await new Promise((done) => setTimeout(done, 150));
      writeConfig({ enabled: false });
      await vi.waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 3000, interval: 50 });
      expect(watcher.getConfig().enabled).toBe(false);
    } finally {
      watcher.stop();
    }
  });

  it('stops reacting after stop()', async () => {
    const { watcher, onChange } = makeWatcher();
    watcher.start();
    watcher.stop();
    writeConfig({ enabled: false });
    await new Promise((done) => setTimeout(done, 300));
    expect(onChange).not.toHaveBeenCalled();
  });
});
