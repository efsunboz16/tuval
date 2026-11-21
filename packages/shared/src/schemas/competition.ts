import { z } from 'zod';

import { COMPETITION_ELIGIBILITIES } from '../permissions';
import { artworkSummarySchema, MEDIUMS } from './artwork';
import { PROFILE_MEDIA_MAX_BYTES, PROFILE_MEDIA_TYPES } from './media';
import { postClubSchema } from './post';

// Club competitions (ROADMAP 6.7, ARCHITECTURE.md §5.7, §8.6).

/**
 * `judging` is set by the every-minute sweep once the deadline passes; readers never rely
 * on it, they derive the phase from the dates (`competitionPhase`).
 */
export const COMPETITION_STATUSES = [
  'draft',
  'published',
  'judging',
  'results_published',
  'cancelled',
] as const;
export type CompetitionStatus = (typeof COMPETITION_STATUSES)[number];

/** Who sees the entries: from the deadline on, all along, or only the club's admins. */
export const COMPETITION_ENTRIES_VISIBILITIES = [
  'after_deadline',
  'always',
  'admins_only',
] as const;
export type CompetitionEntriesVisibility = (typeof COMPETITION_ENTRIES_VISIBILITIES)[number];

export const COMPETITION_ENTRY_STATUSES = ['submitted', 'withdrawn', 'disqualified'] as const;
export type CompetitionEntryStatus = (typeof COMPETITION_ENTRY_STATUSES)[number];

/** Where a competition stands for readers, from its status and dates. */
export const COMPETITION_PHASES = [
  'draft',
  'upcoming',
  'open',
  'judging',
  'results',
  'cancelled',
] as const;
export type CompetitionPhase = (typeof COMPETITION_PHASES)[number];

export const COMPETITION_TITLE_MAX = 140;
export const COMPETITION_DESCRIPTION_MAX = 4000;
export const COMPETITION_RULES_MAX = 20;
export const COMPETITION_RULE_MAX = 300;
export const COMPETITION_PRIZES_MAX = 300;
export const COMPETITION_STATEMENT_MAX = 1000;
export const COMPETITION_AWARD_MAX = 60;
export const COMPETITION_ENTRIES_PER_USER_MAX = 5;
export const COMPETITION_JUDGES_MAX = 5;
export const COMPETITION_WINNERS_MAX = 20;
/** Entry windows and results dates stay within a year. */
export const COMPETITION_SPAN_MAX_DAYS = 365;
/** Lists of competitions and of entries are paged with "previous / next". */
export const COMPETITIONS_PAGE_SIZE = 24;
export const COMPETITION_ENTRIES_PAGE_SIZE = 48;
export const COMPETITIONS_MAX_PAGE = 100;

/**
 * The phase from the stored status and the dates: open while
 * `startsAt ≤ now < submissionDeadline`; judging from the deadline until results are out.
 */
export function competitionPhase(
  competition: {
    status: CompetitionStatus;
    startsAt: Date | string | null;
    submissionDeadline: Date | string | null;
  },
  now: Date = new Date(),
): CompetitionPhase {
  switch (competition.status) {
    case 'draft':
      return 'draft';
    case 'cancelled':
      return 'cancelled';
    case 'results_published':
      return 'results';
    case 'judging':
      return 'judging';
    case 'published': {
      const deadline = competition.submissionDeadline
        ? new Date(competition.submissionDeadline)
        : null;
      if (deadline && deadline <= now) return 'judging';
      const startsAt = competition.startsAt ? new Date(competition.startsAt) : null;
      return startsAt && startsAt > now ? 'upcoming' : 'open';
    }
  }
}

/** Splits typed text into paragraphs at blank lines; empty ones go. */
export function splitParagraphs(text: string): string[] {
  return text
    .split(/\r?\n\s*\r?\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '');
}

const isoDate = z.iso.datetime();

/** A person as competition pages name them: judges, entrants. */
export const competitionPersonSchema = z.object({
  userId: z.uuid(),
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
});
export type CompetitionPerson = z.infer<typeof competitionPersonSchema>;

/** A competition in a list: /yarismalar, the home page, a club's tab. */
export const competitionSummarySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  /** POST_COVER_SIZE; null when it has none. */
  coverUrl: z.url().nullable(),
  club: postClubSchema,
  phase: z.enum(COMPETITION_PHASES),
  startsAt: isoDate.nullable(),
  submissionDeadline: isoDate.nullable(),
  resultsAt: isoDate.nullable(),
});
export type CompetitionSummary = z.infer<typeof competitionSummarySchema>;

