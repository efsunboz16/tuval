import { z } from 'zod';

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
