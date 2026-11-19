import type { ArtworkSummary } from '@tuval/shared';

import { GridHang } from '@/components/art/grid-hang';
import { SalonWall } from '@/components/art/salon-wall';
import type { ExploreView } from '@/lib/explore';
import { artworkPath } from '@/lib/paths';

interface ExploreWorksProps {
  artworks: ArtworkSummary[];
  view: ExploreView;
  /** The first page: its first works are the page's largest paint (DESIGN.md §9). */
  first?: boolean;
}

const PRIORITY_COUNT = 6;
const hrefFor = (artwork: ArtworkSummary) => artworkPath(artwork.artist.username, artwork.slug);

/**
 * One page of the gallery in the chosen hanging (DESIGN.md §5.2). Each page hangs as its
 * own block of salon rows or grid cells; pages are stacked with the hanging's own gap.
 * Only the first page morphs into the detail page: a later page may repeat a work when
 * the order shifts between loads (likes), and a transition name must be unique.
 */
export function ExploreWorks({ artworks, view, first = false }: ExploreWorksProps) {
  const priorityCount = first ? PRIORITY_COUNT : 0;
  return view === 'izgara' ? (
    <GridHang
      artworks={artworks}
      hrefFor={hrefFor}
      priorityCount={priorityCount}
      sharedTransition={first}
    />
  ) : (
    <SalonWall
      artworks={artworks}
      hrefFor={hrefFor}
      priorityCount={priorityCount}
      sharedTransition={first}
    />
  );
}
