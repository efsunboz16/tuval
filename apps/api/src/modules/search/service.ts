import type {
  SearchClub,
  SearchArtist,
  SearchArtistsPage,
  SearchArtworksPage,
  SearchClubsPage,
  SearchQuery,
  SearchSummary,
} from '@tuval/shared';
import { z } from 'zod';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import type { Storage } from '../../lib/storage';
import { toSummaries } from '../artworks/service';
import { countListedClubs, searchListedClubs, type Club } from '../clubs/repository';
import {
  countArtists,
  countArtworks,
  searchArtists,
  searchArtworks,
  type ArtistRow,
} from './repository';

/**
 * Search (ROADMAP 5.6): what anyone may find, the same for every viewer. Artists follow
 * the portfolio rules (published, active, not a minor); works follow the public gallery
 * rule; clubs, the directory's (active, public).
 */

/** How many of each kind the summary shows (the search page's first rows, quick search). */
export const SUMMARY_SIZE = { artists: 6, artworks: 12, clubs: 6 } as const;
/** Results are ranked, not keyed: pages go by position, up to here. */
const MAX_OFFSET = 960;

function toArtist(row: ArtistRow): SearchArtist {
  return {
    username: row.username,
    firstName: row.firstName,
    lastName: row.lastName,
    title: row.title,
    city: row.city,
    avatarUrl: publicAssetUrl(row.avatarKey),
  };
}

function toClub(club: Club): SearchClub {
  return {
    slug: club.slug,
    name: club.name,
    schoolName: club.schoolName,
    city: club.city,
    logoUrl: publicAssetUrl(club.logoKey),
  };
}

const toWorks = (db: Db, storage: Storage, rows: Awaited<ReturnType<typeof searchArtworks>>) =>
  toSummaries(db, storage, rows);

function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify([offset])).toString('base64url');
}

const cursorSchema = z.tuple([z.number().int().min(0).max(MAX_OFFSET)]);

/** A cursor this endpoint did not make reads as "start over"; it never errors. */
function decodeCursor(value: string | undefined): number {
  if (!value) return 0;
  try {
    const parsed = cursorSchema.safeParse(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    );
    return parsed.success ? parsed.data[0] : 0;
  } catch {
    return 0;
  }
}

/** Fetches one more than a page, to know whether another follows. */
async function paged<Row, Item>(
  query: SearchQuery,
  fetch: (window: { offset: number; limit: number }) => Promise<Row[]>,
  map: (rows: Row[]) => Promise<Item[]> | Item[],
): Promise<{ items: Item[]; nextCursor: string | null }> {
  const offset = decodeCursor(query.cursor);
  const rows = await fetch({ offset, limit: query.limit + 1 });
  const next = offset + query.limit;
  return {
    items: await map(rows.slice(0, query.limit)),
    nextCursor: rows.length > query.limit && next <= MAX_OFFSET ? encodeCursor(next) : null,
  };
}

/** GET /search?q= */
export async function searchSummary(
  db: Db,
  storage: Storage,
  query: string,
): Promise<SearchSummary> {
  const [artistRows, artistTotal, workRows, workTotal, clubRows, clubTotal] = await Promise.all([
    searchArtists(db, query, { offset: 0, limit: SUMMARY_SIZE.artists }),
    countArtists(db, query),
    searchArtworks(db, query, { offset: 0, limit: SUMMARY_SIZE.artworks }),
    countArtworks(db, query),
    searchListedClubs(db, query, { offset: 0, limit: SUMMARY_SIZE.clubs }),
    countListedClubs(db, query),
  ]);
  return {
    artists: { items: artistRows.map(toArtist), total: artistTotal },
    artworks: { items: await toWorks(db, storage, workRows), total: workTotal },
    clubs: { items: clubRows.map(toClub), total: clubTotal },
  };
}

/** GET /search/artists */
export function searchArtistsPage(db: Db, query: SearchQuery): Promise<SearchArtistsPage> {
  return paged(
    query,
    (window) => searchArtists(db, query.q, window),
    (rows) => rows.map(toArtist),
  );
}

/** GET /search/artworks */
export function searchArtworksPage(
  db: Db,
  storage: Storage,
  query: SearchQuery,
): Promise<SearchArtworksPage> {
  return paged(
    query,
    (window) => searchArtworks(db, query.q, window),
    (rows) => toWorks(db, storage, rows),
  );
}

/** GET /search/clubs */
export function searchClubsPage(db: Db, query: SearchQuery): Promise<SearchClubsPage> {
  return paged(
    query,
    (window) => searchListedClubs(db, query.q, window),
    (rows) => rows.map(toClub),
  );
}
