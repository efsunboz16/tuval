import { createRoute, z } from '@hono/zod-openapi';
import {
  clubDetailSchema,
  clubMembersPageSchema,
  clubsPageSchema,
  clubsQuerySchema,
  createClubSchema,
  errorBodySchema,
  paginationQuerySchema,
  transferOwnershipSchema,
  updateClubSchema,
} from '@tuval/shared';
import type { Context, MiddlewareHandler } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import type { Revalidator } from '../../lib/revalidate';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import {
  createClub,
  deleteClub,
  getClub,
  leaveClub,
  listClubMembers,
  listClubs,
  transferOwnership,
  updateClub,
  type ClubSettings,
} from './service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const slugParam = z.object({ slug: z.string().min(1).max(120) });
const notFound = json(errorBodySchema, 'No such club, or it is not visible to you');
const body = <Schema extends z.ZodType>(schema: Schema) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});

const directoryRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Clubs'],
  summary: 'The club directory: active, public clubs by name; filter by text, city, school type',
  request: { query: clubsQuerySchema },
  responses: { 200: json(clubsPageSchema, 'A page of clubs'), 400: errorResponses[400] },
});

const createClubRoute = createRoute({
  method: 'post',
  path: '/',
  tags: ['Clubs'],
  summary: 'Create a club; its creator becomes the owner (pending approval if required)',
  request: body(createClubSchema),
  responses: { 201: json(clubDetailSchema, 'The new club'), ...errorResponses },
});

const detailRoute = createRoute({
  method: 'get',
  path: '/{slug}',
  tags: ['Clubs'],
  summary: 'A club for its page, with the viewer’s role in it',
  request: { params: slugParam },
  responses: { 200: json(clubDetailSchema, 'Club'), 404: notFound },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/{slug}',
  tags: ['Clubs'],
  summary: 'Change the club’s settings (admins and owner)',
  request: { params: slugParam, ...body(updateClubSchema) },
  responses: { 200: json(clubDetailSchema, 'Club'), 404: notFound, ...errorResponses },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{slug}',
  tags: ['Clubs'],
  summary: 'Delete the club (owner)',
  request: { params: slugParam },
  responses: { 204: { description: 'Deleted' }, 404: notFound, ...errorResponses },
});

const membersRoute = createRoute({
  method: 'get',
  path: '/{slug}/members',
  tags: ['Clubs'],
  summary: 'The club’s members, owner first (members and platform admins)',
  request: { params: slugParam, query: paginationQuerySchema },
  responses: {
    200: json(clubMembersPageSchema, 'A page of members'),
    404: notFound,
    ...errorResponses,
  },
});

const transferRoute = createRoute({
  method: 'post',
  path: '/{slug}/transfer-ownership',
  tags: ['Clubs'],
  summary: 'Hand the club to another active member; the owner stays on as an admin',
  request: { params: slugParam, ...body(transferOwnershipSchema) },
  responses: { 204: { description: 'Handed over' }, 404: notFound, ...errorResponses },
});

const leaveRoute = createRoute({
  method: 'post',
  path: '/{slug}/leave',
  tags: ['Clubs'],
  summary: 'Leave the club (the owner hands it over first)',
  request: { params: slugParam },
  responses: { 204: { description: 'Left' }, 404: notFound, ...errorResponses },
});

export interface ClubRouteDeps {
  db: Db;
  getSession: GetSession;
  revalidator: Revalidator;
  settings: ClubSettings;
}

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** Reading is open to visitors; every other method needs a session. */
function writesNeedSession(getSession: GetSession): MiddlewareHandler<AppEnv> {
  const required = requireSession(getSession);
  return (c, next) => (c.req.method === 'GET' ? next() : required(c, next));
}

/** /api/v1/clubs */
export function createClubRoutes({ db, getSession, revalidator, settings }: ClubRouteDeps) {
  const router = createRouter();
  router.use(writesNeedSession(getSession));
  // ARCHITECTURE.md §11: every write is limited; making clubs more tightly.
  router.post('/', rateLimit({ limit: 5, windowMs: HOUR, key: byUser }));
  const writeLimit = rateLimit({ limit: 30, windowMs: MINUTE, key: byUser });
  router.on(['PATCH', 'DELETE'], '/:slug', writeLimit);
  router.post('/:slug/*', writeLimit);

  /** The signed-in viewer on routes open to visitors. */
  const viewer = (c: Context<AppEnv>) => getSession(c.req.raw.headers);

  return router
    .openapi(directoryRoute, async (c) => c.json(await listClubs(db, c.req.valid('query')), 200))
    .openapi(createClubRoute, async (c) =>
      c.json(await createClub(db, revalidator, settings, c.get('actor'), c.req.valid('json')), 201),
    )
    .openapi(detailRoute, async (c) =>
      c.json(await getClub(db, await viewer(c), c.req.valid('param').slug), 200),
    )
    .openapi(updateRoute, async (c) =>
      c.json(
        await updateClub(
          db,
          revalidator,
          c.get('actor'),
          c.req.valid('param').slug,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(deleteRoute, async (c) => {
      await deleteClub(db, revalidator, c.get('actor'), c.req.valid('param').slug);
      return c.body(null, 204);
    })
    .openapi(membersRoute, async (c) =>
      c.json(
        await listClubMembers(db, await viewer(c), c.req.valid('param').slug, c.req.valid('query')),
        200,
      ),
    )
    .openapi(transferRoute, async (c) => {
      await transferOwnership(
        db,
        revalidator,
        c.get('actor'),
        c.req.valid('param').slug,
        c.req.valid('json'),
      );
      return c.body(null, 204);
    })
    .openapi(leaveRoute, async (c) => {
      await leaveClub(db, revalidator, c.get('actor'), c.req.valid('param').slug);
      return c.body(null, 204);
    });
}
