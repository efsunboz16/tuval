'use client';

import { toView, type DigitizeIssueCode, type Upright } from '@tuval/shared';
import { XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { takePicture } from '@/lib/camera/capture';
import { useLevel } from '@/lib/camera/use-level';
import { useLiveCamera, type LiveQuad } from '@/lib/camera/use-live-camera';
import { cn } from '@/lib/utils';

/** A quad older than this at the shot is not the photo's: no suggestion goes with it. */
const SUGGESTION_MAX_AGE_MS = 800;
/** "off" when the person switched the automatic shot off; on by default (the app's key). */
const AUTO_KEY = 'tuval_camera_auto';

export interface CameraShot {
  file: File;
  /** The work's corners at the shot (upright, normalized), for the server's suggestion. */
  upright: Upright | null;
}

// The automatic shot's setting, kept in the browser like the app keeps it on the phone.
const autoListeners = new Set<() => void>();
const readAuto = () => {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'off';
  } catch {
    return true;
  }
};
const subscribeAuto = (listener: () => void) => {
  autoListeners.add(listener);
  return () => autoListeners.delete(listener);
};
function writeAuto(on: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, on ? 'on' : 'off');
  } catch {
    // Private mode: on for this visit only.
  }
  for (const listener of autoListeners) listener();
}

/**
 * The guided camera in the browser (ROADMAP 12.2; the app's camera, DIGITIZATION.md §3) on
 * the night ground: the whole picture (`contain`: what is outside it is outside the photo),
 * the work's corners as a kadmiyum outline, the live checks, the framing hints, the
 * flatness indicator, and the automatic shot when everything has held for a moment
 * (switchable). The shutter always works. Without a camera the phone's own camera app
 * takes over (`onFallback`).
 */
