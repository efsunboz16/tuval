import { CONSENT_VERSION, defaultPortfolio, signupConsentsSchema } from '@tuval/shared';
import { eq, like } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createAuth } from '../../auth';
import { consents, portfolios, profiles, user } from '../../db/schema';
import { createLogger } from '../../lib/logger';
import { buildTestApp } from '../../test/app';
import { useTestDb } from '../../test/db';
import { ensureProfile } from './service';

const APP_URL = 'http://localhost:3000';
const logger = createLogger({ level: 'silent', pretty: false });
const adultConsents = signupConsentsSchema.parse({ acceptTerms: true, acceptPrivacy: true });

// Every query here is narrowed to this test's own people: other files (the concurrency
// tests) commit rows of their own while this one runs.
describe('profiles', () => {
  const testDb = useTestDb();

  async function userIdOf(email: string) {
    const [row] = await testDb.db.select({ id: user.id }).from(user).where(eq(user.email, email));
    return row?.id ?? '';
  }

  async function createUser(name: string, email = `${crypto.randomUUID()}@example.com`) {
    const [row] = await testDb.db.insert(user).values({ name, email }).returning();
    if (!row) throw new Error('user insert failed');
    return row;
  }

  function signUp(body: Record<string, unknown>) {
    const auth = createAuth({
      db: testDb.db,
      mailer: { send: () => Promise.resolve() },
      logger,
      secret: 'test-only-secret-test-only-secret-0000',
      baseUrl: APP_URL,
      appUrl: APP_URL,
      isDevelopment: false,
    });
    const app = buildTestApp({ authHandler: auth.handler });
    return app.request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: APP_URL },
      body: JSON.stringify(body),
    });
  }

  describe('sign-up hook', () => {
    const form = {
      email: 'efsun@example.com',
      password: 'cok-gizli-sifre-1',
      name: 'Efsun Yılmaz',
      acceptTerms: true,
      acceptPrivacy: true,
    };

    it('creates a profile, a published default portfolio and consent records', async () => {
      expect((await signUp(form)).status).toBe(200);

      const [created] = await testDb.db.select().from(user).where(eq(user.email, form.email));
      const userId = created?.id ?? '';

      const [profile] = await testDb.db.select().from(profiles).where(eq(profiles.userId, userId));
      expect(profile).toMatchObject({
        username: 'efsunyilmaz',
        firstName: 'Efsun',
        lastName: 'Yılmaz',
        isMinor: false,
        links: [],
        searchText: 'efsun yilmaz efsunyilmaz',
      });

      const [portfolio] = await testDb.db
        .select()
        .from(portfolios)
        .where(eq(portfolios.userId, userId));
      expect(portfolio).toMatchObject({
        status: 'published',
        schemaVersion: 1,
        data: defaultPortfolio(),
      });
      expect(portfolio?.publishedAt).toBeInstanceOf(Date);

      const recorded = await testDb.db.select().from(consents).where(eq(consents.userId, userId));
      expect(recorded.map((row) => row.type).sort()).toEqual(['privacy', 'terms']);
      expect(recorded.every((row) => row.version === CONSENT_VERSION)).toBe(true);
    });

    it('gives the second "Efsun Yılmaz" a different username', async () => {
      await signUp(form);
      await signUp({ ...form, email: 'efsun2@example.com' });
      await signUp({ ...form, email: 'efsun3@example.com' });

      const rows = await testDb.db
        .select({ username: profiles.username })
        .from(profiles)
        .where(like(profiles.username, 'efsun%'));
      expect(rows.map((row) => row.username).sort()).toEqual([
        'efsun.yilmaz',
        'efsunyilmaz',
        'efsunyilmaz2',
      ]);
    });

    it('marks minors and records guardian consent', async () => {
      await signUp({ ...form, isMinor: true, guardianConsent: true });

      const userId = await userIdOf(form.email);
      const [profile] = await testDb.db.select().from(profiles).where(eq(profiles.userId, userId));
      expect(profile?.isMinor).toBe(true);
      const recorded = await testDb.db
        .select({ type: consents.type })
        .from(consents)
        .where(eq(consents.userId, userId));
      expect(recorded.map((row) => row.type).sort()).toEqual(['guardian', 'privacy', 'terms']);
    });

    it.each([
      ['no consent fields', {}],
      ['terms not accepted', { acceptTerms: false, acceptPrivacy: true }],
      ['minor without guardian consent', { acceptTerms: true, acceptPrivacy: true, isMinor: true }],
    ])('rejects sign-up with %s and creates nothing', async (_label, consentFields) => {
      const res = await signUp({
        email: form.email,
        password: form.password,
        name: form.name,
        ...consentFields,
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'CONSENTS_REQUIRED' });
      expect(await testDb.db.select().from(user).where(eq(user.email, form.email))).toHaveLength(0);
      expect(
        await testDb.db.select().from(profiles).where(like(profiles.username, 'efsun%')),
      ).toHaveLength(0);
    });
  });

  describe('ensureProfile', () => {
    it('never assigns a reserved username', async () => {
      for (const name of ['Admin', 'Tuval', 'Kulüpler', 'Keşfet', 'Mağazin', 'Panel']) {
        const created = await createUser(name);
        const profile = await ensureProfile(testDb.db, { userId: created.id, name });
        expect(profile.username, name).toMatch(/^[a-z]+2$/);
      }
    });

    it('is idempotent: a second call returns the same profile and adds nothing', async () => {
      const created = await createUser('Efsun Yılmaz');
      const input = { userId: created.id, name: created.name, consents: adultConsents };

      const first = await ensureProfile(testDb.db, input);
      const second = await ensureProfile(testDb.db, { ...input, name: 'Başka Ad' });

      expect(second).toEqual(first);
      const mine = created.id;
      expect(await testDb.db.select().from(profiles).where(eq(profiles.userId, mine))).toHaveLength(
        1,
      );
      expect(
        await testDb.db.select().from(portfolios).where(eq(portfolios.userId, mine)),
      ).toHaveLength(1);
      expect(await testDb.db.select().from(consents).where(eq(consents.userId, mine))).toHaveLength(
        2,
      );
    });

    it('creates a draft portfolio and no consents when none were declared (Google sign-up)', async () => {
      const created = await createUser('Deniz Kaya');

      await ensureProfile(testDb.db, { userId: created.id, name: created.name });

      const [portfolio] = await testDb.db
        .select()
        .from(portfolios)
        .where(eq(portfolios.userId, created.id));
      expect(portfolio).toMatchObject({ status: 'draft', publishedAt: null });
      expect(
        await testDb.db.select().from(consents).where(eq(consents.userId, created.id)),
      ).toHaveLength(0);
    });

    it('falls back to a generic username for names without Latin letters', async () => {
      const first = await createUser('Привет Мир');
      const second = await createUser('مرحبا');

      expect(
        (await ensureProfile(testDb.db, { userId: first.id, name: first.name })).username,
      ).toBe('sanatci');
      expect(
        (await ensureProfile(testDb.db, { userId: second.id, name: second.name })).username,
      ).toBe('sanatci2');
    });

    it('handles a single-word name', async () => {
      const created = await createUser('Efsun');
      const profile = await ensureProfile(testDb.db, { userId: created.id, name: created.name });
      expect(profile).toMatchObject({ username: 'efsun', firstName: 'Efsun', lastName: '' });
    });

    it('skips usernames that are already taken, however many there are', async () => {
      const usernames: string[] = [];
      for (let n = 0; n < 6; n += 1) {
        const created = await createUser('Ali Can');
        usernames.push(
          (await ensureProfile(testDb.db, { userId: created.id, name: created.name })).username,
        );
      }
      expect(usernames).toEqual(['alican', 'ali.can', 'alican2', 'alican3', 'alican4', 'alican5']);
    });
  });
});
