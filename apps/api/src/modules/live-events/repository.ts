import {
  LIVE_EVENT_ACTIVE,
  LIVE_EVENT_TOP,
  type LiveEventAudience,
  type LiveEventListState,
} from '@tuval/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import type { Db } from '../../db/client';
import {
  artworks,
  clubs,
  liveEventLog,
  liveEventParticipants,
  liveEvents,
  liveEventSubmissions,
  liveEventVotes,
  posts,
  pushTokens,
  profiles,
} from '../../db/schema';
import type { Club } from '../clubs/repository';

/** Live events, who joined them, and what happened (ROADMAP 11.1, docs/EVENTS.md §5). */

export type LiveEvent = typeof liveEvents.$inferSelect;
export type NewLiveEvent = typeof liveEvents.$inferInsert;
export type Participant = typeof liveEventParticipants.$inferSelect;
export type Submission = typeof liveEventSubmissions.$inferSelect;

const live = isNull(liveEvents.deletedAt);

export async function insertLiveEvent(db: Db, values: NewLiveEvent): Promise<LiveEvent> {
  const [row] = await db.insert(liveEvents).values(values).returning();
  if (!row) throw new Error('live event insert returned no row');
  return row;
}

export async function findLiveEventById(db: Db, id: string): Promise<LiveEvent | undefined> {
  const [row] = await db
    .select()
    .from(liveEvents)
    .where(and(eq(liveEvents.id, id), live));
  return row;
}

export async function findLiveEventBySlug(db: Db, slug: string): Promise<LiveEvent | undefined> {
  const [row] = await db
    .select()
    .from(liveEvents)
    .where(and(eq(liveEvents.slug, slug), live));
  return row;
}

/** The event whose lobby has this code open. */
export async function findLiveEventByJoinCode(
  db: Db,
  code: string,
): Promise<LiveEvent | undefined> {
  const [row] = await db
    .select()
    .from(liveEvents)
    .where(and(eq(liveEvents.joinCode, code), eq(liveEvents.status, 'lobby'), live));
  return row;
}

/**
 * Reads the row under a shared lock: votes wait for a slide change or a pause, not for
 * each other (ROADMAP 11.4).
 */
export async function shareLockLiveEvent(db: Db, id: string): Promise<LiveEvent | undefined> {
  const [row] = await db
    .select()
    .from(liveEvents)
    .where(and(eq(liveEvents.id, id), live))
    .for('share');
  return row;
}

/** Locks the row for a change that depends on its state (joining, publishing). */
export async function lockLiveEvent(db: Db, id: string): Promise<LiveEvent | undefined> {
  const [row] = await db
    .select()
    .from(liveEvents)
    .where(and(eq(liveEvents.id, id), live))
    .for('update');
  return row;
}

/**
 * Changes an event only if nobody saved it since `expected` (millisecond precision, as
 * the version travels). Undefined when it moved on or is gone.
 */
export async function updateLiveEventIfUnchanged(
  db: Db,
  id: string,
  expected: Date,
  values: Partial<NewLiveEvent>,
): Promise<LiveEvent | undefined> {
  const [row] = await db
    .update(liveEvents)
    .set(values)
    .where(
      and(
        eq(liveEvents.id, id),
        live,
        sql`date_trunc('milliseconds', ${liveEvents.updatedAt}) = ${expected.toISOString()}::timestamptz`,
      ),
    )
    .returning();
  return row;
}

export async function updateLiveEventById(
  db: Db,
  id: string,
  values: Partial<NewLiveEvent>,
): Promise<LiveEvent | undefined> {
  const [row] = await db
    .update(liveEvents)
    .set(values)
    .where(and(eq(liveEvents.id, id), live))
    .returning();
  return row;
}

/** The Postgres channel that says an event changed (EVENTS.md §6); its payload is the id. */
export const LIVE_EVENT_CHANNEL = 'live_event';
/** On a vote's notice: the channel reads votes together (channel.ts). */
export const LIVE_EVENT_VOTES_SUFFIX = ':votes';

/**
 * Tells the live channel the event changed: its revision grows and every API process
 * hears about it. Inside a transaction the notice goes out on commit, so nobody reads the
 * change before it is there.
 */
