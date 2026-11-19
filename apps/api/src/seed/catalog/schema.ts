import {
  CLUB_ROLES,
  HANGINGS,
  LABEL_STYLES,
  MEDIUMS,
  PLATFORM_ROLES,
  POST_EXCERPT_MAX,
  POST_TITLE_MAX,
  POST_TYPES,
  SURFACES,
  usernameSchema,
  WALLS,
} from '@tuval/shared';
import { z } from 'zod';

/**
 * The seed catalog (ROADMAP 3.6): fictional artists, clubs, posts and
 * competitions, and the public-domain museum works they "own". Plain data,
 * checked here and in catalog.test.ts. Tables that do not exist yet (artworks,
 * clubs, posts, competitions) are written by the seeders of their own tasks.
 */

/** Seed e-mail addresses use the reserved `.test` TLD: they can never reach a real inbox. */
export const SEED_EMAIL_DOMAIN = 'ornek.test';

export const seedArtistSchema = z.object({
  username: usernameSchema,
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  title: z.string().min(1).max(60),
  bio: z.string().max(600),
  city: z.string().min(1).nullable(),
  school: z.string().min(1).nullable(),
  /** Self-declared under 18: drives the protective defaults (noindex, hidden fields). */
  isMinor: z.boolean(),
  platformRole: z.enum(PLATFORM_ROLES),
  portfolio: z.object({
    wall: z.enum(WALLS),
    hanging: z.enum(HANGINGS),
    label: z.enum(LABEL_STYLES),
  }),
});
export type SeedArtist = z.infer<typeof seedArtistSchema>;

export const SEED_MUSEUMS = ['aic', 'met'] as const;
export type SeedMuseum = (typeof SEED_MUSEUMS)[number];

/** Both museums release public-domain images under CC0 (AIC API terms, Met Open Access). */
export const SEED_LICENSE = 'CC0-1.0';

export const seedSourceSchema = z.object({
  museum: z.enum(SEED_MUSEUMS),
  objectId: z.number().int().positive(),
  /** As the museum titles it; the seed title is its Turkish translation. */
  originalTitle: z.string().min(1),
  originalArtist: z.string().min(1),
  /** As the museum dates it ("c. 1885"). */
  originalDate: z.string().min(1),
  license: z.literal(SEED_LICENSE),
});
export type SeedSource = z.infer<typeof seedSourceSchema>;

export const ARTWORK_VISIBILITIES = ['private', 'profile', 'public'] as const;

export const seedArtworkSchema = z.object({
  /** `{museum}-{objectId}`: also the file name under seed/assets/artworks. */
  key: z.string().regex(/^(aic|met)-\d+$/),
  owner: usernameSchema,
  title: z.string().min(1).max(120),
  year: z.number().int().min(2000).max(2100).nullable(),
  medium: z.enum(MEDIUMS),
  mediumNote: z.string().min(1).max(80).nullable(),
  surface: z.enum(SURFACES).nullable(),
  heightCm: z.number().positive().nullable(),
  widthCm: z.number().positive().nullable(),
  tags: z.array(z.string().min(1)).max(10),
  visibility: z.enum(ARTWORK_VISIBILITIES),
  /** Chosen by the platform editor for the home page wall (public works only). */
  featured: z.boolean().optional(),
  source: seedSourceSchema,
});
export type SeedArtwork = z.infer<typeof seedArtworkSchema>;

export const SCHOOL_TYPES = ['universite', 'lise', 'ortaokul', 'diger'] as const;
export const JOIN_POLICIES = ['invite_only', 'request', 'open'] as const;

export const seedClubSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  /** Fictional schools only: no real institution is named. */
  schoolName: z.string().min(1),
  schoolType: z.enum(SCHOOL_TYPES),
  city: z.string().min(1).nullable(),
  description: z.string().max(600),
  visibility: z.enum(['public', 'private']),
  joinPolicy: z.enum(JOIN_POLICIES),
  /** Artwork key whose image stands in as the cover (no stock photos in the seed). */
  coverArtwork: z.string().nullable(),
  members: z.array(z.object({ username: usernameSchema, role: z.enum(CLUB_ROLES) })).min(1),
});
export type SeedClub = z.infer<typeof seedClubSchema>;

/** Dates are days relative to the moment the seed runs, so "open" stays open. */
const dayOffset = z.number().int();

export const seedPostSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]+$/),
  /** null: platform editorial, written by a platform editor. */
  club: z.string().nullable(),
  author: usernameSchema,
  type: z.enum(POST_TYPES),
  title: z.string().min(1).max(POST_TITLE_MAX),
  excerpt: z.string().max(POST_EXCERPT_MAX),
  /**
   * Plain paragraphs and embedded works (`{ artwork: key }`, a public catalog work);
   * turned into Tiptap JSON by toTiptapDoc().
   */
  body: z.array(z.union([z.string().min(1), z.object({ artwork: z.string() })])).min(1),
  coverArtwork: z.string().nullable(),
  visibility: z.enum(['public', 'members']),
  status: z.enum(['published', 'scheduled']),
  /** Published N days ago (negative) or scheduled N days ahead (positive). */
  publishDay: dayOffset,
  featured: z.boolean(),
  event: z
    .object({ startsDay: dayOffset, endsDay: dayOffset, location: z.string().min(1) })
    .nullable(),
  /** Key of the competition a `competition` or `results` post presents. */
  competition: z.string().nullable(),
});
export type SeedPost = z.infer<typeof seedPostSchema>;
export type SeedPostBlock = SeedPost['body'][number];

export const COMPETITION_STATUSES = [
  'draft',
  'published',
  'judging',
  'results_published',
  'cancelled',
] as const;

export const seedCompetitionSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]+$/),
  club: z.string(),
  title: z.string().min(1).max(POST_TITLE_MAX),
  description: z.array(z.string().min(1)).min(1),
  rules: z.array(z.string().min(1)).min(1),
  prizes: z.string().nullable(),
  eligibility: z.enum(['club_members', 'all_users']),
  allowedMedia: z.array(z.enum(MEDIUMS)).nullable(),
  maxEntriesPerUser: z.number().int().positive(),
  startsDay: dayOffset,
  deadlineDay: dayOffset,
  resultsDay: dayOffset.nullable(),
  status: z.enum(COMPETITION_STATUSES),
  entriesVisibility: z.enum(['after_deadline', 'always', 'admins_only']),
  adminsCanEnter: z.boolean(),
  judges: z.array(usernameSchema).min(1),
  coverArtwork: z.string().nullable(),
  entries: z.array(
    z.object({
      artwork: z.string(),
      user: usernameSchema,
      statement: z.string().max(1000).nullable(),
      rank: z.number().int().positive().nullable(),
      award: z.string().nullable(),
    }),
  ),
});
export type SeedCompetition = z.infer<typeof seedCompetitionSchema>;
