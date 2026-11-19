import type { GallerySort, Medium } from '@tuval/shared';
import {
  and,
  arrayContains,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';

import type { Db } from '../../db/client';
import { artworks, portfolios, profiles, user } from '../../db/schema';
import type { Artwork } from './repository';

/** A public work with the artist a wall label names. */
export interface PublicWork {
  artwork: Artwork;
  artist: { username: string; firstName: string; lastName: string };
  artistTitle: string | null;
}

/**
 * In the public gallery: public, ready, not deleted, and the artist's portfolio is
 * published and their account active (ARCHITECTURE.md §5.4). Queries using it join
 * `user` and `portfolios` (see `publicWorks`).
 */
export const inPublicGallery = and(
  eq(artworks.status, 'ready'),
  eq(artworks.visibility, 'public'),
  isNull(artworks.deletedAt),
  eq(user.status, 'active'),
  eq(portfolios.status, 'published'),
);

/** Artworks with their artist, joined so that `inPublicGallery` can be applied. */
export function publicWorks(db: Db) {
  return db
    .select({
      artwork: artworks,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      artistTitle: profiles.title,
    })
    .from(artworks)
    .innerJoin(user, eq(user.id, artworks.ownerId))
    .innerJoin(profiles, eq(profiles.userId, artworks.ownerId))
    .innerJoin(portfolios, eq(portfolios.userId, artworks.ownerId))
    .$dynamic();
}

export function toWork(row: {
  artwork: Artwork;
  username: string;
  firstName: string;
  lastName: string;
  artistTitle: string | null;
}): PublicWork {
  return {
    artwork: row.artwork,
    artist: { username: row.username, firstName: row.firstName, lastName: row.lastName },
    artistTitle: row.artistTitle,
  };
}

/** The given works that are in the public gallery now, in the order of `ids`. */
export async function listPublicWorksByIds(db: Db, ids: string[]): Promise<PublicWork[]> {
  if (ids.length === 0) return [];
  const rows = await publicWorks(db).where(and(inPublicGallery, inArray(artworks.id, ids)));
  const byId = new Map(rows.map((row) => [row.artwork.id, toWork(row)]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/**
 * Where a page of the gallery continues, per order: after this work's sort key.
 * `recent`: (publishedAt, id) · `popular`: (likeCount, publishedAt, id) ·
 * `featured`: (featuredAt, id). All descending. Times are Postgres's own text form,
 * so microseconds survive the round trip.
 */
export type GalleryCursor =
  | { sort: 'recent'; publishedAt: string; id: string }
  | { sort: 'popular'; likeCount: number; publishedAt: string; id: string }
  | { sort: 'featured'; featuredAt: string; id: string };

function after(cursor: GalleryCursor): SQL {
  switch (cursor.sort) {
    case 'recent':
      return sql`(${artworks.publishedAt}, ${artworks.id}) < (${cursor.publishedAt}::timestamptz, ${cursor.id}::uuid)`;
    case 'popular':
      return sql`(${artworks.likeCount}, ${artworks.publishedAt}, ${artworks.id}) < (${cursor.likeCount}::int, ${cursor.publishedAt}::timestamptz, ${cursor.id}::uuid)`;
    case 'featured':
      return sql`(${artworks.featuredAt}, ${artworks.id}) < (${cursor.featuredAt}::timestamptz, ${cursor.id}::uuid)`;
  }
}

const ORDER = {
  recent: [desc(artworks.publishedAt), desc(artworks.id)],
  popular: [desc(artworks.likeCount), desc(artworks.publishedAt), desc(artworks.id)],
  featured: [desc(artworks.featuredAt), desc(artworks.id)],
} as const;

/**
 * A page of the public gallery (GET /artworks), filtered by technique and tag, each
 * work with the cursor that continues after it.
 */
export async function listGalleryWorks(
  db: Db,
  options: {
    sort: GallerySort;
    medium?: Medium;
    tag?: string;
    after: GalleryCursor | null;
    limit: number;
  },
): Promise<(PublicWork & { cursor: GalleryCursor })[]> {
  const { sort, medium, tag, limit } = options;
  // A cursor made for another order is ignored: the page starts over.
  const cursor = options.after?.sort === sort ? options.after : null;
  const rows = await db
    .select({
      artwork: artworks,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      artistTitle: profiles.title,
      publishedAtText: sql<string>`${artworks.publishedAt}::text`,
      featuredAtText: sql<string | null>`${artworks.featuredAt}::text`,
    })
    .from(artworks)
    .innerJoin(user, eq(user.id, artworks.ownerId))
    .innerJoin(profiles, eq(profiles.userId, artworks.ownerId))
    .innerJoin(portfolios, eq(portfolios.userId, artworks.ownerId))
    .where(
      and(
        inPublicGallery,
        isNotNull(artworks.publishedAt),
        sort === 'featured' ? isNotNull(artworks.featuredAt) : undefined,
        medium ? eq(artworks.medium, medium) : undefined,
        tag ? arrayContains(artworks.tags, [tag]) : undefined,
        cursor ? after(cursor) : undefined,
      ),
    )
    .orderBy(...ORDER[sort])
    .limit(limit);

  return rows.map((row) => {
    const { id, likeCount } = row.artwork;
    const publishedAt = row.publishedAtText;
    const next: GalleryCursor =
      sort === 'recent'
        ? { sort, publishedAt, id }
        : sort === 'popular'
          ? { sort, likeCount, publishedAt, id }
          : { sort, featuredAt: row.featuredAtText ?? publishedAt, id };
    return { ...toWork(row), cursor: next };
  });
}
