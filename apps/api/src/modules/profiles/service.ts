import {
  CONSENT_VERSION,
  consentTypesFor,
  defaultPortfolio,
  FALLBACK_USERNAME_BASE,
  normalize,
  shortId,
  splitName,
  usernameCandidates,
  type SignupConsents,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { uniqueViolation } from '../../lib/pg-errors';
import {
  findProfileByUserId,
  insertConsents,
  insertPortfolioIfMissing,
  insertProfile,
  type Profile,
} from './repository';

/** How many name-based usernames to try before giving up and using a random one. */
const MAX_USERNAME_ATTEMPTS = 40;

const USERNAME_CONSTRAINT = 'profiles_username_unique';

export interface EnsureProfileInput {
  userId: string;
  /** Display name from the sign-up form or the identity provider. */
  name: string;
  /**
   * Declarations made at sign-up. Absent for Google sign-ups, which give them on the
   * welcome step; until then the portfolio stays a draft.
   */
  consents?: SignupConsents;
}

/**
 * Makes sure the user has a profile and a portfolio, creating both (and any consent
 * records) in one transaction. Idempotent: safe to call on every sign-in and from
 * concurrent requests; an existing profile is returned untouched.
 */
export async function ensureProfile(db: Db, input: EnsureProfileInput): Promise<Profile> {
  const existing = await findProfileByUserId(db, input.userId);
  if (existing) return existing;

  const { firstName, lastName } = splitName(input.name);
  const candidates = usernameCandidates(firstName, lastName);

  for (let attempt = 0; attempt <= MAX_USERNAME_ATTEMPTS; attempt += 1) {
    const username =
      attempt < MAX_USERNAME_ATTEMPTS
        ? (candidates.next().value as string)
        : `${FALLBACK_USERNAME_BASE}${shortId(8)}`;

    try {
      return await createProfile(db, input, { firstName, lastName, username });
    } catch (error) {
      const constraint = uniqueViolation(error);
      // Username taken (possibly by a concurrent sign-up): try the next candidate.
      if (constraint === USERNAME_CONSTRAINT) continue;
      // The profile itself already exists: a concurrent call won the race.
      if (constraint !== undefined) {
        const winner = await findProfileByUserId(db, input.userId);
        if (winner) return winner;
      }
      throw error;
    }
  }

  throw new Error('could not allocate a username');
}

async function createProfile(
  db: Db,
  input: EnsureProfileInput,
  names: { firstName: string; lastName: string; username: string },
): Promise<Profile> {
  const { consents } = input;
  const now = new Date();

  // Each attempt is its own (nested) transaction, so a failed insert rolls back cleanly.
  return db.transaction(async (tx) => {
    const profile = await insertProfile(tx, {
      userId: input.userId,
      ...names,
      isMinor: consents?.isMinor ?? false,
      searchText: normalize(`${names.firstName} ${names.lastName} ${names.username}`),
    });

    await insertPortfolioIfMissing(tx, {
      userId: input.userId,
      data: defaultPortfolio(),
      // Nothing goes public before the mandatory consents are on record.
      status: consents ? 'published' : 'draft',
      publishedAt: consents ? now : null,
    });

    if (consents) {
      await insertConsents(tx, input.userId, consentTypesFor(consents), CONSENT_VERSION);
    }

    return profile;
  });
}
