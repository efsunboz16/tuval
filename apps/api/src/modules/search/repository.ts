import { and, asc, count, desc, eq, ilike, isNotNull, sql } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { artworks, portfolios, profiles, user } from '../../db/schema';
import { inPublicGallery, publicWorks, toWork, type PublicWork } from '../artworks/public-works';

/**
 * Search (ROADMAP 5.6). `query` is already normalized (`normalize` in @tuval/shared), the
 * same form as the stored `searchText`, and holds only letters, digits and single spaces,
 * so it needs no LIKE escaping. Matching is a substring test, which the pg_trgm GIN
 * indexes serve from three characters on; results are ranked by how well the query
 * matches a whole word of the text.
 */

export interface Window {
  offset: number;
  limit: number;
}

const contains = (column: typeof profiles.searchText | typeof artworks.searchText, query: string) =>
  ilike(column, `%${query}%`);

const rank = (column: typeof profiles.searchText | typeof artworks.searchText, query: string) =>
  desc(sql`word_similarity(${query}, ${column})`);

/**
 * Artists anyone can find: a published portfolio, an active account, and never a minor
 * (their pages are not indexed either; ARCHITECTURE.md §15).
 */
const findableArtist = and(
  eq(user.status, 'active'),
  eq(portfolios.status, 'published'),
  eq(profiles.isMinor, false),
);

function artists(db: Db) {
  return db
    .select({
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      title: profiles.title,
      city: profiles.city,
      avatarKey: profiles.avatarKey,
    })
    .from(profiles)
    .innerJoin(user, eq(user.id, profiles.userId))
    .innerJoin(portfolios, eq(portfolios.userId, profiles.userId))
    .$dynamic();
}

export type ArtistRow = Awaited<ReturnType<ReturnType<typeof artists>['execute']>>[number];

export async function searchArtists(db: Db, query: string, window: Window): Promise<ArtistRow[]> {
  return artists(db)
    .where(and(findableArtist, contains(profiles.searchText, query)))
    .orderBy(rank(profiles.searchText, query), asc(profiles.username))
    .offset(window.offset)
    .limit(window.limit);
}

export async function countArtists(db: Db, query: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(profiles)
    .innerJoin(user, eq(user.id, profiles.userId))
    .innerJoin(portfolios, eq(portfolios.userId, profiles.userId))
    .where(and(findableArtist, contains(profiles.searchText, query)));
  return row?.total ?? 0;
}

/** Works in the public gallery whose title or tags match. */
const findableWork = (query: string) =>
  and(inPublicGallery, isNotNull(artworks.publishedAt), contains(artworks.searchText, query));

export async function searchArtworks(db: Db, query: string, window: Window): Promise<PublicWork[]> {
  const rows = await publicWorks(db)
    .where(findableWork(query))
    .orderBy(rank(artworks.searchText, query), desc(artworks.likeCount), desc(artworks.id))
    .offset(window.offset)
    .limit(window.limit);
  return rows.map(toWork);
}

export async function countArtworks(db: Db, query: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(artworks)
    .innerJoin(user, eq(user.id, artworks.ownerId))
    .innerJoin(portfolios, eq(portfolios.userId, artworks.ownerId))
    .where(findableWork(query));
  return row?.total ?? 0;
}
