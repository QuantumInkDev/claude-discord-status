---
name: configure
description: Set up and configure the Discord Rich Presence plugin
metadata:
  filePattern: "**/config.json"
  bashPattern: "discord.*config|discord.*setup"
---

# Discord Status Configuration

## First-Time Setup

1. **Create a Discord Application**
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
   - Set your Discord Application ID:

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

4. **Build the Plugin**
   ```bash
   cd <plugin-directory>
   npm install
   npm run build
   ```

5. **Install the Plugin**
   ```
   /plugin install ./path/to/claude-discord-status
   ```

## Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `discordAppId` | string | `""` | **Required.** Your Discord Application ID |
| `enabled` | boolean | `true` | Enable/disable the plugin |
| `showProjectName` | boolean | `true` | Show project directory name in status |
| `showFileName` | boolean | `false` | Include the edited file's base name (off by default) |
| `showElapsedTime` | boolean | `true` | Show elapsed session time |
| `idleTimeoutSeconds` | number | `300` | Seconds before status shows as idle |
| `buttons` | array | `[]` | Up to 2 clickable buttons (label + url) |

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