export async function signalLiveEvent(db: Db, id: string): Promise<void> {
  await db.execute(sql`
    with bumped as (
      update ${liveEvents} set revision = revision + 1 where id = ${id} returning id
    )
    select pg_notify(${LIVE_EVENT_CHANNEL}, id::text) from bumped`);
}

/**
 * Tells the channel without a new revision: for a vote (11.8), whose count the stage shows.
 * Votes hold the event's row shared; bumping the revision would have them wait on each other.
 */
export async function announceLiveEvent(db: Db, id: string): Promise<void> {
  await db.execute(
    sql`select pg_notify(${LIVE_EVENT_CHANNEL}, ${`${id}${LIVE_EVENT_VOTES_SUFFIX}`})`,
  );
}

/** Events whose time has moved them on, though the stored status says otherwise. */
export async function listOverdueLiveEvents(db: Db, now: Date): Promise<string[]> {
  const rows = await db
    .select({ id: liveEvents.id })
    .from(liveEvents)
    .where(
      and(
        live,
        or(
          and(eq(liveEvents.status, 'drawing'), lte(liveEvents.drawingEndsAt, now)),
          and(eq(liveEvents.status, 'submitting'), lte(liveEvents.submitClosesAt, now)),
          // A slide whose time is up.
          and(
            eq(liveEvents.status, 'voting'),
            eq(liveEvents.paused, false),
            sql`${liveEvents.slideIndex} < ${liveEvents.slideCount}`,
            sql`${liveEvents.slideStartedAt} + make_interval(secs => (${liveEvents.settings}->>'slideSeconds')::int) <= ${now}`,
          ),
          // Every slide shown, the places not worked out yet (11.8).
          and(
            eq(liveEvents.status, 'voting'),
            sql`${liveEvents.slideIndex} >= ${liveEvents.slideCount}`,
          ),
          // Closed photos wait for nothing; places come up by the clock (11.8).
          eq(liveEvents.status, 'closed'),
          eq(liveEvents.status, 'results'),
        ),
      ),
    )
    .limit(100);
  return rows.map((row) => row.id);
}

// ── Lists ──────────────────────────────────────────────────────────────────────────────

export interface LiveEventWithClub {
  event: LiveEvent;
  club: Club;
}

/** In the directory: the club is active, public and not deleted. */
const clubListed = and(
  eq(clubs.status, 'active'),
  eq(clubs.visibility, 'public'),
  isNull(clubs.deletedAt),
);

function stateFilter(state: LiveEventListState): { where: SQL; order: SQL[] } {
  switch (state) {
    case 'upcoming':
      return {
        where: inArray(liveEvents.status, [...LIVE_EVENT_ACTIVE]),
        order: [sql`${liveEvents.scheduledAt} asc nulls last`, asc(liveEvents.id)],
      };
    case 'past':
      return {
        where: eq(liveEvents.status, 'finished'),
        order: [desc(liveEvents.scheduledAt), desc(liveEvents.id)],
      };
  }
}

/** GET /live-events: events for all users, of listed clubs, in one state. */
export async function listListedLiveEvents(
  db: Db,
  state: LiveEventListState,
  offset: number,
  limit: number,
): Promise<{ rows: LiveEventWithClub[]; total: number }> {
  const { where, order } = stateFilter(state);
  const condition = and(live, clubListed, eq(liveEvents.audience, 'all_users'), where);
  const rows = await db
    .select({ event: liveEvents, club: clubs })
    .from(liveEvents)
    .innerJoin(clubs, eq(clubs.id, liveEvents.clubId))
    .where(condition)
    .orderBy(...order)
    .offset(offset)
    .limit(limit);
  const [counted] = await db
    .select({ total: count() })
    .from(liveEvents)
    .innerJoin(clubs, eq(clubs.id, liveEvents.clubId))
    .where(condition);
  return { rows, total: counted?.total ?? 0 };
}

/** A club's tab: its events for these audiences, in one state. */
export async function listClubLiveEventsPage(
  db: Db,
  club: Club,
  audiences: LiveEventAudience[],
  state: LiveEventListState,
  offset: number,
  limit: number,
): Promise<{ rows: LiveEventWithClub[]; total: number }> {
  const { where, order } = stateFilter(state);
  const condition = and(
    live,
    eq(liveEvents.clubId, club.id),
    inArray(liveEvents.audience, audiences),
    where,
  );
  const rows = await db
    .select()
    .from(liveEvents)
    .where(condition)
    .orderBy(...order)
    .offset(offset)
    .limit(limit);
  const [counted] = await db.select({ total: count() }).from(liveEvents).where(condition);
  return { rows: rows.map((event) => ({ event, club })), total: counted?.total ?? 0 };
}

