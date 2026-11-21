import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { artworkDraftSchema, type ArtworkDraftTicket } from '@tuval/shared';
import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { user } from '../db/schema';
import { ONLY_ATTEMPT, type JobDeps, type JobHandler } from '../jobs/context';
import { createMemoryRevalidator } from '../lib/revalidate';
import { JOB_HANDLERS } from '../jobs/worker';
import type { JobQueue } from '../lib/jobs';
import type { Logger } from '../lib/logger';
import type { Actor } from '../lib/session';
import type { Storage } from '../lib/storage';
import {
  findArtworkById,
  findArtworkBySeedKey,
  purgeArtwork,
  updateArtworkById,
} from '../modules/artworks/repository';
import { completeArtworkUpload, createArtworkDraft } from '../modules/artworks/service';
import { findProfileByUsername } from '../modules/profiles/repository';
import { readManifest, SEED_ASSETS_DIR, type ManifestEntry } from './assets';
import { seedDay, type SeedArtwork } from './catalog';

/**
 * Turns the downloaded seed files (seed/assets/) into artworks the way a phone
 * would: draft → PUT to the presigned URL → complete → artwork.process. The jobs
 * run in this process as soon as they are queued, so the seed ends with ready
 * works and needs no running worker. Idempotent: a ready work with the same
 * catalog key is kept; an unfinished one is removed and made again.
 */

/** Seed works are spread over this many days, so galleries sorted by date look lived in. */
const PUBLISHED_SPREAD_DAYS = 60;

export type SeedUpload = (upload: ArtworkDraftTicket['upload'], body: Uint8Array) => Promise<void>;

/** The phone's step: a plain PUT to the presigned URL. */
export const putToPresignedUrl: SeedUpload = async (upload, body) => {
  const res = await fetch(upload.url, {
    method: upload.method,
    headers: upload.headers,
    body,
  });
  if (!res.ok) throw new Error(`upload PUT failed with HTTP ${res.status}`);
};

export interface SeedArtworksOptions {
  artworks: SeedArtwork[];
  storage: Storage;
  logger: Logger;
  /** Holds manifest.json; defaults to seed/assets/. */
  dir?: string;
  upload?: SeedUpload;
  now?: Date;
}

export interface SeedArtworksResult {
  created: string[];
  /** Already ready from an earlier run. */
  existing: string[];
  /** Not downloaded (not public domain any more, or a network failure). */
  missing: string[];
  /** The owner is not in this database. */
  noOwner: string[];
  failed: string[];
}

/** What the artwork keeps of where it came from (ARCHITECTURE.md §14). */
export interface SeedMarker {
  key: string;
  museum: string;
  objectId: number;
  originalTitle: string;
  originalArtist: string;
  originalDate: string;
  creditLine: string | null;
  url: string;
  license: string;
}

function markerOf(artwork: SeedArtwork, entry: ManifestEntry): SeedMarker {
  const { source } = artwork;
  return {
    key: artwork.key,
    museum: source.museum,
    objectId: source.objectId,
    originalTitle: source.originalTitle,
    originalArtist: source.originalArtist,
    originalDate: source.originalDate,
    creditLine: entry.source.creditLine,
    url: entry.source.url,
    license: source.license,
  };
}

/** Same key, same moment: a stable point within the spread. */
export function seedPublishedAt(key: string, now: Date): Date {
  const minutes = createHash('sha256').update(key).digest().readUInt32BE(0);
  const offset = minutes % (PUBLISHED_SPREAD_DAYS * 24 * 60);
  return new Date(now.getTime() - offset * 60_000);
}

/** Jobs queued by the services run right here, one after another. */
function createInlineQueue(deps: Omit<JobDeps, 'jobs'>): JobQueue {
  const queue: JobQueue = {
    async send(name, data) {
      const handler = JOB_HANDLERS[name] as JobHandler<typeof name>;
      await handler({ ...deps, jobs: queue }, data, ONLY_ATTEMPT);
    },
  };
  return queue;
}

async function actorOf(db: Db, username: string): Promise<Actor | null> {
  const profile = await findProfileByUsername(db, username);
  if (!profile) return null;
  const [row] = await db.select().from(user).where(eq(user.id, profile.userId));
  if (!row) return null;
  return {
    userId: row.id,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    platformRole: row.platformRole,
    status: row.status,
    // Seed artists are onboarded when they are made (seed/artists.ts).
    onboarded: profile.onboardedAt !== null,
  };
}

