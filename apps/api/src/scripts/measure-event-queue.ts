/**
 * How long the digitization queue takes to empty after a live event's grace (ROADMAP 11.3
 * acceptance, EVENTS.md §8): N participants send a work each at once, then the queue
 * works them as the worker does (one digitization at a time, one processing at a time)
 * against the real digitizer, storage and pg-boss of the development setup.
 *
 *   pnpm --filter @tuval/api measure:event-queue -- --count 50 --photos ../digitizer/eval/data/phone-v1
 *
 * Needs `docker compose up -d` and the digitizer (`pnpm --filter @tuval/digitizer dev`);
 * the API must not be running, or its worker would take the jobs too. Everything it
 * makes (people, the club, the event, the works and their files) is removed at the end.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { inArray } from 'drizzle-orm';
import sharp from 'sharp';

import { artworks, clubs, liveEvents, user } from '../db/schema';
import { startBoss } from '../jobs/boss';
import { JOB_HANDLERS, attemptOf } from '../jobs/worker';
import { createMemoryRevalidator } from '../lib/revalidate';
import { createPgBossQueue, type JobName, type JobPayloads } from '../lib/jobs';
import type { Actor } from '../lib/session';
import {
  artworkVariantPrefix,
  digitizedPrefix,
  eventPreviewKey,
  originalPrefix,
  rawFrameKey,
  rawFramePrefix,
} from '../lib/storage-keys';
import { joinLiveEvent } from '../modules/live-events/service';
import { completeSubmission, createSubmission } from '../modules/live-events/submissions';
import { createRuntime } from '../runtime';
import { env } from '../env';
import { createPerson, createTestClub, randomWord } from '../test/clubs';

const { values } = parseArgs({
  options: {
    count: { type: 'string', default: '50' },
    photos: { type: 'string', default: '../digitizer/eval/data/phone-v1' },
  },
});
const count = Number(values.count);

async function photosIn(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && /^photo\.jpe?g$/i.test(entry.name)) {
      found.push(join(entry.parentPath, entry.name));
    }
  }
  return found.sort();
}

const { logger, pool, db, storage, digitizer } = createRuntime();
if (!digitizer) throw new Error('DIGITIZER_URL and DIGITIZER_SECRET must be set');

const sources = await photosIn(resolve(values.photos));
if (sources.length === 0) throw new Error(`no photo.jpg under ${values.photos}`);
const photos = await Promise.all(
  sources.map(async (path) => {
    const bytes = new Uint8Array(await readFile(path));
    const meta = await sharp(bytes).metadata();
    return {
      bytes,
      file: {
        mime: 'image/jpeg' as const,
        bytes: bytes.byteLength,
        width: meta.width ?? 1,
        height: meta.height ?? 1,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    };
  }),
);

const people: Actor[] = [];
const clubIds: string[] = [];
const boss = await startBoss({ connectionString: env.DATABASE_URL, logger });
const jobs = createPgBossQueue(boss);
const artworkIds: string[] = [];

try {
  // A room of `count`, drawing, the grace open for ten more minutes.
  const owner = await createPerson(db);
  people.push(owner);
  for (let i = 0; i < count; i += 1) people.push(await createPerson(db));
  const members = people.slice(1);
  const club = await createTestClub(db, owner, {
    members: members.map((actor) => ({ actor, role: 'member' as const })),
  });
  clubIds.push(club.id);
  const now = Date.now();
  const [event] = await db
    .insert(liveEvents)
    .values({
      clubId: club.id,
      type: 'live_drawing',
      title: 'Kuyruk ölçümü',
      slug: `kuyruk-olcumu-${randomWord()}`,
      status: 'lobby',
      capacity: 100,
      scheduledAt: new Date(now),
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
  for (const member of members) await joinLiveEvent(db, member, event.id);
  await db
    .update(liveEvents)
    .set({
      status: 'submitting',
      drawingStartedAt: new Date(now - 45 * 60_000),
      drawingEndsAt: new Date(now - 60_000),
      submitClosesAt: new Date(now + 10 * 60_000),
    })
    .where(inArray(liveEvents.id, [event.id]));

  // Everyone sends: the photo and, standing in for the phone's corrected image, the same.
  const deps = { db, storage, jobs, logger, digitizer: true };
  const sent = await Promise.all(
    members.map(async (member, i) => {
      const photo = photos[i % photos.length];
      if (!photo) throw new Error('no photo');
      const ticket = await createSubmission(deps, member, event.id, {
        file: photo.file,
        preview: photo.file,
        suggestedCorners: null,
      });
      artworkIds.push(ticket.artworkId);
      await Promise.all(
        [rawFrameKey(ticket.artworkId, 0), eventPreviewKey(ticket.artworkId)].map((key) =>
          storage.put({ bucket: 'private', key, body: photo.bytes, contentType: 'image/jpeg' }),
        ),
      );
      return { member, artworkId: ticket.artworkId };
    }),
  );
  await Promise.all(
    sent.map(({ member, artworkId }) => completeSubmission(deps, member, event.id, { artworkId })),
  );
  const started = performance.now();
  logger.info({ count }, 'all works sent; the queue starts');

  // The worker's way: one job at a time per queue.
  const jobDeps = {
    db,
    storage,
    jobs,
    logger,
    revalidator: createMemoryRevalidator(),
    digitizer,
  };
  for (const name of ['digitize.run', 'artwork.process'] as const satisfies JobName[]) {
    await boss.work<JobPayloads[typeof name]>(
      name,
      { localConcurrency: 1, batchSize: 1, pollingIntervalSeconds: 0.5 },
      async (batch) => {
        for (const job of batch) {
          const handler = JOB_HANDLERS[name] as (
            d: typeof jobDeps,
            data: JobPayloads[typeof name],
            attempt: ReturnType<typeof attemptOf>,
          ) => Promise<void>;
          await handler(jobDeps, job.data, attemptOf(job.retryCount, name));
        }
      },
    );
  }

  let digitizedAt: number | null = null;
  let readyAt: number | null = null;
  for (;;) {
    const rows = await db
      .select({ status: artworks.status, digitization: artworks.digitization })
      .from(artworks)
      .where(inArray(artworks.id, artworkIds));
    const settled = rows.filter((row) => row.status !== 'uploading').length;
    const done = rows.filter((row) => row.status === 'ready' || row.status === 'failed').length;
    if (digitizedAt === null && settled === count) digitizedAt = performance.now() - started;
    if (done === count) {
      readyAt = performance.now() - started;
      const viaServer = rows.filter(
        (row) => (row.digitization as { server?: { accepted?: unknown } }).server?.accepted,
      ).length;
      const failed = rows.filter((row) => row.status === 'failed').length;
      const seconds = (ms: number | null) => ((ms ?? 0) / 1000).toFixed(1);
      process.stdout.write(
        [
          `works: ${count} (photos from ${sources.length} files)`,
          `digitization queue empty after ${seconds(digitizedAt)} s ` +
            `(${((digitizedAt ?? 0) / count / 1000).toFixed(2)} s a work)`,
          `all works ready after ${seconds(readyAt)} s`,
          `kept the server's digitization: ${viaServer}, the phone's image: ${count - viaServer - failed}, failed: ${failed}`,
        ].join('\n') + '\n',
      );
      break;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
} finally {
  await boss.stop({ graceful: false });
  for (const id of artworkIds) {
    const [row] = await db
      .select()
      .from(artworks)
      .where(inArray(artworks.id, [id]));
    await storage.deletePrefix('private', rawFramePrefix(id));
    await storage.deletePrefix('private', digitizedPrefix(id));
    if (row) await storage.deletePrefix('private', originalPrefix(row.ownerId, id));
    await storage.deletePrefix('private', artworkVariantPrefix(id));
  }
  if (artworkIds.length > 0) await db.delete(artworks).where(inArray(artworks.id, artworkIds));
  if (clubIds.length > 0) {
    await db.delete(liveEvents).where(inArray(liveEvents.clubId, clubIds));
    await db.delete(clubs).where(inArray(clubs.id, clubIds));
  }
  const ids = people.map((person) => person.userId);
  if (ids.length > 0) await db.delete(user).where(inArray(user.id, ids));
  await pool.end();
}
