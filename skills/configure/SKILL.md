---
name: configure
description: Set up and configure the Discord Rich Presence plugin
metadata:
  filePattern: "**/config.json"
  bashPattern: "discord.*config|discord.*setup"
---

# Discord Status Configuration

## First-Time Setup

1. **Create a Discord Application** (optional, a default ID is included)
   - Go to https://discord.com/developers/applications
   - Click "New Application" and name it (e.g., "Claude Code")
   - Copy the **Application ID** (also called Client ID)

2. **Upload Rich Presence Assets** (optional)
   - In your Discord Application, go to Rich Presence > Art Assets
   - Upload images named: `claude_code`, `claude_desktop`, `claude_cowork`,
     `claude_chat`, plus `action_edit`, `action_run`, `action_explore`,
     `action_chat`, `action_idle`
   - Recommended size: 1024x1024 PNG

3. **Configure the Plugin**
   - The config file is at `~/.claude/plugins/data/claude-discord-status/config.json`
     (one fixed location — not `$CLAUDE_PLUGIN_DATA`, which is set only for
     plugin hooks and carries a marketplace suffix). Override with
     `CLAUDE_DISCORD_STATUS_DATA_DIR`.
   - Project names and elapsed time are shared by default. Omit `discordAppId` to keep the built-in ID. Example for a custom application:

```json
{
  "discordAppId": "YOUR_APPLICATION_ID",
  "enabled": true,
  "showProjectName": true,
  "showFileName": false,
  "showElapsedTime": true,
  "idleTimeoutSeconds": 300,
  "buttons": []
}
```

4. **Install or update** through the marketplace as shown in the README. The 0.2.0 install ID is `discord-status@claude-discord-status-marketplace`. For upgrades disable the previous plugin ID first. Keep the existing config directory. Build inside the installed version directory with `npm ci --include=dev`, then verify `dist/daemon/index.js` exists. Building a different clone leaves the installed hooks without a daemon.

5. **Restart Claude Code** after reviewing file name sharing and any duplicate manual hooks pointing at old cache paths. Never terminate processes based on the PID file alone.

## Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `discordAppId` | string | Built in | Optional custom Discord application ID |
| `enabled` | boolean | `true` | Enable/disable the plugin |
| `showProjectName` | boolean | `true` | Show project directory name in status |
| `showFileName` | boolean | `false` | Include the edited file's base name (off by default) |
| `showElapsedTime` | boolean | `true` | Show elapsed session time |
| `idleTimeoutSeconds` | number | `300` | Seconds before status shows as idle |
| `buttons` | array | `[]` | Up to 2 clickable buttons (label + url) |

## Applying Changes

The daemon re-reads `config.json` every couple of seconds and applies changes
without a restart. Invalid JSON or a config that fails validation is ignored and
the previous settings stay. Only `discordAppId` needs a daemon restart.

## Troubleshooting

- **Status not showing**: Ensure Discord is running and "Display current activity" is enabled in Discord Settings > Activity Privacy
- **Daemon not starting**: Check that `npm run build` completed successfully
- **Connection errors**: The daemon reconnects automatically every 15 seconds
- **Two daemons / status flickering between sessions**: the hooks are registered
  twice — once as a plugin and once in `~/.claude/settings.json`. Remove one.
  Check with `pgrep -af 'claude-discord-status.*daemon/index.js'`; there should
  be exactly one.
- **Wrong app icon**: detection reads `CLAUDE_CODE_ENTRYPOINT`. Check what the
  session actually has (`echo $CLAUDE_CODE_ENTRYPOINT`) against the table in the
  README. Cowork sessions do not load this plugin at all, so they never appear.
- **Config seems ignored**: confirm the file is at
  `~/.claude/plugins/data/claude-discord-status/config.json`. Before v0.2.0 the
  path depended on how the hooks were registered, so a config could sit in a
  directory the running daemon never read.
- **Seeing what the hooks do**: set `CLAUDE_DISCORD_STATUS_DEBUG=1` and read
  `hook-debug.log` in the data directory. It is off by default and records
  derived facts only, never hook payloads.
