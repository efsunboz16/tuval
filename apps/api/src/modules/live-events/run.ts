import { randomInt } from 'node:crypto';

import {
  LIVE_EVENT_RESULTS_DELAY_MS,
  LIVE_EVENT_REVEAL_MS,
  LIVE_EVENT_VOTING_INTRO_MS,
  liveEventStatusAt,
  liveRevealAt,
  liveSlideAt,
  nextLiveEventDeadline,
  type ExtendLiveDrawingInput,
  type LiveEventState,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { JobQueue } from '../../lib/jobs';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import type { Club } from '../clubs/repository';
import { writePlaces } from './places';
import {
  appendLog,
  countSent,
  listOverdueLiveEvents,
  listShowableSubmissions,
  listSlides,
  lockLiveEvent,
  placeCountOf,
  setSlideOrder,
  signalLiveEvent,
  updateLiveEventById,
  type LiveEvent,
  type NewLiveEvent,
} from './repository';
import { managed, notifyLiveEvent } from './service';
import { liveStateFor, loadLiveState } from './state';

/**
 * Running an event (ROADMAP 11.2, 11.8; EVENTS.md §3, §6): the state machine on the
 * server. The organiser starts the drawing; from there the evening runs by itself. The
 * drawing ends with its time (or the organiser), photos close with the grace (or once
 * everyone has sent one, or the organiser), the vote begins at once ("voting begins",
 * then the works one by one, each moving on with its time or once everyone has scored it),
 * and the places come up by the clock after the last work. Every step is written under
 * the event's lock, logged, and signalled to the live channel on commit; the next moment
 * is a `live-event.advance` job, with a sweep every minute behind it, and readers see the
 * slides and the places as of now, so a restart or a late job loses nothing.
 */

const MINUTE = 60_000;
const SECOND = 1_000;

export interface Step {
  values: Partial<NewLiveEvent>;
  kind: string;
  payload?: Record<string, unknown>;
}

/** What to do to the event, decided under its lock (null: nothing). */
export type StepOf = (event: LiveEvent, tx: Db) => Step | null | Promise<Step | null>;

export function lockedState(message: string): never {
  throw new AppError('LIVE_EVENT_LOCKED', message);
}

/** A fair shuffle (Fisher–Yates with the system's randomness). */
export function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** How long each work is on the stage. */
export const slideMsOf = (event: LiveEvent) => event.settings.slideSeconds * SECOND;

/** The slide on the stage at `now`, from the event's stored slide and time. */
export const slideOf = (event: LiveEvent, now: Date) => liveSlideAt(event, slideMsOf(event), now);

const plus = (date: Date, ms: number) => new Date(date.getTime() + ms);

/** When the last work's slide ended: the moment the places count from. */
const votingEndedAt = (event: LiveEvent): Date | null =>
  event.status === 'voting' && event.slideIndex !== null && event.slideIndex >= event.slideCount
    ? event.slideStartedAt
    : null;

/** A drawing whose time is up, a grace that is over: the phase as the clock has it. */
async function catchUpPhase(db: Db, event: LiveEvent, now: Date): Promise<LiveEvent> {
  const status = liveEventStatusAt(event, now);
  if (status === event.status) return event;
  if (event.status === 'drawing' && event.drawingEndsAt) {
    await appendLog(db, {
      eventId: event.id,
      at: event.drawingEndsAt,
      actorId: null,
      kind: 'drawing_ended',
    });
  }
  if (status === 'closed' && event.submitClosesAt) {
    await appendLog(db, {
      eventId: event.id,
      at: event.submitClosesAt,
      actorId: null,
      kind: 'submissions_closed',
    });
  }
  const updated = await updateLiveEventById(db, event.id, { status, updatedAt: now });
  return updated ?? event;
}

/**
 * Photos closed: the works on show get their shuffled order, kept, and the stage says
 * "voting begins" before the first comes up. With nothing to show the evening is over.
 */
async function beginVoting(db: Db, event: LiveEvent, now: Date): Promise<LiveEvent> {
  const works = await listShowableSubmissions(db, event.id);
  if (works.length === 0) {
    await appendLog(db, { eventId: event.id, at: now, actorId: null, kind: 'nothing_to_show' });
    return (
      (await updateLiveEventById(db, event.id, {
        status: 'finished',
        resultsAt: now,
        resultsRevealed: 0,
        updatedAt: now,
      })) ?? event
    );
  }
  const order = shuffled(works.map((work) => work.id));
  await setSlideOrder(db, order, now);
  await appendLog(db, {
    eventId: event.id,
    at: now,
    actorId: null,
    kind: 'voting_started',
    payload: { order },
  });
  return (
    (await updateLiveEventById(db, event.id, {
      status: 'voting',
      votingStartedAt: now,
      slideIndex: 0,
      slideStartedAt: plus(now, LIVE_EVENT_VOTING_INTRO_MS),
      slideCount: order.length,
      paused: false,
      pausedAt: null,
      previousSlideEndedAt: null,
      updatedAt: now,
    })) ?? event
  );
}

/** Each slide that came up by itself, logged with its work; the last one's end too. */
async function catchUpSlides(db: Db, event: LiveEvent, now: Date): Promise<LiveEvent> {
  const at = slideOf(event, now);
  if (!at || event.slideIndex === null || !event.slideStartedAt) return event;
  if (at.index === event.slideIndex) return event;
  const slides = await listSlides(db, event.id);
  const slideMs = slideMsOf(event);
  for (let index = event.slideIndex + 1; index <= at.index; index += 1) {
    const shownAt = new Date(event.slideStartedAt.getTime() + (index - event.slideIndex) * slideMs);
    await appendLog(db, {
      eventId: event.id,
      at: shownAt,
      actorId: null,
      ...(index < event.slideCount
        ? { kind: 'slide', payload: { index, submissionId: slides[index]?.id ?? null } }
        : { kind: 'voting_ended' }),
    });
  }
  const updated = await updateLiveEventById(db, event.id, {
    slideIndex: at.index,
    slideStartedAt: at.startedAt,
    previousSlideEndedAt: at.previousEndedAt,
    updatedAt: now,
  });
  return updated ?? event;
}

/**
 * The last work's slide a while over (its late votes in): the places are worked out from
 * the votes once and kept on the works; the fifth comes up now.
 */
async function openResults(db: Db, event: LiveEvent, now: Date): Promise<LiveEvent> {
  const placings = await writePlaces(db, event.id, now);
  const ranked = placings.filter((placing) => placing.rank !== null).length;
  await appendLog(db, {
    eventId: event.id,
    at: now,
    actorId: null,
    kind: 'results_opened',
    payload: {
      places: placings.map(({ submissionId, rank, voteCount, scoreSum, fiveCount }) => ({
        submissionId,
        rank,
        voteCount,
        scoreSum,
        fiveCount,
      })),
    },
  });
  return (
    (await updateLiveEventById(db, event.id, {
      status: ranked === 0 ? 'finished' : 'results',
      resultsAt: now,
      resultsRevealed: 0,
      updatedAt: now,
    })) ?? event
  );
}

/** The places the clock has brought out, each logged when it came; then the podium. */
async function catchUpPlaces(db: Db, event: LiveEvent, now: Date): Promise<LiveEvent> {
  const placeCount = await placeCountOf(db, event.id);
  const at = liveRevealAt(event.resultsAt, placeCount, now);
  if (at.revealed === event.resultsRevealed && !at.finished) return event;
  const start = event.resultsAt?.getTime() ?? now.getTime();
  for (let n = event.resultsRevealed + 1; n <= at.revealed; n += 1) {
    await appendLog(db, {
      eventId: event.id,
      at: new Date(start + (n - 1) * LIVE_EVENT_REVEAL_MS),
      actorId: null,
      kind: 'result_revealed',
      payload: { place: placeCount - n + 1 },
    });
  }
  if (at.finished) {
    await appendLog(db, { eventId: event.id, at: now, actorId: null, kind: 'finished' });
  }
  return (
    (await updateLiveEventById(db, event.id, {
      resultsRevealed: at.revealed,
      ...(at.finished ? { status: 'finished' as const } : {}),
      updatedAt: now,
    })) ?? event
  );
}

/** One thing time (or a step) has done to the event, or the event as it was. */
async function catchUpOnce(db: Db, event: LiveEvent, now: Date): Promise<LiveEvent> {
  switch (event.status) {
    case 'drawing':
    case 'submitting':
      return catchUpPhase(db, event, now);
    case 'closed':
      return beginVoting(db, event, now);
    case 'voting': {
      const moved = await catchUpSlides(db, event, now);
      const ended = votingEndedAt(moved);
      if (ended && now.getTime() >= ended.getTime() + LIVE_EVENT_RESULTS_DELAY_MS) {
        return openResults(db, moved, now);
      }
      return moved;
    }
    case 'results':
      return catchUpPlaces(db, event, now);
    default:
      return event;
  }
}

/**
 * Writes down what time has already done to the event, and what follows at once: a
 * drawing whose time is up, photos closed and the vote begun, slides whose time is up,
 * the places worked out and brought out. Logged at the moment each happened, by nobody.
 */
async function catchUp(db: Db, event: LiveEvent, now: Date): Promise<LiveEvent> {
  let current = event;
  // Each pass moves one phase on; an evening has fewer phases than this.
  for (let pass = 0; pass < 8; pass += 1) {
    const next = await catchUpOnce(db, current, now);
    if (next === current) return current;
    current = next;
  }
  return current;
}

/** When the event next moves on by itself; null when only a person moves it. */
async function nextDeadline(db: Db, event: LiveEvent, now: Date): Promise<Date | null> {
  if (event.status === 'voting') {
    const ended = votingEndedAt(event);
    if (ended) return plus(ended, LIVE_EVENT_RESULTS_DELAY_MS);
    return slideOf(event, now)?.endsAt ?? null;
  }
  if (event.status === 'results') {
    return liveRevealAt(event.resultsAt, await placeCountOf(db, event.id), now).nextAt;
  }
  return nextLiveEventDeadline(event);
}

/**
 * One change under the event's lock: catch up with time, take `step` (null when there is
 * nothing to do), then whatever follows from it at once. Signals the channel when anything
 * changed and queues the next moment the event moves by itself; a vote that has begun
 * tells the phones in pockets, an evening that is over tells everyone (jobs).
 */
export async function transition(
  db: Db,
  jobs: JobQueue,
  eventId: string,
  now: Date,
  actorId: string | null,
  step: StepOf,
): Promise<LiveEvent | undefined> {
  const result = await db.transaction(async (tx) => {
    const locked = await lockLiveEvent(tx, eventId);
    if (!locked) return undefined;
    let event = await catchUp(tx, locked, now);
    const next = await step(event, tx);
    if (next) {
      event = (await updateLiveEventById(tx, eventId, { ...next.values, updatedAt: now })) ?? event;
      await appendLog(tx, {
        eventId,
        at: now,
        actorId,
        kind: next.kind,
        ...(next.payload ? { payload: next.payload } : {}),
      });
      event = await catchUp(tx, event, now);
    }
    const changed = event !== locked;
    if (changed) await signalLiveEvent(tx, eventId);
    const deadline = changed ? await nextDeadline(tx, event, now) : null;
    return { event, before: locked, deadline };
  });
  if (!result) return undefined;
  const { event, before, deadline } = result;
  if (deadline) await jobs.send('live-event.advance', { eventId }, { startAfter: deadline });
  if (before.status !== 'voting' && event.status === 'voting') {
    await jobs.send('live-event.vote-push', { eventId });
  }
  if (before.status !== 'finished' && event.status === 'finished') {
    await jobs.send('live-event.finished', { eventId });
  }
  return event;
}

/**
 * The next work comes up now, the slide before it ends here (its votes a moment longer).
 * Still paused, the new slide waits with its whole time.
 */
export async function nextSlideStep(
  event: LiveEvent,
  tx: Db,
  index: number,
  now: Date,
  payload: Record<string, unknown>,
): Promise<Step> {
  const next = index + 1;
  const slides = await listSlides(tx, event.id);
  return {
    values: {
      slideIndex: next,
      slideStartedAt: now,
      previousSlideEndedAt: now,
      ...(event.paused ? { pausedAt: now } : {}),
    },
    ...(next < event.slideCount
      ? {
          kind: 'slide',
          payload: { index: next, submissionId: slides[next]?.id ?? null, ...payload },
        }
      : { kind: 'voting_ended', payload }),
  };
}

export interface RunDeps {
  db: Db;
  storage: Storage;
  jobs: JobQueue;
  revalidator: Revalidator;
}

/** An organiser's step, answered with the state they now see. */
export async function organise(
  { db, storage, jobs }: RunDeps,
  actor: Actor | null,
  id: string,
  now: Date,
  step: StepOf,
): Promise<{ state: LiveEventState; before: LiveEvent; after: LiveEvent; club: Club }> {
  const { event: before, club, actor: admin } = await managed(db, actor, id);
  const after = await transition(db, jobs, id, now, admin.userId, step);
  const loaded = after ? await loadLiveState(db, storage, id, now) : null;
  if (!after || !loaded) throw new AppError('NOT_FOUND', 'Live event not found');
  const state = liveStateFor(loaded, { userId: admin.userId, manages: true }, now);
  return { state, before, after, club };
}

/**
 * POST /live-events/:id/start-drawing: from the lobby, the drawing time starts for
 * everyone; joining closes and the code goes. Starting again changes nothing.
 */
export async function startDrawing(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const { state, before, after, club } = await organise(deps, actor, id, now, (event) => {
    if (event.status === 'drawing') return null;
    if (event.status !== 'lobby') lockedState('Only an event in its lobby starts drawing');
    const endsAt = plus(now, event.settings.drawMinutes * MINUTE);
    return {
      values: {
        status: 'drawing',
        joinCode: null,
        drawingStartedAt: now,
        drawingEndsAt: endsAt,
        submitClosesAt: plus(endsAt, event.settings.submitGraceSeconds * SECOND),
      },
      kind: 'drawing_started',
      payload: { endsAt: endsAt.toISOString() },
    };
  });
  // Lists show it as live, without the join button.
  if (before.status !== after.status) notifyLiveEvent(deps.revalidator, club);
  return state;
}

/** POST /live-events/:id/extend-drawing: more time for everyone, the grace moves along. */
export async function extendDrawing(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  { minutes }: ExtendLiveDrawingInput,
  now = new Date(),
): Promise<LiveEventState> {
  const { state } = await organise(deps, actor, id, now, (event) => {
    if (event.status !== 'drawing' || !event.drawingEndsAt || !event.submitClosesAt) {
      lockedState('Only a running drawing gets more time');
    }
    const endsAt = plus(event.drawingEndsAt, minutes * MINUTE);
    return {
      values: {
        drawingEndsAt: endsAt,
        submitClosesAt: plus(event.submitClosesAt, minutes * MINUTE),
      },
      kind: 'drawing_extended',
      payload: { minutes, endsAt: endsAt.toISOString() },
    };
  });
  return state;
}

/**
 * POST /live-events/:id/end-drawing: the drawing ends now; the grace for photos starts
 * from here. Ending it again changes nothing.
 */
export async function endDrawing(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const { state } = await organise(deps, actor, id, now, async (event, tx) => {
    if (event.status !== 'drawing') {
      if (['submitting', 'closed', 'voting'].includes(event.status)) return null;
      lockedState('Only a running drawing ends');
    }
    // Everyone has sent a work already: no grace to wait through.
    const { joined, sent } = await countSent(tx, event.id);
    const grace = joined > 0 && sent >= joined ? 0 : event.settings.submitGraceSeconds * SECOND;
    return {
      values: {
        status: grace > 0 ? 'submitting' : 'closed',
        drawingEndsAt: now,
        submitClosesAt: plus(now, grace),
      },
      kind: 'drawing_ended',
      payload: { early: true },
    };
  });
  return state;
}

/**
 * POST /live-events/:id/close-submissions: "vote now": no more photos, in the drawing or
 * its grace; the vote begins at once.
 */
export async function closeSubmissions(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const { state } = await organise(deps, actor, id, now, (event) => {
    if (event.status === 'voting') return null;
    if (event.status !== 'drawing' && event.status !== 'submitting') {
      lockedState('Only photos still coming in are closed');
    }
    return {
      values: {
        status: 'closed',
        submitClosesAt: now,
        ...(event.status === 'drawing' ? { drawingEndsAt: now } : {}),
      },
      kind: 'submissions_closed',
      payload: { early: true },
    };
  });
  return state;
}

/**
 * Once everyone in the event has sent a work, photos close and the vote begins (11.8):
 * nobody waits for a clock nobody needs. Checked under the lock, so it happens once.
 */
export async function closeWhenEveryoneSent(
  db: Db,
  jobs: JobQueue,
  id: string,
  now = new Date(),
): Promise<void> {
  await transition(db, jobs, id, now, null, async (event, tx) => {
    if (event.status !== 'drawing' && event.status !== 'submitting') return null;
    const { joined, sent } = await countSent(tx, event.id);
    if (joined === 0 || sent < joined) return null;
    return {
      values: {
        status: 'closed',
        submitClosesAt: now,
        ...(event.status === 'drawing' ? { drawingEndsAt: now } : {}),
      },
      kind: 'submissions_closed',
      payload: { everyone: true },
    };
  });
}

/** The `live-event.advance` job: whatever time has done to the event, written down. */
export async function advanceLiveEvent(
  db: Db,
  jobs: JobQueue,
  id: string,
  now = new Date(),
): Promise<LiveEvent | undefined> {
  return transition(db, jobs, id, now, null, () => null);
}

/** The every-minute sweep: events a lost or late `live-event.advance` left behind. */
export async function advanceOverdueLiveEvents(
  db: Db,
  jobs: JobQueue,
  now = new Date(),
): Promise<string[]> {
  const ids = await listOverdueLiveEvents(db, now);
  for (const id of ids) await advanceLiveEvent(db, jobs, id, now);
  return ids;
}