/** One entry as the competition's page and the jury see it. */
export const competitionEntrySchema = z.object({
  id: z.uuid(),
  artwork: artworkSummarySchema,
  statement: z.string().nullable(),
  status: z.enum(COMPETITION_ENTRY_STATUSES),
  rank: z.number().int().nullable(),
  award: z.string().nullable(),
  /** Marked by the jury; only the club's admins see it (false for everyone else). */
  shortlisted: z.boolean(),
  submittedAt: isoDate,
});
export type CompetitionEntry = z.infer<typeof competitionEntrySchema>;

/** GET /competitions/:slug */
export const competitionDetailSchema = competitionSummarySchema.extend({
  status: z.enum(COMPETITION_STATUSES),
  description: z.array(z.string()),
  rules: z.array(z.string()),
  prizes: z.string().nullable(),
  eligibility: z.enum(COMPETITION_ELIGIBILITIES),
  /** null: any technique. */
  allowedMedia: z.array(z.enum(MEDIUMS)).nullable(),
  maxEntriesPerUser: z.number().int(),
  entriesVisibility: z.enum(COMPETITION_ENTRIES_VISIBILITIES),
  adminsCanEnter: z.boolean(),
  judges: z.array(competitionPersonSchema),
  /** Entries that count (not withdrawn or disqualified). */
  entryCount: z.number().int(),
  /** The announcement in the magazine, and the results post once out. */
  postSlug: z.string().nullable(),
  resultsPostSlug: z.string().nullable(),
  /** The viewer may see the entries now (GET /competitions/:id/entries). */
  entriesVisible: z.boolean(),
  /** Placed entries, best first, once results are out; empty before. */
  winners: z.array(competitionEntrySchema),
  viewer: z.object({
    /** May enter now: signed in, eligible, open, under the limit. */
    canEnter: z.boolean(),
    /**
     * Why not, when the competition is open: `sign_in`, `not_eligible` (not a member, the
     * club is private), `judge`, `admin` (the club's admins may not enter this one),
     * `limit` (as many entries as allowed).
     */
    blockedBy: z.enum(['sign_in', 'not_eligible', 'judge', 'admin', 'limit']).nullable(),
    /** Runs the competition: edits, judges, publishes results. */
    manages: z.boolean(),
    /** The viewer's own entries, withdrawn ones left out. */
    entries: z.array(competitionEntrySchema),
  }),
});
export type CompetitionDetail = z.infer<typeof competitionDetailSchema>;

/** Paged lists: `?page=`. */
const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(COMPETITIONS_MAX_PAGE).default(1),
});

export const COMPETITION_LIST_STATES = ['open', 'upcoming', 'past'] as const;
export type CompetitionListState = (typeof COMPETITION_LIST_STATES)[number];

/** GET /competitions: competitions of listed clubs, by state. */
export const competitionsQuerySchema = pageQuery.extend({
  state: z.enum(COMPETITION_LIST_STATES).default('open'),
});
export type CompetitionsQuery = z.infer<typeof competitionsQuerySchema>;

export const competitionsPageSchema = z.object({
  items: z.array(competitionSummarySchema),
  page: z.number().int().min(1),
  pageCount: z.number().int().min(0),
});
export type CompetitionsPage = z.infer<typeof competitionsPageSchema>;

/** GET /clubs/:slug/competitions */
export const clubCompetitionsQuerySchema = pageQuery;
export type ClubCompetitionsQuery = z.infer<typeof clubCompetitionsQuerySchema>;

/** GET /competitions/:id/entries */
export const competitionEntriesQuerySchema = pageQuery;
export type CompetitionEntriesQuery = z.infer<typeof competitionEntriesQuerySchema>;

export const competitionEntriesPageSchema = z.object({
  items: z.array(competitionEntrySchema),
  page: z.number().int().min(1),
  pageCount: z.number().int().min(0),
});
export type CompetitionEntriesPage = z.infer<typeof competitionEntriesPageSchema>;

// ── Running a competition (the club's admins and owner) ───────────────────────────────

/** POST /clubs/:slug/competitions: a draft with its title; the wizard fills in the rest. */
export const createCompetitionSchema = z.object({
  title: z.string().trim().min(1).max(COMPETITION_TITLE_MAX),
});
export type CreateCompetitionInput = z.infer<typeof createCompetitionSchema>;

/**
 * PATCH /competitions/:id: the wizard's steps. Once published, the entry conditions and an
 * open window's start are fixed, and the deadline only moves later (COMPETITION_LOCKED).
 */
