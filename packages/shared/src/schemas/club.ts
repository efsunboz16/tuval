import { z } from 'zod';

import {
  CLUB_JOIN_POLICIES,
  CLUB_MEMBER_STATUSES,
  CLUB_ROLES,
  CLUB_STATUSES,
  CLUB_VISIBILITIES,
} from '../permissions';
import { normalize } from '../text';
import { paginatedSchema, paginationQuerySchema } from './common';
import { searchTextQuerySchema } from './search';

// School art clubs (ARCHITECTURE.md §5.6, §7; ROADMAP 6.1).

/** Display names live in the apps' i18n files. */
export const SCHOOL_TYPES = ['universite', 'lise', 'ortaokul', 'diger'] as const;
export type SchoolType = (typeof SCHOOL_TYPES)[number];

export const CLUB_NAME_MAX = 80;
export const CLUB_SCHOOL_NAME_MAX = 120;
export const CLUB_CITY_MAX = 80;
export const CLUB_DESCRIPTION_MAX = 2000;

/** Optional free text: trimmed; an empty string or null clears the field. */
const clearableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => (value === '' ? null : value));

const clubFields = {
  name: z.string().trim().min(2).max(CLUB_NAME_MAX),
  schoolName: z.string().trim().min(2).max(CLUB_SCHOOL_NAME_MAX),
  schoolType: z.enum(SCHOOL_TYPES),
  city: clearableText(CLUB_CITY_MAX),
  description: clearableText(CLUB_DESCRIPTION_MAX),
  visibility: z.enum(CLUB_VISIBILITIES),
  joinPolicy: z.enum(CLUB_JOIN_POLICIES),
};

/** POST /clubs. The creator becomes its owner. */
export const createClubSchema = z.object({
  ...clubFields,
  city: clubFields.city.optional().default(null),
  description: clubFields.description.optional().default(null),
  visibility: clubFields.visibility.default('public'),
  joinPolicy: clubFields.joinPolicy.default('invite_only'),
});
export type CreateClubInput = z.infer<typeof createClubSchema>;

/** PATCH /clubs/:slug: every field optional, at least one present. The slug never changes. */
export const updateClubSchema = z
  .object(clubFields)
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });
export type UpdateClubInput = z.infer<typeof updateClubSchema>;

/** A club in a list: the directory, search, a person's clubs. */
export const clubSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  schoolName: z.string(),
  schoolType: z.enum(SCHOOL_TYPES),
  city: z.string().nullable(),
  /** Public URL of the logo; null until one is uploaded. */
  logoUrl: z.url().nullable(),
  memberCount: z.number().int().min(0),
  /** A platform admin vouched for it. */
  verified: z.boolean(),
});
export type ClubSummary = z.infer<typeof clubSummarySchema>;

/** GET /clubs/:slug */
export const clubDetailSchema = clubSummarySchema.extend({
  id: z.uuid(),
  description: z.string().nullable(),
  coverUrl: z.url().nullable(),
  visibility: z.enum(CLUB_VISIBILITIES),
  joinPolicy: z.enum(CLUB_JOIN_POLICIES),
  /** Anyone but members and platform admins only ever sees `active`. */
  status: z.enum(CLUB_STATUSES),
  createdAt: z.iso.datetime(),
  /**
   * The viewer's place in the club: their role while a member, else null; and whether
   * they have asked to join and wait for an answer (ROADMAP 6.4).
   */
  viewer: z.object({
    role: z.enum(CLUB_ROLES).nullable(),
    joinRequest: z.enum(['pending']).nullable(),
  }),
});
export type ClubDetail = z.infer<typeof clubDetailSchema>;

/** Optional free-text filter: blank is no filter. */
const optionalFilter = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

/** GET /clubs: the directory (active, public clubs). */
export const clubsQuerySchema = paginationQuerySchema.extend({
  q: optionalFilter(searchTextQuerySchema),
  /** Matched whole, as `normalize` folds it: "İzmir" finds "izmir". */
  city: optionalFilter(z.string().max(CLUB_CITY_MAX).transform(normalize).pipe(z.string().min(1))),
  schoolType: optionalFilter(z.enum(SCHOOL_TYPES)),
});
export type ClubsQuery = z.infer<typeof clubsQuerySchema>;

export const clubsPageSchema = paginatedSchema(clubSummarySchema);
export type ClubsPage = z.infer<typeof clubsPageSchema>;

/** A member as the club's member list shows them. Never an email. */
export const clubMemberSchema = z.object({
  userId: z.uuid(),
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  title: z.string().nullable(),
  avatarUrl: z.url().nullable(),
  role: z.enum(CLUB_ROLES),
  joinedAt: z.iso.datetime(),
});
export type ClubMember = z.infer<typeof clubMemberSchema>;

/** GET /clubs/:slug/members: owner first, then by role, then by who joined first. */
export const clubMembersPageSchema = paginatedSchema(clubMemberSchema);
export type ClubMembersPage = z.infer<typeof clubMembersPageSchema>;

/**
 * `?status=banned` lists the people banned from the club, for its admins and owner
 * (ROADMAP 6.4); without it, the active members.
 */
export const clubMembersQuerySchema = paginationQuerySchema.extend({
  status: z.enum(CLUB_MEMBER_STATUSES).default('active'),
});
export type ClubMembersQuery = z.infer<typeof clubMembersQuerySchema>;

/** Roles given by PATCH /clubs/:slug/members/:userId; the owner changes only by transfer. */
export const ASSIGNABLE_CLUB_ROLES = ['admin', 'editor', 'member'] as const;
export type AssignableClubRole = (typeof ASSIGNABLE_CLUB_ROLES)[number];

export const updateClubMemberSchema = z.object({ role: z.enum(ASSIGNABLE_CLUB_ROLES) });
export type UpdateClubMemberInput = z.infer<typeof updateClubMemberSchema>;

/** DELETE /clubs/:slug/members/:userId: `?ban=true` keeps them out; on a banned person it lifts the ban. */
export const removeClubMemberQuerySchema = z.object({
  ban: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});

/** POST /clubs/:slug/transfer-ownership. The old owner stays on as an admin. */
export const transferOwnershipSchema = z.object({ toUserId: z.uuid() });
export type TransferOwnershipInput = z.infer<typeof transferOwnershipSchema>;
