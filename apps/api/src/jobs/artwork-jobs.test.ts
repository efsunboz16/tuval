import { createHash } from 'node:crypto';

import type { ArtworkDetail, ArtworkDraftTicket, OwnArtwork } from '@tuval/shared';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';

import { artworkAssets, artworks, liveEvents, user } from '../db/schema';
import type { Actor } from '../lib/session';
import { originalPrefix, uploadKey } from '../lib/storage-keys';
import { buildTestApp, TEST_APP_URL, testActor, testLogger } from '../test/app';
import { createTestClub, randomWord } from '../test/clubs';
import { useTestDb } from '../test/db';
import { metadataOf, testJpeg } from '../test/images';
import { createMemoryJobQueue, type MemoryJobQueue } from '../test/jobs';
import { createMemoryStorage, type MemoryStorage } from '../test/storage';
import { ensureProfile } from '../modules/profiles/service';
import { deleteArtworkAssets, moveArtworkAssets } from './artwork-assets';
import { processArtwork } from './artwork-process';
import { cleanupOrphanUploads, ORPHAN_UPLOAD_AGE_MS } from './cleanup';
import { createMemoryRevalidator } from '../lib/revalidate';
import { ONLY_ATTEMPT, type Attempt, type JobDeps } from './context';
import { attemptOf } from './worker';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const FIRST_TRY: Attempt = { number: 1, last: false };

