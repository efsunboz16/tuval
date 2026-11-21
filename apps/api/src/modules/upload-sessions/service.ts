import { createHash, randomBytes } from 'node:crypto';

import {
  UPLOAD_SESSION_CLAIMED_TTL_MS,
  UPLOAD_SESSION_TTL_MS,
  type ClaimedUploadSession,
  type ClaimUploadSessionInput,
  type CompleteUploadSessionInput,
  type NewUploadSession,
  type UploadSession,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import { assertCan } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import {
  cancelUploadSessionRow,
  claimUploadSession,
  completeUploadSessionRow,
  findUploadSession,
  insertUploadSession,
  listSessionArtworks,
  type UploadSessionRow,
} from './repository';

/**
 * The QR upload bridge (ROADMAP 7.1, ARCHITECTURE.md §8.2). The web opens a session; its
 * token travels only in the QR code (the database keeps a hash). The QR grants nothing on
 * its own: the phone must be signed in to the same account to claim it, once.
 */

const PLATFORM = { type: 'platform' } as const;
const USER_AGENT_MAX = 300;

/** Where the QR code points: the web's fallback page, which the app also opens (§8.2). */
export const uploadPath = (token: string) => `/m/yukle/${token}`;

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

const notFound = () => new AppError('NOT_FOUND', 'Upload session not found');

/** Open sessions past their time read as expired before the sweep gets to them. */
function statusOf(row: UploadSessionRow, now: Date): UploadSessionRow['status'] {
  const open = row.status === 'pending' || row.status === 'claimed';
  return open && row.expiresAt <= now ? 'expired' : row.status;
}

/** The person's own session, or NOT_FOUND (also for other people's). */
async function ownSession(db: Db, actor: Actor, id: string) {
  const row = await findUploadSession(db, id);
  if (!row || row.userId !== actor.userId) throw notFound();
  return row;
}

/** POST /upload-sessions */
export async function createUploadSession(
  db: Db,
  appUrl: string,
  actor: Actor,
  userAgent: string | undefined,
  now = new Date(),
): Promise<NewUploadSession> {
  assertCan(actor, 'upload.session', PLATFORM);
  const token = randomBytes(32).toString('base64url');
  const row = await insertUploadSession(
    db,
    {
      userId: actor.userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(now.getTime() + UPLOAD_SESSION_TTL_MS),
      userAgent: userAgent ? userAgent.slice(0, USER_AGENT_MAX) : null,
    },
    now,
  );
  return {
    id: row.id,
    qrUrl: new URL(uploadPath(token), appUrl).toString(),
    expiresAt: row.expiresAt.toISOString(),
  };
}

/** GET /upload-sessions/:id: the web polls this every two seconds. */
export async function getUploadSession(
  db: Db,
  actor: Actor,
  id: string,
  now = new Date(),
): Promise<UploadSession> {
  const row = await ownSession(db, actor, id);
  return {
    id: row.id,
    status: statusOf(row, now),
    expiresAt: row.expiresAt.toISOString(),
    claimedAt: row.claimedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    artworks: await listSessionArtworks(db, row.artworkIds),
  };
}

/** POST /upload-sessions/claim, from the phone. */
export async function claimSession(
  db: Db,
  actor: Actor,
  input: ClaimUploadSessionInput,
  now = new Date(),
): Promise<ClaimedUploadSession> {
  assertCan(actor, 'upload.session', PLATFORM);
  const result = await claimUploadSession(
    db,
    hashToken(input.token),
    actor.userId,
    new Date(now.getTime() + UPLOAD_SESSION_CLAIMED_TTL_MS),
    now,
  );
  switch (result.outcome) {
    case 'claimed':
      return {
        id: result.session.id,
        status: 'claimed',
        expiresAt: result.session.expiresAt.toISOString(),
      };
    case 'not-found':
      throw notFound();
    case 'mismatch':
      throw new AppError('UPLOAD_SESSION_ACCOUNT_MISMATCH', 'This code belongs to another account');
    case 'expired':
      throw new AppError('UPLOAD_SESSION_EXPIRED', 'This code has expired');
    case 'taken':
      throw new AppError('UPLOAD_SESSION_CLAIMED', 'This code has been used already');
  }
}

/** Why a claimed session cannot take this step now. */
function closedReason(row: UploadSessionRow, now: Date): AppError {
  const status = statusOf(row, now);
  if (status === 'expired' || status === 'cancelled') {
    return new AppError('UPLOAD_SESSION_EXPIRED', 'The upload session has ended');
  }
  return new AppError('CONFLICT', `The upload session is ${status}`);
}

/** For `POST /artworks/drafts` with an `uploadSessionId`: the session must take works now. */
export async function assertSessionTakesWorks(
  db: Db,
  actor: Actor,
  id: string,
  now = new Date(),
): Promise<void> {
  const row = await ownSession(db, actor, id);
  if (row.status !== 'claimed' || row.expiresAt <= now) throw closedReason(row, now);
}

/** POST /upload-sessions/:id/complete, from the phone: these works were uploaded. */
export async function completeSession(
  db: Db,
  actor: Actor,
  id: string,
  input: CompleteUploadSessionInput,
  now = new Date(),
): Promise<UploadSession> {
  assertCan(actor, 'upload.session', PLATFORM);
  const row = await ownSession(db, actor, id);
  if (row.status !== 'claimed' || row.expiresAt <= now) throw closedReason(row, now);
  const ids = [...new Set(input.artworkIds)];
  if (!ids.every((artworkId) => row.artworkIds.includes(artworkId))) {
    throw new AppError('VALIDATION_ERROR', 'Some works were not uploaded for this session', {
      artworkIds: ids.filter((artworkId) => !row.artworkIds.includes(artworkId)),
    });
  }
  const done = await completeUploadSessionRow(db, id, actor.userId, ids, now);
  // Changed between the read and the write (expired, cancelled from the web).
  if (!done) throw closedReason((await findUploadSession(db, id)) ?? row, now);
  return getUploadSession(db, actor, id, now);
}

/** DELETE /upload-sessions/:id, from the web. Cancelling an ended session changes nothing. */
export async function cancelSession(db: Db, actor: Actor, id: string): Promise<void> {
  assertCan(actor, 'upload.session', PLATFORM);
  await ownSession(db, actor, id);
  await cancelUploadSessionRow(db, id, actor.userId);
}
