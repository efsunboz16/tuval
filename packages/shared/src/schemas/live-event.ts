import { z } from 'zod';

import { LIVE_EVENT_AUDIENCES } from '../permissions';
import { artworkFileSchema, artworkSummarySchema, artworkUploadSchema } from './artwork';
import { competitionPersonSchema } from './competition';
import { PROFILE_MEDIA_MAX_BYTES, PROFILE_MEDIA_TYPES } from './media';
import { digitizeCornersSchema } from './digitize';
import { postClubSchema } from './post';

// Live events (ROADMAP 11.1, docs/EVENTS.md): a club's one-off, timed events people join.

/** The kinds of live event; the wizard's first step. More come later (EVENTS.md §1). */
export const LIVE_EVENT_TYPES = ['live_drawing'] as const;
export type LiveEventType = (typeof LIVE_EVENT_TYPES)[number];

/**
 * Where an event stands (EVENTS.md §3): draft → published → lobby → drawing → submitting
 * (the drawing time is over, photos still come in) → closed (waiting for the vote) →
 * voting → results → finished; cancelled from any of them once out. The server moves
 * drawing and submitting on by their times (`liveEventStatusAt`).
 */
export const LIVE_EVENT_STATUSES = [
  'draft',
  'published',
  'lobby',
  'drawing',
  'submitting',
  'closed',
  'voting',
  'results',
  'finished',
  'cancelled',
] as const;
export type LiveEventStatus = (typeof LIVE_EVENT_STATUSES)[number];

/** A participant: still in, left of their own accord, or taken out by the organiser. */
export const LIVE_EVENT_PARTICIPANT_STATUSES = ['joined', 'left', 'removed'] as const;
export type LiveEventParticipantStatus = (typeof LIVE_EVENT_PARTICIPANT_STATUSES)[number];

/** Joining (and leaving) is open in these states. */
export const LIVE_EVENT_JOINABLE: readonly LiveEventStatus[] = ['published', 'lobby'];
/** Out and not over: the upcoming and live list. */
export const LIVE_EVENT_ACTIVE: readonly LiveEventStatus[] = [
  'published',
  'lobby',
  'drawing',
  'submitting',
  'closed',
  'voting',
  'results',
];
/** On the stage now: joining is over and it is not yet finished. */
export const LIVE_EVENT_RUNNING: readonly LiveEventStatus[] = [
  'drawing',
  'submitting',
  'closed',
  'voting',
  'results',
];

/** The platform's ceiling on an event's participants (EVENTS.md §8; user's decision). */
export const EVENT_MAX_CAPACITY = 100;
export const EVENT_MIN_CAPACITY = 2;
export const LIVE_EVENT_TITLE_MAX = 140;
export const LIVE_EVENT_DESCRIPTION_MAX = 4000;
export const LIVE_EVENT_LOCATION_MAX = 140;
/** Events are scheduled at most a year ahead. */
export const LIVE_EVENT_SCHEDULE_MAX_DAYS = 365;
export const LIVE_EVENTS_PAGE_SIZE = 24;
export const LIVE_EVENTS_MAX_PAGE = 100;
/** The code people type on their phone to join from the stage (EVENTS.md §3). */
export const LIVE_EVENT_JOIN_CODE_LENGTH = 6;

const isoDate = z.iso.datetime();

// ── Types and their settings ──────────────────────────────────────────────────────────

/** A live drawing contest: draw for a while, send a photo, vote on the stage (§3). */
export const liveDrawingSettingsSchema = z.object({
  type: z.literal('live_drawing'),
  drawMinutes: z.number().int().min(5).max(240),
  /** After the drawing time, to photograph and send. */
  submitGraceSeconds: z.number().int().min(0).max(600),
  /** How long each submission is on the stage while people vote. */
  slideSeconds: z.number().int().min(10).max(120),
  /** Names stay hidden while voting, shown with the results (§11.2). */
  anonymousVoting: z.boolean(),
});
export type LiveDrawingSettings = z.infer<typeof liveDrawingSettingsSchema>;

