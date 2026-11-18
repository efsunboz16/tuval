'use client';

import type { ReactNode } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface WallWorkProps {
  /** The work's picture: the button that opens the label. */
  children: ReactNode;
  /** The wall label and the way on to the work, shown when opened. */
  label: ReactNode;
}

/**
 * A work on the home wall (DESIGN.md §5.3): tapping or clicking it opens its wall
 * label beside it, the same on a phone and with a mouse; Esc or a tap elsewhere closes
 * it. The label opens with the response motion of §7.2-5; the picture never moves.
 */
export function WallWork({ children, label }: WallWorkProps) {
  return (
    <Popover>
      <PopoverTrigger className="block w-full cursor-pointer rounded-art">
        {children}
      </PopoverTrigger>
      <PopoverContent side="bottom" className="grid gap-4">
        {label}
      </PopoverContent>
    </Popover>
  );
}
