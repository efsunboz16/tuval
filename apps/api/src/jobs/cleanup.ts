import {
  digitizedPrefix,
  parseUploadKey,
  rawFramePrefix,
  UPLOADS_PREFIX,
} from '../lib/storage-keys';
import { failStaleDrafts, findProcessingIds } from '../modules/artworks/repository';
import { expireUploadSessions } from '../modules/upload-sessions/repository';
import type { JobHandler } from './context';

/** An upload this old was abandoned: presigned PUTs live 10 minutes, completes follow at once. */
export const ORPHAN_UPLOAD_AGE_MS = 24 * 60 * 60 * 1000;

/** Every night at 03:00 Istanbul time. */
export const ORPHAN_CLEANUP_CRON = '0 3 * * *';

/**
 * `cleanup.orphan-uploads`: deletes uploads older than a day that nothing will use, and
 * fails the drafts that waited a day for an upload that never came. An artwork's upload
 * stays while the artwork is still processing (a worker that was down must find it).
 */
export const cleanupOrphanUploads: JobHandler<'cleanup.orphan-uploads'> = async (deps) => {
  const { db, storage, logger } = deps;
  const before = new Date((deps.now?.() ?? new Date()).getTime() - ORPHAN_UPLOAD_AGE_MS);

  const old = (await storage.list('private', UPLOADS_PREFIX)).filter(
    (object) => object.lastModified !== undefined && object.lastModified < before,
  );
  const parsed = old.map((object) => ({ key: object.key, upload: parseUploadKey(object.key) }));
  const waiting = await findProcessingIds(
    db,
    parsed.flatMap(({ upload }) => (upload?.purpose === 'artwork' ? [upload.uuid] : [])),
  );
  const orphans = parsed
    .filter(({ upload }) => !(upload?.purpose === 'artwork' && waiting.has(upload.uuid)))
    .map(({ key }) => key);

  await storage.deleteMany('private', orphans);
  const failed = await failStaleDrafts(db, before);
  // A raw photo left in review (ROADMAP 9.4) goes with its draft, and so do its results.
  for (const artworkId of failed) {
    await storage.deletePrefix('private', rawFramePrefix(artworkId));
    await storage.deletePrefix('private', digitizedPrefix(artworkId));
  }

  logger.info(
    {
      deletedUploads: orphans.length,
      keptForProcessing: waiting.size,
      failedDrafts: failed.length,
    },
    'cleanup.orphan-uploads',
  );
};

/** Every five minutes. */
export const EXPIRED_SESSIONS_CRON = '*/5 * * * *';

/**
 * `cleanup.expired-sessions` (ROADMAP 7.1): open QR sessions past their time become
 * `expired` in one `UPDATE`. Reads already treat them as expired; this keeps the rows true.
 */
export const expireSessions: JobHandler<'cleanup.expired-sessions'> = async (deps) => {
  const expired = await expireUploadSessions(deps.db, deps.now?.() ?? new Date());
  if (expired > 0) deps.logger.info({ expired }, 'upload sessions expired');
};
