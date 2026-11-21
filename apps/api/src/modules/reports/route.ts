import { createRoute } from '@hono/zod-openapi';
import { createReportSchema, errorBodySchema, reportReceiptSchema } from '@tuval/shared';
import type { Context } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import { createReport } from './service';

const HOUR = 3_600_000;

const createRoute_ = createRoute({
  method: 'post',
  path: '/',
  tags: ['Reports'],
  summary: 'Report a work, post, person or club; reporting the same again returns the open report',
  request: {
    body: { required: true, content: { 'application/json': { schema: createReportSchema } } },
  },
  responses: {
    201: json(reportReceiptSchema, 'The open report'),
    404: json(errorBodySchema, 'No such target, or it is not visible to you'),
    ...errorResponses,
  },
});

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** /api/v1/reports (ROADMAP 6.9). */
export function createReportRoutes({ db, getSession }: { db: Db; getSession: GetSession }) {
  const router = createRouter();
  router.use(requireSession(getSession));
  // ARCHITECTURE.md §11.
  router.post('/', rateLimit({ limit: 10, windowMs: HOUR, key: byUser }));

  return router.openapi(createRoute_, async (c) =>
    c.json(await createReport(db, c.get('actor'), c.req.valid('json')), 201),
  );
}
