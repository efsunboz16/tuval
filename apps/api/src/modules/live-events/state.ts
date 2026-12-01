import {
  liveEventStatusAt,
  liveSlideAt,
  type LiveEventState,
  type LiveEventVoting,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { digitizedKey } from '../../lib/storage-keys';
import type { Artwork } from '../artworks/repository';
import { serverOf } from '../digitize/state';
import {
  findLiveEventById,
  listParticipants,
  listSubmissions,
  listVotesFor,
  type LiveEvent,
  type Submission,
} from './repository';
import { eventFor } from './service';

/**
 * What the live channel sends (ROADMAP 11.2, EVENTS.md §6): the whole state of an event,
 * read once per change and shaped for each connection.
 */

/** A work as the organiser's list shows it, its image link made once per read. */
export interface LoadedSubmission {
  submission: Submission;
  username: string;
  firstName: string;
  lastName: string;
  imageUrl: string | null;
  digitized: boolean;
}

export interface LoadedLiveState {
  event: LiveEvent;
  participants: Awaited<ReturnType<typeof listParticipants>>;
  submissions: LoadedSubmission[];
  /** The works on show in slide order (ROADMAP 11.4). */
  slides: LoadedSubmission[];
  /** The scores given to the slide on the stage when this was read, by voter. */
  votes: { submissionId: string; byVoter: Map<string, number> } | null;
}

/** Long enough for an event's run; every change makes new links anyway. */
const IMAGE_URL_TTL_SECONDS = 3 * 60 * 60;

/** Who a connection belongs to, settled when it opens. */
export interface LiveViewer {
  userId: string | null;
  manages: boolean;
}

/** The event, who is in it and their works; null once it is gone. */
export async function loadLiveState(
  db: Db,
  storage: Storage,
  id: string,
  now = new Date(),
): Promise<LoadedLiveState | null> {
  const event = await findLiveEventById(db, id);
  if (!event) return null;
  const [participants, rows] = await Promise.all([
    listParticipants(db, id),
    listSubmissions(db, id),
  ]);
  const submissions = await Promise.all(
    rows.map(async (row) => {
      // The server's digitization once kept, the phone's image until then.
      const accepted = serverOf({ digitization: row.digitization } as Artwork)?.accepted;
      const key = accepted
        ? digitizedKey(row.submission.artworkId, accepted.run)
        : row.submission.previewKey;
      return {
        submission: row.submission,
        username: row.username,
        firstName: row.firstName,
        lastName: row.lastName,
        digitized: accepted !== undefined,
        imageUrl: await storage.presignGet({
          bucket: 'private',
          key,
          expiresInSeconds: IMAGE_URL_TTL_SECONDS,
        }),
      };
    }),
  );
  const slides = submissions
    .filter((work) => work.submission.slideOrder !== null && work.submission.hiddenAt === null)
    .sort((a, b) => (a.submission.slideOrder ?? 0) - (b.submission.slideOrder ?? 0));
  const current = currentSlide({ event, slides }, now)?.work;
  const votes = current
    ? {
        submissionId: current.submission.id,
        byVoter: new Map(
          (await listVotesFor(db, current.submission.id)).map((vote) => [vote.voterId, vote.score]),
        ),
      }
    : null;
  return { event, participants, submissions, slides, votes };
}

/** The slide at `now` and the work on it; null outside voting. */
function currentSlide({ event, slides }: Pick<LoadedLiveState, 'event' | 'slides'>, now: Date) {
  if (event.status !== 'voting') return null;
  const at = liveSlideAt(event, event.settings.slideSeconds * 1000, now);
  if (!at) return null;
  const work = at.done ? undefined : slides[at.index];
  return { at, work };
}

/** The viewer of an event's channel; 404 for those who may not see it. */
export async function liveViewer(db: Db, actor: Actor | null, id: string): Promise<LiveViewer> {
  const found = await eventFor(db, actor, await findLiveEventById(db, id));
  return { userId: actor?.userId ?? null, manages: found.manages };
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

/**
 * One message: the status as of `now` (a late timed job never shows), the server's
 * clock, and, for those who run it, the code and the names.
 */
export function liveStateFor(
  loaded: LoadedLiveState,
  viewer: LiveViewer,
  now: Date,
): LiveEventState {
  const { event, participants, submissions, votes } = loaded;
  const status = liveEventStatusAt(event, now);
  const own = submissions.find((work) => work.submission.userId === viewer.userId)?.submission;
  const slide = currentSlide(loaded, now);
  const onStage = slide?.work?.submission;
  const voting: LiveEventVoting | null = slide
    ? {
        slideIndex: slide.at.index,
        slideCount: event.slideCount,
        slideStartedAt: slide.at.startedAt.toISOString(),
        slideEndsAt: iso(slide.at.endsAt),
        remainingMs: Math.round(slide.at.remainingMs),
        done: slide.at.done,
        slide: slide.work
          ? { submissionId: slide.work.submission.id, imageUrl: slide.work.imageUrl }
          : null,
      }
    : null;
  const myVote =
    onStage && viewer.userId && votes?.submissionId === onStage.id
      ? (votes.byVoter.get(viewer.userId) ?? null)
      : null;
  const joined =
    viewer.userId !== null && participants.some((person) => person.userId === viewer.userId);
  return {
    id: event.id,
    slug: event.slug,
    revision: event.revision,
    status,
    serverNow: now.toISOString(),
    scheduledAt: iso(event.scheduledAt),
    drawingStartedAt: iso(event.drawingStartedAt),
    drawingEndsAt: iso(event.drawingEndsAt),
    submitClosesAt: iso(event.submitClosesAt),
    paused: event.paused,
    capacity: event.capacity,
    participantCount: participants.length,
    submissionCount: submissions.length,
    viewer: {
      joined,
      manages: viewer.manages,
      submittedAt: iso(own?.submittedAt ?? null),
      canVote: joined && own !== undefined,
      ownSlide: onStage !== undefined && onStage.userId === viewer.userId,
      vote: myVote,
    },
    voting,
    manage: viewer.manages
      ? {
          joinCode: status === 'lobby' ? event.joinCode : null,
          participants: participants.map((person) => ({
            userId: person.userId,
            username: person.username,
            firstName: person.firstName,
            lastName: person.lastName,
            joinedAt: person.joinedAt.toISOString(),
          })),
          submissions: submissions.map((work) => ({
            id: work.submission.id,
            userId: work.submission.userId,
            username: work.username,
            firstName: work.firstName,
            lastName: work.lastName,
            artworkId: work.submission.artworkId,
            submittedAt: work.submission.submittedAt.toISOString(),
            replacedAt: iso(work.submission.replacedAt),
            imageUrl: work.imageUrl,
            digitized: work.digitized,
            hiddenAt: iso(work.submission.hiddenAt),
          })),
        }
      : null,
  };
}

/** GET /live-events/:id/state: the channel's message, for polling when it cannot open. */
export async function getLiveEventState(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const viewer = await liveViewer(db, actor, id);
  const loaded = await loadLiveState(db, storage, id, now);
  if (!loaded) throw new AppError('NOT_FOUND', 'Live event not found');
  return liveStateFor(loaded, viewer, now);
}
