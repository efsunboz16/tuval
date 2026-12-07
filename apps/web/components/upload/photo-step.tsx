'use client';

import { toMatchingPhoto, type DigitizeCorners, type DigitizeIssueCode } from '@tuval/shared';
import { CameraIcon, ImageIcon, RotateCcwIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState, useSyncExternalStore, type DragEvent } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { LiveCamera, type CameraShot } from '@/components/upload/live-camera';
import { Button } from '@/components/ui/button';
import { askForMotion } from '@/lib/camera/use-level';
import { canUseLiveCamera } from '@/lib/camera/use-live-camera';
import { isMobileBrowser } from '@/lib/device';
import { prepareFrame, type PreparedImage } from '@/lib/event-photo';
import { cn } from '@/lib/utils';

/** The device does not turn into another one while the page is open. */
const unchanging = () => () => undefined;

/**
 * The photo of the work (ROADMAP 12.1–12.2): chosen from the device, dropped on the page,
 * or, on a phone, taken with the guided camera (`LiveCamera`; without one, the phone's own
 * camera app). It is drawn upright and encoded again as JPEG before anything is sent
 * (`prepareFrame`: no EXIF, no location). The camera's corners go along as a suggestion,
 * in the prepared frame's pixels. Taken again from the review (12.3), the server's reasons
 * show here and in the camera.
 */
export function PhotoStep({
  retake,
  onReady,
}: {
  retake: DigitizeIssueCode[] | null;
  onReady: (frame: PreparedImage, suggested: DigitizeCorners | null) => void;
}) {
  const t = useTranslations('webUpload.photo');
  const files = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  // Known only in the browser (false on the server); the camera button is for phones.
  const phone = useSyncExternalStore(unchanging, isMobileBrowser, () => false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'unreadable' | 'notImage' | null>(null);
  const [live, setLive] = useState(false);

  async function choose(file: File | undefined, shot?: CameraShot) {
    if (!file) return;
    setError(null);
    // HEIC often comes without a type; the browser decides whether it can draw it.
    if (file.type !== '' && !file.type.startsWith('image/')) {
      setError('notImage');
      return;
    }
    setBusy(true);
    try {
      const frame = await prepareFrame(file);
      const upright = shot?.upright;
      onReady(
        frame,
        upright ? toMatchingPhoto(upright, frame.file.width, frame.file.height) : null,
      );
    } catch {
      // Not an image the browser can draw (PhotoUnreadable), or out of memory doing so.
      setError('unreadable');
      setBusy(false);
    }
  }

  /** The guided camera where the browser has one, the phone's camera app otherwise. */
  async function takePhoto() {
    if (!canUseLiveCamera()) return open(camera.current);
    // iOS lets a page read the motion sensor only when asked from a tap.
    await askForMotion();
    setLive(true);
  }

  const open = (input: HTMLInputElement | null) => {
    if (!input) return;
    input.value = '';
    input.click();
  };

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    void choose(event.dataTransfer.files[0]);
  }

  return (
    <div className="grid gap-5">
      {retake && retake.length > 0 ? <RetakeNote issues={retake} /> : null}
      <div
        data-slot="photo-drop"
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn(
          'grid justify-items-center gap-4 border border-dashed border-cetvel px-5 py-10 text-center transition-colors',
          over && 'border-foreground bg-muted',
        )}
      >
        <ImageIcon aria-hidden className="size-8 text-muted-foreground" />
        <p className="max-w-prose type-body">{phone ? t('leadPhone') : t('lead')}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {phone ? (
            <Button type="button" size="lg" disabled={busy} onClick={() => void takePhoto()}>
              <CameraIcon aria-hidden />
              {t('take')}
            </Button>
          ) : null}
          <Button
            type="button"
            size="lg"
            variant={phone ? 'outline' : 'default'}
            disabled={busy}
            onClick={() => open(files.current)}
          >
            {t('choose')}
          </Button>
        </div>
        {busy ? (
          <p role="status" className="type-label-info text-muted-foreground">
            {t('preparing')}
          </p>
        ) : null}
      </div>

      {/* The buttons above stand for these two; they stay out of the tab order. */}
      <input
        ref={files}
        data-slot="photo-file"
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => void choose(event.target.files?.[0])}
      />
      <input
        ref={camera}
        data-slot="photo-camera"
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => void choose(event.target.files?.[0])}
      />

      <LiveCamera
        retake={retake}
        open={live}
        onOpenChange={setLive}
        onShot={(shot) => {
          setLive(false);
          void choose(shot.file, shot);
        }}
        onFallback={() => {
          setLive(false);
          open(camera.current);
        }}
      />

      {error ? <FormMessage tone="error">{t(`errors.${error}`)}</FormMessage> : null}

      <section aria-labelledby="photo-tips" className="grid gap-2">
        <h3 id="photo-tips" className="type-label">
          {t('tipsTitle')}
        </h3>
        <ul className="grid list-disc gap-1 pl-5 text-muted-foreground type-label-info">
          <li>{t('tips.light')}</li>
          <li>{t('tips.straight')}</li>
          <li>{t('tips.whole')}</li>
        </ul>
      </section>
    </div>
  );
}

/** What the server noticed on the last photo (ROADMAP 12.3; the app's `RetakeNote`). */
export function RetakeNote({ issues }: { issues: readonly DigitizeIssueCode[] }) {
  const t = useTranslations('webUpload');
  return (
    <section
      data-slot="retake-note"
      aria-labelledby="retake-title"
      className="flex gap-3 border border-cetvel px-4 py-3"
    >
      <RotateCcwIcon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="grid gap-1">
        <h3 id="retake-title" className="type-label">
          {t('retake.title')}
        </h3>
        <ul className="grid gap-1 text-muted-foreground type-label-info">
          {issues.map((code) => (
            <li key={code}>{t(`digitize.issues.${code}`)}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
