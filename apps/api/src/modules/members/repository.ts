import type { AssignableClubRole, ClubRole } from '@tuval/shared';
import { and, asc, eq, sql } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { auditLogs, clubJoinRequests, clubMembers, clubs, profiles, user } from '../../db/schema';
import { lockClub } from '../clubs/repository';

/**
 * Joining by request, answering requests and running the members (ROADMAP 6.4). Every
 * change locks the club row first, as every membership change does, so member counts
 * stay right and two admins acting at once queue instead of racing.
 */

export type JoinRequestRow = typeof clubJoinRequests.$inferSelect;

type Tx = Db;

async function audit(
  tx: Tx,
  actorId: string,
  action: string,
  clubId: string,
  meta: Record<string, unknown>,
  now: Date,
) {
  await tx
    .insert(auditLogs)
    .values({ actorId, action, targetType: 'club', targetId: clubId, meta, createdAt: now });
}

async function membershipOf(tx: Tx, clubId: string, userId: string) {
  const [row] = await tx
    .select({ role: clubMembers.role, status: clubMembers.status })
    .from(clubMembers)
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId)));
  return row;
}

async function countMember(tx: Tx, clubId: string, change: 1 | -1) {
  await tx
    .update(clubs)
    .set({ memberCount: sql`greatest(${clubs.memberCount} + ${change}, 0)` })
    .where(eq(clubs.id, clubId));
}

export type JoinOutcome =
  { outcome: 'joined' | 'pending' } | { outcome: 'already-member' | 'banned' | 'already-pending' };

/**
 * Joins an `open` club at once, or files a request to a `request` club. The policy is
 * the service's to check; this decides only against who is already in.
 */
export async function joinOrRequestTx(
  db: Db,
  clubId: string,
  userId: string,
  mode: 'join' | 'request',
  message: string | null,
  now: Date,
): Promise<JoinOutcome> {
  return db.transaction(async (tx) => {
    await lockClub(tx, clubId);
    const membership = await membershipOf(tx, clubId, userId);
    if (membership) {
      return { outcome: membership.status === 'banned' ? 'banned' : 'already-member' };
    }
    const [pending] = await tx
      .select({ id: clubJoinRequests.id })
      .from(clubJoinRequests)
      .where(
        and(
          eq(clubJoinRequests.clubId, clubId),
          eq(clubJoinRequests.userId, userId),
          eq(clubJoinRequests.status, 'pending'),
        ),
      );

    if (mode === 'request') {
      if (pending) return { outcome: 'already-pending' };
      await tx.insert(clubJoinRequests).values({ clubId, userId, message, createdAt: now });
      return { outcome: 'pending' };
    }

    // The club opened while a request waited: that request is answered by joining.
    if (pending) {
      await tx
        .update(clubJoinRequests)
        .set({ status: 'approved', reviewedAt: now })
        .where(eq(clubJoinRequests.id, pending.id));
    }
    await tx.insert(clubMembers).values({ clubId, userId, role: 'member', joinedAt: now });
    await countMember(tx, clubId, 1);
    await audit(tx, userId, 'club.member.joined', clubId, { via: 'open' }, now);
    return { outcome: 'joined' };
  });
}

/** Takes back one's own waiting request. False when there was none. */
export async function withdrawRequest(db: Db, clubId: string, userId: string): Promise<boolean> {
  const removed = await db
    .delete(clubJoinRequests)
    .where(
      and(
        eq(clubJoinRequests.clubId, clubId),
        eq(clubJoinRequests.userId, userId),
        eq(clubJoinRequests.status, 'pending'),
      ),
    )
    .returning({ id: clubJoinRequests.id });
  return removed.length > 0;
}

export interface PendingRequestRow {
  id: string;
  userId: string;
  message: string | null;
  createdAt: Date;
  username: string;
  firstName: string;
  lastName: string;
  title: string | null;
  avatarKey: string | null;
}

/** A club keeps at most this many waiting requests on its management page. */
export const REQUESTS_LISTED = 100;

/** Waiting requests from active accounts, oldest first. */
export async function listPendingRequests(db: Db, clubId: string): Promise<PendingRequestRow[]> {
  return db
    .select({
      id: clubJoinRequests.id,
      userId: clubJoinRequests.userId,
      message: clubJoinRequests.message,
      createdAt: clubJoinRequests.createdAt,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      title: profiles.title,
      avatarKey: profiles.avatarKey,
    })
    .from(clubJoinRequests)
    .innerJoin(user, eq(user.id, clubJoinRequests.userId))
    .innerJoin(profiles, eq(profiles.userId, clubJoinRequests.userId))
    .where(
      and(
        eq(clubJoinRequests.clubId, clubId),
        eq(clubJoinRequests.status, 'pending'),
        eq(user.status, 'active'),
      ),
    )
    .orderBy(asc(clubJoinRequests.createdAt), asc(clubJoinRequests.id))
    .limit(REQUESTS_LISTED);
}

