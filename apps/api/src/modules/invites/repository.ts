import type { InviteRole } from '@tuval/shared';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { auditLogs, clubInvites, clubMembers, clubs } from '../../db/schema';
import type { Club } from '../clubs/repository';

/** Club invite links (ROADMAP 6.3). Who may do what is decided by the service. */

export type ClubInviteRow = typeof clubInvites.$inferSelect;
export type NewClubInvite = Omit<typeof clubInvites.$inferInsert, 'useCount' | 'revokedAt'>;

/** A club keeps at most this many links on its management page. */
export const INVITES_LISTED = 100;

export async function insertInvite(db: Db, values: NewClubInvite): Promise<ClubInviteRow> {
  const [row] = await db.insert(clubInvites).values(values).returning();
  if (!row) throw new Error('invite insert failed');
  return row;
}

/** The club's links, newest first. */
export async function listInvites(db: Db, clubId: string): Promise<ClubInviteRow[]> {
  return db
    .select()
    .from(clubInvites)
    .where(eq(clubInvites.clubId, clubId))
    .orderBy(desc(clubInvites.createdAt), desc(clubInvites.id))
    .limit(INVITES_LISTED);
}

/** Revokes one of the club's links; a revoked link stays as it was. Undefined if none. */
export async function revokeInviteRow(
  db: Db,
  clubId: string,
  inviteId: string,
  now: Date,
): Promise<ClubInviteRow | undefined> {
  const where = and(eq(clubInvites.id, inviteId), eq(clubInvites.clubId, clubId));
  const [revoked] = await db
    .update(clubInvites)
    .set({ revokedAt: now })
    .where(and(where, isNull(clubInvites.revokedAt)))
    .returning();
  if (revoked) return revoked;
  const [existing] = await db.select().from(clubInvites).where(where);
  return existing;
}

/** The link and its club, deleted clubs included: the service decides what is shown. */
export async function findInviteByToken(
  db: Db,
  token: string,
): Promise<{ invite: ClubInviteRow; club: Club } | undefined> {
  const [row] = await db
    .select({ invite: clubInvites, club: clubs })
    .from(clubInvites)
    .innerJoin(clubs, eq(clubs.id, clubInvites.clubId))
    .where(eq(clubInvites.token, token));
  return row;
}

export type AcceptOutcome =
  | { outcome: 'joined'; club: Club; role: InviteRole; inviteCreatedBy: string | null }
  | { outcome: 'not-found' | 'revoked' | 'expired' | 'exhausted' | 'already-member' | 'banned' };

/**
 * Joins a club through a link (ARCHITECTURE.md §8.4), all in one transaction. The link is
 * locked first, so two people taking its last use queue here and the second sees it
 * spent; then the club, as every membership change locks it, for its member count.
 */
export async function acceptInviteTx(
  db: Db,
  token: string,
  userId: string,
  now: Date,
): Promise<AcceptOutcome> {
  return db.transaction(async (tx) => {
    const [invite] = await tx
      .select()
      .from(clubInvites)
      .where(eq(clubInvites.token, token))
      .for('update');
    if (!invite) return { outcome: 'not-found' };
    const [club] = await tx.select().from(clubs).where(eq(clubs.id, invite.clubId)).for('update');
    if (!club || club.deletedAt !== null || club.status === 'suspended') {
      return { outcome: 'not-found' };
    }

    const [membership] = await tx
      .select({ status: clubMembers.status })
      .from(clubMembers)
      .where(and(eq(clubMembers.clubId, club.id), eq(clubMembers.userId, userId)));
    if (membership) {
      return { outcome: membership.status === 'banned' ? 'banned' : 'already-member' };
    }

    if (invite.revokedAt !== null) return { outcome: 'revoked' };
    if (invite.expiresAt !== null && invite.expiresAt <= now) return { outcome: 'expired' };
    if (invite.maxUses !== null && invite.useCount >= invite.maxUses) {
      return { outcome: 'exhausted' };
    }

    await tx.insert(clubMembers).values({
      clubId: club.id,
      userId,
      role: invite.grantsRole,
      inviteId: invite.id,
      joinedAt: now,
    });
    await tx
      .update(clubInvites)
      .set({ useCount: sql`${clubInvites.useCount} + 1` })
      .where(eq(clubInvites.id, invite.id));
    const [updated] = await tx
      .update(clubs)
      .set({ memberCount: sql`${clubs.memberCount} + 1` })
      .where(eq(clubs.id, club.id))
      .returning();
    await tx.insert(auditLogs).values({
      actorId: userId,
      action: 'club.member.joined',
      targetType: 'club',
      targetId: club.id,
      meta: { inviteId: invite.id, role: invite.grantsRole },
      createdAt: now,
    });
    return {
      outcome: 'joined',
      club: updated ?? club,
      role: invite.grantsRole,
      inviteCreatedBy: invite.createdBy,
    };
  });
}
