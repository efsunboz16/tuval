'use client';

import {
  LIVE_EVENT_SCORES,
  formatCountdown,
  liveStateDeadline,
  liveStateStatusAt,
  ownPlaceOf,
  placeLinesOf,
  remainingMs,
  voteAnswerOf,
  voteScreenOf,
  type LiveEventState,
  type LiveEventStatus,
  type VoteError,
} from '@tuval/shared';
import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';

import { api } from '@/lib/api';
import { useLiveEventChannel, useServerNow } from '@/lib/live-event-channel';
import { liveEventPath } from '@/lib/live-event-paths';
import { cn } from '@/lib/utils';

import { RoomResults, SendWork } from './participant-panel';

/** The phases a phone's room ticks through (the clock moves them on the screen too). */
const TICKING: readonly LiveEventStatus[] = [
  'drawing',
  'submitting',
  'closed',
  'voting',
  'results',
];

/**
 * A participant's room on their phone (ROADMAP 11.8, EVENTS.md §4): one screen for the
 * whole evening, following the live channel on the server's clock. In the lobby it waits;
 * once the organiser starts, a large countdown and "upload photo" under it; once photos
 * close (everyone sent one, the time is up, or the organiser said so), "voting begins",
 * then five score bands from top to bottom for each work on the stage, nothing else (the
 * work is on the projector); then the places as the stage brings them out, and in the end
 * one's own.
 */
export function Room({ eventId, slug, title }: { eventId: string; slug: string; title: string }) {
  const t = useTranslations('liveEvents.room');
  const live = useLiveEventChannel(eventId);
  const state = live.state;
  const ticking = state !== null && TICKING.includes(state.status);
  const serverNow = useServerNow(live.offsetMs, ticking, 250);
  const status = state ? liveStateStatusAt(state, serverNow) : null;
  const voting = state?.voting ?? null;
  const intro =
    status === 'closed' ||
    (status === 'voting' &&
      voting !== null &&
      !voting.done &&
      Date.parse(voting.slideStartedAt) > serverNow);

  return (
    <div
      data-slot="live-event-room"
      data-status={status ?? undefined}
      className="flex h-dvh flex-col overflow-hidden bg-background text-foreground"
    >
      <header className="flex items-center justify-between gap-3 border-b border-cetvel px-4 py-3">
        <Link
          href={liveEventPath(slug)}
          className="-ml-1 flex min-w-0 items-center gap-2 rounded-control p-1 outline-none focus-visible:focus-ring"
        >
          <ArrowLeftIcon aria-hidden className="size-4 shrink-0" />
          <span className="truncate type-label">{title}</span>
        </Link>
        <p data-slot="live-event-room-status" className="shrink-0 type-label text-muted-foreground">
          {status ? t(`status.${status}`) : null}
        </p>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {!state || !status ? (
          <Middle>
            <p className="type-body text-muted-foreground">{t('connecting')}</p>
          </Middle>
        ) : status === 'published' || status === 'lobby' ? (
          <Middle>
            <p className="type-h2">{t('waiting')}</p>
            <p className="max-w-[32ch] type-body text-muted-foreground">{t('waitingHint')}</p>
            <p aria-live="polite" className="type-label tabular-nums text-muted-foreground">
              {t('people', { count: state.participantCount })}
            </p>
          </Middle>
        ) : status === 'drawing' || status === 'submitting' ? (
          <Drawing state={state} status={status} serverNow={serverNow} />
        ) : intro ? (
          <Middle>
            <p data-intro="title" className="type-display">
              {t('intro')}
            </p>
            <p className="type-body text-muted-foreground">{t('introHint')}</p>
          </Middle>
        ) : status === 'voting' ? (
          <Vote state={state} serverNow={serverNow} />
        ) : status === 'results' ? (
          <div className="grid content-start gap-6 p-4">
            <RoomResults state={state} />
          </div>
        ) : status === 'finished' ? (
          <Final state={state} slug={slug} />
        ) : (
          <Middle>
            <p className="type-h2">{t(`status.${status}`)}</p>
          </Middle>
        )}
      </main>
      {live.mode === 'polling' ? (
        <p className="px-4 pb-2 text-center type-label-info text-muted-foreground">
          {t('reconnecting')}
        </p>
      ) : null}
    </div>
  );
}

function Middle({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      {children}
    </div>
  );
}

/** The time left, large, and under it the photo: take it, send it, change it. */
function Drawing({
  state,
  status,
  serverNow,
}: {
  state: LiveEventState;
  status: LiveEventStatus;
  serverNow: number;
}) {
  const t = useTranslations('liveEvents.room');
  const left = remainingMs(liveStateDeadline(state, status), 0, serverNow);
  return (
    <div className="grid content-start gap-6 p-4">
      <div className="grid justify-items-center gap-1 pt-4 text-center">
        <p className="type-label text-muted-foreground">
          {status === 'drawing' ? t('drawingLeft') : t('submitLeft')}
        </p>
        <p
          role="timer"
          data-slot="live-event-room-countdown"
          className="type-poster text-[min(28vw,8rem)] leading-none tabular-nums"
        >
          {formatCountdown(left)}
        </p>
      </div>
      <SendWork state={state} />
    </div>
  );
}

