import {
  formatCountdown,
  LIVE_EVENT_ACTIVE,
  LIVE_EVENT_JOINABLE,
  LIVE_EVENT_SUBMITTING,
  liveStateDeadline,
  liveStateStatusAt,
  POST_COVER_SIZE,
  remainingMs,
  type LiveEventDetail,
} from '@tuval/shared';
import { Image } from 'expo-image';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { setActiveLiveEvent } from '@/features/live-events/active-event';
import { ResultsCard } from '@/features/live-events/results-card';
import { VoteSheet } from '@/features/live-events/vote-sheet';
import { EmptyState, LoadError, OfflineNote, Skeleton } from '@/components/states';
import { t } from '@/i18n';
import { api, errorCodeOf } from '@/lib/api';
import { formatDateTime, formatTime } from '@/lib/dates';
import { useLiveEventChannel, useServerNow } from '@/lib/live-event-channel';
import { refreshLiveEvents, useLiveEvent } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

const GUTTER = spacing[3];

type JoinError = 'LIVE_EVENT_FULL' | 'LIVE_EVENT_CLOSED' | 'tooMany' | 'generic';

function Fact({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.cell}>
      <Text style={styles.cellName}>{label}</Text>
      <Text style={styles.body}>{value}</Text>
    </View>
  );
}

/**
 * A live event (ROADMAP 11.1, 11.2, EVENTS.md §4): what, when, where, for whom, the places
 * left, and joining or leaving. The stage's QR code and the six-digit code lead here.
 * While it is out and not over, the status, the places and the countdown come live; a new
 * status reads the event again, so joining follows.
 */
