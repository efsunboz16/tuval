import {
  ACCOUNT_DELETION_GRACE_DAYS,
  CONSENT_VERSION,
  consentTypesFor,
  defaultPortfolio,
  FALLBACK_USERNAME_BASE,
  migratePortfolio,
  normalize,
  PORTFOLIO_SCHEMA_VERSION,
  shortId,
  splitName,
  USERNAME_CHANGE_INTERVAL_DAYS,
  usernameCandidates,
  usernameSchema,
  type AccountDeletionRequest,
  type AccountDeletionState,
  type ConsentType,
  type Me,
  type OnboardingInput,
  type OwnPortfolio,
  type OwnProfile,
  type PortfolioData,
  type PublicProfile,
  type SignupConsents,
  type UpdateProfileInput,
  type UsernameAvailability,
} from '@tuval/shared';

import type { Db } from '../../db/client';
import { publicAssetUrl } from '../../lib/assets';
import { AppError } from '../../lib/errors';
import { assertCan, can } from '../../lib/permissions';
import { uniqueViolation } from '../../lib/pg-errors';
import type { Revalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { findOwnedArtworkIds, findPortfolioOgKey } from '../artworks/repository';
import { listMembershipsOf } from '../clubs/repository';
import { unreadNotifications } from '../notifications/service';
import {
  findDeletionRequestedAt,
  findPortfolio,
  findProfileByUserId,
  findProfileByUsername,
  findProfileForViewing,
  insertConsents,
  insertPortfolioIfMissing,
  insertProfile,
  listConsentTypes,
  setAccountDeletion,
  updatePortfolioByUserId,
  updateProfileByUserId,
  updateUserName,
  type Portfolio,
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
export function toOwnProfile(profile: Profile, now: Date): OwnProfile {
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
    avatarUrl: publicAssetUrl(profile.avatarKey),
    isMinor: profile.isMinor,
    usernameChangeAvailableAt: availableAt && availableAt > now ? availableAt.toISOString() : null,
  };
}

/** Stored portfolio data, upgraded to the current schema. */
function portfolioData(portfolio: Portfolio | undefined) {
  return portfolio ? migratePortfolio(portfolio.data, portfolio.schemaVersion) : defaultPortfolio();
}

function consentsPending(consentTypes: ConsentType[]): boolean {
  return MANDATORY_CONSENTS.some((type) => !consentTypes.includes(type));
}

export async function getMe(db: Db, actor: Actor, now = new Date()): Promise<Me> {
  assertCan(actor, 'profile.read', { type: 'profile', ownerId: actor.userId });

  // Repairs accounts whose sign-up hook did not complete.
  const profile = await ensureProfile(db, { userId: actor.userId, name: actor.name });
  const [portfolio, consentTypes, deletionRequestedAt] = await Promise.all([
    findPortfolio(db, actor.userId),
    listConsentTypes(db, actor.userId, CONSENT_VERSION),
    findDeletionRequestedAt(db, actor.userId),
  ]);

  return {
    user: {
      id: actor.userId,
      email: actor.email,
      emailVerified: actor.emailVerified,
      platformRole: actor.platformRole,
      status: actor.status,
      deletesAt: deletionState(actor.status, deletionRequestedAt).deletesAt,
    },
    profile: toOwnProfile(profile, now),
    portfolio: {
      status: portfolio?.status ?? 'draft',
      wall: portfolioData(portfolio).root.props.wall,
    },
    consentsPending: consentsPending(consentTypes),
    onboarded: profile.onboardedAt !== null,
    clubs: await listMembershipsOf(db, actor.userId),
    unreadNotifications: await unreadNotifications(db, actor.userId),
  };
}

export async function updateProfile(
  db: Db,
  revalidator: Revalidator,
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

  // Name and title appear wherever the artist does: labels on every list.
  revalidator.notify({ type: 'artist', usernames: [updated.username] });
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
  revalidator: Revalidator,
  actor: Actor,
  username: string,
  now = new Date(),
): Promise<OwnProfile> {
  assertCan(actor, 'username.change', { type: 'profile', ownerId: actor.userId });

  const current = await ensureProfile(db, { userId: actor.userId, name: actor.name });
  const renamed = await applyUsername(db, current, username, now);
  if (renamed.username !== current.username) {
    // Every link to the artist changes, and the old address stops answering.
    revalidator.notify({ type: 'artist', usernames: [current.username, renamed.username] });
  }
  return toOwnProfile(renamed, now);
}

/** Renames under the spacing rule. Keeping the current username is always allowed. */
async function applyUsername(
  db: Db,
  current: Profile,
  username: string,
  now: Date,
): Promise<Profile> {
  if (current.username === username) return current;

  // The first change is free (confirming the auto-assigned name); later ones are spaced out.
  const availableAt = usernameChangeAvailableAt(current);
  if (availableAt && availableAt > now) {
    throw new AppError('USERNAME_CHANGE_TOO_SOON', 'The username was changed recently', {
      availableAt: availableAt.toISOString(),
    });
  }

  try {
    // Nested transaction: a unique violation must not poison the caller's transaction.
    return await db.transaction((tx) =>
      updateProfileByUserId(tx, current.userId, {
        username,
        usernameChangedAt: now,
        searchText: normalize(`${current.firstName} ${current.lastName} ${username}`),
      }),
    );
  } catch (error) {
    if (uniqueViolation(error) === USERNAME_CONSTRAINT) {
      throw new AppError('USERNAME_TAKEN', 'This username is already taken');
    }
    throw error;
  }
}

/**
 * The welcome step, in one transaction: confirm (or change) the username, set the title
 * and wall colour, and, for accounts that have not given them yet (Google sign-ups),
 * record the mandatory declarations and publish the portfolio.
 */
export async function completeOnboarding(
  db: Db,
  revalidator: Revalidator,
  actor: Actor,
  input: OnboardingInput,
  now = new Date(),
): Promise<Me> {
  const own = { type: 'profile', ownerId: actor.userId } as const;
  assertCan(actor, 'profile.update', own);
  assertCan(actor, 'username.change', own);

  const current = await ensureProfile(db, { userId: actor.userId, name: actor.name });
  const pending = consentsPending(await listConsentTypes(db, actor.userId, CONSENT_VERSION));
  // Declarations count only when none are on record: a later call cannot flip isMinor.
  const newConsents = pending ? input.consents : undefined;
  if (pending && !newConsents) {
    throw new AppError('CONSENTS_REQUIRED', 'Terms and privacy notice must be accepted');
  }

  const renamed = await db.transaction(async (tx) => {
    const renamed = await applyUsername(tx, current, input.username, now);
    await updateProfileByUserId(tx, actor.userId, {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(newConsents ? { isMinor: newConsents.isMinor } : {}),
      onboardedAt: renamed.onboardedAt ?? now,
    });

    const portfolio = await findPortfolio(tx, actor.userId);
    const data = portfolioData(portfolio);
    await updatePortfolioByUserId(tx, actor.userId, {
      data: { ...data, root: { props: { ...data.root.props, wall: input.wall } } },
      schemaVersion: PORTFOLIO_SCHEMA_VERSION,
      ...(newConsents && portfolio?.status !== 'published'
        ? { status: 'published' as const, publishedAt: now }
        : {}),
    });

    if (newConsents) {
      await insertConsents(tx, actor.userId, consentTypesFor(newConsents), CONSENT_VERSION);
    }
    return renamed;
  });

  // The portfolio may have just been published, and the username may be new.
  revalidator.notify({
    type: 'artist',
    usernames: [...new Set([current.username, renamed.username])],
  });
  return getMe(db, actor, now);
}

/**
 * A profile as the public sees it. Responds NOT_FOUND both when the username does not
 * exist and when the viewer may not see it, so hidden profiles cannot be probed.
 */
export async function viewableProfile(db: Db, actor: Actor | null, username: string) {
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
  return found;
}

export async function getPublicProfile(
  db: Db,
  actor: Actor | null,
  username: string,
): Promise<PublicProfile> {
  const found = await viewableProfile(db, actor, username);
  const { profile } = found;
  // Protective defaults for self-declared minors (ARCHITECTURE.md §11).
  const guarded = profile.isMinor;
  const portfolio = portfolioData(found.portfolio);
  const ogKey = await findPortfolioOgKey(db, profile.userId);

  return {
    username: profile.username,
    firstName: profile.firstName,
    lastName: profile.lastName,
    title: profile.title,
    bio: profile.bio,
    city: guarded ? null : profile.city,
    school: guarded ? null : profile.school,
    links: guarded ? [] : profile.links,
    avatarUrl: publicAssetUrl(profile.avatarKey),
    wall: portfolio.root.props.wall,
    portfolio,
    ogImageUrl: publicAssetUrl(ogKey ?? null),
    noindex: guarded || !found.published,
    isOwner: actor?.userId === profile.userId,
  };
}

// ---------------------------------------------------------------------------
// Portfolio settings (ROADMAP 4.8)

function ownPortfolio(portfolio: Portfolio | undefined): OwnPortfolio {
  return {
    data: portfolioData(portfolio),
    status: portfolio?.status ?? 'draft',
    publishedAt: portfolio?.publishedAt ? portfolio.publishedAt.toISOString() : null,
  };
}

/** GET /me/portfolio */
export async function getMyPortfolio(db: Db, actor: Actor): Promise<OwnPortfolio> {
  assertCan(actor, 'profile.read', { type: 'profile', ownerId: actor.userId });
  await ensureProfile(db, { userId: actor.userId, name: actor.name });
  return ownPortfolio(await findPortfolio(db, actor.userId));
}

/**
 * PUT /me/portfolio: replaces the blocks and page settings. Blocks only reference data,
 * so the one thing to check beyond the schema is that a Featured block points at one of
 * the owner's own works (a private or unfinished one is simply not drawn).
 */
export async function saveMyPortfolio(
  db: Db,
  revalidator: Revalidator,
  actor: Actor,
  data: PortfolioData,
): Promise<OwnPortfolio> {
  assertCan(actor, 'portfolio.update', { type: 'profile', ownerId: actor.userId });

  const featured = [
    ...new Set(
      data.content.flatMap((block) => (block.type === 'Featured' ? [block.props.artworkId] : [])),
    ),
  ];
  const owned = await findOwnedArtworkIds(db, actor.userId, featured);
  const unavailable = featured.filter((id) => !owned.has(id));
  if (unavailable.length > 0) {
    throw new AppError(
      'PORTFOLIO_ARTWORK_UNAVAILABLE',
      'A Featured block needs one of your works',
      {
        artworkIds: unavailable,
      },
    );
  }

  const profile = await ensureProfile(db, { userId: actor.userId, name: actor.name });
  await updatePortfolioByUserId(db, actor.userId, {
    data,
    schemaVersion: PORTFOLIO_SCHEMA_VERSION,
  });
  revalidator.notify({ type: 'portfolio', username: profile.username });
  return ownPortfolio(await findPortfolio(db, actor.userId));
}

// ---------------------------------------------------------------------------
// Account deletion (ARCHITECTURE.md §7: POST /me/delete, 30 days to change one's mind)

function deletionState(status: Actor['status'], requestedAt: Date | null): AccountDeletionState {
  const pending = status === 'pending_deletion' && requestedAt !== null;
  return {
    status,
    deletesAt: pending
      ? new Date(requestedAt.getTime() + ACCOUNT_DELETION_GRACE_DAYS * DAY_MS).toISOString()
      : null,
  };
}

/**
 * POST /me/delete: the account stops being visible at once (profile and works answer 404)
 * and is erased after the grace period (ROADMAP 10.5). The session stays, so the owner
 * can take the request back.
 */
export async function requestAccountDeletion(
  db: Db,
  revalidator: Revalidator,
  actor: Actor,
  input: AccountDeletionRequest,
  now = new Date(),
): Promise<AccountDeletionState> {
  assertCan(actor, 'account.delete', { type: 'profile', ownerId: actor.userId });

  const profile = await ensureProfile(db, { userId: actor.userId, name: actor.name });
  if (normalizeUsernameInput(input.username) !== profile.username) {
    throw new AppError(
      'DELETION_CONFIRMATION_MISMATCH',
      'Type your username to confirm the deletion',
    );
  }

  await setAccountDeletion(db, actor.userId, now);
  // Hidden at once: the portfolio, its works, and the artist in every list.
  revalidator.notify({ type: 'artist', usernames: [profile.username] });
  return deletionState('pending_deletion', now);
}

/** POST /me/delete/cancel: back to an ordinary, visible account. */
export async function cancelAccountDeletion(
  db: Db,
  revalidator: Revalidator,
  actor: Actor,
): Promise<AccountDeletionState> {
  assertCan(actor, 'account.restore', { type: 'profile', ownerId: actor.userId });
  await setAccountDeletion(db, actor.userId, null);
  const profile = await findProfileByUserId(db, actor.userId);
  if (profile) revalidator.notify({ type: 'artist', usernames: [profile.username] });
  return deletionState('active', null);
}
