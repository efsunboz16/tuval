import { and, desc, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { artworks, portfolios, profiles, user } from '../../db/schema';
import type { Artwork } from '../artworks/repository';

/** A public work with the artist a wall label names. */
export interface PublicWork {
  artwork: Artwork;
  artist: { username: string; firstName: string; lastName: string };
  artistTitle: string | null;
}

const DAY_MS = 86_400_000;

/**
 * In the public gallery: public, ready, not deleted, and the artist's portfolio is
 * published and their account active (ARCHITECTURE.md §5.4).
 */
const inPublicGallery = and(
  eq(artworks.status, 'ready'),
  eq(artworks.visibility, 'public'),
  isNull(artworks.deletedAt),
  eq(user.status, 'active'),
  eq(portfolios.status, 'published'),
);

function publicWorks(db: Db) {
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

function toWork(row: {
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

/** Chosen by an editor in the last `days` days, newest choice first. */
export async function listFeaturedWorks(
  db: Db,
  options: { now: Date; days: number; limit: number },
): Promise<PublicWork[]> {
  const since = new Date(options.now.getTime() - options.days * DAY_MS);
  const rows = await publicWorks(db)
    .where(and(inPublicGallery, isNotNull(artworks.featuredAt), gte(artworks.featuredAt, since)))
    .orderBy(desc(artworks.featuredAt), desc(artworks.id))
    .limit(options.limit);
  return rows.map(toWork);
}

/** The newest public works. */
export async function listRecentWorks(db: Db, options: { limit: number }): Promise<PublicWork[]> {
  const rows = await publicWorks(db)
    .where(and(inPublicGallery, isNotNull(artworks.publishedAt)))
    .orderBy(desc(artworks.publishedAt), desc(artworks.id))
    .limit(options.limit);
  return rows.map(toWork);
}

/**
 * Artists whose earliest public work came out in the last `days` days, newest first,
 * each with their `perArtist` newest public works.
 */
export async function listNewArtists(
  db: Db,
  options: { now: Date; days: number; limit: number; perArtist: number },
): Promise<PublicWork[][]> {
  const since = new Date(options.now.getTime() - options.days * DAY_MS);
  const firstShown = sql<Date>`min(${artworks.publishedAt})`;
  const owners = await db
    .select({ ownerId: artworks.ownerId })
    .from(artworks)
    .innerJoin(user, eq(user.id, artworks.ownerId))
    .innerJoin(portfolios, eq(portfolios.userId, artworks.ownerId))
    .where(and(inPublicGallery, isNotNull(artworks.publishedAt)))
    .groupBy(artworks.ownerId)
    .having(gte(firstShown, since))
    .orderBy(desc(firstShown), desc(artworks.ownerId))
    .limit(options.limit);
  if (owners.length === 0) return [];

  const ownerIds = owners.map((owner) => owner.ownerId);
  // New artists have few works: fetch them all, keep the newest of each.
  const rows = await publicWorks(db)
    .where(
      and(inPublicGallery, isNotNull(artworks.publishedAt), inArray(artworks.ownerId, ownerIds)),
    )
    .orderBy(desc(artworks.publishedAt), desc(artworks.id));

  const byOwner = new Map<string, PublicWork[]>();
  for (const row of rows) {
    const list = byOwner.get(row.artwork.ownerId) ?? [];
    if (list.length < options.perArtist) list.push(toWork(row));
    byOwner.set(row.artwork.ownerId, list);
  }
  return ownerIds.map((id) => byOwner.get(id) ?? []).filter((list) => list.length > 0);
}
