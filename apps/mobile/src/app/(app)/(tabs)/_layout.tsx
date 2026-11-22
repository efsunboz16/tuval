import Feather from '@expo/vector-icons/Feather';
import { router, Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { t } from '@/i18n';
import { makeStyles, type, useColors } from '@/theme';

type IconName = ComponentProps<typeof Feather>['name'];

function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  const styles = useStyles();
  const c = useColors();
  return (
    <View style={styles.iconBox}>
      <View style={[styles.bar, focused && styles.barActive]} />
      <Feather name={name} size={22} color={focused ? c.text : c.muted} />
    </View>
  );
}

const icon =
  (name: IconName) =>
  ({ focused }: { focused: boolean }) => <TabIcon name={name} focused={focused} />;

/**
 * Five tabs (DESIGN.md §5.4): Akış · Keşfet · Ekle (centre, large, payne) · Kulüpler ·
 * Profil. The active tab is payne with a kadmiyum bar (§6, Sekme).
 */
export default function TabsLayout() {
  const styles = useStyles();
  const c = useColors();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.text,
        tabBarInactiveTintColor: c.muted,
        tabBarLabelStyle: type('small'),
        tabBarStyle: {
          backgroundColor: c.paper,
          borderTopColor: c.cetvel,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: 64,
        },
        sceneStyle: { backgroundColor: c.paper },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.feed'), tabBarIcon: icon('home') }} />
      <Tabs.Screen
        name="kesfet"
        options={{ title: t('tabs.explore'), tabBarIcon: icon('compass') }}
      />
      <Tabs.Screen
        name="ekle"
        // Not a page of its own: the button opens the upload flow over the tabs.
        listeners={{
          tabPress: (event) => {
            event.preventDefault();
            router.push('/yukle');
          },
        }}
        options={{
          title: t('tabs.add'),
          tabBarButton: ({ onPress, accessibilityState }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('tabs.add')}
              accessibilityState={accessibilityState ?? {}}
              onPress={onPress}
              style={styles.addSlot}
            >
              <View style={styles.add}>
                <Feather name="plus" size={28} color={c.paper} />
              </View>
            </Pressable>
          ),
        }}
      />
      <Tabs.Screen
        name="kulupler"
        options={{ title: t('tabs.clubs'), tabBarIcon: icon('users') }}
      />
      <Tabs.Screen name="profil" options={{ title: t('tabs.profile'), tabBarIcon: icon('user') }} />
    </Tabs>
  );
}

const useStyles = makeStyles((c) => ({
  iconBox: { alignItems: 'center', gap: 4 },
  bar: { width: 24, height: 3, marginTop: -6 },
  barActive: { backgroundColor: c.accent },
  addSlot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  add: {
    width: 56,
    height: 56,
    marginTop: -12,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.text,
  },
}));
