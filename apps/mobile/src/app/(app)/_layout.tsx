import { Stack } from 'expo-router';

import { PendingLinkOpener } from '@/components/pending-link-opener';
import { PushRunner } from '@/features/push/push-runner';
import { UploadQueueRunner } from '@/features/upload/runner';
import { t } from '@/i18n';
import { colors, type } from '@/theme';

/**
 * Signed-in screens: the tabs, and the pages they open on top with a back button. The
 * upload queue and the push handling run here, so they work whichever screen is open.
 */
export default function AppLayout() {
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
          headerTintColor: colors.payne,
          headerStyle: { backgroundColor: colors.titanyum },
          headerTitleStyle: type('label'),
          contentStyle: { backgroundColor: colors.titanyum },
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