/** The five scores, each its own pigment, the number on it (AA text on each); 5 at the top. */
const BAND_CLASS: Record<number, string> = {
  5: 'bg-prusya text-titanyum',
  4: 'bg-krom text-titanyum',
  3: 'bg-kadmiyum text-payne',
  2: 'bg-okr text-titanyum',
  1: 'bg-alizarin text-titanyum',
};
const BANDS = [...LIVE_EVENT_SCORES].reverse();

/**
 * The vote on a phone: five bands top to bottom and nothing else; the work is on the
 * stage. Once given, the score fills the screen in its colour until the next work.
 */
function Vote({ state, serverNow }: { state: LiveEventState; serverNow: number }) {
  const t = useTranslations('liveEvents.room.vote');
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
    navigator.vibrate?.(12);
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
      if (answer.ok) {
        setVotes((current) => new Map(current).set(submissionId, answer.score ?? score));
      } else setError(answer.error);
    } catch {
      setError('offline');
    }
    setSending(null);
  }

  if (!state.viewer.canVote) {
    return (
      <Middle>
        <p className="type-h2">{t('watch')}</p>
        <p className="max-w-[32ch] type-body text-muted-foreground">{t('watchHint')}</p>
      </Middle>
    );
  }

  const left = voting
    ? state.paused
      ? voting.remainingMs
      : remainingMs(voting.slideEndsAt, 0, serverNow)
    : 0;

  return (
    <div data-slot="live-event-room-vote" className="flex min-h-0 flex-1 flex-col">
      {voting && !voting.done ? (
        <div className="flex items-baseline justify-between gap-3 px-4 py-2">
          <p data-slot="live-event-room-slide" className="type-label tabular-nums">
            {t('slide', { index: voting.slideIndex + 1, count: voting.slideCount })}
          </p>
          <p role="timer" className="type-label tabular-nums">
            {state.paused ? t('paused') : formatCountdown(left)}
          </p>
        </div>
      ) : null}

      {screen.kind === 'vote' ? (
        <div role="group" aria-label={t('prompt')} className="flex min-h-0 flex-1 flex-col">
          {BANDS.map((score) => (
            <button
              key={score}
              type="button"
              data-score={score}
              aria-label={t('score', { score })}
              disabled={sending !== null}
              onClick={() => void vote(screen.submissionId, score)}
              className={cn(
                'flex min-h-14 flex-1 items-center justify-center type-poster text-[min(14vw,4.5rem)] leading-none tabular-nums transition-[transform,opacity] duration-(--duration-quick) outline-none focus-visible:z-10 focus-visible:focus-ring active:scale-[0.98] disabled:opacity-50',
                BAND_CLASS[score],
                sending === score && 'opacity-100',
              )}
            >
              {score}
            </button>
          ))}
        </div>
      ) : screen.kind === 'voted' ? (
        <div
          data-slot="live-event-voted"
          className={cn(
            'flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center',
            BAND_CLASS[screen.score],
          )}
        >
          <p className="type-poster text-[min(40vw,10rem)] leading-none tabular-nums">
            {screen.score}
          </p>
          <p className="type-h3">{t('voted')}</p>
          <p className="type-body">{t('waitNext')}</p>
        </div>
      ) : (
        <Middle>
          <p className="type-h2">{screen.kind === 'none' ? t('watch') : t(screen.kind)}</p>
          {screen.kind === 'own' ? (
            <p className="type-body text-muted-foreground">{t('ownHint')}</p>
          ) : null}
        </Middle>
      )}
      {error ? (
        <p role="alert" className="bg-background p-3 text-center type-body">
          {t(`errors.${error}`)}
        </p>
      ) : null}
    </div>
  );
}

/** One's own place, large, and the first five; the event's page for the rest. */
function Final({ state, slug }: { state: LiveEventState; slug: string }) {
  const t = useTranslations('liveEvents.room.final');
  const own = ownPlaceOf(state.results, null);
  const lines = placeLinesOf(state.results, null);
  return (
    <div className="grid content-start gap-8 p-4">
      {own ? (
        <div data-slot="live-event-own-place" className="grid justify-items-center gap-2 pt-6">
          {own.rank !== null ? (
            <>
              <p className="type-poster text-[min(36vw,9rem)] leading-none tabular-nums">
                {t('rank', { rank: own.rank })}
              </p>
              <p className="type-h3">{t('of', { count: own.of })}</p>
            </>
          ) : (
            <p className="type-h3">{t('notPlaced')}</p>
          )}
          <p className="type-body text-muted-foreground tabular-nums">
            {own.average ? t('score', { average: own.average, votes: own.votes }) : t('noVotes')}
          </p>
        </div>
      ) : null}
      {lines.length > 0 ? (
        <section aria-labelledby="live-event-final-top" className="grid gap-3">
          <h2 id="live-event-final-top" className="type-h4">
            {t('top')}
          </h2>
          <ol className="grid border-t border-cetvel">
            {lines.map((line) => (
              <li key={line.key} className="flex items-baseline gap-3 border-b border-cetvel py-2">
                <span className="w-10 type-h4 tabular-nums">{t('place', { rank: line.rank })}</span>
                <span className="flex-1 type-body">{line.name}</span>
                <span className="type-label-info text-muted-foreground tabular-nums">
                  {line.average
                    ? t('score', { average: line.average, votes: line.votes })
                    : t('noVotes')}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      <Link
        href={liveEventPath(slug)}
        className="justify-self-start type-label underline-offset-4 hover:underline"
      >
        {t('toEvent')}
      </Link>
    </div>
  );
}
