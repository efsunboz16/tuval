import type { Me, Notification } from '@tuval/shared';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  artworks,
  clubInvites,
  clubMembers,
  competitionEntries,
  competitions,
  notifications,
  posts,
} from '../../db/schema';
import { createMemoryRevalidator } from '../../lib/revalidate';
import type { Actor } from '../../lib/session';
import { buildTestApp, TEST_APP_URL, testLogger } from '../../test/app';
import { createPerson, createTestClub, randomWord } from '../../test/clubs';
import { useTestDb } from '../../test/db';
import type { NewClub } from '../clubs/repository';
import { closeCompetitionsPastDeadline } from '../competitions/service';
import { newInviteToken } from '../invites/service';
import { publishScheduledPosts } from '../posts/write';
import { notifyArtworkFailed, notifyArtworkProcessed } from './notify';

const HOUR = 60 * 60 * 1000;

/** In-app notifications (ROADMAP 6.8). */
describe('notifications', () => {
  const testDb = useTestDb();

  function client(actor: Actor | null) {
    const app = buildTestApp({
      db: testDb.db,
      revalidator: createMemoryRevalidator(),
      getSession: () => Promise.resolve(actor),
    });
    return (method: string, path: string, body?: unknown) =>
      app.request(`/api/v1${path}`, {
        method,
        headers: { 'content-type': 'application/json', origin: TEST_APP_URL },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
  }

  /** The person's notifications, newest first, through the API. */
  async function inbox(actor: Actor) {
    const res = await client(actor)('GET', '/notifications?limit=50');
    expect(res.status).toBe(200);
    return (await res.json()) as {
      items: Notification[];
      unreadCount: number;
      nextCursor: string | null;
    };
  }

  const typesOf = async (actor: Actor) => (await inbox(actor)).items.map((item) => item.type);

  async function staffedClub(values: Partial<NewClub> = {}) {
    const owner = await createPerson(testDb.db);
    const admin = await createPerson(testDb.db);
    const editor = await createPerson(testDb.db);
    const member = await createPerson(testDb.db);
    const banned = await createPerson(testDb.db);
    const club = await createTestClub(testDb.db, owner, {
      values,
      members: [
        { actor: admin, role: 'admin' },
        { actor: editor, role: 'editor' },
        { actor: member, role: 'member' },
        { actor: banned, role: 'member' },
      ],
    });
    await testDb.db
      .update(clubMembers)
      .set({ status: 'banned' })
      .where(and(eq(clubMembers.clubId, club.id), eq(clubMembers.userId, banned.userId)));
    return { club, owner, admin, editor, member, banned };
  }

  it('tells the club’s members of a post the first time it goes out, not its writer', async () => {
    const { club, owner, editor, member, banned } = await staffedClub();
    const send = client(editor);
    const created = await send('POST', `/clubs/${club.slug}/posts`, {
      type: 'news',
      title: 'Bahar sergisi açılıyor',
    });
    const { id, slug } = (await created.json()) as { id: string; slug: string };
    expect((await send('POST', `/posts/${id}/publish`)).status).toBe(200);

    const [first] = (await inbox(member)).items;
    expect(first).toMatchObject({
      type: 'club.post_published',
      read: false,
      payload: {
        clubSlug: club.slug,
        clubName: club.name,
        postSlug: slug,
        postTitle: 'Bahar sergisi açılıyor',
      },
    });
    expect(await typesOf(owner)).toEqual(['club.post_published']);
    expect(await typesOf(editor)).toEqual([]);
    expect(await typesOf(banned)).toEqual([]);

    // Taken back and out again: nobody hears twice.
    await send('POST', `/posts/${id}/unpublish`);
    await send('POST', `/posts/${id}/publish`);
    expect(await typesOf(member)).toEqual(['club.post_published']);
  });

  it('tells members of a scheduled post when the worker puts it out', async () => {
    const { club, editor, member } = await staffedClub();
    const created = await client(editor)('POST', `/clubs/${club.slug}/posts`, {
      type: 'announcement',
      title: 'Atölye saatleri',
    });
    const { id } = (await created.json()) as { id: string };
    await testDb.db
      .update(posts)
      .set({ status: 'scheduled', publishAt: new Date(Date.now() - 1000) })
      .where(eq(posts.id, id));
    const out = await publishScheduledPosts(
      testDb.db,
      createMemoryRevalidator(),
      testLogger,
      new Date(),
      id,
    );
    expect(out.map((post) => post.id)).toEqual([id]);
    expect(await typesOf(member)).toEqual(['club.post_published']);
  });

  it('tells nobody while the club waits for approval', async () => {
    const { club, editor, member } = await staffedClub({ status: 'pending' });
    const created = await client(editor)('POST', `/clubs/${club.slug}/posts`, {
      type: 'news',
      title: 'Henüz kimse görmüyor',
    });
    const { id } = (await created.json()) as { id: string };
    expect((await client(editor)('POST', `/posts/${id}/publish`)).status).toBe(200);
    expect(await typesOf(member)).toEqual([]);
  });

  it('tells the club’s admins of a request to join, and an invite’s creator who joined', async () => {
    const { club, owner, admin, member } = await staffedClub({ joinPolicy: 'request' });
    const asker = await createPerson(testDb.db);
    expect((await client(asker)('POST', `/clubs/${club.slug}/join-requests`, {})).status).toBe(201);
    for (const person of [owner, admin]) {
      const [item] = (await inbox(person)).items;
      expect(item).toMatchObject({
        type: 'club.join_requested',
        payload: { clubSlug: club.slug, username: asker.username },
      });
    }
    expect(await typesOf(member)).toEqual([]);

    const token = newInviteToken();
    await testDb.db
      .insert(clubInvites)
      .values({ clubId: club.id, token, grantsRole: 'member', createdBy: admin.userId });
    const joiner = await createPerson(testDb.db);
    expect((await client(joiner)('POST', `/invites/${token}/accept`)).status).toBe(200);
    const [joined] = (await inbox(admin)).items;
    expect(joined).toMatchObject({
      type: 'invite.accepted',
      payload: { clubName: club.name, username: joiner.username },
    });
  });

  it('tells the owner how an upload went', async () => {
    const owner = await createPerson(testDb.db);
    await notifyArtworkProcessed(testDb.db, testLogger, {
      ownerId: owner.userId,
      title: 'Sabah Kuşları',
      slug: 'sabah-kuslari-k3f9',
    });
    await notifyArtworkFailed(testDb.db, testLogger, { ownerId: owner.userId, title: 'Bozuk' });
    const { items } = await inbox(owner);
    expect(items.map((item) => [item.type, item.payload])).toEqual([
      ['artwork.failed', { artworkTitle: 'Bozuk' }],
      [
        'artwork.processed',
        {
          artworkTitle: 'Sabah Kuşları',
          artworkSlug: 'sabah-kuslari-k3f9',
          username: owner.username,
        },
      ],
    ]);
  });

  describe('competitions', () => {
    async function work(owner: Actor) {
      const [row] = await testDb.db
        .insert(artworks)
        .values({
          ownerId: owner.userId,
          title: `Eser ${randomWord()}`,
          slug: `eser-${randomWord()}`,
          medium: 'suluboya',
          visibility: 'profile',
          status: 'ready',
          position: 'a0',
          aspectRatio: 1,
          searchText: 'eser',
        })
        .returning();
      if (!row) throw new Error('artwork insert failed');
      return row;
    }

    async function competition(clubId: string, values: Partial<typeof competitions.$inferInsert>) {
      const [row] = await testDb.db
        .insert(competitions)
        .values({
          clubId,
          title: 'Su ve Işık',
          slug: `su-ve-isik-${randomWord()}`,
          description: ['Suluboya.'],
          status: 'published',
          ...values,
        })
        .returning();
      if (!row) throw new Error('competition insert failed');
      return row;
    }

    it('reminds entrants and invites the members who may still enter, once, a day before', async () => {
      const { club, owner, admin, editor, member } = await staffedClub();
      const judge = owner;
      const due = await competition(club.id, {
        startsAt: new Date(Date.now() - HOUR),
        submissionDeadline: new Date(Date.now() + 2 * HOUR),
        judges: [judge.userId],
      });
      await testDb.db
        .insert(competitionEntries)
        .values({
          competitionId: due.id,
          artworkId: (await work(editor)).id,
          userId: editor.userId,
        });
      // Far from its deadline: nothing yet.
      await competition(club.id, {
        startsAt: new Date(Date.now() - HOUR),
        submissionDeadline: new Date(Date.now() + 72 * HOUR),
      });

      for (let run = 0; run < 2; run += 1) {
        await closeCompetitionsPastDeadline(
          testDb.db,
          createMemoryRevalidator(),
          testLogger,
          new Date(),
        );
      }
      const remindedOf = async (person: Actor) =>
        (await inbox(person)).items.flatMap((item) =>
          item.type === 'competition.deadline_soon' ? [item.payload.entered] : [],
        );
      expect(await remindedOf(editor)).toEqual([true]);
      expect(await remindedOf(member)).toEqual([false]);
      // Judges and, unless allowed, the club's admins do not enter.
      expect(await remindedOf(judge)).toEqual([]);
      expect(await remindedOf(admin)).toEqual([]);
    });

    it('tells every entrant the results are out, with their own award', async () => {
      const { club, admin, editor, member } = await staffedClub();
      const done = await competition(club.id, {
        startsAt: new Date(Date.now() - 3 * HOUR),
        submissionDeadline: new Date(Date.now() - HOUR),
      });
      const [winner, placedNot] = await testDb.db
        .insert(competitionEntries)
        .values([
          { competitionId: done.id, artworkId: (await work(editor)).id, userId: editor.userId },
          { competitionId: done.id, artworkId: (await work(member)).id, userId: member.userId },
        ])
        .returning();
      const res = await client(admin)('POST', `/competitions/${done.id}/results`, {
        winners: [{ entryId: winner?.id, rank: 1, award: 'Birincilik' }],
      });
      expect(res.status).toBe(200);
      expect(placedNot).toBeDefined();

      const awardOf = async (person: Actor) =>
        (await inbox(person)).items.flatMap((item) =>
          item.type === 'competition.results' ? [item.payload.award] : [],
        );
      expect(await awardOf(editor)).toEqual(['Birincilik']);
      expect(await awardOf(member)).toEqual([null]);
      expect(await awardOf(admin)).toEqual([]);
    });
  });

  it('reads one’s own notifications in pages, and marks them read', async () => {
    const person = await createPerson(testDb.db);
    const other = await createPerson(testDb.db);
    await testDb.db.insert(notifications).values(
      Array.from({ length: 5 }, (_, index) => ({
        userId: person.userId,
        type: 'artwork.failed' as const,
        payload: { artworkTitle: `Eser ${index}` },
      })),
    );
    const [theirs] = await testDb.db
      .insert(notifications)
      .values({ userId: other.userId, type: 'artwork.failed', payload: { artworkTitle: 'Başka' } })
      .returning();

    const send = client(person);
    const first = (await (await send('GET', '/notifications?limit=3')).json()) as {
      items: Notification[];
      nextCursor: string;
      unreadCount: number;
    };
    expect(first.items.map((item) => item.payload)).toEqual([
      { artworkTitle: 'Eser 4' },
      { artworkTitle: 'Eser 3' },
      { artworkTitle: 'Eser 2' },
    ]);
    expect(first.unreadCount).toBe(5);
    const second = (await (
      await send('GET', `/notifications?limit=3&cursor=${first.nextCursor}`)
    ).json()) as { items: Notification[]; nextCursor: string | null };
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();

    // Someone else's id is ignored.
    const one = await send('POST', '/notifications/read', {
      ids: [first.items[0]?.id, theirs?.id],
    });
    expect(await one.json()).toEqual({ unreadCount: 4 });
    expect((await inbox(other)).unreadCount).toBe(1);

    const me = (await (await send('GET', '/me')).json()) as Me;
    expect(me.unreadNotifications).toBe(4);
    expect(await (await send('POST', '/notifications/read', { all: true })).json()).toEqual({
      unreadCount: 0,
    });
    expect((await inbox(person)).items.every((item) => item.read)).toBe(true);

    expect((await client(null)('GET', '/notifications')).status).toBe(401);
  });
});
