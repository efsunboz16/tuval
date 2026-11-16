import { serve } from '@hono/node-server';

import { createApp } from './app';
import { env } from './env';
import { createPool, pingDb } from './db/client';
import { createLogger } from './lib/logger';

const logger = createLogger({
  level: env.LOG_LEVEL,
  pretty: env.NODE_ENV === 'development',
});

const pool = createPool(env.DATABASE_URL, logger);

const app = createApp({
  logger,
  appUrl: env.APP_URL,
  pingDb: () => pingDb(pool),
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
