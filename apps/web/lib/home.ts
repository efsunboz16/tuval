import { CACHE_TAG, type Home } from '@tuval/shared';

import { api } from '@/lib/api';

/** Cache tag of the home page's data; events that change it expire this (ROADMAP 5.7). */
export const HOME_TAG = CACHE_TAG.home;

/** Kept a minute, as the API keeps it. */
const HOME_REVALIDATE_SECONDS = 60;

/**
 * GET /home (ROADMAP 5.2), the same for every visitor, so no cookie is sent and the
 * response is shared through the Next.js data cache under HOME_TAG. The page asks for
 * it at request time only (`connection()`), so the build never needs the API.
 */
export async function loadHome(): Promise<Home> {
  const res = await api.home.$get(undefined, {
    init: { next: { revalidate: HOME_REVALIDATE_SECONDS, tags: [HOME_TAG] } },
  });
  if (!res.ok) throw new Error(`GET /home failed with ${res.status}`);
  // A response cached before open competitions existed (ROADMAP 6.7) lacks the field for
  // up to a minute after a deploy; the page shows the section once the cache renews.
  const home: Omit<Home, 'openCompetitions'> & Partial<Pick<Home, 'openCompetitions'>> =
    await res.json();
  return { ...home, openCompetitions: home.openCompetitions ?? [] };
}
