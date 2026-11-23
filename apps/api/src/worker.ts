/**
 * The job worker on its own, for deployments that run it apart from the API
 * (WORKER_INLINE=false on the API). `pnpm --filter @tuval/api start:worker`
 */
import { env } from './env';
import { startBoss } from './jobs/boss';
import { startWorker } from './jobs/worker';
import { createPgBossQueue } from './lib/jobs';
import { createRevalidator } from './lib/revalidate';
import { createExpoPushSender } from './modules/push/expo';
import { createRuntime } from './runtime';

const { logger, pool, db, storage, digitizer } = createRuntime();

const boss = await startBoss({ connectionString: env.DATABASE_URL, logger });
// A worker apart from the API tells the web of changes too; the API's own home cache
// then simply expires (it lives in the other process).
const revalidator = createRevalidator({
  url: env.WEB_REVALIDATE_URL,
  secret: env.REVALIDATE_SECRET,
  logger,
});
await startWorker(boss, {
  db,
  storage,
  jobs: createPgBossQueue(boss),
  logger,
  revalidator,
  push: createExpoPushSender({ accessToken: env.EXPO_ACCESS_TOKEN, logger }),
  digitizer,
});

let stopping = false;

function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  logger.info(`${signal} received, stopping the worker`);
  boss
    .stop({ graceful: true, timeout: 20_000 })
    .then(() => pool.end())
    .catch((error: unknown) => logger.error({ err: error }, 'failed to stop cleanly'))
    .finally(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
