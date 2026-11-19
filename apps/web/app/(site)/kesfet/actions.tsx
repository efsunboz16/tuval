'use server';

import { getTranslations } from 'next-intl/server';

import { ExploreWorks } from '@/components/explore/explore-works';
import type { MorePage } from '@/components/load-more';
import { parseExploreParams } from '@/lib/explore';
import { loadGallery } from '@/lib/gallery';

/**
 * The next page of Keşfet, hung on the server like the first (the salon's rows are
 * worked out there). Public and read-only: the query is read like the page's own URL,
 * so anything it does not know falls back to the default, and the cursor is the API's
 * opaque value, which it validates itself.
 */
export async function loadMoreWorks(query: unknown, cursor: unknown): Promise<MorePage> {
  // Anyone can call a server function with anything: check what arrived.
  if (typeof query !== 'string' || typeof cursor !== 'string' || cursor === '') {
    return { node: null, nextCursor: null, announcement: '' };
  }
  const filters = parseExploreParams(Object.fromEntries(new URLSearchParams(query.slice(0, 512))));
  const page = await loadGallery(filters, cursor.slice(0, 512));
  const t = await getTranslations('explore');
  return {
    node: <ExploreWorks artworks={page.items} view={filters.view} />,
    nextCursor: page.nextCursor,
    announcement: t('loaded', { count: page.items.length }),
  };
}
