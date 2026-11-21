import {
  PROFILE_MEDIA_MAX_BYTES,
  PROFILE_MEDIA_TYPES,
  type CompetitionMediaCompleteInput,
  type CompetitionMediaUploadRequest,
  type ManagedCompetition,
  type MediaUploadTicket,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { IMMUTABLE_CACHE, type Storage } from '../../lib/storage';
import { competitionCoverKey, parseUploadKey, sha8, uploadKey } from '../../lib/storage-keys';
import { processPostCover } from '../media/image';
import { UPLOAD_URL_TTL_SECONDS } from '../media/service';
import { listed } from '../clubs/service';
import { updateCompetitionById } from './repository';
import { managed, notifyCompetition, phaseOf, syncAnnouncement, toManaged } from './service';

/**
 * A competition's cover (ROADMAP 6.7): the post cover flow (1600×1000, cropped, WebP,
 * metadata stripped) for the club's admins, into the competition's own folder. Its
 * announcement post shows the same file. Finished and cancelled competitions keep theirs.
 */

const PURPOSE = 'competition-cover';

const isAcceptedType = (value: string | undefined) =>
  PROFILE_MEDIA_TYPES.some((type) => type === value);

async function changeable(db: Db, actor: Actor | null, id: string, now: Date) {
  const found = await managed(db, actor, id);
  const phase = phaseOf(found.competition, now);
  if (phase === 'results' || phase === 'cancelled') {
    throw new AppError('COMPETITION_LOCKED', 'The cover cannot change now', { field: 'cover' });
  }
  return found;
}

/** POST /competitions/:id/media/upload-url */
export async function createCompetitionUploadUrl(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  id: string,
  input: CompetitionMediaUploadRequest,
  now = new Date(),
): Promise<MediaUploadTicket> {
  const { actor: uploader } = await changeable(db, actor, id, now);
  const key = uploadKey(uploader.userId, PURPOSE);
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

/** POST /competitions/:id/media/complete: checks the upload and sets it as the cover. */
export async function completeCompetitionUpload(
  db: Db,
  storage: Storage,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  input: CompetitionMediaCompleteInput,
  now = new Date(),
): Promise<ManagedCompetition> {
  const { competition, club, actor: uploader } = await changeable(db, actor, id, now);

  const upload = parseUploadKey(input.key);
  if (!upload || upload.purpose !== PURPOSE) {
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
      processed = await processPostCover(original);
    } catch {
      throw new AppError('UPLOAD_INVALID', 'The file is not a readable image');
    }
    const key = competitionCoverKey(competition.id, sha8(processed));
    await storage.put({
      bucket: 'public',
      key,
      body: processed,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE,
    });
    const updated = await updateCompetitionById(db, competition.id, {
      coverKey: key,
      updatedAt: now,
    });
    if (!updated) throw new AppError('NOT_FOUND', 'Competition not found');
    if (competition.coverKey && competition.coverKey !== key) {
      await storage.delete('public', competition.coverKey);
    }
    if (updated.status !== 'draft') {
      await syncAnnouncement(db, updated, now);
      notifyCompetition(revalidator, club);
      revalidator.notify({ type: 'post', clubSlug: club.slug, inMagazine: listed(club) });
    }
    return await toManaged(db, updated, club, now);
  } finally {
    await storage.delete('private', input.key);
  }
}