export function LiveCamera({
  open,
  onOpenChange,
  onShot,
  onFallback,
  retake = null,
}: {
  /** Taken again from the review (ROADMAP 12.3): what the server noticed last time. */
  retake?: readonly DigitizeIssueCode[] | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onShot: (shot: CameraShot) => void;
  onFallback: () => void;
}) {
  const t = useTranslations('liveCamera');
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-gece" />
        <DialogPrimitive.Content
          data-slot="live-camera"
          className="dark fixed inset-0 z-50 bg-gece text-foreground outline-none"
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title className="sr-only">{t('title')}</DialogPrimitive.Title>
          {/* Mounted while open: opening starts the camera, closing stops it. */}
          <CameraView onShot={onShot} onFallback={onFallback} retake={retake} />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function CameraView({
  onShot,
  onFallback,
  retake,
}: {
  onShot: (shot: CameraShot) => void;
  onFallback: () => void;
  retake: readonly DigitizeIssueCode[] | null;
}) {
  const t = useTranslations('liveCamera');
  const autoId = useId();
  const stage = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<{ width: number; height: number } | null>(null);
  const auto = useSyncExternalStore(subscribeAuto, readAuto, () => true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const busyRef = useRef(false);
  const video = useRef<HTMLVideoElement | null>(null);
  const latest = useRef<{ stream: MediaStream | null; quad: LiveQuad | null }>({
    stream: null,
    quad: null,
  });

  /** The shutter; the automatic shot passes the quad it was decided on. */
  const capture = useCallback(
    async (decidedOn?: LiveQuad) => {
      const element = video.current;
      const { stream } = latest.current;
      const quad = decidedOn ?? latest.current.quad;
      if (busyRef.current || !element || !stream) return;
      busyRef.current = true;
      setBusy(true);
      setFailed(false);
      // The corners as the shutter went, if they are fresh.
      const seen = quad && Date.now() - quad.at < SUGGESTION_MAX_AGE_MS ? quad : null;
      try {
        const file = await takePicture(element, stream);
        onShot({ file, upright: seen ? { points: seen.points, aspect: seen.aspect } : null });
      } catch {
        setFailed(true);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [onShot],
  );

  const camera = useLiveCamera({
    video,
    active: true,
    auto,
    onSteady: (quad) => void capture(quad),
  });
  const level = useLevel(camera.stream !== null);

  // The shutter reads the latest stream and corners without being made anew for each.
  useEffect(() => {
    latest.current = { stream: camera.stream, quad: camera.quad };
  }, [camera.stream, camera.quad]);

  // The element shows the stream as soon as both are there.
  const { stream } = camera;
  const attach = useCallback(
    (element: HTMLVideoElement | null) => {
      video.current = element;
      if (!element || !stream || element.srcObject === stream) return;
      element.srcObject = stream;
      void element.play().catch(() => undefined);
    },
    [stream],
  );

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const measure = () => setView({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  if (camera.problem) {
    return (
      <div className="grid h-full content-center justify-items-center gap-4 p-6 text-center">
        <p role="alert" className="max-w-sm type-body">
          {t(`problem.${camera.problem}`)}
        </p>
        <Button size="lg" onClick={onFallback}>
          {t('fallback')}
        </Button>
        <DialogPrimitive.Close asChild>
          <Button variant="ghost">{t('close')}</Button>
        </DialogPrimitive.Close>
      </div>
    );
  }

  const { quad, steady, shootable, issues, framing } = camera;
  const arming = auto && shootable && !busy;
  const levelOk = level?.ok ?? true;
  const allGood = shootable && levelOk && framing.length === 0;
  const points = quad && view ? toView(quad, view.width, view.height, 0) : null;
  const started = camera.stream !== null;

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={stage} className="absolute inset-0">
        <video
          ref={attach}
          data-slot="live-camera-video"
          className="h-full w-full object-contain"
          playsInline
          muted
          autoPlay
        />
        {points ? (
          <svg
            data-slot="live-camera-quad"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <polygon
              points={[0, 1, 2, 3].map((i) => `${points[2 * i]},${points[2 * i + 1]}`).join(' ')}
              fill="none"
              stroke="var(--color-kadmiyum)"
              // The outline thickens as the automatic shot comes near.
              strokeWidth={2 + 2 * (arming ? steady : 0)}
              strokeLinejoin="round"
            />
            {[0, 1, 2, 3].map((i) => (
              <circle
                key={i}
                cx={points[2 * i]}
                cy={points[2 * i + 1]}
                r={6}
                fill="var(--color-kadmiyum)"
              />
            ))}
          </svg>
        ) : null}
      </div>

      <div className="absolute inset-x-0 top-0 grid gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-start justify-between gap-3">
          {/* Without a motion sensor (a computer) there is no indicator. */}
          <p
            data-slot="live-camera-level"
            className={cn(
              'rounded-control bg-gece/70 px-3 py-2 type-label-info',
              !level && 'invisible',
              level && !level.ok && 'text-kadmiyum',
            )}
            aria-live="polite"
          >
            {level
              ? level.ok
                ? t(`level.ok.${level.mode}`)
                : t(`level.tilted.${level.mode}`, { degrees: level.degrees })
              : null}
          </p>
          <DialogPrimitive.Close asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 rounded-full bg-gece/70"
              aria-label={t('close')}
            >
              <XIcon aria-hidden />
            </Button>
          </DialogPrimitive.Close>
        </div>
        {retake && retake.length > 0 ? <RetakeBanner issues={retake} /> : null}
      </div>

      <div className="absolute inset-x-0 bottom-0 grid justify-items-center gap-2 p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <ul className="grid justify-items-center gap-1" aria-live="polite">
          {!started ? (
            <li className="rounded-control bg-gece/70 px-3 py-1.5 type-label-info">
              {t('starting')}
            </li>
          ) : null}
          {issues.map((code) => (
            <li key={code} className="rounded-control bg-gece/70 px-3 py-1.5 type-label-info">
              {t(`checks.${code}`)}
            </li>
          ))}
          {started && !quad ? (
            <li className="rounded-control bg-gece/70 px-3 py-1.5 type-label-info">
              {t('framing.NONE')}
            </li>
          ) : null}
          {framing.map((code) => (
            <li key={code} className="rounded-control bg-gece/70 px-3 py-1.5 type-label-info">
              {t(`framing.${code}`)}
            </li>
          ))}
        </ul>
        {arming || allGood ? (
          <p role="status" className="type-label text-krom-gece">
            {arming ? t('holdStill') : t('ready')}
          </p>
        ) : null}
        {failed ? (
          <p role="alert" className="type-label-info">
            {t('failed')}
          </p>
        ) : null}

        <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3">
          <span />
          <button
            type="button"
            data-slot="live-camera-shutter"
            aria-label={t('capture')}
            disabled={!started || busy}
            onClick={() => void capture()}
            className="grid size-[76px] place-items-center rounded-full border-4 border-foreground outline-none focus-visible:focus-ring disabled:opacity-50"
          >
            <span
              className={cn(
                'size-[60px] rounded-full bg-foreground',
                busy && 'animate-pulse motion-reduce:animate-none',
              )}
            />
          </button>
          <div className="flex items-center justify-center gap-2">
            <Switch id={autoId} checked={auto} onCheckedChange={writeAuto} />
            <label htmlFor={autoId} className="type-label-info">
              {t('auto')}
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The server's reasons from the last photo, over the picture (the app's `RetakeBanner`). */
function RetakeBanner({ issues }: { issues: readonly DigitizeIssueCode[] }) {
  const t = useTranslations('webUpload');
  return (
    <section
      data-slot="live-camera-retake"
      aria-label={t('retake.title')}
      className="grid gap-1 rounded-control bg-gece/70 px-3 py-2 type-label-info"
    >
      <p className="type-label">{t('retake.title')}</p>
      {issues.map((code) => (
        <p key={code}>{t(`digitize.issues.${code}`)}</p>
      ))}
    </section>
  );
}
