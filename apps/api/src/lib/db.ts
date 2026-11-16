import pg from 'pg';

import type { Logger } from './logger';

export type Pool = pg.Pool;

export function createPool(connectionString: string, logger: Logger): Pool {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 3_000,
  });

  // Idle clients can error when the server restarts; without a listener that crashes the process.
  pool.on('error', (error) => {
    logger.error({ err: error }, 'idle postgres client error');
  });

  return pool;
}

const PING_TIMEOUT_MS = 2_000;

/** True when the database answers a trivial query in time. Never throws. */
export async function pingDb(pool: Pool): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('ping timed out')), PING_TIMEOUT_MS);
  });

  try {
    await Promise.race([pool.query('select 1'), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
