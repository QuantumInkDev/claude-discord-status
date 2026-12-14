import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StateManager } from './state-manager.js';
import type { PluginConfig, HookMessage, DiscordActivity } from '../shared/types.js';

function makeConfig(overrides?: Partial<PluginConfig>): PluginConfig {
  return {
    discordAppId: 'test-app-id',
    enabled: true,
    showProjectName: true,
    showFileName: false,
    showElapsedTime: true,
    idleTimeoutSeconds: 300,
    buttons: [],
    ...overrides,
  };
}

function makeMessage(overrides?: Partial<HookMessage>): HookMessage {
  return {
    type: 'register',
    sessionId: 'session-1',
    timestamp: Date.now(),
    payload: {
      appType: 'code',
      project: 'my-project',
      action: 'Starting session',
      actionCategory: 'idle',
    },
    ...overrides,
  };
}

describe('StateManager', () => {
  let lastActivity: DiscordActivity | null | undefined;
  let stateManager: StateManager;

  beforeEach(() => {
    vi.useFakeTimers();
    lastActivity = undefined;
    stateManager = new StateManager(makeConfig(), (activity) => {
      lastActivity = activity;
    });
  });

  afterEach(() => {
    stateManager.destroy();
    vi.useRealTimers();
  });

  it('registers a session and emits activity', () => {
    stateManager.handleMessage(makeMessage());

    // Activity should be emitted immediately (first update, no rate limit)
    expect(lastActivity).not.toBeUndefined();
    expect(lastActivity?.details).toBe('Starting session');
    expect(lastActivity?.state).toBe('Working in my-project');
    expect(lastActivity?.largeImageKey).toBe('claude_code');
  });

  it('updates session action', () => {
    stateManager.handleMessage(makeMessage());

    // Advance past rate limit
    vi.advanceTimersByTime(16_000);

    stateManager.handleMessage(makeMessage({
      type: 'update',
      payload: {
        action: 'Editing index.ts',
        actionCategory: 'editing',
      },
    }));

    expect(lastActivity?.details).toBe('Editing index.ts');
  });

  it('deregisters a session and clears activity', () => {
    stateManager.handleMessage(makeMessage());
    vi.advanceTimersByTime(16_000);

    stateManager.handleMessage(makeMessage({
      type: 'deregister',
      payload: {},
    }));

    expect(lastActivity).toBeNull();
  });

  it('selects most-recently-active session', () => {
    const now = Date.now();

    stateManager.handleMessage(makeMessage({
      sessionId: 'session-1',
      timestamp: now,
      payload: {
        appType: 'code',
        project: 'project-a',
        action: 'Editing a.ts',
        actionCategory: 'editing',
      },
    }));

    vi.advanceTimersByTime(16_000);

    stateManager.handleMessage(makeMessage({
      type: 'register',
      sessionId: 'session-2',
      timestamp: now + 1000,
      payload: {
        appType: 'desktop',
        project: 'project-b',
        action: 'Chatting',
        actionCategory: 'chatting',
      },
    }));

    // Session 2 is more recent, should be displayed
    expect(lastActivity?.details).toBe('Chatting');
    expect(lastActivity?.largeImageKey).toBe('claude_desktop');
  });

  it('rate-limits updates to 15 seconds', () => {
    const callback = vi.fn();
    const sm = new StateManager(makeConfig(), callback);

    // First message — should emit immediately
    sm.handleMessage(makeMessage({ timestamp: Date.now() }));
    expect(callback).toHaveBeenCalledTimes(1);

    // Second message within 15s — should NOT emit yet
    sm.handleMessage(makeMessage({
      type: 'update',
      timestamp: Date.now(),
      payload: { action: 'Editing file.ts', actionCategory: 'editing' },
    }));
    expect(callback).toHaveBeenCalledTimes(1);

    // Advance past rate limit
    vi.advanceTimersByTime(16_000);
    expect(callback).toHaveBeenCalledTimes(2);

    sm.destroy();
  });

  it('hides project name when config says so', () => {
    const sm = new StateManager(
      makeConfig({ showProjectName: false }),
      (activity) => { lastActivity = activity; },
    );

    sm.handleMessage(makeMessage());
    expect(lastActivity?.state).toBeUndefined();

    sm.destroy();
  });

  it('hides elapsed time when config says so', () => {
    const sm = new StateManager(
      makeConfig({ showElapsedTime: false }),
      (activity) => { lastActivity = activity; },
    );

    sm.handleMessage(makeMessage());
    expect(lastActivity?.startTimestamp).toBeUndefined();

    sm.destroy();
  });

  it('includes buttons from config', () => {
    const sm = new StateManager(
      makeConfig({
        buttons: [{ label: 'GitHub', url: 'https://github.com' }],
      }),
      (activity) => { lastActivity = activity; },
    );

    sm.handleMessage(makeMessage());
    expect(lastActivity?.buttons).toHaveLength(1);
    expect(lastActivity?.buttons?.[0]?.label).toBe('GitHub');

    sm.destroy();
  });

  it('implicitly registers on update for unknown session', () => {
    stateManager.handleMessage(makeMessage({
      type: 'update',
      sessionId: 'new-session',
      payload: {
        appType: 'code',
        project: 'project-x',
        action: 'Editing foo.ts',
        actionCategory: 'editing',
      },
    }));

    expect(lastActivity?.details).toBe('Editing foo.ts');
    expect(stateManager.getSessionCount()).toBe(1);
  });

  it('reports correct session count', () => {
    expect(stateManager.getSessionCount()).toBe(0);
    expect(stateManager.hasActiveSessions()).toBe(false);

    stateManager.handleMessage(makeMessage({ sessionId: 'a' }));
    expect(stateManager.getSessionCount()).toBe(1);
    expect(stateManager.hasActiveSessions()).toBe(true);

    stateManager.handleMessage(makeMessage({ sessionId: 'b', type: 'register' }));
    expect(stateManager.getSessionCount()).toBe(2);
  });

  it('stores ownerPid from register message', () => {
    stateManager.handleMessage(makeMessage({
      payload: {
        appType: 'code',
        project: 'test',
        action: 'Starting',
        actionCategory: 'idle',
        ownerPid: 12345,
      },
    }));

    expect(stateManager.getSessionCount()).toBe(1);
  });

  it('prunes sessions whose owner PID is dead', () => {
    // Register with a PID that definitely doesn't exist
    stateManager.handleMessage(makeMessage({
      sessionId: 'dead-session',
      payload: {
        appType: 'code',
        project: 'test',
        action: 'Starting',
        actionCategory: 'idle',
        ownerPid: 999999999,
      },
    }));

    expect(stateManager.getSessionCount()).toBe(1);

    // Advance past rate limit so the clear activity can be emitted
    vi.advanceTimersByTime(16_000);

    stateManager.pruneDeadSessions();

    expect(stateManager.getSessionCount()).toBe(0);
    // Need to flush the rate-limited update
    vi.advanceTimersByTime(16_000);
    expect(lastActivity).toBeNull();
  });

  it('keeps sessions whose owner PID is alive', () => {
    // Use our own PID — guaranteed alive
    stateManager.handleMessage(makeMessage({
      sessionId: 'alive-session',
      payload: {
        appType: 'code',
        project: 'test',
        action: 'Starting',
        actionCategory: 'idle',
        ownerPid: process.pid,
      },
    }));

    vi.advanceTimersByTime(16_000);
    stateManager.pruneDeadSessions();

    expect(stateManager.getSessionCount()).toBe(1);
  });

  it('keeps sessions without ownerPid (falls back to idle timeout)', () => {
    stateManager.handleMessage(makeMessage({
      sessionId: 'no-pid-session',
      payload: {
        appType: 'code',
        project: 'test',
        action: 'Starting',
        actionCategory: 'idle',
      },
    }));

    stateManager.pruneDeadSessions();

    // Should NOT be pruned — no PID to check
    expect(stateManager.getSessionCount()).toBe(1);
  });
});

