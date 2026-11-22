// The web's "Eser ekle" connection as the phone keeps it (ARCHITECTURE.md §8.2), apart
// from storage and the network so it can be tested in Node. One at a time: a new claim
// replaces the last one.
import { UPLOAD_SESSION_CLAIMED_TTL_MS } from '@tuval/shared';

import { isActive, type QueueItem } from './queue-state';

export interface WebSession {
  /** The upload session's id; drafts carry it as `uploadSessionId`. */
  id: string;
  /** The code it was claimed with: opening the same code again reuses it (claim is once). */
  token: string;
  ownerId: string;
  /**
   * Until when to add works to it, by the phone's clock: a minute short of the claimed
   * session's 30, counted from when the claim came back (the server's clock may differ).
   */
  until: string;
  /** "Bitir": close it once its works are through the queue. */
  finishing: boolean;
}

const MARGIN_MS = 60_000;

export function claimedSession(input: {
  id: string;
  token: string;
  ownerId: string;
  now: Date;
}): WebSession {
  return {
    id: input.id,
    token: input.token,
    ownerId: input.ownerId,
    until: new Date(input.now.getTime() + UPLOAD_SESSION_CLAIMED_TTL_MS - MARGIN_MS).toISOString(),
    finishing: false,
  };
}

const live = (session: WebSession, now: Date) => Date.parse(session.until) > now.getTime();

/** The session new works go to, if the signed-in person has one open. */
export function connectedSession(
  session: WebSession | null,
  ownerId: string | null,
  now: Date,
): WebSession | null {
  if (!session || session.ownerId !== ownerId || session.finishing) return null;
  return live(session, now) ? session : null;
}

/** The same code opened again on this phone, still usable: no second claim. */
export function reusableSession(
  session: WebSession | null,
  token: string,
  ownerId: string,
  now: Date,
): WebSession | null {
  if (!session || session.token !== token || session.ownerId !== ownerId) return null;
  return live(session, now) ? { ...session, finishing: false } : null;
}

export type Completion =
  /** Nothing to do (not finishing, or another account's). */
  | { type: 'none' }
  /** Works of it are still on their way. */
  | { type: 'wait' }
  /** It has run out: forget it, the web already shows what arrived. */
  | { type: 'drop' }
  | { type: 'complete'; artworkIds: string[] };

/** What to do about a session being finished, given the upload queue. */
export function completionOf(
  session: WebSession | null,
  ownerId: string | null,
  items: readonly QueueItem[],
  now: Date,
): Completion {
  if (!session?.finishing || session.ownerId !== ownerId) return { type: 'none' };
  if (!live(session, now)) return { type: 'drop' };
  const own = items.filter((item) => item.draft.uploadSessionId === session.id);
  if (own.some(isActive)) return { type: 'wait' };
  return {
    type: 'complete',
    artworkIds: own.flatMap((item) =>
      item.step === 'done' && item.artworkId ? [item.artworkId] : [],
    ),
  };
}
