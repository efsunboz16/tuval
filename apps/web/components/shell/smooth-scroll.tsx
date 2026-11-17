'use client';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { useEffect } from 'react';

import {
  DESKTOP_QUERY,
  FINE_POINTER_QUERY,
  MOTION,
  useMediaQuery,
  usePrefersReducedMotion,
} from '@/lib/motion';

/**
 * Lenis smooth scrolling for the pages that allow it (DESIGN.md §7.2-6: home,
 * magazine, competitions; desktop only). A page opts in by rendering this; Lenis
 * stops when the visitor leaves the page. Never on touch screens, below 1024px or
 * with reduced motion. Panels and forms do not render it.
 */
export function SmoothScroll() {
  const reducedMotion = usePrefersReducedMotion();
  const finePointer = useMediaQuery(FINE_POINTER_QUERY);
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const enabled = !reducedMotion && finePointer && desktop;

  useEffect(() => {
    if (!enabled) return;
    const lenis = new Lenis({
      autoRaf: true,
      // About a second of glide: long enough to feel smooth, short enough to stay direct.
      duration: MOTION.duration.slow * 2.5,
      // In-page anchors scroll smoothly too, instead of jumping under Lenis.
      anchors: true,
      stopInertiaOnNavigate: true,
    });
    // Pinned and scrubbed sections (LineHang) follow the smoothed position.
    gsap.registerPlugin(ScrollTrigger);
    lenis.on('scroll', () => ScrollTrigger.update());
    return () => lenis.destroy();
  }, [enabled]);

  return null;
}
