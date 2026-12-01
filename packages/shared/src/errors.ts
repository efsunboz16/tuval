/**
 * Every error code the API can return, mapped to its HTTP status.
 * Clients switch on the code; the message is for developers and logs.
 * Domain-specific codes (e.g. CLUB_INVITE_EXPIRED) are added alongside their features.
 */
export const ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  USERNAME_TAKEN: 409,
  USERNAME_CHANGE_TOO_SOON: 409,
  /** Terms and privacy notice (and guardian consent for minors) are not on record. */
  CONSENTS_REQUIRED: 400,
  /** The welcome step (ARCHITECTURE.md §8.1) comes before anything else the account does. */
  ONBOARDING_REQUIRED: 403,
  /** The presigned upload was never made, or has already been used. */
  UPLOAD_NOT_FOUND: 404,
  /** The uploaded file is not an accepted image, or breaks the size limits. */
  UPLOAD_INVALID: 422,
  /** The QR code belongs to another account (ARCHITECTURE.md §8.2). */
  UPLOAD_SESSION_ACCOUNT_MISMATCH: 403,
  /** The upload session ran out of time or was cancelled. */
  UPLOAD_SESSION_EXPIRED: 410,
  /** The QR code has been scanned already; a session is claimed once. */
  UPLOAD_SESSION_CLAIMED: 409,
  /** Showing an artwork in the public gallery needs `publicConsent: true` with the change. */
  PUBLIC_CONSENT_REQUIRED: 400,
  /** A Featured block points at a work the portfolio cannot show (not the owner's, private, unfinished). */
  PORTFOLIO_ARTWORK_UNAVAILABLE: 400,
  /** The username typed to confirm an account deletion is not the account's. */
  DELETION_CONFIRMATION_MISMATCH: 400,
  /** Creating a club needs a verified email address. */
  EMAIL_NOT_VERIFIED: 403,
  /** The owner hands the club over (transfer-ownership) before leaving it. */
  CLUB_OWNER_MUST_TRANSFER: 409,
  /** Ownership goes only to another active member of the club. */
  CLUB_TRANSFER_TARGET_INVALID: 400,
  /** The invite link's time is up. */
  CLUB_INVITE_EXPIRED: 410,
  /** A club admin revoked the invite link. */
  CLUB_INVITE_REVOKED: 410,
  /** The invite link has been used as many times as it allows. */
  CLUB_INVITE_EXHAUSTED: 410,
  /** The person is already an active member of the club. */
  CLUB_ALREADY_MEMBER: 409,
  /** The person was banned from the club; an invite does not bring them back. */
  CLUB_MEMBER_BANNED: 403,
  /** The club takes new members only through invite links. */
  CLUB_JOIN_INVITE_ONLY: 403,
  /** The person already asked to join this club and waits for an answer. */
  CLUB_JOIN_REQUEST_PENDING: 409,
  /** The join request was already answered or taken back. */
  CLUB_JOIN_REQUEST_CLOSED: 409,
  /** Only one's own finished work, shown on one's portfolio (not private), goes into a club's gallery. */
  CLUB_ARTWORK_NOT_ELIGIBLE: 400,
  /** A member keeps at most CLUB_ARTWORKS_PER_MEMBER works in one club's gallery. */
  CLUB_ARTWORK_LIMIT: 409,
  /** A post goes out with what readers need: an event needs its start time. */
  POST_INCOMPLETE: 400,
  /** A scheduled time has to be ahead, and at most a year ahead. */
  POST_SCHEDULE_INVALID: 400,
  /** The post's content is not one the editor makes (unknown nodes, unsafe links, too long). */
  POST_CONTENT_INVALID: 400,
  /** A competition goes out with its dates and what entrants need (ROADMAP 6.7). */
  COMPETITION_INCOMPLETE: 400,
  /** Entries open before the deadline, results come after it, all within a year. */
  COMPETITION_DATES_INVALID: 400,
  /** Published: entry conditions are fixed and the deadline only moves later; finished: nothing changes. */
  COMPETITION_LOCKED: 409,
  /** Entries are taken (and withdrawn) only while the competition is open. */
  COMPETITION_CLOSED: 409,
  /** The person has as many entries as the competition allows. */
  COMPETITION_ENTRY_LIMIT: 409,
  /** Only one's own finished, shown work, in an allowed technique, not entered already. */
  COMPETITION_ARTWORK_NOT_ELIGIBLE: 400,
  /** Judging and results wait for the deadline; finished competitions are not judged again. */
  COMPETITION_NOT_JUDGING: 409,
  /** A work entered in a running competition cannot be deleted; withdraw it first. */
  ARTWORK_IN_COMPETITION: 409,
  /** A live event goes out with what participants need: a time and the type's settings (ROADMAP 11.1). */
  LIVE_EVENT_INCOMPLETE: 400,
  /** Published: who it is for and when it is are fixed until cancelled; running or finished: nothing changes. */
  LIVE_EVENT_LOCKED: 409,
  /** Joining is open from publishing until the drawing starts, and leaving too. */
  LIVE_EVENT_CLOSED: 409,
  /** As many participants as the event takes. */
  LIVE_EVENT_FULL: 409,
  /** No event's lobby has this join code open. */
  LIVE_EVENT_CODE_INVALID: 404,
  /** Only those who joined send a work (ROADMAP 11.3). */
  LIVE_EVENT_NOT_JOINED: 403,
  /** The photo reached storage after the grace for photos was over. */
  LIVE_EVENT_SUBMISSION_LATE: 409,
  /** A work sent to a live event that is not over cannot be deleted. */
  ARTWORK_IN_LIVE_EVENT: 409,
  /** Only those who sent a work vote (ROADMAP 11.4, EVENTS.md §2). */
  LIVE_EVENT_NOT_SUBMITTED: 403,
  /** Nobody votes for their own work. */
  LIVE_EVENT_OWN_WORK: 403,
  /** The work is not on the stage now: its slide is over, not yet come, paused or taken off. */
  LIVE_EVENT_VOTE_CLOSED: 409,
  /** One vote per person for each work. */
  LIVE_EVENT_VOTE_DUPLICATE: 409,
  /** Results open once every slide has been shown, and are revealed one place at a time (ROADMAP 11.5). */
  LIVE_EVENT_RESULTS_NOT_READY: 409,
  /** One's own work, post, club or account cannot be reported. */
  REPORT_OWN_TARGET: 400,
  /** The report has been answered already. */
  REPORT_CLOSED: 409,
  /** A platform admin's own account, or another admin's, is not suspended from the panel. */
  ADMIN_TARGET_PROTECTED: 403,
  /** The club is not in the state this step starts from (approve a pending one, suspend an active one…). */
  CLUB_STATUS_CONFLICT: 409,
  /** A frame sent to the digitizer is not an image it takes, or is too large. */
  DIGITIZE_FRAME_INVALID: 422,
  /** The digitizer could not fetch a frame from storage (expired or missing presigned GET). */
  DIGITIZE_FRAME_UNAVAILABLE: 502,
  /** The digitizer could not upload its result (presigned PUT refused). */
  DIGITIZE_OUTPUT_FAILED: 502,
  /** Server digitization is not set up here, or the digitizer cannot be reached; the app digitizes on the phone. */
  DIGITIZER_UNAVAILABLE: 503,
  /** The accepted result is not the latest run (corners or settings changed since). */
  DIGITIZE_RUN_STALE: 409,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
} as const satisfies Record<string, number>;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** Narrows an unknown value (e.g. a parsed response) to a known error code. */
export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_STATUS, value);
}

/** The single error shape every endpoint responds with. */
export interface ErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details: Record<string, unknown>;
  };
}
