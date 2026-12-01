import {
  type ArtworkAward,
  ARTWORK_IMAGE_FORMATS,
  ARTWORK_MAX_BYTES,
  ARTWORK_UPLOAD_TYPES,
  isPosition,
  normalize,
  positionBetween,
  slugify,
  slugWithId,
  type ArtworkDetail,
  type ArtworkDraftInput,
  type ArtworkDraftTicket,
  type ArtworkUpload,
  type ArtworkImageData,
  type ArtworkLike,
  type ArtworkOrderInput,
  type ArtworkSummary,
  type ArtworkUpdateInput,
  type ArtworkVisibility,
  type GalleryPage,
  type GalleryQuery,
  type OwnArtwork,
  type OwnArtworksPage,
  type PaginationQuery,
  type ProfileArtworksPage,
} from '@tuval/shared';
import { z } from 'zod';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import { AppError } from '../../lib/errors';
import type { JobQueue } from '../../lib/jobs';
import type { Revalidator } from '../../lib/revalidate';
import { assertCan, can, type ArtworkResource } from '../../lib/permissions';
import type { Actor } from '../../lib/session';
import { PRIVATE_VIEW_URL_TTL_SECONDS, type Storage } from '../../lib/storage';
import { rawFrameKey, uploadKey } from '../../lib/storage-keys';
import { isInRunningCompetition, listAwardsOfArtwork } from '../competitions/repository';
import { isInRunningLiveEvent } from '../live-events/repository';
import { UPLOAD_URL_TTL_SECONDS } from '../media/service';
import { findProfileByUserId, findProfileForViewing } from '../profiles/repository';
import { ensureProfile } from '../profiles/service';
import {
  findArtworkById,
  findArtworkForViewing,
  findArtworkForViewingBySlug,
  findAssets,
  findAssetsOf,
  findLastPosition,
  findOwnedArtworkIds,
  hasLiked,
  insertArtwork,
  listPanelArtworks,
  listPortfolioArtworks,
  setLike,
  transitionStatus,
  updateArtworkById,
  updatePositions,
  type Artwork,
  type ArtworkAsset,
  type ArtworkForViewing,
  type NewArtwork,
  type PortfolioCursor,
} from './repository';
import { clubSlugsOfArtwork } from '../club-artworks/repository';
import { appendSessionArtwork } from '../upload-sessions/repository';
import { assertSessionTakesWorks } from '../upload-sessions/service';
import { listGalleryWorks, type GalleryCursor } from './public-works';
import { liveEventOfArtwork } from '../live-events/badge';

// ---------------------------------------------------------------------------
// Helpers

export function resourceOf(artwork: Artwork, ownerPublic = false): ArtworkResource {
  return {
    type: 'artwork',
    ownerId: artwork.ownerId,
    visibility: artwork.visibility,
    status: artwork.status,
    deleted: artwork.deletedAt !== null,
    ownerPublic,
  };
}

/** Other people's artworks they may not see are "not found", so their existence does not leak. */
function notFound(): AppError {
  return new AppError('NOT_FOUND', 'Artwork not found');
}

/** The artwork the actor owns, or NOT_FOUND (also for other people's works). */
async function findOwned(db: Db, actor: Actor, id: string): Promise<Artwork> {
  const artwork = await findArtworkById(db, id);
  if (!artwork || artwork.ownerId !== actor.userId) throw notFound();
  return artwork;
}

export function searchTextOf(title: string, tags: readonly string[]): string {
  return normalize([title, ...tags].join(' '));
}

/** A new title keeps the slug's short id, so the id part of old links stays the same. */
function retitledSlug(slug: string, title: string): string {
  const id = slug.split('-').at(-1) ?? '';
  const base = slugify(title);
  return base ? `${base}-${id}` : id;
}

function requireConsent(visibility: ArtworkVisibility | undefined, consent: boolean | undefined) {
  if (visibility === 'public' && consent !== true) {
    throw new AppError(
      'PUBLIC_CONSENT_REQUIRED',
      'Showing an artwork in the public gallery needs the artist to agree',
    );
  }
}

