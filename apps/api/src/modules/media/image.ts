import { POST_COVER_SIZE, type ClubMediaPurpose, type ProfileMediaPurpose } from '@tuval/shared';
import sharp from 'sharp';

/** Larger inputs are refused before decoding (decompression bombs). Same cap as artworks. */
export const MAX_INPUT_PIXELS = 40_000_000;

/** Profile images are the one place cropping is allowed (CLAUDE.md: artworks never are). */
const OUTPUT = {
  avatar: { width: 512, height: 512 },
  cover: { width: 1920, height: 640 },
} as const satisfies Record<ProfileMediaPurpose, { width: number; height: number }>;

/**
 * Re-encodes an uploaded profile image: honours the EXIF orientation, crops to size,
 * converts to sRGB and writes WebP. sharp drops all metadata (EXIF, GPS, ICC, XMP)
 * unless asked to keep it, and re-encoding neutralises anything smuggled in the file.
 * Throws when the input is not a readable image.
 */
export async function processProfileImage(
  input: Uint8Array,
  purpose: ProfileMediaPurpose,
): Promise<Buffer> {
  const { width, height } = OUTPUT[purpose];
  return sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
    .rotate()
    .resize(width, height, { fit: 'cover', position: 'centre' })
    .toColourspace('srgb')
    .webp({ quality: 82 })
    .toBuffer();
}

/**
 * A post's cover (POST_COVER_SIZE): cropped like a profile cover, metadata dropped,
 * sRGB WebP. Covers are the other place cropping is allowed.
 */
export async function processPostCover(input: Uint8Array): Promise<Buffer> {
  const { width, height } = POST_COVER_SIZE;
  return sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
    .rotate()
    .resize(width, height, { fit: 'cover', position: 'attention' })
    .toColourspace('srgb')
    .webp({ quality: 82 })
    .toBuffer();
}

/** The widest an image in a post's text is kept; smaller ones are not enlarged. */
export const POST_IMAGE_MAX_WIDTH = 1600;

/**
 * An image placed in a post's text: never cropped (it may be a poster or a work), only
 * made no wider than POST_IMAGE_MAX_WIDTH, metadata dropped, sRGB WebP.
 */
export async function processPostImage(input: Uint8Array): Promise<Buffer> {
  return sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
    .rotate()
    .resize({ width: POST_IMAGE_MAX_WIDTH, withoutEnlargement: true })
    .toColourspace('srgb')
    .webp({ quality: 82 })
    .toBuffer();
}

/** A club's logo and cover: the same crop and sizes as a profile's avatar and cover. */
const CLUB_OUTPUT = { logo: 'avatar', cover: 'cover' } as const satisfies Record<
  ClubMediaPurpose,
  ProfileMediaPurpose
>;

export function processClubImage(input: Uint8Array, purpose: ClubMediaPurpose): Promise<Buffer> {
  return processProfileImage(input, CLUB_OUTPUT[purpose]);
}
