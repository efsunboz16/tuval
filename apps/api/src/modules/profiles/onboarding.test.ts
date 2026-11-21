import type { ErrorBody, Me, OnboardingInput, SignupConsents } from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { consents, portfolios, profiles, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testActor } from '../../test/app';
import { useTestDb } from '../../test/db';
import { ensureProfile } from './service';

const EMAIL_CONSENTS: SignupConsents = { acceptTerms: true, acceptPrivacy: true, isMinor: false };

describe('POST /api/v1/me/onboarding', () => {
  const testDb = useTestDb();

  /** An account as the sign-up hook leaves it: email sign-ups carry consents, Google ones do not. */
  async function createAccount(name: string, signup: 'email' | 'google'): Promise<Actor> {
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db
      .insert(user)
      .values({ name, email, emailVerified: true })
      .returning();
    if (!row) throw new Error('user insert failed');
    await ensureProfile(testDb.db, {
      userId: row.id,
      name,
      ...(signup === 'email' ? { consents: EMAIL_CONSENTS } : {}),
    });
    return testActor({ userId: row.id, name, email, onboarded: false });
  }

  function onboard(actor: Actor, body: unknown) {
    const app = buildTestApp({ db: testDb.db, getSession: () => Promise.resolve(actor) });
    return app.request('/api/v1/me/onboarding', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
      body: JSON.stringify(body),
    });
  }

  async function portfolioOf(userId: string) {
    const [row] = await testDb.db.select().from(portfolios).where(eq(portfolios.userId, userId));
    return row;
  }

  it('confirms the username, sets the title and wall, and marks the account onboarded', async () => {
    const actor = await createAccount('Efsun Yılmaz', 'email');
    const input: OnboardingInput = { username: 'efsunyilmaz', title: 'Ressam', wall: 'viridyan' };

    const res = await onboard(actor, input);
    expect(res.status).toBe(200);
    const me = (await res.json()) as Me;

    expect(me.onboarded).toBe(true);
    expect(me.profile).toMatchObject({ username: 'efsunyilmaz', title: 'Ressam' });
    expect(me.portfolio).toEqual({ status: 'published', wall: 'viridyan' });
    // Keeping the suggested username does not use up the free change.
    expect(me.profile.usernameChangeAvailableAt).toBeNull();
    expect((await portfolioOf(actor.userId))?.data.root.props).toMatchObject({
      wall: 'viridyan',
      hanging: 'salon',
    });
  });

  it('uses the free first change when a different username is chosen', async () => {
    const actor = await createAccount('Efsun Yılmaz', 'email');

    const me = (await (
      await onboard(actor, { username: 'efsun.cizer', wall: 'gesso' })
    ).json()) as Me;

    expect(me.profile.username).toBe('efsun.cizer');
    expect(me.profile.usernameChangeAvailableAt).not.toBeNull();
  });

  it('answers USERNAME_TAKEN and changes nothing when the name belongs to someone else', async () => {
    await createAccount('Deniz Kaya', 'email');
    const actor = await createAccount('Efsun Yılmaz', 'email');

    const res = await onboard(actor, { username: 'denizkaya', title: 'Ressam', wall: 'okr' });
    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error.code).toBe('USERNAME_TAKEN');

    const [profile] = await testDb.db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, actor.userId));
    expect(profile).toMatchObject({ username: 'efsunyilmaz', title: null, onboardedAt: null });
    expect((await portfolioOf(actor.userId))?.data.root.props.wall).toBe('gesso');
  });

  it('requires the declarations from a Google sign-up and keeps its portfolio a draft without them', async () => {
    const actor = await createAccount('Ali Can', 'google');

    const res = await onboard(actor, { username: 'alican', wall: 'gesso' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe('CONSENTS_REQUIRED');
    expect((await portfolioOf(actor.userId))?.status).toBe('draft');
  });

  it('rejects a minor without guardian consent', async () => {
    const actor = await createAccount('Ali Can', 'google');

    const res = await onboard(actor, {
      username: 'alican',
      wall: 'gesso',
      consents: { acceptTerms: true, acceptPrivacy: true, isMinor: true },
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });

  it('records the declarations of a Google sign-up and publishes the portfolio', async () => {
    const actor = await createAccount('Ali Can', 'google');

    const res = await onboard(actor, {
      username: 'alican',
      wall: 'prusya',
      consents: { acceptTerms: true, acceptPrivacy: true, isMinor: true, guardianConsent: true },
    });
    expect(res.status).toBe(200);
    const me = (await res.json()) as Me;

    expect(me).toMatchObject({
      consentsPending: false,
      onboarded: true,
      portfolio: { status: 'published', wall: 'prusya' },
      profile: { isMinor: true },
    });
    const recorded = await testDb.db
      .select({ type: consents.type })
      .from(consents)
      .where(eq(consents.userId, actor.userId));
    expect(recorded.map((row) => row.type).sort()).toEqual(['guardian', 'privacy', 'terms']);
  });

  it('ignores declarations once they are on record, so isMinor cannot be flipped later', async () => {
    const actor = await createAccount('Efsun Yılmaz', 'email');

    const me = (await (
      await onboard(actor, {
        username: 'efsunyilmaz',
        wall: 'gesso',
        consents: { acceptTerms: true, acceptPrivacy: true, isMinor: true, guardianConsent: true },
      })
    ).json()) as Me;

    expect(me.profile.isMinor).toBe(false);
  });

  it('rejects an unknown wall colour and a reserved username', async () => {
    const actor = await createAccount('Efsun Yılmaz', 'email');

    expect((await onboard(actor, { username: 'efsunyilmaz', wall: 'pembe' })).status).toBe(400);
    expect((await onboard(actor, { username: 'admin', wall: 'gesso' })).status).toBe(400);
  });

  it('is refused for a suspended account', async () => {
    const actor = await createAccount('Efsun Yılmaz', 'email');

    const res = await onboard(
      { ...actor, status: 'suspended' },
      { username: 'efsunyilmaz', wall: 'gesso' },
    );
    expect(res.status).toBe(403);
  });
});
