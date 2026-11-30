import {
  ASSIGNABLE_CLUB_ROLES,
  CACHE_TAG,
  clubRoleAbove,
  clubCacheTag,
  SCHOOL_TYPES,
  type AssignableClubRole,
  type ClubArtworkCandidates,
  type ClubArtworksPage,
  type ClubDetail,
  type ClubMemberStatus,
  type ClubMembersPage,
  type ClubPostsPage,
  type ClubRole,
  type ClubsPage,
  type JoinRequests,
  type SchoolType,
} from '@tuval/shared';
import { cache } from 'react';

import { api } from '@/lib/api';
import { CLUBS_PATH, clubPath } from '@/lib/club-paths';
import { requestCookieHeader } from '@/lib/session';

/**
 * Clubs on the web (ROADMAP 6.2): the directory /kulupler, the form /kulupler/yeni, a
 * club's page /kulupler/[slug] and its settings. The directory is the same for everyone
 * and shared through the data cache under the `clubs` tag. A club page depends on who
 * looks (private and pending clubs, members-only posts, the viewer's role), so with a
 * session the cookie is forwarded and nothing is shared; visitors share `club:{slug}`.
 */

const REVALIDATE_SECONDS = 60;
export const CLUBS_PAGE_SIZE = 24;
const MEMBERS_PAGE_SIZE = 48;

type Params = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

// --- the directory -------------------------------------------------------------------

export interface DirectoryFilters {
  q: string;
  city: string;
  schoolType: SchoolType | null;
}

/** `?q=&sehir=&tur=`; anything unexpected is no filter. */
export function parseDirectoryParams(params: Params): DirectoryFilters {
  const type = first(params.tur);
  return {
    q: (first(params.q) ?? '').trim().slice(0, 100),
    city: (first(params.sehir) ?? '').trim().slice(0, 80),
    schoolType: SCHOOL_TYPES.find((item) => item === type) ?? null,
  };
}

export function directoryQuery(filters: DirectoryFilters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.city) params.set('sehir', filters.city);
  if (filters.schoolType) params.set('tur', filters.schoolType);
  return params.toString();
}

export function directoryHref(filters: DirectoryFilters): string {
  const query = directoryQuery(filters);
  return query ? `${CLUBS_PATH}?${query}` : CLUBS_PATH;
}

/** A page of the directory, or an empty one when the API refused the filters (400). */
export async function loadDirectory(
  filters: DirectoryFilters,
  cursor: string | null,
): Promise<ClubsPage> {
  const res = await api.clubs.$get(
    {
      query: {
        limit: String(CLUBS_PAGE_SIZE),
        ...(filters.q ? { q: filters.q } : {}),
        ...(filters.city ? { city: filters.city } : {}),
        ...(filters.schoolType ? { schoolType: filters.schoolType } : {}),
        ...(cursor ? { cursor } : {}),
      },
    },
    { init: { next: { revalidate: REVALIDATE_SECONDS, tags: [CACHE_TAG.clubs] } } },
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 400) return { items: [], nextCursor: null };
  throw new Error(`GET /clubs failed with ${status}`);
}

// --- one club ------------------------------------------------------------------------

/** How a club's reads are fetched: as this viewer, or shared between visitors. */
async function readAs(slug: string) {
  const cookie = await requestCookieHeader();
  return cookie.includes('session_token')
    ? { headers: { cookie }, init: { cache: 'no-store' as const } }
    : { init: { next: { revalidate: REVALIDATE_SECONDS, tags: [clubCacheTag(slug)] } } };
}

/** The club, or null when there is none this viewer may see. Shared by metadata and page. */
export const loadClub = cache(async (slug: string): Promise<ClubDetail | null> => {
  const res = await api.clubs[':slug'].$get({ param: { slug } }, await readAs(slug));
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 404 || status === 400) return null;
  throw new Error(`GET /clubs/:slug failed with ${status}`);
});

