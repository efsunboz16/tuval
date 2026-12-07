import { describe, expect, it } from 'vitest';

import {
  applyHomography,
  arrowStep,
  cssMatrix3d,
  defaultQuad,
  fitInto,
  homography,
  isConvex,
  mapQuad,
  moveCorner,
  outputSize,
  rotateQuad,
  warpOf,
  type Quad,
} from './homography';

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

// A painting photographed from below and to the left: a trapezoid.
const skewed: Quad = [
  { x: 120, y: 80 },
  { x: 900, y: 140 },
  { x: 860, y: 1300 },
  { x: 60, y: 1200 },
];

describe('homography', () => {
  it('takes every corner where it was asked to go', () => {
    const target = defaultQuad(800, 1100);
    const m = homography(skewed, target);
    expect(m).not.toBeNull();
    skewed.forEach((corner, i) => close(applyHomography(m!, corner), target[i]!));
  });

  it('is the identity for the same quad', () => {
    const m = homography(skewed, skewed)!;
    [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((value, i) => expect(m[i]).toBeCloseTo(value, 9));
  });

  it('has no answer for a collapsed quad', () => {
    const line: Quad = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ];
    expect(homography(line, defaultQuad(10, 10))).toBeNull();
  });
});

describe('outputSize', () => {
  it('uses the longer of each pair of opposite sides', () => {
    expect(outputSize(defaultQuad(300, 400), 4096)).toEqual({ width: 300, height: 400 });
    const { width, height } = outputSize(skewed, 10_000);
    expect(width).toBe(Math.round(Math.hypot(800, 100)));
    expect(height).toBe(Math.round(Math.hypot(40, 1160)));
  });

  it('fits the long edge into the limit and keeps the ratio', () => {
    expect(outputSize(defaultQuad(8000, 6000), 4096)).toEqual({ width: 4096, height: 3072 });
  });
});

describe('rotateQuad', () => {
  it('turns a portrait into a landscape with a quarter turn and back after four', () => {
    const quad = defaultQuad(300, 400);
    expect(outputSize(rotateQuad(quad, 1), 4096)).toEqual({ width: 400, height: 300 });
    expect(rotateQuad(quad, 4)).toEqual(quad);
    expect(rotateQuad(quad, -1)).toEqual(rotateQuad(quad, 3));
  });

  it('puts the old bottom left at the top left after a clockwise turn', () => {
    const quad = defaultQuad(300, 400);
    expect(rotateQuad(quad, 1)[0]).toEqual(quad[3]);
  });
});

describe('isConvex', () => {
  it('accepts a real quad and refuses crossed sides', () => {
    expect(isConvex(skewed)).toBe(true);
    const crossed: Quad = [skewed[0], skewed[2], skewed[1], skewed[3]];
    expect(isConvex(crossed)).toBe(false);
  });
});

describe('warpOf', () => {
  it('maps the top left corner of the turned quad to the origin', () => {
    const warp = warpOf(skewed, 1, 4096)!;
    close(applyHomography(warp.matrix, skewed[3]), { x: 0, y: 0 });
    expect(warp.width).toBeGreaterThan(warp.height);
  });

  it('refuses a crossed quad', () => {
    expect(warpOf([skewed[0], skewed[2], skewed[1], skewed[3]], 0, 4096)).toBeNull();
  });
});

describe('fitInto and mapQuad', () => {
  it('centres a portrait photo in a wide box and maps corners there and back', () => {
    const fit = fitInto({ width: 3000, height: 4000 }, { width: 400, height: 400 });
    expect(fit).toEqual({ x: 50, y: 0, width: 300, height: 400, scale: 0.1 });
    const onScreen = mapQuad(defaultQuad(3000, 4000), fit, true);
    expect(onScreen[2]).toEqual({ x: 350, y: 400 });
    mapQuad(onScreen, fit, false).forEach((corner, i) =>
      close(corner, defaultQuad(3000, 4000)[i]!),
    );
  });
});

describe('cssMatrix3d', () => {
  it('lists the homography column by column with z left alone', () => {
    const m = homography(skewed, defaultQuad(400, 600))!;
    const values = cssMatrix3d(m)
      .replace(/^matrix3d\(|\)$/g, '')
      .split(',')
      .map(Number);
    expect(values).toHaveLength(16);
    // CSS applies the column-major 4×4 to (x, y, 0, 1): the same point as the homography.
    for (const p of skewed) {
      const x = values[0]! * p.x + values[4]! * p.y + values[12]!;
      const y = values[1]! * p.x + values[5]! * p.y + values[13]!;
      const w = values[3]! * p.x + values[7]! * p.y + values[15]!;
      close({ x: x / w, y: y / w }, applyHomography(m, p));
    }
    expect([
      values[2],
      values[6],
      values[8],
      values[9],
      values[10],
      values[11],
      values[14],
    ]).toEqual([0, 0, 0, 0, 1, 0, 0]);
  });
});

describe('moveCorner', () => {
  const image = { width: 1000, height: 1400 };

  it('moves only the one corner', () => {
    const moved = moveCorner(skewed, 2, { x: 800, y: 1250 }, image);
    expect(moved[2]).toEqual({ x: 800, y: 1250 });
    expect([moved[0], moved[1], moved[3]]).toEqual([skewed[0], skewed[1], skewed[3]]);
    expect(skewed[2]).toEqual({ x: 860, y: 1300 });
  });

  it('keeps the corner inside the image', () => {
    expect(moveCorner(skewed, 0, { x: -40, y: -5 }, image)[0]).toEqual({ x: 0, y: 0 });
    expect(moveCorner(skewed, 2, { x: 1200, y: 1500 }, image)[2]).toEqual({ x: 1000, y: 1400 });
  });
});

describe('arrowStep', () => {
  it('moves about two screen pixels, twenty with Shift', () => {
    expect(arrowStep('ArrowRight', false, 0.5)).toEqual({ dx: 4, dy: 0 });
    expect(arrowStep('ArrowUp', true, 0.5)).toEqual({ dx: 0, dy: -40 });
    expect(arrowStep('ArrowLeft', false, 2)).toEqual({ dx: -1, dy: 0 });
    expect(arrowStep('ArrowDown', false, 1)).toEqual({ dx: 0, dy: 2 });
  });

  it('ignores other keys', () => {
    expect(arrowStep('Enter', false, 1)).toBeNull();
  });
});
