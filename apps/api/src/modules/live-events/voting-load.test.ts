import { LIVE_EVENT_VOTING_INTRO_MS } from '@tuval/shared';
import { eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type Db } from '../../db/client';
import {
  artworks,
  liveEventLog,
  clubs,
  liveEvents,
  liveEventSubmissions,
  liveEventVotes,
  user,
} from '../../db/schema';
import type { Actor } from '../../lib/session';
import { createMemoryRevalidator } from '../../lib/revalidate';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { TEST_DATABASE_URL } from '../../test/config';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage } from '../../test/storage';
import { joinLiveEvent } from './service';
import { advanceLiveEvent } from './run';
import { getLiveEventState } from './state';
import { castVote, skipSlide } from './voting';

/**
 * A hundred people score the same slide at once (ROADMAP 11.4 acceptance, EVENTS.md §8):
 * separate connections, committed rows. Each vote counts exactly once. Everything made
 * here is deleted afterwards.
 */
describe('live event votes under load', () => {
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

  /** `size` people who each sent a work, the vote started; the first slide's maker too. */
  async function voting(size: number) {
    const owner = await createPerson(db);
    userIds.push(owner.userId);
    const people: Actor[] = [];
    for (let i = 0; i < size; i += 1) {
      const person = await createPerson(db);
      userIds.push(person.userId);
      people.push(person);
    }
    const club = await createTestClub(db, owner, {
      members: people.map((actor) => ({ actor, role: 'member' as const })),
    });
    clubIds.push(club.id);
    const [event] = await db
      .insert(liveEvents)
      .values({
        clubId: club.id,
        type: 'live_drawing',
        title: 'Yoğun oylama',
        slug: `yogun-oylama-${randomWord()}`,
        status: 'lobby',
        capacity: 120,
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
    for (const person of people) await joinLiveEvent(db, person, event.id);
    await db
      .update(liveEvents)
      .set({ status: 'closed', submitClosesAt: new Date(Date.now() - 60_000) })
      .where(eq(liveEvents.id, event.id));
    for (const person of people) {
      const [artwork] = await db
        .insert(artworks)
        .values({
          ownerId: person.userId,
          title: 'Yoğun oylama',
          slug: `yogun-oylama-${randomWord()}`,
          medium: 'diger',
          visibility: 'private',
          status: 'ready',
          position: 'a0',
          aspectRatio: 1,
          searchText: 'yogun oylama',
          liveEventId: event.id,
        })
        .returning();
      if (!artwork) throw new Error('artwork insert failed');
      await db.insert(liveEventSubmissions).values({
        eventId: event.id,
        userId: person.userId,
        artworkId: artwork.id,
        submittedAt: new Date(Date.now() - 2 * 60_000),
        previewKey: `raw/${artwork.id}/preview.jpg`,
      });
    }
    const deps = {
      db,
      storage: createMemoryStorage(),
      jobs: createMemoryJobQueue(),
      revalidator: createMemoryRevalidator(),
    };
    // Photos closed: the vote begins by itself, its first work up now.
    await advanceLiveEvent(
      db,
      deps.jobs,
      event.id,
      new Date(Date.now() - LIVE_EVENT_VOTING_INTRO_MS),
    );
    const state = await getLiveEventState(db, deps.storage, owner, event.id);
    const slide = state.voting?.slide?.submissionId ?? '';
    const [first] = await db
      .select()
      .from(liveEventSubmissions)
      .where(eq(liveEventSubmissions.id, slide));
    if (!first) throw new Error('no first slide');
    return { event, owner, people, first, deps };
  }

  const outcome = (promise: Promise<unknown>) =>
    promise.then(
      () => 'OK',
      (error: unknown) => (error as { code?: string }).code ?? 'ERROR',
    );

  it('counts each of a hundred votes on the same slide exactly once, a second try from each turned away', async () => {
    // 101 works: everyone but the first slide's maker votes on it, a hundred in all.
    const { event, people, first, deps } = await voting(101);
    const voters = people.filter((person) => person.userId !== first.userId);
    expect(voters).toHaveLength(100);

    const started = performance.now();
    const outcomes = await Promise.all(
      voters.flatMap((voter, i) => {
        const vote = (score: number) =>
          outcome(castVote(deps, voter, event.id, { submissionId: first.id, score }));
        // Each sends twice at once (a double tap), the two scores differing.
        return [vote((i % 5) + 1), vote(((i + 2) % 5) + 1)];
      }),
    );
    const ms = performance.now() - started;
    if (process.env.LIVE_CHANNEL_REPORT) {
      process.stdout.write(`live votes: 200 at once on one slide in ${ms.toFixed(0)} ms\n`);
    }

    expect(outcomes.filter((code) => code === 'OK')).toHaveLength(100);
    expect(outcomes.filter((code) => code === 'LIVE_EVENT_VOTE_DUPLICATE')).toHaveLength(100);
    const rows = await db
      .select()
      .from(liveEventVotes)
      .where(eq(liveEventVotes.submissionId, first.id));
    expect(rows).toHaveLength(100);
    expect(new Set(rows.map((row) => row.voterId))).toEqual(
      new Set(voters.map((voter) => voter.userId)),
    );
    // The hundredth vote brought the next work up, once, whichever came last (11.8).
    const moved = (
      await db.select().from(liveEventLog).where(eq(liveEventLog.eventId, event.id))
    ).filter((row) => row.kind === 'slide');
    expect(moved).toHaveLength(1);
    expect(moved[0]?.payload).toMatchObject({ index: 1, everyone: true });
  }, 120_000);

  it('answers every vote crossing a skip truly, and takes none once the skip’s grace is over', async () => {
    const { event, owner, people, first, deps } = await voting(41);
    const voters = people.filter((person) => person.userId !== first.userId);
    const [late, ...rest] = voters;
    if (!late) throw new Error('no voters');
    // The skip lands among the votes: each is either taken before it or within its grace.
    const [skipped, ...outcomes] = await Promise.all([
      outcome(skipSlide(deps, owner, event.id, { slideIndex: 0 })),
      ...rest.map((voter) =>
        outcome(castVote(deps, voter, event.id, { submissionId: first.id, score: 3 })),
      ),
    ]);
    expect(skipped).toBe('OK');
    const rows = await db
      .select()
      .from(liveEventVotes)
      .where(eq(liveEventVotes.submissionId, first.id));
    expect(outcomes.every((code) => code === 'OK')).toBe(true);
    expect(rows).toHaveLength(rest.length);
    // Ten seconds on, the skipped slide takes nothing.
    const after = new Date(Date.now() + 10_000);
    expect(
      await outcome(castVote(deps, late, event.id, { submissionId: first.id, score: 3 }, after)),
    ).toBe('LIVE_EVENT_VOTE_CLOSED');
  }, 120_000);
});
