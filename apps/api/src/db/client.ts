import type { ExtractTablesWithRelations } from 'drizzle-orm';
import { drizzle, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import pg from 'pg';

import type { Logger } from '../lib/logger';
import * as schema from './schema';

export type Pool = pg.Pool;

type Schema = typeof schema;

/**
 * What repositories accept: the root database or a transaction, interchangeably.
 * Always pass this in as a parameter instead of importing a global connection, so a
 * caller (a service transaction, or a test) decides which connection the query uses.
 */
export type Db = PgDatabase<NodePgQueryResultHKT, Schema, ExtractTablesWithRelations<Schema>>;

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

export function createDb(client: pg.Pool | pg.PoolClient | pg.Client) {
  // camelCase in TypeScript, snake_case in the database. Must match drizzle.config.ts.
  return drizzle(client, { schema, casing: 'snake_case' });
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
