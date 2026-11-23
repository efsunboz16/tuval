import { hexToOklch } from '@tuval/shared';
import sharp from 'sharp';
import { thumbHashToRGBA } from 'thumbhash';
import { describe, expect, it } from 'vitest';

import { metadataOf, testJpeg } from '../test/images';
import { OG_SIZE, renderArtwork, UnreadableImageError, variantWidths } from './artwork-image';

describe('variantWidths', () => {
  it('stops at the first width that covers the source, capped at the source', () => {
    expect(variantWidths(4000)).toEqual([
      ['w320', 320],
      ['w640', 640],
      ['w1280', 1280],
      ['w2048', 2048],
    ]);
    expect(variantWidths(1500)).toEqual([
      ['w320', 320],
      ['w640', 640],
      ['w1280', 1280],
      ['w2048', 1500],
    ]);
    expect(variantWidths(640)).toEqual([
      ['w320', 320],
      ['w640', 640],
    ]);
    expect(variantWidths(200)).toEqual([['w320', 200]]);
  });
});

describe('renderArtwork', () => {
  it('turns the image upright, keeps its shape and drops all metadata', async () => {
    const input = await testJpeg(1600, 1200, { orientation: 6 });
    expect((await metadataOf(input)).exif).toBeDefined();

    const out = await renderArtwork(input);

    // Orientation 6 = rotate 90°: the stored image is portrait.
    expect([out.width, out.height]).toEqual([1200, 1600]);
    expect(out.aspectRatio).toBe(0.75);
    expect([out.original.width, out.original.height]).toEqual([1200, 1600]);

    for (const file of [out.original, ...out.variants]) {
      expect(await metadataOf(file.body)).toEqual({
        exif: undefined,
        icc: undefined,
        xmp: undefined,
        orientation: undefined,
      });
    }

    const shown = out.variants.filter((v) => v.variant !== 'og');
    expect(shown.map((v) => `${v.variant}.${v.format}`)).toEqual([
      'w320.avif',
      'w320.webp',
      'w640.avif',
      'w640.webp',
      'w1280.avif',
      'w1280.webp',
    ]);
    for (const variant of shown) {
      // Never cropped: same aspect ratio, within rounding.
      expect(variant.width / variant.height).toBeCloseTo(0.75, 2);
      expect((await sharp(variant.body).metadata()).format).toBe(
        variant.format === 'avif' ? 'heif' : variant.format,
      );
    }
    expect(shown.at(-1)?.width).toBe(1200);
  });

  it('applies quarter turns after the EXIF orientation', async () => {
    const input = await testJpeg(1600, 1200, { orientation: 6 });
    expect([(await renderArtwork(input, { quarterTurns: 1 })).width]).toEqual([1600]);
    const turned = await renderArtwork(await testJpeg(800, 600), { quarterTurns: 3 });
    expect([turned.width, turned.height]).toEqual([600, 800]);
    expect((await renderArtwork(await testJpeg(800, 600), { quarterTurns: 2 })).width).toBe(800);
  });

  it('derives the palette, dominant colour, wall tint and thumbhash', async () => {
    const out = await renderArtwork(await testJpeg(800, 600));

    // Three quarters red, one quarter blue (JPEG shifts the values a little).
    const red = hexToOklch(out.dominantColor);
    expect(red.h).toBeGreaterThan(15);
    expect(red.h).toBeLessThan(40);
    // Then the blue band; blended edge pixels may add small clusters after it.
    expect(out.palette[0]).toBe(out.dominantColor);
    const blue = hexToOklch(out.palette[1] as string);
    expect(blue.h).toBeGreaterThan(240);
    expect(blue.h).toBeLessThan(280);

    const tint = hexToOklch(out.wallTint);
    expect(tint.l).toBeCloseTo(0.92, 2);
    expect(tint.c).toBeLessThanOrEqual(0.032);

    const hash = Buffer.from(out.thumbhash, 'base64');
    const preview = thumbHashToRGBA(hash);
    expect(preview.w / preview.h).toBeCloseTo(800 / 600, 0);
  });

  it('frames the og image on the wall tint without cropping the work', async () => {
    const out = await renderArtwork(await testJpeg(600, 1800));
    const og = out.variants.find((v) => v.variant === 'og');
    expect(og).toMatchObject({ ...OG_SIZE, format: 'jpeg' });

    const { data, info } = await sharp(og?.body).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => {
      const i = (y * info.width + x) * info.channels;
      return [data[i], data[i + 1], data[i + 2]] as number[];
    };
    const tint = Number.parseInt(out.wallTint.slice(1), 16);
    const expected = [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255];
    // Corner: wall. Edge of the work: the mat (titanyum).
    for (const [channel, value] of at(4, 4).entries()) {
      expect(Math.abs(value - (expected[channel] as number))).toBeLessThan(6);
    }
    const matTop = 56 + 4;
    expect(at(600, matTop).every((value) => value > 240)).toBe(true);
  });

  it('keeps transparency in the variants and flattens it in the original', async () => {
    const png = await sharp({
      create: { width: 400, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 200, height: 200, channels: 4, background: '#2a7a4a' },
          })
            .png()
            .toBuffer(),
          left: 100,
          top: 100,
        },
      ])
      .png()
      .toBuffer();

    const out = await renderArtwork(png);
    expect((await sharp(out.original.body).metadata()).hasAlpha).toBe(false);
    const webp = out.variants.find((v) => v.format === 'webp');
    expect((await sharp(webp?.body).metadata()).hasAlpha).toBe(true);
    // Transparent pixels do not count: the work is green, not black.
    expect(out.palette).toEqual([out.dominantColor]);
    expect(hexToOklch(out.dominantColor).h).toBeGreaterThan(120);
  });

  it('refuses files that are not images, or are too large', async () => {
    await expect(renderArtwork(Buffer.from('not an image'))).rejects.toBeInstanceOf(
      UnreadableImageError,
    );
    const huge = await sharp({
      create: { width: 8000, height: 6000, channels: 3, background: '#ffffff' },
    })
      .jpeg({ quality: 10 })
      .toBuffer();
    await expect(renderArtwork(huge)).rejects.toBeInstanceOf(UnreadableImageError);
  });
});
