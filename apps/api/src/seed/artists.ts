import {
  CONSENT_VERSION,
  consentTypesFor,
  defaultPortfolio,
  normalize,
  type PortfolioData,
} from '@tuval/shared';
import { hashPassword } from 'better-auth/crypto';
import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { account, user } from '../db/schema';
import type { Logger } from '../lib/logger';
import {
  findProfileByUsername,
  insertConsents,
  insertPortfolioIfMissing,
  insertProfile,
} from '../modules/profiles/repository';
import { seedEmail, type SeedArtist } from './catalog';

export interface SeedArtistsOptions {
  artists: SeedArtist[];
  logger: Logger;
  /** When set, every seed artist can sign in with it (SEED_USER_PASSWORD). */
  password?: string;
  now?: Date;
}

export interface SeedArtistsResult {
  created: string[];
  /** Already seeded (same e-mail), left untouched. */
  existing: string[];
  /** The username belongs to someone else in this database. */
  conflicts: string[];
}

function portfolioFor(artist: SeedArtist): PortfolioData {
  const data = defaultPortfolio();
  return { ...data, root: { props: { ...artist.portfolio } } };
}

/**
 * Creates the fictional artists as real accounts: verified user, profile,
 * published portfolio with their wall, and the consents a sign-up records.
 * Idempotent: an artist whose e-mail exists is left as it is.
 */
export async function seedArtists(db: Db, options: SeedArtistsOptions): Promise<SeedArtistsResult> {
  const { artists, logger, password } = options;
  const now = options.now ?? new Date();
  const passwordHash = password ? await hashPassword(password) : undefined;
  const result: SeedArtistsResult = { created: [], existing: [], conflicts: [] };

  for (const artist of artists) {
    const email = seedEmail(artist.username);
    const [found] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
    if (found) {
      result.existing.push(artist.username);
      continue;
    }
    if (await findProfileByUsername(db, artist.username)) {
      logger.warn({ username: artist.username }, 'seed username is taken; artist skipped');
      result.conflicts.push(artist.username);
      continue;
    }

    await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(user)
        .values({
          name: `${artist.firstName} ${artist.lastName}`,
          email,
          emailVerified: true,
          platformRole: artist.platformRole,
        })
        .returning({ id: user.id });
      if (!created) throw new Error('user insert returned no row');
      const userId = created.id;

      if (passwordHash) {
        // Same shape Better Auth writes for an e-mail/password sign-up.
        await tx
          .insert(account)
          .values({ userId, accountId: userId, providerId: 'credential', password: passwordHash });
      }

      await insertProfile(tx, {
        userId,
        username: artist.username,
        firstName: artist.firstName,
        lastName: artist.lastName,
        title: artist.title,
        bio: artist.bio,
        city: artist.city,
        school: artist.school,
        isMinor: artist.isMinor,
        searchText: normalize(`${artist.firstName} ${artist.lastName} ${artist.username}`),
        onboardedAt: now,
      });
      await insertPortfolioIfMissing(tx, {
        userId,
        data: portfolioFor(artist),
        status: 'published',
        publishedAt: now,
      });
      await insertConsents(
        tx,
        userId,
        consentTypesFor({
          acceptTerms: true,
          acceptPrivacy: true,
          isMinor: artist.isMinor,
          ...(artist.isMinor ? { guardianConsent: true } : {}),
        }),
        CONSENT_VERSION,
      );
    });
    result.created.push(artist.username);
  }

  return result;
}
