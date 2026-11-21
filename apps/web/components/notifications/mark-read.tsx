'use client';

import { useEffect } from 'react';

import { api } from '@/lib/api';

import { NOTIFICATIONS_READ_EVENT } from './notification-bell';

/**
 * Marks everything read once the list has been shown (ROADMAP 6.8). The page keeps the
 * unread ones highlighted for this visit; the header's bell goes to zero at once.
 */
export function MarkNotificationsRead({ unread }: { unread: number }) {
  useEffect(() => {
    if (unread === 0) return;
    void api.notifications.read
      .$post({ json: { all: true } })
      .then((res) => {
        if (res.ok) window.dispatchEvent(new Event(NOTIFICATIONS_READ_EVENT));
      })
      .catch(() => undefined);
  }, [unread]);
  return null;
}
