#!/usr/bin/env node

/**
 * PostToolUse hook — updates Discord status based on which tool was used.
 */

import { sendMessage, readStdin } from './lib/ipc-client.mjs';
import { detectAppType } from './lib/app-type.mjs';
import { mapToolToAction } from './lib/presence.mjs';

async function main() {
  const input = await readStdin();
  const sessionId = input.session_id ?? `unknown-${Date.now()}`;
  const toolName = input.tool_name ?? '';
  const toolInput = input.tool_input ?? {};

  const { action, actionCategory, fileName } = mapToolToAction(toolName, toolInput);

  await sendMessage({
    type: 'update',
    sessionId,
    timestamp: Date.now(),
    payload: {
      action,
      actionCategory,
      fileName,
      appType: detectAppType(),
    },
  });
}

main().catch(() => {
  // Hooks should never block Claude Code
});
