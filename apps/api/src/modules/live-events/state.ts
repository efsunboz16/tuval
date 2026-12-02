import {
  LIVE_EVENT_RESULTS_DELAY_MS,
  LIVE_EVENT_TOP,
  liveAverage,
  liveRevealAt,
  liveEventStatusAt,
  liveSlideAt,
  type LiveEventResults,
  type LiveEventState,
  type LiveEventVoting,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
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
  avatarKey: string | null;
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

/** Long enough for an event's run. */
const IMAGE_URL_TTL_SECONDS = 3 * 60 * 60;
/** A link is given out again until half its life is gone, so each one has 1.5 h left. */
const IMAGE_URL_REUSE_MS = (IMAGE_URL_TTL_SECONDS * 1000) / 2;
/** Past this many links the cache starts over (an evening's works are some hundreds). */
const IMAGE_URL_CACHE_MAX = 5_000;

/**
 * The links made, per storage: every change reads the whole state again (each work sent
 * is one), and signing a hundred links each time cost more than the rest of the read
 * (ROADMAP 11.7, docs/YUK-TESTI.md).
 */
const imageUrls = new WeakMap<Storage, Map<string, { url: string; madeAt: number }>>();

async function imageUrlOf(storage: Storage, key: string, now: number): Promise<string> {
  let made = imageUrls.get(storage);
  if (!made) {
    made = new Map();
    imageUrls.set(storage, made);
  }
  const kept = made.get(key);
  if (kept && now - kept.madeAt < IMAGE_URL_REUSE_MS) return kept.url;
  if (made.size >= IMAGE_URL_CACHE_MAX) made.clear();
  const url = await storage.presignGet({
    bucket: 'private',
    key,
    expiresInSeconds: IMAGE_URL_TTL_SECONDS,
  });
  made.set(key, { url, madeAt: now });
  return url;
}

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
        avatarKey: row.avatarKey,
        digitized: accepted !== undefined,
        imageUrl: await imageUrlOf(storage, key, Date.now()),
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

/** A work's place as a whole: its votes, its average. */
export const tallyOf = (submission: Submission) => ({
  rank: submission.rank,
  voteCount: submission.voteCount ?? 0,
  average: liveAverage({
    scoreSum: submission.scoreSum ?? 0,
    voteCount: submission.voteCount ?? 0,
  }),
});

/**
 * The results as the room sees them (ROADMAP 11.5): the first five revealed one at a
 * time, from the fifth up; nothing beyond what the stage has shown. Images only for those
 * in the room. One's own place once every place is out.
 */
function resultsOf(
  { event, submissions }: LoadedLiveState,
  inRoom: boolean,
  own: Submission | undefined,
  now: Date,
): LiveEventResults | null {
  if (event.status !== 'results' && event.status !== 'finished') return null;
  const ranked = submissions.filter((work) => work.submission.rank !== null);
  const placeCount = Math.min(LIVE_EVENT_TOP, ranked.length);
  // By the clock, as the slides: a late job never holds a place back (11.8).
  const at = liveRevealAt(event.resultsAt, placeCount, now);
  const finished = event.status === 'finished' || at.finished;
  const revealed = finished ? placeCount : at.revealed;
  const placings = ranked
    .filter(
      ({ submission: { rank } }) =>
        rank !== null && rank <= placeCount && rank > placeCount - revealed,
    )
    .sort((a, b) => (a.submission.rank ?? 0) - (b.submission.rank ?? 0))
    .map((work) => ({
      userId: work.submission.userId,
      username: work.username,
      firstName: work.firstName,
      lastName: work.lastName,
      submissionId: work.submission.id,
      artworkId: work.submission.artworkId,
      ...tallyOf(work.submission),
      rank: work.submission.rank ?? 0,
      imageUrl: inRoom ? work.imageUrl : null,
      avatarUrl: publicAssetUrl(work.avatarKey),
    }));
  const { rank, average, voteCount } = own
    ? tallyOf(own)
    : { rank: null, average: null, voteCount: 0 };
  return {
    revealed,
    nextAt: finished ? null : iso(at.nextAt),
    placeCount,
    rankedCount: ranked.length,
    placings,
    mine: finished && own ? { rank, average, voteCount } : null,
  };
}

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
  const results = resultsOf(
    loaded,
    viewer.manages ||
      (viewer.userId !== null && participants.some((p) => p.userId === viewer.userId)),
    submissions.find((work) => work.submission.userId === viewer.userId)?.submission,
    now,
  );
  // The podium's moment is the clock's too: finished before the job has written it.
  const status =
    event.status === 'results' && results?.nextAt === null
      ? 'finished'
      : liveEventStatusAt(event, now);
  const own = submissions.find((work) => work.submission.userId === viewer.userId)?.submission;
  const slide = currentSlide(loaded, now);
  const onStage = slide?.work?.submission;
  const inRoom = new Set(participants.map((person) => person.userId));
  // Those who vote: in the event with a work sent; never for their own (EVENTS.md §2).
  const voters = submissions.filter((work) => inRoom.has(work.submission.userId)).length;
  const voting: LiveEventVoting | null = slide
    ? {
        slideIndex: slide.at.index,
        slideCount: event.slideCount,
        slideStartedAt: slide.at.startedAt.toISOString(),
        slideEndsAt: iso(slide.at.endsAt),
        remainingMs: Math.round(slide.at.remainingMs),
        done: slide.at.done,
        voteCount: onStage && votes?.submissionId === onStage.id ? votes.byVoter.size : 0,
        voterCount: onStage ? Math.max(0, voters - (inRoom.has(onStage.userId) ? 1 : 0)) : 0,
        resultsAt: slide.at.done
          ? new Date(slide.at.startedAt.getTime() + LIVE_EVENT_RESULTS_DELAY_MS).toISOString()
          : null,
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
    results,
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
