import { createRoute, z } from '@hono/zod-openapi';
import {
  accountDeletionRequestSchema,
  accountDeletionStateSchema,
  artworkDetailSchema,
  changeUsernameSchema,
  errorBodySchema,
  mediaCompleteSchema,
  mediaUploadRequestSchema,
  mediaUploadTicketSchema,
  meSchema,
  onboardingSchema,
  ownPortfolioSchema,
  ownProfileSchema,
  paginationQuerySchema,
  portfolioDataSchema,
  profileArtworksPageSchema,
  publicProfileSchema,
  updateProfileSchema,
  usernameAvailabilitySchema,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import { createRouter } from '../../lib/router';
import { onboardingOnly, requireSession, type GetSession } from '../../lib/session';
import type { Revalidator } from '../../lib/revalidate';
import type { Storage } from '../../lib/storage';
import { getArtworkBySlug, listProfileArtworks } from '../artworks/service';
import { completeUpload, createUploadUrl } from '../media/service';
import {
  cancelAccountDeletion,
  changeUsername,
  checkUsername,
  completeOnboarding,
  getMe,
  getMyPortfolio,
  getPublicProfile,
  requestAccountDeletion,
  saveMyPortfolio,
  updateProfile,
} from './service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const errors = errorResponses;

const meRoute = createRoute({
  method: 'get',
  path: '/',
  tags: ['Me'],
  summary: 'The signed-in user, their profile and account state',
  responses: { 200: json(meSchema, 'Current user'), 401: errors[401] },
});

const updateProfileRoute = createRoute({
  method: 'patch',
  path: '/profile',
  tags: ['Me'],
  summary: 'Update profile fields',
  request: {
    body: { required: true, content: { 'application/json': { schema: updateProfileSchema } } },
  },
  responses: { 200: json(ownProfileSchema, 'Updated profile'), ...errors },
});

const usernameAvailableRoute = createRoute({
  method: 'get',
  path: '/username-available',
  tags: ['Me'],
  summary: 'Check whether a username can be taken',
  request: { query: z.object({ u: z.string().min(1).max(64) }) },
  responses: {
    200: json(usernameAvailabilitySchema, 'Availability'),
    ...errors,
  },
});

const changeUsernameRoute = createRoute({
  method: 'patch',
  path: '/username',
  tags: ['Me'],
  summary: 'Change the username (first change is free, then once every 30 days)',
  request: {
    body: { required: true, content: { 'application/json': { schema: changeUsernameSchema } } },
  },
  responses: {
    200: json(ownProfileSchema, 'Updated profile'),
    409: json(errorBodySchema, 'USERNAME_TAKEN or USERNAME_CHANGE_TOO_SOON'),
    ...errors,
  },
});

const onboardingRoute = createRoute({
  method: 'post',
  path: '/onboarding',
  tags: ['Me'],
  summary: 'Complete the welcome step: username, title, wall colour and, if missing, consents',
  request: {
    body: { required: true, content: { 'application/json': { schema: onboardingSchema } } },
  },
  responses: {
    200: json(meSchema, 'Current user after onboarding'),
    409: json(errorBodySchema, 'USERNAME_TAKEN or USERNAME_CHANGE_TOO_SOON'),
    ...errors,
  },
});

const uploadUrlRoute = createRoute({
  method: 'post',
  path: '/media/upload-url',
  tags: ['Me'],
  summary: 'Presigned PUT for an avatar or cover image (JPEG, PNG or WebP, up to 10 MB)',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: mediaUploadRequestSchema } },
    },
  },
  responses: { 200: json(mediaUploadTicketSchema, 'Upload ticket'), ...errors },
});

const completeUploadRoute = createRoute({
  method: 'post',
  path: '/media/complete',
  tags: ['Me'],
  summary: 'Process a finished upload and set it as the avatar or cover',
  request: {
    body: { required: true, content: { 'application/json': { schema: mediaCompleteSchema } } },
  },
  responses: {
    200: json(ownProfileSchema, 'Updated profile'),
    404: json(errorBodySchema, 'UPLOAD_NOT_FOUND'),
    422: json(errorBodySchema, 'UPLOAD_INVALID'),
    ...errors,
  },
});

