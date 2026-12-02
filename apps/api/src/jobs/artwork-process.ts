import { createHash } from 'node:crypto';

import type { LiveEventStatus } from '@tuval/shared';

import { IMMUTABLE_CACHE, type BucketKind } from '../lib/storage';
import {
  artworkVariantKey,
  originalKey,
  sha8,
  uploadKey,
  type VariantFormat,
} from '../lib/storage-keys';
import {
  findArtworkById,
  finishProcessing,
  transitionStatus,
  type Artwork,
  type NewArtworkAsset,
} from '../modules/artworks/repository';
import { reportArtwork } from '../modules/artworks/service';
import { findLiveEventById } from '../modules/live-events/repository';
import { notifyArtworkFailed, notifyArtworkProcessed } from '../modules/notifications/notify';
import {
  PIPELINE_VERSION,
  renderArtwork,
  UnreadableImageError,
  type RenderedVariant,
} from './artwork-image';
import type { JobDeps, JobHandler } from './context';

export const VARIANT_CONTENT_TYPE = {
  avif: 'image/avif',
  webp: 'image/webp',
  jpeg: 'image/jpeg',
} as const;
const KEY_EXTENSION: Record<RenderedVariant['format'], VariantFormat> = {
  avif: 'avif',
  webp: 'webp',
  jpeg: 'jpg',
};

/** Where an artwork's variants live (§8.3 step 6): only its owner sees a private work. */
export const variantBucket = (artwork: Pick<Artwork, 'visibility'>): BucketKind =>
  artwork.visibility === 'private' ? 'private' : 'public';

/** How often a live event's work looks again whether the evening is over. */
const LIVE_EVENT_DEFER_MS = 60_000;
/** From the drawing to the last place revealed: the room is live. */
const LIVE_EVENT_ON: readonly LiveEventStatus[] = [
  'drawing',
  'submitting',
  'closed',
  'voting',
  'results',
];

async function liveEventRunning({ db }: JobDeps, artwork: Artwork): Promise<boolean> {
  if (!artwork.liveEventId) return false;
  const event = await findLiveEventById(db, artwork.liveEventId);
  return event !== undefined && LIVE_EVENT_ON.includes(event.status);
}

/**
 * `artwork.process` (ARCHITECTURE.md §8.3 step 4): the completed upload becomes the kept
 * original, the variants and the derived colours, and the artwork turns `ready`.
 *
 * Safe to run again: keys are content hashes, so a retry overwrites the same objects, and
 * the database is written once, in `finishProcessing`, only while the work is processing.
 * A file sharp cannot read fails the artwork at once; any other error is retried, and the
 * last attempt's failure fails the artwork (§8.3 step 5).
 */
export const processArtwork: JobHandler<'artwork.process'> = async (
  deps,
  { artworkId },
  attempt,
) => {
  const { db, logger } = deps;
  const artwork = await findArtworkById(db, artworkId);
  if (artwork?.status !== 'processing') {
    // Deleted, or already handled by an earlier attempt that finished.
    logger.info(
      { artworkId, status: artwork?.status ?? 'deleted' },
      'artwork.process: nothing to do',
    );
    return;
  }
  if (await liveEventRunning(deps, artwork)) {
    // A live event's work: the stage shows the digitized image, never these variants, and
    // making them takes every core while a hundred phones vote (ROADMAP 11.7). They wait
    // for the evening to end.
    await deps.jobs.send(
      'artwork.process',
      { artworkId },
      { startAfter: new Date(Date.now() + LIVE_EVENT_DEFER_MS) },
    );
    logger.info({ artworkId }, 'artwork.process: deferred until the live event ends');
    return;
  }

  try {
    await run(deps, artwork);
  } catch (error) {
    const permanent = error instanceof UnreadableImageError;
    if (permanent || attempt.last) {
      await transitionStatus(db, artworkId, 'processing', { status: 'failed' });
      logger.warn({ artworkId, err: error, attempt: attempt.number }, 'artwork.failed');
      await notifyArtworkFailed(db, logger, artwork);
    }
    if (!permanent) throw error;
  }
};

