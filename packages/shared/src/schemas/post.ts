import { z } from 'zod';

import { artworkSummarySchema } from './artwork';
import { paginationQuerySchema, paginatedSchema } from './common';

// Club posts and platform editorials: the magazine (ARCHITECTURE.md §5.7, ROADMAP 5.1).
// This file holds the read side; writing arrives with the post editor (ROADMAP 6.5).

/** Display names live in the apps' i18n files. */
export const POST_TYPES = ['news', 'announcement', 'event', 'competition', 'results'] as const;
export type PostType = (typeof POST_TYPES)[number];

/** `members`: only the club's members see it, on the club page; never in the magazine. */
export const POST_VISIBILITIES = ['public', 'members'] as const;
export type PostVisibility = (typeof POST_VISIBILITIES)[number];

export const POST_STATUSES = ['draft', 'scheduled', 'published', 'archived'] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export const POST_TITLE_MAX = 140;
export const POST_EXCERPT_MAX = 280;

/**
 * Covers are cropped to one shape (a cover, not an artwork: CLAUDE.md), so lists can
 * lay them out before the file arrives.
 */
export const POST_COVER_SIZE = { width: 1600, height: 1000 } as const;

const isoDate = z.iso.datetime();

/** The person who wrote a post, as a byline shows them. */
export const postAuthorSchema = z.object({
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
});

/** The club a post comes from, as its byline shows it. */
export const postClubSchema = z.object({
  slug: z.string(),
  name: z.string(),
  logoUrl: z.url().nullable(),
});

export const postEventSchema = z.object({
  startsAt: isoDate,
  endsAt: isoDate.nullable(),
  location: z.string().nullable(),
});

/** A post in a list: the magazine, the home page, a club's posts tab. */
export const postSummarySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  type: z.enum(POST_TYPES),
  title: z.string(),
  excerpt: z.string().nullable(),
  /** Public URL of the cover, POST_COVER_SIZE; null when the post has none. */
  coverUrl: z.url().nullable(),
  publishedAt: isoDate,
  /** Pinned to the top of lists right now. */
  pinned: z.boolean(),
  /** Chosen by a platform editor. */
  featured: z.boolean(),
  /** null when the author's account no longer exists. */
  author: postAuthorSchema.nullable(),
  /** null: a platform editorial. */
  club: postClubSchema.nullable(),
  /** Only on `event` posts. */
  event: postEventSchema.nullable(),
  /** `members` only ever reaches the club's members, on the club page. */
  visibility: z.enum(POST_VISIBILITIES),
});
export type PostSummary = z.infer<typeof postSummarySchema>;

/** GET /posts/:slug */
export const postDetailSchema = postSummarySchema.extend({
  /** Rendered and sanitised on the server when the post was saved; safe to insert as is. */
  contentHtml: z.string(),
  /**
   * The works the post embeds that are in the public gallery now, for its placeholders
   * (`splitPostHtml`); a placeholder with no work here is left out.
   */
  artworks: z.array(artworkSummarySchema),
});
export type PostDetail = z.infer<typeof postDetailSchema>;

/** `?featured=true` / `false`, as a query string carries it. */
const queryBoolean = z.enum(['true', 'false']).transform((value) => value === 'true');

/** GET /posts: the magazine feed. */
export const postsQuerySchema = paginationQuerySchema.extend({
  type: z.enum(POST_TYPES).optional(),
  clubId: z.uuid().optional(),
  /** true: only posts a platform editor has chosen. */
  featured: queryBoolean.optional(),
});
export type PostsQuery = z.infer<typeof postsQuerySchema>;

export const postsPageSchema = paginatedSchema(postSummarySchema);
export type PostsPage = z.infer<typeof postsPageSchema>;

/**
 * A club page's posts tab (DESIGN.md §5.3): two large, then rows of three, paged with
 * "previous / next" rather than an endless scroll.
 */
export const CLUB_POSTS_PAGE_SIZE = 11;
/** Pages beyond this are not offered; older posts are in the magazine archive. */
export const CLUB_POSTS_MAX_PAGE = 100;

/** GET /clubs/:slug/posts */
export const clubPostsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(CLUB_POSTS_MAX_PAGE).default(1),
});
export type ClubPostsQuery = z.infer<typeof clubPostsQuerySchema>;

export const clubPostsPageSchema = z.object({
  items: z.array(postSummarySchema),
  page: z.number().int().min(1),
  /** 0 when the club has no posts the viewer may see. */
  pageCount: z.number().int().min(0),
});
export type ClubPostsPage = z.infer<typeof clubPostsPageSchema>;
