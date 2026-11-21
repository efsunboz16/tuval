import type { ReportStatus, ReportTargetType } from '@tuval/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Db } from '../../db/client';
import {
  artworks,
  auditLogs,
  clubMembers,
  clubs,
  posts,
  profiles,
  reports,
  user,
} from '../../db/schema';

/**
 * The platform panel's reads and writes (ROADMAP 6.9). Every change writes its audit log
 * line in the same transaction (ARCHITECTURE.md §5.8).
 */

type Tx = Db;

export interface Person {
  userId: string;
  name: string;
  username: string;
}

const nameOf = (first: string, last: string) => `${first} ${last}`.trim();

function personOf(row: {
  userId: string | null;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
}): Person | null {
  if (!row.userId || row.username === null) return null;
  return {
    userId: row.userId,
    name: nameOf(row.firstName ?? '', row.lastName ?? ''),
    username: row.username,
  };
}

export async function audit(
  tx: Tx,
  entry: {
    actorId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    meta?: Record<string, unknown>;
  },
): Promise<void> {
  await tx.insert(auditLogs).values({ ...entry, meta: entry.meta ?? {} });
}

// ---------------------------------------------------------------------------
// Summary

export async function countSummary(db: Db) {
  const [openReports] = await db
    .select({ n: count() })
    .from(reports)
    .where(eq(reports.status, 'open'));
  const [pendingClubs] = await db
    .select({ n: count() })
    .from(clubs)
    .where(and(eq(clubs.status, 'pending'), isNull(clubs.deletedAt)));
  return { openReports: openReports?.n ?? 0, pendingClubs: pendingClubs?.n ?? 0 };
}

// ---------------------------------------------------------------------------
// Reports

const reporter = alias(profiles, 'reporter');

/** Open reports oldest first (a queue); answered ones newest first. Cursor: the last id. */
export async function listReports(
  db: Db,
  status: ReportStatus,
  after: string | null,
  limit: number,
) {
  const queue = status === 'open';
  const rows = await db
    .select({
      report: reports,
      userId: reporter.userId,
      firstName: reporter.firstName,
      lastName: reporter.lastName,
      username: reporter.username,
    })
    .from(reports)
    .leftJoin(reporter, eq(reporter.userId, reports.reporterId))
    .where(
      and(
        eq(reports.status, status),
        after ? (queue ? gt(reports.id, after) : lt(reports.id, after)) : undefined,
      ),
    )
    .orderBy(queue ? asc(reports.id) : desc(reports.id))
    .limit(limit + 1);
  return rows.map((row) => ({ report: row.report, reporter: personOf(row) }));
}

export async function findReport(db: Db, id: string) {
  const [row] = await db.select().from(reports).where(eq(reports.id, id)).limit(1);
  return row;
}

/** Answers an open report; undefined when it was answered already. */
export async function closeReport(
  db: Db,
  id: string,
  values: { status: 'resolved' | 'rejected'; resolution: string | null; resolvedBy: string },
  now: Date,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(reports)
      .set({ ...values, resolvedAt: now })
      .where(and(eq(reports.id, id), eq(reports.status, 'open')))
      .returning();
    if (!row) return undefined;
    await audit(tx, {
      actorId: values.resolvedBy,
      action: `report.${values.status}`,
      targetType: 'report',
      targetId: id,
      meta: {
        targetType: row.targetType,
        targetId: row.targetId,
        reason: row.reason,
        ...(values.resolution ? { resolution: values.resolution } : {}),
      },
    });
    return row;
  });
}

type UserStatus = typeof user.$inferSelect.status;
type PlatformRole = typeof user.$inferSelect.platformRole;
type ClubStatus = typeof clubs.$inferSelect.status;

export interface TargetFacts {
  title: string | null;
  slug: string | null;
  removed: boolean;
  owner: (Person & { status: UserStatus; platformRole: PlatformRole }) | null;
  clubStatus: ClubStatus | null;
}

const ownerCols = {
  userId: user.id,
  firstName: profiles.firstName,
  lastName: profiles.lastName,
  username: profiles.username,
  status: user.status,
  platformRole: user.platformRole,
};

function ownerOf(row: {
  userId: string | null;
  firstName: string | null;
  lastName: string | null;
  username: string | null;
  status: UserStatus | null;
  platformRole: PlatformRole | null;
}): TargetFacts['owner'] {
  const person = personOf(row);
  if (!person || !row.status || !row.platformRole) return null;
  return { ...person, status: row.status, platformRole: row.platformRole };
}

