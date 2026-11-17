import type { ArtworkDetail } from '@tuval/shared';
import { cache } from 'react';

import { api } from '@/lib/api';
import { requestCookieHeader } from '@/lib/session';

/**
 * An artwork's detail page data by its address (/@username/slug), fetched on the server
 * with the visitor's cookie: owners see their own private works, others get null (404).
 */
export const loadArtwork = cache(
  async (username: string, slug: string): Promise<ArtworkDetail | null> => {
    const res = await api.profiles[':username'].artworks[':slug'].$get(
      { param: { username, slug } },
      { headers: { cookie: await requestCookieHeader() } },
    );
    const status: number = res.status;
    if (res.status === 200) return res.json();
    if (status === 404) return null;
    throw new Error(`GET /profiles/:username/artworks/:slug failed with ${status}`);
  },
);
