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
  /** Whether the welcome step is done (`profiles.onboardedAt`); until then only it is open. */
  onboarded: boolean;
}

/** Resolves the session carried by a request (cookie or bearer), or null when there is none. */
export type GetSession = (headers: Headers) => Promise<Actor | null>;

export interface SessionVariables {
  actor: Actor;
}

/**
 * Rejects requests without a valid session and exposes the actor as `c.get('actor')`.
 * An account that has not finished the welcome step is turned away too
 * (ONBOARDING_REQUIRED), except by the routes that finish it (`beforeOnboarding`).
 */
export function requireSession(
  getSession: GetSession,
  { beforeOnboarding = false }: { beforeOnboarding?: boolean } = {},
): MiddlewareHandler<{ Variables: LoggerVariables & SessionVariables }> {
  return async (c, next) => {
    const actor = await getSession(c.req.raw.headers);
    if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    if (!actor.onboarded && !beforeOnboarding) throw onboardingRequired();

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

const onboardingRequired = () =>
  new AppError('ONBOARDING_REQUIRED', 'Finish the welcome step to continue');

/**
 * For routes behind `requireSession(…, { beforeOnboarding: true })`: lets through only the
 * requests that finish the welcome step, or leave the account.
 */
export function onboardingOnly(
  allowed: (method: string, path: string) => boolean,
): MiddlewareHandler<{ Variables: LoggerVariables & SessionVariables }> {
  return async (c, next) => {
    if (!c.get('actor').onboarded && !allowed(c.req.method, c.req.path)) {
      throw onboardingRequired();
    }
    await next();
  };
}
