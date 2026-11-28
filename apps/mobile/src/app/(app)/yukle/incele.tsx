import type { DigitizationState, DigitizeCorners } from '@tuval/shared';
import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { BeforeAfter } from '@/components/upload/before-after';
import {
  abandon,
  acceptRun,
  FallbackError,
  getRun,
  sendRawPhoto,
  startRun,
} from '@/features/digitize/api';
import {
  compareLayout,
  cornersOfQuad,
  issueCodes,
  POLL_INTERVAL_MS,
  quadOfCorners,
  verdictOf,
  type FallbackReason,
} from '@/features/digitize/state';
import { useUploadFlow } from '@/features/upload/flow';
import type { Quad } from '@/features/upload/homography';
import { previewArtwork } from '@/features/upload/render';
import { finishWebSession, useWebSession } from '@/features/upload/web-session';
import { t } from '@/i18n';
import { errorBuzz, selectionTick, successBuzz } from '@/lib/haptics';
import { portfolioHref } from '@/lib/navigation';
import { queryClient } from '@/lib/query';
import { useSession } from '@/lib/session';
import { pigments, spacing, studio, type } from '@/theme';

type Phase =
  | { name: 'sending' }
  | { name: 'working' }
  | { name: 'review'; state: DigitizationState; before: string }
  | { name: 'fallback'; reason: FallbackReason }
  | { name: 'accepting'; state: DigitizationState; before: string }
  | { name: 'done' };

/**
 * Server digitization (ROADMAP 9.4, DIGITIZATION.md §5): the raw photo goes to the server,
 * which finds the corners and evens out light and colour. The artist compares before and
 * after, can move the corners or switch "otomatik iyileştirme" off (each makes a new run),
 * keep the blank margin the server cut away ("Kenar boşluğunu dahil et": the sheet of a
 * print, a mat), turns the result, and accepts it. Without the server the phone corrects on its own.
 */
