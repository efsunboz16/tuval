import {
  EMPTY_POST_CONTENT,
  POST_PIN_DAYS,
  POST_SCHEDULE_MAX_DAYS,
  postArtworkIds,
  postContentSchema,
  slugWithId,
  type CreateClubPostInput,
  type ManagedPost,
  type ManagedPostSummary,
  type ManagedPosts,
  type PinPostInput,
  type SchedulePostInput,
  type UpdatePostInput,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import type { JobQueue } from '../../lib/jobs';
import { AppError } from '../../lib/errors';
import type { ClubAction } from '../../lib/permissions';
import type { Logger } from '../../lib/logger';
import { assertCan } from '../../lib/permissions';
import { uniqueViolation } from '../../lib/pg-errors';
import { renderPostHtml } from '../../lib/post-html';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { postImagePrefix } from '../../lib/storage-keys';
import { listPublicWorksByIds } from '../artworks/public-works';
import { toSummaries } from '../artworks/service';
import { findClubById, type Club } from '../clubs/repository';
import { notifyPostPublished } from '../notifications/notify';
import { clubFor, listed, visibleClub } from '../clubs/service';
import {
  findLivePostById,
  findManagedPost,
  insertPost,
  listManagedPosts,
  publishDuePosts,
  updatePostIfUnchanged,
  type NewPost,
  type Post,
  type PostForViewing,
} from './repository';

/**
 * Writing a club's posts (ROADMAP 6.5, ARCHITECTURE.md §8.5): the club's editors, admins
 * and owner draft (`club.post.draft`), and put out, schedule, pin or take back
 * (`club.post.publish`). Content is the editor's JSON, checked and rendered to sanitised
 * HTML on every save. Editing changes nothing for readers until the post is out; a post
 * that is out shows each save at once.
 */

const SLUG_ATTEMPTS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The club and the post, after checking `action` for this actor; 404 for posts it may not see. */
async function postFor(db: Db, actor: Actor | null, postId: string, action: ClubAction) {
  const post = await findLivePostById(db, postId);
  // Platform editorials are written elsewhere (/editorial/posts).
  const club = post?.clubId ? await findClubById(db, post.clubId) : undefined;
  if (!post || !club) throw new AppError('NOT_FOUND', 'Post not found');
  const found = await visibleClub(db, actor, club.slug);
  assertCan(actor, action, found.resource);
  return { post, club: found.club, actor };
}

/** For the editor's own calls (uploads): the post, its club and its writer. */
export async function postForWriting(db: Db, actor: Actor | null, postId: string) {
  const found = await postFor(db, actor, postId, 'club.post.draft');
  // `competition` and `results` posts take their cover from their competition (ROADMAP 6.7).
  if (found.post.type === 'competition' || found.post.type === 'results') {
    throw new AppError('FORBIDDEN', 'This post is written by its competition');
  }
  return found;
}

/** In the magazine: out, public, from a listed club. */
export function inMagazine(post: Post, club: Club): boolean {
  return post.status === 'published' && post.visibility === 'public' && listed(club);
}

/** Readers see a change when the post is out before or after it. */
function notifyIfOut(revalidator: Revalidator, before: Post, after: Post, club: Club) {
  if (before.status !== 'published' && after.status !== 'published') return;
  revalidator.notify({
    type: 'post',
    clubSlug: club.slug,
    inMagazine: inMagazine(before, club) || inMagazine(after, club),
  });
}

/** Only this post's own uploads may be shown in its text. */
function ownImage(postId: string) {
  const prefix = publicAssetUrl(postImagePrefix(postId)) ?? '';
  return (src: string) =>
    src.startsWith(prefix) && /^[0-9a-f]{8}\.webp$/.test(src.slice(prefix.length));
}

function toManagedSummary({ post, author }: PostForViewing, now: Date): ManagedPostSummary {
  return {
    id: post.id,
    slug: post.slug,
    type: post.type,
    title: post.title,
    status: post.status,
    visibility: post.visibility,
    publishAt: post.status === 'scheduled' ? (post.publishAt?.toISOString() ?? null) : null,
    publishedAt: post.publishedAt?.toISOString() ?? null,
    pinnedUntil: post.pinnedUntil && post.pinnedUntil > now ? post.pinnedUntil.toISOString() : null,
    updatedAt: post.updatedAt.toISOString(),
    author,
  };
}

async function toManaged(
  db: Db,
  storage: Storage,
  postId: string,
  now: Date,
): Promise<ManagedPost> {
  const found = await findManagedPost(db, postId);
  if (!found?.club) throw new AppError('NOT_FOUND', 'Post not found');
  const { post, club } = found;
  return {
    ...toManagedSummary(found, now),
    excerpt: post.excerpt,
    coverUrl: publicAssetUrl(post.coverKey),
    content: post.content,
    contentHtml: post.contentHtml,
    event: post.eventStartsAt
      ? {
          startsAt: post.eventStartsAt.toISOString(),
          endsAt: post.eventEndsAt?.toISOString() ?? null,
          location: post.eventLocation,
        }
      : null,
    club: { slug: club.slug, name: club.name, logoUrl: publicAssetUrl(club.logoKey) },
    artworks: await toSummaries(
      db,
      storage,
      await listPublicWorksByIds(db, postArtworkIds(post.content)),
    ),
  };
}

/** POST /clubs/:slug/posts: a new, empty draft with its type and title. */
export async function createClubPost(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  slug: string,
  input: CreateClubPostInput,
  now = new Date(),
): Promise<ManagedPost> {
  const { club, actor: writer } = await clubFor(db, actor, slug, 'club.post.draft');
  for (let attempt = 1; ; attempt += 1) {
    try {
      const post = await insertPost(db, {
        clubId: club.id,
        authorId: writer.userId,
        type: input.type,
        title: input.title,
        slug: slugWithId(input.title),
        content: EMPTY_POST_CONTENT,
        contentHtml: '',
        // Members-only posts are a choice made in the editor.
        visibility: 'public',
        status: 'draft',
        createdAt: now,
        updatedAt: now,
      });
      return await toManaged(db, storage, post.id, now);
    } catch (error) {
      if (uniqueViolation(error) === 'posts_slug_unique' && attempt < SLUG_ATTEMPTS) continue;
      throw error;
    }
  }
}

/** GET /clubs/:slug/posts/manage: every post of the club, drafts too, for its writers. */
export async function listManagedClubPosts(
  db: Db,
  actor: Actor | null,
  slug: string,
  now = new Date(),
): Promise<ManagedPosts> {
  const { club } = await clubFor(db, actor, slug, 'club.post.draft');
  const rows = await listManagedPosts(db, club.id);
  return { items: rows.map((row) => toManagedSummary(row, now)) };
}

/** GET /posts/:id/edit: the post for the editor and the preview. */
export async function getManagedPost(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  postId: string,
  now = new Date(),
): Promise<ManagedPost> {
  await postFor(db, actor, postId, 'club.post.draft');
  return toManaged(db, storage, postId, now);
}

function conflict(): never {
  throw new AppError('CONFLICT', 'Someone else saved this post meanwhile; load it again');
}

/** PATCH /posts/:id: the editor's save, every few seconds while writing. */
export async function updatePost(
  db: Db,
  storage: Storage,
  revalidator: Revalidator,
  actor: Actor | null,
  postId: string,
  input: UpdatePostInput,
  now = new Date(),
): Promise<ManagedPost> {
  const { post, club } = await postFor(db, actor, postId, 'club.post.draft');
  // `competition` and `results` posts belong to their competition (ROADMAP 6.7).
  if (post.type === 'competition' || post.type === 'results') {
    throw new AppError('FORBIDDEN', 'This post is written by its competition');
  }

  const values: Partial<NewPost> = { updatedAt: now };
  if (input.type !== undefined) values.type = input.type;
  if (input.title !== undefined) values.title = input.title;
  if (input.excerpt !== undefined) values.excerpt = input.excerpt || null;
  if (input.visibility !== undefined) values.visibility = input.visibility;
  if (input.cover === null) values.coverKey = null;
  if (input.event !== undefined) {
    values.eventStartsAt = input.event ? new Date(input.event.startsAt) : null;
    values.eventEndsAt = input.event?.endsAt ? new Date(input.event.endsAt) : null;
    values.eventLocation = input.event?.location || null;
  }
  if (input.content !== undefined) {
    const parsed = postContentSchema.safeParse(input.content);
    if (!parsed.success) {
      throw new AppError('POST_CONTENT_INVALID', 'The content is not one the editor makes', {
        issues: parsed.error.issues.slice(0, 5).map((issue) => issue.message),
      });
    }
    values.content = parsed.data;
    values.contentHtml = renderPostHtml(parsed.data, { imageAllowed: ownImage(post.id) });
  }

  const expected = new Date(input.expectedUpdatedAt);
  // The address follows the title until the post first goes out; then links depend on it.
  const renames = input.title !== undefined && input.title !== post.title && !post.publishedAt;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const updated = await updatePostIfUnchanged(db, post.id, expected, {
        ...values,
        ...(renames && input.title ? { slug: slugWithId(input.title) } : {}),
      });
      if (!updated) conflict();
      if (post.coverKey && updated.coverKey !== post.coverKey) {
        await removeImageIfUnused(storage, post.coverKey, updated);
      }
      notifyIfOut(revalidator, post, updated, club);
      return await toManaged(db, storage, post.id, now);
    } catch (error) {
      if (uniqueViolation(error) === 'posts_slug_unique' && attempt < SLUG_ATTEMPTS) continue;
      throw error;
    }
  }
}

