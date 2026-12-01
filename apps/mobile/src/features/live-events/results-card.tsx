import type { LiveEventArchive, LiveEventResults } from '@tuval/shared';
import { Text, View } from 'react-native';

import { t } from '@/i18n';
import { makeStyles, spacing, type } from '@/theme';

import { ownPlaceOf, placeLinesOf } from './results-state';

/**
 * The results on the event's screen (ROADMAP 11.5): while the stage reveals them, the
 * places shown so far (nothing ahead of the stage); once finished, one's own place and
 * the first five.
 */
export function ResultsCard({
  live,
  archive,
  finished,
}: {
  live: LiveEventResults | null;
  archive: LiveEventArchive | null;
  finished: boolean;
}) {
  const styles = useStyles();
  const lines = placeLinesOf(live, archive);
  const own = finished ? ownPlaceOf(live, archive) : null;
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Text style={styles.heading} accessibilityRole="header">
        {t('liveEvents.results.title')}
      </Text>
      {!finished ? <Text style={styles.note}>{t('liveEvents.results.onStage')}</Text> : null}
      {own ? (
        <View style={styles.mine}>
          <Text style={styles.mineText}>
            {own.rank === null
              ? t('liveEvents.results.mineHidden')
              : t('liveEvents.results.mine', { rank: own.rank, count: own.of })}
          </Text>
          {own.average ? (
            <Text style={styles.note}>
              {t('liveEvents.results.score', { average: own.average, votes: own.votes })}
            </Text>
          ) : null}
        </View>
      ) : null}
      {lines.map((line) => (
        <View key={line.key} style={styles.row}>
          <Text style={styles.rank}>{t('liveEvents.results.place', { rank: line.rank })}</Text>
          <View style={styles.who}>
            <Text style={styles.body}>{line.name}</Text>
            <Text style={styles.note}>
              {line.average
                ? t('liveEvents.results.score', { average: line.average, votes: line.votes })
                : t('liveEvents.results.noVotes')}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    gap: spacing[2],
    paddingVertical: spacing[2],
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  heading: { ...type('h3'), color: c.text },
  mine: { gap: 2, paddingLeft: spacing[2], borderLeftWidth: 2, borderColor: c.accent },
  mineText: { ...type('body'), color: c.text, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing[2],
    paddingVertical: spacing[1],
    borderBottomWidth: 1,
    borderColor: c.border,
  },
  rank: { ...type('h3'), color: c.text, width: 44, fontVariant: ['tabular-nums'] },
  who: { flex: 1, gap: 2 },
  body: { ...type('body'), color: c.text },
  note: { ...type('small'), color: c.muted },
}));
