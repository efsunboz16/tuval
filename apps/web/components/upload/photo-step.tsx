'use client';

import { CameraIcon, ImageIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState, useSyncExternalStore, type DragEvent } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';
import { isMobileBrowser } from '@/lib/device';
import { prepareFrame, type PreparedImage } from '@/lib/event-photo';
import { cn } from '@/lib/utils';

/**
 * The photo of the work (ROADMAP 12.1): chosen from the device, dropped on the page, or,
 * on a phone, taken with its camera through the browser. It is drawn upright and encoded
 * again as JPEG before anything is sent (`prepareFrame`: no EXIF, no location).
 */
/** The device does not turn into another one while the page is open. */
const unchanging = () => () => undefined;

export function PhotoStep({ onReady }: { onReady: (frame: PreparedImage) => void }) {
  const t = useTranslations('webUpload.photo');
  const files = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  // Known only in the browser (false on the server); the camera button is for phones.
  const phone = useSyncExternalStore(unchanging, isMobileBrowser, () => false);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'unreadable' | 'notImage' | null>(null);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    // HEIC often comes without a type; the browser decides whether it can draw it.
    if (file.type !== '' && !file.type.startsWith('image/')) {
      setError('notImage');
      return;
    }
    setBusy(true);
    try {
      onReady(await prepareFrame(file));
    } catch {
      // Not an image the browser can draw (PhotoUnreadable), or out of memory doing so.
      setError('unreadable');
      setBusy(false);
    }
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
            <Button type="button" size="lg" disabled={busy} onClick={() => open(camera.current)}>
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
