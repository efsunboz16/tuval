import {
  LIVE_EVENT_PODIUM_MS,
  LIVE_EVENT_RESULTS_DELAY_MS,
  LIVE_EVENT_REVEAL_MS,
  LIVE_EVENT_VOTING_INTRO_MS,
  rankLiveWorks,
} from '@tuval/shared';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  liveEventLog,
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
import { announceFinished, shareResults, workOutPlaces } from './results';
import { advanceLiveEvent } from './run';
import { getLiveEventState } from './state';
import { castVote, hideSubmission } from './voting';

const SECOND = 1_000;

/** The results (ROADMAP 11.5, 11.8; EVENTS.md §3.7). */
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

  /** The clock moves the event on, as the `live-event.advance` job does. */
  const advance = (eventId: string, at: Date, jobs = createMemoryJobQueue()) =>
    advanceLiveEvent(testDb.db, jobs, eventId, at);

  /**
   * Six works; the vote run through every slide, each person scoring every other work, so
   * each slide moves on the moment its last vote is in; the third slide's work then taken
   * off the stage. Returns the moment the last slide ended.
   */
  async function votedEvent() {
    const setup = await closedLiveEvent(testDb.db, 6);
    const { event, owner, people } = setup;
    const t = new Date(Date.now() - 60 * 60_000);
    // Photos closed: the vote begins by itself, the first work after "voting begins".
    await advance(event.id, new Date(t.getTime() - LIVE_EVENT_VOTING_INTRO_MS));
    const slides = await listSlides(testDb.db, event.id);
    let at = new Date(t.getTime() + SECOND);
    for (const [i, slide] of slides.entries()) {
      for (const [j, voter] of people.entries()) {
        if (voter.userId === slide.userId) continue;
        await castVote(
          deps(),
          voter,
          event.id,
          { submissionId: slide.id, score: scoreOf(i, j) },
          at,
        );
      }
      // Its last vote brought the next work up at once.
      at = new Date(at.getTime() + SECOND);
    }
    const ended = new Date(at.getTime() - SECOND);
    const hidden = slides[2];
    if (!hidden) throw new Error('no third slide');
    await hideSubmission(deps(), owner, event.id, hidden.id, new Date(ended.getTime() + 500));
    const opens = new Date(ended.getTime() + LIVE_EVENT_RESULTS_DELAY_MS);
    return { ...setup, t, slides, hidden, ended, opens };
  }

  /** Runs the evening's clock on until the podium stands; returns that moment. */
  async function toThePodium(eventId: string, opens: Date) {
    const jobs = createMemoryJobQueue();
    await advance(eventId, opens, jobs);
    const podium = new Date(opens.getTime() + 4 * LIVE_EVENT_REVEAL_MS + LIVE_EVENT_PODIUM_MS);
    await advance(eventId, podium, jobs);
    return { podium, jobs };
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

  it('opens by itself 10 s after the last work, and worked out again from the votes it is the same', async () => {
    const { event, owner, hidden, ended, opens } = await votedEvent();
    // Every slide moved on with its last vote: the log says so.
    const moved = (
      await testDb.db.select().from(liveEventLog).where(eq(liveEventLog.eventId, event.id))
    ).filter((row) => row.kind === 'slide' || row.kind === 'voting_ended');
    expect(moved).toHaveLength(6);
    expect(moved.every((row) => (row.payload as { everyone?: boolean }).everyone)).toBe(true);

    // Not yet ten seconds after the last work.
    await advance(event.id, new Date(opens.getTime() - 1));
    const waiting = await getLiveEventState(
      testDb.db,
      createMemoryStorage(),
      owner,
      event.id,
      ended,
    );
    expect(waiting.status).toBe('voting');
    expect(waiting.voting).toMatchObject({ done: true, resultsAt: opens.toISOString() });

    await advance(event.id, opens);
    const state = await getLiveEventState(testDb.db, createMemoryStorage(), owner, event.id, opens);
    expect(state.status).toBe('results');
    // The fifth comes up at once, the next one later.
    expect(state.results).toMatchObject({
      revealed: 1,
      placeCount: 5,
      rankedCount: 5,
      nextAt: new Date(opens.getTime() + LIVE_EVENT_REVEAL_MS).toISOString(),
    });
    expect(state.results?.placings.map((p) => p.rank)).toEqual([5]);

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

    // The clock again changes nothing.
    await advance(event.id, new Date(opens.getTime() + 1_000));
    expect(await storedPlaces(event.id)).toEqual(stored);
  });

  it('brings the five out from the fifth up by the clock, phones see only that, then the podium', async () => {
    const { event, owner, people, member, works, hidden, opens } = await votedEvent();
    await advance(event.id, opens);
    const stored = await storedPlaces(event.id);
    const ranked = stored.filter((row) => row.rank !== null);
    const storage = createMemoryStorage();
    const someone = people[0] as Actor;
    const after = (ms: number) => new Date(opens.getTime() + ms);

    // A participant sees the fifth place with its image, name and photo; nobody's own yet.
    const theirs = await getLiveEventState(testDb.db, storage, someone, event.id, opens);
    expect(theirs.results?.placings).toHaveLength(1);
    expect(theirs.results?.placings[0]?.submissionId).toBe(ranked[4]?.submissionId);
    expect(theirs.results?.placings[0]?.imageUrl).not.toBeNull();
    expect(theirs.results?.placings[0]?.firstName).toBeTruthy();
    expect(theirs.results?.placings[0]).toHaveProperty('avatarUrl');
    expect(theirs.results?.mine).toBeNull();
    // Someone in the club but not in the room: no image.
    const outside = await getLiveEventState(testDb.db, storage, member, event.id, opens);
    expect(outside.results?.placings[0]?.imageUrl).toBeNull();

    // By the clock alone, read before any job has written it.
    const third = await getLiveEventState(
      testDb.db,
      storage,
      someone,
      event.id,
      after(2 * LIVE_EVENT_REVEAL_MS),
    );
    expect(third.results?.placings.map((p) => p.rank)).toEqual([3, 4, 5]);
    const first = await getLiveEventState(
      testDb.db,
      storage,
      someone,
      event.id,
      after(4 * LIVE_EVENT_REVEAL_MS),
    );
    expect(first.status).toBe('results');
    expect(first.results?.placings.map((p) => p.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(first.results?.mine).toBeNull();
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

    // A late job writes down each place at the moment it came, then the podium.
    const { podium, jobs } = await toThePodium(event.id, opens);
    const [row] = await testDb.db.select().from(liveEvents).where(eq(liveEvents.id, event.id));
    expect(row?.status).toBe('finished');
    expect(row?.resultsRevealed).toBe(5);
    const revealedLog = (
      await testDb.db.select().from(liveEventLog).where(eq(liveEventLog.eventId, event.id))
    )
      .filter((entry) => entry.kind === 'result_revealed')
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    expect(revealedLog.map((entry) => (entry.payload as { place: number }).place)).toEqual([
      5, 4, 3, 2, 1,
    ]);
    expect(revealedLog.map((entry) => entry.at.getTime() - opens.getTime())).toEqual([
      0,
      LIVE_EVENT_REVEAL_MS,
      2 * LIVE_EVENT_REVEAL_MS,
      3 * LIVE_EVENT_REVEAL_MS,
      4 * LIVE_EVENT_REVEAL_MS,
    ]);
    // The end tells everyone, once.
    expect(jobs.sent.filter((job) => job.name === 'live-event.finished')).toEqual([
      { name: 'live-event.finished', data: { eventId: event.id } },
    ]);
    await announceFinished(deps(), event.id);

    const done = await getLiveEventState(testDb.db, storage, someone, event.id, podium);
    expect(done.status).toBe('finished');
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
    const { event, people, member, opens } = await votedEvent();
    await toThePodium(event.id, opens);
    const storage = createMemoryStorage();
    const seen = await liveEventArchive(testDb.db, storage, member, event.id);
    expect(seen.placings.map((p) => p.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(seen.placings.every((p) => p.artwork === null)).toBe(true);
    expect(seen).toMatchObject({ submissionCount: 6, rankedCount: 5, voteCount: 25, mine: null });
    const own = await liveEventArchive(testDb.db, storage, people[1] ?? null, event.id);
    expect(own.mine?.voteCount).toBe(5);
  });

  it('shares the results with the club once, as the audience', async () => {
    const { event, owner, ended, opens } = await votedEvent();
    expect(await codeOf(shareResults(deps(), owner, event.id, ended))).toBe(
      'LIVE_EVENT_RESULTS_NOT_READY',
    );
    const { podium } = await toThePodium(event.id, opens);
    const first = await shareResults(deps(), owner, event.id, podium);
    const second = await shareResults(deps(), owner, event.id, podium);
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

  it('is over at once when no work is left to show', async () => {
    const { event, owner, works } = await closedLiveEvent(testDb.db, 1);
    const t = new Date(Date.now() - 60_000);
    const jobs = createMemoryJobQueue();
    // Taken off before the vote could begin: nothing to show.
    await testDb.db
      .update(liveEventSubmissions)
      .set({ hiddenAt: t, hiddenBy: owner.userId })
      .where(eq(liveEventSubmissions.id, works[0]?.id ?? ''));
    await advance(event.id, t, jobs);
    const state = await getLiveEventState(testDb.db, createMemoryStorage(), owner, event.id, t);
    expect(state.status).toBe('finished');
    expect(state.results).toMatchObject({ placeCount: 0, rankedCount: 0, placings: [] });
    expect(jobs.sent.map((job) => job.name)).toContain('live-event.finished');
  });
});
