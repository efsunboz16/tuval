import {
  positionBetween,
  type ArtworkDetail,
  type ErrorBody,
  type PortfolioData,
  type ProfileArtworksPage,
  type PublicProfile,
} from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { artworkAssets, artworks, portfolios, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, testActor } from '../../test/app';
import { useTestDb } from '../../test/db';
import { createMemoryStorage } from '../../test/storage';
import { insertArtwork } from '../artworks/repository';
import { ensureProfile } from './service';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const SHA = 'a'.repeat(64);

/** Portfolio pages (ROADMAP 4.6): the blocks, the share image and the works a portfolio hangs. */
describe('portfolio endpoints', () => {
  const testDb = useTestDb();

  /** Random surnames: test files run in parallel transactions (see artworks.test.ts). */
  async function createArtist(
    options: { published?: boolean; status?: 'active' | 'suspended'; minor?: boolean } = {},
  ): Promise<Actor & { username: string }> {
    const { published = true, status = 'active', minor = false } = options;
    const suffix = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Ressam ${suffix}`;
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db.insert(user).values({ name, email, status }).returning();
    if (!row) throw new Error('user insert failed');
    const profile = await ensureProfile(testDb.db, {
      userId: row.id,
      name,
      ...(published
        ? { consents: minor ? { ...consents, isMinor: true, guardianConsent: true } : consents }
        : {}),
    });
    return { ...testActor({ userId: row.id, name, email, status }), username: profile.username };
  }

  let last: string | null = null;
  /** A work at the end of the portfolio; `ready` ones get variants (and an og image). */
  async function addArtwork(
    owner: Actor,
    title: string,
    options: {
      visibility?: 'private' | 'profile' | 'public';
      status?: 'processing' | 'ready';
      bucket?: 'public' | 'private';
      slug?: string;
    } = {},
  ) {
    const { visibility = 'profile', status = 'ready', bucket = 'public' } = options;
    last = positionBetween(last, null);
    const artwork = await insertArtwork(testDb.db, {
      ownerId: owner.userId,
      title,
      slug: options.slug ?? `${title.toLowerCase().replace(/\W+/g, '-')}-ab12`,
      medium: 'suluboya',
      visibility,
      status,
      position: last,
      aspectRatio: 0.75,
      thumbhash: status === 'ready' ? 'abc' : null,
      searchText: title,
    });
    if (status === 'ready') {
      await testDb.db.insert(artworkAssets).values([
        ...(['avif', 'webp'] as const).map((format) => ({
          artworkId: artwork.id,
          kind: 'variant' as const,
          variant: 'w320' as const,
          format,
          bucket,
          storageKey: `art/${artwork.id}/w320-00000000.${format}`,
          width: 320,
          height: 427,
          bytes: 1000,
          sha256: SHA,
        })),
        {
          artworkId: artwork.id,
          kind: 'variant' as const,
          variant: 'og' as const,
          format: 'jpeg' as const,
          bucket,
          storageKey: `art/${artwork.id}/og-00000000.jpg`,
          width: 1200,
          height: 630,
          bytes: 1000,
          sha256: SHA,
        },
      ]);
    }
    return artwork;
  }

  const app = (viewer: Actor | null = null) =>
    buildTestApp({
      db: testDb.db,
      storage: createMemoryStorage(),
      getSession: () => Promise.resolve(viewer),
    });
  const listArtworks = async (username: string, query = '', viewer: Actor | null = null) =>
    app(viewer).request(`/api/v1/profiles/${username}/artworks${query}`);
  const titles = async (res: Response) =>
    ((await res.json()) as ProfileArtworksPage).items.map((item) => item.title);

  it("hangs ready, shown works in the artist's order, never private or unfinished ones", async () => {
    const artist = await createArtist();
    await addArtwork(artist, 'Bir');
    await addArtwork(artist, 'Gizli', { visibility: 'private', bucket: 'private' });
    await addArtwork(artist, 'İki', { visibility: 'public' });
    await addArtwork(artist, 'İşleniyor', { status: 'processing' });
    const deleted = await addArtwork(artist, 'Silinmiş');
    await testDb.db
      .update(artworks)
      .set({ deletedAt: new Date() })
      .where(eq(artworks.id, deleted.id));

    const res = await listArtworks(artist.username);
    expect(res.status).toBe(200);
    const page = (await res.clone().json()) as ProfileArtworksPage;
    expect(page.nextCursor).toBeNull();
    expect(page.items.map((item) => item.title)).toEqual(['Bir', 'İki']);
    expect(page.items[0]).toMatchObject({
      artist: { username: artist.username, firstName: 'Ressam' },
      image: { aspectRatio: 0.75, thumbhash: 'abc' },
    });
    // The share image is not one of the drawn variants.
    expect(page.items[0]?.image.variants.map((v) => v.width)).toEqual([320, 320]);
    expect(JSON.stringify(page)).not.toContain('position');

    // The owner sees what visitors see; private works stay in the panel.
    expect(await titles(await listArtworks(artist.username, '', artist))).toEqual(['Bir', 'İki']);
  });

  it('pages through the works with an opaque cursor, and ignores a forged one', async () => {
    const artist = await createArtist();
    for (const title of ['A', 'B', 'C', 'D', 'E']) await addArtwork(artist, title);

    const first = (await (
      await listArtworks(artist.username, '?limit=2')
    ).json()) as ProfileArtworksPage;
    expect(first.items.map((item) => item.title)).toEqual(['A', 'B']);
    const second = (await (
      await listArtworks(artist.username, `?limit=2&cursor=${first.nextCursor}`)
    ).json()) as ProfileArtworksPage;
    expect(second.items.map((item) => item.title)).toEqual(['C', 'D']);
    const third = (await (
      await listArtworks(artist.username, `?limit=2&cursor=${second.nextCursor}`)
    ).json()) as ProfileArtworksPage;
    expect(third).toMatchObject({ nextCursor: null });
    expect(third.items.map((item) => item.title)).toEqual(['E']);

    expect(await titles(await listArtworks(artist.username, '?limit=2&cursor=bozuk'))).toEqual([
      'A',
      'B',
    ]);
    expect((await listArtworks(artist.username, '?limit=49')).status).toBe(400);
  });

  it('answers 404 where the profile itself is hidden', async () => {
    const draft = await createArtist({ published: false });
    const suspended = await createArtist({ status: 'suspended' });
    await addArtwork(draft, 'Taslak');
    await addArtwork(suspended, 'Askıda');

    for (const username of [draft.username, suspended.username, 'boyle.biri.yok']) {
      const res = await listArtworks(username);
      expect(res.status, username).toBe(404);
      expect(((await res.json()) as ErrorBody).error.code).toBe('NOT_FOUND');
    }
    // An unpublished portfolio is still the owner's to look at.
    expect(await titles(await listArtworks(draft.username, '', draft))).toEqual(['Taslak']);
  });

  it('returns the blocks and settings, and the first shown work as the share image', async () => {
    const artist = await createArtist();
    const view = async () =>
      (await (await app().request(`/api/v1/profiles/${artist.username}`)).json()) as PublicProfile;

    expect((await view()).ogImageUrl).toBeNull();

    await addArtwork(artist, 'Gizli', { visibility: 'private', bucket: 'private' });
    const shown = await addArtwork(artist, 'Görünen');
    await addArtwork(artist, 'Sonraki');

    const [portfolio] = await testDb.db
      .select()
      .from(portfolios)
      .where(eq(portfolios.userId, artist.userId));
    if (!portfolio) throw new Error('portfolio missing');
    const data: PortfolioData = {
      root: { props: { wall: 'prusya', hanging: 'grid', label: 'fis' } },
      content: [
        { type: 'Hero', props: { id: 'hero', layout: 'centered' } },
        { type: 'Text', props: { id: 'not', body: 'Merhaba', hidden: true } },
      ],
    };
    await testDb.db.update(portfolios).set({ data }).where(eq(portfolios.id, portfolio.id));

    const profile = await view();
    expect(profile.portfolio).toEqual(data);
    expect(profile.wall).toBe('prusya');
    expect(profile.ogImageUrl).toMatch(new RegExp(`/art/${shown.id}/og-00000000\\.jpg$`));
  });

  describe('GET /profiles/:username/artworks/:slug', () => {
    const detail = (username: string, slug: string, viewer: Actor | null = null) =>
      app(viewer).request(`/api/v1/profiles/${username}/artworks/${slug}`);

    it('finds a work by its address, also by the short id alone after a retitle', async () => {
      const artist = await createArtist();
      const artwork = await addArtwork(artist, 'Gece', { slug: 'gece-manzarasi-k3f9' });

      const res = await detail(artist.username, 'gece-manzarasi-k3f9');
      expect(res.status).toBe(200);
      expect((await res.json()) as ArtworkDetail).toMatchObject({
        id: artwork.id,
        slug: 'gece-manzarasi-k3f9',
        artist: { username: artist.username },
        isOwner: false,
        noindex: false,
        ogImageUrl: expect.stringMatching(/\/og-00000000\.jpg$/) as string,
      });

      // An old title in the link, the same short id: still this work (the page redirects).
      for (const slug of ['eski-baslik-k3f9', 'k3f9', 'GECE-MANZARASI-K3F9']) {
        const old = await detail(artist.username, slug);
        expect(old.status, slug).toBe(200);
        expect(((await old.json()) as ArtworkDetail).slug).toBe('gece-manzarasi-k3f9');
      }
    });

    it('answers 404 for another artist, an unknown id, or a malformed slug', async () => {
      const artist = await createArtist();
      const other = await createArtist();
      await addArtwork(artist, 'Gece', { slug: 'gece-k3f9' });

      for (const [username, slug] of [
        [other.username, 'gece-k3f9'],
        [artist.username, 'gece-zzzz'],
        [artist.username, 'gece-10l1'],
        ['boyle.biri.yok', 'gece-k3f9'],
      ] as const) {
        const res = await detail(username, slug);
        expect(res.status, `${username}/${slug}`).toBe(404);
        expect(((await res.json()) as ErrorBody).error.code).toBe('NOT_FOUND');
      }
    });

    it('shows a private work only to its owner, and unfinished ones to no one', async () => {
      const artist = await createArtist();
      const stranger = await createArtist();
      await addArtwork(artist, 'Gizli', {
        slug: 'gizli-p7q8',
        visibility: 'private',
        bucket: 'private',
      });
      await addArtwork(artist, 'Yarım', { slug: 'yarim-r5s6', status: 'processing' });

      expect((await detail(artist.username, 'gizli-p7q8')).status).toBe(404);
      expect((await detail(artist.username, 'gizli-p7q8', stranger)).status).toBe(404);
      const own = await detail(artist.username, 'gizli-p7q8', artist);
      expect(own.status).toBe(200);
      // Its files are private: no public share image, and never indexed.
      expect((await own.json()) as ArtworkDetail).toMatchObject({
        isOwner: true,
        ogImageUrl: null,
        noindex: true,
      });
      expect((await detail(artist.username, 'yarim-r5s6', artist)).status).toBe(404);
    });

    it("asks search engines not to index a minor's work", async () => {
      const minor = await createArtist({ minor: true });
      await addArtwork(minor, 'Kuş', { slug: 'kus-m2n3' });
      const res = await detail(minor.username, 'kus-m2n3');
      expect(res.status).toBe(200);
      expect(((await res.json()) as ArtworkDetail).noindex).toBe(true);
    });
  });
});
