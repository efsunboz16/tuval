import { describe, expect, it } from 'vitest';

import { extractPalette } from './palette';

/** `count` pixels of each colour, interleaved RGB(A). */
function pixels(parts: [rgb: [number, number, number], count: number][], alpha?: number) {
  const channels: 3 | 4 = alpha === undefined ? 3 : 4;
  const out: number[] = [];
  for (const [[r, g, b], count] of parts) {
    for (let i = 0; i < count; i++) {
      out.push(r, g, b);
      if (alpha !== undefined) out.push(alpha);
    }
  }
  return { pixels: Uint8Array.from(out), channels };
}

describe('extractPalette', () => {
  it('orders colours by how much of the image they cover', () => {
    const palette = extractPalette(
      pixels([
        [[30, 60, 160], 500],
        [[200, 20, 40], 2000],
        [[240, 200, 30], 300],
        [[20, 120, 60], 900],
        [[250, 250, 245], 100],
      ]),
    );
    expect(palette.dominant).toBe('#c81428');
    expect(palette.colors).toEqual(['#c81428', '#14783c', '#1e3ca0', '#f0c81e', '#fafaf5']);
  });

  it('finds clusters in noisy colours', () => {
    const noisy: [[number, number, number], number][] = [];
    for (let i = 0; i < 40; i++) {
      noisy.push([[180 + (i % 7), 30 + (i % 5), 30], 30]);
      if (i < 15) noisy.push([[20, 40 + (i % 6), 150 + (i % 9)], 30]);
    }
    const palette = extractPalette(pixels(noisy));
    expect(palette.colors).toHaveLength(2);
    expect(palette.dominant).toMatch(/^#b[0-9a-f]/);
  });

  it('returns fewer colours for a flat image, and ignores transparent pixels', () => {
    expect(extractPalette(pixels([[[22, 50, 74], 400]])).colors).toEqual(['#16324a']);
    const cutOut = {
      pixels: Uint8Array.from([
        ...pixels([[[0, 0, 0], 300]], 0).pixels,
        ...pixels([[[200, 100, 50], 10]], 255).pixels,
      ]),
      channels: 4 as const,
    };
    expect(extractPalette(cutOut).dominant).toBe('#c86432');
    expect(extractPalette(pixels([[[1, 2, 3], 5]], 0)).dominant).toBe('#ffffff');
  });

  it('is deterministic', () => {
    const input = pixels([
      [[10, 200, 90], 333],
      [[90, 10, 200], 222],
      [[200, 90, 10], 111],
    ]);
    expect(extractPalette(input)).toEqual(extractPalette(input));
  });
});
