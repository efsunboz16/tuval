import type { PortfolioBlock } from '@tuval/shared';
import { Fragment, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

import { createPortfolioConfig } from './blocks/registry';
import type { BlockConfig, PortfolioContext } from './blocks/types';

type Rendered = { id: string; type: PortfolioBlock['type']; cell: boolean; node: ReactNode };

function renderBlock(config: ReturnType<typeof createPortfolioConfig>, block: PortfolioBlock) {
  // Looked up by `type`, the entry matches the block; TypeScript cannot pair the two
  // through an indexed union, so the entry is widened to take any block's props.
  const entry = config.components[block.type] as unknown as BlockConfig<PortfolioBlock['type']>;
  const props = block.props;
  if (entry.isEmpty?.(props)) return null;
  return {
    id: block.props.id,
    type: block.type,
    cell: entry.cell === true,
    node: entry.render(props),
  };
}

/** Consecutive text blocks share one ruled row of cells (DESIGN.md §5.3). */
function CellRow({ cells }: { cells: Rendered[] }) {
  return (
    <div className="mx-auto w-full max-w-page px-(--page-margin) py-12">
      <div
        className={cn(
          // Lines in the wall's text colour: cetvel itself is for paper (DESIGN.md §2.1).
          'grid border-t border-foreground max-md:divide-y max-md:divide-foreground md:divide-x md:divide-foreground',
          cells.length > 1 && 'md:grid-cols-[2fr_repeat(var(--rest),minmax(0,1fr))]',
        )}
        style={{ '--rest': String(cells.length - 1) } as React.CSSProperties}
      >
        {cells.map((cell) => (
          <section
            key={cell.id}
            data-block={cell.type}
            data-block-cell
            className="grid content-start gap-3 py-6 md:px-6 md:first:pl-0 md:last:pr-0"
          >
            {cell.node}
          </section>
        ))}
      </div>
    </div>
  );
}

/** Renders stored portfolio data: blocks in order, hidden and empty ones left out. */
export function PortfolioView({
  blocks,
  context,
}: {
  blocks: PortfolioBlock[];
  context: PortfolioContext;
}) {
  const config = createPortfolioConfig(context);
  const rendered = blocks
    .filter((block) => block.props.hidden !== true)
    .map((block) => renderBlock(config, block))
    .filter((item): item is Rendered => item !== null);

  // Group runs of cells; everything else stands on its own.
  const groups: (Rendered | Rendered[])[] = [];
  for (const item of rendered) {
    const previous = groups.at(-1);
    if (item.cell && Array.isArray(previous)) previous.push(item);
    else groups.push(item.cell ? [item] : item);
  }

  return (
    <div data-slot="portfolio" className="grid grid-cols-[minmax(0,1fr)] pb-16">
      {groups.map((group) =>
        Array.isArray(group) ? (
          <CellRow key={group.map((cell) => cell.id).join('+')} cells={group} />
        ) : (
          <Fragment key={group.id}>{group.node}</Fragment>
        ),
      )}
    </div>
  );
}
