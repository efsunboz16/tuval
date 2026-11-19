import {
  postArtworkIds,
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
import { toSummaries } from '../artworks/service';
import {
  findPostForViewing,
  listFeedPosts,
  type FeedCursor,
  type Post,
  type PostForViewing,
} from './repository';

/**
 * Reading the magazine (ROADMAP 5.1). Who sees a post is `post.view` in permissions.ts;
 * a post the viewer may not see answers 404, so its existence does not leak.
 */

/**
 * The post as the rules see it. Clubs arrive in ROADMAP 6.1; until then a club's state
 * and the viewer's membership are unknown, and `post.view` keeps club posts hidden.
 */
function resourceOf(post: Post): PostResource {
  return {
    type: 'post',
    clubId: post.clubId,
    visibility: post.visibility,
    status: post.status,
    publishedAt: post.publishedAt,
    deleted: post.deletedAt !== null,
  };
}

function toSummary({ post, author }: PostForViewing, now: Date): PostSummary {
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
    club: null,
    event:
      post.type === 'event' && post.eventStartsAt
        ? {
            startsAt: post.eventStartsAt.toISOString(),
            endsAt: post.eventEndsAt?.toISOString() ?? null,
            location: post.eventLocation,
          }
        : null,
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
    .filter((row) => can(actor, 'post.view', resourceOf(row.post)))
    .map((row) => toSummary(row, now));
  const last = page.at(-1);
  return {
    items,
    nextCursor: rows.length > query.limit && last ? encodeCursor(last.cursor) : null,
  };
}

/**
 * GET /posts/:slug, with the works it embeds that are in the public gallery now: an
 * embed never shows a work its artist has since hidden.
 */
export async function getPost(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  slug: string,
  now = new Date(),
): Promise<PostDetail> {
  const found = await findPostForViewing(db, slug);
  if (!found || !can(actor, 'post.view', resourceOf(found.post))) {
    throw new AppError('NOT_FOUND', 'Post not found');
  }
  return {
    ...toSummary(found, now),
    visibility: found.post.visibility,
    contentHtml: found.post.contentHtml,
    artworks: await toSummaries(
      db,
      storage,
      await listPublicWorksByIds(db, postArtworkIds(found.post.content)),
    ),
  };
}

/** How many stories the home page lists beside the headline. */
export const HOME_MAGAZINE_SIZE = 4;

/**
 * The home page's magazine (ARCHITECTURE.md §8.7): the headline is the post an editor
 * chose last, or the newest one if none was chosen; then the next stories, pinned first.
 */
export async function getMagazineFront(
  db: Db,
  now = new Date(),
): Promise<{ headline: PostSummary | null; magazine: PostSummary[] }> {
  const visible = (rows: PostForViewing[]) =>
    rows
      .filter((row) => can(null, 'post.view', resourceOf(row.post)))
      .map((row) => toSummary(row, now));

  const [chosen] = visible(
    await listFeedPosts(db, { featured: true, after: null, limit: 1, now, order: 'featured' }),
  );
  const feed = visible(
    await listFeedPosts(db, { after: null, limit: HOME_MAGAZINE_SIZE + 1, now }),
  );
  const headline = chosen ?? feed[0] ?? null;
  return {
    headline,
    magazine: feed.filter((post) => post.id !== headline?.id).slice(0, HOME_MAGAZINE_SIZE),
  };
}
