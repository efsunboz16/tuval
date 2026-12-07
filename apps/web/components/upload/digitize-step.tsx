'use client';

import {
  compareLayout,
  cornersOfQuad,
  DIGITIZE_POLL_MS,
  issueCodes,
  quadOfCorners,
  verdictOf,
  type DigitizationState,
  type DigitizeCorners,
  type DigitizeIssueCode,
  type OwnArtwork,
  type Quad,
} from '@tuval/shared';
import { RotateCcwIcon, RotateCwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { BeforeAfter } from '@/components/upload/before-after';
import { CornerEditor } from '@/components/upload/corner-editor';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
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
 * The server's digitization and its review (ROADMAP 12.1, 12.3; the app's review, 9.4): the
 * photo goes up as a raw draft, the server finds the corners and evens out light and
 * colour. The artist compares before and after, can move the corners, switch "otomatik
 * iyileştirme" off or keep the blank margin the server cut away (each makes a new run),
 * turns the result and accepts it, or takes the photo again with the server's reasons. A
 * draft not accepted goes when the step is left or the page is closed. When the server
 * cannot do it, the photo can go as it is.
 */

type Phase =
  | { name: 'sending'; share: number }
  | { name: 'working' }
  | { name: 'review'; state: DigitizationState }
  | { name: 'editing'; state: DigitizationState }
  | { name: 'accepting'; state: DigitizationState }
  | { name: 'problem'; problem: UploadProblem };

