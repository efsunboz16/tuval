import type { CompetitionListState, Medium } from '@tuval/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import type { Db } from '../../db/client';
import {
  artworks,
  clubs,
  competitionEntries,
  competitions,
  portfolios,
  posts,
  profiles,
  user,
} from '../../db/schema';
import type { Artwork } from '../artworks/repository';
import type { Club } from '../clubs/repository';

/** Competitions and their entries (ROADMAP 6.7, ARCHITECTURE.md §5.7). */

export type Competition = typeof competitions.$inferSelect;
export type NewCompetition = typeof competitions.$inferInsert;
export type Entry = typeof competitionEntries.$inferSelect;
export type NewEntry = typeof competitionEntries.$inferInsert;

const live = isNull(competitions.deletedAt);

export async function insertCompetition(db: Db, values: NewCompetition): Promise<Competition> {
  const [row] = await db.insert(competitions).values(values).returning();
  if (!row) throw new Error('competition insert returned no row');
  return row;
}

export async function findCompetitionById(db: Db, id: string): Promise<Competition | undefined> {
  const [row] = await db
    .select()
    .from(competitions)
    .where(and(eq(competitions.id, id), live));
  return row;
}

export async function findCompetitionBySlug(
  db: Db,
  slug: string,
): Promise<Competition | undefined> {
  const [row] = await db
    .select()
    .from(competitions)
    .where(and(eq(competitions.slug, slug), live));
  return row;
}

/** Locks the row for a change that depends on its state (entering, results). */
export async function lockCompetition(db: Db, id: string): Promise<Competition | undefined> {
  const [row] = await db
    .select()
    .from(competitions)
    .where(and(eq(competitions.id, id), live))
    .for('update');
  return row;
}

/**
 * Changes a competition only if nobody saved it since `expected` (millisecond precision,
 * as the version travels). Undefined when it moved on or is gone.
 */
export async function updateCompetitionIfUnchanged(
  db: Db,
  id: string,
  expected: Date,
  values: Partial<NewCompetition>,
): Promise<Competition | undefined> {
  const [row] = await db
    .update(competitions)
    .set(values)
    .where(
      and(
        eq(competitions.id, id),
        live,
        sql`date_trunc('milliseconds', ${competitions.updatedAt}) = ${expected.toISOString()}::timestamptz`,
      ),
    )
    .returning();
  return row;
}

export async function updateCompetitionById(
  db: Db,
  id: string,
  values: Partial<NewCompetition>,
): Promise<Competition | undefined> {
  const [row] = await db
    .update(competitions)
    .set(values)
    .where(and(eq(competitions.id, id), live))
    .returning();
  return row;
}

/** A competition with the club it belongs to, for lists. */
export interface CompetitionWithClub {
  competition: Competition;
  club: Club;
}

/** In the directory: the club is active, public and not deleted. */
const clubListed = and(
  eq(clubs.status, 'active'),
  eq(clubs.visibility, 'public'),
  isNull(clubs.deletedAt),
);

/** Out for readers: published (any phase after it), not cancelled. */
const outForReaders = inArray(competitions.status, ['published', 'judging', 'results_published']);

function stateFilter(state: CompetitionListState, now: Date): { where: SQL; order: SQL[] } {
  const open = and(
    eq(competitions.status, 'published'),
    lte(competitions.startsAt, now),
    gt(competitions.submissionDeadline, now),
  ) as SQL;
  switch (state) {
    case 'open':
      return { where: open, order: [asc(competitions.submissionDeadline), asc(competitions.id)] };
    case 'upcoming':
      return {
        where: and(eq(competitions.status, 'published'), gt(competitions.startsAt, now)) as SQL,
        order: [asc(competitions.startsAt), asc(competitions.id)],
      };
    case 'past':
      return {
        where: or(
          inArray(competitions.status, ['judging', 'results_published']),
          and(eq(competitions.status, 'published'), lte(competitions.submissionDeadline, now)),
        ) as SQL,
        order: [desc(competitions.submissionDeadline), desc(competitions.id)],
      };
  }
}

