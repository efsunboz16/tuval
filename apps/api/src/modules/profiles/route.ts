import { createRoute, z } from '@hono/zod-openapi';
import {
  changeUsernameSchema,
  errorBodySchema,
  mediaCompleteSchema,
  mediaUploadRequestSchema,
  mediaUploadTicketSchema,
  meSchema,
  onboardingSchema,
  ownProfileSchema,
  publicProfileSchema,
  updateProfileSchema,
  usernameAvailabilitySchema,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { rateLimit } from '../../lib/rate-limit';
import { createRouter } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { completeUpload, createUploadUrl } from '../media/service';
import {
  changeUsername,
  checkUsername,
  completeOnboarding,
  getMe,
  getPublicProfile,
  updateProfile,
} from './service';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const json = <Schema extends z.ZodType>(schema: Schema, description: string) => ({
  description,
  content: { 'application/json': { schema } },
});

const errors = {
  400: json(errorBodySchema, 'Validation failed'),
  401: json(errorBodySchema, 'Not signed in'),
  403: json(errorBodySchema, 'Not allowed'),
  429: json(errorBodySchema, 'Too many requests'),
};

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

export interface ProfileRouteDeps {
  db: Db;
  getSession: GetSession;
}

export interface MeRouteDeps extends ProfileRouteDeps {
  storage: Storage;
}

export function createMeRoutes({ db, getSession, storage }: MeRouteDeps) {
  const router = createRouter();

  router.use(requireSession(getSession));

  const byUser = (c: { get: (key: 'actor') => { userId: string } }) => c.get('actor').userId;
  const writeLimit = rateLimit({ limit: 30, windowMs: MINUTE, key: byUser });
  router.use('/profile', writeLimit);
  router.use('/username', writeLimit);
  router.use('/onboarding', writeLimit);
  router.use('/media/complete', writeLimit);
  router.use('/username-available', rateLimit({ limit: 60, windowMs: MINUTE, key: byUser }));
  // ARCHITECTURE.md §11: upload URLs are limited per user per hour.
  router.use('/media/upload-url', rateLimit({ limit: 30, windowMs: HOUR, key: byUser }));

  return router
    .openapi(meRoute, async (c) => c.json(await getMe(db, c.get('actor')), 200))
    .openapi(updateProfileRoute, async (c) =>
      c.json(await updateProfile(db, c.get('actor'), c.req.valid('json')), 200),
    )
    .openapi(usernameAvailableRoute, async (c) =>
      c.json(await checkUsername(db, c.get('actor'), c.req.valid('query').u), 200),
    )
    .openapi(changeUsernameRoute, async (c) =>
      c.json(await changeUsername(db, c.get('actor'), c.req.valid('json').username), 200),
    )
    .openapi(onboardingRoute, async (c) =>
      c.json(await completeOnboarding(db, c.get('actor'), c.req.valid('json')), 200),
    )
    .openapi(uploadUrlRoute, async (c) =>
      c.json(await createUploadUrl(storage, c.get('actor'), c.req.valid('json')), 200),
    )
    .openapi(completeUploadRoute, async (c) =>
      c.json(await completeUpload(db, storage, c.get('actor'), c.req.valid('json')), 200),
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

/** Public: no session required. A session only matters for owners viewing their own draft. */
export function createProfileRoutes({ db, getSession }: ProfileRouteDeps) {
  return createRouter().openapi(publicProfileRoute, async (c) => {
    const actor = await getSession(c.req.raw.headers);
    const username = c.req.valid('param').username.toLocaleLowerCase('tr-TR');
    return c.json(await getPublicProfile(db, actor, username), 200);
  });
}
