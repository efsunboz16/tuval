import {
  CACHE_TAG,
  searchTextQuerySchema,
  SEARCH_QUERY_MAX,
  type SearchArtistsPage,
  type SearchArtworksPage,
  type SearchClubsPage,
  type SearchSummary,
  type SearchType,
} from '@tuval/shared';

import { api } from '@/lib/api';
import { SEARCH_PATH } from '@/lib/paths';

export { SEARCH_PATH };

/**
 * Search (ROADMAP 5.6): /ara?q=&tur=, with the result kind in Turkish in the URL. Results
 * are the same for every visitor, so no cookie is sent and they are kept a minute.
 */
const SEARCH_REVALIDATE_SECONDS = 60;
/** Search results go stale with any public change (ROADMAP 5.7). */
export const SEARCH_TAG = CACHE_TAG.search;
const cached = {
  init: { next: { revalidate: SEARCH_REVALIDATE_SECONDS, tags: [SEARCH_TAG] } },
};
export const SEARCH_PAGE_SIZE = 24;

/** The tab's name in the URL → the API's result kind, in tab order. */
const TAB_TYPE = { sanatcilar: 'artists', eserler: 'artworks', kulupler: 'clubs' } as const;
export type SearchTab = keyof typeof TAB_TYPE;
export const SEARCH_TABS = Object.keys(TAB_TYPE) as SearchTab[];

export interface SearchParams {
  /** What the visitor typed, for the field; cut to the longest query. */
  text: string;
  /** Whether it is long enough to search (two letters or digits). */
  searchable: boolean;
  /** Chosen in the URL; null lets the page pick the first tab with results. */
  tab: SearchTab | null;
}

type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function parseSearchParams(params: Params): SearchParams {
  const text = (first(params.q) ?? '').slice(0, SEARCH_QUERY_MAX).trim();
  const tab = SEARCH_TABS.find((item) => item === first(params.tur)) ?? null;
  return { text, searchable: searchTextQuerySchema.safeParse(text).success, tab };
}

export function searchHref(text: string, tab: SearchTab | null = null): string {
  const query = new URLSearchParams();
  if (text) query.set('q', text);
  if (tab) query.set('tur', tab);
  const search = query.toString();
  return search ? `${SEARCH_PATH}?${search}` : SEARCH_PATH;
}

export const searchTypeOf = (tab: SearchTab): SearchType => TAB_TYPE[tab];

/** The tab to show: the one asked for, else the first with results. */
export function shownTab(tab: SearchTab | null, summary: SearchSummary): SearchTab {
  if (tab) return tab;
  return SEARCH_TABS.find((item) => summary[TAB_TYPE[item]].total > 0) ?? 'sanatcilar';
}

/** GET /search: the first results of each kind and the counts. */
export async function loadSearchSummary(text: string): Promise<SearchSummary> {
  const res = await api.search.$get({ query: { q: text } }, cached);
  if (!res.ok) throw new Error(`GET /search failed with ${res.status}`);
  return res.json();
}

export type SearchPage = SearchArtistsPage | SearchArtworksPage | SearchClubsPage;

/** A page of one kind of result. */
export async function loadSearchPage(
  tab: SearchTab,
  text: string,
  cursor: string | null,
): Promise<
  | { type: 'artists'; page: SearchArtistsPage }
  | { type: 'artworks'; page: SearchArtworksPage }
  | { type: 'clubs'; page: SearchClubsPage }
> {
  const query = {
    q: text,
    limit: String(SEARCH_PAGE_SIZE),
    ...(cursor ? { cursor } : {}),
  };
  switch (TAB_TYPE[tab]) {
    case 'artists': {
      const res = await api.search.artists.$get({ query }, cached);
      if (!res.ok) throw new Error(`GET /search/artists failed with ${res.status}`);
      return { type: 'artists', page: await res.json() };
    }
    case 'artworks': {
      const res = await api.search.artworks.$get({ query }, cached);
      if (!res.ok) throw new Error(`GET /search/artworks failed with ${res.status}`);
      return { type: 'artworks', page: await res.json() };
    }
    case 'clubs': {
      const res = await api.search.clubs.$get({ query }, cached);
      if (!res.ok) throw new Error(`GET /search/clubs failed with ${res.status}`);
      return { type: 'clubs', page: await res.json() };
    }
  }
}
