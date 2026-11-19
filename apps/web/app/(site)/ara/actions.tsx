'use server';

import { getTranslations } from 'next-intl/server';

import type { MorePage } from '@/components/load-more';
import { SearchResults } from '@/components/search/search-results';
import { loadSearchPage, parseSearchParams } from '@/lib/search';

/**
 * The next page of search results. Public and read-only: the query is read like the
 * page's own URL, and the cursor is the API's opaque value, which it validates itself.
 */
export async function loadMoreResults(query: unknown, cursor: unknown): Promise<MorePage> {
  // Anyone can call a server function with anything: check what arrived.
  if (typeof query !== 'string' || typeof cursor !== 'string' || cursor === '') {
    return { node: null, nextCursor: null, announcement: '' };
  }
  const params = parseSearchParams(Object.fromEntries(new URLSearchParams(query.slice(0, 512))));
  if (!params.searchable || !params.tab) return { node: null, nextCursor: null, announcement: '' };
  const result = await loadSearchPage(params.tab, params.text, cursor.slice(0, 512));
  const t = await getTranslations('search');
  return {
    node: <SearchResults result={result} />,
    nextCursor: result.page.nextCursor,
    announcement: t('loaded', { count: result.page.items.length }),
  };
}
