import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { clubMembers } from '../db/schema';
import type { Logger } from '../lib/logger';
import { IMMUTABLE_CACHE, type Storage } from '../lib/storage';
import { clubImageKey, sha8 } from '../lib/storage-keys';
import {
  findClubBySlug,
  insertClubWithOwner,
  updateClubRow,
  type Club,
} from '../modules/clubs/repository';
import { clubSearchFields } from '../modules/clubs/service';
import { processClubImage } from '../modules/media/image';
import { findProfileByUsername } from '../modules/profiles/repository';
import { readManifest, SEED_ASSETS_DIR } from './assets';
import type { SeedClub } from './catalog';

/**
 * Writes the catalog's clubs (ROADMAP 6.2): fictional schools, active, with their members
 * in their roles. Idempotent: a club is found by its catalog slug and kept. The cover is a
 * catalog artwork's file cropped like a cover; there is no logo (initials stand in).
 */

export interface SeedClubsOptions {
  clubs: SeedClub[];
  storage: Storage;
  logger: Logger;
  /** Holds manifest.json; defaults to seed/assets/. */
  dir?: string;
}

export interface SeedClubsResult {
  created: string[];
  existing: string[];
  /** The owner is not in this database (run the artist seeder first). */
  noOwner: string[];
  /** Members left out because they are not in this database: `club/username`. */
  noMember: string[];
  /** Written without a cover: its artwork's file was not downloaded. */
  noCover: string[];
}

export async function seedClubs(db: Db, options: SeedClubsOptions): Promise<SeedClubsResult> {
  const { storage, logger } = options;
  const dir = options.dir ?? SEED_ASSETS_DIR;
  const manifest = await readManifest(dir);
  const result: SeedClubsResult = {
    created: [],
    existing: [],
    noOwner: [],
    noMember: [],
    noCover: [],
  };

  async function addCover(club: Club, seed: SeedClub): Promise<void> {
    if (!seed.coverArtwork) return;
    const entry = manifest.artworks[seed.coverArtwork];
    if (!entry) {
      result.noCover.push(seed.slug);
      logger.warn({ club: seed.slug, artwork: seed.coverArtwork }, 'cover file not downloaded');
      return;
    }
    const cover = await processClubImage(await readFile(path.join(dir, entry.file)), 'cover');
    const key = clubImageKey(club.id, 'cover', sha8(cover));
    await storage.put({
      bucket: 'public',
      key,
      body: cover,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE,
    });
    await updateClubRow(db, club.id, { coverKey: key });
  }

  for (const seed of options.clubs) {
    const found = await findClubBySlug(db, seed.slug);
    if (found) {
      // An earlier run stopped between the row and its cover: finish the cover.
      if (found.coverKey === null) await addCover(found, seed);
      result.existing.push(seed.slug);
      continue;
    }

    const ownerSeed = seed.members.find((member) => member.role === 'owner');
    const owner = ownerSeed && (await findProfileByUsername(db, ownerSeed.username));
    if (!owner) {
      result.noOwner.push(seed.slug);
      continue;
    }

    const club = await insertClubWithOwner(
      db,
      {
        slug: seed.slug,
        name: seed.name,
        schoolName: seed.schoolName,
        schoolType: seed.schoolType,
        city: seed.city,
        description: seed.description,
        visibility: seed.visibility,
        joinPolicy: seed.joinPolicy,
        status: 'active',
        createdBy: owner.userId,
        ...clubSearchFields(seed),
      },
      owner.userId,
    );

    const others: { clubId: string; userId: string; role: 'admin' | 'editor' | 'member' }[] = [];
    for (const member of seed.members) {
      if (member.role === 'owner') continue;
      const profile = await findProfileByUsername(db, member.username);
      if (!profile) {
        result.noMember.push(`${seed.slug}/${member.username}`);
        continue;
      }
      others.push({ clubId: club.id, userId: profile.userId, role: member.role });
    }
    if (others.length > 0) await db.insert(clubMembers).values(others);
    const counted = await db
      .select({ userId: clubMembers.userId })
      .from(clubMembers)
      .where(eq(clubMembers.clubId, club.id));
    const written = await updateClubRow(db, club.id, { memberCount: counted.length });

    await addCover(written, seed);
    result.created.push(seed.slug);
  }
  return result;
}
