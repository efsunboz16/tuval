import { positionBetween, type Home } from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { artworkAssets, portfolios, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, testActor } from '../../test/app';
import { createTestClub } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import { createMemoryStorage } from '../../test/storage';
import { insertArtwork } from '../artworks/repository';
import { insertPost } from '../posts/repository';
import { ensureProfile } from '../profiles/service';
import { buildHome, createHomeCache } from './service';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const SHA = 'a'.repeat(64);
const DAY = 86_400_000;
const NOW = new Date('2026-11-18T09:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

describe('GET /home', () => {
  const testDb = useTestDb();
  const storage = createMemoryStorage();

  /** Random names: test files run in parallel transactions (see artworks.test.ts). */
  async function createArtist(): Promise<Actor & { username: string }> {
    const suffix = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Ressam ${suffix}`;
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db.insert(user).values({ name, email }).returning();
    if (!row) throw new Error('user insert failed');
    const profile = await ensureProfile(testDb.db, { userId: row.id, name, consents });
    return { ...testActor({ userId: row.id, name, email }), username: profile.username };
  }

  let last: string | null = null;
  async function addWork(
    owner: Actor,
    title: string,
    options: {
      publishedAt?: Date;
      featuredAt?: Date | null;
      visibility?: 'private' | 'profile' | 'public';
      status?: 'processing' | 'ready';
    } = {},
  ) {
    last = positionBetween(last, null);
    const status = options.status ?? 'ready';
    const artwork = await insertArtwork(testDb.db, {
      ownerId: owner.userId,
      title,
      slug: `${title.toLowerCase().replace(/\W+/g, '-')}-ab12`,
      medium: 'suluboya',
      visibility: options.visibility ?? 'public',
      status,
      position: last,
      aspectRatio: 0.75,
      thumbhash: 'abc',
      publishedAt: options.publishedAt ?? daysAgo(1),
      featuredAt: options.featuredAt ?? null,
      searchText: title,
    });
    if (status === 'ready') {
      await testDb.db.insert(artworkAssets).values(
        (['avif', 'webp'] as const).map((format) => ({
          artworkId: artwork.id,
          kind: 'variant' as const,
          variant: 'w320' as const,
          format,
          bucket: 'public' as const,
          storageKey: `art/${artwork.id}/w320-00000000.${format}`,
          width: 320,
          height: 427,
          bytes: 1000,
          sha256: SHA,
        })),
      );
    }
    return artwork;
  }

  const titles = (items: { title: string }[]) => items.map((item) => item.title).sort();

  describe('the wall', () => {
    it('hangs recent featured works and the newest public ones, 2 per artist', async () => {
      const editorChoice = await createArtist();
      const prolific = await createArtist();
      const others = [await createArtist(), await createArtist(), await createArtist()];

      await addWork(editorChoice, 'Seçki 1', { featuredAt: daysAgo(2), publishedAt: daysAgo(50) });
      await addWork(editorChoice, 'Seçki 2', { featuredAt: daysAgo(3), publishedAt: daysAgo(51) });
      // A third choice of the same artist: over the per-artist limit.
      await addWork(editorChoice, 'Seçki 3', { featuredAt: daysAgo(4), publishedAt: daysAgo(52) });
      for (let index = 0; index < 5; index += 1) {
        await addWork(prolific, `Çok ${index}`, { publishedAt: daysAgo(1 + index / 10) });
      }
      for (const [index, artist] of others.entries()) {
        await addWork(artist, `Diğer ${index}`, { publishedAt: daysAgo(5) });
      }

      const home = await buildHome(testDb.db, storage, NOW);
      expect(titles(home.wall.artworks)).toEqual(
        ['Seçki 1', 'Seçki 2', 'Çok 0', 'Çok 1', 'Diğer 0', 'Diğer 1', 'Diğer 2'].sort(),
      );
      expect(home.wall).toMatchObject({ artworkCount: 7, artistCount: 5, day: '2026-11-18' });
    });

    it('leaves out what the public gallery does not show, and old choices', async () => {
      const artist = await createArtist();
      const suspended = await createArtist();
      const unpublished = await createArtist();
      await addWork(artist, 'Görünen');
      await addWork(artist, 'Eski seçki', { featuredAt: daysAgo(40), publishedAt: daysAgo(400) });
      await addWork(artist, 'Profilde', { visibility: 'profile' });
      await addWork(artist, 'Gizli', { visibility: 'private' });
      await addWork(artist, 'İşleniyor', { status: 'processing' });
      await addWork(suspended, 'Askıda');
      await testDb.db
        .update(user)
        .set({ status: 'suspended' })
        .where(eq(user.id, suspended.userId));
      await addWork(unpublished, 'Taslak portfolyo');
      await testDb.db
        .update(portfolios)
        .set({ status: 'draft' })
        .where(eq(portfolios.userId, unpublished.userId));

      const home = await buildHome(testDb.db, storage, NOW);
      // The 40-day-old choice is still among the newest public works, as a recent one.
      expect(titles(home.wall.artworks)).toEqual(['Eski seçki', 'Görünen']);
    });

    it('shuffles the same way all day, and the day turns in Istanbul', async () => {
      for (let index = 0; index < 8; index += 1) {
        await addWork(await createArtist(), `Eser ${index}`);
      }

      const order = async (now: Date) =>
        (await buildHome(testDb.db, storage, now)).wall.artworks.map((work) => work.id);
      const morning = await order(NOW);
      expect(await order(new Date('2026-11-18T20:59:00Z'))).toEqual(morning);
      const next = await buildHome(testDb.db, storage, new Date('2026-11-18T21:00:00Z'));
      expect(next.wall.day).toBe('2026-11-19');
      expect(next.wall.artworks.map((work) => work.id)).not.toEqual(morning);
    });
  });

  describe('new artists', () => {
    it('lists artists whose first public work came out in 14 days, with 2 works', async () => {
      const newcomer = await createArtist();
      const earlier = await createArtist();
      const veteran = await createArtist();
      await addWork(newcomer, 'İlk', { publishedAt: daysAgo(3) });
      await addWork(newcomer, 'İkinci', { publishedAt: daysAgo(2) });
      await addWork(newcomer, 'Üçüncü', { publishedAt: daysAgo(1) });
      // Not public: does not count as their first public work, nor show.
      await addWork(newcomer, 'Profilde', { publishedAt: daysAgo(30), visibility: 'profile' });
      await addWork(earlier, 'Başka', { publishedAt: daysAgo(10) });
      await addWork(veteran, 'Eski', { publishedAt: daysAgo(20) });
      await addWork(veteran, 'Yeni', { publishedAt: daysAgo(1) });

      const home = await buildHome(testDb.db, storage, NOW);
      expect(
        home.newArtists.map((artist) => [artist.username, artist.artworks.map((w) => w.title)]),
      ).toEqual([
        [newcomer.username, ['Üçüncü', 'İkinci']],
        [earlier.username, ['Başka']],
      ]);
    });
  });

  describe('the magazine', () => {
    async function addPost(
      title: string,
      values: { publishedAt: Date; featuredAt?: Date; clubId?: string },
    ) {
      return insertPost(testDb.db, {
        type: 'news',
        title,
        slug: `${title.toLowerCase().replace(/\W+/g, '-')}-${crypto.randomUUID().slice(0, 4)}`,
        content: { type: 'doc', content: [] },
        contentHtml: '<p></p>',
        visibility: 'public',
        status: 'published',
        ...values,
      });
    }

    it("leads with the editor's last choice, then lists the next four", async () => {
      await addPost('Seçilmiş', { publishedAt: daysAgo(9), featuredAt: daysAgo(1) });
      await addPost('Eski seçilmiş', { publishedAt: daysAgo(3), featuredAt: daysAgo(5) });
      for (let index = 1; index <= 5; index += 1) {
        await addPost(`Yazı ${index}`, { publishedAt: daysAgo(index / 10) });
      }

      const home = await buildHome(testDb.db, storage, NOW);
      expect(home.headline?.title).toBe('Seçilmiş');
      expect(home.magazine.map((post) => post.title)).toEqual([
        'Yazı 1',
        'Yazı 2',
        'Yazı 3',
        'Yazı 4',
      ]);
      expect(home.clubPosts).toEqual([]);
    });

    it('leads with the newest post when none was chosen, and is empty without posts', async () => {
      expect(await buildHome(testDb.db, storage, NOW)).toMatchObject({
        headline: null,
        magazine: [],
      });
      await addPost('Eski', { publishedAt: daysAgo(2) });
      await addPost('Yeni', { publishedAt: daysAgo(1) });
      const home = await buildHome(testDb.db, storage, NOW);
      expect(home.headline?.title).toBe('Yeni');
      expect(home.magazine.map((post) => post.title)).toEqual(['Eski']);
    });

    it('lists the newest club posts not already shown above under "from the clubs"', async () => {
      const owner = await createArtist();
      const club = await createTestClub(testDb.db, owner);
      const hidden = await createTestClub(testDb.db, owner, { values: { visibility: 'private' } });
      // The newest club post makes the magazine list; the next three are the clubs' own.
      for (let index = 1; index <= 5; index += 1) {
        await addPost(`Kulüp ${index}`, { publishedAt: daysAgo(index), clubId: club.id });
      }
      await addPost('Gizli kulüp', { publishedAt: daysAgo(0.5), clubId: hidden.id });
      for (let index = 1; index <= 4; index += 1) {
        await addPost(`Yazı ${index}`, { publishedAt: daysAgo(index / 10) });
      }

      const home = await buildHome(testDb.db, storage, NOW);
      expect(home.headline?.title).toBe('Yazı 1');
      expect(home.magazine.map((post) => post.title)).toEqual([
        'Yazı 2',
        'Yazı 3',
        'Yazı 4',
        'Kulüp 1',
      ]);
      expect(home.clubPosts.map((post) => post.title)).toEqual(['Kulüp 2', 'Kulüp 3', 'Kulüp 4']);
      expect(home.clubPosts[0]?.club?.slug).toBe(club.slug);
    });
  });

  it('answers through the route with a 60 second public cache header', async () => {
    const artist = await createArtist();
    await addWork(artist, 'Rota');
    const res = await buildTestApp({ db: testDb.db, storage }).request('/api/v1/home');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    const home = (await res.json()) as Home;
    expect(home.wall.artworks.map((work) => work.title)).toEqual(['Rota']);
    expect(home.wall.artworks[0]?.artist.username).toBe(artist.username);
  });
});

describe('createHomeCache', () => {
  const empty = (day: string): Home => ({
    wall: { artworks: [], artworkCount: 0, artistCount: 0, day },
    headline: null,
    magazine: [],
    clubPosts: [],
    openCompetitions: [],
    newArtists: [],
  });

  function setup() {
    let now = new Date('2026-11-18T09:00:00Z');
    const build = vi.fn((at: Date) => Promise.resolve(empty(at.toISOString())));
    const cache = createHomeCache(build, { ttlMs: 60_000, clock: () => now });
    return { cache, build, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
  }

  it('builds once per minute, and shares one build between concurrent requests', async () => {
    const { cache, build, advance } = setup();
    const [a, b] = await Promise.all([cache.get(), cache.get()]);
    expect(a).toBe(b);
    advance(59_000);
    expect(await cache.get()).toBe(a);
    expect(build).toHaveBeenCalledTimes(1);
    advance(1_000);
    expect(await cache.get()).not.toBe(a);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('starts a new wall at midnight in Istanbul, however fresh the old one', async () => {
    const { cache, build, advance } = setup();
    advance(11 * 3_600_000 + 59 * 60_000); // 20:59 UTC, 23:59 in Istanbul
    await cache.get();
    advance(30_000);
    await cache.get();
    expect(build).toHaveBeenCalledTimes(1);
    advance(30_000); // 21:00 UTC: a new day
    await cache.get();
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('does not keep a failed build, and can be emptied', async () => {
    const { cache, build } = setup();
    build.mockRejectedValueOnce(new Error('database away'));
    await expect(cache.get()).rejects.toThrow('database away');
    await cache.get();
    expect(build).toHaveBeenCalledTimes(2);
    cache.invalidate();
    await cache.get();
    expect(build).toHaveBeenCalledTimes(3);
  });
});
