'use client';

import { placeLinesOf, type LiveEventState } from '@tuval/shared';
import { CameraIcon } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { PhotoUnreadable, preparePhoto, releasePhoto, type PreparedPhoto } from '@/lib/event-photo';
import { SendFailure, sendEventWork, type SendError } from '@/lib/live-event-send';

/**
 * Pieces of a participant's room (ROADMAP 11.6, 11.8; EVENTS.md §9), for phones without
 * the app: sending the work (the phone's own camera through the browser) and the places
 * as they come. The room (`room.tsx`) puts them on the screen at the right moment.
 */

// ── Sending the work ───────────────────────────────────────────────────────────────────

type SendStep =
  | { kind: 'idle' }
  | { kind: 'preparing' }
  | { kind: 'ready'; photo: PreparedPhoto }
  | { kind: 'sending'; photo: PreparedPhoto; share: number };

export function SendWork({ state }: { state: LiveEventState }) {
  const t = useTranslations('liveEvents.participant.send');
  const format = useFormatter();
  const input = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<SendStep>({ kind: 'idle' });
  const [error, setError] = useState<SendError | 'unreadable' | null>(null);
  const photo = step.kind === 'ready' || step.kind === 'sending' ? step.photo : null;

  // The page's copies of a photo go once it is replaced or sent.
  useEffect(() => () => releasePhoto(photo), [photo]);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setStep({ kind: 'preparing' });
    try {
      setStep({ kind: 'ready', photo: await preparePhoto(file) });
    } catch (failure) {
      setStep({ kind: 'idle' });
      setError(failure instanceof PhotoUnreadable ? 'unreadable' : 'failed');
    }
  }

  async function send(ready: PreparedPhoto) {
    setError(null);
    setStep({ kind: 'sending', photo: ready, share: 0 });
    try {
      await sendEventWork(state.id, ready, (share) =>
        setStep((current) => (current.kind === 'sending' ? { ...current, share } : current)),
      );
      // The channel brings the time it counts from; the photo is done with.
      setStep({ kind: 'idle' });
    } catch (failure) {
      setStep({ kind: 'ready', photo: ready });
      setError(failure instanceof SendFailure ? failure.reason : 'offline');
    }
  }

  const sentAt = state.viewer.submittedAt;
  const take = () => {
    if (input.current) input.current.value = '';
    input.current?.click();
  };

  return (
    <section data-slot="live-event-send" aria-labelledby="live-event-send" className="grid gap-4">
      <h2 id="live-event-send" className="sr-only">
        {t('title')}
      </h2>
      {sentAt && step.kind === 'idle' ? (
        <p data-slot="live-event-sent" role="status" className="type-body">
          {t('sentAt', {
            time: format.dateTime(new Date(sentAt), {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
          })}
        </p>
      ) : step.kind === 'idle' ? (
        <p className="type-body text-muted-foreground">{t('hint')}</p>
      ) : null}

      <input
        ref={input}
        data-slot="live-event-camera"
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => void choose(event.target.files?.[0])}
      />

      {photo ? (
        <div className="flex aspect-[4/3] items-center justify-center bg-muted p-2">
          {/* The photo as it will go: a local copy, never cropped. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo.preview.url}
            alt={t('previewAlt')}
            className="max-h-full max-w-full object-contain"
          />
        </div>
      ) : null}

      {step.kind === 'sending' ? (
        <div
          role="progressbar"
          aria-label={t('sending')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(step.share * 100)}
          className="h-2 bg-muted"
        >
          <div className="h-full bg-kadmiyum" style={{ width: `${step.share * 100}%` }} />
        </div>
      ) : null}

      <div className="grid gap-3 [&>button]:h-14 [&>button]:w-full">
        {step.kind === 'ready' ? (
          <>
            <Button type="button" size="lg" onClick={() => void send(step.photo)}>
              {sentAt ? t('replace') : t('send')}
            </Button>
            <Button type="button" size="lg" variant="outline" onClick={take}>
              {t('retake')}
            </Button>
          </>
        ) : step.kind === 'idle' ? (
          <Button type="button" size="lg" variant={sentAt ? 'outline' : 'default'} onClick={take}>
            <CameraIcon aria-hidden />
            {sentAt ? t('again') : t('take')}
          </Button>
        ) : (
          <Button type="button" size="lg" disabled>
            {step.kind === 'preparing' ? t('preparing') : t('sending')}
          </Button>
        )}
      </div>
      {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}
    </section>
  );
}

// ── The results as they come ───────────────────────────────────────────────────────────

export function RoomResults({ state }: { state: LiveEventState }) {
  const t = useTranslations('liveEvents.participant.results');
  const lines = placeLinesOf(state.results, null);
  return (
    <section
      data-slot="live-event-room-results"
      aria-labelledby="live-event-room-results"
      className="grid gap-3"
      aria-live="polite"
    >
      <h2 id="live-event-room-results" className="type-h3">
        {t('title')}
      </h2>
      <p className="type-body text-muted-foreground">{t('onStage')}</p>
      {lines.length > 0 ? (
        <ol className="grid border-t border-cetvel">
          {lines.map((line) => (
            <li key={line.key} className="flex items-baseline gap-3 border-b border-cetvel py-2">
              <span className="type-h4 w-10 tabular-nums">{t('place', { rank: line.rank })}</span>
              <span className="flex-1 type-body">{line.name}</span>
              <span className="type-label-info text-muted-foreground tabular-nums">
                {line.average
                  ? t('score', { average: line.average, votes: line.votes })
                  : t('noVotes')}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
