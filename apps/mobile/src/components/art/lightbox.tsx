import type { ArtworkImageData } from '@tuval/shared';
import { Image } from 'expo-image';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { pickVariant } from '@/lib/images';
import { CONTROL_HEIGHT, pigments, radius, spacing, STUDIO, type } from '@/theme';

const MAX_SCALE = 6;
const DOUBLE_TAP_SCALE = 2.5;

interface LightboxProps {
  image: ArtworkImageData;
  alt: string;
  visible: boolean;
  onClose: () => void;
}

/**
 * The work full screen on the dark studio background (DESIGN.md §5.4, §6): pinch to zoom,
 * drag to look around, double tap to zoom in or fit again. The largest file is loaded.
 */
export function Lightbox({ image, alt, visible, onClose }: LightboxProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const variant = pickVariant(image, Number.MAX_SAFE_INTEGER, 1);

  // Fitted size of the work on screen, at scale 1.
  const fitWidth = Math.min(width, height * image.aspectRatio);
  const fitHeight = fitWidth / image.aspectRatio;

  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);

  /** Keeps the zoomed work covering the screen where it can, centred where it cannot. */
  const clamp = (value: number, size: number, screen: number, zoom: number) => {
    'worklet';
    const limit = Math.max(0, (size * zoom - screen) / 2);
    return Math.min(limit, Math.max(-limit, value));
  };

  const reset = () => {
    'worklet';
    scale.value = withTiming(1);
    savedScale.value = 1;
    x.value = withTiming(0);
    y.value = withTiming(0);
    savedX.value = 0;
    savedY.value = 0;
  };

  const pinch = Gesture.Pinch()
    .onUpdate((event) => {
      scale.value = Math.min(MAX_SCALE, Math.max(1, savedScale.value * event.scale));
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      if (scale.value <= 1.01) reset();
    });

  const pan = Gesture.Pan()
    .averageTouches(true)
    .onUpdate((event) => {
      x.value = clamp(savedX.value + event.translationX, fitWidth, width, scale.value);
      y.value = clamp(savedY.value + event.translationY, fitHeight, height, scale.value);
    })
    .onEnd(() => {
      savedX.value = x.value;
      savedY.value = y.value;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.value > 1) {
        reset();
      } else {
        scale.value = withTiming(DOUBLE_TAP_SCALE);
        savedScale.value = DOUBLE_TAP_SCALE;
      }
    });

  const animated = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  const close = () => {
    reset();
    onClose();
  };

  return (
    <Modal visible={visible} onRequestClose={close} animationType="fade" statusBarTranslucent>
      {/* A Modal is its own native root: gestures need their own handler root inside it. */}
      <GestureHandlerRootView style={styles.root}>
        <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
          <Animated.View style={[styles.stage, animated]} accessibilityHint={t('artwork.zoomHint')}>
            <Image
              source={{ uri: variant.url }}
              placeholder={image.thumbhash ? { thumbhash: image.thumbhash } : null}
              contentFit="contain"
              cachePolicy="disk"
              accessibilityLabel={alt}
              style={{ width: fitWidth, height: fitHeight }}
            />
          </Animated.View>
        </GestureDetector>
        <Pressable
          accessibilityRole="button"
          onPress={close}
          style={[styles.close, { top: insets.top + spacing[2] }]}
        >
          <Text style={styles.closeText}>{t('artwork.closeZoom')}</Text>
        </Pressable>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: STUDIO },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  close: {
    position: 'absolute',
    right: spacing[3],
    minHeight: CONTROL_HEIGHT,
    paddingHorizontal: spacing[3],
    justifyContent: 'center',
    borderRadius: radius.control,
    backgroundColor: pigments.titanyum,
  },
  closeText: { ...type('label'), color: pigments.payne },
});
