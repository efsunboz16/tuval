import type {
  ArtworkSummary,
  PortfolioBlock,
  PortfolioBlockType,
  PortfolioData,
  PublicProfile,
} from '@tuval/shared';
import type { ReactNode } from 'react';

/** What every block may read. Blocks reference this data; they never store copies (ARCHITECTURE.md §5.3). */
export interface PortfolioContext {
  profile: PublicProfile;
  /** The works the portfolio hangs, in the artist's order. */
  artworks: ArtworkSummary[];
  settings: PortfolioData['root']['props'];
  hrefFor: (artwork: ArtworkSummary) => string;
}

export type BlockProps<Type extends PortfolioBlockType> = Extract<
  PortfolioBlock,
  { type: Type }
>['props'];

/**
 * One entry of the registry, shaped like a Puck `ComponentConfig` (`render(props)`),
 * so the drag-and-drop editor can reuse it later.
 */
export interface BlockConfig<Type extends PortfolioBlockType> {
  render: (props: BlockProps<Type>) => ReactNode;
  /**
   * Text blocks (About, Text, Contact, Clubs) sit side by side in the ruled cell grid
   * (DESIGN.md §5.3); works stay on the wall, outside it.
   */
  cell?: boolean;
  /** Nothing to show (no bio, no links…): the block is left out, cell and all. */
  isEmpty?: (props: BlockProps<Type>) => boolean;
}

export type PortfolioConfig = {
  components: { [Type in PortfolioBlockType]: BlockConfig<Type> };
};
