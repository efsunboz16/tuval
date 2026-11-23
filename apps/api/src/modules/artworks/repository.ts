import { and, desc, eq, inArray, isNull, like, lt, or, sql, type SQL } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { artworkAssets, artworks, likes, portfolios, profiles, user } from '../../db/schema';

export type Artwork = typeof artworks.$inferSelect;
export type NewArtwork = typeof artworks.$inferInsert;
export type ArtworkAsset = typeof artworkAssets.$inferSelect;
export type NewArtworkAsset = typeof artworkAssets.$inferInsert;

export async function insertArtwork(db: Db, values: NewArtwork): Promise<Artwork> {
  const [row] = await db.insert(artworks).values(values).returning();
  if (!row) throw new Error('artwork insert returned no row');
  return row;
}

/** A live (not deleted) artwork. */
export async function findArtworkById(db: Db, id: string): Promise<Artwork | undefined> {
  const [row] = await db
    .select()
    .from(artworks)
    .where(and(eq(artworks.id, id), isNull(artworks.deletedAt)))
    .limit(1);
  return row;
}

export interface ArtworkForViewing {
  artwork: Artwork;
  artist: { username: string; firstName: string; lastName: string };
  /** The artist's portfolio is published and their account is active. */
  ownerPublic: boolean;
  /** Self-declared under 18: the work's page asks not to be indexed (ARCHITECTURE.md §11). */
  ownerMinor: boolean;
}

async function findOneForViewing(
  db: Db,
  condition: SQL | undefined,
): Promise<ArtworkForViewing | undefined> {
  const [row] = await db
    .select({
      artwork: artworks,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      isMinor: profiles.isMinor,
      ownerStatus: user.status,
      portfolioStatus: portfolios.status,
    })
    .from(artworks)
    .innerJoin(user, eq(user.id, artworks.ownerId))
    .innerJoin(profiles, eq(profiles.userId, artworks.ownerId))
    .leftJoin(portfolios, eq(portfolios.userId, artworks.ownerId))
    .where(and(condition, isNull(artworks.deletedAt)))
    // Short ids may repeat within one artist (4 characters); the oldest work keeps its link.
    .orderBy(artworks.createdAt)
    .limit(1);
  if (!row) return undefined;
  return {
    artwork: row.artwork,
    artist: { username: row.username, firstName: row.firstName, lastName: row.lastName },
    ownerPublic: row.ownerStatus === 'active' && row.portfolioStatus === 'published',
    ownerMinor: row.isMinor,
  };
}

/** An artwork with what decides who may see it, and the artist as a card shows them. */
export function findArtworkForViewing(db: Db, id: string): Promise<ArtworkForViewing | undefined> {
  return findOneForViewing(db, eq(artworks.id, id));
}

/**
 * The same, found from its page address: the artist's username and the slug's short id
 * (`…-k3f9`), so links keep working after the title, and with it the slug, changes.
 */
export function findArtworkForViewingBySlug(
  db: Db,
  username: string,
  slugId: string,
): Promise<ArtworkForViewing | undefined> {
  return findOneForViewing(
    db,
    and(
      eq(profiles.username, username),
      or(eq(artworks.slug, slugId), like(artworks.slug, `%-${slugId}`)),
    ),
  );
}

/** The last place in the owner's portfolio, or null when it is empty. */
export async function findLastPosition(db: Db, ownerId: string): Promise<string | null> {
  const [row] = await db
    .select({ position: artworks.position })
    .from(artworks)
    .where(and(eq(artworks.ownerId, ownerId), isNull(artworks.deletedAt)))
    .orderBy(desc(artworks.position))
    .limit(1);
  return row?.position ?? null;
}

export async function updateArtworkById(
  db: Db,
  id: string,
  values: Partial<NewArtwork>,
): Promise<Artwork> {
  const [row] = await db.update(artworks).set(values).where(eq(artworks.id, id)).returning();
  if (!row) throw new Error('artwork update matched no row');
  return row;
}

/**
 * Moves an artwork from one status to another only if it is still in the first one,
 * so two concurrent completes cannot both enqueue processing.
 */
export async function transitionStatus(
  db: Db,
  id: string,
  from: Artwork['status'],
  values: Partial<NewArtwork> & { status: Artwork['status'] },
): Promise<Artwork | undefined> {
  const [row] = await db
    .update(artworks)
    .set(values)
    .where(and(eq(artworks.id, id), eq(artworks.status, from), isNull(artworks.deletedAt)))
    .returning();
  return row;
}

/** Of the given ids, those that are the owner's live artworks. */
export async function findOwnedArtworkIds(
  db: Db,
  ownerId: string,
  ids: string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: artworks.id })
    .from(artworks)
    .where(
      and(eq(artworks.ownerId, ownerId), inArray(artworks.id, ids), isNull(artworks.deletedAt)),
    );
  return new Set(rows.map((row) => row.id));
}

