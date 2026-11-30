import {
  CLUB_POSTS_PAGE_SIZE,
  postArtworkIds,
  type ClubPostsPage,
  type ClubPostsQuery,
  type PostDetail,
  type PostsPage,
  type PostsQuery,
  type PostSummary,
} from '@tuval/shared';
import { z } from 'zod';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import { AppError } from '../../lib/errors';
import { can, type PostResource } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { listPublicWorksByIds } from '../artworks/public-works';
import { findLiveEventById } from '../live-events/repository';
import { findCompetitionById } from '../competitions/repository';
import { toSummaries } from '../artworks/service';
import { findMembership } from '../clubs/repository';
import { visibleClub } from '../clubs/service';
import {
  findPostForViewing,
  listClubPostsPage,
  listFeedPosts,
  type FeedCursor,
  type PostForViewing,
} from './repository';

/**
 * Reading the magazine (ROADMAP 5.1). Who sees a post is `post.view` in permissions.ts;
 * a post the viewer may not see answers 404, so its existence does not leak.
 */

/**
 * The post as the rules see it. `viewerIsMember` is only looked up where it matters (a
 * single post's page); lists hold public posts of listed clubs, which need no membership.
 */
function resourceOf({ post, club }: PostForViewing, viewerIsMember = false): PostResource {
  return {
    type: 'post',
    clubId: post.clubId,
    visibility: post.visibility,
    status: post.status,
    publishedAt: post.publishedAt,
    deleted: post.deletedAt !== null,
    ...(club
      ? {
          clubActive: club.status === 'active' && !club.deleted,
          clubPublic: club.visibility === 'public',
          viewerIsMember,
        }
      : {}),
  };
}

/** Whether the actor is an active member of the post's club. */
async function isMemberOf(db: Db, actor: Actor | null, found: PostForViewing): Promise<boolean> {
  if (!actor || !found.club) return false;
  const membership = await findMembership(db, found.club.id, actor.userId);
  return membership?.status === 'active';
}

function toSummary({ post, author, club }: PostForViewing, now: Date): PostSummary {
  // Only reached for posts `post.view` allowed, which are all published.
  const publishedAt = post.publishedAt ?? post.createdAt;
  return {
    id: post.id,
    slug: post.slug,
    type: post.type,
    title: post.title,
    excerpt: post.excerpt,
    coverUrl: publicAssetUrl(post.coverKey),
    publishedAt: publishedAt.toISOString(),
    pinned: post.pinnedUntil !== null && post.pinnedUntil > now,
    featured: post.featuredAt !== null,
    author,
    club: club ? { slug: club.slug, name: club.name, logoUrl: publicAssetUrl(club.logoKey) } : null,
    event:
      post.type === 'event' && post.eventStartsAt
        ? {
            startsAt: post.eventStartsAt.toISOString(),
            endsAt: post.eventEndsAt?.toISOString() ?? null,
            location: post.eventLocation,
          }
        : null,
    visibility: post.visibility,
  };
}

function encodeCursor(cursor: FeedCursor): string {
  return Buffer.from(JSON.stringify([cursor.pinned, cursor.publishedAt, cursor.id])).toString(
    'base64url',
  );
}

/** A cursor this endpoint did not make reads as "start over"; it never errors. */
function decodeCursor(value: string | undefined): FeedCursor | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      typeof parsed[0] === 'boolean' &&
      typeof parsed[1] === 'string' &&
      parsed[1].length <= 40 &&
      !Number.isNaN(Date.parse(parsed[1])) &&
      typeof parsed[2] === 'string' &&
      z.uuid().safeParse(parsed[2]).success
    ) {
      return { pinned: parsed[0], publishedAt: parsed[1], id: parsed[2] };
    }
  } catch {
    // Not ours.
  }
  return null;
}

/** GET /posts: the magazine, pinned posts first, then the newest. */
export async function listPosts(
  db: Db,
  actor: Actor | null,
  query: PostsQuery,
  now = new Date(),
): Promise<PostsPage> {
  const rows = await listFeedPosts(db, {
    type: query.type,
    clubId: query.clubId,
    featured: query.featured,
    after: decodeCursor(query.cursor),
    limit: query.limit + 1,
    now,
  });
  const page = rows.slice(0, query.limit);
  // The query already holds to the rules; checking each row keeps the matrix the one source.
  const items = page
    .filter((row) => can(actor, 'post.view', resourceOf(row)))
    .map((row) => toSummary(row, now));
  const last = page.at(-1);
  return {
    items,
    nextCursor: rows.length > query.limit && last ? encodeCursor(last.cursor) : null,
  };
}

