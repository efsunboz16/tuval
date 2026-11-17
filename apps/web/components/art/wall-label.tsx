import type { ArtworkSummary, LabelStyle } from '@tuval/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { getArtworkText } from '@/lib/artwork-text';
import { portfolioPath } from '@/lib/paths';
import { cn } from '@/lib/utils';

interface WallLabelProps {
  artwork: ArtworkSummary;
  /** `kunye` full label, `fis` inventory card, `minimal` title + artist, `none` nothing. */
  variant?: LabelStyle;
  /** Make the artist's name a link to their portfolio. */
  linkArtist?: boolean;
  /** Club and award badges under the label (full label and card only). */
  badges?: ReactNode;
  className?: string;
}

/**
 * The wall label (DESIGN.md §4): the museum tag beside a work. Artist name,
 * italic title with the year in roman, technique, dimensions (height × width).
 * Empty fields are left out, commas included. Colours follow the surface, so it
 * reads on paper and on every wall.
 */
export async function WallLabel({
  artwork,
  variant = 'kunye',
  linkArtist = false,
  badges,
  className,
}: WallLabelProps) {
  if (variant === 'none') return null;
  const text = await getArtworkText();
  const artist = text.artistName(artwork);
  const artistNode = linkArtist ? (
    <Link
      href={portfolioPath(artwork.artist.username)}
      className="underline-offset-4 hover:underline"
    >
      {artist}
    </Link>
  ) : (
    artist
  );
  const title = (
    <cite className="type-artwork-title text-foreground">
      {artwork.title}
      {artwork.year == null ? null : <span className="not-italic">, {artwork.year}</span>}
    </cite>
  );

  if (variant === 'minimal') {
    return (
      <div
        data-slot="wall-label"
        data-variant="minimal"
        className={cn('grid content-start', className)}
      >
        {title}
        <span className="type-label-info text-muted-foreground">{artistNode}</span>
      </div>
    );
  }

  const technique = text.technique(artwork);
  const dimensions = text.dimensions(artwork);

  if (variant === 'fis') {
    // Inventory card (Shelter Skin reference): ruled boxes, a mono field name in
    // each. Lines take the surface's text colour: cetvel on paper, readable on walls.
    const fields: { name: string; value: ReactNode }[] = [
      { name: text.t('label.artist'), value: <span className="type-label">{artistNode}</span> },
      { name: text.t('label.artwork'), value: title },
      {
        name: text.t('label.technique'),
        value: <span className="type-label-info">{technique}</span>,
      },
    ];
    if (dimensions) {
      fields.push({
        name: text.t('label.dimensions'),
        value: <span className="type-meta">{dimensions}</span>,
      });
    }
    return (
      <div
        data-slot="wall-label"
        data-variant="fis"
        className={cn('grid content-start gap-3', className)}
      >
        <dl className="grid content-start border border-foreground">
          {fields.map(({ name, value }) => (
            <div key={name} className="grid gap-0.5 border-foreground px-3 py-2 not-first:border-t">
              <dt className="type-meta text-muted-foreground">{name}</dt>
              <dd className="text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
        {badges ? <div className="flex flex-wrap gap-2">{badges}</div> : null}
      </div>
    );
  }

  return (
    <div
      data-slot="wall-label"
      data-variant="kunye"
      className={cn('grid content-start gap-0.5', className)}
    >
      <span className="type-label text-foreground">{artistNode}</span>
      {title}
      <span className="type-label-info text-muted-foreground">{technique}</span>
      {dimensions ? <span className="type-meta text-muted-foreground">{dimensions}</span> : null}
      {badges ? <div className="mt-2 flex flex-wrap gap-2">{badges}</div> : null}
    </div>
  );
}
