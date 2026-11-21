import type { ManagedCompetition } from '@tuval/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { NewCompetitionForm } from '@/components/competitions/new-competition-form';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { clubCompetitionEditPath, clubCompetitionJuryPath } from '@/lib/competition-paths';
import { loadManagedCompetitions } from '@/lib/competitions';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.manageCompetitions');
  return { title: t('title'), robots: { index: false } };
}

/**
 * The club's competitions for its admins and owner (ROADMAP 6.7): start one, then every
 * competition in every state, newest first, each opening its wizard (and its jury once
 * the deadline has passed). The API checks the role again.
 */
export default async function ClubCompetitionsManagePage({
  params,
}: PageProps<'/kulupler/[slug]/yonetim/yarismalar'>) {
  const { slug } = await params;
  const competitions = await loadManagedCompetitions(slug);
  if (!competitions) notFound();
  const t = await getTranslations('clubs.manageCompetitions');

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>

      <section aria-labelledby="competition-new" className="grid gap-6">
        <h2 id="competition-new" className="type-h4">
          {t('create')}
        </h2>
        <NewCompetitionForm slug={slug} />
      </section>

      <section
        aria-labelledby="competition-list"
        className="grid gap-6 border-t border-cetvel pt-8"
      >
        <h2 id="competition-list" className="type-h4">
          {t('list.title')}
        </h2>
        {competitions.items.length === 0 ? (
          <EmptyState>{t('list.empty')}</EmptyState>
        ) : (
          <ul data-slot="managed-competitions" className="grid border-t border-cetvel">
            {competitions.items.map((competition) => (
              <li key={competition.id} className="border-b border-cetvel py-5">
                <CompetitionRow slug={slug} competition={competition} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

async function CompetitionRow({
  slug,
  competition,
}: {
  slug: string;
  competition: ManagedCompetition;
}) {
  const t = await getTranslations('clubs.manageCompetitions');
  const tPhase = await getTranslations('competitions.phase');
  const format = await getFormatter();
  const judging = competition.phase === 'judging' || competition.phase === 'results';
  return (
    <article
      data-slot="managed-competition"
      data-phase={competition.phase}
      className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6"
    >
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={competition.phase === 'draft' ? 'outline' : 'strong'}>
            {tPhase(competition.phase)}
          </Badge>
          {competition.phase !== 'draft' ? (
            <span className="type-meta text-muted-foreground">
              {t('list.entries', { count: competition.entryCount })}
            </span>
          ) : null}
        </div>
        <h3 className="type-title text-balance">
          <Link
            href={clubCompetitionEditPath(slug, competition.id)}
            className="underline-offset-4 hover:underline"
          >
            {competition.title}
          </Link>
        </h3>
        <p className="type-label-info text-muted-foreground">
          {competition.submissionDeadline
            ? t('list.deadline', {
                date: format.dateTime(new Date(competition.submissionDeadline), {
                  day: 'numeric',
                  month: 'long',
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })
            : t('list.noDeadline')}
        </p>
      </div>
      <div className="flex gap-4">
        {judging ? (
          <Link
            href={clubCompetitionJuryPath(slug, competition.id)}
            className="type-label underline-offset-4 hover:underline"
            aria-label={t('list.juryName', { title: competition.title })}
          >
            {t('list.jury')}
          </Link>
        ) : null}
        <Link
          href={clubCompetitionEditPath(slug, competition.id)}
          className="type-label underline-offset-4 hover:underline"
          aria-label={t('list.editName', { title: competition.title })}
        >
          {t('list.edit')}
        </Link>
      </div>
    </article>
  );
}