/**
 * GET /clubs/:slug/posts: the club page's tab. Members (and platform admins) also see the
 * members-only posts; a club the viewer may not see answers 404 like the club itself.
 */
export async function listClubPosts(
  db: Db,
  actor: Actor | null,
  slug: string,
  query: ClubPostsQuery,
  now = new Date(),
): Promise<ClubPostsPage> {
  const { club, resource } = await visibleClub(db, actor, slug);
  const { rows, total } = await listClubPostsPage(db, club.id, {
    includeMembers: can(actor, 'club.posts.view-members', resource),
    now,
    offset: (query.page - 1) * CLUB_POSTS_PAGE_SIZE,
    limit: CLUB_POSTS_PAGE_SIZE,
  });
  const viewerIsMember = resource.viewerRole !== null;
  return {
    items: rows
      .filter((row) => can(actor, 'post.view', resourceOf(row, viewerIsMember)))
      .map((row) => toSummary(row, now)),
    page: query.page,
    pageCount: Math.ceil(total / CLUB_POSTS_PAGE_SIZE),
  };
}

/**
 * GET /posts/:slug, with the works it embeds that are in the public gallery now: an
 * embed never shows a work its artist has since hidden.
 */
/** A post the actor may see, or NOT_FOUND. Reports use it (ROADMAP 6.9). */
export async function viewablePost(
  db: Db,
  actor: Actor | null,
  slug: string,
): Promise<PostForViewing> {
  const found = await findPostForViewing(db, slug);
  if (!found || !can(actor, 'post.view', resourceOf(found, await isMemberOf(db, actor, found)))) {
    throw new AppError('NOT_FOUND', 'Post not found');
  }
  return found;
}

export async function getPost(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  slug: string,
  now = new Date(),
): Promise<PostDetail> {
  const found = await viewablePost(db, actor, slug);
  return {
    ...toSummary(found, now),
    contentHtml: found.post.contentHtml,
    artworks: await toSummaries(
      db,
      storage,
      await listPublicWorksByIds(db, postArtworkIds(found.post.content)),
    ),
    competitionSlug: found.post.competitionId
      ? ((await findCompetitionById(db, found.post.competitionId))?.slug ?? null)
      : null,
    liveEventSlug: found.post.liveEventId
      ? ((await findLiveEventById(db, found.post.liveEventId))?.slug ?? null)
      : null,
  };
}

/** How many stories the home page lists beside the headline. */
export const HOME_MAGAZINE_SIZE = 4;
/** How many club posts the home page's "from the clubs" lists. */
export const HOME_CLUB_POSTS_SIZE = 3;

/**
 * The home page's magazine (ARCHITECTURE.md §8.7): the headline is the post an editor
 * chose last, or the newest one if none was chosen; then the next stories, pinned first.
 * "From the clubs" is the newest club posts not already shown above.
 */
export async function getMagazineFront(
  db: Db,
  now = new Date(),
): Promise<{ headline: PostSummary | null; magazine: PostSummary[]; clubPosts: PostSummary[] }> {
  const visible = (rows: PostForViewing[]) =>
    rows.filter((row) => can(null, 'post.view', resourceOf(row))).map((row) => toSummary(row, now));

  const [chosenRows, feedRows, clubRows] = await Promise.all([
    listFeedPosts(db, { featured: true, after: null, limit: 1, now, order: 'featured' }),
    listFeedPosts(db, { after: null, limit: HOME_MAGAZINE_SIZE + 1, now }),
    listFeedPosts(db, {
      source: 'clubs',
      after: null,
      limit: HOME_CLUB_POSTS_SIZE + HOME_MAGAZINE_SIZE + 1,
      now,
    }),
  ]);
  const [chosen] = visible(chosenRows);
  const feed = visible(feedRows);
  const headline = chosen ?? feed[0] ?? null;
  const magazine = feed.filter((post) => post.id !== headline?.id).slice(0, HOME_MAGAZINE_SIZE);
  const shown = new Set([headline?.id, ...magazine.map((post) => post.id)]);
  return {
    headline,
    magazine,
    clubPosts: visible(clubRows)
      .filter((post) => !shown.has(post.id))
      .slice(0, HOME_CLUB_POSTS_SIZE),
  };
}
