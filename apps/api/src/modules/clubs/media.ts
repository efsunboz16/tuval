import {
  PROFILE_MEDIA_MAX_BYTES,
  PROFILE_MEDIA_TYPES,
  type ClubDetail,
  type ClubMediaCompleteInput,
  type ClubMediaPurpose,
  type ClubMediaUploadRequest,
  type MediaUploadTicket,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { IMMUTABLE_CACHE, type Storage } from '../../lib/storage';
import {
  clubImageKey,
  parseUploadKey,
  sha8,
  uploadKey,
  type UploadPurpose,
} from '../../lib/storage-keys';
import { processClubImage } from '../media/image';
import { UPLOAD_URL_TTL_SECONDS } from '../media/service';
import { updateClubRow } from './repository';
import { clubFor, listed, toClubDetail } from './service';

/**
 * A club's logo and cover (ROADMAP 6.2): the profile image flow, for the club's admins and
 * owner (`club.update`). The upload sits in the uploader's private prefix; only the processed
 * WebP, metadata stripped, reaches the public bucket.
 */

const UPLOAD_PURPOSE = { logo: 'club-logo', cover: 'club-cover' } as const satisfies Record<
  ClubMediaPurpose,
  UploadPurpose
>;

const KEY_FIELD = { logo: 'logoKey', cover: 'coverKey' } as const satisfies Record<
  ClubMediaPurpose,
  string
>;

function isAcceptedType(value: string | undefined): boolean {
  return PROFILE_MEDIA_TYPES.some((type) => type === value);
}

/** POST /clubs/:slug/media/upload-url */
export async function createClubUploadUrl(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  slug: string,
  input: ClubMediaUploadRequest,
  now = new Date(),
): Promise<MediaUploadTicket> {
  const { actor: uploader } = await clubFor(db, actor, slug, 'club.update');
  const key = uploadKey(uploader.userId, UPLOAD_PURPOSE[input.purpose]);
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
 * POST /clubs/:slug/media/complete: checks the upload (uploader, size, type, a readable
 * image), writes it to the public bucket and points the club at it. The raw upload is
 * deleted in every outcome, as is the image it replaces.
 */
export async function completeClubUpload(
  db: Db,
  storage: Storage,
  revalidator: Revalidator,
  actor: Actor | null,
  slug: string,
  input: ClubMediaCompleteInput,
): Promise<ClubDetail> {
  const { club, resource, actor: uploader } = await clubFor(db, actor, slug, 'club.update');

  const upload = parseUploadKey(input.key);
  if (!upload || upload.purpose !== UPLOAD_PURPOSE[input.purpose]) {
    throw new AppError('VALIDATION_ERROR', 'Not an upload key for this purpose');
  }
  if (upload.userId !== uploader.userId) {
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
      processed = await processClubImage(original, input.purpose);
    } catch {
      throw new AppError('UPLOAD_INVALID', 'The file is not a readable image');
    }

    const publicKey = clubImageKey(club.id, input.purpose, sha8(processed));
    await storage.put({
      bucket: 'public',
      key: publicKey,
      body: processed,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE,
    });

    const field = KEY_FIELD[input.purpose];
    const previous = club[field];
    const updated = await updateClubRow(db, club.id, { [field]: publicKey });
    if (previous && previous !== publicKey) await storage.delete('public', previous);
    revalidator.notify({ type: 'club', slug, listed: listed(updated) });
    return toClubDetail(updated, resource);
  } finally {
    await storage.delete('private', input.key);
  }
}
