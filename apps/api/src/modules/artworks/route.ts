import { createRoute, z } from '@hono/zod-openapi';
import {
  artworkDetailSchema,
  artworkDraftSchema,
  artworkDraftTicketSchema,
  artworkLikeSchema,
  artworkOrderSchema,
  artworkUploadSchema,
  artworkUpdateSchema,
  digitizationStateSchema,
  digitizeAcceptSchema,
  digitizeRunSchema,
  errorBodySchema,
  galleryPageSchema,
  galleryQuerySchema,
  ownArtworkSchema,
  ownArtworksPageSchema,
  paginationQuerySchema,
} from '@tuval/shared';
import type { Context, MiddlewareHandler } from 'hono';

import type { Db } from '../../db/client';
import type { JobQueue } from '../../lib/jobs';
import type { Revalidator } from '../../lib/revalidate';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import {
  completeArtworkUpload,
  createArtworkDraft,
  deleteArtwork,
  getArtwork,
  getOwnArtwork,
  listGallery,
  listMyArtworks,
  renewArtworkUpload,
  reorderArtworks,
  setArtworkLike,
  updateArtwork,
} from './service';
import { acceptDigitization, getDigitization, startDigitization } from '../digitize/service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const idParam = z.object({ id: z.uuid() });
const notFound = json(errorBodySchema, 'No such artwork, or it is not visible to you');
const body = <Schema extends z.ZodType>(schema: Schema) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});

const draftRoute = createRoute({
  method: 'post',
  path: '/drafts',
  tags: ['Artworks'],
  summary: 'Create an artwork waiting for its image, with a presigned PUT for the image',
  request: body(artworkDraftSchema),
  responses: { 201: json(artworkDraftTicketSchema, 'Draft and upload ticket'), ...errorResponses },
});

const completeRoute = createRoute({
  method: 'post',
  path: '/{id}/complete',
  tags: ['Artworks'],
  summary: 'The image upload has finished: check it and queue processing',
  request: { params: idParam },
  responses: {
    200: json(ownArtworkSchema, 'Artwork, now processing'),
    404: json(errorBodySchema, 'NOT_FOUND or UPLOAD_NOT_FOUND'),
    409: json(errorBodySchema, 'Not waiting for an upload'),
    422: json(errorBodySchema, 'UPLOAD_INVALID: the file is not the declared one'),
    ...errorResponses,
  },
});

const uploadUrlRoute = createRoute({
  method: 'post',
  path: '/{id}/upload-url',
  tags: ['Artworks'],
  summary: 'A fresh presigned PUT for a draft whose upload URL has expired',
  request: { params: idParam },
  responses: {
    200: json(artworkUploadSchema, 'Upload ticket for the declared file'),
    404: notFound,
    409: json(errorBodySchema, 'Not waiting for an upload'),
    ...errorResponses,
  },
});

const digitizeRoute = createRoute({
  method: 'post',
  path: '/{id}/digitize',
  tags: ['Artworks'],
  summary: "Digitize a draft's raw photo on the server (a new run each time)",
  request: { params: idParam, ...body(digitizeRunSchema) },
  responses: {
    202: json(digitizationStateSchema, 'Run queued; poll GET /me/artworks/{id}/digitization'),
    404: json(errorBodySchema, 'NOT_FOUND or UPLOAD_NOT_FOUND'),
    409: json(errorBodySchema, 'Not a raw draft waiting for review'),
    422: json(errorBodySchema, 'UPLOAD_INVALID: the photo is not the declared one'),
    503: json(errorBodySchema, 'DIGITIZER_UNAVAILABLE: digitize on the phone instead'),
    ...errorResponses,
  },
});

const acceptDigitizationRoute = createRoute({
  method: 'post',
  path: '/{id}/digitization/accept',
  tags: ['Artworks'],
  summary: 'Keep the latest finished run: its result is processed like an upload',
  request: { params: idParam, ...body(digitizeAcceptSchema) },
  responses: {
    200: json(ownArtworkSchema, 'Artwork, now processing'),
    404: notFound,
    409: json(errorBodySchema, 'DIGITIZE_RUN_STALE or not waiting for review'),
    ...errorResponses,
  },
});

