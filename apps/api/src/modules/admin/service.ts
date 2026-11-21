import {
  ADMIN_PAGE_SIZE,
  FEATURED_LIST_MAX,
  type AdminClub,
  type AdminClubAction,
  type AdminClubsPage,
  type AdminFeatured,
  type AdminReportsPage,
  type AdminSummary,
  type AdminUsersPage,
  type AuditLogsPage,
  type FeatureState,
  type ResolveReportInput,
  type AdminClubsQuery,
  type AdminReportsQuery,
  type AdminUsersQuery,
  type AuditLogsQuery,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { JobQueue } from '../../lib/jobs';
import type { Logger } from '../../lib/logger';
import { assertCan, type ClubResource } from '../../lib/permissions';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { reportArtwork } from '../artworks/service';
import { listed } from '../clubs/service';
import { notifyReportResolved } from '../notifications/notify';
import {
  closeReport,
  countSummary,
  describeAuditTargets,
  describeTargets,
  findArtworkRow,
  findLiveClub,
  findPostRow,
  findReport,
  findUserWithProfile,
  listAuditLogs,
  listClubs,
  listFeatured,
  listReports,
  listUsers,
  removeContent,
  setFeatured,
  setUserStatus,
  updateClubAsAdmin,
} from './repository';

/**
 * The platform panel (ROADMAP 6.9, ARCHITECTURE.md §6). Moderation is the platform
 * admins' (`platform.moderate`, `club.moderate`); the "seçki" also the platform editors'
 * (`content.feature`). Every change is in the audit log.
 */

const PLATFORM = { type: 'platform' } as const;
const PAGE = ADMIN_PAGE_SIZE;

function moderate(actor: Actor | null): asserts actor is Actor {
  assertCan(actor, 'platform.moderate', PLATFORM);
}

function page<Row, Item>(
  rows: Row[],
  idOf: (row: Row) => string,
  toItem: (row: Row) => Item,
): { items: Item[]; nextCursor: string | null } {
  const more = rows.length > PAGE;
  const shown = more ? rows.slice(0, PAGE) : rows;
  const last = shown.at(-1);
  return { items: shown.map(toItem), nextCursor: more && last ? idOf(last) : null };
}

/** Cursors are the last row's id; anything else starts from the top. */
const cursorOf = (cursor: string | undefined) =>
  cursor && /^[0-9a-f-]{36}$/.test(cursor) ? cursor : null;

const iso = (date: Date | null) => date?.toISOString() ?? null;

/** GET /admin/summary */
export async function getAdminSummary(db: Db, actor: Actor | null): Promise<AdminSummary> {
  moderate(actor);
  return countSummary(db);
}

// ---------------------------------------------------------------------------
// Reports

/** GET /admin/reports */
export async function listAdminReports(
  db: Db,
  actor: Actor | null,
  query: AdminReportsQuery,
): Promise<AdminReportsPage> {
  moderate(actor);
  const rows = await listReports(db, query.status, cursorOf(query.cursor), PAGE);
  const facts = await describeTargets(
    db,
    rows.map(({ report }) => ({ type: report.targetType, id: report.targetId })),
  );
  return page(
    rows,
    (row) => row.report.id,
    ({ report, reporter }) => {
      const target = facts.get(`${report.targetType}:${report.targetId}`);
      return {
        id: report.id,
        reason: report.reason,
        note: report.note,
        status: report.status,
        resolution: report.resolution,
        createdAt: report.createdAt.toISOString(),
        resolvedAt: iso(report.resolvedAt),
        reporter,
        target: {
          type: report.targetType,
          id: report.targetId,
          title: target?.title ?? null,
          slug: target?.slug ?? null,
          removed: target ? target.removed : true,
          owner: target?.owner ?? null,
          clubStatus: target?.clubStatus ?? null,
        },
      };
    },
  );
}

/** PATCH /admin/reports/:id: the reporter hears the outcome. */
export async function resolveReport(
  db: Db,
  logger: Logger,
  actor: Actor | null,
  id: string,
  input: ResolveReportInput,
  now = new Date(),
): Promise<void> {
  moderate(actor);
  const report = await findReport(db, id);
  if (!report) throw new AppError('NOT_FOUND', 'Report not found');
  const closed = await closeReport(
    db,
    id,
    { status: input.decision, resolution: input.resolution ?? null, resolvedBy: actor.userId },
    now,
  );
  if (!closed) throw new AppError('REPORT_CLOSED', 'The report has been answered already');
  await notifyReportResolved(db, logger, closed.reporterId, input.decision);
}

// ---------------------------------------------------------------------------
// Content

/** DELETE /admin/artworks/:id: taken down as the owner's deletion would, files too. */
export async function removeArtwork(
  db: Db,
  jobs: JobQueue,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<void> {
  moderate(actor);
  const artwork = await findArtworkRow(db, id);
  if (!artwork || artwork.deletedAt) throw new AppError('NOT_FOUND', 'Artwork not found');
  // A running competition does not hold a moderated work back (owners must withdraw first).
  if (!(await removeContent(db, 'artwork', id, actor.userId, {}, now))) {
    throw new AppError('NOT_FOUND', 'Artwork not found');
  }
  await jobs.send('artwork.delete-assets', { artworkId: id });
  if (artwork.status === 'ready') {
    await reportArtwork(db, revalidator, artwork, artwork.visibility === 'public');
  }
}

/** DELETE /admin/posts/:id */
export async function removePost(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<void> {
  moderate(actor);
  const found = await findPostRow(db, id);
  if (!found || found.post.deletedAt) throw new AppError('NOT_FOUND', 'Post not found');
  if (!(await removeContent(db, 'post', id, actor.userId, {}, now))) {
    throw new AppError('NOT_FOUND', 'Post not found');
  }
  if (found.post.status === 'published') {
    revalidator.notify({
      type: 'post',
      clubSlug: found.clubSlug,
      inMagazine:
        found.post.visibility === 'public' && (found.post.clubId === null || found.clubListed),
    });
  }
}

/** PUT / DELETE /admin/artworks/:id/feature. Only shown, public works go in. */
export async function featureArtwork(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  featured: boolean,
  now = new Date(),
): Promise<FeatureState> {
  assertCan(actor, 'content.feature', PLATFORM);
  const artwork = await findArtworkRow(db, id);
  if (!artwork || artwork.deletedAt) throw new AppError('NOT_FOUND', 'Artwork not found');
  if (featured && (artwork.visibility !== 'public' || artwork.status !== 'ready')) {
    throw new AppError('VALIDATION_ERROR', 'Only finished, public works go in the seçki');
  }
  if (await setFeatured(db, 'artwork', id, featured, actor.userId, now)) {
    await reportArtwork(db, revalidator, artwork, true);
  }
  return { featured };
}

/** PUT / DELETE /admin/posts/:id/feature. Only published, public posts go in. */
export async function featurePost(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  featured: boolean,
  now = new Date(),
): Promise<FeatureState> {
  assertCan(actor, 'content.feature', PLATFORM);
  const found = await findPostRow(db, id);
  if (!found || found.post.deletedAt) throw new AppError('NOT_FOUND', 'Post not found');
  if (featured && (found.post.status !== 'published' || found.post.visibility !== 'public')) {
    throw new AppError('VALIDATION_ERROR', 'Only published, public posts go in the seçki');
  }
  if (await setFeatured(db, 'post', id, featured, actor.userId, now)) {
    revalidator.notify({ type: 'post', clubSlug: found.clubSlug, inMagazine: true });
  }
  return { featured };
}

/** GET /admin/featured */
export async function getFeatured(db: Db, actor: Actor | null): Promise<AdminFeatured> {
  assertCan(actor, 'content.feature', PLATFORM);
  const featured = await listFeatured(db, FEATURED_LIST_MAX);
  return {
    artworks: featured.artworks.map((work) => ({
      ...work,
      featuredAt: work.featuredAt.toISOString(),
    })),
    posts: featured.posts.map((post) => ({ ...post, featuredAt: post.featuredAt.toISOString() })),
  };
}

// ---------------------------------------------------------------------------
// Clubs

/** GET /admin/clubs */
export async function listAdminClubs(
  db: Db,
  actor: Actor | null,
  query: AdminClubsQuery,
): Promise<AdminClubsPage> {
  moderate(actor);
  const rows = await listClubs(db, query, cursorOf(query.cursor), PAGE);
  return page(
    rows,
    (row) => row.club.id,
    ({ club, ...owner }): AdminClub => ({
      id: club.id,
      slug: club.slug,
      name: club.name,
      schoolName: club.schoolName,
      city: club.city,
      status: club.status,
      verified: club.verifiedAt !== null,
      memberCount: club.memberCount,
      createdAt: club.createdAt.toISOString(),
      owner:
        owner.userId && owner.username !== null
          ? {
              userId: owner.userId,
              name: `${owner.firstName ?? ''} ${owner.lastName ?? ''}`.trim(),
              username: owner.username,
            }
          : null,
    }),
  );
}

/** Each step: the state it starts from and what it writes. */
const CLUB_STEPS = {
  approve: { from: { status: 'pending' }, set: () => ({ status: 'active' }) },
  suspend: { from: { status: 'active' }, set: () => ({ status: 'suspended' }) },
  unsuspend: { from: { status: 'suspended' }, set: () => ({ status: 'active' }) },
  verify: { from: { verified: false }, set: (now: Date) => ({ verifiedAt: now }) },
  unverify: { from: { verified: true }, set: () => ({ verifiedAt: null }) },
} as const satisfies Record<
  AdminClubAction,
  {
    from: { status?: 'pending' | 'active' | 'suspended'; verified?: boolean };
    set: (now: Date) => { status?: 'active' | 'suspended'; verifiedAt?: Date | null };
  }
>;

const AUDIT_ACTION: Record<AdminClubAction, string> = {
  approve: 'club.approved',
  suspend: 'club.suspended',
  unsuspend: 'club.unsuspended',
  verify: 'club.verified',
  unverify: 'club.unverified',
};

/** POST /admin/clubs/:id/{approve,verify,unverify,suspend,unsuspend} */
export async function moderateClub(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  action: AdminClubAction,
  now = new Date(),
): Promise<void> {
  const club = await findLiveClub(db, id);
  if (!club) throw new AppError('NOT_FOUND', 'Club not found');
  const resource: ClubResource = {
    type: 'club',
    status: club.status,
    visibility: club.visibility,
    deleted: false,
    viewerRole: null,
  };
  assertCan(actor, 'club.moderate', resource);
  const step = CLUB_STEPS[action];
  const updated = await updateClubAsAdmin(db, id, step.from, step.set(now), {
    actorId: actor.userId,
    action: AUDIT_ACTION[action],
  });
  if (!updated) {
    throw new AppError('CLUB_STATUS_CONFLICT', `The club is not in a state to ${action}`);
  }
  const shown = listed(club) || listed(updated);
  revalidator.notify({ type: 'club', slug: club.slug, listed: shown });
  // Its posts and competitions come and go with it.
  revalidator.notify({ type: 'post', clubSlug: club.slug, inMagazine: shown });
  revalidator.notify({ type: 'competition', clubSlug: club.slug, listed: shown });
}

// ---------------------------------------------------------------------------
// Users

/** GET /admin/users */
export async function listAdminUsers(
  db: Db,
  actor: Actor | null,
  query: AdminUsersQuery,
): Promise<AdminUsersPage> {
  moderate(actor);
  const rows = await listUsers(db, query, cursorOf(query.cursor), PAGE);
  return page(
    rows,
    (row) => row.userId,
    (row) => ({
      userId: row.userId,
      name: `${row.firstName} ${row.lastName}`.trim(),
      username: row.username,
      platformRole: row.platformRole,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    }),
  );
}

/**
 * POST /admin/users/:id/{suspend,unsuspend}. A suspended account only reads; its works,
 * portfolio and name leave every public page. Platform admins are not suspended here.
 */
export async function setUserSuspended(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  suspended: boolean,
): Promise<void> {
  moderate(actor);
  const target = await findUserWithProfile(db, id);
  if (!target) throw new AppError('NOT_FOUND', 'User not found');
  if (target.id === actor.userId || target.platformRole === 'admin') {
    throw new AppError('ADMIN_TARGET_PROTECTED', 'Platform admins are not suspended here');
  }
  const changed = suspended
    ? await setUserStatus(db, id, 'active', 'suspended', actor.userId)
    : await setUserStatus(db, id, 'suspended', 'active', actor.userId);
  if (!changed) {
    throw new AppError(
      'CONFLICT',
      suspended ? 'The account is not active' : 'The account is not suspended',
    );
  }
  if (target.username) revalidator.notify({ type: 'artist', usernames: [target.username] });
}

// ---------------------------------------------------------------------------
// Audit log

/** GET /admin/audit-logs */
export async function listAdminAuditLogs(
  db: Db,
  actor: Actor | null,
  query: AuditLogsQuery,
): Promise<AuditLogsPage> {
  moderate(actor);
  const rows = await listAuditLogs(db, query.targetType, cursorOf(query.cursor), PAGE);
  const shown = rows.slice(0, PAGE);
  const names = await describeAuditTargets(
    db,
    shown.map(({ log }) => ({ type: log.targetType, id: log.targetId })),
  );
  return page(
    rows,
    (row) => row.log.id,
    ({ log, actor: who }) => {
      const target = names.get(`${log.targetType}:${log.targetId}`);
      return {
        id: log.id,
        action: log.action,
        targetType: log.targetType,
        targetId: log.targetId,
        targetTitle: target?.title ?? null,
        targetSlug: target?.slug ?? null,
        meta: log.meta,
        actor: who,
        createdAt: log.createdAt.toISOString(),
      };
    },
  );
}
