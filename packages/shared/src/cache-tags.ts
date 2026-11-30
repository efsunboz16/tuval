import { z } from 'zod';

import { USERNAME_PATTERN } from './username';

/**
 * Cache tags (ARCHITECTURE.md §8.8, ROADMAP 5.7): the web keeps API data under these, and
 * the API names them when telling the web what changed (`POST /internal/revalidate`).
 */
export const CACHE_TAG = {
  home: 'home',
  gallery: 'gallery',
  posts: 'posts',
  search: 'search',
  /** The club directory (ROADMAP 6.1). */
  clubs: 'clubs',
  /** /yarismalar and competition pages (ROADMAP 6.7). */
  competitions: 'competitions',
  /** The live events lists: under /yarismalar, a club's tab (ROADMAP 11.1). */
  liveEvents: 'live-events',
} as const;

export const artworkCacheTag = (id: string) => `artwork:${id}`;
export const profileCacheTag = (username: string) => `profile:${username}`;
export const clubCacheTag = (slug: string) => `club:${slug}`;

/** The web's revalidation endpoint; not under /api, which is proxied to the API. */
export const REVALIDATE_PATH = '/internal/revalidate';
export const REVALIDATE_TAGS_MAX = 50;

const FIXED: readonly string[] = Object.values(CACHE_TAG);
const ARTWORK = /^artwork:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Club slugs: slugify output plus a short id. */
const CLUB = /^club:[a-z0-9]+(-[a-z0-9]+)*$/;

/** A tag the web knows: one of CACHE_TAG, `artwork:{uuid}`, `profile:{username}` or `club:{slug}`. */
export const cacheTagSchema = z
  .string()
  .max(64)
  .refine(
    (tag) =>
      FIXED.includes(tag) ||
      ARTWORK.test(tag) ||
      CLUB.test(tag) ||
      (tag.startsWith('profile:') && USERNAME_PATTERN.test(tag.slice('profile:'.length))),
    'Unknown cache tag',
  );

/** Body of POST /internal/revalidate. */
export const revalidateRequestSchema = z.object({
  tags: z.array(cacheTagSchema).min(1).max(REVALIDATE_TAGS_MAX),
});
export type RevalidateRequest = z.infer<typeof revalidateRequestSchema>;