const updateRoute = createRoute({
  method: 'patch',
  path: '/{id}',
  tags: ['Artworks'],
  summary: "Edit the wall label or visibility ('public' needs publicConsent: true)",
  request: { params: idParam, ...body(artworkUpdateSchema) },
  responses: { 200: json(ownArtworkSchema, 'Updated artwork'), 404: notFound, ...errorResponses },
});

const deleteRoute = createRoute({
  method: 'delete',
  path: '/{id}',
  tags: ['Artworks'],
  summary: 'Delete an artwork (its files are removed in the background)',
  request: { params: idParam },
  responses: { 204: { description: 'Deleted' }, 404: notFound, ...errorResponses },
});

const likeRoute = createRoute({
  method: 'post',
  path: '/{id}/like',
  tags: ['Artworks'],
  summary: "Like someone else's artwork",
  request: { params: idParam },
  responses: { 200: json(artworkLikeSchema, 'Liked'), 404: notFound, ...errorResponses },
});

const unlikeRoute = createRoute({
  method: 'delete',
  path: '/{id}/like',
  tags: ['Artworks'],
  summary: 'Take a like back',
  request: { params: idParam },
  responses: { 200: json(artworkLikeSchema, 'Not liked'), 404: notFound, ...errorResponses },
});

const galleryRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Artworks'],
  summary: 'The public gallery: filter by technique and tag, newest, most liked or chosen',
  request: { query: galleryQuerySchema },
  responses: {
    200: json(galleryPageSchema, 'A page of the gallery, the same for every viewer'),
    400: errorResponses[400],
  },
});

/** The gallery may be a minute old, as the home page is (ARCHITECTURE.md §8.8). */
const GALLERY_MAX_AGE_SECONDS = 60;

const detailRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Artworks'],
  summary: 'An artwork for its detail page',
  request: { params: idParam },
  responses: {
    200: json(artworkDetailSchema, 'Artwork'),
    400: errorResponses[400],
    404: notFound,
  },
});

export interface ArtworkRouteDeps {
  db: Db;
  getSession: GetSession;
  storage: Storage;
  jobs: JobQueue;
  revalidator: Revalidator;
  /** Server digitization is set up (ROADMAP 9.4). */
  digitizer: boolean;
}

const byUser = (c: Context<AppEnv>) => c.get('actor').userId;

/** Reading is open to visitors; every other method needs a session. */
function writesNeedSession(getSession: GetSession): MiddlewareHandler<AppEnv> {
  const required = requireSession(getSession);
  return (c, next) => (c.req.method === 'GET' ? next() : required(c, next));
}

