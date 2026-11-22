import Feather from '@expo/vector-icons/Feather';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { impactAsync, ImpactFeedbackStyle } from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { useUploadFlow } from '@/features/upload/flow';
import { largestPictureSize } from '@/features/upload/picture-size';
import { normalizePhoto } from '@/features/upload/render';
import { t } from '@/i18n';
import { colors, radius, spacing, studio, type } from '@/theme';

const TIPS_SEEN_KEY = 'tuval_camera_tips_seen';
const TIPS = ['light', 'lamp', 'parallel', 'glare'] as const;

/** Light tips the first time the camera opens (DIGITIZATION.md §3.7). */
function Tips({ onDone }: { onDone: () => void }) {
  return (
    <View style={styles.tips} accessibilityViewIsModal>
      <Text style={styles.tipsTitle} accessibilityRole="header">
        {t('upload.camera.tipsTitle')}
      </Text>
      {TIPS.map((tip) => (
        <Text key={tip} style={styles.tip}>
          {`· ${t(`upload.camera.tips.${tip}`)}`}
        </Text>
      ))}
      <Button onPress={onDone}>{t('upload.camera.tipsOk')}</Button>
    </View>
  );
}

/** A plain, full-resolution shot on the dark studio (DESIGN.md §5.4); guidance is Phase 9. */
export default function CameraScreen() {
  const flow = useUploadFlow();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [pictureSize, setPictureSize] = useState<string | undefined>();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showTips, setShowTips] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(TIPS_SEEN_KEY)
      .then((seen) => setShowTips(seen === null))
      .catch(() => undefined);
  }, []);

  function closeTips() {
    setShowTips(false);
    void AsyncStorage.setItem(TIPS_SEEN_KEY, '1').catch(() => undefined);
  }

  async function onReady() {
    setReady(true);
    try {
      const sizes = (await camera.current?.getAvailablePictureSizesAsync()) ?? [];
      setPictureSize(largestPictureSize(sizes));
    } catch {
      // The camera's default size still works.
    }
  }

  async function capture() {
    if (!camera.current || busy) return;
    setBusy(true);
    setFailed(false);
    void impactAsync(ImpactFeedbackStyle.Medium).catch(() => undefined);
    try {
      const photo = await camera.current.takePictureAsync({ quality: 1, exif: false });
      flow.setSource(await normalizePhoto(photo.uri));
      router.replace('/yukle/duzenle');
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  if (!permission) return <View style={styles.page} />;

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.page, styles.centered]}>
        <Text style={styles.message}>{t('upload.camera.permission')}</Text>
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
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing="back"
        flash="off"
        mode="picture"
        {...(pictureSize ? { pictureSize } : {})}
        onCameraReady={() => void onReady()}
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
        <View style={styles.bottom}>
          {failed ? <Text style={styles.message}>{t('upload.camera.failed')}</Text> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('upload.camera.capture')}
            accessibilityState={{ disabled: !ready || busy }}
            disabled={!ready || busy}
            onPress={() => void capture()}
            style={({ pressed }) => [styles.shutter, pressed && styles.pressed]}
          >
            {busy ? (
              <ActivityIndicator color={colors.payne} />
            ) : (
              <View style={styles.shutterInner} />
            )}
          </Pressable>
        </View>
      </SafeAreaView>
      {showTips ? <Tips onDone={closeTips} /> : null}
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
  bottom: { alignItems: 'center', gap: spacing[3], paddingBottom: spacing[5] },
  shutter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: studio.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: studio.text },
  pressed: { opacity: 0.7 },
  message: { ...type('body'), color: studio.text, textAlign: 'center' },
  tips: {
    position: 'absolute',
    left: spacing[3],
    right: spacing[3],
    bottom: spacing[8],
    gap: spacing[2],
    padding: spacing[4],
    borderRadius: radius.dialog,
    backgroundColor: studio.surface,
  },
  tipsTitle: { ...type('h3'), color: studio.text },
  tip: { ...type('body'), color: studio.text },
});
