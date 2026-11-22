import { createRoute } from '@hono/zod-openapi';
import { registerPushTokenSchema, removePushTokenSchema } from '@tuval/shared';
import type { Context } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import { registerPushToken, removePushToken } from './service';

const HOUR = 60 * 60_000;

const done = { 204: { description: 'Done' }, ...errorResponses };

const registerRoute = createRoute({
  method: 'put',
  path: '/',
  tags: ['Me'],
  summary: 'This device receives the signed-in person’s pushes',
  request: {
    body: { required: true, content: { 'application/json': { schema: registerPushTokenSchema } } },
  },
  responses: done,
});

const removeRoute = createRoute({
  method: 'delete',
  path: '/',
  tags: ['Me'],
  summary: 'This device stops receiving the signed-in person’s pushes',
  request: {
    body: { required: true, content: { 'application/json': { schema: removePushTokenSchema } } },
  },
  responses: done,
});

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** /api/v1/me/push-tokens (ROADMAP 8.8): one's own devices, signed in. */
export function createPushTokenRoutes({ db, getSession }: { db: Db; getSession: GetSession }) {
  const router = createRouter();
  router.use(requireSession(getSession));
  router.use(rateLimit({ limit: 60, windowMs: HOUR, key: byUser }));

  return router
    .openapi(registerRoute, async (c) => {
      await registerPushToken(db, c.get('actor'), c.req.valid('json'));
      return c.body(null, 204);
    })
    .openapi(removeRoute, async (c) => {
      await removePushToken(db, c.get('actor'), c.req.valid('json'));
      return c.body(null, 204);
    });
}
