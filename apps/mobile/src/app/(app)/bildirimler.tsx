import Feather from '@expo/vector-icons/Feather';
import type { Notification } from '@tuval/shared';
import { router, Stack, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { notificationLine, screenOfNotification } from '@/features/push/notification-line';
import { pushState, turnPushOn, type PushState } from '@/features/push/push';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/dates';
import { useNotifications } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { colors, lines, radius, spacing, type } from '@/theme';

/** Offers pushes once, until the person chooses (here or in the settings). */
function PushOffer({ onChosen }: { onChosen: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.offer}>
      <Text style={styles.offerTitle}>{t('notifications.ask.title')}</Text>
      <Text style={styles.body}>{t('notifications.ask.body')}</Text>
      <Button
        disabled={busy}
        onPress={() => {
          setBusy(true);
          void turnPushOn().finally(() => {
            setBusy(false);
            onChosen();
          });
        }}
      >
        {busy ? t('notifications.push.working') : t('notifications.ask.action')}
      </Button>
    </View>
  );
}

function Row({ notification, unread }: { notification: Notification; unread: boolean }) {
  const { key, values } = notificationLine(notification);
  const screen = screenOfNotification(notification);
  const content = (
    <>
      {unread ? <View style={styles.dot} accessibilityLabel={t('notifications.unread')} /> : null}
      <View style={styles.rowText}>
        <Text style={styles.line}>{t(key, values)}</Text>
        <Text style={styles.meta}>{formatDateTime(notification.createdAt)}</Text>
      </View>
      {screen ? <Feather name="chevron-right" size={20} color={colors.grafit} /> : null}
    </>
  );
  if (!screen) return <View style={[styles.row, unread && styles.unread]}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(screen as Href)}
      style={({ pressed }) => [styles.row, unread && styles.unread, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

/**
 * Bildirimler (ROADMAP 8.8), the web's /panel/bildirimler: newest first, the unread ones
 * marked for this visit. Opening the list counts as reading them all, as on the web.
 */
export default function NotificationsScreen() {
  const { refreshMe } = useSession();
  const notifications = useNotifications();
  const [push, setPush] = useState<PushState | null>(null);
  /** Unread when the list first came in; they stay marked while the screen is open. */
  const [unread, setUnread] = useState<Set<string> | null>(null);
  const marking = useRef(false);

  const readPush = useCallback(() => {
    void pushState().then(setPush, () => setPush(null));
  }, []);
  useFocusEffect(readPush);

  const first = notifications.data?.pages[0];
  useEffect(() => {
    if (!first || unread !== null) return;
    setUnread(new Set(first.items.filter((item) => !item.read).map((item) => item.id)));
    if (first.unreadCount > 0 && !marking.current) {
      marking.current = true;
      void api.notifications.read
        .$post({ json: { all: true } })
        .then(() => refreshMe())
        .catch(() => undefined);
    }
  }, [first, unread, refreshMe]);

  const items = notifications.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Screen underHeader>
      <Stack.Screen
        options={{
          title: t('notifications.title'),
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('notifications.settings')}
              hitSlop={8}
              onPress={() => router.push('/ayarlar/bildirimler')}
            >
              <Feather name="settings" size={22} color={colors.payne} />
            </Pressable>
          ),
        }}
      />
      {push === 'unset' ? <PushOffer onChosen={readPush} /> : null}
      {!notifications.data ? (
        notifications.isError ? (
          <LoadError onRetry={() => void notifications.refetch()} />
        ) : (
          <Skeleton rows={3} />
        )
      ) : items.length === 0 ? (
        <EmptyState>{t('notifications.empty')}</EmptyState>
      ) : (
        <View>
          {items.map((item) => (
            <Row key={item.id} notification={item} unread={unread?.has(item.id) ?? false} />
          ))}
          {notifications.hasNextPage ? (
            <Button
              variant="outline"
              disabled={notifications.isFetchingNextPage}
              onPress={() => void notifications.fetchNextPage()}
            >
              {t('notifications.more')}
            </Button>
          ) : null}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  offer: {
    gap: spacing[2],
    padding: spacing[3],
    borderRadius: radius.control,
    backgroundColor: colors.gesso,
  },
  offerTitle: { ...type('title'), fontSize: 18, color: colors.payne },
  body: { ...type('body'), color: colors.payne },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 56,
    paddingVertical: spacing[2],
    borderTopWidth: 1,
    borderColor: lines.cetvel,
  },
  unread: { backgroundColor: colors.gesso, paddingHorizontal: spacing[2] },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.kadmiyum },
  pressed: { opacity: 0.7 },
  rowText: { flex: 1, gap: 2 },
  line: { ...type('body'), color: colors.payne },
  meta: { ...type('small'), color: colors.grafit },
});
