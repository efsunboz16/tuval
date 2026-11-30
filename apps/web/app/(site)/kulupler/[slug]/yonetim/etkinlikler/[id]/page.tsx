import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { LiveEventWizard } from '@/components/live-events/live-event-wizard';
import { LIVE_EVENT_WIZARD_STEPS, type LiveEventWizardStep } from '@/lib/live-event-paths';
import { loadManagedLiveEvent } from '@/lib/live-events';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('clubs.manageLiveEvents');
  return { title: t('title'), robots: { index: false } };
}

/**
 * A live event's wizard and lobby (ROADMAP 11.1), one step at a time (`?adim=`). Only the
 * club's admins and owner reach it; an event of another club is not found here.
 */
export default async function LiveEventWizardPage({
  params,
  searchParams,
}: PageProps<'/kulupler/[slug]/yonetim/etkinlikler/[id]'>) {
  const { slug, id } = await params;
  const value = (await searchParams).adim;
  const step: LiveEventWizardStep =
    LIVE_EVENT_WIZARD_STEPS.find((item) => item === value) ?? 'bilgi';
  const event = await loadManagedLiveEvent(id);
  if (!event || event.club.slug !== slug) notFound();
  return <LiveEventWizard key={event.id} slug={slug} initial={event} step={step} />;
}
