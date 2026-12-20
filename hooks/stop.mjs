#!/usr/bin/env node

/**
 * Stop hook — Claude has finished responding, so show that it is waiting for
 * the user instead of leaving the last tool's action up until the session goes
 * idle.
 */

import { sendMessage, readStdin } from './lib/ipc-client.mjs';
import { detectAppType } from './lib/app-type.mjs';
import { WAITING_FOR_INPUT } from './lib/presence.mjs';

async function main() {
  const input = await readStdin();
  const sessionId = input.session_id ?? `unknown-${Date.now()}`;

  await sendMessage({
    type: 'update',
    sessionId,
    timestamp: Date.now(),
    payload: {
      ...WAITING_FOR_INPUT,
      appType: detectAppType(),
    },
  });
}

main().catch(() => {
  // Hooks should never block Claude Code
});
