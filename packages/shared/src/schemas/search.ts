import { z } from 'zod';

import { normalize } from '../text';
import { artworkSummarySchema } from './artwork';
import { paginatedSchema, paginationQuerySchema } from './common';

// Search (ROADMAP 5.6, ARCHITECTURE.md §7): artists, artworks and clubs by name or title.

export const SEARCH_TYPES = ['artists', 'artworks', 'clubs'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];

export const SEARCH_QUERY_MIN = 2;
export const SEARCH_QUERY_MAX = 100;

/**
 * The query as stored search text is written (`normalize`: lowercase Turkish, accents
 * folded, single spaces), so "İzmir", "IZMIR" and "izmir" find the same things.
 */
export const searchTextQuerySchema = z
  .string()
  .max(SEARCH_QUERY_MAX)
  .transform(normalize)
  .pipe(z.string().min(SEARCH_QUERY_MIN));

/** GET /search?q= */
export const searchSummaryQuerySchema = z.object({ q: searchTextQuerySchema });

/** GET /search/{type}?q=&cursor=&limit= */
export const searchQuerySchema = paginationQuerySchema.extend({ q: searchTextQuerySchema });
export type SearchQuery = z.infer<typeof searchQuerySchema>;

/** An artist in results: what their inventory card shows. */
export const searchArtistSchema = z.object({
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  title: z.string().nullable(),
  city: z.string().nullable(),
  avatarUrl: z.url().nullable(),
});
export type SearchArtist = z.infer<typeof searchArtistSchema>;

/** A club in results (clubs arrive in ROADMAP 6.1; until then there are none). */
export const searchClubSchema = z.object({
  slug: z.string(),
  name: z.string(),
  schoolName: z.string(),
  city: z.string().nullable(),
  logoUrl: z.url().nullable(),
});
export type SearchClub = z.infer<typeof searchClubSchema>;

const firstOf = <Item extends z.ZodType>(item: Item) =>
  z.object({ items: z.array(item), total: z.number().int().min(0) });

/** The first results of each kind and how many there are: tab counts and quick search. */
export const searchSummarySchema = z.object({
  artists: firstOf(searchArtistSchema),
  artworks: firstOf(artworkSummarySchema),
  clubs: firstOf(searchClubSchema),
});
export type SearchSummary = z.infer<typeof searchSummarySchema>;

export const searchArtistsPageSchema = paginatedSchema(searchArtistSchema);
export type SearchArtistsPage = z.infer<typeof searchArtistsPageSchema>;
export const searchArtworksPageSchema = paginatedSchema(artworkSummarySchema);
export type SearchArtworksPage = z.infer<typeof searchArtworksPageSchema>;
export const searchClubsPageSchema = paginatedSchema(searchClubSchema);
export type SearchClubsPage = z.infer<typeof searchClubsPageSchema>;
