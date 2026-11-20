import { z } from 'zod';

import { artworkSummarySchema } from './artwork';

// A club's gallery: its members' own works (ROADMAP 6.6, ARCHITECTURE.md §5.6).

/** A club page's gallery tab, paged with "previous / next" like its posts. */
export const CLUB_ARTWORKS_PAGE_SIZE = 24;
export const CLUB_ARTWORKS_MAX_PAGE = 100;
/** The most works one member keeps in one club's gallery. */
export const CLUB_ARTWORKS_PER_MEMBER = 200;

/** GET /clubs/:slug/artworks */
export const clubArtworksQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(CLUB_ARTWORKS_MAX_PAGE).default(1),
});
export type ClubArtworksQuery = z.infer<typeof clubArtworksQuerySchema>;

export const clubArtworkSchema = z.object({
  artwork: artworkSummarySchema,
  addedAt: z.iso.datetime(),
  /** The viewer may take it out: their own work, or they run the club. */
  removable: z.boolean(),
});
export type ClubArtwork = z.infer<typeof clubArtworkSchema>;

export const clubArtworksPageSchema = z.object({
  items: z.array(clubArtworkSchema),
  page: z.number().int().min(1),
  /** 0 when the gallery is empty. */
  pageCount: z.number().int().min(0),
});
export type ClubArtworksPage = z.infer<typeof clubArtworksPageSchema>;

/** GET /clubs/:slug/artworks/candidates: the member's own works that may go in. */
export const clubArtworkCandidatesSchema = z.object({
  items: z.array(
    z.object({
      artwork: artworkSummarySchema,
      /** Already in this club's gallery. */
      added: z.boolean(),
    }),
  ),
});
export type ClubArtworkCandidates = z.infer<typeof clubArtworkCandidatesSchema>;

/** POST /clubs/:slug/artworks */
export const addClubArtworkSchema = z.object({ artworkId: z.uuid() });
export type AddClubArtworkInput = z.infer<typeof addClubArtworkSchema>;
