import type { ArtworkSummary, PublicProfile } from '@tuval/shared';

import type { ArtworkText } from '@/lib/artwork-text';
import { artworkPath, portfolioPath } from '@/lib/paths';
import { absoluteUrl } from '@/lib/site';

/**
 * schema.org data for a portfolio (ROADMAP 4.6): the artist as a `Person`, each work as a
 * `VisualArtwork` they created. Only what the page itself shows; never for profiles that
 * ask not to be indexed (minors, drafts).
 */
export function portfolioJsonLd(
  profile: PublicProfile,
  artworks: ArtworkSummary[],
  text: ArtworkText,
) {
  const personId = `${absoluteUrl(portfolioPath(profile.username))}#person`;
  const person = {
    '@type': 'Person',
    '@id': personId,
    name: `${profile.firstName} ${profile.lastName}`.trim(),
    url: absoluteUrl(portfolioPath(profile.username)),
    ...(profile.title ? { jobTitle: profile.title } : {}),
    ...(profile.bio ? { description: profile.bio } : {}),
    ...(profile.avatarUrl ? { image: profile.avatarUrl } : {}),
    ...(profile.links.length > 0 ? { sameAs: profile.links.map((link) => link.url) } : {}),
  };

  const works = artworks.map((artwork) => {
    const largest = artwork.image.variants.at(-1);
    return {
      '@type': 'VisualArtwork',
      name: artwork.title,
      url: absoluteUrl(artworkPath(profile.username, artwork.slug)),
      creator: { '@id': personId },
      artMedium: text.technique(artwork),
      ...(largest ? { image: largest.url } : {}),
      ...(artwork.year == null ? {} : { dateCreated: String(artwork.year) }),
      ...(artwork.heightCm == null ? {} : { height: `${artwork.heightCm} cm` }),
      ...(artwork.widthCm == null ? {} : { width: `${artwork.widthCm} cm` }),
      ...(artwork.depthCm == null ? {} : { depth: `${artwork.depthCm} cm` }),
    };
  });

  return { '@context': 'https://schema.org', '@graph': [person, ...works] };
}

/** JSON for a <script> element: `<` escaped, so no value can close the tag early. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\u003c');
}
