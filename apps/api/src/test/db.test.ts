import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

import { TEST_DATABASE_URL } from './config';
import { useTestDb } from './db';

/** Asks a separate connection, i.e. what the rest of the world can see. */
async function probeTableVisibleOutside(): Promise<boolean> {
  const outside = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await outside.connect();
  try {
    const result = await outside.query<{ exists: boolean }>(
      "select to_regclass('public.rollback_probe') is not null as exists",
    );
    return result.rows[0]?.exists ?? false;
  } finally {
    await outside.end();
  }
}

describe('useTestDb', () => {
  // Registered before useTestDb(), so it runs after the helper's own afterAll (hooks unwind in reverse).
  afterAll(async () => {
    expect(await probeTableVisibleOutside()).toBe(false);
  });

  const testDb = useTestDb();

  async function countRows(): Promise<number> {
    const result = await testDb.db.execute<{ count: number }>(
      sql`select count(*)::int as count from rollback_probe`,
    );
    return result.rows[0]?.count ?? -1;
  }

  it('runs against a migrated database', async () => {
    const result = await testDb.db.execute<{ count: number }>(
      sql`select count(*)::int as count from drizzle.__drizzle_migrations`,
    );
    expect(result.rows[0]?.count).toBeGreaterThanOrEqual(1);
  });

  it('keeps writes invisible to other connections', async () => {
    await testDb.db.execute(sql`create table rollback_probe (id int primary key)`);
    await testDb.db.execute(sql`insert into rollback_probe values (1)`);
    expect(await countRows()).toBe(1);
    expect(await probeTableVisibleOutside()).toBe(false);
  });

  it('isolates tests from each other', async () => {
    // The table created by the previous test was rolled back with its savepoint.
    await expect(countRows()).rejects.toThrow();
  });

  it('turns a transaction in the code under test into a savepoint, not a commit', async () => {
    await testDb.db.execute(sql`create table rollback_probe (id int primary key)`);

    await testDb.db.transaction(async (tx) => {
      await tx.execute(sql`insert into rollback_probe values (1)`);
    });
    expect(await countRows()).toBe(1);
    expect(await probeTableVisibleOutside()).toBe(false);

    await expect(
      testDb.db.transaction(async (tx) => {
        await tx.execute(sql`insert into rollback_probe values (2)`);
        throw new Error('service failed');
      }),
    ).rejects.toThrow('service failed');
    expect(await countRows()).toBe(1);
  });
});
