import { IMMUTABLE_CACHE, type BucketKind } from '../lib/storage';
import {
  artworkVariantPrefix,
  digitizedPrefix,
  originalPrefix,
  rawFramePrefix,
  uploadKey,
} from '../lib/storage-keys';
import {
  deleteAssetRows,
  findArtworkById,
  findArtworkIncludingDeleted,
  findAssets,
  setAssetBucket,
} from '../modules/artworks/repository';
import { VARIANT_CONTENT_TYPE, variantBucket } from './artwork-process';
import type { JobHandler } from './context';

const other = (bucket: BucketKind): BucketKind => (bucket === 'public' ? 'private' : 'public');

/**
 * `artwork.move-assets` (ARCHITECTURE.md §8.3 step 6): puts the variants in the bucket
 * the artwork's current visibility asks for. It reads the visibility when it runs, so
 * quick back-and-forth changes settle on the last one. Copy, record, then remove from the
 * other bucket; every step can be repeated, so a retry finishes what a crash left.
 * The kept original never moves: it is always private.
 */
export const moveArtworkAssets: JobHandler<'artwork.move-assets'> = async (
  { db, storage, logger },
  { artworkId },
) => {
  const artwork = await findArtworkById(db, artworkId);
  if (artwork?.status !== 'ready') return;

  const target = variantBucket(artwork);
  const variants = (await findAssets(db, artworkId)).filter((asset) => asset.kind === 'variant');

  let moved = 0;
  for (const asset of variants) {
    if (asset.bucket !== target) {
      await storage.copy({
        from: { bucket: asset.bucket, key: asset.storageKey },
        to: { bucket: target, key: asset.storageKey },
        contentType: VARIANT_CONTENT_TYPE[asset.format],
        cacheControl: IMMUTABLE_CACHE,
      });
      await setAssetBucket(db, asset.id, target);
      moved++;
    }
  }
  await storage.deleteMany(
    other(target),
    variants.map((asset) => asset.storageKey),
  );

  logger.info({ artworkId, bucket: target, moved }, 'artwork.move-assets');
};

/**
 * `artwork.delete-assets`: a deleted artwork's files leave both buckets. Recorded assets
 * go by their keys, and the artwork's folders are swept as well, for anything a crashed
 * run wrote but never recorded. Rows go last, so a retry still knows what to delete.
 */
export const deleteArtworkAssets: JobHandler<'artwork.delete-assets'> = async (
  { db, storage, logger },
  { artworkId },
) => {
  const artwork = await findArtworkIncludingDeleted(db, artworkId);
  if (!artwork) return;
  if (artwork.deletedAt === null) {
    logger.warn({ artworkId }, 'artwork.delete-assets: the artwork is not deleted; skipped');
    return;
  }

  const assets = await findAssets(db, artworkId);
  for (const bucket of ['public', 'private'] as const) {
    await storage.deleteMany(
      bucket,
      assets.filter((asset) => asset.bucket === bucket).map((asset) => asset.storageKey),
    );
    await storage.deletePrefix(bucket, artworkVariantPrefix(artworkId));
  }
  await storage.deletePrefix('private', originalPrefix(artwork.ownerId, artworkId));
  // A server digitization's photo and results (ROADMAP 9.4).
  await storage.deletePrefix('private', rawFramePrefix(artworkId));
  await storage.deletePrefix('private', digitizedPrefix(artworkId));
  await storage.delete('private', uploadKey(artwork.ownerId, 'artwork', artworkId));
  await deleteAssetRows(db, artworkId);

  logger.info({ artworkId, assets: assets.length }, 'artwork.delete-assets');
};
