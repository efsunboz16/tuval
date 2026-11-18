import {
  SALON_GAP,
  SALON_STEPS,
  physicalScale,
  salonRows,
  type ArtworkSummary,
  type SalonStep,
} from '@tuval/shared';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';

import { artworkTransitionName, SharedElement } from '@/components/shell/shared-element';
import { getArtworkText } from '@/lib/artwork-text';
import { cn } from '@/lib/utils';

import { ArtworkImage } from './artwork-image';

interface SalonWallProps {
  artworks: ArtworkSummary[];
  /** Where each work links to (its detail page); omitted, works are not links. */
  hrefFor?: (artwork: ArtworkSummary) => string;
  /**
   * Wraps each picture instead of a link, e.g. in a button that opens its label (the
   * home wall). Takes precedence over `hrefFor`.
   */
  renderItem?: (artwork: ArtworkSummary, picture: ReactNode) => ReactNode;
  /** How many works at the start load with high priority (LCP). */
  priorityCount?: number;
  /**
   * Each work morphs into its detail page's image (DESIGN.md §7.2-2). Only where a work
   * appears once on the page, since a transition name must be unique.
   */
  sharedTransition?: boolean;
  className?: string;
}

/** Fraction of the wall → `cqi` (1cqi = 1 % of the wall width). Floored so a row never overflows. */
const cqi = (fraction: number) => `${Math.floor(fraction * 100 * 1000) / 1000}cqi`;

/**
 * Salon hanging (DESIGN.md §5.2): dense rows of works at their real proportions,
 * larger works hung larger, each centred in its row, ~1.5 % apart. The rows are
 * worked out once on the server for three wall widths (shared `salonRows`) and
 * written as widths relative to the wall (container query units), so the wall
 * needs no script, never shifts while loading, and breaks its rows the same way
 * at every size within a step. Each work's width per step is a CSS variable;
 * container queries pick the step from the wall's own width.
 */
export async function SalonWall({
  artworks,
  hrefFor,
  renderItem,
  sharedTransition = false,
  priorityCount = 0,
  className,
}: SalonWallProps) {
  const text = await getArtworkText();
  const shared = (node: ReactNode, id: string) =>
    sharedTransition ? (
      <SharedElement name={artworkTransitionName(id)}>{node}</SharedElement>
    ) : (
      node
    );
  const items = artworks.map((artwork) => ({
    aspectRatio: artwork.image.aspectRatio,
    scale: physicalScale(artwork.heightCm),
  }));

  // widths[step][index] as a fraction of the wall width.
  const widths = Object.fromEntries(
    SALON_STEPS.map((step) => {
      const perItem: number[] = [];
      for (const row of salonRows(items, {
        targetRowHeight: step.targetRowHeight,
        gap: SALON_GAP,
      })) {
        row.items.forEach((index, i) => (perItem[index] = row.widths[i] ?? 0));
      }
      return [step.name, perItem];
    }),
  ) as Record<SalonStep, number[]>;

  return (
    <div data-slot="salon-wall" className={cn('@container', className)}>
      <ul className="flex flex-wrap items-center gap-[1.5cqi]">
        {artworks.map((artwork, index) => {
          const w = (step: SalonStep) => widths[step][index] ?? 0;
          // The wall is about as wide as the viewport, so its share of the wall is a fair `sizes`.
          const sizes = `(min-width: 64rem) ${Math.ceil(w('lg') * 100)}vw, (min-width: 40rem) ${Math.ceil(w('md') * 100)}vw, ${Math.ceil(w('sm') * 100)}vw`;
          const picture = (
            <ArtworkImage
              image={artwork.image}
              alt={text.alt(artwork)}
              sizes={sizes}
              priority={index < priorityCount}
            />
          );
          return (
            <li
              key={artwork.id}
              data-slot="salon-item"
              className="w-(--w-sm) shrink-0 @min-[40rem]:w-(--w-md) @min-[64rem]:w-(--w-lg)"
              style={
                {
                  // Hanging order, for the home wall's left-to-right arrival (globals.css).
                  '--salon-index': index,
                  '--w-sm': cqi(w('sm')),
                  '--w-md': cqi(w('md')),
                  '--w-lg': cqi(w('lg')),
                } as CSSProperties
              }
            >
              {renderItem ? (
                renderItem(artwork, picture)
              ) : hrefFor ? (
                <Link href={hrefFor(artwork)} className="block">
                  {shared(picture, artwork.id)}
                </Link>
              ) : (
                shared(picture, artwork.id)
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
