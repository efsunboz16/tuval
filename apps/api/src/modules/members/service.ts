import type {
  CreateJoinRequestInput,
  JoinOutcome,
  JoinRequests,
  ReviewJoinRequestInput,
  UpdateClubMemberInput,
} from '@tuval/shared';
import { createJoinRequestSchema } from '@tuval/shared';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import { assertCan } from '../../lib/permissions';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { findMembership } from '../clubs/repository';
import { clubFor, listed, visibleClub } from '../clubs/service';
import { notifyJoinRequested } from '../notifications/notify';
import {
  changeRoleTx,
  joinOrRequestTx,
  listPendingRequests,
  removeMemberTx,
  reviewRequestTx,
  withdrawRequest,
  type MemberChangeOutcome,
} from './repository';

/**
 * Joining by request and running a club's members (ROADMAP 6.4, ARCHITECTURE.md §6).
 * An `open` club takes anyone signed in at once; a `request` club waits for its admins;
 * an `invite_only` club only through invite links (6.3). Admins act only on those below
 * them, never on the owner; every change is in the audit log.
 */

/** POST /clubs/:slug/join-requests: joins an open club, or asks to join a request club. */
export async function joinClub(
  db: Db,
  revalidator: Revalidator,
  logger: Logger,
  actor: Actor | null,
  slug: string,
  input: CreateJoinRequestInput,
  now = new Date(),
): Promise<JoinOutcome> {
  const { club, resource } = await visibleClub(db, actor, slug);
  if (resource.viewerRole !== null) {
    throw new AppError('CLUB_ALREADY_MEMBER', 'You are already a member of this club');
  }
  assertCan(actor, 'club.join', resource);
  if (club.joinPolicy === 'invite_only') {
    throw new AppError('CLUB_JOIN_INVITE_ONLY', 'This club takes members by invite link only');
  }

  const { message } = createJoinRequestSchema.parse(input);
  const mode = club.joinPolicy === 'open' ? 'join' : 'request';
  const result = await joinOrRequestTx(db, club.id, actor.userId, mode, message, now);
  switch (result.outcome) {
    case 'banned':
      throw new AppError('CLUB_MEMBER_BANNED', 'You cannot join this club');
    case 'already-member':
      throw new AppError('CLUB_ALREADY_MEMBER', 'You are already a member of this club');
    case 'already-pending':
      throw new AppError('CLUB_JOIN_REQUEST_PENDING', 'You already asked to join this club');
    case 'joined':
      revalidator.notify({ type: 'club', slug: club.slug, listed: listed(club) });
      return { status: 'joined', club: { slug: club.slug } };
    case 'pending':
      logger.info({ clubId: club.id, userId: actor.userId }, 'club.join_request.created');
      await notifyJoinRequested(db, logger, club, actor.userId);
      return { status: 'pending', club: { slug: club.slug } };
  }
}

/** DELETE /clubs/:slug/join-requests/mine: takes back one's own waiting request. */
export async function withdrawJoinRequest(
  db: Db,
  actor: Actor | null,
  slug: string,
): Promise<void> {
  const { club } = await visibleClub(db, actor, slug);
  if (!actor || !(await withdrawRequest(db, club.id, actor.userId))) {
    throw new AppError('NOT_FOUND', 'No waiting request to take back');
  }
}

/** GET /clubs/:slug/join-requests: the club's admins and owner. */
export async function listJoinRequests(
  db: Db,
  actor: Actor | null,
  slug: string,
): Promise<JoinRequests> {
  const { club } = await clubFor(db, actor, slug, 'club.requests.review');
  const rows = await listPendingRequests(db, club.id);
  return {
    items: rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      username: row.username,
      firstName: row.firstName,
      lastName: row.lastName,
      title: row.title,
      avatarUrl: publicAssetUrl(row.avatarKey),
      message: row.message,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/** PATCH /clubs/:slug/join-requests/:id: approve or reject. */
export async function reviewJoinRequest(
  db: Db,
  revalidator: Revalidator,
  logger: Logger,
  actor: Actor | null,
  slug: string,
  requestId: string,
  input: ReviewJoinRequestInput,
  now = new Date(),
): Promise<void> {
  const { club, actor: admin } = await clubFor(db, actor, slug, 'club.requests.review');
  const result = await reviewRequestTx(db, club.id, requestId, admin.userId, input.decision, now);
  if (result.outcome === 'not-found') throw new AppError('NOT_FOUND', 'Request not found');
  if (result.outcome === 'closed') {
    throw new AppError('CLUB_JOIN_REQUEST_CLOSED', 'This request was already answered');
  }
  if (result.outcome === 'approved') {
    revalidator.notify({ type: 'club', slug: club.slug, listed: listed(club) });
  }
  logger.info(
    { clubId: club.id, notify: result.userId, decision: result.outcome },
    'club.join_request.reviewed',
  );
}

/** The club and the member acted on, after checking the actor may act on them. */
async function memberFor(
  db: Db,
  actor: Actor | null,
  slug: string,
  userId: string,
  nextRole?: UpdateClubMemberInput['role'],
) {
  const found = await clubFor(db, actor, slug, 'club.members.view');
  const target = await findMembership(db, found.club.id, userId);
  if (!target || (nextRole !== undefined && target.status !== 'active')) {
    throw new AppError('NOT_FOUND', 'Member not found');
  }
  assertCan(found.actor, 'club.member.manage', {
    ...found.resource,
    target: { role: target.role, ...(nextRole ? { nextRole } : {}) },
  });
  return { ...found, target };
}

function settle(outcome: MemberChangeOutcome) {
  if (outcome === 'not-found') throw new AppError('NOT_FOUND', 'Member not found');
  if (outcome === 'changed') {
    throw new AppError('CONFLICT', 'The member changed meanwhile; load the list again');
  }
}

/** PATCH /clubs/:slug/members/:userId: another role, below the actor's own. */
export async function updateClubMember(
  db: Db,
  actor: Actor | null,
  slug: string,
  userId: string,
  input: UpdateClubMemberInput,
  now = new Date(),
): Promise<void> {
  const { club, actor: admin, target } = await memberFor(db, actor, slug, userId, input.role);
  settle(await changeRoleTx(db, club.id, userId, target.role, input.role, admin.userId, now));
}

/**
 * DELETE /clubs/:slug/members/:userId: removes a member, or with `ban` keeps them out.
 * On a banned person it lifts the ban.
 */
export async function removeClubMember(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  slug: string,
  userId: string,
  ban: boolean,
  now = new Date(),
): Promise<void> {
  const { club, actor: admin, target } = await memberFor(db, actor, slug, userId);
  settle(await removeMemberTx(db, club.id, userId, target, ban, admin.userId, now));
  if (target.status === 'active') {
    revalidator.notify({ type: 'club', slug: club.slug, listed: listed(club) });
  }
}