const SHOWN_FORMATS: ReadonlySet<string> = new Set(ARTWORK_IMAGE_FORMATS);

/**
 * The image as pages draw it, from the processed variants. Public variants are plain
 * URLs; a private work's variants are short-lived signed links for its owner.
 */
async function imageOf(
  storage: Storage,
  artwork: Artwork,
  assets: ArtworkAsset[],
): Promise<ArtworkImageData | null> {
  if (artwork.status !== 'ready') return null;
  const shown = assets.filter(
    (asset) =>
      asset.kind === 'variant' &&
      asset.variant !== null &&
      asset.variant !== 'og' &&
      SHOWN_FORMATS.has(asset.format),
  );
  if (shown.length === 0) return null;

  const variants = await Promise.all(
    shown
      .sort((a, b) => a.width - b.width)
      .map(async (asset) => ({
        width: asset.width,
        format: asset.format as (typeof ARTWORK_IMAGE_FORMATS)[number],
        url:
          asset.bucket === 'public'
            ? (publicAssetUrl(asset.storageKey) as string)
            : await storage.presignGet({
                bucket: 'private',
                key: asset.storageKey,
                expiresInSeconds: PRIVATE_VIEW_URL_TTL_SECONDS,
              }),
      })),
  );

  return {
    aspectRatio: artwork.aspectRatio,
    thumbhash: artwork.thumbhash,
    dominantColor: artwork.dominantColor,
    variants,
  };
}

/**
 * Public summaries of ready works, in the given order. A work whose variants are missing
 * is left out rather than drawn broken.
 */
export async function toSummaries(
  db: Db,
  storage: Storage,
  rows: { artwork: Artwork; artist: ArtworkSummary['artist'] }[],
): Promise<ArtworkSummary[]> {
  const assets = await findAssetsOf(
    db,
    rows.map((row) => row.artwork.id),
  );
  const items: ArtworkSummary[] = [];
  for (const { artwork, artist } of rows) {
    const image = await imageOf(
      storage,
      artwork,
      assets.filter((asset) => asset.artworkId === artwork.id),
    );
    if (!image) continue;
    items.push({
      id: artwork.id,
      slug: artwork.slug,
      title: artwork.title,
      year: artwork.year,
      medium: artwork.medium,
      mediumNote: artwork.mediumNote,
      surface: artwork.surface,
      heightCm: artwork.heightCm,
      widthCm: artwork.widthCm,
      depthCm: artwork.depthCm,
      artist,
      image,
    });
  }
  return items;
}

const iso = (date: Date | null) => (date === null ? null : date.toISOString());

export function toOwnArtwork(artwork: Artwork, image: ArtworkImageData | null): OwnArtwork {
  return {
    id: artwork.id,
    slug: artwork.slug,
    title: artwork.title,
    description: artwork.description,
    year: artwork.year,
    medium: artwork.medium,
    mediumNote: artwork.mediumNote,
    surface: artwork.surface,
    heightCm: artwork.heightCm,
    widthCm: artwork.widthCm,
    depthCm: artwork.depthCm,
    tags: artwork.tags,
    visibility: artwork.visibility,
    status: artwork.status,
    position: artwork.position,
    image,
    likeCount: artwork.likeCount,
    publicConsentAt: iso(artwork.publicConsentAt),
    publishedAt: iso(artwork.publishedAt),
    createdAt: artwork.createdAt.toISOString(),
    updatedAt: artwork.updatedAt.toISOString(),
  };
}

export async function ownView(db: Db, storage: Storage, artwork: Artwork): Promise<OwnArtwork> {
  const assets = artwork.status === 'ready' ? await findAssets(db, artwork.id) : [];
  return toOwnArtwork(artwork, await imageOf(storage, artwork, assets));
}

// ---------------------------------------------------------------------------
// Writing

export interface DraftOptions {
  /** Server digitization is set up (DIGITIZER_URL and DIGITIZER_SECRET). */
  digitizer?: boolean;
}

/**
 * POST /artworks/drafts: creates the artwork at the end of the portfolio, waiting for
 * its image, and hands out a presigned PUT for it. Type and size are signed into the URL;
 * `completeArtworkUpload` checks the stored object again.
 */
