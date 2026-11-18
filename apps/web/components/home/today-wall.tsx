import type { Home } from '@tuval/shared';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { SalonWall } from '@/components/art/salon-wall';
import { WallLabel } from '@/components/art/wall-label';
import { artworkPath } from '@/lib/paths';

import { WallWork } from './wall-work';

/** The first works load with high priority: the wall is the page's largest paint (DESIGN.md §9). */
const PRIORITY_COUNT = 6;

/**
 * Today's wall (DESIGN.md §5.3): the day's works hung salon-style on Prussian blue, the
 * full width of the page. Tapping a work opens its wall label. The works arrive with the
 * hang moment (<HangMoment>, globals.css) the first time in a session.
 */
export async function TodayWall({ wall }: { wall: Home['wall'] }) {
  const t = await getTranslations('home');

  return (
    <section
      data-wall="prusya"
      aria-labelledby="home-title"
      className="flex min-h-[90svh] flex-col"
    >
      <div className="mx-auto flex w-full max-w-page flex-1 flex-col justify-center gap-8 px-(--page-margin) py-10 lg:py-14">
        <h1 id="home-title" className="sr-only">
          {t('title')}
        </h1>
        {wall.artworks.length === 0 ? (
          <p className="type-prose text-muted-foreground">{t('wall.empty')}</p>
        ) : (
          <div data-hang-wall>
            <SalonWall
              artworks={wall.artworks}
              priorityCount={PRIORITY_COUNT}
              renderItem={(artwork, picture) => (
                <WallWork
                  label={
                    <>
                      <WallLabel artwork={artwork} variant="kunye" linkArtist />
                      <Link
                        href={artworkPath(artwork.artist.username, artwork.slug)}
                        className="type-label underline underline-offset-4"
                      >
                        {t('wall.openWork')}
                      </Link>
                    </>
                  }
                >
                  {picture}
                </WallWork>
              )}
            />
          </div>
        )}
        {wall.artworks.length > 0 ? (
          <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 type-label-info text-muted-foreground">
            <span>
              {t('wall.caption', { artists: wall.artistCount, works: wall.artworkCount })}
            </span>
            <Link
              href="/kesfet"
              className="type-label text-foreground underline underline-offset-4"
            >
              {t('wall.explore')}
            </Link>
          </p>
        ) : null}
      </div>
    </section>
  );
}