describe('artwork jobs', () => {
  const testDb = useTestDb();

  /** 12 MP (4000 × 3000) with EXIF and GPS: the acceptance input of ROADMAP 4.3. */
  let photo: Buffer;
  beforeAll(async () => {
    photo = await testJpeg(4000, 3000);
  });

  /**
   * Every test file runs in one long transaction, so two files inserting the same
   * username would wait on each other: each artist here gets a name of its own.
   */
  async function createArtist(): Promise<Actor> {
    const surname = Array.from({ length: 8 }, () =>
      String.fromCharCode(97 + Math.floor(Math.random() * 26)),
    ).join('');
    const name = `Ressam ${surname}`;
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db
      .insert(user)
      .values({ name, email, status: 'active' })
      .returning();
    if (!row) throw new Error('user insert failed');
    await ensureProfile(testDb.db, { userId: row.id, name, consents });
    return testActor({ userId: row.id, name, email });
  }

  interface World {
    artist: Actor;
    storage: MemoryStorage;
    jobs: MemoryJobQueue;
    revalidator: ReturnType<typeof createMemoryRevalidator>;
    deps: JobDeps;
    send: (method: string, path: string, body?: unknown) => Promise<Response>;
  }

  async function world(): Promise<World> {
    const artist = await createArtist();
    const storage = createMemoryStorage();
    const jobs = createMemoryJobQueue();
    const revalidator = createMemoryRevalidator();
    let actor: Actor | null = artist;
    const app = buildTestApp({
      db: testDb.db,
      storage,
      jobs,
      getSession: () => Promise.resolve(actor),
    });
    return {
      artist,
      storage,
      jobs,
      revalidator,
      deps: { db: testDb.db, storage, jobs, logger: testLogger, revalidator },
      async send(method, path, body) {
        // Reading a work as a visitor: no session.
        actor = method === 'VISIT' ? null : artist;
        const res = await app.request(`/api/v1${path}`, {
          method: method === 'VISIT' ? 'GET' : method,
          headers: {
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            origin: TEST_APP_URL,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        actor = artist;
        return res;
      },
    };
  }

  /** Draft → the phone's PUT → complete, as the real flow does. Leaves it `processing`. */
  async function upload(w: World, image: Buffer = photo, visibility = 'profile') {
    const meta = await sharp(image).metadata();
    const res = await w.send('POST', '/artworks/drafts', {
      title: 'Kıyıda Sabah',
      medium: 'yagli_boya',
      visibility,
      file: {
        mime: 'image/jpeg',
        bytes: image.byteLength,
        width: meta.width,
        height: meta.height,
        sha256: createHash('sha256').update(image).digest('hex'),
      },
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const { artwork } = (await res.json()) as ArtworkDraftTicket;
    const key = uploadKey(w.artist.userId, 'artwork', artwork.id);
    w.storage.upload('private', key, image, 'image/jpeg');
    expect((await w.send('POST', `/artworks/${artwork.id}/complete`)).status).toBe(200);
    expect(w.jobs.sent.at(-1)).toEqual({
      name: 'artwork.process',
      data: { artworkId: artwork.id },
    });
    return { id: artwork.id, key };
  }

  const rowOf = async (id: string) => {
    const [row] = await testDb.db.select().from(artworks).where(eq(artworks.id, id));
    return row;
  };
  const assetsOf = (id: string) =>
    testDb.db.select().from(artworkAssets).where(eq(artworkAssets.artworkId, id));

  describe('artwork.process', () => {
    it(
      'turns a 12 MP JPEG into public variants without EXIF, and the work into ready',
      { timeout: 60_000 },
      async () => {
        const w = await world();
        const { id, key } = await upload(w);

        await processArtwork(w.deps, { artworkId: id }, FIRST_TRY);

        const row = await rowOf(id);
        expect(row).toMatchObject({ status: 'ready', aspectRatio: 1.3333 });
        expect(row?.thumbhash).toMatch(/^[A-Za-z0-9+/]+=*$/);
        expect(row?.dominantColor).toMatch(/^#[0-9a-f]{6}$/);
        expect(row?.wallTint).toMatch(/^#[0-9a-f]{6}$/);
        expect(row?.palette.length).toBeGreaterThanOrEqual(2);
        expect(row?.publishedAt).toBeInstanceOf(Date);
        expect(row?.digitization).toMatchObject({ pipeline: { version: 1 } });

        const assets = await assetsOf(id);
        const variants = assets.filter((asset) => asset.kind === 'variant');
        expect(variants.map((a) => `${a.variant}.${a.format}`).sort()).toEqual(
          [
            'og.jpeg',
            ...['w320', 'w640', 'w1280', 'w2048'].flatMap((v) => [`${v}.avif`, `${v}.webp`]),
          ].sort(),
        );
        expect(w.storage.keys('public').sort()).toEqual(variants.map((a) => a.storageKey).sort());

        for (const asset of variants) {
          expect(asset.bucket).toBe('public');
          const stored = w.storage.objects.get(`public/${asset.storageKey}`);
          expect(stored?.cacheControl).toBe('public, max-age=31536000, immutable');
          // The acceptance check: nothing of the camera's metadata survives.
          expect(await metadataOf(stored?.body as Uint8Array), asset.storageKey).toEqual({
            exif: undefined,
            icc: undefined,
            xmp: undefined,
            orientation: undefined,
          });
        }
        expect(variants.find((a) => a.variant === 'w2048')).toMatchObject({
          width: 2048,
          height: 1536,
        });

        // The original stays private (CLAUDE.md), cleaned; the single-use upload is gone.
        const original = assets.find((asset) => asset.kind === 'original');
        expect(original).toMatchObject({ bucket: 'private', width: 4000, height: 3000 });
        expect(original?.storageKey.startsWith(originalPrefix(w.artist.userId, id))).toBe(true);
        const kept = w.storage.objects.get(`private/${original?.storageKey}`);
        expect((await metadataOf(kept?.body as Uint8Array)).exif).toBeUndefined();
        expect(w.storage.objects.has(`private/${key}`)).toBe(false);

        // Pages now get the image: the owner and, the work being shown, visitors.
        const own = (await (await w.send('GET', `/me/artworks/${id}`)).json()) as OwnArtwork;
        expect(own.status).toBe('ready');
        expect(own.image?.variants).toHaveLength(8);
        const visit = await w.send('VISIT', `/artworks/${id}`);
        expect(visit.status).toBe(200);
        const detail = (await visit.json()) as ArtworkDetail;
        expect(detail.wallTint).toBe(row?.wallTint);
        expect(detail.image.variants.every((v) => v.url.includes(`/art/${id}/`))).toBe(true);
      },
    );

    it('keeps a private work in the private bucket, unpublished', async () => {
      const w = await world();
      const small = await testJpeg(900, 600);
      const { id } = await upload(w, small, 'private');

      await processArtwork(w.deps, { artworkId: id }, FIRST_TRY);

      expect(await rowOf(id)).toMatchObject({ status: 'ready', publishedAt: null });
      expect(w.storage.keys('public')).toEqual([]);
      const variants = (await assetsOf(id)).filter((a) => a.kind === 'variant');
      expect(variants.every((a) => a.bucket === 'private')).toBe(true);
      // w320, w640 and w1280 capped at 900 px, each twice, plus og.
      expect(variants).toHaveLength(7);
      // The web is told the owner's pages changed; no public list shows a private work.
      expect(w.revalidator.events).toEqual([
        expect.objectContaining({ type: 'artwork', artworkId: id, inGallery: false }),
      ]);
    });

    it('does nothing the second time, and nothing for a deleted work', async () => {
      const w = await world();
      const { id } = await upload(w, await testJpeg(700, 500));
      await processArtwork(w.deps, { artworkId: id }, FIRST_TRY);
      const assets = await assetsOf(id);

      await processArtwork(w.deps, { artworkId: id }, FIRST_TRY);
      expect(await assetsOf(id)).toHaveLength(assets.length);

      const gone = await upload(w, await testJpeg(500, 700));
      await testDb.db
        .update(artworks)
        .set({ deletedAt: new Date() })
        .where(eq(artworks.id, gone.id));
      await processArtwork(w.deps, { artworkId: gone.id }, FIRST_TRY);
      expect(await assetsOf(gone.id)).toEqual([]);
    });

    it("waits for a live event's evening to end before making its variants", async () => {
      const w = await world();
      const { id } = await upload(w, await testJpeg(700, 500), 'private');
      const club = await createTestClub(testDb.db, w.artist);
      const [event] = await testDb.db
        .insert(liveEvents)
        .values({
          clubId: club.id,
          type: 'live_drawing',
          title: 'Akşam çizimi',
          slug: `aksam-cizimi-${randomWord()}`,
          status: 'voting',
          scheduledAt: new Date(),
          settings: {
            type: 'live_drawing',
            drawMinutes: 45,
            submitGraceSeconds: 120,
            slideSeconds: 30,
            anonymousVoting: true,
          },
        })
        .returning();
      if (!event) throw new Error('live event insert failed');
      await testDb.db.update(artworks).set({ liveEventId: event.id }).where(eq(artworks.id, id));
      const before = Date.now();

      await processArtwork(w.deps, { artworkId: id }, FIRST_TRY);
      expect(await rowOf(id)).toMatchObject({ status: 'processing' });
      expect(await assetsOf(id)).toEqual([]);
      const again = w.jobs.sent.at(-1);
      expect(again).toMatchObject({ name: 'artwork.process', data: { artworkId: id } });
      expect(again?.options?.startAfter?.getTime()).toBeGreaterThanOrEqual(before + 60_000);

      await testDb.db
        .update(liveEvents)
        .set({ status: 'finished' })
        .where(eq(liveEvents.id, event.id));
      await processArtwork(w.deps, { artworkId: id }, FIRST_TRY);
      expect(await rowOf(id)).toMatchObject({ status: 'ready' });
    });

    it('queues a move when the visibility changed while it was processing', async () => {
      const w = await world();
      const { id } = await upload(w, await testJpeg(700, 500));
      // The owner hides the work before the worker gets to it: nothing to move yet.
      expect((await w.send('PATCH', `/artworks/${id}`, { visibility: 'private' })).status).toBe(
        200,
      );
      expect(w.jobs.sent.at(-1)?.name).toBe('artwork.process');

      // The worker read the visibility before the change: simulate by processing as shown,
      // then switching the row back to private before the database write.
      await testDb.db.update(artworks).set({ visibility: 'profile' }).where(eq(artworks.id, id));
      const deps: JobDeps = {
        ...w.deps,
        storage: {
          ...w.storage,
          async put(input) {
            await w.storage.put(input);
            await testDb.db
              .update(artworks)
              .set({ visibility: 'private' })
              .where(eq(artworks.id, id));
          },
        },
      };
      await processArtwork(deps, { artworkId: id }, FIRST_TRY);

      expect(await rowOf(id)).toMatchObject({ status: 'ready', visibility: 'private' });
      expect(w.jobs.sent.at(-1)).toEqual({ name: 'artwork.move-assets', data: { artworkId: id } });
    });

    it('fails an unreadable file at once, without retrying', async () => {
      const w = await world();
      const { id } = await upload(w, await testJpeg(700, 500));
      w.storage.upload(
        'private',
        uploadKey(w.artist.userId, 'artwork', id),
        Buffer.from('junk'),
        'image/jpeg',
      );

      await expect(processArtwork(w.deps, { artworkId: id }, FIRST_TRY)).resolves.toBeUndefined();
      expect((await rowOf(id))?.status).toBe('failed');
      expect(await assetsOf(id)).toEqual([]);
    });

    it('retries other errors, and fails the work only after the last attempt', async () => {
      const w = await world();
      const { id, key } = await upload(w, await testJpeg(700, 500));
      w.storage.objects.delete(`private/${key}`);

      await expect(processArtwork(w.deps, { artworkId: id }, attemptOf(0))).rejects.toThrow(
        /upload missing/,
      );
      expect((await rowOf(id))?.status).toBe('processing');
      await expect(processArtwork(w.deps, { artworkId: id }, attemptOf(1))).rejects.toThrow();
      expect((await rowOf(id))?.status).toBe('processing');
      await expect(processArtwork(w.deps, { artworkId: id }, attemptOf(2))).rejects.toThrow();
      expect((await rowOf(id))?.status).toBe('failed');
    });
  });

  describe('artwork.move-assets', () => {
    it('moves the variants to the bucket the visibility asks for, and back', async () => {
      const w = await world();
      const { id } = await upload(w, await testJpeg(700, 500));
      await processArtwork(w.deps, { artworkId: id }, ONLY_ATTEMPT);
      const publicKeys = w.storage.keys('public').sort();
      expect(publicKeys.length).toBeGreaterThan(0);

      expect((await w.send('PATCH', `/artworks/${id}`, { visibility: 'private' })).status).toBe(
        200,
      );
      expect(w.jobs.sent.at(-1)).toEqual({ name: 'artwork.move-assets', data: { artworkId: id } });
      await moveArtworkAssets(w.deps, { artworkId: id }, ONLY_ATTEMPT);

      expect(w.storage.keys('public')).toEqual([]);
      expect(w.storage.keys('private')).toEqual(expect.arrayContaining(publicKeys));
      const variants = (await assetsOf(id)).filter((a) => a.kind === 'variant');
      expect(variants.every((a) => a.bucket === 'private')).toBe(true);
      // The owner sees it through short-lived signed links.
      const own = (await (await w.send('GET', `/me/artworks/${id}`)).json()) as OwnArtwork;
      expect(own.image?.variants[0]?.url).toMatch(
        /^https:\/\/storage\.test\/private\/.+expires=900/,
      );
      expect((await w.send('VISIT', `/artworks/${id}`)).status).toBe(404);

      // Running it again changes nothing; showing the work again moves them back.
      await moveArtworkAssets(w.deps, { artworkId: id }, ONLY_ATTEMPT);
      expect(w.storage.keys('public')).toEqual([]);
      await w.send('PATCH', `/artworks/${id}`, { visibility: 'profile' });
      await moveArtworkAssets(w.deps, { artworkId: id }, ONLY_ATTEMPT);
      expect(w.storage.keys('public').sort()).toEqual(publicKeys);
      expect(w.storage.objects.get(`public/${publicKeys[0]}`)?.cacheControl).toContain('immutable');
    });
  });

  describe('artwork.delete-assets', () => {
    it("removes a deleted work's files from both buckets, and its asset rows", async () => {
      const w = await world();
      const { id } = await upload(w, await testJpeg(700, 500));
      await processArtwork(w.deps, { artworkId: id }, ONLY_ATTEMPT);
      // Something a crashed run wrote without recording it.
      await w.storage.put({
        bucket: 'public',
        key: `art/${id}/w320-deadbeef.webp`,
        body: Buffer.from('x'),
        contentType: 'image/webp',
      });

      // Not deleted yet: the job refuses to touch anything.
      await deleteArtworkAssets(w.deps, { artworkId: id }, ONLY_ATTEMPT);
      expect(w.storage.keys('public').length).toBeGreaterThan(0);

      expect((await w.send('DELETE', `/artworks/${id}`)).status).toBe(204);
      expect(w.jobs.sent.at(-1)).toEqual({
        name: 'artwork.delete-assets',
        data: { artworkId: id },
      });
      await deleteArtworkAssets(w.deps, { artworkId: id }, ONLY_ATTEMPT);

      expect(w.storage.keys('public')).toEqual([]);
      expect(w.storage.keys('private')).toEqual([]);
      expect(await assetsOf(id)).toEqual([]);
    });
  });

  describe('cleanup.orphan-uploads', () => {
    it('deletes day-old uploads and fails day-old drafts, but keeps work still in the queue', async () => {
      const w = await world();
      const now = new Date();
      const old = new Date(now.getTime() - ORPHAN_UPLOAD_AGE_MS - 60_000);

      // A draft that never got its file, created over a day ago.
      const stale = await w.send('POST', '/artworks/drafts', {
        title: 'Yarım',
        medium: 'karakalem',
        file: { mime: 'image/jpeg', bytes: 10, width: 10, height: 10, sha256: 'a'.repeat(64) },
      });
      const staleId = ((await stale.json()) as ArtworkDraftTicket).artwork.id;
      await testDb.db.update(artworks).set({ createdAt: old }).where(eq(artworks.id, staleId));
      // A fresh draft stays as it is.
      const fresh = await w.send('POST', '/artworks/drafts', {
        title: 'Yeni',
        medium: 'karakalem',
        file: { mime: 'image/jpeg', bytes: 10, width: 10, height: 10, sha256: 'a'.repeat(64) },
      });
      const freshId = ((await fresh.json()) as ArtworkDraftTicket).artwork.id;

      // A processing work whose upload is old (the worker was down): it must survive.
      const queued = await upload(w, await testJpeg(300, 200));
      w.storage.upload('private', queued.key, photo, 'image/jpeg', old);

      const abandoned = uploadKey(w.artist.userId, 'avatar', crypto.randomUUID());
      const recent = uploadKey(w.artist.userId, 'cover', crypto.randomUUID());
      w.storage.upload('private', abandoned, Buffer.from('x'), 'image/png', old);
      w.storage.upload('private', recent, Buffer.from('x'), 'image/png', now);
      w.storage.upload('private', 'uploads/garbage', Buffer.from('x'), 'image/png', old);
      // Not an upload: never touched.
      w.storage.upload(
        'private',
        `originals/${w.artist.userId}/x.jpg`,
        Buffer.from('x'),
        'image/jpeg',
        old,
      );

      await cleanupOrphanUploads({ ...w.deps, now: () => now }, {}, ONLY_ATTEMPT);

      expect(w.storage.keys('private').sort()).toEqual(
        [queued.key, recent, `originals/${w.artist.userId}/x.jpg`].sort(),
      );
      expect((await rowOf(staleId))?.status).toBe('failed');
      expect((await rowOf(freshId))?.status).toBe('uploading');
      expect((await rowOf(queued.id))?.status).toBe('processing');
    });
  });
});