/** Writes only the moved rows; every other position stays as it is. */
export async function updatePositions(
  db: Db,
  ownerId: string,
  items: { artworkId: string; position: string }[],
): Promise<void> {
  await db.transaction(async (tx) => {
    for (const { artworkId, position } of items) {
      await tx
        .update(artworks)
        .set({ position })
        .where(and(eq(artworks.id, artworkId), eq(artworks.ownerId, ownerId)));
    }
  });
}

/** The owner's live artworks in portfolio order. */
export async function listOwnArtworks(db: Db, ownerId: string): Promise<Artwork[]> {
  return db
    .select()
    .from(artworks)
    .where(and(eq(artworks.ownerId, ownerId), isNull(artworks.deletedAt)))
    .orderBy(artworks.position);
}

export async function findAssets(db: Db, artworkId: string): Promise<ArtworkAsset[]> {
  return db.select().from(artworkAssets).where(eq(artworkAssets.artworkId, artworkId));
}

export async function hasLiked(db: Db, userId: string, artworkId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: likes.userId })
    .from(likes)
    .where(and(eq(likes.userId, userId), eq(likes.artworkId, artworkId)))
    .limit(1);
  return row !== undefined;
}

/**
 * Adds or removes a like and moves the counter in the same transaction. Repeating the
 * same call changes nothing; the counter only moves when a row was really added or removed.
 */
export async function setLike(
  db: Db,
  userId: string,
  artworkId: string,
  liked: boolean,
): Promise<number> {
  return db.transaction(async (tx) => {
    const changed = liked
      ? await tx
          .insert(likes)
          .values({ userId, artworkId })
          .onConflictDoNothing()
          .returning({ userId: likes.userId })
      : await tx
          .delete(likes)
          .where(and(eq(likes.userId, userId), eq(likes.artworkId, artworkId)))
          .returning({ userId: likes.userId });

    const delta = changed.length === 0 ? 0 : liked ? 1 : -1;
    const [row] = await tx
      .update(artworks)
      // A like is not an edit of the artwork: updatedAt keeps its value.
      .set({
        likeCount: sql`${artworks.likeCount} + ${delta}`,
        updatedAt: sql`${artworks.updatedAt}`,
      })
      .where(eq(artworks.id, artworkId))
      .returning({ likeCount: artworks.likeCount });
    if (!row) throw new Error('like on a missing artwork');
    return row.likeCount;
  });
}

// ---------------------------------------------------------------------------
// Background jobs

/** Any artwork, deleted or not: the jobs that clean up after a delete need it. */
export async function findArtworkIncludingDeleted(
  db: Db,
  id: string,
): Promise<Artwork | undefined> {
  const [row] = await db.select().from(artworks).where(eq(artworks.id, id)).limit(1);
  return row;
}

export type FinishOutcome =
  | { done: true; artwork: Artwork }
  | { done: false; reason: 'deleted' | 'not-processing'; artwork: Artwork | undefined };

/**
 * Records a processed artwork: its files and derived values, `status = ready`. The row is
 * locked first, so a delete or a second run in between is seen and nothing is written.
 */
export async function finishProcessing(
  db: Db,
  id: string,
  values: (artwork: Artwork) => Partial<NewArtwork>,
  assets: Omit<NewArtworkAsset, 'artworkId'>[],
): Promise<FinishOutcome> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(artworks)
      .where(eq(artworks.id, id))
      .for('update')
      .limit(1);
    if (!current || current.deletedAt !== null) {
      return { done: false, reason: 'deleted', artwork: current };
    }
    if (current.status !== 'processing') {
      return { done: false, reason: 'not-processing', artwork: current };
    }

    if (assets.length > 0) {
      await tx.insert(artworkAssets).values(assets.map((asset) => ({ ...asset, artworkId: id })));
    }
    const [row] = await tx
      .update(artworks)
      .set({ ...values(current), status: 'ready' })
      .where(eq(artworks.id, id))
      .returning();
    if (!row) throw new Error('artwork update matched no row');
    return { done: true, artwork: row };
  });
}

export async function setAssetBucket(
  db: Db,
  assetId: string,
  bucket: ArtworkAsset['bucket'],
): Promise<void> {
  await db.update(artworkAssets).set({ bucket }).where(eq(artworkAssets.id, assetId));
}

export async function deleteAssetRows(db: Db, artworkId: string): Promise<void> {
  await db.delete(artworkAssets).where(eq(artworkAssets.artworkId, artworkId));
}

/** Of the given ids, the artworks still waiting for the worker. Their uploads must stay. */
export async function findProcessingIds(db: Db, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: artworks.id })
    .from(artworks)
    .where(and(inArray(artworks.id, ids), eq(artworks.status, 'processing')));
  return new Set(rows.map((row) => row.id));
}

