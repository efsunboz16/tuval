/**
 * The live event load test's setting up, checking and clearing away (ROADMAP 11.7,
 * EVENTS.md §8, docs/YUK-TESTI.md). k6 (`load/live-event.js`) plays the people; this makes
 * the room for them and, afterwards, checks the database against what k6 saw.
 *
 *   pnpm --filter @tuval/api load:event prepare -- --count 100
 *   (k6 runs: see docs/YUK-TESTI.md)
 *   pnpm --filter @tuval/api load:event verify
 *   pnpm --filter @tuval/api load:event clean
 *
 * prepare: a club, its organiser and `count` members, each signed in (a session row and its
 * signed cookie, as Better Auth would set it), and a live event in its lobby with room for
 * them all. Everything k6 needs goes to `load/.run/` (git-ignored): the cookies, the
 * event, and the photos to send (the digitizer's evaluation photos and a 1600 px preview
 * of each, as the browser makes it).
 *
 * verify: every work sent is in; the votes in the database are exactly those k6 had taken;
 * the stored places are what the votes give; how long the digitization queue took to
 * empty. Run it with the API (and its worker and the digitizer) still up.
 *
 * clean: removes everything prepare made, the works and their files included.
 */
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { rankLiveWorks } from '@tuval/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import sharp from 'sharp';

import {
  artworks,
  clubMembers,
  clubs,
  liveEventSubmissions,
  liveEventVotes,
  liveEvents,
  profiles,
  session,
  user,
} from '../db/schema';
import { env } from '../env';
import {
  artworkVariantPrefix,
  digitizedPrefix,
  originalPrefix,
  rawFramePrefix,
} from '../lib/storage-keys';
import { findLiveEventBySlug } from '../modules/live-events/repository';
import { createRuntime } from '../runtime';
import { createPerson, createTestClub, randomWord } from '../test/clubs';

const { positionals, values } = parseArgs({
  // `pnpm … load:event prepare -- --count 3` passes the `--` on; parseArgs would take
  // everything after it as positionals and quietly use the defaults.
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  allowPositionals: true,
  options: {
    count: { type: 'string', default: '100' },
    /**
     * A real event (its slug) to fill with `count` bots instead of making one: for a
     * rehearsal with real phones, where a person runs the evening (docs/TELEFON-PROVASI.md).
     */
    event: { type: 'string' },
    photos: { type: 'string', default: '../digitizer/eval/data/phone-v1' },
    out: { type: 'string', default: '../../load/.run' },
    /** How long verify waits for the digitization queue to empty. */
    'wait-minutes': { type: 'string', default: '15' },
  },
});
const command = positionals[0];
const out = resolve(values.out);
const runFile = join(out, 'run.json');

/** What prepare leaves for k6 and for verify and clean. */
interface Run {
  eventId: string;
  /** For the event's page, as the app reads it (`GET /live-events/:slug`). */
  eventSlug: string;
  /** The club prepare made; null when it joined a real event (`--event`). */
  clubId: string | null;
  userIds: string[];
  /** The `Cookie` header of each: the organiser first, then the members. */
  organiser: string;
  members: string[];
  slideSeconds: number;
  photos: { raw: string; preview: string; file: FileInfo; previewFile: FileInfo }[];
  preparedAt: string;
}

interface FileInfo {
  mime: 'image/jpeg';
  bytes: number;
  width: number;
  height: number;
  sha256: string;
}

const SLIDE_SECONDS = 10;

/** Better Auth's session cookie: the token and its HMAC, as `better-call` signs it. */
function sessionCookie(token: string): string {
  const secure = env.BETTER_AUTH_URL.startsWith('https://') || env.NODE_ENV === 'production';
  const name = `${secure ? '__Secure-' : ''}better-auth.session_token`;
  const signature = createHmac('sha256', env.BETTER_AUTH_SECRET).update(token).digest('base64');
  return `${name}=${encodeURIComponent(`${token}.${signature}`)}`;
}

