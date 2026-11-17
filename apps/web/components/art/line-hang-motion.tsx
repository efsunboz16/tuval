'use client';

import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useRef, type ReactNode } from 'react';

gsap.registerPlugin(useGSAP, ScrollTrigger);

/** Largest turn of a work at the edge of the rotunda (DESIGN.md §5.2). */
const MAX_TURN_DEG = 18;
/** Below this width, and with reduced motion, the line stays a flat native scroller. */
const MOTION_QUERY = '(min-width: 768px) and (prefers-reduced-motion: no-preference)';

/**
 * Scroll-driven motion for LineHang on platform pages (DESIGN.md §7.2-4). The
 * section is pinned and vertical scrolling slides the line sideways (scrub). In
 * the curved variant each work turns with its distance from the middle of the
 * screen: flat in the centre, up to ±18° at the edges, as on a concave wall.
 * GSAP lives only here, so pages that never pin a line (portfolios) never load
 * it (ARCHITECTURE.md §14).
 */
export function LineHangMotion({ curved, children }: { curved: boolean; children: ReactNode }) {
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const media = gsap.matchMedia();
      media.add(MOTION_QUERY, () => {
        const root = scope.current;
        const track = root?.querySelector<HTMLElement>('[data-slot="line-hang-track"]');
        if (!root || !track) return;
        const items = gsap.utils.toArray<HTMLElement>('[data-slot="line-hang-item"]', track);

        track.dataset.motion = 'on';
        track.scrollLeft = 0;
        const distance = () => Math.max(0, track.scrollWidth - root.clientWidth);

        const bend = () => {
          const middle = window.innerWidth / 2;
          for (const item of items) {
            const box = item.getBoundingClientRect();
            const offset = (box.left + box.width / 2 - middle) / middle;
            const clamped = Math.max(-1, Math.min(1, offset));
            // Left of centre faces right, right of centre faces left: a concave wall.
            gsap.set(item, { rotateY: -clamped * MAX_TURN_DEG, transformOrigin: '50% 50%' });
          }
        };

        gsap.to(track, {
          x: () => -distance(),
          ease: 'none',
          scrollTrigger: {
            trigger: root,
            pin: true,
            scrub: true,
            start: 'center center',
            end: () => `+=${distance()}`,
            invalidateOnRefresh: true,
            ...(curved ? { onUpdate: bend, onRefresh: bend } : {}),
          },
        });
        if (curved) bend();

        return () => {
          delete track.dataset.motion;
          gsap.set(items, { clearProps: 'transform' });
        };
      });
      return () => media.revert();
    },
    { scope },
  );

  return (
    // Clipped: while pinned, the line runs past the screen edge as one moving strip.
    <div ref={scope} data-slot="line-hang-motion" className="overflow-x-clip">
      {children}
    </div>
  );
}