export async function createArtworkDraft(
  db: Db,
  storage: Storage,
  actor: Actor,
  input: ArtworkDraftInput,
  now = new Date(),
  options: DraftOptions = {},
): Promise<ArtworkDraftTicket> {
  assertCan(actor, 'artwork.create', { type: 'artwork', ownerId: actor.userId });
  requireConsent(input.visibility, input.publicConsent);
  // Checked before anything is written: the app then digitizes on the phone instead.
  if (input.source === 'raw' && !options.digitizer) {
    throw new AppError('DIGITIZER_UNAVAILABLE', 'Server digitization is not available');
  }
  if (input.source === 'raw' && input.file.mime !== 'image/jpeg') {
    throw new AppError('VALIDATION_ERROR', 'A raw photo is sent as JPEG', {
      issues: [{ path: 'file.mime', message: 'Expected image/jpeg' }],
    });
  }
  // A burst's other frames (ROADMAP 9.6b) go with a raw photo only, as JPEG too.
  const extraFrames = input.extraFrames ?? [];
  if (extraFrames.length > 0 && input.source !== 'raw') {
    throw new AppError('VALIDATION_ERROR', 'Extra frames go with a raw photo only', {
      issues: [{ path: 'extraFrames', message: 'Expected source raw' }],
    });
  }
  const notJpeg = extraFrames.findIndex((frame) => frame.mime !== 'image/jpeg');
  if (notJpeg >= 0) {
    throw new AppError('VALIDATION_ERROR', 'A raw photo is sent as JPEG', {
      issues: [{ path: `extraFrames.${notJpeg}.mime`, message: 'Expected image/jpeg' }],
    });
  }

  // Artworks hang in a portfolio; make sure there is one.
  await ensureProfile(db, { userId: actor.userId, name: actor.name });

  // From the phone for a QR session (ROADMAP 7.1): the session must be taking works.
  const sessionId = input.uploadSessionId ?? null;
  if (sessionId) await assertSessionTakesWorks(db, actor, sessionId, now);

  const tags = input.tags ?? [];
  const { file } = input;
  const values = {
    ownerId: actor.userId,
    title: input.title,
    slug: slugWithId(input.title),
    description: input.description ?? null,
    year: input.year ?? null,
    medium: input.medium,
    mediumNote: input.mediumNote ?? null,
    surface: input.surface ?? null,
    heightCm: input.heightCm ?? null,
    widthCm: input.widthCm ?? null,
    depthCm: input.depthCm ?? null,
    tags,
    visibility: input.visibility,
    publicConsentAt: input.visibility === 'public' ? now : null,
    status: 'uploading',
    position: positionBetween(await findLastPosition(db, actor.userId), null),
    // Corrected by the pipeline once it has measured the real image.
    aspectRatio: file.width / file.height,
    // What the app said it would send; the pipeline compares it with what arrived. A raw
    // photo waits for the digitizer and the artist's review (ROADMAP 9.4).
    digitization: {
      declared: { ...file },
      ...(input.source === 'raw' ? { source: 'raw' } : {}),
      ...(extraFrames.length > 0 ? { declaredFrames: extraFrames.map((f) => ({ ...f })) } : {}),
    },
    searchText: searchTextOf(input.title, tags),
    uploadSessionId: sessionId,
  } satisfies NewArtwork;
  const artwork = sessionId
    ? await db.transaction(async (tx) => {
        const row = await insertArtwork(tx, values);
        // The session ended (or filled up) since the check: the draft does not stand.
        if (!(await appendSessionArtwork(tx, sessionId, actor.userId, row.id, now))) {
          throw new AppError('UPLOAD_SESSION_EXPIRED', 'The upload session has ended');
        }
        return row;
      })
    : await insertArtwork(db, values);

  return {
    artwork: toOwnArtwork(artwork, null),
    upload: await presignArtworkUpload(storage, uploadTargetOf(artwork), file, now),
    frameUploads: await Promise.all(
      extraFrames.map((frame, i) =>
        presignArtworkUpload(storage, rawFrameKey(artwork.id, i + 1), frame, now),
      ),
    ),
  };
}

