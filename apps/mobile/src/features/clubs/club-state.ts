// What the club and competition screens offer, from what the API says (ROADMAP 8.7). The
// API decides every rule; these only pick the button and the words, as the web does.
import type { ClubDetail } from '@tuval/shared';

/** The one way in or out the club page offers the viewer. */
export type JoinAction =
  /** The owner, or a suspended club: nothing to offer. */
  | 'none'
  /** An open club: one press. */
  | 'join'
  /** A request club: ask, with an optional note. */
  | 'ask'
  /** Asked already; may take it back. */
  | 'pending'
  /** Only an invite link (or its QR code) lets one in. */
  | 'inviteOnly'
  | 'leave';

export function joinActionOf(
  club: Pick<ClubDetail, 'status' | 'joinPolicy' | 'viewer'>,
): JoinAction {
  const { role, joinRequest } = club.viewer;
  if (club.status === 'suspended' || role === 'owner') return 'none';
  if (role !== null) return 'leave';
  if (joinRequest === 'pending') return 'pending';
  if (club.joinPolicy === 'open') return 'join';
  if (club.joinPolicy === 'request') return 'ask';
  return 'inviteOnly';
}

/** Runs the club: its admins and owner (the web's "Kulübü yönet"). */
export function managesClub(club: Pick<ClubDetail, 'viewer'>): boolean {
  return club.viewer.role === 'owner' || club.viewer.role === 'admin';
}

export type JoinError = 'banned' | 'pending' | 'tooMany' | 'generic';

/**
 * Why joining, asking or leaving failed; null when the page is just out of date (joined
 * elsewhere, answered meanwhile), which a fresh read shows as it is.
 */
export function joinErrorOf(status: number, code: string | null): JoinError | null {
  if (code === 'CLUB_ALREADY_MEMBER' || status === 404) return null;
  if (code === 'CLUB_MEMBER_BANNED') return 'banned';
  if (code === 'CLUB_JOIN_REQUEST_PENDING') return 'pending';
  if (status === 429) return 'tooMany';
  return 'generic';
}

export type EnterError = 'limit' | 'closed' | 'notEligible' | 'generic';

export function enterErrorOf(code: string | null): EnterError {
  if (code === 'COMPETITION_ENTRY_LIMIT') return 'limit';
  if (code === 'COMPETITION_CLOSED') return 'closed';
  if (code === 'COMPETITION_ARTWORK_NOT_ELIGIBLE') return 'notEligible';
  return 'generic';
}

export interface Remaining {
  days: number;
  hours: number;
  minutes: number;
}

/** Time left until `deadline`, whole minutes rounded down; null once it has passed. */
export function remainingUntil(deadline: string, now: Date = new Date()): Remaining | null {
  const left = new Date(deadline).getTime() - now.getTime();
  if (!(left > 0)) return null;
  const minutes = Math.floor(left / 60_000);
  return {
    days: Math.floor(minutes / (24 * 60)),
    hours: Math.floor((minutes % (24 * 60)) / 60),
    minutes: minutes % 60,
  };
}
