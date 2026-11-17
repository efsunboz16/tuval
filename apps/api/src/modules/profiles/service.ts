import {
  CONSENT_VERSION,
  consentTypesFor,
  defaultPortfolio,
  FALLBACK_USERNAME_BASE,
  normalize,
  shortId,
  splitName,
  USERNAME_CHANGE_INTERVAL_DAYS,
  usernameCandidates,
  usernameSchema,
  type ConsentType,
  type Me,
  type OwnProfile,
  type PublicProfile,
  type SignupConsents,
  type UpdateProfileInput,
  type UsernameAvailability,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { AppError } from '../../lib/errors';
import { assertCan, can } from '../../lib/permissions';
import { uniqueViolation } from '../../lib/pg-errors';
import type { Actor } from '../../lib/session';
import {
  findPortfolioStatus,
  findProfileByUserId,
  findProfileByUsername,
  findProfileForViewing,
  insertConsents,
  insertPortfolioIfMissing,
  insertProfile,
  listConsentTypes,
  updateProfileByUserId,
  updateUserName,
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

const DAY_MS = 24 * 60 * 60 * 1000;
const MANDATORY_CONSENTS: readonly ConsentType[] = ['terms', 'privacy'];

function usernameChangeAvailableAt(profile: Profile): Date | null {
  if (!profile.usernameChangedAt) return null;
  return new Date(profile.usernameChangedAt.getTime() + USERNAME_CHANGE_INTERVAL_DAYS * DAY_MS);
}

/** Output DTO: only what the owner may see; storage keys and search text stay internal. */
function toOwnProfile(profile: Profile, now: Date): OwnProfile {
  const availableAt = usernameChangeAvailableAt(profile);
  return {
    username: profile.username,
    firstName: profile.firstName,
    lastName: profile.lastName,
    title: profile.title,
    bio: profile.bio,
    city: profile.city,
    school: profile.school,
    links: profile.links,
    isMinor: profile.isMinor,
    usernameChangeAvailableAt: availableAt && availableAt > now ? availableAt.toISOString() : null,
  };
}

export async function getMe(db: Db, actor: Actor, now = new Date()): Promise<Me> {
  assertCan(actor, 'profile.read', { type: 'profile', ownerId: actor.userId });

  // Repairs accounts whose sign-up hook did not complete.
  const profile = await ensureProfile(db, { userId: actor.userId, name: actor.name });
  const [portfolioStatus, consentTypes] = await Promise.all([
    findPortfolioStatus(db, actor.userId),
    listConsentTypes(db, actor.userId, CONSENT_VERSION),
  ]);

  return {
    user: {
      id: actor.userId,
      email: actor.email,
      emailVerified: actor.emailVerified,
      platformRole: actor.platformRole,
      status: actor.status,
    },
    profile: toOwnProfile(profile, now),
    portfolio: { status: portfolioStatus ?? 'draft' },
    consentsPending: MANDATORY_CONSENTS.some((type) => !consentTypes.includes(type)),
    // Filled in with clubs and notifications (Phase 6).
    clubs: [],
    unreadNotifications: 0,
  };
}

export async function updateProfile(
  db: Db,
  actor: Actor,
  input: UpdateProfileInput,
  now = new Date(),
): Promise<OwnProfile> {
  assertCan(actor, 'profile.update', { type: 'profile', ownerId: actor.userId });

  const current = await ensureProfile(db, { userId: actor.userId, name: actor.name });
  const firstName = input.firstName ?? current.firstName;
  const lastName = input.lastName ?? current.lastName;
  const nameChanged = firstName !== current.firstName || lastName !== current.lastName;

  const updated = await db.transaction(async (tx) => {
    const profile = await updateProfileByUserId(tx, actor.userId, {
      ...input,
      ...(nameChanged
        ? { searchText: normalize(`${firstName} ${lastName} ${current.username}`) }
        : {}),
    });
    if (nameChanged) await updateUserName(tx, actor.userId, `${firstName} ${lastName}`.trim());
    return profile;
  });

  return toOwnProfile(updated, now);
}

/** Lowercases the way a Turkish keyboard user expects before validating. */
function normalizeUsernameInput(raw: string): string {
  return raw.trim().toLocaleLowerCase('tr-TR');
}

async function suggestUsername(db: Db, base: string): Promise<string | null> {
  let checked = 0;
  for (const candidate of usernameCandidates(base, '')) {
    if (!(await findProfileByUsername(db, candidate))) return candidate;
    checked += 1;
    if (checked >= 10) break;
  }
  return null;
}

export async function checkUsername(
  db: Db,
  actor: Actor,
  raw: string,
): Promise<UsernameAvailability> {
  assertCan(actor, 'profile.read', { type: 'profile', ownerId: actor.userId });

  const username = normalizeUsernameInput(raw);
  const parsed = usernameSchema.safeParse(username);

  if (!parsed.success) {
    const reserved = parsed.error.issues.some((issue) => issue.message === 'USERNAME_RESERVED');
    return {
      username,
      available: false,
      reason: reserved ? 'reserved' : 'invalid',
      suggestion: reserved ? await suggestUsername(db, username) : null,
    };
  }

  const owner = await findProfileByUsername(db, username);
  // Your own current username counts as available.
  if (!owner || owner.userId === actor.userId) {
    return { username, available: true, reason: null, suggestion: null };
  }

  return {
    username,
    available: false,
    reason: 'taken',
    suggestion: await suggestUsername(db, username),
  };
}

export async function changeUsername(
  db: Db,
  actor: Actor,
  username: string,
  now = new Date(),
): Promise<OwnProfile> {
  assertCan(actor, 'username.change', { type: 'profile', ownerId: actor.userId });

  const current = await ensureProfile(db, { userId: actor.userId, name: actor.name });
  if (current.username === username) return toOwnProfile(current, now);

  // The first change is free (confirming the auto-assigned name); later ones are spaced out.
  const availableAt = usernameChangeAvailableAt(current);
  if (availableAt && availableAt > now) {
    throw new AppError('USERNAME_CHANGE_TOO_SOON', 'The username was changed recently', {
      availableAt: availableAt.toISOString(),
    });
  }

  try {
    // Nested transaction: a unique violation must not poison the caller's transaction.
    const updated = await db.transaction((tx) =>
      updateProfileByUserId(tx, actor.userId, {
        username,
        usernameChangedAt: now,
        searchText: normalize(`${current.firstName} ${current.lastName} ${username}`),
      }),
    );
    return toOwnProfile(updated, now);
  } catch (error) {
    if (uniqueViolation(error) === USERNAME_CONSTRAINT) {
      throw new AppError('USERNAME_TAKEN', 'This username is already taken');
    }
    throw error;
  }
}

/**
 * A profile as the public sees it. Responds NOT_FOUND both when the username does not
 * exist and when the viewer may not see it, so hidden profiles cannot be probed.
 */
export async function getPublicProfile(
  db: Db,
  actor: Actor | null,
  username: string,
): Promise<PublicProfile> {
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
  // Protective defaults for self-declared minors (ARCHITECTURE.md §11).
  const guarded = profile.isMinor;

  return {
    username: profile.username,
    firstName: profile.firstName,
    lastName: profile.lastName,
    title: profile.title,
    bio: profile.bio,
    city: guarded ? null : profile.city,
    school: guarded ? null : profile.school,
    links: guarded ? [] : profile.links,
    noindex: guarded || !found.published,
    isOwner: actor?.userId === profile.userId,
  };
}
