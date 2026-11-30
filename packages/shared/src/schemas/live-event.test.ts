import { describe, expect, it } from 'vitest';

import {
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
