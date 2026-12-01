// What the phone shows for pushes and in-app notifications (ROADMAP 8.8): the line of each
// notification, as on the web (`notifications.line.*`), and where tapping one leads.
import { notificationAppPath, pushDataSchema, type Notification } from '@tuval/shared';

import type { MessageKey } from '@/i18n';

/** The list's line: a message and its values. */
export function notificationLine(notification: Notification): {
  key: MessageKey;
  values: Record<string, string>;
} {
  const n = notification;
  switch (n.type) {
    case 'club.post_published':
      return {
        key: 'notifications.line.postPublished',
        values: { club: n.payload.clubName, title: n.payload.postTitle },
      };
    case 'club.join_requested':
      return {
        key: 'notifications.line.joinRequested',
        values: { name: n.payload.name, club: n.payload.clubName },
      };
    case 'competition.deadline_soon':
      return {
        key: n.payload.entered
          ? 'notifications.line.deadlineSoon'
          : 'notifications.line.deadlineSoonOpen',
        values: { title: n.payload.competitionTitle },
      };
    case 'competition.results':
      return n.payload.award
        ? {
            key: 'notifications.line.resultsAward',
            values: { title: n.payload.competitionTitle, award: n.payload.award },
          }
        : { key: 'notifications.line.results', values: { title: n.payload.competitionTitle } };
    case 'live_event.results':
      return n.payload.rank
        ? {
            key: 'notifications.line.liveResultsPlace',
            values: { title: n.payload.eventTitle, rank: String(n.payload.rank) },
          }
        : { key: 'notifications.line.liveResults', values: { title: n.payload.eventTitle } };
    case 'invite.accepted':
      return {
        key: 'notifications.line.inviteAccepted',
        values: { name: n.payload.name, club: n.payload.clubName },
      };
    case 'artwork.processed':
      return {
        key: 'notifications.line.artworkProcessed',
        values: { title: n.payload.artworkTitle },
      };
    case 'artwork.failed':
      return { key: 'notifications.line.artworkFailed', values: { title: n.payload.artworkTitle } };
    case 'report.resolved':
      return {
        key:
          n.payload.outcome === 'resolved'
            ? 'notifications.line.reportResolved'
            : 'notifications.line.reportRejected',
        values: {},
      };
  }
}

export const NOTIFICATIONS_PATH = '/bildirimler';

/** The screen a notification in the list opens: its subject, or nothing (null). */
export function screenOfNotification(notification: Notification): string | null {
  const path = notificationAppPath(notification);
  return path === null ? null : `/${path}`;
}

/**
 * The screen a tapped push opens, from the data it carries. Anything unreadable, and a
 * notification with no subject, opens the list.
 */
export function screenOfPush(data: unknown): { path: string; notificationId: string | null } {
  const parsed = pushDataSchema.safeParse(data);
  if (!parsed.success) return { path: NOTIFICATIONS_PATH, notificationId: null };
  const { path, notificationId } = parsed.data;
  // Only an app path: no scheme, no host, nothing that climbs out.
  const safe = path !== null && /^[\w%-]+(\/[\w%-]+)*$/.test(path);
  return { path: safe ? `/${path}` : NOTIFICATIONS_PATH, notificationId };
}