export async function loadClubPosts(slug: string, page: number): Promise<ClubPostsPage> {
  const res = await api.clubs[':slug'].posts.$get(
    { param: { slug }, query: { page: String(page) } },
    await readAs(slug),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  // A page past the end, or one the API refuses: nothing there.
  if (status === 400 || status === 404) return { items: [], page, pageCount: 0 };
  throw new Error(`GET /clubs/:slug/posts failed with ${status}`);
}

/**
 * The first members (members and platform admins only; others get null). `banned`: the
 * people kept out, for the club's admins and owner (ROADMAP 6.4).
 */
export async function loadClubMembers(
  slug: string,
  memberStatus: ClubMemberStatus = 'active',
): Promise<ClubMembersPage | null> {
  const res = await api.clubs[':slug'].members.$get(
    { param: { slug }, query: { limit: String(MEMBERS_PAGE_SIZE), status: memberStatus } },
    await readAs(slug),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /clubs/:slug/members failed with ${status}`);
}

// --- the club page's tabs ------------------------------------------------------------

/** The tab's name in the URL (`?sekme=uyeler`) → what it shows. */
export const CLUB_TABS = ['paylasimlar', 'galeri', 'yarismalar', 'etkinlikler', 'uyeler'] as const;
export type ClubTab = (typeof CLUB_TABS)[number];

export function parseClubTab(params: Params): ClubTab {
  const value = first(params.sekme);
  return CLUB_TABS.find((tab) => tab === value) ?? 'paylasimlar';
}

/** `?sayfa=2`, the posts tab's page; anything else is the first. */
export function parseClubPage(params: Params): number {
  const value = Number(first(params.sayfa));
  return Number.isInteger(value) && value >= 1 && value <= 100 ? value : 1;
}

export function clubTabHref(slug: string, tab: ClubTab, page = 1): string {
  const params = new URLSearchParams();
  if (tab !== 'paylasimlar') params.set('sekme', tab);
  if (page > 1) params.set('sayfa', String(page));
  const query = params.toString();
  return query ? `${clubPath(slug)}?${query}` : clubPath(slug);
}

/** A page of the club's gallery (ROADMAP 6.6); empty past the end. */
export async function loadClubArtworks(slug: string, page: number): Promise<ClubArtworksPage> {
  const res = await api.clubs[':slug'].artworks.$get(
    { param: { slug }, query: { page: String(page) } },
    await readAs(slug),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 400 || status === 404) return { items: [], page, pageCount: 0 };
  throw new Error(`GET /clubs/:slug/artworks failed with ${status}`);
}

/** The member's own works that may go into the gallery; null for anyone else. */
export async function loadClubArtworkCandidates(
  slug: string,
): Promise<ClubArtworkCandidates | null> {
  const res = await api.clubs[':slug'].artworks.candidates.$get(
    { param: { slug } },
    await readAs(slug),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /clubs/:slug/artworks/candidates failed with ${status}`);
}

/** Waiting requests to join, for the club's admins and owner; null for anyone else. */
export async function loadJoinRequests(slug: string): Promise<JoinRequests | null> {
  const res = await api.clubs[':slug']['join-requests'].$get(
    { param: { slug } },
    await readAs(slug),
  );
  const status: number = res.status;
  if (res.status === 200) return res.json();
  if (status === 401 || status === 403 || status === 404) return null;
  throw new Error(`GET /clubs/:slug/join-requests failed with ${status}`);
}

/**
 * Whom a club role may act on (ARCHITECTURE.md §6): those below it, never the owner; and
 * the roles it may give. Mirrors the API's rules to offer only what will be allowed.
 */
export function assignableRoles(viewer: ClubRole | null, target: ClubRole): AssignableClubRole[] {
  if (viewer !== 'owner' && viewer !== 'admin') return [];
  if (target === 'owner' || !clubRoleAbove(viewer, target)) return [];
  return ASSIGNABLE_CLUB_ROLES.filter((role) => role === target || clubRoleAbove(viewer, role));
}

/** Editors, admins and the owner write the club's posts (ARCHITECTURE.md §6). */
export function canWriteClubPosts(role: ClubRole | null): boolean {
  return role === 'owner' || role === 'admin' || role === 'editor';
}

/** Admins and the owner change the club's settings (ARCHITECTURE.md §6). */
export function canManageClub(role: ClubRole | null): boolean {
  return role === 'owner' || role === 'admin';
}
