import { createRoute, z } from '@hono/zod-openapi';
import {
  errorBodySchema,
  postDetailSchema,
  postsPageSchema,
  postsQuerySchema,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { createRouter } from '../../lib/router';
import type { GetSession } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { getPost, listPosts } from './service';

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

export interface PostRouteDeps {
  db: Db;
  getSession: GetSession;
  storage: Storage;
}

/** /api/v1/posts. Reading only; writing arrives with clubs (ROADMAP 6.5). */
export function createPostRoutes({ db, getSession, storage }: PostRouteDeps) {
  return createRouter()
    .openapi(feedRoute, async (c) => {
      const actor = await getSession(c.req.raw.headers);
      return c.json(await listPosts(db, actor, c.req.valid('query')), 200);
    })
    .openapi(detailRoute, async (c) => {
      const actor = await getSession(c.req.raw.headers);
      return c.json(await getPost(db, storage, actor, c.req.valid('param').slug), 200);
    });
}