/** Settings by type: a new type is a new member here. */
export const liveEventSettingsSchema = z.discriminatedUnion('type', [liveDrawingSettingsSchema]);
export type LiveEventSettings = z.infer<typeof liveEventSettingsSchema>;

/** What a new event of each type starts with. */
export function defaultLiveEventSettings(type: LiveEventType): LiveEventSettings {
  switch (type) {
    case 'live_drawing':
      return {
        type,
        drawMinutes: 45,
        submitGraceSeconds: 120,
        slideSeconds: 30,
        anonymousVoting: true,
      };
  }
}

// ── Reading ───────────────────────────────────────────────────────────────────────────

/** An event in a list: under /yarismalar, a club's tab, the app. */
export const liveEventSummarySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  type: z.enum(LIVE_EVENT_TYPES),
  title: z.string(),
  /** POST_COVER_SIZE; null when it has none. */
  coverUrl: z.url().nullable(),
  club: postClubSchema,
  status: z.enum(LIVE_EVENT_STATUSES),
  scheduledAt: isoDate.nullable(),
  location: z.string().nullable(),
  audience: z.enum(LIVE_EVENT_AUDIENCES),
  capacity: z.number().int(),
  participantCount: z.number().int(),
});
export type LiveEventSummary = z.infer<typeof liveEventSummarySchema>;

/** Why the viewer may not join now. */
export const LIVE_EVENT_JOIN_BLOCKS = ['sign_in', 'not_eligible', 'full', 'closed'] as const;
export type LiveEventJoinBlock = (typeof LIVE_EVENT_JOIN_BLOCKS)[number];

// Results on a finished event's page (ROADMAP 11.5); the scoring is further down.

/** One's own place, once every place is out. */
export const liveEventOwnPlaceSchema = z.object({
  rank: z.number().int().nullable(),
  average: z.number().nullable(),
  voteCount: z.number().int(),
});

/** A place on the archive page: the work only for those who may see it. */
export const liveEventArchivePlacingSchema = competitionPersonSchema.extend({
  rank: z.number().int(),
  average: z.number().nullable(),
  voteCount: z.number().int(),
  /** null when the work is not shown to the viewer (private, or gone). */
  artwork: artworkSummarySchema.nullable(),
});
export type LiveEventArchivePlacing = z.infer<typeof liveEventArchivePlacingSchema>;

/** A finished event's results on its page (EVENTS.md §3.8). */
export const liveEventArchiveSchema = z.object({
  submissionCount: z.number().int(),
  voteCount: z.number().int(),
  rankedCount: z.number().int(),
  placings: z.array(liveEventArchivePlacingSchema),
  mine: liveEventOwnPlaceSchema.nullable(),
  /** The club's results post, once shared. */
  resultsPostSlug: z.string().nullable(),
});
export type LiveEventArchive = z.infer<typeof liveEventArchiveSchema>;

/** GET /live-events/:slug */
export const liveEventDetailSchema = liveEventSummarySchema.extend({
  description: z.array(z.string()),
  settings: liveEventSettingsSchema,
  /** The event post in the magazine and on the club page. */
  postSlug: z.string().nullable(),
  viewer: z.object({
    joined: z.boolean(),
    canJoin: z.boolean(),
    /** Why not, when not joined; null when they may, or already did. */
    blockedBy: z.enum(LIVE_EVENT_JOIN_BLOCKS).nullable(),
    /** Runs the event: edits, opens the lobby, the stage. */
    manages: z.boolean(),
  }),
  /** Once finished: the first five and the counts (ROADMAP 11.5). */
  results: liveEventArchiveSchema.nullable(),
});
export type LiveEventDetail = z.infer<typeof liveEventDetailSchema>;

const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(LIVE_EVENTS_MAX_PAGE).default(1),
});

/** Upcoming and running, soonest first; or past (finished), latest first. */
export const LIVE_EVENT_LIST_STATES = ['upcoming', 'past'] as const;
export type LiveEventListState = (typeof LIVE_EVENT_LIST_STATES)[number];

