import { createRoute } from '@hono/zod-openapi';
import { homeSchema } from '@tuval/shared';

import type { Db } from '../../db/client';
import { json } from '../../lib/openapi';
import { createRouter } from '../../lib/router';
import type { Storage } from '../../lib/storage';
import { buildHome, createHomeCache, HOME_CACHE_TTL_MS, type HomeCache } from './service';

const homeRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Home'],
  summary: "The home page: today's wall, the magazine, club posts and new artists",
  responses: { 200: json(homeSchema, 'The home page, the same for every viewer') },
});

export interface HomeRouteDeps {
  db: Db;
  storage: Storage;
  /** Tests pass their own (a clock, a short life); the app makes one per process. */
  cache?: HomeCache;
}

/** /api/v1/home */
export function createHomeRoutes({ db, storage, cache }: HomeRouteDeps) {
  const home = cache ?? createHomeCache((now) => buildHome(db, storage, now));
  return createRouter().openapi(homeRoute, async (c) => {
    // The same for everyone: shared caches may keep it as long as we do.
    c.header('Cache-Control', `public, max-age=${HOME_CACHE_TTL_MS / 1000}`);
    return c.json(await home.get(), 200);
  });
}
