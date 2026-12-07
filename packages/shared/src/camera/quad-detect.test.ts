import { describe, expect, it } from 'vitest';

import { detectQuad, orderCorners, QUAD_PARAMS, quadArea, type Corners } from './quad-detect';

const W = 640;
const H = 480;

type Rgb = [number, number, number];

/** Whether (x, y) is inside a convex quad given TL TR BR BL. */
function inside(q: readonly number[], x: number, y: number): boolean {
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const ex = (q[2 * j] ?? 0) - (q[2 * i] ?? 0);
    const ey = (q[2 * j + 1] ?? 0) - (q[2 * i + 1] ?? 0);
    if (ex * (y - (q[2 * i + 1] ?? 0)) - ey * (x - (q[2 * i] ?? 0)) < 0) return false;
  }
  return true;
}

/** A deterministic pseudo-random sequence, so the noise is the same every run. */
function noise(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648 - 0.5;
  };
}

/** An RGBA frame: `wall` everywhere, the work (`paint`) inside `quad`, plus sensor noise. */
function frame(quad: Corners, wall: Rgb, paint: (x: number, y: number) => Rgb, amp = 6) {
  const bytesPerRow = W * 4 + 32;
  const pixels = new Uint8Array(bytesPerRow * H);
  const rand = noise(7);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = inside(quad, x, y) ? paint(x, y) : wall;
      const i = y * bytesPerRow + x * 4;
      const n = rand() * amp;
      pixels[i] = Math.max(0, Math.min(255, r + n));
      pixels[i + 1] = Math.max(0, Math.min(255, g + n));
      pixels[i + 2] = Math.max(0, Math.min(255, b + n));
      pixels[i + 3] = 255;
    }
  }
  return { pixels, bytesPerRow };
}

/** Mean corner distance as a percentage of the frame's diagonal (the digitizer's metric). */
function cornerError(found: readonly number[], truth: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    sum += Math.hypot(
      (found[2 * i] ?? 0) - (truth[2 * i] ?? 0),
      (found[2 * i + 1] ?? 0) - (truth[2 * i + 1] ?? 0),
    );
  }
  return (sum / 4 / Math.hypot(W, H)) * 100;
}

/** A painting with strokes of its own: diagonal bands of colour. */
const painting = (x: number, y: number): Rgb =>
  Math.floor((x + y) / 37) % 2 ? [150, 60, 40] : [90, 120, 160];

describe('detectQuad', () => {
  it('finds a work seen straight on', () => {
    const truth: Corners = [140, 90, 500, 90, 500, 390, 140, 390];
    const { pixels, bytesPerRow } = frame(truth, [235, 232, 225], painting);
    const found = detectQuad(pixels, W, H, bytesPerRow, 'rgba', QUAD_PARAMS);
    expect(found).not.toBeNull();
    expect(cornerError(found!.corners, truth)).toBeLessThan(1);
    expect(found!.confidence).toBeGreaterThan(0.8);
  });

  it('finds a work shot at an angle (keystoned)', () => {
    const truth: Corners = [180, 70, 470, 110, 455, 380, 160, 420];
    const { pixels, bytesPerRow } = frame(truth, [200, 205, 210], painting);
    const found = detectQuad(pixels, W, H, bytesPerRow, 'rgba', QUAD_PARAMS);
    expect(found).not.toBeNull();
    expect(cornerError(found!.corners, truth)).toBeLessThan(1.5);
  });

  it('sees a work that differs from the wall in colour only', () => {
    // Same luminance ((R + 2G + B) / 4 = 150), different hue: a grey drawing on a blue wall.
    const truth: Corners = [120, 80, 520, 80, 520, 400, 120, 400];
    const { pixels, bytesPerRow } = frame(truth, [120, 150, 180], () => [180, 150, 120]);
    const found = detectQuad(pixels, W, H, bytesPerRow, 'rgba', QUAD_PARAMS);
    expect(found).not.toBeNull();
    expect(cornerError(found!.corners, truth)).toBeLessThan(1.5);
  });

  it('finds nothing in a plain or noisy frame', () => {
    const empty: Corners = [0, 0, 0, 0, 0, 0, 0, 0];
    const plain = frame(empty, [128, 128, 128], () => [0, 0, 0], 20);
    expect(detectQuad(plain.pixels, W, H, plain.bytesPerRow, 'rgba', QUAD_PARAMS)).toBeNull();
  });

  it('gives up on a frame too small to read', () => {
    expect(detectQuad(new Uint8Array(64), 4, 4, 16, 'rgba', QUAD_PARAMS)).toBeNull();
  });
});

describe('orderCorners', () => {
  it('orders any four points as TL TR BR BL', () => {
    expect(orderCorners([10, 90, 90, 10, 10, 10, 90, 90])).toEqual([
      10, 10, 90, 10, 90, 90, 10, 90,
    ]);
  });
});

describe('quadArea', () => {
  it('is the shoelace area', () => {
    expect(quadArea([0, 0, 4, 0, 4, 3, 0, 3])).toBe(12);
  });
});
