// Role and status constants. The API enforces permissions; clients use these only
// to decide what to show.

export const PLATFORM_ROLES = ['user', 'editor', 'admin'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/** Highest authority first. */
export const CLUB_ROLES = ['owner', 'admin', 'editor', 'member'] as const;
export type ClubRole = (typeof CLUB_ROLES)[number];

export const USER_STATUSES = ['active', 'suspended', 'pending_deletion'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
