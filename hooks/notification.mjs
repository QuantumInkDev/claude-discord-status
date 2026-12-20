#!/usr/bin/env node

/**
 * Notification hook — shows when Claude is blocked on the user, such as a
 * permission prompt. Other notifications leave presence unchanged.
 */

import { sendMessage, readStdin } from './lib/ipc-client.mjs';
import { detectAppType } from './lib/app-type.mjs';
import { mapNotificationToAction } from './lib/presence.mjs';

async function main() {
  const input = await readStdin();
  const status = mapNotificationToAction(input.notification_type);
  if (!status) return;

  const sessionId = input.session_id ?? `unknown-${Date.now()}`;

  await sendMessage({
    type: 'update',
    sessionId,
    timestamp: Date.now(),
    payload: {
      ...status,
      appType: detectAppType(),
    },
  });
}

main().catch(() => {
  // Hooks should never block Claude Code
});
