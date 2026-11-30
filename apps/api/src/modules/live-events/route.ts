import { createRoute, z } from '@hono/zod-openapi';
import {
  errorBodySchema,
  joinLiveEventByCodeSchema,
  liveEventDetailSchema,
  liveEventJoinedSchema,
  liveEventMediaCompleteSchema,
  liveEventMediaUploadRequestSchema,
  liveEventsPageSchema,
  liveEventsQuerySchema,
  managedLiveEventSchema,
  mediaUploadTicketSchema,
  updateLiveEventSchema,
} from '@tuval/shared';
import type { Context } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import type { Revalidator } from '../../lib/revalidate';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { completeLiveEventUpload, createLiveEventUploadUrl } from './media';
import {
  cancelLiveEvent,
  deleteLiveEvent,
  getLiveEvent,
  getManagedLiveEvent,
  joinLiveEvent,
  joinLiveEventByCode,
  leaveLiveEvent,
  listLiveEvents,
  openLobby,
  publishLiveEvent,
  updateLiveEvent,
} from './service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const TAG = 'Live events';
const idParam = z.object({ id: z.uuid() });
const notFound = json(errorBodySchema, 'No such live event, or it is not visible to you');
const body = <Schema extends z.ZodType>(schema: Schema) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});
const managed = {
  200: json(managedLiveEventSchema, 'Live event'),
  404: notFound,
  ...errorResponses,
};
const joined = {
  200: json(liveEventJoinedSchema, 'Where the person now is'),
  404: notFound,
  ...errorResponses,
};

const listRoute = createRoute({
  method: 'get',
  path: '/',
  tags: [TAG],
  summary: 'Live events for all users, of listed clubs: upcoming and running, or past',
  request: { query: liveEventsQuerySchema },
  responses: {
    200: json(liveEventsPageSchema, 'A page of live events'),
    400: errorResponses[400],
  },
});

const detailRoute = createRoute({
  method: 'get',
  path: '/{slug}',
  tags: [TAG],
  summary: 'A live event for its page, with whether the viewer may join',
  request: { params: z.object({ slug: z.string().min(1).max(200) }) },
  responses: { 200: json(liveEventDetailSchema, 'Live event'), 404: notFound },
});

const manageRoute = createRoute({
  method: 'get',
  path: '/{id}/manage',
  tags: [TAG],
  summary: 'A live event in any state, for its wizard and lobby (the club’s admins)',
  request: { params: idParam },
  responses: managed,
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: [TAG],
  summary: 'Change the event; once out, the audience is fixed (LIVE_EVENT_LOCKED)',
  request: { params: idParam, ...body(updateLiveEventSchema) },
  responses: managed,
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: [TAG],
  summary: 'Delete a draft (a published event is cancelled instead)',
  request: { params: idParam },
  responses: { 204: { description: 'Deleted' }, 404: notFound, ...errorResponses },
});

const publishRoute = createRoute({
  method: 'post',
  path: '/{id}/publish',
  tags: [TAG],
  summary: 'Put the event out, with its event post for the club page and the magazine',
  request: { params: idParam },
  responses: managed,
});

const openLobbyRoute = createRoute({
  method: 'post',
  path: '/{id}/open-lobby',
  tags: [TAG],
  summary: 'Open the lobby: a six-digit join code for the stage',
  request: { params: idParam },
  responses: managed,
});

const cancelRoute = createRoute({
  method: 'post',
  path: '/{id}/cancel',
  tags: [TAG],
  summary: 'Cancel the event; its post leaves the magazine and the club page',
  request: { params: idParam },
  responses: managed,
});

const joinRoute = createRoute({
  method: 'post',
  path: '/{id}/join',
  tags: [TAG],
  summary: 'Join, while it takes people and has room (LIVE_EVENT_FULL, LIVE_EVENT_CLOSED)',
  request: { params: idParam },
  responses: joined,
});

const joinByCodeRoute = createRoute({
  method: 'post',
  path: '/join-by-code',
  tags: [TAG],
  summary: 'Join with the code on the stage (LIVE_EVENT_CODE_INVALID)',
  request: body(joinLiveEventByCodeSchema),
  responses: joined,
});

const leaveRoute = createRoute({
  method: 'post',
  path: '/{id}/leave',
  tags: [TAG],
  summary: 'Leave, until the drawing starts',
  request: { params: idParam },
  responses: joined,
});

