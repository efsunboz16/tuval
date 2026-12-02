'use client';

import {
  LIVE_EVENT_SCORES,
  LIVE_EVENT_SUBMITTING,
  formatCountdown,
  liveStateStatusAt,
  placeLinesOf,
  remainingMs,
  voteAnswerOf,
  voteScreenOf,
  type LiveEventState,
  type VoteError,
} from '@tuval/shared';
import { CameraIcon } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { PhotoUnreadable, preparePhoto, releasePhoto, type PreparedPhoto } from '@/lib/event-photo';
import { useLiveEvent, useServerNow } from '@/lib/live-event-channel';
import { SendFailure, sendEventWork, type SendError } from '@/lib/live-event-send';
import { cn } from '@/lib/utils';

/**
 * A participant's part of the event's page, for phones without the app (ROADMAP 11.6,
 * EVENTS.md §9): while drawing, the photo (the phone's own camera through the browser)
 * and sending it; while voting, the work on the stage and five big choices; while the
 * results come, the places revealed so far. Everything follows the page's live channel.
 */
export function ParticipantPanel() {
  const channel = useLiveEvent();
  const state = channel?.state ?? null;
  const offsetMs = channel?.offsetMs ?? 0;
  const counting = state?.status === 'drawing' || state?.status === 'submitting';
  const voting = state?.status === 'voting' && state.voting !== null && !state.voting.done;
  const serverNow = useServerNow(offsetMs, counting || (voting && !state?.paused));
  if (!state || !state.viewer.joined) return null;
  const status = liveStateStatusAt(state, serverNow);

  if (LIVE_EVENT_SUBMITTING.includes(status)) {
    return <SendWork state={state} />;
  }
  if (status === 'voting' && state.viewer.canVote) {
    return <VoteCard state={state} serverNow={serverNow} />;
  }
  if (status === 'results') return <RoomResults state={state} />;
  return null;
}

// ── Sending the work ───────────────────────────────────────────────────────────────────

type SendStep =
  | { kind: 'idle' }
  | { kind: 'preparing' }
  | { kind: 'ready'; photo: PreparedPhoto }
  | { kind: 'sending'; photo: PreparedPhoto; share: number };

