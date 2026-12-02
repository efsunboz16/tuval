import { describe, expect, it } from 'vitest';

import {
  liveAverage,
  rankLiveWorks,
  liveSlideAt,
  liveRevealAt,
  LIVE_EVENT_PODIUM_MS,
  LIVE_EVENT_REVEAL_MS,
  clockOffsetMs,
  formatCountdown,
  liveEventStatusAt,
  nextLiveEventDeadline,
  remainingMs,
  type LiveEventClock,
} from './live-event';

const at = (iso: string) => new Date(iso);

describe('liveEventStatusAt', () => {
  const drawing: LiveEventClock = {
    status: 'drawing',
    drawingEndsAt: at('2026-12-01T10:45:00Z'),
    submitClosesAt: at('2026-12-01T10:47:00Z'),
  };

  it('keeps a drawing until its time is up', () => {
    expect(liveEventStatusAt(drawing, at('2026-12-01T10:44:59Z'))).toBe('drawing');
  });

  it('moves a drawing whose time is up to submitting, then closed', () => {
    expect(liveEventStatusAt(drawing, at('2026-12-01T10:45:00Z'))).toBe('submitting');
    expect(liveEventStatusAt(drawing, at('2026-12-01T10:47:00Z'))).toBe('closed');
  });

  it('closes a drawing at once when there is no grace', () => {
    const noGrace = { ...drawing, submitClosesAt: drawing.drawingEndsAt };
    expect(liveEventStatusAt(noGrace, at('2026-12-01T10:45:00Z'))).toBe('closed');
  });

  it('closes a submitting event at its close', () => {
    const submitting = { ...drawing, status: 'submitting' as const };
    expect(liveEventStatusAt(submitting, at('2026-12-01T10:46:00Z'))).toBe('submitting');
    expect(liveEventStatusAt(submitting, at('2026-12-01T10:48:00Z'))).toBe('closed');
  });

  it('leaves the states only a person moves', () => {
    for (const status of ['published', 'lobby', 'closed', 'voting', 'cancelled'] as const) {
      expect(liveEventStatusAt({ ...drawing, status }, at('2027-01-01T00:00:00Z'))).toBe(status);
    }
  });

  it('names the next moment by status', () => {
    expect(nextLiveEventDeadline(drawing)).toEqual(drawing.drawingEndsAt);
    expect(nextLiveEventDeadline({ ...drawing, status: 'submitting' })).toEqual(
      drawing.submitClosesAt,
    );
    expect(nextLiveEventDeadline({ ...drawing, status: 'lobby' })).toBeNull();
  });
});

describe('the server clock', () => {
  const serverNow = '2026-12-01T10:00:10.000Z';
  const server = Date.parse(serverNow);

  it('takes half the round trip off a polled answer', () => {
    // Sent at server - 5 s (local), back 400 ms later: the device is 5 s - 200 ms behind.
    const sentAt = server - 5_000;
    expect(clockOffsetMs(serverNow, sentAt + 400, sentAt)).toBe(4_800);
  });

  it('reads a pushed message as it arrives', () => {
    expect(clockOffsetMs(serverNow, server + 3_000)).toBe(-3_000);
  });

  it('counts down on the server clock even with a wrong phone clock', () => {
    const offset = clockOffsetMs(serverNow, server - 60_000);
    // The phone is a minute behind; ten seconds later on its clock, 20 s are left.
    expect(remainingMs('2026-12-01T10:00:40.000Z', offset, server - 50_000)).toBe(20_000);
    expect(remainingMs('2026-12-01T10:00:00.000Z', offset, server)).toBe(0);
    expect(remainingMs(null, offset, server)).toBe(0);
  });
});

describe('formatCountdown', () => {
  it('reads as minutes and seconds, hours when there are any', () => {
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(245_000)).toBe('4:05');
    expect(formatCountdown(2_699_001)).toBe('45:00');
    expect(formatCountdown(3_723_000)).toBe('1:02:03');
    expect(formatCountdown(-5)).toBe('0:00');
  });
});

describe('liveSlideAt', () => {
  const t = new Date('2026-12-01T18:00:00Z');
  const ms = 30_000;
  const at = (offset: number) => new Date(t.getTime() + offset);
  const clock = {
    slideIndex: 0,
    slideStartedAt: t,
    slideCount: 3,
    paused: false,
    pausedAt: null,
    previousSlideEndedAt: null,
  };

  it('is nothing before the vote', () => {
    expect(liveSlideAt({ ...clock, slideIndex: null }, ms, t)).toBeNull();
  });

  it('moves on by every full slide time, the previous slide ending as the next starts', () => {
    expect(liveSlideAt(clock, ms, at(5_000))).toMatchObject({
      index: 0,
      endsAt: at(ms),
      remainingMs: 25_000,
      previousEndedAt: null,
    });
    expect(liveSlideAt(clock, ms, at(ms + 1))).toMatchObject({
      index: 1,
      startedAt: at(ms),
      endsAt: at(2 * ms),
      previousEndedAt: at(ms),
    });
  });

  it('is done after the last slide, and stays so', () => {
    for (const offset of [3 * ms, 10 * ms]) {
      expect(liveSlideAt(clock, ms, at(offset))).toMatchObject({
        index: 3,
        done: true,
        endsAt: null,
        startedAt: at(3 * ms),
        previousEndedAt: at(3 * ms),
      });
    }
  });

  it('holds while paused, with the time it had left', () => {
    const paused = { ...clock, paused: true, pausedAt: at(10_000) };
    expect(liveSlideAt(paused, ms, at(10 * ms))).toMatchObject({
      index: 0,
      endsAt: null,
      remainingMs: 20_000,
      done: false,
    });
  });
});