const portfolioRoute = createRoute({
  method: 'get',
  path: '/portfolio',
  tags: ['Me'],
  summary: 'My portfolio blocks and page settings',
  responses: { 200: json(ownPortfolioSchema, 'Portfolio'), ...errors },
});

const savePortfolioRoute = createRoute({
  method: 'put',
  path: '/portfolio',
  tags: ['Me'],
  summary: 'Save the portfolio blocks and page settings (wall, hanging, label style)',
  request: {
    body: { required: true, content: { 'application/json': { schema: portfolioDataSchema } } },
  },
  responses: { 200: json(ownPortfolioSchema, 'Saved portfolio'), ...errors },
});

const deleteAccountRoute = createRoute({
  method: 'post',
  path: '/delete',
  tags: ['Me'],
  summary: 'Ask for the account to be deleted (hidden at once, erased after 30 days)',
  request: {
    body: {
      required: true,
      content: { 'application/json': { schema: accountDeletionRequestSchema } },
    },
  },
  responses: { 200: json(accountDeletionStateSchema, 'Deletion pending'), ...errors },
});

const cancelDeletionRoute = createRoute({
  method: 'post',
  path: '/delete/cancel',
  tags: ['Me'],
  summary: 'Take back a pending deletion request',
  responses: { 200: json(accountDeletionStateSchema, 'Account active again'), ...errors },
});

export interface ProfileRouteDeps {
  db: Db;
  getSession: GetSession;
}

export interface MeRouteDeps extends ProfileRouteDeps {
  storage: Storage;
  revalidator: Revalidator;
}

/**
 * What an account may do before the welcome step is done (ARCHITECTURE.md §8.1): read
 * itself, finish the step (username, photo, consents) or ask for its deletion.
 */
const BEFORE_ONBOARDING = new Set([
  'GET /',
  'GET /username-available',
  'PATCH /username',
  'POST /onboarding',
  'POST /media/upload-url',
  'POST /media/complete',
  'POST /delete',
  'POST /delete/cancel',
]);
const ME_PREFIX = '/api/v1/me';

export function createMeRoutes({ db, getSession, storage, revalidator }: MeRouteDeps) {
  const router = createRouter();

  router.use(requireSession(getSession, { beforeOnboarding: true }));
  router.use(
    onboardingOnly((method, path) => {
      const rest = path.startsWith(ME_PREFIX) ? path.slice(ME_PREFIX.length) : path;
      return BEFORE_ONBOARDING.has(`${method} ${rest.replace(/\/$/, '') || '/'}`);
    }),
  );

  const byUser = (c: { get: (key: 'actor') => { userId: string } }) => c.get('actor').userId;
  const writeLimit = rateLimit({ limit: 30, windowMs: MINUTE, key: byUser });
  router.use('/profile', writeLimit);
  router.use('/username', writeLimit);
  router.use('/onboarding', writeLimit);
  router.use('/media/complete', writeLimit);
  router.put('/portfolio', writeLimit);
  router.use('/delete/*', rateLimit({ limit: 10, windowMs: HOUR, key: byUser }));
  router.post('/delete', rateLimit({ limit: 10, windowMs: HOUR, key: byUser }));
  router.use('/username-available', rateLimit({ limit: 60, windowMs: MINUTE, key: byUser }));
  // ARCHITECTURE.md §11: upload URLs are limited per user per hour.
  router.use('/media/upload-url', rateLimit({ limit: 30, windowMs: HOUR, key: byUser }));

  return router
    .openapi(meRoute, async (c) => c.json(await getMe(db, c.get('actor')), 200))
    .openapi(updateProfileRoute, async (c) =>
      c.json(await updateProfile(db, revalidator, c.get('actor'), c.req.valid('json')), 200),
    )
    .openapi(usernameAvailableRoute, async (c) =>
      c.json(await checkUsername(db, c.get('actor'), c.req.valid('query').u), 200),
    )
    .openapi(changeUsernameRoute, async (c) =>
      c.json(
        await changeUsername(db, revalidator, c.get('actor'), c.req.valid('json').username),
        200,
      ),
    )
    .openapi(onboardingRoute, async (c) =>
      c.json(await completeOnboarding(db, revalidator, c.get('actor'), c.req.valid('json')), 200),
    )
    .openapi(uploadUrlRoute, async (c) =>
      c.json(await createUploadUrl(storage, c.get('actor'), c.req.valid('json')), 200),
    )
    .openapi(completeUploadRoute, async (c) =>
      c.json(
        await completeUpload(db, storage, revalidator, c.get('actor'), c.req.valid('json')),
        200,
      ),
    )
    .openapi(portfolioRoute, async (c) => c.json(await getMyPortfolio(db, c.get('actor')), 200))
    .openapi(savePortfolioRoute, async (c) =>
      c.json(await saveMyPortfolio(db, revalidator, c.get('actor'), c.req.valid('json')), 200),
    )
    .openapi(deleteAccountRoute, async (c) =>
      c.json(
        await requestAccountDeletion(db, revalidator, c.get('actor'), c.req.valid('json')),
        200,
      ),
    )
    .openapi(cancelDeletionRoute, async (c) =>
      c.json(await cancelAccountDeletion(db, revalidator, c.get('actor')), 200),
    );
}