/** GET /live-events: events open to all users, of listed clubs. */
export const liveEventsQuerySchema = pageQuery.extend({
  state: z.enum(LIVE_EVENT_LIST_STATES).default('upcoming'),
});
export type LiveEventsQuery = z.infer<typeof liveEventsQuerySchema>;

/** GET /clubs/:slug/live-events: what the viewer may see of the club's events. */
export const clubLiveEventsQuerySchema = liveEventsQuerySchema;
export type ClubLiveEventsQuery = z.infer<typeof clubLiveEventsQuerySchema>;

export const liveEventsPageSchema = z.object({
  items: z.array(liveEventSummarySchema),
  page: z.number().int().min(1),
  pageCount: z.number().int().min(0),
});
export type LiveEventsPage = z.infer<typeof liveEventsPageSchema>;

// ── Running one (the club's admins and owner) ─────────────────────────────────────────

/** POST /clubs/:slug/live-events: a draft of a type, with its title. */
export const createLiveEventSchema = z.object({
  type: z.enum(LIVE_EVENT_TYPES),
  title: z.string().trim().min(1).max(LIVE_EVENT_TITLE_MAX),
});
export type CreateLiveEventInput = z.infer<typeof createLiveEventSchema>;

/**
 * PATCH /live-events/:id: the wizard's steps. Once published, the type's settings, the
 * text and the place still change; who it is for and when only while it is not yet
 * running, and the capacity never below those who joined.
 */
export const updateLiveEventSchema = z
  .object({
    /** The version the editor started from; a save by someone else meanwhile is CONFLICT. */
    expectedUpdatedAt: isoDate,
    title: z.string().trim().min(1).max(LIVE_EVENT_TITLE_MAX),
    /** Plain text; blank lines separate paragraphs. */
    description: z.string().max(LIVE_EVENT_DESCRIPTION_MAX),
    location: z.string().trim().max(LIVE_EVENT_LOCATION_MAX).nullable(),
    audience: z.enum(LIVE_EVENT_AUDIENCES),
    capacity: z.number().int().min(EVENT_MIN_CAPACITY).max(EVENT_MAX_CAPACITY),
    scheduledAt: isoDate.nullable(),
    settings: liveEventSettingsSchema,
    /** Only removing: a cover is set by uploading one. */
    cover: z.null(),
  })
  .partial()
  .required({ expectedUpdatedAt: true });
export type UpdateLiveEventInput = z.infer<typeof updateLiveEventSchema>;

export const liveEventParticipantSchema = competitionPersonSchema.extend({
  joinedAt: isoDate,
});
export type LiveEventParticipant = z.infer<typeof liveEventParticipantSchema>;

/** GET /live-events/:id/manage: for the wizard and the lobby. */
export const managedLiveEventSchema = liveEventSummarySchema.extend({
  description: z.string(),
  settings: liveEventSettingsSchema,
  /** Open while the lobby is (EVENTS.md §3); null otherwise. */
  joinCode: z.string().nullable(),
  /** Those who joined, earliest first. */
  participants: z.array(liveEventParticipantSchema),
  postSlug: z.string().nullable(),
  updatedAt: isoDate,
});
export type ManagedLiveEvent = z.infer<typeof managedLiveEventSchema>;

/** GET /clubs/:slug/live-events/manage: every event of the club, drafts too. */
export const managedLiveEventsSchema = z.object({ items: z.array(managedLiveEventSchema) });
export type ManagedLiveEvents = z.infer<typeof managedLiveEventsSchema>;

// ── Joining ───────────────────────────────────────────────────────────────────────────

/** POST /live-events/join-by-code: the code on the stage. */
export const joinLiveEventByCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(new RegExp(`^\\d{${LIVE_EVENT_JOIN_CODE_LENGTH}}$`)),
});
export type JoinLiveEventByCodeInput = z.infer<typeof joinLiveEventByCodeSchema>;

/** POST /live-events/:id/join, /join-by-code: where the person now is. */
export const liveEventJoinedSchema = z.object({
  slug: z.string(),
  participantCount: z.number().int(),
});
export type LiveEventJoined = z.infer<typeof liveEventJoinedSchema>;

