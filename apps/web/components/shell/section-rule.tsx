'use client';

import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

/**
 * The cetvel line over a section heading on platform pages (DESIGN.md §7.2-8). It draws
 * itself left to right once, the first time the section comes into view; only the line
 * moves. Without scripts, and with reduced motion, it is simply there (globals.css).
 */
export function SectionRule({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const line = ref.current;
    if (!line) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setDrawn(true);
        observer.disconnect();
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    observer.observe(line);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden
      data-slot="section-rule"
      data-drawn={drawn ? '' : undefined}
      className={cn('h-px origin-left bg-cetvel', className)}
    />
  );
}
