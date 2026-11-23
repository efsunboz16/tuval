import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { Image } from 'expo-image';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { useUploadFlow } from '@/features/upload/flow';
import {
  defaultQuad,
  fitInto,
  isConvex,
  mapQuad,
  type Point,
  type Quad,
} from '@/features/upload/homography';
import { enqueue } from '@/features/upload/queue';
import { previewArtwork, renderArtwork } from '@/features/upload/render';
import { t } from '@/i18n';
import { useSession } from '@/lib/session';
import { pigments, spacing, studio, type } from '@/theme';

/** Touch target ≥ 44 pt (DESIGN.md §5.4); the visible dot is smaller. */
const HANDLE = 48;
const DOT = 22;
/** The handles start a little inside the frame, where they are easy to grab. */
const START_INSET = 0.04;
const CORNERS = ['tl', 'tr', 'br', 'bl'] as const;

type Bounds = { x: number; y: number; width: number; height: number };
type Fit = ReturnType<typeof fitInto>;

const flat = (quad: Quad) => quad.flatMap((p) => [p.x, p.y]);
const quadOf = (values: readonly number[]): Quad => {
  const at = (i: number): Point => ({ x: values[i * 2] ?? 0, y: values[i * 2 + 1] ?? 0 });
  return [at(0), at(1), at(2), at(3)];
};

function Handle({
  index,
  corners,
  bounds,
}: {
  index: number;
  corners: SharedValue<number[]>;
  bounds: Bounds;
}) {
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  const pan = Gesture.Pan()
    .minDistance(0)
    .onStart(() => {
      startX.value = corners.value[index * 2] ?? 0;
      startY.value = corners.value[index * 2 + 1] ?? 0;
    })
    .onUpdate((event) => {
      const next = corners.value.slice();
      next[index * 2] = Math.min(
        bounds.x + bounds.width,
        Math.max(bounds.x, startX.value + event.translationX),
      );
      next[index * 2 + 1] = Math.min(
        bounds.y + bounds.height,
        Math.max(bounds.y, startY.value + event.translationY),
      );
      corners.value = next;
    });

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: (corners.value[index * 2] ?? 0) - HANDLE / 2 },
      { translateY: (corners.value[index * 2 + 1] ?? 0) - HANDLE / 2 },
    ],
  }));

  const corner = CORNERS[index] ?? 'tl';
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        accessible
        accessibilityLabel={t(`upload.edit.corner.${corner}`)}
        style={[styles.handle, style]}
      >
        <View style={styles.dot} />
      </Animated.View>
    </GestureDetector>
  );
}

/** The quad's outline in kadmiyum, drawn as the handles move. */
function Outline({ corners }: { corners: SharedValue<number[]> }) {
  const path = useDerivedValue(() => {
    const c = corners.value;
    return Skia.Path.Polygon(
      [0, 1, 2, 3].map((i) => ({ x: c[i * 2] ?? 0, y: c[i * 2 + 1] ?? 0 })),
      true,
    );
  });
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Path path={path} style="stroke" strokeWidth={2} color={pigments.kadmiyum} />
    </Canvas>
  );
}

/**
 * Four corner handles on the photo, perspective correction and quarter turns. "Önizle"
 * shows the result before it is made full size.
 *
 * Two uses (ROADMAP 9.4): `?mod=sunucu` fine-tunes the server's corners and hands them
 * back to the review screen for a new run; otherwise the phone digitizes on its own (v0,
 * DIGITIZATION.md §7: no server, or the artist chose it) and the work goes to the queue.
 */
