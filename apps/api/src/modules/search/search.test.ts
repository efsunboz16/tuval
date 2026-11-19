import {
  normalize,
  positionBetween,
  type SearchArtistsPage,
  type SearchArtworksPage,
  type SearchSummary,
} from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { artworkAssets, portfolios, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, testActor } from '../../test/app';
import { useTestDb } from '../../test/db';
import { createMemoryStorage } from '../../test/storage';
import { insertArtwork } from '../artworks/repository';
import { ensureProfile } from '../profiles/service';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };

describe('search', () => {
  const testDb = useTestDb();
  const storage = createMemoryStorage();

  /** A random suffix keeps names unique: test files run in parallel transactions. */
  const suffix = () =>
    Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join(
      '',
    );

  async function createArtist(name: string, options: { isMinor?: boolean } = {}) {
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db.insert(user).values({ name, email }).returning();
    if (!row) throw new Error('user insert failed');
    const profile = await ensureProfile(testDb.db, {
      userId: row.id,
      name,
      consents: { ...consents, isMinor: options.isMinor ?? false },
    });
    return {
      ...testActor({ userId: row.id, name, email }),
      username: profile.username,
    } satisfies Actor & { username: string };
  }

  let position: string | null = null;
  async function addWork(
    owner: Actor,
    title: string,
    options: { tags?: string[]; likeCount?: number; visibility?: 'public' | 'profile' } = {},
  ) {
    position = positionBetween(position, null);
    const tags = options.tags ?? [];
    const artwork = await insertArtwork(testDb.db, {
      ownerId: owner.userId,
      title,
      slug: `${normalize(title).replace(/ /g, '-')}-ab12`,
      medium: 'suluboya',
      visibility: options.visibility ?? 'public',
      status: 'ready',
      position,
      aspectRatio: 0.75,
      thumbhash: 'abc',
      tags,
      likeCount: options.likeCount ?? 0,
      publishedAt: new Date(),
      searchText: normalize([title, ...tags].join(' ')),
    });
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
        sha256: 'a'.repeat(64),
      })),
    );
    return artwork;
  }

  const get = (path: string) =>
    buildTestApp({ db: testDb.db, storage }).request(`/api/v1/search${path}`);
  async function json<T>(path: string): Promise<T> {
    const res = await get(path);
    expect(res.status).toBe(200);
    return (await res.json()) as T;
  }
  const q = (text: string) => encodeURIComponent(text);

  it('finds artists by name in any Turkish case or spelling, but not hidden ones', async () => {
    const word = `Işıl${suffix()}`;
    const found = await createArtist(`${word} Çağlar`);
    const minor = await createArtist(`${word} Genç`, { isMinor: true });
    const suspended = await createArtist(`${word} Askıda`);
    await testDb.db.update(user).set({ status: 'suspended' }).where(eq(user.id, suspended.userId));
    const draft = await createArtist(`${word} Taslak`);
    await testDb.db
      .update(portfolios)
      .set({ status: 'draft' })
      .where(eq(portfolios.userId, draft.userId));
    expect(minor.username).toBeTruthy();

    for (const query of [word.toLocaleUpperCase('tr-TR'), normalize(word), `${word} cag`]) {
      const result = await json<SearchSummary>(`?q=${q(query)}`);
      expect(result.artists.items.map((artist) => artist.username)).toEqual([found.username]);
      expect(result.artists.total).toBe(1);
    }
    const [artist] = (await json<SearchSummary>(`?q=${q(word)}`)).artists.items;
    expect(artist).toEqual({
      username: found.username,
      firstName: word,
      lastName: 'Çağlar',
      title: null,
      city: null,
      avatarUrl: null,
    });
  });

  it('finds public works by title or tag, best match first', async () => {
    const tag = `kus${suffix()}`;
    const artist = await createArtist(`Ressam ${suffix()}`);
    await addWork(artist, `Gece ${tag}`, { likeCount: 1 });
    await addWork(artist, 'Sabah', { tags: [tag], likeCount: 9 });
    await addWork(artist, `${tag}lar ve ağaçlar`);
    await addWork(artist, `Profilde ${tag}`, { visibility: 'profile' });

    const result = await json<SearchSummary>(`?q=${q(tag)}`);
    expect(result.artworks.total).toBe(3);
    // Whole-word matches first (more likes first among equals), the longer word last.
    expect(result.artworks.items.map((work) => work.title)).toEqual([
      'Sabah',
      `Gece ${tag}`,
      `${tag}lar ve ağaçlar`,
    ]);
    expect(result.clubs).toEqual({ items: [], total: 0 });
  });

  it('pages through results without repeats', async () => {
    const word = `Deniz${suffix()}`;
    const artist = await createArtist(`Ressam ${suffix()}`);
    for (let index = 0; index < 5; index += 1) await addWork(artist, `${word} ${index}`);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: SearchArtworksPage = await json<SearchArtworksPage>(
        `/artworks?q=${q(word)}&limit=2${cursor ? `&cursor=${q(cursor)}` : ''}`,
      );
      seen.push(...page.items.map((item) => item.title));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && pages < 5);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(5);

    const artists = await json<SearchArtistsPage>(`/artists?q=${q(word)}`);
    expect(artists).toEqual({ items: [], nextCursor: null });
    expect(await json(`/clubs?q=${q(word)}`)).toEqual({ items: [], nextCursor: null });
  });

  it('refuses a query too short to search', async () => {
    expect((await get('?q=a')).status).toBe(400);
    expect((await get('?q=%3F%21')).status).toBe(400);
    expect((await get('/artworks')).status).toBe(400);
  });

  it('starts over on a cursor it did not make', async () => {
    const word = `Kır${suffix()}`;
    const artist = await createArtist(`Ressam ${suffix()}`);
    await addWork(artist, word);
    const page = await json<SearchArtworksPage>(`/artworks?q=${q(word)}&cursor=bm90LW91cnM`);
    expect(page.items.map((item) => item.title)).toEqual([word]);
  });
});
