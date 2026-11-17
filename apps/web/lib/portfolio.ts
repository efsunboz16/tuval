import type { ArtworkSummary, PublicProfile } from '@tuval/shared';
import { cache } from 'react';

import { api } from '@/lib/api';
import { requestCookieHeader } from '@/lib/session';

/**
 * Portfolio data for /@username (ROADMAP 4.6), fetched on the server. The cookie is
 * forwarded so owners can see their own unpublished portfolio. Both loaders are
 * per-request cached: metadata and the page share one fetch.
 */

/** The most works a portfolio page hangs (v1: no infinite scroll). */
export const PORTFOLIO_MAX_ARTWORKS = 200;
const PAGE_SIZE = 48;

export const loadProfile = cache(async (username: string): Promise<PublicProfile | null> => {
  const res = await api.profiles[':username'].$get(
    { param: { username } },
    { headers: { cookie: await requestCookieHeader() } },
  );
  // Read the status as a plain number: the typed client only knows the documented ones.
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 404) return null;
  throw new Error(`GET /profiles/:username failed with ${status}`);
});

export const loadPortfolioArtworks = cache(async (username: string): Promise<ArtworkSummary[]> => {
  const cookie = await requestCookieHeader();
  const artworks: ArtworkSummary[] = [];
  let cursor: string | undefined;
  do {
    const res = await api.profiles[':username'].artworks.$get(
      {
        param: { username },
        query: { limit: String(PAGE_SIZE), ...(cursor ? { cursor } : {}) },
      },
      { headers: { cookie } },
    );
    const status: number = res.status;
    if (status === 404) return [];
    if (res.status !== 200)
      throw new Error(`GET /profiles/:username/artworks failed with ${status}`);
    const page = await res.json();
    artworks.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && artworks.length < PORTFOLIO_MAX_ARTWORKS);
  return artworks.slice(0, PORTFOLIO_MAX_ARTWORKS);
});
