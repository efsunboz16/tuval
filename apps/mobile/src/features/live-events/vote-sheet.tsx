import { LIVE_EVENT_SCORES, remainingMs, type LiveEventState } from '@tuval/shared';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { t } from '@/i18n';
import { api } from '@/lib/api';
import { errorBuzz, selectionTick, successBuzz } from '@/lib/haptics';
import { useServerNow } from '@/lib/live-event-channel';
import { pigments, radius, spacing, studio, type } from '@/theme';

import { voteAnswerOf, voteScreenOf, type VoteError } from '@tuval/shared';

/**
 * The five choices (EVENTS.md §11.1): large, each its own pigment, the number on it so
 * colour is never the only sign. Text colour chosen for AA on each.
 */
const CHOICES: Record<number, { fill: string; text: string }> = {
  1: { fill: pigments.alizarin, text: pigments.titanyum },
  2: { fill: pigments.okr, text: pigments.titanyum },
  3: { fill: pigments.kadmiyum, text: pigments.payne },
  4: { fill: pigments.krom, text: pigments.titanyum },
  5: { fill: pigments.prusya, text: pigments.titanyum },
};

/** The body of an error answer, for the code and its details. */
async function errorOf(res: {
  json(): Promise<unknown>;
}): Promise<{ code: string | null; details: { score?: unknown } | null }> {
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
 * The vote on a participant's phone (ROADMAP 11.4, EVENTS.md §3.6): opens by itself when
 * the vote starts and stays over the event's screen while it runs. The work on the stage,
 * the time left on the server's clock, and five big choices; once given, the score stays
 * on screen until the next work. Their own work says so; a pause says so. Closing it keeps
 * a button on the event's screen to bring it back.
 */
export function VoteSheet({
  eventId,
  state,
  offsetMs,
  slideSeconds,
}: {
  eventId: string;
  state: LiveEventState | null;
  offsetMs: number;
  slideSeconds: number;
}) {
  const slideMs = slideSeconds * 1000;
  const reduceMotion = useReducedMotion();
  const voting = state?.voting ?? null;
  const ticking = state?.status === 'voting' && !state.paused && voting?.done === false;
  const serverNow = useServerNow(offsetMs, ticking, 250);
  const [votes, setVotes] = useState<ReadonlyMap<string, number>>(new Map());
  const [sending, setSending] = useState<number | null>(null);
  const [error, setError] = useState<VoteError | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const screen = voteScreenOf(state, votes, serverNow);
  const slideKey = `${voting?.slideIndex ?? '-'}:${voting?.slide?.submissionId ?? '-'}`;

  // A new work clears what was said about the last.
  useEffect(() => setError(null), [slideKey]);

  if (screen.kind === 'none') return null;
  const open = closed !== slideKey;

  async function vote(submissionId: string, score: number) {
    selectionTick();
    setSending(score);
    setError(null);
    try {
      const res = await api['live-events'][':id'].votes.$post({
        param: { id: eventId },
        json: { submissionId, score },
      });
      const failure = res.status === 201 ? { code: null, details: null } : await errorOf(res);
      const answer = voteAnswerOf(res.status, failure.code, failure.details);
      if (answer.ok) {
        setVotes((current) => new Map(current).set(submissionId, answer.score ?? score));
        successBuzz();
      } else {
        setError(answer.error);
        errorBuzz();
      }
    } catch {
      setError('offline');
      errorBuzz();
    } finally {
      setSending(null);
    }
  }

  const left = voting
    ? state?.paused
      ? voting.remainingMs
      : remainingMs(voting.slideEndsAt, 0, serverNow)
    : 0;
  const share = slideMs > 0 ? Math.min(1, left / slideMs) : 0;

  return (
    <>
      {!open ? (
        <Button onPress={() => setClosed(null)}>{t('liveEvents.vote.reopen')}</Button>
      ) : null}
      <Modal
        visible={open}
        animationType={reduceMotion ? 'none' : 'fade'}
        statusBarTranslucent
        onRequestClose={() => setClosed(slideKey)}
      >
        <SafeAreaView style={styles.page}>
          <View style={styles.top}>
            <Text style={styles.count} accessibilityRole="header">
              {voting && !voting.done
                ? t('liveEvents.vote.slide', {
                    index: voting.slideIndex + 1,
                    count: voting.slideCount,
                  })
                : t('liveEvents.vote.title')}
            </Text>
            <Pressable
              accessibilityRole="button"
              hitSlop={12}
              onPress={() => setClosed(slideKey)}
              style={styles.close}
            >
              <Text style={styles.closeText}>{t('liveEvents.vote.close')}</Text>
            </Pressable>
          </View>
          {voting && !voting.done ? (
            <View
              style={styles.bar}
              accessibilityRole="progressbar"
              accessibilityLabel={t('liveEvents.vote.timeLeft')}
              accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
            >
              <View style={[styles.barFill, { width: `${share * 100}%` }]} />
            </View>
          ) : null}

          <View style={styles.work}>
            {voting?.slide?.imageUrl && screen.kind !== 'done' ? (
              <Image
                source={{ uri: voting.slide.imageUrl }}
                contentFit="contain"
                cachePolicy="memory"
                accessibilityLabel={t('liveEvents.vote.workAlt')}
                style={styles.image}
              />
            ) : null}
          </View>

          <View style={styles.answer} accessibilityLiveRegion="polite">
            {screen.kind === 'vote' ? (
              <>
                <Text style={styles.prompt}>{t('liveEvents.vote.prompt')}</Text>
                <View style={styles.choices}>
                  {LIVE_EVENT_SCORES.map((score) => {
                    const colour = CHOICES[score] ?? CHOICES[3];
                    return (
                      <Pressable
                        key={score}
                        accessibilityRole="button"
                        accessibilityLabel={t('liveEvents.vote.score', { score })}
                        disabled={sending !== null}
                        onPress={() => void vote(screen.submissionId, score)}
                        style={({ pressed }) => [
                          styles.choice,
                          { backgroundColor: colour?.fill },
                          (pressed || sending === score) && styles.pressed,
                          sending !== null && sending !== score && styles.waiting,
                        ]}
                      >
                        <Text style={[styles.choiceText, { color: colour?.text }]}>{score}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={styles.hint}>{t('liveEvents.vote.scale')}</Text>
              </>
            ) : screen.kind === 'voted' ? (
              <>
                <Text style={styles.big}>
                  {t('liveEvents.vote.voted', { score: screen.score })}
                </Text>
                <Text style={styles.hint}>{t('liveEvents.vote.waitNext')}</Text>
              </>
            ) : (
              <>
                <Text style={styles.big}>{t(`liveEvents.vote.${screen.kind}`)}</Text>
                {screen.kind === 'own' || screen.kind === 'between' ? (
                  <Text style={styles.hint}>{t('liveEvents.vote.waitNext')}</Text>
                ) : null}
              </>
            )}
            {error ? (
              <Text style={styles.error} accessibilityRole="alert">
                {t(`liveEvents.vote.errors.${error}`)}
              </Text>
            ) : null}
          </View>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: studio.background },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[3],
    paddingTop: spacing[2],
  },
  count: { ...type('h3'), color: studio.text, fontVariant: ['tabular-nums'] },
  close: { minHeight: 44, justifyContent: 'center' },
  closeText: { ...type('label'), color: studio.text, textDecorationLine: 'underline' },
  bar: {
    height: 6,
    marginHorizontal: spacing[3],
    marginTop: spacing[2],
    backgroundColor: studio.surface,
  },
  barFill: { height: '100%', backgroundColor: pigments.kadmiyum },
  work: {
    flex: 1,
    margin: spacing[3],
    padding: spacing[2],
    backgroundColor: studio.passepartout,
  },
  image: { flex: 1 },
  answer: { gap: spacing[2], paddingHorizontal: spacing[3], paddingBottom: spacing[4] },
  prompt: { ...type('label'), color: studio.textSecondary, textAlign: 'center' },
  choices: { flexDirection: 'row', gap: spacing[2] },
  choice: {
    flex: 1,
    aspectRatio: 0.8,
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: 'rgb(250 250 247 / 0.24)',
  },
  pressed: { transform: [{ scale: 0.96 }] },
  waiting: { opacity: 0.5 },
  choiceText: { ...type('display'), fontVariant: ['tabular-nums'] },
  hint: { ...type('small'), color: studio.textSecondary, textAlign: 'center' },
  big: { ...type('h2'), color: studio.text, textAlign: 'center' },
  error: { ...type('body'), color: studio.text, textAlign: 'center' },
});
