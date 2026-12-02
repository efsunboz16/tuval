import type { ErrorBody, LiveEventState } from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { liveEventLog, liveEvents } from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage } from '../../test/storage';
import { sseReader } from '../../test/sse';
import type { NewClub } from '../clubs/repository';
import { createLiveChannel } from './channel';
import type { NewLiveEvent } from './repository';
import { advanceLiveEvent, advanceOverdueLiveEvents, startDrawing } from './run';
import { joinLiveEvent } from './service';
import { getLiveEventState } from './state';

const MINUTE = 60_000;

/** Running a live event and its channel (ROADMAP 11.2, EVENTS.md §3, §6). */
describe('running a live event', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null) {
    const jobs = createMemoryJobQueue();
    const revalidator = createMemoryRevalidator();
    const storage = createMemoryStorage();
    const channel = createLiveChannel({ db: testDb.db, storage, logger: testLogger });
    const app = buildTestApp({
      db: testDb.db,
      jobs,
      revalidator,
      liveChannel: channel,
      storage,
      getSession: () => Promise.resolve(actor),
    });
    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return { send, jobs, revalidator, channel };
  }

  const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;
  const stateOf = async (res: Response) => {
    expect(res.status).toBe(200);
    return (await res.json()) as LiveEventState;
  };

  async function staffedClub(values: Partial<NewClub> = {}) {
    const owner = await createPerson(testDb.db);
    const admin = await createPerson(testDb.db);
    const member = await createPerson(testDb.db);
    const outsider = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      values,
      members: [
        { actor: admin, role: 'admin' },
        { actor: member, role: 'member' },
      ],
    });
    return { club, owner, admin, member, outsider };
  }

  /** An event with its lobby open. */
  async function lobby(clubId: string, values: Partial<NewLiveEvent> = {}) {
    const [event] = await testDb.db
      .insert(liveEvents)
      .values({
        clubId,
        type: 'live_drawing',
        title: 'Akşam çizimi',
        slug: `aksam-cizimi-${randomWord()}`,
        status: 'lobby',
        joinCode: String(100_000 + Math.floor(Math.random() * 900_000)),
        scheduledAt: new Date(Date.now() + MINUTE),
        publishedAt: new Date(),
        lobbyOpenedAt: new Date(),
        settings: {
          type: 'live_drawing',
          drawMinutes: 45,
          submitGraceSeconds: 120,
          slideSeconds: 30,
          anonymousVoting: true,
        },
        ...values,
      })
      .returning();
    if (!event) throw new Error('live event insert failed');
    return event;
  }

  const logKinds = async (eventId: string) =>
    (
      await testDb.db
        .select({ kind: liveEventLog.kind })
        .from(liveEventLog)
        .where(eq(liveEventLog.eventId, eventId))
        .orderBy(liveEventLog.at, liveEventLog.id)
    ).map((row) => row.kind);

  const stored = async (id: string) => {
    const [row] = await testDb.db.select().from(liveEvents).where(eq(liveEvents.id, id));
    if (!row) throw new Error('no such event');
    return row;
  };

  it('starts, extends and ends the drawing, and closes the photos, by the organiser', async () => {
    const { club, admin, member } = await staffedClub();
    const event = await lobby(club.id);
    await joinLiveEvent(testDb.db, member, event.id);

    expect(
      await errorCode(await client(member).send('POST', `/live-events/${event.id}/start-drawing`)),
    ).toBe('FORBIDDEN');

    const { send, jobs, revalidator } = client(admin);
    const before = Date.now();
    const started = await stateOf(await send('POST', `/live-events/${event.id}/start-drawing`));
    expect(started.status).toBe('drawing');
    expect(started.manage?.joinCode).toBeNull();
    expect(started.manage?.participants.map((p) => p.userId)).toEqual([member.userId]);
    const endsAt = Date.parse(started.drawingEndsAt ?? '');
    expect(endsAt - before).toBeGreaterThanOrEqual(45 * MINUTE);
    expect(endsAt - Date.now()).toBeLessThanOrEqual(45 * MINUTE);
    expect(Date.parse(started.submitClosesAt ?? '') - endsAt).toBe(120_000);
    // The drawing's end is queued for its moment; lists show it live.
    expect(jobs.sent).toEqual([
      {
        name: 'live-event.advance',
        data: { eventId: event.id },
        options: { startAfter: new Date(endsAt) },
      },
    ]);
    expect(revalidator.events).toContainEqual(
      expect.objectContaining({ type: 'live_event', clubSlug: club.slug }),
    );

    // Starting twice changes nothing; joining is over.
    const again = await stateOf(await send('POST', `/live-events/${event.id}/start-drawing`));
    expect(again.revision).toBe(started.revision);
    expect(
      await errorCode(await client(member).send('POST', `/live-events/${event.id}/join`)),
    ).toBe('LIVE_EVENT_CLOSED');

    const extended = await stateOf(
      await send('POST', `/live-events/${event.id}/extend-drawing`, { minutes: 10 }),
    );
    expect(Date.parse(extended.drawingEndsAt ?? '')).toBe(endsAt + 10 * MINUTE);
    expect(Date.parse(extended.submitClosesAt ?? '')).toBe(endsAt + 10 * MINUTE + 120_000);
    expect(extended.revision).toBeGreaterThan(started.revision);
    expect(
      (await send('POST', `/live-events/${event.id}/extend-drawing`, { minutes: 0 })).status,
    ).toBe(400);

    const ended = await stateOf(await send('POST', `/live-events/${event.id}/end-drawing`));
    expect(ended.status).toBe('submitting');
    expect(Date.parse(ended.submitClosesAt ?? '') - Date.parse(ended.drawingEndsAt ?? '')).toBe(
      120_000,
    );
    expect(
      await errorCode(
        await send('POST', `/live-events/${event.id}/extend-drawing`, { minutes: 5 }),
      ),
    ).toBe('LIVE_EVENT_LOCKED');

    // "Vote now": with no work sent, there is nothing to vote on, and the evening is over.
    const closed = await stateOf(await send('POST', `/live-events/${event.id}/close-submissions`));
    expect(closed.status).toBe('finished');
    // Nothing of the setup changes while it runs.
    expect(
      await errorCode(
        await send('PATCH', `/live-events/${event.id}`, {
          expectedUpdatedAt: (await stored(event.id)).updatedAt.toISOString(),
          title: 'Başka',
        }),
      ),
    ).toBe('LIVE_EVENT_LOCKED');

    expect(await logKinds(event.id)).toEqual([
      'joined',
      'drawing_started',
      'drawing_extended',
      'drawing_ended',
      'submissions_closed',
      'nothing_to_show',
    ]);
  });

  it('starts only from the lobby', async () => {
    const { club, admin } = await staffedClub();
    const event = await lobby(club.id, { status: 'published', joinCode: null });
    const res = await client(admin).send('POST', `/live-events/${event.id}/start-drawing`);
    expect(await errorCode(res)).toBe('LIVE_EVENT_LOCKED');
  });

  it('moves on by itself at its times, however late the job comes', async () => {
    const { club, admin, member } = await staffedClub();
    const event = await lobby(club.id);
    const jobs = createMemoryJobQueue();
    const deps = {
      db: testDb.db,
      storage: createMemoryStorage(),
      jobs,
      revalidator: createMemoryRevalidator(),
    };
    const t0 = new Date('2026-12-01T10:00:00Z');
    await startDrawing(deps, admin, event.id, t0);
    const at = (minutes: number) => new Date(t0.getTime() + minutes * MINUTE);

    // A job that comes early only finds the drawing still on.
    jobs.sent.length = 0;
    const early = await advanceLiveEvent(testDb.db, jobs, event.id, at(44));
    expect(early?.status).toBe('drawing');
    expect(jobs.sent).toEqual([]);

    // Before any job, readers already see the status by the clock.
    const read = await getLiveEventState(testDb.db, deps.storage, member, event.id, at(50));
    expect(read.status).toBe('closed');
    expect((await stored(event.id)).status).toBe('drawing');

    // The job writes down the end; the grace's end is queued next.
    const ended = await advanceLiveEvent(testDb.db, jobs, event.id, at(46));
    expect(ended?.status).toBe('submitting');
    expect(jobs.sent).toEqual([
      {
        name: 'live-event.advance',
        data: { eventId: event.id },
        options: { startAfter: at(47) },
      },
    ]);
    const revision = (await stored(event.id)).revision;

    // That job is lost; the sweep closes it, and with no work sent the evening is over.
    expect(await advanceOverdueLiveEvents(testDb.db, jobs, at(48))).toContain(event.id);
    const swept = await stored(event.id);
    expect(swept.status).toBe('finished');
    expect(swept.revision).toBeGreaterThan(revision);
    expect(await advanceOverdueLiveEvents(testDb.db, jobs, at(49))).not.toContain(event.id);

    const log = await testDb.db
      .select({ kind: liveEventLog.kind, at: liveEventLog.at })
      .from(liveEventLog)
      .where(eq(liveEventLog.eventId, event.id))
      .orderBy(liveEventLog.at);
    // Written at the moments they happened, not when the job ran.
    expect(log).toEqual([
      { kind: 'drawing_started', at: t0 },
      { kind: 'drawing_ended', at: at(45) },
      { kind: 'submissions_closed', at: at(47) },
      { kind: 'nothing_to_show', at: at(48) },
    ]);
  });

  it('shows organisers the code and the names, everyone else the counts', async () => {
    const { club, admin, member, outsider } = await staffedClub();
    const event = await lobby(club.id, { audience: 'all_users' });
    await joinLiveEvent(testDb.db, member, event.id);

    const organiser = await stateOf(
      await client(admin).send('GET', `/live-events/${event.id}/state`),
    );
    expect(organiser.manage?.joinCode).toBe(event.joinCode);
    expect(organiser.manage?.participants).toHaveLength(1);
    expect(organiser.viewer).toEqual({
      joined: false,
      manages: true,
      submittedAt: null,
      canVote: false,
      ownSlide: false,
      vote: null,
    });

    const joined = await stateOf(
      await client(member).send('GET', `/live-events/${event.id}/state`),
    );
    expect(joined.manage).toBeNull();
    expect(joined.viewer).toEqual({
      joined: true,
      manages: false,
      submittedAt: null,
      canVote: false,
      ownSlide: false,
      vote: null,
    });
    expect(joined.participantCount).toBe(1);
    expect(Math.abs(Date.parse(joined.serverNow) - Date.now())).toBeLessThan(5_000);

    const stranger = await stateOf(
      await client(outsider).send('GET', `/live-events/${event.id}/state`),
    );
    expect(stranger.viewer.joined).toBe(false);

    const hidden = await lobby(club.id, { audience: 'club_members' });
    expect((await client(outsider).send('GET', `/live-events/${hidden.id}/state`)).status).toBe(
      404,
    );
    expect((await client(null).send('GET', `/live-events/${hidden.id}/stream`)).status).toBe(404);
  });

  it('streams the whole state at once and again on every change', async () => {
    const { club, admin, member } = await staffedClub();
    const event = await lobby(club.id);
    const { send, channel } = client(admin);

    const res = await send('GET', `/live-events/${event.id}/stream`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.headers.get('cache-control')).toContain('no-transform');
    if (!res.body) throw new Error('no stream');
    const stream = sseReader(res.body);

    const first = await stream.next();
    expect(first).toMatchObject({ id: event.id, status: 'lobby', participantCount: 0 });
    expect(first.manage?.joinCode).toBe(event.joinCode);
    expect(channel.size()).toBe(1);

    // In the running API the database's notice does this (channel.test.ts).
    await joinLiveEvent(testDb.db, member, event.id);
    channel.refresh(event.id);
    const second = await stream.next();
    expect(second.participantCount).toBe(1);
    expect(second.revision).toBeGreaterThan(first.revision);
    expect(second.manage?.participants.map((p) => p.userId)).toEqual([member.userId]);

    await stream.close();
    await expect.poll(() => channel.size()).toBe(0);
  });
});
