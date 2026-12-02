import { serve } from '@hono/node-server';

import { createApp } from './app';
import { createAuth, createSessionReader } from './auth';
import { pingDb } from './db/client';
import { env } from './env';
import { startBoss } from './jobs/boss';
import { startWorker } from './jobs/worker';
import { createPgBossQueue } from './lib/jobs';
import { createRevalidator } from './lib/revalidate';
import { createSmtpMailer } from './lib/mailer';
import { createLiveChannel, createPgChangeSource } from './modules/live-events/channel';
import { createExpoPushSender } from './modules/push/expo';
import { createRuntime } from './runtime';

const { logger, pool, db, storage, digitizer } = createRuntime();

const googleClientIds = [
  env.GOOGLE_CLIENT_ID_WEB,
  env.GOOGLE_CLIENT_ID_ANDROID,
  env.GOOGLE_CLIENT_ID_IOS,
].filter((id) => id !== undefined);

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

// The API always sends jobs; it also works them when WORKER_INLINE is on (the default).
const revalidator = createRevalidator({
  url: env.WEB_REVALIDATE_URL,
  secret: env.REVALIDATE_SECRET,
  logger,
});
if (!digitizer) logger.info('Server digitization is off: DIGITIZER_URL or DIGITIZER_SECRET unset');

const boss = await startBoss({ connectionString: env.DATABASE_URL, logger });
const jobs = createPgBossQueue(boss);
if (env.WORKER_INLINE) {
  const push = createExpoPushSender({ accessToken: env.EXPO_ACCESS_TOKEN, logger });
  await startWorker(boss, { db, storage, jobs, logger, revalidator, push, digitizer });
} else {
  logger.info('WORKER_INLINE=false: jobs are worked by a separate process (pnpm start:worker)');
}

// Live events' channel: every process hears every change through Postgres (EVENTS.md §6).
const liveChannel = createLiveChannel({
  db,
  storage,
  logger,
  source: createPgChangeSource({ connectionString: env.DATABASE_URL, logger }),
});
await liveChannel.start();

const app = createApp({
  logger,
  appUrl: env.APP_URL,
  pingDb: () => pingDb(pool),
  authHandler: auth.handler,
  getSession: createSessionReader(auth, db),
  db,
  storage,
  jobs,
  revalidator,
  clubs: { requiresApproval: env.CLUB_REQUIRES_APPROVAL },
  digitizer: digitizer !== undefined,
  liveChannel,
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  logger.info(`API listening on http://localhost:${info.port}`);
});
// An idle connection outlives the client's and any proxy's (60 s is the usual), so the
// server is never the one to close it as a request goes out on it. Node's 5 s default
// lost a vote that way under load (ROADMAP 11.7, docs/YUK-TESTI.md).
if ('keepAliveTimeout' in server) {
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}

let shuttingDown = false;

function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, shutting down`);

  // Open streams would keep the server from closing; clients reconnect to the next one.
  void liveChannel.close();
  server.close(() => {
    // Running jobs get a moment to finish; unfinished ones are retried after a restart.
    boss
      .stop({ graceful: true, timeout: 20_000 })
      .then(() => pool.end())
      .catch((error: unknown) => logger.error({ err: error }, 'failed to shut down cleanly'))
      .finally(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
