import { Image } from 'expo-image';
import { Directory, File, Paths } from 'expo-file-system';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/button';
import { dismissUpload, retryUpload } from '@/features/upload/queue';
import type { QueueItem } from '@/features/upload/queue-state';
import { t } from '@/i18n';
import { formatTime } from '@/lib/dates';
import { colors, lines, spacing, type } from '@/theme';

const uploads = new Directory(Paths.document, 'uploads');

/** Where the item is, in the artist's words. */
export function statusText(item: QueueItem, sent: number | undefined): string {
  switch (item.step) {
    case 'done':
      return t('upload.send.done');
    case 'failed':
      return t('upload.send.failed');
    case 'draft':
      return item.attempts === 0 ? t('upload.send.waiting') : t('upload.send.drafting');
    case 'put':
      return sent === undefined
        ? t('upload.send.waiting')
        : t('upload.send.uploading', { percent: Math.round(sent * 100) });
    default:
      return t('upload.send.finishing');
  }
}

/** One work on its way: thumbnail, title, progress, and what can be done about it. */
export function UploadRow({ item, sent }: { item: QueueItem; sent: number | undefined }) {
  const file = new File(uploads, item.fileName);
  const finished = item.step === 'done' || item.step === 'failed';
  const share = item.step === 'done' ? 1 : item.step === 'complete' ? 1 : (sent ?? 0);

  return (
    <View style={styles.row}>
      <View style={styles.head}>
        {item.step !== 'done' && file.exists ? (
          <Image source={{ uri: file.uri }} style={styles.thumb} contentFit="contain" />
        ) : (
          <View style={styles.thumb} />
        )}
        <View style={styles.text}>
          <Text style={styles.title} numberOfLines={1}>
            {item.draft.title}
          </Text>
          <Text
            style={[styles.status, item.step === 'failed' && styles.failed]}
            accessibilityLiveRegion="polite"
          >
            {statusText(item, sent)}
          </Text>
        </View>
      </View>

      {finished ? null : (
        <View
          style={styles.track}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
        >
          <View style={[styles.bar, { width: `${Math.round(share * 100)}%` }]} />
        </View>
      )}

      {item.step === 'done' ? <Text style={styles.note}>{t('upload.send.doneHint')}</Text> : null}
      {item.error ? (
        <Text style={[styles.note, item.step === 'failed' && styles.failed]}>
          {t(`upload.errors.${item.error}`)}
          {item.step !== 'failed' && item.nextAttemptAt
            ? ` ${t('upload.send.retryAt', { time: formatTime(item.nextAttemptAt) })}`
            : ''}
        </Text>
      ) : null}

      {item.error && item.error !== 'gone' && item.error !== 'file' ? (
        <Button variant="outline" onPress={() => retryUpload(item.id)}>
          {t('upload.send.retry')}
        </Button>
      ) : null}
      {finished ? (
        <Button variant="link" onPress={() => dismissUpload(item.id)}>
          {t('upload.send.dismiss')}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: spacing[2],
    paddingVertical: spacing[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: lines.cetvel,
  },
  head: { flexDirection: 'row', gap: spacing[3], alignItems: 'center' },
  thumb: { width: 56, height: 56, backgroundColor: colors.gesso },
  text: { flex: 1, gap: spacing[0] },
  title: { ...type('label'), color: colors.payne },
  status: { ...type('small'), color: colors.grafit },
  failed: { color: colors.alizarin },
  note: { ...type('small'), color: colors.grafit },
  track: { height: 4, backgroundColor: colors.gesso },
  bar: { height: 4, backgroundColor: colors.payne },
});
