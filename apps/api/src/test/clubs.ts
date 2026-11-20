import type { ClubRole } from '@tuval/shared';

import type { Db } from '../db/client';
import { clubMembers, user } from '../db/schema';
import type { Actor } from '../lib/session';
import {
  insertClubWithOwner,
  updateClubRow,
  type Club,
  type NewClub,
} from '../modules/clubs/repository';
import { ensureProfile } from '../modules/profiles/service';
import { testActor } from './app';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };

/** Random letters: test files run in parallel transactions and must not collide. */
export const randomWord = (length = 8) =>
  Array.from({ length }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');

/** A user with a profile, as the actor of their requests. */
export async function createPerson(
  db: Db,
  overrides: Partial<typeof user.$inferInsert> = {},
): Promise<Actor & { username: string }> {
  const name = overrides.name ?? `Üye ${randomWord()}`;
  const email = `${crypto.randomUUID()}@example.com`;
  const [row] = await db
    .insert(user)
    .values({ name, email, emailVerified: true, ...overrides })
    .returning();
  if (!row) throw new Error('user insert failed');
  const profile = await ensureProfile(db, { userId: row.id, name, consents });
  return {
    ...testActor({
      userId: row.id,
      name,
      email,
      emailVerified: row.emailVerified,
      platformRole: row.platformRole,
      status: row.status,
    }),
    username: profile.username,
  };
}

/** A club owned by `owner`, with `members` added in the given roles. */
export async function createTestClub(
  db: Db,
  owner: Actor,
  options: {
    values?: Partial<NewClub>;
    members?: { actor: Actor; role: Exclude<ClubRole, 'owner'> }[];
  } = {},
): Promise<Club> {
  const name = `Kulüp ${randomWord()}`;
  const club = await insertClubWithOwner(
    db,
    {
      slug: `kulup-${randomWord()}`,
      name,
      schoolName: 'Deneme Lisesi',
      schoolType: 'lise',
      city: 'İzmir',
      cityKey: 'izmir',
      visibility: 'public',
      joinPolicy: 'invite_only',
      status: 'active',
      createdBy: owner.userId,
      searchText: `${name.toLocaleLowerCase('tr-TR')} deneme lisesi izmir`,
      ...options.values,
    },
    owner.userId,
  );
  const members = options.members ?? [];
  if (members.length > 0) {
    await db
      .insert(clubMembers)
      .values(members.map(({ actor, role }) => ({ clubId: club.id, userId: actor.userId, role })));
    return updateClubRow(db, club.id, { memberCount: 1 + members.length });
  }
  return club;
}
