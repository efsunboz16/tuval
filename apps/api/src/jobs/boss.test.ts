import pg from 'pg';
import type { PgBoss } from 'pg-boss';
import { afterAll, describe, expect, it } from 'vitest';

import { createPgBossQueue, JOB_NAMES, JOB_RETRY, retryOf } from '../lib/jobs';
import { testLogger } from '../test/app';
import { TEST_DATABASE_URL } from '../test/config';
import { startBoss } from './boss';
import { attemptOf } from './worker';

/** pg-boss runs on its own connections, so it gets a schema of its own, dropped afterwards. */
const SCHEMA = 'pgboss_test';

describe('pg-boss', { timeout: 60_000 }, () => {
  const started: PgBoss[] = [];

  afterAll(async () => {
    for (const boss of started) await boss.stop({ graceful: false, close: true });
    const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
    await client.connect();
    await client.query(`drop schema if exists ${SCHEMA} cascade`);
    await client.end();
  });

  const start = async () => {
    const boss = await startBoss({
      connectionString: TEST_DATABASE_URL,
      logger: testLogger,
      schema: SCHEMA,
    });
    started.push(boss);
    return boss;
  };

  it('creates every queue with its retry settings, and starting twice is fine', async () => {
    await start();
    const boss = await start();
    for (const name of JOB_NAMES) {
      const retry = retryOf(name);
      expect(await boss.getQueue(name), name).toMatchObject({
        retryLimit: retry.retryLimit,
        retryDelay: retry.retryDelay,
        retryBackoff: retry.retryBackoff,
      });
    }
    // Three attempts in general; a digitization the artist is waiting for gets two.
    expect(retryOf('artwork.process').retryLimit).toBe(2);
    expect(retryOf('digitize.run').retryLimit).toBe(1);
    expect(attemptOf(1, 'digitize.run')).toEqual({ number: 2, last: true });
  });

  it('delivers what the queue sends, as a first attempt', async () => {
    const boss = await start();
    const artworkId = crypto.randomUUID();
    await createPgBossQueue(boss).send('artwork.process', { artworkId });

    const [job] = await boss.fetch<{ artworkId: string }>('artwork.process');
    expect(job?.data).toEqual({ artworkId });
    expect(attemptOf(job?.retryCount ?? -1)).toEqual({ number: 1, last: false });
    expect(attemptOf(JOB_RETRY.retryLimit)).toEqual({ number: 3, last: true });
    if (job) await boss.complete('artwork.process', job.id);
  });
});
