import { splitPostHtml, type ArtworkSummary } from '@tuval/shared';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { ArtworkImage } from '@/components/art/artwork-image';
import { WallLabel } from '@/components/art/wall-label';
import { getArtworkText } from '@/lib/artwork-text';
import { artworkPath } from '@/lib/paths';

interface PostBodyProps {
  /** Sanitised on the server when the post is saved (ROADMAP 6.5); safe to insert. */
  contentHtml: string;
  /** The embedded works that are in the public gallery now (GET /posts/:slug). */
  artworks: ArtworkSummary[];
}

/**
 * A post's text (DESIGN.md §5.3): Newsreader at reading size, 60–72 characters a line,
 * with each embedded work in its place, whole and with its wall label (§4), a little
 * wider than the text. A placeholder whose work is no longer public is left out.
 */
export function PostBody({ contentHtml, artworks }: PostBodyProps) {
  const byId = new Map(artworks.map((artwork) => [artwork.id, artwork]));
  const parts = splitPostHtml(contentHtml);

  return (
    <div className="grid gap-10">
      {parts.map((part, index) => {
        if (part.kind === 'html') {
          return (
            <div
              key={index}
              data-slot="post-body"
              className="post-body mx-auto w-full max-w-[42rem]"
              dangerouslySetInnerHTML={{ __html: part.html }}
            />
          );
        }
        const artwork = byId.get(part.id);
        return artwork ? <ArtworkEmbed key={index} artwork={artwork} /> : null;
      })}
    </div>
  );
}

async function ArtworkEmbed({ artwork }: { artwork: ArtworkSummary }) {
  const text = await getArtworkText();
  const t = await getTranslations('postPage');
  const href = artworkPath(artwork.artist.username, artwork.slug);
  const { aspectRatio } = artwork.image;

  return (
    <figure data-slot="post-artwork" className="mx-auto grid w-full max-w-[56rem] gap-4">
      <Link href={href} className="block">
        <ArtworkImage
          image={artwork.image}
          alt={text.alt(artwork)}
          sizes="(min-width: 56rem) 56rem, 100vw"
          className="mx-auto"
          // As large as fits: the column's width, or 75 % of the screen's height.
          style={{ width: `min(100%, ${(75 * aspectRatio).toFixed(2)}vh)` }}
        />
      </Link>
      <figcaption className="mx-auto grid w-full max-w-[42rem] gap-2">
        <WallLabel artwork={artwork} variant="kunye" linkArtist />
        <Link href={href} className="type-label underline underline-offset-4">
          {t('openWork')}
        </Link>
      </figcaption>
    </figure>
  );
}
