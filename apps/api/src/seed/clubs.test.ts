import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { clubMembers, posts } from '../db/schema';
import { findClubBySlug } from '../modules/clubs/repository';
import { testLogger } from '../test/app';
import { createPerson, randomWord } from '../test/clubs';
import { useTestDb } from '../test/db';
import { testJpeg } from '../test/images';
import { createMemoryStorage } from '../test/storage';
import type { Manifest } from './assets';
import { SEED_LICENSE, type SeedClub, type SeedPost } from './catalog';
import { seedClubs } from './clubs';
import { seedPosts } from './posts';

describe('seedClubs', () => {
  const testDb = useTestDb();
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'tuval-seed-clubs-'));
    await mkdir(path.join(dir, 'artworks'));
    const body = await testJpeg(1200, 800);
    await writeFile(path.join(dir, 'artworks', 'aic-1.jpg'), body);
    const manifest: Manifest = {
      version: 1,
      artworks: {
        'aic-1': {
          key: 'aic-1',
          file: 'artworks/aic-1.jpg',
          width: 1200,
          height: 800,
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
          downloadedAt: new Date().toISOString(),
        },
      },
    };
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes clubs with their members and cover, then their posts; runs twice the same', async () => {
    const owner = await createPerson(testDb.db);
    const editor = await createPerson(testDb.db);
    const slug = `kulup-${randomWord()}`;
    const orphan = `sahipsiz-${randomWord()}`;
    const seed = (values: Partial<SeedClub>): SeedClub => ({
      slug,
      name: 'Islak Kâğıt Suluboya Kulübü',
      schoolName: 'Körfezkent Üniversitesi',
      schoolType: 'universite',
      city: 'İzmir',
      description: 'Suluboya çalışan öğrenciler.',
      visibility: 'public',
      joinPolicy: 'open',
      coverArtwork: 'aic-1',
      members: [
        { username: owner.username, role: 'owner' },
        { username: editor.username, role: 'editor' },
        { username: 'kimse.yok', role: 'member' },
      ],
      ...values,
    });
    const list = [
      seed({}),
      seed({ slug: orphan, members: [{ username: 'yok.biri', role: 'owner' }] }),
    ];
    const storage = createMemoryStorage();
    const run = () => seedClubs(testDb.db, { clubs: list, storage, logger: testLogger, dir });

    expect(await run()).toEqual({
      created: [slug],
      existing: [],
      noOwner: [orphan],
      noMember: [`${slug}/kimse.yok`],
      noCover: [],
    });
    const club = await findClubBySlug(testDb.db, slug);
    expect(club).toMatchObject({
      status: 'active',
      memberCount: 2,
      cityKey: 'izmir',
      searchText: 'islak kagit suluboya kulubu korfezkent universitesi izmir',
    });
    const roles = await testDb.db
      .select({ userId: clubMembers.userId, role: clubMembers.role })
      .from(clubMembers)
      .where(eq(clubMembers.clubId, club!.id));
    expect(roles).toEqual(
      expect.arrayContaining([
        { userId: owner.userId, role: 'owner' },
        { userId: editor.userId, role: 'editor' },
      ]),
    );
    const cover = await storage.get('public', club!.coverKey!);
    expect(await sharp(cover!).metadata()).toMatchObject({ width: 1920, height: 640 });

    expect(await run()).toMatchObject({ created: [], existing: [slug] });

    const post: SeedPost = {
      key: `p-${randomWord()}`,
      club: slug,
      author: editor.username,
      type: 'announcement',
      title: 'Kıyıda boyama',
      excerpt: 'Cumartesi buluşuyoruz.',
      body: ['Fırçalarını getir.'],
      coverArtwork: null,
      visibility: 'members',
      status: 'published',
      publishDay: -1,
      featured: false,
      event: null,
      competition: null,
    };
    const written = await seedPosts(testDb.db, {
      posts: [post],
      storage,
      logger: testLogger,
      dir,
    });
    expect(written).toMatchObject({ created: [post.key], noClub: [] });
    const [row] = await testDb.db.select().from(posts).where(eq(posts.clubId, club!.id));
    expect(row).toMatchObject({ visibility: 'members', authorId: editor.userId });
  });
});