/** The draft waits for a raw photo for the digitizer, not a finished image. */
export function isRawDraft(artwork: Artwork): boolean {
  return (artwork.digitization as { source?: unknown } | null)?.source === 'raw';
}

/** Where the app PUTs the draft's file: the one-off upload key, or the raw frame's. */
function uploadTargetOf(artwork: Artwork): string {
  return isRawDraft(artwork)
    ? rawFrameKey(artwork.id, 0)
    : uploadKey(artwork.ownerId, 'artwork', artwork.id);
}

interface DeclaredFile {
  mime: string;
  bytes: number;
}

export function declaredFile(artwork: Artwork): DeclaredFile | null {
  const declared = (artwork.digitization as { declared?: DeclaredFile } | null)?.declared;
  return declared ?? null;
}

/** A presigned PUT for the draft's file; type and size are signed. */
export async function presignArtworkUpload(
  storage: Storage,
  key: string,
  file: DeclaredFile,
  now: Date,
): Promise<ArtworkUpload> {
  const url = await storage.presignPut({
    bucket: 'private',
    key,
    contentType: file.mime,
    contentLength: file.bytes,
    expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
  });
  return {
    key,
    url,
    method: 'PUT',
    headers: { 'Content-Type': file.mime },
    expiresAt: new Date(now.getTime() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
  };
}

/**
 * POST /artworks/:id/upload-url: a fresh PUT for a draft whose first URL ran out (the
 * phone's queue resumes the next time the app opens). Same key, same declared file.
 */
export async function renewArtworkUpload(
  db: Db,
  storage: Storage,
  actor: Actor,
  id: string,
  now = new Date(),
): Promise<ArtworkUpload> {
  const artwork = await findOwned(db, actor, id);
  assertCan(actor, 'artwork.update', resourceOf(artwork));
  const declared = declaredFile(artwork);
  if (artwork.status !== 'uploading' || !declared) {
    throw new AppError('CONFLICT', 'This artwork is not waiting for an upload', {
      status: artwork.status,
    });
  }
  return presignArtworkUpload(storage, uploadTargetOf(artwork), declared, now);
}

/**
 * POST /artworks/:id/complete: the PUT has finished. The stored object must match what
 * was declared (R2 cannot enforce a size range on presigned uploads, so HEAD decides).
 * A mismatch deletes the object and fails the artwork; a match queues processing.
 * Calling it again while processing (or once ready) returns the artwork unchanged.
 */
export async function completeArtworkUpload(
  db: Db,
  storage: Storage,
  jobs: JobQueue,
  actor: Actor,
  id: string,
): Promise<OwnArtwork> {
  const artwork = await findOwned(db, actor, id);
  assertCan(actor, 'artwork.update', resourceOf(artwork));

  if (artwork.status === 'processing' || artwork.status === 'ready') {
    return ownView(db, storage, artwork);
  }
  if (artwork.status !== 'uploading' || isRawDraft(artwork)) {
    // A raw photo is completed by accepting a digitization (…/digitization/accept).
    throw new AppError('CONFLICT', 'This artwork is not waiting for an upload', {
      status: artwork.status,
    });
  }

  const key = uploadKey(actor.userId, 'artwork', artwork.id);
  const info = await storage.head('private', key);
  if (!info) throw new AppError('UPLOAD_NOT_FOUND', 'Nothing was uploaded for this artwork');

  const declared = declaredFile(artwork);
  const accepted =
    info.bytes <= ARTWORK_MAX_BYTES &&
    ARTWORK_UPLOAD_TYPES.some((type) => type === info.contentType) &&
    declared !== null &&
    info.bytes === declared.bytes &&
    info.contentType === declared.mime;

  if (!accepted) {
    await storage.delete('private', key);
    await updateArtworkById(db, artwork.id, { status: 'failed' });
    throw new AppError('UPLOAD_INVALID', 'The uploaded file is not the one that was declared');
  }

  const processing = await transitionStatus(db, artwork.id, 'uploading', {
    status: 'processing',
  });
  // Another complete got there first; it has queued the job.
  if (!processing) return ownView(db, storage, await findOwned(db, actor, id));

  await jobs.send('artwork.process', { artworkId: artwork.id });
  return toOwnArtwork(processing, null);
}

/**
 * PATCH /artworks/:id: label fields and visibility. Choosing 'public' needs consent each
 * time it is chosen; crossing between private and shown moves the processed files.
 */
export async function updateArtwork(
  db: Db,
  storage: Storage,
  jobs: JobQueue,
  revalidator: Revalidator,
  actor: Actor,
  id: string,
  input: ArtworkUpdateInput,
  now = new Date(),
): Promise<OwnArtwork> {
  const artwork = await findOwned(db, actor, id);
  assertCan(actor, 'artwork.update', resourceOf(artwork));

  const visibility = input.visibility ?? artwork.visibility;
  if (input.visibility === 'public' && artwork.visibility !== 'public') {
    requireConsent(input.visibility, input.publicConsent);
  }

  const values: Partial<NewArtwork> = {};
  if (input.title !== undefined) {
    values.title = input.title;
    values.slug = retitledSlug(artwork.slug, input.title);
  }
  if (input.description !== undefined) values.description = input.description;
  if (input.year !== undefined) values.year = input.year;
  if (input.medium !== undefined) values.medium = input.medium;
  if (input.mediumNote !== undefined) values.mediumNote = input.mediumNote;
  if (input.surface !== undefined) values.surface = input.surface;
  if (input.heightCm !== undefined) values.heightCm = input.heightCm;
  if (input.widthCm !== undefined) values.widthCm = input.widthCm;
  if (input.depthCm !== undefined) values.depthCm = input.depthCm;
  if (input.tags !== undefined) values.tags = input.tags;
  if (input.title !== undefined || input.tags !== undefined) {
    values.searchText = searchTextOf(values.title ?? artwork.title, values.tags ?? artwork.tags);
  }

  if (visibility !== artwork.visibility) {
    values.visibility = visibility;
    if (visibility === 'public') values.publicConsentAt = now;
  }
  if (artwork.publishedAt === null && artwork.status === 'ready' && visibility !== 'private') {
    values.publishedAt = now;
  }

  if (Object.keys(values).length === 0) return ownView(db, storage, artwork);
  const updated = await updateArtworkById(db, artwork.id, values);

  // Ready files live in the bucket matching the visibility (§8.3 step 6). Works still
  // processing are written to the right bucket when the pipeline finishes.
  const crossed = (artwork.visibility === 'private') !== (visibility === 'private');
  if (crossed && artwork.status === 'ready') {
    await jobs.send('artwork.move-assets', { artworkId: artwork.id });
  }

  // Only what others can see: a work still processing appears when the job finishes.
  if (artwork.status === 'ready') {
    await reportArtwork(db, revalidator, updated, isPublic(artwork) || isPublic(updated));
  }
  return ownView(db, storage, updated);
}

const isPublic = (artwork: Pick<Artwork, 'visibility'>) => artwork.visibility === 'public';

/**
 * Tells the web a work changed (ROADMAP 5.7): its page and its artist's, and the public
 * lists when it is (or was) in the public gallery. Also used when processing finishes.
 */
export async function reportArtwork(
  db: Db,
  revalidator: Revalidator,
  artwork: Pick<Artwork, 'id' | 'ownerId' | 'visibility'>,
  inGallery = isPublic(artwork),
): Promise<void> {
  const owner = await findProfileByUserId(db, artwork.ownerId);
  if (!owner) return;
  revalidator.notify({
    type: 'artwork',
    artworkId: artwork.id,
    username: owner.username,
    inGallery,
  });
  // The club galleries holding it show it as it is now (ROADMAP 6.6).
  for (const slug of await clubSlugsOfArtwork(db, artwork.id)) {
    revalidator.notify({ type: 'club', slug, listed: false });
  }
}

/** DELETE /artworks/:id: soft delete now, files later (a job). */
export async function deleteArtwork(
  db: Db,
  jobs: JobQueue,
  revalidator: Revalidator,
  actor: Actor,
  id: string,
  now = new Date(),
): Promise<void> {
  const artwork = await findOwned(db, actor, id);
  assertCan(actor, 'artwork.delete', resourceOf(artwork));
  // A work in a running competition stays until it is withdrawn (ARCHITECTURE.md §8.6).
  if (await isInRunningCompetition(db, artwork.id)) {
    throw new AppError('ARTWORK_IN_COMPETITION', 'Withdraw the work from the competition first');
  }
  // A live event's work stays until the event is over (EVENTS.md §7).
  if (await isInRunningLiveEvent(db, artwork.id)) {
    throw new AppError('ARTWORK_IN_LIVE_EVENT', 'The live event this work was sent to is not over');
  }
  await updateArtworkById(db, artwork.id, { deletedAt: now });
  await jobs.send('artwork.delete-assets', { artworkId: artwork.id });
  if (artwork.status === 'ready') {
    await reportArtwork(db, revalidator, artwork, isPublic(artwork));
  }
}

/** PUT /me/artworks/order: new positions for the moved works; all must be the actor's. */
export async function reorderArtworks(
  db: Db,
  revalidator: Revalidator,
  actor: Actor,
  items: ArtworkOrderInput,
): Promise<void> {
  assertCan(actor, 'artwork.update', { type: 'artwork', ownerId: actor.userId });

  if (new Set(items.map((item) => item.position)).size !== items.length) {
    throw new AppError('VALIDATION_ERROR', 'Two artworks cannot take the same place');
  }

  const ids = items.map((item) => item.artworkId);
  const owned = await findOwnedArtworkIds(db, actor.userId, ids);
  const missing = ids.filter((artworkId) => !owned.has(artworkId));
  if (missing.length > 0) {
    throw new AppError('NOT_FOUND', 'Some artworks were not found', { artworkIds: missing });
  }

  await updatePositions(db, actor.userId, items);
  const profile = await findProfileByUserId(db, actor.userId);
  if (profile) revalidator.notify({ type: 'portfolio', username: profile.username });
}

/** POST / DELETE /artworks/:id/like. Repeating either is harmless. */
export async function setArtworkLike(
  db: Db,
  actor: Actor,
  id: string,
  liked: boolean,
): Promise<ArtworkLike> {
  const found = await findArtworkForViewing(db, id);
  const resource = found && resourceOf(found.artwork, found.ownerPublic);
  if (!found || !resource || !can(actor, 'artwork.view', resource)) throw notFound();
  assertCan(actor, 'artwork.like', resource);

  const likeCount = await setLike(db, actor.userId, id, liked);
  return { liked, likeCount };
}

// ---------------------------------------------------------------------------
// Reading

/** GET /me/artworks/:id: the owner's view, in any state (e.g. polled while processing). */
export async function getOwnArtwork(
  db: Db,
  storage: Storage,
  actor: Actor,
  id: string,
): Promise<OwnArtwork> {
  return ownView(db, storage, await findOwned(db, actor, id));
}

/** The work's placings in competitions whose results are out (ROADMAP 6.7), best first. */
async function awardsOf(db: Db, artworkId: string): Promise<ArtworkAward[]> {
  const rows = await listAwardsOfArtwork(db, artworkId);
  return rows.flatMap(({ award, rank, competitionSlug, competitionTitle }) =>
    award !== null && rank !== null ? [{ competitionSlug, competitionTitle, award, rank }] : [],
  );
}

/** The detail page's data, for anyone allowed to see the work once it is ready. */
async function detailOf(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  found: ArtworkForViewing | undefined,
): Promise<ArtworkDetail> {
  const resource = found && resourceOf(found.artwork, found.ownerPublic);
  if (!found || !resource || !can(actor, 'artwork.view', resource)) throw notFound();

  const { artwork, artist } = found;
  const assets = await findAssets(db, artwork.id);
  const image = await imageOf(storage, artwork, assets);
  // Not drawable yet (still uploading or processing): the owner follows it in the panel.
  if (!image) throw notFound();
  const og = assets.find((asset) => asset.variant === 'og' && asset.bucket === 'public');

  return {
    id: artwork.id,
    slug: artwork.slug,
    title: artwork.title,
    year: artwork.year,
    medium: artwork.medium,
    mediumNote: artwork.mediumNote,
    surface: artwork.surface,
    heightCm: artwork.heightCm,
    widthCm: artwork.widthCm,
    depthCm: artwork.depthCm,
    artist,
    image,
    description: artwork.description,
    tags: artwork.tags,
    wallTint: artwork.wallTint,
    palette: artwork.palette,
    likeCount: artwork.likeCount,
    likedByMe: actor ? await hasLiked(db, actor.userId, artwork.id) : false,
    publishedAt: iso(artwork.publishedAt),
    isOwner: actor?.userId === artwork.ownerId,
    awards: await awardsOf(db, artwork.id),
    liveEvent: await liveEventOfArtwork(db, actor, artwork),
    featured: artwork.featuredAt !== null,
    ogImageUrl: publicAssetUrl(og?.storageKey ?? null),
    noindex: found.ownerMinor || !found.ownerPublic || artwork.visibility === 'private',
  };
}

/** A work the actor may see (as its page shows it), or NOT_FOUND. Reports use it (6.9). */
export async function viewableArtwork(
  db: Db,
  actor: Actor | null,
  id: string,
): Promise<ArtworkForViewing> {
  const found = await findArtworkForViewing(db, id);
  const resource = found && resourceOf(found.artwork, found.ownerPublic);
  if (!found || !resource || !can(actor, 'artwork.view', resource)) throw notFound();
  return found;
}

/** GET /artworks/:id */
export async function getArtwork(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  id: string,
): Promise<ArtworkDetail> {
  return detailOf(db, storage, actor, await findArtworkForViewing(db, id));
}

/** The short id a slug ends with (`gece-manzarasi-k3f9` → `k3f9`), or null if it has none. */
function slugIdOf(slug: string): string | null {
  const id = slug.split('-').at(-1) ?? '';
  return /^[2-9a-z]{1,32}$/.test(id) ? id : null;
}

/**
 * GET /profiles/:username/artworks/:slug: the detail page by its address. Matching the
 * short id alone keeps old links alive after a retitle; the page then redirects to `slug`.
 */
export async function getArtworkBySlug(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  username: string,
  slug: string,
): Promise<ArtworkDetail> {
  const slugId = slugIdOf(slug);
  if (!slugId) throw notFound();
  return detailOf(db, storage, actor, await findArtworkForViewingBySlug(db, username, slugId));
}

// ---------------------------------------------------------------------------
// Portfolio (ROADMAP 4.6)

function encodeCursor(cursor: PortfolioCursor): string {
  return Buffer.from(JSON.stringify([cursor.position, cursor.id])).toString('base64url');
}

/** A cursor this endpoint did not make reads as "start over"; it never errors. */
function decodeCursor(value: string | undefined): PortfolioCursor | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      typeof parsed[0] === 'string' &&
      isPosition(parsed[0]) &&
      typeof parsed[1] === 'string' &&
      z.uuid().safeParse(parsed[1]).success
    ) {
      return { position: parsed[0], id: parsed[1] };
    }
  } catch {
    // Not ours.
  }
  return null;
}

