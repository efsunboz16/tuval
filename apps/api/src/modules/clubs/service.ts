import {
  normalize,
  slugWithId,
  type ClubDetail,
  type ClubMember,
  type ClubMembersPage,
  type ClubsPage,
  type ClubsQuery,
  type ClubSummary,
  type CreateClubInput,
  type ClubMembersQuery,
  type TransferOwnershipInput,
  type UpdateClubInput,
} from '@tuval/shared';
import { z } from 'zod';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import { AppError } from '../../lib/errors';
import { assertCan, can, type ClubAction, type ClubResource } from '../../lib/permissions';
import { uniqueViolation } from '../../lib/pg-errors';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import {
  findClubBySlug,
  findMembership,
  hasPendingRequest,
  insertClubWithOwner,
  listDirectory,
  listMembers,
  removeMembership,
  transferClubOwnership,
  updateClubRow,
  type Club,
  type DirectoryCursor,
  type MemberCursor,
  type MemberRow,
} from './repository';

/**
 * Clubs (ROADMAP 6.1, ARCHITECTURE.md §5.6, §8.4). Every function checks the §6 matrix
 * through `assertCan`. A club the actor may not see answers 404 whatever the action, so
 * private and pending clubs do not leak; one they see but may not change answers 403.
 */

export interface ClubSettings {
  /** CLUB_REQUIRES_APPROVAL: new clubs start `pending` until a platform admin approves. */
  requiresApproval: boolean;
}

/** What a club looks like to the rules, for this actor. */
async function resourceFor(db: Db, actor: Actor | null, club: Club): Promise<ClubResource> {
  const membership = actor ? await findMembership(db, club.id, actor.userId) : undefined;
  return {
    type: 'club',
    status: club.status,
    visibility: club.visibility,
    deleted: club.deletedAt !== null,
    viewerRole: membership?.status === 'active' ? membership.role : null,
  };
}

/** The club and its rules for this actor; 404 when the actor may not see it. */
export async function visibleClub(
  db: Db,
  actor: Actor | null,
  slug: string,
): Promise<{ club: Club; resource: ClubResource }> {
  const club = await findClubBySlug(db, slug);
  if (club) {
    const resource = await resourceFor(db, actor, club);
    if (can(actor, 'club.view', resource)) return { club, resource };
  }
  throw new AppError('NOT_FOUND', 'Club not found');
}

/** As `visibleClub`, then `action` must be allowed; returns the actor it now knows is there. */
export async function clubFor(db: Db, actor: Actor | null, slug: string, action: ClubAction) {
  const found = await visibleClub(db, actor, slug);
  assertCan(actor, action, found.resource);
  return { ...found, actor };
}

/** In the directory: active and public (and not deleted). */
export const listed = (club: Club) =>
  club.status === 'active' && club.visibility === 'public' && club.deletedAt === null;

/** Text search and the city filter match these. */
export function clubSearchFields(fields: Pick<Club, 'name' | 'schoolName' | 'city'>) {
  return {
    searchText: normalize([fields.name, fields.schoolName, fields.city ?? ''].join(' ')),
    cityKey: fields.city ? normalize(fields.city) : null,
  };
}

export function toClubSummary(club: Club): ClubSummary {
  return {
    slug: club.slug,
    name: club.name,
    schoolName: club.schoolName,
    schoolType: club.schoolType,
    city: club.city,
    logoUrl: publicAssetUrl(club.logoKey),
    memberCount: club.memberCount,
    verified: club.verifiedAt !== null,
  };
}

export function toClubDetail(
  club: Club,
  resource: ClubResource,
  joinRequest: 'pending' | null = null,
): ClubDetail {
  return {
    ...toClubSummary(club),
    id: club.id,
    description: club.description,
    coverUrl: publicAssetUrl(club.coverKey),
    visibility: club.visibility,
    joinPolicy: club.joinPolicy,
    status: club.status,
    createdAt: club.createdAt.toISOString(),
    viewer: { role: resource.viewerRole, joinRequest },
  };
}

const SLUG_ATTEMPTS = 3;

/** POST /clubs. The creator becomes the owner; with approval required the club waits. */
export async function createClub(
  db: Db,
  revalidator: Revalidator,
  settings: ClubSettings,
  actor: Actor | null,
  input: CreateClubInput,
): Promise<ClubDetail> {
  const platform = { type: 'platform' } as const;
  if (actor?.status === 'active' && !actor.emailVerified && !can(actor, 'club.create', platform)) {
    throw new AppError('EMAIL_NOT_VERIFIED', 'Verify your email address to create a club');
  }
  assertCan(actor, 'club.create', platform);

  const values = {
    ...input,
    ...clubSearchFields(input),
    status: settings.requiresApproval ? ('pending' as const) : ('active' as const),
    createdBy: actor.userId,
  };
  for (let attempt = 1; ; attempt += 1) {
    try {
      const club = await insertClubWithOwner(
        db,
        { ...values, slug: slugWithId(input.name) },
        actor.userId,
      );
      if (listed(club)) revalidator.notify({ type: 'club', slug: club.slug, listed: true });
      return toClubDetail(club, await resourceFor(db, actor, club));
    } catch (error) {
      // Two clubs drew the same short id: draw again.
      if (uniqueViolation(error) === 'clubs_slug_unique' && attempt < SLUG_ATTEMPTS) continue;
      throw error;
    }
  }
}

