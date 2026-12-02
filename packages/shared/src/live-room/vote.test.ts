import type { LiveEventState } from '../schemas/live-event';
import { describe, expect, it } from 'vitest';

import { voteAnswerOf, voteScreenOf } from './vote';

const NOW = Date.parse('2026-12-01T18:00:10Z');
const WORK = '0193a000-0000-7000-8000-000000000001';

function stateWith(overrides: {
  status?: LiveEventState['status'];
  paused?: boolean;
  viewer?: Partial<LiveEventState['viewer']>;
  voting?: Partial<NonNullable<LiveEventState['voting']>> | null;
}): LiveEventState {
  return {
    id: '0193a000-0000-7000-8000-0000000000ee',
    slug: 'aksam-cizimi-k3f9',
    revision: 7,
    status: overrides.status ?? 'voting',
    serverNow: new Date(NOW).toISOString(),
    scheduledAt: null,
    drawingStartedAt: null,
    drawingEndsAt: null,
    submitClosesAt: null,
    paused: overrides.paused ?? false,
    capacity: 30,
    participantCount: 3,
    submissionCount: 3,
    viewer: {
      joined: true,
      manages: false,
      submittedAt: '2026-12-01T17:40:00Z',
      canVote: true,
      ownSlide: false,
      vote: null,
      ...overrides.viewer,
    },
    voting:
      overrides.voting === null
        ? null
        : {
            slideIndex: 0,
            slideCount: 3,
            slideStartedAt: '2026-12-01T18:00:00Z',
            slideEndsAt: '2026-12-01T18:00:30Z',
            remainingMs: 20_000,
            done: false,
            voteCount: 0,
            voterCount: 2,
            resultsAt: null,
            slide: { submissionId: WORK, imageUrl: null },
            ...overrides.voting,
          },
    manage: null,
    results: null,
  };
}

const none = new Map<string, number>();

describe('the vote screen', () => {
  it('asks for a score for the work on the stage', () => {
    expect(voteScreenOf(stateWith({}), none, NOW)).toEqual({ kind: 'vote', submissionId: WORK });
  });

  it('waits through "voting begins" until the first work is up', () => {
    const before = stateWith({ voting: { slideStartedAt: '2026-12-01T18:00:12Z' } });
    expect(voteScreenOf(before, none, NOW)).toEqual({ kind: 'intro' });
    expect(voteScreenOf(before, none, NOW + 2_000)).toEqual({ kind: 'vote', submissionId: WORK });
  });

  it('is not there outside the vote, nor for someone without a work', () => {
    expect(voteScreenOf(null, none, NOW)).toEqual({ kind: 'none' });
    expect(voteScreenOf(stateWith({ status: 'closed', voting: null }), none, NOW).kind).toBe(
      'none',
    );
    expect(voteScreenOf(stateWith({ viewer: { canVote: false } }), none, NOW).kind).toBe('none');
  });

  it('shows the score given, from this phone or from the server', () => {
    expect(voteScreenOf(stateWith({}), new Map([[WORK, 4]]), NOW)).toEqual({
      kind: 'voted',
      submissionId: WORK,
      score: 4,
    });
    expect(voteScreenOf(stateWith({ viewer: { vote: 2 } }), none, NOW)).toMatchObject({ score: 2 });
  });

  it('says it is their own work, paused, between slides and done', () => {
    expect(voteScreenOf(stateWith({ viewer: { ownSlide: true } }), none, NOW).kind).toBe('own');
    expect(voteScreenOf(stateWith({ paused: true }), none, NOW).kind).toBe('paused');
    expect(voteScreenOf(stateWith({}), none, Date.parse('2026-12-01T18:00:31Z')).kind).toBe(
      'between',
    );
    expect(voteScreenOf(stateWith({ voting: { done: true, slide: null } }), none, NOW).kind).toBe(
      'done',
    );
  });
});

describe('a vote’s answer', () => {
  it('counts a taken vote and a duplicate (with the score that stands)', () => {
    expect(voteAnswerOf(201, null, null)).toEqual({ ok: true, score: null });
    expect(voteAnswerOf(409, 'LIVE_EVENT_VOTE_DUPLICATE', { score: 3 })).toEqual({
      ok: true,
      score: 3,
    });
  });

  it('names why a vote did not count', () => {
    expect(voteAnswerOf(409, 'LIVE_EVENT_VOTE_CLOSED', null)).toEqual({
      ok: false,
      error: 'closed',
    });
    expect(voteAnswerOf(403, 'LIVE_EVENT_OWN_WORK', null)).toEqual({ ok: false, error: 'own' });
    expect(voteAnswerOf(403, 'LIVE_EVENT_NOT_SUBMITTED', null)).toEqual({
      ok: false,
      error: 'notSubmitted',
    });
    expect(voteAnswerOf(429, null, null)).toEqual({ ok: false, error: 'tooMany' });
    expect(voteAnswerOf(503, null, null)).toEqual({ ok: false, error: 'offline' });
    expect(voteAnswerOf(400, 'VALIDATION', null)).toEqual({ ok: false, error: 'failed' });
  });
});
