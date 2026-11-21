import { getTranslations } from 'next-intl/server';

import { GridHang } from '@/components/art/grid-hang';
import { LineHang } from '@/components/art/line-hang';
import { SalonWall } from '@/components/art/salon-wall';
import { AddArtworkButton } from '@/components/upload/add-artwork-dialog';
import { EmptyState } from '@/components/ui/empty-state';

import type { BlockProps, PortfolioContext } from './types';

/** First works load eagerly: they are what the visitor sees first (LCP). */
const PRIORITY = 4;

/** The works on the wall, in the portfolio's hanging (DESIGN.md §5.2). */
export async function GalleryBlock({
  props,
  context,
}: {
  props: BlockProps<'Gallery'>;
  context: PortfolioContext;
}) {
  const t = await getTranslations('portfolio');
  const { artworks, settings, hrefFor, profile } = context;
  const hanging = props.hanging === 'inherit' ? settings.hanging : props.hanging;
  const heading = (
    <h2 id={`${props.id}-title`} className="sr-only">
      {t('artworks')}
    </h2>
  );

  if (artworks.length === 0) {
    return (
      <section data-block="Gallery" aria-labelledby={`${props.id}-title`} className="py-12">
        {heading}
        {profile.isOwner ? (
          <EmptyState action={<AddArtworkButton />}>{t('emptyOwn')}</EmptyState>
        ) : (
          <EmptyState>{t('empty')}</EmptyState>
        )}
      </section>
    );
  }

  return (
    <section
      data-block="Gallery"
      data-hanging={hanging}
      aria-labelledby={`${props.id}-title`}
      className="grid grid-cols-[minmax(0,1fr)] py-12 lg:py-16"
    >
      {heading}
      {hanging === 'line' ? (
        // Portfolios scroll the line natively; pinning is for platform pages (DESIGN.md §5.2).
        <LineHang artworks={artworks} label={settings.label} hrefFor={hrefFor} sharedTransition />
      ) : (
        <div className="mx-auto w-full max-w-page px-(--page-margin)">
          {hanging === 'grid' ? (
            <GridHang
              artworks={artworks}
              label={settings.label}
              hrefFor={hrefFor}
              sharedTransition
              priorityCount={PRIORITY}
            />
          ) : (
            <SalonWall
              artworks={artworks}
              hrefFor={hrefFor}
              sharedTransition
              priorityCount={PRIORITY}
            />
          )}
        </div>
      )}
    </section>
  );
}
