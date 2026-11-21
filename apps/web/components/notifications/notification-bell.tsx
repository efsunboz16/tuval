'use client';

import { BellIcon } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { NOTIFICATIONS_PATH } from '@/components/shell/nav-items';
import { cn } from '@/lib/utils';

/** Sent by the notifications page once it has marked everything read. */
export const NOTIFICATIONS_READ_EVENT = 'tuval:notifications-read';

/**
 * The header's bell (ROADMAP 6.8): the unread count from the session, as of this page.
 * It goes to zero at once when the notifications page marks them read; otherwise the next
 * page brings the new count (no polling).
 */
export function NotificationBell({ unread }: { unread: number }) {
  const t = useTranslations('header');
  const [count, setCount] = useState(unread);

  useEffect(() => {
    const clear = () => setCount(0);
    window.addEventListener(NOTIFICATIONS_READ_EVENT, clear);
    return () => window.removeEventListener(NOTIFICATIONS_READ_EVENT, clear);
  }, []);

  const shown = Math.min(count, unread);
  return (
    <Link
      href={NOTIFICATIONS_PATH}
      data-slot="notification-bell"
      data-unread={shown}
      aria-label={t('notificationsUnread', { count: shown })}
      className="relative grid size-10 place-items-center rounded-full text-foreground transition-colors duration-(--duration-quick) ease-standard hover:bg-muted focus-visible:focus-ring"
    >
      <BellIcon aria-hidden className="size-5" />
      {shown > 0 ? (
        <span
          aria-hidden
          className={cn(
            'absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-kadmiyum px-1 text-[0.625rem] leading-none font-semibold text-payne',
          )}
        >
          {shown > 99 ? '99+' : shown}
        </span>
      ) : null}
    </Link>
  );
}
