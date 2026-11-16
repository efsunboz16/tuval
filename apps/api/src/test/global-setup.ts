import pg from 'pg';

import { runMigrations } from '../db/migrate';
import { TEST_DATABASE_URL } from './config';

/** Runs once before the whole suite: ensures the test database exists and is migrated. */
export default async function setup(): Promise<void> {
  const url = new URL(TEST_DATABASE_URL);
  const database = url.pathname.slice(1);

  // Last line of defence against pointing the suite at real data.
  if (!/^[a-z0-9_]+_test$/.test(database)) {
    throw new Error(`Refusing to run tests against "${database}": the name must end with _test.`);
  }

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });

  try {
    await admin.connect();
  } catch (error) {
    throw new Error('Cannot reach Postgres for tests. Start it with: docker compose up -d', {
      cause: error,
    });
  }

  try {
    const existing = await admin.query('select 1 from pg_database where datname = $1', [database]);
    if (existing.rowCount === 0) {
      // Identifiers cannot be parameterised; the regex above makes this safe.
      await admin.query(`create database "${database}"`);
    }
  } finally {
    await admin.end();
  }

  await runMigrations(TEST_DATABASE_URL);
}
