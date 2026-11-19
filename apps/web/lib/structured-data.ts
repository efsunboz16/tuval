import {
  BRAND,
  type ArtworkDetail,
  type ArtworkSummary,
  type PostDetail,
  type PublicProfile,
} from '@tuval/shared';

import type { ArtworkText } from '@/lib/artwork-text';
import { artworkPath, portfolioPath, postPath } from '@/lib/paths';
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

/** schema.org data for one artwork's page: the `VisualArtwork` and the `Person` who made it. */
export function artworkJsonLd(artwork: ArtworkDetail, text: ArtworkText) {
  const { username } = artwork.artist;
  const largest = artwork.image.variants.at(-1);
  return {
    '@context': 'https://schema.org',
    '@type': 'VisualArtwork',
    name: artwork.title,
    url: absoluteUrl(artworkPath(username, artwork.slug)),
    artMedium: text.technique(artwork),
    ...(largest ? { image: largest.url } : {}),
    ...(artwork.description ? { description: artwork.description } : {}),
    ...(artwork.tags.length > 0 ? { keywords: artwork.tags.join(', ') } : {}),
    ...(artwork.year == null ? {} : { dateCreated: String(artwork.year) }),
    ...(artwork.heightCm == null ? {} : { height: `${artwork.heightCm} cm` }),
    ...(artwork.widthCm == null ? {} : { width: `${artwork.widthCm} cm` }),
    ...(artwork.depthCm == null ? {} : { depth: `${artwork.depthCm} cm` }),
    creator: {
      '@type': 'Person',
      '@id': `${absoluteUrl(portfolioPath(username))}#person`,
      name: text.artistName(artwork),
      url: absoluteUrl(portfolioPath(username)),
    },
  };
}

/** schema.org data for a magazine post: an `Article` by its club or the platform. */
export function postJsonLd(post: PostDetail) {
  const author = post.club
    ? { '@type': 'Organization', name: post.club.name }
    : post.author
      ? {
          '@type': 'Person',
          name: `${post.author.firstName} ${post.author.lastName}`.trim(),
          url: absoluteUrl(portfolioPath(post.author.username)),
        }
      : { '@type': 'Organization', name: BRAND.name };
  return {
    '@context': 'https://schema.org',
    '@type': post.type === 'news' ? 'NewsArticle' : 'Article',
    headline: post.title,
    url: absoluteUrl(postPath(post.slug)),
    datePublished: post.publishedAt,
    author,
    publisher: { '@type': 'Organization', name: BRAND.name },
    ...(post.excerpt ? { description: post.excerpt } : {}),
    ...(post.coverUrl ? { image: post.coverUrl } : {}),
  };
}
