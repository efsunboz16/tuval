import { positionBetween, type GalleryPage } from '@tuval/shared';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { artworkAssets, artworks, portfolios, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, testActor } from '../../test/app';
import { useTestDb } from '../../test/db';
import { createMemoryStorage } from '../../test/storage';
import { ensureProfile } from '../profiles/service';
import { insertArtwork } from './repository';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const SHA = 'a'.repeat(64);
const DAY = 86_400_000;
const NOW = new Date('2026-11-18T09:00:00Z');
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);

describe('GET /artworks (the public gallery)', () => {
  const testDb = useTestDb();
  const storage = createMemoryStorage();

  /** Random names: test files run in parallel transactions (see artworks.test.ts). */
  async function createArtist(): Promise<Actor> {
    const suffix = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Ressam ${suffix}`;
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db.insert(user).values({ name, email }).returning();
    if (!row) throw new Error('user insert failed');
    await ensureProfile(testDb.db, { userId: row.id, name, consents });
    return testActor({ userId: row.id, name, email });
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
      medium?: 'suluboya' | 'karakalem' | 'yagli_boya';
      tags?: string[];
      likeCount?: number;
      deleted?: boolean;
    } = {},
  ) {
    last = positionBetween(last, null);
    const status = options.status ?? 'ready';
    const artwork = await insertArtwork(testDb.db, {
      ownerId: owner.userId,
      title,
      slug: `${title.toLowerCase().replace(/\W+/g, '-')}-ab12`,
      medium: options.medium ?? 'suluboya',
      visibility: options.visibility ?? 'public',
      status,
      position: last,
      aspectRatio: 0.75,
      thumbhash: 'abc',
      tags: options.tags ?? [],
      likeCount: options.likeCount ?? 0,
      publishedAt: options.publishedAt ?? daysAgo(1),
      featuredAt: options.featuredAt ?? null,
      deletedAt: options.deleted ? NOW : null,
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

  async function gallery(query = '') {
    const res = await buildTestApp({ db: testDb.db, storage }).request(`/api/v1/artworks${query}`);
    return res;
  }

  async function page(query = ''): Promise<GalleryPage> {
    const res = await gallery(query);
    expect(res.status).toBe(200);
    return (await res.json()) as GalleryPage;
  }

  const titles = (result: GalleryPage) => result.items.map((item) => item.title);

  /** Every page of a query, following the cursors. */
  async function allPages(query: string, limit: number): Promise<string[][]> {
    const pages: string[][] = [];
    let cursor: string | null = null;
    do {
      const result = await page(
        `?${query}&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      pages.push(titles(result));
      cursor = result.nextCursor;
    } while (cursor && pages.length < 10);
    return pages;
  }

  it('shows only what the public gallery shows, newest first, the same to everyone', async () => {
    const artist = await createArtist();
    const suspended = await createArtist();
    const unpublished = await createArtist();
    await addWork(artist, 'Dün', { publishedAt: daysAgo(1) });
    await addWork(artist, 'Bugün', { publishedAt: daysAgo(0.1) });
    await addWork(artist, 'Profilde', { visibility: 'profile' });
    await addWork(artist, 'Gizli', { visibility: 'private' });
    await addWork(artist, 'İşleniyor', { status: 'processing' });
    await addWork(artist, 'Silinmiş', { deleted: true });
    await addWork(suspended, 'Askıda');
    await testDb.db.update(user).set({ status: 'suspended' }).where(eq(user.id, suspended.userId));
    await addWork(unpublished, 'Taslak portfolyo');
    await testDb.db
      .update(portfolios)
      .set({ status: 'draft' })
      .where(eq(portfolios.userId, unpublished.userId));

    const res = await gallery();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    const result = (await res.json()) as GalleryPage;
    expect(titles(result)).toEqual(['Bugün', 'Dün']);
    expect(result.nextCursor).toBeNull();
    expect(result.items[0]?.artist.firstName).toBe('Ressam');
  });

  it('filters by technique and tag, and folds the tag like stored tags', async () => {
    const artist = await createArtist();
    await addWork(artist, 'Kuş', { medium: 'suluboya', tags: ['kuş', 'izmir'] });
    await addWork(artist, 'Liman', { medium: 'karakalem', tags: ['izmir'] });
    await addWork(artist, 'Dağ', { medium: 'suluboya', tags: ['dağ'] });

    expect(titles(await page('?medium=suluboya')).sort()).toEqual(['Dağ', 'Kuş']);
    expect(titles(await page(`?tag=${encodeURIComponent('İzmir')}`)).sort()).toEqual([
      'Kuş',
      'Liman',
    ]);
    expect(titles(await page('?medium=karakalem&tag=izmir'))).toEqual(['Liman']);
    expect(titles(await page('?tag=yok'))).toEqual([]);
  });

  it('refuses an unknown technique or order', async () => {
    expect((await gallery('?medium=yagliboya')).status).toBe(400);
    expect((await gallery('?sort=oldest')).status).toBe(400);
  });

  it('pages through the newest works without repeats or gaps, ties broken by id', async () => {
    const artist = await createArtist();
    const same = daysAgo(2);
    for (let index = 0; index < 5; index += 1) {
      await addWork(artist, `Eser ${index}`, { publishedAt: index < 3 ? same : daysAgo(index) });
    }
    const pages = await allPages('sort=recent', 2);
    expect(pages.map((titlesOf) => titlesOf.length)).toEqual([2, 2, 1]);
    expect(new Set(pages.flat()).size).toBe(5);
  });

  it('keeps microseconds in the cursor', async () => {
    const artist = await createArtist();
    const a = await addWork(artist, 'A');
    const b = await addWork(artist, 'B');
    // Two times 1 µs apart: a cursor rounded to milliseconds would skip or repeat one.
    await testDb.db
      .update(artworks)
      .set({ publishedAt: new Date('2026-11-17T10:00:00.000Z') })
      .where(eq(artworks.id, a.id));
    await testDb.db
      .update(artworks)
      .set({ publishedAt: sql`'2026-11-17T10:00:00.000001Z'::timestamptz` })
      .where(eq(artworks.id, b.id));
    expect(await allPages('sort=recent', 1)).toEqual([['B'], ['A']]);
  });

  it('orders by likes for "popular", and shows only choices for "featured"', async () => {
    const artist = await createArtist();
    await addWork(artist, 'Az', { likeCount: 1, publishedAt: daysAgo(1) });
    await addWork(artist, 'Çok', { likeCount: 9, publishedAt: daysAgo(5) });
    await addWork(artist, 'Orta', { likeCount: 4, publishedAt: daysAgo(3) });
    await addWork(artist, 'Eş', { likeCount: 4, publishedAt: daysAgo(2) });
    await addWork(artist, 'Seçki eski', { featuredAt: daysAgo(10), publishedAt: daysAgo(20) });
    await addWork(artist, 'Seçki yeni', { featuredAt: daysAgo(1), publishedAt: daysAgo(30) });

    expect((await allPages('sort=popular', 2)).flat()).toEqual([
      'Çok',
      'Eş',
      'Orta',
      'Az',
      'Seçki eski',
      'Seçki yeni',
    ]);
    expect(await allPages('sort=featured', 1)).toEqual([['Seçki yeni'], ['Seçki eski']]);
  });

  it('starts over on a cursor it did not make, or made for another order', async () => {
    const artist = await createArtist();
    await addWork(artist, 'Bir', { publishedAt: daysAgo(1) });
    await addWork(artist, 'İki', { publishedAt: daysAgo(2) });

    const first = await page('?limit=1');
    expect(first.nextCursor).not.toBeNull();
    const cursor = encodeURIComponent(first.nextCursor ?? '');
    expect(titles(await page(`?limit=1&sort=popular&cursor=${cursor}`))).toEqual(['Bir']);
    expect(titles(await page('?limit=1&cursor=bm90LW91cnM'))).toEqual(['Bir']);
  });
});
