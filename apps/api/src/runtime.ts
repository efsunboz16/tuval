import { createDb, createPool } from './db/client';
import { env } from './env';
import { createLogger } from './lib/logger';
import { createS3Storage } from './lib/storage';

/** What both the API process and a separate worker process build from the environment. */
export function createRuntime() {
  const logger = createLogger({
    level: env.LOG_LEVEL,
    pretty: env.NODE_ENV === 'development',
  });
  const pool = createPool(env.DATABASE_URL, logger);
  const storage = createS3Storage({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    buckets: { public: env.S3_BUCKET_PUBLIC, private: env.S3_BUCKET_PRIVATE },
  });
  return { logger, pool, db: createDb(pool), storage };
}
