import { LIVE_EVENT_VOTING_INTRO_MS, type ErrorBody } from '@tuval/shared';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import type { Db } from '../../db/client';
import {
  artworks,
  liveEventLog,
  liveEvents,
  liveEventSubmissions,
  liveEventVotes,
  pushTokens,
} from '../../db/schema';
import { ONLY_ATTEMPT } from '../../jobs/context';
import { pushLiveVote } from '../../jobs/live-events';
import { AppError } from '../../lib/errors';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage } from '../../test/storage';
import { createLiveChannel } from './channel';
import type { PushMessage } from '../push/expo';
import {
  advanceLiveEvent,
  advanceOverdueLiveEvents,
  closeSubmissions,
  closeWhenEveryoneSent,
  endDrawing,
} from './run';
import { joinLiveEvent } from './service';
import { slidesAround } from './repository';
import { getLiveEventState } from './state';
import { castVote, hideSubmission, pauseVoting, resumeVoting, shuffled, skipSlide } from './voting';

const SECOND = 1_000;
const SLIDE = 30 * SECOND;

/** Works on a person's phone, as the event's submissions table keeps them. */
async function addWork(db: Db, eventId: string, person: Actor, at: Date) {
  const title = `Eser ${randomWord()}`;
  const [artwork] = await db
    .insert(artworks)
    .values({
      ownerId: person.userId,
      title,
      slug: `${title.toLowerCase().replace(' ', '-')}-k3f9`,
      medium: 'diger',
      visibility: 'private',
      status: 'ready',
      position: 'a0',
      aspectRatio: 0.75,
      searchText: title.toLowerCase(),
      liveEventId: eventId,
    })
    .returning();
  if (!artwork) throw new Error('artwork insert failed');
  const [work] = await db
    .insert(liveEventSubmissions)
    .values({
      eventId,
      userId: person.userId,
      artworkId: artwork.id,
      submittedAt: at,
      previewKey: `raw/${artwork.id}/preview.jpg`,
    })
    .returning();
  if (!work) throw new Error('submission insert failed');
  return work;
}

