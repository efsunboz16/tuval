import type { Wall } from '@tuval/shared';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { GridHang } from '@/components/art/grid-hang';
import { LineHang } from '@/components/art/line-hang';
import { ArtworkImage } from '@/components/art/artwork-image';
import { Lightbox } from '@/components/art/lightbox';
import { ProfileCard } from '@/components/art/profile-card';
import { SalonWall } from '@/components/art/salon-wall';
import { WallLabel } from '@/components/art/wall-label';
import { Badge } from '@/components/ui/badge';
import { getArtworkText } from '@/lib/artwork-text';

import { FIXTURE_ARTWORKS, FIXTURE_PROFILES } from './_fixtures/artworks';

/** A full-width band: paper by default, or one of the walls. */
function Band({ title, wall, children }: { title: string; wall?: Wall; children: ReactNode }) {
  return (
    <section data-wall={wall} className="grid grid-cols-[minmax(0,1fr)] gap-8 py-12">
      <h2 className="mx-auto w-full max-w-page px-(--page-margin) type-h3">{title}</h2>
      {children}
    </section>
  );
}

function Contained({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-page px-(--page-margin)">{children}</div>;
}

// The art components (ROADMAP 3.5) with made-up works; see _fixtures/.
export async function ArtShowcase() {
  const t = await getTranslations('designPage');
  const text = await getArtworkText();
  const artworks = FIXTURE_ARTWORKS;
  const [first, second, third] = artworks;
  if (!first || !second || !third) return null;

  const badges = (
    <>
      <Badge variant="outline">{t('art.badgeClub')}</Badge>
      <Badge variant="secki">{t('art.badgeAward')}</Badge>
    </>
  );

  return (
    <div id="sanat" data-slot="art-showcase" className="grid scroll-mt-24">
      <h2 className="mx-auto w-full max-w-page border-t border-cetvel px-(--page-margin) pt-4 type-h2">
        {t('sections.art')}
      </h2>

      <Band title={t('sections.salon')} wall="gesso">
        <Contained>
          <SalonWall artworks={artworks} priorityCount={4} />
        </Contained>
      </Band>

      <Band title={t('sections.line')} wall="adacayi">
        <LineHang artworks={artworks} label="kunye" />
      </Band>

      <Band title={t('sections.rotunda')} wall="prusya">
        <LineHang artworks={artworks} variant="curved" label="minimal" />
      </Band>

      <Band title={t('sections.grid')}>
        <Contained>
          <GridHang artworks={artworks} />
        </Contained>
      </Band>

      <Band title={t('sections.labels')}>
        <Contained>
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <WallLabel artwork={first} variant="kunye" badges={badges} />
            <WallLabel artwork={second} variant="fis" />
            <WallLabel artwork={third} variant="minimal" linkArtist />
            {/* data-wall: the card takes the wall's text colour for its lines. */}
            <div data-wall="viridyan" className="grid gap-3 p-6">
              <p className="type-label-info text-muted-foreground">{t('art.labelOnWall')}</p>
              <WallLabel artwork={first} variant="fis" badges={badges} />
            </div>
          </div>
        </Contained>
      </Band>

      <Band title={t('sections.profileCards')}>
        <Contained>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {FIXTURE_PROFILES.map((profile) => (
              <ProfileCard key={profile.username} {...profile} />
            ))}
          </div>
        </Contained>
      </Band>

      <Band title={t('sections.lightbox')}>
        <Contained>
          <figure className="grid max-w-md gap-3">
            <Lightbox
              image={first.image}
              alt={text.alt(first)}
              title={first.title}
              artist={text.artistName(first)}
            >
              <ArtworkImage image={first.image} alt={text.alt(first)} sizes="28rem" />
            </Lightbox>
            <figcaption className="type-label-info text-muted-foreground">
              {t('art.lightboxHint')}
            </figcaption>
          </figure>
        </Contained>
      </Band>
    </div>
  );
}
