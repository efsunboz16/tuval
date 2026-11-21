import type { NotificationType } from '@tuval/shared';
import { and, count, desc, eq, inArray, isNull, lt, sql, type SQL } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { notifications } from '../../db/schema';

/** In-app notifications (ROADMAP 6.8, ARCHITECTURE.md §5.8). */

export type NotificationRow = typeof notifications.$inferSelect;

/** The most people one event notifies at once (a club's members). */
export const FAN_OUT_MAX = 5000;

export interface NewNotification {
  userId: string;
  type: NotificationType;
  payload: Record<string, unknown>;
}

export async function insertNotifications(db: Db, rows: NewNotification[]): Promise<void> {
  if (rows.length === 0) return;
  await db.insert(notifications).values(rows);
}

/**
 * One notification for each user `recipients` selects (a subquery returning `user_id`),
 * written by the database in a single statement.
 */
export async function insertNotificationsFor(
  db: Db,
  recipients: SQL,
  type: NotificationType,
  payload: Record<string, unknown>,
): Promise<number> {
  const result = await db.execute(sql`
    insert into ${notifications} (user_id, type, payload)
    select recipient.user_id, ${type}, ${JSON.stringify(payload)}::jsonb
    from (${recipients}) as recipient
    limit ${FAN_OUT_MAX}
  `);
  return result.rowCount ?? 0;
}

/**
 * A page of the person's notifications, newest first: ids are UUIDv7, ordered by when they
 * were made, so the last id seen is the cursor. One extra row tells if more follow.
 */
export async function listNotificationsPage(
  db: Db,
  userId: string,
  afterId: string | null,
  limit: number,
): Promise<NotificationRow[]> {
  return db
    .select()
    .from(notifications)
    .where(
      and(eq(notifications.userId, userId), afterId ? lt(notifications.id, afterId) : undefined),
    )
    .orderBy(desc(notifications.id))
    .limit(limit + 1);
}

export async function countUnread(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.total ?? 0;
}

/** Marks the person's own notifications read: these, or all. Others' ids are ignored. */
export async function markRead(
  db: Db,
  userId: string,
  ids: string[] | 'all',
  now: Date,
): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: now })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.readAt),
        ids === 'all' ? undefined : inArray(notifications.id, ids),
      ),
    );
}
