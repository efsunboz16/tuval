import { describe, expect, it } from 'vitest';

import {
  analyzeFrame,
  FRAME_THRESHOLDS,
  frameIssues,
  settledIssues,
  type FrameMetrics,
} from './frame-quality';

const W = 640;
const H = 480;

/** An RGBA frame (with row padding, as cameras hand over) painted pixel by pixel. */
function frame(paint: (x: number, y: number) => [number, number, number], padding = 64) {
  const bytesPerRow = W * 4 + padding;
  const pixels = new Uint8Array(bytesPerRow * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = paint(x, y);
      const i = y * bytesPerRow + x * 4;
      pixels[i] = r;
      pixels[i + 1] = g;
      pixels[i + 2] = b;
      pixels[i + 3] = 255;
    }
  }
  return analyzeFrame(pixels, W, H, bytesPerRow, 'rgba');
}

const grey = (v: number): [number, number, number] => [v, v, v];
/** Fine detail: a checkerboard of 2 px squares, the analysis grid's spacing. */
const checker = (x: number, y: number) =>
  grey((Math.floor(x / 2) + Math.floor(y / 2)) % 2 ? 60 : 190);
/** The same picture, smeared: a smooth gradient. */
const smooth = (x: number) => grey(60 + Math.round((x / W) * 130));

const metrics = (over: Partial<FrameMetrics>): FrameMetrics => ({
  sharpness: 2500,
  glarePct: 0,
  brightPct: 0,
  meanLuma: 128,
  ...over,
});

describe('analyzeFrame', () => {
  it('tells a sharp frame from a blurry one', () => {
    const sharp = frame(checker);
    const blurry = frame(smooth);
    expect(sharp.sharpness).toBeGreaterThan(FRAME_THRESHOLDS.blurBelow * 10);
    expect(blurry.sharpness).toBeLessThan(FRAME_THRESHOLDS.blurBelow);
  });

  it('measures glare as every channel blown out, apart from coloured clipping', () => {
    // A white spot on a quarter of the frame, and a saturated yellow band beside it.
    const m = frame((x, y) => {
      if (x < W / 2 && y < H / 2) return [255, 255, 255];
      if (x >= W / 2 && y < H / 2) return [255, 255, 0];
      return grey(120);
    });
    expect(m.glarePct).toBeCloseTo(25, 0);
    // Yellow: (255 + 510 + 0) / 4 ≈ 191, not clipped luminance.
    expect(m.brightPct).toBeCloseTo(25, 0);
  });

  it('reads the mean luminance the same for RGBA and BGRA', () => {
    const rgba = frame(() => [200, 100, 20]);
    const bgra = frame(() => [20, 100, 200]);
    expect(rgba.meanLuma).toBeCloseTo(105, 5);
    expect(bgra.meanLuma).toBeCloseTo(rgba.meanLuma, 5);
  });

  it('reads 3-byte RGB rows', () => {
    const bytesPerRow = W * 3;
    const pixels = new Uint8Array(bytesPerRow * H).fill(30);
    const m = analyzeFrame(pixels, W, H, bytesPerRow, 'rgb');
    expect(m.meanLuma).toBeCloseTo(30, 5);
    expect(m.sharpness).toBeCloseTo(0, 5);
  });

  it('gives up on a frame too small to read', () => {
    expect(analyzeFrame(new Uint8Array(16), 2, 2, 8, 'rgba').sharpness).toBe(0);
  });
});

describe('frameIssues', () => {
  it('passes a good frame', () => {
    expect(frameIssues(metrics({}))).toEqual([]);
  });

  it('flags each problem in display order', () => {
    expect(frameIssues(metrics({ sharpness: 5, glarePct: 3, brightPct: 8 }))).toEqual([
      'GLARE',
      'OVEREXPOSED',
      'BLUR',
    ]);
  });

  it('counts clipping beyond the glare as overexposure', () => {
    expect(frameIssues(metrics({ glarePct: 3, brightPct: 4 }))).toEqual(['GLARE']);
  });

  it('blames the light, not the hand, in a dark frame', () => {
    expect(frameIssues(metrics({ meanLuma: 20, sharpness: 5 }))).toEqual(['UNDEREXPOSED']);
  });
});

describe('settledIssues', () => {
  it('shows a problem seen in most of the recent frames', () => {
    expect(settledIssues([['BLUR'], [], ['BLUR']])).toEqual(['BLUR']);
  });

  it('ignores a single bad frame and a single good one', () => {
    expect(settledIssues([[], ['GLARE'], []])).toEqual([]);
    expect(settledIssues([['GLARE'], ['GLARE'], []])).toEqual(['GLARE']);
  });

  it('weighs only the latest frames', () => {
    expect(settledIssues([['BLUR'], ['BLUR'], [], [], []])).toEqual([]);
  });
});