async function run(deps: JobDeps, artwork: Artwork): Promise<void> {
  const { db, storage, jobs, logger } = deps;
  const now = deps.now?.() ?? new Date();
  const upload = uploadKey(artwork.ownerId, 'artwork', artwork.id);

  const input = await storage.get('private', upload);
  if (!input) throw new Error(`upload missing for artwork ${artwork.id}`);

  const rendered = await renderArtwork(input, { quarterTurns: acceptedTurns(artwork) });
  const bucket = variantBucket(artwork);

  const originalHash = sha8(rendered.original.body);
  const assets: Omit<NewArtworkAsset, 'artworkId'>[] = [];
  const written: { bucket: BucketKind; key: string }[] = [];

  const keepOriginal = originalKey(artwork.ownerId, artwork.id, originalHash);
  await storage.put({
    bucket: 'private',
    key: keepOriginal,
    body: rendered.original.body,
    contentType: VARIANT_CONTENT_TYPE.jpeg,
  });
  written.push({ bucket: 'private', key: keepOriginal });
  assets.push({
    kind: 'original',
    variant: null,
    format: 'jpeg',
    bucket: 'private',
    storageKey: keepOriginal,
    width: rendered.original.width,
    height: rendered.original.height,
    bytes: rendered.original.body.byteLength,
    sha256: sha256Hex(rendered.original.body),
  });

  for (const file of rendered.variants) {
    const key = artworkVariantKey(
      artwork.id,
      file.variant,
      sha8(file.body),
      KEY_EXTENSION[file.format],
    );
    await storage.put({
      bucket,
      key,
      body: file.body,
      contentType: VARIANT_CONTENT_TYPE[file.format],
      cacheControl: IMMUTABLE_CACHE,
    });
    written.push({ bucket, key });
    assets.push({
      kind: 'variant',
      variant: file.variant,
      format: file.format,
      bucket,
      storageKey: key,
      width: file.width,
      height: file.height,
      bytes: file.body.byteLength,
      sha256: sha256Hex(file.body),
    });
  }

  const outcome = await finishProcessing(
    db,
    artwork.id,
    (current) => ({
      aspectRatio: rendered.aspectRatio,
      dominantColor: rendered.dominantColor,
      palette: rendered.palette,
      wallTint: rendered.wallTint,
      thumbhash: rendered.thumbhash,
      digitization: {
        ...current.digitization,
        pipeline: { version: PIPELINE_VERSION, processedAt: now.toISOString() },
        image: { width: rendered.width, height: rendered.height },
      },
      ...(current.publishedAt === null && current.visibility !== 'private'
        ? { publishedAt: now }
        : {}),
    }),
    assets,
  );

  if (!outcome.done) {
    if (outcome.reason === 'deleted') {
      // Deleted while we worked: delete-assets may already have run, so clean up here.
      await Promise.all(written.map(({ bucket: b, key }) => storage.delete(b, key)));
      await storage.delete('private', upload);
    }
    logger.info({ artworkId: artwork.id, reason: outcome.reason }, 'artwork.process: discarded');
    return;
  }

  // The work is ready: its artist's page shows it now, and public lists if it is public.
  await reportArtwork(db, deps.revalidator, outcome.artwork);

  // Visibility may have changed while processing; the update did not move anything then.
  if (variantBucket(outcome.artwork) !== bucket) {
    await jobs.send('artwork.move-assets', { artworkId: artwork.id });
  }

  // The upload is single-use (§8.3): the kept original replaces it.
  await storage.delete('private', upload);
  logger.info(
    { artworkId: artwork.id, variants: rendered.variants.length, bucket },
    'artwork.processed',
  );
  await notifyArtworkProcessed(db, logger, outcome.artwork);
}

/** The rotation the artist chose when accepting a server digitization (ROADMAP 9.4). */
function acceptedTurns(artwork: Artwork): number {
  const server = (artwork.digitization as { server?: { accepted?: { quarterTurns?: unknown } } })
    ?.server;
  const turns = server?.accepted?.quarterTurns;
  return typeof turns === 'number' && Number.isInteger(turns) ? turns : 0;
}

function sha256Hex(body: Uint8Array): string {
  return createHash('sha256').update(body).digest('hex');
}
