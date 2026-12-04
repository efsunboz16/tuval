import {
  LIVE_EVENT_SCORES,
  formatCountdown,
  liveStateDeadline,
  ownPlaceOf,
  placeLinesOf,
  remainingMs,
  voteAnswerOf,
  voteScreenOf,
  type LiveEventState,
  type LiveEventStatus,
  type VoteError,
} from '@tuval/shared';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
} from 'react-native-reanimated';
import { tokens } from '@tuval/tokens';

import { Button } from '@/components/button';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { formatTime } from '@/lib/dates';
import { errorBuzz, selectionTick, successBuzz } from '@/lib/haptics';
import { makeStyles, pigments, spacing, type } from '@/theme';

import { ResultsCard } from './results-card';

/** The middle of an otherwise empty room: a title, a line under it, maybe more. */
function Middle({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.middle}>{children}</View>;
}

/** In the lobby: joined, and how many are here. */
export function RoomWaiting({ state }: { state: LiveEventState }) {
  const styles = useStyles();
  return (
    <Middle>
      <Text style={styles.title} accessibilityRole="header">
        {t('liveEvents.room.waiting')}
      </Text>
      <Text style={styles.hint}>{t('liveEvents.room.waitingHint')}</Text>
      <Text style={styles.meta} accessibilityLiveRegion="polite">
        {t('liveEvents.room.people', { count: state.participantCount })}
      </Text>
    </Middle>
  );
}

/**
 * The time left, large, and under it the photo: the guided camera in the event's mode,
 * which sends and comes back here. Once sent, when, and taking it again.
 */
export function RoomDrawing({
  state,
  status,
  serverNow,
  slug,
}: {
  state: LiveEventState;
  status: LiveEventStatus;
  serverNow: number;
  slug: string;
}) {
  const styles = useStyles();
  const left = remainingMs(liveStateDeadline(state, status), 0, serverNow);
  const sentAt = state.viewer.submittedAt;
  return (
    <ScrollView contentContainerStyle={styles.drawing}>
      <View style={styles.clock}>
        <Text style={styles.meta}>
          {status === 'drawing'
            ? t('liveEvents.room.drawingLeft')
            : t('liveEvents.room.submitLeft')}
        </Text>
        <Text
          style={styles.countdown}
          accessibilityRole="timer"
          accessibilityLiveRegion="none"
          adjustsFontSizeToFit
          numberOfLines={1}
        >
          {formatCountdown(left)}
        </Text>
      </View>
      <View style={styles.send}>
        <Text style={sentAt ? styles.body : styles.hint} accessibilityLiveRegion="polite">
          {sentAt
            ? t('liveEvents.room.sentAt', { time: formatTime(sentAt) })
            : t('liveEvents.room.takeHint')}
        </Text>
        <Button
          variant={sentAt ? 'outline' : 'primary'}
          onPress={() => router.push({ pathname: '/yukle/kamera', params: { etkinlik: slug } })}
        >
          {sentAt ? t('liveEvents.room.retake') : t('liveEvents.room.take')}
        </Button>
      </View>
    </ScrollView>
  );
}

/** The five scores, each its own pigment and the number on it (AA text on each); 5 on top. */
const BANDS: Record<number, { fill: string; text: string }> = {
  5: { fill: pigments.prusya, text: pigments.titanyum },
  4: { fill: pigments.krom, text: pigments.titanyum },
  3: { fill: pigments.kadmiyum, text: pigments.payne },
  2: { fill: pigments.okr, text: pigments.titanyum },
  1: { fill: pigments.alizarin, text: pigments.titanyum },
};
const TOP_DOWN = [...LIVE_EVENT_SCORES].reverse();
const bandOf = (score: number) => BANDS[score] ?? { fill: pigments.kadmiyum, text: pigments.payne };

