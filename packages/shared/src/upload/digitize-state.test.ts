import type { DigitizationState } from '../schemas';
import { describe, expect, it } from 'vitest';

import {
  compareLayout,
  cornersOfQuad,
  fallbackOfStatus,
  issueCodes,
  quadOfCorners,
  DIGITIZE_TIMEOUT_MS,
  verdictOf,
} from './digitize-state';

const pending: DigitizationState = {
  artworkId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  run: 1,
  state: 'pending',
  enhance: true,
  result: null,
  imageUrl: null,
};

const done: DigitizationState = {
  ...pending,
  state: 'done',
  imageUrl: 'https://storage.example/digitized/run-1.jpg',
  result: {
    corners: [
      [10, 20],
      [410, 22],
      [408, 320],
      [12, 318],
    ],
    alternateCorners: null,
    cornerConfidence: 0.9,
    aspectSource: 'quad',
    calibrationCard: null,
    width: 400,
    height: 300,
    quality: {
      score: 55,
      verdict: 'retake',
      issues: [
        { code: 'GLARE', region: [0, 0, 0.2, 0.2] },
        { code: 'BLUR', region: null },
        { code: 'GLARE', region: [0.8, 0.8, 1, 1] },
      ],
    },
    pipelineVersion: '1.0.0',
  },
};

describe('review screen rules', () => {
  it('waits for a run, shows it when done, and gives up on failure or a long wait', () => {
    expect(verdictOf(pending, 0, 1000)).toBe('wait');
    expect(verdictOf(pending, 0, DIGITIZE_TIMEOUT_MS + 1)).toBe('timeout');
    expect(verdictOf(done, 0, DIGITIZE_TIMEOUT_MS + 1)).toBe('done');
    expect(verdictOf({ ...pending, state: 'failed' }, 0, 10)).toBe('failed');
    // Done without its link is not something to show yet.
    expect(verdictOf({ ...done, imageUrl: null }, 0, 10)).toBe('wait');
  });

  it('takes over on the phone when the server cannot digitize', () => {
    expect(fallbackOfStatus(503, 'DIGITIZER_UNAVAILABLE')).toBe('unavailable');
    expect(fallbackOfStatus(502, null)).toBe('offline');
    expect(fallbackOfStatus(429, 'RATE_LIMITED')).toBe('offline');
    expect(fallbackOfStatus(409, 'CONFLICT')).toBe('failed');
  });

  it('converts corners both ways, in whole pixels', () => {
    const quad = quadOfCorners(done.result!.corners);
    expect(quad[2]).toEqual({ x: 408, y: 320 });
    expect(cornersOfQuad([...quad.slice(0, 3), { x: 12.4, y: 317.6 }] as never)).toEqual([
      [10, 20],
      [410, 22],
      [408, 320],
      [12, 318],
    ]);
  });

  it('names each issue once', () => {
    expect(issueCodes(done)).toEqual(['GLARE', 'BLUR']);
    expect(issueCodes(null)).toEqual([]);
  });

  it('fits the result in the space, turned', () => {
    const upright = compareLayout({ width: 400, height: 300 }, 0, { width: 200, height: 400 });
    expect(upright).toMatchObject({ width: 200, height: 150, degrees: 0 });
    expect(upright.image).toEqual({ width: 200, height: 150, left: 0, top: 0 });

    const turned = compareLayout({ width: 400, height: 300 }, 1, { width: 200, height: 400 });
    // Portrait on screen; the image is laid out landscape and rotated into it.
    expect(turned).toMatchObject({ width: 200, height: 266, degrees: 90 });
    expect(turned.image).toEqual({ width: 266, height: 200, left: -33, top: 33 });
    expect(compareLayout({ width: 400, height: 300 }, 6, { width: 400, height: 400 }).degrees).toBe(
      180,
    );
  });
});
