import { defaultPortfolio, type ErrorBody, type PublicProfile } from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { portfolios, profiles, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, testActor } from '../../test/app';
import { useTestDb } from '../../test/db';
import { ensureProfile } from './service';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };

describe('GET /api/v1/profiles/:username', () => {
  const testDb = useTestDb();

  async function createArtist(
    name: string,
    options: { published?: boolean; minor?: boolean; status?: 'active' | 'suspended' } = {},
  ): Promise<Actor> {
    const { published = true, minor = false, status = 'active' } = options;
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db.insert(user).values({ name, email, status }).returning();
    if (!row) throw new Error('user insert failed');

    await ensureProfile(testDb.db, {
      userId: row.id,
      name,
      ...(published
        ? { consents: minor ? { ...consents, isMinor: true, guardianConsent: true } : consents }
        : {}),
    });
    await testDb.db
      .update(profiles)
      .set({
        title: 'Ressam',
        bio: 'Suluboya.',
        city: 'İzmir',
        school: 'Güzel Sanatlar Lisesi',
        links: [{ label: 'Site', url: 'https://example.com' }],
      })
      .where(eq(profiles.userId, row.id));

    return testActor({ userId: row.id, name, email, status });
  }

  const view = (username: string, viewer: Actor | null = null) =>
    buildTestApp({ db: testDb.db, getSession: () => Promise.resolve(viewer) }).request(
      `/api/v1/profiles/${username}`,
    );

  it('shows a published profile to visitors, without any private field', async () => {
    const artist = await createArtist('Efsun Yılmaz');

    const res = await view('efsunyilmaz');
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text) as PublicProfile).toEqual({
      username: 'efsunyilmaz',
      firstName: 'Efsun',
      lastName: 'Yılmaz',
      title: 'Ressam',
      bio: 'Suluboya.',
      city: 'İzmir',
      school: 'Güzel Sanatlar Lisesi',
      links: [{ label: 'Site', url: 'https://example.com' }],
      avatarUrl: null,
      wall: 'gesso',
      portfolio: defaultPortfolio(),
      ogImageUrl: null,
      noindex: false,
      isOwner: false,
    });
    for (const secret of [artist.email, artist.userId, 'searchText', 'isMinor', 'avatarKey']) {
      expect(text).not.toContain(secret);
    }
  });

  it('withholds city, school and links for a self-declared minor and asks not to be indexed', async () => {
    await createArtist('Deniz Kaya', { minor: true });

    const profile = (await (await view('denizkaya')).json()) as PublicProfile;
    expect(profile).toMatchObject({ city: null, school: null, links: [], noindex: true });
    expect(profile.title).toBe('Ressam');
  });

  it('hides an unpublished profile from everyone but its owner', async () => {
    const owner = await createArtist('Ali Can', { published: false });
    const stranger = await createArtist('Başka Biri');

    expect((await view('alican')).status).toBe(404);
    expect((await view('alican', stranger)).status).toBe(404);

    const own = await view('alican', owner);
    expect(own.status).toBe(200);
    expect((await own.json()) as PublicProfile).toMatchObject({ isOwner: true, noindex: true });
  });

  it('hides a suspended artist from others', async () => {
    await createArtist('Ali Can', { status: 'suspended' });
    expect((await view('alican')).status).toBe(404);
  });

  it('answers 404 NOT_FOUND for an unknown username, same as for a hidden one', async () => {
    await createArtist('Ali Can', { published: false });

    const unknown = await view('boyle-biri-yok');
    const hidden = await view('alican');
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual(await hidden.json());
    expect(((await (await view('yok')).json()) as ErrorBody).error.code).toBe('NOT_FOUND');
  });

  it('matches usernames case-insensitively', async () => {
    await createArtist('Efsun Yılmaz');
    expect((await view('EfsunYilmaz')).status).toBe(200);
  });

  it("returns the portfolio's wall colour", async () => {
    const artist = await createArtist('Efsun Yılmaz');
    const [portfolio] = await testDb.db
      .select()
      .from(portfolios)
      .where(eq(portfolios.userId, artist.userId));
    if (!portfolio) throw new Error('portfolio missing');
    const data = portfolio.data;
    await testDb.db
      .update(portfolios)
      .set({ data: { ...data, root: { props: { ...data.root.props, wall: 'viridyan' } } } })
      .where(eq(portfolios.userId, artist.userId));

    expect(((await (await view('efsunyilmaz')).json()) as PublicProfile).wall).toBe('viridyan');
  });

  it('marks the owner when they view their own published profile', async () => {
    const owner = await createArtist('Efsun Yılmaz');
    expect((await (await view('efsunyilmaz', owner)).json()) as PublicProfile).toMatchObject({
      isOwner: true,
      noindex: false,
    });
  });
});
