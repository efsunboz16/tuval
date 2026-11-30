import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { CompetitionGrid } from '@/components/competitions/competition-grid';
import { LiveEventGrid } from '@/components/live-events/live-event-grid';
import { SectionHeading } from '@/components/home/section-heading';
import { SmoothScroll } from '@/components/shell/smooth-scroll';
import { EmptyState } from '@/components/ui/empty-state';
import { COMPETITIONS_PATH } from '@/lib/competition-paths';
import { loadCompetitions } from '@/lib/competitions';
import { LIVE_EVENT_CODE_PATH } from '@/lib/live-event-paths';
import { loadLiveEvents } from '@/lib/live-events';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('competitions');
  return {
    title: t('title'),
    description: t('metaDescription'),
    alternates: { canonical: COMPETITIONS_PATH },
    openGraph: { url: COMPETITIONS_PATH, title: t('title'), description: t('metaDescription') },
  };
}

/** `?sayfa=2`: the finished ones' page; anything else is the first. */
function parsePage(value: string | string[] | undefined): number {
  const page = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(page) && page >= 1 && page <= 100 ? page : 1;
}

/**
 * Competitions (DESIGN.md §5.3, ROADMAP 6.7) on paper: the poster title, then "Açık" (the
 * nearest deadline first), "Yaklaşan" when there are any, and "Sonuçlananlar", each a
 * ruled grid. Listed clubs only; a private club's competitions stay on its own page.
 */
export default async function CompetitionsPage({ searchParams }: PageProps<'/yarismalar'>) {
  const pastPage = parsePage((await searchParams).sayfa);
  const [open, upcoming, past, events, pastEvents] = await Promise.all([
    loadCompetitions('open'),
    loadCompetitions('upcoming'),
    loadCompetitions('past', pastPage),
    loadLiveEvents('upcoming'),
    loadLiveEvents('past'),
  ]);
  const t = await getTranslations('competitions');
  const tEvents = await getTranslations('liveEvents');
  const pageHref = (page: number) =>
    page > 1
      ? `${COMPETITIONS_PATH}?sayfa=${page}#yarismalar-past`
      : `${COMPETITIONS_PATH}#yarismalar-past`;

  return (
    <>
      <SmoothScroll />
      <div className="mx-auto grid w-full max-w-page grid-cols-[minmax(0,1fr)] gap-16 px-(--page-margin) py-10 lg:gap-20 lg:py-14">
        <h1 className="type-poster max-sm:text-[clamp(2.5rem,14vw,4.5rem)]">{t('title')}</h1>

        <section aria-labelledby="yarismalar-open" className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <SectionHeading id="yarismalar-open" title={t('sections.open')} />
          {open.items.length === 0 ? (
            <EmptyState>{t('empty.open')}</EmptyState>
          ) : (
            <CompetitionGrid competitions={open.items} />
          )}
        </section>

        {upcoming.items.length > 0 ? (
          <section
            aria-labelledby="yarismalar-upcoming"
            className="grid grid-cols-[minmax(0,1fr)] gap-6"
          >
            <SectionHeading id="yarismalar-upcoming" title={t('sections.upcoming')} />
            <CompetitionGrid competitions={upcoming.items} />
          </section>
        ) : null}

        <section
          id="etkinlikler"
          aria-labelledby="etkinlikler-title"
          className="grid scroll-mt-24 grid-cols-[minmax(0,1fr)] gap-6"
        >
          <SectionHeading id="etkinlikler-title" title={tEvents('sectionTitle')} />
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="max-w-[60ch] type-body text-muted-foreground">
              {tEvents('sectionIntro')}
            </p>
            <Link href={LIVE_EVENT_CODE_PATH} className="type-label underline underline-offset-4">
              {tEvents('codeLink')}
            </Link>
          </div>
          {events.items.length === 0 ? (
            <EmptyState>{tEvents('empty.upcoming')}</EmptyState>
          ) : (
            <LiveEventGrid events={events.items} />
          )}
          {pastEvents.items.length > 0 ? (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-4 pt-6">
              <h3 className="type-h4">{tEvents('sections.past')}</h3>
              <LiveEventGrid events={pastEvents.items} />
            </div>
          ) : null}
        </section>

        <section aria-labelledby="yarismalar-past" className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <SectionHeading id="yarismalar-past" title={t('sections.past')} />
          {past.items.length === 0 ? (
            <EmptyState>{t('empty.past')}</EmptyState>
          ) : (
            <CompetitionGrid competitions={past.items} />
          )}
          {past.pageCount > 1 ? (
            <nav
              aria-label={t('pagination.label')}
              className="flex items-center justify-between gap-4 type-label"
            >
              {past.page > 1 ? (
                <Link
                  href={pageHref(past.page - 1)}
                  rel="prev"
                  className="underline underline-offset-4"
                >
                  {t('pagination.previous')}
                </Link>
              ) : (
                <span />
              )}
              {past.page < past.pageCount ? (
                <Link
                  href={pageHref(past.page + 1)}
                  rel="next"
                  className="underline underline-offset-4"
                >
                  {t('pagination.next')}
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>
      </div>
    </>
  );
}
