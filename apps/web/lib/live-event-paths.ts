/** Live event addresses (ROADMAP 11.1). Free of server-only imports, so client components use them too. */

import { liveEventJoinPath, liveEventRoomPath as roomPathOf } from '@tuval/shared';

import { clubPath } from '@/lib/club-paths';

export const LIVE_EVENTS_PATH = '/etkinlikler';

/** The event's page; the stage's QR code opens the same address. */
export function liveEventPath(slug: string): string {
  return liveEventJoinPath(slug);
}

/** The stage for the projector (ROADMAP 11.4): only those who run the event. */
export function liveEventStagePath(slug: string): string {
  return `${liveEventPath(slug)}/sahne`;
}

/** A participant's room on their phone (ROADMAP 11.8): the countdown, the photo, the vote. */
export function liveEventRoomPath(slug: string): string {
  return roomPathOf(slug);
}

/** Typing the six-digit code from the stage. */
export const LIVE_EVENT_CODE_PATH = `${LIVE_EVENTS_PATH}/katil`;

/** The club's live events in its management: the list, an event's wizard and lobby. */
export function clubLiveEventsManagePath(slug: string): string {
  return `${clubPath(slug)}/yonetim/etkinlikler`;
}

/**
 * The wizard's steps, as `?adim=` names them; the type is chosen when the draft is
 * started (EVENTS.md §3), the lobby opens once it is out.
 */
export const LIVE_EVENT_WIZARD_STEPS = ['bilgi', 'kapsam', 'sureler', 'onizleme', 'lobi'] as const;
export type LiveEventWizardStep = (typeof LIVE_EVENT_WIZARD_STEPS)[number];

export function clubLiveEventEditPath(
  slug: string,
  id: string,
  step?: LiveEventWizardStep,
): string {
  const base = `${clubLiveEventsManagePath(slug)}/${id}`;
  return step && step !== 'bilgi' ? `${base}?adim=${step}` : base;
}
