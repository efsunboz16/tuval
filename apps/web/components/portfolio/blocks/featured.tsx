import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { ArtworkImage } from '@/components/art/artwork-image';
import { WallLabel } from '@/components/art/wall-label';
import { getArtworkText } from '@/lib/artwork-text';

import type { BlockProps, PortfolioContext } from './types';

/** One work, large, with its label. Shows nothing if the work is not on the wall any more. */
export async function FeaturedBlock({
  props,
  context,
}: {
  props: BlockProps<'Featured'>;
  context: PortfolioContext;
}) {
  const artwork = context.artworks.find((item) => item.id === props.artworkId);
  if (!artwork) return null;
  const t = await getTranslations('portfolio');
  const text = await getArtworkText();
  const label = context.settings.label === 'none' ? null : context.settings.label;

  return (
    <section
      data-block="Featured"
      aria-labelledby={`${props.id}-title`}
      className="mx-auto grid w-full max-w-page items-end gap-6 px-(--page-margin) py-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-12"
    >
      <h2 id={`${props.id}-title`} className="sr-only">
        {t('featured')}
      </h2>
      <Link href={context.hrefFor(artwork)} className="flex w-full justify-center">
        <ArtworkImage
          image={artwork.image}
          alt={text.alt(artwork)}
          sizes="(min-width: 1024px) 60vw, 100vw"
          // At most 80 % of the screen high, at its own proportions.
          style={{ width: `min(100%, ${(80 * artwork.image.aspectRatio).toFixed(2)}vh)` }}
        />
      </Link>
      {label ? <WallLabel artwork={artwork} variant={label} /> : null}
    </section>
  );
}
