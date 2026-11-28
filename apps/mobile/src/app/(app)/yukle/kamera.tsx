import Feather from '@expo/vector-icons/Feather';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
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
import {
  AutoToggle,
  CheckList,
  DevMetrics,
  FramingList,
  LevelIndicator,
  RetakeBanner,
} from '@/components/camera/guidance';
import { QuadOverlay } from '@/components/camera/quad-overlay';
import { toPhoto, toView } from '@/features/camera/frame-space';
import {
  blocksAutoShot,
  framingIssues,
  steadyProgress,
  trackSteadiness,
  type Steadiness,
} from '@/features/camera/framing';
import { AUTO_CAPTURE_KEY, TIPS_SEEN_KEY } from '@/features/camera/tips';
import { useFrameChecks } from '@/features/camera/use-frame-checks';
import { useLevel } from '@/features/camera/use-level';
import { useUploadFlow } from '@/features/upload/flow';
import { normalizePhoto } from '@/features/upload/render';
import { t } from '@/i18n';
import { captureThump } from '@/lib/haptics';
import { pigments, spacing, studio, type } from '@/theme';

/** VisionCamera hands over a path; the image tools want a URL. */
const fileUrl = (path: string) => (path.includes('://') ? path : `file://${path}`);

/** A quad older than this at the shot is not the photo's: no suggestion goes with it. */
const SUGGESTION_MAX_AGE_MS = 800;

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
 * The guided camera (DIGITIZATION.md §3, ROADMAP 9.5–9.6a) on the dark studio (DESIGN.md
 * §5.4): a full-resolution still with flash and HDR off, the flatness indicator, live checks
 * for blur, glare and exposure, and the work's corners found live, with distance and
 * face-on hints. When everything holds for a moment the shot takes itself (switchable);
 * the shutter always works (§3.5). The corners go to the server as a suggestion.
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
  const [view, setView] = useState<{ width: number; height: number } | null>(null);
  const [uiRotation, setUiRotation] = useState(0);
  const [auto, setAuto] = useState(true);
  const steadiness = useRef<Steadiness | null>(null);
  const [steady, setSteady] = useState(0);

  useEffect(() => {
    AsyncStorage.getItem(AUTO_CAPTURE_KEY)
      .then((stored) => setAuto(stored !== 'off'))
      .catch(() => undefined);
  }, []);

  function switchAuto(next: boolean) {
    setAuto(next);
    void AsyncStorage.setItem(AUTO_CAPTURE_KEY, next ? 'on' : 'off').catch(() => undefined);
  }

  // How long the corners have held still, for the automatic shot.
  const quad = checks.quad;
  useEffect(() => {
    steadiness.current = trackSteadiness(steadiness.current, quad?.points ?? null, quad?.at ?? 0);
    setSteady(quad ? steadyProgress(steadiness.current, quad.at) : 0);
  }, [quad]);

  const framing = quad ? framingIssues(quad.points, quad.aspect) : [];
  const levelOk = level?.ok ?? true;
  // The automatic shot needs a work in the picture, still, sharp and well lit; distance,
  // facing and level are advice shown alongside (the server corrects the perspective).
  const shootable =
    ready && quad !== null && checks.issues.length === 0 && !framing.some(blocksAutoShot);
  const allGood = shootable && levelOk && framing.length === 0;
  const arming = auto && shootable && !busy;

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
    // The corners as the shutter went, if they are fresh.
    const seen = quad && Date.now() - quad.at < SUGGESTION_MAX_AGE_MS ? quad : null;
    try {
      const file = await photo.capturePhotoToFile(
        { flashMode: 'off', enableShutterSound: true, enableDistortionCorrection: true },
        {},
      );
      const source = await normalizePhoto(fileUrl(file.filePath));
      flow.setSource(source, 'camera', seen ? toPhoto(seen, source.width, source.height) : null);
      router.replace('/yukle/bilgiler');
    } catch {
      setFailed('capture');
      setBusy(false);
    }
  }

  // The automatic shot: everything held for a moment (§3.5).
  useEffect(() => {
    if (arming && steady >= 1) void capture();
    // `capture` reads the latest state itself; only these start it.
  }, [arming, steady]);

  function onLayout(event: LayoutChangeEvent) {
    const { width, height } = event.nativeEvent.layout;
    setView({ width, height });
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
  const points = quad && view ? toView(quad, view.width, view.height, uiRotation) : null;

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
          onLayout={onLayout}
          onUIRotationChanged={setUiRotation}
          onStarted={() => setReady(true)}
          onStopped={() => setReady(false)}
          onError={() => setFailed('camera')}
        />
      ) : null}
      <QuadOverlay points={points} steady={arming ? steady : 0} />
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
          <FramingList issues={ready ? framing : []} found={!ready || quad !== null} />
          {arming || allGood ? (
            <Text style={styles.ready} accessibilityLiveRegion="polite">
              {arming ? t('upload.camera.holdStill') : t('upload.camera.ready')}
            </Text>
          ) : null}
          {failed ? (
            <Text style={styles.message}>
              {failed === 'camera' ? t('upload.camera.unavailable') : t('upload.camera.failed')}
            </Text>
          ) : null}
          <View style={styles.shutterRow} pointerEvents="box-none">
            <View style={styles.side} />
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
            <View style={styles.side}>
              <AutoToggle on={auto} onChange={switchAuto} />
            </View>
          </View>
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
  shutterRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  side: { flex: 1, alignItems: 'center' },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: studio.text },
  pressed: { opacity: 0.7 },
  message: { ...type('body'), color: studio.text, textAlign: 'center' },
  ready: { ...type('small'), color: studio.status.krom, textAlign: 'center' },
});
