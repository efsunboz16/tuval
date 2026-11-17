import { z } from 'zod';

import { CLUB_ROLES, PLATFORM_ROLES, USER_STATUSES } from '../permissions';
import { usernameSchema } from '../username';

export const PROFILE_BIO_MAX = 600;
export const PROFILE_LINKS_MAX = 6;
/** A username can be changed once per this many days (the first change is free). */
export const USERNAME_CHANGE_INTERVAL_DAYS = 30;

export const profileLinkSchema = z.object({
  label: z.string().trim().min(1).max(40),
  url: z.url({ protocol: /^https$/ }).max(300),
});

export type ProfileLink = z.infer<typeof profileLinkSchema>;

/** Optional free text: trimmed; an empty string or null clears the field. */
const clearableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === '' ? null : value));

/** PATCH /me/profile: every field is optional, but at least one must be present. */
export const updateProfileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(60),
    lastName: z.string().trim().max(60),
    title: clearableText(80),
    bio: clearableText(PROFILE_BIO_MAX),
    city: clearableText(80),
    school: clearableText(120),
    links: z.array(profileLinkSchema).max(PROFILE_LINKS_MAX),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

/** The signed-in user's own profile. Never used for other people's profiles. */
export const ownProfileSchema = z.object({
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  title: z.string().nullable(),
  bio: z.string().nullable(),
  city: z.string().nullable(),
  school: z.string().nullable(),
  links: z.array(profileLinkSchema),
  isMinor: z.boolean(),
  /** ISO timestamp from which the username may be changed again; null when it can be changed now. */
  usernameChangeAvailableAt: z.iso.datetime().nullable(),
});

export type OwnProfile = z.infer<typeof ownProfileSchema>;

export const clubMembershipSchema = z.object({
  slug: z.string(),
  name: z.string(),
  role: z.enum(CLUB_ROLES),
});

/** GET /me */
export const meSchema = z.object({
  user: z.object({
    id: z.uuid(),
    email: z.email(),
    emailVerified: z.boolean(),
    platformRole: z.enum(PLATFORM_ROLES),
    status: z.enum(USER_STATUSES),
  }),
  profile: ownProfileSchema,
  portfolio: z.object({ status: z.enum(['draft', 'published']) }),
  /** True until the mandatory declarations (terms, privacy notice) are on record. */
  consentsPending: z.boolean(),
  clubs: z.array(clubMembershipSchema),
  unreadNotifications: z.number().int().min(0),
});

export type Me = z.infer<typeof meSchema>;

export const USERNAME_UNAVAILABLE_REASONS = ['invalid', 'reserved', 'taken'] as const;

/** GET /me/username-available */
export const usernameAvailabilitySchema = z.object({
  /** The value that was checked, after lowercasing and trimming. */
  username: z.string(),
  available: z.boolean(),
  reason: z.enum(USERNAME_UNAVAILABLE_REASONS).nullable(),
  /** A free alternative when the requested name is reserved or taken. */
  suggestion: z.string().nullable(),
});

export type UsernameAvailability = z.infer<typeof usernameAvailabilitySchema>;

/** PATCH /me/username */
export const changeUsernameSchema = z.object({ username: usernameSchema });

/**
 * What anyone may see of a profile. No email, no internal fields. For profiles
 * declared as under 18, city, school and links are withheld and `noindex` is set.
 */
export const publicProfileSchema = z.object({
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  title: z.string().nullable(),
  bio: z.string().nullable(),
  city: z.string().nullable(),
  school: z.string().nullable(),
  links: z.array(profileLinkSchema),
  /** Ask search engines not to index this profile. */
  noindex: z.boolean(),
  /** True when the viewer is the owner. */
  isOwner: z.boolean(),
});

export type PublicProfile = z.infer<typeof publicProfileSchema>;