/** The words settle in as a work is hung: from a little above, on the hang spring. */
const HANG_IN = FadeInDown.springify()
  .stiffness(tokens.spring.hang.stiffness)
  .damping(tokens.spring.hang.damping);

/** The pigments of "voting begins", left to right as on the stage: 1 to 5. */
const RISING = [...LIVE_EVENT_SCORES];

/** One column of "voting begins", rising from the bottom in turn (DESIGN.md §7.2-10). */
function IntroBand({ score, index, still }: { score: number; index: number; still: boolean }) {
  const styles = useStyles();
  const risen = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (still) return;
    risen.value = withDelay(90 * index, withSpring(1, tokens.spring.hang));
  }, [risen, index, still]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scaleY: risen.value }] }));
  return (
    <Animated.View style={[styles.introBand, { backgroundColor: bandOf(score).fill }, animated]} />
  );
}

/**
 * "Voting begins", as on the stage: the five score pigments rise under the words one
 * after another; with reduced motion they simply stand.
 */
export function RoomIntro() {
  const styles = useStyles();
  const still = useReducedMotion();
  return (
    <View style={styles.intro}>
      <Middle>
        <Animated.Text
          entering={still ? undefined : HANG_IN}
          style={styles.display}
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
        >
          {t('liveEvents.room.intro')}
        </Animated.Text>
        <Text style={styles.hint}>{t('liveEvents.room.introHint')}</Text>
      </Middle>
      <View style={styles.introBands} accessibilityElementsHidden importantForAccessibility="no">
        {RISING.map((score, index) => (
          <IntroBand key={score} score={score} index={index} still={still} />
        ))}
      </View>
    </View>
  );
}

/** The body of an error answer: its code and details. */
async function failureOf(res: { json(): Promise<unknown> }) {
  try {
    const body = (await res.json()) as { error?: { code?: unknown; details?: unknown } };
    return {
      code: typeof body.error?.code === 'string' ? body.error.code : null,
      details: (body.error?.details as { score?: unknown } | undefined) ?? null,
    };
  } catch {
    return { code: null, details: null };
  }
}

/**
 * The vote (ROADMAP 11.9, EVENTS.md §3.6): five bands from top to bottom and nothing else;
 * the work is on the stage. Once given, the score fills the screen in its colour until
 * the next work. Someone who sent nothing watches the stage.
 */
