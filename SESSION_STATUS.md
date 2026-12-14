# Session Status

**Last Updated**: 2026-12-13
**Current Version**: v0.2.0
**Current Phase**: Release — v0.2.0 GitHub and marketplace update

## What's Done

### Earlier (Mar–Apr 2026)
- Daemon + hooks architecture, Discord RPC verified live (all icon combos)
- 9 Discord assets uploaded (4 large + 5 small)
- GitHub Actions CI (Node 20 + 22), LICENSE, PRIVACY.md, `files` field
- Pushed to GitHub: https://github.com/QuantumInkDev/claude-discord-status

### This session (2026-12-13) — v0.2.0
Verified the plugin against the apps actually installed here (Claude Desktop
19.9903.1, Claude Code 2.1.346) and fixed what had gone stale.

- **App detection rewritten.** `COWORK_SESSION` and `CLAUDE_DESKTOP` do not
  exist. Detection now reads `CLAUDE_CODE_ENTRYPOINT`, mapped from the entrypoint
  registry shipped in both binaries. Every Claude Desktop session had been
  reported as Claude Code since the plugin shipped.
- **Single daemon.** The hooks resolved their data directory from
  `CLAUDE_PLUGIN_DATA`, which is set only for plugin hooks and carries a
  marketplace suffix. Registered as a plugin *and* in `settings.json`, that gave
  two directories, two sockets, two daemons on one Discord app, and a
  `config.json` only one of them could read. One fixed directory now, overridable
  with `CLAUDE_DISCORD_STATUS_DATA_DIR`. A second daemon finds the socket live
  and exits; a displaced daemon checks ownership and exits on its next maintenance pass.
- **PostToolUse payload.** The hook read `input.hook_input.tool_input`; Claude
  sends `tool_input` at the top level, so file names never resolved.
- **Three config options were dead.** `enabled`, `showFileName` and
  `idleTimeoutSeconds` were documented but never read. All three now work, and
  the file name travels separately from the action text so `showFileName: false`
  (the default) genuinely keeps it out of Discord.
- **Windows project names.** `cwd.split('/').pop()` returns a Windows path
  unchanged, so the whole `C:\Users\...` path was reported as the project.
- **Debug log.** Was unbounded (1 MB, 8 months of transcript paths) and always
  on. Now opt-in via `CLAUDE_DISCORD_STATUS_DEBUG=1`, rotates at 256 KB, and
  logs derived facts only — never hook payloads.
- **Tests: 37 → 119.** The four detection tests were synthetic: they set the env
  vars themselves and asserted the function read them back, which is why nothing
  caught the above. Replaced with the real entrypoint table, end-to-end tests
  that run the actual hook scripts against a socket, and parity tests pinning
  `hooks/lib/*.mjs` to their `src/shared` counterparts.
- Docs updated: README (app detection, data dir, what is and isn't shared),
  configure skill (troubleshooting), CLAUDE.md / AGENTS.md headers.

## CONTINUE HERE
- Verify the v0.2.0 tag, GitHub release and installed cache build before updating a running installation.
- Regression tests cover concurrent binding, preserving ordinary files and avoiding signals to recycled PIDs. All 121 tests passed on Node 20, 22 and 26. Both manifests validate. For 0.1.0 upgrades disable the old plugin ID and install `discord-status@claude-discord-status-marketplace`.
- Polish for official plugin marketplace submission

## Known Issues
- **Cowork does not load this plugin.** Cowork / local agent mode keeps its own
  plugin list under `~/Library/Application Support/Claude/local-agent-mode-sessions/`,
  separate from `~/.claude/plugins`. The Cowork entrypoint mapping is in place but
  unreachable until that changes. Not fixable from inside the plugin.
- Install still needs `npm ci --include=dev` in the plugin cache dir — Claude Code does not
  reliably run `postinstall`. Shipping a prebuilt `dist/` is the likely fix
  (`dist/` is currently gitignored).
- Before switching from 0.1.0, check for manually registered hooks that point at the old version-specific cache path. Avoid duplicate registrations.
- Discord asset keys have not been re-verified against the Discord application
  this session (would need API credentials).

## Architecture Notes
- Data dir: `~/.claude/plugins/data/claude-discord-status/` — socket, PID, config, log
- IPC: Unix socket (named pipe on Windows); hooks fail silently if the daemon is down
- Rate limit: 15s (Discord enforced), daemon-side buffering
- Multi-session: most-recently-active wins
- Daemon self-terminates after 5 min with no active sessions
- Discord App ID: `1488323365642047630`