/** The stage and the vote (ROADMAP 11.4, EVENTS.md §3.6). */
describe('the stage and the vote', () => {
  const testDb = useTestDb();

  const run = () => ({
    db: testDb.db,
    storage: createMemoryStorage(),
    jobs: createMemoryJobQueue(),
    revalidator: createMemoryRevalidator(),
  });
  const voteDeps = () => ({ db: testDb.db, jobs: createMemoryJobQueue() });

  /**
   * Photos are closed: the vote begins by itself (as the `live-event.advance` job has it),
   * timed so that the first work comes up at `t`, after "voting begins".
   */
  const beginVote = (eventId: string, t = new Date(), jobs = createMemoryJobQueue()) =>
    advanceLiveEvent(testDb.db, jobs, eventId, new Date(t.getTime() - LIVE_EVENT_VOTING_INTRO_MS));

  /**
   * A drawing over and its photos closed: `size` people joined, each sent a work except
   * `watcher`, who joined only.
   */
  async function closedEvent(size = 3) {
    const owner = await createPerson(testDb.db);
    const people: Actor[] = [];
    for (let i = 0; i < size; i += 1) people.push(await createPerson(testDb.db));
    const watcher = await createPerson(testDb.db);
    const outsider = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      members: [...people, watcher].map((actor) => ({ actor, role: 'member' as const })),
    });
    const [event] = await testDb.db
      .insert(liveEvents)
      .values({
        clubId: club.id,
        type: 'live_drawing',
        title: 'Akşam çizimi',
        slug: `aksam-cizimi-${randomWord()}`,
        status: 'lobby',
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
    for (const person of [...people, watcher]) await joinLiveEvent(testDb.db, person, event.id);
    const t0 = new Date(Date.now() - 60 * 60 * SECOND);
    await testDb.db
      .update(liveEvents)
      .set({
        status: 'closed',
        drawingStartedAt: t0,
        drawingEndsAt: new Date(t0.getTime() + 45 * 60 * SECOND),
        submitClosesAt: new Date(t0.getTime() + 47 * 60 * SECOND),
      })
      .where(eq(liveEvents.id, event.id));
    const works = [];
    for (const [i, person] of people.entries()) {
      works.push(
        await addWork(testDb.db, event.id, person, new Date(t0.getTime() + (40 + i) * 60_000)),
      );
    }
    return { event, owner, people, watcher, outsider, works, club };
  }

  const stored = async (id: string) => {
    const [row] = await testDb.db.select().from(liveEvents).where(eq(liveEvents.id, id));
    if (!row) throw new Error('no such event');
    return row;
  };

  /** The works in their slide order. */
  const slides = async (eventId: string) =>
    (
      await testDb.db
        .select()
        .from(liveEventSubmissions)
        .where(eq(liveEventSubmissions.eventId, eventId))
    )
      .filter((work) => work.slideOrder !== null && work.hiddenAt === null)
      .sort((a, b) => (a.slideOrder ?? 0) - (b.slideOrder ?? 0));

  const logOf = async (eventId: string) =>
    testDb.db
      .select()
      .from(liveEventLog)
      .where(eq(liveEventLog.eventId, eventId))
      .orderBy(liveEventLog.at, liveEventLog.id);

  const codeOf = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      if (error instanceof AppError) return error.code;
      throw error;
    }
    return 'OK';
  };

  /** The person whose work is not on slide `index`. */
  const someoneElse = (people: Actor[], work: { userId: string }) => {
    const person = people.find((p) => p.userId !== work.userId);
    if (!person) throw new Error('nobody else');
    return person;
  };

  it('shuffles fairly enough: every order of three comes up', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 600; i += 1) seen.add(shuffled(['a', 'b', 'c']).join(''));
    expect(seen.size).toBe(6);
  });

  it('begins by itself once photos close: "voting begins", then a kept shuffled order of the works on show', async () => {
    const { event, owner, people, works } = await closedEvent(4);
    const at = new Date();
    // One taken off before the vote: not on show.
    await testDb.db
      .update(liveEventSubmissions)
      .set({ hiddenAt: at, hiddenBy: owner.userId })
      .where(eq(liveEventSubmissions.id, works[3]?.id ?? ''));
    const jobs = createMemoryJobQueue();
    await advanceLiveEvent(testDb.db, jobs, event.id, at);

    const firstAt = new Date(at.getTime() + LIVE_EVENT_VOTING_INTRO_MS);
    const state = await getLiveEventState(testDb.db, createMemoryStorage(), owner, event.id, at);
    expect(state.status).toBe('voting');
    expect(state.voting).toMatchObject({
      slideIndex: 0,
      slideCount: 3,
      done: false,
      slideStartedAt: firstAt.toISOString(),
      voteCount: 0,
      // The four who sent a work, the hidden one's maker too; never for one's own.
      voterCount: 3,
    });
    const order = await slides(event.id);
    expect(order.map((work) => work.slideOrder)).toEqual([0, 1, 2]);
    expect(new Set(order.map((work) => work.id))).toEqual(
      new Set(works.slice(0, 3).map((work) => work.id)),
    );
    expect(state.voting?.slide?.submissionId).toBe(order[0]?.id);
    // The order is in the log, a phone push is on its way, and the first slide's end.
    const started = (await logOf(event.id)).find((row) => row.kind === 'voting_started');
    expect(started?.payload).toEqual({ order: order.map((work) => work.id) });
    expect(jobs.sent).toEqual([
      {
        name: 'live-event.advance',
        data: { eventId: event.id },
        options: { startAfter: new Date(firstAt.getTime() + SLIDE) },
      },
      { name: 'live-event.vote-push', data: { eventId: event.id } },
    ]);
    // No vote during "voting begins".
    const first = order[0];
    if (!first) throw new Error('no slides');
    expect(
      await codeOf(
        castVote(
          voteDeps(),
          someoneElse(people, first),
          event.id,
          { submissionId: first.id, score: 3 },
          new Date(at.getTime() + SECOND),
        ),
      ),
    ).toBe('LIVE_EVENT_VOTE_CLOSED');

    // The clock again keeps the order and sends nothing.
    const again = createMemoryJobQueue();
    await advanceLiveEvent(testDb.db, again, event.id, new Date(at.getTime() + SECOND));
    expect((await slides(event.id)).map((work) => work.id)).toEqual(order.map((work) => work.id));
    expect(again.sent).toEqual([]);
  });

  it('begins when the grace for photos ends, not before', async () => {
    const { event } = await closedEvent(2);
    const closes = new Date(Date.now() + 60_000);
    await testDb.db
      .update(liveEvents)
      .set({ status: 'submitting', submitClosesAt: closes })
      .where(eq(liveEvents.id, event.id));
    await advanceLiveEvent(
      testDb.db,
      createMemoryJobQueue(),
      event.id,
      new Date(closes.getTime() - 1),
    );
    expect((await stored(event.id)).status).toBe('submitting');
    await advanceLiveEvent(testDb.db, createMemoryJobQueue(), event.id, closes);
    const row = await stored(event.id);
    expect(row.status).toBe('voting');
    expect(row.votingStartedAt?.getTime()).toBe(closes.getTime());
    const kinds = (await logOf(event.id)).map((entry) => entry.kind);
    expect(kinds.slice(-2)).toEqual(['submissions_closed', 'voting_started']);
  });

  it('closes photos once everyone in has sent one, or the organiser says so, and the vote begins', async () => {
    const drawing = async () => {
      const setup = await closedEvent(2);
      await testDb.db
        .update(liveEvents)
        .set({
          status: 'drawing',
          drawingEndsAt: new Date(Date.now() + 10 * 60_000),
          submitClosesAt: new Date(Date.now() + 12 * 60_000),
        })
        .where(eq(liveEvents.id, setup.event.id));
      return setup;
    };

    // The watcher has sent nothing yet: photos stay open.
    const a = await drawing();
    await closeWhenEveryoneSent(testDb.db, createMemoryJobQueue(), a.event.id);
    expect((await stored(a.event.id)).status).toBe('drawing');
    await addWork(testDb.db, a.event.id, a.watcher, new Date());
    await closeWhenEveryoneSent(testDb.db, createMemoryJobQueue(), a.event.id);
    expect((await stored(a.event.id)).status).toBe('voting');
    const closed = (await logOf(a.event.id)).find((row) => row.kind === 'submissions_closed');
    expect(closed?.payload).toEqual({ everyone: true });

    // Ending the drawing with everyone's work in: no grace to wait through.
    const b = await drawing();
    await addWork(testDb.db, b.event.id, b.watcher, new Date());
    const ended = await endDrawing(run(), b.owner, b.event.id);
    expect(ended.status).toBe('voting');

    // "Vote now" in the middle of the drawing.
    const c = await drawing();
    const now = await closeSubmissions(run(), c.owner, c.event.id);
    expect(now.status).toBe('voting');
    expect(now.voting?.slideCount).toBe(2);
  });

  it('moves on as soon as everyone has scored the work on the stage', async () => {
    const { event, people } = await closedEvent(3);
    const t = new Date();
    await beginVote(event.id, t);
    const [first] = await slides(event.id);
    if (!first) throw new Error('no slides');
    const others = people.filter((p) => p.userId !== first.userId);
    const at = new Date(t.getTime() + 2 * SECOND);
    await castVote(
      voteDeps(),
      others[0] ?? null,
      event.id,
      { submissionId: first.id, score: 3 },
      at,
    );
    const one = await getLiveEventState(
      testDb.db,
      createMemoryStorage(),
      others[0] ?? null,
      event.id,
      at,
    );
    expect(one.voting).toMatchObject({ slideIndex: 0, voteCount: 1, voterCount: 2 });

    await castVote(
      voteDeps(),
      others[1] ?? null,
      event.id,
      { submissionId: first.id, score: 4 },
      at,
    );
    const row = await stored(event.id);
    expect(row.slideIndex).toBe(1);
    expect(row.slideStartedAt?.getTime()).toBe(at.getTime());
    const moved = (await logOf(event.id)).find((entry) => entry.kind === 'slide');
    expect(moved?.payload).toMatchObject({ index: 1, everyone: true });
  });

  it('takes a vote for the work on the stage once, never one’s own, only in its window', async () => {
    const { event, owner, people, watcher, outsider } = await closedEvent(3);
    const t = new Date();
    await beginVote(event.id, t);
    const order = await slides(event.id);
    const [first, second] = order;
    if (!first || !second) throw new Error('no slides');
    const voter = someoneElse(people, first);
    const maker = people.find((p) => p.userId === first.userId) ?? null;
    const vote = (who: Actor | null, submissionId: string, at: Date, score = 4) =>
      castVote(voteDeps(), who, event.id, { submissionId, score }, at);
    const plus = (ms: number) => new Date(t.getTime() + ms);

    expect(await vote(voter, first.id, plus(SECOND))).toEqual({
      submissionId: first.id,
      score: 4,
    });
    // Once.
    const twice = vote(voter, first.id, plus(2 * SECOND), 5);
    await expect(twice).rejects.toMatchObject({
      code: 'LIVE_EVENT_VOTE_DUPLICATE',
      details: { score: 4 },
    });
    // Not one's own, nor without a work, nor from outside.
    expect(await codeOf(vote(maker, first.id, plus(SECOND)))).toBe('LIVE_EVENT_OWN_WORK');
    expect(await codeOf(vote(watcher, first.id, plus(SECOND)))).toBe('LIVE_EVENT_NOT_SUBMITTED');
    expect(await codeOf(vote(owner, first.id, plus(SECOND)))).toBe('LIVE_EVENT_NOT_JOINED');
    expect(await codeOf(vote(outsider, first.id, plus(SECOND)))).toBe('NOT_FOUND');
    // A visitor does not see an event for the club's members.
    expect(await codeOf(vote(null, first.id, plus(SECOND)))).toBe('NOT_FOUND');
    // Not the next work before its slide.
    const other = someoneElse(people, second);
    expect(await codeOf(vote(other, second.id, plus(SECOND)))).toBe('LIVE_EVENT_VOTE_CLOSED');

    // Just after the slide's end: the network's moment is still taken, then no more.
    const late = people.filter((p) => p.userId !== first.userId && p.userId !== voter.userId);
    expect(await vote(late[0] ?? null, first.id, plus(SLIDE + 1_000))).toMatchObject({ score: 4 });

    const rows = await testDb.db
      .select()
      .from(liveEventVotes)
      .where(eq(liveEventVotes.submissionId, first.id));
    expect(rows).toHaveLength(2);
  });

  it('turns away votes for a work outside its window, by the server’s clock', async () => {
    const { event, people } = await closedEvent(2);
    const t = new Date();
    await beginVote(event.id, t);
    const [first] = await slides(event.id);
    if (!first) throw new Error('no slides');
    const voter = someoneElse(people, first);
    const vote = (ms: number) =>
      codeOf(
        castVote(
          voteDeps(),
          voter,
          event.id,
          { submissionId: first.id, score: 3 },
          new Date(t.getTime() + ms),
        ),
      );
    // Before voting started; long after its slide and its grace.
    expect(await vote(-SECOND)).toBe('LIVE_EVENT_VOTE_CLOSED');
    expect(await vote(SLIDE + 1_501)).toBe('LIVE_EVENT_VOTE_CLOSED');
    expect(await vote(5 * SLIDE)).toBe('LIVE_EVENT_VOTE_CLOSED');
    expect(await vote(SLIDE - 1)).toBe('OK');
  });

  it('moves the slides on by time, logs each, and ends after the last', async () => {
    const { event, owner } = await closedEvent(3);
    const t = new Date(Date.now() - 10 * SLIDE);
    const deps = run();
    await beginVote(event.id, t, deps.jobs);
    const order = await slides(event.id);

    // A late job still writes down every slide at the moment it came up.
    await advanceLiveEvent(testDb.db, deps.jobs, event.id, new Date(t.getTime() + 2 * SLIDE + 5));
    let row = await stored(event.id);
    expect(row.slideIndex).toBe(2);
    expect(row.slideStartedAt?.getTime()).toBe(t.getTime() + 2 * SLIDE);
    const shown = (await logOf(event.id)).filter((entry) => entry.kind === 'slide');
    expect(shown.map((entry) => entry.payload)).toEqual([
      { index: 1, submissionId: order[1]?.id },
      { index: 2, submissionId: order[2]?.id },
    ]);
    expect(shown.map((entry) => entry.at.getTime())).toEqual([
      t.getTime() + SLIDE,
      t.getTime() + 2 * SLIDE,
    ]);
    // The next moment is queued.
    expect(deps.jobs.sent.at(-1)).toMatchObject({
      name: 'live-event.advance',
      options: { startAfter: new Date(t.getTime() + 3 * SLIDE) },
    });

    // The sweep finds a slide whose time is up, and the last one ends the slides.
    expect(
      await advanceOverdueLiveEvents(testDb.db, deps.jobs, new Date(t.getTime() + 3 * SLIDE)),
    ).toContain(event.id);
    row = await stored(event.id);
    expect(row.slideIndex).toBe(3);
    expect(row.status).toBe('voting');
    expect((await logOf(event.id)).filter((entry) => entry.kind === 'voting_ended')).toHaveLength(
      1,
    );
    const state = await getLiveEventState(
      testDb.db,
      createMemoryStorage(),
      owner,
      event.id,
      new Date(t.getTime() + 4 * SLIDE),
    );
    expect(state.voting).toMatchObject({
      done: true,
      slideIndex: 3,
      slide: null,
      slideEndsAt: null,
    });
  });

  it('pauses a slide with its time left, and goes on from there', async () => {
    const { event, owner, people } = await closedEvent(2);
    const t = new Date();
    await beginVote(event.id, t);
    const [first] = await slides(event.id);
    if (!first) throw new Error('no slides');
    const voter = someoneElse(people, first);

    const paused = await pauseVoting(run(), owner, event.id, new Date(t.getTime() + 10 * SECOND));
    expect(paused.paused).toBe(true);
    expect(paused.voting).toMatchObject({
      slideIndex: 0,
      slideEndsAt: null,
      remainingMs: 20 * SECOND,
    });
    // Long after the slide would have ended, it is still the first, and no vote is taken.
    const later = new Date(t.getTime() + 5 * 60 * SECOND);
    expect(
      (await getLiveEventState(testDb.db, createMemoryStorage(), owner, event.id, later)).voting
        ?.slideIndex,
    ).toBe(0);
    expect(
      await codeOf(
        castVote(voteDeps(), voter, event.id, { submissionId: first.id, score: 2 }, later),
      ),
    ).toBe('LIVE_EVENT_VOTE_CLOSED');

    const resumed = await resumeVoting(run(), owner, event.id, later);
    expect(resumed.paused).toBe(false);
    expect(resumed.voting?.slideEndsAt).toBe(new Date(later.getTime() + 20 * SECOND).toISOString());
    expect(
      await codeOf(
        castVote(
          voteDeps(),
          voter,
          event.id,
          { submissionId: first.id, score: 2 },
          new Date(later.getTime() + SECOND),
        ),
      ),
    ).toBe('OK');
    const kinds = (await logOf(event.id)).map((row) => row.kind);
    expect(kinds).toEqual(expect.arrayContaining(['paused', 'resumed']));
  });

  it('skips the slide it names, once', async () => {
    const { event, owner } = await closedEvent(3);
    const t = new Date();
    await beginVote(event.id, t);
    const at = new Date(t.getTime() + 5 * SECOND);
    const skipped = await skipSlide(run(), owner, event.id, { slideIndex: 0 }, at);
    expect(skipped.voting).toMatchObject({ slideIndex: 1, slideStartedAt: at.toISOString() });
    // A second click for the same slide skips nothing more.
    const again = await skipSlide(run(), owner, event.id, { slideIndex: 0 }, at);
    expect(again.voting?.slideIndex).toBe(1);
    const entry = (await logOf(event.id)).find((row) => row.kind === 'slide');
    expect(entry?.payload).toMatchObject({ index: 1, skipped: true });
  });

  it('takes a work off the stage: the next comes up at once, the ones shown keep their places', async () => {
    const { event, owner, people } = await closedEvent(4);
    const t = new Date();
    await beginVote(event.id, t);
    const order = await slides(event.id);
    const [first, second, third, fourth] = order;
    if (!first || !second || !third || !fourth) throw new Error('no slides');
    await skipSlide(run(), owner, event.id, { slideIndex: 0 }, new Date(t.getTime() + SECOND));

    // The one on the stage now.
    const now = new Date(t.getTime() + 10 * SECOND);
    const state = await hideSubmission(run(), owner, event.id, second.id, now);
    expect(state.voting).toMatchObject({
      slideIndex: 1,
      slideCount: 3,
      slideStartedAt: now.toISOString(),
      slide: { submissionId: third.id },
    });
    expect(state.manage?.submissions.find((w) => w.id === second.id)?.hiddenAt).toBe(
      now.toISOString(),
    );
    // Its votes are over.
    const voter = someoneElse(people, second);
    expect(
      await codeOf(
        castVote(voteDeps(), voter, event.id, { submissionId: second.id, score: 5 }, now),
      ),
    ).toBe('LIVE_EVENT_VOTE_CLOSED');

    // One already shown: the stage stays on the same work.
    const after = await hideSubmission(
      run(),
      owner,
      event.id,
      first.id,
      new Date(now.getTime() + SECOND),
    );
    expect(after.voting).toMatchObject({
      slideIndex: 0,
      slideCount: 2,
      slide: { submissionId: third.id },
    });
    const hidden = await testDb.db
      .select()
      .from(liveEventLog)
      .where(and(eq(liveEventLog.eventId, event.id), eq(liveEventLog.kind, 'hidden')));
    expect(hidden).toHaveLength(2);
    expect(hidden.every((row) => row.actorId === owner.userId)).toBe(true);
    // Taking it off again changes nothing.
    await hideSubmission(run(), owner, event.id, first.id);
    expect(
      (
        await testDb.db
          .select()
          .from(liveEventLog)
          .where(and(eq(liveEventLog.eventId, event.id), eq(liveEventLog.kind, 'hidden')))
      ).length,
    ).toBe(2);

    // What a vote reads: the slide and the one before, the hidden ones not counted.
    expect(await slidesAround(testDb.db, event.id, 0)).toMatchObject({
      previous: undefined,
      current: { id: third.id },
    });
    expect(await slidesAround(testDb.db, event.id, 1)).toMatchObject({
      previous: { id: third.id },
      current: { id: fourth.id },
    });
    // Past the last: only the last one, for the grace of its votes.
    expect(await slidesAround(testDb.db, event.id, 2)).toMatchObject({
      previous: { id: fourth.id },
      current: undefined,
    });
  });

  it('signs each work’s image link once, and gives the same link on later reads', async () => {
    const { event, owner } = await closedEvent(3);
    const storage = createMemoryStorage();
    let signed = 0;
    const counting: Storage = {
      ...storage,
      presignGet(input) {
        signed += 1;
        return storage.presignGet(input);
      },
    };
    const first = await getLiveEventState(testDb.db, counting, owner, event.id);
    const second = await getLiveEventState(testDb.db, counting, owner, event.id);
    expect(signed).toBe(3);
    const links = (state: typeof first) => state.manage?.submissions.map((w) => w.imageUrl);
    expect(links(second)).toEqual(links(first));
  });

  it('shows each phone its part: its own work, whether it votes, its score; never the names', async () => {
    const { event, people, watcher } = await closedEvent(3);
    const t = new Date();
    await beginVote(event.id, t);
    const [first] = await slides(event.id);
    if (!first) throw new Error('no slides');
    const maker = people.find((p) => p.userId === first.userId) ?? null;
    const voter = someoneElse(people, first);
    await castVote(voteDeps(), voter, event.id, { submissionId: first.id, score: 5 }, t);
    const at = new Date(t.getTime() + SECOND);
    const storage = createMemoryStorage();

    const mine = await getLiveEventState(testDb.db, storage, maker, event.id, at);
    expect(mine.viewer).toMatchObject({ canVote: true, ownSlide: true, vote: null });
    const theirs = await getLiveEventState(testDb.db, storage, voter, event.id, at);
    expect(theirs.viewer).toMatchObject({ canVote: true, ownSlide: false, vote: 5 });
    const watching = await getLiveEventState(testDb.db, storage, watcher, event.id, at);
    expect(watching.viewer).toMatchObject({ canVote: false, ownSlide: false });
    expect(theirs.manage).toBeNull();
    expect(JSON.stringify(theirs.voting)).not.toContain(maker?.name ?? '?');
    expect(theirs.voting?.slide?.submissionId).toBe(first.id);
  });

  it('pushes the vote to the phones of those who sent a work', async () => {
    const { event, people, watcher } = await closedEvent(2);
    const token = (n: number) => `ExponentPushToken[${randomWord()}${n}]`;
    const tokens = [token(1), token(2), token(3)];
    await testDb.db.insert(pushTokens).values([
      { userId: people[0]?.userId ?? '', token: tokens[0] ?? '', platform: 'android' },
      { userId: people[1]?.userId ?? '', token: tokens[1] ?? '', platform: 'ios' },
      { userId: watcher.userId, token: tokens[2] ?? '', platform: 'android' },
    ]);
    const deps = run();
    await beginVote(event.id, new Date(), deps.jobs);
    const sent: PushMessage[] = [];
    await pushLiveVote(
      {
        ...deps,
        logger: testLogger,
        push: {
          send(messages) {
            sent.push(...messages);
            return Promise.resolve(messages.map(() => ({ status: 'ok' as const })));
          },
        },
      },
      { eventId: event.id },
      ONLY_ATTEMPT,
    );
    expect(new Set(sent.map((m) => m.to))).toEqual(new Set(tokens.slice(0, 2)));
    expect(sent[0]?.data).toEqual({
      notificationId: null,
      path: `etkinlikler/${event.slug}/oda`,
      liveEventId: event.id,
    });
  });

  it('answers the vote over HTTP with its codes', async () => {
    const { event, people } = await closedEvent(2);
    await beginVote(event.id);
    const [first] = await slides(event.id);
    if (!first) throw new Error('no slides');
    const voter = someoneElse(people, first);
    const storage = createMemoryStorage();
    const app = buildTestApp({
      db: testDb.db,
      storage,
      liveChannel: createLiveChannel({ db: testDb.db, storage, logger: testLogger }),
      getSession: () => Promise.resolve(voter),
    });
    const post = (body: unknown) =>
      app.request(`/api/v1/live-events/${event.id}/votes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        body: JSON.stringify(body),
      });
    const res = await post({ submissionId: first.id, score: 4 });
    expect(res.status).toBe(201);
    const again = await post({ submissionId: first.id, score: 4 });
    expect(again.status).toBe(409);
    expect(((await again.json()) as ErrorBody).error.code).toBe('LIVE_EVENT_VOTE_DUPLICATE');
    expect((await post({ submissionId: first.id, score: 6 })).status).toBe(400);
  });
});
