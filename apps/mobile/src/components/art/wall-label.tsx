import type { ArtworkSummary, LabelStyle } from '@tuval/shared';
import { StyleSheet, Text, View } from 'react-native';

import { t } from '@/i18n';
import { artistName, dimensions, technique } from '@/lib/artwork-text';
import { spacing, type, type WallTheme } from '@/theme';

interface WallLabelProps {
  /** Smaller title for narrow columns (two works per row). */
  compact?: boolean;
  artwork: ArtworkSummary;
  /** `kunye` full label, `fis` inventory card, `minimal` title + artist, `none` nothing. */
  variant?: LabelStyle;
  /** Text colours of the surface it sits on. */
  theme: Pick<WallTheme, 'text' | 'muted'>;
  /** Hide the artist (on their own portfolio the name is the page's title). */
  showArtist?: boolean;
}

/**
 * The wall label (DESIGN.md §4): artist, italic title with the year in roman, technique,
 * dimensions. Empty parts are left out. Colours follow the wall.
 */
export function WallLabel({
  artwork,
  variant = 'kunye',
  theme,
  showArtist = true,
  compact = false,
}: WallLabelProps) {
  if (variant === 'none') return null;
  const title = (
    <Text style={[styles.title, compact && styles.titleCompact, { color: theme.text }]}>
      {artwork.title}
      {artwork.year == null ? null : <Text style={styles.year}>, {artwork.year}</Text>}
    </Text>
  );
  const artist = showArtist ? (
    <Text style={[styles.info, { color: theme.muted }]}>{artistName(artwork)}</Text>
  ) : null;

  if (variant === 'minimal') {
    return (
      <View style={styles.block}>
        {title}
        {artist}
      </View>
    );
  }

  const size = dimensions(artwork);
  if (variant === 'fis') {
    const fields = [
      ...(showArtist ? [{ name: t('art.label.artist'), value: artistName(artwork) }] : []),
      { name: t('art.label.technique'), value: technique(artwork) },
      ...(size ? [{ name: t('art.label.dimensions'), value: size }] : []),
    ];
    return (
      <View style={[styles.card, { borderColor: theme.text }]}>
        <View style={[styles.cardRow, { borderColor: theme.text }]}>
          <Text style={[styles.fieldName, { color: theme.muted }]}>{t('art.label.artwork')}</Text>
          {title}
        </View>
        {fields.map((field) => (
          <View key={field.name} style={[styles.cardRow, { borderColor: theme.text }]}>
            <Text style={[styles.fieldName, { color: theme.muted }]}>{field.name}</Text>
            <Text style={[styles.info, { color: theme.text }]}>{field.value}</Text>
          </View>
        ))}
      </View>
    );
  }

  return (
    <View style={styles.block}>
      {showArtist ? (
        <Text style={[styles.artist, { color: theme.text }]}>{artistName(artwork)}</Text>
      ) : null}
      {title}
      <Text style={[styles.info, { color: theme.muted }]}>{technique(artwork)}</Text>
      {size ? <Text style={[styles.info, { color: theme.muted }]}>{size}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 2 },
  artist: { ...type('label') },
  title: type('artwork-title'),
  titleCompact: { fontSize: 16, lineHeight: 21 },
  year: { fontStyle: 'normal' },
  info: type('label-info'),
  card: { borderTopWidth: 1 },
  cardRow: { borderBottomWidth: 1, paddingVertical: spacing[0], gap: 2 },
  fieldName: type('meta'),
});
