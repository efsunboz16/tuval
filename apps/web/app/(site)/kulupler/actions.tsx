'use server';

import { getTranslations } from 'next-intl/server';

import { ClubList } from '@/components/clubs/club-list';
import type { MorePage } from '@/components/load-more';
import { loadDirectory, parseDirectoryParams } from '@/lib/clubs';

/**
 * The next page of the club directory. Public and read-only: the query is read like the
 * page's own URL, and the cursor is the API's opaque value, which it validates itself.
 */
export async function loadMoreClubs(query: unknown, cursor: unknown): Promise<MorePage> {
  // Anyone can call a server function with anything: check what arrived.
  if (typeof query !== 'string' || typeof cursor !== 'string' || cursor === '') {
    return { node: null, nextCursor: null, announcement: '' };
  }
  const filters = parseDirectoryParams(
    Object.fromEntries(new URLSearchParams(query.slice(0, 512))),
  );
  const page = await loadDirectory(filters, cursor.slice(0, 512));
  const t = await getTranslations('clubs');
  return {
    node: <ClubList clubs={page.items} />,
    nextCursor: page.nextCursor,
    announcement: t('loaded', { count: page.items.length }),
  };
}
