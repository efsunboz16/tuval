import {
  PAGE_LIMIT_MAX,
  type ArtworkSummary,
  type ClubMember,
  type ClubMembersPage,
  type GallerySort,
  type Medium,
  type OwnArtwork,
} from '@tuval/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ClientResponse } from 'hono/client';

import { api } from './api';
import { queryClient } from './query';

// One hook per reading screen (ROADMAP 8.3). Keys name the data, so screens that show the
// same thing share one cached answer. A 404 resolves to null: "not found" is an answer
// worth caching, not an error to retry.

const PAGE = 24;
/** The most works a portfolio hangs, as on the web (lib/portfolio.ts). */
const PORTFOLIO_MAX_ARTWORKS = 200;
const PORTFOLIO_PAGE = 48;

type AnyResponse = ClientResponse<unknown, number, string>;
/** The body type of a response's 200 branch. */
type Success<R> = R extends ClientResponse<infer Body, 200, string> ? Body : never;

async function read<R extends AnyResponse>(res: R, what: string): Promise<Success<R>> {
  // Read the status as a plain number: the typed client only knows the documented ones.
  const status: number = res.status;
  if (status !== 200) throw new Error(`${what} failed with ${status}`);
  return (await res.json()) as Success<R>;
}

/** Like `read`, but a 404 is null. */
async function readOrNull<R extends AnyResponse>(res: R, what: string): Promise<Success<R> | null> {
  const status: number = res.status;
  if (status === 404) return null;
  return read(res, what);
}

export function useHome() {
  return useQuery({
    queryKey: ['home'],
    queryFn: async () => read(await api.home.$get(), 'GET /home'),
  });
}

export interface GalleryFilters {
  sort: GallerySort;
  medium: Medium | null;
  tag: string | null;
}

