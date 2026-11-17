import { ViewTransition, type ReactNode } from 'react';

/** View-transition name of an artwork's image, the same on every page that shows it. */
export function artworkTransitionName(artworkId: string): string {
  return `artwork-${artworkId}`;
}

/**
 * An element that keeps its identity across a navigation (DESIGN.md §7.2-2): a
 * thumbnail grows into the detail page's image. Wrap both ends with the same
 * `name`. It only morphs; it does not crossfade on unrelated transitions. Browsers
 * without View Transitions, and reduced motion, simply swap the page.
 */
export function SharedElement({ name, children }: { name: string; children: ReactNode }) {
  return (
    <ViewTransition name={name} share="morph" default="none">
      {children}
    </ViewTransition>
  );
}
