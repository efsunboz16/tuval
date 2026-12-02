'use client';

import {
  formatCountdown,
  liveStateDeadline,
  liveStateStatusAt,
  remainingMs,
  type LiveEventState,
} from '@tuval/shared';
import { MaximizeIcon, MinimizeIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { useLiveEventChannel, useServerNow } from '@/lib/live-event-channel';
import { useLiveEventAction, voteActions } from '@/lib/live-event-actions';
import { LIVE_EVENT_CODE_PATH, liveEventPath } from '@/lib/live-event-paths';
import { qrDataUrl, spacedCode } from '@/lib/qr';

import { StageResults } from './stage-results';

/** Keys that run the vote from the projector's keyboard. */
const PAUSE_KEY = ' ';
const NEXT_KEY = 'ArrowRight';
const FULLSCREEN_KEY = 'f';

/**
 * The stage (ROADMAP 11.4, 11.8; EVENTS.md §4): what the projector shows, full screen, on
 * the night gallery's dark ground. The lobby with its QR code and code; once started, a
 * giant countdown and how many have sent their photo; then "voting begins", and the
 * slides: each work large and uncropped, no name, its number, how many have scored it and
 * a bar of the time left; then, ten seconds after the last, the places from the fifth up
 * and the podium. It all moves by itself, on the server's clock, so a reload picks up on
 * the same moment. The organiser's hand is there for the unexpected: vote now, pause, go
 * on, next work (the bar at the bottom, or space and →; F for full screen).
 */
export function Stage({
  eventId,
  slug,
  title,
  slideSeconds,
}: {
  eventId: string;
  slug: string;
  title: string;
  slideSeconds: number;
}) {
  const t = useTranslations('liveEvents.stage');
  const live = useLiveEventChannel(eventId);
  const state = live.state;
  const root = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const { busy, failed, run } = useLiveEventAction();
  const actions = useMemo(() => voteActions(eventId), [eventId]);

  const voting = state?.voting ?? null;
  const counting = state?.status === 'drawing' || state?.status === 'submitting';
  const ticking =
    counting ||
    state?.status === 'closed' ||
    state?.status === 'voting' ||
    state?.status === 'results';
  const serverNow = useServerNow(live.offsetMs, ticking, 100);
  const status = state ? liveStateStatusAt(state, serverNow) : null;
  const intro =
    status === 'closed' ||
    (status === 'voting' &&
      voting !== null &&
      !voting.done &&
      Date.parse(voting.slideStartedAt) > serverNow);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen().catch(() => {});
  }

  // The latest of everything the keys need, without re-subscribing on every tick.
  const keys = useRef({ state, busy, toggleFullscreen });
  useEffect(() => {
    keys.current = { state, busy, toggleFullscreen };
  });
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest('button, a, input, textarea, select')) return;
      const { state: now, busy: working } = keys.current;
      if (event.key.toLowerCase() === FULLSCREEN_KEY) return keys.current.toggleFullscreen();
      if (working) return;
      const slide = now?.voting;
      if (now?.status !== 'voting' || !slide || slide.done) return;
      if (event.key === PAUSE_KEY) {
        event.preventDefault();
        void run(now.paused ? actions.resume : actions.pause);
      } else if (event.key === NEXT_KEY) {
        void run(() => actions.skip(slide.slideIndex));
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [run, actions]);

  return (
    <div
      ref={root}
      data-slot="live-event-stage"
      data-status={status ?? undefined}
      className="dark flex h-dvh flex-col overflow-hidden bg-background text-foreground"
    >
      <header className="flex items-baseline justify-between gap-6 px-[3vw] pt-[2.5vh]">
        <h1 className="type-h4 truncate">{title}</h1>
        <p data-slot="live-event-status" className="type-label shrink-0 text-muted-foreground">
          {status ? t(`status.${status}`) : null}
        </p>
      </header>

      <main className="flex min-h-0 flex-1 flex-col">
        {!state || !status ? (
          <Centered>
            <p className="type-body text-muted-foreground">{t('connecting')}</p>
          </Centered>
        ) : status === 'published' || status === 'lobby' ? (
          <Lobby state={state} slug={slug} />
        ) : counting ? (
          <Countdown state={state} status={status} serverNow={serverNow} />
        ) : intro ? (
          <Intro count={voting?.slideCount ?? state.submissionCount} />
        ) : status === 'results' || status === 'finished' ? (
          <StageResults state={state} />
        ) : status === 'voting' && voting ? (
          voting.done ? (
            <Centered>
              <p className="type-display">{t('votingDone')}</p>
              <p className="type-h3 text-muted-foreground tabular-nums">
                {t('resultsIn', {
                  seconds: Math.ceil(remainingMs(voting.resultsAt, 0, serverNow) / 1000),
                })}
              </p>
            </Centered>
          ) : (
            <Slide state={state} serverNow={serverNow} slideMs={slideSeconds * 1000} />
          )
        ) : (
          <Centered>
            <p className="type-display">{t(`status.${status}`)}</p>
          </Centered>
        )}
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-3 px-[3vw] pb-[2vh] opacity-70 focus-within:opacity-100 hover:opacity-100">
        <div className="flex flex-wrap items-center gap-3">
          {counting ? (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void run(actions.voteNow)}
            >
              {t('voteNow')}
            </Button>
          ) : null}
          {status === 'voting' && voting && !voting.done && !intro ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void run(state?.paused ? actions.resume : actions.pause)}
              >
                {state?.paused ? t('resume') : t('pause')}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void run(() => actions.skip(voting.slideIndex))}
              >
                {t('next')}
              </Button>
              <span className="type-label-info text-muted-foreground">{t('keys')}</span>
            </>
          ) : null}
          {failed ? (
            <span role="alert" className="type-label text-destructive">
              {t('failed')}
            </span>
          ) : null}
          {live.mode === 'polling' ? (
            <span className="type-label-info text-muted-foreground">{t('reconnecting')}</span>
          ) : null}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={fullscreen ? t('exitFullscreen') : t('fullscreen')}
          onClick={toggleFullscreen}
        >
          {fullscreen ? <MinimizeIcon aria-hidden /> : <MaximizeIcon aria-hidden />}
        </Button>
      </footer>
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-[3vh] px-[3vw] text-center">
      {children}
    </div>
  );
}

