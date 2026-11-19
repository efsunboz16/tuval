import type { ErrorBody, Me, OwnProfile, UsernameAvailability } from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { consents, portfolios, profiles, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testActor } from '../../test/app';
import { createMemoryRevalidator } from '../../lib/revalidate';
import { useTestDb } from '../../test/db';
import { changeUsername, ensureProfile } from './service';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('/api/v1/me', () => {
  const testDb = useTestDb();

  async function createActor(
    name = 'Efsun Yılmaz',
    overrides: Partial<Actor> = {},
  ): Promise<Actor> {
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db
      .insert(user)
      .values({ name, email, emailVerified: true })
      .returning();
    if (!row) throw new Error('user insert failed');
    return testActor({ userId: row.id, name, email, ...overrides });
  }

  function appFor(actor: Actor | null) {
    const app = buildTestApp({ db: testDb.db, getSession: () => Promise.resolve(actor) });
    const send = (
      method: string,
      path: string,
      body?: unknown,
      headers: Record<string, string> = {},
    ) =>
      app.request(`/api/v1/me${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          origin: TEST_APP_URL,
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return { app, send };
  }

  describe('without a session', () => {
    it.each([
      ['GET', '', undefined],
      ['PATCH', '/profile', { title: 'Ressam' }],
      ['GET', '/username-available?u=efsun', undefined],
      ['PATCH', '/username', { username: 'efsun' }],
      ['POST', '/onboarding', { username: 'efsun', wall: 'gesso' }],
      ['POST', '/media/upload-url', { purpose: 'avatar', mime: 'image/png', bytes: 100 }],
      ['POST', '/media/complete', { purpose: 'avatar', key: 'uploads/x/avatar/y' }],
    ])('%s /me%s responds 401 UNAUTHENTICATED', async (method, path, body) => {
      const res = await appFor(null).send(method, path, body);
      expect(res.status).toBe(401);
      expect(((await res.json()) as ErrorBody).error.code).toBe('UNAUTHENTICATED');
    });
  });

  describe('GET /me', () => {
    it('creates the missing profile and portfolio, and reports pending consents', async () => {
      const actor = await createActor('Deniz Kaya');

      const res = await appFor(actor).send('GET', '');
      expect(res.status).toBe(200);
      const me = (await res.json()) as Me;

      expect(me).toEqual({
        user: {
          id: actor.userId,
          email: actor.email,
          emailVerified: true,
          platformRole: 'user',
          status: 'active',
          deletesAt: null,
        },
        profile: {
          username: 'denizkaya',
          firstName: 'Deniz',
          lastName: 'Kaya',
          title: null,
          bio: null,
          city: null,
          school: null,
          links: [],
          avatarUrl: null,
          isMinor: false,
          usernameChangeAvailableAt: null,
        },
        portfolio: { status: 'draft', wall: 'gesso' },
        consentsPending: true,
        onboarded: false,
        clubs: [],
        unreadNotifications: 0,
      });
      expect(
        await testDb.db.select().from(portfolios).where(eq(portfolios.userId, actor.userId)),
      ).toHaveLength(1);
    });

    it('reports consents as settled once terms and privacy are on record', async () => {
      const actor = await createActor();
      await ensureProfile(testDb.db, {
        userId: actor.userId,
        name: actor.name,
        consents: { acceptTerms: true, acceptPrivacy: true, isMinor: false },
      });

      const me = (await (await appFor(actor).send('GET', '')).json()) as Me;
      expect(me.consentsPending).toBe(false);
      expect(me.portfolio.status).toBe('published');
    });

    it('never leaks internal fields', async () => {
      const actor = await createActor();
      const text = await (await appFor(actor).send('GET', '')).text();

      for (const secret of [
        'searchText',
        'search_text',
        'avatarKey',
        'coverKey',
        'password',
        'token',
      ]) {
        expect(text).not.toContain(secret);
      }
    });

    it('lets a suspended user read their own data', async () => {
      const actor = await createActor('Efsun Yılmaz', { status: 'suspended' });
      expect((await appFor(actor).send('GET', '')).status).toBe(200);
    });
  });

  describe('PATCH /me/profile', () => {
    it('updates fields, trims them, and refreshes the search text and display name', async () => {
      const actor = await createActor();
      const { send } = appFor(actor);

      const res = await send('PATCH', '/profile', {
        firstName: '  Işıl ',
        lastName: 'Çağlar',
        title: 'İllüstratör',
        bio: 'Suluboya ve mürekkep.',
        city: 'İzmir',
        links: [{ label: 'Instagram', url: 'https://instagram.com/isil' }],
      });
      expect(res.status).toBe(200);
      expect((await res.json()) as OwnProfile).toMatchObject({
        firstName: 'Işıl',
        lastName: 'Çağlar',
        title: 'İllüstratör',
        city: 'İzmir',
        links: [{ label: 'Instagram', url: 'https://instagram.com/isil' }],
      });

      const [profile] = await testDb.db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, actor.userId));
      expect(profile?.searchText).toBe('isil caglar efsunyilmaz');
      const [account] = await testDb.db.select().from(user).where(eq(user.id, actor.userId));
      expect(account?.name).toBe('Işıl Çağlar');
    });

    it('clears optional fields with null or an empty string, leaving others untouched', async () => {
      const actor = await createActor();
      const { send } = appFor(actor);
      await send('PATCH', '/profile', { title: 'Ressam', bio: 'Merhaba', city: 'Ankara' });

      const res = await send('PATCH', '/profile', { title: null, bio: '   ' });
      expect((await res.json()) as OwnProfile).toMatchObject({
        title: null,
        bio: null,
        city: 'Ankara',
      });
    });

    it.each([
      ['an empty body', {}],
      ['a bio over 600 characters', { bio: 'a'.repeat(601) }],
      [
        'more than 6 links',
        {
          links: Array.from({ length: 7 }, (_, n) => ({
            label: `l${n}`,
            url: 'https://example.com',
          })),
        },
      ],
      ['a non-https link', { links: [{ label: 'Site', url: 'http://example.com' }] }],
      ['a javascript: link', { links: [{ label: 'Site', url: 'javascript:alert(1)' }] }],
      ['an empty first name', { firstName: '  ' }],
    ])('rejects %s with VALIDATION_ERROR', async (_label, body) => {
      const res = await appFor(await createActor()).send('PATCH', '/profile', body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    });

    it('ignores fields a client must not set', async () => {
      const actor = await createActor();
      await appFor(actor).send('PATCH', '/profile', {
        title: 'Ressam',
        username: 'admin',
        isMinor: true,
        userId: '019a8f2e-0000-7000-8000-000000000001',
        searchText: 'hacked',
      });

      const [profile] = await testDb.db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, actor.userId));
      expect(profile).toMatchObject({ username: 'efsunyilmaz', isMinor: false, title: 'Ressam' });
      expect(profile?.searchText).toBe('efsun yilmaz efsunyilmaz');
    });

    it('refuses a suspended user with FORBIDDEN and changes nothing', async () => {
      const actor = await createActor('Efsun Yılmaz', { status: 'suspended' });
      const { send } = appFor(actor);
      await send('GET', '');

      const res = await send('PATCH', '/profile', { title: 'Ressam' });
      expect(res.status).toBe(403);
      const [profile] = await testDb.db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, actor.userId));
      expect(profile?.title).toBeNull();
    });

    it('rejects a write from another origin, but accepts one without an Origin header', async () => {
      const actor = await createActor();
      const { app, send } = appFor(actor);

      const crossSite = await send(
        'PATCH',
        '/profile',
        { title: 'x' },
        { origin: 'https://evil.example' },
      );
      expect(crossSite.status).toBe(403);

      const nonBrowser = await app.request('/api/v1/me/profile', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Ressam' }),
      });
      expect(nonBrowser.status).toBe(200);
    });
  });

  describe('GET /me/username-available', () => {
    async function check(actor: Actor, value: string) {
      const res = await appFor(actor).send(
        'GET',
        `/username-available?u=${encodeURIComponent(value)}`,
      );
      expect(res.status).toBe(200);
      return (await res.json()) as UsernameAvailability;
    }

    it('reports a free name as available', async () => {
      expect(await check(await createActor(), 'yeni.isim')).toEqual({
        username: 'yeni.isim',
        available: true,
        reason: null,
        suggestion: null,
      });
    });

    it('lowercases with Turkish rules before checking', async () => {
      expect((await check(await createActor(), '  ISIK ')).username).toBe('ısık');
      expect((await check(await createActor(), 'DENIZ')).reason).toBe('invalid');
      expect((await check(await createActor(), 'Efsun')).available).toBe(true);
    });

    it('reports a taken name with a free suggestion', async () => {
      const first = await createActor('Ali Can');
      await appFor(first).send('GET', '');

      expect(await check(await createActor('Başka Biri'), 'alican')).toEqual({
        username: 'alican',
        available: false,
        reason: 'taken',
        suggestion: 'alican2',
      });
    });

    it('treats your own current username as available', async () => {
      const actor = await createActor('Ali Can');
      await appFor(actor).send('GET', '');
      expect((await check(actor, 'alican')).available).toBe(true);
    });

    it('reports reserved and invalid names', async () => {
      const actor = await createActor();
      expect(await check(actor, 'admin')).toMatchObject({
        available: false,
        reason: 'reserved',
        suggestion: 'admin2',
      });
      expect(await check(actor, 'ab')).toMatchObject({
        available: false,
        reason: 'invalid',
        suggestion: null,
      });
      expect(await check(actor, 'efsun yılmaz')).toMatchObject({
        available: false,
        reason: 'invalid',
      });
    });
  });

  describe('PATCH /me/username', () => {
    it('changes the username once for free and updates the search text', async () => {
      const actor = await createActor();
      const res = await appFor(actor).send('PATCH', '/username', { username: 'efsun' });

      expect(res.status).toBe(200);
      const profile = (await res.json()) as OwnProfile;
      expect(profile.username).toBe('efsun');
      expect(profile.usernameChangeAvailableAt).not.toBeNull();

      const [row] = await testDb.db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, actor.userId));
      expect(row?.searchText).toBe('efsun yilmaz efsun');
    });

    it('refuses a second change within 30 days and says when it becomes possible', async () => {
      const actor = await createActor();
      const { send } = appFor(actor);
      await send('PATCH', '/username', { username: 'efsun' });

      const res = await send('PATCH', '/username', { username: 'efsun.y' });
      expect(res.status).toBe(409);
      const body = (await res.json()) as ErrorBody;
      expect(body.error.code).toBe('USERNAME_CHANGE_TOO_SOON');

      const availableAt = new Date(body.error.details.availableAt as string).getTime();
      expect(availableAt - Date.now()).toBeGreaterThan(29 * DAY_MS);
      expect(availableAt - Date.now()).toBeLessThanOrEqual(30 * DAY_MS);
    });

    it('allows another change once 30 days have passed', async () => {
      const actor = await createActor();
      const start = new Date('2026-01-01T00:00:00Z');
      await changeUsername(testDb.db, createMemoryRevalidator(), actor, 'efsun', start);

      await expect(
        changeUsername(
          testDb.db,
          createMemoryRevalidator(),
          actor,
          'efsun.y',
          new Date(start.getTime() + 30 * DAY_MS - 1000),
        ),
      ).rejects.toMatchObject({ code: 'USERNAME_CHANGE_TOO_SOON' });

      const later = await changeUsername(
        testDb.db,
        createMemoryRevalidator(),
        actor,
        'efsun.y',
        new Date(start.getTime() + 30 * DAY_MS),
      );
      expect(later.username).toBe('efsun.y');
    });

    it('does not count re-submitting the current username as a change', async () => {
      const actor = await createActor();
      const { send } = appFor(actor);

      const same = await send('PATCH', '/username', { username: 'efsunyilmaz' });
      expect(((await same.json()) as OwnProfile).usernameChangeAvailableAt).toBeNull();
      expect((await send('PATCH', '/username', { username: 'efsun' })).status).toBe(200);
    });

    it('responds 409 USERNAME_TAKEN for a name someone else has, and keeps the old one', async () => {
      const other = await createActor('Ali Can');
      await appFor(other).send('GET', '');
      const actor = await createActor();

      const res = await appFor(actor).send('PATCH', '/username', { username: 'alican' });
      expect(res.status).toBe(409);
      expect(((await res.json()) as ErrorBody).error.code).toBe('USERNAME_TAKEN');

      const [row] = await testDb.db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, actor.userId));
      expect(row).toMatchObject({ username: 'efsunyilmaz', usernameChangedAt: null });
    });

    it.each(['admin', 'tuval', 'ab', 'Efsun', 'efsun yilmaz', 'efsun..y'])(
      'rejects %s with VALIDATION_ERROR',
      async (username) => {
        const res = await appFor(await createActor()).send('PATCH', '/username', { username });
        expect(res.status).toBe(400);
        expect(((await res.json()) as ErrorBody).error.code).toBe('VALIDATION_ERROR');
      },
    );

    it('refuses a suspended user', async () => {
      const actor = await createActor('Efsun Yılmaz', { status: 'suspended' });
      expect((await appFor(actor).send('PATCH', '/username', { username: 'efsun' })).status).toBe(
        403,
      );
    });
  });

  describe('rate limiting', () => {
    it('answers 429 RATE_LIMITED with Retry-After after 30 writes in a minute, per user', async () => {
      const actor = await createActor();
      const { send } = appFor(actor);

      for (let n = 0; n < 30; n += 1) {
        expect((await send('PATCH', '/profile', { title: `Unvan ${n}` })).status).toBe(200);
      }
      const limited = await send('PATCH', '/profile', { title: 'bir fazla' });
      expect(limited.status).toBe(429);
      expect(((await limited.json()) as ErrorBody).error.code).toBe('RATE_LIMITED');
      expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);

      // Reads are not affected by the write limit.
      expect((await send('GET', '')).status).toBe(200);
    });
  });

  it('records nothing in consents just by reading', async () => {
    const actor = await createActor();
    await appFor(actor).send('GET', '');
    expect(
      await testDb.db.select().from(consents).where(eq(consents.userId, actor.userId)),
    ).toHaveLength(0);
  });
});
