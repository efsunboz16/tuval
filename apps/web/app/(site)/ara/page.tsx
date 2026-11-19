import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { LoadMore } from '@/components/load-more';
import { SearchForm } from '@/components/search/search-form';
import { SearchResults } from '@/components/search/search-results';
import { EmptyState } from '@/components/ui/empty-state';
import { LinkTabs } from '@/components/ui/link-tabs';
import { CONTINUE_PARAM } from '@/lib/paths';
import {
  loadSearchPage,
  loadSearchSummary,
  parseSearchParams,
  SEARCH_PATH,
  SEARCH_TABS,
  searchHref,
  searchTypeOf,
  shownTab,
} from '@/lib/search';

import { loadMoreResults } from './actions';

export async function generateMetadata({ searchParams }: PageProps<'/ara'>): Promise<Metadata> {
  const { text } = parseSearchParams(await searchParams);
  const t = await getTranslations('search');
  return {
    title: text ? `${text} · ${t('title')}` : t('title'),
    description: t('metaDescription'),
    alternates: { canonical: SEARCH_PATH },
    // Result pages are endless and thin: kept out of search engines.
    robots: { index: false, follow: true },
  };
}

/**
 * Search (ROADMAP 5.6) on paper: the field, then tabs with counts (artists, works,
 * clubs) and one page of the chosen kind, more loading as the end comes near. Without a
 * query, only the field. Quick search in the header leads here for all results.
 */
export default async function SearchPage({ searchParams }: PageProps<'/ara'>) {
  const params = await searchParams;
  const { text, searchable, tab } = parseSearchParams(params);
  const t = await getTranslations('search');

  const summary = searchable ? await loadSearchSummary(text) : null;
  const current = summary ? shownTab(tab, summary) : null;
  const continueFrom = typeof params[CONTINUE_PARAM] === 'string' ? params[CONTINUE_PARAM] : null;
  const result = current ? await loadSearchPage(current, text, continueFrom) : null;
  const total = summary ? summary.artists.total + summary.artworks.total + summary.clubs.total : 0;

  return (
    <div className="mx-auto grid w-full max-w-page grid-cols-[minmax(0,1fr)] gap-10 px-(--page-margin) py-10 lg:py-14">
      <header className="grid gap-6">
        <h1 className="type-h1">{t('title')}</h1>
        <SearchForm text={text} tab={tab} />
        {text && !searchable ? (
          <p className="type-body text-muted-foreground">{t('tooShort')}</p>
        ) : null}
        {!text ? <p className="type-body text-muted-foreground">{t('intro')}</p> : null}
      </header>

      {summary && current && result ? (
        total === 0 ? (
          <EmptyState>{t('none', { q: text })}</EmptyState>
        ) : (
          <section
            aria-label={t(`tabs.${current}`)}
            className="grid grid-cols-[minmax(0,1fr)] gap-8"
          >
            <LinkTabs
              label={t('tabs.label')}
              items={SEARCH_TABS.map((item) => ({
                href: searchHref(text, item),
                label: t('tab', {
                  label: t(`tabs.${item}`),
                  count: summary[searchTypeOf(item)].total,
                }),
                current: item === current,
              }))}
            />
            {result.page.items.length === 0 ? (
              <EmptyState>
                {result.type === 'clubs' ? t('clubsSoon') : t('noneOfType', { q: text })}
              </EmptyState>
            ) : (
              <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
                <SearchResults result={result} />
                <LoadMore
                  key={`${text}:${current}`}
                  load={loadMoreResults}
                  text={{ more: t('more'), loading: t('loading'), failed: t('loadFailed') }}
                  path={SEARCH_PATH}
                  query={searchHref(text, current).slice(SEARCH_PATH.length + 1)}
                  cursor={result.page.nextCursor}
                />
              </div>
            )}
          </section>
        )
      ) : null}
    </div>
  );
}
