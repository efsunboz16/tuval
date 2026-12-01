import Feather from '@expo/vector-icons/Feather';
import { router, Stack } from 'expo-router';
import { Pressable } from 'react-native';

import { UploadFlowProvider } from '@/features/upload/flow';
import { t } from '@/i18n';
import { studio, type, useColors } from '@/theme';

function CloseButton({ color }: { color: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('upload.close')}
      hitSlop={12}
      onPress={() => router.dismissTo('/')}
    >
      <Feather name="x" size={24} color={color} />
    </Pressable>
  );
}

/** A link straight to a later step (connecting from a QR code) still has the source below. */
export const unstable_settings = { anchor: 'index' };

/**
 * The upload flow (ARCHITECTURE.md §9): source → camera → details → the server's review
 * (or corners on the phone) → send. Camera, review and corner screens are dark, the
 * studio (DESIGN.md §5.4); the rest is paper.
 */
export default function UploadLayout() {
  const c = useColors();

  return (
    <UploadFlowProvider>
      <Stack
        screenOptions={{
          headerBackTitle: t('common.back'),
          headerShadowVisible: false,
          headerTintColor: c.text,
          headerStyle: { backgroundColor: c.paper },
          headerTitleStyle: type('label'),
          contentStyle: { backgroundColor: c.paper },
        }}
      >
        <Stack.Screen
          name="index"
          options={{
            title: t('upload.title'),
            headerRight: () => <CloseButton color={c.text} />,
          }}
        />
        <Stack.Screen
          name="kamera"
          options={{ headerShown: false, contentStyle: { backgroundColor: studio.background } }}
        />
        <Stack.Screen
          name="ipuclari"
          options={{
            title: t('upload.tips.title'),
            presentation: 'modal',
            headerTintColor: studio.text,
            headerStyle: { backgroundColor: studio.background },
            contentStyle: { backgroundColor: studio.background },
          }}
        />
        <Stack.Screen
          name="duzenle"
          options={{
            title: t('upload.edit.title'),
            headerTintColor: studio.text,
            headerStyle: { backgroundColor: studio.background },
            contentStyle: { backgroundColor: studio.background },
          }}
        />
        <Stack.Screen
          name="incele"
          options={{
            title: t('upload.review.title'),
            headerTintColor: studio.text,
            headerStyle: { backgroundColor: studio.background },
            contentStyle: { backgroundColor: studio.background },
          }}
        />
        <Stack.Screen
          name="tara"
          options={{ headerShown: false, contentStyle: { backgroundColor: studio.background } }}
        />
        <Stack.Screen name="baglan" options={{ title: t('upload.connect.title') }} />
        <Stack.Screen name="etkinlik" options={{ title: t('liveEvents.send.title') }} />
        <Stack.Screen name="bilgiler" options={{ title: t('upload.details.title') }} />
        <Stack.Screen
          name="gonder"
          options={{
            title: t('upload.send.title'),
            headerBackVisible: false,
            gestureEnabled: false,
            headerRight: () => <CloseButton color={c.text} />,
          }}
        />
      </Stack>
    </UploadFlowProvider>
  );
}