async function fileInfo(bytes: Uint8Array): Promise<FileInfo> {
  const meta = await sharp(bytes).metadata();
  return {
    mime: 'image/jpeg',
    bytes: bytes.byteLength,
    width: meta.width ?? 1,
    height: meta.height ?? 1,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

async function photosIn(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && /^photo\.jpe?g$/i.test(entry.name)) {
      found.push(join(entry.parentPath, entry.name));
    }
  }
  return found.sort();
}

const readRun = async (): Promise<Run> => JSON.parse(await readFile(runFile, 'utf8')) as Run;

const { pool, db, storage } = createRuntime();

async function prepare() {
  const count = Number(values.count);
  const min = values.event ? 1 : 2;
  if (!Number.isInteger(count) || count < min || count > 100) {
    throw new Error(`--count must be between ${min} and 100 (EVENT_MAX_CAPACITY)`);
  }
  const real = values.event ? await findLiveEventBySlug(db, values.event) : undefined;
  if (values.event && !real) throw new Error(`no live event ${values.event}`);
  const sources = await photosIn(resolve(values.photos));
  if (sources.length === 0) throw new Error(`no photo.jpg under ${values.photos}`);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  // The photos as a phone would send them: the shot, and its 1600 px preview.
  const photos: Run['photos'] = [];
  for (const [i, source] of sources.entries()) {
    const raw = new Uint8Array(await readFile(source));
    const preview = new Uint8Array(
      await sharp(raw)
        .rotate()
        .resize({ width: 1600, height: 1600, fit: 'inside' })
        .jpeg({ quality: 85 })
        .toBuffer(),
    );
    await writeFile(join(out, `photo-${i}.jpg`), raw);
    await writeFile(join(out, `preview-${i}.jpg`), preview);
    photos.push({
      raw: `photo-${i}.jpg`,
      preview: `preview-${i}.jpg`,
      file: await fileInfo(raw),
      previewFile: await fileInfo(preview),
    });
  }

  const owner = real ? null : await createPerson(db, { name: 'Yük Kurucu' });
  const members = [];
  for (let i = 0; i < count; i += 1) {
    members.push(
      await createPerson(db, { name: real ? `Prova Botu ${i + 1}` : `Yük Katılımcı ${i + 1}` }),
    );
  }
  const people = owner ? [owner, ...members] : members;
  const ids = people.map((person) => person.userId);
  await db.update(profiles).set({ onboardedAt: new Date() }).where(inArray(profiles.userId, ids));
  const club = owner
    ? await createTestClub(db, owner, {
        members: members.map((actor) => ({ actor, role: 'member' as const })),
      })
    : null;
  if (real?.audience === 'club_members') {
    // Bots join as members; the rows go with them on clean.
    await db
      .insert(clubMembers)
      .values(
        members.map((m) => ({ clubId: real.clubId, userId: m.userId, role: 'member' as const })),
      );
  }

  const expiresAt = new Date(Date.now() + 24 * 60 * 60_000);
  const cookies: string[] = [];
  for (const person of people) {
    const token = randomBytes(24).toString('base64url');
    await db.insert(session).values({ userId: person.userId, token, expiresAt });
    cookies.push(sessionCookie(token));
  }

  const [event] = real
    ? [real]
    : await db
        .insert(liveEvents)
        .values({
          clubId: (club as { id: string }).id,
          type: 'live_drawing',
          title: 'Yük testi',
          slug: `yuk-testi-${randomWord()}`,
          status: 'lobby',
          capacity: count,
          scheduledAt: new Date(),
          createdBy: owner?.userId,
          settings: {
            type: 'live_drawing',
            drawMinutes: 5,
            submitGraceSeconds: 120,
            slideSeconds: SLIDE_SECONDS,
            anonymousVoting: true,
          },
        })
        .returning();
  if (!event) throw new Error('live event insert failed');

  const run: Run = {
    eventId: event.id,
    eventSlug: event.slug,
    clubId: club?.id ?? null,
    userIds: ids,
    organiser: owner ? (cookies[0] ?? '') : '',
    members: owner ? cookies.slice(1) : cookies,
    slideSeconds: event.settings.slideSeconds,
    photos,
    preparedAt: new Date().toISOString(),
  };
  await writeFile(runFile, JSON.stringify(run, null, 2));
  process.stdout.write(
    `prepared: event ${event.id}${real ? ` (${real.title}, ${count} bots)` : `, ${count} participants`}, ${photos.length} photos → ${out}\n`,
  );
}

