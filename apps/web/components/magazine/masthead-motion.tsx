'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useRef, type ReactNode } from 'react';

gsap.registerPlugin(useGSAP, ScrollTrigger);

/** The covers rise this much faster than the page (DESIGN.md §7.2-7). */
const FASTER = 0.3;
/**
 * Where the covers ride over the masthead; elsewhere (phones, reduced motion) they sit
 * still under it. Matches the CSS that overlaps them (magazine-masthead.tsx).
 */
const MOTION_QUERY = '(min-width: 768px) and (prefers-reduced-motion: no-preference)';

/**
 * The magazine's cover layer (DESIGN.md §7.2-7), the site's only parallax: over the first
 * screen of scrolling the covers rise ~30 % faster than the poster title, so they climb
 * over it. Scrubbed to the scroll, nothing plays by itself. GSAP lives in this leaf only.
 */
export function MastheadMotion({ children }: { children: ReactNode }) {
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const media = gsap.matchMedia();
      media.add(MOTION_QUERY, () => {
        const covers = scope.current;
        if (!covers) return;
        covers.dataset.motion = 'on';
        gsap.to(covers, {
          y: () => -window.innerHeight * FASTER,
          ease: 'none',
          scrollTrigger: {
            start: 0,
            end: () => window.innerHeight,
            scrub: true,
            invalidateOnRefresh: true,
          },
        });
        return () => {
          delete covers.dataset.motion;
        };
      });
      return () => media.revert();
    },
    { scope },
  );

  return (
    <div ref={scope} data-slot="masthead-covers" className="relative z-10">
      {children}
    </div>
  );
}
