import Feather from '@expo/vector-icons/Feather';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { impactAsync, ImpactFeedbackStyle } from 'expo-haptics';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { t } from '@/i18n';
import { parseAppLink, screenOf } from '@/lib/app-link';
import { radius, spacing, studio, type } from '@/theme';

/**
 * "Web'e bağlan": reads the QR code of the web's "Eser ekle" dialog with the camera
 * (expo-camera's barcode scanner) on the dark studio. A club invite code works too.
 */
export default function ScanScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [notOurs, setNotOurs] = useState(false);
  const handled = useRef(false);
  const lastIgnored = useRef<string | null>(null);

  function onScanned({ data }: BarcodeScanningResult) {
    if (handled.current) return;
    const link = parseAppLink(data);
    if (!link) {
      // The same foreign code is reported many times a second; say it once.
      if (lastIgnored.current !== data) {
        lastIgnored.current = data;
        setNotOurs(true);
      }
      return;
    }
    handled.current = true;
    void impactAsync(ImpactFeedbackStyle.Medium).catch(() => undefined);
    if (link.kind === 'upload') {
      router.replace({ pathname: '/yukle/baglan', params: { token: link.token } });
    } else {
      router.dismissTo('/');
      router.push(screenOf(link));
    }
  }

  if (!permission) return <View style={styles.page} />;

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.page, styles.centered]}>
        <Text style={styles.message}>{t('upload.scan.permission')}</Text>
        {permission.canAskAgain ? (
          <Button onPress={() => void requestPermission()}>{t('upload.camera.allow')}</Button>
        ) : (
          <Button onPress={() => void Linking.openSettings()}>
            {t('upload.camera.openSettings')}
          </Button>
        )}
        <Button variant="link" onPress={() => router.back()}>
          <Text style={styles.message}>{t('common.back')}</Text>
        </Button>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.page}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={onScanned}
      />
      <SafeAreaView style={styles.chrome} edges={['top', 'bottom']} pointerEvents="box-none">
        <View style={styles.top}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('upload.close')}
            hitSlop={12}
            onPress={() => router.back()}
            style={styles.round}
          >
            <Feather name="x" size={24} color={studio.text} />
          </Pressable>
        </View>
        <View style={styles.frame} accessibilityElementsHidden importantForAccessibility="no" />
        <View style={styles.bottom} accessibilityLiveRegion="polite">
          <Text style={styles.title} accessibilityRole="header">
            {t('upload.scan.title')}
          </Text>
          <Text style={styles.message}>
            {notOurs ? t('upload.scan.notOurs') : t('upload.scan.lead')}
          </Text>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: studio.background },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[3],
    padding: spacing[4],
  },
  chrome: { flex: 1, justifyContent: 'space-between' },
  top: { flexDirection: 'row', justifyContent: 'flex-end', padding: spacing[3] },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 34, 51, 0.6)',
  },
  frame: {
    alignSelf: 'center',
    width: 240,
    height: 240,
    borderWidth: 2,
    borderColor: studio.text,
    borderRadius: radius.control,
  },
  bottom: {
    gap: spacing[2],
    margin: spacing[3],
    padding: spacing[3],
    borderRadius: radius.dialog,
    backgroundColor: studio.surface,
  },
  title: { ...type('h3'), color: studio.text },
  message: { ...type('body'), color: studio.text },
});
