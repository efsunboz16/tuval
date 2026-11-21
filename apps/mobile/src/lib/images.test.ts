import { describe, expect, it } from 'vitest';

import { pickVariant, splitColumns } from './images';

const variants = [320, 640, 1280, 2048].flatMap((width) => [
  { width, format: 'avif' as const, url: `https://x/${width}.avif` },
  { width, format: 'webp' as const, url: `https://x/${width}.webp` },
]);

describe('pickVariant', () => {
  it('takes the smallest WebP that covers the box in pixels', () => {
    expect(pickVariant({ variants }, 180, 3).url).toBe('https://x/640.webp');
    expect(pickVariant({ variants }, 100, 2).url).toBe('https://x/320.webp');
  });

  it('falls back to the largest file when none is wide enough', () => {
    expect(pickVariant({ variants }, 1000, 3).url).toBe('https://x/2048.webp');
    expect(pickVariant({ variants: [variants[0]!] }, 500, 2).format).toBe('avif');
  });
});

describe('splitColumns', () => {
  it('puts each work in the shorter column', () => {
    // A tall work (0.5) then three wide ones (2): the wide ones fill the other column.
    expect(splitColumns([0.5, 2, 2, 2])).toEqual([[0], [1, 2, 3]]);
    expect(splitColumns([1, 1, 1])).toEqual([[0, 2], [1]]);
    expect(splitColumns([])).toEqual([[], []]);
  });
});
