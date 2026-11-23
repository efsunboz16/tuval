import { ARTWORK_MAX_PIXELS, wallTintOf } from '@tuval/shared';
import sharp, { type OutputInfo, type Sharp } from 'sharp';
import { rgbaToThumbHash } from 'thumbhash';

import { extractPalette } from '../lib/palette';
import type { ArtworkVariant } from '../lib/storage-keys';

/**
 * The image half of `artwork.process` (ARCHITECTURE.md §8.3 step 4): bytes in, every file
 * and derived value out. No database, no storage, so it is tested on its own.
 *
 * Every output is re-encoded from decoded pixels, which drops all metadata (EXIF and GPS,
 * ICC, XMP) and anything smuggled inside the file. Artworks are never cropped: variants
 * keep the aspect ratio and are never enlarged.
 */

/** Bumped whenever outputs change, so reprocessing can be targeted later. */
export const PIPELINE_VERSION = 1;

export const VARIANT_WIDTHS = [
  ['w320', 320],
  ['w640', 640],
  ['w1280', 1280],
  ['w2048', 2048],
] as const satisfies readonly (readonly [ArtworkVariant, number])[];

export const OG_SIZE = { width: 1200, height: 630 } as const;
/** Titanyum (DESIGN.md §2): the mat around the work. */
const MAT_COLOR = '#fafaf7';
const OG_WALL_MARGIN = { x: 96, y: 56 } as const;
const OG_MAT = 20;

const ORIGINAL_QUALITY = 95;
const AVIF = { quality: 52, effort: 4 } as const;
const WEBP = { quality: 80 } as const;
const OG_JPEG = { quality: 85, mozjpeg: true } as const;

/** The image is not one sharp can read: retrying will not help. */
export class UnreadableImageError extends Error {
  constructor(cause: unknown) {
    super('the uploaded file is not a readable image', { cause });
    this.name = 'UnreadableImageError';
  }
}

export interface RenderedFile {
  body: Buffer;
  width: number;
  height: number;
}

export interface RenderedVariant extends RenderedFile {
  variant: ArtworkVariant;
  format: 'avif' | 'webp' | 'jpeg';
}

export interface RenderedArtwork {
  /** The upload as a clean, upright sRGB JPEG: what is kept privately. */
  original: RenderedFile;
  /** `w*` in AVIF and WebP, then `og` as JPEG. */
  variants: RenderedVariant[];
  width: number;
  height: number;
  aspectRatio: number;
  /** Base64 ThumbHash of a ≤ 100 px version, for the placeholder. */
  thumbhash: string;
  dominantColor: string;
  palette: string[];
  /** Light-theme detail page background (DESIGN.md §2.4). */
  wallTint: string;
}

/**
 * The widths to produce: every standard width below the image's own, and the next one up
 * at the image's own width, so the largest variant is as sharp as the source allows.
 */
export function variantWidths(sourceWidth: number): [ArtworkVariant, number][] {
  const out: [ArtworkVariant, number][] = [];
  for (const [variant, width] of VARIANT_WIDTHS) {
    out.push([variant, Math.min(width, sourceWidth)]);
    if (width >= sourceWidth) break;
  }
  return out;
}

async function encode(pipeline: Sharp): Promise<RenderedFile> {
  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  return { body: data, width: info.width, height: info.height };
}

export interface RenderOptions {
  /** Quarter turns clockwise after EXIF orientation (the artist's rotate button, ROADMAP 9.4). */
  quarterTurns?: number;
}

export async function renderArtwork(
  input: Uint8Array,
  { quarterTurns = 0 }: RenderOptions = {},
): Promise<RenderedArtwork> {
  // Decode once: upright, sRGB, 8 bits per channel. The raw pixels feed every output.
  let decoded: { data: Buffer; info: OutputInfo };
  try {
    const turns = ((quarterTurns % 4) + 4) % 4;
    let image = sharp(input, {
      limitInputPixels: ARTWORK_MAX_PIXELS,
      failOn: 'error',
    }).autoOrient();
    if (turns > 0) image = image.rotate(turns * 90);
    decoded = await image.toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  } catch (error) {
    throw new UnreadableImageError(error);
  }

  const { width, height, channels } = decoded.info;
  const raw = { raw: { width, height, channels } } as const;
  const pixels = () => sharp(decoded.data, raw);
  const opaque = () => pixels().flatten({ background: '#ffffff' });

  const original = await encode(opaque().jpeg({ quality: ORIGINAL_QUALITY }));

  const variants: RenderedVariant[] = [];
  for (const [variant, targetWidth] of variantWidths(width)) {
    const resized = () => pixels().resize({ width: targetWidth, withoutEnlargement: true });
    variants.push({ variant, format: 'avif', ...(await encode(resized().avif(AVIF))) });
    variants.push({ variant, format: 'webp', ...(await encode(resized().webp(WEBP))) });
  }

  const small = await pixels()
    .resize({ width: 100, height: 100, fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const thumbhash = Buffer.from(
    rgbaToThumbHash(small.info.width, small.info.height, small.data),
  ).toString('base64');

  const sample = await pixels()
    .resize({ width: 64, height: 64, fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const palette = extractPalette({ pixels: sample.data, channels: 4 });
  const wallTint = wallTintOf(palette.dominant);

  variants.push({ variant: 'og', format: 'jpeg', ...(await renderOg(opaque(), wallTint)) });

  return {
    original,
    variants,
    width,
    height,
    aspectRatio: Math.round((width / height) * 10_000) / 10_000,
    thumbhash,
    dominantColor: palette.dominant,
    palette: palette.colors,
    wallTint,
  };
}

/**
 * The link preview: the whole work on its mat, centred on its wall tint. The work is
 * scaled to fit, never cropped.
 */
async function renderOg(image: Sharp, wallTint: string): Promise<RenderedFile> {
  const fitWidth = OG_SIZE.width - 2 * (OG_WALL_MARGIN.x + OG_MAT);
  const fitHeight = OG_SIZE.height - 2 * (OG_WALL_MARGIN.y + OG_MAT);
  const framed = await image
    .resize({ width: fitWidth, height: fitHeight, fit: 'inside' })
    .extend({ top: OG_MAT, bottom: OG_MAT, left: OG_MAT, right: OG_MAT, background: MAT_COLOR })
    .png()
    .toBuffer({ resolveWithObject: true });

  return encode(
    sharp({
      create: { ...OG_SIZE, channels: 3, background: wallTint },
    })
      .composite([
        {
          input: framed.data,
          left: Math.round((OG_SIZE.width - framed.info.width) / 2),
          top: Math.round((OG_SIZE.height - framed.info.height) / 2),
        },
      ])
      .jpeg(OG_JPEG),
  );
}
