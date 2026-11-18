'use client';

import { useLayoutEffect, useRef } from 'react';

import { REDUCED_MOTION_QUERY } from '@/lib/motion';

/** Set once the hanging has played in this tab (DESIGN.md §7.2-1: once per session). */
const SEEN_KEY = 'tuval:hang';
/** `<html data-hang="play">` lets the wall's CSS animation run (globals.css). */
const ATTRIBUTE = 'hang';

/**
 * Decides before the first paint whether the wall hangs itself: only the first time the
 * home page is seen in this tab, and never with reduced motion. Runs as an inline script
 * on a full page load, so the works never show and then jump.
 */
const decideScript = `try{var r=document.documentElement;if(!sessionStorage.getItem('${SEEN_KEY}')&&!matchMedia('${REDUCED_MOTION_QUERY}').matches){r.dataset.${ATTRIBUTE}='play'}sessionStorage.setItem('${SEEN_KEY}','1')}catch(e){}`;

/** Leaving the page ends the moment; a pending end is cancelled if the page comes straight back. */
let pendingEnd: number | undefined;

/**
 * The one orchestrated moment (DESIGN.md §7.2-1): on the first visit of a session the
 * works of today's wall hang themselves, left to right. The animation itself is CSS on
 * `[data-hang-wall]`; this only switches it on. A full load decides in the inline script;
 * arriving by a link decides here, in a layout effect, which also runs before paint.
 * The state is on the element for tests: `play` or `rest`.
 */
export function HangMoment() {
  const marker = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    window.clearTimeout(pendingEnd);
    const root = document.documentElement;
    if (root.dataset[ATTRIBUTE] !== 'play') {
      try {
        if (!sessionStorage.getItem(SEEN_KEY) && !window.matchMedia(REDUCED_MOTION_QUERY).matches) {
          root.dataset[ATTRIBUTE] = 'play';
        }
        sessionStorage.setItem(SEEN_KEY, '1');
      } catch {
        // Storage blocked: no moment rather than one on every visit.
      }
    }
    if (marker.current) marker.current.dataset.state = root.dataset[ATTRIBUTE] ?? 'rest';
    return () => {
      // Deferred, so a remount in the same tick (React's development double run) keeps it.
      pendingEnd = window.setTimeout(() => delete root.dataset[ATTRIBUTE], 0);
    };
  }, []);

  return (
    <>
      <script
        // React does not run scripts it renders in the browser; the type keeps it from warning.
        type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: decideScript }}
      />
      <span ref={marker} hidden data-slot="hang-moment" data-state="pending" />
    </>
  );
}
