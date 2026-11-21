import { Stack } from 'expo-router';

import { t } from '@/i18n';
import { colors, type } from '@/theme';

/** Signed-in screens: the tabs, and the pages they open on top with a back button. */
export default function AppLayout() {
  return (
    <Stack
      screenOptions={{
        title: '',
        headerBackTitle: t('common.back'),
        headerShadowVisible: false,
        headerTintColor: colors.payne,
        headerStyle: { backgroundColor: colors.titanyum },
        headerTitleStyle: type('label'),
        contentStyle: { backgroundColor: colors.titanyum },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
    </Stack>
  );
}
