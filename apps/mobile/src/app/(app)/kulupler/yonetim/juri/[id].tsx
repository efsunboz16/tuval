import {
  COMPETITION_AWARD_MAX,
  COMPETITION_WINNERS_MAX,
  type CompetitionEntry,
  type JudgeEntryInput,
} from '@tuval/shared';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text, useWindowDimensions, View } from 'react-native';

import { ArtworkImage } from '@/components/art/artwork-image';
import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { FormMessage, TextField } from '@/components/form';
import { Screen } from '@/components/screen';
import { EmptyState, LoadError, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { altText, artistName } from '@/lib/artwork-text';
import { formatDateTime } from '@/lib/dates';
import { refreshClubManagement, useJuryEntries, useManagedCompetition } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

type Notice = { tone: 'success' | 'error'; text: string } | null;

function EntryCard({
  entry,
  busy,
  editable,
  onJudge,
}: {
  entry: CompetitionEntry;
  busy: boolean;
  editable: boolean;
  onJudge: (entry: CompetitionEntry, input: JudgeEntryInput) => Promise<boolean>;
}) {
  const styles = useStyles();

  const { width } = useWindowDimensions();
  const [rank, setRank] = useState(entry.rank ? String(entry.rank) : '');
  const [award, setAward] = useState(entry.award ?? '');
  const [error, setError] = useState<string | null>(null);
  const disqualified = entry.status === 'disqualified';
  const boxWidth = width - spacing[3] * 2;
  const title = entry.artwork.title;

  async function place() {
    const rankText = rank.trim();
    const awardText = award.trim();
    // Both or neither: a placing has a number and a name.
    if ((rankText === '') !== (awardText === '')) {
      setError(t('clubManage.jury.errors.rankAward'));
      return;
    }
    const number = rankText === '' ? null : Number(rankText);
    if (
      number !== null &&
      !(Number.isInteger(number) && number >= 1 && number <= COMPETITION_WINNERS_MAX)
    ) {
      setError(t('clubManage.jury.errors.rankAward'));
      return;
    }
    setError(null);
    await onJudge(entry, { rank: number, award: awardText === '' ? null : awardText });
  }

  return (
    <View style={styles.entry}>
      <View style={styles.mat}>
        <ArtworkImage
          image={entry.artwork.image}
          alt={altText(entry.artwork)}
          width={boxWidth - spacing[2] * 2}
          height={boxWidth * 0.8}
        />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.meta}>
        {[
          artistName(entry.artwork),
          entry.shortlisted ? t('clubManage.jury.shortlisted') : null,
          disqualified ? t('clubManage.jury.disqualified') : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      {entry.statement ? (
        <View style={styles.statement}>
          <Text style={styles.label}>{t('clubManage.jury.statement')}</Text>
          <Text style={styles.body}>{entry.statement}</Text>
        </View>
      ) : null}
      {editable ? (
        <>
          <View style={styles.buttons}>
            <Button
              variant="link"
              disabled={busy || disqualified}
              onPress={() => void onJudge(entry, { shortlisted: !entry.shortlisted })}
            >
              {entry.shortlisted
                ? t('clubManage.jury.unshortlist')
                : t('clubManage.jury.shortlist')}
            </Button>
            <Button
              variant="link"
              disabled={busy}
              onPress={() => void onJudge(entry, { disqualified: !disqualified })}
            >
              {disqualified ? t('clubManage.jury.requalify') : t('clubManage.jury.disqualify')}
            </Button>
          </View>
          {!disqualified ? (
            <View style={styles.place}>
              <View style={styles.rank}>
                <TextField
                  label={t('clubManage.jury.rank')}
                  accessibilityLabel={t('clubManage.jury.rankLabel', { title })}
                  value={rank}
                  onChangeText={setRank}
                  keyboardType="number-pad"
                  maxLength={2}
                />
              </View>
              <View style={styles.award}>
                <TextField
                  label={t('clubManage.jury.award')}
                  accessibilityLabel={t('clubManage.jury.awardLabel', { title })}
                  placeholder={t('clubManage.jury.awardPlaceholder')}
                  value={award}
                  onChangeText={setAward}
                  maxLength={COMPETITION_AWARD_MAX}
                />
              </View>
            </View>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!disqualified ? (
            <Button variant="outline" disabled={busy} onPress={() => void place()}>
              {busy ? t('clubManage.jury.saving') : t('clubManage.jury.place')}
            </Button>
          ) : null}
        </>
      ) : entry.award ? (
        <Text style={styles.awardText}>
          {entry.rank}. {entry.award}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Jüri (ROADMAP 8.7), the web's jury board: every entry large, shortlist, disqualify,
 * rank and award; then publish the results, which the API turns into a results post.
 */
export default function JuryScreen() {
  const styles = useStyles();

  const { id } = useLocalSearchParams<{ id: string }>();
  const competition = useManagedCompetition(id);
  const judging = competition.data?.phase === 'judging';
  const done = competition.data?.status === 'results_published';
  const entries = useJuryEntries(id, judging || done);
  const [filter, setFilter] = useState<'all' | 'shortlist'>('all');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function judge(entry: CompetitionEntry, input: JudgeEntryInput): Promise<boolean> {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.competitions[':id'].entries[':entryId'].$patch({
        param: { id, entryId: entry.id },
        json: input,
      });
      if (res.status !== 200) {
        setNotice({ tone: 'error', text: t('clubManage.jury.errors.generic') });
        return false;
      }
      await entries.refetch();
      return true;
    } catch {
      setNotice({ tone: 'error', text: t('clubManage.jury.errors.generic') });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const all = entries.data ?? [];
  const winners = all
    .filter((entry) => entry.status !== 'disqualified' && entry.rank !== null && entry.award)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));

  async function publish() {
    const ranks = winners.map((entry) => entry.rank);
    if (new Set(ranks).size !== ranks.length) {
      setNotice({ tone: 'error', text: t('clubManage.jury.errors.duplicateRank') });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.competitions[':id'].results.$post({
        param: { id },
        json: {
          winners: winners.map((entry) => ({
            entryId: entry.id,
            rank: entry.rank ?? 1,
            award: entry.award ?? '',
          })),
        },
      });
      const status: number = res.status;
      if (status !== 200 && status !== 204) {
        setNotice({ tone: 'error', text: t('clubManage.jury.errors.generic') });
        return;
      }
      setNotice({ tone: 'success', text: t('clubManage.jury.done') });
      await refreshClubManagement();
    } catch {
      setNotice({ tone: 'error', text: t('clubManage.jury.errors.generic') });
    } finally {
      setBusy(false);
    }
  }

  function confirmPublish() {
    if (winners.length === 0) {
      setNotice({ tone: 'error', text: t('clubManage.jury.noWinners') });
      return;
    }
    Alert.alert(t('clubManage.jury.publish'), t('clubManage.jury.confirm'), [
      { text: t('clubManage.jury.keep'), style: 'cancel' },
      { text: t('clubManage.jury.publish'), onPress: () => void publish() },
    ]);
  }

  const data = competition.data;
  let body;
  if (data) {
    const shown = filter === 'shortlist' ? all.filter((entry) => entry.shortlisted) : all;
    const shortlisted = all.filter((entry) => entry.shortlisted).length;
    body = (
      <>
        <Text style={styles.name}>{data.title}</Text>
        <Text style={styles.body}>{t('clubManage.jury.intro')}</Text>
        {notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null}
        {data.phase === 'open' || data.phase === 'upcoming' ? (
          <Text style={styles.note}>
            {t('clubManage.jury.notYet', {
              date: data.submissionDeadline ? formatDateTime(data.submissionDeadline) : '—',
            })}
          </Text>
        ) : null}
        {done ? <Text style={styles.note}>{t('clubManage.jury.done')}</Text> : null}
        {entries.data ? (
          all.length === 0 ? (
            <EmptyState>{t('clubManage.jury.empty')}</EmptyState>
          ) : (
            <>
              <Text style={styles.meta}>
                {t('clubManage.jury.count', { count: all.length })} ·{' '}
                {shortlisted === 0
                  ? t('clubManage.jury.shortlistEmpty')
                  : t('clubManage.jury.shortlistCount', { count: shortlisted })}
              </Text>
              <View accessibilityRole="radiogroup" style={styles.chips}>
                <Chip
                  label={t('clubManage.jury.filter.all')}
                  selected={filter === 'all'}
                  onPress={() => setFilter('all')}
                />
                <Chip
                  label={t('clubManage.jury.filter.shortlist')}
                  selected={filter === 'shortlist'}
                  onPress={() => setFilter('shortlist')}
                />
              </View>
              {shown.map((entry) => (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  busy={busy}
                  editable={judging}
                  onJudge={judge}
                />
              ))}
              {judging ? (
                <View style={styles.publish}>
                  <Text style={styles.hint}>{t('clubManage.jury.publishHint')}</Text>
                  <Text style={styles.meta}>
                    {t('clubManage.jury.winners', { count: winners.length })}
                  </Text>
                  <Button disabled={busy} onPress={confirmPublish}>
                    {busy ? t('clubManage.jury.publishing') : t('clubManage.jury.publish')}
                  </Button>
                </View>
              ) : null}
            </>
          )
        ) : entries.isError ? (
          <LoadError onRetry={() => void entries.refetch()} />
        ) : judging || done ? (
          <Skeleton shape="list" rows={2} />
        ) : null}
      </>
    );
  } else if (data === null) {
    body = <EmptyState>{t('competitions.page.notFound')}</EmptyState>;
  } else if (competition.isError) {
    body = <LoadError onRetry={() => void competition.refetch()} />;
  } else {
    body = <Skeleton shape="list" rows={3} />;
  }

  return (
    <Screen underHeader>
      <Stack.Screen options={{ title: t('clubManage.manageCompetitions.list.jury') }} />
      {body}
    </Screen>
  );
}

const useStyles = makeStyles((c) => ({
  name: { ...type('h3'), color: c.text },
  body: { ...type('body'), color: c.text },
  note: {
    ...type('body'),
    color: c.text,
    backgroundColor: c.wall,
    padding: spacing[2],
  },
  meta: { ...type('small'), color: c.muted },
  hint: { ...type('small'), color: c.muted },
  label: { ...type('label'), color: c.text },
  error: { ...type('small'), color: c.danger },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[1] },
  entry: {
    gap: spacing[1],
    paddingTop: spacing[3],
    borderTopWidth: 1,
    borderColor: c.cetvel,
  },
  mat: { alignItems: 'center', backgroundColor: c.wall, padding: spacing[2] },
  title: { ...type('title'), fontSize: 18, color: c.text },
  statement: { gap: 2 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  place: { flexDirection: 'row', gap: spacing[2] },
  rank: { width: 88 },
  award: { flex: 1 },
  awardText: { ...type('label'), color: c.warning },
  publish: {
    gap: spacing[1],
    paddingTop: spacing[3],
    borderTopWidth: 1,
    borderColor: c.cetvel,
  },
}));