export function useGallery(filters: GalleryFilters) {
  return useInfiniteQuery({
    queryKey: ['gallery', filters],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      read(
        await api.artworks.$get({
          query: {
            sort: filters.sort,
            limit: String(PAGE),
            ...(filters.medium ? { medium: filters.medium } : {}),
            ...(filters.tag ? { tag: filters.tag } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        'GET /artworks',
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function usePosts() {
  return useInfiniteQuery({
    queryKey: ['posts'],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      read(
        await api.posts.$get({
          query: { limit: String(PAGE), ...(pageParam ? { cursor: pageParam } : {}) },
        }),
        'GET /posts',
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function usePost(slug: string) {
  return useQuery({
    queryKey: ['post', slug],
    queryFn: async () =>
      readOrNull(await api.posts[':slug'].$get({ param: { slug } }), 'GET /posts/:slug'),
  });
}

/** A club invite's preview (GET /invites/:token); not kept on the device, always fresh. */
export function useInvite(token: string) {
  return useQuery({
    queryKey: ['invite', token],
    meta: { persist: false },
    staleTime: 0,
    queryFn: async () =>
      readOrNull(await api.invites[':token'].$get({ param: { token } }), 'GET /invites/:token'),
  });
}

export function useProfile(username: string | undefined) {
  return useQuery({
    queryKey: ['profile', username],
    enabled: Boolean(username),
    queryFn: async () =>
      readOrNull(
        await api.profiles[':username'].$get({ param: { username: username ?? '' } }),
        'GET /profiles/:username',
      ),
  });
}

/** Every work the portfolio hangs (up to 200), in the artist's order. */
export function useProfileArtworks(username: string | undefined) {
  return useQuery({
    queryKey: ['profile-artworks', username],
    enabled: Boolean(username),
    queryFn: async () => {
      const artworks: ArtworkSummary[] = [];
      let cursor: string | null = null;
      do {
        const res = await api.profiles[':username'].artworks.$get({
          param: { username: username ?? '' },
          query: { limit: String(PORTFOLIO_PAGE), ...(cursor ? { cursor } : {}) },
        });
        const page = await readOrNull(res, 'GET /profiles/:username/artworks');
        if (!page) return [];
        artworks.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor && artworks.length < PORTFOLIO_MAX_ARTWORKS);
      return artworks.slice(0, PORTFOLIO_MAX_ARTWORKS);
    },
  });
}

/** The most of one's own works the manage list loads (pages of 48). */
const OWN_ARTWORKS_MAX = 500;

/**
 * My works in portfolio order, every visibility and state (ROADMAP 8.6). Not kept on the
 * device: private works come with image addresses that expire in 15 minutes.
 */
export function useOwnArtworks() {
  return useQuery({
    queryKey: ['own-artworks'],
    meta: { persist: false },
    queryFn: async () => {
      const artworks: OwnArtwork[] = [];
      let cursor: string | null = null;
      do {
        const res = await api.me.artworks.$get({
          query: { limit: String(PORTFOLIO_PAGE), ...(cursor ? { cursor } : {}) },
        });
        const page = await read(res, 'GET /me/artworks');
        artworks.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor && artworks.length < OWN_ARTWORKS_MAX);
      return artworks;
    },
  });
}

/** One of my works, in any state; null when it is gone. */
export function useOwnArtwork(id: string) {
  return useQuery({
    queryKey: ['own-artwork', id],
    meta: { persist: false },
    staleTime: 0,
    queryFn: async () =>
      readOrNull(await api.me.artworks[':id'].$get({ param: { id } }), 'GET /me/artworks/:id'),
  });
}

/** After a change to my works or page: every screen that shows them reads again. */
export function refreshOwnWork(): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) =>
      [
        'own-artworks',
        'own-artwork',
        'profile',
        'profile-artworks',
        'artwork',
        'home',
        'gallery',
      ].includes(String(query.queryKey[0])),
  });
}

export function useArtwork(username: string, slug: string) {
  return useQuery({
    queryKey: ['artwork', username, slug],
    queryFn: async () =>
      readOrNull(
        await api.profiles[':username'].artworks[':slug'].$get({ param: { username, slug } }),
        'GET /profiles/:username/artworks/:slug',
      ),
  });
}

export function useClubs() {
  return useInfiniteQuery({
    queryKey: ['clubs'],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      read(
        await api.clubs.$get({
          query: { limit: String(PAGE), ...(pageParam ? { cursor: pageParam } : {}) },
        }),
        'GET /clubs',
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
}

// ── Clubs and competitions (ROADMAP 8.7) ──────────────────────────────────────────────

/** Next page number of a `page` / `pageCount` list; null after the last one. */
const nextPage = (last: { page: number; pageCount: number }) =>
  last.page < last.pageCount ? last.page + 1 : null;

/** GET /clubs/:slug: null when the viewer may not see it (private, pending, gone). */
export function useClub(slug: string) {
  return useQuery({
    queryKey: ['club', slug],
    queryFn: async () =>
      readOrNull(await api.clubs[':slug'].$get({ param: { slug } }), 'GET /clubs/:slug'),
  });
}

export function useClubPosts(slug: string) {
  return useInfiniteQuery({
    queryKey: ['club-posts', slug],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      read(
        await api.clubs[':slug'].posts.$get({
          param: { slug },
          query: { page: String(pageParam) },
        }),
        'GET /clubs/:slug/posts',
      ),
    getNextPageParam: nextPage,
  });
}

export function useClubArtworks(slug: string) {
  return useInfiniteQuery({
    queryKey: ['club-artworks', slug],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      read(
        await api.clubs[':slug'].artworks.$get({
          param: { slug },
          query: { page: String(pageParam) },
        }),
        'GET /clubs/:slug/artworks',
      ),
    getNextPageParam: nextPage,
  });
}

/** My works that may go in the club's gallery; fresh each time, never on the device. */
export function useClubArtworkCandidates(slug: string) {
  return useQuery({
    queryKey: ['club-artwork-candidates', slug],
    meta: { persist: false },
    staleTime: 0,
    queryFn: async () =>
      read(
        await api.clubs[':slug'].artworks.candidates.$get({ param: { slug } }),
        'GET /clubs/:slug/artworks/candidates',
      ),
  });
}

export function useClubCompetitions(slug: string) {
  return useInfiniteQuery({
    queryKey: ['club-competitions', slug],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      read(
        await api.clubs[':slug'].competitions.$get({
          param: { slug },
          query: { page: String(pageParam) },
        }),
        'GET /clubs/:slug/competitions',
      ),
    getNextPageParam: nextPage,
  });
}

/** The members, for members only (the API answers others 403). */
export function useClubMembers(slug: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['club-members', slug],
    enabled,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      read(
        await api.clubs[':slug'].members.$get({
          param: { slug },
          query: { limit: String(PAGE), ...(pageParam ? { cursor: pageParam } : {}) },
        }),
        'GET /clubs/:slug/members',
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
}

/** After joining, leaving or a gallery change: the club's screens and lists read again. */
export function refreshClub(slug: string): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) =>
      (String(query.queryKey[0]).startsWith('club') && query.queryKey[1] === slug) ||
      query.queryKey[0] === 'clubs',
  });
}

export function useCompetition(slug: string) {
  return useQuery({
    queryKey: ['competition', slug],
    queryFn: async () =>
      readOrNull(
        await api.competitions[':slug'].$get({ param: { slug } }),
        'GET /competitions/:slug',
      ),
  });
}

export function useCompetitionEntries(id: string | undefined, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['competition-entries', id],
    enabled: enabled && Boolean(id),
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      read(
        await api.competitions[':id'].entries.$get({
          param: { id: id ?? '' },
          query: { page: String(pageParam) },
        }),
        'GET /competitions/:id/entries',
      ),
    getNextPageParam: nextPage,
  });
}

/** My works that may be entered; fresh each time, never on the device. */
export function useCompetitionCandidates(id: string) {
  return useQuery({
    queryKey: ['competition-candidates', id],
    meta: { persist: false },
    staleTime: 0,
    queryFn: async () =>
      read(
        await api.competitions[':id'].candidates.$get({ param: { id } }),
        'GET /competitions/:id/candidates',
      ),
  });
}

// ── Live events (ROADMAP 11.1) ─────────────────────────────────────────────────────────

/** Events for all users of listed clubs: upcoming and running. */
export function useLiveEvents() {
  return useQuery({
    queryKey: ['live-events'],
    queryFn: async () =>
      read(
        await api['live-events'].$get({ query: { state: 'upcoming', page: '1' } }),
        'GET /live-events',
      ),
  });
}

/** A club's upcoming events, as the viewer may see them. */
export function useClubLiveEvents(slug: string) {
  return useInfiniteQuery({
    queryKey: ['club-live-events', slug],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) =>
      read(
        await api.clubs[':slug']['live-events'].$get({
          param: { slug },
          query: { state: 'upcoming', page: String(pageParam) },
        }),
        'GET /clubs/:slug/live-events',
      ),
    getNextPageParam: nextPage,
  });
}

/** An event with whether the viewer joined; fresh each time (places change by the minute). */
export function useLiveEvent(slug: string) {
  return useQuery({
    queryKey: ['live-event', slug],
    meta: { persist: false },
    staleTime: 0,
    queryFn: async () =>
      readOrNull(
        await api['live-events'][':slug'].$get({ param: { slug } }),
        'GET /live-events/:slug',
      ),
  });
}

/** After joining or leaving: the event and its lists read again. */
export function refreshLiveEvents(): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) =>
      ['live-event', 'live-events', 'club-live-events'].includes(String(query.queryKey[0])),
  });
}

/** After entering or withdrawing: the competition and its lists read again. */
export function refreshCompetitions(): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) =>
      [
        'competition',
        'competition-entries',
        'competition-candidates',
        'club-competitions',
      ].includes(String(query.queryKey[0])),
  });
}

