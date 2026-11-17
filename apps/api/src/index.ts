import { serve } from '@hono/node-server';

import { createApp } from './app';
import { createAuth, createSessionReader } from './auth';
import { env } from './env';
import { createDb, createPool, pingDb } from './db/client';
import { createLoggingJobQueue } from './lib/jobs';
import { createLogger } from './lib/logger';
import { createSmtpMailer } from './lib/mailer';
import { createS3Storage } from './lib/storage';

const logger = createLogger({
  level: env.LOG_LEVEL,
  pretty: env.NODE_ENV === 'development',
});

const pool = createPool(env.DATABASE_URL, logger);

const googleClientIds = [
  env.GOOGLE_CLIENT_ID_WEB,
  env.GOOGLE_CLIENT_ID_ANDROID,
  env.GOOGLE_CLIENT_ID_IOS,
].filter((id) => id !== undefined);

const db = createDb(pool);

const auth = createAuth({
  db,
  mailer: createSmtpMailer(env.SMTP_URL, env.MAIL_FROM),
  logger,
  secret: env.BETTER_AUTH_SECRET,
  baseUrl: env.BETTER_AUTH_URL,
  appUrl: env.APP_URL,
  isDevelopment: env.NODE_ENV === 'development',
  ...(env.GOOGLE_CLIENT_SECRET && googleClientIds.length > 0
    ? { google: { clientIds: googleClientIds, clientSecret: env.GOOGLE_CLIENT_SECRET } }
    : {}),
});

if (!env.GOOGLE_CLIENT_SECRET) {
  logger.warn('Google sign-in is disabled: GOOGLE_CLIENT_SECRET is not set');
}

const app = createApp({
  logger,
  appUrl: env.APP_URL,
  pingDb: () => pingDb(pool),
  authHandler: auth.handler,
  getSession: createSessionReader(auth),
  db,
  storage: createS3Storage({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    buckets: { public: env.S3_BUCKET_PUBLIC, private: env.S3_BUCKET_PRIVATE },
  }),
  // pg-boss arrives in ROADMAP 4.3; until then jobs are only logged.
  jobs: createLoggingJobQueue(logger),
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  logger.info(`API listening on http://localhost:${info.port}`);
});

let shuttingDown = false;

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, shutting down`);

  server.close(() => {
    pool
      .end()
      .catch((error: unknown) => logger.error({ err: error }, 'failed to close postgres pool'))
      .finally(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
