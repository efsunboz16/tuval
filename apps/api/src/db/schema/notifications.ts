import { NOTIFICATION_TYPES } from '@tuval/shared';
import { desc, sql } from 'drizzle-orm';
import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';
import { createdAt, id } from './columns';

/**
 * In-app notifications (ARCHITECTURE.md §5.8; ROADMAP 6.8). The payload holds what the
 * line shows, as it was when written (`notificationPayloadSchemas`).
 */
export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    type: text({ enum: NOTIFICATION_TYPES }).notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull(),
    readAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    // The person's list, newest first.
    index('notifications_user_idx').on(table.userId, desc(table.createdAt), desc(table.id)),
    // Their unread count (the header's bell).
    index('notifications_unread_idx')
      .on(table.userId)
      .where(sql`${table.readAt} is null`),
  ],
);
