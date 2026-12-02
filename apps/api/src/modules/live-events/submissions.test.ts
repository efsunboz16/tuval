import type {
  ErrorBody,
  LiveEventState,
  LiveEventSubmission,
  LiveEventSubmissionTicket,
} from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { ONLY_ATTEMPT } from '../../jobs/context';
import { runDigitization } from '../../jobs/digitize-run';
import { artworks, liveEventLog, liveEvents, liveEventSubmissions } from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { eventPreviewKey, rawFrameKey, uploadKey } from '../../lib/storage-keys';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import { createFakeDigitizer } from '../../test/digitizer';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage, type MemoryStorage } from '../../test/storage';
import { joinLiveEvent } from './service';
import type { NewLiveEvent } from './repository';
import { eventWorkTitle } from './submissions';

const MINUTE = 60_000;
const SHA = 'a'.repeat(64);

/** Sending works to a live event (ROADMAP 11.3, EVENTS.md §3.4–3.5, §7). */
describe('live event works', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null, { digitizer = true } = {}) {
    const storage = createMemoryStorage();
    const jobs = createMemoryJobQueue();
    const app = buildTestApp({
      db: testDb.db,
      storage,
      jobs,
      digitizer,
      revalidator: createMemoryRevalidator(),
      getSession: () => Promise.resolve(actor),
    });
    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return { send, storage, jobs };
  }

  const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

  async function room(values: Partial<NewLiveEvent> = {}) {
    const owner = await createPerson(testDb.db);
    const admin = await createPerson(testDb.db);
    const member = await createPerson(testDb.db);
    const other = await createPerson(testDb.db);
    // In the room, still drawing: photos stay open until they send too (11.8).
    const drawer = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      members: [
        { actor: admin, role: 'admin' },
        { actor: member, role: 'member' },
        { actor: other, role: 'member' },
        { actor: drawer, role: 'member' },
      ],
    });
    const now = Date.now();
    const [event] = await testDb.db
      .insert(liveEvents)
      .values({
        clubId: club.id,
        type: 'live_drawing',
        title: 'Akşam çizimi',
        slug: `aksam-cizimi-${randomWord()}`,
        status: 'lobby',
        scheduledAt: new Date(now),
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
    await joinLiveEvent(testDb.db, member, event.id);
    await joinLiveEvent(testDb.db, drawer, event.id);
    await testDb.db
      .update(liveEvents)
      .set({
        status: 'drawing',
        drawingStartedAt: new Date(now - 10 * MINUTE),
        drawingEndsAt: new Date(now + 30 * MINUTE),
        submitClosesAt: new Date(now + 32 * MINUTE),
        ...values,
      })
      .where(eq(liveEvents.id, event.id));
    return { event, admin, member, other, drawer };
  }

  const file = (bytes: number) => ({
    mime: 'image/jpeg' as const,
    bytes,
    width: 3000,
    height: 4000,
    sha256: SHA,
  });
  const body = { file: file(800), preview: file(300), suggestedCorners: null };

  /** The phone's two PUTs, arriving at `at`. */
  function put(storage: MemoryStorage, artworkId: string, at = new Date()) {
    storage.upload('private', rawFrameKey(artworkId, 0), new Uint8Array(800), 'image/jpeg', at);
    storage.upload('private', eventPreviewKey(artworkId), new Uint8Array(300), 'image/jpeg', at);
  }

  async function begin(send: ReturnType<typeof client>['send'], eventId: string) {
    const res = await send('POST', `/live-events/${eventId}/submissions`, body);
    expect(res.status).toBe(201);
    return (await res.json()) as LiveEventSubmissionTicket;
  }

  const complete = (send: ReturnType<typeof client>['send'], eventId: string, artworkId: string) =>
    send('POST', `/live-events/${eventId}/submissions/complete`, { artworkId });

  const artworkOf = async (id: string) =>
    (await testDb.db.select().from(artworks).where(eq(artworks.id, id)))[0];

  it('takes one work per participant, sent when its photo arrived, private and named after the event', async () => {
    const { event, admin, member, other } = await room();
    expect(
      await errorCode(
        await client(other).send('POST', `/live-events/${event.id}/submissions`, body),
      ),
    ).toBe('LIVE_EVENT_NOT_JOINED');
    const png = { ...body, preview: { ...file(300), mime: 'image/png' } };
    expect(
      (await client(member).send('POST', `/live-events/${event.id}/submissions`, png)).status,
    ).toBe(400);

    const { send, storage, jobs } = client(member);
    const first = await begin(send, event.id);
    expect(first.upload.key).toBe(rawFrameKey(first.artworkId, 0));
    expect(first.previewUpload.key).toBe(eventPreviewKey(first.artworkId));
    const draft = await artworkOf(first.artworkId);
    expect(draft).toMatchObject({
      visibility: 'private',
      status: 'uploading',
      liveEventId: event.id,
      ownerId: member.userId,
    });
    expect(draft?.title).toMatch(/^Akşam çizimi — \d+ \S+ \d{4}$/);

    expect(await errorCode(await complete(send, event.id, first.artworkId))).toBe(
      'UPLOAD_NOT_FOUND',
    );
    const arrived = new Date();
    put(storage, first.artworkId, arrived);
    const done = await complete(send, event.id, first.artworkId);
    expect(done.status).toBe(200);
    expect((await done.json()) as LiveEventSubmission).toEqual({
      artworkId: first.artworkId,
      submittedAt: arrived.toISOString(),
      replaced: false,
    });
    // Digitized ahead of other people's work.
    expect(jobs.sent).toContainEqual({
      name: 'digitize.run',
      data: { artworkId: first.artworkId, run: 1 },
      options: { priority: 10 },
    });
    // Completing again changes nothing.
    expect(
      ((await (await complete(send, event.id, first.artworkId)).json()) as LiveEventSubmission)
        .submittedAt,
    ).toBe(arrived.toISOString());

    const mine = (await (
      await send('GET', `/live-events/${event.id}/state`)
    ).json()) as LiveEventState;
    expect(mine.viewer.submittedAt).toBe(arrived.toISOString());
    expect(mine.submissionCount).toBe(1);
    expect(mine.manage).toBeNull();
    const organiser = (await (
      await client(admin).send('GET', `/live-events/${event.id}/state`)
    ).json()) as LiveEventState;
    expect(organiser.manage?.submissions).toHaveLength(1);
    expect(organiser.manage?.submissions[0]).toMatchObject({
      userId: member.userId,
      artworkId: first.artworkId,
      replacedAt: null,
      digitized: false,
    });
    expect(organiser.manage?.submissions[0]?.imageUrl).toContain(eventPreviewKey(first.artworkId));

    // A new work takes its place; the first goes.
    const second = await begin(send, event.id);
    put(storage, second.artworkId);
    const replaced = (await (
      await complete(send, event.id, second.artworkId)
    ).json()) as LiveEventSubmission;
    expect(replaced.replaced).toBe(true);
    expect((await artworkOf(first.artworkId))?.deletedAt).not.toBeNull();
    expect(jobs.sent).toContainEqual({
      name: 'artwork.delete-assets',
      data: { artworkId: first.artworkId },
    });
    const rows = await testDb.db
      .select()
      .from(liveEventSubmissions)
      .where(eq(liveEventSubmissions.eventId, event.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ artworkId: second.artworkId });
    expect(rows[0]?.replacedAt).not.toBeNull();

    // While the event runs, its work stays.
    expect(await errorCode(await send('DELETE', `/artworks/${second.artworkId}`))).toBe(
      'ARTWORK_IN_LIVE_EVENT',
    );

    const kinds = (
      await testDb.db
        .select({ kind: liveEventLog.kind })
        .from(liveEventLog)
        .where(eq(liveEventLog.eventId, event.id))
        .orderBy(liveEventLog.at, liveEventLog.id)
    ).map((row) => row.kind);
    expect(kinds).toEqual(['joined', 'joined', 'submitted', 'replaced']);
  });

  it('turns away a photo that arrived after the grace, and takes one that arrived before it', async () => {
    const { event, member } = await room();
    const { send, storage } = client(member);
    const onTime = await begin(send, event.id);
    const tooLate = await begin(send, event.id);

    // The grace ends now; one photo got in before, the other after.
    const closes = new Date();
    await testDb.db
      .update(liveEvents)
      .set({ submitClosesAt: closes, drawingEndsAt: new Date(closes.getTime() - MINUTE) })
      .where(eq(liveEvents.id, event.id));
    put(storage, onTime.artworkId, new Date(closes.getTime() - 1_000));
    put(storage, tooLate.artworkId, new Date(closes.getTime() + 1_000));

    // The complete call itself comes after the close: the photo's arrival decides.
    expect((await complete(send, event.id, onTime.artworkId)).status).toBe(200);
    expect(await errorCode(await complete(send, event.id, tooLate.artworkId))).toBe(
      'LIVE_EVENT_SUBMISSION_LATE',
    );
    expect((await artworkOf(tooLate.artworkId))?.deletedAt).not.toBeNull();
    expect((await artworkOf(onTime.artworkId))?.deletedAt).toBeNull();

    // No new work is begun once it is closed.
    expect(await errorCode(await send('POST', `/live-events/${event.id}/submissions`, body))).toBe(
      'LIVE_EVENT_CLOSED',
    );
  });

  it('keeps the server’s digitization without a review, or the phone’s image when it fails', async () => {
    const { event, member } = await room();
    const { send, storage, jobs } = client(member);
    const digitizer = createFakeDigitizer(storage);
    const deps = {
      db: testDb.db,
      storage,
      jobs,
      logger: testLogger,
      revalidator: createMemoryRevalidator(),
      digitizer,
    };

    const kept = await begin(send, event.id);
    put(storage, kept.artworkId);
    expect((await complete(send, event.id, kept.artworkId)).status).toBe(200);
    await runDigitization(deps, { artworkId: kept.artworkId, run: 1 }, ONLY_ATTEMPT);
    const digitized = await artworkOf(kept.artworkId);
    expect(digitized?.status).toBe('processing');
    expect(digitized?.digitization).toMatchObject({ server: { accepted: { run: 1 } } });
    expect(jobs.sent).toContainEqual({
      name: 'artwork.process',
      data: { artworkId: kept.artworkId },
    });

    // Another event and person: the digitizer fails for good.
    const second = await room();
    const other = second.event.id;
    const { send: sendOther, storage: otherStorage, jobs: otherJobs } = client(second.member);
    const failing = createFakeDigitizer(otherStorage);
    failing.next = 'permanent';
    const lost = await begin(sendOther, other);
    put(otherStorage, lost.artworkId);
    expect((await complete(sendOther, other, lost.artworkId)).status).toBe(200);
    await runDigitization(
      { ...deps, storage: otherStorage, jobs: otherJobs, digitizer: failing },
      { artworkId: lost.artworkId, run: 1 },
      ONLY_ATTEMPT,
    );
    const fallback = await artworkOf(lost.artworkId);
    expect(fallback?.status).toBe('processing');
    const owner = fallback?.ownerId ?? '';
    expect(otherStorage.keys('private')).toContain(uploadKey(owner, 'artwork', lost.artworkId));
  });

  it('counts a photo stored in the second the work was begun, though storage rounds it down', async () => {
    const { event, member } = await room();
    // The drawing started just now; storage writes the time to the second.
    const startedAt = new Date();
    await testDb.db
      .update(liveEvents)
      .set({ drawingStartedAt: startedAt })
      .where(eq(liveEvents.id, event.id));
    const { send, storage } = client(member);
    const work = await begin(send, event.id);
    const rounded = new Date(Math.floor(startedAt.getTime() / 1000) * 1000 - 1);
    put(storage, work.artworkId, rounded);
    const res = await complete(send, event.id, work.artworkId);
    expect(res.status).toBe(200);
    const sent = (await res.json()) as LiveEventSubmission;
    expect(Date.parse(sent.submittedAt)).toBeGreaterThanOrEqual(startedAt.getTime());
  });

  it('takes the phone’s image at once without a digitizer', async () => {
    const { event, member } = await room();
    const { send, storage, jobs } = client(member, { digitizer: false });
    const work = await begin(send, event.id);
    put(storage, work.artworkId);
    expect((await complete(send, event.id, work.artworkId)).status).toBe(200);
    expect((await artworkOf(work.artworkId))?.status).toBe('processing');
    expect(jobs.sent.map((job) => job.name)).toEqual(['artwork.process']);
  });

  it('closes photos and begins the vote once everyone in the room has sent a work', async () => {
    const { event, member, drawer } = await room();
    const one = client(member);
    const first = await begin(one.send, event.id);
    put(one.storage, first.artworkId);
    expect((await complete(one.send, event.id, first.artworkId)).status).toBe(200);
    expect(
      (await testDb.db.select().from(liveEvents).where(eq(liveEvents.id, event.id)))[0]?.status,
    ).toBe('drawing');

    const two = client(drawer);
    const last = await begin(two.send, event.id);
    put(two.storage, last.artworkId);
    expect((await complete(two.send, event.id, last.artworkId)).status).toBe(200);
    const [row] = await testDb.db.select().from(liveEvents).where(eq(liveEvents.id, event.id));
    expect(row?.status).toBe('voting');
    expect(row?.slideCount).toBe(2);
    // The phones in pockets hear the vote has begun.
    expect(two.jobs.sent.map((job) => job.name)).toContain('live-event.vote-push');
  });

  it('names the work after the event within the title’s length', () => {
    const at = new Date('2026-12-01T18:00:00Z');
    expect(eventWorkTitle('Akşam çizimi', at)).toBe('Akşam çizimi — 1 Aralık 2026');
    const long = eventWorkTitle('Ç'.repeat(140), at);
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long).toMatch(/… — 1 Aralık 2026$/);
  });
});
