import { LIVE_EVENT_RUNNING, POST_COVER_SIZE, type LiveEventSummary } from '@tuval/shared';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';

import { ClubLogo } from '@/components/clubs/club-logo';
import { Badge } from '@/components/ui/badge';
import { liveEventPath } from '@/lib/live-event-paths';
import { cn } from '@/lib/utils';

/** Running now: the stage is up. */
const LIVE = new Set(['lobby', ...LIVE_EVENT_RUNNING]);

/**
 * One live event in the ruled grid, as competitions are (DESIGN.md §5.3, the Iskusstvo
 * Kino reference): the title on top, the type badge and club logo on the left with the
 * big date on the right, the cover below. Finished ones fade, as the reference's archive.
 */
async function LiveEventCard({
  event,
  headingLevel,
}: {
  event: LiveEventSummary;
  headingLevel: 2 | 3;
}) {
  const t = await getTranslations('liveEvents');
  const format = await getFormatter();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const live = LIVE.has(event.status);
  const past = event.status === 'finished' || event.status === 'cancelled';
  const full = event.participantCount >= event.capacity;
  // "06.09", as the magazine's event dates are written.
  const dateOf = (iso: string) =>
    `${format.dateTime(new Date(iso), { day: '2-digit' })}.${format.dateTime(new Date(iso), { month: '2-digit' })}`;
  const fullDate = (iso: string) =>
    format.dateTime(new Date(iso), {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  return (
    <article
      data-slot="live-event-card"
      data-status={event.status}
      className={cn(
        'relative grid h-full grid-rows-[1fr_auto_auto] gap-4 has-[a:focus-visible]:focus-ring',
        past && 'text-muted-foreground',
      )}
    >
      <Heading className="type-title text-balance">
        <Link
          href={liveEventPath(event.slug)}
          className="after:absolute after:inset-0 hover:underline hover:underline-offset-4 focus-visible:shadow-none"
        >
          {event.title}
        </Link>
      </Heading>
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ClubLogo
            name={event.club.name}
            logoUrl={event.club.logoUrl}
            className="size-6 rounded-full"
            small
          />
          <Badge>{t(`type.${event.type}`)}</Badge>
          {live ? <Badge variant="secki">{t('card.live')}</Badge> : null}
          {!live && !past && full ? <Badge variant="outline">{t('card.full')}</Badge> : null}
          <span className="sr-only">{event.club.name}</span>
        </div>
        {event.scheduledAt ? (
          <p className="grid justify-items-end gap-1 text-right">
            <span className="type-meta text-muted-foreground">
              {past ? t(`status.${event.status}`) : t('card.when')}
            </span>
            <time
              dateTime={event.scheduledAt}
              title={fullDate(event.scheduledAt)}
              className="type-date"
            >
              {dateOf(event.scheduledAt)}
            </time>
          </p>
        ) : null}
      </div>
      {event.coverUrl ? (
        // A cover, not an artwork: a plain image at its fixed shape (CLAUDE.md).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={event.coverUrl}
          alt=""
          width={POST_COVER_SIZE.width}
          height={POST_COVER_SIZE.height}
          loading="lazy"
          decoding="async"
          className={cn('aspect-[16/10] w-full bg-muted object-cover', past && 'grayscale')}
        />
      ) : (
        <div aria-hidden className="aspect-[16/10] w-full bg-gesso" />
      )}
    </article>
  );
}

/** Live events in a ruled grid: three columns, two at tablet width, one on phones. */
export function LiveEventGrid({
  events,
  headingLevel = 3,
}: {
  events: LiveEventSummary[];
  headingLevel?: 2 | 3;
}) {
  return (
    <ul
      data-slot="live-event-grid"
      className="grid border-t border-cetvel md:grid-cols-2 lg:grid-cols-3"
    >
      {events.map((event) => (
        <li
          key={event.id}
          className={cn(
            'border-b border-cetvel py-6',
            'md:max-lg:even:border-l md:max-lg:even:pl-6 md:max-lg:odd:pr-6',
            'lg:[&:not(:nth-child(3n+1))]:border-l lg:[&:not(:nth-child(3n+1))]:pl-6 lg:[&:not(:nth-child(3n))]:pr-6',
          )}
        >
          <LiveEventCard event={event} headingLevel={headingLevel} />
        </li>
      ))}
    </ul>
  );
}
