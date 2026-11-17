import { eq, inArray } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createAuth } from '../auth';
import { account, consents, portfolios, profiles, user } from '../db/schema';
import { buildTestApp, TEST_APP_URL, testLogger } from '../test/app';
import { useTestDb } from '../test/db';
import { seedArtists } from './artists';
import { SEED_CATALOG, seedEmail } from './catalog';

describe('seedArtists', () => {
  const testDb = useTestDb();
  const artists = SEED_CATALOG.artists;
  const usernames = artists.map((artist) => artist.username);

  it('creates every artist with a published portfolio on their own wall, and is idempotent', async () => {
    const first = await seedArtists(testDb.db, { artists, logger: testLogger });
    expect(first.created).toEqual(usernames);

    const rows = await testDb.db
      .select({ profile: profiles, portfolio: portfolios, user })
      .from(profiles)
      .innerJoin(portfolios, eq(portfolios.userId, profiles.userId))
      .innerJoin(user, eq(user.id, profiles.userId))
      .where(inArray(profiles.username, usernames));
    expect(rows).toHaveLength(artists.length);

    for (const artist of artists) {
      const row = rows.find(({ profile }) => profile.username === artist.username)!;
      expect(row.user.email).toBe(seedEmail(artist.username));
      expect(row.user.emailVerified).toBe(true);
      expect(row.user.platformRole).toBe(artist.platformRole);
      expect(row.profile).toMatchObject({
        firstName: artist.firstName,
        lastName: artist.lastName,
        title: artist.title,
        isMinor: artist.isMinor,
      });
      expect(row.profile.onboardedAt).not.toBeNull();
      expect(row.portfolio.status).toBe('published');
      expect(row.portfolio.data.root.props).toEqual(artist.portfolio);
    }

    // Minors carry the guardian consent as a sign-up would record it.
    const minor = rows.find(({ profile }) => profile.isMinor)!;
    const minorConsents = await testDb.db
      .select({ type: consents.type })
      .from(consents)
      .where(eq(consents.userId, minor.user.id));
    expect(minorConsents.map((row) => row.type).sort()).toEqual(['guardian', 'privacy', 'terms']);

    // No password given: nobody can sign in.
    const credentials = await testDb.db
      .select()
      .from(account)
      .where(
        inArray(
          account.userId,
          rows.map((row) => row.user.id),
        ),
      );
    expect(credentials).toHaveLength(0);

    const second = await seedArtists(testDb.db, { artists, logger: testLogger });
    expect(second).toEqual({ created: [], existing: usernames, conflicts: [] });
  });

  it('skips an artist whose username someone else already has', async () => {
    const [someone] = await testDb.db
      .insert(user)
      .values({ name: 'Başka Biri', email: 'baska@example.com', emailVerified: true })
      .returning();
    await testDb.db.insert(profiles).values({
      userId: someone!.id,
      username: artists[0]!.username,
      firstName: 'Başka',
      lastName: 'Biri',
      searchText: 'baska biri',
    });

    const result = await seedArtists(testDb.db, {
      artists: artists.slice(0, 2),
      logger: testLogger,
    });
    expect(result.conflicts).toEqual([artists[0]!.username]);
    expect(result.created).toEqual([artists[1]!.username]);
  });

  it('lets seed artists sign in when a password is given', async () => {
    const password = 'ornek-sifre-123';
    await seedArtists(testDb.db, { artists: artists.slice(0, 1), logger: testLogger, password });

    const auth = createAuth({
      db: testDb.db,
      mailer: { send: () => Promise.resolve() },
      logger: testLogger,
      secret: 'test-only-secret-test-only-secret-0000',
      baseUrl: TEST_APP_URL,
      appUrl: TEST_APP_URL,
      isDevelopment: false,
    });
    const app = buildTestApp({ authHandler: auth.handler });
    const response = await app.request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
      body: JSON.stringify({ email: seedEmail(artists[0]!.username), password }),
    });
    expect(response.status).toBe(200);
  });
});
