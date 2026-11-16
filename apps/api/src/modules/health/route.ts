import { createRoute, z } from '@hono/zod-openapi';

import { createRouter } from '../../lib/router';

const healthSchema = z
  .object({
    ok: z.boolean(),
    db: z.enum(['up', 'down']),
  })
  .openapi('Health');

const healthRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['System'],
  summary: 'Liveness and database connectivity',
  responses: {
    200: {
      description: 'API and database are reachable',
      content: { 'application/json': { schema: healthSchema } },
    },
    503: {
      description: 'API is running but the database is unreachable',
      content: { 'application/json': { schema: healthSchema } },
    },
  },
});

export interface HealthDeps {
  pingDb: () => Promise<boolean>;
}

export function createHealthRoutes({ pingDb }: HealthDeps) {
  return createRouter().openapi(healthRoute, async (c) => {
    const dbUp = await pingDb();
    return dbUp
      ? c.json({ ok: true, db: 'up' as const }, 200)
      : c.json({ ok: false, db: 'down' as const }, 503);
  });
}
