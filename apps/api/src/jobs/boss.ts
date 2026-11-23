import { PgBoss } from 'pg-boss';

import { JOB_NAMES, retryOf } from '../lib/jobs';
import type { Logger } from '../lib/logger';

/** pg-boss keeps its tables in its own schema; Drizzle migrations never touch it. */
export const BOSS_SCHEMA = 'pgboss';

export interface BossOptions {
  connectionString: string;
  logger: Logger;
  schema?: string;
}

/**
 * Starts pg-boss (it installs or migrates its schema on start) and makes sure every
 * queue exists with the current retry settings. Both the API, which only sends, and the
 * worker, which also works, need a started boss.
 */
export async function startBoss({
  connectionString,
  logger,
  schema = BOSS_SCHEMA,
}: BossOptions): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString,
    schema,
    // Free-tier Postgres has few connections; the API pool needs most of them.
    max: 3,
    application_name: 'tuval-jobs',
  });
  boss.on('error', (error: unknown) => logger.error({ err: error }, 'pg-boss error'));
  await boss.start();

  for (const name of JOB_NAMES) {
    const retry = retryOf(name);
    if (await boss.getQueue(name)) await boss.updateQueue(name, retry);
    else await boss.createQueue(name, retry);
  }
  return boss;
}
