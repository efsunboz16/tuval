import { Canvas, Group, Path, Skia } from '@shopify/react-native-skia';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { ReduceMotion, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';

import { pigments } from '@/theme';

/** Between two looks (a quarter second) the outline glides rather than jumps. */
const GLIDE_MS = 180;
const HANDLE_RADIUS = 7;

/**
 * The work's corners as the camera sees them (DIGITIZATION.md §3.1): a kadmiyum outline
 * with a dot at each corner, in screen pixels; hidden without a quad. Decorative: the
 * framing text below says the same in words.
 */
export function QuadOverlay({ points, steady }: { points: number[] | null; steady: number }) {
  const corners = useSharedValue<number[]>(points ?? [0, 0, 0, 0, 0, 0, 0, 0]);
  const opacity = useSharedValue(points ? 1 : 0);

  useEffect(() => {
    const motion = { duration: GLIDE_MS, reduceMotion: ReduceMotion.System };
    if (points) {
      // From nothing the outline appears where it is, not flying in from a corner.
      corners.value = opacity.value === 0 ? points : withTiming(points, motion);
      opacity.value = withTiming(1, motion);
    } else {
      opacity.value = withTiming(0, motion);
    }
  }, [points, corners, opacity]);

  const path = useDerivedValue(() => {
    const c = corners.value;
    return Skia.Path.Polygon(
      [0, 1, 2, 3].map((i) => ({ x: c[i * 2] ?? 0, y: c[i * 2 + 1] ?? 0 })),
      true,
    );
  });
  const dots = useDerivedValue(() => {
    const c = corners.value;
    const builder = Skia.PathBuilder.Make();
    for (let i = 0; i < 4; i++) builder.addCircle(c[i * 2] ?? 0, c[i * 2 + 1] ?? 0, HANDLE_RADIUS);
    return builder.detach();
  });
  // The outline thickens as the automatic shot comes near.
  const width = 2 + 2 * steady;

  return (
    <Canvas
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Group opacity={opacity}>
        <Path path={path} style="stroke" strokeWidth={width} color={pigments.kadmiyum} />
        <Path path={dots} color={pigments.kadmiyum} />
      </Group>
    </Canvas>
  );
}
