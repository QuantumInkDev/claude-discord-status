# claude-discord-status

[![CI](https://github.com/QuantumInkDev/claude-discord-status/actions/workflows/ci.yml/badge.svg)](https://github.com/QuantumInkDev/claude-discord-status/actions/workflows/ci.yml)

Show Claude Code activity from the terminal or Claude Desktop as Discord Rich Presence.

Cowork does not currently load this plugin.

## What it shows

- **Which app** you're using (Claude Code or Claude Desktop — see [App detection](#app-detection))
- **What you're doing** (editing files, running commands, chatting, exploring code)
- **When Claude is waiting on you** (finished replying, or waiting for a permission prompt)
- **Project name** and elapsed time
- **Custom buttons** (optional — link to your GitHub, portfolio, etc.)

The default settings share your project folder name and elapsed time with Discord.
File names are off by default. See [Privacy](PRIVACY.md) before installing.

## Quick Start

Install Node.js 20 or newer and run Discord desktop. The plugin includes a default Discord application ID.

### 1. Install or update

For a new install, run these commands in a terminal.

```sh
claude plugin marketplace add QuantumInkDev/claude-discord-status
claude plugin install discord-status@claude-discord-status-marketplace
```

Upgrading from 0.1.0 requires a one-time switch. Claude Code reserves plugin names starting with `claude-`, so the plugin ID is now `discord-status`. The repository, marketplace and configuration directory keep their original names. Disable the old ID before enabling the new one. If you registered any hooks manually, remove those duplicate registrations before restarting.

```sh
claude plugin disable claude-discord-status@claude-discord-status-marketplace
claude plugin marketplace update claude-discord-status-marketplace
claude plugin install discord-status@claude-discord-status-marketplace
```

### 2. Build in the installed directory

After either path, use the installed plugin directory. The default location for 0.2.0 is below. Adjust it if you use a custom Claude configuration directory.

```sh
cd ~/.claude/plugins/cache/claude-discord-status-marketplace/discord-status/0.2.0
npm ci --include=dev
```

The install script builds `dist/daemon/index.js`. If you have disabled install scripts, run `npm run build` there too.

### 3. Check your settings

To hide your project name, create or edit `~/.claude/plugins/data/claude-discord-status/config.json` before restarting Claude Code. A minimal example follows.

```json
{ "showProjectName": false }
```

If upgrading, check for a config in the old marketplace-specific data directory. Copy your preferences to the location above if needed. In particular, `showFileName: true` now shares edited file names. Existing logs from earlier versions remain on disk.

### 4. Restart Claude Code

Let any previous daemon exit before starting a new session. Use the [Discord Developer Portal](https://discord.com/developers/applications) only if you want to supply your own application ID and artwork.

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
2. Hook scripts send status updates to the daemon over a Unix socket (a named pipe on Windows)
3. **Stop** and **Notification** hooks switch the status to waiting once Claude
   finishes replying or stops at a permission prompt
4. The daemon maintains a persistent Discord IPC connection
5. Most-recently-active session wins when multiple terminals are open
6. Daemon auto-shuts down after 5 minutes with no active sessions

Everything lives in one fixed directory,
`~/.claude/plugins/data/claude-discord-status/` — socket, PID lockfile,
`config.json` and the debug log. It is deliberately not `CLAUDE_PLUGIN_DATA`,
which is only set for plugin hooks and carries a marketplace suffix; resolving
it meant two daemons and a config file only one of them could see. Set
`CLAUDE_DISCORD_STATUS_DATA_DIR` to put the files somewhere else.

The daemon that binds the socket owns it. Other starters exit. If a new daemon replaces an unreachable one, the old daemon checks the owner and exits on its next maintenance pass. Hooks never terminate a process based on a saved PID.

## Configuration

| Option | Default | Description |
|--------|---------|-------------|
| `discordAppId` | Built in | Override with your own Discord Application ID |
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
  `Chatting with Claude`, `Working`, `Waiting for input`, `Waiting for approval`,
  `Waiting for an answer`). Notification text is never forwarded, since it can
  name the tool or command waiting for approval.
- the name of the current directory, if `showProjectName` is on
- the base name of the file being edited, if `showFileName` is on (off by default)
- how long the session has been running, if `showElapsedTime` is on
- labels and URLs of any buttons you configure

The hooks extract activity metadata locally. Prompt text, file contents and command lines are excluded from presence updates.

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