/** POST /live-events/:id/media/upload-url: the cover, as for posts. */
export const liveEventMediaUploadRequestSchema = z.object({
  mime: z.enum(PROFILE_MEDIA_TYPES),
  bytes: z.number().int().min(1).max(PROFILE_MEDIA_MAX_BYTES),
});
export type LiveEventMediaUploadRequest = z.infer<typeof liveEventMediaUploadRequestSchema>;

export const liveEventMediaCompleteSchema = z.object({ key: z.string().min(1).max(200) });
export type LiveEventMediaCompleteInput = z.infer<typeof liveEventMediaCompleteSchema>;

// ── The live channel (ROADMAP 11.2, EVENTS.md §6) ──────────────────────────────────────

/** How much the organiser may add to the drawing time at once. */
export const LIVE_EVENT_EXTEND_MAX_MINUTES = 60;

/** POST /live-events/:id/extend-drawing */
export const extendLiveDrawingSchema = z.object({
  minutes: z.number().int().min(1).max(LIVE_EVENT_EXTEND_MAX_MINUTES),
});
export type ExtendLiveDrawingInput = z.infer<typeof extendLiveDrawingSchema>;

// ── Sending a work (ROADMAP 11.3, EVENTS.md §3.4) ─────────────────────────────────────

/** Works are taken while drawing and through the grace for photos. */
export const LIVE_EVENT_SUBMITTING: readonly LiveEventStatus[] = ['drawing', 'submitting'];

/**
 * POST /live-events/:id/submissions: the photo as taken (JPEG, digitized on the server)
 * and the phone's own corrected image, shown until the server's is done.
 */
export const createLiveEventSubmissionSchema = z.object({
  file: artworkFileSchema,
  preview: artworkFileSchema,
  /** The camera's live corners at the shot, in the photo's pixels. */
  suggestedCorners: digitizeCornersSchema.nullable().default(null),
});
export type CreateLiveEventSubmissionInput = z.infer<typeof createLiveEventSubmissionSchema>;

/** Where the phone PUTs the photo and the preview. */
export const liveEventSubmissionTicketSchema = z.object({
  artworkId: z.uuid(),
  upload: artworkUploadSchema,
  previewUpload: artworkUploadSchema,
});
export type LiveEventSubmissionTicket = z.infer<typeof liveEventSubmissionTicketSchema>;

/** POST /live-events/:id/submissions/complete: both files are up. */
export const completeLiveEventSubmissionSchema = z.object({ artworkId: z.uuid() });
export type CompleteLiveEventSubmissionInput = z.infer<typeof completeLiveEventSubmissionSchema>;

/** The work that counts for the person; a new one replaces it until the grace is over. */
export const liveEventSubmissionSchema = z.object({
  artworkId: z.uuid(),
  /** When the photo reached storage, by the server's clock. */
  submittedAt: isoDate,
  /** It took the place of an earlier one. */
  replaced: z.boolean(),
});
export type LiveEventSubmission = z.infer<typeof liveEventSubmissionSchema>;

/** A work in the organiser's live list. */
export const managedLiveEventSubmissionSchema = competitionPersonSchema.extend({
  id: z.uuid(),
  artworkId: z.uuid(),
  submittedAt: isoDate,
  replacedAt: isoDate.nullable(),
  /** The server's digitization, else the phone's preview; a short-lived link. */
  imageUrl: z.url().nullable(),
  /** The server's digitization is done and kept. */
  digitized: z.boolean(),
  /** Taken off the stage by the organiser (ROADMAP 11.4); its votes do not count. */
  hiddenAt: isoDate.nullable(),
});
export type ManagedLiveEventSubmission = z.infer<typeof managedLiveEventSubmissionSchema>;

// ── The stage and the vote (ROADMAP 11.4, EVENTS.md §3.6) ─────────────────────────────

/** The five choices on the phones: a score from 1 to 5 (§11.1). */
export const LIVE_EVENT_SCORES = [1, 2, 3, 4, 5] as const;
export const LIVE_EVENT_SCORE_MAX = 5;
/**
 * A vote sent as a slide ends is still taken this long after: the tap was in time, the
 * network was not. Later ones are turned away.
 */
