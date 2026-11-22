import { useNetworkState } from 'expo-network';
import { Text, View } from 'react-native';

import { Button } from '@/components/button';
import { t } from '@/i18n';
import { makeStyles, spacing, type } from '@/theme';

/** Heights of the grid's blocks: works are not square, so neither are their places. */
const GRID_HEIGHTS = [
  [180, 132, 156],
  [128, 176, 140],
] as const;

type SkeletonShape = 'page' | 'list' | 'grid';

/**
 * Loading: quiet blocks in the shape of what is coming, no spinner (DESIGN.md §6), so
 * nothing jumps when it arrives. `page` is a picture and its text, `list` rows with a
 * thumbnail, `grid` two columns of works.
 */
export function Skeleton({ shape = 'page', rows = 3 }: { shape?: SkeletonShape; rows?: number }) {
  const styles = useStyles();
  return (
    <View
      accessible
      accessibilityLabel={t('common.loadingMore')}
      accessibilityState={{ busy: true }}
      style={shape === 'grid' ? styles.grid : styles.stack}
    >
      {shape === 'grid'
        ? GRID_HEIGHTS.map((column, index) => (
            <View key={index} style={styles.column}>
              {column.map((height, row) => (
                <View key={row} style={[styles.block, { height }]} />
              ))}
            </View>
          ))
        : shape === 'list'
          ? Array.from({ length: rows }, (_, index) => (
              <View key={index} style={styles.row}>
                <View style={[styles.block, styles.thumb]} />
                <View style={styles.lines}>
                  <View style={[styles.block, styles.line, { width: '70%' }]} />
                  <View style={[styles.block, styles.line, { width: '40%' }]} />
                </View>
              </View>
            ))
          : Array.from({ length: rows }, (_, index) => (
              <View key={index} style={[styles.block, { height: index === 0 ? 220 : 96 }]} />
            ))}
    </View>
  );
}

/**
 * A failed load with nothing cached: what happened and the one thing to do. Offline is
 * told apart, since retrying will not help until the connection is back.
 */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  const styles = useStyles();
  const network = useNetworkState();
  const offline = network.isConnected === false || network.isInternetReachable === false;

  return (
    <View style={styles.message} accessibilityLiveRegion="polite">
      <Text style={styles.text}>{t(offline ? 'common.offline' : 'common.loadFailed')}</Text>
      <Button variant="outline" onPress={onRetry}>
        {t('common.retry')}
      </Button>
    </View>
  );
}

/** Shown above cached content when refreshing it failed. */
export function OfflineNote() {
  const styles = useStyles();
  return <Text style={styles.note}>{t('common.offlineCached')}</Text>;
}

interface EmptyStateProps {
  children: string;
  /** The one thing to do next, if there is one. */
  action?: { label: string; onPress: () => void };
}

/** One sentence, and at most one action (DESIGN.md §6, empty states). */
export function EmptyState({ children, action }: EmptyStateProps) {
  const styles = useStyles();
  return (
    <View style={styles.message}>
      <Text style={styles.text}>{children}</Text>
      {action ? (
        <Button variant="outline" onPress={action.onPress}>
          {action.label}
        </Button>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  stack: { gap: spacing[3] },
  grid: { flexDirection: 'row', gap: spacing[2] },
  column: { flex: 1, gap: spacing[2] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], minHeight: 64 },
  thumb: { width: 56, height: 56 },
  lines: { flex: 1, gap: spacing[1] },
  line: { height: 12 },
  block: { backgroundColor: c.wall },
  message: { gap: spacing[2], paddingVertical: spacing[4] },
  text: { ...type('body'), color: c.text },
  note: { ...type('small'), color: c.muted },
}));
