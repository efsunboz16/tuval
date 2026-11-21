import { Stack } from 'expo-router';

import { colors } from '@/theme';

/** Signed-in screens. The tabs replace this stack in ROADMAP 8.3. */
export default function AppLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.titanyum } }}
    />
  );
}
