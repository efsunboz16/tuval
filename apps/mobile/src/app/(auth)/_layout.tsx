import { Stack } from 'expo-router';

import { type, useColors } from '@/theme';

/** Signed-out screens. The landing has no header; the forms get a back button. */
export default function AuthLayout() {
  const c = useColors();

  return (
    <Stack
      screenOptions={{
        title: '',
        headerShadowVisible: false,
        headerTintColor: c.text,
        headerStyle: { backgroundColor: c.paper },
        headerTitleStyle: type('label'),
        contentStyle: { backgroundColor: c.paper },
      }}
    >
      <Stack.Screen name="karsilama" options={{ headerShown: false }} />
    </Stack>
  );
}