/** The club's management: every event, drafts and cancelled ones too. */
export async function listClubLiveEventsForManaging(db: Db, clubId: string): Promise<LiveEvent[]> {
  return db
    .select()
    .from(liveEvents)
    .where(and(live, eq(liveEvents.clubId, clubId)))
    .orderBy(desc(liveEvents.createdAt))
    .limit(100);
}

// ── Participants ───────────────────────────────────────────────────────────────────────

const joined = eq(liveEventParticipants.status, 'joined');

/** How many are in each of these events. */
export async function countParticipants(db: Db, eventIds: string[]): Promise<Map<string, number>> {
  if (eventIds.length === 0) return new Map();
  const rows = await db
    .select({ eventId: liveEventParticipants.eventId, total: count() })
    .from(liveEventParticipants)
    .where(and(inArray(liveEventParticipants.eventId, eventIds), joined))
    .groupBy(liveEventParticipants.eventId);
  return new Map(rows.map((row) => [row.eventId, row.total]));
}

export async function findParticipant(
  db: Db,
  eventId: string,
  userId: string,
): Promise<Participant | undefined> {
  const [row] = await db
    .select()
    .from(liveEventParticipants)
    .where(
      and(eq(liveEventParticipants.eventId, eventId), eq(liveEventParticipants.userId, userId)),
    );
  return row;
}

/** In (again): a person who left comes back with a new joining time. */
export async function upsertParticipant(
  db: Db,
  eventId: string,
  userId: string,
  now: Date,
): Promise<Participant> {
  const [row] = await db
    .insert(liveEventParticipants)
    .values({ eventId, userId, status: 'joined', joinedAt: now, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [liveEventParticipants.eventId, liveEventParticipants.userId],
      set: { status: 'joined', joinedAt: now, updatedAt: now },
    })
    .returning();
  if (!row) throw new Error('participant upsert returned no row');
  return row;
}

export async function markParticipantLeft(
  db: Db,
  eventId: string,
  userId: string,
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(liveEventParticipants)
    .set({ status: 'left', updatedAt: now })
    .where(
      and(
        eq(liveEventParticipants.eventId, eventId),
        eq(liveEventParticipants.userId, userId),
        joined,
      ),
    )
    .returning({ id: liveEventParticipants.id });
  return rows.length > 0;
}

/** Those in the event, earliest first, with their names. */
export async function listParticipants(db: Db, eventId: string) {
  return db
    .select({
      userId: liveEventParticipants.userId,
      joinedAt: liveEventParticipants.joinedAt,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
    })
    .from(liveEventParticipants)
    .innerJoin(profiles, eq(profiles.userId, liveEventParticipants.userId))
    .where(and(eq(liveEventParticipants.eventId, eventId), joined))
    .orderBy(asc(liveEventParticipants.joinedAt), asc(liveEventParticipants.id));
}

// ── Works sent (ROADMAP 11.3) ──────────────────────────────────────────────────────────

export async function findSubmission(
  db: Db,
  eventId: string,
  userId: string,
): Promise<Submission | undefined> {
  const [row] = await db
    .select()
    .from(liveEventSubmissions)
    .where(and(eq(liveEventSubmissions.eventId, eventId), eq(liveEventSubmissions.userId, userId)));
  return row;
}

/** The person's work now: the first, or one taking the place of the last. */
export async function upsertSubmission(
  db: Db,
  values: Pick<
    typeof liveEventSubmissions.$inferInsert,
    'eventId' | 'userId' | 'artworkId' | 'submittedAt' | 'previewKey' | 'replacedAt'
  > & { now: Date },
): Promise<Submission> {
  const { now, ...fields } = values;
  const [row] = await db
    .insert(liveEventSubmissions)
    .values({ ...fields, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [liveEventSubmissions.eventId, liveEventSubmissions.userId],
      set: {
        artworkId: fields.artworkId,
        submittedAt: fields.submittedAt,
        previewKey: fields.previewKey,
        replacedAt: fields.replacedAt,
        updatedAt: now,
      },
    })
    .returning();
  if (!row) throw new Error('submission upsert returned no row');
  return row;
}

