import { ROOM_TICKING, roomPhaseOf } from '@tuval/shared';
import { useKeepAwake } from 'expo-keep-awake';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { setActiveLiveEvent } from '@/features/live-events/active-event';
import {
  RoomDrawing,
  RoomFinal,
  RoomIntro,
  RoomNote,
  RoomResults,
  RoomVote,
  RoomWaiting,
} from '@/features/live-events/room';
import { t } from '@/i18n';
import { useLiveEventChannel, useServerNow } from '@/lib/live-event-channel';
import { refreshLiveEvents, useLiveEvent } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

/**
 * A participant's room in the app (ROADMAP 11.9, EVENTS.md §4), the web's room
 * (`/etkinlikler/[slug]/oda`, 11.8) on the phone: one screen for the whole evening on the
 * live channel and the server's clock. Waiting; the countdown and the photo; "voting
 * begins"; five score bands; the places as the stage brings them out; one's own place.
 * The screen stays awake while it is open, and the vote's push needs no banner here.
 * The phone's only stream: the event's page closes its own while this one is on top.
 */
export default function LiveEventRoomScreen() {
  useKeepAwake();
  const styles = useStyles();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const event = useLiveEvent(slug);
  const eventId = event.data?.id ?? null;
  const live = useLiveEventChannel(eventId);
  const state = live.state;
  const ticking = state !== null && ROOM_TICKING.includes(state.status);
  const serverNow = useServerNow(live.offsetMs, ticking, 250);
  const room = state ? roomPhaseOf(state, serverNow) : null;

  useFocusEffect(
    useCallback(() => {
      if (!eventId) return;
      setActiveLiveEvent(eventId);
      return () => setActiveLiveEvent(null);
    }, [eventId]),
  );

  // The room is for those who joined: anyone else goes to the event's page to join.
  const outside = state !== null && !state.viewer.joined;
  useEffect(() => {
    if (outside) router.replace({ pathname: '/etkinlikler/[slug]', params: { slug } });
  }, [outside, slug]);

  // Once it is over, the lists and the event's archive read again, once.
  const finished = room?.phase === 'finished';
  const told = useRef(false);
  useEffect(() => {
    if (!finished || told.current) return;
    told.current = true;
    void refreshLiveEvents();
  }, [finished]);

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <Stack.Screen
        options={{
          title: event.data?.title ?? t('liveEvents.room.title'),
          headerRight: () =>
            room ? (
              <Text style={styles.status}>{t(`liveEvents.status.${room.status}`)}</Text>
            ) : null,
        }}
      />
      {event.data === null ? (
        <RoomNote>{t('liveEvents.page.notFound')}</RoomNote>
      ) : !state || !room ? (
        <RoomNote>{t('liveEvents.room.connecting')}</RoomNote>
      ) : room.phase === 'waiting' ? (
        <RoomWaiting state={state} />
      ) : room.phase === 'drawing' ? (
        <RoomDrawing state={state} status={room.status} serverNow={serverNow} slug={slug} />
      ) : room.phase === 'intro' ? (
        <RoomIntro />
      ) : room.phase === 'voting' ? (
        <RoomVote state={state} serverNow={serverNow} />
      ) : room.phase === 'results' ? (
        <RoomResults state={state} />
      ) : room.phase === 'finished' ? (
        <RoomFinal state={state} slug={slug} />
      ) : (
        <RoomNote>{t(`liveEvents.status.${room.status}`)}</RoomNote>
      )}
      {live.mode === 'polling' ? (
        <Text style={styles.note}>{t('liveEvents.room.reconnecting')}</Text>
      ) : null}
    </SafeAreaView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  status: { ...type('meta'), color: c.muted },
  note: {
    ...type('small'),
    color: c.muted,
    textAlign: 'center',
    paddingHorizontal: spacing[3],
    paddingBottom: spacing[2],
  },
}));
