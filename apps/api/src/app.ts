import { Scalar } from '@scalar/hono-api-reference';
import { BRAND, CACHE_TAG } from '@tuval/shared';
import { cors } from 'hono/cors';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';

import type { Db } from './db/client';
import { handleError, handleNotFound } from './lib/errors';
import type { JobQueue } from './lib/jobs';
import { requestLogger, type Logger } from './lib/logger';
import type { Revalidator } from './lib/revalidate';
import { createRouter } from './lib/router';
import { requireTrustedOrigin, type GetSession } from './lib/session';
import type { Storage } from './lib/storage';
import { createArtworkRoutes, createMeArtworkRoutes } from './modules/artworks/route';
import { createClubRoutes } from './modules/clubs/route';
import { createAdminRoutes } from './modules/admin/route';
import { createCompetitionRoutes } from './modules/competitions/route';
import type { ClubSettings } from './modules/clubs/service';
import { createHealthRoutes, type HealthDeps } from './modules/health/route';
import { createHomeRoutes } from './modules/home/route';
import { createInviteRoutes } from './modules/invites/route';
import type { LiveChannel } from './modules/live-events/channel';
import { createLiveEventRoutes } from './modules/live-events/route';
import { createNotificationRoutes } from './modules/notifications/route';
import { createReportRoutes } from './modules/reports/route';
import { createUploadSessionRoutes } from './modules/upload-sessions/route';
import { buildHome, createHomeCache } from './modules/home/service';
import { createPostRoutes } from './modules/posts/route';
import { createSearchRoutes } from './modules/search/route';
import { createMeRoutes, createProfileRoutes } from './modules/profiles/route';
import { createPushTokenRoutes } from './modules/push/route';

export interface AppDeps extends HealthDeps {
  logger: Logger;
  /** Better Auth request handler; serves everything under /api/auth. */
  authHandler: (request: Request) => Promise<Response>;
  getSession: GetSession;
  db: Db;
  storage: Storage;
  jobs: JobQueue;
  /** Tells the web which cached pages a change made stale (ROADMAP 5.7). */
  revalidator: Revalidator;
  /** Web origin; the only origin CORS allows. */
  appUrl: string;
  clubs: ClubSettings;
  /** Server digitization is set up (ROADMAP 9.4); off, the app digitizes on the phone. */
  digitizer?: boolean;
  /** The live events' channel hub (ROADMAP 11.2). */
  liveChannel: LiveChannel;
}

export function createApp({
  logger,
  appUrl,
  pingDb,
  authHandler,
  getSession,
  db,
  storage,
  jobs,
  revalidator,
  clubs,
  digitizer = false,
  liveChannel,
}: AppDeps) {
  const app = createRouter();

  // The home page's own one-minute cache goes stale with the web's `home` tag.
  const home = createHomeCache((now) => buildHome(db, storage, now));
  revalidator.onTags((tags) => {
    if (tags.includes(CACHE_TAG.home)) home.invalidate();
  });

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

  // Writes authenticated by cookie must come from our own origin.
  app.use('/api/v1/*', requireTrustedOrigin(appUrl));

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
  return app
    .route('/api/v1/health', createHealthRoutes({ pingDb }))
    .route('/api/v1/me/artworks', createMeArtworkRoutes({ db, getSession, storage, revalidator }))
    .route('/api/v1/me/push-tokens', createPushTokenRoutes({ db, getSession }))
    .route('/api/v1/me', createMeRoutes({ db, getSession, storage, revalidator }))
    .route(
      '/api/v1/artworks',
      createArtworkRoutes({ db, getSession, storage, jobs, revalidator, digitizer }),
    )
    .route('/api/v1/profiles', createProfileRoutes({ db, getSession, storage }))
    .route(
      '/api/v1/clubs',
      createClubRoutes({ db, storage, getSession, revalidator, settings: clubs }),
    )
    .route('/api/v1/invites', createInviteRoutes({ db, getSession, revalidator }))
    .route('/api/v1/posts', createPostRoutes({ db, getSession, storage, jobs, revalidator }))
    .route(
      '/api/v1/competitions',
      createCompetitionRoutes({ db, getSession, storage, revalidator }),
    )
    .route(
      '/api/v1/live-events',
      createLiveEventRoutes({
        db,
        getSession,
        storage,
        revalidator,
        jobs,
        channel: liveChannel,
        logger,
        digitizer,
      }),
    )
    .route('/api/v1/notifications', createNotificationRoutes({ db, getSession }))
    .route('/api/v1/reports', createReportRoutes({ db, getSession }))
    .route('/api/v1/upload-sessions', createUploadSessionRoutes({ db, getSession, appUrl }))
    .route('/api/v1/admin', createAdminRoutes({ db, getSession, jobs, revalidator }))
    .route('/api/v1/home', createHomeRoutes({ db, storage, cache: home }))
    .route('/api/v1/search', createSearchRoutes({ db, storage }));
}

/** Imported type-only by web and mobile: `hc<AppType>(baseUrl)`. */
export type AppType = ReturnType<typeof createApp>;
