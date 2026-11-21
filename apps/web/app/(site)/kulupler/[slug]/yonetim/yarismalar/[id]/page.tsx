import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { CompetitionWizard } from '@/components/competitions/competition-wizard';
import { loadClubMembers } from '@/lib/clubs';
import { WIZARD_STEPS, type WizardStep } from '@/lib/competition-paths';
import { loadManagedCompetition } from '@/lib/competitions';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.manageCompetitions');
  return { title: t('title'), robots: { index: false } };
}

/**
 * A competition's wizard (ROADMAP 6.7), one step at a time (`?adim=`). Only the club's
 * admins and owner reach it; a competition of another club is not found here.
 */
export default async function CompetitionWizardPage({
  params,
  searchParams,
}: PageProps<'/kulupler/[slug]/yonetim/yarismalar/[id]'>) {
  const { slug, id } = await params;
  const value = (await searchParams).adim;
  const step: WizardStep = WIZARD_STEPS.find((item) => item === value) ?? 'bilgi';
  const competition = await loadManagedCompetition(id);
  if (!competition || competition.club.slug !== slug) notFound();
  // The first page of members starts with the owner and admins: they are the judges.
  const members = await loadClubMembers(slug);
  const admins = (members?.items ?? [])
    .filter((member) => member.role === 'owner' || member.role === 'admin')
    .map(({ userId, username, firstName, lastName }) => ({
      userId,
      username,
      firstName,
      lastName,
    }));

  return (
    <CompetitionWizard
      key={competition.id}
      slug={slug}
      initial={competition}
      step={step}
      admins={admins}
    />
  );
}
