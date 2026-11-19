import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { ExploreFilters } from '@/components/explore/explore-filters';
import { ExploreWorks } from '@/components/explore/explore-works';
import { LoadMore } from '@/components/load-more';
import { WallSurface } from '@/components/shell/wall-surface';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import {
  DEFAULT_FILTERS,
  EXPLORE_PATH,
  exploreHref,
  isFiltered,
  parseExploreParams,
} from '@/lib/explore';
import { loadGallery } from '@/lib/gallery';
import { CONTINUE_PARAM } from '@/lib/paths';

import { loadMoreWorks } from './actions';

export async function generateMetadata({ searchParams }: PageProps<'/kesfet'>): Promise<Metadata> {
  const params = await searchParams;
  const filters = parseExploreParams(params);
  const t = await getTranslations('explore');
  const tArt = await getTranslations('art');
  const filter = filters.medium ? tArt(`medium.${filters.medium}`) : filters.tag;
  const description = filter ? t('metaDescriptionFiltered', { filter }) : t('metaDescription');
  // The hanging is a way of looking, not other content: one canonical address per filter.
  const canonical = exploreHref({ ...filters, view: DEFAULT_FILTERS.view });

  return {
    title: t('title'),
    description,
    alternates: { canonical },
    openGraph: { url: canonical, title: t('title'), description },
    // The plain links to later pages are for browsers without the script, not for search.
    ...(params[CONTINUE_PARAM] ? { robots: { index: false, follow: true } } : {}),
  };
}

/**
 * Keşfet (ROADMAP 5.4): the public gallery on the white-cube wall (gesso, DESIGN.md §2.3),
 * filtered by order, technique and tag from the URL, hung salon-style or in a grid, with
 * the next pages loading as the end comes near (`LoadMore`). No smooth scrolling and no
 * entrance animation here (DESIGN.md §7.2): works only morph into their detail page.
 */
export default async function ExplorePage({ searchParams }: PageProps<'/kesfet'>) {
  const params = await searchParams;
  const filters = parseExploreParams(params);
  const continueFrom = typeof params[CONTINUE_PARAM] === 'string' ? params[CONTINUE_PARAM] : null;
  const page = await loadGallery(filters, continueFrom);
  const t = await getTranslations('explore');

  // What the next pages are asked with: the filters, never the cursor.
  const query = exploreHref(filters).slice(EXPLORE_PATH.length + 1);
  const filtered = isFiltered(filters);
  // Pages stack with the hanging's own gap, so the wall reads as one.
  const stack =
    filters.view === 'salon'
      ? '@container flex flex-col gap-[1.5cqi]'
      : 'flex flex-col gap-4 sm:gap-6';

  return (
    <WallSurface wall="gesso">
      <div className="mx-auto grid w-full max-w-page gap-10 px-(--page-margin) py-10 lg:gap-12 lg:py-14">
        <header className="grid gap-4">
          <h1 className="type-h1">{t('title')}</h1>
          <p className="type-prose max-w-[60ch] text-muted-foreground">{t('intro')}</p>
        </header>

        <ExploreFilters filters={filters} />

        <section aria-label={t('works')}>
          {page.items.length === 0 ? (
            <EmptyState
              action={
                filtered ? (
                  <Button asChild variant="outline">
                    <Link href={exploreHref({ ...DEFAULT_FILTERS, view: filters.view })}>
                      {t('clear')}
                    </Link>
                  </Button>
                ) : undefined
              }
            >
              {filtered ? t('empty') : t('emptyGallery')}
            </EmptyState>
          ) : (
            <div className={stack}>
              <ExploreWorks artworks={page.items} view={filters.view} first />
              {/* A new set of filters starts a new list. */}
              <LoadMore
                key={query}
                load={loadMoreWorks}
                text={{ more: t('more'), loading: t('loading'), failed: t('loadFailed') }}
                path={EXPLORE_PATH}
                query={query}
                cursor={page.nextCursor}
              />
            </div>
          )}
        </section>
      </div>
    </WallSurface>
  );
}