/** An event's works, earliest first, with who sent them and how far their image is. */
export async function listSubmissions(db: Db, eventId: string) {
  return db
    .select({
      submission: liveEventSubmissions,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      avatarKey: profiles.avatarKey,
      artworkStatus: artworks.status,
      digitization: artworks.digitization,
    })
    .from(liveEventSubmissions)
    .innerJoin(profiles, eq(profiles.userId, liveEventSubmissions.userId))
    .innerJoin(artworks, eq(artworks.id, liveEventSubmissions.artworkId))
    .where(eq(liveEventSubmissions.eventId, eventId))
    .orderBy(asc(liveEventSubmissions.submittedAt), asc(liveEventSubmissions.id));
}

/** The work is one an event that is not over still counts (EVENTS.md §7). */
export async function isInRunningLiveEvent(db: Db, artworkId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: liveEventSubmissions.id })
    .from(liveEventSubmissions)
    .innerJoin(liveEvents, eq(liveEvents.id, liveEventSubmissions.eventId))
    .where(
      and(
        eq(liveEventSubmissions.artworkId, artworkId),
        inArray(liveEvents.status, [...LIVE_EVENT_ACTIVE]),
      ),
    )
    .limit(1);
  return row !== undefined;
}

// ── The slides and the votes (ROADMAP 11.4) ────────────────────────────────────────────

/** The works on show in their slide order: not taken off, given a place. */
export async function listSlides(db: Db, eventId: string): Promise<Submission[]> {
  return db
    .select()
    .from(liveEventSubmissions)
    .where(
      and(
        eq(liveEventSubmissions.eventId, eventId),
        isNull(liveEventSubmissions.hiddenAt),
        isNotNull(liveEventSubmissions.slideOrder),
      ),
    )
    .orderBy(asc(liveEventSubmissions.slideOrder));
}

/**
 * The slide at `index` and the one before it (either missing past the ends), read without
 * the rest: a vote needs only these, and a hundred come in at once.
 */
export async function slidesAround(
  db: Db,
  eventId: string,
  index: number,
): Promise<{ previous: Submission | undefined; current: Submission | undefined }> {
  if (index < 0) return { previous: undefined, current: undefined };
  const from = Math.max(index - 1, 0);
  const rows = await db
    .select()
    .from(liveEventSubmissions)
    .where(
      and(
        eq(liveEventSubmissions.eventId, eventId),
        isNull(liveEventSubmissions.hiddenAt),
        isNotNull(liveEventSubmissions.slideOrder),
      ),
    )
    .orderBy(asc(liveEventSubmissions.slideOrder))
    .offset(from)
    .limit(index - from + 1);
  return index === 0
    ? { previous: undefined, current: rows[0] }
    : { previous: rows[0], current: rows[1] };
}

/** The works not taken off the stage, as sent. */
export async function listShowableSubmissions(db: Db, eventId: string): Promise<Submission[]> {
  return db
    .select()
    .from(liveEventSubmissions)
    .where(and(eq(liveEventSubmissions.eventId, eventId), isNull(liveEventSubmissions.hiddenAt)))
    .orderBy(asc(liveEventSubmissions.submittedAt), asc(liveEventSubmissions.id));
}

/** Gives each work its place among the slides, in the order given. */
export async function setSlideOrder(db: Db, ids: string[], now: Date): Promise<void> {
  for (const [order, id] of ids.entries()) {
    await db
      .update(liveEventSubmissions)
      .set({ slideOrder: order, updatedAt: now })
      .where(eq(liveEventSubmissions.id, id));
  }
}

export async function findSubmissionById(
  db: Db,
  eventId: string,
  id: string,
): Promise<Submission | undefined> {
  const [row] = await db
    .select()
    .from(liveEventSubmissions)
    .where(and(eq(liveEventSubmissions.id, id), eq(liveEventSubmissions.eventId, eventId)));
  return row;
}

export async function markSubmissionHidden(
  db: Db,
  id: string,
  by: string,
  now: Date,
): Promise<void> {
  await db
    .update(liveEventSubmissions)
    .set({ hiddenAt: now, hiddenBy: by, updatedAt: now })
    .where(eq(liveEventSubmissions.id, id));
}

