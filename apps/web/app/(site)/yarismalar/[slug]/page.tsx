import { POST_COVER_SIZE, type CompetitionDetail, type CompetitionEntry } from '@tuval/shared';
import { ArrowLeftIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { GridHang } from '@/components/art/grid-hang';
import { ClubLogo } from '@/components/clubs/club-logo';
import { Countdown } from '@/components/competitions/countdown';
import { EnterCompetition, WithdrawEntry } from '@/components/competitions/entry-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getArtworkText } from '@/lib/artwork-text';
import { clubPath } from '@/lib/club-paths';
import {
  clubCompetitionEditPath,
  clubCompetitionJuryPath,
  competitionPath,
  COMPETITIONS_PATH,
} from '@/lib/competition-paths';
import {
  loadCompetition,
  loadCompetitionCandidates,
  loadCompetitionEntries,
} from '@/lib/competitions';
import { artworkPath, postPath, signInPathFor } from '@/lib/paths';

export async function generateMetadata({
  params,
}: PageProps<'/yarismalar/[slug]'>): Promise<Metadata> {
  const { slug } = await params;
  const competition = await loadCompetition(slug);
  if (!competition) return {};
  const t = await getTranslations('competitions.page');
  const format = await getFormatter();
  const description =
    competition.description[0] ??
    t('metaDescription', {
      club: competition.club.name,
      date: competition.submissionDeadline
        ? format.dateTime(new Date(competition.submissionDeadline), { dateStyle: 'long' })
        : '',
    });
  const path = competitionPath(competition.slug);
  return {
    title: competition.title,
    description,
    alternates: { canonical: path },
    openGraph: {
      url: path,
      title: competition.title,
      description,
      ...(competition.coverUrl ? { images: [competition.coverUrl] } : {}),
    },
  };
}

/** `?sayfa=2`: the entries' page. */
function parsePage(value: string | string[] | undefined): number {
  const page = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(page) && page >= 1 && page <= 100 ? page : 1;
}

/**
 * A competition's page (ROADMAP 6.7): what it asks for, until when (with a countdown
 * while it is open), entering with one's own works and withdrawing, the entries as the
 * competition shows them, and the winners once the results are out.
 */
export default async function CompetitionPage({
  params,
  searchParams,
}: PageProps<'/yarismalar/[slug]'>) {
  const { slug } = await params;
  const entriesPage = parsePage((await searchParams).sayfa);
  const competition = await loadCompetition(slug);
  if (!competition) notFound();

  const t = await getTranslations('competitions');
  const tArt = await getTranslations('art');
  const format = await getFormatter();
  const text = await getArtworkText();
  const longDate = (iso: string) =>
    format.dateTime(new Date(iso), {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

  const { phase, viewer } = competition;
  const [entries, candidates] = await Promise.all([
    competition.entriesVisible ? loadCompetitionEntries(competition.id, entriesPage) : null,
    viewer.canEnter ? loadCompetitionCandidates(competition.id) : null,
  ]);
  // eslint-disable-next-line react-hooks/purity -- rendered on the server, once per request
  const serverNow = Date.now();
  const path = competitionPath(competition.slug);

  return (
    <article className="mx-auto grid w-full max-w-page grid-cols-[minmax(0,1fr)] gap-10 px-(--page-margin) py-8 lg:gap-14 lg:py-12">
      <header className="grid gap-6">
        <Link
          href={COMPETITIONS_PATH}
          className="inline-flex items-center gap-2 type-label-info text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon aria-hidden className="size-4" />
          {t('page.back')}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{t(`phase.${phase}`)}</Badge>
          {competition.entriesVisible ? (
            <span className="type-meta text-muted-foreground">
              {t('page.entryCount', { count: competition.entryCount })}
            </span>
          ) : null}
        </div>
        <h1 className="max-w-[24ch] type-h1 text-balance">{competition.title}</h1>
        <Link
          href={clubPath(competition.club.slug)}
          className="inline-flex w-fit items-center gap-3 type-label hover:underline hover:underline-offset-4"
        >
          <ClubLogo
            name={competition.club.name}
            logoUrl={competition.club.logoUrl}
            className="size-8 rounded-full"
            small
          />
          <span>
            <span className="sr-only">{t('page.organizer')}: </span>
            {competition.club.name}
          </span>
        </Link>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="grid content-start gap-10">
          {competition.coverUrl ? (
            // A cover, not an artwork: cropped to its fixed shape (CLAUDE.md).
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={competition.coverUrl}
              alt=""
              width={POST_COVER_SIZE.width}
              height={POST_COVER_SIZE.height}
              className="aspect-[16/10] w-full bg-muted object-cover"
            />
          ) : null}

          <section aria-labelledby="competition-about" className="grid gap-4">
            <h2 id="competition-about" className="type-h3">
              {t('page.about')}
            </h2>
            <div className="grid max-w-[65ch] gap-4 type-prose">
              {competition.description.map((paragraph, index) => (
                <p key={index} className="whitespace-pre-line">
                  {paragraph}
                </p>
              ))}
            </div>
          </section>

          {competition.rules.length > 0 ? (
            <section aria-labelledby="competition-rules" className="grid gap-4">
              <h2 id="competition-rules" className="type-h3">
                {t('page.rules')}
              </h2>
              <ul className="grid max-w-[65ch] list-disc gap-2 pl-6 type-body">
                {competition.rules.map((rule, index) => (
                  <li key={index}>{rule}</li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="competition-conditions" className="grid gap-4">
            <h2 id="competition-conditions" className="type-h3">
              {t('page.conditions')}
            </h2>
            <dl className="grid max-w-2xl border-t border-cetvel sm:grid-cols-2">
              <Fact label={t('page.who')}>{t(`page.eligibility.${competition.eligibility}`)}</Fact>
              <Fact label={t('page.media')}>
                {competition.allowedMedia
                  ? competition.allowedMedia.map((medium) => tArt(`medium.${medium}`)).join(', ')
                  : t('page.anyMedium')}
              </Fact>
              <Fact label={t('page.perUserLabel')}>{competition.maxEntriesPerUser}</Fact>
              {competition.prizes ? (
                <Fact label={t('page.prizes')}>{competition.prizes}</Fact>
              ) : null}
              {competition.judges.length > 0 ? (
                <Fact label={t('page.judges')}>
                  {competition.judges
                    .map((judge) => `${judge.firstName} ${judge.lastName}`.trim())
                    .join(', ')}
                </Fact>
              ) : null}
            </dl>
          </section>

          {phase === 'results' && competition.winners.length > 0 ? (
            <section aria-labelledby="competition-winners" className="grid gap-6">
              <h2 id="competition-winners" className="type-h2">
                {t('page.winners')}
              </h2>
              <div data-slot="competition-winners">
                <GridHang
                  artworks={competition.winners.map((entry) => entry.artwork)}
                  hrefFor={(artwork) => artworkPath(artwork.artist.username, artwork.slug)}
                  priorityCount={3}
                  actions={(artwork) => {
                    const entry = competition.winners.find(
                      (item) => item.artwork.id === artwork.id,
                    );
                    return entry?.award ? <Badge variant="strong">{entry.award}</Badge> : null;
                  }}
                />
              </div>
            </section>
          ) : null}

          <section aria-labelledby="competition-entries" className="grid gap-6">
            <h2 id="competition-entries" className="type-h3">
              {t('page.entries')}
            </h2>
            {!entries ? (
              <p className="type-body text-muted-foreground">
                {t(`page.entriesHidden.${competition.entriesVisibility}`)}
              </p>
            ) : entries.items.length === 0 ? (
              <p className="type-body text-muted-foreground">{t('page.entriesEmpty')}</p>
            ) : (
              <div data-slot="competition-entries" className="grid gap-6">
                <GridHang
                  artworks={entries.items.map((entry) => entry.artwork)}
                  hrefFor={(artwork) => artworkPath(artwork.artist.username, artwork.slug)}
                  actions={(artwork) => (
                    <EntryNote entry={entries.items.find((e) => e.artwork.id === artwork.id)} />
                  )}
                />
                {entries.pageCount > 1 ? (
                  <nav
                    aria-label={t('pagination.label')}
                    className="flex justify-between type-label"
                  >
                    {entries.page > 1 ? (
                      <Link
                        href={`${path}?sayfa=${entries.page - 1}`}
                        rel="prev"
                        className="underline underline-offset-4"
                      >
                        {t('pagination.previous')}
                      </Link>
                    ) : (
                      <span />
                    )}
                    {entries.page < entries.pageCount ? (
                      <Link
                        href={`${path}?sayfa=${entries.page + 1}`}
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
              </div>
            )}
          </section>
        </div>

        <aside
          aria-label={t('page.deadline')}
          className="grid content-start gap-6 max-lg:order-first lg:sticky lg:top-24 lg:self-start"
        >
          <dl className="grid border-t border-cetvel">
            {competition.startsAt ? (
              <Fact label={t('page.startsAt')}>
                <time dateTime={competition.startsAt}>{longDate(competition.startsAt)}</time>
              </Fact>
            ) : null}
            {competition.submissionDeadline ? (
              <Fact label={t('page.deadline')}>
                <time dateTime={competition.submissionDeadline}>
                  {longDate(competition.submissionDeadline)}
                </time>
              </Fact>
            ) : null}
            {competition.resultsAt ? (
              <Fact label={t('page.resultsAt')}>
                <time dateTime={competition.resultsAt}>{longDate(competition.resultsAt)}</time>
              </Fact>
            ) : null}
          </dl>

          {phase === 'open' && competition.submissionDeadline ? (
            <Countdown until={competition.submissionDeadline} serverNow={serverNow} />
          ) : null}

          <EntryPanel
            competition={competition}
            candidates={candidates}
            path={path}
            alt={text.alt}
          />

          {viewer.entries.length > 0 ? (
            <section aria-labelledby="competition-mine" className="grid gap-3">
              <h2 id="competition-mine" className="type-label">
                {t('page.yourEntries')}
              </h2>
              <ul data-slot="own-entries" className="grid gap-3">
                {viewer.entries.map((entry) => (
                  <li key={entry.id} className="grid gap-2 border-t border-cetvel pt-3">
                    <Link
                      href={artworkPath(entry.artwork.artist.username, entry.artwork.slug)}
                      className="type-label underline-offset-4 hover:underline"
                    >
                      {entry.artwork.title}
                    </Link>
                    {entry.status === 'disqualified' ? (
                      <Badge variant="outline">{t('page.disqualified')}</Badge>
                    ) : entry.award ? (
                      <Badge variant="strong">{entry.award}</Badge>
                    ) : null}
                    {phase === 'open' && entry.status === 'submitted' ? (
                      <WithdrawEntry
                        competitionId={competition.id}
                        entryId={entry.id}
                        title={entry.artwork.title}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="grid gap-2">
            {competition.postSlug ? (
              <Link
                href={postPath(competition.postSlug)}
                className="type-label underline underline-offset-4"
              >
                {t('page.announcement')}
              </Link>
            ) : null}
            {competition.resultsPostSlug ? (
              <Link
                href={postPath(competition.resultsPostSlug)}
                className="type-label underline underline-offset-4"
              >
                {t('page.resultsPost')}
              </Link>
            ) : null}
          </div>

          {viewer.manages ? (
            <div className="flex flex-wrap gap-2 border-t border-cetvel pt-4">
              <Button asChild variant="outline" size="sm">
                <Link href={clubCompetitionEditPath(competition.club.slug, competition.id)}>
                  {t('page.manage')}
                </Link>
              </Button>
              {phase === 'judging' || phase === 'results' ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={clubCompetitionJuryPath(competition.club.slug, competition.id)}>
                    {t('page.jury')}
                  </Link>
                </Button>
              ) : null}
            </div>
          ) : null}
        </aside>
      </div>
    </article>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-cetvel py-3 sm:pr-4">
      <dt className="type-meta text-muted-foreground">{label}</dt>
      <dd className="type-body">{children}</dd>
    </div>
  );
}

async function EntryNote({ entry }: { entry: CompetitionEntry | undefined }) {
  if (!entry) return null;
  const t = await getTranslations('competitions.page');
  return (
    <div className="grid gap-1">
      {entry.status === 'disqualified' ? (
        <Badge variant="outline">{t('disqualified')}</Badge>
      ) : null}
      {entry.award ? <Badge variant="strong">{entry.award}</Badge> : null}
      {entry.statement ? (
        <p className="line-clamp-3 type-label-info text-muted-foreground">{entry.statement}</p>
      ) : null}
    </div>
  );
}

/** Entering, or why not, or where the competition stands. */
async function EntryPanel({
  competition,
  candidates,
  path,
  alt,
}: {
  competition: CompetitionDetail;
  candidates: Awaited<ReturnType<typeof loadCompetitionCandidates>>;
  path: string;
  alt: (artwork: CompetitionEntry['artwork']) => string;
}) {
  const t = await getTranslations('competitions');
  const format = await getFormatter();
  const { phase, viewer } = competition;

  if (phase === 'upcoming' && competition.startsAt) {
    return (
      <p className="type-body text-muted-foreground">
        {t('page.upcomingNote', {
          date: format.dateTime(new Date(competition.startsAt), { day: 'numeric', month: 'long' }),
        })}
      </p>
    );
  }
  if (phase === 'judging')
    return <p className="type-body text-muted-foreground">{t('page.closedNote')}</p>;
  if (phase === 'cancelled') {
    return <p className="type-body text-muted-foreground">{t('page.cancelledNote')}</p>;
  }
  if (phase !== 'open') return null;
  if (viewer.canEnter) {
    return (
      <div data-slot="enter-competition">
        <EnterCompetition
          competitionId={competition.id}
          candidates={(candidates?.items ?? []).map((item) => ({
            ...item,
            alt: alt(item.artwork),
          }))}
        />
      </div>
    );
  }
  if (viewer.blockedBy === 'sign_in') {
    return (
      <div className="grid gap-3">
        <p className="type-body text-muted-foreground">{t('page.blocked.sign_in')}</p>
        <Button asChild>
          <Link href={signInPathFor(path)}>{t('page.signIn')}</Link>
        </Button>
      </div>
    );
  }
  return viewer.blockedBy ? (
    <p data-slot="entry-blocked" className="type-body text-muted-foreground">
      {t(`page.blocked.${viewer.blockedBy}`)}
    </p>
  ) : null;
}
