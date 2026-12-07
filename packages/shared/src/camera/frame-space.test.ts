import { describe, expect, it } from 'vitest';

import { toMatchingPhoto, toPhoto, toUpright, toView } from './frame-space';

/** A quad near the top-left of an upright 3:4 (portrait) picture, as normalized points. */
const UPRIGHT = [0.1, 0.2, 0.5, 0.2, 0.5, 0.6, 0.1, 0.6];

describe('toUpright', () => {
  it('keeps an upright frame as is, normalized', () => {
    const up = toUpright([48, 128, 240, 128, 240, 384, 48, 384], 480, 640, 'up');
    expect(up.aspect).toBeCloseTo(0.75);
    expect(up.points.map((v) => Math.round(v * 100) / 100)).toEqual(UPRIGHT);
  });

  it('turns a sideways sensor frame back upright, corners still TL TR BR BL', () => {
    // The sensor's 640 × 480 frame holds the portrait picture turned clockwise ('right'):
    // upright (u, v) sits at x = (1 - v) * 640, y = u * 480.
    const frame: number[] = [];
    for (let i = 0; i < 4; i++) {
      const u = UPRIGHT[2 * i] ?? 0;
      const v = UPRIGHT[2 * i + 1] ?? 0;
      frame.push((1 - v) * 640, u * 480);
    }
    const up = toUpright(frame, 640, 480, 'right');
    expect(up.aspect).toBeCloseTo(0.75);
    up.points.forEach((v, i) => expect(v).toBeCloseTo(UPRIGHT[i] ?? 0, 6));
  });

  it('undoes each turn', () => {
    for (const orientation of ['left', 'down'] as const) {
      const frame: number[] = [];
      for (let i = 0; i < 4; i++) {
        const u = UPRIGHT[2 * i] ?? 0;
        const v = UPRIGHT[2 * i + 1] ?? 0;
        if (orientation === 'left') frame.push(v * 640, (1 - u) * 480);
        else frame.push((1 - u) * 480, (1 - v) * 640);
      }
      const size = orientation === 'left' ? [640, 480] : [480, 640];
      const up = toUpright(frame, size[0] ?? 0, size[1] ?? 0, orientation);
      up.points.forEach((v, i) => expect(v).toBeCloseTo(UPRIGHT[i] ?? 0, 6));
    }
  });
});

describe('toView', () => {
  it('fits the picture inside the view, centred (contain)', () => {
    // A 3:4 picture in a 360 × 800 view: 360 × 480, 160 px above and below.
    const view = toView({ points: UPRIGHT, aspect: 0.75 }, 360, 800, 0);
    expect(view).toEqual([36, 256, 180, 256, 180, 448, 36, 448]);
  });

  it('turns the picture with the phone held sideways', () => {
    const view = toView({ points: [0, 0, 1, 0, 1, 1, 0, 1], aspect: 4 / 3 }, 360, 800, 90);
    // Landscape picture shown turned a quarter: 3:4 on screen, its top-left now at top-right.
    expect(view.slice(0, 2)).toEqual([360, 160]);
  });
});

describe('toPhoto', () => {
  it('scales the points to the photo', () => {
    expect(toPhoto({ points: UPRIGHT, aspect: 0.75 }, 3000, 4000)).toEqual([
      [300, 800],
      [1500, 800],
      [1500, 2400],
      [300, 2400],
    ]);
  });

  it('gives no suggestion when the photo is the other way round', () => {
    expect(toPhoto({ points: UPRIGHT, aspect: 0.75 }, 4000, 3000)).toBeNull();
  });
});

describe('toMatchingPhoto', () => {
  const upright = { points: [0.1, 0.2, 0.9, 0.2, 0.9, 0.8, 0.1, 0.8], aspect: 4 / 3 };

  it('maps onto a photo of the same shape, at any size', () => {
    expect(toMatchingPhoto(upright, 4000, 3000)).toEqual([
      [400, 600],
      [3600, 600],
      [3600, 2400],
      [400, 2400],
    ]);
    expect(toMatchingPhoto(upright, 4032, 3016)).not.toBeNull();
  });

  it('gives nothing for a photo of another shape', () => {
    expect(toMatchingPhoto(upright, 1920, 1080)).toBeNull();
    expect(toMatchingPhoto(upright, 3000, 4000)).toBeNull();
  });
});