/** GET /competitions: listed clubs' competitions in one state, and how many there are. */
export async function listListedCompetitions(
  db: Db,
  state: CompetitionListState,
  now: Date,
  offset: number,
  limit: number,
): Promise<{ rows: CompetitionWithClub[]; total: number }> {
  const { where, order } = stateFilter(state, now);
  const condition = and(live, outForReaders, clubListed, where);
  const rows = await db
    .select({ competition: competitions, club: clubs })
    .from(competitions)
    .innerJoin(clubs, eq(clubs.id, competitions.clubId))
    .where(condition)
    .orderBy(...order)
    .offset(offset)
    .limit(limit);
  const [counted] = await db
    .select({ total: count() })
    .from(competitions)
    .innerJoin(clubs, eq(clubs.id, competitions.clubId))
    .where(condition);
  return { rows, total: counted?.total ?? 0 };
}

/** A club's tab: its competitions out for readers, latest start first. */
export async function listClubCompetitionsPage(
  db: Db,
  club: Club,
  offset: number,
  limit: number,
): Promise<{ rows: CompetitionWithClub[]; total: number }> {
  const condition = and(live, outForReaders, eq(competitions.clubId, club.id));
  const rows = await db
    .select()
    .from(competitions)
    .where(condition)
    .orderBy(desc(competitions.startsAt), desc(competitions.id))
    .offset(offset)
    .limit(limit);
  const [counted] = await db.select({ total: count() }).from(competitions).where(condition);
  return {
    rows: rows.map((competition) => ({ competition, club })),
    total: counted?.total ?? 0,
  };
}

/** The club's management: every competition, drafts and cancelled ones too. */
export async function listClubCompetitionsForManaging(
  db: Db,
  clubId: string,
): Promise<Competition[]> {
  return db
    .select()
    .from(competitions)
    .where(and(live, eq(competitions.clubId, clubId)))
    .orderBy(desc(competitions.createdAt))
    .limit(100);
}

/** `competitions.sweep-deadlines`: published competitions whose deadline has passed go to judging. */
export async function closeDueCompetitions(db: Db, now: Date): Promise<Competition[]> {
  return db
    .update(competitions)
    .set({ status: 'judging', updatedAt: now })
    .where(
      and(live, eq(competitions.status, 'published'), lte(competitions.submissionDeadline, now)),
    )
    .returning();
}

/**
 * Open competitions whose deadline is within a day and not yet reminded of: marked in the
 * same statement, so each reminder goes out once however often the sweep runs.
 */
export async function markDueReminders(db: Db, now: Date): Promise<Competition[]> {
  return db
    .update(competitions)
    .set({ reminderSentAt: now })
    .where(
      and(
        live,
        eq(competitions.status, 'published'),
        isNull(competitions.reminderSentAt),
        lte(competitions.startsAt, now),
        gt(competitions.submissionDeadline, now),
        lte(competitions.submissionDeadline, new Date(now.getTime() + REMINDER_BEFORE_MS)),
      ),
    )
    .returning();
}

/** How long before the deadline entrants are reminded (ARCHITECTURE.md §8.6). */
export const REMINDER_BEFORE_MS = 24 * 60 * 60 * 1000;

// ── People ─────────────────────────────────────────────────────────────────────────────

export interface Person {
  userId: string;
  username: string;
  firstName: string;
  lastName: string;
}

/** Profiles of these users, in the given order; missing ones are left out. */
export async function findPeople(db: Db, userIds: string[]): Promise<Person[]> {
  if (userIds.length === 0) return [];
  const rows = await db
    .select({
      userId: profiles.userId,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
    })
    .from(profiles)
    .where(inArray(profiles.userId, userIds));
  const byId = new Map(rows.map((row) => [row.userId, row]));
  return userIds.flatMap((id) => byId.get(id) ?? []);
}

// ── Entries ────────────────────────────────────────────────────────────────────────────

/** Entries that count: submitted (not withdrawn, not disqualified). */
const counts = eq(competitionEntries.status, 'submitted');

export async function countEntries(db: Db, competitionId: string): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(competitionEntries)
    .where(and(eq(competitionEntries.competitionId, competitionId), counts));
  return row?.total ?? 0;
}

export async function countUserEntries(
  db: Db,
  competitionId: string,
  userId: string,
): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(competitionEntries)
    .where(
      and(
        eq(competitionEntries.competitionId, competitionId),
        eq(competitionEntries.userId, userId),
        ne(competitionEntries.status, 'withdrawn'),
      ),
    );
  return row?.total ?? 0;
}