/** /api/v1/artworks */
export function createArtworkRoutes({
  db,
  getSession,
  storage,
  jobs,
  revalidator,
  digitizer,
}: ArtworkRouteDeps) {
  const router = createRouter();

  router.use(writesNeedSession(getSession));
  // ARCHITECTURE.md §11: upload URLs are limited per user per hour.
  const uploadUrlLimit = rateLimit({ limit: 30, windowMs: HOUR, key: byUser });
  router.post('/drafts', uploadUrlLimit);
  router.post('/:id/upload-url', uploadUrlLimit);
  // Each run is a few seconds of the digitizer's CPU.
  router.post('/:id/digitize', rateLimit({ limit: 60, windowMs: HOUR, key: byUser }));
  const writeLimit = rateLimit({ limit: 60, windowMs: MINUTE, key: byUser });
  router.on(['POST', 'PATCH', 'DELETE'], '/:id', writeLimit);
  router.on(['POST', 'DELETE'], '/:id/*', writeLimit);

  return router
    .openapi(galleryRoute, async (c) => {
      // The same for everyone: shared caches may keep it a minute.
      c.header('Cache-Control', `public, max-age=${GALLERY_MAX_AGE_SECONDS}`);
      return c.json(await listGallery(db, storage, c.req.valid('query')), 200);
    })
    .openapi(draftRoute, async (c) =>
      c.json(
        await createArtworkDraft(db, storage, c.get('actor'), c.req.valid('json'), new Date(), {
          digitizer,
        }),
        201,
      ),
    )
    .openapi(digitizeRoute, async (c) =>
      c.json(
        await startDigitization(
          db,
          storage,
          jobs,
          { digitizer },
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        202,
      ),
    )
    .openapi(acceptDigitizationRoute, async (c) =>
      c.json(
        await acceptDigitization(
          db,
          storage,
          jobs,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(completeRoute, async (c) =>
      c.json(
        await completeArtworkUpload(db, storage, jobs, c.get('actor'), c.req.valid('param').id),
        200,
      ),
    )
    .openapi(uploadUrlRoute, async (c) =>
      c.json(await renewArtworkUpload(db, storage, c.get('actor'), c.req.valid('param').id), 200),
    )
    .openapi(updateRoute, async (c) =>
      c.json(
        await updateArtwork(
          db,
          storage,
          jobs,
          revalidator,
          c.get('actor'),
          c.req.valid('param').id,
          c.req.valid('json'),
        ),
        200,
      ),
    )
    .openapi(deleteRoute, async (c) => {
      await deleteArtwork(db, jobs, revalidator, c.get('actor'), c.req.valid('param').id);
      return c.body(null, 204);
    })
    .openapi(likeRoute, async (c) =>
      c.json(await setArtworkLike(db, c.get('actor'), c.req.valid('param').id, true), 200),
    )
    .openapi(unlikeRoute, async (c) =>
      c.json(await setArtworkLike(db, c.get('actor'), c.req.valid('param').id, false), 200),
    )
    .openapi(detailRoute, async (c) => {
      const actor = await getSession(c.req.raw.headers);
      return c.json(await getArtwork(db, storage, actor, c.req.valid('param').id), 200);
    });
}

const orderRoute = createRoute({
  method: 'put',
  path: '/order',
  tags: ['Me'],
  summary: 'Move artworks in the portfolio: new positions for the moved ones only',
  request: body(artworkOrderSchema),
  responses: {
    204: { description: 'Saved' },
    404: json(errorBodySchema, 'An artwork is not yours or does not exist'),
    ...errorResponses,
  },
});

const ownArtworksRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Me'],
  summary: 'My artworks in portfolio order: every visibility, processing and failed ones too',
  request: { query: paginationQuerySchema },
  responses: { 200: json(ownArtworksPageSchema, 'A page of artworks'), ...errorResponses },
});

const ownArtworkRoute = createRoute({
  method: 'get',
  path: '/{id}',
  tags: ['Me'],
  summary: 'One of my artworks, in any state (e.g. while it is processing)',
  request: { params: idParam },
  responses: { 200: json(ownArtworkSchema, 'Artwork'), 404: notFound, ...errorResponses },
});

const digitizationRoute = createRoute({
  method: 'get',
  path: '/{id}/digitization',
  tags: ['Me'],
  summary: 'The latest server digitization run of my draft, with a link to its result',
  request: { params: idParam },
  responses: {
    200: json(digitizationStateSchema, 'Run'),
    404: notFound,
    409: json(errorBodySchema, 'Not a raw draft'),
    ...errorResponses,
  },
});

/** /api/v1/me/artworks */
export function createMeArtworkRoutes({
  db,
  getSession,
  storage,
  revalidator,
}: Omit<ArtworkRouteDeps, 'jobs' | 'digitizer'>) {
  const router = createRouter();
  router.use(requireSession(getSession));
  router.put('/order', rateLimit({ limit: 60, windowMs: MINUTE, key: byUser }));

  return router
    .openapi(ownArtworksRoute, async (c) =>
      c.json(await listMyArtworks(db, storage, c.get('actor'), c.req.valid('query')), 200),
    )
    .openapi(orderRoute, async (c) => {
      await reorderArtworks(db, revalidator, c.get('actor'), c.req.valid('json'));
      return c.body(null, 204);
    })
    .openapi(digitizationRoute, async (c) =>
      c.json(await getDigitization(db, storage, c.get('actor'), c.req.valid('param').id), 200),
    )
    .openapi(ownArtworkRoute, async (c) =>
      c.json(await getOwnArtwork(db, storage, c.get('actor'), c.req.valid('param').id), 200),
    );
}
