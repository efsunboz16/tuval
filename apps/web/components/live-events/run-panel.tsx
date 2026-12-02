'use client';

import {
  formatCountdown,
  liveStateDeadline,
  liveStateStatusAt,
  remainingMs,
  type LiveEventState,
} from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useServerNow } from '@/lib/live-event-channel';

const EXTEND_MINUTES = 5;

/**
 * The organiser's controls for the drawing (ROADMAP 11.2, EVENTS.md §3): start it from the
 * lobby, add time, end it early, close the photos. The countdown runs on the server's
 * clock; every screen shows the same moment.
 */
export function RunPanel({ state, offsetMs }: { state: LiveEventState; offsetMs: number }) {
  const t = useTranslations('clubs.liveEventWizard.run');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const ticking = state.status === 'drawing' || state.status === 'submitting';
  const serverNow = useServerNow(offsetMs, ticking);
  const status = liveStateStatusAt(state, serverNow);
  const deadline = liveStateDeadline(state, status);
  const id = state.id;

  async function run(request: () => Promise<Response>) {
    setBusy(true);
    setFailed(false);
    try {
      const res = await request();
      // The channel brings the new state to this screen and every other.
      if (res.status !== 200) setFailed(true);
    } catch {
      setFailed(true);
    }
    setBusy(false);
    setConfirming(false);
  }

  const routes = api['live-events'][':id'];
  const start = () => run(() => routes['start-drawing'].$post({ param: { id } }));
  const extend = () =>
    run(() => routes['extend-drawing'].$post({ param: { id }, json: { minutes: EXTEND_MINUTES } }));
  const end = () => run(() => routes['end-drawing'].$post({ param: { id } }));
  const close = () => run(() => routes['close-submissions'].$post({ param: { id } }));

  return (
    <section data-slot="live-event-run" aria-labelledby="live-event-run" className="grid gap-6">
      <div className="grid gap-1">
        <h2 id="live-event-run" className="type-h3">
          {t('title')}
        </h2>
        <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
      </div>

      {status === 'lobby' ? (
        confirming ? (
          <div className="grid justify-items-start gap-3 border border-cetvel p-6">
            <p className="type-body">{t('confirmStart')}</p>
            <div className="flex flex-wrap gap-3">
              <Button type="button" disabled={busy} onClick={() => void start()}>
                {t('confirm')}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" size="lg" className="w-fit" onClick={() => setConfirming(true)}>
            {t('start')}
          </Button>
        )
      ) : null}

      {deadline ? (
        <div className="grid gap-4 border border-cetvel p-6">
          <p className="type-meta text-muted-foreground">
            {status === 'drawing' ? t('drawingLeft') : t('submitLeft')}
          </p>
          <p
            role="timer"
            data-slot="live-event-countdown"
            className="type-poster text-[clamp(2.5rem,7vw,5.5rem)] leading-none whitespace-nowrap tabular-nums"
          >
            {formatCountdown(remainingMs(deadline, 0, serverNow))}
          </p>
          <div className="flex flex-wrap gap-3">
            {status === 'drawing' ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  aria-label={t('extendLabel', { minutes: EXTEND_MINUTES })}
                  onClick={() => void extend()}
                >
                  {t('extend', { minutes: EXTEND_MINUTES })}
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void end()}>
                  {t('end')}
                </Button>
              </>
            ) : null}
            <Button type="button" variant="outline" disabled={busy} onClick={() => void close()}>
              {t('closeSubmissions')}
            </Button>
          </div>
          <p data-slot="live-event-uploaded" aria-live="polite" className="type-body tabular-nums">
            {t('uploaded', { sent: state.submissionCount, people: state.participantCount })}
          </p>
        </div>
      ) : null}

      {status === 'closed' ? <p className="type-body">{t('closedNote')}</p> : null}
      {failed ? <FormMessage tone="error">{t('failed')}</FormMessage> : null}
    </section>
  );
}
