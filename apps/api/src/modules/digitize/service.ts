import type {
  DigitizationState,
  DigitizeAcceptInput,
  DigitizeRunInput,
  OwnArtwork,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { JobQueue } from '../../lib/jobs';
import { assertCan } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import { PRIVATE_VIEW_URL_TTL_SECONDS, type Storage } from '../../lib/storage';
import { digitizedKey, digitizedPrefix, rawFrameKey, uploadKey } from '../../lib/storage-keys';
import { findArtworkById, updateArtworkById, type Artwork } from '../artworks/repository';
import { isRawDraft, ownView, resourceOf, toOwnArtwork } from '../artworks/service';
import { insertAssetOnce, updateServerDigitization } from './repository';
import {
  declaredExtraFramesOf,
  declaredFrameOf,
  serverOf,
  type DeclaredFrame,
  type ServerDigitization,
} from './state';

/**
 * Server digitization of a raw photo (ROADMAP 9.4, DIGITIZATION.md §5). The draft waits in
 * `uploading` while the artist reviews runs; accepting one copies its result to where an
 * ordinary upload would be and sends the work on to `artwork.process`.
 */

export interface DigitizeOptions {
  /** DIGITIZER_URL and DIGITIZER_SECRET are set. */
  digitizer: boolean;
}

function notFound(): AppError {
  return new AppError('NOT_FOUND', 'Artwork not found');
}

async function findOwnedRaw(db: Db, actor: Actor, id: string): Promise<Artwork> {
  const artwork = await findArtworkById(db, id);
  if (!artwork || artwork.ownerId !== actor.userId) throw notFound();
  assertCan(actor, 'artwork.update', resourceOf(artwork));
  if (!isRawDraft(artwork)) {
    throw new AppError('CONFLICT', 'This artwork was not sent for server digitization');
  }
  return artwork;
}

function notWaiting(artwork: Artwork): AppError {
  return new AppError('CONFLICT', 'This artwork is not waiting for a digitization', {
    status: artwork.status,
  });
}

async function stateOf(
  storage: Storage,
  artworkId: string,
  server: ServerDigitization,
): Promise<DigitizationState> {
  const done = server.state === 'done' && server.result !== null;
  const result = done && server.result ? server.result : null;
  return {
    artworkId,
    run: server.run,
    state: server.state,
    enhance: server.enhance,
    result: result && {
      corners: result.corners,
      alternateCorners: result.alternateCorners ?? null,
      cornerConfidence: result.cornerConfidence,
      aspectSource: result.aspectSource,
      calibrationCard: result.calibrationCard ?? null,
      width: result.width,
      height: result.height,
      quality: result.quality,
      pipelineVersion: result.pipelineVersion,
    },
    imageUrl: done
      ? await storage.presignGet({
          bucket: 'private',
          key: digitizedKey(artworkId, server.run),
          expiresInSeconds: PRIVATE_VIEW_URL_TTL_SECONDS,
        })
      : null,
  };
}

/**
 * The first run checks the uploaded photo against what was declared, as `complete` does
 * for an ordinary upload, and records it as the work's raw frame. A burst's other frames
 * (ROADMAP 9.6b) are checked the same way, but one missing or not as declared is only
 * left out: the photo alone still digitizes. Returns the frames to send, the photo first.
 */
async function checkRawFrames(db: Db, storage: Storage, artwork: Artwork): Promise<number[]> {
  const key = rawFrameKey(artwork.id, 0);
  const info = await storage.head('private', key);
  if (!info) throw new AppError('UPLOAD_NOT_FOUND', 'Nothing was uploaded for this artwork');
  const declared = declaredFrameOf(artwork);
  if (!declared || info.bytes !== declared.bytes || info.contentType !== declared.mime) {
    await storage.delete('private', key);
    await updateArtworkById(db, artwork.id, { status: 'failed' });
    throw new AppError('UPLOAD_INVALID', 'The uploaded file is not the one that was declared');
  }
  await recordRawFrame(db, artwork.id, key, declared);

  const frames = [0];
  for (const [i, extra] of declaredExtraFramesOf(artwork).entries()) {
    const extraKey = rawFrameKey(artwork.id, i + 1);
    const extraInfo = await storage.head('private', extraKey);
    if (!extraInfo) continue;
    if (extraInfo.bytes !== extra.bytes || extraInfo.contentType !== extra.mime) {
      await storage.delete('private', extraKey);
      continue;
    }
    await recordRawFrame(db, artwork.id, extraKey, extra);
    frames.push(i + 1);
  }
  return frames;
}

async function recordRawFrame(
  db: Db,
  artworkId: string,
  storageKey: string,
  declared: DeclaredFrame,
): Promise<void> {
  await insertAssetOnce(db, {
    artworkId,
    kind: 'raw_frame',
    variant: null,
    format: 'jpeg',
    bucket: 'private',
    storageKey,
    width: declared.width,
    height: declared.height,
    bytes: declared.bytes,
    sha256: declared.sha256,
  });
}

/** POST /artworks/:id/digitize: a new run (the first, or after new corners or settings). */
export async function startDigitization(
  db: Db,
  storage: Storage,
  jobs: JobQueue,
  options: DigitizeOptions,
  actor: Actor,
  id: string,
  input: DigitizeRunInput,
  now = new Date(),
): Promise<DigitizationState> {
  if (!options.digitizer) {
    throw new AppError('DIGITIZER_UNAVAILABLE', 'Server digitization is not available');
  }
  const artwork = await findOwnedRaw(db, actor, id);
  if (artwork.status !== 'uploading') throw notWaiting(artwork);
  const checked = serverOf(artwork) ? null : await checkRawFrames(db, storage, artwork);

  const started = await updateServerDigitization(db, id, (current, before) =>
    current.status !== 'uploading'
      ? null
      : {
          run: (before?.run ?? 0) + 1,
          state: 'pending',
          corners: input.corners,
          suggestedCorners: input.suggestedCorners ?? before?.suggestedCorners ?? null,
          frames: before?.frames ?? checked ?? [0],
          enhance: input.enhance,
          requestedAt: now.toISOString(),
          result: null,
          error: null,
        },
  );
  if (!started) throw notWaiting(artwork);

  await jobs.send('digitize.run', { artworkId: id, run: started.server.run });
  return stateOf(storage, id, started.server);
}

/** GET /me/artworks/:id/digitization: the latest run, polled by the app while it works. */
export async function getDigitization(
  db: Db,
  storage: Storage,
  actor: Actor,
  id: string,
): Promise<DigitizationState> {
  const artwork = await findOwnedRaw(db, actor, id);
  const server = serverOf(artwork);
  if (!server) throw new AppError('NOT_FOUND', 'No digitization has been started');
  return stateOf(storage, id, server);
}

/**
 * POST /artworks/:id/digitization/accept: the artist keeps run `run`. Its result becomes
 * the work's upload and processing starts; the other runs' files are removed. Calling it
 * again for the same run returns the artwork unchanged.
 */
export async function acceptDigitization(
  db: Db,
  storage: Storage,
  jobs: JobQueue,
  actor: Actor,
  id: string,
  input: DigitizeAcceptInput,
  now = new Date(),
): Promise<OwnArtwork> {
  const artwork = await findOwnedRaw(db, actor, id);
  return acceptRun(db, storage, jobs, artwork, input, now);
}

/**
 * Keeps run `input.run` of a raw draft: the artist's accept above, or a live event's
 * work, which goes on without a review (ROADMAP 11.3).
 */
export async function acceptRun(
  db: Db,
  storage: Storage,
  jobs: JobQueue,
  artwork: Artwork,
  input: DigitizeAcceptInput,
  now = new Date(),
): Promise<OwnArtwork> {
  const { id } = artwork;
  const server = serverOf(artwork);
  if (artwork.status === 'processing' || artwork.status === 'ready') {
    if (server?.accepted?.run === input.run) return ownView(db, storage, artwork);
    throw notWaiting(artwork);
  }
  if (artwork.status !== 'uploading') throw notWaiting(artwork);
  const isLatestDone = (s: ServerDigitization | null) =>
    s !== null && s.run === input.run && s.state === 'done' && s.result !== null;
  if (!isLatestDone(server)) {
    throw new AppError('DIGITIZE_RUN_STALE', 'Only the latest finished run can be accepted', {
      run: server?.run ?? null,
    });
  }

  // Storage first: if the database step loses a race, the copy is an ordinary orphan
  // upload, which the nightly cleanup removes.
  const result = digitizedKey(id, input.run);
  const upload = uploadKey(artwork.ownerId, 'artwork', id);
  await storage.copy({
    from: { bucket: 'private', key: result },
    to: { bucket: 'private', key: upload },
    contentType: 'image/jpeg',
  });

  const accepted = await updateServerDigitization(
    db,
    id,
    (current, before) =>
      current.status === 'uploading' && isLatestDone(before) && before
        ? {
            ...before,
            accepted: { run: input.run, quarterTurns: input.quarterTurns, at: now.toISOString() },
          }
        : null,
    () => ({ status: 'processing' }),
  );
  if (!accepted?.server.result) {
    throw new AppError('DIGITIZE_RUN_STALE', 'Only the latest finished run can be accepted');
  }

  await insertAssetOnce(db, {
    artworkId: id,
    kind: 'digitized',
    variant: null,
    format: 'jpeg',
    bucket: 'private',
    storageKey: result,
    width: accepted.server.result.width,
    height: accepted.server.result.height,
    bytes: accepted.server.result.bytes,
    sha256: accepted.server.result.sha256,
  });
  await jobs.send('artwork.process', { artworkId: id });

  const others = (await storage.list('private', digitizedPrefix(id)))
    .map((object) => object.key)
    .filter((key) => key !== result);
  await storage.deleteMany('private', others);

  return toOwnArtwork(accepted.artwork, null);
}
