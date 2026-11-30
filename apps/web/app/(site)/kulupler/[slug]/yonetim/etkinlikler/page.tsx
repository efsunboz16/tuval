import type { ManagedLiveEvent } from '@tuval/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { NewLiveEventForm } from '@/components/live-events/new-live-event-form';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { clubLiveEventEditPath } from '@/lib/live-event-paths';
import { loadManagedLiveEvents } from '@/lib/live-events';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.manageLiveEvents');
  return { title: t('title'), robots: { index: false } };
}

/**
 * The club's live events for its admins and owner (ROADMAP 11.1): start one by its type
 * and title, then every event in every state, newest first, each opening its wizard. The
 * API checks the role again.
 */
export default async function ClubLiveEventsManagePage({
  params,
}: PageProps<'/kulupler/[slug]/yonetim/etkinlikler'>) {
  const { slug } = await params;
  const events = await loadManagedLiveEvents(slug);
  if (!events) notFound();
  const t = await getTranslations('clubs.manageLiveEvents');

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>

      <section aria-labelledby="live-event-new" className="grid gap-6">
        <h2 id="live-event-new" className="type-h4">
          {t('create')}
        </h2>
        <NewLiveEventForm slug={slug} />
      </section>

      <section aria-labelledby="live-event-list" className="grid gap-6 border-t border-cetvel pt-8">
        <h2 id="live-event-list" className="type-h4">
          {t('list.title')}
        </h2>
        {events.items.length === 0 ? (
          <EmptyState>{t('list.empty')}</EmptyState>
        ) : (
          <ul data-slot="managed-live-events" className="grid border-t border-cetvel">
            {events.items.map((event) => (
              <li key={event.id} className="border-b border-cetvel py-5">
                <LiveEventRow slug={slug} event={event} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

async function LiveEventRow({ slug, event }: { slug: string; event: ManagedLiveEvent }) {
  const t = await getTranslations('clubs.manageLiveEvents');
  const tEvents = await getTranslations('liveEvents');
  const format = await getFormatter();
  return (
    <article
      data-slot="managed-live-event"
      data-status={event.status}
      className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6"
    >
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{tEvents(`type.${event.type}`)}</Badge>
          <Badge variant={event.status === 'draft' ? 'outline' : 'strong'}>
            {tEvents(`status.${event.status}`)}
          </Badge>
          {event.status !== 'draft' ? (
            <span className="type-meta text-muted-foreground">
              {t('list.participants', { count: event.participantCount })}
            </span>
          ) : null}
        </div>
        <h3 className="type-title text-balance">
          <Link
            href={clubLiveEventEditPath(slug, event.id)}
            className="underline-offset-4 hover:underline"
          >
            {event.title}
          </Link>
        </h3>
        <p className="type-label-info text-muted-foreground">
          {event.scheduledAt
            ? t('list.when', {
                date: format.dateTime(new Date(event.scheduledAt), {
                  day: 'numeric',
                  month: 'long',
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })
            : t('list.noDate')}
        </p>
      </div>
      <Link
        href={clubLiveEventEditPath(slug, event.id)}
        className="type-label underline-offset-4 hover:underline"
        aria-label={t('list.editName', { title: event.title })}
      >
        {t('list.edit')}
      </Link>
    </article>
  );
}
