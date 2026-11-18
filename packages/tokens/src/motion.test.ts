import { describe, expect, it } from 'vitest';

import { SPRING, springDuration, springEasing, springProgress } from './motion';

describe('springs as CSS easings', () => {
  const hang = SPRING.hang;

  it('starts at rest, overshoots a little and settles on the target', () => {
    expect(springProgress(hang, 0)).toBe(0);
    const samples = Array.from({ length: 200 }, (_, i) => springProgress(hang, i / 200));
    // Damping ratio ≈ 0.76: a slight overshoot, a few per cent at most.
    expect(Math.max(...samples)).toBeGreaterThan(1);
    expect(Math.max(...samples)).toBeLessThan(1.05);
    expect(springProgress(hang, springDuration(hang))).toBeCloseTo(1, 2);
  });

  it('settles the hang spring in under a second', () => {
    const duration = springDuration(hang);
    expect(duration).toBeGreaterThan(0.6);
    expect(duration).toBeLessThan(1);
  });

  it('handles critically damped and overdamped springs', () => {
    for (const damping of [2 * Math.sqrt(140), 60]) {
      const spring = { stiffness: 140, damping };
      const duration = springDuration(spring);
      expect(springProgress(spring, duration)).toBeGreaterThan(0.998);
      // No overshoot without oscillation.
      for (let t = 0; t <= duration; t += 0.01) {
        expect(springProgress(spring, t)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('writes a linear() curve from 0 to exactly 1', () => {
    const { easing, durationMs } = springEasing(hang, 10);
    const stops = /^linear\((.*)\)$/.exec(easing)?.[1]?.split(', ') ?? [];
    expect(stops).toHaveLength(11);
    expect(stops[0]).toBe('0');
    expect(stops.at(-1)).toBe('1');
    expect(durationMs).toBe(Math.round(springDuration(hang) * 1000));
  });
});