export const LIVE_EVENT_VOTE_GRACE_MS = 1_500;

// ── The evening runs by itself (ROADMAP 11.8) ─────────────────────────────────────────

/** "Voting begins": the stage's moment between the photos and the first work. */
export const LIVE_EVENT_VOTING_INTRO_MS = 5_000;
/** After the last work, before the fifth place comes up. */
export const LIVE_EVENT_RESULTS_DELAY_MS = 10_000;
/** Between one place and the next on the stage. */
export const LIVE_EVENT_REVEAL_MS = 6_000;
/** The first place alone on the stage, before all five stand together. */
export const LIVE_EVENT_PODIUM_MS = 8_000;

export interface LiveRevealAt {
  /** Places out so far, from the fifth up. */
  revealed: number;
  /** Every place is out and the podium stands: the event is over. */
  finished: boolean;
  /** When the next of these comes; null once finished. */
  nextAt: Date | null;
}

/**
 * The places out at `now`: the fifth at `resultsAt`, then one every `LIVE_EVENT_REVEAL_MS`,
 * the podium `LIVE_EVENT_PODIUM_MS` after the first. Time alone moves it, like the slides.
 */
export function liveRevealAt(resultsAt: Date | null, placeCount: number, now: Date): LiveRevealAt {
  if (placeCount === 0 || !resultsAt)
    return { revealed: 0, finished: placeCount === 0, nextAt: null };
  const start = resultsAt.getTime();
  const at = now.getTime();
  const lastAt = start + (placeCount - 1) * LIVE_EVENT_REVEAL_MS;
  const podiumAt = lastAt + LIVE_EVENT_PODIUM_MS;
  if (at >= podiumAt) return { revealed: placeCount, finished: true, nextAt: null };
  if (at < start) return { revealed: 0, finished: false, nextAt: resultsAt };
  const revealed = Math.min(placeCount, 1 + Math.floor((at - start) / LIVE_EVENT_REVEAL_MS));
  return {
    revealed,
    finished: false,
    nextAt: new Date(revealed < placeCount ? start + revealed * LIVE_EVENT_REVEAL_MS : podiumAt),
  };
}

/** POST /live-events/:id/votes: a score for the work on the stage now. */
export const castLiveEventVoteSchema = z.object({
  submissionId: z.uuid(),
  score: z.number().int().min(1).max(LIVE_EVENT_SCORE_MAX),
});
export type CastLiveEventVoteInput = z.infer<typeof castLiveEventVoteSchema>;

/** POST /live-events/:id/skip-slide: the slide being skipped; another one skips nothing. */
export const skipLiveSlideSchema = z.object({ slideIndex: z.number().int().min(0) });
export type SkipLiveSlideInput = z.infer<typeof skipLiveSlideSchema>;

/** A vote taken. */
export const liveEventVoteSchema = z.object({
  submissionId: z.uuid(),
  score: z.number().int().min(1).max(LIVE_EVENT_SCORE_MAX),
});
export type LiveEventVote = z.infer<typeof liveEventVoteSchema>;

/** The slides as the channel sends them, while voting. */
export const liveEventVotingSchema = z.object({
  /** The slide on the stage, from 0; `slideCount` once the last is over. */
  slideIndex: z.number().int(),
  slideCount: z.number().int(),
  slideStartedAt: isoDate,
  /** null while paused or once the last slide is over. */
  slideEndsAt: isoDate.nullable(),
  /** What is left of the slide: frozen while paused. */
  remainingMs: z.number().int(),
  /** Every slide has been shown. */
  done: z.boolean(),
  /** Scores given to the work on the stage, and how many may give one (11.8). */
  voteCount: z.number().int(),
  voterCount: z.number().int(),
  /** Once done: when the places start to come up. */
  resultsAt: isoDate.nullable(),
  /** The work on the stage, without its maker's name (§11.2). */
  slide: z
    .object({
      submissionId: z.uuid(),
      imageUrl: z.url().nullable(),
    })
    .nullable(),
});
export type LiveEventVoting = z.infer<typeof liveEventVotingSchema>;

