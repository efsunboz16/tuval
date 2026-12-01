import { and, eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type Db } from '../../db/client';
import {
  artworks,
  clubs,
  liveEventLog,
  liveEvents,
  liveEventSubmissions,
  user,
} from '../../db/schema';
import type { Actor } from '../../lib/session';
import { eventPreviewKey, rawFrameKey } from '../../lib/storage-keys';
import { testLogger } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { TEST_DATABASE_URL } from '../../test/config';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage } from '../../test/storage';
import { joinLiveEvent } from './service';
import { completeSubmission, createSubmission } from './submissions';

const MINUTE = 60_000;
const SHA = 'b'.repeat(64);
const file = (bytes: number) => ({
  mime: 'image/jpeg' as const,
  bytes,
  width: 3000,
  height: 4000,
  sha256: SHA,
});

/**
 * Everyone sends at once (ROADMAP 11.3 acceptance, EVENTS.md §8): separate connections,
 * committed rows, the event's lock taken by each work in turn. Everything made here is
 * deleted afterwards.
 */
describe('live event works under load', () => {
  let pool: pg.Pool;
  let db: Db;
  const userIds: string[] = [];
  const clubIds: string[] = [];

  beforeAll(() => {
    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 10 });
    db = createDb(pool);
  });

  afterAll(async () => {
    if (userIds.length > 0) await db.delete(artworks).where(inArray(artworks.ownerId, userIds));
    if (clubIds.length > 0) {
      await db.delete(liveEvents).where(inArray(liveEvents.clubId, clubIds));
      await db.delete(clubs).where(inArray(clubs.id, clubIds));
    }
    if (userIds.length > 0) await db.delete(user).where(inArray(user.id, userIds));
    await pool.end();
  });

  /** A drawing in progress with `size` participants; the grace closes at `closes`. */
  async function drawing(size: number, closes: Date) {
    const owner = await createPerson(db);
    userIds.push(owner.userId);
    const members: Actor[] = [];
    for (let i = 0; i < size; i += 1) {
      const member = await createPerson(db);
      userIds.push(member.userId);
      members.push(member);
    }
    const club = await createTestClub(db, owner, {
      members: members.map((actor) => ({ actor, role: 'member' as const })),
    });
    clubIds.push(club.id);
    const [event] = await db
      .insert(liveEvents)
      .values({
        clubId: club.id,
        type: 'live_drawing',
        title: 'Yoğun an',
        slug: `yogun-an-${randomWord()}`,
        status: 'lobby',
        capacity: 100,
        scheduledAt: new Date(),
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
    await db
      .update(liveEvents)
      .set({
        status: 'submitting',
        drawingStartedAt: new Date(closes.getTime() - 47 * MINUTE),
        drawingEndsAt: new Date(closes.getTime() - 2 * MINUTE),
        submitClosesAt: closes,
      })
      .where(eq(liveEvents.id, event.id));
    return { event, members };
  }

  /**
   * Each member begins a work, its photo arrives at `arrival(i)`, and all complete at
   * once. Returns how each ended.
   */
  async function sendAll(
    size: number,
    closes: Date,
    arrival: (i: number) => Date,
    begunAt = new Date(closes.getTime() - MINUTE),
  ) {
    const { event, members } = await drawing(size, closes);
    const storage = createMemoryStorage();
    const deps = { db, storage, jobs: createMemoryJobQueue(), logger: testLogger, digitizer: true };
    // Begun while the grace was open.
    const tickets = await Promise.all(
      members.map((member) =>
        createSubmission(
          deps,
          member,
          event.id,
          { file: file(900), preview: file(400), suggestedCorners: null },
          begunAt,
        ),
      ),
    );
    tickets.forEach((ticket, i) => {
      const at = arrival(i);
      storage.upload(
        'private',
        rawFrameKey(ticket.artworkId, 0),
        new Uint8Array(900),
        'image/jpeg',
        at,
      );
      storage.upload(
        'private',
        eventPreviewKey(ticket.artworkId),
        new Uint8Array(400),
        'image/jpeg',
        at,
      );
    });
    const started = performance.now();
    const outcomes = await Promise.all(
      members.map((member, i) =>
        completeSubmission(deps, member, event.id, { artworkId: tickets[i]?.artworkId ?? '' }).then(
          (sent) => ({ ok: true as const, sent }),
          (error: unknown) => ({ ok: false as const, code: (error as { code?: string }).code }),
        ),
      ),
    );
    const ms = performance.now() - started;
    if (process.env.LIVE_CHANNEL_REPORT) {
      process.stdout.write(`live works: ${size} at once, all completed in ${ms.toFixed(0)} ms\n`);
    }
    const rows = await db
      .select()
      .from(liveEventSubmissions)
      .where(eq(liveEventSubmissions.eventId, event.id));
    const logged = await db
      .select()
      .from(liveEventLog)
      .where(and(eq(liveEventLog.eventId, event.id), eq(liveEventLog.kind, 'submitted')));
    return { event, members, tickets, outcomes, rows, logged };
  }

  for (const size of [50, 100]) {
    it(`loses none of ${size} works sent at once, each with its time`, async () => {
      const closes = new Date(Date.now() + MINUTE);
      // Photos arrive over the ten seconds before now, a tenth of a second apart.
      const base = Date.now() - 20_000;
      const arrivedAt = (i: number) => new Date(base + i * 100);
      const { members, tickets, outcomes, rows, logged } = await sendAll(
        size,
        closes,
        arrivedAt,
        new Date(base - 1_000),
      );

      expect(outcomes.filter((outcome) => !outcome.ok)).toEqual([]);
      expect(rows).toHaveLength(size);
      expect(new Set(rows.map((row) => row.userId))).toEqual(
        new Set(members.map((member) => member.userId)),
      );
      // Each carries the moment its own photo arrived.
      const byArtwork = new Map(rows.map((row) => [row.artworkId, row.submittedAt.getTime()]));
      tickets.forEach((ticket, i) => {
        expect(byArtwork.get(ticket.artworkId)).toBe(arrivedAt(i).getTime());
      });
      expect(logged).toHaveLength(size);
    }, 120_000);
  }

  it('takes exactly those whose photo arrived by the close when a hundred come around it', async () => {
    const closes = new Date(Date.now() - 1_000);
    // Half just before the close, half just after.
    const arrivedAt = (i: number) => new Date(closes.getTime() + (i % 2 === 0 ? -500 : 500));
    const { outcomes, rows } = await sendAll(100, closes, arrivedAt);
    const late = outcomes.filter((outcome) => !outcome.ok);
    expect(late).toHaveLength(50);
    expect(late.every((outcome) => outcome.code === 'LIVE_EVENT_SUBMISSION_LATE')).toBe(true);
    expect(rows).toHaveLength(50);
    expect(rows.every((row) => row.submittedAt <= closes)).toBe(true);
  }, 120_000);
});
