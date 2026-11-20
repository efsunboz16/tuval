import type { SearchArtist } from '@tuval/shared';

import { GridHang } from '@/components/art/grid-hang';
import { ProfileCard } from '@/components/art/profile-card';
import { ClubList } from '@/components/clubs/club-list';
import { initialsOf } from '@/lib/initials';
import { artworkPath } from '@/lib/paths';
import type { loadSearchPage } from '@/lib/search';

type Result = Awaited<ReturnType<typeof loadSearchPage>>;

/**
 * One page of search results (DESIGN.md §5.3): artists as inventory cards, works in the
 * grid hanging with a minimal label, clubs as the directory lists them.
 */
export function SearchResults({ result }: { result: Result }) {
  switch (result.type) {
    case 'artists':
      return <ArtistCards artists={result.page.items} />;
    case 'artworks':
      return (
        <GridHang
          artworks={result.page.items}
          hrefFor={(artwork) => artworkPath(artwork.artist.username, artwork.slug)}
        />
      );
    case 'clubs':
      return <ClubList clubs={result.page.items} />;
  }
}

export function ArtistCards({ artists }: { artists: SearchArtist[] }) {
  return (
    <ul data-slot="artist-results" className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {artists.map((artist) => (
        <li key={artist.username}>
          <ProfileCard
            username={artist.username}
            name={`${artist.firstName} ${artist.lastName}`.trim()}
            title={artist.title}
            avatarUrl={artist.avatarUrl}
            initials={initialsOf(artist.firstName, artist.lastName)}
          />
        </li>
      ))}
    </ul>
  );
}
