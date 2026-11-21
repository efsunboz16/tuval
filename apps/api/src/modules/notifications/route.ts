import { createRoute } from '@hono/zod-openapi';
import {
  notificationsPageSchema,
  notificationsQuerySchema,
  readNotificationsSchema,
  unreadCountSchema,
} from '@tuval/shared';
import type { Context } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import { listNotifications, readNotifications } from './service';

const MINUTE = 60_000;

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Notifications'],
  summary: 'The signed-in person’s notifications, newest first, with the unread count',
  request: { query: notificationsQuerySchema },
  responses: { 200: json(notificationsPageSchema, 'A page of notifications'), ...errorResponses },
});

const readRoute = createRoute({
  method: 'post',
  path: '/read',
  tags: ['Notifications'],
  summary: 'Mark these notifications, or all of them, read',
  request: {
    body: { required: true, content: { 'application/json': { schema: readNotificationsSchema } } },
  },
  responses: { 200: json(unreadCountSchema, 'What is left unread'), ...errorResponses },
});

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** /api/v1/notifications (ROADMAP 6.8): one's own, signed in. */
export function createNotificationRoutes({ db, getSession }: { db: Db; getSession: GetSession }) {
  const router = createRouter();
  router.use(requireSession(getSession));
  router.post('/read', rateLimit({ limit: 60, windowMs: MINUTE, key: byUser }));

  return router
    .openapi(listRoute, async (c) =>
      c.json(await listNotifications(db, c.get('actor'), c.req.valid('query')), 200),
    )
    .openapi(readRoute, async (c) =>
      c.json(await readNotifications(db, c.get('actor'), c.req.valid('json')), 200),
    );
}
