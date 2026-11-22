import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { notifications, pushTokens } from '../../db/schema';
import { ONLY_ATTEMPT } from '../../jobs/context';
import { PUSH_MAX_AGE_MS, sendPushes } from '../../jobs/push-send';
import { createMemoryRevalidator } from '../../lib/revalidate';
import { createMemoryStorage } from '../../test/storage';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson, randomWord } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import { createMemoryJobQueue } from '../../test/jobs';
import { insertNotifications } from '../notifications/repository';
import { createExpoPushSender, type PushMessage, type PushSender, type PushTicket } from './expo';

const tokenOf = () => `ExponentPushToken[${randomWord(22)}]`;

/** Push notifications (ROADMAP 8.8). */
describe('push tokens', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null) {
    const app = buildTestApp({
      db: testDb.db,
      revalidator: createMemoryRevalidator(),
      getSession: () => Promise.resolve(actor),
    });
    return (method: string, body: unknown) =>
      app.request('/api/v1/me/push-tokens', {
        method,
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        body: JSON.stringify(body),
      });
  }

  const rowOf = async (token: string) =>
    (await testDb.db.select().from(pushTokens).where(eq(pushTokens.token, token)))[0];

  it('registers a device, and moves it to whoever signs in there next', async () => {
    const ada = await createPerson(testDb.db);
    const can = await createPerson(testDb.db);
    const token = tokenOf();
    expect((await client(ada)('PUT', { token, platform: 'android' })).status).toBe(204);
    expect((await rowOf(token))?.userId).toBe(ada.userId);

    await testDb.db
      .update(pushTokens)
      .set({ disabledAt: new Date() })
      .where(eq(pushTokens.token, token));
    expect((await client(can)('PUT', { token, platform: 'android' })).status).toBe(204);
    const row = await rowOf(token);
    expect(row?.userId).toBe(can.userId);
    expect(row?.disabledAt).toBeNull();
  });

  it('takes off only one’s own device', async () => {
    const ada = await createPerson(testDb.db);
    const can = await createPerson(testDb.db);
    const token = tokenOf();
    await client(ada)('PUT', { token, platform: 'android' });
    expect((await client(can)('DELETE', { token })).status).toBe(204);
    expect(await rowOf(token)).toBeDefined();
    expect((await client(ada)('DELETE', { token })).status).toBe(204);
    expect(await rowOf(token)).toBeUndefined();
  });

  it('turns away a suspended account’s new device, but lets it take one off', async () => {
    const ada = await createPerson(testDb.db);
    const token = tokenOf();
    await client(ada)('PUT', { token, platform: 'android' });
    const suspended = { ...ada, status: 'suspended' as const };
    expect((await client(suspended)('PUT', { token: tokenOf(), platform: 'android' })).status).toBe(
      403,
    );
    expect((await client(suspended)('DELETE', { token })).status).toBe(204);
    expect(await rowOf(token)).toBeUndefined();
  });

  it('needs a signed-in person and an Expo token', async () => {
    expect((await client(null)('PUT', { token: tokenOf(), platform: 'android' })).status).toBe(401);
    const ada = await createPerson(testDb.db);
    expect((await client(ada)('PUT', { token: 'abc', platform: 'android' })).status).toBe(400);
    expect((await client(ada)('PUT', { token: tokenOf(), platform: 'web' })).status).toBe(400);
  });
});

