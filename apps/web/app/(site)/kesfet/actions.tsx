'use server';

import type { ReactNode } from 'react';

import { ExploreWorks } from '@/components/explore/explore-works';
import { parseExploreParams } from '@/lib/explore';
import { loadGallery } from '@/lib/gallery';

export interface MoreWorks {
  works: ReactNode;
  count: number;
  nextCursor: string | null;
}

/**
 * The next page of Keşfet, hung on the server like the first (the salon's rows are
 * worked out there). Public and read-only: the query is read like the page's own URL,
 * so anything it does not know falls back to the default, and the cursor is the API's
 * opaque value, which it validates itself.
 */
export async function loadMoreWorks(query: unknown, cursor: unknown): Promise<MoreWorks> {
  // Anyone can call a server function with anything: check what arrived.
  if (typeof query !== 'string' || typeof cursor !== 'string' || cursor === '') {
    return { works: null, count: 0, nextCursor: null };
  }
  const filters = parseExploreParams(Object.fromEntries(new URLSearchParams(query.slice(0, 512))));
  const page = await loadGallery(filters, cursor.slice(0, 512));
  return {
    works: <ExploreWorks artworks={page.items} view={filters.view} />,
    count: page.items.length,
    nextCursor: page.nextCursor,
  };
}
