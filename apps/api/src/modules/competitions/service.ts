import {
  COMPETITION_ENTRIES_PAGE_SIZE,
  COMPETITION_SPAN_MAX_DAYS,
  COMPETITIONS_PAGE_SIZE,
  competitionPhase,
  postContentSchema,
  slugWithId,
  splitParagraphs,
  type ClubCompetitionsQuery,
  type CompetitionCandidates,
  type CompetitionDetail,
  type CompetitionEntriesPage,
  type CompetitionEntriesQuery,
  type CompetitionEntry,
  type CompetitionPhase,
  type CompetitionsPage,
  type CompetitionsQuery,
  type CompetitionSummary,
  type CreateCompetitionInput,
  type EnterCompetitionInput,
  type JudgeEntryInput,
  type ManagedCompetition,
  type ManagedCompetitions,
  type PublishResultsInput,
  type UpdateCompetitionInput,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import { AppError } from '../../lib/errors';
import type { Logger } from '../../lib/logger';
import { assertCan, can, type ClubResource, type CompetitionResource } from '../../lib/permissions';
import { uniqueViolation } from '../../lib/pg-errors';
import { renderPostHtml } from '../../lib/post-html';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import type { Storage } from '../../lib/storage';
import { findArtworkById } from '../artworks/repository';
import { toSummaries } from '../artworks/service';
import { findClubById, findMembership, type Club } from '../clubs/repository';
import { clubFor, listed, visibleClub } from '../clubs/service';
import { notifyDeadlineSoon, notifyPostPublished, notifyResults } from '../notifications/notify';
import { insertPost, updatePostById } from '../posts/repository';
import { findProfileByUserId } from '../profiles/repository';
import { announcementContent, excerptOf, resultsContent } from './post-content';
import {
  clearPlacings,
  closeDueCompetitions,
  countEntries,
  countUserEntries,
  findCompetitionById,
  findCompetitionBySlug,
  findCompetitionPosts,
  findCountingEntries,
  findEntry,
  findEntryByArtwork,
  findEntryRow,
  findPeople,
  insertCompetition,
  insertEntry,
  listCandidates,
  listClubCompetitionsForManaging,
  listClubCompetitionsPage,
  listEntries,
  listListedCompetitions,
  listUserEntries,
  listWinners,
  lockCompetition,
  markDueReminders,
  updateCompetitionById,
  updateCompetitionIfUnchanged,
  updateEntry,
  type Competition,
  type EntryRow,
  type NewCompetition,
} from './repository';

/**
 * Competitions (ROADMAP 6.7, ARCHITECTURE.md §5.7, §8.6). The club's admins and owner run
 * them (`club.competition.manage`): draft, publish (which puts out a `competition` post),
 * judge and publish results (a `results` post and badges on the winning works). People
 * enter with their own works (`competition.enter`). Whoever sees the club sees its
 * published competitions; drafts stay with those who run it. "Open" comes from the dates.
 */

const SLUG_ATTEMPTS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

// ── Finding a competition ──────────────────────────────────────────────────────────────

interface Found {
  competition: Competition;
  club: Club;
  resource: ClubResource;
  /** The actor runs the competition. */
  manages: boolean;
}

/** The competition and its club, as this actor sees them; 404 for what they may not see. */
async function competitionFor(
  db: Db,
  actor: Actor | null,
  competition: Competition | undefined,
): Promise<Found> {
  const clubRow = competition ? await findClubById(db, competition.clubId) : undefined;
  if (!competition || !clubRow) throw new AppError('NOT_FOUND', 'Competition not found');
  let found: Awaited<ReturnType<typeof visibleClub>>;
  try {
    found = await visibleClub(db, actor, clubRow.slug);
  } catch {
    throw new AppError('NOT_FOUND', 'Competition not found');
  }
  const manages = actor !== null && can(actor, 'club.competition.manage', found.resource);
  if (competition.status === 'draft' && !manages) {
    throw new AppError('NOT_FOUND', 'Competition not found');
  }
  return { competition, club: found.club, resource: found.resource, manages };
}

/** For the club's admins and owner: the competition, after checking they run it. */
export async function managed(db: Db, actor: Actor | null, id: string) {
  const found = await competitionFor(db, actor, await findCompetitionById(db, id));
  assertCan(actor, 'club.competition.manage', found.resource);
  return { ...found, actor };
}

function enterResource(found: Found, actor: Actor | null): CompetitionResource {
  const { type: _type, target: _target, ...club } = found.resource;
  return {
    type: 'competition',
    club,
    eligibility: found.competition.eligibility,
    adminsCanEnter: found.competition.adminsCanEnter,
    viewerIsJudge: actor !== null && found.competition.judges.includes(actor.userId),
  };
}

export const phaseOf = (competition: Competition, now: Date) => competitionPhase(competition, now);

// ── Shapes ─────────────────────────────────────────────────────────────────────────────

function toSummary(competition: Competition, club: Club, now: Date): CompetitionSummary {
  return {
    id: competition.id,
    slug: competition.slug,
    title: competition.title,
    coverUrl: publicAssetUrl(competition.coverKey),
    club: { slug: club.slug, name: club.name, logoUrl: publicAssetUrl(club.logoKey) },
    phase: phaseOf(competition, now),
    startsAt: competition.startsAt?.toISOString() ?? null,
    submissionDeadline: competition.submissionDeadline?.toISOString() ?? null,
    resultsAt: competition.resultsAt?.toISOString() ?? null,
  };
}

async function postSlugs(db: Db, competitionIds: string[]) {
  const rows = await findCompetitionPosts(db, competitionIds);
  const slugOf = (id: string, type: 'competition' | 'results') =>
    rows.find((row) => row.competitionId === id && row.type === type && row.status === 'published')
      ?.slug ?? null;
  return (id: string) => ({
    postSlug: slugOf(id, 'competition'),
    resultsPostSlug: slugOf(id, 'results'),
  });
}

async function toEntries(
  db: Db,
  storage: Storage,
  rows: EntryRow[],
  showShortlist: boolean,
): Promise<CompetitionEntry[]> {
  const summaries = await toSummaries(
    db,
    storage,
    rows.map((row) => ({
      artwork: row.artwork,
      artist: { username: row.username, firstName: row.firstName, lastName: row.lastName },
    })),
  );
  const byArtwork = new Map(summaries.map((summary) => [summary.id, summary]));
  return rows.flatMap(({ entry }) => {
    const artwork = byArtwork.get(entry.artworkId);
    if (!artwork) return [];
    return [
      {
        id: entry.id,
        artwork,
        statement: entry.statement,
        status: entry.status,
        rank: entry.rank,
        award: entry.award,
        shortlisted: showShortlist && entry.shortlistedAt !== null,
        submittedAt: entry.submittedAt.toISOString(),
      },
    ];
  });
}

export async function toManaged(
  db: Db,
  competition: Competition,
  club: Club,
  now: Date,
): Promise<ManagedCompetition> {
  const slugs = (await postSlugs(db, [competition.id]))(competition.id);
  return {
    ...toSummary(competition, club, now),
    status: competition.status,
    description: competition.description.join('\n\n'),
    rules: competition.rules,
    prizes: competition.prizes,
    eligibility: competition.eligibility,
    allowedMedia: competition.allowedMedia,
    maxEntriesPerUser: competition.maxEntriesPerUser,
    entriesVisibility: competition.entriesVisibility,
    adminsCanEnter: competition.adminsCanEnter,
    judges: await findPeople(db, competition.judges),
    entryCount: await countEntries(db, competition.id),
    ...slugs,
    updatedAt: competition.updatedAt.toISOString(),
  };
}

/** Whether this viewer may see the entries now. */
function entriesVisible(found: Found, now: Date): boolean {
  if (found.manages) return true;
  const phase = phaseOf(found.competition, now);
  switch (found.competition.entriesVisibility) {
    case 'always':
      return phase !== 'upcoming';
    case 'after_deadline':
      return phase === 'judging' || phase === 'results';
    case 'admins_only':
      return false;
  }
}

export function notifyCompetition(revalidator: Revalidator, club: Club) {
  revalidator.notify({ type: 'competition', clubSlug: club.slug, listed: listed(club) });
}

// ── Reading ────────────────────────────────────────────────────────────────────────────

/** GET /competitions: listed clubs' competitions, open by default. */
export async function listCompetitions(
  db: Db,
  query: CompetitionsQuery,
  now = new Date(),
): Promise<CompetitionsPage> {
  const { rows, total } = await listListedCompetitions(
    db,
    query.state,
    now,
    (query.page - 1) * COMPETITIONS_PAGE_SIZE,
    COMPETITIONS_PAGE_SIZE,
  );
  return {
    items: rows.map((row) => toSummary(row.competition, row.club, now)),
    page: query.page,
    pageCount: Math.ceil(total / COMPETITIONS_PAGE_SIZE),
  };
}

/** The home page: open competitions of listed clubs, the nearest deadline first. */
export async function listOpenCompetitions(
  db: Db,
  limit: number,
  now = new Date(),
): Promise<CompetitionSummary[]> {
  const { rows } = await listListedCompetitions(db, 'open', now, 0, limit);
  return rows.map((row) => toSummary(row.competition, row.club, now));
}

/** GET /clubs/:slug/competitions: the club's tab. */
export async function listClubCompetitions(
  db: Db,
  actor: Actor | null,
  slug: string,
  query: ClubCompetitionsQuery,
  now = new Date(),
): Promise<CompetitionsPage> {
  const { club } = await visibleClub(db, actor, slug);
  const { rows, total } = await listClubCompetitionsPage(
    db,
    club,
    (query.page - 1) * COMPETITIONS_PAGE_SIZE,
    COMPETITIONS_PAGE_SIZE,
  );
  return {
    items: rows.map((row) => toSummary(row.competition, row.club, now)),
    page: query.page,
    pageCount: Math.ceil(total / COMPETITIONS_PAGE_SIZE),
  };
}

/** Why the viewer may not enter, while the competition is open. */
async function entryBlock(
  db: Db,
  found: Found,
  actor: Actor | null,
): Promise<CompetitionDetail['viewer']['blockedBy']> {
  if (!actor) return 'sign_in';
  const resource = enterResource(found, actor);
  if (!can(actor, 'competition.enter', resource)) {
    if (resource.viewerIsJudge) return 'judge';
    const role = resource.club.viewerRole;
    if (role === 'owner' || role === 'admin') return 'admin';
    return 'not_eligible';
  }
  const mine = await countUserEntries(db, found.competition.id, actor.userId);
  return mine >= found.competition.maxEntriesPerUser ? 'limit' : null;
}

/** GET /competitions/:slug */
export async function getCompetition(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  slug: string,
  now = new Date(),
): Promise<CompetitionDetail> {
  const found = await competitionFor(db, actor, await findCompetitionBySlug(db, slug));
  const { competition, club } = found;
  const phase = phaseOf(competition, now);
  const blockedBy = phase === 'open' ? await entryBlock(db, found, actor) : null;
  const own = actor ? await listUserEntries(db, competition.id, actor.userId) : [];
  const winners = phase === 'results' ? await listWinners(db, competition.id) : [];
  const slugs = (await postSlugs(db, [competition.id]))(competition.id);
  return {
    ...toSummary(competition, club, now),
    status: competition.status,
    description: competition.description,
    rules: competition.rules,
    prizes: competition.prizes,
    eligibility: competition.eligibility,
    allowedMedia: competition.allowedMedia,
    maxEntriesPerUser: competition.maxEntriesPerUser,
    entriesVisibility: competition.entriesVisibility,
    adminsCanEnter: competition.adminsCanEnter,
    judges: await findPeople(db, competition.judges),
    entryCount: await countEntries(db, competition.id),
    ...slugs,
    entriesVisible: entriesVisible(found, now),
    winners: await toEntries(db, storage, winners, false),
    viewer: {
      canEnter: phase === 'open' && blockedBy === null,
      blockedBy,
      manages: found.manages,
      entries: await toEntries(db, storage, own, false),
    },
  };
}

/** GET /competitions/:id/entries: as `entriesVisibility` allows; the jury sees all. */
export async function listCompetitionEntries(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  id: string,
  query: CompetitionEntriesQuery,
  now = new Date(),
): Promise<CompetitionEntriesPage> {
  const found = await competitionFor(db, actor, await findCompetitionById(db, id));
  if (!entriesVisible(found, now)) {
    throw new AppError('FORBIDDEN', 'The entries are not shown yet');
  }
  const { rows, total } = await listEntries(db, found.competition.id, {
    withDisqualified: found.manages,
    offset: (query.page - 1) * COMPETITION_ENTRIES_PAGE_SIZE,
    limit: COMPETITION_ENTRIES_PAGE_SIZE,
  });
  return {
    items: await toEntries(db, storage, rows, found.manages),
    page: query.page,
    pageCount: Math.ceil(total / COMPETITION_ENTRIES_PAGE_SIZE),
  };
}

/** GET /competitions/:id/candidates: the viewer's works that may be entered. */
export async function listCompetitionCandidates(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  id: string,
): Promise<CompetitionCandidates> {
  const found = await competitionFor(db, actor, await findCompetitionById(db, id));
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  const profile = await findProfileByUserId(db, actor.userId);
  if (!profile) return { items: [] };
  const rows = await listCandidates(
    db,
    found.competition.id,
    actor.userId,
    found.competition.allowedMedia,
  );
  const artist = {
    username: profile.username,
    firstName: profile.firstName,
    lastName: profile.lastName,
  };
  const summaries = await toSummaries(
    db,
    storage,
    rows.map((row) => ({ artwork: row.artwork, artist })),
  );
  const entered = new Map(rows.map((row) => [row.artwork.id, row.entered]));
  return {
    items: summaries.map((artwork) => ({ artwork, entered: entered.get(artwork.id) ?? false })),
  };
}

// ── Running one ────────────────────────────────────────────────────────────────────────

/** POST /clubs/:slug/competitions: a draft with its title. */
export async function createCompetition(
  db: Db,
  actor: Actor | null,
  slug: string,
  input: CreateCompetitionInput,
  now = new Date(),
): Promise<ManagedCompetition> {
  const { club, actor: admin } = await clubFor(db, actor, slug, 'club.competition.manage');
  for (let attempt = 1; ; attempt += 1) {
    try {
      const competition = await insertCompetition(db, {
        clubId: club.id,
        title: input.title,
        slug: slugWithId(input.title),
        createdBy: admin.userId,
        createdAt: now,
        updatedAt: now,
      });
      return await toManaged(db, competition, club, now);
    } catch (error) {
      if (uniqueViolation(error) === 'competitions_slug_unique' && attempt < SLUG_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }
}

/** GET /clubs/:slug/competitions/manage */
export async function listManagedCompetitions(
  db: Db,
  actor: Actor | null,
  slug: string,
  now = new Date(),
): Promise<ManagedCompetitions> {
  const { club } = await clubFor(db, actor, slug, 'club.competition.manage');
  const rows = await listClubCompetitionsForManaging(db, club.id);
  return { items: await Promise.all(rows.map((row) => toManaged(db, row, club, now))) };
}

/** GET /competitions/:id/manage */
export async function getManagedCompetition(
  db: Db,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<ManagedCompetition> {
  const { competition, club } = await managed(db, actor, id);
  return toManaged(db, competition, club, now);
}

/** Order and span of the dates, as far as they are set. */
function assertDates(
  values: Pick<Competition, 'startsAt' | 'submissionDeadline' | 'resultsAt'>,
): void {
  const { startsAt, submissionDeadline, resultsAt } = values;
  const span = COMPETITION_SPAN_MAX_DAYS * DAY_MS;
  if (startsAt && submissionDeadline) {
    if (submissionDeadline <= startsAt) {
      throw new AppError('COMPETITION_DATES_INVALID', 'The deadline comes after the start');
    }
    if (submissionDeadline.getTime() - startsAt.getTime() > span) {
      throw new AppError('COMPETITION_DATES_INVALID', 'Entries stay open at most a year');
    }
  }
  if (resultsAt && submissionDeadline) {
    if (resultsAt < submissionDeadline) {
      throw new AppError('COMPETITION_DATES_INVALID', 'Results come after the deadline');
    }
    if (resultsAt.getTime() - submissionDeadline.getTime() > span) {
      throw new AppError('COMPETITION_DATES_INVALID', 'Results come within a year');
    }
  }
}

/** The judges are the club's active admins and owner. */
async function assertJudges(db: Db, clubId: string, judges: string[]): Promise<void> {
  for (const userId of judges) {
    const membership = await findMembership(db, clubId, userId);
    if (
      membership?.status !== 'active' ||
      (membership.role !== 'owner' && membership.role !== 'admin')
    ) {
      throw new AppError('VALIDATION_ERROR', 'Judges are chosen from the club’s admins', {
        userId,
      });
    }
  }
}

const sameList = (a: readonly string[] | null, b: readonly string[] | null) =>
  a === b || (a !== null && b !== null && a.length === b.length && a.every((v, i) => v === b[i]));

const date = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null ? null : new Date(value);

/**
 * What may still change in this phase. Drafts: everything. Published: the text and
 * cover, the results date, who sees the entries, and the deadline later; the start only
 * before it comes; the entry conditions and judges never. Judging: the text, cover and
 * results date. Finished or cancelled: nothing.
 */
function assertChangeable(
  competition: Competition,
  values: Partial<NewCompetition>,
  phase: CompetitionPhase,
  now: Date,
): void {
  if (phase === 'draft') return;
  const locked = (field: string): never => {
    throw new AppError('COMPETITION_LOCKED', `${field} cannot change now`, { field });
  };
  if (phase === 'results' || phase === 'cancelled') {
    if (Object.keys(values).some((key) => key !== 'updatedAt')) locked('Nothing');
    return;
  }
  const differs = <K extends keyof Competition>(key: K) =>
    values[key] !== undefined && !Object.is(values[key], competition[key]);
  if (differs('eligibility')) locked('eligibility');
  if (differs('maxEntriesPerUser')) locked('maxEntriesPerUser');
  if (differs('adminsCanEnter')) locked('adminsCanEnter');
  if (
    values.allowedMedia !== undefined &&
    !sameList(values.allowedMedia, competition.allowedMedia)
  ) {
    locked('allowedMedia');
  }
  if (values.judges !== undefined && !sameList(values.judges, competition.judges)) {
    locked('judges');
  }
  const sameTime = (a: Date | null | undefined, b: Date | null) =>
    a === undefined || (a?.getTime() ?? null) === (b?.getTime() ?? null);
  if (!sameTime(values.startsAt, competition.startsAt)) {
    if (phase !== 'upcoming' || !values.startsAt) locked('startsAt');
  }
  if (!sameTime(values.submissionDeadline, competition.submissionDeadline)) {
    const next = values.submissionDeadline;
    const current = competition.submissionDeadline;
    if (phase === 'judging' || !next || !current || next < current || next <= now) {
      locked('submissionDeadline');
    }
  }
  if (phase === 'judging') {
    if (differs('entriesVisibility')) locked('entriesVisibility');
    if (values.title !== undefined && values.title !== competition.title) locked('title');
    if (values.rules !== undefined && !sameList(values.rules, competition.rules)) locked('rules');
  }
}

/** The announcement post follows the competition's title, text and cover. */
export async function syncAnnouncement(db: Db, competition: Competition, now: Date): Promise<void> {
  const rows = await findCompetitionPosts(db, [competition.id]);
  const post = rows.find((row) => row.type === 'competition');
  if (!post) return;
  const content = postContentSchema.parse(
    announcementContent(competition.description, competition.rules),
  );
  await updatePostById(db, post.id, {
    title: competition.title,
    excerpt: excerptOf(competition.description),
    coverKey: competition.coverKey,
    content,
    contentHtml: renderPostHtml(content, { imageAllowed: () => false }),
    updatedAt: now,
  });
}

function conflict(): never {
  throw new AppError('CONFLICT', 'Someone else saved this competition meanwhile; load it again');
}

/** PATCH /competitions/:id: a step of the wizard, or a change after publishing. */
export async function updateCompetition(
  db: Db,
  storage: Storage,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  input: UpdateCompetitionInput,
  now = new Date(),
): Promise<ManagedCompetition> {
  const { competition, club } = await managed(db, actor, id);
  const phase = phaseOf(competition, now);

  const values: Partial<NewCompetition> = {};
  if (input.title !== undefined) values.title = input.title;
  if (input.description !== undefined) values.description = splitParagraphs(input.description);
  if (input.rules !== undefined) values.rules = input.rules;
  if (input.prizes !== undefined) values.prizes = input.prizes || null;
  if (input.startsAt !== undefined) values.startsAt = date(input.startsAt);
  if (input.submissionDeadline !== undefined) {
    values.submissionDeadline = date(input.submissionDeadline);
  }
  if (input.resultsAt !== undefined) values.resultsAt = date(input.resultsAt);
  if (input.eligibility !== undefined) values.eligibility = input.eligibility;
  if (input.allowedMedia !== undefined) values.allowedMedia = input.allowedMedia;
  if (input.maxEntriesPerUser !== undefined) values.maxEntriesPerUser = input.maxEntriesPerUser;
  if (input.entriesVisibility !== undefined) values.entriesVisibility = input.entriesVisibility;
  if (input.adminsCanEnter !== undefined) values.adminsCanEnter = input.adminsCanEnter;
  if (input.judges !== undefined) values.judges = [...new Set(input.judges)];
  if (input.cover === null) values.coverKey = null;

  assertChangeable(competition, values, phase, now);
  assertDates({
    startsAt: values.startsAt === undefined ? competition.startsAt : values.startsAt,
    submissionDeadline:
      values.submissionDeadline === undefined
        ? competition.submissionDeadline
        : values.submissionDeadline,
    resultsAt: values.resultsAt === undefined ? competition.resultsAt : values.resultsAt,
  });
  if (values.judges && phase === 'draft') await assertJudges(db, club.id, values.judges);

  // The address follows the title until the competition goes out.
  const renames =
    phase === 'draft' && values.title !== undefined && values.title !== competition.title;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const updated = await updateCompetitionIfUnchanged(
        db,
        competition.id,
        new Date(input.expectedUpdatedAt),
        {
          ...values,
          ...(renames && values.title ? { slug: slugWithId(values.title) } : {}),
          updatedAt: now,
        },
      );
      if (!updated) conflict();
      if (competition.coverKey && updated.coverKey !== competition.coverKey) {
        await storage.delete('public', competition.coverKey);
      }
      if (phase !== 'draft') {
        await syncAnnouncement(db, updated, now);
        notifyCompetition(revalidator, club);
        revalidator.notify({ type: 'post', clubSlug: club.slug, inMagazine: listed(club) });
      }
      return await toManaged(db, updated, club, now);
    } catch (error) {
      if (uniqueViolation(error) === 'competitions_slug_unique' && attempt < SLUG_ATTEMPTS) {
        continue;
      }
      throw error;
    }
  }
}

/** DELETE /competitions/:id: only a draft goes; a published one is cancelled. */
export async function deleteCompetition(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<void> {
  const { competition } = await managed(db, actor, id);
  if (competition.status !== 'draft') {
    throw new AppError('COMPETITION_LOCKED', 'A published competition is cancelled, not deleted');
  }
  await updateCompetitionById(db, competition.id, { deletedAt: now, updatedAt: now });
  if (competition.coverKey) await storage.delete('public', competition.coverKey);
}

/** What entrants need before it goes out. */
function assertComplete(competition: Competition, now: Date): void {
  const missing: string[] = [];
  if (competition.title.trim() === '') missing.push('title');
  if (competition.description.length === 0) missing.push('description');
  if (!competition.startsAt) missing.push('startsAt');
  if (!competition.submissionDeadline) missing.push('submissionDeadline');
  if (missing.length > 0) {
    throw new AppError('COMPETITION_INCOMPLETE', 'The competition needs more before it goes out', {
      missing,
    });
  }
  if (competition.submissionDeadline && competition.submissionDeadline <= now) {
    throw new AppError('COMPETITION_DATES_INVALID', 'The deadline has to be ahead');
  }
  assertDates(competition);
}

/**
 * POST /competitions/:id/publish: out now, with a `competition` post for the magazine, in
 * one transaction. Publishing again changes nothing.
 */
export async function publishCompetition(
  db: Db,
  revalidator: Revalidator,
  logger: Logger,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<ManagedCompetition> {
  const { competition, club, actor: admin } = await managed(db, actor, id);
  if (competition.status !== 'draft') return toManaged(db, competition, club, now);
  assertComplete(competition, now);
  await assertJudges(db, club.id, competition.judges);

  const published = await db.transaction(async (tx) => {
    const locked = await lockCompetition(tx, competition.id);
    if (locked?.status !== 'draft') return locked && { competition: locked, post: null };
    const updated = await updateCompetitionById(tx, competition.id, {
      status: 'published',
      publishedAt: now,
      updatedAt: now,
    });
    if (!updated) return undefined;
    const content = postContentSchema.parse(
      announcementContent(updated.description, updated.rules),
    );
    const post = await insertPost(tx, {
      clubId: club.id,
      authorId: admin.userId,
      type: 'competition',
      title: updated.title,
      slug: slugWithId(updated.title),
      excerpt: excerptOf(updated.description),
      coverKey: updated.coverKey,
      content,
      contentHtml: renderPostHtml(content, { imageAllowed: () => false }),
      visibility: 'public',
      status: 'published',
      publishedAt: now,
      competitionId: updated.id,
      createdAt: now,
      updatedAt: now,
    });
    return { competition: updated, post };
  });
  if (!published) throw new AppError('NOT_FOUND', 'Competition not found');
  notifyCompetition(revalidator, club);
  revalidator.notify({ type: 'post', clubSlug: club.slug, inMagazine: listed(club) });
  // The announcement reaches the members like any club post (only by this publish).
  if (published.post && club.status === 'active') {
    await notifyPostPublished(db, logger, club, published.post);
  }
  return toManaged(db, published.competition, club, now);
}

/**
 * POST /competitions/:id/cancel: stops a published competition before its results; its
 * posts leave the magazine. Entries stay as a record.
 */
export async function cancelCompetition(
  db: Db,
  revalidator: Revalidator,
  actor: Actor | null,
  id: string,
  now = new Date(),
): Promise<ManagedCompetition> {
  const { competition, club } = await managed(db, actor, id);
  if (competition.status === 'cancelled') return toManaged(db, competition, club, now);
  if (competition.status !== 'published' && competition.status !== 'judging') {
    throw new AppError('COMPETITION_LOCKED', 'Only a running competition is cancelled');
  }
  const cancelled = await updateCompetitionById(db, competition.id, {
    status: 'cancelled',
    updatedAt: now,
  });
  if (!cancelled) throw new AppError('NOT_FOUND', 'Competition not found');
  for (const post of await findCompetitionPosts(db, [competition.id])) {
    await updatePostById(db, post.id, { status: 'archived', updatedAt: now });
  }
  notifyCompetition(revalidator, club);
  revalidator.notify({ type: 'post', clubSlug: club.slug, inMagazine: listed(club) });
  return toManaged(db, cancelled, club, now);
}

// ── Entering ───────────────────────────────────────────────────────────────────────────

async function toOwnEntry(
  db: Db,
  storage: Storage,
  competitionId: string,
  userId: string,
  entryId: string,
): Promise<CompetitionEntry> {
  const rows = await listUserEntries(db, competitionId, userId);
  const [entry] = await toEntries(
    db,
    storage,
    rows.filter((row) => row.entry.id === entryId),
    false,
  );
  if (!entry) throw new AppError('NOT_FOUND', 'Entry not found');
  return entry;
}

/**
 * POST /competitions/:id/entries: one's own finished, shown work in an allowed technique,
 * while the competition is open and under the limit. The competition row is locked, so
 * two entries at once cannot both pass the limit. A withdrawn work may come back.
 */
export async function enterCompetition(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  id: string,
  input: EnterCompetitionInput,
  now = new Date(),
): Promise<CompetitionEntry> {
  const found = await competitionFor(db, actor, await findCompetitionById(db, id));
  assertCan(actor, 'competition.enter', enterResource(found, actor));
  const entrant = actor;

  const artwork = await findArtworkById(db, input.artworkId);
  const { allowedMedia } = found.competition;
  if (
    !artwork ||
    artwork.ownerId !== entrant.userId ||
    artwork.status !== 'ready' ||
    artwork.visibility === 'private' ||
    artwork.deletedAt !== null ||
    (allowedMedia !== null && !allowedMedia.includes(artwork.medium))
  ) {
    throw new AppError(
      'COMPETITION_ARTWORK_NOT_ELIGIBLE',
      'Only your own finished, shown work in an allowed technique',
    );
  }

  const entryId = await db.transaction(async (tx) => {
    const competition = await lockCompetition(tx, found.competition.id);
    if (!competition || phaseOf(competition, now) !== 'open') {
      throw new AppError('COMPETITION_CLOSED', 'The competition is not taking entries');
    }
    const existing = await findEntryByArtwork(tx, competition.id, artwork.id);
    if (existing && existing.status !== 'withdrawn') {
      throw new AppError('COMPETITION_ARTWORK_NOT_ELIGIBLE', 'This work is entered already');
    }
    if (
      (await countUserEntries(tx, competition.id, entrant.userId)) >= competition.maxEntriesPerUser
    ) {
      throw new AppError('COMPETITION_ENTRY_LIMIT', 'You have as many entries as allowed', {
        max: competition.maxEntriesPerUser,
      });
    }
    const statement = input.statement?.trim() || null;
    if (existing) {
      await updateEntry(tx, existing.id, {
        status: 'submitted',
        statement,
        submittedAt: now,
        shortlistedAt: null,
        rank: null,
        award: null,
        updatedAt: now,
      });
      return existing.id;
    }
    const entry = await insertEntry(tx, {
      competitionId: competition.id,
      artworkId: artwork.id,
      userId: entrant.userId,
      statement,
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    return entry.id;
  });
  return toOwnEntry(db, storage, found.competition.id, entrant.userId, entryId);
}

/** DELETE /competitions/:id/entries/:entryId: the entrant withdraws, until the deadline. */
export async function withdrawEntry(
  db: Db,
  actor: Actor | null,
  id: string,
  entryId: string,
  now = new Date(),
): Promise<void> {
  const found = await competitionFor(db, actor, await findCompetitionById(db, id));
  if (!actor) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  const entry = await findEntry(db, found.competition.id, entryId);
  if (!entry || entry.userId !== actor.userId || entry.status === 'withdrawn') {
    throw new AppError('NOT_FOUND', 'Entry not found');
  }
  if (phaseOf(found.competition, now) !== 'open') {
    throw new AppError('COMPETITION_CLOSED', 'Entries are withdrawn only while it is open');
  }
  if (entry.status === 'disqualified') {
    throw new AppError('COMPETITION_CLOSED', 'A disqualified entry stays as it is');
  }
  await updateEntry(db, entry.id, {
    status: 'withdrawn',
    shortlistedAt: null,
    rank: null,
    award: null,
    updatedAt: now,
  });
}

// ── Judging ────────────────────────────────────────────────────────────────────────────

/** PATCH /competitions/:id/entries/:entryId: shortlist, disqualify, rank and award. */
export async function judgeEntry(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  id: string,
  entryId: string,
  input: JudgeEntryInput,
  now = new Date(),
): Promise<CompetitionEntry> {
  const { competition } = await managed(db, actor, id);
  if (phaseOf(competition, now) !== 'judging') {
    throw new AppError('COMPETITION_NOT_JUDGING', 'Judging starts at the deadline');
  }
  const entry = await findEntry(db, competition.id, entryId);
  if (!entry || entry.status === 'withdrawn') throw new AppError('NOT_FOUND', 'Entry not found');

  const disqualified =
    input.disqualified === undefined ? entry.status === 'disqualified' : input.disqualified;
  const updated = await updateEntry(db, entry.id, {
    status: disqualified ? 'disqualified' : 'submitted',
    ...(input.shortlisted === undefined
      ? {}
      : { shortlistedAt: input.shortlisted ? (entry.shortlistedAt ?? now) : null }),
    rank: disqualified ? null : input.rank === undefined ? entry.rank : input.rank,
    award: disqualified ? null : input.award === undefined ? entry.award : input.award,
    updatedAt: now,
  });
  if (!updated) throw new AppError('NOT_FOUND', 'Entry not found');
  const row = await findEntryRow(db, entry.id);
  const [shown] = await toEntries(db, storage, row ? [row] : [], true);
  if (!shown) throw new AppError('NOT_FOUND', 'Entry not found');
  return shown;
}

/**
 * POST /competitions/:id/results: the placings become final, the competition ends with a
 * `results` post, and the winners' works carry the award on their pages. Entrants are told
 * (`competition.results`, ROADMAP 6.8).
 */
export async function publishResults(
  db: Db,
  revalidator: Revalidator,
  logger: Logger,
  actor: Actor | null,
  id: string,
  input: PublishResultsInput,
  now = new Date(),
): Promise<ManagedCompetition> {
  const { competition, club, actor: admin } = await managed(db, actor, id);
  if (phaseOf(competition, now) !== 'judging') {
    throw new AppError('COMPETITION_NOT_JUDGING', 'Results follow the deadline, once');
  }
  const ids = input.winners.map((winner) => winner.entryId);
  if (new Set(ids).size !== ids.length) {
    throw new AppError('VALIDATION_ERROR', 'An entry is placed once');
  }

  const result = await db.transaction(async (tx) => {
    const locked = await lockCompetition(tx, competition.id);
    if (!locked || phaseOf(locked, now) !== 'judging') {
      throw new AppError('COMPETITION_NOT_JUDGING', 'Results follow the deadline, once');
    }
    const entries = await findCountingEntries(tx, locked.id, ids);
    if (entries.length !== ids.length) {
      throw new AppError('VALIDATION_ERROR', 'Only entries in the competition are placed');
    }
    await clearPlacings(tx, locked.id, now);
    for (const winner of input.winners) {
      await updateEntry(tx, winner.entryId, {
        rank: winner.rank,
        award: winner.award,
        updatedAt: now,
      });
    }
    const updated = await updateCompetitionById(tx, locked.id, {
      status: 'results_published',
      resultsAt: now,
      updatedAt: now,
    });
    const winners = await listWinners(tx, locked.id);
    const content = postContentSchema.parse(
      resultsContent(
        winners.map((row) => ({
          award: row.entry.award ?? '',
          artistName: `${row.firstName} ${row.lastName}`.trim(),
          artworkTitle: row.artwork.title,
          artworkId: row.artwork.id,
        })),
      ),
    );
    await insertPost(tx, {
      clubId: club.id,
      authorId: admin.userId,
      type: 'results',
      title: locked.title,
      slug: slugWithId(locked.title),
      excerpt: excerptOf(locked.description),
      coverKey: locked.coverKey,
      content,
      contentHtml: renderPostHtml(content, { imageAllowed: () => false }),
      visibility: 'public',
      status: 'published',
      publishedAt: now,
      competitionId: locked.id,
      createdAt: now,
      updatedAt: now,
    });
    return { updated, winners };
  });
  if (!result.updated) throw new AppError('NOT_FOUND', 'Competition not found');

  notifyCompetition(revalidator, club);
  revalidator.notify({ type: 'post', clubSlug: club.slug, inMagazine: listed(club) });
  for (const row of result.winners) {
    revalidator.notify({
      type: 'artwork',
      artworkId: row.artwork.id,
      username: row.username,
      inGallery: false,
    });
  }
  await notifyResults(db, logger, club, result.updated);
  return toManaged(db, result.updated, club, now);
}

// ── Elsewhere ──────────────────────────────────────────────────────────────────────────

/** `competitions.sweep-deadlines`: competitions past their deadline go to judging. */
export async function closeCompetitionsPastDeadline(
  db: Db,
  revalidator: Revalidator,
  logger: Logger,
  now: Date,
): Promise<Competition[]> {
  const closed = await closeDueCompetitions(db, now);
  for (const competition of closed) {
    const club = await findClubById(db, competition.clubId);
    if (club) notifyCompetition(revalidator, club);
  }
  // A day before the deadline: reminders, once (ROADMAP 6.8).
  for (const competition of await markDueReminders(db, now)) {
    const club = await findClubById(db, competition.clubId);
    if (!club || club.status !== 'active' || !competition.submissionDeadline) continue;
    await notifyDeadlineSoon(db, logger, club, {
      ...competition,
      deadline: competition.submissionDeadline,
    });
  }
  return closed;
}
