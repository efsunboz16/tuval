import { CLUB_CITY_MAX, SCHOOL_TYPES, SEARCH_QUERY_MAX } from '@tuval/shared';
import { PlusIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { ClubList } from '@/components/clubs/club-list';
import { LoadMore } from '@/components/load-more';
import { SectionRule } from '@/components/shell/section-rule';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { fieldClassName, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { clubPath, CLUBS_PATH, NEW_CLUB_PATH } from '@/lib/club-paths';
import { directoryQuery, loadDirectory, parseDirectoryParams } from '@/lib/clubs';
import { CONTINUE_PARAM } from '@/lib/paths';
import { getSession } from '@/lib/session';
import { cn } from '@/lib/utils';

import { loadMoreClubs } from './actions';

export async function generateMetadata({
  searchParams,
}: PageProps<'/kulupler'>): Promise<Metadata> {
  const params = await searchParams;
  const t = await getTranslations('clubs');
  const filtered = Boolean(params.q || params.sehir || params.tur || params[CONTINUE_PARAM]);
  return {
    title: t('title'),
    description: t('metaDescription'),
    alternates: { canonical: CLUBS_PATH },
    openGraph: { url: CLUBS_PATH, title: t('title'), description: t('metaDescription') },
    // Filtered and later pages are for people, not for search engines.
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  };
}

/**
 * The club directory (ROADMAP 6.2) on paper: the poster title, signed in one's own clubs
 * first (as in the app), the filters as a plain GET form (so they work before and without
 * the script), then the clubs in a ruled grid, more loading as the end comes near. Active,
 * public clubs only (the API decides).
 */
export default async function ClubsPage({ searchParams }: PageProps<'/kulupler'>) {
  const params = await searchParams;
  const filters = parseDirectoryParams(params);
  const continueFrom = typeof params[CONTINUE_PARAM] === 'string' ? params[CONTINUE_PARAM] : null;
  const [page, session] = await Promise.all([loadDirectory(filters, continueFrom), getSession()]);
  const t = await getTranslations('clubs');
  const query = directoryQuery(filters);
  const filtered = query !== '';

  return (
    <div className="mx-auto grid w-full max-w-page grid-cols-[minmax(0,1fr)] gap-10 px-(--page-margin) py-10 lg:gap-14 lg:py-14">
      <header className="grid gap-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <h1 className="type-poster">{t('title')}</h1>
          {session ? (
            <Button asChild size="lg">
              <Link href={NEW_CLUB_PATH}>
                <PlusIcon aria-hidden />
                {t('create')}
              </Link>
            </Button>
          ) : null}
        </div>
        <p className="type-body max-w-[60ch] text-muted-foreground">{t('intro')}</p>
      </header>

      {session ? (
        <section aria-labelledby="clubs-mine" className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <SectionRule />
          <h2 id="clubs-mine" className="type-h3">
            {t('mine')}
          </h2>
          {session.clubs.length > 0 ? (
            <ul data-slot="my-clubs" className="grid pt-px pl-px sm:grid-cols-2 lg:grid-cols-3">
              {session.clubs.map((club) => (
                <li
                  key={club.slug}
                  className="relative -mt-px -ml-px flex items-baseline justify-between gap-4 border border-cetvel p-4 has-[a:focus-visible]:focus-ring"
                >
                  <Link
                    href={clubPath(club.slug)}
                    className="type-title min-w-0 text-balance after:absolute after:inset-0 hover:underline hover:underline-offset-4 focus-visible:shadow-none"
                  >
                    {club.name}
                  </Link>
                  <span className="shrink-0 type-label-info text-muted-foreground">
                    {t(`role.${club.role}`)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-body max-w-[60ch] text-muted-foreground">{t('mineNone')}</p>
          )}
        </section>
      ) : null}

      <section aria-labelledby="clubs-list" className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <SectionRule />
        <h2 id="clubs-list" className="sr-only">
          {t('list')}
        </h2>
        <form
          action={CLUBS_PATH}
          method="get"
          role="search"
          aria-label={t('filters.label')}
          className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
        >
          <div className="grid gap-2">
            <Label htmlFor="clubs-q">{t('filters.q')}</Label>
            <Input
              id="clubs-q"
              name="q"
              type="search"
              defaultValue={filters.q}
              placeholder={t('filters.qPlaceholder')}
              maxLength={SEARCH_QUERY_MAX}
              autoComplete="off"
              enterKeyHint="search"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="clubs-city">{t('filters.city')}</Label>
            <Input
              id="clubs-city"
              name="sehir"
              defaultValue={filters.city}
              placeholder={t('filters.cityPlaceholder')}
              maxLength={CLUB_CITY_MAX}
              autoComplete="address-level2"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="clubs-type">{t('filters.schoolType')}</Label>
            <select
              id="clubs-type"
              name="tur"
              defaultValue={filters.schoolType ?? ''}
              className={cn(fieldClassName, 'h-10')}
            >
              <option value="">{t('filters.all')}</option>
              {SCHOOL_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`schoolType.${type}`)}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="outline">
            {t('filters.submit')}
          </Button>
        </form>
        {filtered ? (
          <p>
            <Link href={CLUBS_PATH} className="type-label underline underline-offset-4">
              {t('filters.clear')}
            </Link>
          </p>
        ) : null}

        {page.items.length === 0 ? (
          <EmptyState
            action={
              !filtered && session ? (
                <Button asChild variant="outline">
                  <Link href={NEW_CLUB_PATH}>{t('create')}</Link>
                </Button>
              ) : undefined
            }
          >
            {filtered ? t('empty') : t('emptyAll')}
          </EmptyState>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] border-t border-cetvel">
            <ClubList clubs={page.items} />
            <LoadMore
              key={query}
              load={loadMoreClubs}
              text={{ more: t('more'), loading: t('loading'), failed: t('loadFailed') }}
              path={CLUBS_PATH}
              query={query}
              cursor={page.nextCursor}
            />
          </div>
        )}
      </section>
    </div>
  );
}
