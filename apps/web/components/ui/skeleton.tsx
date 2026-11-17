import type * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Loading placeholder: a still gesso block, no pulse and no spinner (DESIGN.md §6).
 * With `ratio` (width / height) it stands in for an artwork: square corners, the
 * artwork's own proportions, so nothing shifts when the image arrives.
 */
function Skeleton({
  className,
  ratio,
  style,
  ...props
}: React.ComponentProps<'div'> & { ratio?: number }) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('bg-muted', ratio === undefined ? 'rounded-control' : 'w-full', className)}
      style={ratio === undefined ? style : { aspectRatio: ratio, ...style }}
      {...props}
    />
  );
}

export { Skeleton };
