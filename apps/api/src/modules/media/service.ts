import { createHash, randomUUID } from 'node:crypto';

import {
  PROFILE_MEDIA_MAX_BYTES,
  PROFILE_MEDIA_TYPES,
  type MediaCompleteInput,
  type MediaUploadRequest,
  type MediaUploadTicket,
  type OwnProfile,
  type ProfileMediaPurpose,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import { assertCan } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import { IMMUTABLE_CACHE, type Storage } from '../../lib/storage';
import { updateProfileByUserId } from '../profiles/repository';
import { ensureProfile, toOwnProfile } from '../profiles/service';
import { processProfileImage } from './image';

/** Presigned upload URLs are short-lived (ARCHITECTURE.md §8.3). */
export const UPLOAD_URL_TTL_SECONDS = 10 * 60;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UPLOAD_KEY = new RegExp(`^uploads/(${UUID})/(avatar|cover)/${UUID}$`);

/** Where a processed profile image lives in the public bucket; content-addressed. */
const PUBLIC_PREFIX = { avatar: 'avatars', cover: 'covers' } as const satisfies Record<
  ProfileMediaPurpose,
  string
>;

const KEY_FIELD = { avatar: 'avatarKey', cover: 'coverKey' } as const satisfies Record<
  ProfileMediaPurpose,
  string
>;

function uploadKey(userId: string, purpose: ProfileMediaPurpose): string {
  return `uploads/${userId}/${purpose}/${randomUUID()}`;
}

function isAcceptedType(value: string | undefined): boolean {
  return PROFILE_MEDIA_TYPES.some((type) => type === value);
}

/**
 * Hands out a presigned PUT into the private bucket. Type and size are signed into the
 * URL, so the storage refuses a different body; `completeUpload` checks again anyway.
 */
export async function createUploadUrl(
  storage: Storage,
  actor: Actor,
  input: MediaUploadRequest,
  now = new Date(),
): Promise<MediaUploadTicket> {
  assertCan(actor, 'profile.update', { type: 'profile', ownerId: actor.userId });

  const key = uploadKey(actor.userId, input.purpose);
  const url = await storage.presignPut({
    bucket: 'private',
    key,
    contentType: input.mime,
    contentLength: input.bytes,
    expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
  });

  return {
    key,
    url,
    method: 'PUT',
    headers: { 'Content-Type': input.mime },
    expiresAt: new Date(now.getTime() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
  };
}

/**
 * Turns a finished upload into the profile's avatar or cover: verifies it (owner, size,
 * type, decodable image), re-encodes it without metadata into the public bucket and
 * points the profile at it. The raw upload is deleted in every outcome.
 */
export async function completeUpload(
  db: Db,
  storage: Storage,
  actor: Actor,
  input: MediaCompleteInput,
  now = new Date(),
): Promise<OwnProfile> {
  assertCan(actor, 'profile.update', { type: 'profile', ownerId: actor.userId });

  const match = UPLOAD_KEY.exec(input.key);
  if (!match || match[2] !== input.purpose) {
    throw new AppError('VALIDATION_ERROR', 'Not an upload key for this purpose');
  }
  // Only the uploader may claim an upload; other people's keys are not even looked up.
  if (match[1] !== actor.userId) {
    throw new AppError('FORBIDDEN', 'This upload belongs to someone else');
  }

  const info = await storage.head('private', input.key);
  if (!info) throw new AppError('UPLOAD_NOT_FOUND', 'Nothing was uploaded with this key');

  try {
    if (info.bytes > PROFILE_MEDIA_MAX_BYTES || !isAcceptedType(info.contentType)) {
      throw new AppError('UPLOAD_INVALID', 'The file type or size is not accepted');
    }

    const original = await storage.get('private', input.key);
    if (!original) throw new AppError('UPLOAD_NOT_FOUND', 'Nothing was uploaded with this key');

    let processed: Buffer;
    try {
      processed = await processProfileImage(original, input.purpose);
    } catch {
      throw new AppError('UPLOAD_INVALID', 'The file is not a readable image');
    }

    const sha8 = createHash('sha256').update(processed).digest('hex').slice(0, 8);
    const publicKey = `${PUBLIC_PREFIX[input.purpose]}/${actor.userId}/${sha8}.webp`;
    await storage.put({
      bucket: 'public',
      key: publicKey,
      body: processed,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE,
    });

    const field = KEY_FIELD[input.purpose];
    const current = await ensureProfile(db, { userId: actor.userId, name: actor.name });
    const previous = current[field];
    const updated = await updateProfileByUserId(db, actor.userId, { [field]: publicKey });

    if (previous && previous !== publicKey) await storage.delete('public', previous);
    return toOwnProfile(updated, now);
  } finally {
    // An upload is single-use, whether it was accepted or not.
    await storage.delete('private', input.key);
  }
}
