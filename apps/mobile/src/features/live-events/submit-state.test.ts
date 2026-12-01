import { describe, expect, it } from 'vitest';

import { quadOfCorners, sendErrorOf } from './submit-state';

describe('sending a live event’s work', () => {
  it('reads the server’s refusals', () => {
    expect(sendErrorOf(409, 'LIVE_EVENT_SUBMISSION_LATE')).toBe('late');
    expect(sendErrorOf(409, 'LIVE_EVENT_CLOSED')).toBe('closed');
    expect(sendErrorOf(403, 'LIVE_EVENT_NOT_JOINED')).toBe('notJoined');
    expect(sendErrorOf(429, null)).toBe('tooMany');
    expect(sendErrorOf(503, null)).toBe('offline');
    expect(sendErrorOf(400, 'VALIDATION_ERROR')).toBe('failed');
  });

  it('turns the camera’s corners into the warp’s quad', () => {
    expect(
      quadOfCorners([
        [1, 2],
        [3, 4],
        [5, 6],
        [7, 8],
      ]),
    ).toEqual([
      { x: 1, y: 2 },
      { x: 3, y: 4 },
      { x: 5, y: 6 },
      { x: 7, y: 8 },
    ]);
  });
});
