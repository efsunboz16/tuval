import { index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';
import { id } from './columns';

/**
 * Who did what to whom (ARCHITECTURE.md §5.8): membership changes, moderation, role
 * changes. Written in the same transaction as the change; never updated.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    /** null once the actor's account is gone; the record stays. */
    actorId: uuid().references(() => user.id, { onDelete: 'set null' }),
    /** e.g. `club.member.joined`, `club.member.role_changed`, `artwork.featured`. */
    action: text().notNull(),
    targetType: text().notNull(),
    targetId: uuid().notNull(),
    meta: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  // A target's history (the admin panel, ROADMAP 6.9).
  (table) => [index('audit_logs_target_idx').on(table.targetType, table.targetId, table.createdAt)],
);
