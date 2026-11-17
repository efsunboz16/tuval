import type { ErrorBody, MediaUploadTicket, OwnProfile } from '@tuval/shared';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { env } from '../../env';
import { user } from '../../db/schema';
import type { Actor } from '../../lib/session';
import { IMMUTABLE_CACHE } from '../../lib/storage';
import { buildTestApp, TEST_APP_URL, testActor } from '../../test/app';
import { useTestDb } from '../../test/db';
import { createMemoryStorage, type MemoryStorage } from '../../test/storage';
import { UPLOAD_URL_TTL_SECONDS } from './service';

/** A photo-like JPEG that carries EXIF, including a GPS position. */
function photoWithLocation(color = '#3a6ea5') {
  return sharp({ create: { width: 900, height: 600, channels: 3, background: color } })
    .jpeg()
    .withExif({
      IFD0: { Make: 'TestCam', Copyright: 'gizli-bilgi' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '41/1 0/1 0/1' },
    })
    .toBuffer();
}

describe('/api/v1/me/media', () => {
  const testDb = useTestDb();

  async function createActor(name = 'Efsun Yılmaz'): Promise<Actor> {
    const email = `${crypto.randomUUID()}@example.com`;
    const [row] = await testDb.db
      .insert(user)
      .values({ name, email, emailVerified: true })
      .returning();
    if (!row) throw new Error('user insert failed');
    return testActor({ userId: row.id, name, email });
  }

  function clientFor(actor: Actor, storage: MemoryStorage = createMemoryStorage()) {
    const app = buildTestApp({
      db: testDb.db,
      storage,
      getSession: () => Promise.resolve(actor),
    });
    const post = (path: string, body: unknown) =>
      app.request(`/api/v1/me/media${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        body: JSON.stringify(body),
      });

    /** upload-url → (simulated) browser PUT → complete. */
    async function uploadAvatar(body: Uint8Array, mime = 'image/jpeg') {
      const ticketRes = await post('/upload-url', {
        purpose: 'avatar',
        mime,
        bytes: body.byteLength,
      });
      expect(ticketRes.status).toBe(200);
      const ticket = (await ticketRes.json()) as MediaUploadTicket;
      storage.upload('private', ticket.key, body, mime);
      return { ticket, res: await post('/complete', { purpose: 'avatar', key: ticket.key }) };
    }

    return { post, uploadAvatar, storage };
  }

  describe('POST /upload-url', () => {
    it('hands out a short-lived PUT into the uploader’s own private prefix', async () => {
      const actor = await createActor();
      const now = Date.now();

      const res = await clientFor(actor).post('/upload-url', {
        purpose: 'avatar',
        mime: 'image/png',
        bytes: 2048,
      });
      expect(res.status).toBe(200);
      const ticket = (await res.json()) as MediaUploadTicket;

      expect(ticket.key).toMatch(new RegExp(`^uploads/${actor.userId}/avatar/[0-9a-f-]{36}$`));
      expect(ticket).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'image/png' } });
      expect(ticket.url).toContain('/private/');
      expect(ticket.url).toContain('length=2048');
      const ttl = Date.parse(ticket.expiresAt) - now;
      expect(ttl).toBeGreaterThan((UPLOAD_URL_TTL_SECONDS - 5) * 1000);
      expect(ttl).toBeLessThanOrEqual((UPLOAD_URL_TTL_SECONDS + 5) * 1000);
    });

    it.each([
      ['an unsupported type', { purpose: 'avatar', mime: 'image/gif', bytes: 100 }],
      ['SVG', { purpose: 'avatar', mime: 'image/svg+xml', bytes: 100 }],
      ['a file over 10 MB', { purpose: 'avatar', mime: 'image/jpeg', bytes: 10 * 1024 * 1024 + 1 }],
      ['an unknown purpose', { purpose: 'artwork', mime: 'image/jpeg', bytes: 100 }],
    ])('rejects %s', async (_label, body) => {
      const res = await clientFor(await createActor()).post('/upload-url', body);
      expect(res.status).toBe(400);
    });
  });

  describe('POST /complete', () => {
    it('stores a 512 px WebP without any metadata and sets it as the avatar', async () => {
      const actor = await createActor();
      const client = clientFor(actor);
      const photo = await photoWithLocation();
      const input = await sharp(photo).metadata();
      expect(input.exif).toBeDefined();
      expect(photo.includes('gizli-bilgi')).toBe(true);

      const { ticket, res } = await client.uploadAvatar(photo);
      expect(res.status).toBe(200);
      const profile = (await res.json()) as OwnProfile;

      const prefix = `${env.PUBLIC_ASSET_BASE_URL}/avatars/${actor.userId}/`;
      expect(profile.avatarUrl).toMatch(new RegExp(`^${prefix}[0-9a-f]{8}\\.webp$`));

      const key = profile.avatarUrl!.slice(env.PUBLIC_ASSET_BASE_URL.length + 1);
      const stored = client.storage.objects.get(`public/${key}`);
      expect(stored).toMatchObject({ contentType: 'image/webp', cacheControl: IMMUTABLE_CACHE });

      const meta = await sharp(stored!.body).metadata();
      expect(meta).toMatchObject({ format: 'webp', width: 512, height: 512 });
      expect(meta.exif).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(Buffer.from(stored!.body).includes('gizli-bilgi')).toBe(false);

      // The raw upload is gone; only the processed image is kept.
      expect(client.storage.keys('private')).not.toContain(ticket.key);
    });

    it('replaces the previous avatar and deletes its file', async () => {
      const client = clientFor(await createActor());

      const first = (await (await client.uploadAvatar(await photoWithLocation())).res.json()) as {
        avatarUrl: string;
      };
      const second = (await (
        await client.uploadAvatar(await photoWithLocation('#a5503a'))
      ).res.json()) as { avatarUrl: string };

      expect(second.avatarUrl).not.toBe(first.avatarUrl);
      expect(client.storage.keys('public')).toEqual([
        second.avatarUrl.slice(env.PUBLIC_ASSET_BASE_URL.length + 1),
      ]);
    });

    it('refuses someone else’s upload and leaves it untouched', async () => {
      const owner = await createActor('Deniz Kaya');
      const storage = createMemoryStorage();
      const ticket = (await (
        await clientFor(owner, storage).post('/upload-url', {
          purpose: 'avatar',
          mime: 'image/jpeg',
          bytes: 10,
        })
      ).json()) as MediaUploadTicket;
      storage.upload('private', ticket.key, new Uint8Array(10), 'image/jpeg');

      const res = await clientFor(await createActor(), storage).post('/complete', {
        purpose: 'avatar',
        key: ticket.key,
      });
      expect(res.status).toBe(403);
      expect(storage.keys('private')).toContain(ticket.key);
    });

    it('answers UPLOAD_NOT_FOUND when nothing was uploaded', async () => {
      const actor = await createActor();
      const res = await clientFor(actor).post('/complete', {
        purpose: 'avatar',
        key: `uploads/${actor.userId}/avatar/${crypto.randomUUID()}`,
      });
      expect(res.status).toBe(404);
      expect(((await res.json()) as ErrorBody).error.code).toBe('UPLOAD_NOT_FOUND');
    });

    it('rejects a file that is not an image, deletes it and keeps the profile unchanged', async () => {
      const client = clientFor(await createActor());

      const { ticket, res } = await client.uploadAvatar(
        new TextEncoder().encode('<svg onload="alert(1)"></svg>'),
        'image/png',
      );
      expect(res.status).toBe(422);
      expect(((await res.json()) as ErrorBody).error.code).toBe('UPLOAD_INVALID');
      expect(client.storage.keys('private')).not.toContain(ticket.key);
      expect(client.storage.keys('public')).toEqual([]);
    });

    it('rejects a stored object whose type is not on the list', async () => {
      const actor = await createActor();
      const client = clientFor(actor);
      const key = `uploads/${actor.userId}/avatar/${crypto.randomUUID()}`;
      client.storage.upload('private', key, await photoWithLocation(), 'text/html');

      const res = await client.post('/complete', { purpose: 'avatar', key });
      expect(res.status).toBe(422);
    });

    it('rejects keys outside the upload prefix or for another purpose', async () => {
      const actor = await createActor();
      const client = clientFor(actor);

      for (const key of [
        `avatars/${actor.userId}/abcdef12.webp`,
        `uploads/${actor.userId}/cover/${crypto.randomUUID()}`,
        `uploads/${actor.userId}/avatar/../../secret`,
      ]) {
        expect((await client.post('/complete', { purpose: 'avatar', key })).status).toBe(400);
      }
    });
  });
});
