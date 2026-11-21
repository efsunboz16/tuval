import type {
  ArtworkDetail,
  CompetitionDetail,
  CompetitionEntriesPage,
  CompetitionEntry,
  CompetitionsPage,
  ErrorBody,
  ManagedCompetition,
  Medium,
  PostDetail,
} from '@tuval/shared';
import { eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type Db } from '../../db/client';
import {
  artworkAssets,
  artworks,
  clubs,
  competitionEntries,
  competitions,
  posts,
  user,
} from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { TEST_DATABASE_URL } from '../../test/config';
import { useTestDb } from '../../test/db';
import type { NewClub } from '../clubs/repository';
import { closeCompetitionsPastDeadline, enterCompetition } from './service';

const SHA = 'a'.repeat(64);
const HOUR = 60 * 60 * 1000;

/** A finished work with its variants, as the pipeline leaves it. */
async function makeWork(
  db: Db,
  owner: Actor,
  options: { medium?: Medium; visibility?: 'profile' | 'public' | 'private' } = {},
) {
  const title = `Eser ${randomWord()}`;
  const [row] = await db
    .insert(artworks)
    .values({
      ownerId: owner.userId,
      title,
      slug: `${title.toLowerCase().replace(' ', '-')}-k3f9`,
      medium: options.medium ?? 'suluboya',
      visibility: options.visibility ?? 'profile',
      status: 'ready',
      position: 'a0',
      aspectRatio: 0.75,
      searchText: title.toLowerCase(),
    })
    .returning();
  if (!row) throw new Error('artwork insert failed');
  await db.insert(artworkAssets).values({
    artworkId: row.id,
    kind: 'variant',
    variant: 'w640',
    format: 'webp',
    bucket: 'public',
    storageKey: `art/${row.id}/w640-00000000.webp`,
    width: 640,
    height: 853,
    bytes: 1000,
    sha256: SHA,
  });
  return row;
}

