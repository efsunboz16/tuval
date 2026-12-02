import {
  ARTWORK_TITLE_MAX,
  LIVE_EVENT_SUBMITTING,
  liveEventStatusAt,
  positionBetween,
  slugWithId,
  type CompleteLiveEventSubmissionInput,
  type CreateLiveEventSubmissionInput,
  type DigitizeCorners,
  type LiveEventSubmission,
  type LiveEventSubmissionTicket,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { JobQueue } from '../../lib/jobs';
import type { Logger } from '../../lib/logger';
import { assertCan } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { eventPreviewKey, rawFrameKey, uploadKey } from '../../lib/storage-keys';
import {
  findArtworkById,
  findLastPosition,
  insertArtwork,
  transitionStatus,
  updateArtworkById,
  type Artwork,
} from '../artworks/repository';
import { presignArtworkUpload, searchTextOf } from '../artworks/service';
import { updateServerDigitization } from '../digitize/repository';
import { acceptRun } from '../digitize/service';
import { serverOf } from '../digitize/state';
import { ensureProfile } from '../profiles/service';
import {
  appendLog,
  countSent,
  findLiveEventById,
  findParticipant,
  findSubmission,
  lockLiveEvent,
  signalLiveEvent,
  upsertSubmission,
} from './repository';
import { closeWhenEveryoneSent } from './run';
import { eventFor } from './service';

/**
 * Sending a work to a live event (ROADMAP 11.3, EVENTS.md §3.4–3.5, §7).
 *
 * The phone sends the photo as taken and its own corrected image. The work is an artwork
 * of the person's (private, titled after the event), waiting for its raw photo as a
 * server digitization does. Completing checks both files and takes the moment the photo
 * reached storage as the time it was sent: within the grace it counts, after it the work
 * is turned away. One work per person; a new one takes the place of the last until the
 * grace is over. The server then digitizes it ahead of other work and keeps the result
 * without a review; if it cannot, the phone's image becomes the work's.
 */

/** Ahead of other people's digitizations: a room is waiting (EVENTS.md §3.5). */
const EVENT_DIGITIZE_PRIORITY = 10;

export interface SubmissionDeps {
  db: Db;
  storage: Storage;
  jobs: JobQueue;
  logger: Logger;
  /** Server digitization is set up; without it the phone's image is the work's. */
  digitizer: boolean;
}

/** What a live event's work carries in `artworks.digitization`. */
type EventDraft = {
  declared: { mime: string; bytes: number };
  source: 'raw';
  eventPreview: { mime: string; bytes: number };
  eventSuggestedCorners: DigitizeCorners | null;
};

const draftOf = (artwork: Artwork) => artwork.digitization as Partial<EventDraft> | null;

const dateFormat = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Istanbul',
});

/** "Akşam çizimi — 1 Aralık 2026", within the title's length. */
export function eventWorkTitle(eventTitle: string, at: Date): string {
  const suffix = ` — ${dateFormat.format(at)}`;
  const room = ARTWORK_TITLE_MAX - suffix.length;
  const name =
    eventTitle.length > room ? `${eventTitle.slice(0, room - 1).trimEnd()}…` : eventTitle;
  return `${name}${suffix}`;
}

function requireJpeg(input: CreateLiveEventSubmissionInput) {
  for (const field of ['file', 'preview'] as const) {
    if (input[field].mime !== 'image/jpeg') {
      throw new AppError('VALIDATION_ERROR', 'A live event’s photos are sent as JPEG', {
        issues: [{ path: `${field}.mime`, message: 'Expected image/jpeg' }],
      });
    }
  }
}

async function participantOf(db: Db, eventId: string, actor: Actor) {
  const participant = await findParticipant(db, eventId, actor.userId);
  if (participant?.status !== 'joined') {
    throw new AppError('LIVE_EVENT_NOT_JOINED', 'Only those who joined send a work');
  }
}

