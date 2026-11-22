import Feather from '@expo/vector-icons/Feather';
import { router, Stack } from 'expo-router';
import { Pressable } from 'react-native';

import { UploadFlowProvider } from '@/features/upload/flow';
import { t } from '@/i18n';
import { colors, studio, type } from '@/theme';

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
export const unstable_settings = { initialRouteName: 'index' };

/**
 * The upload flow (ARCHITECTURE.md §9): source → camera → corners → details → send.
 * Camera and corner screens are dark, the studio (DESIGN.md §5.4); the rest is paper.
 */
export default function UploadLayout() {
  return (
    <UploadFlowProvider>
      <Stack
        screenOptions={{
          headerBackTitle: t('common.back'),
          headerShadowVisible: false,
          headerTintColor: colors.payne,
          headerStyle: { backgroundColor: colors.titanyum },
          headerTitleStyle: type('label'),
          contentStyle: { backgroundColor: colors.titanyum },
        }}
      >
        <Stack.Screen
          name="index"
          options={{
            title: t('upload.title'),
            headerRight: () => <CloseButton color={colors.payne} />,
          }}
        />
        <Stack.Screen
          name="kamera"
          options={{ headerShown: false, contentStyle: { backgroundColor: studio.background } }}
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
          name="tara"
          options={{ headerShown: false, contentStyle: { backgroundColor: studio.background } }}
        />
        <Stack.Screen name="baglan" options={{ title: t('upload.connect.title') }} />
        <Stack.Screen name="bilgiler" options={{ title: t('upload.details.title') }} />
        <Stack.Screen
          name="gonder"
          options={{
            title: t('upload.send.title'),
            headerBackVisible: false,
            gestureEnabled: false,
            headerRight: () => <CloseButton color={colors.payne} />,
          }}
        />
      </Stack>
    </UploadFlowProvider>
  );
}
