import { describe, expect, it } from 'vitest';

import {
  applyHomography,
  defaultQuad,
  fitInto,
  homography,
  isConvex,
  mapQuad,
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
