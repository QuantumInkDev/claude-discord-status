# Privacy for Claude Discord Status

Updated December 13, 2026 for version 0.2.0

## What other people can see

When enabled, the plugin sends activity to the Discord desktop app over a local connection. Discord can display the activity to others according to your Discord settings. Check those settings before using it with a private project.

By default, activity includes the app, a general action such as editing or chatting, the project folder name and elapsed time. File names are hidden unless you enable `showFileName`. You can also add up to two buttons with labels and URLs. Choose names and links you are comfortable sharing.

Set `showProjectName` or `showElapsedTime` to false to hide those details. Set `enabled` to false to disable presence updates. The plugin has a built-in application ID and works without a custom configuration file. See [configuration](README.md#configuration).

## What stays local

Claude Code passes event data to local hook scripts. They extract the session ID, time, process ID, app, project folder, action and, for edits, the base file name when available. They send that metadata to a local background process over a Unix socket or Windows named pipe. Display settings are applied before sending activity to Discord. The startup message to Claude Code includes the project and session ID.

The plugin does not include prompts, file contents, transcripts or command lines in presence updates. It has no analytics service. Discord handles the activity it receives under its [privacy policy](https://discord.com/privacy).

## Local storage

Session state lives in memory while the background process runs. Configuration persists in `config.json`. The default directory is `~/.claude/plugins/data/claude-discord-status/`, overridable with `CLAUDE_DISCORD_STATUS_DATA_DIR`. The process also uses a PID file and a local socket or pipe.

Debug logging is off by default. If enabled with `CLAUDE_DISCORD_STATUS_DEBUG=1`, startup diagnostics in `hook-debug.log` can include timestamps, entrypoint, app type, startup state and errors. The log rotates after 256 KiB with one older copy. Logs can remain after a session ends. Earlier versions could log local transcript paths. Upgrading does not erase existing logs, including those in older marketplace-specific directories.

## Contact

For questions, [open an issue](https://github.com/QuantumInkDev/claude-discord-status/issues). Keep private details and raw logs out of public issues.
