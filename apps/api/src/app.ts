import { Scalar } from '@scalar/hono-api-reference';
import { BRAND } from '@tuval/shared';
import { cors } from 'hono/cors';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';

import { handleError, handleNotFound } from './lib/errors';
import { requestLogger, type Logger } from './lib/logger';
import { createRouter } from './lib/router';
import { createHealthRoutes, type HealthDeps } from './modules/health/route';

export interface AppDeps extends HealthDeps {
  logger: Logger;
  /** Better Auth request handler; serves everything under /api/auth. */
  authHandler: (request: Request) => Promise<Response>;
  /** Web origin; the only origin CORS allows. */
  appUrl: string;
}

export function createApp({ logger, appUrl, pingDb, authHandler }: AppDeps) {
  const app = createRouter();

  app.use(requestId());
  app.use(requestLogger(logger));
  app.use('/api/*', cors({ origin: appUrl, credentials: true }));

  // Baseline headers everywhere. JSON endpoints never need to load anything, so they
  // also get the strictest CSP; the docs page loads the Scalar bundle from a CDN and
  // therefore stays on the baseline.
  app.use(secureHeaders());
  app.use(
    '/api/v1/*',
    secureHeaders({
      contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    }),
  );

  // Better Auth owns these routes, including their response and error format.
  app.on(['GET', 'POST'], '/api/auth/*', (c) => authHandler(c.req.raw));

  app.onError(handleError);
  app.notFound(handleNotFound);

  app.doc31('/api/openapi.json', {
    openapi: '3.1.0',
    info: { title: `${BRAND.name} API`, version: '0.0.0' },
  });
  app.get(
    '/api/docs',
    Scalar({
      url: '/api/openapi.json',
      pageTitle: `${BRAND.name} API`,
      // Keep the page a plain local reference: no telemetry and none of the
      // buttons that would send the API document to Scalar's cloud.
      telemetry: false,
      showDeveloperTools: 'never',
      hideClientButton: true,
      agent: { disabled: true },
    }),
  );

  // Routes are chained so their types flow into `AppType` for the typed client.
  return app.route('/api/v1/health', createHealthRoutes({ pingDb }));
}

/** Imported type-only by web and mobile: `hc<AppType>(baseUrl)`. */
export type AppType = ReturnType<typeof createApp>;
