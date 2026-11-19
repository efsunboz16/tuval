'use server';

import { getTranslations } from 'next-intl/server';

import type { MorePage } from '@/components/load-more';
import { PostFeed } from '@/components/magazine/post-feed';
import { loadPosts, parseMagazineType } from '@/lib/magazine';

/**
 * The next page of the magazine. Public and read-only: the query is read like the page's
 * own URL, and the cursor is the API's opaque value, which it validates itself.
 */
export async function loadMorePosts(query: unknown, cursor: unknown): Promise<MorePage> {
  // Anyone can call a server function with anything: check what arrived.
  if (typeof query !== 'string' || typeof cursor !== 'string' || cursor === '') {
    return { node: null, nextCursor: null, announcement: '' };
  }
  const type = parseMagazineType(Object.fromEntries(new URLSearchParams(query.slice(0, 512))));
  const page = await loadPosts(type, cursor.slice(0, 512));
  const t = await getTranslations('magazine');
  return {
    node: <PostFeed posts={page.items} />,
    nextCursor: page.nextCursor,
    announcement: t('loaded', { count: page.items.length }),
  };
}
