import { createRoute, z } from '@hono/zod-openapi';
import {
  claimedUploadSessionSchema,
  claimUploadSessionSchema,
  completeUploadSessionSchema,
  errorBodySchema,
  newUploadSessionSchema,
  uploadSessionSchema,
} from '@tuval/shared';
import type { Context } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import {
  cancelSession,
  claimSession,
  completeSession,
  createUploadSession,
  getUploadSession,
} from './service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TAG = ['Upload sessions'];

const idParam = z.object({ id: z.uuid() });
const notFound = json(errorBodySchema, 'No such session, or not yours');
const body = <Schema extends z.ZodType>(schema: Schema) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});

const createRoute_ = createRoute({
  method: 'post',
  path: '/',
  tags: TAG,
  summary: 'Open a QR session (web); a fourth open one closes the oldest',
  responses: { 201: json(newUploadSessionSchema, 'Session and its QR address'), ...errorResponses },
});

const getRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: TAG,
  summary: 'The session’s state and its works (web, polled every 2 s)',
  request: { params: idParam },
  responses: { 200: json(uploadSessionSchema, 'Session'), 404: notFound, ...errorResponses },
});

const claimRoute = createRoute({
  method: 'post',
  path: '/claim',
  tags: TAG,
  summary: 'Claim a session by its token (phone): same account, once, in time',
  request: body(claimUploadSessionSchema),
  responses: {
    200: json(claimedUploadSessionSchema, 'Claimed'),
    404: notFound,
    410: json(errorBodySchema, 'UPLOAD_SESSION_EXPIRED'),
    ...errorResponses,
  },
});

const completeRoute = createRoute({
  method: 'post',
  path: '/{id}/complete',
  tags: TAG,
  summary: 'Close the session with the works uploaded for it (phone)',
  request: { params: idParam, ...body(completeUploadSessionSchema) },
  responses: {
    200: json(uploadSessionSchema, 'Completed'),
    404: notFound,
    410: json(errorBodySchema, 'UPLOAD_SESSION_EXPIRED'),
    ...errorResponses,
  },
});

const cancelRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: TAG,
  summary: 'Cancel the session (web); an ended one stays as it is',
  request: { params: idParam },
  responses: { 204: { description: 'Cancelled' }, 404: notFound, ...errorResponses },
});

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** /api/v1/upload-sessions (ROADMAP 7.1): one's own, signed in. */
export function createUploadSessionRoutes({
  db,
  getSession,
  appUrl,
}: {
  db: Db;
  getSession: GetSession;
  appUrl: string;
}) {
  const router = createRouter();
  router.use(requireSession(getSession));
  // ARCHITECTURE.md §11.
  router.post('/', rateLimit({ limit: 20, windowMs: HOUR, key: byUser }));
  router.post('/claim', rateLimit({ limit: 30, windowMs: HOUR, key: byUser }));
  router.on(
    ['POST', 'DELETE'],
    ['/:id', '/:id/*'],
    rateLimit({ limit: 60, windowMs: MINUTE, key: byUser }),
  );

  return router
    .openapi(createRoute_, async (c) =>
      c.json(
        await createUploadSession(db, appUrl, c.get('actor'), c.req.header('user-agent')),
        201,
      ),
    )
    .openapi(claimRoute, async (c) =>
      c.json(await claimSession(db, c.get('actor'), c.req.valid('json')), 200),
    )
    .openapi(getRoute, async (c) =>
      c.json(await getUploadSession(db, c.get('actor'), c.req.valid('param').id), 200),
    )
    .openapi(completeRoute, async (c) =>
      c.json(
        await completeSession(db, c.get('actor'), c.req.valid('param').id, c.req.valid('json')),
        200,
      ),
    )
    .openapi(cancelRoute, async (c) => {
      await cancelSession(db, c.get('actor'), c.req.valid('param').id);
      return c.body(null, 204);
    });
}