/**
 * GET /profiles/:username/artworks: the works the portfolio hangs, in the artist's order.
 * The profile must be viewable (published and active, or the viewer's own); the owner sees
 * what visitors see, private works stay in the panel.
 */
export async function listProfileArtworks(
  db: Db,
  storage: Storage,
  actor: Actor | null,
  username: string,
  query: PaginationQuery,
): Promise<ProfileArtworksPage> {
  const found = await findProfileForViewing(db, username);
  const resource = found && {
    type: 'profile' as const,
    ownerId: found.profile.userId,
    published: found.published,
    ownerActive: found.ownerActive,
  };
  if (!found || !resource || !can(actor, 'profile.view', resource)) {
    throw new AppError('NOT_FOUND', 'Profile not found');
  }

  const { profile } = found;
  const rows = await listPortfolioArtworks(db, profile.userId, {
    after: decodeCursor(query.cursor),
    limit: query.limit + 1,
  });
  const page = rows.slice(0, query.limit);
  const artist = {
    username: profile.username,
    firstName: profile.firstName,
    lastName: profile.lastName,
  };
  const items = await toSummaries(
    db,
    storage,
    page.map((artwork) => ({ artwork, artist })),
  );

  const last = page.at(-1);
  return {
    items,
    nextCursor:
      rows.length > query.limit && last
        ? encodeCursor({ position: last.position, id: last.id })
        : null,
  };
}

