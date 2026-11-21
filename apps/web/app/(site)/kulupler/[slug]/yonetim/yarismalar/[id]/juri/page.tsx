import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { JuryBoard } from '@/components/competitions/jury-board';
import { getArtworkText } from '@/lib/artwork-text';
import { clubCompetitionEditPath, competitionPath } from '@/lib/competition-paths';
import { loadAllCompetitionEntries, loadManagedCompetition } from '@/lib/competitions';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.manageCompetitions');
  return { title: t('title'), robots: { index: false } };
}

/**
 * The jury's screen (ROADMAP 6.7) for the club's admins and owner. Judging opens at the
 * deadline; once results are out the screen only shows the placings.
 */
export default async function CompetitionJuryPage({
  params,
}: PageProps<'/kulupler/[slug]/yonetim/yarismalar/[id]/juri'>) {
  const { slug, id } = await params;
  const competition = await loadManagedCompetition(id);
  if (!competition || competition.club.slug !== slug) notFound();
  const t = await getTranslations('clubs.jury');
  const format = await getFormatter();
  const text = await getArtworkText();
  const ready = competition.phase === 'judging' || competition.phase === 'results';
  const entries = ready ? await loadAllCompetitionEntries(competition.id) : [];

  return (
    <div className="grid gap-8">
      <div className="grid gap-3">
        <Link
          href={clubCompetitionEditPath(slug, competition.id)}
          className="w-fit type-label-info text-muted-foreground hover:text-foreground"
        >
          {t('back')}
        </Link>
        <h1 className="type-h2 text-balance">{t('title', { title: competition.title })}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
        {competition.phase === 'results' ? (
          <p className="type-label">
            {t('done')}{' '}
            <Link href={competitionPath(competition.slug)} className="underline underline-offset-4">
              {competition.title}
            </Link>
          </p>
        ) : null}
      </div>
      {ready ? (
        <JuryBoard
          competitionId={competition.id}
          judging={competition.phase === 'judging'}
          initial={entries.map((entry) => ({ ...entry, alt: text.alt(entry.artwork) }))}
        />
      ) : (
        <p data-slot="jury-not-yet" className="type-body text-muted-foreground">
          {t('notYet', {
            date: competition.submissionDeadline
              ? format.dateTime(new Date(competition.submissionDeadline), {
                  day: 'numeric',
                  month: 'long',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '—',
          })}
        </p>
      )}
    </div>
  );
}