export async function seedArtworks(
  db: Db,
  options: SeedArtworksOptions,
): Promise<SeedArtworksResult> {
  const { storage, logger } = options;
  const dir = options.dir ?? SEED_ASSETS_DIR;
  const upload = options.upload ?? putToPresignedUrl;
  const now = options.now ?? new Date();
  const manifest = await readManifest(dir);
  // The seed does not tell the web: its cached pages expire on their own within a minute.
  const jobs = createInlineQueue({ db, storage, logger, revalidator: createMemoryRevalidator() });
  const actors = new Map<string, Actor | null>();
  const result: SeedArtworksResult = {
    created: [],
    existing: [],
    missing: [],
    noOwner: [],
    failed: [],
  };

  for (const [index, artwork] of options.artworks.entries()) {
    const { key } = artwork;
    if (!actors.has(artwork.owner)) actors.set(artwork.owner, await actorOf(db, artwork.owner));
    const actor = actors.get(artwork.owner);
    if (!actor) {
      result.noOwner.push(key);
      continue;
    }

    const found = await findArtworkBySeedKey(db, actor.userId, key);
    if (found?.status === 'ready') {
      result.existing.push(key);
      continue;
    }

    const entry = manifest.artworks[key];
    if (!entry) {
      result.missing.push(key);
      continue;
    }

    if (found) {
      // Left half-made by an interrupted run: clear its files, then the row.
      await updateArtworkById(db, found.id, { deletedAt: now });
      await jobs.send('artwork.delete-assets', { artworkId: found.id });
      await purgeArtwork(db, found.id);
    }

    try {
      const body = await readFile(path.join(dir, entry.file));
      // The API's own schema: the catalog must be something the app could send.
      const input = artworkDraftSchema.parse({
        title: artwork.title,
        year: artwork.year,
        medium: artwork.medium,
        mediumNote: artwork.mediumNote,
        surface: artwork.surface,
        heightCm: artwork.heightCm,
        widthCm: artwork.widthCm,
        tags: artwork.tags,
        visibility: artwork.visibility,
        publicConsent: artwork.visibility === 'public',
        file: {
          mime: 'image/jpeg',
          bytes: body.byteLength,
          width: entry.width,
          height: entry.height,
          sha256: createHash('sha256').update(body).digest('hex'),
        },
      });

      const ticket = await createArtworkDraft(db, storage, actor, input, now);
      const id = ticket.artwork.id;
      // Marked before anything can fail, so a re-run finds it.
      await updateArtworkById(db, id, {
        digitization: { declared: { ...input.file }, seed: markerOf(artwork, entry) },
      });
      await upload(ticket.upload, body);
      await completeArtworkUpload(db, storage, jobs, actor, id);

      const done = await findArtworkById(db, id);
      if (done?.status !== 'ready') throw new Error(`ended as ${done?.status ?? 'missing'}`);
      if (done.publishedAt) {
        await updateArtworkById(db, id, { publishedAt: seedPublishedAt(key, now) });
      }
      result.created.push(key);
      logger.info(
        { key, progress: `${index + 1}/${options.artworks.length}` },
        `artwork ${artwork.title}`,
      );
    } catch (error) {
      logger.error({ err: error, key }, 'seed artwork failed');
      result.failed.push(key);
    }
  }

  return result;
}

export interface SeedFeaturedResult {
  featured: string[];
  /** Chosen in the catalog but not in this database (not downloaded, or failed). */
  missing: string[];
}

/**
 * The editor's choices for the home page wall (ROADMAP 5.2): each `featured` catalog work
 * is marked as chosen by `editor`, a few days apart within the last 30 days. Dates are
 * set again on every run, so a re-seeded database always has a full wall.
 */
export async function seedFeaturedArtworks(
  db: Db,
  options: { artworks: SeedArtwork[]; editor: string; now?: Date },
): Promise<SeedFeaturedResult> {
  const now = options.now ?? new Date();
  const result: SeedFeaturedResult = { featured: [], missing: [] };
  const editor = await findProfileByUsername(db, options.editor);
  if (!editor) throw new Error(`seed editor ${options.editor} is missing`);

  const chosen = options.artworks.filter((artwork) => artwork.featured === true);
  for (const [index, artwork] of chosen.entries()) {
    const owner = await findProfileByUsername(db, artwork.owner);
    const found = owner && (await findArtworkBySeedKey(db, owner.userId, artwork.key));
    if (!found || found.status !== 'ready') {
      result.missing.push(artwork.key);
      continue;
    }
    await updateArtworkById(db, found.id, {
      featuredAt: seedDay(-(1 + index * 3), now),
      featuredBy: editor.userId,
    });
    result.featured.push(artwork.key);
  }
  return result;
}
