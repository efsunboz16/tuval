'use client';

import {
  cssMatrix3d,
  defaultQuad,
  homography,
  isConvex,
  type CompareLayout,
  type Quad,
} from '@tuval/shared';
import { useTranslations } from 'next-intl';
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

/** Arrow keys move the line by a tenth. */
const STEP = 10;

/**
 * Before and after (ROADMAP 12.3; the app's `BeforeAfter`, 9.4): on the left of the line
 * the photo with only the corners and perspective fixed, on the right the server's result.
 * The "before" is the photo itself under a CSS perspective transform from the run's
 * corners, so nothing is drawn or sent for it. Drag anywhere (mouse or touch) or use the
 * line's arrow keys. The line does not move on its own: reduced motion needs nothing here.
 */
export function BeforeAfter({
  frame,
  corners,
  after,
  alt,
  layout,
}: {
  /** The photo that went to the server, in its own pixels. */
  frame: { url: string; width: number; height: number };
  /** The run's corners in the photo's pixels. */
  corners: Quad;
  after: string;
  alt: string;
  layout: CompareLayout;
}) {
  const t = useTranslations('webUpload.digitize');
  const box = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(50);

  const warp = isConvex(corners)
    ? homography(corners, defaultQuad(layout.image.width, layout.image.height))
    : null;

  function follow(event: PointerEvent<HTMLDivElement>) {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const share = (event.clientX - rect.left) / rect.width;
    setPercent(Math.round(Math.min(1, Math.max(0, share)) * 100));
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const next = (() => {
      switch (event.key) {
        case 'ArrowLeft':
        case 'ArrowDown':
          return percent - STEP;
        case 'ArrowRight':
        case 'ArrowUp':
          return percent + STEP;
        case 'Home':
          return 0;
        case 'End':
          return 100;
        default:
          return null;
      }
    })();
    if (next === null) return;
    event.preventDefault();
    setPercent(Math.min(100, Math.max(0, next)));
  }

  return (
    <div
      ref={box}
      data-slot="before-after"
      className="relative cursor-ew-resize touch-pan-y overflow-hidden select-none"
      style={{ width: layout.width, height: layout.height }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        follow(event);
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) follow(event);
      }}
    >
      <Turned layout={layout}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived private link */}
        <img
          data-slot="digitize-after"
          src={after}
          alt={alt}
          draggable={false}
          className="absolute inset-0 size-full max-w-none"
        />
      </Turned>

      {warp ? (
        <div
          data-slot="digitize-before"
          className="absolute inset-0"
          style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }}
          aria-hidden
        >
          <Turned layout={layout}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the page's own photo */}
            <img
              src={frame.url}
              alt=""
              draggable={false}
              className="absolute top-0 left-0 max-w-none origin-top-left"
              style={{ width: frame.width, height: frame.height, transform: cssMatrix3d(warp) }}
            />
          </Turned>
        </div>
      ) : null}

      <div
        role="slider"
        tabIndex={0}
        aria-label={t('compare')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={t('compareValue', { percent })}
        onKeyDown={onKey}
        className="absolute top-0 grid h-full w-9 -translate-x-1/2 place-items-center outline-none focus-visible:[&>span:last-child]:focus-ring"
        style={{ left: `${percent}%` }}
      >
        <span
          aria-hidden
          className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-kadmiyum"
        />
        <span
          aria-hidden
          className="relative grid size-9 place-items-center rounded-full border-2 border-payne bg-kadmiyum text-payne type-label-info"
        >
          ‹ ›
        </span>
      </div>

      <span
        aria-hidden
        className="pointer-events-none absolute top-2 left-2 rounded-control bg-gece/85 px-2 py-0.5 text-krom-gece type-label-info"
      >
        {t('before')}
      </span>
      <span
        aria-hidden
        className="pointer-events-none absolute top-2 right-2 rounded-control bg-gece/85 px-2 py-0.5 text-krom-gece type-label-info"
      >
        {t('after')}
      </span>
    </div>
  );
}

/** The result's place in the box, turned as the artist chose; both pictures share it. */
function Turned({ layout, children }: { layout: CompareLayout; children: ReactNode }) {
  return (
    <div
      data-slot="digitize-turned"
      className="absolute overflow-hidden motion-safe:transition-transform"
      style={{
        left: layout.image.left,
        top: layout.image.top,
        width: layout.image.width,
        height: layout.image.height,
        transform: `rotate(${layout.degrees}deg)`,
      }}
    >
      {children}
    </div>
  );
}