/**
 * What each target is now, keyed by id: titles, addresses, whose it is. Targets are
 * looked up in one query per type; a target missing from the map is gone entirely.
 */
export async function describeTargets(
  db: Db,
  targets: { type: ReportTargetType; id: string }[],
): Promise<Map<string, TargetFacts>> {
  const ids = (type: ReportTargetType) => [
    ...new Set(targets.filter((target) => target.type === type).map((target) => target.id)),
  ];
  const facts = new Map<string, TargetFacts>();
  const artworkIds = ids('artwork');
  const postIds = ids('post');
  const userIds = ids('user');
  const clubIds = ids('club');

  if (artworkIds.length > 0) {
    const rows = await db
      .select({
        id: artworks.id,
        title: artworks.title,
        slug: artworks.slug,
        deletedAt: artworks.deletedAt,
        ...ownerCols,
      })
      .from(artworks)
      .innerJoin(user, eq(user.id, artworks.ownerId))
      .leftJoin(profiles, eq(profiles.userId, artworks.ownerId))
      .where(inArray(artworks.id, artworkIds));
    for (const row of rows) {
      facts.set(`artwork:${row.id}`, {
        title: row.title,
        slug: row.slug,
        removed: row.deletedAt !== null,
        owner: ownerOf(row),
        clubStatus: null,
      });
    }
  }
  if (postIds.length > 0) {
    const rows = await db
      .select({
        id: posts.id,
        title: posts.title,
        slug: posts.slug,
        deletedAt: posts.deletedAt,
        ...ownerCols,
      })
      .from(posts)
      .leftJoin(user, eq(user.id, posts.authorId))
      .leftJoin(profiles, eq(profiles.userId, posts.authorId))
      .where(inArray(posts.id, postIds));
    for (const row of rows) {
      facts.set(`post:${row.id}`, {
        title: row.title,
        slug: row.slug,
        removed: row.deletedAt !== null,
        owner: ownerOf(row),
        clubStatus: null,
      });
    }
  }
  if (userIds.length > 0) {
    const rows = await db
      .select(ownerCols)
      .from(user)
      .leftJoin(profiles, eq(profiles.userId, user.id))
      .where(inArray(user.id, userIds));
    for (const row of rows) {
      const owner = ownerOf(row);
      facts.set(`user:${row.userId}`, {
        title: owner?.name ?? null,
        slug: owner?.username ?? null,
        removed: false,
        owner,
        clubStatus: null,
      });
    }
  }
  if (clubIds.length > 0) {
    const rows = await db
      .select({
        id: clubs.id,
        name: clubs.name,
        slug: clubs.slug,
        status: clubs.status,
        deletedAt: clubs.deletedAt,
        owner: ownerCols,
      })
      .from(clubs)
      .leftJoin(clubMembers, and(eq(clubMembers.clubId, clubs.id), eq(clubMembers.role, 'owner')))
      .leftJoin(user, eq(user.id, clubMembers.userId))
      .leftJoin(profiles, eq(profiles.userId, clubMembers.userId))
      .where(inArray(clubs.id, clubIds));
    for (const row of rows) {
      facts.set(`club:${row.id}`, {
        title: row.name,
        slug: row.slug,
        removed: row.deletedAt !== null,
        owner: ownerOf(row.owner),
        clubStatus: row.status,
      });
    }
  }
  return facts;
}

// ---------------------------------------------------------------------------
// Clubs

const clubOwner = alias(profiles, 'club_owner');

/** Pending clubs oldest first (a queue); otherwise newest first. Cursor: the last id. */
export async function listClubs(
  db: Db,
  filter: { status?: ClubStatus; q?: string },
  after: string | null,
  limit: number,
) {
  const queue = filter.status === 'pending';
  return db
    .select({
      club: clubs,
      userId: clubOwner.userId,
      firstName: clubOwner.firstName,
      lastName: clubOwner.lastName,
      username: clubOwner.username,
    })
    .from(clubs)
    .leftJoin(clubMembers, and(eq(clubMembers.clubId, clubs.id), eq(clubMembers.role, 'owner')))
    .leftJoin(clubOwner, eq(clubOwner.userId, clubMembers.userId))
    .where(
      and(
        isNull(clubs.deletedAt),
        filter.status ? eq(clubs.status, filter.status) : undefined,
        filter.q ? ilike(clubs.searchText, `%${filter.q}%`) : undefined,
        after ? (queue ? gt(clubs.id, after) : lt(clubs.id, after)) : undefined,
      ),
    )
    .orderBy(queue ? asc(clubs.id) : desc(clubs.id))
    .limit(limit + 1);
}

