import { serve, type ServerType } from '@hono/node-server';
import type { LiveEventState } from '@tuval/shared';
import { eq, inArray } from 'drizzle-orm';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type Db } from '../../db/client';
import { clubs, liveEvents, user } from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, testLogger } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { TEST_DATABASE_URL } from '../../test/config';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage } from '../../test/storage';
import { sseReader } from '../../test/sse';
import {
  createLiveChannel,
  createPgChangeSource,
  LIVE_VOTES_READ_MS,
  type LiveChannel,
} from './channel';
import { announceLiveEvent, signalLiveEvent } from './repository';
import { advanceOverdueLiveEvents, endDrawing, startDrawing } from './run';
import { joinLiveEvent } from './service';

const MINUTE = 60_000;
/** EVENTS.md §8: the room's ceiling. */
const VIEWERS = 100;

/**
 * The live channel for real (ROADMAP 11.2 acceptance): the API on a port, Postgres's
 * LISTEN/NOTIFY, committed rows and a hundred open streams. Everything made here is
 * deleted afterwards.
 */
describe('the live channel over HTTP and Postgres', () => {
  let pool: pg.Pool;
  let db: Db;
  const userIds: string[] = [];
  const clubIds: string[] = [];
  const people = new Map<string, Actor>();

  interface Api {
    url: string;
    channel: LiveChannel;
    stop(): Promise<void>;
  }

  /** An API process: its own channel hub listening on Postgres. */
  async function startApi(): Promise<Api> {
    const channel = createLiveChannel({
      db,
      storage: createMemoryStorage(),
      logger: testLogger,
      source: createPgChangeSource({ connectionString: TEST_DATABASE_URL, logger: testLogger }),
    });
    await channel.start();
    const app = buildTestApp({
      db,
      liveChannel: channel,
      jobs: createMemoryJobQueue(),
      getSession: (headers) =>
        Promise.resolve(people.get(headers.get('x-test-user') ?? '') ?? null),
    });
    const server = await new Promise<ServerType>((resolve) => {
      const started = serve({ fetch: app.fetch, port: 0 }, () => resolve(started));
    });
    const { port } = server.address() as AddressInfo;
    return {
      url: `http://127.0.0.1:${port}`,
      channel,
      async stop() {
        await channel.close();
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          if ('closeAllConnections' in server) server.closeAllConnections();
        });
      },
    };
  }

  async function connect(api: Api, eventId: string, viewer: Actor) {
    const controller = new AbortController();
    const res = await fetch(`${api.url}/api/v1/live-events/${eventId}/stream`, {
      headers: { 'x-test-user': viewer.userId },
      signal: controller.signal,
    });
    expect(res.status).toBe(200);
    if (!res.body) throw new Error('no stream');
    const reader = sseReader(res.body);
    return {
      ...reader,
      close: async () => {
        await reader.close();
        controller.abort();
      },
    };
  }

  async function person(): Promise<Actor> {
    const actor = await createPerson(db);
    userIds.push(actor.userId);
    people.set(actor.userId, actor);
    return actor;
  }

  /** A club with its owner and `size` members, and an event of theirs in its lobby. */
  async function roomOf(size: number) {
    const owner = await person();
    const members: Actor[] = [];
    for (let i = 0; i < size; i += 1) members.push(await person());
    const club = await createTestClub(db, owner, {
      members: members.map((actor) => ({ actor, role: 'member' as const })),
    });
    clubIds.push(club.id);
    const [event] = await db
      .insert(liveEvents)
      .values({
        clubId: club.id,
        type: 'live_drawing',
        title: 'Canlı oda',
        slug: `canli-oda-${randomWord()}`,
        status: 'lobby',
        capacity: 100,
        joinCode: String(100_000 + Math.floor(Math.random() * 900_000)),
        scheduledAt: new Date(Date.now() + MINUTE),
        settings: {
          type: 'live_drawing',
          drawMinutes: 45,
          submitGraceSeconds: 120,
          slideSeconds: 30,
          anonymousVoting: true,
        },
      })
      .returning();
    if (!event) throw new Error('live event insert failed');
    for (const member of members) await joinLiveEvent(db, member, event.id);
    return { owner, members, event };
  }

  const deps = () => ({
    db,
    storage: createMemoryStorage(),
    jobs: createMemoryJobQueue(),
    revalidator: createMemoryRevalidator(),
  });

  beforeAll(() => {
    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 10 });
    db = createDb(pool);
  });

  afterAll(async () => {
    if (clubIds.length > 0) {
      await db.delete(liveEvents).where(inArray(liveEvents.clubId, clubIds));
      await db.delete(clubs).where(inArray(clubs.id, clubIds));
    }
    if (userIds.length > 0) await db.delete(user).where(inArray(user.id, userIds));
    await pool.end();
  });

  it(`brings a change to ${VIEWERS} open streams within a second`, async () => {
    const { owner, members, event } = await roomOf(VIEWERS);
    const api = await startApi();
    try {
      const streams = await Promise.all(members.map((member) => connect(api, event.id, member)));
      const firsts = await Promise.all(streams.map((stream) => stream.next()));
      expect(firsts.every((state) => state.status === 'lobby' && state.viewer.joined)).toBe(true);
      expect(api.channel.size()).toBe(VIEWERS);

      const startedAt = performance.now();
      const arrivals = streams.map((stream) =>
        stream
          .until((state) => state.status === 'drawing')
          .then((state) => ({ state, ms: performance.now() - startedAt })),
      );
      await startDrawing(deps(), owner, event.id);
      const received = await Promise.all(arrivals);
      const slowest = Math.max(...received.map((arrival) => arrival.ms));
      // LIVE_CHANNEL_REPORT=1 prints the measurement for the task's report.
      if (process.env.LIVE_CHANNEL_REPORT) {
        process.stdout.write(`live channel: ${VIEWERS} streams, slowest ${slowest.toFixed(0)} ms
`);
      }
      expect(slowest).toBeLessThan(1_000);
      // Everyone got the same state, with the time it ends.
      const revisions = new Set(received.map((arrival) => arrival.state.revision));
      expect(revisions.size).toBe(1);
      expect(received[0]?.state.drawingEndsAt).not.toBeNull();

      // A hundred viewers, still one reader: a second change reaches all just the same.
      const endedAt = performance.now();
      const ended = streams.map((stream) => stream.until((state) => state.status === 'submitting'));
      await endDrawing(deps(), owner, event.id);
      await Promise.all(ended);
      expect(performance.now() - endedAt).toBeLessThan(1_000);

      await Promise.all(streams.map((stream) => stream.close()));
      await expect.poll(() => api.channel.size()).toBe(0);
    } finally {
      await api.stop();
    }
  }, 60_000);

  it('gives a reconnecting viewer the right state within three seconds', async () => {
    const { owner, members, event } = await roomOf(2);
    const viewer = members[0] as Actor;
    const api = await startApi();
    try {
      const stream = await connect(api, event.id, viewer);
      await stream.next();
      await stream.close();

      // Changes while away are not missed: the first message is the whole state.
      await startDrawing(deps(), owner, event.id);
      const away = Date.now();
      const back = await connect(api, event.id, viewer);
      const state: LiveEventState = await back.next(3_000);
      expect(Date.now() - away).toBeLessThan(3_000);
      expect(state.status).toBe('drawing');
      const [row] = await db.select().from(liveEvents).where(eq(liveEvents.id, event.id));
      expect(state.revision).toBe(row?.revision);
      await back.close();
    } finally {
      await api.stop();
    }
  });

  it('listens again when its Postgres connection drops', async () => {
    const { owner, members, event } = await roomOf(1);
    const api = await startApi();
    try {
      const stream = await connect(api, event.id, members[0] as Actor);
      await stream.next();
      await pool.query(
        `select pg_terminate_backend(pid) from pg_stat_activity
         where application_name = 'tuval-live' and datname = current_database()`,
      );
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await startDrawing(deps(), owner, event.id);
      expect((await stream.until((state) => state.status === 'drawing', 5_000)).status).toBe(
        'drawing',
      );
      await stream.close();
    } finally {
      await api.stop();
    }
  });

  it('reads a burst of votes once, and a change of state at once', async () => {
    const { event } = await roomOf(1);
    const api = await startApi();
    try {
      let reads = 0;
      const unsubscribe = api.channel.subscribe(event.id, {
        send: () => {
          reads += 1;
        },
        end: () => {},
      });
      await expect.poll(() => reads).toBe(1);

      // Fifty votes' notices in a moment: one read for all of them.
      await Promise.all(Array.from({ length: 50 }, () => announceLiveEvent(db, event.id)));
      await new Promise((resolve) => setTimeout(resolve, LIVE_VOTES_READ_MS + 400));
      expect(reads).toBe(2);

      // A change of state is not held back.
      const started = performance.now();
      await signalLiveEvent(db, event.id);
      await expect.poll(() => reads, { interval: 10 }).toBe(3);
      expect(performance.now() - started).toBeLessThan(LIVE_VOTES_READ_MS);
      unsubscribe();
    } finally {
      await api.stop();
    }
  });

  it('carries on where it was after the API restarts', async () => {
    const { owner, members, event } = await roomOf(1);
    const viewer = members[0] as Actor;
    const first = await startApi();
    // The drawing started 46 minutes ago (45 to draw, 2 more for photos).
    await startDrawing(deps(), owner, event.id, new Date(Date.now() - 46 * MINUTE));
    const before = await connect(first, event.id, viewer);
    expect((await before.next()).status).toBe('submitting');
    await before.close();
    await first.stop();

    // While it is down, nobody stored the drawing's end; the sweep does when work resumes.
    expect((await db.select().from(liveEvents).where(eq(liveEvents.id, event.id)))[0]?.status).toBe(
      'drawing',
    );
    const second = await startApi();
    try {
      const stream = await connect(second, event.id, viewer);
      const state = await stream.next();
      expect(state.status).toBe('submitting');
      expect(state.drawingStartedAt).not.toBeNull();

      expect(await advanceOverdueLiveEvents(db, createMemoryJobQueue())).toContain(event.id);
      const stored = await stream.until((next) => next.revision > state.revision);
      expect(stored.status).toBe('submitting');
      const [row] = await db.select().from(liveEvents).where(eq(liveEvents.id, event.id));
      expect(row?.status).toBe('submitting');
      await stream.close();
    } finally {
      await second.stop();
    }
  });
});