// ── Running a club (ROADMAP 8.7): fresh each time, never kept on the device ───────────

const fresh = { meta: { persist: false }, staleTime: 0 } as const;

export function useJoinRequests(slug: string, enabled = true) {
  return useQuery({
    queryKey: ['club-manage-requests', slug],
    enabled,
    ...fresh,
    queryFn: async () =>
      read(
        await api.clubs[':slug']['join-requests'].$get({ param: { slug } }),
        'GET /clubs/:slug/join-requests',
      ),
  });
}

/** Every active (or banned) member, up to 500, for the management list. */
export function useManagedMembers(slug: string, status: 'active' | 'banned') {
  return useQuery({
    queryKey: ['club-manage-members', slug, status],
    ...fresh,
    queryFn: async () => {
      const items: ClubMember[] = [];
      let cursor: string | null = null;
      do {
        const page: ClubMembersPage = await read(
          await api.clubs[':slug'].members.$get({
            param: { slug },
            query: { status, limit: String(PAGE_LIMIT_MAX), ...(cursor ? { cursor } : {}) },
          }),
          'GET /clubs/:slug/members',
        );
        items.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor && items.length < 500);
      return items;
    },
  });
}

export function useClubInvites(slug: string) {
  return useQuery({
    queryKey: ['club-manage-invites', slug],
    ...fresh,
    queryFn: async () =>
      read(await api.clubs[':slug'].invites.$get({ param: { slug } }), 'GET /clubs/:slug/invites'),
  });
}

