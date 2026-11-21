import { z } from 'zod';

import { artworkSummarySchema } from './artwork';
import { competitionSummarySchema } from './competition';
import { postSummarySchema } from './post';

// GET /home: everything the home page shows, in one response (ARCHITECTURE.md §8.7,
// DESIGN.md §5.3). The same for every viewer, so it can be cached as a whole.

/** How many open competitions the home page shows: one row of the ruled grid. */
export const HOME_OPEN_COMPETITIONS = 3;

/** An artist who has just started showing work, with one or two works for the strip. */
export const newArtistSchema = z.object({
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  title: z.string().nullable(),
  artworks: z.array(artworkSummarySchema).min(1).max(2),
});
export type NewArtist = z.infer<typeof newArtistSchema>;

export const homeSchema = z.object({
  wall: z.object({
    /** Today's works, already in today's order. */
    artworks: z.array(artworkSummarySchema),
    /** "Bugün duvarda 18 sanatçıdan 24 eser var." */
    artworkCount: z.number().int().nonnegative(),
    artistCount: z.number().int().nonnegative(),
    /** The wall's day (YYYY-MM-DD, Istanbul): it changes at midnight. */
    day: z.iso.date(),
  }),
  /** The magazine's lead story; null when nothing is published. */
  headline: postSummarySchema.nullable(),
  /** The next stories after the headline: pinned first, then the newest. */
  magazine: z.array(postSummarySchema),
  /** Club announcements, news and events; filled once clubs exist (ROADMAP 6.1). */
  clubPosts: z.array(postSummarySchema),
  /** Open competitions of listed clubs, the nearest deadline first (ROADMAP 6.7). */
  openCompetitions: z.array(competitionSummarySchema),
  newArtists: z.array(newArtistSchema),
});
export type Home = z.infer<typeof homeSchema>;
