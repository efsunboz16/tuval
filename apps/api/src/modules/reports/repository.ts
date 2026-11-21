import type { ReportReason, ReportTargetType } from '@tuval/shared';
import { and, eq } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { reports } from '../../db/schema';

export type Report = typeof reports.$inferSelect;

export interface NewReport {
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  note: string | null;
}

/**
 * Files a report, or returns the reporter's open one on the same target: one open report
 * per person and target (`reports_open_once_idx`).
 */
export async function insertReport(db: Db, values: NewReport): Promise<Report> {
  const [inserted] = await db.insert(reports).values(values).onConflictDoNothing().returning();
  if (inserted) return inserted;
  const [open] = await db
    .select()
    .from(reports)
    .where(
      and(
        eq(reports.reporterId, values.reporterId),
        eq(reports.targetType, values.targetType),
        eq(reports.targetId, values.targetId),
        eq(reports.status, 'open'),
      ),
    )
    .limit(1);
  if (!open) throw new Error('report neither inserted nor found');
  return open;
}
