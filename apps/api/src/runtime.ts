import { createDb, createPool } from './db/client';
import { env } from './env';
import { createDigitizerClient } from './lib/digitizer';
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
  // Server digitization (ROADMAP 9.4): both values, or the app digitizes on the phone.
  const digitizer =
    env.DIGITIZER_URL && env.DIGITIZER_SECRET
      ? createDigitizerClient({ url: env.DIGITIZER_URL, secret: env.DIGITIZER_SECRET })
      : undefined;
  return { logger, pool, db: createDb(pool), storage, digitizer };
}
