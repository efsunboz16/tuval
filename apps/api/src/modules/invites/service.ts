import { randomBytes } from 'node:crypto';

import type {
  ClubInvite,
  ClubInvites,
  CreateClubInviteInput,
  ErrorCode,
  InviteAccepted,
  InvitePreview,
  InviteState,
} from '@tuval/shared';
import { createClubInviteSchema } from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import { assertCan } from '../../lib/permissions';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { findMembership } from '../clubs/repository';
import { clubFor, listed, toClubSummary } from '../clubs/service';
import { notifyInviteAccepted } from '../notifications/notify';
import {
  acceptInviteTx,
  findInviteByToken,
  insertInvite,
  listInvites,
  revokeInviteRow,
  type ClubInviteRow,
} from './repository';

/**
 * Club invite links (ROADMAP 6.3, ARCHITECTURE.md §8.4). The club's admins and owner make
 * and revoke them; whoever holds one sees the club it leads to and may join it, after
 * saying so (no joining on page load).
 */

const DAY = 24 * 60 * 60 * 1000;
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const TOKEN_LENGTH = 22;

/** 128 random bits in base62: 22 characters, safe in a URL as is. */
export function newInviteToken(): string {
  let value = BigInt(`0x${randomBytes(16).toString('hex')}`);
  let token = '';
  for (let index = 0; index < TOKEN_LENGTH; index += 1) {
    token = BASE62.charAt(Number(value % 62n)) + token;
    value /= 62n;
  }
  return token;
}

export function inviteState(invite: ClubInviteRow, now: Date): InviteState {
  if (invite.revokedAt !== null) return 'revoked';
  if (invite.expiresAt !== null && invite.expiresAt <= now) return 'expired';
  if (invite.maxUses !== null && invite.useCount >= invite.maxUses) return 'exhausted';
  return 'active';
}

function toInvite(invite: ClubInviteRow, now: Date): ClubInvite {
  return {
    id: invite.id,
    token: invite.token,
    label: invite.label,
    grantsRole: invite.grantsRole,
    maxUses: invite.maxUses,
    useCount: invite.useCount,
    expiresAt: invite.expiresAt?.toISOString() ?? null,
    revokedAt: invite.revokedAt?.toISOString() ?? null,
    createdAt: invite.createdAt.toISOString(),
    state: inviteState(invite, now),
  };
}

/** GET /clubs/:slug/invites: the club's admins and owner. */
export async function listClubInvites(
  db: Db,
  actor: Actor | null,
  slug: string,
  now = new Date(),
): Promise<ClubInvites> {
  const { club } = await clubFor(db, actor, slug, 'club.invite.manage');
  const rows = await listInvites(db, club.id);
  return { items: rows.map((row) => toInvite(row, now)) };
}

/** POST /clubs/:slug/invites */
export async function createClubInvite(
  db: Db,
  actor: Actor | null,
  slug: string,
  input: CreateClubInviteInput,
  now = new Date(),
): Promise<ClubInvite> {
  const { club, actor: admin } = await clubFor(db, actor, slug, 'club.invite.manage');
  const values = createClubInviteSchema.parse(input);
  const row = await insertInvite(db, {
    clubId: club.id,
    token: newInviteToken(),
    label: values.label,
    grantsRole: values.grantsRole,
    maxUses: values.maxUses,
    expiresAt:
      values.expiresInDays === null ? null : new Date(now.getTime() + values.expiresInDays * DAY),
    createdBy: admin.userId,
  });
  return toInvite(row, now);
}

/** DELETE /clubs/:slug/invites/:id. Revoking twice is fine; the first time is kept. */
export async function revokeClubInvite(
  db: Db,
  actor: Actor | null,
  slug: string,
  inviteId: string,
  now = new Date(),
): Promise<ClubInvite> {
  const { club } = await clubFor(db, actor, slug, 'club.invite.manage');
  const row = await revokeInviteRow(db, club.id, inviteId, now);
  if (!row) throw new AppError('NOT_FOUND', 'Invite not found');
  return toInvite(row, now);
}

/** The link and its club, if the club is there to join: not deleted, not suspended. */
async function joinableInvite(db: Db, token: string) {
  const found = await findInviteByToken(db, token);
  if (!found || found.club.deletedAt !== null || found.club.status === 'suspended') {
    throw new AppError('NOT_FOUND', 'Invite not found');
  }
  return found;
}

/**
 * GET /invites/:token: the club the link leads to, even a private or pending one (the
 * link is the permission to see it), and whether the link still works.
 */
export async function previewInvite(
  db: Db,
  actor: Actor | null,
  token: string,
  now = new Date(),
): Promise<InvitePreview> {
  const { invite, club } = await joinableInvite(db, token);
  const membership = actor ? await findMembership(db, club.id, actor.userId) : undefined;
  return {
    club: toClubSummary(club),
    grantsRole: invite.grantsRole,
    state: inviteState(invite, now),
    viewer: { role: membership?.status === 'active' ? membership.role : null },
  };
}

type Refusal = Exclude<Awaited<ReturnType<typeof acceptInviteTx>>['outcome'], 'joined'>;

const REFUSALS: Record<Refusal, readonly [ErrorCode, string]> = {
  'not-found': ['NOT_FOUND', 'Invite not found'],
  revoked: ['CLUB_INVITE_REVOKED', 'This invite link was revoked'],
  expired: ['CLUB_INVITE_EXPIRED', 'This invite link has expired'],
  exhausted: ['CLUB_INVITE_EXHAUSTED', 'This invite link has been used up'],
  'already-member': ['CLUB_ALREADY_MEMBER', 'You are already a member of this club'],
  banned: ['CLUB_MEMBER_BANNED', 'You cannot join this club'],
};

const refuse = (outcome: Refusal) => new AppError(...REFUSALS[outcome]);

/** POST /invites/:token/accept: joins the club in the role the link gives. */
export async function acceptInvite(
  db: Db,
  revalidator: Revalidator,
  logger: Logger,
  actor: Actor | null,
  token: string,
  now = new Date(),
): Promise<InviteAccepted> {
  const { club } = await joinableInvite(db, token);
  const membership = actor ? await findMembership(db, club.id, actor.userId) : undefined;
  if (membership?.status === 'active') {
    throw refuse('already-member');
  }
  assertCan(actor, 'club.join', {
    type: 'club',
    status: club.status,
    visibility: club.visibility,
    deleted: false,
    viewerRole: null,
  });

  const result = await acceptInviteTx(db, token, actor.userId, now);
  if (result.outcome !== 'joined') throw refuse(result.outcome);

  revalidator.notify({ type: 'club', slug: result.club.slug, listed: listed(result.club) });
  logger.info({ clubId: result.club.id, userId: actor.userId }, 'invite.accepted');
  await notifyInviteAccepted(db, logger, result.club, result.inviteCreatedBy, actor.userId);
  return { slug: result.club.slug, role: result.role };
}