export default function ReviewScreen() {
  const flow = useUploadFlow();
  const { source, draft } = flow;
  const { user, me } = useSession();
  const webSession = useWebSession(user?.id ?? null);

  const [phase, setPhase] = useState<Phase>({ name: 'sending' });
  const [enhance, setEnhance] = useState(true);
  const [turns, setTurns] = useState(0);
  const [space, setSpace] = useState<{ width: number; height: number } | null>(null);
  /** The found corners without and with the blank margin, when the server offered both. */
  const [margins, setMargins] = useState<{ inner: DigitizeCorners; outer: DigitizeCorners } | null>(
    null,
  );
  const [withMargin, setWithMargin] = useState(false);

  const artworkId = useRef<string | null>(null);
  const corners = useRef<DigitizeCorners | null>(null);
  /** The quad this screen last handed to the corner editor, to tell a new one apart. */
  const sentQuad = useRef<Quad | null>(null);
  /** Bumped by every new run, so an older run's polling stops. */
  const generation = useRef(0);
  const accepted = useRef(false);
  const lastState = useRef<DigitizationState | null>(null);

  const fail = useCallback((error: unknown) => {
    errorBuzz();
    setPhase({
      name: 'fallback',
      reason: error instanceof FallbackError ? error.reason : 'failed',
    });
  }, []);

  /** Polls run `state` until it is done, then draws the "before" from its corners. */
  const follow = useCallback(
    async (first: DigitizationState) => {
      if (!source) return;
      const mine = ++generation.current;
      const startedAt = Date.now();
      let state = first;
      setPhase({ name: 'working' });
      try {
        for (;;) {
          if (mine !== generation.current) return;
          const verdict = verdictOf(state, startedAt, Date.now());
          if (verdict === 'done') break;
          if (verdict !== 'wait') throw new FallbackError(verdict);
          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
          if (mine !== generation.current) return;
          state = await getRun(state.artworkId);
        }
        const quad = quadOfCorners(state.result!.corners);
        const before = await previewArtwork(source, quad, 0);
        if (mine !== generation.current) return;
        lastState.current = state;
        const { result } = state;
        // Only a run that found its own corners offers the margin; keep that pair for later.
        if (first.run === state.run && corners.current === null && result?.alternateCorners) {
          setMargins({ inner: result.corners, outer: result.alternateCorners });
        }
        successBuzz();
        setPhase({ name: 'review', state, before: before?.uri ?? source.uri });
      } catch (error) {
        if (mine === generation.current) fail(error);
      }
    },
    [source, fail],
  );

  const run = useCallback(
    async (next: { corners: DigitizeCorners | null; enhance: boolean }) => {
      if (!source || !draft) return;
      generation.current++;
      setPhase(artworkId.current ? { name: 'working' } : { name: 'sending' });
      try {
        if (!artworkId.current) {
          artworkId.current = (await sendRawPhoto(source, draft, flow.frames)).artworkId;
        }
        corners.current = next.corners;
        // The camera's suggestion goes with every run; the server keeps the person's
        // corners over it whenever there are any.
        await follow(
          await startRun(artworkId.current, { ...next, suggestedCorners: flow.suggested }),
        );
      } catch (error) {
        fail(error);
      }
    },
    [source, draft, follow, fail, flow.suggested],
  );

  /** Corrects on the phone instead, starting from the server's corners if it found any. */
  const toPhone = useCallback(() => {
    generation.current++;
    if (artworkId.current) void abandon(artworkId.current);
    artworkId.current = null;
    const found = lastState.current?.result?.corners;
    if (found) flow.setEdit(quadOfCorners(found), turns);
    router.replace('/yukle/duzenle');
  }, [flow, turns]);

  // The first run, as soon as the screen opens.
  useEffect(() => {
    void run({ corners: null, enhance: true });
    return () => {
      generation.current++;
      // Left without accepting (back to the label, closed): the server draft goes.
      if (artworkId.current && !accepted.current) void abandon(artworkId.current);
    };
    // Once: later runs come from the artist's actions.
  }, []);

  // No server digitization here: straight on to the phone's own correction.
  useEffect(() => {
    if (phase.name === 'fallback' && phase.reason === 'unavailable') toPhone();
  }, [phase, toPhone]);

  // Back from the corner editor with new corners: run again with them.
  useEffect(() => {
    if (!flow.quad || !sentQuad.current || flow.quad === sentQuad.current) return;
    sentQuad.current = null;
    setTurns(flow.turns);
    void run({ corners: cornersOfQuad(flow.quad), enhance });
  }, [flow.quad]);

  if (!source || !draft || !user) return <Redirect href="/yukle" />;

  function adjustCorners(state: DigitizationState) {
    const quad = quadOfCorners(state.result!.corners);
    sentQuad.current = quad;
    flow.setEdit(quad, turns);
    router.push({ pathname: '/yukle/duzenle', params: { mod: 'sunucu' } });
  }

  function switchMargin(value: boolean) {
    if (!margins) return;
    selectionTick();
    setWithMargin(value);
    void run({ corners: value ? margins.outer : margins.inner, enhance });
  }

  function switchEnhance(value: boolean) {
    selectionTick();
    setEnhance(value);
    void run({ corners: corners.current, enhance: value });
  }

  /**
   * Another shot, with the reasons carried over (ROADMAP 9.5): a camera photo goes
   * straight back to the camera, which shows them; a gallery photo back to the source.
   * Leaving drops this draft (the unmount above).
   */
  function retake(state: DigitizationState) {
    const reopenCamera = flow.origin === 'camera';
    flow.askRetake(issueCodes(state));
    router.dismissTo('/yukle');
    if (reopenCamera) router.push('/yukle/kamera');
  }

  async function accept(state: DigitizationState, before: string) {
    if (!artworkId.current) return;
    setPhase({ name: 'accepting', state, before });
    try {
      await acceptRun(artworkId.current, state.run, turns);
      accepted.current = true;
      successBuzz();
      void queryClient.invalidateQueries({ queryKey: ['profile-artworks'] });
      setPhase({ name: 'done' });
    } catch (error) {
      fail(error);
    }
  }

  function onLayout(event: LayoutChangeEvent) {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) setSpace({ width, height });
  }

  const shown = phase.name === 'review' || phase.name === 'accepting' ? phase : null;
  const busy = phase.name === 'accepting';
  const verdict = shown?.state.result?.quality.verdict;
  const card = shown?.state.result?.calibrationCard ?? null;

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <View style={styles.stage} onLayout={onLayout}>
        {shown && space ? (
          <BeforeAfter
            before={shown.before}
            after={shown.state.imageUrl!}
            layout={compareLayout(shown.state.result!, turns, space)}
          />
        ) : null}
        {phase.name === 'sending' || phase.name === 'working' ? (
          <View style={styles.center} accessibilityLiveRegion="polite">
            <ActivityIndicator color={studio.text} />
            <Text style={styles.body}>
              {phase.name === 'sending' ? t('upload.review.sending') : t('upload.review.working')}
            </Text>
          </View>
        ) : null}
        {phase.name === 'fallback' && phase.reason !== 'unavailable' ? (
          <View style={styles.center} accessibilityLiveRegion="assertive">
            <Text style={styles.heading}>{t('upload.review.fallback.title')}</Text>
            <Text style={styles.body}>{t(`upload.review.fallback.${phase.reason}`)}</Text>
          </View>
        ) : null}
        {phase.name === 'done' ? (
          <View style={styles.center} accessibilityLiveRegion="polite">
            <Text style={styles.heading}>{t('upload.send.done')}</Text>
            <Text style={styles.body}>{t('upload.send.doneHint')}</Text>
          </View>
        ) : null}
      </View>

      {shown ? (
        <ScrollView style={styles.panel} contentContainerStyle={styles.panelContent}>
          <Text
            style={[styles.verdict, verdict === 'retake' ? styles.retake : null]}
            accessibilityLiveRegion="polite"
          >
            {verdict === 'retake' ? t('upload.review.retake') : t('upload.review.good')}
          </Text>
          {issueCodes(shown.state).map((code) => (
            <Text key={code} style={styles.issue}>
              {'• '}
              {t(`upload.review.issues.${code}`)}
            </Text>
          ))}
          {card ? <Text style={styles.issue}>{t(`upload.review.card.${card}`)}</Text> : null}
          {margins ? (
            <View style={styles.row}>
              <Text style={styles.label} nativeID="margin-toggle">
                {t('upload.review.margin')}
              </Text>
              <Switch
                accessibilityLabelledBy="margin-toggle"
                accessibilityLabel={t('upload.review.margin')}
                accessibilityHint={t('upload.review.marginHint')}
                value={withMargin}
                disabled={busy}
                onValueChange={switchMargin}
                trackColor={{ true: pigments.kadmiyum, false: studio.textSecondary }}
              />
            </View>
          ) : null}
          <View style={styles.row}>
            <Text style={styles.label} nativeID="enhance-toggle">
              {t('upload.review.enhance')}
            </Text>
            <Switch
              accessibilityLabelledBy="enhance-toggle"
              accessibilityLabel={t('upload.review.enhance')}
              accessibilityHint={t('upload.review.enhanceHint')}
              value={enhance}
              disabled={busy}
              onValueChange={switchEnhance}
              trackColor={{ true: pigments.kadmiyum, false: studio.textSecondary }}
            />
          </View>
          <View style={styles.tools}>
            <View style={styles.tool}>
              <Button
                variant="outline"
                disabled={busy}
                onPress={() => setTurns((current) => (current + 1) % 4)}
              >
                {t('upload.edit.rotate')}
              </Button>
            </View>
            <View style={styles.tool}>
              <Button variant="outline" disabled={busy} onPress={() => adjustCorners(shown.state)}>
                {t('upload.edit.corners')}
              </Button>
            </View>
          </View>
        </ScrollView>
      ) : null}

      <View style={styles.footer}>
        {shown ? (
          <>
            <Button disabled={busy} onPress={() => void accept(shown.state, shown.before)}>
              {busy ? t('upload.review.accepting') : t('upload.review.accept')}
            </Button>
            {verdict === 'retake' ? (
              <Button variant="link" disabled={busy} onPress={() => retake(shown.state)}>
                {t('upload.review.retakePhoto')}
              </Button>
            ) : null}
          </>
        ) : null}
        {phase.name === 'fallback' && phase.reason !== 'unavailable' ? (
          <>
            <Button onPress={toPhone}>{t('upload.review.fallback.onPhone')}</Button>
            <Button
              variant="outline"
              onPress={() => void run({ corners: corners.current, enhance })}
            >
              {t('upload.send.retry')}
            </Button>
          </>
        ) : null}
        {phase.name === 'sending' || phase.name === 'working' ? (
          <Button variant="link" onPress={toPhone}>
            {t('upload.review.fallback.onPhone')}
          </Button>
        ) : null}
        {phase.name === 'done' ? (
          webSession ? (
            <>
              <Button onPress={() => router.replace('/yukle')}>
                {t('upload.send.addAnother')}
              </Button>
              <Button
                variant="outline"
                onPress={() => {
                  finishWebSession();
                  router.dismissTo('/');
                }}
              >
                {t('upload.connected.finish')}
              </Button>
            </>
          ) : (
            <>
              {me ? (
                <Button
                  onPress={() => {
                    router.dismissTo('/');
                    router.push(portfolioHref(me.profile.username));
                  }}
                >
                  {t('upload.send.viewPortfolio')}
                </Button>
              ) : null}
              <Button variant="outline" onPress={() => router.replace('/yukle')}>
                {t('upload.send.addAnother')}
              </Button>
            </>
          )
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: studio.background },
  stage: { flex: 1, margin: spacing[3], justifyContent: 'center' },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing[2], padding: spacing[4] },
  heading: { ...type('h3'), color: studio.text, textAlign: 'center' },
  body: { ...type('body'), color: studio.textSecondary, textAlign: 'center' },
  panel: { flexGrow: 0, maxHeight: 260 },
  panelContent: { gap: spacing[2], paddingHorizontal: spacing[3] },
  verdict: { ...type('label'), color: studio.text },
  issue: { ...type('body'), color: studio.textSecondary },
  retake: { color: pigments.kadmiyum },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { ...type('body'), color: studio.text, flex: 1 },
  tools: { flexDirection: 'row', gap: spacing[2] },
  tool: { flex: 1 },
  footer: { gap: spacing[2], padding: spacing[3] },
});
