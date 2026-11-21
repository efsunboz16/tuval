import {
  CACHE_TAG,
  type CompetitionCandidates,
  type CompetitionDetail,
  type CompetitionEntriesPage,
  type CompetitionListState,
  type CompetitionsPage,
  type ManagedCompetition,
  type ManagedCompetitions,
} from '@tuval/shared';
import { cache } from 'react';
import { z } from 'zod';

import { api } from '@/lib/api';
import { requestCookieHeader } from '@/lib/session';

/**
 * Competitions (ROADMAP 6.7). /yarismalar lists the same for every visitor, so it is
 * shared through the data cache under COMPETITIONS_TAG; a competition's page depends on
 * who looks (entering, own entries), so it is read as the viewer, uncached.
 */

/** Cache tag of competition lists; publishing, closing or results expire it. */
export const COMPETITIONS_TAG = CACHE_TAG.competitions;
const REVALIDATE_SECONDS = 60;
const shared = { init: { next: { revalidate: REVALIDATE_SECONDS, tags: [COMPETITIONS_TAG] } } };

async function asViewer() {
  const cookie = await requestCookieHeader();
  return {
    ...(cookie.includes('session_token') ? { headers: { cookie } } : {}),
    init: { cache: 'no-store' as const },
  };
}

/** One state's page of listed clubs' competitions. */
export async function loadCompetitions(
  state: CompetitionListState,
  page = 1,
): Promise<CompetitionsPage> {
  const res = await api.competitions.$get({ query: { state, page: String(page) } }, shared);
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 400) return { items: [], page, pageCount: 0 };
  throw new Error(`GET /competitions failed with ${status}`);
}

/** A competition for its page, or null (404). Shared by metadata and the page. */
export const loadCompetition = cache(async (slug: string): Promise<CompetitionDetail | null> => {
  const res = await api.competitions[':slug'].$get({ param: { slug } }, await asViewer());
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 404 || status === 400) return null;
  throw new Error(`GET /competitions/:slug failed with ${status}`);
});

/** A page of entries; null when the viewer may not see them yet. */
export async function loadCompetitionEntries(
  id: string,
  page = 1,
): Promise<CompetitionEntriesPage | null> {
  const res = await api.competitions[':id'].entries.$get(
    { param: { id }, query: { page: String(page) } },
    await asViewer(),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 403 || status === 404 || status === 400) return null;
  throw new Error(`GET /competitions/:id/entries failed with ${status}`);
}

/** Every entry, page after page: the jury weighs them all at once. */
export async function loadAllCompetitionEntries(
  id: string,
): Promise<CompetitionEntriesPage['items']> {
  const items: CompetitionEntriesPage['items'] = [];
  for (let page = 1; page <= 20; page += 1) {
    const result = await loadCompetitionEntries(id, page);
    if (!result) break;
    items.push(...result.items);
    if (page >= result.pageCount) break;
  }
  return items;
}

/** The viewer's works that may be entered. */
export async function loadCompetitionCandidates(id: string): Promise<CompetitionCandidates | null> {
  const res = await api.competitions[':id'].candidates.$get({ param: { id } }, await asViewer());
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /competitions/:id/candidates failed with ${status}`);
}

/** A club page's competitions tab. */
export async function loadClubCompetitions(slug: string, page = 1): Promise<CompetitionsPage> {
  const res = await api.clubs[':slug'].competitions.$get(
    { param: { slug }, query: { page: String(page) } },
    await asViewer(),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 400 || status === 404) return { items: [], page, pageCount: 0 };
  throw new Error(`GET /clubs/:slug/competitions failed with ${status}`);
}

/** Every competition of the club, drafts too; null for anyone who does not run it. */
export async function loadManagedCompetitions(slug: string): Promise<ManagedCompetitions | null> {
  const res = await api.clubs[':slug'].competitions.manage.$get(
    { param: { slug } },
    await asViewer(),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /clubs/:slug/competitions/manage failed with ${status}`);
}

/** One competition for its wizard and jury; null when it is not the viewer's to run. */
export async function loadManagedCompetition(id: string): Promise<ManagedCompetition | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const res = await api.competitions[':id'].manage.$get({ param: { id } }, await asViewer());
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 400 || status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /competitions/:id/manage failed with ${status}`);
}
