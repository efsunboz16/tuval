import type { Home } from '@tuval/shared';
import { getTranslations } from 'next-intl/server';

import { LineHang } from '@/components/art/line-hang';
import { CompetitionGrid } from '@/components/competitions/competition-grid';
import { COMPETITIONS_PATH } from '@/lib/competition-paths';
import { artworkPath } from '@/lib/paths';

import { PostHeadline, PostRows } from './post-list';
import { SectionHeading } from './section-heading';

/**
 * The paper half of the home page (DESIGN.md §5.3): the magazine, open competitions (the
 * nearest deadline first, ROADMAP 6.7), club posts and new artists. A section with
 * nothing to show is left out, heading and all.
 */
export async function HomeSections({ home }: { home: Home }) {
  const t = await getTranslations('home');
  const newWorks = home.newArtists.flatMap((artist) => artist.artworks);

  return (
    <div className="grid gap-20 py-16 lg:gap-28 lg:py-24">
      {home.headline ? (
        <section
          aria-labelledby="home-magazine"
          className="mx-auto grid w-full max-w-page gap-8 px-(--page-margin)"
        >
          <SectionHeading
            id="home-magazine"
            title={t('magazine.title')}
            more={{ href: '/magazin', label: t('magazine.all') }}
          />
          <div className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-12">
            <PostHeadline post={home.headline} />
            {home.magazine.length > 0 ? <PostRows posts={home.magazine} /> : null}
          </div>
        </section>
      ) : null}

      {home.openCompetitions.length > 0 ? (
        <section
          aria-labelledby="home-competitions"
          className="mx-auto grid w-full max-w-page grid-cols-[minmax(0,1fr)] gap-8 px-(--page-margin)"
        >
          <SectionHeading
            id="home-competitions"
            title={t('competitions.title')}
            more={{ href: COMPETITIONS_PATH, label: t('competitions.all') }}
          />
          <CompetitionGrid competitions={home.openCompetitions} />
        </section>
      ) : null}

      {home.clubPosts.length > 0 ? (
        <section
          aria-labelledby="home-club-posts"
          className="mx-auto grid w-full max-w-page gap-8 px-(--page-margin)"
        >
          <SectionHeading id="home-club-posts" title={t('clubPosts.title')} />
          <PostRows posts={home.clubPosts} />
        </section>
      ) : null}

      {newWorks.length > 0 ? (
        <section aria-labelledby="home-new-artists" className="grid gap-8">
          <div className="mx-auto w-full max-w-page px-(--page-margin)">
            <SectionHeading id="home-new-artists" title={t('newArtists.title')} />
          </div>
          <LineHang
            artworks={newWorks}
            variant="curved"
            pinned
            label="minimal"
            linkArtist
            hrefFor={(artwork) => artworkPath(artwork.artist.username, artwork.slug)}
          />
        </section>
      ) : null}
    </div>
  );
}
