import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { t } from '@/i18n';
import { colors, spacing, type } from '@/theme';

/** Loading: gesso blocks where the content will be, no spinner (DESIGN.md §6). */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <View style={styles.skeleton} accessibilityLabel={t('common.loadingMore')}>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={[styles.block, { height: index === 0 ? 220 : 96 }]} />
      ))}
    </View>
  );
}

/** A failed load with nothing cached: what happened and the one thing to do. */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.message}>
      <Text style={styles.text}>{t('common.loadFailed')}</Text>
      <Button variant="outline" onPress={onRetry}>
        {t('common.retry')}
      </Button>
    </View>
  );
}

/** Shown above cached content when refreshing it failed. */
export function OfflineNote() {
  return <Text style={styles.note}>{t('common.offlineCached')}</Text>;
}

/** One sentence, and at most one action (DESIGN.md §6, empty states). */
export function EmptyState({ children }: { children: string }) {
  return (
    <View style={styles.message}>
      <Text style={styles.text}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  skeleton: { gap: spacing[3] },
  block: { backgroundColor: colors.gesso },
  message: { gap: spacing[2], paddingVertical: spacing[4] },
  text: { ...type('body'), color: colors.payne },
  note: { ...type('small'), color: colors.grafit },
});
