import { createRoute, z } from '@hono/zod-openapi';
import {
  ADMIN_CLUB_ACTIONS,
  adminClubsPageSchema,
  adminClubsQuerySchema,
  adminFeaturedSchema,
  adminReportsPageSchema,
  adminReportsQuerySchema,
  adminSummarySchema,
  adminUsersPageSchema,
  adminUsersQuerySchema,
  auditLogsPageSchema,
  auditLogsQuerySchema,
  errorBodySchema,
  featureStateSchema,
  resolveReportSchema,
} from '@tuval/shared';
import type { Context } from 'hono';

import type { Db } from '../../db/client';
import type { JobQueue } from '../../lib/jobs';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import type { Revalidator } from '../../lib/revalidate';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import {
  featureArtwork,
  featurePost,
  getAdminSummary,
  getFeatured,
  listAdminAuditLogs,
  listAdminClubs,
  listAdminReports,
  listAdminUsers,
  moderateClub,
  removeArtwork,
  removePost,
  resolveReport,
  setUserSuspended,
} from './service';

const MINUTE = 60_000;
const TAG = ['Admin'];

const idParam = z.object({ id: z.uuid() });
const notFound = json(errorBodySchema, 'No such row');
const done = { 204: { description: 'Done' }, 404: notFound, ...errorResponses };

const summaryRoute = createRoute({
  method: 'get',
  path: '/summary',
  tags: TAG,
  summary: 'What waits for the platform admins: open reports, clubs awaiting approval',
  responses: { 200: json(adminSummarySchema, 'Counts'), ...errorResponses },
});

const reportsRoute = createRoute({
  method: 'get',
  path: '/reports',
  tags: TAG,
  summary: 'Reports with what they point at: open ones oldest first',
  request: { query: adminReportsQuerySchema },
  responses: { 200: json(adminReportsPageSchema, 'A page of reports'), ...errorResponses },
});

const resolveRoute = createRoute({
  method: 'patch',
  path: '/reports/{id}',
  tags: TAG,
  summary: 'Answer a report (resolved or rejected); the reporter is told',
  request: {
    params: idParam,
    body: { required: true, content: { 'application/json': { schema: resolveReportSchema } } },
  },
  responses: done,
});

const removeArtworkRoute = createRoute({
  method: 'delete',
  path: '/artworks/{id}',
  tags: TAG,
  summary: 'Take a work down (soft delete; its files go in the background)',
  request: { params: idParam },
  responses: done,
});

const removePostRoute = createRoute({
  method: 'delete',
  path: '/posts/{id}',
  tags: TAG,
  summary: 'Take a post down (soft delete)',
  request: { params: idParam },
  responses: done,
});

const featureResponses = {
  200: json(featureStateSchema, 'In the seçki or not'),
  404: notFound,
  ...errorResponses,
};
const featureRoute = (method: 'put' | 'delete', type: 'artworks' | 'posts') =>
  createRoute({
    method,
    path: `/${type}/{id}/feature`,
    tags: TAG,
    summary:
      method === 'put'
        ? `Put the ${type === 'artworks' ? 'work' : 'post'} in the seçki (platform editors too)`
        : `Take the ${type === 'artworks' ? 'work' : 'post'} out of the seçki`,
    request: { params: idParam },
    responses: featureResponses,
  });

const featuredRoute = createRoute({
  method: 'get',
  path: '/featured',
  tags: TAG,
  summary: 'What is in the seçki now (platform editors too)',
  responses: { 200: json(adminFeaturedSchema, 'Works and posts'), ...errorResponses },
});

const clubsRoute = createRoute({
  method: 'get',
  path: '/clubs',
  tags: TAG,
  summary: 'Clubs in any state; pending ones oldest first',
  request: { query: adminClubsQuerySchema },
  responses: { 200: json(adminClubsPageSchema, 'A page of clubs'), ...errorResponses },
});

const clubActionRoute = createRoute({
  method: 'post',
  path: '/clubs/{id}/{action}',
  tags: TAG,
  summary: 'Approve, verify, unverify, suspend or unsuspend a club',
  request: { params: z.object({ id: z.uuid(), action: z.enum(ADMIN_CLUB_ACTIONS) }) },
  responses: done,
});