function LiveEventView({ event }: { event: LiveEventDetail }) {
  const styles = useStyles();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<JoinError | null>(null);
  const { viewer } = event;
  const channel = useLiveEventChannel(LIVE_EVENT_ACTIVE.includes(event.status) ? event.id : null);
  const live = channel.state;
  const ticking = live?.status === 'drawing' || live?.status === 'submitting';
  const serverNow = useServerNow(channel.offsetMs, ticking);
  const status = live ? liveStateStatusAt(live, serverNow) : event.status;
  const deadline = live ? liveStateDeadline(live, status) : null;
  const participantCount = live?.participantCount ?? event.participantCount;

  // While this screen is open, the vote's push needs no banner.
  useFocusEffect(
    useCallback(() => {
      setActiveLiveEvent(event.id);
      return () => setActiveLiveEvent(null);
    }, [event.id]),
  );

  const stored = live?.status ?? event.status;
  const shown = useRef(event.status);
  useEffect(() => {
    if (stored === shown.current) return;
    shown.current = stored;
    void refreshLiveEvents();
  }, [stored]);

  async function act(action: 'join' | 'leave') {
    setBusy(true);
    setError(null);
    try {
      const res = await api['live-events'][':id'][action].$post({ param: { id: event.id } });
      const status: number = res.status;
      if (status === 429) return setError('tooMany');
      if (status !== 200) {
        const code = await errorCodeOf(res);
        return setError(
          code === 'LIVE_EVENT_FULL' || code === 'LIVE_EVENT_CLOSED' ? code : 'generic',
        );
      }
      await refreshLiveEvents();
    } catch {
      setError('generic');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {event.coverUrl ? (
        <Image
          source={{ uri: event.coverUrl }}
          contentFit="cover"
          cachePolicy="disk"
          accessibilityIgnoresInvertColors
          style={styles.cover}
        />
      ) : null}
      <View style={styles.headerText}>
        <Text style={styles.kind}>
          {t(`liveEvents.type.${event.type}`)} · {t(`liveEvents.status.${status}`)}
        </Text>
        <Text style={styles.name} accessibilityRole="header">
          {event.title}
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={() =>
            router.push({ pathname: '/kulupler/[slug]', params: { slug: event.club.slug } })
          }
          style={styles.club}
        >
          {event.club.logoUrl ? (
            <Image
              source={{ uri: event.club.logoUrl }}
              contentFit="cover"
              cachePolicy="disk"
              accessibilityIgnoresInvertColors
              style={styles.logo}
            />
          ) : null}
          <Text style={styles.clubName}>
            {t('liveEvents.page.organizer')}: {event.club.name}
          </Text>
        </Pressable>
      </View>

      <View style={styles.facts}>
        {event.scheduledAt ? (
          <Fact label={t('liveEvents.page.when')} value={formatDateTime(event.scheduledAt)} />
        ) : null}
        {event.location ? <Fact label={t('liveEvents.page.where')} value={event.location} /> : null}
        <Fact label={t('liveEvents.page.who')} value={t(`liveEvents.audience.${event.audience}`)} />
        <Fact
          label={t('liveEvents.page.places')}
          value={t('liveEvents.page.placesValue', {
            count: participantCount,
            capacity: event.capacity,
          })}
        />
        <Fact
          label={t('liveEvents.page.drawTime')}
          value={t('liveEvents.page.drawMinutes', { count: event.settings.drawMinutes })}
        />
      </View>

      {status === 'results' || status === 'finished' ? (
        <ResultsCard
          live={live?.results ?? null}
          archive={event.results}
          finished={status === 'finished'}
        />
      ) : null}

      {deadline ? (
        <View style={styles.countdown} accessibilityLiveRegion="none">
          <Text style={styles.cellName}>
            {status === 'drawing'
              ? t('liveEvents.live.drawingLeft')
              : t('liveEvents.live.submitLeft')}
          </Text>
          <Text style={styles.timer} accessibilityRole="timer">
            {formatCountdown(remainingMs(deadline, 0, serverNow))}
          </Text>
          {channel.mode === 'polling' ? (
            <Text style={styles.note}>{t('liveEvents.live.reconnecting')}</Text>
          ) : null}
        </View>
      ) : null}

      <View style={styles.section}>
        {event.status === 'cancelled' ? (
          <Text style={styles.note}>{t('liveEvents.page.cancelledNote')}</Text>
        ) : viewer.joined ? (
          <>
            <Text style={styles.body} accessibilityLiveRegion="polite">
              {LIVE_EVENT_JOINABLE.includes(event.status)
                ? t('liveEvents.page.joined')
                : event.status === 'finished'
                  ? t('liveEvents.page.joinedOver')
                  : t('liveEvents.page.joinedRunning')}
            </Text>
            {live && LIVE_EVENT_SUBMITTING.includes(status) ? (
              <>
                {live.viewer.submittedAt ? (
                  <Text style={styles.body}>
                    {t('liveEvents.page.sentAt', { time: formatTime(live.viewer.submittedAt) })}
                  </Text>
                ) : null}
                <Button
                  variant={live.viewer.submittedAt ? 'outline' : 'primary'}
                  onPress={() =>
                    router.push({ pathname: '/yukle/kamera', params: { etkinlik: event.slug } })
                  }
                >
                  {live.viewer.submittedAt
                    ? t('liveEvents.page.retake')
                    : t('liveEvents.page.take')}
                </Button>
              </>
            ) : null}
            {live?.viewer.canVote ? (
              <VoteSheet
                eventId={event.id}
                state={live}
                offsetMs={channel.offsetMs}
                slideSeconds={event.settings.slideSeconds}
              />
            ) : null}
            {LIVE_EVENT_JOINABLE.includes(event.status) ? (
              <Button variant="outline" disabled={busy} onPress={() => void act('leave')}>
                {t('liveEvents.page.leave')}
              </Button>
            ) : null}
          </>
        ) : viewer.canJoin ? (
          <Button disabled={busy} onPress={() => void act('join')}>
            {t('liveEvents.page.join')}
          </Button>
        ) : viewer.blockedBy ? (
          <Text style={styles.note}>{t(`liveEvents.page.blocked.${viewer.blockedBy}`)}</Text>
        ) : null}
        {error ? (
          <FormMessage tone="error">{t(`liveEvents.page.errors.${error}`)}</FormMessage>
        ) : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">
          {t('liveEvents.page.about')}
        </Text>
        {event.description.map((paragraph, index) => (
          <Text key={index} style={styles.body}>
            {paragraph}
          </Text>
        ))}
        <Text style={styles.note}>{t(`liveEvents.typeHint.${event.type}`)}</Text>
      </View>

      {event.postSlug ? (
        <View style={styles.links}>
          <Button
            variant="link"
            onPress={() =>
              router.push({ pathname: '/magazin/[slug]', params: { slug: event.postSlug ?? '' } })
            }
          >
            {t('liveEvents.page.announcement')}
          </Button>
        </View>
      ) : null}
    </>
  );
}

export default function LiveEventScreen() {
  const styles = useStyles();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const event = useLiveEvent(slug);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    await refreshLiveEvents();
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <Stack.Screen options={{ title: t('liveEvents.page.title') }} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        {event.data ? (
          <>
            {event.isError ? <OfflineNote /> : null}
            <LiveEventView event={event.data} />
          </>
        ) : event.data === null ? (
          <EmptyState>{t('liveEvents.page.notFound')}</EmptyState>
        ) : event.isError ? (
          <LoadError onRetry={() => void event.refetch()} />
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
  kind: { ...type('meta'), color: c.warning },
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
  links: { alignItems: 'flex-start', gap: spacing[1] },
  countdown: {
    gap: spacing[1],
    paddingVertical: spacing[2],
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  timer: { ...type('display'), color: c.text, fontVariant: ['tabular-nums'] },
}));
