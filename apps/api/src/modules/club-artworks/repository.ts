import { CLUB_ARTWORKS_PER_MEMBER } from '@tuval/shared';
import { and, count, desc, eq, isNull, ne, sql } from 'drizzle-orm';

import type { Db } from '../../db/client';
import {
  artworks,
  clubArtworks,
  clubMembers,
  clubs,
  portfolios,
  profiles,
  user,
} from '../../db/schema';
import type { Artwork } from '../artworks/repository';

/**
 * A club's gallery (ROADMAP 6.6). A work shows while it is visible to others (ready, not
 * private, not deleted, its artist's portfolio published and account active) and its
 * artist is an active member of the club. Rows are never removed when someone leaves:
 * coming back brings their works back.
 */

/** A finished work the portfolio shows: what may go into, and show in, a club's gallery. */
const shownWork = and(
  eq(artworks.status, 'ready'),
  ne(artworks.visibility, 'private'),
  isNull(artworks.deletedAt),
);

const shownInClub = (clubId: string) =>
  and(
    eq(clubArtworks.clubId, clubId),
    eq(clubArtworks.status, 'approved'),
    shownWork,
    eq(user.status, 'active'),
    eq(portfolios.status, 'published'),
    eq(clubMembers.status, 'active'),
  );

export interface ClubGalleryRow {
  artwork: Artwork;
  username: string;
  firstName: string;
  lastName: string;
  addedAt: Date;
}

function galleryRows(db: Db) {
  return db
    .select({
      artwork: artworks,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      addedAt: clubArtworks.addedAt,
    })
    .from(clubArtworks)
    .innerJoin(artworks, eq(artworks.id, clubArtworks.artworkId))
    .innerJoin(user, eq(user.id, artworks.ownerId))
    .innerJoin(profiles, eq(profiles.userId, artworks.ownerId))
    .innerJoin(portfolios, eq(portfolios.userId, artworks.ownerId))
    .innerJoin(
      clubMembers,
      and(eq(clubMembers.clubId, clubArtworks.clubId), eq(clubMembers.userId, artworks.ownerId)),
    )
    .$dynamic();
}

/** A page of the gallery, the latest additions first, and how many there are in all. */
export async function listClubGallery(
  db: Db,
  clubId: string,
  offset: number,
  limit: number,
): Promise<{ rows: ClubGalleryRow[]; total: number }> {
  const rows = await galleryRows(db)
    .where(shownInClub(clubId))
    .orderBy(desc(clubArtworks.addedAt), desc(clubArtworks.artworkId))
    .offset(offset)
    .limit(limit);
  const [counted] = await db
    .select({ total: count() })
    .from(clubArtworks)
    .innerJoin(artworks, eq(artworks.id, clubArtworks.artworkId))
    .innerJoin(user, eq(user.id, artworks.ownerId))
    .innerJoin(portfolios, eq(portfolios.userId, artworks.ownerId))
    .innerJoin(
      clubMembers,
      and(eq(clubMembers.clubId, clubArtworks.clubId), eq(clubMembers.userId, artworks.ownerId)),
    )
    .where(shownInClub(clubId));
  return { rows, total: counted?.total ?? 0 };
}

/** The member's own works that may go into the gallery, newest first, and whether they are in. */
export async function listCandidates(
  db: Db,
  clubId: string,
  ownerId: string,
): Promise<{ artwork: Artwork; added: boolean }[]> {
  return db
    .select({
      artwork: artworks,
      added: sql<boolean>`${clubArtworks.artworkId} is not null`,
    })
    .from(artworks)
    .leftJoin(
      clubArtworks,
      and(eq(clubArtworks.artworkId, artworks.id), eq(clubArtworks.clubId, clubId)),
    )
    .where(and(eq(artworks.ownerId, ownerId), shownWork))
    .orderBy(desc(artworks.createdAt), desc(artworks.id))
    .limit(CLUB_ARTWORKS_PER_MEMBER);
}

/** How many of this person's works are in the club's gallery. */
export async function countMemberWorks(db: Db, clubId: string, ownerId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(clubArtworks)
    .innerJoin(artworks, eq(artworks.id, clubArtworks.artworkId))
    .where(and(eq(clubArtworks.clubId, clubId), eq(artworks.ownerId, ownerId)));
  return row?.total ?? 0;
}

/** Puts a work into the gallery; adding it again changes nothing. */
export async function addClubArtwork(
  db: Db,
  values: { clubId: string; artworkId: string; addedBy: string; addedAt: Date },
): Promise<void> {
  await db.insert(clubArtworks).values(values).onConflictDoNothing();
}

/** The gallery's row for this work, if it is in. */
export async function findClubArtwork(db: Db, clubId: string, artworkId: string) {
  const [row] = await db
    .select({ ownerId: artworks.ownerId })
    .from(clubArtworks)
    .innerJoin(artworks, eq(artworks.id, clubArtworks.artworkId))
    .where(and(eq(clubArtworks.clubId, clubId), eq(clubArtworks.artworkId, artworkId)));
  return row;
}

export async function removeClubArtwork(db: Db, clubId: string, artworkId: string): Promise<void> {
  await db
    .delete(clubArtworks)
    .where(and(eq(clubArtworks.clubId, clubId), eq(clubArtworks.artworkId, artworkId)));
}

/** The clubs whose galleries hold this work, for refreshing their pages when it changes. */
export async function clubSlugsOfArtwork(db: Db, artworkId: string): Promise<string[]> {
  const rows = await db
    .select({ slug: clubs.slug })
    .from(clubArtworks)
    .innerJoin(clubs, eq(clubs.id, clubArtworks.clubId))
    .where(and(eq(clubArtworks.artworkId, artworkId), isNull(clubs.deletedAt)));
  return rows.map((row) => row.slug);
}
