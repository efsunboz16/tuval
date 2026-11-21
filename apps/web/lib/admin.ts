import {
  SEARCH_QUERY_MIN,
  type AdminClubsPage,
  type AdminFeatured,
  type AdminReportsPage,
  type AdminReportTarget,
  type AdminSummary,
  type AdminUsersPage,
  type AuditLogsPage,
  type Me,
} from '@tuval/shared';

import { api } from '@/lib/api';
import { clubPath } from '@/lib/club-paths';
import { artworkPath, portfolioPath, postPath } from '@/lib/paths';
import { requestCookieHeader } from '@/lib/session';

/**
 * The platform panel's data (ROADMAP 6.9): always the signed-in admin's, never cached.
 * Each loader returns null when the API refuses the viewer (the layout then shows 404).
 */

export const ADMIN_PATH = '/admin';
export const ADMIN_REPORTS_PATH = '/admin/sikayetler';
export const ADMIN_CLUBS_PATH = '/admin/kulupler';
export const ADMIN_USERS_PATH = '/admin/kullanicilar';
export const ADMIN_FEATURED_PATH = '/admin/secki';
export const ADMIN_AUDIT_PATH = '/admin/kayitlar';

/** Platform admins see the whole panel; platform editors only the seçki. */
export function adminHomeFor(me: Pick<Me, 'user'> | null): string | null {
  if (me?.user.platformRole === 'admin') return ADMIN_PATH;
  if (me?.user.platformRole === 'editor') return ADMIN_FEATURED_PATH;
  return null;
}

/** May put works and posts in the seçki. */
export const canFeature = (me: Pick<Me, 'user'> | null) =>
  me?.user.platformRole === 'admin' || me?.user.platformRole === 'editor';

async function read<T>(
  call: (init: { headers: { cookie: string }; init: RequestInit }) => Promise<Response>,
) {
  const cookie = await requestCookieHeader();
  const res = await call({ headers: { cookie }, init: { cache: 'no-store' } });
  if (res.status === 200) return (await res.json()) as T;
  if (res.status === 401 || res.status === 403) return null;
  throw new Error(`admin read failed with ${res.status}`);
}

const query = (values: Record<string, string | null | undefined>) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value)) as Record<string, string>;

export const loadAdminSummary = () =>
  read<AdminSummary>((options) => api.admin.summary.$get({}, options));

export const loadAdminReports = (status: 'open' | 'resolved' | 'rejected', cursor: string | null) =>
  read<AdminReportsPage>((options) =>
    api.admin.reports.$get({ query: query({ status, cursor }) }, options),
  );

export const loadAdminClubs = (filter: { status?: string; q?: string; cursor?: string | null }) =>
  read<AdminClubsPage>((options) => api.admin.clubs.$get({ query: query(filter) }, options));

export const loadAdminUsers = (filter: { status?: string; q?: string; cursor?: string | null }) =>
  read<AdminUsersPage>((options) => api.admin.users.$get({ query: query(filter) }, options));

export const loadAdminFeatured = () =>
  read<AdminFeatured>((options) => api.admin.featured.$get({}, options));

export const loadAuditLogs = (targetType: string | undefined, cursor: string | null) =>
  read<AuditLogsPage>((options) =>
    api.admin['audit-logs'].$get({ query: query({ targetType, cursor }) }, options),
  );

/** Where a reported or logged target's page is; null when it has none (or is gone). */
export function targetHref(
  target: Pick<AdminReportTarget, 'type' | 'slug' | 'removed'> & {
    owner?: AdminReportTarget['owner'];
  },
): string | null {
  if (!target.slug || target.removed) return null;
  switch (target.type) {
    case 'artwork':
      return target.owner ? artworkPath(target.owner.username, target.slug) : null;
    case 'post':
      return postPath(target.slug);
    case 'user':
      return portfolioPath(target.slug);
    case 'club':
      return clubPath(target.slug);
  }
}

/** A `?param=` value as one string, or undefined. */
export function oneParam(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** A search filter, when long enough to search with (shorter ones are no filter). */
export const searchFilter = (value: string | undefined) =>
  value && value.trim().length >= SEARCH_QUERY_MIN ? value.trim() : undefined;
