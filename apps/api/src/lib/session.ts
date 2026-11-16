import type { PlatformRole, UserStatus } from '@tuval/shared';
import type { MiddlewareHandler } from 'hono';

import { AppError } from './errors';
import type { LoggerVariables } from './logger';

/** The signed-in user making the request. */
export interface Actor {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  platformRole: PlatformRole;
  status: UserStatus;
}

/** Resolves the session carried by a request (cookie or bearer), or null when there is none. */
export type GetSession = (headers: Headers) => Promise<Actor | null>;

export interface SessionVariables {
  actor: Actor;
}

/** Rejects requests without a valid session and exposes the actor as `c.get('actor')`. */
export function requireSession(
  getSession: GetSession,
): MiddlewareHandler<{ Variables: LoggerVariables & SessionVariables }> {
  return async (c, next) => {
    const actor = await getSession(c.req.raw.headers);
    if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');

    c.set('actor', actor);
    await next();
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated writes: a browser always sends Origin on
 * cross-site writes, so a present Origin must be ours. Requests without Origin come
 * from non-browser clients, which cannot ride on a victim's cookies.
 */
export function requireTrustedOrigin(trustedOrigin: string): MiddlewareHandler {
  return async (c, next) => {
    const origin = c.req.header('origin');
    if (!SAFE_METHODS.has(c.req.method) && origin !== undefined && origin !== trustedOrigin) {
      throw new AppError('FORBIDDEN', 'Cross-site request rejected');
    }
    await next();
  };
}
