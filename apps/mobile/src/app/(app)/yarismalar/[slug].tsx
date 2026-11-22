import { POST_COVER_SIZE, type CompetitionDetail, type CompetitionEntry } from '@tuval/shared';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { SalonColumns } from '@/components/art/hangings';
import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { remainingUntil } from '@/features/clubs/club-state';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { formatDateTime, formatDay } from '@/lib/dates';
import { artworkHref } from '@/lib/navigation';
import { refreshCompetitions, useCompetition, useCompetitionEntries } from '@/lib/queries';
import { makeStyles, spacing, type, useColors } from '@/theme';

const GUTTER = spacing[3];

type Notice = { tone: 'success' | 'error'; text: string } | null;

function Fact({ label, value }: { label: string; value: string }) {
  const styles = useStyles();

  return (
    <View style={styles.cell}>
      <Text style={styles.cellName}>{label}</Text>
      <Text style={styles.body}>{value}</Text>
    </View>
  );
}

function Heading({ children }: { children: string }) {
  const styles = useStyles();

  return (
    <Text style={styles.heading} accessibilityRole="header">
      {children}
    </Text>
  );
}

function readPost(slug: string) {
  router.push({ pathname: '/magazin/[slug]', params: { slug } });
}

/** Dates, time left, and the way in: "Yarışmaya katıl", or why not. */
function EntryPanel({
  competition,
  onWithdraw,
  busy,
}: {
  competition: CompetitionDetail;
  onWithdraw: (entry: CompetitionEntry) => void;
  busy: boolean;
}) {
  const styles = useStyles();

  const { phase, viewer } = competition;
  const left =
    phase === 'open' && competition.submissionDeadline
      ? remainingUntil(competition.submissionDeadline)
      : null;

  return (
    <View style={styles.section}>
      <View style={styles.facts}>
        {competition.startsAt ? (
          <Fact
            label={t('competitions.page.startsAt')}
            value={formatDateTime(competition.startsAt)}
          />
        ) : null}
        {competition.submissionDeadline ? (
          <Fact
            label={t('competitions.page.deadline')}
            value={formatDateTime(competition.submissionDeadline)}
          />
        ) : null}
        {competition.resultsAt ? (
          <Fact label={t('competitions.page.resultsAt')} value={formatDay(competition.resultsAt)} />
        ) : null}
        {left ? (
          <Fact
            label={t('competitions.page.remaining')}
            value={t('competitions.page.remainingValue', { ...left })}
          />
        ) : null}
      </View>

      {phase === 'upcoming' && competition.startsAt ? (
        <Text style={styles.body}>
          {t('competitions.page.upcomingNote', { date: formatDateTime(competition.startsAt) })}
        </Text>
      ) : null}
      {phase === 'judging' ? (
        <Text style={styles.body}>{t('competitions.page.closedNote')}</Text>
      ) : null}
      {phase === 'cancelled' ? (
        <Text style={styles.body}>{t('competitions.page.cancelledNote')}</Text>
      ) : null}

      {viewer.canEnter ? (
        <Button
          onPress={() =>
            router.push({ pathname: '/yarismalar/katil/[id]', params: { id: competition.id } })
          }
        >
          {t('competitions.enter.button')}
        </Button>
      ) : phase === 'open' && viewer.blockedBy ? (
        <Text style={styles.note}>{t(`competitions.page.blocked.${viewer.blockedBy}`)}</Text>
      ) : null}

      {viewer.entries.length > 0 ? (
        <View style={styles.section}>
          <Heading>{t('competitions.page.yourEntries')}</Heading>
          {viewer.entries.map((entry) => (
            <View key={entry.id} style={styles.entryRow}>
              <Pressable
                accessibilityRole="link"
                onPress={() => router.push(artworkHref(entry.artwork))}
                style={styles.entryText}
              >
                <Text style={styles.title}>{entry.artwork.title}</Text>
                <Text style={styles.meta}>
                  {[
                    entry.status === 'disqualified' ? t('competitions.page.disqualified') : null,
                    entry.award,
                  ]
                    .filter(Boolean)
                    .join(' · ') || formatDay(entry.submittedAt)}
                </Text>
              </Pressable>
              {phase === 'open' && entry.status !== 'disqualified' ? (
                <Button
                  variant="link"
                  disabled={busy}
                  accessibilityLabel={t('competitions.withdraw.name', {
                    title: entry.artwork.title,
                  })}
                  onPress={() => onWithdraw(entry)}
                >
                  {t('competitions.withdraw.button')}
                </Button>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Entries({ competition }: { competition: CompetitionDetail }) {
  const styles = useStyles();
  const c = useColors();

  const { width } = useWindowDimensions();
  const entries = useCompetitionEntries(competition.id, competition.entriesVisible);
  if (!competition.entriesVisible) {
    return (
      <Text style={styles.note}>
        {t(`competitions.page.entriesHidden.${competition.entriesVisibility}`)}
      </Text>
    );
  }
  if (!entries.data) {
    return entries.isError ? (
      <LoadError onRetry={() => void entries.refetch()} />
    ) : (
      <Skeleton rows={1} />
    );
  }
  const artworks = entries.data.pages.flatMap((page) => page.items.map((entry) => entry.artwork));
  if (artworks.length === 0) return <EmptyState>{t('competitions.page.entriesEmpty')}</EmptyState>;
  return (
    <View style={styles.section}>
      <SalonColumns
        artworks={artworks}
        width={width - GUTTER * 2}
        theme={c.wallTheme}
        label="minimal"
        onOpen={(artwork) => router.push(artworkHref(artwork))}
      />
      {entries.hasNextPage ? (
        <Button
          variant="outline"
          disabled={entries.isFetchingNextPage}
          onPress={() => void entries.fetchNextPage()}
        >
          {t('clubs.page.more')}
        </Button>
      ) : null}
    </View>
  );
}

function Winners({ winners }: { winners: CompetitionEntry[] }) {
  const styles = useStyles();

  return (
    <View style={styles.section}>
      <Heading>{t('competitions.page.winners')}</Heading>
      {winners.map((entry) => (
        <Pressable
          key={entry.id}
          accessibilityRole="link"
          onPress={() => router.push(artworkHref(entry.artwork))}
          style={({ pressed }) => [styles.entryRow, pressed && styles.pressed]}
        >
          <View style={styles.entryText}>
            {entry.award ? <Text style={styles.award}>{entry.award}</Text> : null}
            <Text style={styles.title}>{entry.artwork.title}</Text>
            <Text style={styles.meta}>
              {entry.artwork.artist.firstName} {entry.artwork.artist.lastName}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

function CompetitionView({ competition }: { competition: CompetitionDetail }) {
  const styles = useStyles();

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function withdraw(entry: CompetitionEntry) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.competitions[':id'].entries[':entryId'].$delete({
        param: { id: competition.id, entryId: entry.id },
      });
      const status: number = res.status;
      if (status !== 204 && status !== 200) throw new Error(`withdraw ${status}`);
      setNotice({ tone: 'success', text: t('competitions.withdraw.done') });
      await refreshCompetitions();
    } catch {
      setNotice({ tone: 'error', text: t('competitions.withdraw.error') });
    } finally {
      setBusy(false);
    }
  }

  function confirmWithdraw(entry: CompetitionEntry) {
    Alert.alert(
      t('competitions.withdraw.title'),
      t('competitions.withdraw.body', { title: entry.artwork.title }),
      [
        { text: t('competitions.withdraw.cancel'), style: 'cancel' },
        {
          text: t('competitions.withdraw.confirm'),
          style: 'destructive',
          onPress: () => void withdraw(entry),
        },
      ],
    );
  }

  const media = competition.allowedMedia
    ? competition.allowedMedia.map((medium) => t(`art.medium.${medium}`)).join(', ')
    : t('competitions.page.anyMedium');

  return (
    <>
      {competition.coverUrl ? (
        <Image
          source={{ uri: competition.coverUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
          style={styles.cover}
        />
      ) : null}
      <View style={styles.headerText}>
        <Text style={styles.phase}>{t(`competitions.phase.${competition.phase}`)}</Text>
        <Text style={styles.name} accessibilityRole="header">
          {competition.title}
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={() =>
            router.push({ pathname: '/kulupler/[slug]', params: { slug: competition.club.slug } })
          }
          style={styles.club}
        >
          {competition.club.logoUrl ? (
            <Image
              source={{ uri: competition.club.logoUrl }}
              contentFit="cover"
              cachePolicy="disk"
              accessibilityIgnoresInvertColors
              style={styles.logo}
            />
          ) : null}
          <Text style={styles.clubName}>
            {t('competitions.page.organizer')}: {competition.club.name}
          </Text>
        </Pressable>
        <Text style={styles.meta}>
          {competition.entryCount > 0
            ? t('competitions.page.entryCount', { count: competition.entryCount })
            : t('competitions.page.noEntries')}
        </Text>
      </View>

      {notice ? <FormMessage tone={notice.tone}>{notice.text}</FormMessage> : null}
      <EntryPanel competition={competition} busy={busy} onWithdraw={confirmWithdraw} />

      {competition.winners.length > 0 ? <Winners winners={competition.winners} /> : null}

      {competition.description.length > 0 ? (
        <View style={styles.section}>
          <Heading>{t('competitions.page.about')}</Heading>
          {competition.description.map((paragraph, index) => (
            <Text key={index} style={styles.body}>
              {paragraph}
            </Text>
          ))}
        </View>
      ) : null}

      {competition.rules.length > 0 ? (
        <View style={styles.section}>
          <Heading>{t('competitions.page.rules')}</Heading>
          {competition.rules.map((rule, index) => (
            <Text key={index} style={styles.body}>
              {index + 1}. {rule}
            </Text>
          ))}
        </View>
      ) : null}

      <View style={styles.facts}>
        <Fact
          label={t('competitions.page.who')}
          value={t(`competitions.page.eligibility.${competition.eligibility}`)}
        />
        <Fact label={t('competitions.page.media')} value={media} />
        <Fact
          label={t('competitions.page.perUserLabel')}
          value={String(competition.maxEntriesPerUser)}
        />
        {competition.prizes ? (
          <Fact label={t('competitions.page.prizes')} value={competition.prizes} />
        ) : null}
        {competition.judges.length > 0 ? (
          <Fact
            label={t('competitions.page.judges')}
            value={competition.judges.map((j) => `${j.firstName} ${j.lastName}`).join(', ')}
          />
        ) : null}
      </View>

      {competition.postSlug || competition.resultsPostSlug ? (
        <View style={styles.links}>
          {competition.resultsPostSlug ? (
            <Button variant="link" onPress={() => readPost(competition.resultsPostSlug ?? '')}>
              {t('competitions.page.resultsPost')}
            </Button>
          ) : null}
          {competition.postSlug ? (
            <Button variant="link" onPress={() => readPost(competition.postSlug ?? '')}>
              {t('competitions.page.announcement')}
            </Button>
          ) : null}
        </View>
      ) : null}

      <View style={styles.section}>
        <Heading>{t('competitions.page.entries')}</Heading>
        <Entries competition={competition} />
      </View>
    </>
  );
}

/**
 * A competition (ROADMAP 8.7), as the web's /yarismalar/[slug]: phase, dates and time
 * left, the way in, one's own entries, the brief and rules, then winners and entries.
 */
export default function CompetitionScreen() {
  const styles = useStyles();

  const { slug } = useLocalSearchParams<{ slug: string }>();
  const competition = useCompetition(slug);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    await refreshCompetitions();
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <Stack.Screen options={{ title: t('competitions.page.title') }} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        {competition.data ? (
          <>
            {competition.isError ? <OfflineNote /> : null}
            <CompetitionView competition={competition.data} />
          </>
        ) : competition.data === null ? (
          <EmptyState>{t('competitions.page.notFound')}</EmptyState>
        ) : competition.isError ? (
          <LoadError onRetry={() => void competition.refetch()} />
        ) : (
          <Skeleton rows={3} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  content: { gap: spacing[4], padding: GUTTER, paddingBottom: spacing[5] },
  cover: { width: '100%', aspectRatio: POST_COVER_SIZE.width / POST_COVER_SIZE.height },
  headerText: { gap: spacing[1] },
  phase: { ...type('meta'), color: c.warning },
  name: { ...type('h2'), color: c.text },
  club: { flexDirection: 'row', alignItems: 'center', gap: spacing[1], minHeight: 44 },
  logo: { width: 28, height: 28, borderRadius: 14 },
  clubName: { ...type('label'), color: c.text, textDecorationLine: 'underline' },
  section: { gap: spacing[2] },
  heading: {
    ...type('h3'),
    color: c.text,
    paddingBottom: spacing[1],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  facts: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: c.cetvel },
  cell: {
    gap: 2,
    padding: spacing[2],
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  cellName: { ...type('meta'), color: c.muted },
  body: { ...type('body'), color: c.text },
  note: { ...type('body'), color: c.muted },
  meta: { ...type('small'), color: c.muted },
  title: { ...type('title'), fontSize: 18, color: c.text },
  award: { ...type('label'), color: c.warning },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 56,
    paddingVertical: spacing[1],
    borderTopWidth: 1,
    borderColor: c.cetvel,
  },
  entryText: { flex: 1, gap: 2 },
  pressed: { opacity: 0.7 },
  links: { alignItems: 'flex-start', gap: spacing[1] },
}));
