import { isHexColor, type Wall } from '@tuval/shared';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

type WallSurfaceProps = ComponentProps<'div'> &
  (
    | { wall: Wall; tint?: never }
    /**
     * A ground taken from the work itself (DESIGN.md §2.4, `wallTint`): light, low chroma,
     * so payne text and the gesso wall's muted grey keep their AA contrast on it.
     */
    | { tint: string; wall?: never }
  );

/**
 * Marks a page as a room with the given wall colour (DESIGN.md §1, §2.3). The whole
 * document, header included, takes the wall's colours; moving between pages with
 * different walls fades the ground over `slow` (§7.2-3). Render it once per page,
 * around the page content. Paper pages (lists, panel, forms) do not use it.
 */
export function WallSurface({ wall, tint, className, ...props }: WallSurfaceProps) {
  if (tint !== undefined) {
    // Only a plain hex reaches the style element: the value comes from our pipeline,
    // but it is written into CSS, so nothing else is let through.
    const ground = isHexColor(tint) ? tint : 'var(--color-wall-gesso)';
    return (
      <>
        <style>{`:root:has([data-page-wall='tint']){--wall:${ground};--wall-text:var(--color-payne);--wall-muted:var(--color-wall-gesso-muted)}`}</style>
        <div data-page-wall="tint" className={cn('contents', className)} {...props} />
      </>
    );
  }
  return <div data-page-wall={wall} className={cn('contents', className)} {...props} />;
}
