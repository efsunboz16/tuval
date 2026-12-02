import { LIVE_EVENT_ACTIVE, LIVE_EVENT_JOINABLE, POST_COVER_SIZE } from '@tuval/shared';
import { ArrowLeftIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { ClubLogo } from '@/components/clubs/club-logo';
import { JoinActions } from '@/components/live-events/join-actions';
import { LiveCountdown, LivePlaces, LiveStatusBadge } from '@/components/live-events/live-now';
import { LiveEventResults } from '@/components/live-events/live-event-results';
import { ParticipantPanel } from '@/components/live-events/participant-panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { clubPath } from '@/lib/club-paths';
import { COMPETITIONS_PATH } from '@/lib/competition-paths';
import { LiveEventChannelProvider } from '@/lib/live-event-channel';
import { clubLiveEventEditPath, liveEventPath } from '@/lib/live-event-paths';
import { loadLiveEvent } from '@/lib/live-events';
import { postPath, signInPathFor } from '@/lib/paths';

export async function generateMetadata({
  params,
}: PageProps<'/etkinlikler/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const event = await loadLiveEvent(slug);
  if (!event) return {};
  const t = await getTranslations('liveEvents.page');
  const format = await getFormatter();
  const description =
    event.description[0] ??
    t('metaDescription', {
      club: event.club.name,
      date: event.scheduledAt
        ? format.dateTime(new Date(event.scheduledAt), { dateStyle: 'long' })
        : '',
    });
  const path = liveEventPath(event.slug);
  return {
    title: event.title,
    description,
    alternates: { canonical: path },
    // Members-only events stay out of search engines.
    ...(event.audience === 'club_members' ? { robots: { index: false } } : {}),
    openGraph: {
      url: path,
      title: event.title,
      description,
      ...(event.coverUrl ? { images: [event.coverUrl] } : {}),
    },
  };
}

/**
 * A live event's page (ROADMAP 11.1, EVENTS.md §4): what, when, where, for whom, how many
 * places are left, and joining. The stage's QR code opens this page on phones. The API
 * decides who sees it at all (members-only events, private clubs). While it is out and
 * not over, the status, the places and the countdown come live (ROADMAP 11.2).
 */
export default async function LiveEventPage({ params }: PageProps<'/etkinlikler/[slug]'>) {
  const { slug } = await params;
  const event = await loadLiveEvent(slug);
  if (!event) notFound();
  const t = await getTranslations('liveEvents');
  const format = await getFormatter();
  const { viewer } = event;
  const longDate = (iso: string) =>
    format.dateTime(new Date(iso), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  const path = liveEventPath(event.slug);

  const page = (
    <article className="mx-auto grid w-full max-w-page grid-cols-[minmax(0,1fr)] gap-10 px-(--page-margin) py-8 lg:gap-14 lg:py-12">
      <header className="grid gap-6">
        <Link
          href={`${COMPETITIONS_PATH}#etkinlikler`}
          className="inline-flex items-center gap-2 type-label-info text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon aria-hidden className="size-4" />
          {t('page.back')}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{t(`type.${event.type}`)}</Badge>
          <LiveStatusBadge initial={event.status} />
        </div>
        <h1 className="max-w-[24ch] type-h1 text-balance">{event.title}</h1>
        <Link
          href={clubPath(event.club.slug)}
          className="inline-flex w-fit items-center gap-3 type-label hover:underline hover:underline-offset-4"
        >
          <ClubLogo
            name={event.club.name}
            logoUrl={event.club.logoUrl}
            className="size-8 rounded-full"
            small
          />
          <span>
            <span className="sr-only">{t('page.organizer')}: </span>
            {event.club.name}
          </span>
        </Link>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="grid content-start gap-10">
          {event.results ? <LiveEventResults results={event.results} /> : null}
          {event.coverUrl ? (
            // A cover, not an artwork: cropped to its fixed shape (CLAUDE.md).
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={event.coverUrl}
              alt=""
              width={POST_COVER_SIZE.width}
              height={POST_COVER_SIZE.height}
              className="aspect-[16/10] w-full bg-muted object-cover"
            />
          ) : null}
          {event.description.length > 0 ? (
            <section aria-labelledby="live-event-about" className="grid gap-4">
              <h2 id="live-event-about" className="type-h3">
                {t('page.about')}
              </h2>
              <div className="grid max-w-[65ch] gap-4 type-prose">
                {event.description.map((paragraph, index) => (
                  <p key={index} className="whitespace-pre-line">
                    {paragraph}
                  </p>
                ))}
              </div>
              <p className="max-w-[65ch] type-body text-muted-foreground">
                {t(`typeHint.${event.type}`)}
              </p>
            </section>
          ) : (
            <p className="max-w-[65ch] type-prose">{t(`typeHint.${event.type}`)}</p>
          )}
        </div>

        <aside
          aria-label={t('page.when')}
          className="grid content-start gap-6 max-lg:order-first lg:sticky lg:top-24 lg:self-start"
        >
          <dl className="grid border-t border-cetvel">
            {event.scheduledAt ? (
              <Fact label={t('page.when')}>
                <time dateTime={event.scheduledAt}>{longDate(event.scheduledAt)}</time>
              </Fact>
            ) : null}
            {event.location ? <Fact label={t('page.where')}>{event.location}</Fact> : null}
            <Fact label={t('page.who')}>{t(`audience.${event.audience}`)}</Fact>
            <Fact label={t('page.places')}>
              <LivePlaces initial={event.participantCount} capacity={event.capacity} />
            </Fact>
            <Fact label={t('page.drawTime')}>
              {t('page.drawMinutes', { count: event.settings.drawMinutes })}
            </Fact>
          </dl>

          <LiveCountdown />

          {/* Sending, voting and the results from the browser (ROADMAP 11.6). */}
          {viewer.joined && LIVE_EVENT_ACTIVE.includes(event.status) ? <ParticipantPanel /> : null}

          {event.status === 'cancelled' ? (
            <p className="type-body text-muted-foreground">{t('page.cancelledNote')}</p>
          ) : viewer.joined || viewer.canJoin ? (
            <JoinActions
              eventId={event.id}
              joined={viewer.joined}
              canLeave={LIVE_EVENT_JOINABLE.includes(event.status)}
              over={event.status === 'finished'}
            />
          ) : viewer.blockedBy ? (
            <div className="grid justify-items-start gap-3">
              <p className="type-body text-muted-foreground">
                {t(`page.blocked.${viewer.blockedBy}`)}
              </p>
              {viewer.blockedBy === 'sign_in' ? (
                <Button asChild>
                  <Link href={signInPathFor(path)}>{t('page.signIn')}</Link>
                </Button>
              ) : null}
            </div>
          ) : null}

          <div className="grid justify-items-start gap-2">
            {event.postSlug ? (
              <Link
                href={postPath(event.postSlug)}
                className="type-label underline-offset-4 hover:underline"
              >
                {t('page.announcement')}
              </Link>
            ) : null}
            {viewer.manages ? (
              <Link
                href={clubLiveEventEditPath(event.club.slug, event.id)}
                className="type-label underline-offset-4 hover:underline"
              >
                {t('page.manage')}
              </Link>
            ) : null}
          </div>
        </aside>
      </div>
    </article>
  );

  return LIVE_EVENT_ACTIVE.includes(event.status) ? (
    <LiveEventChannelProvider eventId={event.id}>{page}</LiveEventChannelProvider>
  ) : (
    page
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-cetvel py-3 sm:pr-4">
      <dt className="type-meta text-muted-foreground">{label}</dt>
      <dd className="type-body">{children}</dd>
    </div>
  );
}
