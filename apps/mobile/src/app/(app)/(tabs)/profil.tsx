import Feather from '@expo/vector-icons/Feather';
import { router, type Href } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { PortfolioScreen } from '@/components/portfolio/portfolio-screen';
import { t, type MessageKey } from '@/i18n';
import { useSession } from '@/lib/session';
import { radius, spacing, type, walls, type WallTheme } from '@/theme';

const ACTIONS: { icon: ComponentProps<typeof Feather>['name']; label: MessageKey; href: Href }[] = [
  { icon: 'user', label: 'manage.entry.profile', href: '/duzenle/profil' },
  { icon: 'list', label: 'manage.entry.artworks', href: '/duzenle/eserler' },
  { icon: 'layout', label: 'manage.entry.wall', href: '/duzenle/duvar' },
  { icon: 'bell', label: 'manage.entry.notifications', href: '/bildirimler' },
  { icon: 'moon', label: 'manage.entry.appearance', href: '/ayarlar/gorunum' },
];

/** The owner's way into editing (ROADMAP 8.6), above the page as visitors see it. */
function EditBar({ theme, unread }: { theme: WallTheme; unread: number }) {
  return (
    <View style={styles.bar}>
      {ACTIONS.map((action) => (
        <Pressable
          key={action.label}
          accessibilityRole="button"
          {...(action.href === '/bildirimler' && unread > 0
            ? {
                accessibilityLabel: t('notifications.unreadLabel', {
                  label: t(action.label),
                  count: unread,
                }),
              }
            : {})}
          onPress={() => router.push(action.href)}
          style={({ pressed }) => [
            styles.action,
            { borderColor: theme.text },
            pressed && styles.pressed,
          ]}
        >
          <Feather name={action.icon} size={16} color={theme.text} />
          <Text style={[styles.actionText, { color: theme.text }]}>
            {t(action.label)}
            {action.href === '/bildirimler' && unread > 0
              ? ` (${unread > 99 ? '99+' : unread})`
              : ''}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Profil: your own portfolio as visitors see it, the ways into editing it, and sign-out. */
export default function OwnProfileScreen() {
  const { me, signOut } = useSession();
  const [leaving, setLeaving] = useState(false);

  const footer = (
    <View style={styles.footer}>
      {me?.portfolio.status === 'draft' ? (
        <FormMessage tone="success">{t('profile.draftNote')}</FormMessage>
      ) : null}
      <Button
        variant="outline"
        disabled={leaving}
        onPress={() => {
          setLeaving(true);
          void signOut();
        }}
      >
        {leaving ? t('profile.signingOut') : t('profile.signOut')}
      </Button>
    </View>
  );

  return (
    <SafeAreaView
      style={[styles.page, { backgroundColor: walls[me?.portfolio.wall ?? 'gesso'].background }]}
      edges={['top']}
    >
      {me ? (
        <PortfolioScreen
          username={me.profile.username}
          header={<EditBar theme={walls[me.portfolio.wall]} unread={me.unreadNotifications} />}
          footer={footer}
        />
      ) : (
        <View style={styles.footer}>{footer}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  footer: { gap: spacing[2] },
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingTop: spacing[3],
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    minHeight: 44,
    paddingHorizontal: spacing[3],
    borderWidth: 1,
    borderRadius: radius.control,
  },
  actionText: { ...type('label') },
  pressed: { opacity: 0.7 },
});
