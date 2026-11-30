import { z } from 'zod';

import { artworkSummarySchema } from './artwork';
import { paginationQuerySchema, paginatedSchema } from './common';
import { PROFILE_MEDIA_MAX_BYTES, PROFILE_MEDIA_TYPES } from './media';

// Club posts and platform editorials: the magazine (ARCHITECTURE.md §5.7, ROADMAP 5.1).
// The read side first; the writing side (ROADMAP 6.5) below.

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
  /** `competition` and `results` posts: the competition they present (ROADMAP 6.7). */
  competitionSlug: z.string().nullable(),
  /** `event` posts written by a live event: the event, to join it (ROADMAP 11.1). */
  liveEventSlug: z.string().nullable(),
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

// ── Writing (ROADMAP 6.5, ARCHITECTURE.md §8.5) ─────────────────────────────────────────

/** What a club writes by hand; `competition` and `results` posts come from competitions (6.7). */
export const CLUB_POST_TYPES = ['news', 'announcement', 'event'] as const;
export type ClubPostType = (typeof CLUB_POST_TYPES)[number];

export const POST_EVENT_LOCATION_MAX = 200;
/** Pinning lasts a week or a month; it can be lifted any time. */
export const POST_PIN_DAYS = [7, 30] as const;
/** A post is scheduled at most this far ahead. */
export const POST_SCHEDULE_MAX_DAYS = 365;
/** The editor saves this long after the last change (§8.5). */
export const POST_AUTOSAVE_MS = 5000;
/** The management list shows this many posts, last changed first. */
export const MANAGED_POSTS_LISTED = 100;

const postTitle = z.string().trim().min(1).max(POST_TITLE_MAX);

/** POST /clubs/:slug/posts: a new draft, written further in the editor. */
export const createClubPostSchema = z.object({
  type: z.enum(CLUB_POST_TYPES),
  title: postTitle,
});
export type CreateClubPostInput = z.infer<typeof createClubPostSchema>;

export const postEventInputSchema = z
  .object({
    startsAt: isoDate,
    endsAt: isoDate.nullable(),
    location: z.string().trim().max(POST_EVENT_LOCATION_MAX).nullable(),
  })
  .refine((event) => event.endsAt === null || event.endsAt >= event.startsAt, {
    message: 'The event ends before it starts',
    path: ['endsAt'],
  });

/**
 * PATCH /posts/:id: what changed since the editor loaded the post. `expectedUpdatedAt` is
 * the version it edits: someone else's save in between answers CONFLICT, nothing is lost.
 * `content` is checked against `postContentSchema` by the API (it is large and recursive).
 */
export const updatePostSchema = z.object({
  expectedUpdatedAt: isoDate,
  type: z.enum(CLUB_POST_TYPES).optional(),
  title: postTitle.optional(),
  excerpt: z.string().trim().max(POST_EXCERPT_MAX).nullable().optional(),
  content: z.record(z.string(), z.unknown()).optional(),
  visibility: z.enum(POST_VISIBILITIES).optional(),
  /** null: no event details (or not an event). */
  event: postEventInputSchema.nullable().optional(),
  /** null takes the cover away. */
  cover: z.null().optional(),
});
export type UpdatePostInput = z.infer<typeof updatePostSchema>;

/** POST /posts/:id/schedule */
export const schedulePostSchema = z.object({ publishAt: isoDate });
export type SchedulePostInput = z.infer<typeof schedulePostSchema>;

/** POST /posts/:id/pin: null lifts the pin. */
export const pinPostSchema = z.object({
  days: z.union([z.literal(7), z.literal(30)]).nullable(),
});
export type PinPostInput = z.infer<typeof pinPostSchema>;

/** A post as its writers see it in the management list. */
export const managedPostSummarySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  type: z.enum(POST_TYPES),
  title: z.string(),
  status: z.enum(POST_STATUSES),
  visibility: z.enum(POST_VISIBILITIES),
  /** When a scheduled post goes out. */
  publishAt: isoDate.nullable(),
  publishedAt: isoDate.nullable(),
  /** Until when it is pinned; null when it is not pinned now. */
  pinnedUntil: isoDate.nullable(),
  updatedAt: isoDate,
  author: postAuthorSchema.nullable(),
});
export type ManagedPostSummary = z.infer<typeof managedPostSummarySchema>;

/** GET /clubs/:slug/posts/manage */
export const managedPostsSchema = z.object({ items: z.array(managedPostSummarySchema) });
export type ManagedPosts = z.infer<typeof managedPostsSchema>;

/** GET /posts/:id: everything the editor and the preview need. */
export const managedPostSchema = managedPostSummarySchema.extend({
  excerpt: z.string().nullable(),
  coverUrl: z.url().nullable(),
  /** Tiptap JSON. */
  content: z.record(z.string(), z.unknown()),
  /** As readers will get it: rendered and sanitised on the last save. */
  contentHtml: z.string(),
  event: postEventSchema.nullable(),
  club: postClubSchema,
  /** The embedded works in the public gallery now, for the preview. */
  artworks: z.array(artworkSummarySchema),
});
export type ManagedPost = z.infer<typeof managedPostSchema>;

/** A post's cover, or an image placed in its text. */
export const POST_MEDIA_PURPOSES = ['cover', 'image'] as const;
export type PostMediaPurpose = (typeof POST_MEDIA_PURPOSES)[number];

/** POST /posts/:id/media/upload-url: the same types and size as profile images. */
export const postMediaUploadRequestSchema = z.object({
  purpose: z.enum(POST_MEDIA_PURPOSES),
  mime: z.enum(PROFILE_MEDIA_TYPES),
  bytes: z.number().int().min(1).max(PROFILE_MEDIA_MAX_BYTES),
});
export type PostMediaUploadRequest = z.infer<typeof postMediaUploadRequestSchema>;

/** POST /posts/:id/media/complete */
export const postMediaCompleteSchema = z.object({
  purpose: z.enum(POST_MEDIA_PURPOSES),
  key: z.string().min(1).max(200),
});
export type PostMediaCompleteInput = z.infer<typeof postMediaCompleteSchema>;

/** The image's public address; a cover is also set on the post (`updatedAt` moves on). */
export const postMediaResultSchema = z.object({ url: z.url(), updatedAt: isoDate });
export type PostMediaResult = z.infer<typeof postMediaResultSchema>;
