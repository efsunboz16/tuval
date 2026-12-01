import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { Stage } from '@/components/live-events/stage';
import { loadLiveEvent } from '@/lib/live-events';

export async function generateMetadata({
  params,
}: PageProps<'/etkinlikler/[slug]/sahne'>): Promise<Metadata> {
  const { slug } = await params;
  const event = await loadLiveEvent(slug);
  const t = await getTranslations('liveEvents.stage');
  return {
    title: event ? t('metaTitle', { title: event.title }) : t('title'),
    robots: { index: false },
  };
}

/**
 * A live event's stage for the projector (ROADMAP 11.4, EVENTS.md §4): only those who run
 * it, signed in on the projector's computer (§11.8); everyone else finds nothing here.
 */
export default async function LiveEventStagePage({
  params,
}: PageProps<'/etkinlikler/[slug]/sahne'>) {
  const { slug } = await params;
  const event = await loadLiveEvent(slug);
  if (!event?.viewer.manages || event.status === 'draft') notFound();
  return (
    <Stage
      eventId={event.id}
      slug={event.slug}
      title={event.title}
      slideSeconds={event.settings.slideSeconds}
    />
  );
}
