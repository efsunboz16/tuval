import { PUSH_PLATFORMS } from '@tuval/shared';
import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';
import { createdAt, id } from './columns';

/**
 * The devices that receive a person's pushes (ARCHITECTURE.md §5.8; ROADMAP 8.8). A token
 * belongs to one device; when another account signs in there and registers it, the row
 * moves to that account. `disabledAt` is set when Expo says the device is gone.
 */
export const pushTokens = pgTable(
  'push_tokens',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    platform: text({ enum: PUSH_PLATFORMS }).notNull(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    disabledAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  // The person's working devices, read for every push.
  (table) => [
    index('push_tokens_user_idx')
      .on(table.userId)
      .where(sql`${table.disabledAt} is null`),
  ],
);