export function useManagedPosts(slug: string) {
  return useQuery({
    queryKey: ['club-manage-posts', slug],
    ...fresh,
    queryFn: async () =>
      read(
        await api.clubs[':slug'].posts.manage.$get({ param: { slug } }),
        'GET /clubs/:slug/posts/manage',
      ),
  });
}

export function useManagedPost(id: string) {
  return useQuery({
    queryKey: ['club-manage-post', id],
    ...fresh,
    queryFn: async () =>
      readOrNull(await api.posts[':id'].edit.$get({ param: { id } }), 'GET /posts/:id/edit'),
  });
}

export function useManagedCompetitions(slug: string) {
  return useQuery({
    queryKey: ['club-manage-competitions', slug],
    ...fresh,
    queryFn: async () =>
      read(
        await api.clubs[':slug'].competitions.manage.$get({ param: { slug } }),
        'GET /clubs/:slug/competitions/manage',
      ),
  });
}

export function useManagedCompetition(id: string) {
  return useQuery({
    queryKey: ['club-manage-competition', id],
    ...fresh,
    queryFn: async () =>
      readOrNull(
        await api.competitions[':id'].manage.$get({ param: { id } }),
        'GET /competitions/:id/manage',
      ),
  });
}

/** Every entry, up to 20 pages, for the jury. */
export function useJuryEntries(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['club-manage-entries', id],
    enabled,
    ...fresh,
    queryFn: async () => {
      const first = await read(
        await api.competitions[':id'].entries.$get({ param: { id }, query: { page: '1' } }),
        'GET /competitions/:id/entries',
      );
      const items = [...first.items];
      for (let page = 2; page <= Math.min(first.pageCount, 20); page += 1) {
        const next = await read(
          await api.competitions[':id'].entries.$get({
            param: { id },
            query: { page: String(page) },
          }),
          'GET /competitions/:id/entries',
        );
        items.push(...next.items);
      }
      return items;
    },
  });
}

/** After any change in a club's management: its screens, and the pages that show it. */
export function refreshClubManagement(): Promise<void> {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      const key = String(query.queryKey[0]);
      return (
        key.startsWith('club') ||
        key.startsWith('competition') ||
        ['clubs', 'posts', 'post', 'home'].includes(key)
      );
    },
  });
}

/** The person's notifications, newest first (ROADMAP 8.8); always read fresh. */
export function useNotifications() {
  return useInfiniteQuery({
    queryKey: ['notifications'],
    meta: { persist: false },
    staleTime: 0,
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) =>
      read(
        await api.notifications.$get({
          query: { limit: '30', ...(pageParam ? { cursor: pageParam } : {}) },
        }),
        'GET /notifications',
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
}

export function refreshNotifications(): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: ['notifications'] });
}
