import type { ClubDetail, ClubPostsPage, ErrorBody, MediaUploadTicket } from '@tuval/shared';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testActor } from '../../test/app';
import { createPerson, createTestClub } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import { metadataOf, testJpeg } from '../../test/images';
import { createMemoryStorage, type MemoryStorage } from '../../test/storage';
import { insertPost, type NewPost } from '../posts/repository';

const DAY = 24 * 60 * 60 * 1000;

/** What a club page needs beyond 6.1 (ROADMAP 6.2): its logo and cover, its posts tab. */
describe('club pages', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null, storage: MemoryStorage = createMemoryStorage()) {
    const revalidator = createMemoryRevalidator();
    const app = buildTestApp({
      db: testDb.db,
      storage,
      revalidator,
      getSession: () => Promise.resolve(actor),
    });
    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

    /** upload-url → (simulated) browser PUT → complete. */
    async function upload(slug: string, purpose: 'logo' | 'cover', image: Uint8Array) {
      const ticketRes = await send('POST', `/clubs/${slug}/media/upload-url`, {
        purpose,
        mime: 'image/jpeg',
        bytes: image.byteLength,
      });
      expect(ticketRes.status).toBe(200);
      const ticket = (await ticketRes.json()) as MediaUploadTicket;
      storage.upload('private', ticket.key, image, 'image/jpeg');
      return {
        ticket,
        res: await send('POST', `/clubs/${slug}/media/complete`, { purpose, key: ticket.key }),
      };
    }

    return { send, upload, storage, revalidator };
  }

  const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

  describe('logo and cover', () => {
    it('turns an upload into a cropped WebP without metadata, replacing the old one', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner);
      const { upload, storage, revalidator } = client(owner);

      const first = await upload(club.slug, 'logo', await testJpeg(900, 600));
      expect(first.res.status).toBe(200);
      const detail = (await first.res.json()) as ClubDetail;
      expect(detail.logoUrl).toMatch(new RegExp(`/clubs/${club.id}/logo-[0-9a-f]{8}\\.webp$`));
      expect(first.ticket.key).toMatch(new RegExp(`^uploads/${owner.userId}/club-logo/`));

      const [logoKey] = storage.keys('public');
      const body = await storage.get('public', logoKey!);
      expect(await sharp(body!).metadata()).toMatchObject({ width: 512, height: 512 });
      expect(await metadataOf(body!)).toMatchObject({ exif: undefined });
      // The raw upload is gone.
      expect(storage.keys('private')).toEqual([]);
      await Promise.resolve();
      expect(revalidator.tags()).toContain(`club:${club.slug}`);

      const second = await upload(club.slug, 'logo', await testJpeg(700, 700));
      const replaced = (await second.res.json()) as ClubDetail;
      expect(replaced.logoUrl).not.toBe(detail.logoUrl);
      expect(storage.keys('public')).toHaveLength(1);

      const cover = await upload(club.slug, 'cover', await testJpeg(2400, 1200));
      expect(((await cover.res.json()) as ClubDetail).coverUrl).toMatch(/cover-[0-9a-f]{8}\.webp$/);
      const coverKey = storage.keys('public').find((key) => key.includes('/cover-'));
      expect(await sharp((await storage.get('public', coverKey!))!).metadata()).toMatchObject({
        width: 1920,
        height: 640,
      });
    });

    it('is for the club’s admins and owner only', async () => {
      const owner = await createPerson(testDb.db);
      const admin = await createPerson(testDb.db);
      const editor = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        members: [
          { actor: admin, role: 'admin' },
          { actor: editor, role: 'editor' },
        ],
      });
      const request = { purpose: 'cover', mime: 'image/png', bytes: 1000 };
      const path = `/clubs/${club.slug}/media/upload-url`;

      expect((await client(admin).send('POST', path, request)).status).toBe(200);
      const byEditor = await client(editor).send('POST', path, request);
      expect(byEditor.status).toBe(403);
      const outsider = await createPerson(testDb.db);
      expect((await client(outsider).send('POST', path, request)).status).toBe(403);
      expect((await client(null).send('POST', path, request)).status).toBe(401);
    });

    it('refuses someone else’s upload, another purpose’s key and a file that is no image', async () => {
      const owner = await createPerson(testDb.db);
      const admin = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        members: [{ actor: admin, role: 'admin' }],
      });
      const storage = createMemoryStorage();
      const byOwner = client(owner, storage);
      const ticketRes = await byOwner.send('POST', `/clubs/${club.slug}/media/upload-url`, {
        purpose: 'logo',
        mime: 'image/jpeg',
        bytes: 3,
      });
      const ticket = (await ticketRes.json()) as MediaUploadTicket;
      storage.upload('private', ticket.key, new Uint8Array([1, 2, 3]), 'image/jpeg');

      const stolen = await client(admin, storage).send(
        'POST',
        `/clubs/${club.slug}/media/complete`,
        {
          purpose: 'logo',
          key: ticket.key,
        },
      );
      expect(stolen.status).toBe(403);

      const wrongPurpose = await byOwner.send('POST', `/clubs/${club.slug}/media/complete`, {
        purpose: 'cover',
        key: ticket.key,
      });
      expect(await errorCode(wrongPurpose)).toBe('VALIDATION_ERROR');

      const broken = await byOwner.send('POST', `/clubs/${club.slug}/media/complete`, {
        purpose: 'logo',
        key: ticket.key,
      });
      expect(await errorCode(broken)).toBe('UPLOAD_INVALID');
      expect(storage.keys('private')).toEqual([]);
      expect(storage.keys('public')).toEqual([]);
    });

    it('takes nothing in a suspended club', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, { values: { status: 'suspended' } });
      const res = await client(owner).send('POST', `/clubs/${club.slug}/media/upload-url`, {
        purpose: 'logo',
        mime: 'image/png',
        bytes: 10,
      });
      expect(res.status).toBe(403);
    });
  });

  describe('GET /clubs/:slug/posts', () => {
    let serial = 0;
    async function addPost(clubId: string, author: Actor, values: Partial<NewPost> = {}) {
      serial += 1;
      return insertPost(testDb.db, {
        clubId,
        authorId: author.userId,
        type: 'announcement',
        title: `Duyuru ${serial}`,
        slug: `duyuru-${serial}-${crypto.randomUUID().slice(0, 6)}`,
        excerpt: 'Kısa özet',
        content: { type: 'doc', content: [] },
        contentHtml: '<p>Metin</p>',
        visibility: 'public',
        status: 'published',
        publishedAt: new Date(Date.now() - serial * DAY),
        ...values,
      });
    }

    const titles = (page: ClubPostsPage) => page.items.map((item) => item.title);

    it('shows members-only posts to members and platform admins, not to others', async () => {
      const owner = await createPerson(testDb.db);
      const member = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, {
        members: [{ actor: member, role: 'member' }],
      });
      await addPost(club.id, owner, { title: 'Herkese' });
      await addPost(club.id, owner, { title: 'Üyelere', visibility: 'members' });
      await addPost(club.id, owner, { title: 'Taslak', status: 'draft', publishedAt: null });
      await addPost(club.id, owner, {
        title: 'Yarın',
        status: 'scheduled',
        publishedAt: new Date(Date.now() + DAY),
      });
      await addPost(club.id, owner, { title: 'Silinmiş', deletedAt: new Date() });

      const read = async (actor: Actor | null) => {
        const res = await client(actor).send('GET', `/clubs/${club.slug}/posts`);
        expect(res.status, await res.clone().text()).toBe(200);
        return (await res.json()) as ClubPostsPage;
      };
      const asMember = await read(member);
      expect(titles(asMember)).toEqual(['Herkese', 'Üyelere']);
      expect(asMember).toMatchObject({ page: 1, pageCount: 1 });
      expect(titles(await read(testActor({ platformRole: 'admin' })))).toEqual([
        'Herkese',
        'Üyelere',
      ]);
      expect(titles(await read(null))).toEqual(['Herkese']);
      expect(titles(await read(await createPerson(testDb.db)))).toEqual(['Herkese']);
    });

    it('keeps a private club’s posts to its members, answering 404 to others', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner, { values: { visibility: 'private' } });
      await addPost(club.id, owner, { title: 'İçeride' });

      expect((await client(null).send('GET', `/clubs/${club.slug}/posts`)).status).toBe(404);
      const own = await client(owner).send('GET', `/clubs/${club.slug}/posts`);
      expect(titles((await own.json()) as ClubPostsPage)).toEqual(['İçeride']);
    });

    it('pages by number, pinned first, then the newest', async () => {
      const owner = await createPerson(testDb.db);
      const club = await createTestClub(testDb.db, owner);
      for (let index = 0; index < 12; index += 1) await addPost(club.id, owner);
      const pinned = await addPost(club.id, owner, {
        title: 'Sabit',
        pinnedUntil: new Date(Date.now() + DAY),
      });

      const firstRes = await client(null).send('GET', `/clubs/${club.slug}/posts`);
      expect(firstRes.status, await firstRes.clone().text()).toBe(200);
      const first = (await firstRes.json()) as ClubPostsPage;
      expect(first.items).toHaveLength(11);
      expect(first).toMatchObject({ page: 1, pageCount: 2 });
      expect(first.items[0]).toMatchObject({ id: pinned.id, pinned: true });

      const second = (await (
        await client(null).send('GET', `/clubs/${club.slug}/posts?page=2`)
      ).json()) as ClubPostsPage;
      expect(second.items).toHaveLength(2);
      const seen = new Set([...first.items, ...second.items].map((item) => item.id));
      expect(seen.size).toBe(13);

      expect((await client(null).send('GET', `/clubs/${club.slug}/posts?page=0`)).status).toBe(400);
    });
  });
});
