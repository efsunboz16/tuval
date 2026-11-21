import { and, count, desc, eq, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { MANAGED_POSTS_LISTED } from '@tuval/shared';

import type { Db } from '../../db/client';
import { clubs, posts, profiles, user } from '../../db/schema';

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

/** The club a post comes from, as the rules and its byline need it. */
export interface PostClub {
  id: string;
  slug: string;
  name: string;
  logoKey: string | null;
  status: (typeof clubs.$inferSelect)['status'];
  visibility: (typeof clubs.$inferSelect)['visibility'];
  deleted: boolean;
}

/** A post with what its byline needs. */
export interface PostForViewing {
  post: Post;
  /** null when the account is gone, or hidden (suspended, deletion pending). */
  author: { username: string; firstName: string; lastName: string } | null;
  /** null for platform editorials. */
  club: PostClub | null;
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
  club: {
    id: clubs.id,
    slug: clubs.slug,
    name: clubs.name,
    logoKey: clubs.logoKey,
    status: clubs.status,
    visibility: clubs.visibility,
    deletedAt: clubs.deletedAt,
  },
};

function toViewing(row: {
  post: Post;
  authorUsername: string | null;
  authorFirstName: string | null;
  authorLastName: string | null;
  authorStatus: string | null;
  club: {
    id: string;
    slug: string;
    name: string;
    logoKey: string | null;
    status: PostClub['status'];
    visibility: PostClub['visibility'];
    deletedAt: Date | null;
  } | null;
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
    club: row.club
      ? {
          id: row.club.id,
          slug: row.club.slug,
          name: row.club.name,
          logoKey: row.club.logoKey,
          status: row.club.status,
          visibility: row.club.visibility,
          deleted: row.club.deletedAt !== null,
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
    .leftJoin(clubs, eq(clubs.id, posts.clubId))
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
  /** `clubs`: only club posts (the home page's "from the clubs"). */
  source?: 'all' | 'clubs';
  featured?: boolean;
  after: FeedCursor | null;
  limit: number;
  now: Date;
  /** `featured`: the newest editor's choice first, no cursor (the home page's headline). */
  order?: 'feed' | 'featured';
}

/**
 * The magazine (ARCHITECTURE.md §8.7): public posts that are out and not deleted, those
 * pinned right now first, then the newest. Club posts come from listed clubs only
 * (active, public, not deleted): a private or pending club does not reach the magazine.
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
    or(
      isNull(posts.clubId),
      and(eq(clubs.status, 'active'), eq(clubs.visibility, 'public'), isNull(clubs.deletedAt)),
    ),
    options.source === 'clubs' ? isNotNull(posts.clubId) : undefined,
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
    .leftJoin(clubs, eq(clubs.id, posts.clubId))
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

/**
 * A club page's posts (ROADMAP 6.2): out and not deleted, pinned first, then the newest.
 * `includeMembers` adds the members-only posts; the service decides who gets them.
 */
export async function listClubPostsPage(
  db: Db,
  clubId: string,
  options: { includeMembers: boolean; now: Date; offset: number; limit: number },
): Promise<{ rows: PostForViewing[]; total: number }> {
  const { now } = options;
  const where = and(
    eq(posts.clubId, clubId),
    eq(posts.status, 'published'),
    isNull(posts.deletedAt),
    lte(posts.publishedAt, now),
    options.includeMembers ? undefined : eq(posts.visibility, 'public'),
  );
  const pinned = pinnedNow(now);
  const rows = await db
    .select(columns)
    .from(posts)
    .leftJoin(user, eq(user.id, posts.authorId))
    .leftJoin(profiles, eq(profiles.userId, posts.authorId))
    .leftJoin(clubs, eq(clubs.id, posts.clubId))
    .where(where)
    .orderBy(desc(pinned), desc(posts.publishedAt), desc(posts.id))
    .offset(options.offset)
    .limit(options.limit);
  const [counted] = await db.select({ total: count() }).from(posts).where(where);
  return { rows: rows.map(toViewing), total: counted?.total ?? 0 };
}

// ── Writing (ROADMAP 6.5) ────────────────────────────────────────────────────────────────

/** A post that is not deleted, by id: what its writers act on. */
export async function findLivePostById(db: Db, id: string): Promise<Post | undefined> {
  const [row] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, id), isNull(posts.deletedAt)))
    .limit(1);
  return row;
}

/** The club's posts in every state, as its writers see them: last changed first. */
export async function listManagedPosts(db: Db, clubId: string): Promise<PostForViewing[]> {
  const rows = await db
    .select(columns)
    .from(posts)
    .leftJoin(user, eq(user.id, posts.authorId))
    .leftJoin(profiles, eq(profiles.userId, posts.authorId))
    .leftJoin(clubs, eq(clubs.id, posts.clubId))
    .where(and(eq(posts.clubId, clubId), isNull(posts.deletedAt)))
    .orderBy(desc(posts.updatedAt), desc(posts.id))
    .limit(MANAGED_POSTS_LISTED);
  return rows.map(toViewing);
}

/** One post with its byline, by id, not deleted. */
export async function findManagedPost(db: Db, id: string): Promise<PostForViewing | undefined> {
  const [row] = await db
    .select(columns)
    .from(posts)
    .leftJoin(user, eq(user.id, posts.authorId))
    .leftJoin(profiles, eq(profiles.userId, posts.authorId))
    .leftJoin(clubs, eq(clubs.id, posts.clubId))
    .where(and(eq(posts.id, id), isNull(posts.deletedAt)))
    .limit(1);
  return row && toViewing(row);
}

/**
 * Changes a post only if nobody saved it since `expected` (the editor's version), so two
 * writers never overwrite each other unnoticed. Compared at millisecond precision, the
 * precision the version travels with. Undefined when the post moved on (or is gone).
 */
export async function updatePostIfUnchanged(
  db: Db,
  id: string,
  expected: Date,
  values: Partial<NewPost>,
): Promise<Post | undefined> {
  const [row] = await db
    .update(posts)
    .set(values)
    .where(
      and(
        eq(posts.id, id),
        isNull(posts.deletedAt),
        sql`date_trunc('milliseconds', ${posts.updatedAt}) = ${expected.toISOString()}::timestamptz`,
      ),
    )
    .returning();
  return row;
}

/**
 * Publishes the scheduled posts whose time has come (one, or all of them). Two single
 * statements: first the posts going out for the first time (they take their scheduled
 * time as their date), then those put out before and taken back (they keep their first
 * date). A post published twice at once is published once, and a post taken back or
 * rescheduled meanwhile is left alone.
 */
export async function publishDuePosts(
  db: Db,
  now: Date,
  postId?: string,
): Promise<{ first: Post[]; again: Post[] }> {
  const due = and(
    eq(posts.status, 'scheduled'),
    isNull(posts.deletedAt),
    lte(posts.publishAt, now),
    postId ? eq(posts.id, postId) : undefined,
  );
  const first = await db
    .update(posts)
    .set({
      status: 'published',
      publishedAt: sql`${posts.publishAt}`,
      publishAt: null,
      updatedAt: now,
    })
    .where(and(due, isNull(posts.publishedAt)))
    .returning();
  const again = await db
    .update(posts)
    .set({ status: 'published', publishAt: null, updatedAt: now })
    .where(due)
    .returning();
  return { first, again };
}
