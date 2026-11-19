import { artworkTagSchema, MEDIUMS, type GallerySort, type Medium } from '@tuval/shared';

/**
 * Keşfet (ROADMAP 5.4): the public gallery with its filters in the URL, in Turkish
 * (`/kesfet?teknik=suluboya&etiket=kuş&sirala=begenilen&gorunum=izgara`), so a filtered
 * view can be shared and the back button walks through filters.
 */
export const EXPLORE_PATH = '/kesfet';

/** The query parameter of the plain link to the next page (without the script). */
export const CONTINUE_PARAM = 'devam';

export const EXPLORE_VIEWS = ['salon', 'izgara'] as const;
export type ExploreView = (typeof EXPLORE_VIEWS)[number];

/** The order's name in the URL → the API's. The first is the default. */
const SORT_PARAM = { yeni: 'recent', begenilen: 'popular', secki: 'featured' } as const;
type SortParam = keyof typeof SORT_PARAM;
export const SORT_PARAMS = Object.keys(SORT_PARAM) as SortParam[];

export interface ExploreFilters {
  sort: SortParam;
  medium: Medium | null;
  tag: string | null;
  view: ExploreView;
}

export const DEFAULT_FILTERS: ExploreFilters = {
  sort: 'yeni',
  medium: null,
  tag: null,
  view: 'salon',
};

type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const oneOf = <T extends string>(list: readonly T[], value: string | undefined): T | null =>
  list.find((item) => item === value) ?? null;

/** Reads the filters from the query string. A value it does not know falls back to the default. */
export function parseExploreParams(params: Params): ExploreFilters {
  const tag = artworkTagSchema.safeParse(first(params.etiket) ?? '');
  return {
    sort: oneOf(SORT_PARAMS, first(params.sirala)) ?? DEFAULT_FILTERS.sort,
    medium: oneOf(MEDIUMS, first(params.teknik)),
    tag: tag.success ? tag.data : null,
    view: oneOf(EXPLORE_VIEWS, first(params.gorunum)) ?? DEFAULT_FILTERS.view,
  };
}

/** `/kesfet` with these filters; defaults are left out, so the plain gallery is `/kesfet`. */
export function exploreHref(filters: ExploreFilters, extra: Record<string, string> = {}): string {
  const query = new URLSearchParams();
  if (filters.medium) query.set('teknik', filters.medium);
  if (filters.tag) query.set('etiket', filters.tag);
  if (filters.sort !== DEFAULT_FILTERS.sort) query.set('sirala', filters.sort);
  if (filters.view !== DEFAULT_FILTERS.view) query.set('gorunum', filters.view);
  for (const [key, value] of Object.entries(extra)) query.set(key, value);
  const search = query.toString();
  return search ? `${EXPLORE_PATH}?${search}` : EXPLORE_PATH;
}

/** The gallery filtered by a tag: where a tag on an artwork's page leads. */
export function tagHref(tag: string): string {
  return exploreHref({ ...DEFAULT_FILTERS, tag });
}

export function isFiltered(filters: ExploreFilters): boolean {
  return filters.medium !== null || filters.tag !== null || filters.sort !== DEFAULT_FILTERS.sort;
}

export function apiSort(filters: ExploreFilters): GallerySort {
  return SORT_PARAM[filters.sort];
}