/** POST /live-events/:id/submissions: a draft for the work and where to PUT its files. */
export async function createSubmission(
  { db, storage }: SubmissionDeps,
  actor: Actor | null,
  eventId: string,
  input: CreateLiveEventSubmissionInput,
  now = new Date(),
): Promise<LiveEventSubmissionTicket> {
  const { event } = await eventFor(db, actor, await findLiveEventById(db, eventId));
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  assertCan(actor, 'artwork.create', { type: 'artwork', ownerId: actor.userId });
  requireJpeg(input);
  await participantOf(db, event.id, actor);
  if (!LIVE_EVENT_SUBMITTING.includes(liveEventStatusAt(event, now))) {
    throw new AppError('LIVE_EVENT_CLOSED', 'Works are taken while drawing and in the grace');
  }

  await ensureProfile(db, { userId: actor.userId, name: actor.name });
  const title = eventWorkTitle(event.title, event.drawingStartedAt ?? now);
  const { file, preview } = input;
  const draft: EventDraft = {
    declared: { ...file },
    source: 'raw',
    eventPreview: { ...preview },
    eventSuggestedCorners: input.suggestedCorners,
  };
  const artwork = await insertArtwork(db, {
    ownerId: actor.userId,
    title,
    slug: slugWithId(title),
    medium: 'diger',
    tags: [],
    // Participants may be minors: putting it on show is their own decision (EVENTS.md §7).
    visibility: 'private',
    status: 'uploading',
    position: positionBetween(await findLastPosition(db, actor.userId), null),
    aspectRatio: preview.width / preview.height,
    digitization: draft,
    searchText: searchTextOf(title, []),
    liveEventId: event.id,
    // The moment it was begun, inside the grace: the earliest its photo can count.
    createdAt: now,
    updatedAt: now,
  });
  const [upload, previewUpload] = await Promise.all([
    presignArtworkUpload(storage, rawFrameKey(artwork.id, 0), file, now),
    presignArtworkUpload(storage, eventPreviewKey(artwork.id), preview, now),
  ]);
  return { artworkId: artwork.id, upload, previewUpload };
}

/** Deletes a work that will not count, and its files in the background. */
async function discard(db: Db, jobs: JobQueue, artworkId: string, now: Date) {
  await updateArtworkById(db, artworkId, { deletedAt: now });
  await jobs.send('artwork.delete-assets', { artworkId });
}

const late = () =>
  new AppError('LIVE_EVENT_SUBMISSION_LATE', 'The photo arrived after the grace was over');

/**
 * POST /live-events/:id/submissions/complete: both files are up. Counts the work at the
 * moment its photo reached storage, under the event's lock; calling it again returns the
 * same answer.
 */
export async function completeSubmission(
  deps: SubmissionDeps,
  actor: Actor | null,
  eventId: string,
  { artworkId }: CompleteLiveEventSubmissionInput,
  now = new Date(),
): Promise<LiveEventSubmission> {
  const { db, storage, jobs } = deps;
  const { event } = await eventFor(db, actor, await findLiveEventById(db, eventId));
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  const artwork = await findArtworkById(db, artworkId);
  const draft = artwork ? draftOf(artwork) : null;
  if (
    !artwork ||
    artwork.ownerId !== actor.userId ||
    artwork.liveEventId !== event.id ||
    !draft?.eventPreview
  ) {
    throw new AppError('NOT_FOUND', 'No such work for this event');
  }
  const counted = await findSubmission(db, event.id, actor.userId);
  if (counted?.artworkId === artwork.id) {
    return { artworkId, submittedAt: counted.submittedAt.toISOString(), replaced: false };
  }
  if (artwork.status !== 'uploading') {
    throw new AppError('CONFLICT', 'This work is not waiting for its photo', {
      status: artwork.status,
    });
  }

  const [photo, preview] = await Promise.all([
    storage.head('private', rawFrameKey(artwork.id, 0)),
    storage.head('private', eventPreviewKey(artwork.id)),
  ]);
  if (!photo || !preview) {
    throw new AppError('UPLOAD_NOT_FOUND', 'The photo or the preview has not arrived');
  }
  const matches = (info: typeof photo, declared: { mime: string; bytes: number } | undefined) =>
    declared !== undefined && info.bytes === declared.bytes && info.contentType === declared.mime;
  if (!matches(photo, draft.declared) || !matches(preview, draft.eventPreview)) {
    await discard(db, jobs, artwork.id, now);
    throw new AppError('UPLOAD_INVALID', 'The uploaded files are not the declared ones');
  }

  // When the photo reached storage (EVENTS.md §3.4). Storage gives it to the second,
  // rounded down, so it is never put before the work was begun (which the grace allowed)
  // nor after now.
  const stored = (photo.lastModified ?? now).getTime();
  const arrivedAt = new Date(
    Math.min(Math.max(stored, artwork.createdAt.getTime()), now.getTime()),
  );
  const outcome = await db.transaction(async (tx) => {
    const locked = await lockLiveEvent(tx, event.id);
    if (!locked) throw new AppError('NOT_FOUND', 'Live event not found');
    const open =
      locked.status !== 'cancelled' &&
      locked.drawingStartedAt !== null &&
      locked.submitClosesAt !== null &&
      arrivedAt >= locked.drawingStartedAt &&
      arrivedAt <= locked.submitClosesAt;
    if (!open) return { kind: 'late' as const };
    await participantOf(tx, locked.id, actor);
    const before = await findSubmission(tx, locked.id, actor.userId);
    // An older photo finishing after a newer one does not take its place.
    if (before && before.submittedAt > arrivedAt) return { kind: 'stale' as const, before };
    const saved = await upsertSubmission(tx, {
      eventId: locked.id,
      userId: actor.userId,
      artworkId: artwork.id,
      submittedAt: arrivedAt,
      previewKey: eventPreviewKey(artwork.id),
      replacedAt: before ? now : null,
      now,
    });
    await appendLog(tx, {
      eventId: locked.id,
      at: now,
      actorId: actor.userId,
      kind: before ? 'replaced' : 'submitted',
      payload: {
        artworkId: artwork.id,
        submittedAt: arrivedAt.toISOString(),
        ...(before ? { previousArtworkId: before.artworkId } : {}),
      },
    });
    await signalLiveEvent(tx, locked.id);
    return { kind: 'saved' as const, saved, previous: before?.artworkId ?? null };
  });

  if (outcome.kind === 'late') {
    await discard(db, jobs, artwork.id, now);
    throw late();
  }
  if (outcome.kind === 'stale') {
    await discard(db, jobs, artwork.id, now);
    return {
      artworkId: outcome.before.artworkId,
      submittedAt: outcome.before.submittedAt.toISOString(),
      replaced: false,
    };
  }
  if (outcome.previous) await discard(db, jobs, outcome.previous, now);
  await startEventDigitization(deps, artwork, now);
  // The last one in: nobody waits for the clock (11.8). Counted after the commit without
  // the lock (of works landing together, the last to commit sees them all); only then the
  // event's lock, where it is counted again, so a hundred at once do not queue on it.
  if (!outcome.previous) {
    const { joined, sent } = await countSent(db, event.id);
    if (joined > 0 && sent >= joined) await closeWhenEveryoneSent(db, jobs, event.id, now);
  }
  return {
    artworkId: artwork.id,
    submittedAt: outcome.saved.submittedAt.toISOString(),
    replaced: outcome.previous !== null,
  };
}

