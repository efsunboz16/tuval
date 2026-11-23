import { eq } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { artworkAssets, artworks } from '../../db/schema';
import type { Artwork, NewArtworkAsset } from '../artworks/repository';
import type { ServerDigitization } from './state';

/**
 * Changes `digitization.server` of a live raw draft under a row lock, so a run the artist
 * starts and a result the worker writes never overwrite each other. `change` returns the
 * new value, or null to leave the row as it is (the update does not apply any more).
 */
export async function updateServerDigitization(
  db: Db,
  id: string,
  change: (artwork: Artwork, server: ServerDigitization | null) => ServerDigitization | null,
  extra: (artwork: Artwork) => Partial<typeof artworks.$inferInsert> = () => ({}),
): Promise<{ artwork: Artwork; server: ServerDigitization } | null> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(artworks)
      .where(eq(artworks.id, id))
      .for('update')
      .limit(1);
    if (!current || current.deletedAt !== null) return null;
    const before = (current.digitization as { server?: ServerDigitization } | null)?.server ?? null;
    const server = change(current, before);
    if (!server) return null;
    const [row] = await tx
      .update(artworks)
      .set({ ...extra(current), digitization: { ...current.digitization, server } })
      .where(eq(artworks.id, id))
      .returning();
    if (!row) throw new Error('artwork update matched no row');
    return { artwork: row, server };
  });
}

/** Records a file once: a repeated call (retry, second run) finds the key taken. */
export async function insertAssetOnce(db: Db, asset: NewArtworkAsset): Promise<void> {
  await db.insert(artworkAssets).values(asset).onConflictDoNothing({
    target: artworkAssets.storageKey,
  });
}