// ── Results (ROADMAP 11.5, EVENTS.md §3.7, §5) ─────────────────────────────────────────

/** Places revealed on the stage, the badges and the notifications: the first five. */
export const LIVE_EVENT_TOP = 5;

/** A work as the scoring sees it. */
export interface LiveScoredWork {
  id: string;
  submittedAt: Date;
  /** Taken off the stage: not placed, its votes not counted. */
  hidden: boolean;
}

/** A work's votes, kept as whole numbers so no rounding ever decides a place. */
export interface LiveTally {
  submissionId: string;
  voteCount: number;
  scoreSum: number;
  fiveCount: number;
}

export interface LivePlacing extends LiveTally {
  /** From 1; null for a work taken off the stage. */
  rank: number | null;
}

/** The average score, or null for a work nobody scored. */
export const liveAverage = (tally: Pick<LiveTally, 'scoreSum' | 'voteCount'>): number | null =>
  tally.voteCount === 0 ? null : tally.scoreSum / tally.voteCount;

/**
 * The places (EVENTS.md §5): by the average score (so those who did not vote never count
 * against a work); a tie goes to more fives, then more votes, then the earlier work, then
 * the id, so the same votes always give the same places. Averages are compared by cross
 * multiplication, never as fractions. A work nobody scored comes after every scored one.
 * Works taken off the stage are not placed. Best first, the hidden ones last.
 */
export function rankLiveWorks(
  works: readonly LiveScoredWork[],
  votes: readonly { submissionId: string; score: number }[],
): LivePlacing[] {
  const tallies = new Map<string, LiveTally>(
    works.map((work) => [
      work.id,
      { submissionId: work.id, voteCount: 0, scoreSum: 0, fiveCount: 0 },
    ]),
  );
  for (const vote of votes) {
    const tally = tallies.get(vote.submissionId);
    if (!tally) continue;
    tally.voteCount += 1;
    tally.scoreSum += vote.score;
    if (vote.score === LIVE_EVENT_SCORE_MAX) tally.fiveCount += 1;
  }
  const tallyOf = (work: LiveScoredWork) => tallies.get(work.id) as LiveTally;
  const shown = works.filter((work) => !work.hidden);
  shown.sort((a, b) => {
    const x = tallyOf(a);
    const y = tallyOf(b);
    if ((x.voteCount === 0) !== (y.voteCount === 0)) return x.voteCount === 0 ? 1 : -1;
    const byAverage = y.scoreSum * x.voteCount - x.scoreSum * y.voteCount;
    if (byAverage !== 0) return byAverage;
    if (x.fiveCount !== y.fiveCount) return y.fiveCount - x.fiveCount;
    if (x.voteCount !== y.voteCount) return y.voteCount - x.voteCount;
    const byTime = a.submittedAt.getTime() - b.submittedAt.getTime();
    if (byTime !== 0) return byTime;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return [
    ...shown.map((work, index) => ({ ...tallyOf(work), rank: index + 1 })),
    ...works.filter((work) => work.hidden).map((work) => ({ ...tallyOf(work), rank: null })),
  ];
}

/** A place as people see it: who, the average and how many scored it. */
export const liveEventPlacingSchema = competitionPersonSchema.extend({
  rank: z.number().int(),
  submissionId: z.uuid(),
  artworkId: z.uuid(),
  /** null when nobody scored it. */
  average: z.number().nullable(),
  voteCount: z.number().int(),
  /** For those in the room (participants, organisers): a short-lived link. */
  imageUrl: z.url().nullable(),
  /** The maker's profile photo, for the podium (11.8). */
  avatarUrl: z.url().nullable(),
});
export type LiveEventPlacing = z.infer<typeof liveEventPlacingSchema>;

/** The results in the channel: the places revealed so far, worst of the five first. */
export const liveEventResultsSchema = z.object({
  /** Places revealed on the stage so far. */
  revealed: z.number().int(),
  /** When the next place (or, after the first, the podium) comes up; null once finished. */
  nextAt: isoDate.nullable(),
  /** Places the show reveals: the first five, or fewer works. */
  placeCount: z.number().int(),
  /** Works placed. */
  rankedCount: z.number().int(),
  /** The revealed places, from the best down. */
  placings: z.array(liveEventPlacingSchema),
  /** The viewer's own, once every place is out; null for those without a work. */
  mine: liveEventOwnPlaceSchema.nullable(),
});
export type LiveEventResults = z.infer<typeof liveEventResultsSchema>;

/** POST /live-events/:id/share-results: the post that tells the club. */
export const liveEventSharedSchema = z.object({ postSlug: z.string() });
export type LiveEventShared = z.infer<typeof liveEventSharedSchema>;

/**
 * Every message on GET /live-events/:id/stream (and GET /live-events/:id/state): the whole
 * state, so a missed message never matters. `revision` grows with every change.
 */
export const liveEventStateSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  revision: z.number().int(),
  status: z.enum(LIVE_EVENT_STATUSES),
  /** The server's clock when this was sent; countdowns run on it (`clockOffsetMs`). */
  serverNow: isoDate,
  scheduledAt: isoDate.nullable(),
  drawingStartedAt: isoDate.nullable(),
  drawingEndsAt: isoDate.nullable(),
  /** The last moment a photo is taken in. */
  submitClosesAt: isoDate.nullable(),
  paused: z.boolean(),
  capacity: z.number().int(),
  participantCount: z.number().int(),
  /** Works sent so far, one per person. */
  submissionCount: z.number().int(),
  viewer: z.object({
    joined: z.boolean(),
    manages: z.boolean(),
    /** When the viewer's own work reached storage; null before they send one. */
    submittedAt: isoDate.nullable(),
    /** They sent a work, so they vote (EVENTS.md §2). */
    canVote: z.boolean(),
    /** The work on the stage is theirs. */
    ownSlide: z.boolean(),
    /** Their score for the work on the stage, once given. */
    vote: z.number().int().nullable(),
  }),
  /** The slides; null before voting starts. */
  voting: liveEventVotingSchema.nullable(),
  /** The places; null before the results open. */
  results: liveEventResultsSchema.nullable(),
  /** Only for those who run it: the code on the stage, who is in, and their works. */
  manage: z
    .object({
      joinCode: z.string().nullable(),
      participants: z.array(liveEventParticipantSchema),
      submissions: z.array(managedLiveEventSubmissionSchema),
    })
    .nullable(),
});
export type LiveEventState = z.infer<typeof liveEventStateSchema>;

