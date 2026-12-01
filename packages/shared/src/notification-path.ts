import type { Notification } from './schemas/notification';

/**
 * Where a notification leads in the mobile app (ROADMAP 8.8): an Expo Router path without
 * the scheme, e.g. `kulupler/islak-kagit`. The push carries it, and the in-app list opens
 * the same place. Null: nothing to open (the list itself is the place).
 */
export function notificationAppPath(
  notification: Pick<Notification, 'type' | 'payload'>,
): string | null {
  const part = encodeURIComponent;
  const n = notification as Notification;
  switch (n.type) {
    case 'club.post_published':
      return `magazin/${part(n.payload.postSlug)}`;
    case 'club.join_requested':
      return `kulupler/yonetim/uyeler/${part(n.payload.clubSlug)}`;
    case 'competition.deadline_soon':
    case 'competition.results':
      return `yarismalar/${part(n.payload.competitionSlug)}`;
    case 'live_event.results':
      return `etkinlikler/${part(n.payload.eventSlug)}`;
    case 'invite.accepted':
      return `kulupler/${part(n.payload.clubSlug)}`;
    case 'artwork.processed':
      return `u/${part(n.payload.username)}/${part(n.payload.artworkSlug)}`;
    case 'artwork.failed':
      return 'duzenle/eserler';
    case 'report.resolved':
      return null;
  }
}