export async function findLiveClub(db: Db, id: string) {
  const [row] = await db
    .select()
    .from(clubs)
    .where(and(eq(clubs.id, id), isNull(clubs.deletedAt)))
    .limit(1);
  return row;
}

/**
 * Changes a club's status or verification if it is still in the expected state; the
 * club row is undefined otherwise (someone else got there first).
 */
export async function updateClubAsAdmin(
  db: Db,
  id: string,
  from: { status?: ClubStatus; verified?: boolean },
  set: Partial<Pick<typeof clubs.$inferInsert, 'status' | 'verifiedAt'>>,
  entry: { actorId: string; action: string; meta?: Record<string, unknown> },
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(clubs)
      .set(set)
      .where(
        and(
          eq(clubs.id, id),
          isNull(clubs.deletedAt),
          from.status ? eq(clubs.status, from.status) : undefined,
          from.verified === undefined
            ? undefined
            : from.verified
              ? isNotNull(clubs.verifiedAt)
              : isNull(clubs.verifiedAt),
        ),
      )
      .returning();
    if (!row) return undefined;
    await audit(tx, { ...entry, targetType: 'club', targetId: id });
    return row;
  });
}

// ---------------------------------------------------------------------------
// Users

export async function listUsers(
  db: Db,
  filter: { status?: UserStatus; q?: string },
  after: string | null,
  limit: number,
) {
  return db
    .select({
      userId: user.id,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      username: profiles.username,
      platformRole: user.platformRole,
      status: user.status,
      createdAt: user.createdAt,
    })
    .from(user)
    .innerJoin(profiles, eq(profiles.userId, user.id))
    .where(
      and(
        filter.status ? eq(user.status, filter.status) : undefined,
        filter.q ? ilike(profiles.searchText, `%${filter.q}%`) : undefined,
        after ? lt(user.id, after) : undefined,
      ),
    )
    .orderBy(desc(user.id))
    .limit(limit + 1);
}

export async function findUserWithProfile(db: Db, id: string) {
  const [row] = await db
    .select({
      id: user.id,
      status: user.status,
      platformRole: user.platformRole,
      username: profiles.username,
    })
    .from(user)
    .leftJoin(profiles, eq(profiles.userId, user.id))
    .where(eq(user.id, id))
    .limit(1);
  return row;
}

/** Moves the account between active and suspended; false if it was not in `from`. */
export async function setUserStatus(
  db: Db,
  id: string,
  from: 'active' | 'suspended',
  to: 'active' | 'suspended',
  actorId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(user)
      .set({ status: to })
      .where(and(eq(user.id, id), eq(user.status, from)))
      .returning({ id: user.id });
    if (!row) return false;
    await audit(tx, {
      actorId,
      action: to === 'suspended' ? 'user.suspended' : 'user.unsuspended',
      targetType: 'user',
      targetId: id,
    });
    return true;
  });
}

/** The CLI's role change (`admin:role`); no actor, the audit line says who ran it. */
export async function setPlatformRole(
  db: Db,
  id: string,
  role: PlatformRole,
  meta: Record<string, unknown>,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({ role: user.platformRole })
      .from(user)
      .where(eq(user.id, id))
      .for('update');
    await tx.update(user).set({ platformRole: role }).where(eq(user.id, id));
    await audit(tx, {
      actorId: null,
      action: 'user.role_changed',
      targetType: 'user',
      targetId: id,
      meta: { from: before?.role ?? null, to: role, ...meta },
    });
  });
}

// ---------------------------------------------------------------------------
// Content: removal and the "seçki"

export async function findArtworkRow(db: Db, id: string) {
  const [row] = await db
    .select({
      id: artworks.id,
      ownerId: artworks.ownerId,
      visibility: artworks.visibility,
      status: artworks.status,
      featuredAt: artworks.featuredAt,
      deletedAt: artworks.deletedAt,
    })
    .from(artworks)
    .where(eq(artworks.id, id))
    .limit(1);
  return row;
}

export async function findPostRow(db: Db, id: string) {
  const [row] = await db
    .select({
      post: posts,
      clubSlug: clubs.slug,
      clubListed: sql<boolean>`coalesce(${clubs.status} = 'active' and ${clubs.visibility} = 'public' and ${clubs.deletedAt} is null, false)`,
    })
    .from(posts)
    .leftJoin(clubs, eq(clubs.id, posts.clubId))
    .where(eq(posts.id, id))
    .limit(1);
  return row;
}

