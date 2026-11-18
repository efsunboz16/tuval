import { physicalScale, type ArtworkSummary, type LabelStyle } from '@tuval/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';

import { artworkTransitionName, SharedElement } from '@/components/shell/shared-element';
import { getArtworkText } from '@/lib/artwork-text';
import { cn } from '@/lib/utils';

import { ArtworkImage } from './artwork-image';
import { LineHangMotion } from './line-hang-motion';
import { WallLabel } from './wall-label';

interface LineHangProps {
  artworks: ArtworkSummary[];
  /**
   * `straight`: works at their relative physical size, centres on one line.
   * `curved` (rotunda): all the same height on a gently concave wall.
   */
  variant?: 'straight' | 'curved';
  /**
   * Platform pages only (DESIGN.md §5.2, ARCHITECTURE.md §14): the section is
   * pinned and vertical scrolling moves the line sideways (GSAP). `curved` is
   * always pinned. Portfolios leave it off and get native sideways scrolling.
   */
  pinned?: boolean;
  label?: LabelStyle;
  /** The label's artist name links to their portfolio (where works of many artists hang). */
  linkArtist?: boolean;
  hrefFor?: (artwork: ArtworkSummary) => string;
  /**
   * Each work morphs into its detail page's image (DESIGN.md §7.2-2). Only where a work
   * appears once on the page, since a transition name must be unique.
   */
  sharedTransition?: boolean;
  className?: string;
}

/**
 * Line hanging (DESIGN.md §5.2, Göz hizası / Rotunda). Every picture sits in a
 * band of the same height and is centred in it, so all centres share one
 * horizontal line, the eye line. Labels hang under the band. Without motion
 * (phones, reduced motion, portfolios) it is a native sideways scroller with snap.
 */
export async function LineHang({
  artworks,
  variant = 'straight',
  pinned = false,
  label = 'minimal',
  linkArtist = false,
  hrefFor,
  sharedTransition = false,
  className,
}: LineHangProps) {
  const text = await getArtworkText();
  const shared = (node: ReactNode, id: string) =>
    sharedTransition ? (
      <SharedElement name={artworkTransitionName(id)}>{node}</SharedElement>
    ) : (
      node
    );
  const t = await getTranslations('art.lineHang');
  const curved = variant === 'curved';

  const line = (
    <ul
      data-slot="line-hang-track"
      tabIndex={0}
      aria-label={t('label', { count: artworks.length })}
      // The concave wall: perspective on the parent of the turning works.
      style={curved ? { perspective: '1400px' } : undefined}
      className={cn(
        'flex snap-x snap-mandatory gap-[clamp(24px,4vw,64px)] overflow-x-auto overscroll-x-contain px-(--page-margin) pb-4 [scrollbar-width:thin]',
        // While GSAP drives the line, it moves as a whole instead of scrolling.
        'data-[motion=on]:snap-none data-[motion=on]:overflow-visible',
      )}
    >
      {artworks.map((artwork) => {
        const scale = curved ? 1 : physicalScale(artwork.heightCm);
        const picture = (
          <ArtworkImage
            image={artwork.image}
            alt={text.alt(artwork)}
            // Height-led: the width this work takes at the band's tallest.
            sizes={`${Math.ceil(artwork.image.aspectRatio * scale * 560)}px`}
            style={{ height: `calc(var(--line-band) * ${scale})` }}
          />
        );
        return (
          <li
            key={artwork.id}
            data-slot="line-hang-item"
            className="flex shrink-0 snap-center flex-col gap-4"
            // As wide as the work, with room for a short label under a narrow one.
            style={{
              width: `max(9rem, calc(var(--line-band) * ${scale * artwork.image.aspectRatio}))`,
            }}
          >
            <div className="flex h-(--line-band) items-center">
              {hrefFor ? (
                <Link href={hrefFor(artwork)} className="block">
                  {shared(picture, artwork.id)}
                </Link>
              ) : (
                shared(picture, artwork.id)
              )}
            </div>
            {label === 'none' ? null : (
              <WallLabel artwork={artwork} variant={label} linkArtist={linkArtist} />
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <section
      data-slot="line-hang"
      data-variant={variant}
      // min-w-0: in a grid or flex parent the long line must scroll, not widen the page.
      className={cn('min-w-0 [--line-band:clamp(220px,46vh,520px)]', className)}
    >
      {pinned || curved ? <LineHangMotion curved={curved}>{line}</LineHangMotion> : line}
    </section>
  );
}