/** What a run is asked for: the person's corners (null: the server finds them) and enhance. */
interface RunRequest {
  corners: DigitizeCorners | null;
  enhance: boolean;
}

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
  onRetake,
  onAdded,
}: {
  frame: PreparedImage;
  /** The live camera's corners at the shot, in the frame's pixels (ROADMAP 12.2). */
  suggested: DigitizeCorners | null;
  label: LabelDraft;
  onBack: () => void;
  onRestart: () => void;
  /** Another photo, with what the server noticed on this one; the label stays. */
  onRetake: (issues: DigitizeIssueCode[]) => void;
  onAdded: (artwork: OwnArtwork) => void;
}) {
  const t = useTranslations('webUpload.digitize');
  const enhanceId = useId();
  const marginId = useId();
  const [phase, setPhase] = useState<Phase>({ name: 'sending', share: 0 });
  const [turns, setTurns] = useState(0);
  const [enhance, setEnhance] = useState(true);
  /** The found corners without and with the blank margin, when the server offered both. */
  const [margins, setMargins] = useState<{ inner: DigitizeCorners; outer: DigitizeCorners } | null>(
    null,
  );
  const [withMargin, setWithMargin] = useState(false);
  /** The corners the server found on its own, for the corner editor's "Sıfırla". */
  const [found, setFound] = useState<DigitizeCorners | null>(null);
  const artworkId = useRef<string | null>(null);
  const done = useRef(false);
  /** The last run asked for, for "Yeniden dene". */
  const request = useRef<RunRequest>({ corners: null, enhance: true });
  /** Bumped by every new run and on leaving, so an older run's polling stops. */
  const generation = useRef(0);
  /** Back from the corner editor without a run: the focus returns to its button. */
  const adjustButton = useRef<HTMLButtonElement>(null);
  const backFromEditor = useRef(false);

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

  /** Sends the photo once, then runs the server and follows the run until it is done. */
  const run = useCallback(
    async (next: RunRequest) => {
      const mine = ++generation.current;
      const current = () => mine === generation.current;
      request.current = next;
      try {
        if (!artworkId.current) {
          setPhase({ name: 'sending', share: 0 });
          const id = await sendRawPhoto(label, frame, (share) => {
            if (current()) setPhase({ name: 'sending', share });
          });
          // Left (or, in development, mounted twice) while it went up: not this one's.
          if (!current()) return abandon(id);
          artworkId.current = id;
        }
        setPhase({ name: 'working' });
        const startedAt = Date.now();
        // The camera's suggestion goes with every run; the person's corners win over it.
        let state = await startRun(artworkId.current, { ...next, suggestedCorners: suggested });
        for (;;) {
          if (!current()) return;
          const verdict = verdictOf(state, startedAt, Date.now());
          if (verdict === 'done') break;
          if (verdict !== 'wait') throw new UploadFailure(verdict);
          await sleep(DIGITIZE_POLL_MS);
          if (!current()) return;
          state = await getRun(state.artworkId);
        }
        // Only a run that found its own corners offers the margin; keep that pair for later.
        const own = next.corners === null ? state.result : null;
        if (own) {
          setFound((known) => known ?? own.corners);
          const outer = own.alternateCorners;
          if (outer) setMargins((known) => known ?? { inner: own.corners, outer });
        }
        setPhase({ name: 'review', state });
      } catch (error) {
        if (current()) setPhase({ name: 'problem', problem: problemOf(error) });
      }
    },
    [frame, suggested, label],
  );

  // The first run, as soon as the step opens; later runs come from the artist. Started a
  // moment later, so mounting twice in development does not send the photo twice.
  useEffect(() => {
    const runs = generation;
    const timer = setTimeout(() => void run({ corners: null, enhance: true }), 0);
    return () => {
      clearTimeout(timer);
      runs.current++;
    };
  }, [run]);

  useEffect(() => {
    if (phase.name !== 'review' || !backFromEditor.current) return;
    backFromEditor.current = false;
    adjustButton.current?.focus();
  }, [phase.name]);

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
    generation.current++;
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

  function switchEnhance(value: boolean) {
    setEnhance(value);
    void run({ corners: request.current.corners, enhance: value });
  }

  function switchMargin(value: boolean) {
    if (!margins) return;
    setWithMargin(value);
    void run({ corners: value ? margins.outer : margins.inner, enhance });
  }

  function applyCorners(quad: Quad) {
    // Corners of one's own: the margin switch no longer describes them.
    setWithMargin(false);
    void run({ corners: cornersOfQuad(quad), enhance });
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
                <Button type="button" onClick={() => void run(request.current)}>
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
  const result = state.result!;
  const shownCorners = quadOfCorners(result.corners);

  if (phase.name === 'editing') {
    return (
      <CornerEditor
        frame={{ url: frame.url, width: frame.file.width, height: frame.file.height }}
        start={shownCorners}
        found={quadOfCorners(found ?? result.corners)}
        onApply={applyCorners}
        onCancel={() => {
          backFromEditor.current = true;
          setPhase({ name: 'review', state });
        }}
      />
    );
  }

  const accepting = phase.name === 'accepting';
  const retake = result.quality.verdict === 'retake';
  return (
    <div className="grid gap-5">
      <Stage
        frame={frame}
        state={state}
        corners={shownCorners}
        turns={turns}
        alt={t('resultAlt', { title: label.title })}
      />

      <Verdict state={state} />

      <div className="grid gap-3">
        {margins ? (
          <div className="flex items-start gap-3">
            <Switch
              id={marginId}
              checked={withMargin}
              disabled={accepting}
              onCheckedChange={switchMargin}
              aria-describedby={`${marginId}-hint`}
            />
            <div className="grid gap-0.5">
              <label htmlFor={marginId} className="type-label">
                {t('margin')}
              </label>
              <p id={`${marginId}-hint`} className="text-muted-foreground type-label-info">
                {t('marginHint')}
              </p>
            </div>
          </div>
        ) : null}
        <div className="flex items-start gap-3">
          <Switch
            id={enhanceId}
            checked={enhance}
            disabled={accepting}
            onCheckedChange={switchEnhance}
            aria-describedby={`${enhanceId}-hint`}
          />
          <div className="grid gap-0.5">
            <label htmlFor={enhanceId} className="type-label">
              {t('enhance')}
            </label>
            <p id={`${enhanceId}-hint`} className="text-muted-foreground type-label-info">
              {t('enhanceHint')}
            </p>
          </div>
        </div>
      </div>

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
        <Button
          ref={adjustButton}
          type="button"
          variant="outline"
          disabled={accepting}
          onClick={() => setPhase({ name: 'editing', state })}
        >
          {t('adjustCorners')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="lg" disabled={accepting} onClick={() => void accept(state)}>
            {accepting ? t('accepting') : t('accept')}
          </Button>
          {retake ? (
            <Button
              type="button"
              size="lg"
              variant="outline"
              disabled={accepting}
              onClick={() => onRetake(issueCodes(state))}
            >
              {t('retakePhoto')}
            </Button>
          ) : null}
        </div>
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

/** Before and after, turned as the artist chose, as large as fits; never cropped. */
function Stage({
  frame,
  state,
  corners,
  turns,
  alt,
}: {
  frame: PreparedImage;
  state: DigitizationState;
  corners: Quad;
  turns: number;
  alt: string;
}) {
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
        <BeforeAfter
          frame={{ url: frame.url, width: frame.file.width, height: frame.file.height }}
          corners={corners}
          after={state.imageUrl}
          alt={alt}
          layout={layout}
        />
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
    <div className="grid gap-2" data-slot="digitize-verdict" aria-live="polite">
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
