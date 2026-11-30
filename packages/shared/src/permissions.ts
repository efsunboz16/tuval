// Role and status constants. The API enforces permissions; clients use these only
// to decide what to show.

export const PLATFORM_ROLES = ['user', 'editor', 'admin'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/** Highest authority first. */
export const CLUB_ROLES = ['owner', 'admin', 'editor', 'member'] as const;
export type ClubRole = (typeof CLUB_ROLES)[number];

export const USER_STATUSES = ['active', 'suspended', 'pending_deletion'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** `pending`: waiting for a platform admin (CLUB_REQUIRES_APPROVAL); `suspended`: stopped by one. */
export const CLUB_STATUSES = ['pending', 'active', 'suspended'] as const;
export type ClubStatus = (typeof CLUB_STATUSES)[number];

/** `private`: left out of the directory and search; only its members see the page. */
export const CLUB_VISIBILITIES = ['public', 'private'] as const;
export type ClubVisibility = (typeof CLUB_VISIBILITIES)[number];

export const CLUB_JOIN_POLICIES = ['invite_only', 'request', 'open'] as const;
export type ClubJoinPolicy = (typeof CLUB_JOIN_POLICIES)[number];

export const CLUB_MEMBER_STATUSES = ['active', 'banned'] as const;

export const JOIN_REQUEST_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type JoinRequestStatus = (typeof JOIN_REQUEST_STATUSES)[number];

/** A work in a club's gallery; `pending` is kept for clubs that will vet additions later. */
export const CLUB_ARTWORK_STATUSES = ['approved', 'pending'] as const;
export type ClubArtworkStatus = (typeof CLUB_ARTWORK_STATUSES)[number];
export type ClubMemberStatus = (typeof CLUB_MEMBER_STATUSES)[number];

/** Whether `role` stands strictly above `other` (owner > admin > editor > member). */
export function clubRoleAbove(role: ClubRole, other: ClubRole): boolean {
  return CLUB_ROLES.indexOf(role) < CLUB_ROLES.indexOf(other);
}

/** Competitions (ROADMAP 6.7): who may enter. */
export const COMPETITION_ELIGIBILITIES = ['club_members', 'all_users'] as const;
export type CompetitionEligibility = (typeof COMPETITION_ELIGIBILITIES)[number];

/** Live events (ROADMAP 11.1, docs/EVENTS.md §2): who sees one and may join it. */
export const LIVE_EVENT_AUDIENCES = ['club_members', 'all_users'] as const;
export type LiveEventAudience = (typeof LIVE_EVENT_AUDIENCES)[number];