/** The times that move an event on by themselves. */
export interface LiveEventClock {
  status: LiveEventStatus;
  drawingEndsAt: Date | null;
  submitClosesAt: Date | null;
}

/**
 * The status an event is in at `now`, from the stored one and its times: a drawing whose
 * time is up is submitting (or closed, with no grace), a submitting one past its close is
 * closed. The server stores these on time (a job at each moment and a sweep every minute);
 * reading through this keeps a late job from ever showing.
 */
export function liveEventStatusAt(event: LiveEventClock, now: Date): LiveEventStatus {
  const at = now.getTime();
  const closed = !event.submitClosesAt || event.submitClosesAt.getTime() <= at;
  if (event.status === 'drawing') {
    if (!event.drawingEndsAt || event.drawingEndsAt.getTime() > at) return 'drawing';
    return closed ? 'closed' : 'submitting';
  }
  if (event.status === 'submitting') return closed ? 'closed' : 'submitting';
  return event.status;
}

/** How the slides move: the stored slide, and time. */
export interface LiveSlideClock {
  slideIndex: number | null;
  slideStartedAt: Date | null;
  slideCount: number;
  paused: boolean;
  pausedAt: Date | null;
  /** When the slide before the current one ended; its votes are taken a moment longer. */
  previousSlideEndedAt: Date | null;
}

export interface LiveSlideAt {
  /** From 0; `slideCount` once every slide is over. */
  index: number;
  startedAt: Date;
  /** null while paused or done. */
  endsAt: Date | null;
  remainingMs: number;
  done: boolean;
  previousEndedAt: Date | null;
}

