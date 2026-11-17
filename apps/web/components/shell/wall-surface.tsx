import type { Wall } from '@tuval/shared';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

/**
 * Marks a page as a room with the given wall colour (DESIGN.md §1, §2.3). The whole
 * document, header included, takes the wall's colours; moving between pages with
 * different walls fades the ground over `slow` (§7.2-3). Render it once per page,
 * around the page content. Paper pages (lists, panel, forms) do not use it.
 */
export function WallSurface({ wall, className, ...props }: ComponentProps<'div'> & { wall: Wall }) {
  return <div data-page-wall={wall} className={cn('contents', className)} {...props} />;
}
