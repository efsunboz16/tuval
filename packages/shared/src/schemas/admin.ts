import { z } from 'zod';

import { CLUB_STATUSES, PLATFORM_ROLES, USER_STATUSES } from '../permissions';
import { paginatedSchema } from './common';
import {
  REPORT_REASONS,
  REPORT_RESOLUTION_MAX,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
} from './report';
import { searchTextQuerySchema } from './search';

// The platform's own panel, /admin (ROADMAP 6.9, ARCHITECTURE.md §6, §7 "/admin/*").
// Platform admins see all of it; platform editors only the "seçki". Never an email.

const cursor = z.string().min(1).max(200).optional();
const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;
/** Matched against stored search text (name, username), as the site search does. */
const searchQuery = z.preprocess(blankToUndefined, searchTextQuerySchema.optional());

export const ADMIN_PAGE_SIZE = 30;

const person = z.object({ userId: z.uuid(), name: z.string(), username: z.string() });

/** GET /admin/summary */
export const adminSummarySchema = z.object({
  openReports: z.number().int().min(0),
  pendingClubs: z.number().int().min(0),
});
export type AdminSummary = z.infer<typeof adminSummarySchema>;

/** What a report points at, as it is now. */
export const adminReportTargetSchema = z.object({
  type: z.enum(REPORT_TARGET_TYPES),
  id: z.uuid(),
  /** Title of the work or post, the person's name, the club's name; null if the row is gone. */
  title: z.string().nullable(),
  /** The address part: work and post slug, username, club slug. */
  slug: z.string().nullable(),
  /** Taken down (deleted) since. */
  removed: z.boolean(),
  /** The work's artist, the post's author, the person themselves; the club's owner. */
  owner: person
    .extend({ status: z.enum(USER_STATUSES), platformRole: z.enum(PLATFORM_ROLES) })
    .nullable(),
  /** Club targets only. */
  clubStatus: z.enum(CLUB_STATUSES).nullable(),
});
export type AdminReportTarget = z.infer<typeof adminReportTargetSchema>;

export const adminReportSchema = z.object({
  id: z.uuid(),
  reason: z.enum(REPORT_REASONS),
  note: z.string().nullable(),
  status: z.enum(REPORT_STATUSES),
  resolution: z.string().nullable(),
  createdAt: z.iso.datetime(),
  resolvedAt: z.iso.datetime().nullable(),
  reporter: person.nullable(),
  target: adminReportTargetSchema,
});
export type AdminReport = z.infer<typeof adminReportSchema>;

/** GET /admin/reports: open ones oldest first; answered ones newest first. */
export const adminReportsQuerySchema = z.object({
  status: z.enum(REPORT_STATUSES).default('open'),
  cursor,
});
export type AdminReportsQuery = z.infer<typeof adminReportsQuerySchema>;
export const adminReportsPageSchema = paginatedSchema(adminReportSchema);
export type AdminReportsPage = z.infer<typeof adminReportsPageSchema>;

/** PATCH /admin/reports/:id */
export const resolveReportSchema = z.object({
  decision: z.enum(['resolved', 'rejected']),
  resolution: z
    .string()
    .trim()
    .max(REPORT_RESOLUTION_MAX)
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
});
export type ResolveReportInput = z.infer<typeof resolveReportSchema>;

export const adminClubSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  schoolName: z.string(),
  city: z.string().nullable(),
  status: z.enum(CLUB_STATUSES),
  verified: z.boolean(),
  memberCount: z.number().int().min(0),
  createdAt: z.iso.datetime(),
  owner: person.nullable(),
});
export type AdminClub = z.infer<typeof adminClubSchema>;

/** GET /admin/clubs: pending ones oldest first, the rest newest first. */
export const adminClubsQuerySchema = z.object({
  status: z.preprocess(blankToUndefined, z.enum(CLUB_STATUSES).optional()),
  q: searchQuery,
  cursor,
});
export type AdminClubsQuery = z.infer<typeof adminClubsQuerySchema>;
export const adminClubsPageSchema = paginatedSchema(adminClubSchema);
export type AdminClubsPage = z.infer<typeof adminClubsPageSchema>;

/** POST /admin/clubs/:id/{action} */
export const ADMIN_CLUB_ACTIONS = [
  'approve',
  'verify',
  'unverify',
  'suspend',
  'unsuspend',
] as const;
export type AdminClubAction = (typeof ADMIN_CLUB_ACTIONS)[number];

export const adminUserSchema = person.extend({
  platformRole: z.enum(PLATFORM_ROLES),
  status: z.enum(USER_STATUSES),
  createdAt: z.iso.datetime(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

/** GET /admin/users: by name or username, newest first. */
export const adminUsersQuerySchema = z.object({
  status: z.preprocess(blankToUndefined, z.enum(USER_STATUSES).optional()),
  q: searchQuery,
  cursor,
});
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;
export const adminUsersPageSchema = paginatedSchema(adminUserSchema);
export type AdminUsersPage = z.infer<typeof adminUsersPageSchema>;

/** PUT / DELETE /admin/{artworks,posts}/:id/feature */
export const featureStateSchema = z.object({ featured: z.boolean() });
export type FeatureState = z.infer<typeof featureStateSchema>;

/** GET /admin/featured: what is in the "seçki" now, newest choice first. */
export const FEATURED_LIST_MAX = 60;
export const adminFeaturedSchema = z.object({
  artworks: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      slug: z.string(),
      username: z.string(),
      artistName: z.string(),
      featuredAt: z.iso.datetime(),
    }),
  ),
  posts: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      slug: z.string(),
      featuredAt: z.iso.datetime(),
    }),
  ),
});
export type AdminFeatured = z.infer<typeof adminFeaturedSchema>;

export const AUDIT_TARGET_TYPES = ['club', 'user', 'artwork', 'post', 'report'] as const;

/** One audit log line. `meta` is what the action recorded (roles, reasons…). */
export const auditLogSchema = z.object({
  id: z.uuid(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.uuid(),
  /** The target's name or title now, and its address part; null if it is gone. */
  targetTitle: z.string().nullable(),
  targetSlug: z.string().nullable(),
  meta: z.record(z.string(), z.unknown()),
  actor: person.nullable(),
  createdAt: z.iso.datetime(),
});
export type AuditLog = z.infer<typeof auditLogSchema>;

/** GET /admin/audit-logs: newest first. */
export const auditLogsQuerySchema = z.object({
  targetType: z.preprocess(blankToUndefined, z.enum(AUDIT_TARGET_TYPES).optional()),
  cursor,
});
export type AuditLogsQuery = z.infer<typeof auditLogsQuerySchema>;
export const auditLogsPageSchema = paginatedSchema(auditLogSchema);
export type AuditLogsPage = z.infer<typeof auditLogsPageSchema>;
