import { randomInt } from 'node:crypto';

import {
  LIVE_EVENT_VOTE_GRACE_MS,
  type CastLiveEventVoteInput,
  type LiveEventState,
  type LiveEventVote,
  type SkipLiveSlideInput,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import { assertCan } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import {
  findLiveEventById,
  findParticipant,
  findSubmission,
  findSubmissionById,
  findVote,
  insertVote,
  listShowableSubmissions,
  listSlides,
  markSubmissionHidden,
  setSlideOrder,
  shareLockLiveEvent,
  slidesAround,
  type LiveEvent,
} from './repository';
import { lockedState, organise, slideOf, type RunDeps } from './run';
import { eventFor } from './service';

/**
 * The stage and the vote (ROADMAP 11.4, EVENTS.md §3.6). The organiser starts the vote
 * once photos are closed: the works not taken off get a shuffled order, kept, and come up
 * one by one for `slideSeconds` each, moving on by themselves (the same timed job and
 * sweep as the drawing). They may pause, skip a slide, or take a work off the stage; each
 * step is logged. Those who sent a work score the one on the stage, 1 to 5, once each,
 * never their own, only while its slide is up (and a moment after, for the network).
 */

/** A fair shuffle (Fisher–Yates with the system's randomness). */
export function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** What `voting` looks like once the event is past its photos. */
function requireVoting(event: LiveEvent, now: Date) {
  if (event.status !== 'voting') lockedState('Only a running vote has slides');
  const at = slideOf(event, now);
  if (!at) lockedState('Only a running vote has slides');
  return at;
}

/**
 * POST /live-events/:id/start-voting: from closed photos, the works on show get their
 * order and the first slide comes up. Starting again changes nothing.
 */
export async function startVoting(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const { state, before, after } = await organise(deps, actor, id, now, async (event, tx) => {
    if (event.status === 'voting') return null;
    if (event.status !== 'closed') lockedState('The vote starts once photos are closed');
    const works = await listShowableSubmissions(tx, event.id);
    if (works.length === 0) lockedState('There is no work to show');
    const order = shuffled(works.map((work) => work.id));
    await setSlideOrder(tx, order, now);
    return {
      values: {
        status: 'voting',
        votingStartedAt: now,
        slideIndex: 0,
        slideStartedAt: now,
        slideCount: order.length,
        paused: false,
        pausedAt: null,
        previousSlideEndedAt: null,
      },
      kind: 'voting_started',
      payload: { order },
    };
  });
  // Phones in a pocket hear about it (EVENTS.md §6).
  if (before.status !== after.status) {
    await deps.jobs.send('live-event.vote-push', { eventId: id });
  }
  return state;
}

/** POST /live-events/:id/pause-voting: the slide holds where it is. */
export async function pauseVoting(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const { state } = await organise(deps, actor, id, now, (event) => {
    const at = requireVoting(event, now);
    if (event.paused) return null;
    if (at.done) lockedState('Every slide has been shown');
    return {
      values: { paused: true, pausedAt: now },
      kind: 'paused',
      payload: { index: at.index },
    };
  });
  return state;
}

/** POST /live-events/:id/resume-voting: the slide goes on with the time it had left. */
export async function resumeVoting(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const { state } = await organise(deps, actor, id, now, (event) => {
    const at = requireVoting(event, now);
    if (!event.paused || !event.pausedAt || !event.slideStartedAt) return null;
    const held = now.getTime() - event.pausedAt.getTime();
    return {
      values: {
        paused: false,
        pausedAt: null,
        slideStartedAt: new Date(event.slideStartedAt.getTime() + held),
      },
      kind: 'resumed',
      payload: { index: at.index },
    };
  });
  return state;
}

/**
 * POST /live-events/:id/skip-slide: the next work comes up now. Names the slide being
 * skipped, so a double click or a slide that just moved on by itself skips nothing more.
 */
export async function skipSlide(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  { slideIndex }: SkipLiveSlideInput,
  now = new Date(),
): Promise<LiveEventState> {
  const { state } = await organise(deps, actor, id, now, async (event, tx) => {
    const at = requireVoting(event, now);
    if (at.done || at.index !== slideIndex) return null;
    const index = at.index + 1;
    const slides = await listSlides(tx, event.id);
    return {
      values: {
        slideIndex: index,
        slideStartedAt: now,
        previousSlideEndedAt: now,
        // Still paused, the new slide waits with its whole time.
        ...(event.paused ? { pausedAt: now } : {}),
      },
      ...(index < event.slideCount
        ? {
            kind: 'slide',
            payload: { index, submissionId: slides[index]?.id ?? null, skipped: true },
          }
        : { kind: 'voting_ended', payload: { skipped: true } }),
    };
  });
  return state;
}

/**
 * POST /live-events/:id/submissions/:submissionId/hide: the work leaves the stage for
 * good (kept, with who took it off). On the stage now, the next one comes up at once;
 * already shown, the slides after it keep their places. Its votes stay, uncounted (11.5).
 */
export async function hideSubmission(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  submissionId: string,
  now = new Date(),
): Promise<LiveEventState> {
  const { state } = await organise(deps, actor, id, now, async (event, tx) => {
    if (!['drawing', 'submitting', 'closed', 'voting'].includes(event.status)) {
      lockedState('Works are taken off the stage until the results');
    }
    const work = await findSubmissionById(tx, event.id, submissionId);
    if (!work) throw new AppError('NOT_FOUND', 'Work not found');
    if (work.hiddenAt) return null;
    const payload = { submissionId: work.id, userId: work.userId };
    const voting = event.status === 'voting' ? slideOf(event, now) : null;
    const rank = voting ? (await listSlides(tx, event.id)).findIndex((s) => s.id === work.id) : -1;
    await markSubmissionHidden(tx, work.id, actor?.userId ?? '', now);
    if (!voting || rank < 0) return { values: {}, kind: 'hidden', payload };
    const values: Partial<LiveEvent> = { slideCount: event.slideCount - 1 };
    if (rank < voting.index) values.slideIndex = voting.index - 1;
    if (rank === voting.index) {
      // The next work takes its place with a whole slide; this one's votes are over.
      values.slideStartedAt = now;
      values.previousSlideEndedAt = null;
      if (event.paused) values.pausedAt = now;
    }
    return { values, kind: 'hidden', payload: { ...payload, slideIndex: rank } };
  });
  return state;
}

/** Whether `submissionId` takes votes at `now`: on the stage, or just off it. */
async function votable(db: Db, event: LiveEvent, submissionId: string, now: Date) {
  if (event.status !== 'voting') return false;
  const at = slideOf(event, now);
  if (!at) return false;
  const around = await slidesAround(db, event.id, at.index);
  const at_ = now.getTime();
  const current = at.done ? undefined : around.current;
  if (current?.id === submissionId) {
    // Not before its slide came up.
    if (at_ < at.startedAt.getTime()) return false;
    if (!event.paused) return true;
    return event.pausedAt !== null && at_ - event.pausedAt.getTime() <= LIVE_EVENT_VOTE_GRACE_MS;
  }
  const previous = around.previous;
  return (
    previous?.id === submissionId &&
    at.previousEndedAt !== null &&
    at_ - at.previousEndedAt.getTime() <= LIVE_EVENT_VOTE_GRACE_MS
  );
}

/**
 * POST /live-events/:id/votes: a score for the work on the stage. Taken once per person
 * and work (`UQ(submissionId, voterId)`), from those who sent a work, never for their own,
 * only in its slide's window. The event is read under a shared lock: votes go in side by
 * side, while a skip or a pause waits for them (and they for it).
 */
export async function castVote(
  db: Db,
  actor: Actor | null,
  id: string,
  input: CastLiveEventVoteInput,
  now = new Date(),
): Promise<LiveEventVote> {
  const { resource } = await eventFor(db, actor, await findLiveEventById(db, id));
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  assertCan(actor, 'live_event.vote', resource);
  return db.transaction(async (tx) => {
    const event = await shareLockLiveEvent(tx, id);
    if (!event) throw new AppError('NOT_FOUND', 'Live event not found');
    const participant = await findParticipant(tx, id, actor.userId);
    if (participant?.status !== 'joined') {
      throw new AppError('LIVE_EVENT_NOT_JOINED', 'Only participants vote');
    }
    if (!(await findSubmission(tx, id, actor.userId))) {
      throw new AppError('LIVE_EVENT_NOT_SUBMITTED', 'Only those who sent a work vote');
    }
    const work = await findSubmissionById(tx, id, input.submissionId);
    if (!work) throw new AppError('NOT_FOUND', 'Work not found');
    if (work.userId === actor.userId) {
      throw new AppError('LIVE_EVENT_OWN_WORK', 'Nobody votes for their own work');
    }
    if (work.hiddenAt || !(await votable(tx, event, work.id, now))) {
      throw new AppError('LIVE_EVENT_VOTE_CLOSED', 'This work is not on the stage now');
    }
    const vote = await insertVote(tx, {
      eventId: id,
      submissionId: work.id,
      voterId: actor.userId,
      score: input.score,
      at: now,
    });
    if (!vote) {
      const given = await findVote(tx, work.id, actor.userId);
      throw new AppError('LIVE_EVENT_VOTE_DUPLICATE', 'Already voted for this work', {
        score: given?.score ?? null,
      });
    }
    return { submissionId: work.id, score: vote.score };
  });
}
