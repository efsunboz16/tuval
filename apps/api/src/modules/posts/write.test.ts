import type {
  ErrorBody,
  ManagedPost,
  ManagedPosts,
  MediaUploadTicket,
  PostMediaResult,
  PostsPage,
} from '@tuval/shared';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import type { JobDeps } from '../../jobs/context';
import { publishScheduledPost, sweepScheduledPosts } from '../../jobs/post-publish';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson, createTestClub } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import { metadataOf, testJpeg } from '../../test/images';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage, type MemoryStorage } from '../../test/storage';
import type { NewClub } from '../clubs/repository';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const text = (value: string) => ({ type: 'text', text: value });
const paragraph = (value: string) => ({ type: 'paragraph', content: [text(value)] });
const doc = (...content: unknown[]) => ({ type: 'doc', content });

/** Writing club posts (ROADMAP 6.5): drafts, saves, publishing, scheduling, pinning. */
describe('writing posts', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null, storage: MemoryStorage = createMemoryStorage()) {
    const revalidator = createMemoryRevalidator();
    const jobs = createMemoryJobQueue();
    const app = buildTestApp({
      db: testDb.db,
      storage,
      revalidator,
      jobs,
      getSession: () => Promise.resolve(actor),
    });
    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const jobDeps = (now: Date): JobDeps => ({
      db: testDb.db,
      storage,
      jobs,
      logger: testLogger,
      revalidator,
      now: () => now,
    });
    return { send, revalidator, jobs, storage, jobDeps };
  }

  const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;
  const managed = async (res: Response) => {
    expect(res.status).toBe(200);
    return (await res.json()) as ManagedPost;
  };

  async function staffedClub(values: Partial<NewClub> = {}) {
    const owner = await createPerson(testDb.db);
    const editor = await createPerson(testDb.db);
    const member = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      values,
      members: [
        { actor: editor, role: 'editor' },
        { actor: member, role: 'member' },
      ],
    });
    return { club, owner, editor, member };
  }

  async function draft(actor: Actor, slug: string, type = 'news', title = 'Bahar sergisi') {
    const res = await client(actor).send('POST', `/clubs/${slug}/posts`, { type, title });
    expect(res.status).toBe(201);
    return (await res.json()) as ManagedPost;
  }

  describe('drafts', () => {
    it('lets editors and up start one; members and outsiders may not', async () => {
      const { club, editor, member } = await staffedClub();
      const outsider = await createPerson(testDb.db);

      const post = await draft(editor, club.slug);
      expect(post).toMatchObject({
        status: 'draft',
        visibility: 'public',
        title: 'Bahar sergisi',
        contentHtml: '',
        publishedAt: null,
      });
      expect(post.slug).toMatch(/^bahar-sergisi-[a-z0-9]{4}$/);

      for (const actor of [member, outsider]) {
        const res = await client(actor).send('POST', `/clubs/${club.slug}/posts`, {
          type: 'news',
          title: 'x',
        });
        expect(res.status).toBe(403);
      }
      expect((await client(null).send('POST', `/clubs/${club.slug}/posts`, {})).status).toBe(401);
      // Competitions write their own posts.
      expect(
        (
          await client(editor).send('POST', `/clubs/${club.slug}/posts`, {
            type: 'results',
            title: 'x',
          })
        ).status,
      ).toBe(400);
    });

    it('stays with its writers until it is out', async () => {
      const { club, editor, member } = await staffedClub();
      const post = await draft(editor, club.slug);

      expect((await client(member).send('GET', `/posts/${post.slug}`)).status).toBe(404);
      expect((await client(member).send('GET', `/posts/${post.id}/edit`)).status).toBe(403);
      expect((await client(null).send('GET', `/posts/${post.id}/edit`)).status).toBe(401);
      const list = await client(editor).send('GET', `/clubs/${club.slug}/posts/manage`);
      expect(((await list.json()) as ManagedPosts).items.map((item) => item.id)).toEqual([post.id]);
      expect((await client(member).send('GET', `/clubs/${club.slug}/posts/manage`)).status).toBe(
        403,
      );
    });
  });

  describe('saving', () => {
    it('renders the content to sanitised HTML, and the address follows the title', async () => {
      const { club, editor } = await staffedClub();
      const post = await draft(editor, club.slug);
      const { send, revalidator } = client(editor);

      const saved = await managed(
        await send('PATCH', `/posts/${post.id}`, {
          expectedUpdatedAt: post.updatedAt,
          title: 'Yaz atölyesi',
          excerpt: 'Kısa özet',
          content: doc(paragraph('<b>kalın değil</b>'), {
            type: 'image',
            attrs: { src: 'https://evil.example/x.webp', alt: 'iz' },
          }),
        }),
      );
      expect(saved.contentHtml).toBe('<p>&lt;b&gt;kalın değil&lt;/b&gt;</p>');
      expect(saved.excerpt).toBe('Kısa özet');
      expect(saved.slug).toMatch(/^yaz-atolyesi-/);
      expect(saved.updatedAt).not.toBe(post.updatedAt);
      // A draft is nobody's news.
      expect(revalidator.events).toEqual([]);
    });

    it('refuses a save over someone else’s, and content the editor does not make', async () => {
      const { club, editor, owner } = await staffedClub();
      const post = await draft(editor, club.slug);

      await managed(
        await client(owner).send('PATCH', `/posts/${post.id}`, {
          expectedUpdatedAt: post.updatedAt,
          title: 'Sahibin başlığı',
        }),
      );
      const stale = await client(editor).send('PATCH', `/posts/${post.id}`, {
        expectedUpdatedAt: post.updatedAt,
        title: 'Editörün başlığı',
      });
      expect(stale.status).toBe(409);
      expect(await errorCode(stale)).toBe('CONFLICT');

      const fresh = await managed(await client(editor).send('GET', `/posts/${post.id}/edit`));
      const bad = await client(editor).send('PATCH', `/posts/${post.id}`, {
        expectedUpdatedAt: fresh.updatedAt,
        content: doc({ type: 'iframe', attrs: { src: 'https://x' } }),
      });
      expect(bad.status).toBe(400);
      expect(await errorCode(bad)).toBe('POST_CONTENT_INVALID');
    });
  });

  describe('publishing', () => {
    it('puts a post out for readers, and keeps its address from then on', async () => {
      const { club, editor } = await staffedClub();
      const post = await draft(editor, club.slug);
      const { send, revalidator } = client(editor);

      const out = await managed(await send('POST', `/posts/${post.id}/publish`));
      expect(out.status).toBe('published');
      expect(out.publishedAt).not.toBeNull();
      expect(revalidator.tags()).toEqual([`club:${club.slug}`, 'posts', 'home']);
      expect((await client(null).send('GET', `/posts/${post.slug}`)).status).toBe(200);

      const renamed = await managed(
        await send('PATCH', `/posts/${post.id}`, {
          expectedUpdatedAt: out.updatedAt,
          title: 'Yeni başlık',
        }),
      );
      expect(renamed.slug).toBe(post.slug);

      const back = await managed(await send('POST', `/posts/${post.id}/unpublish`));
      expect(back.status).toBe('draft');
      expect((await client(null).send('GET', `/posts/${post.slug}`)).status).toBe(404);
    });

    it('needs an event’s start time, and a writer’s role', async () => {
      const { club, editor, member } = await staffedClub();
      const post = await draft(editor, club.slug, 'event', 'Açılış');
      const { send } = client(editor);

      const incomplete = await send('POST', `/posts/${post.id}/publish`);
      expect(incomplete.status).toBe(400);
      expect(await errorCode(incomplete)).toBe('POST_INCOMPLETE');
      expect((await client(member).send('POST', `/posts/${post.id}/publish`)).status).toBe(403);

      await managed(
        await send('PATCH', `/posts/${post.id}`, {
          expectedUpdatedAt: post.updatedAt,
          event: {
            startsAt: new Date(Date.now() + DAY).toISOString(),
            endsAt: null,
            location: 'Salon',
          },
        }),
      );
      expect((await managed(await send('POST', `/posts/${post.id}/publish`))).event).toMatchObject({
        location: 'Salon',
      });
    });

    it('shows members-only posts to the club’s members alone, never in the magazine', async () => {
      const { club, editor, member } = await staffedClub();
      const outsider = await createPerson(testDb.db);
      const post = await draft(editor, club.slug);
      const { send, revalidator } = client(editor);
      await managed(
        await send('PATCH', `/posts/${post.id}`, {
          expectedUpdatedAt: post.updatedAt,
          visibility: 'members',
        }),
      );
      await managed(await send('POST', `/posts/${post.id}/publish`));
      expect(revalidator.tags()).toEqual([`club:${club.slug}`]);

      expect((await client(member).send('GET', `/posts/${post.slug}`)).status).toBe(200);
      expect((await client(outsider).send('GET', `/posts/${post.slug}`)).status).toBe(404);
      expect((await client(null).send('GET', `/posts/${post.slug}`)).status).toBe(404);
      const feed = (await (
        await client(member).send('GET', `/posts?clubId=${club.id}`)
      ).json()) as PostsPage;
      expect(feed.items).toEqual([]);
    });

    it('pins for a week or a month, and lifts the pin', async () => {
      const { club, editor } = await staffedClub();
      const post = await draft(editor, club.slug);
      const { send } = client(editor);

      const pinned = await managed(await send('POST', `/posts/${post.id}/pin`, { days: 7 }));
      const until = Date.parse(pinned.pinnedUntil ?? '');
      expect(until - Date.now()).toBeGreaterThan(7 * DAY - MINUTE);
      expect(until - Date.now()).toBeLessThanOrEqual(7 * DAY);
      expect((await send('POST', `/posts/${post.id}/pin`, { days: 3 })).status).toBe(400);
      expect(
        (await managed(await send('POST', `/posts/${post.id}/pin`, { days: null }))).pinnedUntil,
      ).toBeNull();
    });

    it('deletes: readers and writers lose it', async () => {
      const { club, editor } = await staffedClub();
      const post = await draft(editor, club.slug);
      const { send } = client(editor);
      await managed(await send('POST', `/posts/${post.id}/publish`));

      expect((await send('DELETE', `/posts/${post.id}`)).status).toBe(204);
      expect((await client(null).send('GET', `/posts/${post.slug}`)).status).toBe(404);
      expect((await send('GET', `/posts/${post.id}/edit`)).status).toBe(404);
    });
  });

  describe('scheduling', () => {
    it('queues the publication for its time; the job and the sweep put it out once', async () => {
      const { club, editor } = await staffedClub();
      const post = await draft(editor, club.slug);
      const { send, jobs, jobDeps, revalidator } = client(editor);

      const past = await send('POST', `/posts/${post.id}/schedule`, {
        publishAt: new Date(Date.now() - MINUTE).toISOString(),
      });
      expect(past.status).toBe(400);
      expect(await errorCode(past)).toBe('POST_SCHEDULE_INVALID');

      const publishAt = new Date(Date.now() + 10 * MINUTE);
      const scheduled = await managed(
        await send('POST', `/posts/${post.id}/schedule`, { publishAt: publishAt.toISOString() }),
      );
      expect(scheduled).toMatchObject({ status: 'scheduled', publishAt: publishAt.toISOString() });
      expect(jobs.sent).toEqual([
        { name: 'post.publish', data: { postId: post.id }, options: { startAfter: publishAt } },
      ]);
      expect((await client(null).send('GET', `/posts/${post.slug}`)).status).toBe(404);

      // Too early (a clock running ahead): nothing yet.
      await publishScheduledPost(
        jobDeps(new Date(publishAt.getTime() - 1000)),
        { postId: post.id },
        {
          number: 1,
          last: true,
        },
      );
      expect((await managed(await send('GET', `/posts/${post.id}/edit`))).status).toBe('scheduled');

      await publishScheduledPost(
        jobDeps(publishAt),
        { postId: post.id },
        { number: 1, last: true },
      );
      const out = await managed(await send('GET', `/posts/${post.id}/edit`));
      expect(out).toMatchObject({ status: 'published', publishAt: null });
      expect(out.publishedAt).toBe(publishAt.toISOString());
      expect(revalidator.tags()).toContain('posts');

      // The sweep after it finds nothing left to do.
      revalidator.events.length = 0;
      await sweepScheduledPosts(
        jobDeps(new Date(publishAt.getTime() + MINUTE)),
        {},
        {
          number: 1,
          last: true,
        },
      );
      expect(
        revalidator.events.filter((event) => event.type === 'post' && event.clubSlug === club.slug),
      ).toEqual([]);
    });

    it('lets the sweep catch a lost job, and leaves a post taken back alone', async () => {
      const { club, editor } = await staffedClub();
      const lost = await draft(editor, club.slug, 'news', 'Kayıp iş');
      const takenBack = await draft(editor, club.slug, 'news', 'Geri alınan');
      const { send, jobDeps } = client(editor);
      const publishAt = new Date(Date.now() + 5 * MINUTE);
      for (const post of [lost, takenBack]) {
        await managed(
          await send('POST', `/posts/${post.id}/schedule`, { publishAt: publishAt.toISOString() }),
        );
      }
      await managed(await send('POST', `/posts/${takenBack.id}/unpublish`));

      await sweepScheduledPosts(
        jobDeps(new Date(publishAt.getTime() + MINUTE)),
        {},
        {
          number: 1,
          last: true,
        },
      );
      expect((await managed(await send('GET', `/posts/${lost.id}/edit`))).status).toBe('published');
      expect((await managed(await send('GET', `/posts/${takenBack.id}/edit`))).status).toBe(
        'draft',
      );
    });
  });

  describe('images', () => {
    async function upload(
      send: ReturnType<typeof client>['send'],
      storage: MemoryStorage,
      postId: string,
      purpose: 'cover' | 'image',
      image: Uint8Array,
    ) {
      const ticketRes = await send('POST', `/posts/${postId}/media/upload-url`, {
        purpose,
        mime: 'image/jpeg',
        bytes: image.byteLength,
      });
      expect(ticketRes.status).toBe(200);
      const ticket = (await ticketRes.json()) as MediaUploadTicket;
      storage.upload('private', ticket.key, image, 'image/jpeg');
      const res = await send('POST', `/posts/${postId}/media/complete`, {
        purpose,
        key: ticket.key,
      });
      expect(res.status).toBe(200);
      return (await res.json()) as PostMediaResult;
    }

    it('crops the cover, keeps text images whole, strips metadata, and shows only its own', async () => {
      const { club, editor } = await staffedClub();
      const post = await draft(editor, club.slug);
      const storage = createMemoryStorage();
      const { send } = client(editor, storage);

      const cover = await upload(send, storage, post.id, 'cover', await testJpeg(2400, 1200));
      const coverKey = cover.url.split('/tuval-test-public/')[1] ?? '';
      expect(coverKey).toMatch(new RegExp(`^posts/${post.id}/[0-9a-f]{8}\\.webp$`));
      const coverBody = await storage.get('public', coverKey);
      expect(await sharp(coverBody!).metadata()).toMatchObject({ width: 1600, height: 1000 });

      const image = await upload(send, storage, post.id, 'image', await testJpeg(800, 1200));
      const imageBody = await storage.get(
        'public',
        image.url.split('/tuval-test-public/')[1] ?? '',
      );
      expect(await sharp(imageBody!).metadata()).toMatchObject({ width: 800, height: 1200 });
      expect((await metadataOf(imageBody!)).exif).toBeUndefined();
      expect(storage.keys('private')).toEqual([]);

      const saved = await managed(
        await send('PATCH', `/posts/${post.id}`, {
          expectedUpdatedAt: cover.updatedAt,
          content: doc({ type: 'image', attrs: { src: image.url, alt: 'Afiş' } }),
        }),
      );
      expect(saved.coverUrl).toBe(cover.url);
      expect(saved.contentHtml).toBe(`<img src="${image.url}" alt="Afiş" />`);

      // Another post's image is not this one's to show.
      const other = await draft(editor, club.slug);
      const borrowed = await managed(
        await send('PATCH', `/posts/${other.id}`, {
          expectedUpdatedAt: other.updatedAt,
          content: doc({ type: 'image', attrs: { src: image.url, alt: 'Afiş' } }),
        }),
      );
      expect(borrowed.contentHtml).toBe('');

      const removed = await managed(
        await send('PATCH', `/posts/${post.id}`, {
          expectedUpdatedAt: saved.updatedAt,
          cover: null,
        }),
      );
      expect(removed.coverUrl).toBeNull();
      expect(await storage.get('public', coverKey)).toBeNull();
    });
  });
});
