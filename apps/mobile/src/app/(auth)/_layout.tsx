import { Stack } from 'expo-router';

import { colors, type } from '@/theme';

/** Signed-out screens. The landing has no header; the forms get a back button. */
export default function AuthLayout() {
  return (
    <Stack
      screenOptions={{
        title: '',
        headerShadowVisible: false,
        headerTintColor: colors.payne,
        headerStyle: { backgroundColor: colors.titanyum },
        headerTitleStyle: type('label'),
        contentStyle: { backgroundColor: colors.titanyum },
      }}
    >
      <Stack.Screen name="karsilama" options={{ headerShown: false }} />
    </Stack>
  );
}
