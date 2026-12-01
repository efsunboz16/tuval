import { rankLiveWorks } from '@tuval/shared';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  liveEvents,
  liveEventSubmissions,
  liveEventVotes,
  notifications,
  posts,
} from '../../db/schema';
import { AppError } from '../../lib/errors';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { testLogger } from '../../test/app';
import { useTestDb } from '../../test/db';
import { createMemoryJobQueue } from '../../test/jobs';
import { closedLiveEvent } from '../../test/live-events';
import { createMemoryStorage } from '../../test/storage';
import { liveEventArchive } from './archive';
import { liveEventOfArtwork } from './badge';
import { listSlides } from './repository';
import { openResults, revealResult, shareResults, workOutPlaces } from './results';
import { getLiveEventState } from './state';
import { castVote, hideSubmission, startVoting } from './voting';

const SLIDE = 30_000;

/** The results (ROADMAP 11.5, EVENTS.md §3.7). */
describe('live event results', () => {
  const testDb = useTestDb();

  const deps = () => ({
    db: testDb.db,
    storage: createMemoryStorage(),
    jobs: createMemoryJobQueue(),
    revalidator: createMemoryRevalidator(),
    logger: testLogger,
  });

  const codeOf = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      if (error instanceof AppError) return error.code;
      throw error;
    }
    return 'OK';
  };

  /** A score that differs by work and voter, the same every run. */
  const scoreOf = (work: number, voter: number) => ((work * 7 + voter * 3) % 5) + 1;

  /**
   * Six works; the vote run through every slide, each person scoring every other work;
   * the third slide's work taken off the stage after it was scored. Returns the moment
   * after the last slide.
   */
  async function votedEvent() {
    const setup = await closedLiveEvent(testDb.db, 6);
    const { event, owner, people } = setup;
    const t = new Date(Date.now() - 60 * 60_000);
    await startVoting(deps(), owner, event.id, t);
    const slides = await listSlides(testDb.db, event.id);
    for (const [i, slide] of slides.entries()) {
      const at = new Date(t.getTime() + i * SLIDE + 1_000);
      for (const [j, voter] of people.entries()) {
        if (voter.userId === slide.userId) continue;
        await castVote(
          testDb.db,
          voter,
          event.id,
          { submissionId: slide.id, score: scoreOf(i, j) },
          at,
        );
      }
    }
    const hidden = slides[2];
    if (!hidden) throw new Error('no third slide');
    await hideSubmission(
      deps(),
      owner,
      event.id,
      hidden.id,
      new Date(t.getTime() + 2 * SLIDE + 5_000),
    );
    // Taken off while on the stage, the slides after it move up a place.
    const end = new Date(t.getTime() + 7 * SLIDE);
    return { ...setup, t, slides, hidden, end };
  }

  const storedPlaces = async (eventId: string) =>
    (
      await testDb.db
        .select()
        .from(liveEventSubmissions)
        .where(eq(liveEventSubmissions.eventId, eventId))
    )
      .map(({ id, rank, voteCount, scoreSum, fiveCount }) => ({
        submissionId: id,
        rank,
        voteCount,
        scoreSum,
        fiveCount,
      }))
      .sort(
        (a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.submissionId.localeCompare(b.submissionId),
      );

  it('opens once every slide is shown, and worked out again from the votes it is the same', async () => {
    const { event, owner, people, hidden, t, end } = await votedEvent();
    // Not while a slide is still up, nor by a participant.
    expect(await codeOf(openResults(deps(), owner, event.id, new Date(t.getTime() + 1_000)))).toBe(
      'LIVE_EVENT_RESULTS_NOT_READY',
    );
    expect(await codeOf(openResults(deps(), people[0] ?? null, event.id, end))).toBe('FORBIDDEN');

    const state = await openResults(deps(), owner, event.id, end);
    expect(state.status).toBe('results');
    expect(state.results).toMatchObject({
      revealed: 0,
      placeCount: 5,
      rankedCount: 5,
      placings: [],
    });

    const stored = await storedPlaces(event.id);
    // The acceptance: the votes, read again and ranked again, give exactly the kept places.
    const again = (await workOutPlaces(testDb.db, event.id)).sort(
      (a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.submissionId.localeCompare(b.submissionId),
    );
    expect(again).toEqual(stored);
    // And straight from the raw rows, without the service.
    const votes = await testDb.db
      .select()
      .from(liveEventVotes)
      .where(eq(liveEventVotes.eventId, event.id));
    const works = await testDb.db
      .select()
      .from(liveEventSubmissions)
      .where(eq(liveEventSubmissions.eventId, event.id));
    const raw = rankLiveWorks(
      works.map((work) => ({
        id: work.id,
        submittedAt: work.submittedAt,
        hidden: work.hiddenAt !== null,
      })),
      votes,
    );
    for (const placing of raw) {
      expect(stored.find((row) => row.submissionId === placing.submissionId)).toEqual(placing);
    }
    // Every scored work was scored by the five others; the hidden one is not placed.
    expect(stored.find((row) => row.submissionId === hidden.id)?.rank).toBeNull();
    expect(stored.filter((row) => row.rank !== null).map((row) => row.voteCount)).toEqual([
      5, 5, 5, 5, 5,
    ]);
    // Averages fall (or tie) down the places.
    const averages = stored
      .filter((row) => row.rank !== null)
      .map((row) => (row.scoreSum ?? 0) / (row.voteCount ?? 1));
    expect([...averages].sort((a, b) => b - a)).toEqual(averages);

    // Opening again changes nothing.
    const later = await openResults(deps(), owner, event.id, new Date(end.getTime() + 1_000));
    expect(later.status).toBe('results');
    expect(await storedPlaces(event.id)).toEqual(stored);
  });

  it('reveals the five from the fifth up, shows phones only that, and finishes with the first', async () => {
    const { event, owner, people, member, works, hidden, end } = await votedEvent();
    await openResults(deps(), owner, event.id, end);
    const stored = await storedPlaces(event.id);
    const ranked = stored.filter((row) => row.rank !== null);
    const storage = createMemoryStorage();
    const someone = people[0] as Actor;

    const one = await revealResult(deps(), owner, event.id, { revealed: 0 }, end);
    expect(one.results?.revealed).toBe(1);
    expect(one.results?.placings.map((p) => p.rank)).toEqual([5]);
    expect(one.results?.placings[0]?.submissionId).toBe(ranked[4]?.submissionId);
    // A second click for the same step reveals nothing more.
    const same = await revealResult(deps(), owner, event.id, { revealed: 0 }, end);
    expect(same.results?.revealed).toBe(1);

    // A participant sees the fifth place with its image and name; nobody's own place yet.
    const theirs = await getLiveEventState(testDb.db, storage, someone, event.id, end);
    expect(theirs.results?.placings).toHaveLength(1);
    expect(theirs.results?.placings[0]?.imageUrl).not.toBeNull();
    expect(theirs.results?.placings[0]?.firstName).toBeTruthy();
    expect(theirs.results?.mine).toBeNull();
    // Someone in the club but not in the room: no image.
    const outside = await getLiveEventState(testDb.db, storage, member, event.id, end);
    expect(outside.results?.placings[0]?.imageUrl).toBeNull();
    // No badge, no notification before the end.
    const winner = works.find((work) => work.id === ranked[0]?.submissionId);
    expect(
      (
        await liveEventOfArtwork(testDb.db, owner, {
          id: winner?.artworkId ?? '',
          liveEventId: event.id,
        })
      )?.rank,
    ).toBeNull();

    for (let revealed = 1; revealed < 5; revealed += 1) {
      await revealResult(deps(), owner, event.id, { revealed }, end);
    }
    const [row] = await testDb.db.select().from(liveEvents).where(eq(liveEvents.id, event.id));
    expect(row?.status).toBe('finished');
    expect(row?.resultsRevealed).toBe(5);

    const done = await getLiveEventState(testDb.db, storage, someone, event.id, end);
    expect(done.results?.placings.map((p) => p.rank)).toEqual([1, 2, 3, 4, 5]);
    const ownWork = stored.find(
      (r) => works.find((w) => w.id === r.submissionId)?.userId === someone.userId,
    );
    expect(done.results?.mine).toMatchObject({
      rank: ownWork?.rank ?? null,
      voteCount: ownWork?.voteCount,
    });

    // Everyone who sent a work is told; the first five hear their place.
    const told = await testDb.db
      .select()
      .from(notifications)
      .where(eq(notifications.type, 'live_event.results'));
    const mineTold = told.filter((n) => people.some((p) => p.userId === n.userId));
    expect(mineTold).toHaveLength(6);
    const rankByUser = new Map(
      works.map((work) => [
        work.userId,
        stored.find((r) => r.submissionId === work.id)?.rank ?? null,
      ]),
    );
    for (const n of mineTold) {
      expect((n.payload as { rank: number | null }).rank).toBe(rankByUser.get(n.userId) ?? null);
    }
    // The badge on the winning work, none on the hidden one.
    expect(
      (
        await liveEventOfArtwork(testDb.db, owner, {
          id: winner?.artworkId ?? '',
          liveEventId: event.id,
        })
      )?.rank,
    ).toBe(1);
    const gone = works.find((work) => work.id === hidden.id);
    expect(
      (
        await liveEventOfArtwork(testDb.db, owner, {
          id: gone?.artworkId ?? '',
          liveEventId: event.id,
        })
      )?.rank,
    ).toBeNull();
    // Someone who cannot see the event sees no event on the work.
    expect(
      await liveEventOfArtwork(testDb.db, null, {
        id: winner?.artworkId ?? '',
        liveEventId: event.id,
      }),
    ).toBeNull();
  });

  it('keeps the archive to the five, private works without their image, each their own place', async () => {
    const { event, owner, people, member, end } = await votedEvent();
    await openResults(deps(), owner, event.id, end);
    for (let revealed = 0; revealed < 5; revealed += 1) {
      await revealResult(deps(), owner, event.id, { revealed }, end);
    }
    const storage = createMemoryStorage();
    const seen = await liveEventArchive(testDb.db, storage, member, event.id);
    expect(seen.placings.map((p) => p.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(seen.placings.every((p) => p.artwork === null)).toBe(true);
    expect(seen).toMatchObject({ submissionCount: 6, rankedCount: 5, voteCount: 25, mine: null });
    const own = await liveEventArchive(testDb.db, storage, people[1] ?? null, event.id);
    expect(own.mine?.voteCount).toBe(5);
  });

  it('shares the results with the club once, as the audience', async () => {
    const { event, owner, end } = await votedEvent();
    expect(await codeOf(shareResults(deps(), owner, event.id, end))).toBe(
      'LIVE_EVENT_RESULTS_NOT_READY',
    );
    await openResults(deps(), owner, event.id, end);
    for (let revealed = 0; revealed < 5; revealed += 1) {
      await revealResult(deps(), owner, event.id, { revealed }, end);
    }
    const first = await shareResults(deps(), owner, event.id, end);
    const second = await shareResults(deps(), owner, event.id, end);
    expect(second.postSlug).toBe(first.postSlug);
    const written = await testDb.db
      .select()
      .from(posts)
      .where(and(eq(posts.liveEventId, event.id), eq(posts.type, 'results')));
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      visibility: 'members',
      status: 'published',
      title: event.title,
    });
    const archive = await liveEventArchive(testDb.db, createMemoryStorage(), owner, event.id);
    expect(archive.resultsPostSlug).toBe(first.postSlug);
  });

  it('finishes at once when no work is left to place', async () => {
    const { event, owner, works } = await closedLiveEvent(testDb.db, 1);
    const t = new Date(Date.now() - 60_000);
    await startVoting(deps(), owner, event.id, t);
    await hideSubmission(
      deps(),
      owner,
      event.id,
      works[0]?.id ?? '',
      new Date(t.getTime() + 1_000),
    );
    const state = await openResults(deps(), owner, event.id, new Date(t.getTime() + 2_000));
    expect(state.status).toBe('finished');
    expect(state.results).toMatchObject({ placeCount: 0, rankedCount: 0, placings: [] });
  });
});