/** k6's end-of-run summary (`--summary-export`): each metric's stats, flat. */
interface Summary {
  metrics: Record<string, Record<string, number> | undefined>;
}

const metric = (summary: Summary, name: string, value: string) =>
  summary.metrics[name]?.[value] ?? 0;

async function verify() {
  const run = await readRun();
  const summary = JSON.parse(await readFile(join(out, 'summary.json'), 'utf8')) as Summary;
  const lines: string[] = [];
  const failures: string[] = [];
  const expect = (ok: boolean, line: string) => {
    lines.push(`${ok ? '✅' : '❌'} ${line}`);
    if (!ok) failures.push(line);
  };

  const [event] = await db.select().from(liveEvents).where(eq(liveEvents.id, run.eventId));
  if (!event) throw new Error('the event is gone: run prepare again');
  expect(event.status === 'finished', `event status: ${event.status}`);

  const works = await db
    .select()
    .from(liveEventSubmissions)
    .where(
      and(eq(liveEventSubmissions.eventId, run.eventId), isNull(liveEventSubmissions.replacedAt)),
    );
  const sent = metric(summary, 'submissions_done', 'count');
  expect(
    works.length === run.members.length && works.length === sent,
    `works in: ${works.length} (k6 sent ${sent}, participants ${run.members.length})`,
  );

  const votes = await db
    .select({ submissionId: liveEventVotes.submissionId, score: liveEventVotes.score })
    .from(liveEventVotes)
    .where(eq(liveEventVotes.eventId, run.eventId));
  const taken = metric(summary, 'votes_taken', 'count');
  // One participant holds back on every tenth work, so it runs out its time (11.8).
  const withheld = metric(summary, 'votes_withheld', 'count');
  const everyOther = works.length * (works.length - 1) - withheld;
  expect(votes.length === taken, `votes stored: ${votes.length}, k6 had ${taken} taken`);
  expect(
    votes.length === everyOther,
    `every voter scored every other work: ${everyOther} (${withheld} held back on purpose)`,
  );

  const placings = rankLiveWorks(
    works.map((work) => ({
      id: work.id,
      submittedAt: work.submittedAt,
      hidden: work.hiddenAt !== null,
    })),
    votes,
  );
  const stored = new Map(works.map((work) => [work.id, work]));
  const same = placings.every((placing) => {
    const work = stored.get(placing.submissionId);
    return (
      work?.rank === placing.rank &&
      work.voteCount === placing.voteCount &&
      work.scoreSum === placing.scoreSum &&
      work.fiveCount === placing.fiveCount
    );
  });
  expect(same, 'stored places equal those worked out again from the votes');

  // The digitization queue: from the last work in until every one is digitized. A work
  // leaves `uploading` when its digitization is done (`accepted.at` when the server's is
  // kept; else the row's own change, as nothing touches it again until the variants,
  // which wait for the event to end).
  const artworkIds = works.map((work) => work.artworkId);
  const lastIn = Math.max(...works.map((work) => work.submittedAt.getTime()));
  const doneAt = (row: typeof artworks.$inferSelect): number | null => {
    const accepted = (row.digitization as { server?: { accepted?: { at?: string } } }).server
      ?.accepted?.at;
    if (accepted) return Date.parse(accepted);
    return row.status === 'processing' ? row.updatedAt.getTime() : null;
  };
  // The evening may end before the queue does (the stage shows the phones' images till
  // then): wait for it.
  const deadline = Date.now() + Number(values['wait-minutes']) * 60_000;
  let rows = await db.select().from(artworks).where(inArray(artworks.id, artworkIds));
  while (rows.some((row) => row.status === 'uploading') && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2_000));
    rows = await db.select().from(artworks).where(inArray(artworks.id, artworkIds));
  }
  const digitized = rows.filter((row) => row.status !== 'uploading');
  const viaServer = rows.filter(
    (row) => (row.digitization as { server?: { accepted?: unknown } }).server?.accepted,
  ).length;
  const times = digitized.map(doneAt).filter((at): at is number => at !== null);
  expect(
    digitized.length === rows.length,
    `digitized: ${digitized.length}/${rows.length} (the server's kept for ${viaServer}, the phone's preview for ${digitized.length - viaServer})`,
  );
  if (times.length > 0) {
    lines.push(
      `   digitization queue empty ${((Math.max(...times) - lastIn) / 1000).toFixed(1)} s after the last work came in (${times.length} timed)`,
    );
  }

  // The variants wait for the evening to end (jobs/artwork-process.ts), then go.
  const finishedAt = event.updatedAt.getTime();
  while (
    rows.some((row) => row.status !== 'ready' && row.status !== 'failed') &&
    Date.now() < deadline
  ) {
    await new Promise((r) => setTimeout(r, 2_000));
    rows = await db.select().from(artworks).where(inArray(artworks.id, artworkIds));
  }
  const settled = rows.filter((row) => row.status === 'ready' || row.status === 'failed');
  const failed = rows.filter((row) => row.status === 'failed').length;
  const lastReady = Math.max(...settled.map((row) => row.updatedAt.getTime()));
  expect(
    settled.length === rows.length && failed === 0,
    `ready for portfolios: ${settled.length}/${rows.length} (${failed} failed), ` +
      `the last ${((lastReady - finishedAt) / 1000).toFixed(0)} s after the event ended`,
  );

  const ms = (name: string, value: string) => `${metric(summary, name, value).toFixed(0)} ms`;
  lines.push(
    '',
    `http_req_duration  p95 ${ms('http_req_duration', 'p(95)')}  p99 ${ms('http_req_duration', 'p(99)')}  max ${ms('http_req_duration', 'max')}`,
    `api requests       p95 ${ms('api_duration', 'p(95)')}  max ${ms('api_duration', 'max')}`,
    `storage PUTs       p95 ${ms('storage_put_duration', 'p(95)')}  max ${ms('storage_put_duration', 'max')}`,
    `state lag          p95 ${ms('state_lag', 'p(95)')}  max ${ms('state_lag', 'max')}`,
    `slide lag          p95 ${ms('slide_lag', 'p(95)')}  max ${ms('slide_lag', 'max')}`,
    `stream errors ${metric(summary, 'stream_errors', 'count')}, failed requests ${metric(summary, 'request_failures', 'count')}`,
  );
  process.stdout.write(`${lines.join('\n')}\n`);
  if (failures.length > 0) process.exitCode = 1;
}

async function clean() {
  const run = await readRun();
  const owned = await db
    .select({ id: artworks.id, ownerId: artworks.ownerId })
    .from(artworks)
    .where(inArray(artworks.ownerId, run.userIds));
  for (const { id, ownerId } of owned) {
    await storage.deletePrefix('private', rawFramePrefix(id));
    await storage.deletePrefix('private', digitizedPrefix(id));
    await storage.deletePrefix('private', originalPrefix(ownerId, id));
    await storage.deletePrefix('public', artworkVariantPrefix(id));
    await storage.deletePrefix('private', artworkVariantPrefix(id));
  }
  if (run.clubId) {
    await db.delete(liveEvents).where(eq(liveEvents.clubId, run.clubId));
    await db.delete(clubs).where(eq(clubs.id, run.clubId));
  }
  await db.delete(user).where(inArray(user.id, run.userIds));
  await rm(out, { recursive: true, force: true });
  process.stdout.write(`cleaned: ${run.userIds.length} people, ${owned.length} works\n`);
}

try {
  if (command === 'prepare') await prepare();
  else if (command === 'verify') await verify();
  else if (command === 'clean') await clean();
  else throw new Error('usage: load-event prepare|verify|clean');
} finally {
  await pool.end();
}