/** GET /me/artworks: the panel's list, in portfolio order, with private and unfinished works. */
export async function listMyArtworks(
  db: Db,
  storage: Storage,
  actor: Actor,
  query: PaginationQuery,
): Promise<OwnArtworksPage> {
  assertCan(actor, 'artwork.list-own', { type: 'artwork', ownerId: actor.userId });

  const rows = await listPanelArtworks(db, actor.userId, {
    after: decodeCursor(query.cursor),
    limit: query.limit + 1,
  });
  const page = rows.slice(0, query.limit);
  const assets = await findAssetsOf(
    db,
    page.map((artwork) => artwork.id),
  );
  const items = await Promise.all(
    page.map(async (artwork) =>
      toOwnArtwork(
        artwork,
        await imageOf(
          storage,
          artwork,
          assets.filter((asset) => asset.artworkId === artwork.id),
        ),
      ),
    ),
  );
  const last = page.at(-1);
  return {
    items,
    nextCursor:
      rows.length > query.limit && last
        ? encodeCursor({ position: last.position, id: last.id })
        : null,
  };
}

// ---------------------------------------------------------------------------
// Public gallery (ROADMAP 5.4)

function encodeGalleryCursor(cursor: GalleryCursor): string {
  const key =
    cursor.sort === 'recent'
      ? [cursor.sort, cursor.publishedAt, cursor.id]
      : cursor.sort === 'popular'
        ? [cursor.sort, cursor.likeCount, cursor.publishedAt, cursor.id]
        : [cursor.sort, cursor.featuredAt, cursor.id];
  return Buffer.from(JSON.stringify(key)).toString('base64url');
}

