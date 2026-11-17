import { rgbToHex } from '@tuval/shared';

/**
 * Colour palette of an image (ARCHITECTURE.md §8.3): median cut picks starting colours
 * spread over the image's colour space, a few k-means rounds move them to the real
 * clusters, and the clusters are ordered by how much of the image they cover. The first
 * is the dominant colour. Pure and deterministic, so it is tested on synthetic pixels.
 */

type Rgb = [number, number, number];

export interface PaletteInput {
  /** Interleaved pixels, `channels` bytes each (3 = RGB, 4 = RGBA). Keep it small (~64×64). */
  pixels: Uint8Array;
  channels: 3 | 4;
}

export interface Palette {
  /** Up to `size` colours, most covered first. Fewer when the image has fewer colours. */
  colors: string[];
  dominant: string;
}

/** Pixels more transparent than this are ignored (PNG cut-outs). */
const MIN_ALPHA = 128;
const KMEANS_ROUNDS = 6;
/** Colours closer than this (squared RGB distance) count as one. */
const SAME_COLOR = 12 ** 2;

function readPixels({ pixels, channels }: PaletteInput): Rgb[] {
  const out: Rgb[] = [];
  for (let i = 0; i + channels <= pixels.length; i += channels) {
    if (channels === 4 && (pixels[i + 3] as number) < MIN_ALPHA) continue;
    out.push([pixels[i] as number, pixels[i + 1] as number, pixels[i + 2] as number]);
  }
  return out;
}

function widestChannel(box: Rgb[]): { channel: 0 | 1 | 2; range: number } {
  let best: { channel: 0 | 1 | 2; range: number } = { channel: 0, range: -1 };
  for (const channel of [0, 1, 2] as const) {
    let min = 255;
    let max = 0;
    for (const pixel of box) {
      const v = pixel[channel];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    if (max - min > best.range) best = { channel, range: max - min };
  }
  return best;
}

function mean(box: Rgb[]): Rgb {
  const sum: Rgb = [0, 0, 0];
  for (const [r, g, b] of box) {
    sum[0] += r;
    sum[1] += g;
    sum[2] += b;
  }
  return [sum[0] / box.length, sum[1] / box.length, sum[2] / box.length];
}

function medianCut(pixels: Rgb[], size: number): Rgb[] {
  const boxes: Rgb[][] = [pixels];
  while (boxes.length < size) {
    // Split the box whose colours spread furthest, weighted by how many pixels it holds.
    let pick = -1;
    let pickScore = 0;
    let pickChannel: 0 | 1 | 2 = 0;
    boxes.forEach((box, index) => {
      if (box.length < 2) return;
      const { channel, range } = widestChannel(box);
      const score = range * Math.sqrt(box.length);
      if (range > 0 && score > pickScore) {
        pick = index;
        pickScore = score;
        pickChannel = channel;
      }
    });
    if (pick === -1) break;

    // Cut at the middle of the range, not the median pixel: one large flat area would
    // otherwise be cut in two and crowd out the smaller colours.
    const box = boxes[pick] as Rgb[];
    let min = 255;
    let max = 0;
    for (const pixel of box) {
      min = Math.min(min, pixel[pickChannel]);
      max = Math.max(max, pixel[pickChannel]);
    }
    const middle = (min + max) / 2;
    const low = box.filter((pixel) => pixel[pickChannel] <= middle);
    const high = box.filter((pixel) => pixel[pickChannel] > middle);
    boxes.splice(pick, 1, low, high);
  }
  return boxes.map(mean);
}

const distance = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

function nearest(pixel: Rgb, centres: Rgb[]): number {
  let best = 0;
  let bestDistance = Infinity;
  centres.forEach((centre, index) => {
    const d = distance(pixel, centre);
    if (d < bestDistance) {
      best = index;
      bestDistance = d;
    }
  });
  return best;
}

export function extractPalette(input: PaletteInput, size = 5): Palette {
  const pixels = readPixels(input);
  if (pixels.length === 0) return { colors: ['#ffffff'], dominant: '#ffffff' };

  let centres = medianCut(pixels, size);
  let counts: number[] = [];
  for (let round = 0; round < KMEANS_ROUNDS; round++) {
    const clusters: Rgb[][] = centres.map(() => []);
    for (const pixel of pixels) clusters[nearest(pixel, centres)]?.push(pixel);
    counts = clusters.map((cluster) => cluster.length);
    centres = clusters.map((cluster, index) =>
      cluster.length > 0 ? mean(cluster) : (centres[index] as Rgb),
    );
  }

  const ranked = centres
    .map((centre, index) => ({ centre, count: counts[index] ?? 0 }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);

  const kept: Rgb[] = [];
  for (const { centre } of ranked) {
    if (kept.every((other) => distance(other, centre) > SAME_COLOR)) kept.push(centre);
  }

  const colors = kept.map(([r, g, b]) => rgbToHex(r, g, b));
  return { colors, dominant: colors[0] as string };
}