/** The QR code, the code and who is in, until the drawing starts. */
function Lobby({ state, slug }: { state: LiveEventState; slug: string }) {
  const t = useTranslations('liveEvents.stage');
  const [qr, setQr] = useState<{ url: string; host: string } | null>(null);
  const code = state.manage?.joinCode ?? null;

  useEffect(() => {
    if (!code) return;
    const { origin, host } = window.location;
    let current = true;
    void qrDataUrl(`${origin}${liveEventPath(slug)}`).then((url) => {
      if (current) setQr({ url, host });
    });
    return () => {
      current = false;
    };
  }, [code, slug]);

  if (!code) {
    return (
      <Centered>
        <p className="type-display">{t('soon')}</p>
      </Centered>
    );
  }
  const people = state.manage?.participants ?? [];
  return (
    <div className="grid flex-1 content-center items-center gap-[4vh] px-[3vw] lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-[5vw]">
      <div className="size-[min(70vw,42vh)] justify-self-center bg-white p-[1vh]">
        {qr ? (
          // eslint-disable-next-line @next/next/no-img-element -- a data URL made here
          <img src={qr.url} alt={t('qrAlt')} className="size-full" />
        ) : null}
      </div>
      <div className="grid gap-[2vh]">
        <p className="type-label text-muted-foreground">{t('code')}</p>
        <p
          data-slot="live-event-code"
          aria-label={code}
          className="type-poster text-[min(14vw,18vh)] leading-none whitespace-nowrap tabular-nums"
        >
          {spacedCode(code)}
        </p>
        <p className="type-body text-muted-foreground">
          {t('scan', { address: `${qr?.host ?? ''}${LIVE_EVENT_CODE_PATH}` })}
        </p>
        <p aria-live="polite" className="type-h3 tabular-nums">
          {t('people', { count: state.participantCount, capacity: state.capacity })}
        </p>
        {people.length > 0 ? (
          <ul className="flex max-h-[24vh] flex-wrap gap-x-5 gap-y-1 overflow-hidden type-body text-muted-foreground">
            {people.map((person) => (
              <li key={person.userId}>{`${person.firstName} ${person.lastName}`.trim()}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/** The drawing's or the grace's time, as large as the room needs. */
function Countdown({
  state,
  status,
  serverNow,
}: {
  state: LiveEventState;
  status: LiveEventState['status'];
  serverNow: number;
}) {
  const t = useTranslations('liveEvents.stage');
  const deadline = liveStateDeadline(state, status);
  return (
    <Centered>
      <p className="type-h3 text-muted-foreground">
        {status === 'drawing' ? t('drawingLeft') : t('submitLeft')}
      </p>
      <p
        role="timer"
        data-slot="live-event-countdown"
        className="type-poster text-[min(26vw,40vh)] leading-none whitespace-nowrap tabular-nums"
      >
        {formatCountdown(remainingMs(deadline, 0, serverNow))}
      </p>
      <p data-slot="live-event-uploaded" aria-live="polite" className="type-h2 tabular-nums">
        {t('uploaded', { sent: state.submissionCount, people: state.participantCount })}
      </p>
    </Centered>
  );
}

/**
 * "Voting begins": the moment between the photos and the first work. The pigments sweep
 * in under the words (`data-intro`, DESIGN.md §7.2-10); with reduced motion they stand.
 */
function Intro({ count }: { count: number }) {
  const t = useTranslations('liveEvents.stage');
  return (
    <div
      data-slot="live-event-intro"
      className="relative flex flex-1 flex-col items-center justify-center gap-[3vh] overflow-hidden px-[3vw] text-center"
    >
      <div aria-hidden className="absolute inset-x-0 bottom-0 flex h-[18vh]">
        {['bg-alizarin', 'bg-okr', 'bg-kadmiyum', 'bg-krom', 'bg-prusya'].map((pigment, i) => (
          <span
            key={pigment}
            data-intro="band"
            style={{ animationDelay: `${i * 90}ms` }}
            className={`flex-1 ${pigment}`}
          />
        ))}
      </div>
      <p data-intro="title" className="type-poster text-[min(12vw,16vh)] leading-none">
        {t('intro')}
      </p>
      <p data-intro="hint" className="type-h3 text-muted-foreground tabular-nums">
        {t('introHint', { count })}
      </p>
    </div>
  );
}

/** A work on the stage: large, uncropped, nameless, with its number and time left. */
function Slide({
  state,
  serverNow,
  slideMs,
}: {
  state: LiveEventState;
  serverNow: number;
  slideMs: number;
}) {
  const t = useTranslations('liveEvents.stage');
  const voting = state.voting;
  if (!voting) return null;
  const left = state.paused ? voting.remainingMs : remainingMs(voting.slideEndsAt, 0, serverNow);
  const share = Math.max(0, Math.min(1, left / slideMs));
  const number = voting.slideIndex + 1;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-baseline justify-between gap-6 px-[3vw] pt-[1vh]">
        <p data-slot="live-event-slide" className="type-h2 tabular-nums">
          {t('slide', { index: number, count: voting.slideCount })}
        </p>
        <p
          data-slot="live-event-votes"
          aria-live="polite"
          className="type-h2 text-muted-foreground tabular-nums"
        >
          {t('votes', { count: voting.voteCount, voters: voting.voterCount })}
        </p>
        <p role="timer" className="type-h2 tabular-nums">
          {formatCountdown(left)}
        </p>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-[3vw] py-[2vh]">
        <div className="flex max-h-full max-w-full bg-accent p-[1.5vh]">
          {voting.slide?.imageUrl ? (
            // A short-lived private link to the work's image: a plain image, never cropped.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={voting.slide.submissionId}
              src={voting.slide.imageUrl}
              alt={t('slideAlt', { index: number })}
              className="max-h-[calc(100dvh-20vh)] max-w-full object-contain"
            />
          ) : null}
        </div>
        {state.paused ? (
          <div className="absolute inset-0 flex items-center justify-center bg-background/80">
            <p className="type-display">{t('paused')}</p>
          </div>
        ) : null}
      </div>
      <div
        role="progressbar"
        aria-label={t('timeLeft')}
        aria-valuemin={0}
        aria-valuemax={Math.round(slideMs / 1000)}
        aria-valuenow={Math.ceil(left / 1000)}
        className="h-[1.2vh] bg-muted"
      >
        <div className="h-full bg-kadmiyum" style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}