const cursorTime = z
  .string()
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)));
const galleryCursorSchema = z.union([
  z.tuple([z.literal('recent'), cursorTime, z.uuid()]),
  z.tuple([z.literal('popular'), z.number().int().min(0), cursorTime, z.uuid()]),
  z.tuple([z.literal('featured'), cursorTime, z.uuid()]),
]);

/** A cursor this endpoint did not make reads as "start over"; it never errors. */
function decodeGalleryCursor(value: string | undefined): GalleryCursor | null {
  if (!value) return null;
  try {
    const parsed = galleryCursorSchema.safeParse(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    );
    if (!parsed.success) return null;
    const key = parsed.data;
    switch (key[0]) {
      case 'recent':
        return { sort: key[0], publishedAt: key[1], id: key[2] };
      case 'popular':
        return { sort: key[0], likeCount: key[1], publishedAt: key[2], id: key[3] };
      case 'featured':
        return { sort: key[0], featuredAt: key[1], id: key[2] };
    }
  } catch {
    return null;
  }
}

/**
 * GET /artworks: the public gallery, the same for every viewer. What it shows is the
 * public gallery rule itself (`inPublicGallery`), as on the home wall.
 */
export async function listGallery(
  db: Db,
  storage: Storage,
  query: GalleryQuery,
): Promise<GalleryPage> {
  const rows = await listGalleryWorks(db, {
    sort: query.sort,
    medium: query.medium,
    tag: query.tag,
    after: decodeGalleryCursor(query.cursor),
    limit: query.limit + 1,
  });
  const page = rows.slice(0, query.limit);
  const items = await toSummaries(db, storage, page);
  const last = page.at(-1);
  return {
    items,
    nextCursor: rows.length > query.limit && last ? encodeGalleryCursor(last.cursor) : null,
  };
}