/** GET /clubs/:slug */
export async function getClub(db: Db, actor: Actor | null, slug: string): Promise<ClubDetail> {
  const { club, resource } = await visibleClub(db, actor, slug);
  const waiting =
    actor && resource.viewerRole === null && (await hasPendingRequest(db, club.id, actor.userId));
  return toClubDetail(club, resource, waiting ? 'pending' : null);
}

/** PATCH /clubs/:slug: the club's admins and owner. */
export async function updateClub(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  slug: string,
  input: UpdateClubInput,
): Promise<ClubDetail> {
  const { club, resource } = await clubFor(db, actor, slug, 'club.update');
  const next = { ...club, ...input };
  const updated = await updateClubRow(db, club.id, { ...input, ...clubSearchFields(next) });
  revalidator.notify({ type: 'club', slug, listed: listed(club) || listed(updated) });
  return toClubDetail(updated, { ...resource, visibility: updated.visibility });
}

/** DELETE /clubs/:slug: the owner only. Soft delete; the club and its posts go at once. */
export async function deleteClub(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  slug: string,
  now = new Date(),
): Promise<void> {
  const { club } = await clubFor(db, actor, slug, 'club.delete');
  await updateClubRow(db, club.id, { deletedAt: now });
  revalidator.notify({ type: 'club', slug, listed: listed(club) });
}

// --- members -------------------------------------------------------------------------

const memberCursorSchema = z.tuple([
  z.number().int().min(0).max(3),
  z.string().min(1).max(64),
  z.uuid(),
]);

function encodeMemberCursor(row: MemberRow): string {
  return Buffer.from(JSON.stringify([row.rank, row.joinedAtText, row.userId])).toString(
    'base64url',
  );
}

/** A cursor this endpoint did not make reads as "start over"; it never errors. */
function decodeMemberCursor(value: string | undefined): MemberCursor | null {
  if (!value) return null;
  try {
    const parsed = memberCursorSchema.safeParse(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    );
    if (!parsed.success || Number.isNaN(Date.parse(parsed.data[1]))) return null;
    const [rank, joinedAt, userId] = parsed.data;
    return { rank, joinedAt, userId };
  } catch {
    return null;
  }
}

function toMember(row: MemberRow): ClubMember {
  return {
    userId: row.userId,
    username: row.username,
    firstName: row.firstName,
    lastName: row.lastName,
    title: row.title,
    avatarUrl: publicAssetUrl(row.avatarKey),
    role: row.role,
    joinedAt: row.joinedAt.toISOString(),
  };
}

/**
 * GET /clubs/:slug/members: for the club's members and platform admins. The banned
 * (`?status=banned`) only for those who may lift a ban: the club's admins and owner.
 */
export async function listClubMembers(
  db: Db,
  actor: Actor | null,
  slug: string,
  query: ClubMembersQuery,
): Promise<ClubMembersPage> {
  const { club, resource } = await clubFor(db, actor, slug, 'club.members.view');
  if (query.status === 'banned') {
    assertCan(actor, 'club.member.manage', { ...resource, target: { role: 'member' } });
  }
  const rows = await listMembers(
    db,
    club.id,
    query.status,
    decodeMemberCursor(query.cursor),
    query.limit + 1,
  );
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(toMember),
    nextCursor: rows.length > query.limit && last ? encodeMemberCursor(last) : null,
  };
}

/** POST /clubs/:slug/transfer-ownership: to another active member; the owner stays as admin. */
export async function transferOwnership(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  slug: string,
  input: TransferOwnershipInput,
): Promise<void> {
  const { club, actor: owner } = await clubFor(db, actor, slug, 'club.transfer');
  const outcome =
    input.toUserId === owner.userId
      ? 'target-invalid'
      : await transferClubOwnership(db, club.id, owner.userId, input.toUserId);
  if (outcome === 'target-invalid') {
    throw new AppError(
      'CLUB_TRANSFER_TARGET_INVALID',
      'Ownership goes only to another active member of the club',
    );
  }
  revalidator.notify({ type: 'club', slug, listed: false });
}

/** POST /clubs/:slug/leave. The owner hands the club over first. */
export async function leaveClub(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  slug: string,
): Promise<void> {
  const { club, resource } = await visibleClub(db, actor, slug);
  if (resource.viewerRole === 'owner') {
    throw new AppError('CLUB_OWNER_MUST_TRANSFER', 'Hand the club over before leaving it');
  }
  assertCan(actor, 'club.leave', resource);
  if (await removeMembership(db, club.id, actor.userId)) {
    revalidator.notify({ type: 'club', slug, listed: listed(club) });
  }
}

// --- the directory -------------------------------------------------------------------

const directoryCursorSchema = z.tuple([z.string().max(400), z.uuid()]);

function encodeDirectoryCursor(club: Club): string {
  return Buffer.from(JSON.stringify([club.searchText, club.id])).toString('base64url');
}

function decodeDirectoryCursor(value: string | undefined): DirectoryCursor | null {
  if (!value) return null;
  try {
    const parsed = directoryCursorSchema.safeParse(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    );
    return parsed.success ? { searchText: parsed.data[0], id: parsed.data[1] } : null;
  } catch {
    return null;
  }
}

/** GET /clubs: active, public clubs by name; the same for every viewer. */
export async function listClubs(db: Db, query: ClubsQuery): Promise<ClubsPage> {
  const rows = await listDirectory(
    db,
    { q: query.q, city: query.city, schoolType: query.schoolType },
    decodeDirectoryCursor(query.cursor),
    query.limit + 1,
  );
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(toClubSummary),
    nextCursor: rows.length > query.limit && last ? encodeDirectoryCursor(last) : null,
  };
}
