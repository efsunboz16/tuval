import type { Notification } from '@tuval/shared';
import {
  BellIcon,
  HourglassIcon,
  ImageIcon,
  ImageOffIcon,
  NewspaperIcon,
  TrophyIcon,
  UserPlusIcon,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';

import { MarkNotificationsRead } from '@/components/notifications/mark-read';
import { NOTIFICATIONS_PATH } from '@/components/shell/nav-items';
import { EmptyState } from '@/components/ui/empty-state';
import { loadNotifications, notificationHref } from '@/lib/notifications';
import { cn } from '@/lib/utils';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('notifications');
  return { title: t('title'), robots: { index: false } };
}

const ICON: Record<Notification['type'], LucideIcon> = {
  'club.post_published': NewspaperIcon,
  'club.join_requested': UserPlusIcon,
  'competition.deadline_soon': HourglassIcon,
  'competition.results': TrophyIcon,
  'live_event.results': TrophyIcon,
  'invite.accepted': UserPlusIcon,
  'artwork.processed': ImageIcon,
  'artwork.failed': ImageOffIcon,
  'report.resolved': BellIcon,
};

/**
 * One's notifications (ROADMAP 6.8), newest first. The unread ones are highlighted on this
 * visit, then all are marked read; older ones follow page by page (`?devam=`).
 */
export default async function NotificationsPage({ searchParams }: PageProps<'/panel/bildirimler'>) {
  const value = (await searchParams).devam;
  const cursor = typeof value === 'string' ? value : null;
  const page = await loadNotifications(cursor);
  if (!page) notFound();
  const t = await getTranslations('notifications');

  return (
    <>
      <div className="grid gap-3">
        <h1 className="type-h2">{t('title')}</h1>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>
      <MarkNotificationsRead unread={page.unreadCount} />
      {page.items.length === 0 ? (
        <EmptyState>{t('empty')}</EmptyState>
      ) : (
        <ul data-slot="notifications" className="grid border-t border-cetvel">
          {page.items.map((notification) => (
            <li key={notification.id} className="border-b border-cetvel">
              <NotificationLine notification={notification} />
            </li>
          ))}
        </ul>
      )}
      <nav className="flex flex-wrap gap-6 type-label">
        {cursor ? (
          <Link href={NOTIFICATIONS_PATH} className="underline underline-offset-4">
            {t('newest')}
          </Link>
        ) : null}
        {page.nextCursor ? (
          <Link
            href={`${NOTIFICATIONS_PATH}?devam=${page.nextCursor}`}
            className="underline underline-offset-4"
          >
            {t('older')}
          </Link>
        ) : null}
      </nav>
    </>
  );
}

async function NotificationLine({ notification }: { notification: Notification }) {
  const t = await getTranslations('notifications');
  const format = await getFormatter();
  const Icon = ICON[notification.type];
  const href = notificationHref(notification);
  const text = lineOf(notification, t);
  const when = new Date(notification.createdAt);

  return (
    <article
      data-slot="notification"
      data-type={notification.type}
      data-read={notification.read}
      className={cn(
        'relative grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-3 py-4 has-[a:focus-visible]:focus-ring',
        !notification.read && 'bg-gesso -mx-3 px-3',
      )}
    >
      <span
        aria-hidden
        className="grid size-10 place-items-center rounded-full border border-cetvel bg-background"
      >
        <Icon className="size-4" />
      </span>
      <div className="grid gap-1">
        <p className="type-body">
          {!notification.read ? <span className="sr-only">{t('unread')}: </span> : null}
          {href ? (
            <Link
              href={href}
              className="after:absolute after:inset-0 hover:underline hover:underline-offset-4 focus-visible:shadow-none"
            >
              {text}
            </Link>
          ) : (
            text
          )}
        </p>
        <time dateTime={notification.createdAt} className="type-meta text-muted-foreground">
          {format.relativeTime(when)}
        </time>
      </div>
      {!notification.read ? (
        <span aria-hidden className="absolute top-5 right-0 size-2 rounded-full bg-kadmiyum" />
      ) : null}
    </article>
  );
}

type Translate = Awaited<ReturnType<typeof getTranslations<'notifications'>>>;

/** The line, in the person's words, from what the notification carries. */
function lineOf(notification: Notification, t: Translate): string {
  switch (notification.type) {
    case 'club.post_published':
      return t('line.postPublished', {
        club: notification.payload.clubName,
        title: notification.payload.postTitle,
      });
    case 'club.join_requested':
      return t('line.joinRequested', {
        name: notification.payload.name,
        club: notification.payload.clubName,
      });
    case 'competition.deadline_soon':
      return t(notification.payload.entered ? 'line.deadlineSoon' : 'line.deadlineSoonOpen', {
        title: notification.payload.competitionTitle,
      });
    case 'competition.results':
      return notification.payload.award
        ? t('line.resultsAward', {
            title: notification.payload.competitionTitle,
            award: notification.payload.award,
          })
        : t('line.results', { title: notification.payload.competitionTitle });
    case 'live_event.results':
      return notification.payload.rank
        ? t('line.liveResultsPlace', {
            title: notification.payload.eventTitle,
            rank: notification.payload.rank,
          })
        : t('line.liveResults', { title: notification.payload.eventTitle });
    case 'invite.accepted':
      return t('line.inviteAccepted', {
        name: notification.payload.name,
        club: notification.payload.clubName,
      });
    case 'artwork.processed':
      return t('line.artworkProcessed', { title: notification.payload.artworkTitle });
    case 'artwork.failed':
      return t('line.artworkFailed', { title: notification.payload.artworkTitle });
    case 'report.resolved':
      return t(
        notification.payload.outcome === 'resolved' ? 'line.reportResolved' : 'line.reportRejected',
      );
  }
}
