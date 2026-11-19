import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { LoadMore } from '@/components/load-more';
import { MagazineMasthead } from '@/components/magazine/magazine-masthead';
import { PostFeed } from '@/components/magazine/post-feed';
import { SmoothScroll } from '@/components/shell/smooth-scroll';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { LinkTabs } from '@/components/ui/link-tabs';
import {
  loadCovers,
  loadPosts,
  magazineHref,
  parseMagazineType,
  TYPE_PARAMS,
} from '@/lib/magazine';
import { CONTINUE_PARAM, MAGAZINE_PATH } from '@/lib/paths';

import { loadMorePosts } from './actions';

export async function generateMetadata({ searchParams }: PageProps<'/magazin'>): Promise<Metadata> {
  const params = await searchParams;
  const type = parseMagazineType(params);
  const t = await getTranslations('magazine');
  const title = type ? `${t('title')}: ${t(`types.${type}`)}` : t('title');
  const canonical = magazineHref(type);
  return {
    title,
    description: t('metaDescription'),
    alternates: { canonical },
    openGraph: { url: canonical, title, description: t('metaDescription') },
    // The plain links to later pages are for browsers without the script, not for search.
    ...(params[CONTINUE_PARAM] ? { robots: { index: false, follow: true } } : {}),
  };
}

/**
 * The magazine (DESIGN.md §5.3, ROADMAP 5.5) on paper: the poster title with the lead
 * covers riding over it, the type filter, then ruled rows of posts, more loading as the
 * end comes near. One of the pages Lenis is allowed on (§7.2-6).
 */
export default async function MagazinePage({ searchParams }: PageProps<'/magazin'>) {
  const params = await searchParams;
  const type = parseMagazineType(params);
  const continueFrom = typeof params[CONTINUE_PARAM] === 'string' ? params[CONTINUE_PARAM] : null;
  const [covers, page] = await Promise.all([loadCovers(), loadPosts(type, continueFrom)]);
  const t = await getTranslations('magazine');
  const query = type ? `tur=${type}` : '';

  return (
    <>
      <SmoothScroll />
      <div className="mx-auto grid w-full max-w-page grid-cols-[minmax(0,1fr)] gap-12 px-(--page-margin) py-10 lg:gap-16 lg:py-14">
        <MagazineMasthead covers={covers} />

        <section aria-label={t('posts')} className="grid grid-cols-[minmax(0,1fr)] gap-2">
          <LinkTabs
            label={t('types.label')}
            items={[null, ...TYPE_PARAMS].map((item) => ({
              href: magazineHref(item),
              label: item ? t(`types.${item}`) : t('types.all'),
              current: item === type,
            }))}
          />

          {page.items.length === 0 ? (
            <EmptyState
              action={
                type ? (
                  <Button asChild variant="outline">
                    <Link href={MAGAZINE_PATH}>{t('showAll')}</Link>
                  </Button>
                ) : undefined
              }
            >
              {type ? t('empty') : t('emptyAll')}
            </EmptyState>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)]">
              <PostFeed posts={page.items} />
              <LoadMore
                key={query}
                load={loadMorePosts}
                text={{ more: t('more'), loading: t('loading'), failed: t('loadFailed') }}
                path={MAGAZINE_PATH}
                query={query}
                cursor={page.nextCursor}
              />
            </div>
          )}
        </section>
      </div>
    </>
  );
}
