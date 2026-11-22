import {
  positionBetween,
  type ArtworkDetail,
  type ArtworkDraftTicket,
  type ArtworkLike,
  type ErrorBody,
  type OwnArtwork,
} from '@tuval/shared';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { artworkAssets, artworks, user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testActor } from '../../test/app';
import { useTestDb } from '../../test/db';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage } from '../../test/storage';
import { ensureProfile } from '../profiles/service';
import { listOwnArtworks } from './repository';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const SHA = 'a'.repeat(64);
const file = { mime: 'image/jpeg', bytes: 2_000_000, width: 3000, height: 4000, sha256: SHA };
const draft = { title: 'Gece Manzarası', medium: 'suluboya', file };

describe('artworks API', () => {
  const testDb = useTestDb();

  /**
   * The surname gets six random letters: test files run in parallel transactions, and two
   * files inserting the same usernames in opposite order deadlock (onboarding.test.ts).
   */
  async function createArtist(
    base: string,
    options: { published?: boolean; status?: 'active' | 'suspended' } = {},
  ): Promise<Actor> {
    const { published = true, status = 'active' } = options;
    const suffix = Array.from({ length: 6 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `${base}${suffix}`;
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db.insert(user).values({ name, email, status }).returning();
    if (!row) throw new Error('user insert failed');
    await ensureProfile(testDb.db, {
      userId: row.id,
      name,
      ...(published ? { consents } : {}),
    });
    return testActor({ userId: row.id, name, email, status });
  }

  function setup(actor: Actor | null = null) {
    const storage = createMemoryStorage();
    const jobs = createMemoryJobQueue();
    let current = actor;
    const app = buildTestApp({
      db: testDb.db,
      storage,
      jobs,
      getSession: () => Promise.resolve(current),
    });
    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          origin: TEST_APP_URL,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return {
      storage,
      jobs,
      send,
      as(next: Actor | null) {
        current = next;
      },
    };
  }

  const code = async (res: Response) => ((await res.json()) as ErrorBody).error.code;

  async function createDraft(api: ReturnType<typeof setup>, input: object = draft) {
    const res = await api.send('POST', '/artworks/drafts', input);
    expect(res.status, await res.clone().text()).toBe(201);
    return (await res.json()) as ArtworkDraftTicket;
  }

  /** What the pipeline (ROADMAP 4.3) will leave behind: ready, with variants in a bucket. */
  async function makeReady(artworkId: string, bucket: 'public' | 'private' = 'public') {
    await testDb.db
      .update(artworks)
      .set({ status: 'ready', thumbhash: 'abc', dominantColor: '#334455', wallTint: '#EEE9E0' })
      .where(eq(artworks.id, artworkId));
    await testDb.db.insert(artworkAssets).values(
      (['w320', 'w640'] as const).flatMap((variant, index) =>
        (['avif', 'webp'] as const).map((format) => ({
          artworkId,
          kind: 'variant' as const,
          variant,
          format,
          bucket,
          storageKey: `art/${artworkId}/${variant}-0000000${index}.${format}`,
          width: variant === 'w320' ? 320 : 640,
          height: variant === 'w320' ? 427 : 853,
          bytes: 1000,
          sha256: SHA,
        })),
      ),
    );
  }

  async function readyArtwork(artist: Actor, input: object = draft) {
    const api = setup(artist);
    const { artwork } = await createDraft(api, input);
    await makeReady(artwork.id);
    return artwork;
  }

  describe('without a session', () => {
    it.each([
      ['POST', '/artworks/drafts', draft],
      ['POST', `/artworks/${crypto.randomUUID()}/complete`, undefined],
      ['PATCH', `/artworks/${crypto.randomUUID()}`, { title: 'x' }],
      ['DELETE', `/artworks/${crypto.randomUUID()}`, undefined],
      ['POST', `/artworks/${crypto.randomUUID()}/like`, undefined],
      ['DELETE', `/artworks/${crypto.randomUUID()}/like`, undefined],
      ['PUT', '/me/artworks/order', [{ artworkId: crypto.randomUUID(), position: 'a0' }]],
      ['GET', `/me/artworks/${crypto.randomUUID()}`, undefined],
    ])('%s %s responds 401', async (method, path, body) => {
      const res = await setup(null).send(method, path, body);
      expect(res.status).toBe(401);
      expect(await code(res)).toBe('UNAUTHENTICATED');
    });
  });

  describe('POST /artworks/drafts', () => {
    it('creates an artwork waiting for its image, with a signed upload into the private bucket', async () => {
      const artist = await createArtist('Efsun Yılmaz');
      const api = setup(artist);

      const ticket = await createDraft(api, {
        ...draft,
        tags: [' İzmir ', 'izmir', 'Gece  Işığı'],
        heightCm: 40,
        widthCm: 30.5,
      });

      expect(ticket.artwork).toMatchObject({
        title: 'Gece Manzarası',
        status: 'uploading',
        visibility: 'profile',
        image: null,
        tags: ['izmir', 'gece ışığı'],
        heightCm: 40,
        widthCm: 30.5,
        publicConsentAt: null,
      });
      expect(ticket.artwork.slug).toMatch(/^gece-manzarasi-[2-9a-z]{4}$/);
      expect(ticket.upload).toMatchObject({
        key: `uploads/${artist.userId}/artwork/${ticket.artwork.id}`,
        method: 'PUT',
        headers: { 'Content-Type': 'image/jpeg' },
      });
      expect(ticket.upload.url).toBe(
        `https://storage.test/private/${ticket.upload.key}?type=image%2Fjpeg&length=2000000&expires=600`,
      );

      const [row] = await testDb.db
        .select()
        .from(artworks)
        .where(eq(artworks.id, ticket.artwork.id));
      expect(row?.aspectRatio).toBe(0.75);
      expect(row?.searchText).toBe('gece manzarasi izmir gece isigi');
    });

    it('hangs each new work after the last one', async () => {
      const api = setup(await createArtist('Efsun Yılmaz'));
      const first = (await createDraft(api)).artwork;
      const second = (await createDraft(api)).artwork;
      expect(second.position > first.position).toBe(true);
    });

    it('needs explicit consent for the public gallery', async () => {
      const api = setup(await createArtist('Efsun Yılmaz'));

      const refused = await api.send('POST', '/artworks/drafts', {
        ...draft,
        visibility: 'public',
      });
      expect(refused.status).toBe(400);
      expect(await code(refused)).toBe('PUBLIC_CONSENT_REQUIRED');

      const { artwork } = await createDraft(api, {
        ...draft,
        visibility: 'public',
        publicConsent: true,
      });
      expect(artwork.visibility).toBe('public');
      expect(artwork.publicConsentAt).not.toBeNull();
    });

    it.each([
      ['an unsupported type', { ...file, mime: 'image/gif' }],
      ['more than 25 MB', { ...file, bytes: 25 * 1024 * 1024 + 1 }],
      ['more than 40 MP', { ...file, width: 8000, height: 6000 }],
      ['a malformed hash', { ...file, sha256: 'xyz' }],
    ])('refuses %s before any URL exists', async (_, badFile) => {
      const api = setup(await createArtist('Efsun Yılmaz'));
      const res = await api.send('POST', '/artworks/drafts', { ...draft, file: badFile });
      expect(res.status).toBe(400);
      expect(await code(res)).toBe('VALIDATION_ERROR');
      expect(await testDb.db.select().from(artworks)).toEqual([]);
    });

    it('turns suspended accounts away', async () => {
      const api = setup(await createArtist('Efsun Yılmaz', { status: 'suspended' }));
      const res = await api.send('POST', '/artworks/drafts', draft);
      expect(res.status).toBe(403);
    });
  });

  describe('POST /artworks/:id/complete', () => {
    it('checks the stored file with HEAD and queues processing once', async () => {
      const artist = await createArtist('Efsun Yılmaz');
      const api = setup(artist);
      const { artwork, upload } = await createDraft(api);

      const early = await api.send('POST', `/artworks/${artwork.id}/complete`);
      expect(early.status).toBe(404);
      expect(await code(early)).toBe('UPLOAD_NOT_FOUND');

      api.storage.upload('private', upload.key, new Uint8Array(file.bytes), 'image/jpeg');
      const res = await api.send('POST', `/artworks/${artwork.id}/complete`);
      expect(res.status).toBe(200);
      expect(((await res.json()) as OwnArtwork).status).toBe('processing');

      // A retry from a flaky connection changes nothing and queues nothing more.
      const again = await api.send('POST', `/artworks/${artwork.id}/complete`);
      expect(again.status).toBe(200);
      expect(api.jobs.sent).toEqual([{ name: 'artwork.process', data: { artworkId: artwork.id } }]);
    });

    it.each([
      ['a different size', new Uint8Array(1234), 'image/jpeg'],
      ['a different type', new Uint8Array(file.bytes), 'image/png'],
      ['a type that is not an image', new Uint8Array(file.bytes), 'text/html'],
    ])('fails the artwork and deletes the object for %s', async (_, body, type) => {
      const api = setup(await createArtist('Efsun Yılmaz'));
      const { artwork, upload } = await createDraft(api);
      api.storage.upload('private', upload.key, body, type);

      const res = await api.send('POST', `/artworks/${artwork.id}/complete`);
      expect(res.status).toBe(422);
      expect(await code(res)).toBe('UPLOAD_INVALID');
      expect(await api.storage.head('private', upload.key)).toBeNull();
      expect(api.jobs.sent).toEqual([]);

      const own = await api.send('GET', `/me/artworks/${artwork.id}`);
      expect(((await own.json()) as OwnArtwork).status).toBe('failed');
      const retry = await api.send('POST', `/artworks/${artwork.id}/complete`);
      expect(retry.status).toBe(409);
    });

    it("answers someone else's artwork as not found", async () => {
      const { artwork } = await createDraft(setup(await createArtist('Efsun Yılmaz')));
      const other = setup(await createArtist('Deniz Kaya'));
      const res = await other.send('POST', `/artworks/${artwork.id}/complete`);
      expect(res.status).toBe(404);
      expect(await code(res)).toBe('NOT_FOUND');
    });
  });

  describe('POST /artworks/:id/upload-url', () => {
    it('signs the same key and declared file again while the work waits for its image', async () => {
      const api = setup(await createArtist('Efsun Yılmaz'));
      const { artwork, upload } = await createDraft(api);

      const res = await api.send('POST', `/artworks/${artwork.id}/upload-url`);
      expect(res.status).toBe(200);
      const renewed = (await res.json()) as ArtworkDraftTicket['upload'];
      expect(renewed.key).toBe(upload.key);
      expect(renewed.headers).toEqual({ 'Content-Type': 'image/jpeg' });
      expect(Date.parse(renewed.expiresAt)).toBeGreaterThan(Date.now());

      // Once the upload is in, there is nothing left to sign.
      api.storage.upload('private', upload.key, new Uint8Array(file.bytes), 'image/jpeg');
      await api.send('POST', `/artworks/${artwork.id}/complete`);
      const late = await api.send('POST', `/artworks/${artwork.id}/upload-url`);
      expect(late.status).toBe(409);
    });

    it("answers someone else's artwork as not found", async () => {
      const { artwork } = await createDraft(setup(await createArtist('Efsun Yılmaz')));
      const other = setup(await createArtist('Deniz Kaya'));
      const res = await other.send('POST', `/artworks/${artwork.id}/upload-url`);
      expect(res.status).toBe(404);
    });
  });

  describe('PATCH /artworks/:id', () => {
    it('edits the label; a new title keeps the slug id and updates search', async () => {
      const api = setup(await createArtist('Efsun Yılmaz'));
      const { artwork } = await createDraft(api);
      const id = artwork.slug.split('-').at(-1);

      const res = await api.send('PATCH', `/artworks/${artwork.id}`, {
        title: 'Sabah Işığı',
        year: 2024,
        description: '',
        tags: ['Kordon'],
      });
      expect(res.status).toBe(200);
      const updated = (await res.json()) as OwnArtwork;
      expect(updated).toMatchObject({
        title: 'Sabah Işığı',
        slug: `sabah-isigi-${id}`,
        year: 2024,
        description: null,
        tags: ['kordon'],
        medium: 'suluboya',
      });
      const [row] = await testDb.db.select().from(artworks).where(eq(artworks.id, artwork.id));
      expect(row?.searchText).toBe('sabah isigi kordon');
    });

    it('asks for consent when a work is made public, and records it', async () => {
      const api = setup(await createArtist('Efsun Yılmaz'));
      const { artwork } = await createDraft(api);

      const refused = await api.send('PATCH', `/artworks/${artwork.id}`, { visibility: 'public' });
      expect(await code(refused)).toBe('PUBLIC_CONSENT_REQUIRED');

      const res = await api.send('PATCH', `/artworks/${artwork.id}`, {
        visibility: 'public',
        publicConsent: true,
      });
      const updated = (await res.json()) as OwnArtwork;
      expect(updated.visibility).toBe('public');
      expect(updated.publicConsentAt).not.toBeNull();
    });

    it('moves the files of a ready work when it crosses private ↔ shown, and publishes it once', async () => {
      const artist = await createArtist('Efsun Yılmaz');
      const api = setup(artist);
      const { artwork } = await createDraft(api, { ...draft, visibility: 'private' });
      await makeReady(artwork.id, 'private');

      await api.send('PATCH', `/artworks/${artwork.id}`, { title: 'Yeni ad' });
      expect(api.jobs.sent).toEqual([]);

      const res = await api.send('PATCH', `/artworks/${artwork.id}`, { visibility: 'profile' });
      const shown = (await res.json()) as OwnArtwork;
      expect(shown.publishedAt).not.toBeNull();
      expect(api.jobs.sent).toEqual([
        { name: 'artwork.move-assets', data: { artworkId: artwork.id } },
      ]);

      // Between two shown visibilities the files stay where they are.
      await api.send('PATCH', `/artworks/${artwork.id}`, {
        visibility: 'public',
        publicConsent: true,
      });
      expect(api.jobs.sent).toHaveLength(1);
    });

    it("answers someone else's artwork as not found", async () => {
      const artwork = await readyArtwork(await createArtist('Efsun Yılmaz'));
      const other = setup(await createArtist('Deniz Kaya'));
      const res = await other.send('PATCH', `/artworks/${artwork.id}`, { title: 'Benim' });
      expect(res.status).toBe(404);
    });
  });

  describe('DELETE /artworks/:id', () => {
    it('soft deletes and queues the file cleanup', async () => {
      const artist = await createArtist('Efsun Yılmaz');
      const api = setup(artist);
      const artwork = await readyArtwork(artist);

      const res = await api.send('DELETE', `/artworks/${artwork.id}`);
      expect(res.status).toBe(204);
      expect(api.jobs.sent).toEqual([
        { name: 'artwork.delete-assets', data: { artworkId: artwork.id } },
      ]);
      expect((await api.send('GET', `/me/artworks/${artwork.id}`)).status).toBe(404);
      expect((await setup(null).send('GET', `/artworks/${artwork.id}`)).status).toBe(404);
      expect((await api.send('DELETE', `/artworks/${artwork.id}`)).status).toBe(404);

      const [row] = await testDb.db.select().from(artworks).where(eq(artworks.id, artwork.id));
      expect(row?.deletedAt).not.toBeNull();
    });

    it("refuses someone else's artwork", async () => {
      const artwork = await readyArtwork(await createArtist('Efsun Yılmaz'));
      const res = await setup(await createArtist('Deniz Kaya')).send(
        'DELETE',
        `/artworks/${artwork.id}`,
      );
      expect(res.status).toBe(404);
    });
  });

  describe('PUT /me/artworks/order', () => {
    it('stores the position column in byte order (COLLATE "C")', async () => {
      const [column] = (
        await testDb.db.execute<{ collation_name: string }>(
          sql`select collation_name from information_schema.columns
              where table_name = 'artworks' and column_name = 'position'`,
        )
      ).rows;
      expect(column?.collation_name).toBe('C');
    });

    it('moves only the given works and keeps byte order', async () => {
      const artist = await createArtist('Efsun Yılmaz');
      const api = setup(artist);
      const a = (await createDraft(api)).artwork;
      const b = (await createDraft(api)).artwork;
      const c = (await createDraft(api)).artwork;

      // In front of "a0" sits "Zz": a language collation would put it after every "a".
      const front = positionBetween(null, a.position);
      expect(front.toLowerCase() > a.position.toLowerCase()).toBe(true);

      const res = await api.send('PUT', '/me/artworks/order', [
        { artworkId: c.id, position: front },
      ]);
      expect(res.status).toBe(204);

      const order = (await listOwnArtworks(testDb.db, artist.userId)).map((row) => row.id);
      expect(order).toEqual([c.id, a.id, b.id]);
    });

    it('refuses works that are not the actor’s, without moving anything', async () => {
      const artist = await createArtist('Efsun Yılmaz');
      const api = setup(artist);
      const mine = (await createDraft(api)).artwork;
      const theirs = (await createDraft(setup(await createArtist('Deniz Kaya')))).artwork;

      const res = await api.send('PUT', '/me/artworks/order', [
        { artworkId: mine.id, position: 'a5' },
        { artworkId: theirs.id, position: 'a6' },
      ]);
      expect(res.status).toBe(404);
      expect(((await res.json()) as ErrorBody).error.details).toEqual({ artworkIds: [theirs.id] });
      const [row] = await testDb.db.select().from(artworks).where(eq(artworks.id, mine.id));
      expect(row?.position).toBe(mine.position);
    });

    it.each([
      ['a malformed position', [{ artworkId: crypto.randomUUID(), position: 'a-1' }]],
      ['an empty list', []],
      [
        'the same artwork twice',
        [
          { artworkId: '0190f5a2-7c1e-7b3a-9d4e-aaaaaaaaaaaa', position: 'a1' },
          { artworkId: '0190f5a2-7c1e-7b3a-9d4e-aaaaaaaaaaaa', position: 'a2' },
        ],
      ],
    ])('refuses %s', async (_, items) => {
      const res = await setup(await createArtist('Efsun Yılmaz')).send(
        'PUT',
        '/me/artworks/order',
        items,
      );
      expect(res.status).toBe(400);
    });

    it('refuses two works at the same place', async () => {
      const api = setup(await createArtist('Efsun Yılmaz'));
      const a = (await createDraft(api)).artwork;
      const b = (await createDraft(api)).artwork;
      const res = await api.send('PUT', '/me/artworks/order', [
        { artworkId: a.id, position: 'a5' },
        { artworkId: b.id, position: 'a5' },
      ]);
      expect(res.status).toBe(400);
    });
  });

  describe('likes', () => {
    it('likes and unlikes; repeating either does not move the counter', async () => {
      const artwork = await readyArtwork(await createArtist('Efsun Yılmaz'));
      const fan = setup(await createArtist('Deniz Kaya'));
      const like = async (method: 'POST' | 'DELETE') => {
        const res = await fan.send(method, `/artworks/${artwork.id}/like`);
        expect(res.status).toBe(200);
        return (await res.json()) as ArtworkLike;
      };

      expect(await like('POST')).toEqual({ liked: true, likeCount: 1 });
      expect(await like('POST')).toEqual({ liked: true, likeCount: 1 });
      expect(await like('DELETE')).toEqual({ liked: false, likeCount: 0 });
      expect(await like('DELETE')).toEqual({ liked: false, likeCount: 0 });
    });

    it('counts likes from many people at once', async () => {
      const artwork = await readyArtwork(await createArtist('Efsun Yılmaz'));
      const fans = await Promise.all(
        ['Ada Er', 'Bora Su', 'Cem Ay', 'Deniz Ak', 'Ece Tan'].map((name) => createArtist(name)),
      );
      const statuses = await Promise.all(
        fans.map(
          async (fan) => (await setup(fan).send('POST', `/artworks/${artwork.id}/like`)).status,
        ),
      );
      expect(statuses).toEqual([200, 200, 200, 200, 200]);

      const [row] = await testDb.db.select().from(artworks).where(eq(artworks.id, artwork.id));
      expect(row?.likeCount).toBe(5);
    });

    it('does not let artists like their own work', async () => {
      const artist = await createArtist('Efsun Yılmaz');
      const artwork = await readyArtwork(artist);
      const res = await setup(artist).send('POST', `/artworks/${artwork.id}/like`);
      expect(res.status).toBe(403);
    });

    it('cannot reach works the user may not see', async () => {
      const artwork = await readyArtwork(await createArtist('Efsun Yılmaz'), {
        ...draft,
        visibility: 'private',
      });
      const res = await setup(await createArtist('Deniz Kaya')).send(
        'POST',
        `/artworks/${artwork.id}/like`,
      );
      expect(res.status).toBe(404);
    });
  });

  describe('GET /artworks/:id (visibility, ARCHITECTURE.md §5.4)', () => {
    it('shows a ready work to visitors with public URLs and nothing private', async () => {
      const artwork = await readyArtwork(await createArtist('Efsun Yılmaz'));

      const res = await setup(null).send('GET', `/artworks/${artwork.id}`);
      expect(res.status).toBe(200);
      const text = await res.text();
      const detail = JSON.parse(text) as ArtworkDetail;
      expect(detail).toMatchObject({
        id: artwork.id,
        title: 'Gece Manzarası',
        artist: {
          username: expect.stringMatching(/^efsunyilmaz[a-z]{6}$/) as string,
          firstName: 'Efsun',
          lastName: expect.stringMatching(/^Yılmaz[a-z]{6}$/) as string,
        },
        wallTint: '#EEE9E0',
        likeCount: 0,
        likedByMe: false,
        isOwner: false,
      });
      expect(detail.image.variants.map((variant) => variant.width)).toEqual([320, 320, 640, 640]);
      for (const variant of detail.image.variants) {
        expect(variant.url).toMatch(/^http:\/\/localhost:9000\/tuval-(test-)?public\/art\//);
      }
      for (const leak of ['ownerId', 'email', 'searchText', 'position', 'digitization']) {
        expect(text).not.toContain(leak);
      }
    });

    it('tells a signed-in fan that they liked it', async () => {
      const artwork = await readyArtwork(await createArtist('Efsun Yılmaz'));
      const fan = setup(await createArtist('Deniz Kaya'));
      await fan.send('POST', `/artworks/${artwork.id}/like`);
      const detail = (await (
        await fan.send('GET', `/artworks/${artwork.id}`)
      ).json()) as ArtworkDetail;
      expect(detail).toMatchObject({ likedByMe: true, likeCount: 1 });
    });

    it('hides a private work from everyone but its owner, who gets signed links', async () => {
      const artist = await createArtist('Efsun Yılmaz');
      const api = setup(artist);
      const { artwork } = await createDraft(api, { ...draft, visibility: 'private' });
      await makeReady(artwork.id, 'private');

      for (const viewer of [null, await createArtist('Deniz Kaya')]) {
        api.as(viewer);
        const res = await api.send('GET', `/artworks/${artwork.id}`);
        expect(res.status).toBe(404);
        expect(await code(res)).toBe('NOT_FOUND');
      }

      api.as(artist);
      const own = (await (
        await api.send('GET', `/artworks/${artwork.id}`)
      ).json()) as ArtworkDetail;
      expect(own.isOwner).toBe(true);
      expect(own.image.variants[0]?.url).toMatch(
        /^https:\/\/storage\.test\/private\/art\/.*expires=900$/,
      );
    });

    it('hides works that are not ready yet, even from their owner (they follow them in the panel)', async () => {
      const artist = await createArtist('Efsun Yılmaz');
      const api = setup(artist);
      const { artwork } = await createDraft(api);
      expect((await api.send('GET', `/artworks/${artwork.id}`)).status).toBe(404);

      const own = await api.send('GET', `/me/artworks/${artwork.id}`);
      expect(own.status).toBe(200);
      expect(((await own.json()) as OwnArtwork).status).toBe('uploading');
    });

    it.each([
      ['an unpublished portfolio', { published: false }],
      ['a suspended artist', { status: 'suspended' as const }],
    ])('hides the works of %s', async (_, options) => {
      const artist = await createArtist('Efsun Yılmaz', options);
      const { artwork } = await createDraft(setup(testActor({ ...artist, status: 'active' })));
      await makeReady(artwork.id);
      expect((await setup(null).send('GET', `/artworks/${artwork.id}`)).status).toBe(404);
    });

    it("keeps one user's own view of an artwork from others", async () => {
      const artwork = await readyArtwork(await createArtist('Efsun Yılmaz'));
      const res = await setup(await createArtist('Deniz Kaya')).send(
        'GET',
        `/me/artworks/${artwork.id}`,
      );
      expect(res.status).toBe(404);
    });
  });
});