export async function findEntry(
  db: Db,
  competitionId: string,
  entryId: string,
): Promise<Entry | undefined> {
  const [row] = await db
    .select()
    .from(competitionEntries)
    .where(
      and(eq(competitionEntries.competitionId, competitionId), eq(competitionEntries.id, entryId)),
    );
  return row;
}

export async function findEntryByArtwork(
  db: Db,
  competitionId: string,
  artworkId: string,
): Promise<Entry | undefined> {
  const [row] = await db
    .select()
    .from(competitionEntries)
    .where(
      and(
        eq(competitionEntries.competitionId, competitionId),
        eq(competitionEntries.artworkId, artworkId),
      ),
    );
  return row;
}

export async function insertEntry(db: Db, values: NewEntry): Promise<Entry> {
  const [row] = await db.insert(competitionEntries).values(values).returning();
  if (!row) throw new Error('entry insert returned no row');
  return row;
}

export async function updateEntry(
  db: Db,
  entryId: string,
  values: Partial<NewEntry>,
): Promise<Entry | undefined> {
  const [row] = await db
    .update(competitionEntries)
    .set(values)
    .where(eq(competitionEntries.id, entryId))
    .returning();
  return row;
}

/** Clears every placing of the competition, before the final ones are written. */
export async function clearPlacings(db: Db, competitionId: string, now: Date): Promise<void> {
  await db
    .update(competitionEntries)
    .set({ rank: null, award: null, updatedAt: now })
    .where(
      and(
        eq(competitionEntries.competitionId, competitionId),
        or(isNotNull(competitionEntries.rank), isNotNull(competitionEntries.award)),
      ),
    );
}

/** An entry with its work and artist, for showing it. */
export interface EntryRow {
  entry: Entry;
  artwork: Artwork;
  username: string;
  firstName: string;
  lastName: string;
}

/**
 * A work shows in a competition while others may see it: ready, not private, not
 * deleted, its artist active with a published portfolio. Hidden works drop out of every
 * list (the jury's too); their entries stay.
 */
const shownEntry = and(
  eq(artworks.status, 'ready'),
  ne(artworks.visibility, 'private'),
  isNull(artworks.deletedAt),
  eq(user.status, 'active'),
  eq(portfolios.status, 'published'),
);

function entryRows(db: Db) {
  return db
    .select({
      entry: competitionEntries,
      artwork: artworks,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
    })
    .from(competitionEntries)
    .innerJoin(artworks, eq(artworks.id, competitionEntries.artworkId))
    .innerJoin(user, eq(user.id, competitionEntries.userId))
    .innerJoin(profiles, eq(profiles.userId, competitionEntries.userId))
    .innerJoin(portfolios, eq(portfolios.userId, competitionEntries.userId))
    .$dynamic();
}

/**
 * A page of the shown entries, oldest first (the order they came in). The jury also gets
 * the disqualified ones.
 */
export async function listEntries(
  db: Db,
  competitionId: string,
  options: { withDisqualified: boolean; offset: number; limit: number },
): Promise<{ rows: EntryRow[]; total: number }> {
  const statuses = options.withDisqualified ? ['submitted', 'disqualified'] : ['submitted'];
  const condition = and(
    eq(competitionEntries.competitionId, competitionId),
    inArray(competitionEntries.status, statuses as ('submitted' | 'disqualified')[]),
    shownEntry,
  );
  const rows = await entryRows(db)
    .where(condition)
    .orderBy(asc(competitionEntries.submittedAt), asc(competitionEntries.id))
    .offset(options.offset)
    .limit(options.limit);
  const [counted] = await db
    .select({ total: count() })
    .from(competitionEntries)
    .innerJoin(artworks, eq(artworks.id, competitionEntries.artworkId))
    .innerJoin(user, eq(user.id, competitionEntries.userId))
    .innerJoin(portfolios, eq(portfolios.userId, competitionEntries.userId))
    .where(condition);
  return { rows, total: counted?.total ?? 0 };
}

/** One entry with its work, whatever its work's state (the jury's view of what it marked). */
export async function findEntryRow(db: Db, entryId: string): Promise<EntryRow | undefined> {
  const [row] = await entryRows(db).where(eq(competitionEntries.id, entryId));
  return row;
}