describe('notifications.send-push', () => {
  const testDb = useTestDb();

  /** Records what it was asked to send; tokens in `gone` come back as uninstalled. */
  function memoryPush(gone: string[] = []) {
    const sent: PushMessage[] = [];
    const push: PushSender = {
      send(messages) {
        sent.push(...messages);
        return Promise.resolve(
          messages.map((message): PushTicket =>
            gone.includes(message.to) ? { status: 'error', gone: true } : { status: 'ok' },
          ),
        );
      },
    };
    return { sent, push };
  }

  const run = (push: PushSender | undefined, now = new Date()) =>
    sendPushes(
      {
        db: testDb.db,
        storage: createMemoryStorage(),
        jobs: createMemoryJobQueue(),
        logger: testLogger,
        revalidator: createMemoryRevalidator(),
        now: () => now,
        ...(push ? { push } : {}),
      },
      {},
      ONLY_ATTEMPT,
    );

  async function personWithDevice() {
    const person = await createPerson(testDb.db);
    const token = tokenOf();
    await testDb.db
      .insert(pushTokens)
      .values({ userId: person.userId, token, platform: 'android' });
    return { person, token };
  }

  const club = { clubSlug: 'islak-kagit', clubName: 'Islak Kâğıt' };

  it('sends each new notification to the person’s devices, once', async () => {
    const { person, token } = await personWithDevice();
    const other = await createPerson(testDb.db);
    await insertNotifications(testDb.db, [
      {
        userId: person.userId,
        type: 'competition.results',
        payload: {
          ...club,
          competitionSlug: 'kis-t7k2',
          competitionTitle: 'Kış',
          award: 'Birinci',
        },
      },
      { userId: other.userId, type: 'artwork.failed', payload: { artworkTitle: 'Gece' } },
    ]);
    const { sent, push } = memoryPush();
    await run(push);
    const mine = sent.filter((message) => message.to === token);
    expect(mine).toEqual([
      {
        to: token,
        title: 'Kış',
        body: 'Kış yarışmasında ödül aldın: Birinci',
        data: { notificationId: expect.any(String) as unknown, path: 'yarismalar/kis-t7k2' },
      },
    ]);
    const rows = await testDb.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, person.userId));
    expect(rows.every((row) => row.pushedAt !== null)).toBe(true);

    sent.length = 0;
    await run(push);
    expect(sent.filter((message) => message.to === token)).toEqual([]);
  });

  it('lets old notifications go without a push', async () => {
    const { person, token } = await personWithDevice();
    await insertNotifications(testDb.db, [
      { userId: person.userId, type: 'report.resolved', payload: { outcome: 'resolved' } },
    ]);
    const { sent, push } = memoryPush();
    await run(push, new Date(Date.now() + PUSH_MAX_AGE_MS + 60_000));
    expect(sent.filter((message) => message.to === token)).toEqual([]);
  });

  it('turns off a device Expo says is gone', async () => {
    const { person, token } = await personWithDevice();
    await insertNotifications(testDb.db, [
      { userId: person.userId, type: 'artwork.failed', payload: { artworkTitle: 'Gece' } },
    ]);
    await run(memoryPush([token]).push);
    const [row] = await testDb.db.select().from(pushTokens).where(eq(pushTokens.token, token));
    expect(row?.disabledAt).not.toBeNull();
  });

  it('leaves notifications waiting when there is no push service', async () => {
    const { person } = await personWithDevice();
    await insertNotifications(testDb.db, [
      { userId: person.userId, type: 'artwork.failed', payload: { artworkTitle: 'Gece' } },
    ]);
    await run(undefined);
    const [row] = await testDb.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, person.userId));
    expect(row?.pushedAt).toBeNull();
  });
});

describe('the Expo sender', () => {
  it('sends in batches of 100 and reads uninstalled devices from the tickets', async () => {
    const bodies: unknown[][] = [];
    const sender = createExpoPushSender({
      logger: testLogger,
      accessToken: 'secret',
      fetch: (_url, init) => {
        const body = JSON.parse(init?.body as string) as { to: string }[];
        bodies.push(body);
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer secret');
        return Promise.resolve(
          Response.json({
            data: body.map((message) =>
              message.to.endsWith('gone]')
                ? { status: 'error', details: { error: 'DeviceNotRegistered' } }
                : { status: 'ok', id: 'x' },
            ),
          }),
        );
      },
    });
    const message = (to: string): PushMessage => ({
      to,
      title: 'T',
      body: 'B',
      data: { notificationId: crypto.randomUUID(), path: null },
    });
    const tickets = await sender.send([
      ...Array.from({ length: 100 }, (_, index) => message(`ExponentPushToken[${index}]`)),
      message('ExponentPushToken[gone]'),
    ]);
    expect(bodies.map((body) => body.length)).toEqual([100, 1]);
    expect(tickets.at(-1)).toEqual({ status: 'error', gone: true });
    expect(tickets[0]).toEqual({ status: 'ok' });
  });
});
