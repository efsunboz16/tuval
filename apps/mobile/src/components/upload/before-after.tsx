import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { CompareLayout } from '@/features/digitize/state';
import { t } from '@/i18n';
import { pigments, radius, spacing, studio, type } from '@/theme';

const KNOB = 36;
/** Screen readers move the line in steps of a tenth. */
const STEP = 0.1;

function Picture({ uri, layout }: { uri: string; layout: CompareLayout }) {
  return (
    <Image
      source={{ uri }}
      contentFit="fill"
      accessibilityIgnoresInvertColors
      style={{
        position: 'absolute',
        left: layout.image.left,
        top: layout.image.top,
        width: layout.image.width,
        height: layout.image.height,
        transform: [{ rotate: `${layout.degrees}deg` }],
      }}
    />
  );
}

/**
 * Before (the photo with only the corners and perspective fixed) on the left of the line,
 * after (the server's result) on the right. Drag anywhere to move the line. The line does
 * not animate on its own, so reduced motion needs nothing different here.
 */
export function BeforeAfter({
  before,
  after,
  layout,
}: {
  before: string;
  after: string;
  layout: CompareLayout;
}) {
  const position = useSharedValue(0.5);
  const [percent, setPercent] = useState(50);

  const clamp = (value: number) => {
    'worklet';
    return Math.min(1, Math.max(0, value));
  };

  const pan = Gesture.Pan()
    .minDistance(0)
    .onBegin((event) => {
      position.value = clamp(event.x / layout.width);
    })
    .onUpdate((event) => {
      position.value = clamp(event.x / layout.width);
    })
    .onFinalize(() => {
      scheduleOnRN(setPercent, Math.round(position.value * 100));
    });

  const clip = useAnimatedStyle(() => ({ width: position.value * layout.width }));
  const line = useAnimatedStyle(() => ({
    transform: [{ translateX: position.value * layout.width - KNOB / 2 }],
  }));

  function onAction(event: AccessibilityActionEvent) {
    const delta = event.nativeEvent.actionName === 'increment' ? STEP : -STEP;
    const next = clamp(position.value + delta);
    position.value = next;
    setPercent(Math.round(next * 100));
  }

  return (
    <GestureDetector gesture={pan}>
      <View
        style={[styles.box, { width: layout.width, height: layout.height }]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('upload.review.compare')}
        accessibilityHint={t('upload.review.compareHint')}
        accessibilityValue={{ min: 0, max: 100, now: percent, text: `%${percent}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAction}
      >
        <Picture uri={after} layout={layout} />
        <Animated.View style={[styles.clip, { height: layout.height }, clip]}>
          <Picture uri={before} layout={layout} />
        </Animated.View>
        <Animated.View style={[styles.line, { height: layout.height }, line]} pointerEvents="none">
          <View style={styles.rule} />
          <View style={styles.knob}>
            <Text style={styles.knobText}>‹ ›</Text>
          </View>
        </Animated.View>
        <Text style={[styles.tag, styles.tagLeft]} pointerEvents="none">
          {t('upload.review.before')}
        </Text>
        <Text style={[styles.tag, styles.tagRight]} pointerEvents="none">
          {t('upload.review.after')}
        </Text>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', alignSelf: 'center' },
  clip: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },
  line: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: KNOB,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rule: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: pigments.kadmiyum },
  knob: {
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    borderWidth: 2,
    borderColor: pigments.payne,
    backgroundColor: pigments.kadmiyum,
    alignItems: 'center',
    justifyContent: 'center',
  },
  knobText: { ...type('small'), color: pigments.payne },
  tag: {
    ...type('small'),
    position: 'absolute',
    top: spacing[2],
    color: studio.text,
    backgroundColor: 'rgba(15, 34, 51, 0.6)',
    paddingHorizontal: spacing[2],
    paddingVertical: 2,
    borderRadius: radius.control,
    overflow: 'hidden',
  },
  tagLeft: { left: spacing[2] },
  tagRight: { right: spacing[2] },
});
