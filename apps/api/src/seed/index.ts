import { createDb, createPool, type Db } from '../db/client';
import { env } from '../env';
import { createLogger } from '../lib/logger';

const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });

if (env.NODE_ENV === 'production') {
  logger.error('refusing to seed a production database');
  process.exit(1);
}

/** Seeders run in order. Each must be idempotent: running twice changes nothing. */
const seeders: { name: string; run: (db: Db) => Promise<void> }[] = [
  // Fictional artists, clubs, posts and competitions are registered here in task 3.6.
];

const pool = createPool(env.DATABASE_URL, logger);

try {
  const db = createDb(pool);
  for (const seeder of seeders) {
    logger.info(`seeding ${seeder.name}`);
    await seeder.run(db);
  }
  logger.info(seeders.length === 0 ? 'nothing to seed yet' : 'seed complete');
} catch (error) {
  logger.error({ err: error }, 'seed failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
