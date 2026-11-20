import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { POST_COVER_SIZE } from '@tuval/shared';
import { eq, inArray } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { posts, user } from '../db/schema';
import { ensureProfile } from '../modules/profiles/service';
import { testLogger } from '../test/app';
import { useTestDb } from '../test/db';
import { metadataOf, testJpeg } from '../test/images';
import { createMemoryStorage } from '../test/storage';
import type { Manifest } from './assets';
import { SEED_CATALOG, SEED_LICENSE, type SeedPost } from './catalog';
import { bodyToHtml, seedPosts, seedPostSlug } from './posts';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const NOW = new Date('2026-11-17T12:00:00Z');
const DAY = 86_400_000;

describe('seedPosts', () => {
  const testDb = useTestDb();
  let dir: string;

  /** One downloaded artwork file to make covers from. */
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'tuval-seed-posts-'));
    await mkdir(path.join(dir, 'artworks'));
    const body = await testJpeg(900, 600);
    await writeFile(path.join(dir, 'artworks', 'aic-1.jpg'), body);
    const manifest: Manifest = {
      version: 1,
      artworks: {
        'aic-1': {
          key: 'aic-1',
          file: 'artworks/aic-1.jpg',
          width: 900,
          height: 600,
          bytes: body.byteLength,
          sha256: 'not checked here',
          source: {
            museum: 'aic',
            objectId: 1,
            title: 'Work 1',
            artist: 'Unknown',
            date: 'c. 1900',
            creditLine: 'A collection',
            url: 'https://www.artic.edu/artworks/1',
            license: SEED_LICENSE,
          },
          downloadedAt: NOW.toISOString(),
        },
      },
    };
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** A name of its own: test files run in parallel transactions. */
  async function createEditor() {
    const surname = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Editör ${surname}`;
    const [row] = await testDb.db
      .insert(user)
      .values({ name, email: `${crypto.randomUUID()}@example.com`, platformRole: 'editor' })
      .returning();
    if (!row) throw new Error('user insert failed');
    const profile = await ensureProfile(testDb.db, { userId: row.id, name, consents });
    return { userId: row.id, username: profile.username };
  }

  function post(key: string, author: string, values: Partial<SeedPost> = {}): SeedPost {
    return {
      key,
      club: null,
      author,
      type: 'news',
      title: `Yazı ${key}`,
      excerpt: 'Kısa özet.',
      body: ['Birinci paragraf.', 'İkinci <paragraf> & sonu.'],
      coverArtwork: 'aic-1',
      visibility: 'public',
      status: 'published',
      publishDay: -3,
      featured: false,
      event: null,
      competition: null,
      ...values,
    };
  }

  it('writes editorials with covers, skips club posts of missing clubs, and is idempotent', async () => {
    const editor = await createEditor();
    const storage = createMemoryStorage();
    const key = `p-${crypto.randomUUID().slice(0, 8)}`;
    const list = [
      post(`${key}-a`, editor.username, { featured: true }),
      post(`${key}-b`, editor.username, {
        status: 'scheduled',
        publishDay: 2,
        coverArtwork: null,
        type: 'event',
        event: { startsDay: 5, endsDay: 6, location: 'Atölye' },
      }),
      post(`${key}-c`, editor.username, { club: `yok-${key}` }),
      post(`${key}-d`, 'kimse.yok', {}),
      post(`${key}-e`, editor.username, { coverArtwork: 'aic-404' }),
    ];
    const run = () =>
      seedPosts(testDb.db, { posts: list, storage, logger: testLogger, dir, now: NOW });

    expect(await run()).toEqual({
      created: [`${key}-a`, `${key}-b`, `${key}-e`],
      existing: [],
      noClub: [`${key}-c`],
      noAuthor: [`${key}-d`],
      noCover: [`${key}-e`],
    });

    const rows = await testDb.db
      .select()
      .from(posts)
      .where(eq(posts.authorId, editor.userId))
      .orderBy(posts.title);
    expect(rows.map((row) => row.slug)).toEqual(
      [list[0], list[1], list[4]].map((item) => item && seedPostSlug(item)),
    );
    const [published, scheduled] = rows;
    expect(published).toMatchObject({
      status: 'published',
      publishedAt: new Date(NOW.getTime() - 3 * DAY),
      featuredAt: new Date(NOW.getTime() - 3 * DAY),
      publishAt: null,
      contentHtml: '<p>Birinci paragraf.</p><p>İkinci &lt;paragraf&gt; &amp; sonu.</p>',
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Birinci paragraf.' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'İkinci <paragraf> & sonu.' }] },
        ],
      },
    });
    expect(scheduled).toMatchObject({
      status: 'scheduled',
      publishedAt: null,
      publishAt: new Date(NOW.getTime() + 2 * DAY),
      coverKey: null,
      eventStartsAt: new Date(NOW.getTime() + 5 * DAY),
      eventEndsAt: new Date(NOW.getTime() + 6 * DAY),
      eventLocation: 'Atölye',
    });

    // The cover: cropped to the cover size, no metadata, in the public bucket.
    expect(published?.coverKey).toMatch(/^posts\/[0-9a-f-]{36}\/[0-9a-f]{8}\.webp$/);
    const cover = await storage.get('public', published?.coverKey ?? '');
    expect(cover).not.toBeNull();
    const meta = await sharp(cover ?? new Uint8Array()).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([
      POST_COVER_SIZE.width,
      POST_COVER_SIZE.height,
      'webp',
    ]);
    expect(await metadataOf(cover ?? new Uint8Array())).toMatchObject({ exif: undefined });

    // Again: nothing new.
    const again = await run();
    expect(again.created).toEqual([]);
    expect(again.existing).toEqual([`${key}-a`, `${key}-b`, `${key}-e`]);
    const ids = rows.map((row) => row.id);
    expect(await testDb.db.select().from(posts).where(inArray(posts.id, ids))).toHaveLength(3);
  });

  it('gives the same slug to the same key on every run', () => {
    const one = seedPostSlug({ key: 'portfolyonu-kur', title: 'Portfolyonu kur, duvarını seç' });
    expect(one).toMatch(/^portfolyonu-kur-duvarini-sec-[2-9a-z]{4}$/);
    expect(seedPostSlug({ key: 'portfolyonu-kur', title: 'Portfolyonu kur, duvarını seç' })).toBe(
      one,
    );
    expect(seedPostSlug({ key: 'baska', title: 'Portfolyonu kur, duvarını seç' })).not.toBe(one);
  });

  it('escapes paragraphs into HTML', () => {
    expect(bodyToHtml(['a < b', '"c" & d'])).toBe('<p>a &lt; b</p><p>&quot;c&quot; &amp; d</p>');
    const id = '019a8f2e-7c3b-7d4a-9e1f-2b3c4d5e6f70';
    expect(
      bodyToHtml(['Bir', { artwork: 'aic-1' }, { artwork: 'yok' }], (key) =>
        key === 'aic-1' ? id : undefined,
      ),
    ).toBe(`<p>Bir</p><figure data-artwork="${id}"></figure>`);
  });

  it('has catalog editorials whose slugs do not collide', () => {
    const slugs = SEED_CATALOG.posts.map(seedPostSlug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
