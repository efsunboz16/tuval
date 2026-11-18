import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { asc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { artworkAssets, artworks, user } from '../db/schema';
import { ensureProfile } from '../modules/profiles/service';
import { testLogger } from '../test/app';
import { useTestDb } from '../test/db';
import { testJpeg } from '../test/images';
import { createMemoryStorage, type MemoryStorage } from '../test/storage';
import type { Manifest } from './assets';
import { seedArtworks, seedFeaturedArtworks, seedPublishedAt, type SeedUpload } from './artworks';
import { SEED_LICENSE, type SeedArtwork } from './catalog';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const NOW = new Date('2026-11-17T12:00:00Z');

describe('seedArtworks', () => {
  const testDb = useTestDb();
  let dir: string;

  /** Three small files and their manifest, as `pnpm seed:assets` leaves them. */
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'tuval-seed-'));
    await mkdir(path.join(dir, 'artworks'));
    const manifest: Manifest = { version: 1, artworks: {} };
    for (const [objectId, [width, height]] of [
      [1, [900, 600]],
      [2, [500, 800]],
      [3, [1200, 400]],
    ] as const) {
      const key = `aic-${objectId}`;
      const body = await testJpeg(width, height);
      await writeFile(path.join(dir, 'artworks', `${key}.jpg`), body);
      manifest.artworks[key] = {
        key,
        file: `artworks/${key}.jpg`,
        width,
        height,
        bytes: body.byteLength,
        sha256: 'not checked here',
        source: {
          museum: 'aic',
          objectId,
          title: `Work ${objectId}`,
          artist: 'Unknown',
          date: 'c. 1900',
          creditLine: 'A collection',
          url: `https://www.artic.edu/artworks/${objectId}`,
          license: SEED_LICENSE,
        },
        downloadedAt: NOW.toISOString(),
      };
    }
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** A name of its own: test files run in parallel transactions (see artwork-jobs.test.ts). */
  async function createArtist() {
    const surname = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Ressam ${surname}`;
    const [row] = await testDb.db
      .insert(user)
      .values({ name, email: `${crypto.randomUUID()}@example.com`, status: 'active' })
      .returning();
    if (!row) throw new Error('user insert failed');
    const profile = await ensureProfile(testDb.db, { userId: row.id, name, consents });
    return { userId: row.id, username: profile.username };
  }

  function work(
    owner: string,
    objectId: number,
    visibility: SeedArtwork['visibility'],
  ): SeedArtwork {
    return {
      key: `aic-${objectId}`,
      owner,
      title: `Deneme ${objectId}`,
      year: 2025,
      medium: 'suluboya',
      mediumNote: null,
      surface: 'kagit',
      heightCm: 30,
      widthCm: 40,
      tags: ['manzara'],
      visibility,
      source: {
        museum: 'aic',
        objectId,
        originalTitle: `Work ${objectId}`,
        originalArtist: 'Unknown',
        originalDate: 'c. 1900',
        license: SEED_LICENSE,
      },
    };
  }

  /** The phone's PUT, into the memory storage. */
  const uploadTo =
    (storage: MemoryStorage): SeedUpload =>
    (upload, body) => {
      storage.upload('private', upload.key, body, 'image/jpeg');
      return Promise.resolve();
    };

  const run = (storage: MemoryStorage, list: SeedArtwork[]) =>
    seedArtworks(testDb.db, {
      artworks: list,
      storage,
      logger: testLogger,
      dir,
      upload: uploadTo(storage),
      now: NOW,
    });

  const worksOf = (ownerId: string) =>
    testDb.db
      .select()
      .from(artworks)
      .where(eq(artworks.ownerId, ownerId))
      .orderBy(asc(artworks.position));

  it('makes ready works through the upload flow, in catalog order, and is idempotent', async () => {
    const artist = await createArtist();
    const storage = createMemoryStorage();
    const list = [
      work(artist.username, 1, 'public'),
      work(artist.username, 2, 'private'),
      work(artist.username, 3, 'profile'),
    ];

    const first = await run(storage, list);
    expect(first).toEqual({
      created: ['aic-1', 'aic-2', 'aic-3'],
      existing: [],
      missing: [],
      noOwner: [],
      failed: [],
    });

    const rows = await worksOf(artist.userId);
    expect(rows.map((row) => [row.title, row.status, row.visibility])).toEqual([
      ['Deneme 1', 'ready', 'public'],
      ['Deneme 2', 'ready', 'private'],
      ['Deneme 3', 'ready', 'profile'],
    ]);
    const [shown, hidden, profile] = rows;
    expect(shown?.publicConsentAt).toEqual(NOW);
    expect(shown?.aspectRatio).toBe(1.5);
    expect(shown?.thumbhash).toBeTruthy();
    expect(shown?.digitization).toMatchObject({
      pipeline: { version: 1 },
      seed: {
        key: 'aic-1',
        museum: 'aic',
        originalTitle: 'Work 1',
        creditLine: 'A collection',
        url: 'https://www.artic.edu/artworks/1',
        license: SEED_LICENSE,
      },
    });
    // Spread over the last 60 days, the same on every run; private works stay unpublished.
    expect(shown?.publishedAt).toEqual(seedPublishedAt('aic-1', NOW));
    expect(profile?.publishedAt).toEqual(seedPublishedAt('aic-3', NOW));
    expect(shown?.publishedAt?.getTime()).toBeGreaterThan(NOW.getTime() - 60 * 86_400_000);
    expect(hidden?.publishedAt).toBeNull();

    const assets = await testDb.db
      .select()
      .from(artworkAssets)
      .where(
        inArray(
          artworkAssets.artworkId,
          rows.map((row) => row.id),
        ),
      );
    const bucketsOf = (id: string | undefined) =>
      new Set(
        assets.filter((a) => a.artworkId === id && a.kind === 'variant').map((a) => a.bucket),
      );
    expect(bucketsOf(shown?.id)).toEqual(new Set(['public']));
    expect(bucketsOf(hidden?.id)).toEqual(new Set(['private']));
    expect(assets.filter((a) => a.kind === 'original').every((a) => a.bucket === 'private')).toBe(
      true,
    );
    // Every single-use upload is gone.
    expect(storage.keys('private').filter((key) => key.startsWith('uploads/'))).toEqual([]);

    const objects = storage.objects.size;
    const second = await run(storage, list);
    expect(second.created).toEqual([]);
    expect(second.existing).toEqual(['aic-1', 'aic-2', 'aic-3']);
    expect(await worksOf(artist.userId)).toHaveLength(3);
    expect(storage.objects.size).toBe(objects);
  });

  it('reports works without a file or an owner, and goes on', async () => {
    const artist = await createArtist();
    const storage = createMemoryStorage();
    const result = await run(storage, [
      work(artist.username, 404, 'profile'),
      work('kimseyok.bulunamaz', 1, 'profile'),
      work(artist.username, 2, 'profile'),
    ]);
    expect(result).toMatchObject({
      created: ['aic-2'],
      missing: ['aic-404'],
      noOwner: ['aic-1'],
      failed: [],
    });
  });

  it('makes a half-finished work again, and clears what it left behind', async () => {
    const artist = await createArtist();
    const storage = createMemoryStorage();
    const list = [work(artist.username, 1, 'public')];
    await run(storage, list);
    const [before] = await worksOf(artist.userId);
    await testDb.db.update(artworks).set({ status: 'failed' }).where(eq(artworks.id, before!.id));

    const result = await run(storage, list);
    expect(result.created).toEqual(['aic-1']);

    const rows = await worksOf(artist.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).not.toBe(before?.id);
    expect(rows[0]?.status).toBe('ready');
    const leftovers = [...storage.objects.keys()].filter((key) => key.includes(before!.id));
    expect(leftovers).toEqual([]);
  });

  it("marks the catalog's featured works as the editor's recent choices, run after run", async () => {
    const artist = await createArtist();
    const editor = await createArtist();
    const storage = createMemoryStorage();
    const list = [
      { ...work(artist.username, 1, 'public'), featured: true },
      work(artist.username, 2, 'public'),
      { ...work(artist.username, 3, 'public'), featured: true },
      // Chosen, but its file never arrived.
      { ...work(artist.username, 404, 'public'), featured: true },
    ];
    await run(storage, list);

    const choose = (now: Date) =>
      seedFeaturedArtworks(testDb.db, { artworks: list, editor: editor.username, now });
    expect(await choose(NOW)).toEqual({ featured: ['aic-1', 'aic-3'], missing: ['aic-404'] });
    const chosen = async () =>
      (await worksOf(artist.userId)).map((row) => [row.title, row.featuredAt, row.featuredBy]);
    expect(await chosen()).toEqual([
      ['Deneme 1', new Date(NOW.getTime() - 86_400_000), editor.userId],
      ['Deneme 2', null, null],
      ['Deneme 3', new Date(NOW.getTime() - 4 * 86_400_000), editor.userId],
    ]);

    // A later run moves the choices along with it, so the wall stays full.
    const later = new Date(NOW.getTime() + 60 * 86_400_000);
    await choose(later);
    expect((await chosen())[0]?.[1]).toEqual(new Date(later.getTime() - 86_400_000));

    await expect(
      seedFeaturedArtworks(testDb.db, { artworks: list, editor: 'kimse.yok' }),
    ).rejects.toThrow('seed editor kimse.yok is missing');
  });
});
