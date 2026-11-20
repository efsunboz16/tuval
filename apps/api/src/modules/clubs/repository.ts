import type { ClubMemberStatus, ClubRole } from '@tuval/shared';
import { and, asc, count, desc, eq, gt, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { clubJoinRequests, clubMembers, clubs, profiles, user } from '../../db/schema';

/** Clubs and their members (ROADMAP 6.1). Who may do what is decided by the service. */

export type Club = typeof clubs.$inferSelect;
export type NewClub = Omit<typeof clubs.$inferInsert, 'memberCount'>;
export type ClubMembership = Pick<typeof clubMembers.$inferSelect, 'role' | 'status'>;

/** Makes a club with its creator as its only member and owner. */
export async function insertClubWithOwner(db: Db, values: NewClub, ownerId: string): Promise<Club> {
  return db.transaction(async (tx) => {
    const [club] = await tx
      .insert(clubs)
      .values({ ...values, memberCount: 1 })
      .returning();
    if (!club) throw new Error('club insert failed');
    await tx.insert(clubMembers).values({ clubId: club.id, userId: ownerId, role: 'owner' });
    return club;
  });
}

/** The club with this slug, deleted ones included: the rules decide what a caller sees. */
export async function findClubBySlug(db: Db, slug: string): Promise<Club | undefined> {
  const [club] = await db.select().from(clubs).where(eq(clubs.slug, slug));
  return club;
}

/** The club with this id, deleted ones included. */
export async function findClubById(db: Db, id: string): Promise<Club | undefined> {
  const [club] = await db.select().from(clubs).where(eq(clubs.id, id));
  return club;
}

export async function findMembership(
  db: Db,
  clubId: string,
  userId: string,
): Promise<ClubMembership | undefined> {
  const [row] = await db
    .select({ role: clubMembers.role, status: clubMembers.status })
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId)));
  return row;
}

/** Whether the person waits on an answer to join the club (ROADMAP 6.4). */
export async function hasPendingRequest(db: Db, clubId: string, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: clubJoinRequests.id })
    .from(clubJoinRequests)
    .where(
      and(
        eq(clubJoinRequests.clubId, clubId),
        eq(clubJoinRequests.userId, userId),
        eq(clubJoinRequests.status, 'pending'),
      ),
    );
  return row !== undefined;
}

export async function updateClubRow(
  db: Db,
  clubId: string,
  values: Partial<typeof clubs.$inferInsert>,
): Promise<Club> {
  const [club] = await db.update(clubs).set(values).where(eq(clubs.id, clubId)).returning();
  if (!club) throw new Error('club update failed');
  return club;
}

/** Locks the club row for a membership change, so counts and the owner stay consistent. */
export async function lockClub(db: Db, clubId: string): Promise<void> {
  await db.select({ id: clubs.id }).from(clubs).where(eq(clubs.id, clubId)).for('update');
}

export type TransferOutcome = 'done' | 'target-invalid';

/**
 * Hands the club to another active member in one transaction: the owner becomes an admin
 * first, so the one-owner index never sees two.
 */
export async function transferClubOwnership(
  db: Db,
  clubId: string,
  fromUserId: string,
  toUserId: string,
): Promise<TransferOutcome> {
  return db.transaction(async (tx) => {
    await lockClub(tx, clubId);
    const [target] = await tx
      .select({ role: clubMembers.role })
      .from(clubMembers)
      .innerJoin(user, eq(user.id, clubMembers.userId))
      .where(
        and(
          eq(clubMembers.clubId, clubId),
          eq(clubMembers.userId, toUserId),
          eq(clubMembers.status, 'active'),
          eq(user.status, 'active'),
        ),
      );
    if (!target || target.role === 'owner') return 'target-invalid';

    const demoted = await tx
      .update(clubMembers)
      .set({ role: 'admin' })
      .where(
        and(
          eq(clubMembers.clubId, clubId),
          eq(clubMembers.userId, fromUserId),
          eq(clubMembers.role, 'owner'),
        ),
      )
      .returning({ userId: clubMembers.userId });
    // Someone else changed hands first; nothing to undo.
    if (demoted.length === 0) return 'target-invalid';
    await tx
      .update(clubMembers)
      .set({ role: 'owner' })
      .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, toUserId)));
    return 'done';
  });
}

/** Removes a non-owner's membership and counts them out. False when there was none to remove. */
export async function removeMembership(db: Db, clubId: string, userId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    await lockClub(tx, clubId);
    const removed = await tx
      .delete(clubMembers)
      .where(
        and(
          eq(clubMembers.clubId, clubId),
          eq(clubMembers.userId, userId),
          eq(clubMembers.status, 'active'),
          sql`${clubMembers.role} <> 'owner'`,
        ),
      )
      .returning({ userId: clubMembers.userId });
    if (removed.length === 0) return false;
    await tx
      .update(clubs)
      .set({ memberCount: sql`greatest(${clubs.memberCount} - 1, 0)` })
      .where(eq(clubs.id, clubId));
    return true;
  });
}

