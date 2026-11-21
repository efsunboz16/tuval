import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { SHORT_ID_ALPHABET, slugify } from '@tuval/shared';
import { and, eq, isNull } from 'drizzle-orm';

import type { Db } from '../db/client';
import { competitionEntries, posts } from '../db/schema';
import type { Logger } from '../lib/logger';
import { IMMUTABLE_CACHE, type Storage } from '../lib/storage';
import { competitionCoverKey, sha8 } from '../lib/storage-keys';
import { findArtworkIdsBySeedKeys } from '../modules/artworks/repository';
import { findClubBySlug } from '../modules/clubs/repository';
import {
  findCompetitionBySlug,
  insertCompetition,
  updateCompetitionById,
} from '../modules/competitions/repository';
import { processPostCover } from '../modules/media/image';
import { findProfileByUsername } from '../modules/profiles/repository';
import { readManifest, SEED_ASSETS_DIR } from './assets';
import { seedDay, type SeedCompetition, type SeedPost } from './catalog';
import { seedPostSlug } from './posts';

/**
 * Writes the catalog's competitions with their entries (ROADMAP 6.7), after clubs and
 * posts: the catalog's `competition` and `results` posts are linked to them. Idempotent:
 * a competition's slug comes from its catalog key, one already there is kept, and an
 * entry is written once per work.
 */

export interface SeedCompetitionsOptions {
  competitions: SeedCompetition[];
  /** The catalog's posts; those naming a competition are linked to it. */
  posts: SeedPost[];
  storage: Storage;
  logger: Logger;
  /** Holds manifest.json; defaults to seed/assets/. */
  dir?: string;
  now?: Date;
}

export interface SeedCompetitionsResult {
  created: string[];
  existing: string[];
  /** The club is not in this database (run the club seeder first). */
  noClub: string[];
  /** Entries left out: their artist or work is not in this database. */
  missingEntries: string[];
  /** Written without a cover: its artwork's file was not downloaded. */
  noCover: string[];
}

/** The same short id for the same key, run after run. */
export function seedCompetitionSlug(competition: Pick<SeedCompetition, 'key' | 'title'>): string {
  const digest = createHash('sha256').update(`competition:${competition.key}`).digest();
  const id = Array.from(digest.subarray(0, 4), (byte) => SHORT_ID_ALPHABET[byte % 31]).join('');
  return `${slugify(competition.title)}-${id}`;
}

export async function seedCompetitions(
  db: Db,
  options: SeedCompetitionsOptions,
): Promise<SeedCompetitionsResult> {
  const { storage, logger } = options;
  const dir = options.dir ?? SEED_ASSETS_DIR;
  const now = options.now ?? new Date();
  const manifest = await readManifest(dir);
  const result: SeedCompetitionsResult = {
    created: [],
    existing: [],
    noClub: [],
    missingEntries: [],
    noCover: [],
  };

  async function addCover(competitionId: string, competition: SeedCompetition): Promise<void> {
    if (!competition.coverArtwork) return;
    const entry = manifest.artworks[competition.coverArtwork];
    if (!entry) {
      result.noCover.push(competition.key);
      logger.warn(
        { competition: competition.key, artwork: competition.coverArtwork },
        'cover file not downloaded',
      );
      return;
    }
    const cover = await processPostCover(await readFile(path.join(dir, entry.file)));
    const key = competitionCoverKey(competitionId, sha8(cover));
    await storage.put({
      bucket: 'public',
      key,
      body: cover,
      contentType: 'image/webp',
      cacheControl: IMMUTABLE_CACHE,
    });
    await updateCompetitionById(db, competitionId, { coverKey: key });
  }

  for (const competition of options.competitions) {
    const club = await findClubBySlug(db, competition.club);
    if (!club) {
      result.noClub.push(competition.key);
      continue;
    }
    const slug = seedCompetitionSlug(competition);
    let row = await findCompetitionBySlug(db, slug);
    if (row) {
      if (row.coverKey === null) await addCover(row.id, competition);
      result.existing.push(competition.key);
    } else {
      const judges = [];
      for (const username of competition.judges) {
        const judge = await findProfileByUsername(db, username);
        if (judge) judges.push(judge.userId);
      }
      const published = seedDay(Math.min(competition.startsDay, 0) - 2, now);
      row = await insertCompetition(db, {
        clubId: club.id,
        title: competition.title,
        slug,
        description: competition.description,
        rules: competition.rules,
        prizes: competition.prizes,
        eligibility: competition.eligibility,
        allowedMedia: competition.allowedMedia,
        maxEntriesPerUser: competition.maxEntriesPerUser,
        startsAt: seedDay(competition.startsDay, now),
        submissionDeadline: seedDay(competition.deadlineDay, now),
        resultsAt: competition.resultsDay === null ? null : seedDay(competition.resultsDay, now),
        status: competition.status,
        entriesVisibility: competition.entriesVisibility,
        adminsCanEnter: competition.adminsCanEnter,
        judges,
        createdBy: judges[0] ?? null,
        publishedAt: competition.status === 'draft' ? null : published,
      });
      await addCover(row.id, competition);
      result.created.push(competition.key);
    }

    // Entries: written once per work.
    const ids = await findArtworkIdsBySeedKeys(
      db,
      competition.entries.map((entry) => entry.artwork),
    );
    for (const entry of competition.entries) {
      const artworkId = ids.get(entry.artwork);
      const entrant = await findProfileByUsername(db, entry.user);
      if (!artworkId || !entrant) {
        result.missingEntries.push(`${competition.key}/${entry.artwork}`);
        continue;
      }
      await db
        .insert(competitionEntries)
        .values({
          competitionId: row.id,
          artworkId,
          userId: entrant.userId,
          statement: entry.statement,
          rank: entry.rank,
          award: entry.award,
          submittedAt: seedDay(competition.startsDay + 1, now),
        })
        .onConflictDoNothing();
    }

    // The catalog's posts presenting it point at it.
    for (const post of options.posts) {
      if (post.competition !== competition.key) continue;
      await db
        .update(posts)
        .set({ competitionId: row.id })
        .where(and(eq(posts.slug, seedPostSlug(post)), isNull(posts.competitionId)));
    }
  }
  return result;
}