export default function EditScreen() {
  const flow = useUploadFlow();
  const { source, draft } = flow;
  const { user } = useSession();
  const forServer = useLocalSearchParams<{ mod?: string }>().mod === 'sunucu';
  const [fit, setFit] = useState<Fit | null>(null);
  const [turns, setTurns] = useState(flow.turns);
  const [preview, setPreview] = useState<{ uri: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'invalid' | 'failed' | 'saveFailed' | null>(null);
  const corners = useSharedValue<number[]>([0, 0, 0, 0, 0, 0, 0, 0]);

  const startQuad = (): Quad | null =>
    source ? defaultQuad(source.width, source.height, START_INSET) : null;

  // Place the handles once the photo's place on screen is known.
  useEffect(() => {
    if (!fit || !source) return;
    const quad = flow.quad ?? startQuad();
    if (quad) corners.value = flat(mapQuad(quad, fit, true));
    // Only when the layout changes: later moves belong to the handles.
  }, [fit]);

  if (!source || !draft || !user) return <Redirect href="/yukle" />;

  function onLayout(event: LayoutChangeEvent) {
    const { width, height } = event.nativeEvent.layout;
    if (source && width > 0 && height > 0) setFit(fitInto(source, { width, height }));
  }

  /** The handles' quad in the photo's pixels, or null (with a message) when unusable. */
  function currentQuad(): Quad | null {
    if (!fit) return null;
    const quad = mapQuad(quadOf(corners.value), fit, false);
    if (!isConvex(quad)) {
      setError('invalid');
      return null;
    }
    return quad;
  }

  async function showPreview(nextTurns: number) {
    const quad = currentQuad();
    if (!quad || !source) return;
    setError(null);
    setBusy(true);
    try {
      const result = await previewArtwork(source, quad, nextTurns);
      if (result) setPreview(result);
      else setError('invalid');
    } catch {
      setError('failed');
    } finally {
      setBusy(false);
    }
  }

  function rotate() {
    const next = (turns + 1) % 4;
    setTurns(next);
    // A turn only shows on the result, so show it.
    void showPreview(next);
  }

  function reset() {
    const quad = startQuad();
    if (fit && quad) corners.value = flat(mapQuad(quad, fit, true));
    setTurns(0);
    setPreview(null);
    setError(null);
  }

  async function next() {
    const quad = currentQuad();
    if (!quad || !source || !draft || !user) return;
    setError(null);
    if (forServer) {
      // The review screen sees the new corners and starts a run with them.
      flow.setEdit(quad, turns);
      router.back();
      return;
    }
    setBusy(true);
    let rendered;
    try {
      rendered = await renderArtwork(source, quad, turns);
    } catch {
      setError('failed');
      setBusy(false);
      return;
    }
    if (!rendered) {
      setError('invalid');
      setBusy(false);
      return;
    }
    try {
      flow.setEdit(quad, turns);
      flow.setRendered(rendered);
      const item = enqueue({ ownerId: user.id, image: rendered, draft });
      router.replace({ pathname: '/yukle/gonder', params: { id: item.id } });
    } catch {
      setError('saveFailed');
    } finally {
      setBusy(false);
    }
  }

  const bounds: Bounds | null = fit
    ? { x: fit.x, y: fit.y, width: fit.width, height: fit.height }
    : null;

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <Text style={styles.hint}>
        {preview ? t('upload.edit.previewHint') : t('upload.edit.hint')}
      </Text>
      <View style={styles.stage} onLayout={onLayout}>
        {preview ? (
          <Image
            source={{ uri: preview.uri }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
          />
        ) : bounds ? (
          <>
            <Image
              source={{ uri: source.uri }}
              style={[
                styles.photo,
                { left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height },
              ]}
              contentFit="fill"
            />
            <Outline corners={corners} />
            {CORNERS.map((corner, index) => (
              <Handle key={corner} index={index} corners={corners} bounds={bounds} />
            ))}
          </>
        ) : null}
        {busy ? (
          <View style={styles.busy} accessibilityLiveRegion="polite">
            <ActivityIndicator color={studio.text} />
            <Text style={styles.hint}>{t('upload.edit.working')}</Text>
          </View>
        ) : null}
      </View>

      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="assertive">
          {error === 'saveFailed'
            ? t('upload.details.errors.saveFailed')
            : t(`upload.edit.${error}`)}
        </Text>
      ) : null}

      <View style={styles.tools}>
        <View style={styles.tool}>
          <Button variant="outline" disabled={busy} onPress={rotate}>
            {t('upload.edit.rotate')}
          </Button>
        </View>
        <View style={styles.tool}>
          <Button
            variant="outline"
            disabled={busy}
            onPress={() => (preview ? setPreview(null) : void showPreview(turns))}
          >
            {preview ? t('upload.edit.corners') : t('upload.edit.preview')}
          </Button>
        </View>
        <View style={styles.tool}>
          <Button variant="outline" disabled={busy} onPress={reset}>
            {t('upload.edit.reset')}
          </Button>
        </View>
      </View>
      <View style={styles.footer}>
        <Button disabled={busy || !fit} onPress={() => void next()}>
          {forServer ? t('upload.edit.apply') : t('upload.edit.next')}
        </Button>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: studio.background },
  hint: { ...type('small'), color: studio.textSecondary, textAlign: 'center', padding: spacing[2] },
  stage: { flex: 1, marginHorizontal: spacing[3] },
  photo: { position: 'absolute' },
  handle: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: HANDLE,
    height: HANDLE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    borderWidth: 2,
    borderColor: pigments.payne,
    backgroundColor: pigments.kadmiyum,
  },
  busy: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
    backgroundColor: 'rgba(15, 34, 51, 0.6)',
  },
  error: { ...type('body'), color: studio.text, textAlign: 'center', padding: spacing[2] },
  tools: {
    flexDirection: 'row',
    gap: spacing[2],
    paddingHorizontal: spacing[3],
    paddingTop: spacing[3],
  },
  tool: { flex: 1 },
  footer: { padding: spacing[3] },
});
