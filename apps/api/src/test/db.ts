import { sql, TransactionRollbackError } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

import { createDb, type Db } from '../db/client';
import { TEST_DATABASE_URL } from './config';

/**
 * Gives a test file a database handle whose writes never persist.
 *
 * - The whole file runs inside one transaction that is rolled back at the end.
 * - Each test runs inside a savepoint, so tests in the same file do not see each other's data.
 * - The handle is a Drizzle transaction, so code under test may call `db.transaction()`:
 *   it becomes a nested savepoint instead of committing.
 *
 * Call at the top of a `describe` (or file) and pass `testDb.db` to the code under test.
 * Anything that opens its own connection is outside the transaction and will not see this data.
 */
export function useTestDb(): { readonly db: Db } {
  let client: pg.Client | undefined;
  let tx: Db | undefined;
  let finish: (() => void) | undefined;
  let closed: Promise<void> | undefined;

  beforeAll(async () => {
    client = new pg.Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    const root = createDb(client);

    // Hold a Drizzle transaction open for the lifetime of the file: the callback
    // hands the transaction out, waits for afterAll, then rolls everything back.
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });

    await new Promise<void>((ready, fail) => {
      closed = root
        .transaction(async (transaction) => {
          tx = transaction;
          ready();
          await finished;
          transaction.rollback();
        })
        .catch((error: unknown) => {
          if (error instanceof TransactionRollbackError) return;
          // Reached only if the transaction could not even start (e.g. connection lost).
          fail(error instanceof Error ? error : new Error(String(error)));
          throw error;
        });
    });
  });

  beforeEach(async () => {
    await handle().execute(sql`savepoint test_case`);
  });

  afterEach(async () => {
    await handle().execute(sql`rollback to savepoint test_case`);
  });

  afterAll(async () => {
    finish?.();
    await closed;
    await client?.end();
  });

  function handle(): Db {
    if (!tx) throw new Error('useTestDb(): the database is only available inside tests and hooks.');
    return tx;
  }

  return {
    get db() {
      return handle();
    },
  };
}
