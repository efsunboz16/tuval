import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { clubTabHref, type ClubTab } from '@/lib/clubs';

/** "Previous / next" between a club tab's pages, no endless scroll (DESIGN.md §5.3). */
export async function ClubTabPagination({
  slug,
  tab,
  page,
  pageCount,
}: {
  slug: string;
  tab: ClubTab;
  page: number;
  pageCount: number;
}) {
  if (pageCount <= 1) return null;
  const t = await getTranslations('clubs.page');
  return (
    <nav
      aria-label={t(tab === 'galeri' ? 'galleryPagination' : 'pagination')}
      className="flex items-center justify-between gap-4 py-6 type-label"
    >
      {page > 1 ? (
        <Link
          href={clubTabHref(slug, tab, page - 1)}
          rel="prev"
          scroll={false}
          className="underline underline-offset-4"
        >
          {t('previous')}
        </Link>
      ) : (
        <span />
      )}
      <span className="type-meta text-muted-foreground">
        {t('pageOf', { page, count: pageCount })}
      </span>
      {page < pageCount ? (
        <Link
          href={clubTabHref(slug, tab, page + 1)}
          rel="next"
          scroll={false}
          className="underline underline-offset-4"
        >
          {t('next')}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