/**
 * The slide on the stage at `now`: the stored one moved on by every full slide time that
 * has passed since it started (a late timed job never shows), held while paused.
 */
export function liveSlideAt(clock: LiveSlideClock, slideMs: number, now: Date): LiveSlideAt | null {
  if (clock.slideIndex === null || !clock.slideStartedAt) return null;
  const at = now.getTime();
  let index = clock.slideIndex;
  let startedAt = clock.slideStartedAt.getTime();
  let previous = clock.previousSlideEndedAt?.getTime() ?? null;
  const done = () => ({
    index: clock.slideCount,
    startedAt: new Date(startedAt),
    endsAt: null,
    remainingMs: 0,
    done: true,
    previousEndedAt: previous === null ? null : new Date(previous),
  });
  if (index >= clock.slideCount) return done();
  if (clock.paused) {
    const elapsed = (clock.pausedAt?.getTime() ?? at) - startedAt;
    return {
      index,
      startedAt: new Date(startedAt),
      endsAt: null,
      remainingMs: Math.max(0, slideMs - elapsed),
      done: false,
      previousEndedAt: previous === null ? null : new Date(previous),
    };
  }
  const passed = Math.max(0, Math.floor((at - startedAt) / slideMs));
  if (passed > 0) {
    const steps = Math.min(passed, clock.slideCount - index);
    index += steps;
    startedAt += steps * slideMs;
    previous = startedAt;
  }
  if (index >= clock.slideCount) return done();
  const endsAt = startedAt + slideMs;
  return {
    index,
    startedAt: new Date(startedAt),
    endsAt: new Date(endsAt),
    remainingMs: endsAt - at,
    done: false,
    previousEndedAt: previous === null ? null : new Date(previous),
  };
}

/** When the event next moves on by itself; null when only a person moves it. */
export function nextLiveEventDeadline(event: LiveEventClock): Date | null {
  if (event.status === 'drawing') return event.drawingEndsAt;
  if (event.status === 'submitting') return event.submitClosesAt;
  return null;
}

/**
 * How far the server's clock is ahead of this device's, in ms, from a message's
 * `serverNow`. Pass when the request went out (polling) to take off half the round trip;
 * a pushed message arrives once, so its offset errs by at most the one-way delay.
 */
export function clockOffsetMs(serverNow: string, receivedAt: number, sentAt = receivedAt): number {
  return Date.parse(serverNow) - (sentAt + receivedAt) / 2;
}

/** Milliseconds left until `deadline` on the server's clock, never below zero. */
export function remainingMs(deadline: string | null, offsetMs: number, localNow: number): number {
  if (!deadline) return 0;
  return Math.max(0, Date.parse(deadline) - (localNow + offsetMs));
}

/**
 * A channel message's status at the server's `now` (ms): a countdown that reaches zero
 * shows the next phase at once, before the server's own message comes.
 */
export function liveStateStatusAt(state: LiveEventState, serverNow: number): LiveEventStatus {
  const date = (iso: string | null) => (iso ? new Date(iso) : null);
  return liveEventStatusAt(
    {
      status: state.status,
      drawingEndsAt: date(state.drawingEndsAt),
      submitClosesAt: date(state.submitClosesAt),
    },
    new Date(serverNow),
  );
}

/** The moment a countdown runs to in this status, or null. */
export function liveStateDeadline(state: LiveEventState, status: LiveEventStatus): string | null {
  if (status === 'drawing') return state.drawingEndsAt;
  if (status === 'submitting') return state.submitClosesAt;
  return null;
}

/** A countdown as people read it: "4:05", "44:59", "1:02:03"; seconds rounded up. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}

/** The stage's QR code: the event's page with the code, for phones to open. */
export function liveEventJoinPath(slug: string): string {
  return `/etkinlikler/${slug}`;
}

/**
 * A participant's room (ROADMAP 11.8, 11.9): the countdown, the photo, the vote. The same
 * address on the web and in the app, so the vote's push opens it on either.
 */
export function liveEventRoomPath(slug: string): string {
  return `${liveEventJoinPath(slug)}/oda`;
}
