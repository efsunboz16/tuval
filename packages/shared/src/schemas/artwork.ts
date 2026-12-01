import { z } from 'zod';

import { isPosition, POSITION_MAX_LENGTH } from '../position';
import { paginatedSchema, paginationQuerySchema } from './common';

/** Techniques (ARCHITECTURE.md §5.4). Display names live in the apps' i18n files. */
export const MEDIUMS = [
  'yagli_boya',
  'akrilik',
  'suluboya',
  'guaj',
  'karakalem',
  'kalem',
  'murekkep',
  'pastel',
  'kolaj',
  'karisik',
  'dijital',
  'diger',
] as const;
export type Medium = (typeof MEDIUMS)[number];

/** What the work is made on (ARCHITECTURE.md §5.4). */
export const SURFACES = ['tuval', 'kagit', 'karton', 'ahsap', 'diger'] as const;
export type Surface = (typeof SURFACES)[number];

/** Pre-made widths (ARCHITECTURE.md §8.3). `og` is not listed: it is never shown in a page. */
export const ARTWORK_VARIANT_WIDTHS = [320, 640, 1280, 2048] as const;
export const ARTWORK_IMAGE_FORMATS = ['avif', 'webp'] as const;

const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

/** One pre-made file of an artwork image. `width` is the real pixel width (a small original may be narrower than its variant name). */
export const artworkVariantSchema = z.object({
  width: z.number().int().positive(),
  format: z.enum(ARTWORK_IMAGE_FORMATS),
  url: z.url(),
});
export type ArtworkVariant = z.infer<typeof artworkVariantSchema>;

/** Everything needed to draw an artwork without layout shift (DESIGN.md §6, ArtworkImage). */
export const artworkImageSchema = z.object({
  /** width / height of the digitised image. */
  aspectRatio: z.number().positive(),
  /** Base64 ThumbHash of the image; drawn while the real file loads. */
  thumbhash: z.string().nullable(),
  dominantColor: hexColor.nullable(),
  variants: z.array(artworkVariantSchema).min(1),
});
export type ArtworkImageData = z.infer<typeof artworkImageSchema>;

/** The artist as an artwork card shows them. */
export const artworkArtistSchema = z.object({
  username: z.string(),
  firstName: z.string(),
  lastName: z.string(),
});

/**
 * An artwork as walls, wall labels and the lightbox need it: the public summary
 * the artwork endpoints return (ROADMAP 4.2). Dimensions are in cm, height first.
 */
export const artworkSummarySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  year: z.number().int().nullable(),
  medium: z.enum(MEDIUMS),
  /** Free text that replaces the composed technique line ("Kâğıt üzerine suluboya"). */
  mediumNote: z.string().nullable(),
  surface: z.enum(SURFACES).nullable(),
  heightCm: z.number().positive().nullable(),
  widthCm: z.number().positive().nullable(),
  depthCm: z.number().positive().nullable(),
  artist: artworkArtistSchema,
  image: artworkImageSchema,
});
export type ArtworkSummary = z.infer<typeof artworkSummarySchema>;

/** GET /profiles/:username/artworks: the works a portfolio shows, in the artist's order. */
export const profileArtworksPageSchema = paginatedSchema(artworkSummarySchema);
export type ProfileArtworksPage = z.infer<typeof profileArtworksPageSchema>;

// ---------------------------------------------------------------------------
// Writing artworks (ROADMAP 4.2, ARCHITECTURE.md §5.4, §7, §8.3)

/** Who can see an artwork: only the owner, the portfolio's visitors, or also the public gallery. */
export const ARTWORK_VISIBILITIES = ['private', 'profile', 'public'] as const;
export type ArtworkVisibility = (typeof ARTWORK_VISIBILITIES)[number];

export const ARTWORK_STATUSES = ['draft', 'uploading', 'processing', 'ready', 'failed'] as const;
export type ArtworkStatus = (typeof ARTWORK_STATUSES)[number];

/** The app sends a digitised JPEG (HEIC is converted on the device); PNG for flat scans. */
export const ARTWORK_UPLOAD_TYPES = ['image/jpeg', 'image/png'] as const;
export type ArtworkUploadType = (typeof ARTWORK_UPLOAD_TYPES)[number];

export const ARTWORK_MAX_BYTES = 25 * 1024 * 1024;
export const ARTWORK_MAX_PIXELS = 40_000_000;
export const ARTWORK_TITLE_MAX = 120;
export const ARTWORK_DESCRIPTION_MAX = 2000;
export const ARTWORK_MEDIUM_NOTE_MAX = 120;
export const ARTWORK_TAGS_MAX = 10;
export const ARTWORK_TAG_MAX = 32;
/** Largest height, width or depth in cm (a 100 m mural is still a number, not an error). */
export const ARTWORK_DIMENSION_MAX = 10_000;