const publicProfileRoute = createRoute({
  method: 'get',
  path: '/{username}',
  tags: ['Profiles'],
  summary: 'A public profile by username',
  request: { params: z.object({ username: z.string().min(1).max(64) }) },
  responses: {
    200: json(publicProfileSchema, 'Profile'),
    404: json(errorBodySchema, 'No such profile, or it is not public'),
  },
});

const profileArtworksRoute = createRoute({
  method: 'get',
  path: '/{username}/artworks',
  tags: ['Profiles'],
  summary: "The works a portfolio hangs, in the artist's order",
  request: {
    params: z.object({ username: z.string().min(1).max(64) }),
    query: paginationQuerySchema,
  },
  responses: {
    200: json(profileArtworksPageSchema, 'A page of artworks'),
    404: json(errorBodySchema, 'No such profile, or it is not public'),
  },
});

const profileArtworkRoute = createRoute({
  method: 'get',
  path: '/{username}/artworks/{slug}',
  tags: ['Profiles'],
  summary: 'An artwork by its page address (/@username/slug)',
  request: {
    params: z.object({
      username: z.string().min(1).max(64),
      slug: z.string().min(1).max(200),
    }),
  },
  responses: {
    200: json(artworkDetailSchema, 'Artwork'),
    404: json(errorBodySchema, 'No such artwork, or the viewer may not see it'),
  },
});

/** Public: no session required. A session only matters for owners viewing their own draft. */
export function createProfileRoutes({ db, getSession, storage }: Omit<MeRouteDeps, 'revalidator'>) {
  return createRouter()
    .openapi(publicProfileRoute, async (c) => {
      const actor = await getSession(c.req.raw.headers);
      const username = c.req.valid('param').username.toLocaleLowerCase('tr-TR');
      return c.json(await getPublicProfile(db, actor, username), 200);
    })
    .openapi(profileArtworksRoute, async (c) => {
      const actor = await getSession(c.req.raw.headers);
      const username = c.req.valid('param').username.toLocaleLowerCase('tr-TR');
      const page = await listProfileArtworks(db, storage, actor, username, c.req.valid('query'));
      return c.json(page, 200);
    })
    .openapi(profileArtworkRoute, async (c) => {
      const actor = await getSession(c.req.raw.headers);
      const { username, slug } = c.req.valid('param');
      const artwork = await getArtworkBySlug(
        db,
        storage,
        actor,
        username.toLocaleLowerCase('tr-TR'),
        slug.toLowerCase(),
      );
      return c.json(artwork, 200);
    });
}