/** Takes a vote; undefined when the person had already voted for the work. */
export async function insertVote(
  db: Db,
  values: { eventId: string; submissionId: string; voterId: string; score: number; at: Date },
) {
  const [row] = await db
    .insert(liveEventVotes)
    .values({
      eventId: values.eventId,
      submissionId: values.submissionId,
      voterId: values.voterId,
      score: values.score,
      createdAt: values.at,
    })
    .onConflictDoNothing({ target: [liveEventVotes.submissionId, liveEventVotes.voterId] })
    .returning();
  return row;
}

export async function findVote(db: Db, submissionId: string, voterId: string) {
  const [row] = await db
    .select()
    .from(liveEventVotes)
    .where(and(eq(liveEventVotes.submissionId, submissionId), eq(liveEventVotes.voterId, voterId)));
  return row;
}

/** Scores the work has had. */
export async function countVotesFor(db: Db, submissionId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(liveEventVotes)
    .where(eq(liveEventVotes.submissionId, submissionId));
  return row?.n ?? 0;
}

/** Those who vote: in the event, with a work sent (EVENTS.md §2). */
export async function countVoters(db: Db, eventId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(liveEventSubmissions)
    .innerJoin(
      liveEventParticipants,
      and(
        eq(liveEventParticipants.eventId, liveEventSubmissions.eventId),
        eq(liveEventParticipants.userId, liveEventSubmissions.userId),
      ),
    )
    .where(and(eq(liveEventSubmissions.eventId, eventId), joined));
  return row?.n ?? 0;
}

/** Those in the event, and how many of them have sent a work. */
export async function countSent(
  db: Db,
  eventId: string,
): Promise<{ joined: number; sent: number }> {
  const [people] = await db
    .select({ n: count() })
    .from(liveEventParticipants)
    .where(and(eq(liveEventParticipants.eventId, eventId), joined));
  return { joined: people?.n ?? 0, sent: await countVoters(db, eventId) };
}

/** How many places the show reveals: the first five, or fewer works placed. */
export async function placeCountOf(db: Db, eventId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(liveEventSubmissions)
    .where(and(eq(liveEventSubmissions.eventId, eventId), isNotNull(liveEventSubmissions.rank)));
  return Math.min(LIVE_EVENT_TOP, row?.n ?? 0);
}

/** Who gave the work what. */
export async function listVotesFor(db: Db, submissionId: string) {
  return db
    .select({ voterId: liveEventVotes.voterId, score: liveEventVotes.score })
    .from(liveEventVotes)
    .where(eq(liveEventVotes.submissionId, submissionId));
}

/** The devices of those who sent a work, for the vote's push. */
export async function listSubmitterTokens(db: Db, eventId: string) {
  return db
    .select({ token: pushTokens.token })
    .from(liveEventSubmissions)
    .innerJoin(
      liveEventParticipants,
      and(
        eq(liveEventParticipants.eventId, liveEventSubmissions.eventId),
        eq(liveEventParticipants.userId, liveEventSubmissions.userId),
      ),
    )
    .innerJoin(pushTokens, eq(pushTokens.userId, liveEventSubmissions.userId))
    .where(
      and(
        eq(liveEventSubmissions.eventId, eventId),
        eq(liveEventParticipants.status, 'joined'),
        isNull(pushTokens.disabledAt),
      ),
    );
}

// ── The log ────────────────────────────────────────────────────────────────────────────

export async function appendLog(
  db: Db,
  entry: {
    eventId: string;
    at: Date;
    actorId: string | null;
    kind: string;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  await db.insert(liveEventLog).values({ ...entry, payload: entry.payload ?? {} });
}

export async function listLog(db: Db, eventId: string) {
  return db
    .select()
    .from(liveEventLog)
    .where(eq(liveEventLog.eventId, eventId))
    .orderBy(asc(liveEventLog.at), asc(liveEventLog.id));
}

// ── Its post ───────────────────────────────────────────────────────────────────────────

/** The `event` posts these live events wrote. */
export async function findLiveEventPosts(db: Db, eventIds: string[]) {
  if (eventIds.length === 0) return [];
  return db
    .select({
      id: posts.id,
      liveEventId: posts.liveEventId,
      slug: posts.slug,
      status: posts.status,
    })
    .from(posts)
    .where(
      and(inArray(posts.liveEventId, eventIds), eq(posts.type, 'event'), isNull(posts.deletedAt)),
    );
}
