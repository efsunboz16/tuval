'use client';

import {
  compareLayout,
  DIGITIZE_POLL_MS,
  issueCodes,
  verdictOf,
  type DigitizationState,
  type DigitizeCorners,
  type OwnArtwork,
} from '@tuval/shared';
import { RotateCcwIcon, RotateCwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import {
  abandon,
  acceptRun,
  getRun,
  sendAsIs,
  sendRawPhoto,
  startRun,
  UploadFailure,
  type LabelDraft,
  type UploadProblem,
} from '@/lib/artwork-upload';
import type { PreparedImage } from '@/lib/event-photo';

/**
 * The server's digitization (ROADMAP 12.1; the app's review, 9.4): the photo goes up as a
 * raw draft, the server finds the corners and evens out light and colour, the artist turns
 * the result if need be and accepts it. A draft not accepted goes when the step is left or
 * the page is closed. When the server cannot do it, the photo can go as it is.
 */

type Phase =
  | { name: 'sending'; share: number }
  | { name: 'working' }
  | { name: 'review'; state: DigitizationState }
  | { name: 'accepting'; state: DigitizationState }
  | { name: 'problem'; problem: UploadProblem };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const problemOf = (error: unknown): UploadProblem =>
  error instanceof UploadFailure ? error.problem : 'failed';

/** Problems where trying again, or sending the photo as it is, can help. */
const RECOVERABLE = new Set<UploadProblem>(['unavailable', 'offline', 'failed', 'timeout']);

export function DigitizeStep({
  frame,
  suggested,
  label,
  onBack,
  onRestart,
  onAdded,
}: {
  frame: PreparedImage;
  /** The live camera's corners at the shot, in the frame's pixels (ROADMAP 12.2). */
  suggested: DigitizeCorners | null;
  label: LabelDraft;
  onBack: () => void;
  onRestart: () => void;
  onAdded: (artwork: OwnArtwork) => void;
}) {
  const t = useTranslations('webUpload.digitize');
  const [phase, setPhase] = useState<Phase>({ name: 'sending', share: 0 });
  const [attempt, setAttempt] = useState(0);
  const [turns, setTurns] = useState(0);
  const artworkId = useRef<string | null>(null);
  const done = useRef(false);

  // A raw draft that was not accepted goes: on leaving the step, and on closing the page.
  useEffect(() => {
    const leave = () => {
      if (artworkId.current && !done.current) abandon(artworkId.current);
      artworkId.current = null;
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, []);

  // Send the photo once, then run the server and follow the run until it is done.
  useEffect(() => {
    let live = true;
    async function go() {
      try {
        if (!artworkId.current) {
          setPhase({ name: 'sending', share: 0 });
          const id = await sendRawPhoto(label, frame, (share) => {
            if (live) setPhase({ name: 'sending', share });
          });
          // Left (or, in development, mounted twice) while it went up: not this one's.
          if (!live) return abandon(id);
          artworkId.current = id;
        }
        setPhase({ name: 'working' });
        const startedAt = Date.now();
        let state = await startRun(artworkId.current, {
          corners: null,
          enhance: true,
          suggestedCorners: suggested,
        });
        for (;;) {
          if (!live) return;
          const verdict = verdictOf(state, startedAt, Date.now());
          if (verdict === 'done') break;
          if (verdict !== 'wait') throw new UploadFailure(verdict);
          await sleep(DIGITIZE_POLL_MS);
          if (!live) return;
          state = await getRun(state.artworkId);
        }
        setTurns(0);
        setPhase({ name: 'review', state });
      } catch (error) {
        if (live) setPhase({ name: 'problem', problem: problemOf(error) });
      }
    }
    void go();
    return () => {
      live = false;
    };
  }, [attempt, frame, suggested, label]);

  async function accept(state: DigitizationState) {
    if (!artworkId.current) return;
    setPhase({ name: 'accepting', state });
    try {
      const artwork = await acceptRun(artworkId.current, state.run, turns);
      done.current = true;
      onAdded(artwork);
    } catch (error) {
      setPhase({ name: 'problem', problem: problemOf(error) });
    }
  }

  async function asIs() {
    // The server's draft is not needed any more.
    if (artworkId.current) abandon(artworkId.current);
    artworkId.current = null;
    setPhase({ name: 'sending', share: 0 });
    try {
      const artwork = await sendAsIs(label, frame, (share) => setPhase({ name: 'sending', share }));
      done.current = true;
      onAdded(artwork);
    } catch (error) {
      setPhase({ name: 'problem', problem: problemOf(error) });
    }
  }

  if (phase.name === 'sending' || phase.name === 'working') {
    return (
      <div className="grid gap-4" aria-busy="true">
        <p role="status" className="type-body">
          {phase.name === 'sending' ? t('sending') : t('working')}
        </p>
        <div
          role="progressbar"
          aria-label={phase.name === 'sending' ? t('sending') : t('working')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={phase.name === 'sending' ? Math.round(phase.share * 100) : undefined}
          className="h-2 overflow-hidden bg-muted"
        >
          {phase.name === 'sending' ? (
            <div className="h-full bg-kadmiyum" style={{ width: `${phase.share * 100}%` }} />
          ) : (
            <div className="h-full w-1/3 animate-pulse bg-kadmiyum motion-reduce:animate-none" />
          )}
        </div>
      </div>
    );
  }

  if (phase.name === 'problem') {
    const { problem } = phase;
    return (
      <div className="grid gap-4">
        <FormMessage tone="error">{t(`problem.${problem}`)}</FormMessage>
        <div className="flex flex-wrap gap-3">
          {RECOVERABLE.has(problem) ? (
            <>
              {problem === 'unavailable' ? null : (
                <Button type="button" onClick={() => setAttempt((n) => n + 1)}>
                  {t('retry')}
                </Button>
              )}
              <Button
                type="button"
                variant={problem === 'unavailable' ? 'default' : 'outline'}
                onClick={() => void asIs()}
              >
                {t('asIs')}
              </Button>
            </>
          ) : null}
          {problem === 'consent' ? (
            <Button type="button" onClick={onBack}>
              {t('backToLabel')}
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={onRestart}>
            {t('otherPhoto')}
          </Button>
        </div>
      </div>
    );
  }

  const { state } = phase;
  const accepting = phase.name === 'accepting';
  return (
    <div className="grid gap-5">
      <Result state={state} turns={turns} alt={t('resultAlt', { title: label.title })} />

      <Verdict state={state} />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={accepting}
          onClick={() => setTurns((n) => (n + 3) % 4)}
        >
          <RotateCcwIcon aria-hidden />
          {t('rotateLeft')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={accepting}
          onClick={() => setTurns((n) => (n + 1) % 4)}
        >
          <RotateCwIcon aria-hidden />
          {t('rotateRight')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
        <Button type="button" size="lg" disabled={accepting} onClick={() => void accept(state)}>
          {accepting ? t('accepting') : t('accept')}
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" disabled={accepting} onClick={onBack}>
            {t('backToLabel')}
          </Button>
          <Button type="button" variant="ghost" disabled={accepting} onClick={onRestart}>
            {t('otherPhoto')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The server's result, turned as the artist chose, as large as fits; never cropped. */
function Result({ state, turns, alt }: { state: DigitizationState; turns: number; alt: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // The box's own width less its padding: the picture never widens what it is measured in.
    const measure = () => {
      const style = getComputedStyle(element);
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      setSpace({
        width: Math.max(1, element.clientWidth - padding),
        height: Math.min(Math.round(window.innerHeight * 0.6), 720),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const result = state.result;
  const layout = result && space ? compareLayout(result, turns, space) : null;

  return (
    <div
      ref={box}
      data-slot="digitize-result"
      className="flex min-w-0 justify-center overflow-hidden bg-muted p-3"
    >
      {layout && state.imageUrl ? (
        <div className="relative" style={{ width: layout.width, height: layout.height }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived private link */}
          <img
            src={state.imageUrl}
            alt={alt}
            className="absolute max-w-none motion-safe:transition-transform"
            style={{
              left: layout.image.left,
              top: layout.image.top,
              width: layout.image.width,
              height: layout.image.height,
              transform: `rotate(${layout.degrees}deg)`,
            }}
          />
        </div>
      ) : (
        <div className="aspect-[4/3] w-full" />
      )}
    </div>
  );
}

/** The server's verdict on the photo, and what to do about each thing it noticed. */
function Verdict({ state }: { state: DigitizationState }) {
  const t = useTranslations('webUpload.digitize');
  const quality = state.result?.quality;
  if (!quality) return null;
  const codes = issueCodes(state);
  const card = state.result?.calibrationCard;
  return (
    <div className="grid gap-2" data-slot="digitize-verdict">
      <p className="type-label">{quality.verdict === 'good' ? t('good') : t('retake')}</p>
      {codes.length > 0 ? (
        <ul className="grid list-disc gap-1 pl-5 text-muted-foreground type-label-info">
          {codes.map((code) => (
            <li key={code}>{t(`issues.${code}`)}</li>
          ))}
        </ul>
      ) : null}
      {card ? <p className="text-muted-foreground type-label-info">{t(`card.${card}`)}</p> : null}
    </div>
  );
}
