import {
  liveEventStatusAt,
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
import {
  appendLog,
  listOverdueLiveEvents,
  lockLiveEvent,
  signalLiveEvent,
  updateLiveEventById,
  type LiveEvent,
  type NewLiveEvent,
} from './repository';
import { managed, notifyLiveEvent } from './service';
import { liveStateFor, loadLiveState } from './state';

/**
 * Running an event (ROADMAP 11.2, EVENTS.md §3, §6): the state machine on the server. The
 * organiser starts the drawing, adds time or ends it early, and closes the photos; the
 * drawing's end and the grace's end come by themselves. Every step is written under the
 * event's lock, logged, and signalled to the live channel on commit; the next moment is a
 * `live-event.advance` job, with a sweep every minute behind it, and readers see the
 * status as of now (`liveEventStatusAt`), so a restart or a late job loses nothing.
 */

const MINUTE = 60_000;
const SECOND = 1_000;

interface Step {
  values: Partial<NewLiveEvent>;
  kind: string;
  payload?: Record<string, unknown>;
}

function lockedState(message: string): never {
  throw new AppError('LIVE_EVENT_LOCKED', message);
}

/**
 * Writes down what time has already done to the event: a drawing whose time is up, a
 * grace that is over. Logged at the moment it happened, by nobody.
 */
async function catchUp(db: Db, event: LiveEvent, now: Date): Promise<LiveEvent> {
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
 * One change under the event's lock: catch up with time, then take `step` (null when
 * there is nothing to do). Signals the channel when anything changed and queues the next
 * moment the event moves by itself.
 */
async function transition(
  db: Db,
  jobs: JobQueue,
  eventId: string,
  now: Date,
  actorId: string | null,
  step: (event: LiveEvent) => Step | null,
): Promise<LiveEvent | undefined> {
  const result = await db.transaction(async (tx) => {
    const locked = await lockLiveEvent(tx, eventId);
    if (!locked) return undefined;
    let event = await catchUp(tx, locked, now);
    const next = step(event);
    if (next) {
      event = (await updateLiveEventById(tx, eventId, { ...next.values, updatedAt: now })) ?? event;
      await appendLog(tx, {
        eventId,
        at: now,
        actorId,
        kind: next.kind,
        ...(next.payload ? { payload: next.payload } : {}),
      });
    }
    const changed = event !== locked;
    if (changed) await signalLiveEvent(tx, eventId);
    return { event, changed };
  });
  if (!result) return undefined;
  const deadline = nextLiveEventDeadline(result.event);
  if (result.changed && deadline) {
    await jobs.send('live-event.advance', { eventId }, { startAfter: deadline });
  }
  return result.event;
}

export interface RunDeps {
  db: Db;
  storage: Storage;
  jobs: JobQueue;
  revalidator: Revalidator;
}

/** An organiser's step, answered with the state they now see. */
async function organise(
  { db, storage, jobs }: RunDeps,
  actor: Actor | null,
  id: string,
  now: Date,
  step: (event: LiveEvent) => Step | null,
): Promise<{ state: LiveEventState; before: LiveEvent; after: LiveEvent; club: Club }> {
  const { event: before, club, actor: admin } = await managed(db, actor, id);
  const after = await transition(db, jobs, id, now, admin.userId, step);
  const loaded = after ? await loadLiveState(db, storage, id) : null;
  if (!after || !loaded) throw new AppError('NOT_FOUND', 'Live event not found');
  const state = liveStateFor(loaded, { userId: admin.userId, manages: true }, now);
  return { state, before, after, club };
}

const plus = (date: Date, ms: number) => new Date(date.getTime() + ms);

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
  const { state } = await organise(deps, actor, id, now, (event) => {
    if (event.status === 'submitting' || event.status === 'closed') return null;
    if (event.status !== 'drawing') lockedState('Only a running drawing ends');
    const grace = event.settings.submitGraceSeconds * SECOND;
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

/** POST /live-events/:id/close-submissions: no more photos, before the grace is over. */
export async function closeSubmissions(
  deps: RunDeps,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const { state } = await organise(deps, actor, id, now, (event) => {
    if (event.status === 'closed') return null;
    if (event.status !== 'submitting') lockedState('Only photos still coming in are closed');
    return {
      values: { status: 'closed', submitClosesAt: now },
      kind: 'submissions_closed',
      payload: { early: true },
    };
  });
  return state;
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
