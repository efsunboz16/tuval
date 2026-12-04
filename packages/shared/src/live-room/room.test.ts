import type { LiveEventState } from '../schemas/live-event';
import { describe, expect, it } from 'vitest';

import { roomPhaseOf } from './room';

const NOW = Date.parse('2026-12-01T18:00:10Z');
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

function stateWith(overrides: Partial<LiveEventState>): LiveEventState {
  return {
    id: '0193a000-0000-7000-8000-0000000000ee',
    slug: 'aksam-cizimi-k3f9',
    revision: 7,
    status: 'lobby',
    serverNow: iso(0),
    scheduledAt: null,
    drawingStartedAt: null,
    drawingEndsAt: null,
    submitClosesAt: null,
    paused: false,
    capacity: 30,
    participantCount: 3,
    submissionCount: 0,
    viewer: {
      joined: true,
      manages: false,
      submittedAt: null,
      canVote: false,
      ownSlide: false,
      vote: null,
    },
    voting: null,
    manage: null,
    results: null,
    ...overrides,
  };
}

const voting = (startsIn: number, done = false): NonNullable<LiveEventState['voting']> => ({
  slideIndex: 0,
  slideCount: 3,
  slideStartedAt: iso(startsIn),
  slideEndsAt: iso(startsIn + 30_000),
  remainingMs: 30_000,
  done,
  voteCount: 0,
  voterCount: 2,
  resultsAt: null,
  slide: { submissionId: '0193a000-0000-7000-8000-000000000001', imageUrl: null },
});

describe('roomPhaseOf', () => {
  it('waits in the lobby and before it opens', () => {
    expect(roomPhaseOf(stateWith({ status: 'lobby' }), NOW).phase).toBe('waiting');
    expect(roomPhaseOf(stateWith({ status: 'published' }), NOW).phase).toBe('waiting');
  });

  it('counts down while drawing and through the grace', () => {
    const drawing = stateWith({
      status: 'drawing',
      drawingEndsAt: iso(60_000),
      submitClosesAt: iso(120_000),
    });
    expect(roomPhaseOf(drawing, NOW)).toEqual({ phase: 'drawing', status: 'drawing' });
    // The clock moves it into the grace before the server says so.
    expect(roomPhaseOf(drawing, NOW + 90_000)).toEqual({
      phase: 'drawing',
      status: 'submitting',
    });
  });

  it('says voting begins once the photos close, until the first work is up', () => {
    expect(roomPhaseOf(stateWith({ status: 'closed' }), NOW).phase).toBe('intro');
    expect(roomPhaseOf(stateWith({ status: 'voting', voting: voting(3_000) }), NOW).phase).toBe(
      'intro',
    );
    expect(roomPhaseOf(stateWith({ status: 'voting', voting: voting(0) }), NOW).phase).toBe(
      'voting',
    );
    // After the last slide the bands stay until the results open.
    expect(
      roomPhaseOf(stateWith({ status: 'voting', voting: voting(5_000, true) }), NOW).phase,
    ).toBe('voting');
  });

  it('follows the results to the end, and names anything else', () => {
    expect(roomPhaseOf(stateWith({ status: 'results' }), NOW).phase).toBe('results');
    expect(roomPhaseOf(stateWith({ status: 'finished' }), NOW).phase).toBe('finished');
    expect(roomPhaseOf(stateWith({ status: 'cancelled' }), NOW)).toEqual({
      phase: 'other',
      status: 'cancelled',
    });
  });
});
