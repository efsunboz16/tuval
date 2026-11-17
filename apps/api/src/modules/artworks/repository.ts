import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { artworkAssets, artworks, likes, portfolios, profiles, user } from '../../db/schema';

export type Artwork = typeof artworks.$inferSelect;
export type NewArtwork = typeof artworks.$inferInsert;
export type ArtworkAsset = typeof artworkAssets.$inferSelect;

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
}

/** An artwork with what decides who may see it, and the artist as a card shows them. */
export async function findArtworkForViewing(
  db: Db,
  id: string,
): Promise<ArtworkForViewing | undefined> {
  const [row] = await db
    .select({
      artwork: artworks,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      ownerStatus: user.status,
      portfolioStatus: portfolios.status,
    })
    .from(artworks)
    .innerJoin(user, eq(user.id, artworks.ownerId))
    .innerJoin(profiles, eq(profiles.userId, artworks.ownerId))
    .leftJoin(portfolios, eq(portfolios.userId, artworks.ownerId))
    .where(and(eq(artworks.id, id), isNull(artworks.deletedAt)))
    .limit(1);
  if (!row) return undefined;
  return {
    artwork: row.artwork,
    artist: { username: row.username, firstName: row.firstName, lastName: row.lastName },
    ownerPublic: row.ownerStatus === 'active' && row.portfolioStatus === 'published',
  };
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