function SendWork({ state }: { state: LiveEventState }) {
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
    <section
      data-slot="live-event-send"
      aria-labelledby="live-event-send"
      className="grid gap-4 border-t border-cetvel pt-4"
    >
      <h2 id="live-event-send" className="type-h4">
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

      <div className="flex flex-wrap gap-3">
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

// ── The vote ───────────────────────────────────────────────────────────────────────────

/** The five choices: each its own pigment, the number on it, AA text on each. */
const CHOICE_CLASS: Record<number, string> = {
  1: 'bg-alizarin text-titanyum',
  2: 'bg-okr text-titanyum',
  3: 'bg-kadmiyum text-payne',
  4: 'bg-krom text-titanyum',
  5: 'bg-prusya text-titanyum',
};

function VoteCard({ state, serverNow }: { state: LiveEventState; serverNow: number }) {
  const t = useTranslations('liveEvents.participant.vote');
  const [votes, setVotes] = useState<ReadonlyMap<string, number>>(new Map());
  const [sending, setSending] = useState<number | null>(null);
  /** An answer's error, for the slide it was about: a new work clears it. */
  const [failure, setFailure] = useState<{ slide: string; error: VoteError } | null>(null);
  const voting = state.voting;
  const screen = voteScreenOf(state, votes, serverNow);
  const slideKey = `${voting?.slideIndex ?? '-'}:${voting?.slide?.submissionId ?? '-'}`;
  const error = failure?.slide === slideKey ? failure.error : null;
  const setError = (next: VoteError | null) =>
    setFailure(next ? { slide: slideKey, error: next } : null);

  async function vote(submissionId: string, score: number) {
    setSending(score);
    setError(null);
    try {
      const res = await api['live-events'][':id'].votes.$post({
        param: { id: state.id },
        json: { submissionId, score },
      });
      let code: string | null = null;
      let details: { score?: unknown } | null = null;
      if (res.status !== 201) {
        const body = (await res.json().catch(() => null)) as {
          error?: { code?: string; details?: { score?: unknown } };
        } | null;
        code = body?.error?.code ?? null;
        details = body?.error?.details ?? null;
      }
      const answer = voteAnswerOf(res.status, code, details);
      if (answer.ok)
        setVotes((current) => new Map(current).set(submissionId, answer.score ?? score));
      else setError(answer.error);
    } catch {
      setError('offline');
    }
    setSending(null);
  }

  const left = voting
    ? state.paused
      ? voting.remainingMs
      : remainingMs(voting.slideEndsAt, 0, serverNow)
    : 0;

  return (
    <section
      data-slot="live-event-vote"
      aria-labelledby="live-event-vote-title"
      className="dark grid gap-4 bg-background p-4 text-foreground"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="live-event-vote-title" className="type-h4 tabular-nums">
          {voting && !voting.done
            ? t('slide', { index: voting.slideIndex + 1, count: voting.slideCount })
            : t('title')}
        </h2>
        {voting && !voting.done ? (
          <span role="timer" className="type-label tabular-nums">
            {state.paused ? t('paused') : formatCountdown(left)}
          </span>
        ) : null}
      </div>
      {voting?.slide?.imageUrl && screen.kind !== 'done' ? (
        <div className="flex aspect-[4/3] items-center justify-center bg-accent p-2">
          {/* The work on the stage: a short-lived link, never cropped. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={voting.slide.submissionId}
            src={voting.slide.imageUrl}
            alt={t('workAlt')}
            className="max-h-full max-w-full object-contain"
          />
        </div>
      ) : null}

      <div aria-live="polite" className="grid gap-3">
        {screen.kind === 'vote' ? (
          <>
            <p className="text-center type-label text-muted-foreground">{t('prompt')}</p>
            <div className="grid grid-cols-5 gap-2">
              {LIVE_EVENT_SCORES.map((score) => (
                <button
                  key={score}
                  type="button"
                  aria-label={t('score', { score })}
                  disabled={sending !== null}
                  onClick={() => void vote(screen.submissionId, score)}
                  className={cn(
                    'flex aspect-[4/5] min-h-16 items-center justify-center rounded-control border border-titanyum/25 type-h2 tabular-nums transition-transform duration-(--duration-quick) outline-none focus-visible:focus-ring active:scale-95 disabled:opacity-50',
                    CHOICE_CLASS[score],
                    sending === score && 'scale-95 opacity-100',
                  )}
                >
                  {score}
                </button>
              ))}
            </div>
            <p className="text-center type-label-info text-muted-foreground">{t('scale')}</p>
          </>
        ) : screen.kind === 'voted' ? (
          <>
            <p data-slot="live-event-voted" className="text-center type-h3">
              {t('voted', { score: screen.score })}
            </p>
            <p className="text-center type-label-info text-muted-foreground">{t('waitNext')}</p>
          </>
        ) : screen.kind === 'none' ? null : (
          <p className="text-center type-h3">{t(screen.kind)}</p>
        )}
        {error ? (
          <p role="alert" className="text-center type-body">
            {t(`errors.${error}`)}
          </p>
        ) : null}
      </div>
    </section>
  );
}

// ── The results as they come ───────────────────────────────────────────────────────────

function RoomResults({ state }: { state: LiveEventState }) {
  const t = useTranslations('liveEvents.participant.results');
  const lines = placeLinesOf(state.results, null);
  return (
    <section
      data-slot="live-event-room-results"
      aria-labelledby="live-event-room-results"
      className="grid gap-3 border-t border-cetvel pt-4"
      aria-live="polite"
    >
      <h2 id="live-event-room-results" className="type-h4">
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
