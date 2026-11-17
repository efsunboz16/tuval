import { createElement } from 'react';

import { FeaturedBlock } from './featured';
import { GalleryBlock } from './gallery';
import { HeroBlock } from './hero';
import { AboutBlock, ContactBlock, TextBlock } from './text-blocks';
import type { PortfolioConfig, PortfolioContext } from './types';

/**
 * The block registry (ARCHITECTURE.md §5.3): one entry per block type, in the shape of
 * Puck's `Config` (`components.{Type}.render`). Rendering stored data is a lookup by
 * `type`, so the future drag-and-drop editor can take this config as it is.
 */
export function createPortfolioConfig(context: PortfolioContext): PortfolioConfig {
  const { profile, artworks } = context;
  return {
    components: {
      Hero: { render: (props) => createElement(HeroBlock, { props, context }) },
      Gallery: { render: (props) => createElement(GalleryBlock, { props, context }) },
      Featured: {
        render: (props) => createElement(FeaturedBlock, { props, context }),
        isEmpty: (props) => !artworks.some((artwork) => artwork.id === props.artworkId),
      },
      About: {
        cell: true,
        render: () => createElement(AboutBlock, { context }),
        isEmpty: () => !profile.bio && !profile.school,
      },
      Text: {
        cell: true,
        render: (props) => createElement(TextBlock, { props }),
        isEmpty: (props) => props.body.trim() === '',
      },
      Contact: {
        cell: true,
        render: () => createElement(ContactBlock, { context }),
        // Minors' links never reach the page (the API withholds them, ARCHITECTURE.md §11).
        isEmpty: (props) => !props.showLinks || profile.links.length === 0,
      },
      // Club memberships arrive with clubs (ROADMAP 6.x); until then there is nothing to list.
      Clubs: { cell: true, render: () => null, isEmpty: () => true },
    },
  };
}
