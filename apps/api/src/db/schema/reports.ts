import { REPORT_REASONS, REPORT_STATUSES, REPORT_TARGET_TYPES } from '@tuval/shared';
import { sql } from 'drizzle-orm';
import { index, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';
import { createdAt, id } from './columns';

/**
 * Reports (ARCHITECTURE.md §5.7; ROADMAP 6.9): a work, post, person or club flagged by
 * someone signed in, answered by a platform admin. `targetId` is the row's id; the
 * target may be gone by the time it is looked at.
 */
export const reports = pgTable(
  'reports',
  {
    id: id(),
    /** null once the reporter's account is gone; the report stays. */
    reporterId: uuid().references(() => user.id, { onDelete: 'set null' }),
    targetType: text({ enum: REPORT_TARGET_TYPES }).notNull(),
    targetId: uuid().notNull(),
    reason: text({ enum: REPORT_REASONS }).notNull(),
    note: text(),
    status: text({ enum: REPORT_STATUSES }).notNull().default('open'),
    resolvedBy: uuid().references(() => user.id, { onDelete: 'set null' }),
    resolution: text(),
    resolvedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    // One open report per person and target: reporting again returns the first.
    uniqueIndex('reports_open_once_idx')
      .on(table.reporterId, table.targetType, table.targetId)
      .where(sql`${table.status} = 'open'`),
    // The admin queue.
    index('reports_status_idx').on(table.status, table.createdAt),
  ],
);
