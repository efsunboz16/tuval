import type { PushPlatform } from '@tuval/shared';
import { and, asc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { notifications, pushTokens } from '../../db/schema';

/** Devices that receive pushes (ROADMAP 8.8, ARCHITECTURE.md §5.8). */

/**
 * The device is the person's now: a token seen before (another account on the same
 * phone, or a device Expo had given up on) moves to them and works again.
 */
export async function upsertPushToken(
  db: Db,
  userId: string,
  token: string,
  platform: PushPlatform,
  now: Date,
): Promise<void> {
  await db
    .insert(pushTokens)
    .values({ userId, token, platform, lastSeenAt: now })
    .onConflictDoUpdate({
      target: pushTokens.token,
      set: { userId, platform, lastSeenAt: now, disabledAt: null },
    });
}

/** Removes the token if it is the person's; someone else's is left alone. */
export async function deletePushToken(db: Db, userId: string, token: string): Promise<void> {
  await db
    .delete(pushTokens)
    .where(and(eq(pushTokens.userId, userId), eq(pushTokens.token, token)));
}

/** The working devices of these people. */
export function activeTokensOf(db: Db, userIds: string[]) {
  if (userIds.length === 0) return Promise.resolve([]);
  return db
    .select({ userId: pushTokens.userId, token: pushTokens.token })
    .from(pushTokens)
    .where(and(inArray(pushTokens.userId, userIds), isNull(pushTokens.disabledAt)));
}

/** Expo said these devices are gone. */
export async function disableTokens(db: Db, tokens: string[], now: Date): Promise<void> {
  if (tokens.length === 0) return;
  await db
    .update(pushTokens)
    .set({ disabledAt: now })
    .where(and(inArray(pushTokens.token, tokens), isNull(pushTokens.disabledAt)));
}

/**
 * Notifications older than `before` that were never pushed are let go: a push about
 * something long past (the worker was down) is noise.
 */
export async function skipStaleNotifications(db: Db, before: Date, now: Date): Promise<void> {
  await db
    .update(notifications)
    .set({ pushedAt: now })
    .where(and(isNull(notifications.pushedAt), lt(notifications.createdAt, before)));
}

/**
 * Takes the oldest notifications not yet pushed and marks them pushed in one statement,
 * before sending: a crash then loses a push rather than sending it twice, and two
 * workers never take the same row.
 */
export async function claimUnpushed(db: Db, now: Date, limit: number) {
  const waiting = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(isNull(notifications.pushedAt))
    .orderBy(asc(notifications.createdAt))
    .limit(limit)
    .for('update', { skipLocked: true });
  return db
    .update(notifications)
    .set({ pushedAt: now })
    .where(inArray(notifications.id, sql`(${waiting})`))
    .returning();
}
