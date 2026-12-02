import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { Room } from '@/components/live-events/room';
import { liveEventPath } from '@/lib/live-event-paths';
import { loadLiveEvent } from '@/lib/live-events';

export async function generateMetadata({
  params,
}: PageProps<'/etkinlikler/[slug]/oda'>): Promise<Metadata> {
  const { slug } = await params;
  const event = await loadLiveEvent(slug);
  const t = await getTranslations('liveEvents.room');
  return {
    title: event ? t('metaTitle', { title: event.title }) : t('title'),
    robots: { index: false },
  };
}

/**
 * A participant's room on their phone (ROADMAP 11.8, EVENTS.md §4): the whole screen for
 * the evening, from the wait in the lobby to their place. Only those in the event; anyone
 * else goes to the event's page, where they can join.
 */
export default async function LiveEventRoomPage({ params }: PageProps<'/etkinlikler/[slug]/oda'>) {
  const { slug } = await params;
  const event = await loadLiveEvent(slug);
  if (!event || event.status === 'draft') notFound();
  if (!event.viewer.joined) redirect(liveEventPath(event.slug));
  return <Room eventId={event.id} slug={event.slug} title={event.title} />;
}
