import { z } from 'zod';

import { SEED_LICENSE, type SeedMuseum } from './catalog';

/**
 * Museum open-access APIs (ARCHITECTURE.md §14): what the seed needs from them
 * is whether a work is still public domain, its attribution, and image URLs.
 */

/** Sent with every request; AIC asks for an identifying header. No personal data. */
export const SEED_USER_AGENT = 'tuval-seed (development seed script)';

export interface MuseumRecord {
  publicDomain: boolean;
  title: string;
  artist: string | null;
  date: string | null;
  creditLine: string | null;
  /** The work's page on the museum site. */
  pageUrl: string;
  /** Image URLs, best first; later ones are fallbacks. */
  imageUrls: string[];
  license: typeof SEED_LICENSE;
}

const AIC_API = 'https://api.artic.edu/api/v1/artworks';
const AIC_FIELDS = 'id,title,artist_title,date_display,credit_line,is_public_domain,image_id';
/**
 * IIIF size requests, best first. AIC's server accepts only some sizes: the
 * 3000 px bounding box (never upscaled) for public-domain works, then the
 * documented fixed widths, which fail for images narrower than the width.
 */
const AIC_IMAGE_SIZES = ['!3000,3000', '1686,', '843,'] as const;

const MET_API = 'https://collectionapi.metmuseum.org/public/collection/v1/objects';

const blankToNull = (value: string | null | undefined) =>
  value === undefined || value === null || value.trim() === '' ? null : value.trim();

const aicResponseSchema = z.object({
  data: z.object({
    id: z.number(),
    title: z.string(),
    artist_title: z.string().nullish(),
    date_display: z.string().nullish(),
    credit_line: z.string().nullish(),
    is_public_domain: z.boolean(),
    image_id: z.string().nullish(),
  }),
  config: z.object({ iiif_url: z.url() }),
});

const metResponseSchema = z.object({
  objectID: z.number(),
  isPublicDomain: z.boolean(),
  title: z.string(),
  artistDisplayName: z.string().nullish(),
  objectDate: z.string().nullish(),
  creditLine: z.string().nullish(),
  objectURL: z.string(),
  primaryImage: z.string(),
  primaryImageSmall: z.string().nullish(),
});

export function metadataUrl(museum: SeedMuseum, objectId: number): string {
  return museum === 'aic'
    ? `${AIC_API}/${objectId}?fields=${AIC_FIELDS}`
    : `${MET_API}/${objectId}`;
}

export function parseAic(json: unknown): MuseumRecord {
  const { data, config } = aicResponseSchema.parse(json);
  const imageUrls = data.image_id
    ? AIC_IMAGE_SIZES.map(
        (size) => `${config.iiif_url}/${data.image_id}/full/${size}/0/default.jpg`,
      )
    : [];
  return {
    publicDomain: data.is_public_domain,
    title: data.title,
    artist: blankToNull(data.artist_title),
    date: blankToNull(data.date_display),
    creditLine: blankToNull(data.credit_line),
    pageUrl: `https://www.artic.edu/artworks/${data.id}`,
    imageUrls,
    license: SEED_LICENSE,
  };
}

export function parseMet(json: unknown): MuseumRecord {
  const object = metResponseSchema.parse(json);
  const imageUrls = [object.primaryImage, object.primaryImageSmall].flatMap((url) => {
    const value = blankToNull(url);
    return value ? [value] : [];
  });
  return {
    publicDomain: object.isPublicDomain,
    title: object.title,
    artist: blankToNull(object.artistDisplayName),
    date: blankToNull(object.objectDate),
    creditLine: blankToNull(object.creditLine),
    pageUrl: object.objectURL,
    imageUrls,
    license: SEED_LICENSE,
  };
}

export function parseMuseumRecord(museum: SeedMuseum, json: unknown): MuseumRecord {
  return museum === 'aic' ? parseAic(json) : parseMet(json);
}