/** The placed entries, best first. */
export async function listWinners(db: Db, competitionId: string): Promise<EntryRow[]> {
  return entryRows(db)
    .where(
      and(
        eq(competitionEntries.competitionId, competitionId),
        counts,
        isNotNull(competitionEntries.rank),
        shownEntry,
      ),
    )
    .orderBy(asc(competitionEntries.rank), asc(competitionEntries.submittedAt));
}

/** The person's own entries (withdrawn ones left out), whatever their work's state. */
export async function listUserEntries(
  db: Db,
  competitionId: string,
  userId: string,
): Promise<EntryRow[]> {
  return entryRows(db)
    .where(
      and(
        eq(competitionEntries.competitionId, competitionId),
        eq(competitionEntries.userId, userId),
        ne(competitionEntries.status, 'withdrawn'),
        isNull(artworks.deletedAt),
      ),
    )
    .orderBy(asc(competitionEntries.submittedAt));
}

/** The entries to place, by id, still counting. */
export async function findCountingEntries(
  db: Db,
  competitionId: string,
  entryIds: string[],
): Promise<Entry[]> {
  if (entryIds.length === 0) return [];
  return db
    .select()
    .from(competitionEntries)
    .where(
      and(
        eq(competitionEntries.competitionId, competitionId),
        inArray(competitionEntries.id, entryIds),
        counts,
      ),
    );
}

/**
 * The person's works that may be entered: finished, shown (not private), not deleted,
 * in an allowed technique; newest first, and whether each is entered already.
 */
export async function listCandidates(
  db: Db,
  competitionId: string,
  ownerId: string,
  allowedMedia: Medium[] | null,
): Promise<{ artwork: Artwork; entered: boolean }[]> {
  return db
    .select({
      artwork: artworks,
      entered: sql<boolean>`coalesce(${competitionEntries.status} = 'submitted', false)`,
    })
    .from(artworks)
    .leftJoin(
      competitionEntries,
      and(
        eq(competitionEntries.artworkId, artworks.id),
        eq(competitionEntries.competitionId, competitionId),
      ),
    )
    .where(
      and(
        eq(artworks.ownerId, ownerId),
        eq(artworks.status, 'ready'),
        ne(artworks.visibility, 'private'),
        isNull(artworks.deletedAt),
        allowedMedia ? inArray(artworks.medium, allowedMedia) : undefined,
      ),
    )
    .orderBy(desc(artworks.createdAt), desc(artworks.id))
    .limit(200);
}

/** The work is entered in a competition still taking or judging entries. */
export async function isInRunningCompetition(db: Db, artworkId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: competitionEntries.id })
    .from(competitionEntries)
    .innerJoin(competitions, eq(competitions.id, competitionEntries.competitionId))
    .where(
      and(
        eq(competitionEntries.artworkId, artworkId),
        eq(competitionEntries.status, 'submitted'),
        inArray(competitions.status, ['published', 'judging']),
        live,
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** The work's placings in competitions whose results are out, best first. */
export async function listAwardsOfArtwork(db: Db, artworkId: string) {
  return db
    .select({
      competitionSlug: competitions.slug,
      competitionTitle: competitions.title,
      award: competitionEntries.award,
      rank: competitionEntries.rank,
    })
    .from(competitionEntries)
    .innerJoin(competitions, eq(competitions.id, competitionEntries.competitionId))
    .innerJoin(clubs, eq(clubs.id, competitions.clubId))
    .where(
      and(
        eq(competitionEntries.artworkId, artworkId),
        counts,
        isNotNull(competitionEntries.rank),
        isNotNull(competitionEntries.award),
        eq(competitions.status, 'results_published'),
        live,
        isNull(clubs.deletedAt),
      ),
    )
    .orderBy(asc(competitionEntries.rank), desc(competitions.submissionDeadline));
}

// ── Its posts ──────────────────────────────────────────────────────────────────────────

/** The live `competition` and `results` posts of these competitions. */
export async function findCompetitionPosts(db: Db, competitionIds: string[]) {
  if (competitionIds.length === 0) return [];
  return db
    .select({
      id: posts.id,
      competitionId: posts.competitionId,
      type: posts.type,
      slug: posts.slug,
      status: posts.status,
    })
    .from(posts)
    .where(
      and(
        inArray(posts.competitionId, competitionIds),
        inArray(posts.type, ['competition', 'results']),
        isNull(posts.deletedAt),
      ),
    );
}