export function RoomVote({ state, serverNow }: { state: LiveEventState; serverNow: number }) {
  const styles = useStyles();
  const [votes, setVotes] = useState<ReadonlyMap<string, number>>(new Map());
  const [sending, setSending] = useState<number | null>(null);
  /** An answer's error, for the slide it was about: a new work clears it. */
  const [failure, setFailure] = useState<{ slide: string; error: VoteError } | null>(null);
  const voting = state.voting;
  const screen = voteScreenOf(state, votes, serverNow);
  const slideKey = `${voting?.slideIndex ?? '-'}:${voting?.slide?.submissionId ?? '-'}`;
  const error = failure?.slide === slideKey ? failure.error : null;

  async function vote(submissionId: string, score: number) {
    selectionTick();
    setSending(score);
    setFailure(null);
    try {
      const res = await api['live-events'][':id'].votes.$post({
        param: { id: state.id },
        json: { submissionId, score },
      });
      const failed = res.status === 201 ? { code: null, details: null } : await failureOf(res);
      const answer = voteAnswerOf(res.status, failed.code, failed.details);
      if (answer.ok) {
        setVotes((current) => new Map(current).set(submissionId, answer.score ?? score));
        successBuzz();
      } else {
        setFailure({ slide: slideKey, error: answer.error });
        errorBuzz();
      }
    } catch {
      setFailure({ slide: slideKey, error: 'offline' });
      errorBuzz();
    } finally {
      setSending(null);
    }
  }

  if (!state.viewer.canVote) {
    return (
      <Middle>
        <Text style={styles.title}>{t('liveEvents.room.vote.watch')}</Text>
        <Text style={styles.hint}>{t('liveEvents.room.vote.watchHint')}</Text>
      </Middle>
    );
  }

  const left = voting
    ? state.paused
      ? voting.remainingMs
      : remainingMs(voting.slideEndsAt, 0, serverNow)
    : 0;

  return (
    <View style={styles.vote}>
      {voting && !voting.done ? (
        <View style={styles.voteTop}>
          <Text style={styles.label}>
            {t('liveEvents.room.vote.slide', {
              index: voting.slideIndex + 1,
              count: voting.slideCount,
            })}
          </Text>
          <Text
            style={styles.label}
            accessibilityRole="timer"
            accessibilityLabel={t('liveEvents.room.vote.timeLeft')}
          >
            {state.paused ? t('liveEvents.room.vote.paused') : formatCountdown(left)}
          </Text>
        </View>
      ) : null}

      {screen.kind === 'vote' ? (
        <View style={styles.bands} accessibilityLabel={t('liveEvents.room.vote.prompt')}>
          {TOP_DOWN.map((score) => {
            const band = bandOf(score);
            return (
              <Pressable
                key={score}
                accessibilityRole="button"
                accessibilityLabel={t('liveEvents.room.vote.score', { score })}
                disabled={sending !== null}
                onPress={() => void vote(screen.submissionId, score)}
                style={({ pressed }) => [
                  styles.band,
                  { backgroundColor: band.fill },
                  pressed && styles.pressed,
                  sending !== null && sending !== score && styles.waiting,
                ]}
              >
                <Text style={[styles.bandText, { color: band.text }]}>{score}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : screen.kind === 'voted' ? (
        <View
          style={[styles.voted, { backgroundColor: bandOf(screen.score).fill }]}
          accessibilityLiveRegion="polite"
        >
          <Text style={[styles.votedScore, { color: bandOf(screen.score).text }]}>
            {screen.score}
          </Text>
          <Text style={[styles.votedTitle, { color: bandOf(screen.score).text }]}>
            {t('liveEvents.room.vote.voted')}
          </Text>
          <Text style={[styles.votedHint, { color: bandOf(screen.score).text }]}>
            {t('liveEvents.room.vote.waitNext')}
          </Text>
        </View>
      ) : (
        <Middle>
          <Text style={styles.title} accessibilityLiveRegion="polite">
            {screen.kind === 'none'
              ? t('liveEvents.room.vote.watch')
              : t(`liveEvents.room.vote.${screen.kind}`)}
          </Text>
          {screen.kind === 'own' ? (
            <Text style={styles.hint}>{t('liveEvents.room.vote.ownHint')}</Text>
          ) : null}
        </Middle>
      )}
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {t(`liveEvents.room.vote.errors.${error}`)}
        </Text>
      ) : null}
    </View>
  );
}

/** While the stage brings the places out: those out so far. */
export function RoomResults({ state }: { state: LiveEventState }) {
  const styles = useStyles();
  return (
    <ScrollView contentContainerStyle={styles.list}>
      <ResultsCard live={state.results} archive={null} finished={false} />
    </ScrollView>
  );
}

/** One's own place, large, and the first five; the event's page for the rest. */
export function RoomFinal({ state, slug }: { state: LiveEventState; slug: string }) {
  const styles = useStyles();
  const own = ownPlaceOf(state.results, null);
  const lines = placeLinesOf(state.results, null);
  return (
    <ScrollView contentContainerStyle={styles.list}>
      {own ? (
        <View style={styles.own} accessibilityLiveRegion="polite">
          {own.rank !== null ? (
            <>
              <Text style={styles.place}>
                {t('liveEvents.room.final.rank', { rank: own.rank })}
              </Text>
              <Text style={styles.ofText}>{t('liveEvents.room.final.of', { count: own.of })}</Text>
            </>
          ) : (
            <Text style={styles.ofText}>{t('liveEvents.room.final.notPlaced')}</Text>
          )}
          <Text style={styles.hint}>
            {own.average
              ? t('liveEvents.results.score', { average: own.average, votes: own.votes })
              : t('liveEvents.results.noVotes')}
          </Text>
        </View>
      ) : null}
      {lines.length > 0 ? (
        <View style={styles.top}>
          <Text style={styles.heading} accessibilityRole="header">
            {t('liveEvents.room.final.top')}
          </Text>
          {lines.map((line) => (
            <View key={line.key} style={styles.row}>
              <Text style={styles.rank}>{t('liveEvents.results.place', { rank: line.rank })}</Text>
              <Text style={[styles.body, styles.name]}>{line.name}</Text>
              <Text style={styles.meta}>
                {line.average
                  ? t('liveEvents.results.score', { average: line.average, votes: line.votes })
                  : t('liveEvents.results.noVotes')}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={styles.links}>
        <Button
          variant="link"
          onPress={() => router.dismissTo({ pathname: '/etkinlikler/[slug]', params: { slug } })}
        >
          {t('liveEvents.room.final.toEvent')}
        </Button>
      </View>
    </ScrollView>
  );
}

/** A room that only says where things are: connecting, or a status with no screen. */
export function RoomNote({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Middle>
      <Text style={styles.title}>{children}</Text>
    </Middle>
  );
}

const useStyles = makeStyles((c) => ({
  middle: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[3],
    padding: spacing[4],
  },
  title: { ...type('h2'), color: c.text, textAlign: 'center' },
  display: { ...type('display'), color: c.text, textAlign: 'center' },
  hint: { ...type('body'), color: c.muted, textAlign: 'center', maxWidth: 340 },
  body: { ...type('body'), color: c.text },
  meta: { ...type('meta'), color: c.muted, fontVariant: ['tabular-nums'] },
  label: { ...type('label'), color: c.text, fontVariant: ['tabular-nums'] },
  heading: { ...type('h3'), color: c.text },
  drawing: { flexGrow: 1, gap: spacing[5], padding: spacing[3], paddingTop: spacing[5] },
  clock: { alignItems: 'center', gap: spacing[1] },
  countdown: {
    ...type('poster'),
    fontSize: 112,
    lineHeight: 120,
    color: c.text,
    fontVariant: ['tabular-nums'],
  },
  send: { gap: spacing[3] },
  intro: { flex: 1 },
  introBands: { flexDirection: 'row', height: '18%' },
  introBand: { flex: 1, transformOrigin: 'bottom' },
  vote: { flex: 1 },
  voteTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
  },
  bands: { flex: 1 },
  band: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.85 },
  waiting: { opacity: 0.5 },
  bandText: { ...type('poster'), fontSize: 56, lineHeight: 64, fontVariant: ['tabular-nums'] },
  voted: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[2],
    padding: spacing[4],
  },
  votedScore: { ...type('poster'), fontSize: 160, lineHeight: 168, fontVariant: ['tabular-nums'] },
  votedTitle: { ...type('h3'), textAlign: 'center' },
  votedHint: { ...type('body'), textAlign: 'center' },
  error: { ...type('body'), color: c.text, textAlign: 'center', padding: spacing[3] },
  list: { gap: spacing[5], padding: spacing[3], paddingBottom: spacing[5] },
  own: { alignItems: 'center', gap: spacing[1], paddingTop: spacing[4] },
  place: { ...type('poster'), fontSize: 120, lineHeight: 128, color: c.text },
  ofText: { ...type('h3'), color: c.text, textAlign: 'center' },
  top: { gap: spacing[1] },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing[2],
    paddingVertical: spacing[1],
    borderBottomWidth: 1,
    borderColor: c.cetvel,
  },
  rank: { ...type('h3'), color: c.text, width: 44, fontVariant: ['tabular-nums'] },
  name: { flex: 1 },
  links: { alignItems: 'flex-start' },
}));
