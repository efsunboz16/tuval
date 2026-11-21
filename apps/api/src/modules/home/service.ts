import { HOME_OPEN_COMPETITIONS, type Home, type NewArtist } from '@tuval/shared';

import type { Db } from '../../db/client';
import type { Storage } from '../../lib/storage';
import type { PublicWork } from '../artworks/public-works';
import { toSummaries } from '../artworks/service';
import { listOpenCompetitions } from '../competitions/service';
import { getMagazineFront } from '../posts/service';
import { listFeaturedWorks, listNewArtists, listRecentWorks } from './repository';
import {
  selectWall,
  wallDay,
  WALL_FEATURED_DAYS,
  WALL_FEATURED_MAX,
  WALL_PER_ARTIST_MAX,
  WALL_RECENT_MAX,
} from './selection';

/**
 * GET /home (ARCHITECTURE.md §8.7). Everything on it is public and the same for every
 * viewer, so there is no permission check beyond what each part already filters:
 * public works of public portfolios, and posts `post.view` lets anyone read.
 */

export const NEW_ARTIST_DAYS = 14;
export const NEW_ARTISTS_MAX = 8;
export const HOME_CACHE_TTL_MS = 60_000;

/**
 * Candidate pools: deep enough that the 2-per-artist rule still leaves a full wall when
 * a few artists published a lot.
 */
const FEATURED_POOL = WALL_FEATURED_MAX * WALL_PER_ARTIST_MAX * 4;
const RECENT_POOL = WALL_RECENT_MAX * WALL_PER_ARTIST_MAX * 4;

export async function buildHome(db: Db, storage: Storage, now: Date): Promise<Home> {
  const day = wallDay(now);
  // One after another: inside a transaction (tests, a future caller) a connection runs
  // one query at a time, and the result is cached for a minute anyway.
  const featured = await listFeaturedWorks(db, {
    now,
    days: WALL_FEATURED_DAYS,
    limit: FEATURED_POOL,
  });
  const recent = await listRecentWorks(db, { limit: RECENT_POOL });
  const newArtistWorks = await listNewArtists(db, {
    now,
    days: NEW_ARTIST_DAYS,
    limit: NEW_ARTISTS_MAX,
    perArtist: WALL_PER_ARTIST_MAX,
  });
  const front = await getMagazineFront(db, now);
  const openCompetitions = await listOpenCompetitions(db, HOME_OPEN_COMPETITIONS, now);

  const candidate = (work: PublicWork) => ({
    ...work,
    id: work.artwork.id,
    ownerId: work.artwork.ownerId,
  });
  const wall = await toSummaries(
    db,
    storage,
    selectWall(featured.map(candidate), recent.map(candidate), { seed: day }),
  );

  const newArtists: NewArtist[] = [];
  for (const works of newArtistWorks) {
    const [first] = works;
    if (!first) continue;
    const summaries = await toSummaries(db, storage, works);
    if (summaries.length === 0) continue;
    newArtists.push({ ...first.artist, title: first.artistTitle, artworks: summaries });
  }

  return {
    wall: {
      artworks: wall,
      artworkCount: wall.length,
      artistCount: new Set(wall.map((work) => work.artist.username)).size,
      day,
    },
    headline: front.headline,
    magazine: front.magazine,
    clubPosts: front.clubPosts,
    openCompetitions,
    newArtists,
  };
}

/**
 * Holds the last home page for HOME_CACHE_TTL_MS (one API process, one entry). A new
 * day starts a new wall at once, whatever the age. Concurrent misses share one build.
 * Events that should refresh it sooner arrive in ROADMAP 5.7 (`invalidate`).
 */
export function createHomeCache(
  build: (now: Date) => Promise<Home>,
  options: { ttlMs?: number; clock?: () => Date } = {},
) {
  const ttlMs = options.ttlMs ?? HOME_CACHE_TTL_MS;
  const clock = options.clock ?? (() => new Date());
  let entry: { at: number; day: string; value: Promise<Home> } | null = null;

  return {
    get(): Promise<Home> {
      const now = clock();
      const day = wallDay(now);
      if (entry && entry.day === day && now.getTime() - entry.at < ttlMs) return entry.value;
      const value = build(now);
      const current = { at: now.getTime(), day, value };
      entry = current;
      // A failed build is not kept: the next request tries again.
      value.catch(() => {
        if (entry === current) entry = null;
      });
      return value;
    },
    invalidate(): void {
      entry = null;
    },
  };
}

export type HomeCache = ReturnType<typeof createHomeCache>;
