import { liveEventStatusAt, type LiveEventState } from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { Actor } from '../../lib/session';
import { findLiveEventById, listParticipants, type LiveEvent } from './repository';
import { eventFor } from './service';

/**
 * What the live channel sends (ROADMAP 11.2, EVENTS.md §6): the whole state of an event,
 * read once per change and shaped for each connection.
 */

export interface LoadedLiveState {
  event: LiveEvent;
  participants: Awaited<ReturnType<typeof listParticipants>>;
}

/** Who a connection belongs to, settled when it opens. */
export interface LiveViewer {
  userId: string | null;
  manages: boolean;
}

/** The event and who is in it; null once it is gone. */
export async function loadLiveState(db: Db, id: string): Promise<LoadedLiveState | null> {
  const event = await findLiveEventById(db, id);
  if (!event) return null;
  return { event, participants: await listParticipants(db, id) };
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
  { event, participants }: LoadedLiveState,
  viewer: LiveViewer,
  now: Date,
): LiveEventState {
  const status = liveEventStatusAt(event, now);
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
    viewer: {
      joined:
        viewer.userId !== null && participants.some((person) => person.userId === viewer.userId),
      manages: viewer.manages,
    },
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
        }
      : null,
  };
}

/** GET /live-events/:id/state: the channel's message, for polling when it cannot open. */
export async function getLiveEventState(
  db: Db,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<LiveEventState> {
  const viewer = await liveViewer(db, actor, id);
  const loaded = await loadLiveState(db, id);
  if (!loaded) throw new AppError('NOT_FOUND', 'Live event not found');
  return liveStateFor(loaded, viewer, now);
}
