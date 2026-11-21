import { POST_COVER_SIZE, type CompetitionSummary } from '@tuval/shared';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';

import { ClubLogo } from '@/components/clubs/club-logo';
import { Badge } from '@/components/ui/badge';
import { competitionPath } from '@/lib/competition-paths';
import { cn } from '@/lib/utils';

/** "Son günler": an open competition whose deadline is this close (DESIGN.md §6, kadmiyum). */
const NEAR_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * One competition in the ruled grid (DESIGN.md §5.3, Iskusstvo Kino reference): the title
 * on top, the type badge and club logo on the left with the big date on the right, the
 * cover below. Finished ones keep their colour and say so instead of a date.
 */
async function CompetitionCard({
  competition,
  now,
  headingLevel,
}: {
  competition: CompetitionSummary;
  now: number;
  headingLevel: 2 | 3;
}) {
  const t = await getTranslations('competitions');
  const tType = await getTranslations('post.type');
  const format = await getFormatter();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const { phase } = competition;
  // "06.09", as the magazine's event dates are written.
  const dateOf = (iso: string) =>
    `${format.dateTime(new Date(iso), { day: '2-digit' })}.${format.dateTime(new Date(iso), { month: '2-digit' })}`;
  const fullDate = (iso: string) =>
    format.dateTime(new Date(iso), { day: 'numeric', month: 'long', year: 'numeric' });

  const shown =
    phase === 'upcoming' && competition.startsAt
      ? { label: t('card.startsAt'), iso: competition.startsAt }
      : (phase === 'open' || phase === 'draft') && competition.submissionDeadline
        ? { label: t('card.deadline'), iso: competition.submissionDeadline }
        : null;
  const near =
    phase === 'open' &&
    competition.submissionDeadline !== null &&
    new Date(competition.submissionDeadline).getTime() - now < NEAR_MS;

  return (
    <article
      data-slot="competition-card"
      data-phase={phase}
      className="relative grid h-full grid-rows-[1fr_auto_auto] gap-4 has-[a:focus-visible]:focus-ring"
    >
      <Heading className="type-title text-balance">
        <Link
          href={competitionPath(competition.slug)}
          className="after:absolute after:inset-0 hover:underline hover:underline-offset-4 focus-visible:shadow-none"
        >
          {competition.title}
        </Link>
      </Heading>
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <ClubLogo
            name={competition.club.name}
            logoUrl={competition.club.logoUrl}
            className="size-6 rounded-full"
            small
          />
          <Badge>{tType('competition')}</Badge>
          {near ? <Badge variant="secki">{t('card.near')}</Badge> : null}
          <span className="sr-only">{competition.club.name}</span>
        </div>
        {shown ? (
          <p className="grid justify-items-end gap-1 text-right">
            <span className="type-meta text-muted-foreground">{shown.label}</span>
            <time dateTime={shown.iso} title={fullDate(shown.iso)} className="type-date">
              {dateOf(shown.iso)}
            </time>
          </p>
        ) : (
          <p className="type-label-info text-muted-foreground">
            {phase === 'results'
              ? t('card.resultsOut')
              : phase === 'cancelled'
                ? t('card.cancelled')
                : t('card.judging')}
          </p>
        )}
      </div>
      {competition.coverUrl ? (
        // A cover, not an artwork: a plain image at its fixed shape (CLAUDE.md).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={competition.coverUrl}
          alt=""
          width={POST_COVER_SIZE.width}
          height={POST_COVER_SIZE.height}
          loading="lazy"
          decoding="async"
          className="aspect-[16/10] w-full bg-muted object-cover"
        />
      ) : (
        <div aria-hidden className="aspect-[16/10] w-full bg-gesso" />
      )}
    </article>
  );
}

/**
 * Competitions in a ruled grid: three columns, two at tablet width, one on phones; cetvel
 * lines between the cells, no outer frame (DESIGN.md §5.1).
 */
export function CompetitionGrid({
  competitions,
  headingLevel = 3,
}: {
  competitions: CompetitionSummary[];
  headingLevel?: 2 | 3;
}) {
  // A server render: one moment for every card's "near deadline".
  // eslint-disable-next-line react-hooks/purity -- rendered on the server, once per request
  const now = Date.now();
  return (
    <ul
      data-slot="competition-grid"
      className="grid border-t border-cetvel md:grid-cols-2 lg:grid-cols-3"
    >
      {competitions.map((competition) => (
        <li
          key={competition.id}
          className={cn(
            'border-b border-cetvel py-6',
            'md:max-lg:even:border-l md:max-lg:even:pl-6 md:max-lg:odd:pr-6',
            'lg:[&:not(:nth-child(3n+1))]:border-l lg:[&:not(:nth-child(3n+1))]:pl-6 lg:[&:not(:nth-child(3n))]:pr-6',
          )}
        >
          <CompetitionCard competition={competition} now={now} headingLevel={headingLevel} />
        </li>
      ))}
    </ul>
  );
}
