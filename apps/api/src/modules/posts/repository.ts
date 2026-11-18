import { and, desc, eq, isNotNull, isNull, lte, sql, type SQL } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { posts, profiles, user } from '../../db/schema';

export type Post = typeof posts.$inferSelect;
export type NewPost = typeof posts.$inferInsert;

export async function insertPost(db: Db, values: NewPost): Promise<Post> {
  const [row] = await db.insert(posts).values(values).returning();
  if (!row) throw new Error('post insert returned no row');
  return row;
}

export async function findPostBySlug(db: Db, slug: string): Promise<Post | undefined> {
  const [row] = await db.select().from(posts).where(eq(posts.slug, slug)).limit(1);
  return row;
}

export async function updatePostById(
  db: Db,
  id: string,
  values: Partial<NewPost>,
): Promise<Post | undefined> {
  const [row] = await db.update(posts).set(values).where(eq(posts.id, id)).returning();
  return row;
}

/** A post with what its byline needs. */
export interface PostForViewing {
  post: Post;
  /** null when the account is gone, or hidden (suspended, deletion pending). */
  author: { username: string; firstName: string; lastName: string } | null;
}

/** Pinned right now; never null, so it can stand in a row comparison. */
const pinnedNow = (now: Date) =>
  sql<boolean>`coalesce(${posts.pinnedUntil} > ${now.toISOString()}::timestamptz, false)`;

const columns = {
  post: posts,
  authorUsername: profiles.username,
  authorFirstName: profiles.firstName,
  authorLastName: profiles.lastName,
  authorStatus: user.status,
};

function toViewing(row: {
  post: Post;
  authorUsername: string | null;
  authorFirstName: string | null;
  authorLastName: string | null;
  authorStatus: string | null;
}): PostForViewing {
  const shown =
    row.authorStatus === 'active' &&
    row.authorUsername !== null &&
    row.authorFirstName !== null &&
    row.authorLastName !== null;
  return {
    post: row.post,
    author: shown
      ? {
          username: row.authorUsername ?? '',
          firstName: row.authorFirstName ?? '',
          lastName: row.authorLastName ?? '',
        }
      : null,
  };
}

/** One post by its address, whatever its state; the service decides who may see it. */
export async function findPostForViewing(
  db: Db,
  slug: string,
): Promise<PostForViewing | undefined> {
  const [row] = await db
    .select(columns)
    .from(posts)
    .leftJoin(user, eq(user.id, posts.authorId))
    .leftJoin(profiles, eq(profiles.userId, posts.authorId))
    .where(eq(posts.slug, slug))
    .limit(1);
  return row && toViewing(row);
}

/**
 * Where a feed page continues: after this (pinned, publishedAt, id). `publishedAt` is
 * Postgres's own text form, so microseconds survive the round trip.
 */
export interface FeedCursor {
  pinned: boolean;
  publishedAt: string;
  id: string;
}

export interface FeedOptions {
  type?: Post['type'];
  clubId?: string;
  featured?: boolean;
  after: FeedCursor | null;
  limit: number;
  now: Date;
  /** `featured`: the newest editor's choice first, no cursor (the home page's headline). */
  order?: 'feed' | 'featured';
}

/**
 * The magazine (ARCHITECTURE.md §8.7): public posts that are out and not deleted, those
 * pinned right now first, then the newest. Clubs arrive in ROADMAP 6.1: until a post's
 * club can be checked (active, not suspended), only platform editorials are listed.
 */
export async function listFeedPosts(
  db: Db,
  options: FeedOptions,
): Promise<(PostForViewing & { cursor: FeedCursor })[]> {
  const { after, limit, now } = options;
  const pinned = pinnedNow(now);
  const conditions: (SQL | undefined)[] = [
    eq(posts.status, 'published'),
    eq(posts.visibility, 'public'),
    isNull(posts.deletedAt),
    lte(posts.publishedAt, now),
    isNull(posts.clubId),
    options.type ? eq(posts.type, options.type) : undefined,
    options.clubId ? eq(posts.clubId, options.clubId) : undefined,
    options.featured === true ? isNotNull(posts.featuredAt) : undefined,
    options.featured === false ? isNull(posts.featuredAt) : undefined,
    after
      ? sql`(${pinned}, ${posts.publishedAt}, ${posts.id}) < (${after.pinned}, ${after.publishedAt}::timestamptz, ${after.id}::uuid)`
      : undefined,
  ];

  const rows = await db
    .select({
      ...columns,
      pinned,
      publishedAtText: sql<string>`${posts.publishedAt}::text`,
    })
    .from(posts)
    .leftJoin(user, eq(user.id, posts.authorId))
    .leftJoin(profiles, eq(profiles.userId, posts.authorId))
    .where(and(...conditions))
    .orderBy(
      ...(options.order === 'featured'
        ? [desc(posts.featuredAt), desc(posts.id)]
        : [desc(pinned), desc(posts.publishedAt), desc(posts.id)]),
    )
    .limit(limit);

  return rows.map((row) => ({
    ...toViewing(row),
    cursor: { pinned: row.pinned, publishedAt: row.publishedAtText, id: row.post.id },
  }));
}
