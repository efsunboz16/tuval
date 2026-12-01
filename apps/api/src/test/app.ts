import { createApp, type AppDeps } from '../app';
import type { Db } from '../db/client';
import { createLogger } from '../lib/logger';
import { createMemoryRevalidator } from '../lib/revalidate';
import type { Actor } from '../lib/session';
import { createLiveChannel } from '../modules/live-events/channel';
import { createMemoryJobQueue } from './jobs';
import { createMemoryStorage } from './storage';

export const TEST_APP_URL = 'http://localhost:3000';
export const testLogger = createLogger({ level: 'silent', pretty: false });

/**
 * App with every dependency stubbed; override what the test exercises.
 * The default `db` is absent on purpose: a test that reaches the database must pass one.
 */
export function buildTestApp(overrides: Partial<AppDeps> = {}) {
  return createApp({
    logger: testLogger,
    appUrl: TEST_APP_URL,
    pingDb: () => Promise.resolve(true),
    authHandler: () => Promise.resolve(new Response(null, { status: 404 })),
    getSession: () => Promise.resolve(null),
    db: undefined as unknown as Db,
    storage: createMemoryStorage(),
    jobs: createMemoryJobQueue(),
    revalidator: createMemoryRevalidator(),
    clubs: { requiresApproval: false },
    // Without a source: in a test's transaction no notice ever arrives; tests refresh.
    liveChannel: createLiveChannel({
      db: overrides.db ?? (undefined as unknown as Db),
      storage: overrides.storage ?? createMemoryStorage(),
      logger: testLogger,
    }),
    ...overrides,
  });
}

export function testActor(overrides: Partial<Actor> = {}): Actor {
  return {
    userId: '019a8f2e-7c3b-7d4a-9e1f-2b3c4d5e6f70',
    name: 'Efsun Yılmaz',
    email: 'efsun@example.com',
    emailVerified: true,
    platformRole: 'user',
    status: 'active',
    onboarded: true,
    ...overrides,
  };
}
