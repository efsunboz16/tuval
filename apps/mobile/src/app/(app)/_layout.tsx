import { Stack } from 'expo-router';

import { CrashScreen } from '@/components/error-screen';
import { PendingLinkOpener } from '@/components/pending-link-opener';
import { PushRunner } from '@/features/push/push-runner';
import { UploadQueueRunner } from '@/features/upload/runner';
import { t } from '@/i18n';
import { type, useColors } from '@/theme';

/**
 * Signed-in screens: the tabs, and the pages they open on top with a back button. The
 * upload queue and the push handling run here, so they work whichever screen is open.
 */
/** A screen that throws shows a retry instead of a blank page; the session stays. */
export const ErrorBoundary = CrashScreen;

export default function AppLayout() {
  const c = useColors();

  return (
    <>
      <UploadQueueRunner />
      <PendingLinkOpener />
      <PushRunner />
      <Stack
        screenOptions={{
          title: '',
          headerBackTitle: t('common.back'),
          headerShadowVisible: false,
          headerTintColor: c.text,
          headerStyle: { backgroundColor: c.paper },
          headerTitleStyle: type('label'),
          contentStyle: { backgroundColor: c.paper },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* The upload flow opens over the tabs (ARCHITECTURE.md §9) with its own stack. */}
        <Stack.Screen
          name="yukle"
          options={{ headerShown: false, presentation: 'fullScreenModal' }}
        />
        <Stack.Screen name="katil/[token]" options={{ title: t('invite.title') }} />
        {/* Picking one's own works opens over the club or competition page. */}
        <Stack.Screen
          name="kulupler/galeri/[slug]"
          options={{ presentation: 'modal', title: t('clubs.gallery.pickerTitle') }}
        />
        <Stack.Screen
          name="kulupler/yonetim/[slug]"
          options={{ title: t('clubManage.hub.title') }}
        />
        <Stack.Screen
          name="yarismalar/katil/[id]"
          options={{ presentation: 'modal', title: t('competitions.enter.title') }}
        />
        <Stack.Screen
          name="kod-okut"
          options={{ headerShown: false, presentation: 'fullScreenModal' }}
        />
      </Stack>
    </>
  );
}
