import { NavigationBar } from 'expo-navigation-bar';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { CrashScreen } from '@/components/error-screen';
import { QueryProvider } from '@/lib/query';
import { SessionProvider, useSession } from '@/lib/session';
import { HOME_OF } from '@/lib/session-state';
import { restoreSchemePreference, useColors, useScheme } from '@/theme';

// Fonts are embedded in the build (expo-font plugin, app.config.ts); the splash stays
// until the stored session has been read, so no screen flashes before the right one.
void SplashScreen.preventAutoHideAsync();
// The chosen scheme (Ayarlar → Görünüm) is applied before the splash goes, too.
const schemeRestored = restoreSchemePreference().catch(() => undefined);

/**
 * One group of screens per session status: signed out → welcome screens, welcome step
 * pending → /hosgeldin (the API refuses everything else until then), otherwise the app.
 * When the status changes, Stack.Protected sends the person to that group's home.
 */
function RootStack() {
  const c = useColors();
  const { status } = useSession();

  useEffect(() => {
    if (status !== 'loading') void schemeRestored.then(() => SplashScreen.hideAsync());
  }, [status]);

  // The window behind the screens, seen during transitions and the keyboard.
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.paper);
  }, [c.paper]);

  if (status === 'loading') return null;
  const home = HOME_OF[status];

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: c.paper },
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

/** Anything that throws outside the signed-in screens lands here. */
export const ErrorBoundary = CrashScreen;

export default function RootLayout() {
  const scheme = useScheme();
  const bars = scheme === 'dark' ? 'light' : 'dark';
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style={bars} />
        {/* Hidden until a swipe from the bottom edge brings it back for a moment. */}
        <NavigationBar hidden style={bars} />
        <QueryProvider>
          <SessionProvider>
            <RootStack />
          </SessionProvider>
        </QueryProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
