'use client';

import type { ArtworkImageData } from '@tuval/shared';
import { MinusIcon, PlusIcon, ScanIcon, XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Dialog as DialogPrimitive } from 'radix-ui';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';

import { Button } from '@/components/ui/button';

interface LightboxProps {
  image: ArtworkImageData;
  /** Same alt text as the artwork on the page. */
  alt: string;
  /** Artwork title; with the artist it titles the dialog ("Sabah Kuşları, Elif Aydın"). */
  title: string;
  artist: string;
  /** The artwork as shown on the page; it becomes the button that opens the lightbox. */
  children: ReactNode;
}

const MAX_SCALE = 6;
const STEP = 1.5;
const DOUBLE_TAP_MS = 300;

interface View {
  scale: number;
  x: number;
  y: number;
}
const FIT: View = { scale: 1, x: 0, y: 0 };

/**
 * Full-screen view of an artwork (DESIGN.md §6): wheel or pinch to zoom, drag to
 * move, double click or double tap to zoom in and back, keyboard `+ − 0` and
 * arrows, Esc closes. Built on the Radix dialog, which traps focus and gives it
 * back to the artwork on close. The night ground keeps the colours honest.
 */
export function Lightbox({ image, alt, title, artist, children }: LightboxProps) {
  const t = useTranslations('art.lightbox');
  const hintId = useId();
  const stageRef = useRef<HTMLDivElement>(null);

  return (
    <DialogPrimitive.Root>
      <DialogPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={t('open', { title })}
          className="block w-full cursor-zoom-in"
        >
          {children}
        </button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-gece duration-(--duration-base) ease-standard data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Content
          data-slot="lightbox"
          aria-describedby={hintId}
          // Keyboard zoom works at once: focus starts on the picture, not the first button.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            stageRef.current?.focus();
          }}
          // The night theme for everything inside: titanyum text, light focus halo.
          className="dark fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)] bg-gece text-foreground outline-none duration-(--duration-base) ease-standard data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        >
          <ZoomStage
            image={image}
            alt={alt}
            title={`${title}, ${artist}`}
            hintId={hintId}
            stageRef={stageRef}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function ZoomStage({
  image,
  alt,
  title,
  hintId,
  stageRef,
}: {
  image: ArtworkImageData;
  alt: string;
  title: string;
  hintId: string;
  stageRef: RefObject<HTMLDivElement | null>;
}) {
  const t = useTranslations('art.lightbox');
  const [view, setView] = useState<View>(FIT);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  // Event listeners read the latest view without being re-attached on every change.
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef(0);

  // The picture at scale 1: as large as fits, with a margin, never cropped.
  const margin = 32;
  const room = {
    width: Math.max(0, stage.width - margin * 2),
    height: Math.max(0, stage.height - margin * 2),
  };
  const fitHeight = Math.min(room.height, room.width / image.aspectRatio);
  const base = { width: fitHeight * image.aspectRatio, height: fitHeight };

  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setStage({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [stageRef]);

  /** Keeps the picture from being dragged off screen; centred when it is smaller than the stage. */
  const clamp = useCallback(
    (next: View): View => {
      const scale = Math.min(MAX_SCALE, Math.max(1, next.scale));
      const maxX = Math.max(0, (base.width * scale - stage.width) / 2);
      const maxY = Math.max(0, (base.height * scale - stage.height) / 2);
      return {
        scale,
        x: Math.min(maxX, Math.max(-maxX, next.x)),
        y: Math.min(maxY, Math.max(-maxY, next.y)),
      };
    },
    [base.width, base.height, stage.width, stage.height],
  );

  /** Zoom to `scale`, keeping the point (px, py from the stage centre) where it is. */
  const zoomAt = useCallback(
    (scale: number, px = 0, py = 0) => {
      setView((current) => {
        const next = Math.min(MAX_SCALE, Math.max(1, scale));
        const factor = next / current.scale;
        return clamp({
          scale: next,
          x: px - (px - current.x) * factor,
          y: py - (py - current.y) * factor,
        });
      });
    },
    [clamp],
  );

  const fromCentre = useCallback(
    (clientX: number, clientY: number) => {
      const box = stageRef.current?.getBoundingClientRect();
      if (!box) return { x: 0, y: 0 };
      return { x: clientX - box.left - box.width / 2, y: clientY - box.top - box.height / 2 };
    },
    [stageRef],
  );

  // Wheel needs a non-passive listener to stop the page behind from scrolling.
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const point = fromCentre(event.clientX, event.clientY);
      zoomAt(viewRef.current.scale * Math.exp(-event.deltaY * 0.002), point.x, point.y);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [stageRef, fromCentre, zoomAt]);

  const toggleAt = (clientX: number, clientY: number) => {
    const point = fromCentre(clientX, clientY);
    if (viewRef.current.scale > 1) setView(FIT);
    else zoomAt(2.5, point.x, point.y);
  };

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (event.pointerType === 'touch' && pointers.current.size === 1) {
      const now = event.timeStamp;
      if (now - lastTap.current < DOUBLE_TAP_MS) {
        toggleAt(event.clientX, event.clientY);
        lastTap.current = 0;
      } else {
        lastTap.current = now;
      }
    }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    const current = { x: event.clientX, y: event.clientY };

    if (pointers.current.size === 1) {
      // Drag: move the picture, only once zoomed in.
      setView((v) =>
        v.scale > 1
          ? clamp({ ...v, x: v.x + current.x - previous.x, y: v.y + current.y - previous.y })
          : v,
      );
    } else if (pointers.current.size === 2) {
      // Pinch: scale by the change in finger distance, around the point between them.
      const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(previous.x - other.x, previous.y - other.y);
        const after = Math.hypot(current.x - other.x, current.y - other.y);
        const mid = fromCentre((current.x + other.x) / 2, (current.y + other.y) / 2);
        if (before > 0) zoomAt(viewRef.current.scale * (after / before), mid.x, mid.y);
      }
    }
    pointers.current.set(event.pointerId, current);
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const panStep = Math.max(40, stage.width * 0.1);
    const pan = (dx: number, dy: number) =>
      setView((v) => clamp({ ...v, x: v.x + dx, y: v.y + dy }));
    const actions: Record<string, () => void> = {
      '+': () => zoomAt(viewRef.current.scale * STEP),
      '=': () => zoomAt(viewRef.current.scale * STEP),
      '-': () => zoomAt(viewRef.current.scale / STEP),
      '0': () => setView(FIT),
      // Arrows move the view the way the arrow points: the picture goes the other way.
      ArrowLeft: () => pan(panStep, 0),
      ArrowRight: () => pan(-panStep, 0),
      ArrowUp: () => pan(0, panStep),
      ArrowDown: () => pan(0, -panStep),
    };
    const action = actions[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  }

  const sources = (format: 'avif' | 'webp') =>
    image.variants
      .filter((variant) => variant.format === format)
      .map((variant) => `${variant.url} ${variant.width}w`)
      .join(', ');
  const largest = image.variants.filter((v) => v.format === 'webp').at(-1) ?? image.variants.at(-1);
  // The picture is shown up to MAX_SCALE × its fitted width; ask for the largest file once zoomed.
  const sizes = `${Math.ceil(base.width * (view.scale > 1 ? 2 : 1))}px`;

  return (
    <>
      <header className="flex items-center gap-4 px-4 py-3">
        <DialogPrimitive.Title className="min-w-0 flex-1 truncate type-label">
          {title}
        </DialogPrimitive.Title>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => zoomAt(view.scale / STEP)}
            disabled={view.scale <= 1}
          >
            <MinusIcon />
            <span className="sr-only">{t('zoomOut')}</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => zoomAt(view.scale * STEP)}
            disabled={view.scale >= MAX_SCALE}
          >
            <PlusIcon />
            <span className="sr-only">{t('zoomIn')}</span>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setView(FIT)}
            disabled={view.scale === 1}
          >
            <ScanIcon />
            <span className="sr-only">{t('reset')}</span>
          </Button>
          <DialogPrimitive.Close asChild>
            <Button variant="ghost" size="icon">
              <XIcon />
              <span className="sr-only">{t('close')}</span>
            </Button>
          </DialogPrimitive.Close>
        </div>
      </header>

      <div
        ref={stageRef}
        tabIndex={0}
        role="img"
        aria-label={alt}
        aria-describedby={hintId}
        data-slot="lightbox-stage"
        data-scale={view.scale.toFixed(2)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onDoubleClick={(event) => toggleAt(event.clientX, event.clientY)}
        onKeyDown={onKeyDown}
        className="relative grid touch-none place-items-center overflow-hidden outline-none select-none focus-visible:focus-ring data-[scale='1.00']:cursor-zoom-in [&:not([data-scale='1.00'])]:cursor-grab"
      >
        {base.width > 0 ? (
          <picture>
            <source type="image/avif" srcSet={sources('avif')} sizes={sizes} />
            <source type="image/webp" srcSet={sources('webp')} sizes={sizes} />
            <img
              src={largest?.url}
              alt=""
              draggable={false}
              width={Math.round(base.width)}
              height={Math.round(base.height)}
              className="pointer-events-none max-w-none rounded-art"
              style={{
                width: base.width,
                height: base.height,
                transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
              }}
            />
          </picture>
        ) : null}
      </div>
      <p id={hintId} className="sr-only">
        {t('hint')}
      </p>
    </>
  );
}
