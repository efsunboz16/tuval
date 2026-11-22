import { NavigationBar } from 'expo-navigation-bar';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { QueryProvider } from '@/lib/query';
import { SessionProvider, useSession } from '@/lib/session';
import { HOME_OF } from '@/lib/session-state';
import { colors } from '@/theme';

// Fonts are embedded in the build (expo-font plugin, app.config.ts); the splash stays
// until the stored session has been read, so no screen flashes before the right one.
void SplashScreen.preventAutoHideAsync();

/**
 * One group of screens per session status: signed out → welcome screens, welcome step
 * pending → /hosgeldin (the API refuses everything else until then), otherwise the app.
 * When the status changes, Stack.Protected sends the person to that group's home.
 */
function RootStack() {
  const { status } = useSession();

  useEffect(() => {
    if (status !== 'loading') void SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading') return null;
  const home = HOME_OF[status];

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.titanyum },
      }}
    >
      <Stack.Protected guard={status === 'ready'} redirectTo={home}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'signedOut'} redirectTo={home}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'welcome'} redirectTo={home}>
        <Stack.Screen name="hosgeldin" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'unreachable'} redirectTo={home}>
        <Stack.Screen name="baglanti" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        {/* Hidden until a swipe from the bottom edge brings it back for a moment. */}
        <NavigationBar hidden style="dark" />
        <QueryProvider>
          <SessionProvider>
            <RootStack />
          </SessionProvider>
        </QueryProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