describe('rankLiveWorks', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 18, minute));
  const work = (id: string, minute = 0, hidden = false) => ({
    id,
    submittedAt: at(minute),
    hidden,
  });
  const votes = (submissionId: string, ...scores: number[]) =>
    scores.map((score) => ({ submissionId, score }));
  const order = (placings: ReturnType<typeof rankLiveWorks>) =>
    placings.map((placing) => [placing.submissionId, placing.rank]);

  it('places by the average, so not voting never counts against a work', () => {
    const placings = rankLiveWorks(
      [work('a'), work('b'), work('c')],
      [...votes('a', 3, 3, 3, 3), ...votes('b', 5), ...votes('c', 4, 4)],
    );
    expect(order(placings)).toEqual([
      ['b', 1],
      ['c', 2],
      ['a', 3],
    ]);
    expect(placings[0]).toMatchObject({ voteCount: 1, scoreSum: 5, fiveCount: 1 });
    expect(liveAverage(placings[2] ?? { scoreSum: 0, voteCount: 0 })).toBe(3);
  });

  it('breaks a tie by more fives, then more votes, then the earlier work, then the id', () => {
    // a and b: 4.0 each; b has a five.
    expect(
      order(rankLiveWorks([work('a'), work('b')], [...votes('a', 4, 4), ...votes('b', 5, 3)])),
    ).toEqual([
      ['b', 1],
      ['a', 2],
    ]);
    // Same average and fives: more votes wins.
    expect(
      order(rankLiveWorks([work('a'), work('b')], [...votes('a', 4), ...votes('b', 4, 4)])),
    ).toEqual([
      ['b', 1],
      ['a', 2],
    ]);
    // All the same: the earlier work, then the id.
    expect(
      order(rankLiveWorks([work('a', 5), work('b', 1)], [...votes('a', 4), ...votes('b', 4)])),
    ).toEqual([
      ['b', 1],
      ['a', 2],
    ]);
    expect(order(rankLiveWorks([work('b', 1), work('a', 1)], []))).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
  });

  it('compares averages exactly (2/3 against 0.666…)', () => {
    // 2/3 + 0 … : a = (5+5+5+5+5+1)/6 = 26/6, b = 13/3: equal; a has more fives.
    expect(
      order(
        rankLiveWorks(
          [work('a'), work('b')],
          [...votes('a', 5, 5, 5, 5, 5, 1), ...votes('b', 5, 5, 3)],
        ),
      ),
    ).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
  });

  it('puts works nobody scored after the scored, and does not place hidden ones', () => {
    const placings = rankLiveWorks(
      [work('quiet'), work('low'), work('gone', 0, true)],
      [...votes('low', 1), ...votes('gone', 5, 5)],
    );
    expect(order(placings)).toEqual([
      ['low', 1],
      ['quiet', 2],
      ['gone', null],
    ]);
    expect(liveAverage(placings[1] ?? { scoreSum: 0, voteCount: 0 })).toBeNull();
  });

  it('ignores votes for works it does not know', () => {
    expect(order(rankLiveWorks([work('a')], votes('x', 5)))).toEqual([['a', 1]]);
  });
});

describe('liveRevealAt', () => {
  const start = new Date('2026-12-02T18:00:00Z');
  const at = (ms: number) => new Date(start.getTime() + ms);

  it('reveals the fifth at the start, then one place at a time, then the podium', () => {
    expect(liveRevealAt(start, 5, at(-1))).toEqual({ revealed: 0, finished: false, nextAt: start });
    expect(liveRevealAt(start, 5, start)).toEqual({
      revealed: 1,
      finished: false,
      nextAt: at(LIVE_EVENT_REVEAL_MS),
    });
    expect(liveRevealAt(start, 5, at(4 * LIVE_EVENT_REVEAL_MS))).toEqual({
      revealed: 5,
      finished: false,
      nextAt: at(4 * LIVE_EVENT_REVEAL_MS + LIVE_EVENT_PODIUM_MS),
    });
    expect(liveRevealAt(start, 5, at(4 * LIVE_EVENT_REVEAL_MS + LIVE_EVENT_PODIUM_MS))).toEqual({
      revealed: 5,
      finished: true,
      nextAt: null,
    });
  });

  it('shows fewer places for fewer works, and nothing to show is over at once', () => {
    expect(liveRevealAt(start, 2, at(LIVE_EVENT_REVEAL_MS))).toMatchObject({ revealed: 2 });
    expect(liveRevealAt(start, 0, start)).toEqual({ revealed: 0, finished: true, nextAt: null });
  });
});
