import type { ClubArtworkCandidates, ClubArtworksPage } from '@tuval/shared';
import { getTranslations } from 'next-intl/server';

import { GridHang } from '@/components/art/grid-hang';
import { ClubTabPagination } from '@/components/clubs/tab-pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { getArtworkText } from '@/lib/artwork-text';
import { artworkPath } from '@/lib/paths';

import { GalleryPicker, RemoveFromGallery } from './gallery-actions';

/**
 * A club's gallery tab (ROADMAP 6.6): its members' own works, hung in the grid (DESIGN.md
 * §5.2), each whole in its passe-partout with its label, the latest additions first.
 * Members put in their own works from a list of them; a work's artist and the club's
 * admins may take it out.
 */
export async function ClubGallery({
  slug,
  page,
  candidates,
}: {
  slug: string;
  page: ClubArtworksPage;
  /** The member's own works; null for anyone who may not add. */
  candidates: ClubArtworkCandidates | null;
}) {
  const t = await getTranslations('clubs.gallery');
  const text = await getArtworkText();
  const removable = new Set(page.items.filter((item) => item.removable).map((i) => i.artwork.id));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 py-6">
      {candidates ? (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-[60ch] type-body text-muted-foreground">{t('intro')}</p>
          <GalleryPicker
            slug={slug}
            items={candidates.items.map((item) => ({
              artwork: item.artwork,
              added: item.added,
              alt: text.alt(item.artwork),
            }))}
          />
        </div>
      ) : null}

      {page.items.length === 0 ? (
        <EmptyState>{candidates ? t('emptyMember') : t('empty')}</EmptyState>
      ) : (
        <div data-slot="club-gallery">
          <GridHang
            artworks={page.items.map((item) => item.artwork)}
            hrefFor={(artwork) => artworkPath(artwork.artist.username, artwork.slug)}
            priorityCount={4}
            actions={(artwork) =>
              removable.has(artwork.id) ? (
                <RemoveFromGallery slug={slug} artworkId={artwork.id} title={artwork.title} />
              ) : null
            }
          />
        </div>
      )}

      <ClubTabPagination slug={slug} tab="galeri" page={page.page} pageCount={page.pageCount} />
    </div>
  );
}