/** The cover and the text share the post's folder; a file still shown is kept. */
export async function removeImageIfUnused(storage: Storage, key: string, post: Post) {
  const url = publicAssetUrl(key) ?? '';
  if (post.coverKey === key || post.contentHtml.includes(url)) return;
  await storage.delete('public', key);
}

/** What readers need of a post that goes out. */
function assertComplete(post: Post) {
  if (post.type === 'event' && !post.eventStartsAt) {
    throw new AppError('POST_INCOMPLETE', 'An event needs its start time');
  }
  if (post.title.trim() === '') throw new AppError('POST_INCOMPLETE', 'A post needs a title');
}

/** A state change that has to start from what the actor saw: tried once, else CONFLICT. */
async function change(db: Db, post: Post, values: Partial<NewPost>, now: Date): Promise<Post> {
  const updated = await updatePostIfUnchanged(db, post.id, post.updatedAt, {
    ...values,
    updatedAt: now,
  });
  return updated ?? conflict();
}

/** POST /posts/:id/publish: out now. A post that was out before keeps its date. */
export async function publishPost(
  db: Db,
  storage: Storage,
  revalidator: Revalidator,
  logger: Logger,
  actor: Actor | null,
  postId: string,
  now = new Date(),
): Promise<ManagedPost> {
  const { post, club } = await postFor(db, actor, postId, 'club.post.publish');
  if (post.status !== 'published') {
    assertComplete(post);
    const updated = await change(
      db,
      post,
      { status: 'published', publishedAt: post.publishedAt ?? now, publishAt: null },
      now,
    );
    notifyIfOut(revalidator, post, updated, club);
    // Members hear of a post the first time it goes out, not when it comes back.
    if (!post.publishedAt) await notifyMembers(db, logger, club, updated);
  }
  return toManaged(db, storage, post.id, now);
}