/** Competitions (ROADMAP 6.7). */
describe('competitions', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null) {
    const revalidator = createMemoryRevalidator();
    const app = buildTestApp({
      db: testDb.db,
      revalidator,
      getSession: () => Promise.resolve(actor),
    });
    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return { send, revalidator };
  }

  const errorCode = async (res: Response) => ((await res.json()) as ErrorBody).error.code;
  const work = (owner: Actor, options?: Parameters<typeof makeWork>[2]) =>
    makeWork(testDb.db, owner, options);

  async function staffedClub(values: Partial<NewClub> = {}) {
    const owner = await createPerson(testDb.db);
    const admin = await createPerson(testDb.db);
    const member = await createPerson(testDb.db);
    const other = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      values,
      members: [
        { actor: admin, role: 'admin' },
        { actor: member, role: 'member' },
        { actor: other, role: 'member' },
      ],
    });
    return { club, owner, admin, member, other };
  }

  /** The wizard filled in, entries open now, the owner judging. */
  async function draft(
    admin: Actor,
    slug: string,
    fields: Record<string, unknown> = {},
  ): Promise<ManagedCompetition> {
    const { send } = client(admin);
    const created = await send('POST', `/clubs/${slug}/competitions`, {
      title: `Bahar Yarışması ${randomWord()}`,
    });
    expect(created.status).toBe(201);
    const competition = (await created.json()) as ManagedCompetition;
    const now = Date.now();
    const res = await send('PATCH', `/competitions/${competition.id}`, {
      expectedUpdatedAt: competition.updatedAt,
      description: 'Kuşları konu alan çalışmalar.\n\nSonuçlar sergide açıklanacak.',
      rules: ['Kişi başı bir eser.'],
      prizes: 'Sergide tek kişilik duvar',
      startsAt: new Date(now - HOUR).toISOString(),
      submissionDeadline: new Date(now + 24 * HOUR).toISOString(),
      ...fields,
    });
    expect(res.status).toBe(200);
    return (await res.json()) as ManagedCompetition;
  }

  async function published(admin: Actor, slug: string, fields: Record<string, unknown> = {}) {
    const competition = await draft(admin, slug, fields);
    const res = await client(admin).send('POST', `/competitions/${competition.id}/publish`);
    expect(res.status).toBe(200);
    return (await res.json()) as ManagedCompetition;
  }

  const detail = async (actor: Actor | null, slug: string) => {
    const res = await client(actor).send('GET', `/competitions/${slug}`);
    expect(res.status).toBe(200);
    return (await res.json()) as CompetitionDetail;
  };

  /** The deadline has passed (judging). */
  const closeEntries = (id: string) =>
    testDb.db
      .update(competitions)
      .set({
        startsAt: new Date(Date.now() - 3 * HOUR),
        submissionDeadline: new Date(Date.now() - HOUR),
      })
      .where(eq(competitions.id, id));

  const enter = (actor: Actor, id: string, artworkId: string, statement?: string) =>
    client(actor).send('POST', `/competitions/${id}/entries`, { artworkId, statement });

  it('is drafted by the club’s admins, out of sight until it is published with its post', async () => {
    const { club, admin, member } = await staffedClub();
    expect(
      (await client(member).send('POST', `/clubs/${club.slug}/competitions`, { title: 'Yok' }))
        .status,
    ).toBe(403);

    const competition = await draft(admin, club.slug);
    expect(competition.status).toBe('draft');
    expect(competition.description).toBe(
      'Kuşları konu alan çalışmalar.\n\nSonuçlar sergide açıklanacak.',
    );
    expect((await client(null).send('GET', `/competitions/${competition.slug}`)).status).toBe(404);
    // A draft does not exist for those who do not run it.
    expect(
      (await client(member).send('GET', `/competitions/${competition.id}/manage`)).status,
    ).toBe(404);

    const { send, revalidator } = client(admin);
    const res = await send('POST', `/competitions/${competition.id}/publish`);
    expect(res.status).toBe(200);
    const out = (await res.json()) as ManagedCompetition;
    expect(out.status).toBe('published');
    expect(out.phase).toBe('open');
    expect(out.postSlug).not.toBeNull();
    await Promise.resolve();
    expect(revalidator.tags()).toEqual(
      expect.arrayContaining([`club:${club.slug}`, 'competitions', 'home', 'posts']),
    );

    // The announcement is in the magazine, carrying the description and rules.
    const postRes = await client(null).send('GET', `/posts/${out.postSlug}`);
    expect(postRes.status).toBe(200);
    const post = (await postRes.json()) as PostDetail;
    expect(post.type).toBe('competition');
    expect(post.title).toBe(out.title);
    expect(post.contentHtml).toContain('<li><p>Kişi başı bir eser.</p></li>');

    const seen = await detail(null, out.slug);
    expect(seen.description).toEqual([
      'Kuşları konu alan çalışmalar.',
      'Sonuçlar sergide açıklanacak.',
    ]);
    expect(seen.viewer).toMatchObject({ canEnter: false, blockedBy: 'sign_in', manages: false });

    const open = await client(null).send('GET', '/competitions?state=open');
    expect(((await open.json()) as CompetitionsPage).items.map((item) => item.id)).toContain(
      out.id,
    );
    const tab = await client(null).send('GET', `/clubs/${club.slug}/competitions`);
    expect(((await tab.json()) as CompetitionsPage).items.map((item) => item.id)).toEqual([out.id]);
  });

  it('needs dates in order and what entrants need before it goes out', async () => {
    const { club, admin } = await staffedClub();
    const { send } = client(admin);
    const created = (await (
      await send('POST', `/clubs/${club.slug}/competitions`, { title: 'Eksik' })
    ).json()) as ManagedCompetition;

    const incomplete = await send('POST', `/competitions/${created.id}/publish`);
    expect(incomplete.status).toBe(400);
    expect(await errorCode(incomplete)).toBe('COMPETITION_INCOMPLETE');

    const backwards = await send('PATCH', `/competitions/${created.id}`, {
      expectedUpdatedAt: created.updatedAt,
      startsAt: new Date(Date.now() + 2 * HOUR).toISOString(),
      submissionDeadline: new Date(Date.now() + HOUR).toISOString(),
    });
    expect(backwards.status).toBe(400);
    expect(await errorCode(backwards)).toBe('COMPETITION_DATES_INVALID');

    const stale = await send('PATCH', `/competitions/${created.id}`, {
      expectedUpdatedAt: new Date(Date.now() - HOUR).toISOString(),
      title: 'Başka',
    });
    expect(stale.status).toBe(409);
    expect(await errorCode(stale)).toBe('CONFLICT');
  });

  it('keeps the entry conditions once out; the text and a later deadline still change', async () => {
    const { club, admin } = await staffedClub();
    const competition = await published(admin, club.slug);
    const { send } = client(admin);

    const locked = await send('PATCH', `/competitions/${competition.id}`, {
      expectedUpdatedAt: competition.updatedAt,
      eligibility: 'all_users',
    });
    expect(locked.status).toBe(409);
    expect(await errorCode(locked)).toBe('COMPETITION_LOCKED');
    const earlier = await send('PATCH', `/competitions/${competition.id}`, {
      expectedUpdatedAt: competition.updatedAt,
      submissionDeadline: new Date(Date.now() + HOUR).toISOString(),
    });
    expect(await errorCode(earlier)).toBe('COMPETITION_LOCKED');

    const res = await send('PATCH', `/competitions/${competition.id}`, {
      expectedUpdatedAt: competition.updatedAt,
      title: 'Bahar Yarışması: Kuşlar',
      submissionDeadline: new Date(Date.now() + 48 * HOUR).toISOString(),
    });
    expect(res.status).toBe(200);
    const changed = (await res.json()) as ManagedCompetition;
    // The address stays; the announcement follows the title.
    expect(changed.slug).toBe(competition.slug);
    const post = (await (
      await client(null).send('GET', `/posts/${changed.postSlug}`)
    ).json()) as PostDetail;
    expect(post.title).toBe('Bahar Yarışması: Kuşlar');

    // A draft goes; a published one does not.
    const removed = await send('DELETE', `/competitions/${competition.id}`);
    expect(await errorCode(removed)).toBe('COMPETITION_LOCKED');
  });

  it('takes members’ own shown works in allowed techniques, up to the limit', async () => {
    const { club, owner, admin, member, other } = await staffedClub();
    const competition = await published(admin, club.slug, {
      allowedMedia: ['suluboya', 'guaj'],
      judges: [owner.userId],
    });
    const mine = await work(member);
    const second = await work(member, { medium: 'guaj' });

    const res = await enter(member, competition.id, mine.id, 'Göl kıyısında, tek oturuşta.');
    expect(res.status).toBe(201);
    const entry = (await res.json()) as CompetitionEntry;
    expect(entry).toMatchObject({ status: 'submitted', statement: 'Göl kıyısında, tek oturuşta.' });

    const limit = await enter(member, competition.id, second.id);
    expect(limit.status).toBe(409);
    expect(await errorCode(limit)).toBe('COMPETITION_ENTRY_LIMIT');
    expect((await detail(member, competition.slug)).viewer).toMatchObject({
      canEnter: false,
      blockedBy: 'limit',
    });

    for (const artwork of [
      await work(other, { visibility: 'private' }),
      await work(other, { medium: 'yagli_boya' }),
      mine,
    ]) {
      const refused = await enter(other, competition.id, artwork.id);
      expect(refused.status).toBe(400);
      expect(await errorCode(refused)).toBe('COMPETITION_ARTWORK_NOT_ELIGIBLE');
    }

    // Judges and the club's admins stay out (adminsCanEnter is off), outsiders too.
    expect((await enter(owner, competition.id, (await work(owner)).id)).status).toBe(403);
    expect((await detail(owner, competition.slug)).viewer.blockedBy).toBe('judge');
    expect((await enter(admin, competition.id, (await work(admin)).id)).status).toBe(403);
    expect((await detail(admin, competition.slug)).viewer).toMatchObject({
      blockedBy: 'admin',
      manages: true,
    });
    const outsider = await createPerson(testDb.db);
    expect((await enter(outsider, competition.id, (await work(outsider)).id)).status).toBe(403);
    expect((await detail(outsider, competition.slug)).viewer.blockedBy).toBe('not_eligible');

    // Withdrawn, and in again with the same work.
    const withdraw = await client(member).send(
      'DELETE',
      `/competitions/${competition.id}/entries/${entry.id}`,
    );
    expect(withdraw.status).toBe(204);
    expect((await detail(member, competition.slug)).viewer.entries).toEqual([]);
    expect((await enter(member, competition.id, mine.id)).status).toBe(201);
    const candidates = await client(member).send(
      'GET',
      `/competitions/${competition.id}/candidates`,
    );
    const { items } = (await candidates.json()) as {
      items: { artwork: { id: string }; entered: boolean }[];
    };
    expect(items.map((item) => [item.artwork.id, item.entered])).toEqual([
      [second.id, false],
      [mine.id, true],
    ]);
  });

  it('lets anyone signed in enter one open to all users, in a public club', async () => {
    const { club, admin } = await staffedClub();
    const competition = await published(admin, club.slug, { eligibility: 'all_users' });
    const outsider = await createPerson(testDb.db);
    expect((await enter(outsider, competition.id, (await work(outsider)).id)).status).toBe(201);
  });

  it('shows entries as the competition says, and keeps entered works from being deleted', async () => {
    const { club, admin, member } = await staffedClub();
    const competition = await published(admin, club.slug);
    const artwork = await work(member);
    await enter(member, competition.id, artwork.id);

    expect((await client(null).send('GET', `/competitions/${competition.id}/entries`)).status).toBe(
      403,
    );
    const forJury = await client(admin).send('GET', `/competitions/${competition.id}/entries`);
    expect(((await forJury.json()) as CompetitionEntriesPage).items).toHaveLength(1);

    const removal = await client(member).send('DELETE', `/artworks/${artwork.id}`);
    expect(removal.status).toBe(409);
    expect(await errorCode(removal)).toBe('ARTWORK_IN_COMPETITION');

    await closeEntries(competition.id);
    const after = await client(null).send('GET', `/competitions/${competition.id}/entries`);
    expect(after.status).toBe(200);
    expect(((await after.json()) as CompetitionEntriesPage).items[0]?.shortlisted).toBe(false);
  });

  it('is judged after the deadline and its results go out with a post and badges', async () => {
    const { club, admin, member, other } = await staffedClub();
    const competition = await published(admin, club.slug);
    const first = await work(member);
    const second = await work(other);
    const one = (await (await enter(member, competition.id, first.id)).json()) as CompetitionEntry;
    const two = (await (await enter(other, competition.id, second.id)).json()) as CompetitionEntry;

    const { send } = client(admin);
    const early = await send('POST', `/competitions/${competition.id}/results`, {
      winners: [{ entryId: one.id, rank: 1, award: 'Birincilik' }],
    });
    expect(early.status).toBe(409);
    expect(await errorCode(early)).toBe('COMPETITION_NOT_JUDGING');

    await closeEntries(competition.id);
    const closed = await enter(member, competition.id, (await work(member)).id);
    expect(await errorCode(closed)).toBe('COMPETITION_CLOSED');
    expect(
      (await client(member).send('DELETE', `/competitions/${competition.id}/entries/${one.id}`))
        .status,
    ).toBe(409);

    const marked = await send('PATCH', `/competitions/${competition.id}/entries/${one.id}`, {
      shortlisted: true,
      rank: 1,
      award: 'Birincilik',
    });
    expect(marked.status).toBe(200);
    expect((await marked.json()) as CompetitionEntry).toMatchObject({
      shortlisted: true,
      rank: 1,
    });
    expect(
      (
        await client(member).send('PATCH', `/competitions/${competition.id}/entries/${one.id}`, {
          shortlisted: true,
        })
      ).status,
    ).toBe(403);

    const res = await send('POST', `/competitions/${competition.id}/results`, {
      winners: [
        { entryId: one.id, rank: 1, award: 'Birincilik' },
        { entryId: two.id, rank: 2, award: 'İkincilik' },
      ],
    });
    expect(res.status).toBe(200);
    const done = (await res.json()) as ManagedCompetition;
    expect(done).toMatchObject({ status: 'results_published', phase: 'results' });
    expect(done.resultsPostSlug).not.toBeNull();

    const seen = await detail(null, competition.slug);
    expect(seen.winners.map((entry) => [entry.artwork.id, entry.award])).toEqual([
      [first.id, 'Birincilik'],
      [second.id, 'İkincilik'],
    ]);
    const results = (await (
      await client(null).send('GET', `/posts/${done.resultsPostSlug}`)
    ).json()) as PostDetail;
    expect(results.type).toBe('results');
    expect(results.contentHtml).toContain('<strong>Birincilik</strong>');

    const page = (await (
      await client(member).send('GET', `/artworks/${first.id}`)
    ).json()) as ArtworkDetail;
    expect(page.awards).toEqual([
      {
        competitionSlug: competition.slug,
        competitionTitle: competition.title,
        award: 'Birincilik',
        rank: 1,
      },
    ]);
    // Over: the work may go, and the results stay as they are.
    expect((await client(other).send('DELETE', `/artworks/${second.id}`)).status).toBe(204);
    const again = await send('POST', `/competitions/${competition.id}/results`, {
      winners: [{ entryId: one.id, rank: 1, award: 'Birincilik' }],
    });
    expect(await errorCode(again)).toBe('COMPETITION_NOT_JUDGING');
  });

  it('goes to judging with the sweep, and a cancelled one leaves the magazine', async () => {
    const { club, admin } = await staffedClub();
    const due = await published(admin, club.slug);
    await closeEntries(due.id);
    const revalidator = createMemoryRevalidator();
    const closed = await closeCompetitionsPastDeadline(
      testDb.db,
      revalidator,
      testLogger,
      new Date(),
    );
    expect(closed.map((row) => row.id)).toContain(due.id);
    const [row] = await testDb.db.select().from(competitions).where(eq(competitions.id, due.id));
    expect(row?.status).toBe('judging');

    const running = await published(admin, club.slug);
    const res = await client(admin).send('POST', `/competitions/${running.id}/cancel`);
    expect(res.status).toBe(200);
    expect((await client(null).send('GET', `/posts/${running.postSlug}`)).status).toBe(404);
    expect((await detail(null, running.slug)).phase).toBe('cancelled');
  });

  it('stays with a private club’s members', async () => {
    const { club, admin, member } = await staffedClub({ visibility: 'private' });
    const competition = await published(admin, club.slug);
    expect((await client(null).send('GET', `/competitions/${competition.slug}`)).status).toBe(404);
    expect((await detail(member, competition.slug)).viewer.canEnter).toBe(true);
    const open = await client(null).send('GET', '/competitions?state=open');
    expect(((await open.json()) as CompetitionsPage).items.map((item) => item.id)).not.toContain(
      competition.id,
    );
  });
});

