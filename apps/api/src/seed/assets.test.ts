import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { testLogger } from '../test/app';
import { downloadSeedAssets, type Manifest } from './assets';
import { SEED_CATALOG, type SeedArtwork } from './catalog';

const aicWork = SEED_CATALOG.artworks.find((artwork) => artwork.source.museum === 'aic')!;
const metWork = SEED_CATALOG.artworks.find((artwork) => artwork.source.museum === 'met')!;

function aicJson(work: SeedArtwork, publicDomain = true) {
  return {
    data: {
      id: work.source.objectId,
      title: work.source.originalTitle,
      artist_title: work.source.originalArtist,
      date_display: work.source.originalDate,
      credit_line: 'Test credit',
      is_public_domain: publicDomain,
      image_id: 'img',
    },
    config: { iiif_url: 'https://iiif.test/2' },
  };
}

function metJson(work: SeedArtwork) {
  return {
    objectID: work.source.objectId,
    isPublicDomain: true,
    title: work.source.originalTitle,
    artistDisplayName: work.source.originalArtist,
    objectDate: work.source.originalDate,
    creditLine: 'Test credit',
    objectURL: `https://met.test/${work.source.objectId}`,
    primaryImage: 'https://met.test/original.jpg',
    primaryImageSmall: 'https://met.test/small.jpg',
  };
}

/** An image with EXIF-style metadata, so the test can see it removed. */
const image = await sharp({
  create: { width: 400, height: 300, channels: 3, background: '#7a5c3e' },
})
  .withMetadata({ exif: { IFD0: { Copyright: 'should be stripped' } } })
  .jpeg()
  .toBuffer();

describe('downloadSeedAssets', () => {
  let dir: string;
  let requests: string[];

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'tuval-seed-'));
    requests = [];
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Fake museums: metadata by URL, images as bytes; AIC refuses its two larger sizes. */
  function fakeFetch(responses: Record<string, unknown>): typeof fetch {
    return (input) => {
      const url = input instanceof Request ? input.url : String(input);
      requests.push(url);
      if (url.includes('/full/!3000,3000/') || url.includes('/full/1686,/')) {
        return Promise.resolve(new Response(null, { status: 403 }));
      }
      if (url.endsWith('.jpg')) return Promise.resolve(new Response(new Uint8Array(image)));
      const match = Object.entries(responses).find(([key]) => url.includes(key));
      return Promise.resolve(
        match ? Response.json(match[1]) : new Response('not found', { status: 404 }),
      );
    };
  }

  const run = (artworks: SeedArtwork[], responses: Record<string, unknown>) =>
    downloadSeedAssets({
      artworks,
      logger: testLogger,
      dir,
      fetch: fakeFetch(responses),
      delayMs: { aic: 0, met: 0 },
      now: () => new Date('2026-11-17T10:00:00Z'),
    });

  it('stores each file with its source and license, stripped of metadata', async () => {
    const result = await run([aicWork, metWork], {
      [`artworks/${aicWork.source.objectId}`]: aicJson(aicWork),
      [`objects/${metWork.source.objectId}`]: metJson(metWork),
    });
    expect(result.downloaded).toEqual([aicWork.key, metWork.key]);

    const manifest = JSON.parse(
      await readFile(path.join(dir, 'manifest.json'), 'utf8'),
    ) as Manifest;
    const entry = manifest.artworks[aicWork.key]!;
    expect(entry).toMatchObject({
      file: `artworks/${aicWork.key}.jpg`,
      width: 400,
      height: 300,
      source: {
        museum: 'aic',
        objectId: aicWork.source.objectId,
        title: aicWork.source.originalTitle,
        creditLine: 'Test credit',
        url: `https://www.artic.edu/artworks/${aicWork.source.objectId}`,
        license: 'CC0-1.0',
      },
      downloadedAt: '2026-11-17T10:00:00.000Z',
    });
    expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
    // The larger sizes were refused; the 843 px fallback was used.
    expect(requests.some((url) => url.includes('/full/843,/'))).toBe(true);

    const stored = await sharp(path.join(dir, entry.file)).metadata();
    expect(stored.exif).toBeUndefined();
  });

  it('skips a work that is no longer public domain, without fetching its image', async () => {
    const result = await run([aicWork], {
      [`artworks/${aicWork.source.objectId}`]: aicJson(aicWork, false),
    });
    expect(result.skipped).toEqual([aicWork.key]);
    expect(requests.filter((url) => url.endsWith('.jpg'))).toEqual([]);
  });

  it('keeps what it already has and reports failures without stopping', async () => {
    const responses = { [`artworks/${aicWork.source.objectId}`]: aicJson(aicWork) };
    await run([aicWork], responses);
    requests = [];

    const again = await run([aicWork, metWork], responses);
    expect(again.kept).toEqual([aicWork.key]);
    // The Met record is missing (404): reported, the run still finishes.
    expect(again.failed).toEqual([metWork.key]);
    expect(requests.every((url) => !url.includes('artic'))).toBe(true);
  });
});
