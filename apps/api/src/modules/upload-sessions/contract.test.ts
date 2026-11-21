import { createHash } from 'node:crypto';

import {
  artworkDraftTicketSchema,
  claimedUploadSessionSchema,
  errorBodySchema,
  newUploadSessionSchema,
  ownArtworkSchema,
  profileArtworksPageSchema,
  uploadSessionSchema,
  type ArtworkDraftTicket,
  type ErrorCode,
} from '@tuval/shared';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';

import type { BucketKind } from '../../lib/storage';
import type { Actor } from '../../lib/session';
import { processArtwork } from '../../jobs/artwork-process';
import { ONLY_ATTEMPT } from '../../jobs/context';
import { createMemoryRevalidator } from '../../lib/revalidate';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import { testJpeg } from '../../test/images';
import { createMemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage } from '../../test/storage';

/**
 * The QR bridge's contract (ROADMAP 7.5, ARCHITECTURE.md §8.2), before there is an app:
 * the test is the web on one side and the phone on the other, and goes through every call
 * the app will make, in order. Each answer is read with the schema from @tuval/shared that
 * the web and the app read it with, and must hold nothing that schema leaves out.
 */
describe('the QR upload contract', () => {
  const testDb = useTestDb();
  const storage = createMemoryStorage();
  const jobs = createMemoryJobQueue();
  const revalidator = createMemoryRevalidator();

  let photos: Buffer[];
  beforeAll(async () => {
    photos = await Promise.all([testJpeg(1600, 1200), testJpeg(1200, 1600)]);
  });

  /** One device: a browser or a phone, signed in as `actor` (or not at all). */
  function device(actor: Actor | null, userAgent: string) {
    const app = buildTestApp({
      db: testDb.db,
      storage,
      jobs,
      revalidator,
      getSession: () => Promise.resolve(actor),
    });
    return async (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: {
          origin: TEST_APP_URL,
          'user-agent': userAgent,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
  }
  const browser = (actor: Actor | null) => device(actor, 'Mozilla/5.0 (Windows NT 10.0) Test');
  const phone = (actor: Actor | null) => device(actor, 'Tuval/1.0 (Android 15) Test');

  /** Reads an answer with the shared schema; anything the schema does not know fails. */
  async function read<S extends z.ZodType>(res: Response, status: number, schema: S) {
    const text = await res.text();
    expect(res.status, text).toBe(status);
    const body: unknown = JSON.parse(text);
    const parsed = schema.parse(body);
    expect(parsed).toEqual(body);
    return parsed;
  }

  async function refused(res: Response, status: number, code: ErrorCode) {
    const { error } = await read(res, status, errorBodySchema);
    expect(error.code).toBe(code);
  }

  /**
   * The phone's PUT to the presigned address. The memory store signs the type and length
   * into the URL, as S3 does: the phone must send what it declared.
   */
  function put(ticket: ArtworkDraftTicket, body: Buffer) {
    const url = new URL(ticket.upload.url);
    const [bucket, ...key] = url.pathname.slice(1).split('/');
    expect(ticket.upload.method).toBe('PUT');
    expect(key.join('/')).toBe(ticket.upload.key);
    // Sent as given, whatever the letter case.
    const sent = new Headers(ticket.upload.headers);
    expect(sent.get('content-type')).toBe(url.searchParams.get('type'));
    expect(String(body.byteLength)).toBe(url.searchParams.get('length'));
    storage.upload(bucket as BucketKind, ticket.upload.key, body, sent.get('content-type') ?? '');
  }

  async function fileOf(image: Buffer) {
    const { width, height } = await sharp(image).metadata();
    return {
      mime: 'image/jpeg' as const,
      bytes: image.byteLength,
      width,
      height,
      sha256: createHash('sha256').update(image).digest('hex'),
    };
  }

  it(
    'web opens, the phone claims and uploads two works, the web sees them ready, the portfolio hangs them',
    { timeout: 60_000 },
    async () => {
      const artist = await createPerson(testDb.db);
      const someoneElse = await createPerson(testDb.db);
      const web = browser(artist);

      // The web opens a session; the token is only in the QR address.
      const opened = await read(await web('POST', '/upload-sessions'), 201, newUploadSessionSchema);
      const token = new URL(opened.qrUrl).pathname.split('/').at(-1) ?? '';
      expect(new URL(opened.qrUrl).pathname).toBe(`/m/yukle/${token}`);
      const waiting = await read(
        await web('GET', `/upload-sessions/${opened.id}`),
        200,
        uploadSessionSchema,
      );
      expect(waiting).toMatchObject({ status: 'pending', claimedAt: null, artworks: [] });

      // The code grants nothing on its own: a phone with no session is asked to sign in,
      // one signed in to another account is told the code is not theirs.
      await refused(
        await phone(null)('POST', '/upload-sessions/claim', { token }),
        401,
        'UNAUTHENTICATED',
      );
      await refused(
        await phone(someoneElse)('POST', '/upload-sessions/claim', { token }),
        403,
        'UPLOAD_SESSION_ACCOUNT_MISMATCH',
      );

      // Same account: the claim goes through, once.
      const app = phone(artist);
      const claimed = await read(
        await app('POST', '/upload-sessions/claim', { token }),
        200,
        claimedUploadSessionSchema,
      );
      expect(claimed.id).toBe(opened.id);
      await refused(
        await app('POST', '/upload-sessions/claim', { token }),
        409,
        'UPLOAD_SESSION_CLAIMED',
      );
      const connected = await read(
        await web('GET', `/upload-sessions/${opened.id}`),
        200,
        uploadSessionSchema,
      );
      expect(connected.status).toBe('claimed');
      expect(connected.claimedAt).not.toBeNull();

      // Two works: draft, PUT, complete; each completion queues its processing.
      const titles = ['Kıyıda Sabah', 'Gece Pazarı'];
      const tickets: ArtworkDraftTicket[] = [];
      for (const [index, image] of photos.entries()) {
        const ticket = await read(
          await app('POST', '/artworks/drafts', {
            title: titles[index],
            medium: 'suluboya',
            file: await fileOf(image),
            uploadSessionId: opened.id,
          }),
          201,
          artworkDraftTicketSchema,
        );
        expect(ticket.artwork.status).toBe('uploading');
        put(ticket, image);
        const processing = await read(
          await app('POST', `/artworks/${ticket.artwork.id}/complete`),
          200,
          ownArtworkSchema,
        );
        expect(processing.status).toBe('processing');
        expect(jobs.sent.at(-1)).toEqual({
          name: 'artwork.process',
          data: { artworkId: ticket.artwork.id },
        });
        tickets.push(ticket);
      }

      const busy = await read(
        await web('GET', `/upload-sessions/${opened.id}`),
        200,
        uploadSessionSchema,
      );
      expect(busy.artworks.map((work) => [work.title, work.status])).toEqual([
        [titles[0], 'processing'],
        [titles[1], 'processing'],
      ]);
      // Not on the wall until ready.
      const visitor = browser(null);
      const before = await read(
        await visitor('GET', `/profiles/${artist.username}/artworks`),
        200,
        profileArtworksPageSchema,
      );
      expect(before.items).toEqual([]);

      // The worker processes them.
      const deps = { db: testDb.db, storage, jobs, logger: testLogger, revalidator };
      for (const ticket of tickets) {
        await processArtwork(deps, { artworkId: ticket.artwork.id }, ONLY_ATTEMPT);
      }
      const ready = await read(
        await web('GET', `/upload-sessions/${opened.id}`),
        200,
        uploadSessionSchema,
      );
      expect(ready.artworks.map((work) => [work.title, work.status])).toEqual([
        [titles[0], 'ready'],
        [titles[1], 'ready'],
      ]);

      // The phone closes the session with what it uploaded.
      const ids = tickets.map((ticket) => ticket.artwork.id);
      const closed = await read(
        await app('POST', `/upload-sessions/${opened.id}/complete`, { artworkIds: ids }),
        200,
        uploadSessionSchema,
      );
      expect(closed.status).toBe('completed');
      expect(closed.completedAt).not.toBeNull();
      await refused(
        await app('POST', '/artworks/drafts', {
          title: 'Geç Kalan',
          medium: 'suluboya',
          file: await fileOf(photos[0] ?? Buffer.alloc(0)),
          uploadSessionId: opened.id,
        }),
        409,
        'CONFLICT',
      );

      // A visitor sees both on the portfolio, with their images.
      const wall = await read(
        await visitor('GET', `/profiles/${artist.username}/artworks`),
        200,
        profileArtworksPageSchema,
      );
      expect(wall.items.map((work) => work.id).sort()).toEqual([...ids].sort());
      expect(wall.items.map((work) => work.title).sort()).toEqual([...titles].sort());
      for (const work of wall.items) {
        expect(work.artist.username).toBe(artist.username);
        expect(work.image.variants.length).toBeGreaterThan(0);
      }
    },
  );
});
