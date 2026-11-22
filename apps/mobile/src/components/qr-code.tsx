import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { create } from 'qrcode';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { pigments } from '@/theme';

/** Quiet zone around the code, in modules (the standard asks for four). */
const QUIET = 4;

/**
 * A QR code drawn with Skia (ROADMAP 8.7: an invite link to scan from another phone).
 * The matrix comes from `qrcode` (pure JS, as the web uses); dark modules are payne on
 * titanyum in both schemes so cameras read it in any light.
 */
export function QrCode({ value, size, label }: { value: string; size: number; label: string }) {
  const path = useMemo(() => {
    const { modules } = create(value, { errorCorrectionLevel: 'M' });
    const count = modules.size + QUIET * 2;
    const cell = size / count;
    const shape = Skia.PathBuilder.Make();
    for (let row = 0; row < modules.size; row += 1) {
      for (let column = 0; column < modules.size; column += 1) {
        if (modules.get(row, column)) {
          shape.addRect(
            Skia.XYWHRect((column + QUIET) * cell, (row + QUIET) * cell, cell + 0.5, cell + 0.5),
          );
        }
      }
    }
    return shape.build();
  }, [value, size]);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[styles.box, { width: size, height: size }]}
    >
      <Canvas style={{ width: size, height: size }}>
        <Path path={path} color={pigments.payne} />
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: pigments.titanyum, alignSelf: 'center' },
});
