import {
  liveStateStatusAt,
  type LiveEventState,
  type LiveEventStatus,
} from '../schemas/live-event';

/**
 * What a participant's room shows (ROADMAP 11.8, 11.9; EVENTS.md §4), the same on the
 * web and in the app:
 * - `waiting`: in the lobby, before the organiser starts;
 * - `drawing`: the countdown and the photo (drawing, then the grace to send);
 * - `intro`: "voting begins", from the photos closing until the first work comes up;
 * - `voting`: the five score bands;
 * - `results`: the places as the stage brings them out;
 * - `finished`: one's own place and the first five;
 * - `other`: anything else (a draft, cancelled), named by its status.
 */
export type RoomPhase =
  | 'waiting'
  | 'drawing'
  | 'intro'
  | 'voting'
  | 'results'
  | 'finished'
  | 'other';

/** The statuses whose screen the clock moves on by itself: a room ticks through them. */
export const ROOM_TICKING: readonly LiveEventStatus[] = [
  'drawing',
  'submitting',
  'closed',
  'voting',
  'results',
];

/** The room's phase at the server's `now` (ms), and the status it reads as. */
export function roomPhaseOf(
  state: LiveEventState,
  serverNow: number,
): { phase: RoomPhase; status: LiveEventStatus } {
  const status = liveStateStatusAt(state, serverNow);
  const voting = state.voting;
  const phase: RoomPhase =
    status === 'published' || status === 'lobby'
      ? 'waiting'
      : status === 'drawing' || status === 'submitting'
        ? 'drawing'
        : status === 'closed'
          ? 'intro'
          : status === 'voting'
            ? voting && !voting.done && Date.parse(voting.slideStartedAt) > serverNow
              ? 'intro'
              : 'voting'
            : status === 'results'
              ? 'results'
              : status === 'finished'
                ? 'finished'
                : 'other';
  return { phase, status };
}
