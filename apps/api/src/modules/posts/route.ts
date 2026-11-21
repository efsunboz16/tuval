import { createRoute, z } from '@hono/zod-openapi';
import {
  errorBodySchema,
  managedPostSchema,
  mediaUploadTicketSchema,
  pinPostSchema,
  postDetailSchema,
  postMediaCompleteSchema,
  postMediaResultSchema,
  postMediaUploadRequestSchema,
  postsPageSchema,
  postsQuerySchema,
  schedulePostSchema,
  updatePostSchema,
} from '@tuval/shared';
import type { Context, MiddlewareHandler } from 'hono';

import type { Db } from '../../db/client';
import type { JobQueue } from '../../lib/jobs';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import type { Revalidator } from '../../lib/revalidate';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { completePostUpload, createPostUploadUrl } from './media';
import { getPost, listPosts } from './service';
import {
  deletePost,
  getManagedPost,
  pinPost,
  publishPost,
  schedulePost,
  unpublishPost,
  updatePost,
} from './write';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const idParam = z.object({ id: z.uuid() });
const notFound = json(errorBodySchema, 'No such post, or it is not yours to write');
const body = <Schema extends z.ZodType>(schema: Schema) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});

const feedRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Posts'],
  summary: 'The magazine: published public posts, pinned ones first, then the newest',
  request: { query: postsQuerySchema },
  responses: {
    200: json(postsPageSchema, 'A page of posts'),
    400: errorResponses[400],
  },
});

const detailRoute = createRoute({
  method: 'get',
  path: '/{slug}',
  tags: ['Posts'],
  summary: 'A post for its page',
  request: { params: z.object({ slug: z.string().min(1).max(200) }) },
  responses: {
    200: json(postDetailSchema, 'Post'),
    404: json(errorBodySchema, 'No such post, or it is not visible to you'),
  },
});

const editRoute = createRoute({
  method: 'get',
  path: '/{id}/edit',
  tags: ['Posts'],
  summary: 'A post in any state, for its editor and preview (the club’s writers)',
  request: { params: idParam },
  responses: { 200: json(managedPostSchema, 'Post'), 404: notFound, ...errorResponses },
});

const managed = { 200: json(managedPostSchema, 'Post'), 404: notFound, ...errorResponses };

const updateRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Posts'],
  summary: 'Save the editor’s changes; CONFLICT when someone else saved meanwhile',
  request: { params: idParam, ...body(updatePostSchema) },
  responses: { ...managed, 409: json(errorBodySchema, 'Saved by someone else meanwhile') },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Posts'],
  summary: 'Delete the post',
  request: { params: idParam },
  responses: { 204: { description: 'Deleted' }, 404: notFound, ...errorResponses },
});

const publishRoute = createRoute({
  method: 'post',
  path: '/{id}/publish',
  tags: ['Posts'],
  summary: 'Put the post out now',
  request: { params: idParam },
  responses: managed,
});

const scheduleRoute = createRoute({
  method: 'post',
  path: '/{id}/schedule',
  tags: ['Posts'],
  summary: 'Put the post out at a later time (within a year)',
  request: { params: idParam, ...body(schedulePostSchema) },
  responses: managed,
});

const unpublishRoute = createRoute({
  method: 'post',
  path: '/{id}/unpublish',
  tags: ['Posts'],
  summary: 'Take the post back to a draft (out or scheduled)',
  request: { params: idParam },
  responses: managed,
});

const pinRoute = createRoute({
  method: 'post',
  path: '/{id}/pin',
  tags: ['Posts'],
  summary: 'Pin the post for 7 or 30 days, or lift the pin',
  request: { params: idParam, ...body(pinPostSchema) },
  responses: managed,
});

const uploadUrlRoute = createRoute({
  method: 'post',
  path: '/{id}/media/upload-url',
  tags: ['Posts'],
  summary: 'Presigned PUT for the post’s cover or an image in its text (up to 10 MB)',
  request: { params: idParam, ...body(postMediaUploadRequestSchema) },
  responses: {
    200: json(mediaUploadTicketSchema, 'Upload ticket'),
    404: notFound,
    ...errorResponses,
  },
});

const completeUploadRoute = createRoute({
  method: 'post',
  path: '/{id}/media/complete',
  tags: ['Posts'],
  summary: 'Process a finished upload: set it as the cover, or return it for the text',
  request: { params: idParam, ...body(postMediaCompleteSchema) },
  responses: { 200: json(postMediaResultSchema, 'Image'), 404: notFound, ...errorResponses },
});

export interface PostRouteDeps {
  db: Db;
  getSession: GetSession;
  storage: Storage;
  jobs: JobQueue;
  revalidator: Revalidator;
}

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** Reading the magazine is open; the editor's screens and every write need a session. */
function writesNeedSession(getSession: GetSession): MiddlewareHandler<AppEnv> {
  const required = requireSession(getSession);
  return (c, next) =>
    c.req.method === 'GET' && !c.req.path.endsWith('/edit') ? next() : required(c, next);
}

/** /api/v1/posts: the magazine, and writing club posts (ROADMAP 6.5). */
export function createPostRoutes({ db, getSession, storage, jobs, revalidator }: PostRouteDeps) {
  const router = createRouter();
  router.use(writesNeedSession(getSession));
  // ARCHITECTURE.md §11. The editor saves every 5 s while someone writes.
  router.patch('/:id', rateLimit({ limit: 60, windowMs: MINUTE, key: byUser }));
  router.post('/:id/media/upload-url', rateLimit({ limit: 60, windowMs: HOUR, key: byUser }));
  const writeLimit = rateLimit({ limit: 30, windowMs: MINUTE, key: byUser });
  router.post('/:id/*', writeLimit);
  router.delete('/:id', writeLimit);

  return router
    .openapi(feedRoute, async (c) => {
      const actor = await getSession(c.req.raw.headers);
      return c.json(await listPosts(db, actor, c.req.valid('query')), 200);
    })
    .openapi(editRoute, async (c) =>
      c.json(await getManagedPost(db, storage, c.get('actor'), c.req.valid('param').id), 200),
    )
    .openapi(detailRoute, async (c) => {
      const actor = await getSession(c.req.raw.headers);
      return c.json(await getPost(db, storage, actor, c.req.valid('param').slug), 200);
    })
    .openapi(updateRoute, async (c) =>
      c.json(
        await updatePost(
          db,
          storage,
          revalidator,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(deleteRoute, async (c) => {
      await deletePost(db, revalidator, c.get('actor'), c.req.valid('param').id);
      return c.body(null, 204);
    })
    .openapi(publishRoute, async (c) =>
      c.json(
        await publishPost(
          db,
          storage,
          revalidator,
          c.get('logger'),
          c.get('actor'),
          c.req.valid('param').id,
        ),
        200,
      ),
    )
    .openapi(scheduleRoute, async (c) =>
      c.json(
        await schedulePost(
          db,
          storage,
          jobs,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(unpublishRoute, async (c) =>
      c.json(
        await unpublishPost(db, storage, revalidator, c.get('actor'), c.req.valid('param').id),
        200,
      ),
    )
    .openapi(pinRoute, async (c) =>
      c.json(
        await pinPost(
          db,
          storage,
          revalidator,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(uploadUrlRoute, async (c) =>
      c.json(
        await createPostUploadUrl(
          db,
          storage,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(completeUploadRoute, async (c) =>
      c.json(
        await completePostUpload(
          db,
          storage,
          revalidator,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    );
}
