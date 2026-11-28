import { createHash } from 'node:crypto';

import type { ArtworkDraftTicket, DigitizationState, OwnArtwork } from '@tuval/shared';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';

import { artworkAssets, artworks, user } from '../../db/schema';
import { deleteArtworkAssets } from '../../jobs/artwork-assets';
import { processArtwork } from '../../jobs/artwork-process';
import { cleanupOrphanUploads, ORPHAN_UPLOAD_AGE_MS } from '../../jobs/cleanup';
import { ONLY_ATTEMPT, type JobDeps } from '../../jobs/context';
import { runDigitization, sizeHint, surfaceHint } from '../../jobs/digitize-run';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { digitizedKey, rawFrameKey, uploadKey } from '../../lib/storage-keys';
import { buildTestApp, TEST_APP_URL, testActor, testLogger } from '../../test/app';
import { useTestDb } from '../../test/db';
import { createFakeDigitizer, type FakeDigitizer } from '../../test/digitizer';
import { testJpeg } from '../../test/images';
import { createMemoryJobQueue, type MemoryJobQueue } from '../../test/jobs';
import { createMemoryStorage, type MemoryStorage } from '../../test/storage';
import { ensureProfile } from '../profiles/service';

const consents = { acceptTerms: true as const, acceptPrivacy: true as const, isMinor: false };
const FIRST_TRY = { number: 1, last: false };
/** The camera's live detection (ROADMAP 9.6a), a little off as a preview frame is. */
const SUGGESTED = [
  [104, 84],
  [696, 86],
  [693, 556],
  [106, 553],
];
const CORNERS = [
  [100, 80],
  [700, 90],
  [690, 560],
  [110, 550],
];

