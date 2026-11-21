import type { ArtworkImageData, ArtworkVariant } from '@tuval/shared';

/**
 * The pre-made file to load for a box `width` points wide at `pixelRatio`: the smallest
 * WebP at least that many pixels wide, else the largest there is. WebP decodes on every
 * Android version; AVIF support varies by device.
 */
export function pickVariant(
  image: Pick<ArtworkImageData, 'variants'>,
  width: number,
  pixelRatio: number,
): ArtworkVariant {
  const webp = image.variants.filter((variant) => variant.format === 'webp');
  const pool = [...(webp.length > 0 ? webp : image.variants)].sort((a, b) => a.width - b.width);
  const needed = Math.ceil(width * pixelRatio);
  const largest = pool.at(-1);
  if (!largest) throw new Error('An artwork image has no variants');
  return pool.find((variant) => variant.width >= needed) ?? largest;
}

/**
 * Salon hanging on a phone (DESIGN.md §5.2: "Mobilde 2 sütunlu oran korumalı akış"):
 * each work goes to the shorter column, so the columns end near the same height.
 * Heights are relative (1 / aspect ratio for a unit-wide column), so the split does not
 * depend on the screen. Returns item indexes per column, in reading order.
 */
export function splitColumns(aspectRatios: number[], columns = 2): number[][] {
  const result: number[][] = Array.from({ length: columns }, () => []);
  const heights = new Array<number>(columns).fill(0);
  aspectRatios.forEach((ratio, index) => {
    let target = 0;
    for (let column = 1; column < columns; column += 1) {
      if ((heights[column] ?? 0) < (heights[target] ?? 0) - 1e-9) target = column;
    }
    result[target]?.push(index);
    heights[target] = (heights[target] ?? 0) + 1 / ratio;
  });
  return result;
}