export type ReviewOutcome =
  | { outcome: 'approved' | 'rejected'; userId: string }
  | { outcome: 'not-found' }
  | { outcome: 'closed' };

/** Answers a waiting request. A request answered meanwhile is `closed`. */
export async function reviewRequestTx(
  db: Db,
  clubId: string,
  requestId: string,
  reviewerId: string,
  decision: 'approve' | 'reject',
  now: Date,
): Promise<ReviewOutcome> {
  return db.transaction(async (tx) => {
    await lockClub(tx, clubId);
    const [request] = await tx
      .select()
      .from(clubJoinRequests)
      .where(and(eq(clubJoinRequests.id, requestId), eq(clubJoinRequests.clubId, clubId)))
      .for('update');
    if (!request) return { outcome: 'not-found' };
    if (request.status !== 'pending') return { outcome: 'closed' };

    const membership = await membershipOf(tx, clubId, request.userId);
    // Banned since asking (a ban closes waiting requests, so this is a stale page): no.
    const approve = decision === 'approve' && membership?.status !== 'banned';
    await tx
      .update(clubJoinRequests)
      .set({ status: approve ? 'approved' : 'rejected', reviewedBy: reviewerId, reviewedAt: now })
      .where(eq(clubJoinRequests.id, request.id));
    if (approve && !membership) {
      await tx
        .insert(clubMembers)
        .values({ clubId, userId: request.userId, role: 'member', joinedAt: now });
      await countMember(tx, clubId, 1);
    }
    await audit(
      tx,
      reviewerId,
      approve ? 'club.join_request.approved' : 'club.join_request.rejected',
      clubId,
      { requestId: request.id, userId: request.userId },
      now,
    );
    return { outcome: approve ? 'approved' : 'rejected', userId: request.userId };
  });
}

export type MemberChangeOutcome = 'done' | 'not-found' | 'changed';

/**
 * Gives an active member another role. `expected` is the role the rules were checked
 * against; if it changed meanwhile, nothing happens (`changed`).
 */
export async function changeRoleTx(
  db: Db,
  clubId: string,
  userId: string,
  expected: ClubRole,
  role: AssignableClubRole,
  actorId: string,
  now: Date,
): Promise<MemberChangeOutcome> {
  return db.transaction(async (tx) => {
    await lockClub(tx, clubId);
    const membership = await membershipOf(tx, clubId, userId);
    if (!membership || membership.status !== 'active') return 'not-found';
    if (membership.role !== expected) return 'changed';
    if (membership.role === role) return 'done';
    await tx
      .update(clubMembers)
      .set({ role })
      .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId)));
    await audit(
      tx,
      actorId,
      'club.member.role_changed',
      clubId,
      { userId, from: membership.role, to: role },
      now,
    );
    return 'done';
  });
}

/**
 * Removes an active member, or bans them (the row stays, `banned`, as a plain member, and
 * their waiting requests close). On a banned person without `ban`, lifts the ban: the row
 * goes and they are an outsider again.
 */
export async function removeMemberTx(
  db: Db,
  clubId: string,
  userId: string,
  expected: { role: ClubRole; status: 'active' | 'banned' },
  ban: boolean,
  actorId: string,
  now: Date,
): Promise<MemberChangeOutcome> {
  return db.transaction(async (tx) => {
    await lockClub(tx, clubId);
    const membership = await membershipOf(tx, clubId, userId);
    if (!membership) return 'not-found';
    if (membership.role !== expected.role || membership.status !== expected.status) {
      return 'changed';
    }
    const where = and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId));

    if (membership.status === 'banned') {
      if (ban) return 'done';
      await tx.delete(clubMembers).where(where);
      await audit(tx, actorId, 'club.member.unbanned', clubId, { userId }, now);
      return 'done';
    }

    if (ban) {
      await tx.update(clubMembers).set({ status: 'banned', role: 'member' }).where(where);
      await tx
        .update(clubJoinRequests)
        .set({ status: 'rejected', reviewedBy: actorId, reviewedAt: now })
        .where(
          and(
            eq(clubJoinRequests.clubId, clubId),
            eq(clubJoinRequests.userId, userId),
            eq(clubJoinRequests.status, 'pending'),
          ),
        );
    } else {
      await tx.delete(clubMembers).where(where);
    }
    await countMember(tx, clubId, -1);
    await audit(
      tx,
      actorId,
      ban ? 'club.member.banned' : 'club.member.removed',
      clubId,
      { userId, role: membership.role },
      now,
    );
    return 'done';
  });
}
