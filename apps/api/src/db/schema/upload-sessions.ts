import { UPLOAD_SESSION_STATUSES } from '@tuval/shared';
import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';
import { createdAt, id } from './columns';

/**
 * The QR upload bridge (ARCHITECTURE.md §5.5, §8.2; ROADMAP 7.1). The token itself is
 * only ever in the QR code; the row keeps its SHA-256. `expiresAt` is creation + 10
 * minutes, moved to claim + 30 minutes when the phone claims it.
 */
export const uploadSessions = pgTable(
  'upload_sessions',
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    /** Hex SHA-256 of the token. */
    tokenHash: text().notNull().unique(),
    status: text({ enum: UPLOAD_SESSION_STATUSES }).notNull().default('pending'),
    claimedAt: timestamp({ withTimezone: true }),
    completedAt: timestamp({ withTimezone: true }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    /** Works drafted for the session, in order. */
    artworkIds: uuid()
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** The browser that opened it (for the person's own list later), cut to 300 characters. */
    userAgent: text(),
    createdAt: createdAt(),
  },
  // A person's open sessions (the limit of three), and the sweep of expired ones.
  (table) => [
    index('upload_sessions_user_idx').on(table.userId, table.status),
    index('upload_sessions_open_idx')
      .on(table.expiresAt)
      .where(sql`${table.status} in ('pending', 'claimed')`),
  ],
);
