import { Pressable, StyleSheet, Text } from 'react-native';

import { colors, lines, spacing, type } from '@/theme';

/** A filter choice; the selected one is filled payne. */
export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.selected]}
    >
      <Text style={[styles.text, selected && styles.selectedText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing[2],
    borderRadius: 999,
    borderWidth: 1,
    borderColor: lines.input,
  },
  selected: { backgroundColor: colors.payne, borderColor: colors.payne },
  text: { ...type('label'), color: colors.payne },
  selectedText: { color: colors.titanyum },
});
