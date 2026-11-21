import {
  notificationSchema,
  type Notification,
  type NotificationsQuery,
  type ReadNotificationsInput,
} from '@tuval/shared';
import { z } from 'zod';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { Actor } from '../../lib/session';
import { countUnread, listNotificationsPage, markRead, type NotificationRow } from './repository';

/**
 * Reading one's notifications (ROADMAP 6.8). Everyone sees only their own; there is no
 * role to check beyond being signed in.
 */

function signedIn(actor: Actor | null): Actor {
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  return actor;
}

/** A stored row as the list shows it; a row whose payload no longer parses is left out. */
function toNotification(row: NotificationRow): Notification | null {
  const parsed = notificationSchema.safeParse({
    id: row.id,
    type: row.type,
    payload: row.payload,
    read: row.readAt !== null,
    createdAt: row.createdAt.toISOString(),
  });
  return parsed.success ? parsed.data : null;
}

/** GET /notifications: newest first, with the unread count. */
export async function listNotifications(db: Db, actor: Actor | null, query: NotificationsQuery) {
  const { userId } = signedIn(actor);
  const after = query.cursor && z.uuid().safeParse(query.cursor).success ? query.cursor : null;
  const rows = await listNotificationsPage(db, userId, after, query.limit);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.flatMap((row) => toNotification(row) ?? []),
    nextCursor: rows.length > query.limit && last ? last.id : null,
    unreadCount: await countUnread(db, userId),
  };
}

/** POST /notifications/read */
export async function readNotifications(
  db: Db,
  actor: Actor | null,
  input: ReadNotificationsInput,
  now = new Date(),
): Promise<{ unreadCount: number }> {
  const { userId } = signedIn(actor);
  await markRead(db, userId, 'all' in input ? 'all' : input.ids, now);
  return { unreadCount: await countUnread(db, userId) };
}

/** For GET /me: the bell's count. */
export function unreadNotifications(db: Db, userId: string): Promise<number> {
  return countUnread(db, userId);
}
