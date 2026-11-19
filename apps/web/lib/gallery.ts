import { CACHE_TAG, type GalleryPage } from '@tuval/shared';

import { api } from '@/lib/api';
import { apiSort, type ExploreFilters } from '@/lib/explore';

/** Cache tag of gallery pages; events that change the gallery expire it (ROADMAP 5.7). */
export const GALLERY_TAG = CACHE_TAG.gallery;
/** Kept a minute, as the API allows. */
const GALLERY_REVALIDATE_SECONDS = 60;
/** Works per page: divisible by 2, 3 and 4, so grid rows close at every page break. */
export const GALLERY_PAGE_SIZE = 24;

/**
 * A page of GET /artworks. The same for every visitor, so no cookie is sent and pages
 * are shared through the Next.js data cache under GALLERY_TAG.
 */
export async function loadGallery(
  filters: ExploreFilters,
  cursor: string | null,
): Promise<GalleryPage> {
  const res = await api.artworks.$get(
    {
      query: {
        sort: apiSort(filters),
        limit: String(GALLERY_PAGE_SIZE),
        ...(filters.medium ? { medium: filters.medium } : {}),
        ...(filters.tag ? { tag: filters.tag } : {}),
        ...(cursor ? { cursor } : {}),
      },
    },
    { init: { next: { revalidate: GALLERY_REVALIDATE_SECONDS, tags: [GALLERY_TAG] } } },
  );
  if (!res.ok) throw new Error(`GET /artworks failed with ${res.status}`);
  return res.json();
}
