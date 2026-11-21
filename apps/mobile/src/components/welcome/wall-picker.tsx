import { WALLS, type Wall } from '@tuval/shared';
import { WALL_COLORS } from '@tuval/tokens';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { t } from '@/i18n';
import { colors, lines, radius, spacing, type } from '@/theme';

// Compile-time check that every wall in the schema has a colour token.
const wallColors: Record<Wall, { hex: string }> = WALL_COLORS;

/** Wall colour as a radio group of swatches, two per row. */
export function WallPicker({ value, onChange }: { value: Wall; onChange: (wall: Wall) => void }) {
  return (
    <View style={styles.group}>
      <Text style={styles.legend}>{t('welcome.wall.legend')}</Text>
      <Text style={styles.hint}>{t('welcome.wall.hint')}</Text>
      <View style={styles.grid} accessibilityRole="radiogroup">
        {WALLS.map((wall) => {
          const selected = wall === value;
          return (
            <Pressable
              key={wall}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => onChange(wall)}
              style={[styles.option, selected && styles.optionSelected]}
            >
              <View
                importantForAccessibility="no"
                style={[styles.swatch, { backgroundColor: wallColors[wall].hex }]}
              />
              <Text style={styles.name}>{t(`welcome.wall.names.${wall}`)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing[1] },
  legend: { ...type('label'), color: colors.payne },
  hint: { ...type('small'), color: colors.grafit },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
  option: {
    flexBasis: '48%',
    flexGrow: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    padding: spacing[1],
    borderWidth: 1,
    borderColor: lines.input,
    borderRadius: radius.control,
  },
  optionSelected: { borderColor: colors.payne, borderWidth: 2, backgroundColor: colors.gesso },
  swatch: { width: 32, height: 32, borderRadius: 4, borderWidth: 1, borderColor: lines.input },
  name: { ...type('label'), color: colors.payne, flexShrink: 1 },
});
