import type { ArtworkSummary, GallerySort, Medium, OwnArtwork } from '@tuval/shared';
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
