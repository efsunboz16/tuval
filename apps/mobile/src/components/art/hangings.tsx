import { physicalScale, type ArtworkSummary, type LabelStyle } from '@tuval/shared';
import type { ReactNode } from 'react';
import { FlatList, Pressable, View } from 'react-native';

import { t } from '@/i18n';
import { altText } from '@/lib/artwork-text';
import { splitColumns } from '@/lib/images';
import { makeStyles, spacing, type WallTheme } from '@/theme';

import { ArtworkImage } from './artwork-image';
import { WallLabel } from './wall-label';

// The three hangings (DESIGN.md §5.2) as a phone shows them. Works are never cropped:
// each picture keeps its own proportions inside its box.

interface HangingProps {
  artworks: ArtworkSummary[];
  /** Inner width of the wall in points. */
  width: number;
  theme: WallTheme;
  label: LabelStyle;
  onOpen: (artwork: ArtworkSummary) => void;
  showArtist?: boolean;
}

function Work({
  artwork,
  width,
  height,
  onOpen,
  children,
}: {
  artwork: ArtworkSummary;
  width: number;
  height?: number;
  onOpen: (artwork: ArtworkSummary) => void;
  children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={altText(artwork)}
      onPress={() => onOpen(artwork)}
      style={({ pressed }) => [styles.work, pressed && styles.pressed]}
    >
      <ArtworkImage
        image={artwork.image}
        alt={altText(artwork)}
        width={width}
        {...(height ? { height } : {})}
      />
      {children}
    </Pressable>
  );
}

/** Salon: two columns that keep every work's proportions, each work in the shorter one. */
export function SalonColumns({ artworks, width, theme, label, onOpen, showArtist }: HangingProps) {
  const styles = useStyles();

  const gap = spacing[2];
  const columnWidth = (width - gap) / 2;
  const columns = splitColumns(artworks.map((artwork) => artwork.image.aspectRatio));
  return (
    <View style={[styles.columns, { gap }]}>
      {columns.map((indexes, column) => (
        <View key={column} style={[styles.column, { width: columnWidth, gap: spacing[4] }]}>
          {indexes.map((index) => {
            const artwork = artworks[index];
            if (!artwork) return null;
            return (
              <Work key={artwork.id} artwork={artwork} width={columnWidth} onOpen={onOpen}>
                <WallLabel
                  artwork={artwork}
                  variant={label}
                  theme={theme}
                  compact
                  showArtist={showArtist ?? true}
                />
              </Work>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/**
 * Göz hizası: one row, scrolled sideways with snapping; every work's centre on the same
 * line, sized by its real height (physicalScale).
 */
export function LineHang({ artworks, width, theme, label, onOpen, showArtist }: HangingProps) {
  const styles = useStyles();

  const rowHeight = Math.round(width * 0.9);
  const itemWidth = (artwork: ArtworkSummary) =>
    Math.min(width * 0.8, rowHeight * physicalScale(artwork.heightCm) * artwork.image.aspectRatio);
  // Each work's left edge, so a flick stops with a work at the start of the screen.
  const snapOffsets: number[] = [];
  let offset = 0;
  for (const artwork of artworks) {
    snapOffsets.push(offset);
    offset += itemWidth(artwork) + spacing[5];
  }
  return (
    <FlatList
      horizontal
      data={artworks}
      keyExtractor={(artwork) => artwork.id}
      showsHorizontalScrollIndicator={false}
      decelerationRate="fast"
      snapToOffsets={snapOffsets}
      accessibilityLabel={t('portfolio.lineHang', { count: artworks.length })}
      contentContainerStyle={{ gap: spacing[5], paddingRight: spacing[3] }}
      renderItem={({ item: artwork }) => {
        const boxWidth = itemWidth(artwork);
        const boxHeight = boxWidth / artwork.image.aspectRatio;
        return (
          <View style={{ width: boxWidth }}>
            {/* Equal-height slots centre every work on the eye line. */}
            <View style={[styles.eyeLine, { height: rowHeight }]}>
              <Work artwork={artwork} width={boxWidth} height={boxHeight} onOpen={onOpen} />
            </View>
            <WallLabel
              artwork={artwork}
              variant={label}
              theme={theme}
              compact
              showArtist={showArtist ?? true}
            />
          </View>
        );
      }}
    />
  );
}

/** Izgara: equal cells, two per row; each work fitted inside with a passe-partout. */
export function GridHang({ artworks, width, theme, label, onOpen, showArtist }: HangingProps) {
  const styles = useStyles();

  const gap = spacing[2];
  const cell = (width - gap) / 2;
  const inner = cell - spacing[2] * 2;
  return (
    <View style={[styles.grid, { gap }]}>
      {artworks.map((artwork) => (
        <View key={artwork.id} style={{ width: cell, gap: spacing[1] }}>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={altText(artwork)}
            onPress={() => onOpen(artwork)}
            style={({ pressed }) => [
              styles.passepartout,
              { width: cell, height: cell },
              pressed && styles.pressed,
            ]}
          >
            <ArtworkImage
              image={artwork.image}
              alt={altText(artwork)}
              width={inner}
              height={inner}
            />
          </Pressable>
          <WallLabel
            artwork={artwork}
            variant={label === 'kunye' ? 'minimal' : label}
            theme={theme}
            compact
            showArtist={showArtist ?? true}
          />
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  work: { gap: spacing[1] },
  pressed: { opacity: 0.85 },
  columns: { flexDirection: 'row', alignItems: 'flex-start' },
  column: {},
  eyeLine: { justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  passepartout: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.passepartout,
  },
}));