/** Drafts whose upload never completed before `before`: nothing will arrive any more. Their ids. */
export async function failStaleDrafts(db: Db, before: Date): Promise<string[]> {
  const rows = await db
    .update(artworks)
    .set({ status: 'failed' })
    .where(
      and(
        eq(artworks.status, 'uploading'),
        lt(artworks.createdAt, before),
        isNull(artworks.deletedAt),
      ),
    )
    .returning({ id: artworks.id });
  return rows.map((row) => row.id);
}

// ---------------------------------------------------------------------------
// Seed (ROADMAP 4.4): works are found again by the catalog key in `digitization.seed`.

/** Ids of catalog works by their keys (post embeds); keys not in this database are missing. */
export async function findArtworkIdsBySeedKeys(
  db: Db,
  keys: string[],
): Promise<Map<string, string>> {
  if (keys.length === 0) return new Map();
  const key = sql<string>`${artworks.digitization} -> 'seed' ->> 'key'`;
  const rows = await db
    .select({ id: artworks.id, key })
    .from(artworks)
    .where(and(inArray(key, keys), isNull(artworks.deletedAt)));
  return new Map(rows.map((row) => [row.key, row.id]));
}

export async function findArtworkBySeedKey(
  db: Db,
  ownerId: string,
  key: string,
): Promise<Artwork | undefined> {
  const [row] = await db
    .select()
    .from(artworks)
    .where(
      and(
        eq(artworks.ownerId, ownerId),
        sql`${artworks.digitization} -> 'seed' ->> 'key' = ${key}`,
        isNull(artworks.deletedAt),
      ),
    )
    .limit(1);
  return row;
}

/** Removes the row for good (assets and likes cascade). Only the seed re-run uses it. */
export async function purgeArtwork(db: Db, id: string): Promise<void> {
  await db.delete(artworks).where(eq(artworks.id, id));
}

// ---------------------------------------------------------------------------
// Portfolio pages (ROADMAP 4.6)

/** Where a page of a portfolio's works continues: after this position (and id, for ties). */
export interface PortfolioCursor {
  position: string;
  id: string;
}

const shownInPortfolio = (ownerId: string) =>
  and(
    eq(artworks.ownerId, ownerId),
    eq(artworks.status, 'ready'),
    inArray(artworks.visibility, ['profile', 'public']),
    isNull(artworks.deletedAt),
  );

/** Ready, not private, not deleted: what a portfolio hangs, in the artist's order. */
export async function listPortfolioArtworks(
  db: Db,
  ownerId: string,
  options: { after: PortfolioCursor | null; limit: number },
): Promise<Artwork[]> {
  const { after, limit } = options;
  return db
    .select()
    .from(artworks)
    .where(
      and(
        shownInPortfolio(ownerId),
        after
          ? sql`(${artworks.position}, ${artworks.id}) > (${after.position} COLLATE "C", ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(artworks.position, artworks.id)
    .limit(limit);
}

/**
 * The owner's works in portfolio order for the panel: every visibility, processed or not.
 * Drafts and uploads still in flight are left out; they appear once the file has arrived.
 */
export async function listPanelArtworks(
  db: Db,
  ownerId: string,
  options: { after: PortfolioCursor | null; limit: number },
): Promise<Artwork[]> {
  const { after, limit } = options;
  return db
    .select()
    .from(artworks)
    .where(
      and(
        eq(artworks.ownerId, ownerId),
        inArray(artworks.status, ['processing', 'ready', 'failed']),
        isNull(artworks.deletedAt),
        after
          ? sql`(${artworks.position}, ${artworks.id}) > (${after.position} COLLATE "C", ${after.id}::uuid)`
          : undefined,
      ),
    )
    .orderBy(artworks.position, artworks.id)
    .limit(limit);
}

export async function findAssetsOf(db: Db, artworkIds: string[]): Promise<ArtworkAsset[]> {
  if (artworkIds.length === 0) return [];
  return db.select().from(artworkAssets).where(inArray(artworkAssets.artworkId, artworkIds));
}

/** The share image of the first work a portfolio hangs (public bucket only), if any. */
export async function findPortfolioOgKey(db: Db, ownerId: string): Promise<string | undefined> {
  const [row] = await db
    .select({ key: artworkAssets.storageKey })
    .from(artworks)
    .innerJoin(artworkAssets, eq(artworkAssets.artworkId, artworks.id))
    .where(
      and(
        shownInPortfolio(ownerId),
        eq(artworkAssets.variant, 'og'),
        eq(artworkAssets.bucket, 'public'),
      ),
    )
    .orderBy(artworks.position, artworks.id)
    .limit(1);
  return row?.key;
}