/** `club.post_published` for the club's members, while the club is live. */
async function notifyMembers(db: Db, logger: Logger, club: Club, post: Post) {
  if (club.status !== 'active' || club.deletedAt !== null) return;
  await notifyPostPublished(db, logger, club, post);
}

/**
 * POST /posts/:id/schedule: goes out at `publishAt`. A `post.publish` job is queued for
 * that moment; the every-minute sweep catches it if the job is lost.
 */
export async function schedulePost(
  db: Db,
  storage: Storage,
  jobs: JobQueue,
  actor: Actor | null,
  postId: string,
  input: SchedulePostInput,
  now = new Date(),
): Promise<ManagedPost> {
  const { post } = await postFor(db, actor, postId, 'club.post.publish');
  if (post.status === 'published') {
    throw new AppError('POST_SCHEDULE_INVALID', 'The post is already out; take it back first');
  }
  const publishAt = new Date(input.publishAt);
  if (publishAt <= now || publishAt.getTime() - now.getTime() > POST_SCHEDULE_MAX_DAYS * DAY_MS) {
    throw new AppError('POST_SCHEDULE_INVALID', 'Pick a time ahead, within a year');
  }
  assertComplete(post);
  await change(db, post, { status: 'scheduled', publishAt }, now);
  await jobs.send('post.publish', { postId: post.id }, { startAfter: publishAt });
  return toManaged(db, storage, post.id, now);
}