const uploadUrlRoute = createRoute({
  method: 'post',
  path: '/{id}/media/upload-url',
  tags: [TAG],
  summary: 'Presigned PUT for the event’s cover (up to 10 MB)',
  request: { params: idParam, ...body(liveEventMediaUploadRequestSchema) },
  responses: {
    200: json(mediaUploadTicketSchema, 'Upload ticket'),
    404: notFound,
    ...errorResponses,
  },
});

const completeUploadRoute = createRoute({
  method: 'post',
  path: '/{id}/media/complete',
  tags: [TAG],
  summary: 'Process a finished upload and set it as the cover',
  request: { params: idParam, ...body(liveEventMediaCompleteSchema) },
  responses: managed,
});

export interface LiveEventRouteDeps {
  db: Db;
  getSession: GetSession;
  storage: Storage;
  revalidator: Revalidator;
}

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** /api/v1/live-events (ROADMAP 11.1). Reading is open; the management view and writes need a session. */
export function createLiveEventRoutes({
  db,
  getSession,
  storage,
  revalidator,
}: LiveEventRouteDeps) {
  const router = createRouter();
  const required = requireSession(getSession);
  router.use((c, next) =>
    c.req.method === 'GET' && !c.req.path.endsWith('/manage') ? next() : required(c, next),
  );
  // ARCHITECTURE.md §11; codes are guessed, so trying them is limited tightly (EVENTS.md §10).
  router.post('/join-by-code', rateLimit({ limit: 10, windowMs: MINUTE, key: byUser }));
  router.post('/:id/media/upload-url', rateLimit({ limit: 30, windowMs: HOUR, key: byUser }));
  router.post('/:id/join', rateLimit({ limit: 20, windowMs: MINUTE, key: byUser }));
  router.post('/:id/leave', rateLimit({ limit: 20, windowMs: MINUTE, key: byUser }));
  const writeLimit = rateLimit({ limit: 60, windowMs: MINUTE, key: byUser });
  router.on(['PATCH', 'DELETE'], ['/:id'], writeLimit);
  router.post('/:id/*', writeLimit);

  const viewer = (c: Context<AppEnv>) => getSession(c.req.raw.headers);
  const id = (c: { req: { valid: (target: 'param') => { id: string } } }) =>
    c.req.valid('param').id;

  return router
    .openapi(listRoute, async (c) => c.json(await listLiveEvents(db, c.req.valid('query')), 200))
    .openapi(manageRoute, async (c) =>
      c.json(await getManagedLiveEvent(db, c.get('actor'), id(c)), 200),
    )
    .openapi(detailRoute, async (c) =>
      c.json(await getLiveEvent(db, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(joinByCodeRoute, async (c) =>
      c.json(await joinLiveEventByCode(db, c.get('actor'), c.req.valid('json').code), 200),
    )
    .openapi(updateRoute, async (c) =>
      c.json(
        await updateLiveEvent(db, storage, revalidator, c.get('actor'), id(c), c.req.valid('json')),
        200,
      ),
    )
    .openapi(deleteRoute, async (c) => {
      await deleteLiveEvent(db, storage, c.get('actor'), id(c));
      return c.body(null, 204);
    })
    .openapi(publishRoute, async (c) =>
      c.json(await publishLiveEvent(db, revalidator, c.get('logger'), c.get('actor'), id(c)), 200),
    )
    .openapi(openLobbyRoute, async (c) =>
      c.json(await openLobby(db, revalidator, c.get('actor'), id(c)), 200),
    )
    .openapi(cancelRoute, async (c) =>
      c.json(await cancelLiveEvent(db, revalidator, c.get('actor'), id(c)), 200),
    )
    .openapi(joinRoute, async (c) => c.json(await joinLiveEvent(db, c.get('actor'), id(c)), 200))
    .openapi(leaveRoute, async (c) => c.json(await leaveLiveEvent(db, c.get('actor'), id(c)), 200))
    .openapi(uploadUrlRoute, async (c) =>
      c.json(
        await createLiveEventUploadUrl(db, storage, c.get('actor'), id(c), c.req.valid('json')),
        200,
      ),
    )
    .openapi(completeUploadRoute, async (c) =>
      c.json(
        await completeLiveEventUpload(
          db,
          storage,
          revalidator,
          c.get('actor'),
          id(c),
          c.req.valid('json'),
        ),
        200,
      ),
    );
}
