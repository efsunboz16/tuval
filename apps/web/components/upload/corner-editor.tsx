'use client';

import {
  arrowStep,
  fitInto,
  isConvex,
  mapQuad,
  moveCorner,
  type Point,
  type Quad,
} from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';

import { FormMessage } from '@/components/auth/fields';
import { Button } from '@/components/ui/button';

const CORNERS = ['tl', 'tr', 'br', 'bl'] as const;
/** The handles straddle the photo's edge; this much room keeps them on the page. */
const ROOM = 24;

/**
 * The four corners on the photo (ROADMAP 12.3; the app's corner editor, 9.4): each handle is
 * dragged with the mouse or a finger, or moved with the arrow keys once it has the focus
 * (Shift for larger steps). "Uygula" hands the corners back for a new run on the server.
 * The photo is shown whole, never cropped; the corners stay inside it.
 */
export function CornerEditor({
  frame,
  start,
  found,
  onApply,
  onCancel,
}: {
  frame: { url: string; width: number; height: number };
  /** Where the handles start: the corners of the run on show. */
  start: Quad;
  /** The server's own corners, for "Sıfırla". */
  found: Quad;
  onApply: (quad: Quad) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('webUpload.digitize.corners');
  const hintId = useId();
  const box = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const grab = useRef<{ pointer: number; offset: Point } | null>(null);
  const firstHandle = useRef<HTMLButtonElement>(null);
  const [space, setSpace] = useState<{ width: number; height: number } | null>(null);
  const [quad, setQuad] = useState<Quad>(start);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () =>
      setSpace({
        width: Math.max(1, element.clientWidth - 2 * ROOM),
        height: Math.min(Math.round(window.innerHeight * 0.6), 720),
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fit = space ? fitInto(frame, space) : null;
  const placed = fit !== null;

  // Opened from the review: the first corner takes the focus, ready for the arrow keys.
  useEffect(() => {
    if (placed) firstHandle.current?.focus();
  }, [placed]);
  const valid = isConvex(quad);
  const onScreen = fit ? mapQuad(quad, { x: 0, y: 0, scale: fit.scale }, true) : null;

  /** The pointer's place on the photo, in the photo's pixels. */
  function photoPoint(event: PointerEvent, offset: Point): Point | null {
    const rect = picture.current?.getBoundingClientRect();
    if (!rect || !fit) return null;
    return {
      x: (event.clientX - offset.x - rect.left) / fit.scale,
      y: (event.clientY - offset.y - rect.top) / fit.scale,
    };
  }

  function down(index: number, event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !onScreen) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    const rect = picture.current?.getBoundingClientRect();
    if (!rect) return;
    const corner = onScreen[index]!;
    // Where on the handle it was taken: the corner does not jump under the finger.
    grab.current = {
      pointer: event.pointerId,
      offset: { x: event.clientX - rect.left - corner.x, y: event.clientY - rect.top - corner.y },
    };
  }

  function move(index: number, event: PointerEvent<HTMLButtonElement>) {
    const taken = grab.current;
    if (!taken || taken.pointer !== event.pointerId) return;
    const to = photoPoint(event, taken.offset);
    if (to) setQuad((current) => moveCorner(current, index, to, frame));
  }

  return (
    <div className="grid gap-4" data-slot="corner-editor">
      <p id={hintId} className="text-muted-foreground type-label-info">
        {t('hint')}
      </p>

      <div ref={box} className="flex min-w-0 justify-center bg-muted" style={{ padding: ROOM }}>
        {fit && onScreen ? (
          <div
            ref={picture}
            className="relative select-none"
            style={{ width: fit.width, height: fit.height }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- the page's own photo */}
            <img
              src={frame.url}
              alt={t('photoAlt')}
              draggable={false}
              className="absolute inset-0 size-full max-w-none"
            />
            <svg
              aria-hidden
              data-slot="corner-outline"
              className="pointer-events-none absolute inset-0 size-full overflow-visible"
            >
              {/* Outside the corners dims a little: what stays out of the work. */}
              <path
                fillRule="evenodd"
                fill="rgb(15 34 51 / 0.45)"
                d={`M0 0H${fit.width}V${fit.height}H0Z M${onScreen.map((p) => `${p.x} ${p.y}`).join(' L')}Z`}
              />
              <polygon
                points={onScreen.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                stroke={valid ? 'var(--color-kadmiyum)' : 'var(--color-alizarin)'}
                strokeWidth={2}
                strokeLinejoin="round"
              />
            </svg>
            {CORNERS.map((corner, index) => {
              const at = onScreen[index]!;
              return (
                <button
                  key={corner}
                  ref={index === 0 ? firstHandle : undefined}
                  type="button"
                  data-slot="corner-handle"
                  data-corner={corner}
                  aria-label={t(`names.${corner}`)}
                  aria-describedby={hintId}
                  className="absolute grid size-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full outline-none focus-visible:focus-ring active:cursor-grabbing"
                  style={{ left: at.x, top: at.y }}
                  onPointerDown={(event) => down(index, event)}
                  onPointerMove={(event) => move(index, event)}
                  onPointerUp={() => (grab.current = null)}
                  onPointerCancel={() => (grab.current = null)}
                  onKeyDown={(event) => {
                    const step = arrowStep(event.key, event.shiftKey, fit.scale);
                    if (!step) return;
                    event.preventDefault();
                    setQuad((current) => {
                      const p = current[index]!;
                      return moveCorner(
                        current,
                        index,
                        { x: p.x + step.dx, y: p.y + step.dy },
                        frame,
                      );
                    });
                  }}
                >
                  <span
                    aria-hidden
                    className="size-[22px] rounded-full border-2 border-payne bg-kadmiyum"
                  />
                </button>
              );
            })}
          </div>
        ) : (
          <div className="aspect-[4/3] w-full" />
        )}
      </div>

      {valid ? null : <FormMessage tone="error">{t('invalid')}</FormMessage>}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={!valid} onClick={() => onApply(quad)}>
          {t('apply')}
        </Button>
        <Button type="button" variant="outline" onClick={() => setQuad(found)}>
          {t('reset')}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}
