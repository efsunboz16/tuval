import { describe, expect, it } from 'vitest';

import {
  blocksAutoShot,
  framingIssues,
  smoothQuad,
  STEADY_MS,
  steadyProgress,
  trackSteadiness,
} from './framing';

/** A centred rectangle covering `share` of a square picture's side each way. */
const centred = (share: number) => {
  const a = (1 - share) / 2;
  const b = 1 - a;
  return [a, a, b, a, b, b, a, b];
};

describe('framingIssues', () => {
  it('passes a work filling most of the picture, face on', () => {
    expect(framingIssues(centred(0.85), 1)).toEqual([]);
  });

  it('asks to come closer to a small work and to step back from a cramped one', () => {
    expect(framingIssues(centred(0.5), 1)).toEqual(['CLOSER']);
    expect(framingIssues(centred(0.98), 1)).toEqual(['FARTHER']);
  });

  it('asks to step back when the work touches the picture’s edge', () => {
    expect(framingIssues([0.005, 0.2, 0.8, 0.2, 0.8, 0.8, 0.005, 0.8], 1)).toEqual(['FARTHER']);
  });

  it('asks to face the work when one side is much longer than its opposite', () => {
    // Keystoned: the right side shorter than the left (phone turned to the left).
    expect(framingIssues([0.08, 0.05, 0.92, 0.15, 0.92, 0.85, 0.08, 0.95], 1)).toEqual(['FACE_ON']);
  });

  it('measures in the picture’s proportions', () => {
    // Half the width of a 3:4 picture and nine tenths of its height: 45 % of it.
    expect(framingIssues([0.25, 0.05, 0.75, 0.05, 0.75, 0.95, 0.25, 0.95], 0.75)).toEqual([]);
  });
});

describe('trackSteadiness', () => {
  const quad = centred(0.8);

  it('counts a still spell from the first look and keeps it through small tremors', () => {
    const first = trackSteadiness(null, quad, 1000);
    const later = trackSteadiness(
      first,
      quad.map((v) => v + 0.025),
      1000 + STEADY_MS,
    );
    expect(later).toBe(first);
    expect(steadyProgress(later, 1000 + STEADY_MS)).toBe(1);
    expect(steadyProgress(later, 1000 + STEADY_MS / 2)).toBeCloseTo(0.5);
  });

  it('starts over when the quad moves, and stops without one', () => {
    const first = trackSteadiness(null, quad, 1000);
    const moved = trackSteadiness(
      first,
      quad.map((v) => v + 0.05),
      1300,
    );
    expect(moved?.since).toBe(1300);
    // One or two looks without a quad keep the spell; a third ends it.
    const missed = trackSteadiness(trackSteadiness(moved, null, 1400), null, 1500);
    expect(missed?.since).toBe(1300);
    expect(
      trackSteadiness(
        missed,
        quad.map((v) => v + 0.05),
        1600,
      )?.since,
    ).toBe(1300);
    expect(trackSteadiness(trackSteadiness(missed, null, 1600), null, 1700)).toBeNull();
    expect(steadyProgress(null, 2000)).toBe(0);
  });
});

describe('smoothQuad', () => {
  const quad = centred(0.8);

  it('averages a nearby quad into the last and replaces a far one', () => {
    const first = smoothQuad(null, quad);
    const near = smoothQuad(
      first,
      quad.map((v) => v + 0.02),
    );
    near?.points.forEach((v, i) => expect(v).toBeCloseTo((quad[i] ?? 0) + 0.01, 6));
    const far = smoothQuad(
      near,
      quad.map((v) => v + 0.2),
    );
    far?.points.forEach((v, i) => expect(v).toBeCloseTo((quad[i] ?? 0) + 0.2, 6));
  });

  it('keeps the last quad through two missed looks', () => {
    const first = smoothQuad(null, quad);
    const once = smoothQuad(first, null);
    const twice = smoothQuad(once, null);
    expect(twice?.points).toEqual(quad);
    expect(smoothQuad(twice, null)).toBeNull();
  });
});

describe('blocksAutoShot', () => {
  it('holds the shot only for a work at the picture’s edge', () => {
    expect(blocksAutoShot('FARTHER')).toBe(true);
    expect(blocksAutoShot('CLOSER')).toBe(false);
    expect(blocksAutoShot('FACE_ON')).toBe(false);
  });
});
