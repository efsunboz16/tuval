import type {
  ArtworkDraftTicket,
  ClaimedUploadSession,
  ErrorBody,
  NewUploadSession,
  UploadSession,
} from '@tuval/shared';
import { eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type Db } from '../../db/client';
import { artworks, uploadSessions, user } from '../../db/schema';
import { expireSessions } from '../../jobs/cleanup';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson } from '../../test/clubs';
import { TEST_DATABASE_URL } from '../../test/config';
import { useTestDb } from '../../test/db';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage } from '../../test/storage';
import { claimSession, createUploadSession, hashToken } from './service';

const MINUTE = 60_000;
const SHA = 'b'.repeat(64);

/** The token is the last part of the QR address. */
const tokenOf = (session: NewUploadSession) => session.qrUrl.split('/').at(-1) ?? '';

/** QR upload sessions (ROADMAP 7.1, ARCHITECTURE.md §8.2). */
describe('upload sessions', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null) {
    const app = buildTestApp({
      db: testDb.db,
      revalidator: createMemoryRevalidator(),
      getSession: () => Promise.resolve(actor),
    });
    return (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          origin: TEST_APP_URL,
          'user-agent': 'Mozilla/5.0 (Test)',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
  }

  const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

  async function open(actor: Actor) {
    const res = await client(actor)('POST', '/upload-sessions');
    expect(res.status).toBe(201);
    return (await res.json()) as NewUploadSession;
  }

  async function read(actor: Actor, id: string) {
    const res = await client(actor)('GET', `/upload-sessions/${id}`);
    expect(res.status).toBe(200);
    return (await res.json()) as UploadSession;
  }

  const claim = (actor: Actor, token: string) =>
    client(actor)('POST', '/upload-sessions/claim', { token });

  const draft = (actor: Actor, uploadSessionId?: string, title = 'Kumru') =>
    client(actor)('POST', '/artworks/drafts', {
      title,
      medium: 'suluboya',
      file: { mime: 'image/jpeg', bytes: 120_000, width: 1200, height: 1600, sha256: SHA },
      ...(uploadSessionId ? { uploadSessionId } : {}),
    });

  it('opens a session whose token is only in the QR address; the row keeps its hash', async () => {
    const owner = await createPerson(testDb.db);
    const before = Date.now();
    const session = await open(owner);

    expect(session.qrUrl).toMatch(/^http:\/\/localhost:3000\/m\/yukle\/[A-Za-z0-9_-]{43}$/);
    const expires = new Date(session.expiresAt).getTime();
    expect(expires - before).toBeGreaterThan(9 * MINUTE);
    expect(expires - before).toBeLessThanOrEqual(10 * MINUTE + 1000);

    const [row] = await testDb.db
      .select()
      .from(uploadSessions)
      .where(eq(uploadSessions.id, session.id));
    expect(row?.tokenHash).toBe(hashToken(tokenOf(session)));
    expect(JSON.stringify(row)).not.toContain(tokenOf(session));
    expect(row).toMatchObject({ status: 'pending', userAgent: 'Mozilla/5.0 (Test)' });

    expect(await read(owner, session.id)).toMatchObject({
      status: 'pending',
      claimedAt: null,
      artworks: [],
    });
  });

  it('is one’s own: others get 404, visitors 401', async () => {
    const owner = await createPerson(testDb.db);
    const other = await createPerson(testDb.db);
    const session = await open(owner);
    expect((await client(other)('GET', `/upload-sessions/${session.id}`)).status).toBe(404);
    expect((await client(other)('DELETE', `/upload-sessions/${session.id}`)).status).toBe(404);
    expect((await client(null)('POST', '/upload-sessions')).status).toBe(401);
  });

  it('keeps three open at most: a fourth cancels the oldest', async () => {
    const owner = await createPerson(testDb.db);
    const first = await open(owner);
    const second = await open(owner);
    await open(owner);
    await open(owner);

    expect((await read(owner, first.id)).status).toBe('cancelled');
    expect((await read(owner, second.id)).status).toBe('pending');
    const rows = await testDb.db
      .select({ status: uploadSessions.status })
      .from(uploadSessions)
      .where(eq(uploadSessions.userId, owner.userId));
    expect(rows.filter((row) => row.status === 'pending')).toHaveLength(3);
  });

  it('is claimed once, by the same account, and the claim gives it thirty minutes', async () => {
    const owner = await createPerson(testDb.db);
    const other = await createPerson(testDb.db);
    const session = await open(owner);
    const token = tokenOf(session);

    const wrong = await claim(other, token);
    expect(wrong.status).toBe(403);
    expect(await errorCode(wrong)).toBe('UPLOAD_SESSION_ACCOUNT_MISMATCH');

    const before = Date.now();
    const ok = await claim(owner, token);
    expect(ok.status).toBe(200);
    const claimed = (await ok.json()) as ClaimedUploadSession;
    expect(claimed).toMatchObject({ id: session.id, status: 'claimed' });
    expect(new Date(claimed.expiresAt).getTime() - before).toBeGreaterThan(29 * MINUTE);

    const again = await claim(owner, token);
    expect(again.status).toBe(409);
    expect(await errorCode(again)).toBe('UPLOAD_SESSION_CLAIMED');

    const unknown = await claim(owner, 'A'.repeat(43));
    expect(unknown.status).toBe(404);
    expect((await claim(owner, 'kısa')).status).toBe(400);

    const state = await read(owner, session.id);
    expect(state.status).toBe('claimed');
    expect(state.claimedAt).not.toBeNull();
  });

  it('refuses a claim once the session expired or was cancelled', async () => {
    const owner = await createPerson(testDb.db);
    const now = new Date();
    const late = await createUploadSession(testDb.db, TEST_APP_URL, owner, undefined, now);
    const later = new Date(now.getTime() + 11 * MINUTE);
    await expect(
      claimSession(testDb.db, owner, { token: tokenOf(late) }, later),
    ).rejects.toMatchObject({ code: 'UPLOAD_SESSION_EXPIRED' });

    const cancelled = await open(owner);
    expect((await client(owner)('DELETE', `/upload-sessions/${cancelled.id}`)).status).toBe(204);
    const res = await claim(owner, tokenOf(cancelled));
    expect(res.status).toBe(410);
    expect(await errorCode(res)).toBe('UPLOAD_SESSION_EXPIRED');
    // Cancelling again changes nothing.
    expect((await client(owner)('DELETE', `/upload-sessions/${cancelled.id}`)).status).toBe(204);
  });

  it('takes drafted works while claimed, shows them, and completes with them', async () => {
    const owner = await createPerson(testDb.db);
    const other = await createPerson(testDb.db);
    const session = await open(owner);

    // Not claimed yet: no works.
    const early = await draft(owner, session.id);
    expect(early.status).toBe(409);
    expect(await claim(owner, tokenOf(session))).toHaveProperty('status', 200);

    const first = (await (await draft(owner, session.id, 'Kumru')).json()) as ArtworkDraftTicket;
    const second = (await (await draft(owner, session.id, 'Serçe')).json()) as ArtworkDraftTicket;
    expect((await draft(other, session.id)).status).toBe(404);

    const [row] = await testDb.db
      .select({ uploadSessionId: artworks.uploadSessionId })
      .from(artworks)
      .where(eq(artworks.id, first.artwork.id));
    expect(row?.uploadSessionId).toBe(session.id);

    const state = await read(owner, session.id);
    expect(state.artworks.map((work) => [work.title, work.status])).toEqual([
      ['Kumru', 'uploading'],
      ['Serçe', 'uploading'],
    ]);

    // Only works of this session.
    const stranger = (await (await draft(owner, undefined, 'Başka')).json()) as ArtworkDraftTicket;
    const wrong = await client(owner)('POST', `/upload-sessions/${session.id}/complete`, {
      artworkIds: [first.artwork.id, stranger.artwork.id],
    });
    expect(wrong.status).toBe(400);

    const done = await client(owner)('POST', `/upload-sessions/${session.id}/complete`, {
      artworkIds: [first.artwork.id, second.artwork.id],
    });
    expect(done.status).toBe(200);
    expect(((await done.json()) as UploadSession).status).toBe('completed');

    // Completed: no more works, no second completion.
    expect((await draft(owner, session.id)).status).toBe(409);
    const twice = await client(owner)('POST', `/upload-sessions/${session.id}/complete`, {
      artworkIds: [],
    });
    expect(twice.status).toBe(409);
  });

  it('reads past-due sessions as expired, and the sweep writes it down', async () => {
    const owner = await createPerson(testDb.db);
    const session = await open(owner);
    await testDb.db
      .update(uploadSessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(uploadSessions.id, session.id));

    expect((await read(owner, session.id)).status).toBe('expired');
    const res = await draft(owner, session.id);
    expect(res.status).toBe(410);

    await expireSessions(
      {
        db: testDb.db,
        logger: testLogger,
        storage: createMemoryStorage(),
        jobs: createMemoryJobQueue(),
        revalidator: createMemoryRevalidator(),
      },
      {},
      { number: 1, last: true },
    );
    const [row] = await testDb.db
      .select({ status: uploadSessions.status })
      .from(uploadSessions)
      .where(eq(uploadSessions.id, session.id));
    expect(row?.status).toBe('expired');
  });

  it('is closed to suspended accounts', async () => {
    const suspended = await createPerson(testDb.db, { status: 'suspended' });
    expect((await client(suspended)('POST', '/upload-sessions')).status).toBe(403);
  });
});

/** The claim lock, for real: two phones on the same account claim at once. */
describe('upload session claims under concurrency', () => {
  let pool: pg.Pool;
  let db: Db;
  const users: string[] = [];

  beforeAll(() => {
    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 4 });
    db = createDb(pool);
  });

  afterAll(async () => {
    if (users.length > 0) await db.delete(user).where(inArray(user.id, users));
    await pool.end();
  });

  it('lets only one of two simultaneous claims through', async () => {
    const owner = await createPerson(db);
    users.push(owner.userId);
    for (let round = 0; round < 3; round += 1) {
      const session = await createUploadSession(db, TEST_APP_URL, owner, undefined);
      const attempt = () =>
        claimSession(db, owner, { token: tokenOf(session) }).then(
          () => 'claimed' as const,
          (error: unknown) => (error as { code?: string }).code ?? String(error),
        );
      const outcomes = await Promise.all([attempt(), attempt()]);
      expect(outcomes.toSorted()).toEqual(['UPLOAD_SESSION_CLAIMED', 'claimed']);
    }
  });
});
