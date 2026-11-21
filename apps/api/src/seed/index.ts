import { z } from 'zod';

import type { Db } from '../db/client';
import { env } from '../env';
import { createRuntime } from '../runtime';
import { seedArtists } from './artists';
import { seedArtworks, seedFeaturedArtworks } from './artworks';
import { downloadSeedAssets } from './assets';
import { SEED_CATALOG, validateCatalog } from './catalog';
import { seedClubs } from './clubs';
import { seedCompetitions } from './competitions';
import { seedPosts } from './posts';

const { logger, pool, db, storage } = createRuntime();

if (env.NODE_ENV === 'production') {
  logger.error('refusing to seed a production database');
  process.exit(1);
}

/** Seed-only setting, so the API's own env schema stays free of it. Unset: no sign-in. */
const seedPassword = z
  .preprocess((value) => (value === '' ? undefined : value), z.string().min(8).optional())
  .safeParse(process.env.SEED_USER_PASSWORD);
if (!seedPassword.success) {
  logger.error('SEED_USER_PASSWORD must be at least 8 characters');
  process.exit(1);
}

const problems = validateCatalog(SEED_CATALOG);
if (problems.length > 0) {
  logger.error({ problems }, 'seed catalog is inconsistent');
  process.exit(1);
}

/**
 * Seeders run in order. Each must be idempotent: running twice changes nothing.
 * Clubs (6.2) come before posts, so club posts find their clubs; competitions (6.7) come
 * last and link the posts that present them.
 */
const seeders: { name: string; run: (db: Db) => Promise<void> }[] = [
  {
    name: 'artists',
    run: async (db) => {
      const result = await seedArtists(db, {
        artists: SEED_CATALOG.artists,
        logger,
        password: seedPassword.data,
      });
      logger.info(
        { ...result, canSignIn: seedPassword.data !== undefined },
        `artists: ${result.created.length} created, ${result.existing.length} already there`,
      );
    },
  },
  {
    // Files only (seed/assets/); the next seeder turns them into artworks.
    name: 'artwork files',
    run: async () => {
      const result = await downloadSeedAssets({ artworks: SEED_CATALOG.artworks, logger });
      logger.info(
        {
          skipped: result.skipped,
          failed: result.failed,
        },
        `artwork files: ${result.downloaded.length} downloaded, ${result.kept.length} kept`,
      );
      if (result.failed.length > 0) {
        logger.warn('some files failed (network?); run the seed again to retry them');
      }
    },
  },
  {
    // The real upload flow and image pipeline, run in this process (a few minutes).
    name: 'artworks',
    run: async (db) => {
      const result = await seedArtworks(db, { artworks: SEED_CATALOG.artworks, storage, logger });
      logger.info(
        { missing: result.missing, noOwner: result.noOwner, failed: result.failed },
        `artworks: ${result.created.length} created, ${result.existing.length} already there`,
      );
      if (result.failed.length > 0) {
        logger.warn('some artworks failed; run the seed again to retry them');
      }
    },
  },
  {
    // The platform editor's choices for the home page wall.
    name: 'featured artworks',
    run: async (db) => {
      const editor = SEED_CATALOG.artists.find((artist) => artist.platformRole === 'editor');
      if (!editor) throw new Error('the seed catalog has no platform editor');
      const result = await seedFeaturedArtworks(db, {
        artworks: SEED_CATALOG.artworks,
        editor: editor.username,
      });
      logger.info(
        { missing: result.missing },
        `featured artworks: ${result.featured.length} chosen by ${editor.username}`,
      );
    },
  },
  {
    // Fictional school clubs, their members and covers.
    name: 'clubs',
    run: async (db) => {
      const result = await seedClubs(db, { clubs: SEED_CATALOG.clubs, storage, logger });
      logger.info(
        { noOwner: result.noOwner, noMember: result.noMember, noCover: result.noCover },
        `clubs: ${result.created.length} created, ${result.existing.length} already there`,
      );
    },
  },
  {
    // Platform editorials and club posts.
    name: 'posts',
    run: async (db) => {
      const result = await seedPosts(db, { posts: SEED_CATALOG.posts, storage, logger });
      logger.info(
        { noAuthor: result.noAuthor, noCover: result.noCover, noClub: result.noClub },
        `posts: ${result.created.length} created, ${result.existing.length} already there`,
      );
    },
  },
  {
    // Club competitions with their entries; one open, one with results.
    name: 'competitions',
    run: async (db) => {
      const result = await seedCompetitions(db, {
        competitions: SEED_CATALOG.competitions,
        posts: SEED_CATALOG.posts,
        storage,
        logger,
      });
      logger.info(
        { noClub: result.noClub, missingEntries: result.missingEntries, noCover: result.noCover },
        `competitions: ${result.created.length} created, ${result.existing.length} already there`,
      );
    },
  },
];

try {
  for (const seeder of seeders) {
    logger.info(`seeding ${seeder.name}`);
    await seeder.run(db);
  }
  logger.info('seed complete');
} catch (error) {
  logger.error({ err: error }, 'seed failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
