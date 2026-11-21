import { expo } from '@better-auth/expo';
import { BRAND, signupConsentsSchema, type PlatformRole, type UserStatus } from '@tuval/shared';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import * as schema from '../db/schema';
import type { Logger } from '../lib/logger';
import type { Actor, GetSession } from '../lib/session';
import type { Mail, Mailer } from '../lib/mailer';
import { ensureProfile } from '../modules/profiles/service';
import { resetPasswordEmail, verificationEmail } from './emails';

const ONE_HOUR = 60 * 60;
const EMAIL_SIGN_UP_PATH = '/sign-up/email';

export interface AuthConfig {
  db: Db;
  mailer: Mailer;
  logger: Logger;
  secret: string;
  /** Public address of the auth endpoints: the web origin, which proxies /api to us. */
  baseUrl: string;
  /** Web origin; allowed to call the auth endpoints with credentials. */
  appUrl: string;
  isDevelopment: boolean;
  /** Google sign-in is enabled only when both the client id(s) and the secret are present. */
  google?: { clientIds: string[]; clientSecret: string };
}

export function createAuth(config: AuthConfig) {
  const { db, mailer, logger } = config;

  // Mail is sent without awaiting so response time does not reveal whether an
  // address has an account. Failures are logged without the recipient address.
  const sendInBackground = (kind: string, mail: Mail) => {
    void mailer.send(mail).catch((error: unknown) => {
      logger.error({ err: error, kind }, 'failed to send auth email');
    });
  };

  return betterAuth({
    appName: BRAND.name,
    secret: config.secret,
    baseURL: config.baseUrl,
    basePath: '/api/auth',
    database: drizzleAdapter(db, { provider: 'pg', schema }),

    // Web origin, the mobile app scheme, and the Expo dev client in development.
    trustedOrigins: [config.appUrl, 'tuval://', ...(config.isDevelopment ? ['exp://'] : [])],

    advanced: {
      // Ids are UUIDv7 produced by the database default (see db/schema/auth.ts).
      database: { generateId: false },
    },

    user: {
      additionalFields: {
        // `input: false`: clients can never set these, only admin code paths can.
        platformRole: { type: 'string', defaultValue: 'user', input: false },
        status: { type: 'string', defaultValue: 'active', input: false },
        deletionRequestedAt: { type: 'date', required: false, input: false },
      },
    },

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      resetPasswordTokenExpiresIn: ONE_HOUR,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url }) => {
        sendInBackground(
          'reset-password',
          resetPasswordEmail({ to: user.email, name: user.name, url }),
        );
        return Promise.resolve();
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: ONE_HOUR,
      sendVerificationEmail: ({ user, url }) => {
        sendInBackground(
          'verify-email',
          verificationEmail({ to: user.email, name: user.name, url }),
        );
        return Promise.resolve();
      },
    },

    socialProviders: config.google
      ? {
          google: {
            // One client id per platform (web, android, ios); all are accepted for ID-token sign-in.
            clientId: config.google.clientIds,
            clientSecret: config.google.clientSecret,
          },
        }
      : {},

    hooks: {
      // Email sign-up must carry the mandatory declarations (terms, privacy notice and,
      // for minors, guardian consent). Google sign-ups give them on the welcome step.
      before: createAuthMiddleware((ctx) => {
        if (ctx.path !== EMAIL_SIGN_UP_PATH) return Promise.resolve();
        if (!signupConsentsSchema.safeParse(ctx.body).success) {
          throw new APIError('BAD_REQUEST', {
            code: 'CONSENTS_REQUIRED',
            message: 'Terms and privacy notice must be accepted; minors need guardian consent.',
          });
        }
        return Promise.resolve();
      }),
    },

    databaseHooks: {
      user: {
        create: {
          // Every new account gets a profile and a portfolio right away.
          after: async (user, ctx) => {
            const declared =
              ctx?.path === EMAIL_SIGN_UP_PATH
                ? signupConsentsSchema.safeParse(ctx.body)
                : undefined;
            try {
              await ensureProfile(db, {
                userId: user.id,
                name: user.name,
                ...(declared?.success ? { consents: declared.data } : {}),
              });
            } catch (error) {
              // Do not fail the sign-up: GET /me repairs a missing profile with ensureProfile().
              logger.error({ err: error, userId: user.id }, 'failed to create profile on sign-up');
            }
          },
        },
      },
    },

    // Server side of the mobile integration. The app itself arrives in Phase 8.
    plugins: [expo()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * Adapts Better Auth's session lookup to the Actor the rest of the API works with, adding
 * whether the welcome step is done. A missing profile (the sign-up hook failed; GET /me
 * makes it) reads as not done.
 */
export function createSessionReader(auth: Auth, db: Db): GetSession {
  return async (headers) => {
    const session = await auth.api.getSession({ headers });
    if (!session) return null;

    const { user } = session;
    const [profile] = await db
      .select({ onboardedAt: schema.profiles.onboardedAt })
      .from(schema.profiles)
      .where(eq(schema.profiles.userId, user.id))
      .limit(1);
    const actor: Actor = {
      userId: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      platformRole: user.platformRole as PlatformRole,
      status: user.status as UserStatus,
      onboarded: Boolean(profile?.onboardedAt),
    };
    return actor;
  };
}
