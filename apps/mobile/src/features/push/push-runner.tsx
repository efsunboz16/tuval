import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { api } from '@/lib/api';
import { refreshNotifications } from '@/lib/queries';
import { useSession } from '@/lib/session';

import { isActiveLiveEvent } from '../live-events/active-event';
import { screenOfPush } from './notification-line';
import { syncPush } from './push';

// A push that arrives while the app is open still shows as a banner, unless it is about
// the live event whose screen is open (its vote is already showing).
Notifications.setNotificationHandler({
  handleNotification: (notification) => {
    const data = notification.request.content.data as { liveEventId?: unknown } | null;
    const shown = !isActiveLiveEvent(data?.liveEventId);
    return Promise.resolve({
      shouldShowBanner: shown,
      shouldShowList: shown,
      shouldPlaySound: shown,
      shouldSetBadge: false,
    });
  },
});

/** Pushes already opened; the last response outlives a remount of the signed-in screens. */
const handled = new Set<string>();

/**
 * Pushes while signed in (ROADMAP 8.8): the phone's token is handed over again whenever
 * the app comes to the front, a push that arrives refreshes the list and the unread
 * count, and a tapped push opens what it is about, also when it started the app.
 */
export function PushRunner() {
  const { refreshMe } = useSession();
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    void syncPush();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncPush();
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener(() => {
      void refreshNotifications();
      void refreshMe();
    });
    return () => subscription.remove();
  }, [refreshMe]);

  useEffect(() => {
    if (!response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const key = response.notification.request.identifier;
    if (handled.has(key)) return;
    handled.add(key);
    const { path, notificationId } = screenOfPush(response.notification.request.content.data);
    router.push(path as Href);
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    if (notificationId) {
      void api.notifications.read
        .$post({ json: { ids: [notificationId] } })
        .then(() => Promise.all([refreshNotifications(), refreshMe()]))
        .catch(() => undefined);
    }
  }, [response, refreshMe]);

  return null;
}