const usersRoute = createRoute({
  method: 'get',
  path: '/users',
  tags: TAG,
  summary: 'Accounts by name or username, newest first (no emails)',
  request: { query: adminUsersQuerySchema },
  responses: { 200: json(adminUsersPageSchema, 'A page of accounts'), ...errorResponses },
});

const userActionRoute = createRoute({
  method: 'post',
  path: '/users/{id}/{action}',
  tags: TAG,
  summary: 'Suspend an account, or lift the suspension',
  request: { params: z.object({ id: z.uuid(), action: z.enum(['suspend', 'unsuspend']) }) },
  responses: done,
});

const auditRoute = createRoute({
  method: 'get',
  path: '/audit-logs',
  tags: TAG,
  summary: 'The audit log, newest first',
  request: { query: auditLogsQuerySchema },
  responses: { 200: json(auditLogsPageSchema, 'A page of log lines'), ...errorResponses },
});

export interface AdminRouteDeps {
  db: Db;
  getSession: GetSession;
  jobs: JobQueue;
  revalidator: Revalidator;
}

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** /api/v1/admin (ROADMAP 6.9): platform admins; the seçki also platform editors. */
export function createAdminRoutes({ db, getSession, jobs, revalidator }: AdminRouteDeps) {
  const router = createRouter();
  router.use(requireSession(getSession));
  router.on(
    ['POST', 'PUT', 'PATCH', 'DELETE'],
    '/*',
    rateLimit({ limit: 120, windowMs: MINUTE, key: byUser }),
  );

  return router
    .openapi(summaryRoute, async (c) => c.json(await getAdminSummary(db, c.get('actor')), 200))
    .openapi(reportsRoute, async (c) =>
      c.json(await listAdminReports(db, c.get('actor'), c.req.valid('query')), 200),
    )
    .openapi(resolveRoute, async (c) => {
      await resolveReport(
        db,
        c.get('logger'),
        c.get('actor'),
        c.req.valid('param').id,
        c.req.valid('json'),
      );
      return c.body(null, 204);
    })
    .openapi(removeArtworkRoute, async (c) => {
      await removeArtwork(db, jobs, revalidator, c.get('actor'), c.req.valid('param').id);
      return c.body(null, 204);
    })
    .openapi(removePostRoute, async (c) => {
      await removePost(db, revalidator, c.get('actor'), c.req.valid('param').id);
      return c.body(null, 204);
    })
    .openapi(featureRoute('put', 'artworks'), async (c) =>
      c.json(
        await featureArtwork(db, revalidator, c.get('actor'), c.req.valid('param').id, true),
        200,
      ),
    )
    .openapi(featureRoute('delete', 'artworks'), async (c) =>
      c.json(
        await featureArtwork(db, revalidator, c.get('actor'), c.req.valid('param').id, false),
        200,
      ),
    )
    .openapi(featureRoute('put', 'posts'), async (c) =>
      c.json(
        await featurePost(db, revalidator, c.get('actor'), c.req.valid('param').id, true),
        200,
      ),
    )
    .openapi(featureRoute('delete', 'posts'), async (c) =>
      c.json(
        await featurePost(db, revalidator, c.get('actor'), c.req.valid('param').id, false),
        200,
      ),
    )
    .openapi(featuredRoute, async (c) => c.json(await getFeatured(db, c.get('actor')), 200))
    .openapi(clubsRoute, async (c) =>
      c.json(await listAdminClubs(db, c.get('actor'), c.req.valid('query')), 200),
    )
    .openapi(clubActionRoute, async (c) => {
      const { id, action } = c.req.valid('param');
      await moderateClub(db, revalidator, c.get('actor'), id, action);
      return c.body(null, 204);
    })
    .openapi(usersRoute, async (c) =>
      c.json(await listAdminUsers(db, c.get('actor'), c.req.valid('query')), 200),
    )
    .openapi(userActionRoute, async (c) => {
      const { id, action } = c.req.valid('param');
      await setUserSuspended(db, revalidator, c.get('actor'), id, action === 'suspend');
      return c.body(null, 204);
    })
    .openapi(auditRoute, async (c) =>
      c.json(await listAdminAuditLogs(db, c.get('actor'), c.req.valid('query')), 200),
    );
}
