import { z } from 'zod';

import { CLUB_ROLES, PLATFORM_ROLES, USER_STATUSES } from '../permissions';
import { portfolioDataSchema, wallSchema } from '../portfolio/schema';
import { usernameSchema } from '../username';
import { signupConsentsSchema } from './auth';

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
export const PROFILE_TITLE_MAX = 80;

export const updateProfileSchema = z
  .object({
    firstName: z.string().trim().min(1).max(60),
    lastName: z.string().trim().max(60),
    title: clearableText(PROFILE_TITLE_MAX),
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
  /** Public URL of the processed avatar; null until one is uploaded. */
  avatarUrl: z.url().nullable(),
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
    /** When a pending deletion takes effect; null unless `status` is 'pending_deletion'. */
    deletesAt: z.iso.datetime().nullable(),
  }),
  profile: ownProfileSchema,
  portfolio: z.object({ status: z.enum(['draft', 'published']), wall: wallSchema }),
  /** True until the mandatory declarations (terms, privacy notice) are on record. */
  consentsPending: z.boolean(),
  /** False until the welcome step (/hosgeldin) has been completed. */
  onboarded: z.boolean(),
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
 * POST /me/onboarding: the welcome step. Confirming a different username uses the free
 * first change. `consents` is required while `consentsPending` is true (Google sign-ups)
 * and ignored afterwards.
 */
export const onboardingSchema = z.object({
  username: usernameSchema,
  title: clearableText(PROFILE_TITLE_MAX).optional(),
  wall: wallSchema,
  consents: signupConsentsSchema.optional(),
});

export type OnboardingInput = z.infer<typeof onboardingSchema>;

/**
 * The welcome form as web and app show it. The declarations are validated only while
 * `needsConsents` is true. Error messages are keys the UI translates.
 */
export const welcomeFormSchema = z
  .object({
    username: z
      .string()
      .trim()
      .transform((value) => value.toLocaleLowerCase('tr-TR'))
      .pipe(usernameSchema),
    title: z.string().trim().max(PROFILE_TITLE_MAX, 'TITLE_TOO_LONG'),
    wall: wallSchema,
    needsConsents: z.boolean(),
    acceptTerms: z.boolean(),
    acceptPrivacy: z.boolean(),
    isMinor: z.boolean(),
    guardianConsent: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (!value.needsConsents) return;
    if (!value.acceptTerms) {
      ctx.addIssue({ code: 'custom', path: ['acceptTerms'], message: 'mustAccept' });
    }
    if (!value.acceptPrivacy) {
      ctx.addIssue({ code: 'custom', path: ['acceptPrivacy'], message: 'mustAccept' });
    }
    if (value.isMinor && !value.guardianConsent) {
      ctx.addIssue({ code: 'custom', path: ['guardianConsent'], message: 'guardianRequired' });
    }
  });

export type WelcomeFormValues = z.input<typeof welcomeFormSchema>;
export type WelcomeFormOutput = z.output<typeof welcomeFormSchema>;

/** Turns the validated form into the POST /me/onboarding body. */
export function onboardingInputFrom(form: WelcomeFormOutput): OnboardingInput {
  return {
    username: form.username,
    title: form.title === '' ? null : form.title,
    wall: form.wall,
    ...(form.needsConsents
      ? {
          consents: {
            acceptTerms: true,
            acceptPrivacy: true,
            isMinor: form.isMinor,
            ...(form.isMinor ? { guardianConsent: true } : {}),
          },
        }
      : {}),
  };
}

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
  avatarUrl: z.url().nullable(),
  /** The portfolio's wall colour (DESIGN.md §2.3); the page is painted with it. */
  wall: wallSchema,
  /** Blocks and page settings (wall, hanging, label style), read through migratePortfolio. */
  portfolio: portfolioDataSchema,
  /** Share image: the first shown work's 1200×630 `og` variant, else null. */
  ogImageUrl: z.url().nullable(),
  /** Ask search engines not to index this profile. */
  noindex: z.boolean(),
  /** True when the viewer is the owner. */
  isOwner: z.boolean(),
});

export type PublicProfile = z.infer<typeof publicProfileSchema>;

/** GET / PUT /me/portfolio: the owner's blocks and page settings, and whether the page is public. */
export const ownPortfolioSchema = z.object({
  data: portfolioDataSchema,
  status: z.enum(['draft', 'published']),
  publishedAt: z.iso.datetime().nullable(),
});
export type OwnPortfolio = z.infer<typeof ownPortfolioSchema>;