describe('StateManager config options', () => {
  function build(config: Partial<PluginConfig>, payload: Partial<HookMessage['payload']> = {}) {
    const manager = new StateManager(makeConfig(config), () => {});
    manager.handleMessage(
      makeMessage({ payload: { ...makeMessage().payload, ...payload } }),
    );
    return manager;
  }

  describe('enabled', () => {
    it('shows nothing at all when disabled', () => {
      expect(build({ enabled: false }).buildActivity()).toBeNull();
    });

    it('shows the session when enabled', () => {
      expect(build({ enabled: true }).buildActivity()).not.toBeNull();
    });

    it('stops showing the session when disabled at runtime', () => {
      const manager = build({ enabled: true });
      expect(manager.buildActivity()).not.toBeNull();

      manager.updateConfig(makeConfig({ enabled: false }));
      expect(manager.buildActivity()).toBeNull();
    });
  });

  describe('showFileName', () => {
    const editing = { action: 'Editing a file', actionCategory: 'editing', fileName: 'index.ts' } as const;

    it('keeps the file name out of the activity by default', () => {
      const activity = build({ showFileName: false }, editing).buildActivity();
      expect(activity?.details).toBe('Editing a file');
      expect(activity?.details).not.toContain('index.ts');
    });

    it('includes the file name when the user asks for it', () => {
      expect(build({ showFileName: true }, editing).buildActivity()?.details).toBe(
        'Editing index.ts',
      );
    });

    it('falls back to the plain action when no file name was sent', () => {
      const activity = build(
        { showFileName: true },
        { action: 'Editing a file', actionCategory: 'editing' },
      ).buildActivity();
      expect(activity?.details).toBe('Editing a file');
    });

    it('does not apply a stale file name to a non-editing action', () => {
      const manager = build({ showFileName: true }, editing);
      manager.handleMessage(
        makeMessage({
          type: 'update',
          payload: { action: 'Running a command', actionCategory: 'running' },
        }),
      );
      expect(manager.buildActivity()?.details).toBe('Running a command');
    });
  });

  describe('idleTimeoutSeconds', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('drops a session once its configured idle timeout passes', () => {
      const manager = build({ idleTimeoutSeconds: 60 });
      expect(manager.getSessionCount()).toBe(1);

      vi.advanceTimersByTime(30_000);
      manager.pruneIdleSessions();
      expect(manager.getSessionCount()).toBe(1);

      vi.advanceTimersByTime(31_000);
      manager.pruneIdleSessions();
      expect(manager.getSessionCount()).toBe(0);
    });

    it('keeps a session alive past the five-minute default when configured longer', () => {
      const manager = build({ idleTimeoutSeconds: 1800 });

      vi.advanceTimersByTime(10 * 60 * 1000);
      manager.pruneIdleSessions();
      expect(manager.getSessionCount()).toBe(1);
    });

    it('falls back to the default for a nonsensical timeout', () => {
      const manager = build({ idleTimeoutSeconds: 0 });

      vi.advanceTimersByTime(4 * 60 * 1000);
      manager.pruneIdleSessions();
      expect(manager.getSessionCount()).toBe(1);

      vi.advanceTimersByTime(2 * 60 * 1000);
      manager.pruneIdleSessions();
      expect(manager.getSessionCount()).toBe(0);
    });
  });
});
