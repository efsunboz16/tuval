import {
  formatCountdown,
  liveStateDeadline,
  liveStateStatusAt,
  remainingMs,
  type LiveEventSubmission,
} from '@tuval/shared';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { FormMessage } from '@/components/form';
import { correctOnPhone, sendEventWork } from '@/features/live-events/submit';
import { SendFailure, type SendError } from '@/features/live-events/submit-state';
import { useUploadFlow } from '@/features/upload/flow';
import type { RenderedImage } from '@/features/upload/render';
import { t } from '@/i18n';
import { formatTime } from '@/lib/dates';
import { useLiveEventChannel, useServerNow } from '@/lib/live-event-channel';
import { refreshLiveEvents, useLiveEvent } from '@/lib/queries';
import { makeStyles, spacing, type } from '@/theme';

type Step =
  | { kind: 'preparing' }
  | { kind: 'sending' }
  | { kind: 'sent'; sent: LiveEventSubmission }
  | { kind: 'error'; reason: SendError };

/**
 * A live event's work on its way (ROADMAP 11.3, EVENTS.md §3.4): no label to fill in;
 * the phone's own correction is shown and sent with the photo, and the time left in the
 * grace counts down beside it. Until the grace is over the work can be taken again; the
 * new one takes the place of the last.
 */
export default function SendEventWorkScreen() {
  const styles = useStyles();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const event = useLiveEvent(slug);
  const flow = useUploadFlow();
  const [preview, setPreview] = useState<RenderedImage | null>(null);
  const [step, setStep] = useState<Step>({ kind: 'preparing' });
  const started = useRef(false);

  const eventId = event.data?.id ?? null;
  const channel = useLiveEventChannel(eventId);
  const live = channel.state;
  const ticking = live?.status === 'drawing' || live?.status === 'submitting';
  const serverNow = useServerNow(channel.offsetMs, ticking);
  const status = live ? liveStateStatusAt(live, serverNow) : null;
  const deadline = live && status ? liveStateDeadline(live, status) : null;

  const send = useCallback(
    async (image: RenderedImage) => {
      if (!eventId || !flow.source) return;
      setStep({ kind: 'sending' });
      try {
        const sent = await sendEventWork(eventId, flow.source, image, flow.suggested);
        setStep({ kind: 'sent', sent });
        void refreshLiveEvents();
      } catch (error) {
        setStep({ kind: 'error', reason: error instanceof SendFailure ? error.reason : 'failed' });
      }
    },
    [eventId, flow.source, flow.suggested],
  );

  useEffect(() => {
    if (started.current || !eventId || !flow.source) return;
    started.current = true;
    const source = flow.source;
    void correctOnPhone(source, flow.suggested)
      .then(async (image) => {
        setPreview(image);
        await send(image);
      })
      .catch(() => setStep({ kind: 'error', reason: 'failed' }));
  }, [eventId, flow.source, flow.suggested, send]);

  const retake = () => router.replace({ pathname: '/yukle/kamera', params: { etkinlik: slug } });
  const back = () => router.dismissTo({ pathname: '/etkinlikler/[slug]', params: { slug } });
  const canRetry =
    step.kind === 'error' && (step.reason === 'offline' || step.reason === 'failed') && preview;
  const open = status === 'drawing' || status === 'submitting';

  return (
    <SafeAreaView style={styles.page} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {preview ? (
          <Image
            source={{ uri: preview.uri }}
            contentFit="contain"
            accessibilityLabel={t('liveEvents.send.previewAlt')}
            style={[styles.preview, { aspectRatio: preview.width / preview.height }]}
          />
        ) : null}

        {!flow.source ? (
          <Text style={styles.body}>{t('liveEvents.send.noPhoto')}</Text>
        ) : step.kind === 'preparing' ? (
          <Text style={styles.body}>{t('liveEvents.send.preparing')}</Text>
        ) : step.kind === 'sending' ? (
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {t('liveEvents.send.sending')}
          </Text>
        ) : step.kind === 'sent' ? (
          <View style={styles.block}>
            <Text style={styles.heading} accessibilityLiveRegion="polite">
              {t('liveEvents.send.sent', { time: formatTime(step.sent.submittedAt) })}
            </Text>
            <Text style={styles.note}>
              {step.sent.replaced ? t('liveEvents.send.replaced') : t('liveEvents.send.canReplace')}
            </Text>
          </View>
        ) : (
          <FormMessage tone="error">{t(`liveEvents.send.errors.${step.reason}`)}</FormMessage>
        )}

        {deadline ? (
          <View style={styles.block}>
            <Text style={styles.meta}>
              {status === 'drawing'
                ? t('liveEvents.live.drawingLeft')
                : t('liveEvents.live.submitLeft')}
            </Text>
            <Text style={styles.timer} accessibilityRole="timer">
              {formatCountdown(remainingMs(deadline, 0, serverNow))}
            </Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          {canRetry ? (
            <Button onPress={() => void send(preview)}>{t('liveEvents.send.retry')}</Button>
          ) : null}
          {open && step.kind !== 'sending' && step.kind !== 'preparing' ? (
            <Button variant="outline" onPress={retake}>
              {t('liveEvents.send.retake')}
            </Button>
          ) : null}
          <Button variant="link" onPress={back}>
            {t('liveEvents.send.back')}
          </Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((c) => ({
  page: { flex: 1, backgroundColor: c.paper },
  content: { gap: spacing[4], padding: spacing[3], paddingBottom: spacing[5] },
  preview: { width: '100%', maxHeight: 420, backgroundColor: c.cetvel },
  block: { gap: spacing[1] },
  heading: { ...type('h3'), color: c.text },
  body: { ...type('body'), color: c.text },
  note: { ...type('body'), color: c.muted },
  meta: { ...type('meta'), color: c.muted },
  timer: { ...type('display'), color: c.text, fontVariant: ['tabular-nums'] },
  actions: { gap: spacing[2], alignItems: 'stretch' },
}));
