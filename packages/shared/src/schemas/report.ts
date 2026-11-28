import { z } from 'zod';

// Reports (ROADMAP 6.9, ARCHITECTURE.md §5.7, §11 "Moderasyon v1"): anyone signed in
// flags a work, a post, a person or a club; platform admins answer from /admin.

export const REPORT_TARGET_TYPES = ['artwork', 'post', 'user', 'club'] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_REASONS = ['telif', 'uygunsuz', 'spam', 'taciz', 'diger'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['open', 'resolved', 'rejected'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_NOTE_MAX = 1000;
export const REPORT_RESOLUTION_MAX = 500;

const note = z
  .string()
  .trim()
  .max(REPORT_NOTE_MAX)
  .transform((value) => (value === '' ? undefined : value))
  .optional();

/**
 * POST /reports. The target is named as its page knows it: a work by id, a post and a
 * club by slug, a person by username.
 */
export const createReportSchema = z.discriminatedUnion('targetType', [
  z.object({
    targetType: z.literal('artwork'),
    ref: z.uuid(),
    reason: z.enum(REPORT_REASONS),
    note,
  }),
  z.object({
    targetType: z.literal('post'),
    ref: z.string().min(1).max(200),
    reason: z.enum(REPORT_REASONS),
    note,
  }),
  z.object({
    targetType: z.literal('user'),
    ref: z.string().min(1).max(60),
    reason: z.enum(REPORT_REASONS),
    note,
  }),
  z.object({
    targetType: z.literal('club'),
    ref: z.string().min(1).max(200),
    reason: z.enum(REPORT_REASONS),
    note,
  }),
]);
export type CreateReportInput = z.infer<typeof createReportSchema>;

/** Response of POST /reports: the open report (a repeated one returns the first). */
export const reportReceiptSchema = z.object({ id: z.uuid(), status: z.enum(REPORT_STATUSES) });
export type ReportReceipt = z.infer<typeof reportReceiptSchema>;
