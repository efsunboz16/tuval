import { runMigrations } from '../db/migrate';
import { env } from '../env';
import { createLogger } from '../lib/logger';

const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.NODE_ENV === 'development' });

try {
  await runMigrations(env.DATABASE_URL);
  logger.info('migrations are up to date');
} catch (error) {
  logger.error({ err: error }, 'migration failed');
  process.exitCode = 1;
}
