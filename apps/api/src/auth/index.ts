import { expo } from '@better-auth/expo';
import { BRAND } from '@tuval/shared';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import type { Db } from '../db/client';
import * as schema from '../db/schema';
import type { Logger } from '../lib/logger';
import type { Mail, Mailer } from '../lib/mailer';
import { resetPasswordEmail, verificationEmail } from './emails';

const ONE_HOUR = 60 * 60;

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

    // Server side of the mobile integration. The app itself arrives in Phase 8.
    plugins: [expo()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