// --- the directory -------------------------------------------------------------------

/** Shown to everyone: active, public and not deleted. */
export const listedClub = and(
  eq(clubs.status, 'active'),
  eq(clubs.visibility, 'public'),
  isNull(clubs.deletedAt),
);

export interface DirectoryFilter {
  /** Normalized, as `searchText` is. */
  q?: string;
  /** Normalized, as `cityKey` is. */
  city?: string;
  schoolType?: Club['schoolType'];
}

/** Directory order: by name as search text spells it (Turkish letters folded), then id. */
export interface DirectoryCursor {
  searchText: string;
  id: string;
}

function directoryWhere(filter: DirectoryFilter): SQL | undefined {
  return and(
    listedClub,
    filter.q ? ilike(clubs.searchText, `%${filter.q}%`) : undefined,
    filter.city ? eq(clubs.cityKey, filter.city) : undefined,
    filter.schoolType ? eq(clubs.schoolType, filter.schoolType) : undefined,
  );
}

export async function listDirectory(
  db: Db,
  filter: DirectoryFilter,
  cursor: DirectoryCursor | null,
  limit: number,
): Promise<Club[]> {
  return db
    .select()
    .from(clubs)
    .where(
      and(
        directoryWhere(filter),
        cursor
          ? or(
              gt(clubs.searchText, cursor.searchText),
              and(eq(clubs.searchText, cursor.searchText), gt(clubs.id, cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(asc(clubs.searchText), asc(clubs.id))
    .limit(limit);
}

/** Clubs anyone can find by a normalized query, best match first (ROADMAP 5.6 search). */
export async function searchListedClubs(
  db: Db,
  query: string,
  window: { offset: number; limit: number },
): Promise<Club[]> {
  return db
    .select()
    .from(clubs)
    .where(directoryWhere({ q: query }))
    .orderBy(desc(sql`word_similarity(${query}, ${clubs.searchText})`), asc(clubs.id))
    .offset(window.offset)
    .limit(window.limit);
}

export async function countListedClubs(db: Db, query: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(clubs)
    .where(directoryWhere({ q: query }));
  return row?.total ?? 0;
}

// --- members -------------------------------------------------------------------------

/** Owner first, then admins, editors, members. */
const roleRank = sql<number>`case ${clubMembers.role} when 'owner' then 0 when 'admin' then 1 when 'editor' then 2 else 3 end`;

export interface MemberCursor {
  rank: number;
  /** `joined_at::text`, microseconds kept. */
  joinedAt: string;
  userId: string;
}

export interface MemberRow {
  userId: string;
  role: ClubRole;
  joinedAt: Date;
  joinedAtText: string;
  rank: number;
  username: string;
  firstName: string;
  lastName: string;
  title: string | null;
  avatarKey: string | null;
}

/**
 * Members in `status` whose accounts are active; suspended and leaving people are not
 * listed. `banned`: the people kept out of the club (its admins only).
 */
export async function listMembers(
  db: Db,
  clubId: string,
  status: ClubMemberStatus,
  cursor: MemberCursor | null,
  limit: number,
): Promise<MemberRow[]> {
  const joinedAtText = sql<string>`${clubMembers.joinedAt}::text`;
  return db
    .select({
      userId: clubMembers.userId,
      role: clubMembers.role,
      joinedAt: clubMembers.joinedAt,
      joinedAtText,
      rank: roleRank,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      title: profiles.title,
      avatarKey: profiles.avatarKey,
    })
    .from(clubMembers)
    .innerJoin(user, eq(user.id, clubMembers.userId))
    .innerJoin(profiles, eq(profiles.userId, clubMembers.userId))
    .where(
      and(
        eq(clubMembers.clubId, clubId),
        eq(clubMembers.status, status),
        eq(user.status, 'active'),
        cursor
          ? sql`(${roleRank}, ${clubMembers.joinedAt}, ${clubMembers.userId}) > (${cursor.rank}, ${cursor.joinedAt}::timestamptz, ${cursor.userId}::uuid)`
          : undefined,
      ),
    )
    .orderBy(roleRank, asc(clubMembers.joinedAt), asc(clubMembers.userId))
    .limit(limit);
}

/** The clubs a person belongs to (GET /me), deleted clubs left out. */
export async function listMembershipsOf(
  db: Db,
  userId: string,
): Promise<{ slug: string; name: string; role: ClubRole }[]> {
  return db
    .select({ slug: clubs.slug, name: clubs.name, role: clubMembers.role })
    .from(clubMembers)
    .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
    .where(
      and(
        eq(clubMembers.userId, userId),
        eq(clubMembers.status, 'active'),
        isNull(clubs.deletedAt),
      ),
    )
    .orderBy(roleRank, asc(clubs.name));
}
