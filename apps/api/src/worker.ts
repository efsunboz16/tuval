/**
 * The job worker on its own, for deployments that run it apart from the API
 * (WORKER_INLINE=false on the API). `pnpm --filter @tuval/api start:worker`
 */
import { env } from './env';
import { startBoss } from './jobs/boss';
import { startWorker } from './jobs/worker';
import { createPgBossQueue } from './lib/jobs';
import { createRuntime } from './runtime';

const { logger, pool, db, storage } = createRuntime();

const boss = await startBoss({ connectionString: env.DATABASE_URL, logger });
await startWorker(boss, { db, storage, jobs: createPgBossQueue(boss), logger });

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
