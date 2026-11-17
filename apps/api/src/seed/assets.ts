import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import sharp from 'sharp';

import type { Logger } from '../lib/logger';
import type { SeedArtwork, SeedMuseum } from './catalog';
import { metadataUrl, parseMuseumRecord, SEED_USER_AGENT, type MuseumRecord } from './sources';

/**
 * Downloads the seed artworks into seed/assets/ (gitignored) for the image
 * pipeline to process in ROADMAP 4.4. Resumable and idempotent: files already
 * listed in the manifest are kept. A work the museum no longer marks public
 * domain is skipped, never downloaded.
 */

/** Repo root: apps/api/src/seed → four levels up. */
export const SEED_ASSETS_DIR = path.resolve(import.meta.dirname, '../../../../seed/assets');

/** Long edge of the stored file. Enough for the w2048 variant, and keeps the folder small. */
const MAX_EDGE = 3000;
/** Between requests to the same museum; the Met blocks bursts. */
const DEFAULT_DELAY_MS: Record<SeedMuseum, number> = { aic: 300, met: 1500 };
const RETRIES = 3;
/** The catalog's dimensions and the image may disagree this much before we warn. */
const ASPECT_TOLERANCE = 0.25;

export interface ManifestEntry {
  key: string;
  /** Relative to the manifest. */
  file: string;
  width: number;
  height: number;
  bytes: number;
  sha256: string;
  source: {
    museum: SeedMuseum;
    objectId: number;
    title: string;
    artist: string | null;
    date: string | null;
    creditLine: string | null;
    url: string;
    license: MuseumRecord['license'];
  };
  downloadedAt: string;
}

export interface Manifest {
  version: 1;
  artworks: Record<string, ManifestEntry>;
}

export interface DownloadOptions {
  artworks: SeedArtwork[];
  logger: Logger;
  dir?: string;
  fetch?: typeof fetch;
  /** Pause between requests per museum; tests pass 0. */
  delayMs?: Partial<Record<SeedMuseum, number>>;
  now?: () => Date;
}

export interface DownloadResult {
  downloaded: string[];
  kept: string[];
  /** Not public domain any more, or no image. */
  skipped: string[];
  failed: string[];
}

const MANIFEST = 'manifest.json';

export async function readManifest(dir: string): Promise<Manifest> {
  try {
    const parsed = JSON.parse(await readFile(path.join(dir, MANIFEST), 'utf8')) as Manifest;
    if (parsed.version === 1 && typeof parsed.artworks === 'object') return parsed;
  } catch {
    // Missing or unreadable: start over; existing files are re-downloaded.
  }
  return { version: 1, artworks: {} };
}

/** Written to a temporary file first, so an interrupted run never leaves half a manifest. */
async function writeManifest(dir: string, manifest: Manifest): Promise<void> {
  const target = path.join(dir, MANIFEST);
  await writeFile(`${target}.tmp`, `${JSON.stringify(manifest, null, 2)}\n`);
  await rename(`${target}.tmp`, target);
}

async function exists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

const sleep = (ms: number) =>
  ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

class HttpError extends Error {
  constructor(
    readonly status: number,
    url: string,
  ) {
    super(`HTTP ${status} for ${url}`);
  }
}

export async function downloadSeedAssets(options: DownloadOptions): Promise<DownloadResult> {
  const { artworks, logger } = options;
  const dir = options.dir ?? SEED_ASSETS_DIR;
  const doFetch = options.fetch ?? fetch;
  const delays = { ...DEFAULT_DELAY_MS, ...options.delayMs };
  const now = options.now ?? (() => new Date());
  const lastRequest: Partial<Record<SeedMuseum, number>> = {};

  /** Polite, throttled GET with retries on network errors, 429 and 5xx. */
  const get = async (museum: SeedMuseum, url: string): Promise<Response> => {
    for (let attempt = 0; ; attempt += 1) {
      const wait = (lastRequest[museum] ?? 0) + delays[museum] - Date.now();
      await sleep(wait);
      lastRequest[museum] = Date.now();
      try {
        const response = await doFetch(url, {
          headers: { 'user-agent': SEED_USER_AGENT, 'AIC-User-Agent': SEED_USER_AGENT },
        });
        if (response.ok) return response;
        const retryable = response.status === 429 || response.status >= 500;
        if (!retryable || attempt >= RETRIES) throw new HttpError(response.status, url);
      } catch (error) {
        if (error instanceof HttpError || attempt >= RETRIES) throw error;
      }
      await sleep(delays[museum] * 2 ** (attempt + 1));
    }
  };

  await mkdir(path.join(dir, 'artworks'), { recursive: true });
  const manifest = await readManifest(dir);
  const result: DownloadResult = { downloaded: [], kept: [], skipped: [], failed: [] };

  for (const artwork of artworks) {
    const { key } = artwork;
    const { museum, objectId } = artwork.source;
    const file = `artworks/${key}.jpg`;
    const known = manifest.artworks[key];
    if (known && (await exists(path.join(dir, known.file)))) {
      result.kept.push(key);
      continue;
    }

    try {
      const record = parseMuseumRecord(
        museum,
        await (await get(museum, metadataUrl(museum, objectId))).json(),
      );
      if (!record.publicDomain || record.imageUrls.length === 0) {
        logger.warn({ key }, 'skipping seed artwork: not public domain or no image');
        result.skipped.push(key);
        continue;
      }

      let image: Buffer | undefined;
      for (const url of record.imageUrls) {
        try {
          image = Buffer.from(await (await get(museum, url)).arrayBuffer());
          break;
        } catch (error) {
          logger.debug({ key, err: error }, 'image URL failed, trying the next');
        }
      }
      if (!image) throw new Error('no image URL could be downloaded');

      // Re-encoded: upright, sRGB, no metadata, long edge capped.
      const { data, info } = await sharp(image)
        .rotate()
        .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
        .toColorspace('srgb')
        .jpeg({ quality: 90, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      await writeFile(path.join(dir, file), data);

      if (artwork.widthCm && artwork.heightCm) {
        const expected = artwork.widthCm / artwork.heightCm;
        const actual = info.width / info.height;
        if (Math.abs(actual - expected) / expected > ASPECT_TOLERANCE) {
          logger.warn(
            { key, expected: expected.toFixed(2), actual: actual.toFixed(2) },
            'seed artwork proportions differ from the catalog dimensions',
          );
        }
      }
      if (record.title !== artwork.source.originalTitle) {
        logger.warn({ key, museumTitle: record.title }, 'museum title differs from the catalog');
      }

      manifest.artworks[key] = {
        key,
        file,
        width: info.width,
        height: info.height,
        bytes: data.length,
        sha256: createHash('sha256').update(data).digest('hex'),
        source: {
          museum,
          objectId,
          title: record.title,
          artist: record.artist,
          date: record.date,
          creditLine: record.creditLine,
          url: record.pageUrl,
          license: record.license,
        },
        downloadedAt: now().toISOString(),
      };
      await writeManifest(dir, manifest);
      result.downloaded.push(key);
      logger.info({ key, width: info.width, height: info.height }, 'downloaded seed artwork');
    } catch (error) {
      logger.warn({ key, err: error }, 'could not download seed artwork');
      result.failed.push(key);
    }
  }

  // Works dropped from the catalog leave the manifest (their files stay until cleaned by hand).
  const wanted = new Set(artworks.map((artwork) => artwork.key));
  for (const key of Object.keys(manifest.artworks)) {
    if (!wanted.has(key)) delete manifest.artworks[key];
  }
  await writeManifest(dir, manifest);
  return result;
}
