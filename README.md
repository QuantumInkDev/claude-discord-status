# claude-discord-status

[![CI](https://github.com/QuantumInkDev/claude-discord-status/actions/workflows/ci.yml/badge.svg)](https://github.com/QuantumInkDev/claude-discord-status/actions/workflows/ci.yml)

Show your Claude Code, Claude Desktop, or Cowork activity as Discord Rich Presence.

Like the VS Code Discord extension, but for Claude.

## What it shows

- **Which app** you're using (Claude Code, Claude Desktop, Cowork — see [App detection](#app-detection))
- **What you're doing** (editing files, running commands, chatting, exploring code)
- **Project name** and elapsed time
- **Custom buttons** (optional — link to your GitHub, portfolio, etc.)

Nothing you type, no file contents and no paths leave your machine. See
[What is and isn't shared](#what-is-and-isnt-shared).

## Quick Start

### 1. Create a Discord Application

1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Click **New Application** — name it "Claude Code" (or whatever you like)
3. Copy your **Application ID**

### 2. Install the plugin

```bash
# Clone and install (auto-builds via postinstall)
git clone https://github.com/QuantumInkDev/claude-discord-status.git
cd claude-discord-status
npm install

# Install in Claude Code
claude plugin install ./claude-discord-status
```

### 3. Configure

Create `~/.claude/plugins/data/claude-discord-status/config.json`:

```json
{
  "discordAppId": "YOUR_APPLICATION_ID_HERE",
  "enabled": true,
  "showProjectName": true,
  "showFileName": false,
  "showElapsedTime": true,
  "buttons": [
    { "label": "View Project", "url": "https://github.com/you/project" }
  ]
}
```

### 4. Use Claude

That's it. Start a Claude Code session and your Discord status will update automatically.

> **Register the hooks once, not twice.** If you install the plugin *and* also
> copy its hooks into `~/.claude/settings.json`, both copies fire on every
> event. Pick one. (Earlier versions made this much worse: the two copies
> resolved different data directories and ran two daemons against the same
> Discord app. They now share one directory, so a double registration is merely
> wasteful rather than broken.)

## App detection

Which app a session belongs to is read from `CLAUDE_CODE_ENTRYPOINT`, the one
app signal Claude passes down to hook child processes:

| Entrypoint | Shown as |
|------------|----------|
| `claude-desktop`, `claude-desktop-3p`, `desktop_only`, `remote_desktop` | Claude Desktop |
| `local-agent`, `local_agent`, `claude-coworker`, `claude-coworker-terminal`, `remote_cowork`, `remote_cowork_trigger` | Cowork |
| `claude-in-slack`, `claude-in-teams`, `remote_mobile` | Claude Chat |
| anything else (`cli`, `sdk-ts`, `mcp`, `claude-vscode`, third-party harnesses) | Claude Code |

Two caveats worth knowing:

- **Cowork sessions don't run these hooks.** Cowork (local agent mode) keeps its
  own plugin list under `~/Library/Application Support/Claude/`, separate from
  `~/.claude/plugins`, so this plugin is not loaded there. The Cowork mapping is
  in place for when that changes; today it is unreachable in practice.
- **Claude Desktop works.** Claude Code sessions hosted inside the desktop app do
  run the plugin hooks, with `CLAUDE_PLUGIN_ROOT` and `CLAUDE_PLUGIN_DATA` set.

There are no `COWORK_SESSION` or `CLAUDE_DESKTOP` environment variables; earlier
versions looked for them and so reported every Desktop session as Claude Code.

## How it works

```
Claude Code hooks  ──►  Background daemon  ──►  Discord Rich Presence
(session events)        (Node.js process)       (IPC connection)
```

1. **SessionStart** hook spawns a background daemon (if not already running)
2. Hook scripts send status updates to the daemon over a Unix socket
3. The daemon maintains a persistent Discord IPC connection
4. Most-recently-active session wins when multiple terminals are open
5. Daemon auto-shuts down after 5 minutes with no active sessions

Everything lives in one fixed directory,
`~/.claude/plugins/data/claude-discord-status/` — socket, PID lockfile,
`config.json` and the debug log. It is deliberately not `CLAUDE_PLUGIN_DATA`,
which is only set for plugin hooks and carries a marketplace suffix; resolving
it meant two daemons and a config file only one of them could see. Set
`CLAUDE_DISCORD_STATUS_DATA_DIR` to put the files somewhere else.

Only one daemon runs at a time. A second one finds the socket already answering
and exits; a daemon that is alive but no longer reachable is retired by the next
SessionStart hook rather than left holding stale presence.

## Configuration

| Option | Default | Description |
|--------|---------|-------------|
| `discordAppId` | `""` | **Required.** Discord Application ID |
| `enabled` | `true` | Toggle the plugin on/off |
| `showProjectName` | `true` | Display the project directory name |
| `showFileName` | `false` | Include the name of the file being edited |
| `showElapsedTime` | `true` | Show how long the session has been active |
| `idleTimeoutSeconds` | `300` | Seconds before marking session as idle |
| `buttons` | `[]` | Up to 2 clickable buttons with label + url |

`enabled`, `showFileName` and `idleTimeoutSeconds` were documented but ignored
before v0.2.0 — `enabled: false` kept publishing presence, `showFileName` never
took effect, and the idle timeout was pinned at 300s whatever you set.

## What is and isn't shared

Discord receives, at most:

- a generic action (`Editing a file`, `Running a command`, `Exploring codebase`,
  `Chatting with Claude`, `Working`)
- the name of the current directory, if `showProjectName` is on
- the base name of the file being edited, if `showFileName` is on (off by default)
- how long the session has been running, if `showElapsedTime` is on

It never receives prompts, file contents, command lines, tool arguments,
transcript paths or full filesystem paths. The hooks drop those before anything
reaches the daemon.

Debug logging is off unless you set `CLAUDE_DISCORD_STATUS_DEBUG=1`. When on, it
writes derived facts only — never hook payloads — to `hook-debug.log` in the data
directory, and rotates at 256 KB keeping one old copy.

## Discord Asset Setup (Optional)

For custom icons, upload images in your Discord Application under Rich Presence > Art Assets:

**Large images** (app type — displayed as main icon):

| Asset Key | Description | Size |
|-----------|-------------|------|
| `claude_code` | Claude Code logo | 1024x1024 |
| `claude_desktop` | Claude Desktop logo | 1024x1024 |
| `claude_cowork` | Claude Cowork logo | 1024x1024 |
| `claude_chat` | Claude Chat logo | 1024x1024 |

**Small images** (action — displayed as overlay badge):

| Asset Key | Description | Size |
|-----------|-------------|------|
| `action_edit` | Editing files | 1024x1024 |
| `action_run` | Running commands | 1024x1024 |
| `action_explore` | Exploring codebase | 1024x1024 |
| `action_chat` | Chatting | 1024x1024 |
| `action_idle` | Idle | 1024x1024 |

## Requirements

- Node.js 20+
- Discord desktop app running locally
- "Display current activity" enabled in Discord Settings > Activity Privacy

## Cross-platform

Works on macOS, Windows, and Linux — wherever Claude Code and Discord both run.

- **macOS/Linux**: Uses Unix domain sockets
- **Windows**: Uses named pipes

Project names are split on both path separators, so a Windows `cwd` reports
`my-project` rather than the whole `C:\Users\you\my-project`.

## License

MIT - see [LICENSE](LICENSE)

## Credits

Created by [QuantumInkDev](https://github.com/QuantumInkDev)
