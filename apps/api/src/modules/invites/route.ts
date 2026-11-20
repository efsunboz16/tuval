import { createRoute, z } from '@hono/zod-openapi';
import {
  errorBodySchema,
  inviteAcceptedSchema,
  invitePreviewSchema,
  inviteTokenSchema,
} from '@tuval/shared';
import type { Context } from 'hono';

import type { Db } from '../../db/client';
import { errorResponses, json } from '../../lib/openapi';
import { rateLimit } from '../../lib/rate-limit';
import type { Revalidator } from '../../lib/revalidate';
import { createRouter, type AppEnv } from '../../lib/router';
import { requireSession, type GetSession } from '../../lib/session';
import { acceptInvite, previewInvite } from './service';

const tokenParam = z.object({ token: inviteTokenSchema });
const notFound = json(errorBodySchema, 'No such invite, or its club is gone');

const previewRoute = createRoute({
  method: 'get',
  path: '/{token}',
  tags: ['Invites'],
  summary: 'What an invite link leads to: the club, the role it gives, whether it still works',
  request: { params: tokenParam },
  responses: {
    200: json(invitePreviewSchema, 'The invite'),
    400: errorResponses[400],
    404: notFound,
  },
});

const acceptRoute = createRoute({
  method: 'post',
  path: '/{token}/accept',
  tags: ['Invites'],
  summary: 'Join the club through the link (signed in; never on page load)',
  request: { params: tokenParam },
  responses: {
    200: json(inviteAcceptedSchema, 'Joined'),
    404: notFound,
    410: json(errorBodySchema, 'The link was revoked, has expired or is used up'),
    ...errorResponses,
  },
});

export interface InviteRouteDeps {
  db: Db;
  getSession: GetSession;
  revalidator: Revalidator;
}

const MINUTE = 60_000;

/** /api/v1/invites */
export function createInviteRoutes({ db, getSession, revalidator }: InviteRouteDeps) {
  const router = createRouter();
  // ARCHITECTURE.md §11: accepting is limited per person (it needs a session, and behind
  // the web's proxy the client address cannot be trusted).
  router.post(
    '/:token/accept',
    requireSession(getSession),
    rateLimit({ limit: 10, windowMs: MINUTE, key: (c: Context<AppEnv>) => c.get('actor').userId }),
  );

  return router
    .openapi(previewRoute, async (c) =>
      c.json(
        await previewInvite(db, await getSession(c.req.raw.headers), c.req.valid('param').token),
        200,
      ),
    )
    .openapi(acceptRoute, async (c) =>
      c.json(
        await acceptInvite(
          db,
          revalidator,
          c.get('logger'),
          c.get('actor'),
          c.req.valid('param').token,
        ),
        200,
      ),
    );
}
