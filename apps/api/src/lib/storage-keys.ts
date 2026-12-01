import { createHash, randomUUID } from 'node:crypto';

/**
 * Every storage key the platform writes, in one place (ARCHITECTURE.md §8.3).
 *
 * private: uploads/{userId}/{avatar|cover|artwork|club-logo|club-cover|post-cover|post-image|competition-cover|live-event-cover}/{uuid}
 *            single-use, deleted after complete
 *          originals/{userId}/{artworkId}/{sha8}.jpg
 *          raw/{artworkId}/frame-{n}.jpg      the photo as taken, for server digitization
 *          raw/{artworkId}/preview.jpg        a live event work's corrected image from the phone
 *          digitized/{artworkId}/run-{n}.jpg  one result per digitization run
 * public:  art/{artworkId}/{variant}-{sha8}.{avif|webp|jpg}
 *          avatars/{userId}/{sha8}.webp
 *          covers/{userId}/{sha8}.webp
 *          clubs/{clubId}/{logo|cover}-{sha8}.webp
 *          posts/{postId}/{sha8}.webp
 *          competitions/{competitionId}/{sha8}.webp
 *          live-events/{eventId}/{sha8}.webp
 *
 * Everything that is served is content-addressed (sha8), so it can be cached forever.
 */

export const UPLOAD_PURPOSES = [
  'avatar',
  'cover',
  'artwork',
  'club-logo',
  'club-cover',
  'post-cover',
  'post-image',
  'competition-cover',
  'live-event-cover',
] as const;
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number];

export const ARTWORK_VARIANTS = ['w320', 'w640', 'w1280', 'w2048', 'og'] as const;
export type ArtworkVariant = (typeof ARTWORK_VARIANTS)[number];

export const VARIANT_FORMATS = ['avif', 'webp', 'jpg'] as const;
export type VariantFormat = (typeof VARIANT_FORMATS)[number];

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_PATTERN = new RegExp(`^${UUID}$`);
const UPLOAD_KEY = new RegExp(`^uploads/(${UUID})/(${UPLOAD_PURPOSES.join('|')})/(${UUID})$`);

/** IDs become path segments; anything but a UUID could escape its folder. */
function id(value: string): string {
  if (!UUID_PATTERN.test(value)) throw new Error(`not a UUID: ${value}`);
  return value;
}

/** First 8 hex characters of the content's SHA-256: the cache-busting part of a key. */
export function sha8(content: Uint8Array): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 8);
}

function hash(value: string): string {
  if (!/^[0-9a-f]{8}$/.test(value)) throw new Error(`not a sha8: ${value}`);
  return value;
}

export function uploadKey(
  userId: string,
  purpose: UploadPurpose,
  uuid: string = randomUUID(),
): string {
  return `uploads/${id(userId)}/${purpose}/${id(uuid)}`;
}

/**
 * Reads a key a client sent back. Returns null for anything that is not exactly an
 * upload key, so `..`, other prefixes or extra segments never reach the storage.
 */
export function parseUploadKey(
  key: string,
): { userId: string; purpose: UploadPurpose; uuid: string } | null {
  const match = UPLOAD_KEY.exec(key);
  if (!match) return null;
  return {
    userId: match[1] as string,
    purpose: match[2] as UploadPurpose,
    uuid: match[3] as string,
  };
}

/** Folder of all uploads, for the nightly cleanup. */
export const UPLOADS_PREFIX = 'uploads/';

export function originalKey(userId: string, artworkId: string, contentHash: string): string {
  return `originals/${id(userId)}/${id(artworkId)}/${hash(contentHash)}.jpg`;
}

/** Folder holding an artwork's kept originals, for deleting them together. */
export function originalPrefix(userId: string, artworkId: string): string {
  return `originals/${id(userId)}/${id(artworkId)}/`;
}

export function rawFrameKey(artworkId: string, frame: number): string {
  if (!Number.isInteger(frame) || frame < 0) throw new Error(`not a frame number: ${frame}`);
  return `raw/${id(artworkId)}/frame-${frame}.jpg`;
}

/** A live event's work: the phone's own corrected image, shown until the server's is done. */
export function eventPreviewKey(artworkId: string): string {
  return `raw/${id(artworkId)}/preview.jpg`;
}

/** Folder of an artwork's raw frames, for deleting them together. */
export function rawFramePrefix(artworkId: string): string {
  return `raw/${id(artworkId)}/`;
}

/** Where the digitizer puts the result of run `run` (ROADMAP 9.4). */
export function digitizedKey(artworkId: string, run: number): string {
  if (!Number.isInteger(run) || run < 1) throw new Error(`not a run number: ${run}`);
  return `digitized/${id(artworkId)}/run-${run}.jpg`;
}

export function digitizedPrefix(artworkId: string): string {
  return `digitized/${id(artworkId)}/`;
}

export function artworkVariantKey(
  artworkId: string,
  variant: ArtworkVariant,
  contentHash: string,
  format: VariantFormat,
): string {
  return `art/${id(artworkId)}/${variant}-${hash(contentHash)}.${format}`;
}

/** Folder holding all of an artwork's variants, for moving or deleting them together. */
export function artworkVariantPrefix(artworkId: string): string {
  return `art/${id(artworkId)}/`;
}

export function avatarKey(userId: string, contentHash: string): string {
  return `avatars/${id(userId)}/${hash(contentHash)}.webp`;
}

export function coverKey(userId: string, contentHash: string): string {
  return `covers/${id(userId)}/${hash(contentHash)}.webp`;
}

export function clubImageKey(clubId: string, kind: 'logo' | 'cover', contentHash: string): string {
  return `clubs/${id(clubId)}/${kind}-${hash(contentHash)}.webp`;
}

/** Folder of a post's cover and images: an image in its text must be from here. */
export function postImagePrefix(postId: string): string {
  return `posts/${id(postId)}/`;
}

export function postImageKey(postId: string, contentHash: string): string {
  return `posts/${id(postId)}/${hash(contentHash)}.webp`;
}

/** A competition's cover; its announcement post shows the same file. */
export function competitionCoverKey(competitionId: string, contentHash: string): string {
  return `competitions/${id(competitionId)}/${hash(contentHash)}.webp`;
}

/** A live event's cover (ROADMAP 11.1), in the public bucket like competitions'. */
export function liveEventCoverKey(eventId: string, contentHash: string): string {
  return `live-events/${id(eventId)}/${hash(contentHash)}.webp`;
}