/** POST /posts/:id/unpublish: back to a draft, whether it was out or waiting. */
export async function unpublishPost(
  db: Db,
  storage: Storage,
  revalidator: Revalidator,
  actor: Actor | null,
  postId: string,
  now = new Date(),
): Promise<ManagedPost> {
  const { post, club } = await postFor(db, actor, postId, 'club.post.publish');
  if (post.status === 'published' || post.status === 'scheduled') {
    const updated = await change(db, post, { status: 'draft', publishAt: null }, now);
    notifyIfOut(revalidator, post, updated, club);
  }
  return toManaged(db, storage, post.id, now);
}

/** POST /posts/:id/pin: at the top of the club's lists and the magazine for 7 or 30 days. */
export async function pinPost(
  db: Db,
  storage: Storage,
  revalidator: Revalidator,
  actor: Actor | null,
  postId: string,
  input: PinPostInput,
  now = new Date(),
): Promise<ManagedPost> {
  const { post, club } = await postFor(db, actor, postId, 'club.post.publish');
  const days = POST_PIN_DAYS.find((value) => value === input.days);
  const updated = await change(
    db,
    post,
    { pinnedUntil: days ? new Date(now.getTime() + days * DAY_MS) : null },
    now,
  );
  notifyIfOut(revalidator, post, updated, club);
  return toManaged(db, storage, post.id, now);
}

/** DELETE /posts/:id: soft delete (CLAUDE.md); readers lose it at once. */
export async function deletePost(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  postId: string,
  now = new Date(),
): Promise<void> {
  const { post, club } = await postFor(db, actor, postId, 'club.post.publish');
  const updated = await updatePostIfUnchanged(db, post.id, post.updatedAt, {
    deletedAt: now,
    updatedAt: now,
  });
  if (!updated) conflict();
  if (post.status === 'published') {
    revalidator.notify({ type: 'post', clubSlug: club.slug, inMagazine: inMagazine(post, club) });
  }
}

/**
 * `post.publish` and `posts.sweep-scheduled`: puts out the scheduled posts whose time has
 * come (one, or all), and tells the web. Running twice is harmless.
 */
export async function publishScheduledPosts(
  db: Db,
  revalidator: Revalidator,
  logger: Logger,
  now: Date,
  postId?: string,
): Promise<Post[]> {
  const { first, again } = await publishDuePosts(db, now, postId);
  for (const post of [...first, ...again]) {
    const club = post.clubId ? await findClubById(db, post.clubId) : undefined;
    revalidator.notify({
      type: 'post',
      clubSlug: club?.slug ?? null,
      inMagazine: post.visibility === 'public' && (club ? listed(club) : true),
    });
    if (club && first.includes(post)) await notifyMembers(db, logger, club, post);
  }
  return [...first, ...again];
}
