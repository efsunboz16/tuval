import { describe, expect, it } from 'vitest';

import {
  BURST_FRAMES,
  BURST_SHIFT,
  blocksBurstFrame,
  burstProgress,
  centreX,
  nextBurst,
  startBurst,
  wantsBurst,
} from './burst';

/** A quad centred at `x` across the picture. */
const quadAt = (x: number) => [x - 0.3, 0.2, x + 0.3, 0.2, x + 0.3, 0.8, x - 0.3, 0.8];

describe('burst for glare', () => {
  it('is taken only when glare was in sight', () => {
    expect(wantsBurst(['GLARE'])).toBe(true);
    expect(wantsBurst(['BLUR'])).toBe(false);
    expect(wantsBurst([])).toBe(false);
  });

  it('waits for the work to move left in the picture, then right of where it began', () => {
    const burst = startBurst(quadAt(0.5));
    expect(centreX(quadAt(0.5))).toBeCloseTo(0.5);
    // The phone moved right: the work moved left.
    expect(burstProgress(burst, quadAt(0.5))).toBe(0);
    expect(burstProgress(burst, quadAt(0.5 - BURST_SHIFT / 2))).toBeCloseTo(0.5);
    expect(burstProgress(burst, quadAt(0.5 - BURST_SHIFT))).toBe(1);
    expect(burstProgress(burst, quadAt(0.5 + BURST_SHIFT))).toBe(0);
    expect(burstProgress(burst, null)).toBe(0);

    const second = nextBurst(burst);
    expect(second).toEqual({ anchorX: burst.anchorX, step: 1 });
    if (!second) return;
    // Measured from the first frame, not the second.
    expect(burstProgress(second, quadAt(0.5 - BURST_SHIFT))).toBe(0);
    expect(burstProgress(second, quadAt(0.5 + BURST_SHIFT))).toBe(1);
    expect(nextBurst(second)).toBeNull();
    expect(BURST_FRAMES).toBe(3);
  });

  it('is not held back by the glare it is for', () => {
    expect(blocksBurstFrame('GLARE')).toBe(false);
    expect(blocksBurstFrame('BLUR')).toBe(true);
    expect(blocksBurstFrame('UNDEREXPOSED')).toBe(true);
  });
});