export const updateCompetitionSchema = z
  .object({
    /** The version the editor started from; a save by someone else meanwhile is CONFLICT. */
    expectedUpdatedAt: isoDate,
    title: z.string().trim().min(1).max(COMPETITION_TITLE_MAX),
    /** Plain text; blank lines separate paragraphs. */
    description: z.string().max(COMPETITION_DESCRIPTION_MAX),
    rules: z.array(z.string().trim().min(1).max(COMPETITION_RULE_MAX)).max(COMPETITION_RULES_MAX),
    prizes: z.string().trim().max(COMPETITION_PRIZES_MAX).nullable(),
    startsAt: isoDate.nullable(),
    submissionDeadline: isoDate.nullable(),
    resultsAt: isoDate.nullable(),
    eligibility: z.enum(COMPETITION_ELIGIBILITIES),
    allowedMedia: z.array(z.enum(MEDIUMS)).min(1).max(MEDIUMS.length).nullable(),
    maxEntriesPerUser: z.number().int().min(1).max(COMPETITION_ENTRIES_PER_USER_MAX),
    entriesVisibility: z.enum(COMPETITION_ENTRIES_VISIBILITIES),
    adminsCanEnter: z.boolean(),
    /** User ids of the club's admins and owner. */
    judges: z.array(z.uuid()).max(COMPETITION_JUDGES_MAX),
    /** Only removing: a cover is set by uploading one. */
    cover: z.null(),
  })
  .partial()
  .required({ expectedUpdatedAt: true });
export type UpdateCompetitionInput = z.infer<typeof updateCompetitionSchema>;

/** A competition for its wizard and jury (GET /competitions/:id/manage). */
export const managedCompetitionSchema = competitionSummarySchema.extend({
  status: z.enum(COMPETITION_STATUSES),
  description: z.string(),
  rules: z.array(z.string()),
  prizes: z.string().nullable(),
  eligibility: z.enum(COMPETITION_ELIGIBILITIES),
  allowedMedia: z.array(z.enum(MEDIUMS)).nullable(),
  maxEntriesPerUser: z.number().int(),
  entriesVisibility: z.enum(COMPETITION_ENTRIES_VISIBILITIES),
  adminsCanEnter: z.boolean(),
  judges: z.array(competitionPersonSchema),
  entryCount: z.number().int(),
  postSlug: z.string().nullable(),
  resultsPostSlug: z.string().nullable(),
  updatedAt: isoDate,
});
export type ManagedCompetition = z.infer<typeof managedCompetitionSchema>;

/** GET /clubs/:slug/competitions/manage: every competition of the club, drafts too. */
export const managedCompetitionsSchema = z.object({ items: z.array(managedCompetitionSchema) });
export type ManagedCompetitions = z.infer<typeof managedCompetitionsSchema>;

/** POST /competitions/:id/entries */
export const enterCompetitionSchema = z.object({
  artworkId: z.uuid(),
  statement: z.string().trim().max(COMPETITION_STATEMENT_MAX).nullable().optional(),
});
export type EnterCompetitionInput = z.infer<typeof enterCompetitionSchema>;

/** GET /competitions/:id/candidates: the viewer's works that may be entered. */
export const competitionCandidatesSchema = z.object({
  items: z.array(
    z.object({
      artwork: artworkSummarySchema,
      /** Already entered (and not withdrawn). */
      entered: z.boolean(),
    }),
  ),
});
export type CompetitionCandidates = z.infer<typeof competitionCandidatesSchema>;

/** PATCH /competitions/:id/entries/:entryId: the jury's marks while judging. */
export const judgeEntrySchema = z
  .object({
    shortlisted: z.boolean(),
    disqualified: z.boolean(),
    rank: z.number().int().min(1).max(COMPETITION_WINNERS_MAX).nullable(),
    award: z.string().trim().min(1).max(COMPETITION_AWARD_MAX).nullable(),
  })
  .partial();
export type JudgeEntryInput = z.infer<typeof judgeEntrySchema>;

/** POST /competitions/:id/results */
export const publishResultsSchema = z.object({
  winners: z
    .array(
      z.object({
        entryId: z.uuid(),
        rank: z.number().int().min(1).max(COMPETITION_WINNERS_MAX),
        award: z.string().trim().min(1).max(COMPETITION_AWARD_MAX),
      }),
    )
    .min(1)
    .max(COMPETITION_WINNERS_MAX),
});
export type PublishResultsInput = z.infer<typeof publishResultsSchema>;

/** POST /competitions/:id/media/upload-url: the cover, as for posts. */
export const competitionMediaUploadRequestSchema = z.object({
  mime: z.enum(PROFILE_MEDIA_TYPES),
  bytes: z.number().int().min(1).max(PROFILE_MEDIA_MAX_BYTES),
});
export type CompetitionMediaUploadRequest = z.infer<typeof competitionMediaUploadRequestSchema>;

export const competitionMediaCompleteSchema = z.object({ key: z.string().min(1).max(200) });
export type CompetitionMediaCompleteInput = z.infer<typeof competitionMediaCompleteSchema>;
