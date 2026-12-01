import { LIVE_EVENT_ACTIVE, type LiveEventAudience, type LiveEventListState } from '@tuval/shared';
import { and, asc, count, desc, eq, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';

import type { Db } from '../../db/client';
import {
  artworks,
  clubs,
  liveEventLog,
  liveEventParticipants,
  liveEvents,
  liveEventSubmissions,
  posts,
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
