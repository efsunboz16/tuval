import type { ConsentType, PortfolioData } from '@tuval/shared';
import { and, eq } from 'drizzle-orm';

import type { Db } from '../../db/client';
import { consents, portfolios, profiles, user } from '../../db/schema';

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

export async function findProfileByUsername(
  db: Db,
  username: string,
): Promise<Profile | undefined> {
  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.username, username))
    .limit(1);
  return profile;
}

export async function updateProfileByUserId(
  db: Db,
  userId: string,
  values: Partial<NewProfile>,
): Promise<Profile> {
  const [profile] = await db
    .update(profiles)
    .set(values)
    .where(eq(profiles.userId, userId))
    .returning();
  if (!profile) throw new Error('profile update matched no row');
  return profile;
}

/** Keeps the display name Better Auth stores in sync with the profile. */
export async function updateUserName(db: Db, userId: string, name: string): Promise<void> {
  await db.update(user).set({ name }).where(eq(user.id, userId));
}

export type Portfolio = typeof portfolios.$inferSelect;

export async function findPortfolio(db: Db, userId: string): Promise<Portfolio | undefined> {
  const [row] = await db.select().from(portfolios).where(eq(portfolios.userId, userId)).limit(1);
  return row;
}

export async function updatePortfolioByUserId(
  db: Db,
  userId: string,
  values: Partial<Pick<Portfolio, 'data' | 'schemaVersion' | 'status' | 'publishedAt'>>,
): Promise<void> {
  await db.update(portfolios).set(values).where(eq(portfolios.userId, userId));
}

export async function listConsentTypes(
  db: Db,
  userId: string,
  version: string,
): Promise<ConsentType[]> {
  const rows = await db
    .select({ type: consents.type })
    .from(consents)
    .where(and(eq(consents.userId, userId), eq(consents.version, version)));
  return rows.map((row) => row.type);
}

/** A profile together with what decides whether others may see it. */
export async function findProfileForViewing(
  db: Db,
  username: string,
): Promise<
  | { profile: Profile; portfolio: Portfolio | undefined; published: boolean; ownerActive: boolean }
  | undefined
> {
  const [row] = await db
    .select({ profile: profiles, portfolio: portfolios, ownerStatus: user.status })
    .from(profiles)
    .innerJoin(user, eq(user.id, profiles.userId))
    .leftJoin(portfolios, eq(portfolios.userId, profiles.userId))
    .where(eq(profiles.username, username))
    .limit(1);
  if (!row) return undefined;

  return {
    profile: row.profile,
    portfolio: row.portfolio ?? undefined,
    published: row.portfolio?.status === 'published',
    ownerActive: row.ownerStatus === 'active',
  };
}

/** When the account asked to be deleted; null when no deletion is pending. */
export async function findDeletionRequestedAt(db: Db, userId: string): Promise<Date | null> {
  const [row] = await db
    .select({ at: user.deletionRequestedAt })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return row?.at ?? null;
}

/** Starts (`requestedAt` set) or takes back (null) a deletion request, as one status change. */
export async function setAccountDeletion(
  db: Db,
  userId: string,
  requestedAt: Date | null,
): Promise<void> {
  await db
    .update(user)
    .set(
      requestedAt
        ? { status: 'pending_deletion', deletionRequestedAt: requestedAt }
        : { status: 'active', deletionRequestedAt: null },
    )
    .where(eq(user.id, userId));
}
