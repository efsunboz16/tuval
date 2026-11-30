import {
  CACHE_TAG,
  type LiveEventDetail,
  type LiveEventListState,
  type LiveEventsPage,
  type ManagedLiveEvent,
  type ManagedLiveEvents,
} from '@tuval/shared';
import { cache } from 'react';
import { z } from 'zod';

import { api } from '@/lib/api';
import { requestCookieHeader } from '@/lib/session';

/**
 * Live events (ROADMAP 11.1). The list under /yarismalar is the same for every visitor,
 * so it is shared through the data cache under LIVE_EVENTS_TAG; an event's page depends
 * on who looks (members-only events, joining), so it is read as the viewer, uncached.
 */

export const LIVE_EVENTS_TAG = CACHE_TAG.liveEvents;
const REVALIDATE_SECONDS = 60;
const shared = { init: { next: { revalidate: REVALIDATE_SECONDS, tags: [LIVE_EVENTS_TAG] } } };

async function asViewer() {
  const cookie = await requestCookieHeader();
  return {
    ...(cookie.includes('session_token') ? { headers: { cookie } } : {}),
    init: { cache: 'no-store' as const },
  };
}

const empty = (page: number): LiveEventsPage => ({ items: [], page, pageCount: 0 });

/** Events for all users of listed clubs, in one state. */
export async function loadLiveEvents(state: LiveEventListState, page = 1): Promise<LiveEventsPage> {
  const res = await api['live-events'].$get({ query: { state, page: String(page) } }, shared);
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 400) return empty(page);
  throw new Error(`GET /live-events failed with ${status}`);
}

/** An event for its page, or null (404). Shared by metadata and the page. */
export const loadLiveEvent = cache(async (slug: string): Promise<LiveEventDetail | null> => {
  const res = await api['live-events'][':slug'].$get({ param: { slug } }, await asViewer());
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 404 || status === 400) return null;
  throw new Error(`GET /live-events/:slug failed with ${status}`);
});

/** A club page's events tab, as the viewer may see it. */
export async function loadClubLiveEvents(
  slug: string,
  state: LiveEventListState,
  page = 1,
): Promise<LiveEventsPage> {
  const res = await api.clubs[':slug']['live-events'].$get(
    { param: { slug }, query: { state, page: String(page) } },
    await asViewer(),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 400 || status === 404) return empty(page);
  throw new Error(`GET /clubs/:slug/live-events failed with ${status}`);
}

/** Every event of the club, drafts too; null for anyone who does not run it. */
export async function loadManagedLiveEvents(slug: string): Promise<ManagedLiveEvents | null> {
  const res = await api.clubs[':slug']['live-events'].manage.$get(
    { param: { slug } },
    await asViewer(),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /clubs/:slug/live-events/manage failed with ${status}`);
}

/** One event for its wizard and lobby; null when it is not the viewer's to run. */
export async function loadManagedLiveEvent(id: string): Promise<ManagedLiveEvent | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const res = await api['live-events'][':id'].manage.$get({ param: { id } }, await asViewer());
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 400 || status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /live-events/:id/manage failed with ${status}`);
}
