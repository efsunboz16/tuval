import type { ArtworkSummary } from '@tuval/shared';
import type { Href } from 'expo-router';

/** An artwork's page, as on the web: /@username/slug. */
export function artworkHref(artwork: Pick<ArtworkSummary, 'slug' | 'artist'>): Href {
  return {
    pathname: '/u/[username]/[slug]',
    params: { username: artwork.artist.username, slug: artwork.slug },
  };
}

export function portfolioHref(username: string): Href {
  return { pathname: '/u/[username]', params: { username } };
}
