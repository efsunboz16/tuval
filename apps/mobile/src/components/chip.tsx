import { Pressable, Text } from 'react-native';

import { selectionTick } from '@/lib/haptics';
import { makeStyles, spacing, type } from '@/theme';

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
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        if (!selected) selectionTick();
        onPress();
      }}
      style={[styles.chip, selected && styles.selected]}
    >
      <Text style={[styles.text, selected && styles.selectedText]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing[2],
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.input,
  },
  selected: { backgroundColor: c.text, borderColor: c.text },
  text: { ...type('label'), color: c.text },
  selectedText: { color: c.paper },
}));
