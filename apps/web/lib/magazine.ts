import {
  CACHE_TAG,
  type PostDetail,
  type PostsPage,
  type PostSummary,
  type PostType,
} from '@tuval/shared';
import { cache } from 'react';

import { api } from '@/lib/api';
import { MAGAZINE_PATH } from '@/lib/paths';
import { requestCookieHeader } from '@/lib/session';

/**
 * The magazine (ROADMAP 5.5): /magazin with a type filter in the URL (`?tur=haber`) and
 * /magazin/[slug]. Public posts are the same for every visitor, so no cookie is sent and
 * responses are shared through the Next.js data cache under POSTS_TAG. Members-only club
 * posts are read on club pages (ROADMAP 6.x), never here.
 */

/** Cache tag of magazine data; publishing or editing a post expires it (ROADMAP 5.7). */
export const POSTS_TAG = CACHE_TAG.posts;
const POSTS_REVALIDATE_SECONDS = 60;
const cached = { init: { next: { revalidate: POSTS_REVALIDATE_SECONDS, tags: [POSTS_TAG] } } };

export const MAGAZINE_PAGE_SIZE = 12;
/** Covers riding over the masthead (DESIGN.md §5.3). */
export const MAGAZINE_COVER_COUNT = 3;

/**
 * The type filter's tabs (DESIGN.md §5.3): its name in the URL → the post type. Competition
 * posts appear under "all"; competitions have their own page (ROADMAP 6.7).
 */
const TYPE_PARAM = {
  duyuru: 'announcement',
  haber: 'news',
  etkinlik: 'event',
  sonuclar: 'results',
} as const satisfies Record<string, PostType>;
export type TypeParam = keyof typeof TYPE_PARAM;
export const TYPE_PARAMS = Object.keys(TYPE_PARAM) as TypeParam[];

type Params = Record<string, string | string[] | undefined>;

/** `?tur=` read from the query string; anything else is "all". */
export function parseMagazineType(params: Params): TypeParam | null {
  const value = Array.isArray(params.tur) ? params.tur[0] : params.tur;
  return TYPE_PARAMS.find((type) => type === value) ?? null;
}

export function magazineHref(type: TypeParam | null): string {
  return type ? `${MAGAZINE_PATH}?tur=${type}` : MAGAZINE_PATH;
}

/** A page of the magazine feed: pinned posts first, then the newest. */
export async function loadPosts(
  type: TypeParam | null,
  cursor: string | null,
  limit = MAGAZINE_PAGE_SIZE,
): Promise<PostsPage> {
  const res = await api.posts.$get(
    {
      query: {
        limit: String(limit),
        ...(type ? { type: TYPE_PARAM[type] } : {}),
        ...(cursor ? { cursor } : {}),
      },
    },
    cached,
  );
  if (!res.ok) throw new Error(`GET /posts failed with ${res.status}`);
  return res.json();
}

/**
 * The masthead's covers: the editors' latest choices, topped up with the newest posts
 * that have a cover.
 */
export async function loadCovers(): Promise<PostSummary[]> {
  const [chosen, newest] = await Promise.all([
    api.posts.$get(
      { query: { featured: 'true', limit: String(MAGAZINE_COVER_COUNT * 2) } },
      cached,
    ),
    api.posts.$get({ query: { limit: String(MAGAZINE_COVER_COUNT * 3) } }, cached),
  ]);
  if (!chosen.ok || !newest.ok) throw new Error('GET /posts failed');
  const posts = [...(await chosen.json()).items, ...(await newest.json()).items];
  const covers: PostSummary[] = [];
  for (const post of posts) {
    if (post.coverUrl && !covers.some((cover) => cover.id === post.id)) covers.push(post);
  }
  return covers.slice(0, MAGAZINE_COVER_COUNT);
}

/** One post, or null when there is none to show (404). Shared by metadata and the page. */
export const loadPost = cache(async (slug: string): Promise<PostDetail | null> => {
  const shared = await readPost(slug, cached);
  if (shared !== null) return shared;
  // Not public: a members-only or private club's post, which its members open from the
  // club page (ROADMAP 6.2). Asked again as the viewer, outside the shared cache.
  const cookie = await requestCookieHeader();
  if (!cookie.includes('session_token')) return null;
  return readPost(slug, { headers: { cookie }, init: { cache: 'no-store' } });
});

async function readPost(
  slug: string,
  options: Parameters<(typeof api.posts)[':slug']['$get']>[1],
): Promise<PostDetail | null> {
  const res = await api.posts[':slug'].$get({ param: { slug } }, options);
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 404 || status === 400) return null;
  throw new Error(`GET /posts/:slug failed with ${status}`);
}
