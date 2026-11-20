import type { ArtworkSummary, LabelStyle } from '@tuval/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { artworkTransitionName, SharedElement } from '@/components/shell/shared-element';
import { getArtworkText } from '@/lib/artwork-text';
import { cn } from '@/lib/utils';

import { ArtworkImage } from './artwork-image';
import { WallLabel } from './wall-label';

interface GridHangProps {
  artworks: ArtworkSummary[];
  label?: LabelStyle;
  hrefFor?: (artwork: ArtworkSummary) => string;
  priorityCount?: number;
  /**
   * Each work morphs into its detail page's image (DESIGN.md §7.2-2). Only where a work
   * appears once on the page, since a transition name must be unique.
   */
  sharedTransition?: boolean;
  /** Controls under a work's label (a club gallery's "take out"). */
  actions?: (artwork: ArtworkSummary) => ReactNode;
  className?: string;
}

/**
 * Grid hanging (DESIGN.md §5.2): equal square cells, each work whole inside its
 * passe-partout. The archive and catalogue view: competition entries, panel
 * lists. 2 columns on phones, 3 from 640px, 4 from 1024px.
 */
export async function GridHang({
  artworks,
  label = 'minimal',
  hrefFor,
  sharedTransition = false,
  priorityCount = 0,
  actions,
  className,
}: GridHangProps) {
  const text = await getArtworkText();
  const shared = (node: ReactNode, id: string) =>
    sharedTransition ? (
      <SharedElement name={artworkTransitionName(id)}>{node}</SharedElement>
    ) : (
      node
    );

  return (
    <ul
      data-slot="grid-hang"
      className={cn('grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6 lg:grid-cols-4', className)}
    >
      {artworks.map((artwork, index) => {
        const { aspectRatio } = artwork.image;
        const picture = (
          // Passe-partout: titanyum mat (DESIGN.md §2.1), night mat in the dark theme. A
          // light edge sets it off from paper; on walls the wall does that.
          <div className="grid aspect-square place-items-center border border-border bg-titanyum p-[10%] on-wall:border-transparent dark:bg-gece-paspartu">
            <ArtworkImage
              image={artwork.image}
              alt={text.alt(artwork)}
              sizes="(min-width: 1024px) 20vw, (min-width: 640px) 28vw, 42vw"
              priority={index < priorityCount}
              // Whole inside the square: landscape works fill the width, portrait ones the height.
              className={aspectRatio >= 1 ? 'w-full' : 'h-full'}
            />
          </div>
        );
        return (
          <li key={artwork.id} className="grid content-start gap-3">
            {hrefFor ? (
              <Link href={hrefFor(artwork)} className="block">
                {shared(picture, artwork.id)}
              </Link>
            ) : (
              shared(picture, artwork.id)
            )}
            <WallLabel artwork={artwork} variant={label} />
            {actions?.(artwork)}
          </li>
        );
      })}
    </ul>
  );
}
