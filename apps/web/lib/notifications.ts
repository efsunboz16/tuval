import type { Notification } from '@tuval/shared';

import { api } from '@/lib/api';
import { clubMembersManagePath } from '@/lib/club-paths';
import { competitionPath } from '@/lib/competition-paths';
import { liveEventPath } from '@/lib/live-event-paths';
import { artworkPath, postPath } from '@/lib/paths';
import { requestCookieHeader } from '@/lib/session';

/** In-app notifications (ROADMAP 6.8): always the viewer's own, never cached. */
export async function loadNotifications(cursor: string | null) {
  const cookie = await requestCookieHeader();
  const res = await api.notifications.$get(
    { query: cursor ? { cursor } : {} },
    { headers: { cookie }, init: { cache: 'no-store' } },
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401) return null;
  throw new Error(`GET /notifications failed with ${status}`);
}

/** Where a notification leads; null when there is nowhere to go. */
export function notificationHref(notification: Notification): string | null {
  switch (notification.type) {
    case 'club.post_published':
      return postPath(notification.payload.postSlug);
    case 'club.join_requested':
    case 'invite.accepted':
      return clubMembersManagePath(notification.payload.clubSlug);
    case 'competition.deadline_soon':
    case 'competition.results':
      return competitionPath(notification.payload.competitionSlug);
    case 'live_event.results':
      return liveEventPath(notification.payload.eventSlug);
    case 'artwork.processed':
      return artworkPath(notification.payload.username, notification.payload.artworkSlug);
    case 'artwork.failed':
      return '/panel/eserler';
    case 'report.resolved':
      return null;
  }
}
