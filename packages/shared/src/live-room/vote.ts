import type { LiveEventState } from '../schemas/live-event';

/**
 * What the phone shows while the vote runs (ROADMAP 11.4, EVENTS.md §3.6). The channel
 * brings the slide; a score given on this phone is remembered here too, since a vote is
 * not sent to everyone (a hundred of them would flood the channel).
 */
export type VoteScreen =
  | { kind: 'none' }
  | { kind: 'vote'; submissionId: string }
  | { kind: 'voted'; submissionId: string; score: number }
  | { kind: 'own' }
  | { kind: 'paused' }
  /** "Voting begins": the moment before the first work comes up (11.8). */
  | { kind: 'intro' }
  /** The slide's time is up; the next one is on its way. */
  | { kind: 'between' }
  | { kind: 'done' };

/** Scores this phone gave, by work. */
export type LocalVotes = ReadonlyMap<string, number>;

export function voteScreenOf(
  state: LiveEventState | null,
  votes: LocalVotes,
  serverNow: number,
): VoteScreen {
  const voting = state?.voting;
  if (!state || state.status !== 'voting' || !voting || !state.viewer.canVote) {
    return { kind: 'none' };
  }
  if (voting.done) return { kind: 'done' };
  if (state.paused) return { kind: 'paused' };
  if (Date.parse(voting.slideStartedAt) > serverNow) return { kind: 'intro' };
  const slide = voting.slide;
  if (!slide) return { kind: 'between' };
  if (state.viewer.ownSlide) return { kind: 'own' };
  const score = votes.get(slide.submissionId) ?? state.viewer.vote;
  if (score !== null && score !== undefined) {
    return { kind: 'voted', submissionId: slide.submissionId, score };
  }
  if (voting.slideEndsAt && Date.parse(voting.slideEndsAt) <= serverNow) return { kind: 'between' };
  return { kind: 'vote', submissionId: slide.submissionId };
}

/** Why a vote did not count; the screen says each. */
export type VoteError = 'closed' | 'own' | 'notSubmitted' | 'tooMany' | 'offline' | 'failed';

/**
 * What an answer to a vote means. A duplicate is no error: the earlier score stands, and
 * the answer says which (`score`), so the screen shows it.
 */
export function voteAnswerOf(
  status: number,
  code: string | null,
  details: { score?: unknown } | null,
): { ok: true; score: number | null } | { ok: false; error: VoteError } {
  if (status === 201) return { ok: true, score: null };
  if (code === 'LIVE_EVENT_VOTE_DUPLICATE') {
    return { ok: true, score: typeof details?.score === 'number' ? details.score : null };
  }
  if (code === 'LIVE_EVENT_VOTE_CLOSED') return { ok: false, error: 'closed' };
  if (code === 'LIVE_EVENT_OWN_WORK') return { ok: false, error: 'own' };
  if (code === 'LIVE_EVENT_NOT_SUBMITTED' || code === 'LIVE_EVENT_NOT_JOINED') {
    return { ok: false, error: 'notSubmitted' };
  }
  if (status === 429) return { ok: false, error: 'tooMany' };
  if (status >= 500) return { ok: false, error: 'offline' };
  return { ok: false, error: 'failed' };
}