/**
 * The lock on entering, for real: separate connections with committed rows, so two
 * entries truly race. Everything made here is deleted afterwards.
 */
describe('competition entries under concurrency', () => {
  let pool: pg.Pool;
  let db: Db;
  const users: string[] = [];
  const clubIds: string[] = [];

  beforeAll(() => {
    pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 6 });
    db = createDb(pool);
  });

  afterAll(async () => {
    if (clubIds.length > 0) {
      await db.delete(posts).where(inArray(posts.clubId, clubIds));
      await db.delete(clubs).where(inArray(clubs.id, clubIds));
    }
    if (users.length > 0) {
      await db.delete(artworks).where(inArray(artworks.ownerId, users));
      await db.delete(user).where(inArray(user.id, users));
    }
    await pool.end();
  });

  it('never takes more entries from one person than the limit, even at once', async () => {
    const owner = await createPerson(db);
    const member = await createPerson(db);
    users.push(owner.userId, member.userId);
    const club = await createTestClub(db, owner, { members: [{ actor: member, role: 'member' }] });
    clubIds.push(club.id);
    const [competition] = await db
      .insert(competitions)
      .values({
        clubId: club.id,
        title: 'Aynı anda',
        slug: `ayni-anda-${randomWord()}`,
        description: ['Deneme.'],
        startsAt: new Date(Date.now() - HOUR),
        submissionDeadline: new Date(Date.now() + HOUR),
        status: 'published',
        maxEntriesPerUser: 1,
      })
      .returning();
    if (!competition) throw new Error('competition insert failed');
    const works = [await makeWork(db, member), await makeWork(db, member)];

    const outcomes = await Promise.all(
      works.map((artwork) =>
        enterCompetition(db, { delete: async () => {} } as never, member, competition.id, {
          artworkId: artwork.id,
        }).then(
          () => 'entered',
          (error: unknown) => (error as { code?: string }).code ?? String(error),
        ),
      ),
    );
    expect(outcomes.toSorted()).toEqual(['COMPETITION_ENTRY_LIMIT', 'entered']);
    const rows = await db
      .select()
      .from(competitionEntries)
      .where(eq(competitionEntries.competitionId, competition.id));
    expect(rows).toHaveLength(1);
  });
});
