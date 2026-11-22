import Feather from '@expo/vector-icons/Feather';
import type { ArtworkSummary } from '@tuval/shared';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';

import { ArtworkImage } from '@/components/art/artwork-image';
import { altText } from '@/lib/artwork-text';
import { makeStyles, spacing, type, useColors } from '@/theme';

export interface PickItem {
  artwork: ArtworkSummary;
  /** Shown with a check and a payne frame. */
  chosen: boolean;
  disabled?: boolean;
  /** Under the title: "Galeride", "Katıldı". */
  note?: string | null;
  /** The screen reader's name for the press. */
  label: string;
}

const COLUMNS = 2;

/**
 * One's own works in a two-column grid to pick from (the gallery's add list, entering a
 * competition). Works keep their proportions on a paspartu square; nothing is cropped.
 */
export function ArtworkPicker({
  items,
  onPress,
  sidePadding = spacing[3],
}: {
  items: PickItem[];
  onPress: (artwork: ArtworkSummary) => void;
  sidePadding?: number;
}) {
  const styles = useStyles();
  const c = useColors();

  const { width } = useWindowDimensions();
  const gap = spacing[2];
  const cell = Math.floor((width - sidePadding * 2 - gap * (COLUMNS - 1)) / COLUMNS);
  const inner = cell - spacing[2] * 2;

  return (
    <View style={[styles.grid, { gap }]}>
      {items.map(({ artwork, chosen, disabled, note, label }) => {
        return (
          <Pressable
            key={artwork.id}
            accessibilityRole="checkbox"
            accessibilityLabel={label}
            accessibilityState={{ checked: chosen, disabled: Boolean(disabled) }}
            disabled={disabled}
            onPress={() => onPress(artwork)}
            style={({ pressed }) => [
              { width: cell },
              styles.item,
              (pressed || disabled) && styles.dim,
            ]}
          >
            <View
              style={[styles.mat, { width: cell, height: cell }, chosen ? styles.matChosen : null]}
            >
              <ArtworkImage
                image={artwork.image}
                alt={altText(artwork)}
                width={inner}
                height={inner}
              />
              {chosen ? (
                <View style={styles.check}>
                  <Feather name="check" size={16} color={c.paper} />
                </View>
              ) : null}
            </View>
            <Text style={styles.title} numberOfLines={1}>
              {artwork.title}
            </Text>
            {note ? <Text style={styles.note}>{note}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  item: { gap: spacing[0] },
  dim: { opacity: 0.6 },
  mat: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.wall,
    borderWidth: 1,
    borderColor: c.input,
  },
  matChosen: { borderWidth: 3, borderColor: c.text },
  check: {
    position: 'absolute',
    top: spacing[1],
    right: spacing[1],
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.text,
  },
  title: { ...type('label'), color: c.text },
  note: { ...type('small'), color: c.muted },
}));
