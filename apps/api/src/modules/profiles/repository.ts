import type { ConsentType, PortfolioData } from '@tuval/shared';
import { eq } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { consents, portfolios, profiles } from '../../db/schema';

export type Profile = typeof profiles.$inferSelect;
export type NewProfile = typeof profiles.$inferInsert;

export async function findProfileByUserId(db: Db, userId: string): Promise<Profile | undefined> {
  const [profile] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  return profile;
}

export async function insertProfile(db: Db, values: NewProfile): Promise<Profile> {
  const [profile] = await db.insert(profiles).values(values).returning();
  if (!profile) throw new Error('profile insert returned no row');
  return profile;
}

/** Creates the user's portfolio unless one already exists. */
export async function insertPortfolioIfMissing(
  db: Db,
  values: {
    userId: string;
    data: PortfolioData;
    status: 'draft' | 'published';
    publishedAt: Date | null;
  },
): Promise<void> {
  await db.insert(portfolios).values(values).onConflictDoNothing({ target: portfolios.userId });
}

/** Records consents; accepting the same text version twice is a no-op. */
export async function insertConsents(
  db: Db,
  userId: string,
  types: ConsentType[],
  version: string,
): Promise<void> {
  if (types.length === 0) return;
  await db
    .insert(consents)
    .values(types.map((type) => ({ userId, type, version })))
    .onConflictDoNothing();
}
