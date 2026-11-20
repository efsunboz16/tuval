import {
  positionBetween,
  postArtworkPlaceholder,
  type ErrorBody,
  type PostDetail,
  type PostsPage,
} from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { artworkAssets, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, testActor } from '../../test/app';
import { useTestDb } from '../../test/db';
import { createTestClub } from '../../test/clubs';
import { createMemoryStorage } from '../../test/storage';
import { insertArtwork } from '../artworks/repository';
import { ensureProfile } from '../profiles/service';
import { insertPost, type NewPost } from './repository';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const DAY = 86_400_000;

/** The magazine's read side (ROADMAP 5.1). */
describe('posts', () => {
  const testDb = useTestDb();

  /** Random names: test files run in parallel transactions (see artworks.test.ts). */
  async function createEditor(): Promise<Actor & { username: string }> {
    const suffix = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Editör ${suffix}`;
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db
      .insert(user)
      .values({ name, email, platformRole: 'editor' })
      .returning();
    if (!row) throw new Error('user insert failed');
    const profile = await ensureProfile(testDb.db, { userId: row.id, name, consents });
    return {
      ...testActor({ userId: row.id, name, email, platformRole: 'editor' }),
      username: profile.username,
    };
  }

  let serial = 0;
  async function addPost(author: Actor | null, title: string, values: Partial<NewPost> = {}) {
    serial += 1;
    return insertPost(testDb.db, {
      authorId: author?.userId ?? null,
      type: 'news',
      title,
      slug: `${title.toLowerCase().replace(/\W+/g, '-')}-p${serial}`,
      excerpt: `${title} özeti`,
      content: { type: 'doc', content: [] },
      contentHtml: `<p>${title}</p>`,
      visibility: 'public',
      status: 'published',
      publishedAt: new Date(Date.now() - serial * DAY),
      ...values,
    });
  }

  const get = (path: string, viewer: Actor | null = null) =>
    buildTestApp({
      db: testDb.db,
      storage: createMemoryStorage(),
      getSession: () => Promise.resolve(viewer),
    }).request(`/api/v1${path}`);
  const feed = async (query = '') => {
    const res = await get(`/posts${query}`);
    expect(res.status).toBe(200);
    return (await res.json()) as PostsPage;
  };

  describe('GET /posts', () => {
    it('lists published public editorials, pinned ones first, then the newest', async () => {
      const editor = await createEditor();
      await addPost(editor, 'Eski');
      await addPost(editor, 'Daha eski');
      const pinned = await addPost(editor, 'Sabit', { pinnedUntil: new Date(Date.now() + DAY) });
      await addPost(editor, 'Süresi geçmiş sabit', {
        pinnedUntil: new Date(Date.now() - DAY),
      });
      const fresh = await addPost(editor, 'Yeni', {
        publishedAt: new Date(Date.now() - 60_000),
        featuredAt: new Date(),
        coverKey: 'posts/abc/12345678.webp',
      });

      const page = await feed();
      expect(page.items.map((item) => item.title)).toEqual([
        'Sabit',
        'Yeni',
        'Eski',
        'Daha eski',
        'Süresi geçmiş sabit',
      ]);
      expect(page.nextCursor).toBeNull();
      expect(page.items[0]).toMatchObject({ id: pinned.id, pinned: true, featured: false });
      expect(page.items[1]).toEqual({
        id: fresh.id,
        slug: fresh.slug,
        type: 'news',
        title: 'Yeni',
        excerpt: 'Yeni özeti',
        coverUrl: 'http://localhost:9000/tuval-test-public/posts/abc/12345678.webp',
        publishedAt: fresh.publishedAt?.toISOString(),
        pinned: false,
        featured: true,
        author: {
          username: editor.username,
          firstName: 'Editör',
          lastName: editor.name.split(' ')[1],
        },
        club: null,
        event: null,
        visibility: 'public',
      });
    });

    it('leaves out drafts, scheduled, archived, deleted, members-only and unlisted clubs’ posts', async () => {
      const editor = await createEditor();
      await addPost(editor, 'Görünen');
      await addPost(editor, 'Taslak', { status: 'draft', publishedAt: null });
      await addPost(editor, 'Zamanlanmış', {
        status: 'scheduled',
        publishedAt: null,
        publishAt: new Date(Date.now() + DAY),
      });
      // Marked published, but its time has not come.
      await addPost(editor, 'Gelecek', { publishedAt: new Date(Date.now() + DAY) });
      await addPost(editor, 'Arşiv', { status: 'archived' });
      await addPost(editor, 'Silinmiş', { deletedAt: new Date() });
      await addPost(editor, 'Üyelere', { visibility: 'members' });
      // Clubs that are private, waiting, suspended or deleted keep out of the magazine.
      for (const values of [
        { visibility: 'private' as const },
        { status: 'pending' as const },
        { status: 'suspended' as const },
        { deletedAt: new Date() },
      ]) {
        const club = await createTestClub(testDb.db, editor, { values });
        await addPost(editor, 'Kulüpten', { clubId: club.id });
      }
      const listed = await createTestClub(testDb.db, editor);
      await addPost(editor, 'Kulübe özel', { clubId: listed.id, visibility: 'members' });

      expect((await feed()).items.map((item) => item.title)).toEqual(['Görünen']);
    });

    it("lists a listed club's public posts with the club in the byline", async () => {
      const editor = await createEditor();
      const club = await createTestClub(testDb.db, editor, {
        values: { logoKey: 'clubs/x/a.webp' },
      });
      const post = await addPost(editor, 'Kulüp haberi', { clubId: club.id, type: 'announcement' });

      const page = await feed(`?clubId=${club.id}`);
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        id: post.id,
        club: {
          slug: club.slug,
          name: club.name,
          logoUrl: 'http://localhost:9000/tuval-test-public/clubs/x/a.webp',
        },
      });
      expect((await get(`/posts/${post.slug}`)).status).toBe(200);
    });

    it("shows a club's members posts to its members and platform admins only", async () => {
      const editor = await createEditor();
      const member = await createEditor();
      const club = await createTestClub(testDb.db, editor, {
        members: [{ actor: member, role: 'member' }],
      });
      const post = await addPost(editor, 'Üyelere duyuru', {
        clubId: club.id,
        visibility: 'members',
      });
      const admin = testActor({ platformRole: 'admin' });
      expect((await get(`/posts/${post.slug}`, member)).status).toBe(200);
      expect((await get(`/posts/${post.slug}`, admin)).status).toBe(200);
      expect((await get(`/posts/${post.slug}`, await createEditor())).status).toBe(404);
      expect((await get(`/posts/${post.slug}`)).status).toBe(404);
    });

    it('pages with a cursor across the pinned boundary, without repeats', async () => {
      const editor = await createEditor();
      await addPost(editor, 'Sabit', { pinnedUntil: new Date(Date.now() + DAY) });
      for (const title of ['A', 'B', 'C', 'D']) await addPost(editor, title);

      const titles: string[] = [];
      let cursor: string | null = null;
      do {
        const page: PostsPage = await feed(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        titles.push(...page.items.map((item) => item.title));
        cursor = page.nextCursor;
      } while (cursor);
      expect(titles).toEqual(['Sabit', 'A', 'B', 'C', 'D']);

      // A cursor we did not make starts over instead of failing.
      expect((await feed('?limit=2&cursor=bm90LW91cnM')).items.map((item) => item.title)).toEqual([
        'Sabit',
        'A',
      ]);
    });

    it('filters by type and by featured', async () => {
      const editor = await createEditor();
      await addPost(editor, 'Haber');
      await addPost(editor, 'Duyuru', { type: 'announcement', featuredAt: new Date() });
      const event = await addPost(editor, 'Etkinlik', {
        type: 'event',
        eventStartsAt: new Date('2026-12-05T14:00:00Z'),
        eventEndsAt: null,
        eventLocation: 'B blok atölye',
      });

      expect((await feed('?type=announcement')).items.map((item) => item.title)).toEqual([
        'Duyuru',
      ]);
      expect((await feed('?featured=true')).items.map((item) => item.title)).toEqual(['Duyuru']);
      expect((await feed('?featured=false')).items.map((item) => item.title)).toEqual([
        'Haber',
        'Etkinlik',
      ]);
      const [listed] = (await feed('?type=event')).items;
      expect(listed).toMatchObject({
        id: event.id,
        event: { startsAt: '2026-12-05T14:00:00.000Z', endsAt: null, location: 'B blok atölye' },
      });

      const invalid = await get('/posts?type=podcast');
      expect(invalid.status).toBe(400);
      expect(((await invalid.json()) as ErrorBody).error.code).toBe('VALIDATION_ERROR');
    });

    it('hides the byline of an author who is gone or hidden, but keeps the post', async () => {
      const editor = await createEditor();
      await addPost(null, 'Yazarsız');
      await addPost(editor, 'Askıdaki yazarın');
      await testDb.db.update(user).set({ status: 'suspended' }).where(eq(user.id, editor.userId));

      expect((await feed()).items.map((item) => [item.title, item.author])).toEqual([
        ['Yazarsız', null],
        ['Askıdaki yazarın', null],
      ]);
    });
  });

  describe('GET /posts/:slug', () => {
    it('returns a visible post with its content', async () => {
      const editor = await createEditor();
      const post = await addPost(editor, 'Işık', {
        contentHtml: '<p>Dağınık gün ışığı kullan.</p>',
      });

      const res = await get(`/posts/${post.slug}`);
      expect(res.status).toBe(200);
      expect((await res.json()) as PostDetail).toMatchObject({
        id: post.id,
        title: 'Işık',
        visibility: 'public',
        contentHtml: '<p>Dağınık gün ışığı kullan.</p>',
        author: { username: editor.username },
        artworks: [],
      });
    });

    it('embeds the works that are in the public gallery, in document order', async () => {
      const editor = await createEditor();
      let position: string | null = null;
      const work = async (title: string, visibility: 'public' | 'profile') => {
        position = positionBetween(position, null);
        const artwork = await insertArtwork(testDb.db, {
          ownerId: editor.userId,
          title,
          slug: `${title.toLowerCase()}-ab12`,
          medium: 'suluboya',
          visibility,
          status: 'ready',
          position,
          aspectRatio: 0.75,
          thumbhash: 'abc',
          publishedAt: new Date(),
          searchText: title,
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
      };
      const first = await work('Birinci', 'public');
      const hidden = await work('Portfolyoda', 'profile');
      const second = await work('İkinci', 'public');
      const embed = (id: string) => ({ type: 'artwork', attrs: { id } });
      const ids = [second.id, hidden.id, first.id];
      const post = await addPost(editor, 'Seçki', {
        content: { type: 'doc', content: ids.map(embed) },
        contentHtml: ids.map(postArtworkPlaceholder).join(''),
      });

      const res = await get(`/posts/${post.slug}`);
      const detail = (await res.json()) as PostDetail;
      expect(detail.artworks.map((artwork) => artwork.title)).toEqual(['İkinci', 'Birinci']);
      expect(detail.artworks[0]?.artist.username).toBe(editor.username);
    });

    it('answers 404 for posts nobody else may read, even their author or an admin', async () => {
      const editor = await createEditor();
      const admin = testActor({ platformRole: 'admin' });
      const hidden = [
        await addPost(editor, 'Taslak', { status: 'draft', publishedAt: null }),
        await addPost(editor, 'Gelecek', { publishedAt: new Date(Date.now() + DAY) }),
        await addPost(editor, 'Silinmiş', { deletedAt: new Date() }),
        await addPost(editor, 'Kulüpten', {
          clubId: (await createTestClub(testDb.db, editor, { values: { status: 'suspended' } })).id,
        }),
      ];
      for (const post of hidden) {
        for (const viewer of [null, editor, admin]) {
          const res = await get(`/posts/${post.slug}`, viewer);
          expect(res.status).toBe(404);
          expect(((await res.json()) as ErrorBody).error.code).toBe('NOT_FOUND');
        }
      }
      expect((await get('/posts/boyle-bir-yazi-yok')).status).toBe(404);
    });
  });
});