const trimmed = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable();

/** Centimetres with at most one decimal (a ruler's millimetre). */
const dimension = z
  .number()
  .positive()
  .max(ARTWORK_DIMENSION_MAX)
  .refine((value) => Math.abs(value * 10 - Math.round(value * 10)) < 1e-6, {
    message: 'At most one decimal',
  })
  .nullable();

const year = z
  .number()
  .int()
  .min(1000)
  .refine((value) => value <= new Date().getFullYear(), { message: 'Not in the future' })
  .nullable();

/** Tags compare in lowercase Turkish ("İzmir" and "izmir" are one tag); single spaces inside. */
export const artworkTagSchema = z
  .string()
  .transform((value) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR'))
  .pipe(z.string().min(1).max(ARTWORK_TAG_MAX));

export const artworkTagsSchema = z
  .array(artworkTagSchema)
  .transform((tags) => [...new Set(tags)])
  .pipe(z.array(z.string()).max(ARTWORK_TAGS_MAX));

/** The wall label fields an artist fills in; shared by the draft and the edit form. */
export const artworkMetadataSchema = z.object({
  title: trimmed(ARTWORK_TITLE_MAX),
  description: optionalText(ARTWORK_DESCRIPTION_MAX).optional(),
  year: year.optional(),
  medium: z.enum(MEDIUMS),
  mediumNote: optionalText(ARTWORK_MEDIUM_NOTE_MAX).optional(),
  surface: z.enum(SURFACES).nullable().optional(),
  heightCm: dimension.optional(),
  widthCm: dimension.optional(),
  depthCm: dimension.optional(),
  tags: artworkTagsSchema.optional(),
});
export type ArtworkMetadata = z.infer<typeof artworkMetadataSchema>;

/** The file the app is about to upload, as it measured it. The API checks it again after the upload. */
export const artworkFileSchema = z
  .object({
    mime: z.enum(ARTWORK_UPLOAD_TYPES),
    bytes: z.number().int().min(1).max(ARTWORK_MAX_BYTES),
    width: z.number().int().min(1).max(20_000),
    height: z.number().int().min(1).max(20_000),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .refine((file) => file.width * file.height <= ARTWORK_MAX_PIXELS, {
    message: 'Too many pixels',
    path: ['width'],
  });
export type ArtworkFile = z.infer<typeof artworkFileSchema>;

/** A burst's frames after the first (ROADMAP 9.6b): a raw photo's, for removing glare. */
export const ARTWORK_EXTRA_FRAMES_MAX = 2;

/** POST /artworks/drafts */
export const artworkDraftSchema = artworkMetadataSchema.extend({
  visibility: z.enum(ARTWORK_VISIBILITIES).default('profile'),
  /** Must be true when `visibility` is 'public' (checked by the API: PUBLIC_CONSENT_REQUIRED). */
  publicConsent: z.boolean().optional(),
  file: artworkFileSchema,
  /**
   * 'digitized': `file` is the finished image (corners and perspective done on the phone).
   * 'raw': `file` is the photo itself; the server digitizes it and the artist reviews the
   * result before it is processed (ROADMAP 9.4, DIGITIZATION.md §5).
   */
  source: z.enum(['digitized', 'raw']).default('digitized'),
  /**
   * A burst's other frames, taken a little apart so a reflection moves (ROADMAP 9.6b): only
   * with `source: 'raw'` and JPEG. `file` stays the photo; these only lend the server what
   * its glare hides, and one that does not arrive is left out, not an error.
   */
  extraFrames: z.array(artworkFileSchema).max(ARTWORK_EXTRA_FRAMES_MAX).default([]),
  /** The web's QR session the phone is uploading for (ROADMAP 7.1); it must be claimed. */
  uploadSessionId: z.uuid().optional(),
});
export type ArtworkDraftInput = z.infer<typeof artworkDraftSchema>;

/** PATCH /artworks/:id: any subset of the label, and the visibility. */
export const artworkUpdateSchema = artworkMetadataSchema.partial().extend({
  visibility: z.enum(ARTWORK_VISIBILITIES).optional(),
  /** Must be true when `visibility` is set to 'public'. */
  publicConsent: z.boolean().optional(),
});
export type ArtworkUpdateInput = z.infer<typeof artworkUpdateSchema>;

/** PUT /me/artworks/order: new places for the moved works only. */
export const ARTWORK_ORDER_MAX = 100;
export const artworkOrderSchema = z
  .array(
    z.object({
      artworkId: z.uuid(),
      position: z.string().min(1).max(POSITION_MAX_LENGTH).refine(isPosition, 'Not a position'),
    }),
  )
  .min(1)
  .max(ARTWORK_ORDER_MAX)
  .refine((items) => new Set(items.map((item) => item.artworkId)).size === items.length, {
    message: 'Each artwork once',
  });
export type ArtworkOrderInput = z.infer<typeof artworkOrderSchema>;

/** An artwork as its owner manages it: every field, whatever its state. */
export const ownArtworkSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  year: z.number().int().nullable(),
  medium: z.enum(MEDIUMS),
  mediumNote: z.string().nullable(),
  surface: z.enum(SURFACES).nullable(),
  heightCm: z.number().nullable(),
  widthCm: z.number().nullable(),
  depthCm: z.number().nullable(),
  tags: z.array(z.string()),
  visibility: z.enum(ARTWORK_VISIBILITIES),
  status: z.enum(ARTWORK_STATUSES),
  position: z.string(),
  /** Null until the image has been processed. */
  image: artworkImageSchema.nullable(),
  likeCount: z.number().int(),
  publicConsentAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type OwnArtwork = z.infer<typeof ownArtworkSchema>;

/** A one-off presigned PUT for the artwork's image (same shape as profile media). */
export const artworkUploadSchema = z.object({
  key: z.string(),
  url: z.url(),
  method: z.literal('PUT'),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});
export type ArtworkUpload = z.infer<typeof artworkUploadSchema>;

/** Response of POST /artworks/drafts. */
export const artworkDraftTicketSchema = z.object({
  artwork: ownArtworkSchema,
  upload: artworkUploadSchema,
  /** One PUT per `extraFrames` entry, in order; empty without a burst. */
  frameUploads: z.array(artworkUploadSchema),
});
export type ArtworkDraftTicket = z.infer<typeof artworkDraftTicketSchema>;

/** GET /artworks/:id for visitors: the summary plus the detail page fields. */
/** A placing in a competition, as a badge on the work's page (ROADMAP 6.7). */
export const artworkAwardSchema = z.object({
  competitionSlug: z.string(),
  competitionTitle: z.string(),
  award: z.string(),
  rank: z.number().int(),
});
export type ArtworkAward = z.infer<typeof artworkAwardSchema>;

export const artworkDetailSchema = artworkSummarySchema.extend({
  description: z.string().nullable(),
  tags: z.array(z.string()),
  wallTint: hexColor.nullable(),
  palette: z.array(hexColor),
  likeCount: z.number().int(),
  likedByMe: z.boolean(),
  publishedAt: z.iso.datetime().nullable(),
  isOwner: z.boolean(),
  /** Share image (1200×630, the work on its wall tint); null while the work is private. */
  ogImageUrl: z.url().nullable(),
  /** Ask search engines not to index the page: the artist is a minor or not published. */
  noindex: z.boolean(),
  /** Placings in competitions whose results are out, best first. */
  awards: z.array(artworkAwardSchema),
  /**
   * The live event it was sent to (EVENTS.md §7), for those who may see the event; `rank`
   * once it is finished and the work is among the first five (ROADMAP 11.5).
   */
  liveEvent: z
    .object({ slug: z.string(), title: z.string(), rank: z.number().int().nullable() })
    .nullable(),
  /** In the platform's "seçki" (ROADMAP 6.9). */
  featured: z.boolean(),
});
export type ArtworkDetail = z.infer<typeof artworkDetailSchema>;

/** Response of POST/DELETE /artworks/:id/like. */
export const artworkLikeSchema = z.object({
  liked: z.boolean(),
  likeCount: z.number().int(),
});
export type ArtworkLike = z.infer<typeof artworkLikeSchema>;

/** GET /me/artworks: the owner's works in portfolio order, whatever their visibility or state. */
export const ownArtworksPageSchema = paginatedSchema(ownArtworkSchema);
export type OwnArtworksPage = z.infer<typeof ownArtworksPageSchema>;

// ---------------------------------------------------------------------------
// Public gallery (ROADMAP 5.4, ARCHITECTURE.md §7: GET /artworks)

/** How the gallery is ordered: newest first, most liked first, or the editors' choices only. */
export const GALLERY_SORTS = ['recent', 'popular', 'featured'] as const;
export type GallerySort = (typeof GALLERY_SORTS)[number];

/** GET /artworks query: `?medium=&tag=&sort=&cursor=&limit=`. */
export const galleryQuerySchema = paginationQuerySchema.extend({
  medium: z.enum(MEDIUMS).optional(),
  /** Folded like stored tags, so `?tag=İzmir` finds works tagged "izmir". */
  tag: artworkTagSchema.optional(),
  sort: z.enum(GALLERY_SORTS).default('recent'),
});
export type GalleryQuery = z.infer<typeof galleryQuerySchema>;

/** GET /artworks: a page of the public gallery. */
export const galleryPageSchema = paginatedSchema(artworkSummarySchema);
export type GalleryPage = z.infer<typeof galleryPageSchema>;
