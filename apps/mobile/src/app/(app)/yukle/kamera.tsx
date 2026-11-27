import Feather from '@expo/vector-icons/Feather';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Camera,
  CommonResolutions,
  useCameraDevice,
  useCameraPermission,
  usePhotoOutput,
} from 'react-native-vision-camera';

import { Button } from '@/components/button';
import { CheckList, DevMetrics, LevelIndicator, RetakeBanner } from '@/components/camera/guidance';
import { TIPS_SEEN_KEY } from '@/features/camera/tips';
import { useFrameChecks } from '@/features/camera/use-frame-checks';
import { useLevel } from '@/features/camera/use-level';
import { useUploadFlow } from '@/features/upload/flow';
import { normalizePhoto } from '@/features/upload/render';
import { t } from '@/i18n';
import { captureThump } from '@/lib/haptics';
import { pigments, spacing, studio, type } from '@/theme';

/** VisionCamera hands over a path; the image tools want a URL. */
const fileUrl = (path: string) => (path.includes('://') ? path : `file://${path}`);

function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setActive(state === 'active'),
    );
    return () => subscription.remove();
  }, []);
  return active;
}

function RoundButton({
  icon,
  label,
  onPress,
}: {
  icon: 'x' | 'help-circle';
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={12}
      onPress={onPress}
      style={({ pressed }) => [styles.round, pressed && styles.pressed]}
    >
      <Feather name={icon} size={24} color={studio.text} />
    </Pressable>
  );
}

/**
 * The guided camera (DIGITIZATION.md §3, ROADMAP 9.5) on the dark studio (DESIGN.md §5.4):
 * a full-resolution still with flash and HDR off, the flatness indicator, and live checks
 * for blur, glare and exposure. The checks advise; the shutter always works (§3.5).
 */
export default function CameraScreen() {
  const flow = useUploadFlow();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const device = useCameraDevice('back');
  const permission = useCameraPermission();
  const photo = usePhotoOutput({
    targetResolution: CommonResolutions.HIGHEST_4_3,
    containerFormat: 'jpeg',
    quality: 0.95,
    qualityPrioritization: 'quality',
  });
  const checks = useFrameChecks();
  const active = focused && appActive && permission.hasPermission;
  const level = useLevel(active);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<'capture' | 'camera' | null>(null);

  // The light tips open by themselves the first time.
  useEffect(() => {
    AsyncStorage.getItem(TIPS_SEEN_KEY)
      .then((seen) => {
        if (seen === null) router.push('/yukle/ipuclari');
      })
      .catch(() => undefined);
  }, []);

  async function capture() {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    captureThump();
    try {
      const file = await photo.capturePhotoToFile(
        { flashMode: 'off', enableShutterSound: true, enableDistortionCorrection: true },
        {},
      );
      flow.setSource(await normalizePhoto(fileUrl(file.filePath)), 'camera');
      router.replace('/yukle/bilgiler');
    } catch {
      setFailed('capture');
      setBusy(false);
    }
  }

  if (!permission.hasPermission) {
    return (
      <SafeAreaView style={[styles.page, styles.centered]}>
        <Text style={styles.message}>{t('upload.camera.permission')}</Text>
        {permission.canRequestPermission ? (
          <Button onPress={() => void permission.requestPermission()}>
            {t('upload.camera.allow')}
          </Button>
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

  const retakeIssues = flow.retake?.origin === 'camera' ? flow.retake.issues : [];
  const allGood = ready && checks.issues.length === 0 && (level?.ok ?? true);

  return (
    <View style={styles.page}>
      {device ? (
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={active}
          outputs={[photo, checks.output]}
          // Photo HDR merges exposures and moves colours; the photo should see the light as is.
          constraints={[{ photoHDR: false }, { resolutionBias: photo }]}
          // The whole 4:3 photo on screen: what is outside the preview is outside the photo.
          resizeMode="contain"
          enableNativeTapToFocusGesture
          onStarted={() => setReady(true)}
          onStopped={() => setReady(false)}
          onError={() => setFailed('camera')}
        />
      ) : null}
      <SafeAreaView style={styles.chrome} edges={['top', 'bottom']} pointerEvents="box-none">
        <View style={styles.top} pointerEvents="box-none">
          <View style={styles.topRow} pointerEvents="box-none">
            <RoundButton
              icon="help-circle"
              label={t('upload.camera.tipsOpen')}
              onPress={() => router.push('/yukle/ipuclari')}
            />
            <LevelIndicator level={level} />
            <RoundButton icon="x" label={t('upload.close')} onPress={() => router.back()} />
          </View>
          {retakeIssues.length > 0 ? <RetakeBanner issues={retakeIssues} /> : null}
        </View>
        <View style={styles.bottom} pointerEvents="box-none">
          <DevMetrics metrics={checks.metrics} frameInfo={checks.frameInfo} />
          <CheckList issues={checks.issues} emphasis={retakeIssues} />
          {allGood ? (
            <Text style={styles.ready} accessibilityLiveRegion="polite">
              {t('upload.camera.ready')}
            </Text>
          ) : null}
          {failed ? (
            <Text style={styles.message}>
              {failed === 'camera' ? t('upload.camera.unavailable') : t('upload.camera.failed')}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('upload.camera.capture')}
            accessibilityState={{ disabled: !ready || busy }}
            disabled={!ready || busy}
            onPress={() => void capture()}
            style={({ pressed }) => [styles.shutter, pressed && styles.pressed]}
          >
            {busy ? (
              <ActivityIndicator color={pigments.payne} />
            ) : (
              <View style={styles.shutterInner} />
            )}
          </Pressable>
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
  top: { gap: spacing[2], padding: spacing[3] },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 34, 51, 0.6)',
  },
  bottom: {
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingBottom: spacing[5],
  },
  shutter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: studio.text,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing[1],
  },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: studio.text },
  pressed: { opacity: 0.7 },
  message: { ...type('body'), color: studio.text, textAlign: 'center' },
  ready: { ...type('small'), color: studio.status.krom, textAlign: 'center' },
});
