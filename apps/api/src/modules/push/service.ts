import type { RegisterPushTokenInput, RemovePushTokenInput } from '@tuval/shared';

import type { Db } from '../../db/client';
import { assertCan } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import { deletePushToken, upsertPushToken } from './repository';

/** Turning pushes on and off for one device (ROADMAP 8.8). */

const PLATFORM = { type: 'platform' } as const;

/** PUT /me/push-tokens: the app calls it whenever it opens with pushes on. */
export async function registerPushToken(
  db: Db,
  actor: Actor | null,
  input: RegisterPushTokenInput,
  now = new Date(),
): Promise<void> {
  assertCan(actor, 'push.register', PLATFORM);
  await upsertPushToken(db, actor.userId, input.token, input.platform, now);
}

/** DELETE /me/push-tokens: pushes turned off on the device, or signing out there. */
export async function removePushToken(
  db: Db,
  actor: Actor | null,
  input: RemovePushTokenInput,
): Promise<void> {
  assertCan(actor, 'push.unregister', PLATFORM);
  await deletePushToken(db, actor.userId, input.token);
}