/** The first run on the photo, ahead of the queue; without a digitizer, the phone's image. */
async function startEventDigitization(deps: SubmissionDeps, artwork: Artwork, now: Date) {
  if (!deps.digitizer) {
    await acceptEventPreview(deps, artwork.id);
    return;
  }
  const started = await updateServerDigitization(deps.db, artwork.id, (current, before) =>
    current.status !== 'uploading' || before
      ? null
      : {
          run: 1,
          state: 'pending',
          corners: null,
          suggestedCorners: draftOf(current)?.eventSuggestedCorners ?? null,
          frames: [0],
          enhance: true,
          requestedAt: now.toISOString(),
          result: null,
          error: null,
        },
  );
  if (!started) return;
  await deps.jobs.send(
    'digitize.run',
    { artworkId: artwork.id, run: started.server.run },
    { priority: EVENT_DIGITIZE_PRIORITY },
  );
}

/** The phone's corrected image becomes the work's upload and is processed as one. */
async function acceptEventPreview(
  { db, storage, jobs }: Pick<SubmissionDeps, 'db' | 'storage' | 'jobs'>,
  artworkId: string,
) {
  const artwork = await findArtworkById(db, artworkId);
  if (artwork?.status !== 'uploading' || !artwork.liveEventId) return;
  await storage.copy({
    from: { bucket: 'private', key: eventPreviewKey(artwork.id) },
    to: { bucket: 'private', key: uploadKey(artwork.ownerId, 'artwork', artwork.id) },
    contentType: 'image/jpeg',
  });
  const processing = await transitionStatus(db, artwork.id, 'uploading', {
    status: 'processing',
  });
  if (processing) await jobs.send('artwork.process', { artworkId: artwork.id });
}

/**
 * After a digitization run on a live event's work (the `digitize.run` job): a finished
 * run is kept without a review, a failed one leaves the phone's image. Other works, and
 * a run already superseded, are left alone.
 */
export async function settleEventWork(
  deps: Pick<SubmissionDeps, 'db' | 'storage' | 'jobs'>,
  artworkId: string,
  now = new Date(),
): Promise<void> {
  const artwork = await findArtworkById(deps.db, artworkId);
  if (!artwork?.liveEventId || artwork.status !== 'uploading' || artwork.deletedAt) return;
  const server = serverOf(artwork);
  if (server?.state === 'done') {
    await acceptRun(
      deps.db,
      deps.storage,
      deps.jobs,
      artwork,
      { run: server.run, quarterTurns: 0 },
      now,
    );
    await signalLiveEvent(deps.db, artwork.liveEventId);
  } else if (server?.state === 'failed') {
    await acceptEventPreview(deps, artwork.id);
  }
}
