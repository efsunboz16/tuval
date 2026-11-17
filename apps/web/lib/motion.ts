import { DURATION, EASING, SPRING } from '@tuval/tokens';
import { useSyncExternalStore } from 'react';

/**
 * Motion presets and reduced-motion helpers (DESIGN.md §7). Durations here are in
 * seconds, the unit GSAP, Motion and Lenis take; CSS uses the --duration-* variables.
 * The hooks are for client components only.
 */
export const MOTION = {
  duration: {
    quick: DURATION.quick / 1000,
    base: DURATION.base / 1000,
    slow: DURATION.slow / 1000,
  },
  /** Cubic-bezier control points, as Motion's `ease` takes them. */
  ease: EASING,
  /** Spring for an artwork settling on the wall (Motion `type: 'spring'`). */
  spring: SPRING,
} as const;

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
/** A mouse or trackpad: where Lenis may run (DESIGN.md §7.2-6, "desktop only"). */
export const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';
/** The desktop header and Lenis start at 1024px (Tailwind `lg`). */
export const DESKTOP_QUERY = '(min-width: 1024px)';

/**
 * Live result of a media query. `serverValue` is what the server render and the
 * first client render assume, so hydration matches; the real value follows at once.
 */
export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}

/**
 * True when the visitor asked for less motion. Defaults to true before hydration, so
 * nothing starts animating until we know it is welcome.
 */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery(REDUCED_MOTION_QUERY, true);
}

/** One-off check outside React (e.g. inside a GSAP setup function). */
export function prefersReducedMotion(): boolean {
  return typeof window === 'undefined' || window.matchMedia(REDUCED_MOTION_QUERY).matches;
}