/** Soft-deletes a work or post as a moderation step; false if it was gone already. */
export async function removeContent(
  db: Db,
  type: 'artwork' | 'post',
  id: string,
  actorId: string,
  meta: Record<string, unknown>,
  now: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const table = type === 'artwork' ? artworks : posts;
    const [row] = await tx
      .update(table)
      .set({ deletedAt: now })
      .where(and(eq(table.id, id), isNull(table.deletedAt)))
      .returning({ id: table.id });
    if (!row) return false;
    await audit(tx, { actorId, action: `${type}.removed`, targetType: type, targetId: id, meta });
    return true;
  });
}

/** Puts a work or post in the "seçki" or takes it out; false if nothing changed. */
export async function setFeatured(
  db: Db,
  type: 'artwork' | 'post',
  id: string,
  featured: boolean,
  actorId: string,
  now: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const changed =
      type === 'artwork'
        ? await tx
            .update(artworks)
            .set(
              featured
                ? { featuredAt: now, featuredBy: actorId }
                : { featuredAt: null, featuredBy: null },
            )
            .where(
              and(
                eq(artworks.id, id),
                featured ? isNull(artworks.featuredAt) : isNotNull(artworks.featuredAt),
              ),
            )
            .returning({ id: artworks.id })
        : await tx
            .update(posts)
            .set({ featuredAt: featured ? now : null })
            .where(
              and(
                eq(posts.id, id),
                featured ? isNull(posts.featuredAt) : isNotNull(posts.featuredAt),
              ),
            )
            .returning({ id: posts.id });
    if (changed.length === 0) return false;
    await audit(tx, {
      actorId,
      action: `${type}.${featured ? 'featured' : 'unfeatured'}`,
      targetType: type,
      targetId: id,
    });
    return true;
  });
}

export async function listFeatured(db: Db, limit: number) {
  const works = await db
    .select({
      id: artworks.id,
      title: artworks.title,
      slug: artworks.slug,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      featuredAt: artworks.featuredAt,
    })
    .from(artworks)
    .innerJoin(profiles, eq(profiles.userId, artworks.ownerId))
    .where(and(isNotNull(artworks.featuredAt), isNull(artworks.deletedAt)))
    .orderBy(desc(artworks.featuredAt))
    .limit(limit);
  const featuredPosts = await db
    .select({ id: posts.id, title: posts.title, slug: posts.slug, featuredAt: posts.featuredAt })
    .from(posts)
    .where(and(isNotNull(posts.featuredAt), isNull(posts.deletedAt)))
    .orderBy(desc(posts.featuredAt))
    .limit(limit);
  return {
    artworks: works.flatMap((work) =>
      work.featuredAt
        ? [
            {
              id: work.id,
              title: work.title,
              slug: work.slug,
              username: work.username,
              artistName: nameOf(work.firstName, work.lastName),
              featuredAt: work.featuredAt,
            },
          ]
        : [],
    ),
    posts: featuredPosts.flatMap((post) =>
      post.featuredAt ? [{ ...post, featuredAt: post.featuredAt }] : [],
    ),
  };
}

// ---------------------------------------------------------------------------
// Audit log

const actorProfile = alias(profiles, 'actor_profile');

export async function listAuditLogs(
  db: Db,
  targetType: string | undefined,
  after: string | null,
  limit: number,
) {
  const rows = await db
    .select({
      log: auditLogs,
      userId: actorProfile.userId,
      firstName: actorProfile.firstName,
      lastName: actorProfile.lastName,
      username: actorProfile.username,
    })
    .from(auditLogs)
    .leftJoin(actorProfile, eq(actorProfile.userId, auditLogs.actorId))
    .where(
      and(
        targetType ? eq(auditLogs.targetType, targetType) : undefined,
        after ? lt(auditLogs.id, after) : undefined,
      ),
    )
    .orderBy(desc(auditLogs.id))
    .limit(limit + 1);
  return rows.map((row) => ({ log: row.log, actor: personOf(row) }));
}

/** Names of audit targets that are not reports (clubs, people, works, posts). */
export async function describeAuditTargets(
  db: Db,
  targets: { type: string; id: string }[],
): Promise<Map<string, { title: string | null; slug: string | null }>> {
  const known = targets.filter((target): target is { type: ReportTargetType; id: string } =>
    ['artwork', 'post', 'user', 'club'].includes(target.type),
  );
  const facts = await describeTargets(db, known);
  return new Map([...facts].map(([key, value]) => [key, { title: value.title, slug: value.slug }]));
}