describe('server digitization (ROADMAP 9.4)', () => {
  const testDb = useTestDb();

  let photo: Buffer;
  let result: Buffer;
  beforeAll(async () => {
    photo = await testJpeg(800, 600);
    result = await testJpeg(600, 400);
  });

  async function createArtist(): Promise<Actor> {
    const suffix = crypto.randomUUID().slice(0, 8);
    const name = `Ressam ${suffix.replace(/[0-9]/g, 'x')}`;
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
    digitizer: FakeDigitizer;
    deps: JobDeps;
    actAs: (actor: Actor) => void;
    send: (method: string, path: string, body?: unknown) => Promise<Response>;
  }

  async function world({ enabled = true } = {}): Promise<World> {
    const artist = await createArtist();
    const storage = createMemoryStorage();
    const jobs = createMemoryJobQueue();
    const digitizer = createFakeDigitizer(storage, result);
    let actor = artist;
    const app = buildTestApp({
      db: testDb.db,
      storage,
      jobs,
      getSession: () => Promise.resolve(actor),
      digitizer: enabled,
    });
    return {
      artist,
      storage,
      jobs,
      digitizer,
      deps: {
        db: testDb.db,
        storage,
        jobs,
        logger: testLogger,
        revalidator: createMemoryRevalidator(),
        digitizer,
      },
      actAs: (next) => {
        actor = next;
      },
      send: async (method, path, body) =>
        app.request(`/api/v1${path}`, {
          method,
          headers: {
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            origin: TEST_APP_URL,
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
    };
  }

  const draftBody = (image: Buffer, change: object = {}) => ({
    title: 'Pencere Önü',
    medium: 'suluboya',
    surface: 'kagit',
    heightCm: 30,
    widthCm: 40,
    source: 'raw',
    file: {
      mime: 'image/jpeg',
      bytes: image.byteLength,
      width: 800,
      height: 600,
      sha256: createHash('sha256').update(image).digest('hex'),
    },
    ...change,
  });

  /** Draft with the raw photo, and the phone's PUT of it. */
  async function rawDraft(w: World): Promise<ArtworkDraftTicket> {
    const res = await w.send('POST', '/artworks/drafts', draftBody(photo));
    expect(res.status, await res.clone().text()).toBe(201);
    const ticket = (await res.json()) as ArtworkDraftTicket;
    expect(ticket.upload.key).toBe(rawFrameKey(ticket.artwork.id, 0));
    w.storage.upload('private', ticket.upload.key, photo, 'image/jpeg');
    return ticket;
  }

  async function digitize(w: World, id: string, body: object = {}): Promise<DigitizationState> {
    const res = await w.send('POST', `/artworks/${id}/digitize`, body);
    expect(res.status, await res.clone().text()).toBe(202);
    return (await res.json()) as DigitizationState;
  }

  async function state(w: World, id: string): Promise<DigitizationState> {
    const res = await w.send('GET', `/me/artworks/${id}/digitization`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as DigitizationState;
  }

  it('refuses a raw draft when the digitizer is not set up, and a raw photo that is not JPEG', async () => {
    const off = await world({ enabled: false });
    const res = await off.send('POST', '/artworks/drafts', draftBody(photo));
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'DIGITIZER_UNAVAILABLE',
    );
    const rows = await testDb.db
      .select()
      .from(artworks)
      .where(eq(artworks.ownerId, off.artist.userId));
    expect(rows).toHaveLength(0);

    const on = await world();
    const png = draftBody(photo, {
      file: { ...draftBody(photo).file, mime: 'image/png' },
    });
    expect((await on.send('POST', '/artworks/drafts', png)).status).toBe(400);
  });

  it('runs, reviews and accepts: the accepted result is processed like an upload', async () => {
    const w = await world();
    const { artwork } = await rawDraft(w);

    // A raw draft is not completed the ordinary way.
    expect((await w.send('POST', `/artworks/${artwork.id}/complete`)).status).toBe(409);

    const first = await digitize(w, artwork.id, { suggestedCorners: SUGGESTED });
    expect(first).toMatchObject({ run: 1, state: 'pending', enhance: true, result: null });
    expect(w.jobs.sent.at(-1)).toEqual({
      name: 'digitize.run',
      data: { artworkId: artwork.id, run: 1 },
    });
    const assets = await testDb.db
      .select()
      .from(artworkAssets)
      .where(eq(artworkAssets.artworkId, artwork.id));
    expect(assets.map((asset) => asset.kind)).toEqual(['raw_frame']);

    await runDigitization(w.deps, { artworkId: artwork.id, run: 1 }, ONLY_ATTEMPT);
    const call = w.digitizer.calls[0];
    expect(call?.hints).toEqual({
      corners: null,
      suggestedCorners: SUGGESTED,
      physicalSize: { h: 30, w: 40 },
      surface: 'paper',
      calibrationCard: false,
      enhance: true,
    });
    expect(call?.frames[0]).toContain(rawFrameKey(artwork.id, 0));
    expect(call?.output.putUrl).toContain(digitizedKey(artwork.id, 1));
    expect(call?.output.putUrl).toContain('length=any');

    const done = await state(w, artwork.id);
    expect(done).toMatchObject({ run: 1, state: 'done' });
    expect(done.result?.quality).toEqual({
      score: 78,
      verdict: 'good',
      issues: [{ code: 'GLARE', region: [0, 0, 0.2, 0.1] }],
    });
    expect(done.imageUrl).toContain(digitizedKey(artwork.id, 1));
    // The margin the pipeline cut away is offered back ("Kenar boşluğunu dahil et").
    expect(done.result?.alternateCorners).toHaveLength(4);
    // A calibration card beside the work was used for the colour (ROADMAP 9.6c).
    expect(done.result?.calibrationCard).toBe('used');

    // New corners, enhancement off: run 2. Run 1 can no longer be accepted.
    const second = await digitize(w, artwork.id, { corners: CORNERS, enhance: false });
    expect(second).toMatchObject({ run: 2, state: 'pending', enhance: false, imageUrl: null });
    const stale = await w.send('POST', `/artworks/${artwork.id}/digitization/accept`, { run: 1 });
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: { code: string } }).error.code).toBe(
      'DIGITIZE_RUN_STALE',
    );
    // Run 1's job, delivered late, does nothing.
    await runDigitization(w.deps, { artworkId: artwork.id, run: 1 }, ONLY_ATTEMPT);
    expect(w.digitizer.calls).toHaveLength(1);

    await runDigitization(w.deps, { artworkId: artwork.id, run: 2 }, ONLY_ATTEMPT);
    // The camera's suggestion stays with the photo for its later runs.
    expect(w.digitizer.calls[1]?.hints).toMatchObject({
      corners: CORNERS,
      suggestedCorners: SUGGESTED,
      enhance: false,
    });
    expect((await state(w, artwork.id)).result?.aspectSource).toBe('user');

    const accept = await w.send('POST', `/artworks/${artwork.id}/digitization/accept`, {
      run: 2,
      quarterTurns: 1,
    });
    expect(accept.status, await accept.clone().text()).toBe(200);
    expect(((await accept.json()) as OwnArtwork).status).toBe('processing');
    expect(w.jobs.sent.at(-1)).toEqual({
      name: 'artwork.process',
      data: { artworkId: artwork.id },
    });
    // The result became the upload; the other run's file is gone.
    expect(w.storage.keys('private')).toContain(uploadKey(w.artist.userId, 'artwork', artwork.id));
    expect(w.storage.keys('private')).not.toContain(digitizedKey(artwork.id, 1));
    // Accepting again is harmless.
    const again = await w.send('POST', `/artworks/${artwork.id}/digitization/accept`, { run: 2 });
    expect(again.status).toBe(200);

    await processArtwork(w.deps, { artworkId: artwork.id }, ONLY_ATTEMPT);
    const [row] = await testDb.db.select().from(artworks).where(eq(artworks.id, artwork.id));
    expect(row?.status).toBe('ready');
    // The 600 × 400 result turned a quarter: portrait.
    expect(row?.aspectRatio).toBeCloseTo(400 / 600, 3);
    expect(row?.digitization).toMatchObject({
      source: 'raw',
      server: { run: 2, accepted: { run: 2, quarterTurns: 1 } },
    });
    const kinds = (
      await testDb.db.select().from(artworkAssets).where(eq(artworkAssets.artworkId, artwork.id))
    ).map((asset) => asset.kind);
    expect(kinds).toEqual(
      expect.arrayContaining(['raw_frame', 'digitized', 'original', 'variant']),
    );

    // Deleting the work removes the photo and the result too.
    expect((await w.send('DELETE', `/artworks/${artwork.id}`)).status).toBe(204);
    await deleteArtworkAssets(w.deps, { artworkId: artwork.id }, ONLY_ATTEMPT);
    expect(w.storage.keys('private').filter((key) => key.includes(artwork.id))).toEqual([]);
  });

  it("sends a burst's frames that arrived as declared, and leaves the others out (ROADMAP 9.6b)", async () => {
    const w = await world();
    const second = await testJpeg(800, 600, { orientation: 1 });
    const fileOf = (image: Buffer) => draftBody(image).file;
    const res = await w.send(
      'POST',
      '/artworks/drafts',
      draftBody(photo, { extraFrames: [fileOf(second), fileOf(second)] }),
    );
    expect(res.status, await res.clone().text()).toBe(201);
    const { artwork, upload, frameUploads } = (await res.json()) as ArtworkDraftTicket;
    expect(frameUploads.map((u) => u.key)).toEqual([
      rawFrameKey(artwork.id, 1),
      rawFrameKey(artwork.id, 2),
    ]);
    w.storage.upload('private', upload.key, photo, 'image/jpeg');
    w.storage.upload('private', rawFrameKey(artwork.id, 1), second, 'image/jpeg');
    // The third arrived cut short: not the declared file.
    w.storage.upload('private', rawFrameKey(artwork.id, 2), second.subarray(0, 50), 'image/jpeg');

    await digitize(w, artwork.id);
    await runDigitization(w.deps, { artworkId: artwork.id, run: 1 }, ONLY_ATTEMPT);
    const frames = w.digitizer.calls[0]?.frames ?? [];
    expect(frames).toHaveLength(2);
    expect(frames[0]).toContain(rawFrameKey(artwork.id, 0));
    expect(frames[1]).toContain(rawFrameKey(artwork.id, 1));
    expect(w.storage.keys('private')).not.toContain(rawFrameKey(artwork.id, 2));
    const assets = await testDb.db
      .select()
      .from(artworkAssets)
      .where(eq(artworkAssets.artworkId, artwork.id));
    expect(assets.map((asset) => asset.storageKey).sort()).toEqual([
      rawFrameKey(artwork.id, 0),
      rawFrameKey(artwork.id, 1),
    ]);

    // A later run sends the same frames.
    await digitize(w, artwork.id, { corners: CORNERS });
    await runDigitization(w.deps, { artworkId: artwork.id, run: 2 }, ONLY_ATTEMPT);
    expect(w.digitizer.calls[1]?.frames).toHaveLength(2);

    // Extra frames go with a raw photo only.
    const digitized = draftBody(photo, { source: 'digitized', extraFrames: [fileOf(second)] });
    expect((await w.send('POST', '/artworks/drafts', digitized)).status).toBe(400);
  });

  it('checks the photo against the declaration on the first run', async () => {
    const w = await world();
    const res = await w.send('POST', '/artworks/drafts', draftBody(photo));
    const { artwork, upload } = (await res.json()) as ArtworkDraftTicket;
    expect((await w.send('POST', `/artworks/${artwork.id}/digitize`, {})).status).toBe(404);

    w.storage.upload('private', upload.key, photo.subarray(0, 100), 'image/jpeg');
    expect((await w.send('POST', `/artworks/${artwork.id}/digitize`, {})).status).toBe(422);
    expect(w.storage.keys('private')).not.toContain(upload.key);
    const [row] = await testDb.db.select().from(artworks).where(eq(artworks.id, artwork.id));
    expect(row?.status).toBe('failed');
  });

  it("keeps other people's drafts out of reach", async () => {
    const w = await world();
    const { artwork } = await rawDraft(w);
    await digitize(w, artwork.id);
    w.actAs(await createArtist());
    expect((await w.send('GET', `/me/artworks/${artwork.id}/digitization`)).status).toBe(404);
    expect((await w.send('POST', `/artworks/${artwork.id}/digitize`, {})).status).toBe(404);
    expect(
      (await w.send('POST', `/artworks/${artwork.id}/digitization/accept`, { run: 1 })).status,
    ).toBe(404);
  });

  it('retries a passing failure and fails the run on a lasting one', async () => {
    const w = await world();
    const { artwork } = await rawDraft(w);
    await digitize(w, artwork.id);

    w.digitizer.next = 'retryable';
    await expect(
      runDigitization(w.deps, { artworkId: artwork.id, run: 1 }, FIRST_TRY),
    ).rejects.toThrow();
    expect((await state(w, artwork.id)).state).toBe('pending');
    await runDigitization(w.deps, { artworkId: artwork.id, run: 1 }, ONLY_ATTEMPT);
    expect(await state(w, artwork.id)).toMatchObject({ state: 'failed', result: null });

    await digitize(w, artwork.id);
    w.digitizer.next = 'permanent';
    await runDigitization(w.deps, { artworkId: artwork.id, run: 2 }, FIRST_TRY);
    expect((await state(w, artwork.id)).state).toBe('failed');
    const accept = await w.send('POST', `/artworks/${artwork.id}/digitization/accept`, { run: 2 });
    expect(accept.status).toBe(409);
  });

  it('fails the run when the worker has no digitizer', async () => {
    const w = await world();
    const { artwork } = await rawDraft(w);
    await digitize(w, artwork.id);
    await runDigitization(
      { ...w.deps, digitizer: undefined },
      { artworkId: artwork.id, run: 1 },
      ONLY_ATTEMPT,
    );
    expect((await state(w, artwork.id)).state).toBe('failed');
  });

  it('clears a draft left in review with the nightly cleanup', async () => {
    const w = await world();
    const { artwork } = await rawDraft(w);
    await digitize(w, artwork.id);
    await runDigitization(w.deps, { artworkId: artwork.id, run: 1 }, ONLY_ATTEMPT);
    const later = new Date(Date.now() + ORPHAN_UPLOAD_AGE_MS + 60_000);
    await cleanupOrphanUploads({ ...w.deps, now: () => later }, {}, ONLY_ATTEMPT);
    const [row] = await testDb.db.select().from(artworks).where(eq(artworks.id, artwork.id));
    expect(row?.status).toBe('failed');
    expect(w.storage.keys('private').filter((key) => key.includes(artwork.id))).toEqual([]);
  });

  it('maps the label to pipeline hints', () => {
    expect(surfaceHint('tuval')).toBe('canvas');
    expect(surfaceHint('kagit')).toBe('paper');
    expect(surfaceHint(null)).toBe('paper');
    expect(sizeHint({ heightCm: 42, widthCm: 29.7 })).toEqual({ h: 42, w: 29.7 });
    expect(sizeHint({ heightCm: 42, widthCm: null })).toBeNull();
  });
});
